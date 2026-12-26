"""Admin panel endpoints: overview, all courses, site settings, custom themes."""
import json
import os
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import day_start_ts, get_current_user, require_admin, require_editor, user_settings
from ..db import DATA_DIR, DB_PATH, get_db, now, rows_to_list, set_meta

router = APIRouter(prefix="/api")

THEME_KEYS = ("bg", "surface", "surface2", "ink", "ink2", "line", "brand", "amber", "trace", "good")
FONTS = ("jakarta", "serif", "system", "rounded")
RADII = ("sharp", "default", "round")
HEX = re.compile(r"^#(?:[0-9a-fA-F]{3}){1,2}$")


def _dir_size(path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


@router.get("/admin/overview")
def overview(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    t = now()
    one = lambda q, *a: con.execute(q, a).fetchone()[0]  # noqa: E731
    vis = {r[0]: r[1] for r in con.execute("SELECT visibility, COUNT(*) FROM courses GROUP BY visibility")}
    return {
        "users": one("SELECT COUNT(*) FROM users"),
        "active_7d": one("SELECT COUNT(DISTINCT user_id) FROM review_log WHERE reviewed_at>=?", t - 7 * 86400),
        "courses": vis,
        "cards": one("SELECT COUNT(*) FROM cards"),
        "notes": one("SELECT COUNT(*) FROM notes"),
        "resources": one("SELECT COUNT(*) FROM resources"),
        "videos": one("SELECT COUNT(*) FROM videos"),
        "reviews_today": one("SELECT COUNT(*) FROM review_log WHERE reviewed_at>=?", day_start_ts(user_settings(admin))),
        "reviews_7d": one("SELECT COUNT(*) FROM review_log WHERE reviewed_at>=?", t - 7 * 86400),
        "db_bytes": os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else 0,
        "media_bytes": _dir_size(os.path.join(DATA_DIR, "media")),
        "files_bytes": _dir_size(os.path.join(DATA_DIR, "files")),
    }


@router.get("/admin/courses")
def all_courses(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    return rows_to_list(con.execute(
        """SELECT c.*, u.display_name AS owner_name, u.username AS owner_username,
             (SELECT COUNT(*) FROM systems s WHERE s.course_id=c.id) AS systems_count,
             (SELECT COUNT(*) FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id
                WHERE s.course_id=c.id) AS cards_count,
             (SELECT COUNT(*) FROM course_members m WHERE m.course_id=c.id) AS members_count,
             (SELECT COUNT(*) FROM course_join_codes j WHERE j.course_id=c.id AND j.revoked=0
                AND (j.max_uses IS NULL OR j.uses < j.max_uses)
                AND (j.expires_at IS NULL OR j.expires_at > CAST(strftime('%s','now') AS INTEGER))) AS join_codes_active
           FROM courses c LEFT JOIN users u ON u.id=c.owner_id
           ORDER BY CASE c.visibility WHEN 'featured' THEN 0 WHEN 'public' THEN 1 ELSE 2 END, c.position, c.id"""))


class OrderIn(BaseModel):
    ids: list[int]


@router.put("/admin/featured-order")
def featured_order(data: OrderIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    """Order of the featured courses everywhere they're listed (Discover, course switcher). Admins and site editors."""
    featured = {r[0] for r in con.execute("SELECT id FROM courses WHERE visibility='featured'")}
    ordered = [i for i in data.ids if i in featured]
    ordered += sorted(featured - set(ordered))
    for pos, cid in enumerate(ordered):
        con.execute("UPDATE courses SET position=? WHERE id=?", (pos, cid))
    return {"ok": True, "ids": ordered}


# ------------------------------------------------------------------ featured categories
class CategoryIn(BaseModel):
    name_id: str | None = None
    name_en: str | None = None


def _clean_name(v) -> str:
    return " ".join((v or "").split())[:40]


def categories(con) -> list[dict]:
    """Every category in order, with how many featured courses it holds."""
    return [dict(r) for r in con.execute(
        "SELECT g.id, g.name_id, g.name_en, g.position, (SELECT COUNT(*) FROM courses c WHERE c.category_id=g.id "
        "AND c.visibility='featured') AS courses FROM course_categories g ORDER BY g.position, g.id")]


@router.get("/admin/course-categories")
def list_categories(editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    featured = rows_to_list(con.execute(
        "SELECT id, title, icon, category_id FROM courses WHERE visibility='featured' ORDER BY position, id"))
    return {"categories": categories(con), "featured": featured}


@router.post("/admin/course-categories")
def create_category(data: CategoryIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    name_id, name_en = _clean_name(data.name_id), _clean_name(data.name_en)
    if not (name_id or name_en):
        raise HTTPException(400, "category_name_required")
    if con.execute("SELECT COUNT(*) FROM course_categories").fetchone()[0] >= 30:
        raise HTTPException(400, "too_many_categories")
    pos = (con.execute("SELECT MAX(position) FROM course_categories").fetchone()[0] or 0) + 1
    cid = con.execute("INSERT INTO course_categories(name_id, name_en, position, created_at) VALUES (?,?,?,?)",
                      (name_id or name_en, name_en or name_id, pos, now())).lastrowid
    return {"id": cid, "categories": categories(con)}


@router.patch("/admin/course-categories/{cat_id}")
def update_category(cat_id: int, data: CategoryIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    row = con.execute("SELECT * FROM course_categories WHERE id=?", (cat_id,)).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    name_id = _clean_name(data.name_id) if data.name_id is not None else row["name_id"]
    name_en = _clean_name(data.name_en) if data.name_en is not None else row["name_en"]
    if not (name_id or name_en):
        raise HTTPException(400, "category_name_required")
    con.execute("UPDATE course_categories SET name_id=?, name_en=? WHERE id=?", (name_id or name_en, name_en or name_id, cat_id))
    return {"categories": categories(con)}


@router.delete("/admin/course-categories/{cat_id}")
def delete_category(cat_id: int, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    """Its courses stay featured, just without a category."""
    con.execute("UPDATE courses SET category_id=NULL WHERE category_id=?", (cat_id,))
    con.execute("DELETE FROM course_categories WHERE id=?", (cat_id,))
    return {"categories": categories(con)}


@router.put("/admin/course-categories/order")
def order_categories(data: OrderIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    have = [r[0] for r in con.execute("SELECT id FROM course_categories ORDER BY position, id")]
    ordered = [i for i in dict.fromkeys(data.ids) if i in have] + [i for i in have if i not in data.ids]
    for pos, cid in enumerate(ordered):
        con.execute("UPDATE course_categories SET position=? WHERE id=?", (pos, cid))
    return {"categories": categories(con)}


class CategoryAssignIn(BaseModel):
    course_id: int
    category_id: int | None = None


@router.put("/admin/course-categories/assign")
def assign_category(data: CategoryAssignIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    """Put a featured course in a category (or none)."""
    c = con.execute("SELECT id, visibility FROM courses WHERE id=?", (data.course_id,)).fetchone()
    if not c or c["visibility"] != "featured":
        raise HTTPException(404, "not_found")
    if data.category_id is not None and not con.execute("SELECT 1 FROM course_categories WHERE id=?", (data.category_id,)).fetchone():
        raise HTTPException(404, "not_found")
    con.execute("UPDATE courses SET category_id=? WHERE id=?", (data.category_id, data.course_id))
    return {"ok": True, "categories": categories(con)}


class CommunityOrderIn(BaseModel):
    ids: list[int] = []
    mode: str | None = None  # "popular" goes back to most-joined-first; anything else saves `ids` as the order


@router.put("/admin/community-order")
def community_order(data: CommunityOrderIn, editor=Depends(require_editor), con=Depends(get_db, scope="function")):
    """Order of community (public) courses in Discover: most joined first, or a manual order. Admins and site editors."""
    if data.mode == "popular":
        set_meta(con, "site_community_order", "popular")
        return {"ok": True, "mode": "popular"}
    public = [r[0] for r in con.execute("SELECT id FROM courses WHERE visibility='public' ORDER BY position, id")]
    ordered = [i for i in dict.fromkeys(data.ids) if i in public]
    ordered += [i for i in public if i not in ordered]
    for pos, cid in enumerate(ordered):
        con.execute("UPDATE courses SET position=? WHERE id=?", (pos, cid))
    set_meta(con, "site_community_order", "manual")
    return {"ok": True, "mode": "manual", "ids": ordered}


@router.get("/admin/study-rules")
def get_study_rules(admin=Depends(require_admin)):
    from ..common import DEFAULT_SETTINGS, STUDY_RULE_KEYS, study_rules
    return {"rules": study_rules(), "defaults": {k: DEFAULT_SETTINGS[k] for k in STUDY_RULE_KEYS}}


@router.put("/admin/study-rules")
def put_study_rules(data: dict, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    from ..common import save_study_rules
    return {"rules": save_study_rules(con, data or {})}


class SiteIn(BaseModel):
    site_name: str | None = None
    allow_registration: bool | None = None
    registration: str | None = None
    leaderboards: bool | None = None
    default_lang: str | None = None
    default_theme: str | None = None
    public_url: str | None = None
    community_order: str | None = None  # "popular" (most joined first) or "manual" (Admin → Courses order)


@router.get("/admin/site")
def get_site(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    from .auth_routes import site_settings
    return site_settings(con)


@router.patch("/admin/site")
def update_site(data: SiteIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    from .auth_routes import site_settings
    if data.site_name is not None:
        name = data.site_name.strip()[:40] or "CoMed"
        set_meta(con, "site_site_name", name)
    if data.allow_registration is not None and data.registration is None:
        set_meta(con, "site_registration", "invite" if data.allow_registration else "closed")
    if data.registration in ("open", "invite", "closed"):
        set_meta(con, "site_registration", data.registration)
    if data.default_theme in ("light", "dark", "auto"):
        set_meta(con, "site_default_theme", data.default_theme)
    if data.public_url is not None:
        url = data.public_url.strip().rstrip("/")
        if url and not re.match(r"^https?://[A-Za-z0-9.-]+(:\d+)?$", url):
            raise HTTPException(400, "invalid_url")
        set_meta(con, "site_public_url", url)
    if data.leaderboards is not None:
        set_meta(con, "site_leaderboards", "1" if data.leaderboards else "0")
    if data.default_lang in ("id", "en"):
        set_meta(con, "site_default_lang", data.default_lang)
    if data.community_order in ("popular", "manual"):
        set_meta(con, "site_community_order", data.community_order)
    return site_settings(con)


# ------------------------------------------------------------------ themes
class ThemeIn(BaseModel):
    name: str | None = None
    light: dict | None = None
    dark: dict | None = None
    font: str | None = None
    radius: str | None = None


def _clean_tokens(tokens: dict | None) -> dict:
    out = {}
    for k, v in (tokens or {}).items():
        if k in THEME_KEYS and isinstance(v, str) and HEX.match(v.strip()):
            v = v.strip().lower()
            if len(v) == 4:
                v = "#" + "".join(ch * 2 for ch in v[1:])
            out[k] = v
    return out


def _theme_row(r) -> dict:
    d = dict(r)
    d["light"] = json.loads(r["light"] or "{}")
    d["dark"] = json.loads(r["dark"] or "{}")
    return d


@router.get("/themes")
def list_themes(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return [_theme_row(r) for r in con.execute("SELECT * FROM themes ORDER BY name COLLATE NOCASE, id")]


@router.post("/admin/themes")
def create_theme(data: ThemeIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    name = (data.name or "").strip()
    if not name:
        raise HTTPException(400, "name_required")
    tid = con.execute(
        "INSERT INTO themes(name, light, dark, font, radius, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
        (name[:40], json.dumps(_clean_tokens(data.light)), json.dumps(_clean_tokens(data.dark)),
         data.font if data.font in FONTS else "jakarta", data.radius if data.radius in RADII else "default",
         admin["id"], now(), now()),
    ).lastrowid
    return {"id": tid}


@router.patch("/admin/themes/{theme_id}")
def update_theme(theme_id: int, data: ThemeIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    if not con.execute("SELECT 1 FROM themes WHERE id=?", (theme_id,)).fetchone():
        raise HTTPException(404, "not_found")
    if data.name is not None and data.name.strip():
        con.execute("UPDATE themes SET name=? WHERE id=?", (data.name.strip()[:40], theme_id))
    if data.light is not None:
        con.execute("UPDATE themes SET light=? WHERE id=?", (json.dumps(_clean_tokens(data.light)), theme_id))
    if data.dark is not None:
        con.execute("UPDATE themes SET dark=? WHERE id=?", (json.dumps(_clean_tokens(data.dark)), theme_id))
    if data.font in FONTS:
        con.execute("UPDATE themes SET font=? WHERE id=?", (data.font, theme_id))
    if data.radius in RADII:
        con.execute("UPDATE themes SET radius=? WHERE id=?", (data.radius, theme_id))
    con.execute("UPDATE themes SET updated_at=? WHERE id=?", (now(), theme_id))
    return {"ok": True}


@router.delete("/admin/themes/{theme_id}")
def delete_theme(theme_id: int, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM themes WHERE id=?", (theme_id,))
    return {"ok": True}


# ------------------------------------------------------------------ sign-up invites
class InviteIn(BaseModel):
    note: str = ""
    max_uses: int = 1
    expires_days: int | None = 7


@router.get("/admin/invites")
def list_invites(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    rows = rows_to_list(con.execute(
        "SELECT i.*, u.display_name AS created_by_name FROM signup_invites i LEFT JOIN users u ON u.id=i.created_by "
        "ORDER BY i.id DESC LIMIT 200"))
    t = now()
    for r in rows:
        r["used_by"] = [x[0] for x in con.execute(
            "SELECT COALESCE(u.display_name, u.username) FROM invite_redemptions r JOIN users u ON u.id=r.user_id "
            "WHERE r.invite_id=? ORDER BY r.redeemed_at", (r["id"],))]
        r["status"] = ("revoked" if r["revoked"] else "used" if r["uses"] >= r["max_uses"]
                       else "expired" if r["expires_at"] and r["expires_at"] < t else "active")
    return rows


@router.post("/admin/invites")
def create_invite(data: InviteIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    import secrets
    from .auth_routes import INVITE_ALPHABET
    for _ in range(10):
        raw = "".join(secrets.choice(INVITE_ALPHABET) for _ in range(8))
        code = f"{raw[:4]}-{raw[4:]}"
        if not con.execute("SELECT 1 FROM signup_invites WHERE code=?", (code,)).fetchone():
            break
    max_uses = max(1, min(500, int(data.max_uses or 1)))
    expires = now() + int(data.expires_days) * 86400 if data.expires_days else None
    iid = con.execute(
        "INSERT INTO signup_invites(code, note, created_by, created_at, expires_at, max_uses) VALUES (?,?,?,?,?,?)",
        (code, (data.note or "").strip()[:80], admin["id"], now(), expires, max_uses)).lastrowid
    return {"id": iid, "code": code}


@router.delete("/admin/invites/{invite_id}")
def revoke_invite(invite_id: int, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    used = con.execute("SELECT uses FROM signup_invites WHERE id=?", (invite_id,)).fetchone()
    if not used:
        raise HTTPException(404, "not_found")
    if used["uses"] == 0:
        con.execute("DELETE FROM signup_invites WHERE id=?", (invite_id,))
    else:
        con.execute("UPDATE signup_invites SET revoked=1 WHERE id=?", (invite_id,))
    return {"ok": True}


# ------------------------------------------------------------------ role tags (Preklinik, Dokter Muda, Dokter, …)
class StageTagIn(BaseModel):
    name_en: str | None = None
    name_id: str | None = None
    color: str | None = None


def _tag_names(data: StageTagIn, row=None):
    en = (data.name_en if data.name_en is not None else (row["name_en"] if row else "")).strip()[:30]
    idn = (data.name_id if data.name_id is not None else (row["name_id"] if row else "")).strip()[:30]
    if not en and not idn:
        raise HTTPException(400, "name_required")
    return en or idn, idn or en  # one language is enough; it fills the other


def _tags_out(con):
    from ..common import stage_tags
    tags = stage_tags(con)
    counts = dict(con.execute("SELECT stage, COUNT(*) FROM users WHERE stage IS NOT NULL GROUP BY stage").fetchall())
    for t in tags:
        t["users"] = counts.get(t["key"], 0)
    return tags


@router.get("/admin/stage-tags")
def list_stage_tags(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    return _tags_out(con)


@router.post("/admin/stage-tags")
def add_stage_tag(data: StageTagIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    import secrets
    from ..common import STAGE_COLORS
    en, idn = _tag_names(data)
    if con.execute("SELECT COUNT(*) FROM stage_tags").fetchone()[0] >= 20:
        raise HTTPException(400, "too_many_tags")
    color = data.color if data.color in STAGE_COLORS else "gray"
    pos = con.execute("SELECT COALESCE(MAX(position), -1) + 1 FROM stage_tags").fetchone()[0]
    con.execute("INSERT INTO stage_tags(key, name_en, name_id, color, position) VALUES (?,?,?,?,?)",
                (f"tag_{secrets.token_hex(4)}", en, idn, color, pos))
    return _tags_out(con)


@router.patch("/admin/stage-tags/{key}")
def edit_stage_tag(key: str, data: StageTagIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    from ..common import STAGE_COLORS
    row = con.execute("SELECT * FROM stage_tags WHERE key=?", (key,)).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    en, idn = _tag_names(data, row)
    color = data.color if data.color in STAGE_COLORS else row["color"]
    con.execute("UPDATE stage_tags SET name_en=?, name_id=?, color=? WHERE key=?", (en, idn, color, key))
    return _tags_out(con)


@router.delete("/admin/stage-tags/{key}")
def delete_stage_tag(key: str, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    if not con.execute("DELETE FROM stage_tags WHERE key=?", (key,)).rowcount:
        raise HTTPException(404, "not_found")
    con.execute("UPDATE users SET stage=NULL WHERE stage=?", (key,))
    return _tags_out(con)


class TagOrderIn(BaseModel):
    keys: list[str]


@router.put("/admin/stage-tags/order")
def order_stage_tags(data: TagOrderIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    existing = [r[0] for r in con.execute("SELECT key FROM stage_tags ORDER BY position, id")]
    ordered = [k for k in data.keys if k in existing] + [k for k in existing if k not in data.keys]
    for pos, k in enumerate(ordered):
        con.execute("UPDATE stage_tags SET position=? WHERE key=?", (pos, k))
    return _tags_out(con)


# ------------------------------------------------------------------ sales (join codes across all courses)
WEEK = 7 * 86400


def _code_where(t: int, course_id: int | None, status: str, q: str):
    """SQL filter for the codes list. Status is worked out the same way as on the course's own code panel."""
    where, args = ["1=1"], []
    if course_id:
        where.append("j.course_id=?")
        args.append(course_id)
    used = "(j.max_uses IS NOT NULL AND j.uses>=j.max_uses)"
    expired = f"(j.expires_at IS NOT NULL AND j.expires_at<{int(t)})"
    if status == "active":
        where.append(f"j.revoked=0 AND NOT {used} AND NOT {expired}")
    elif status == "used":
        where.append(f"j.revoked=0 AND {used}")
    elif status == "expired":
        where.append(f"j.revoked=0 AND NOT {used} AND {expired}")
    elif status == "revoked":
        where.append("j.revoked=1")
    q = (q or "").strip()[:60]
    if q:
        like = f"%{q}%"
        where.append("(j.code LIKE ? OR j.note LIKE ? OR EXISTS (SELECT 1 FROM course_code_redemptions d JOIN users u ON u.id=d.user_id "
                     "WHERE d.code_id=j.id AND (u.display_name LIKE ? OR u.username LIKE ?)))")
        args += [like, like, like, like]
    return " AND ".join(where), args


def _codes_page(con, t, course_id, status, q, limit, offset):
    where, args = _code_where(t, course_id, status, q)
    total = con.execute(f"SELECT COUNT(*) FROM course_join_codes j WHERE {where}", args).fetchone()[0]
    rows = rows_to_list(con.execute(
        f"SELECT j.*, c.title AS course_title, c.icon AS course_icon, COALESCE(u.display_name, u.username) AS created_by_name "
        f"FROM course_join_codes j JOIN courses c ON c.id=j.course_id LEFT JOIN users u ON u.id=j.created_by "
        f"WHERE {where} ORDER BY j.id DESC LIMIT ? OFFSET ?", [*args, limit, offset]))
    if rows:
        marks = ",".join("?" * len(rows))
        used_by: dict[int, list] = {}
        for code_id, name, ts in con.execute(
                f"SELECT d.code_id, COALESCE(u.display_name, u.username), d.redeemed_at FROM course_code_redemptions d "
                f"JOIN users u ON u.id=d.user_id WHERE d.code_id IN ({marks}) ORDER BY d.redeemed_at", [r["id"] for r in rows]):
            used_by.setdefault(code_id, []).append({"name": name, "at": ts})
        from .courses import _code_status
        for r in rows:
            r["status"] = _code_status(r, t)
            r["used_by"] = used_by.get(r["id"], [])
    return total, rows


@router.get("/admin/sales")
def sales(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    """Everything about code sales at a glance: per course and in total, joins per week, the latest redemptions."""
    from .courses import _code_status
    t = now()
    courses = rows_to_list(con.execute(
        "SELECT c.id, c.title, c.icon, c.color, c.visibility, c.join_policy, c.price_text, c.buy_url, "
        "(SELECT COUNT(*) FROM course_members m WHERE m.course_id=c.id) AS members "
        "FROM courses c WHERE c.join_policy='code' OR COALESCE(c.price_text,'')!='' "
        "OR EXISTS (SELECT 1 FROM course_join_codes j WHERE j.course_id=c.id) "
        "ORDER BY CASE c.visibility WHEN 'featured' THEN 0 WHEN 'public' THEN 1 ELSE 2 END, c.position, c.id"))
    by_id = {}
    for c in courses:
        c.update({"codes": {"total": 0, "active": 0, "used": 0, "expired": 0, "revoked": 0}, "redeemed": 0,
                  "redeemed_30d": 0, "buyers": 0, "last_redeemed_at": None, "weeks": [0] * 8})
        by_id[c["id"]] = c
    total = {"courses": len(courses), "on_code": sum(1 for c in courses if c["join_policy"] == "code"),
             "codes": {"total": 0, "active": 0, "used": 0, "expired": 0, "revoked": 0},
             "redeemed": 0, "redeemed_30d": 0, "redeemed_7d": 0, "weeks": [0] * 8}
    for r in con.execute("SELECT * FROM course_join_codes").fetchall():
        st = _code_status(r, t)
        total["codes"]["total"] += 1
        total["codes"][st] += 1
        c = by_id.get(r["course_id"])
        if c:
            c["codes"]["total"] += 1
            c["codes"][st] += 1
    buyers: dict[int, set] = {}
    for cid, uid, ts in con.execute("SELECT j.course_id, d.user_id, d.redeemed_at FROM course_code_redemptions d "
                                    "JOIN course_join_codes j ON j.id=d.code_id"):
        ts = ts or 0
        w = (t - ts) // WEEK
        total["redeemed"] += 1
        total["redeemed_30d"] += ts >= t - 30 * 86400
        total["redeemed_7d"] += ts >= t - WEEK
        if 0 <= w < 8:
            total["weeks"][7 - w] += 1
        c = by_id.get(cid)
        if not c:
            continue
        c["redeemed"] += 1
        c["redeemed_30d"] += ts >= t - 30 * 86400
        c["last_redeemed_at"] = max(c["last_redeemed_at"] or 0, ts) or None
        if 0 <= w < 8:
            c["weeks"][7 - w] += 1
        buyers.setdefault(cid, set()).add(uid)
    for cid, s in buyers.items():
        by_id[cid]["buyers"] = len(s)
    recent = rows_to_list(con.execute(
        "SELECT d.redeemed_at, j.code, j.note, c.id AS course_id, c.title AS course_title, c.icon AS course_icon, "
        "u.id AS user_id, COALESCE(u.display_name, u.username) AS name, u.avatar "
        "FROM course_code_redemptions d JOIN course_join_codes j ON j.id=d.code_id JOIN courses c ON c.id=j.course_id "
        "JOIN users u ON u.id=d.user_id ORDER BY d.redeemed_at DESC LIMIT 15"))
    return {"total": total, "courses": courses, "recent": recent}


@router.get("/admin/codes")
def all_codes(course_id: int | None = None, status: str = "", q: str = "", limit: int = 100, offset: int = 0,
              admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    """Join codes across every course, newest first, with filters."""
    limit = max(1, min(int(limit), 500))
    total, rows = _codes_page(con, now(), course_id, status, q, limit, max(0, int(offset)))
    return {"total": total, "codes": rows}


@router.get("/admin/codes.csv")
def all_codes_csv(course_id: int | None = None, status: str = "", q: str = "",
                  admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    import csv
    import io
    from datetime import datetime, timezone
    from fastapi.responses import Response
    _, rows = _codes_page(con, now(), course_id, status, q, 20000, 0)
    safe = lambda v: "'" + v if (v or "")[:1] in ("=", "+", "-", "@") else (v or "")  # noqa: E731 — no spreadsheet formulas
    fmt = lambda ts: datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d") if ts else ""  # noqa: E731
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["course", "code", "note", "status", "uses", "max_uses", "expires", "created", "used_by", "first_used"])
    for r in rows:
        w.writerow([safe(r["course_title"]), r["code"], safe(r["note"]), r["status"], r["uses"], r["max_uses"] or "",
                    fmt(r["expires_at"]), fmt(r["created_at"]), safe("; ".join(x["name"] for x in r["used_by"])),
                    fmt(r["used_by"][0]["at"]) if r["used_by"] else ""])
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="comed-codes.csv"'})
