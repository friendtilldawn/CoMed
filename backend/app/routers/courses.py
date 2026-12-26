"""Courses: create, discover, join/leave, share progress, copy, and leaderboards."""
import uuid
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import (
    dumps, get_current_user, index_card, index_item, next_position, strip_markdown, study_date, today_date,
    user_settings, user_tz,
)
from ..db import get_db, now, rows_to_list
import secrets

from ..perms import (
    JOIN_POLICIES, VISIBILITIES, can_copy, can_edit, can_view, is_course_manager, perms_dict, enroll, get_course, is_listed, is_member, join_policy, require_edit,
    require_view,
)
from ..scheduler import MATURE_STABILITY

router = APIRouter(prefix="/api")

# XP: 1–3 per answer by grade (Again=1, Hard=2, Good/Easy=3), +5 the first time a card is learned,
# +1 per correct drill answer.
XP_SQL = ("SUM(CASE WHEN l.mode='drill' THEN (CASE WHEN l.rating>1 THEN 1 ELSE 0 END) "
          "ELSE (CASE l.rating WHEN 1 THEN 1 WHEN 2 THEN 2 ELSE 3 END) + (CASE WHEN l.was_new=1 THEN 5 ELSE 0 END) END)")

COURSE_SELECT = """
SELECT c.*, u.display_name AS owner_name, u.username AS owner_username, u.is_admin AS owner_is_admin,
  (SELECT COUNT(*) FROM systems s WHERE s.course_id=c.id) AS systems_count,
  (SELECT COUNT(*) FROM topics t JOIN systems s ON s.id=t.system_id WHERE s.course_id=c.id) AS topics_count,
  (SELECT COUNT(*) FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id WHERE s.course_id=c.id) AS cards_count,
  (SELECT COUNT(*) FROM course_members m WHERE m.course_id=c.id) AS members_count,
  (SELECT COUNT(*) FROM card_progress p JOIN cards k ON k.id=p.card_id JOIN topics t ON t.id=k.topic_id
     JOIN systems s ON s.id=t.system_id WHERE s.course_id=c.id AND p.user_id=:uid AND p.state!='new') AS my_learned,
  me.joined_at AS joined_at, COALESCE(me.share_progress, 0) AS share_progress,
  (SELECT COUNT(*) FROM course_join_codes j WHERE j.course_id=c.id AND j.revoked=0
     AND (j.max_uses IS NULL OR j.uses < j.max_uses) AND (j.expires_at IS NULL OR j.expires_at > CAST(strftime('%s','now') AS INTEGER))) AS join_codes_active
FROM courses c
LEFT JOIN users u ON u.id=c.owner_id
LEFT JOIN course_members me ON me.course_id=c.id AND me.user_id=:uid
"""


def _view(con, user, row, active_id=None) -> dict:
    d = dict(row)
    d["is_owner"] = row["owner_id"] == user["id"]
    d["joined"] = row["joined_at"] is not None
    d["share_progress"] = bool(row["share_progress"])
    d["perms"] = perms_dict(con, user, row)
    d["can_edit"] = d["perms"]["cards"]
    d["can_manage_perms"] = is_course_manager(user, row)
    d["join_policy"] = join_policy(row)
    d["can_manage_joining"] = _can_manage(user, row)
    d["can_copy"] = d["perms"]["copy"]
    d.pop("join_code", None)
    if not d["can_manage_joining"]:
        d.pop("join_codes_active", None)
    # Listed but needs a code / is closed, and this person isn't in it yet.
    d["locked"] = d["join_policy"] != "open" and not d["joined"] and not d["is_owner"] and not user["is_admin"] \
        and not any(d["perms"].values())
    d["active"] = active_id == row["id"]
    d["owner_name"] = row["owner_name"] or "—"
    return d


def _can_manage(user, course) -> bool:
    """Who may change visibility and joining rules: admins; owners of non-featured courses."""
    if course["visibility"] == "featured":
        return bool(user["is_admin"])
    return bool(user["is_admin"] or course["owner_id"] == user["id"])


def _active(con, user):
    from .content import active_course_id
    return active_course_id(con, user)


def _fetch(con, user, where: str, args: dict, order="c.position, c.id"):
    return con.execute(f"{COURSE_SELECT} WHERE {where} ORDER BY {order}", {"uid": user["id"], **args}).fetchall()


class CourseIn(BaseModel):
    title: str | None = None
    description: str | None = None
    icon: str | None = None
    color: str | None = None
    visibility: str | None = None
    auto_enroll: bool | None = None
    join_policy: str | None = None
    new_join_code: bool | None = None  # make a fresh code (old one stops working)
    price_text: str | None = None
    buy_url: str | None = None           # https://…, mailto:…, or a phone number (becomes a WhatsApp link)
    buy_label: str | None = None
    sales_pitch: str | None = None


class JoinIn(BaseModel):
    code: str | None = None


class FlagIn(BaseModel):
    value: bool = True


@router.get("/courses")
def my_courses(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    active = _active(con, user)
    # The person's own order (Discover → Joined → Arrange) first; courses joined after that follow,
    # featured ones first.
    rows = _fetch(con, user, "me.user_id IS NOT NULL", {},
                  "me.position IS NULL, me.position, CASE c.visibility WHEN 'featured' THEN 0 ELSE 1 END, "
                  "CASE c.visibility WHEN 'featured' THEN c.position END, me.joined_at, c.id")
    return [_view(con, user, r, active) for r in rows]


class OrderIn(BaseModel):
    ids: list[int]


@router.put("/courses/my-order")
def my_order(data: OrderIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Each person orders their own joined courses. Featured and community order is set by admins."""
    joined = [r[0] for r in con.execute("SELECT course_id FROM course_members WHERE user_id=?", (user["id"],))]
    ordered = [i for i in dict.fromkeys(data.ids) if i in joined][:500]
    con.execute("UPDATE course_members SET position=NULL WHERE user_id=?", (user["id"],))
    for pos, cid in enumerate(ordered):
        con.execute("UPDATE course_members SET position=? WHERE user_id=? AND course_id=?", (pos, user["id"], cid))
    return {"ok": True, "ids": ordered}


@router.get("/courses/discover")
def discover(q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    active = _active(con, user)
    like = f"%{q.strip()}%"
    search = " AND (c.title LIKE :q OR c.description LIKE :q OR u.display_name LIKE :q)" if q.strip() else ""
    featured = _fetch(con, user, "c.visibility='featured'" + search, {"q": like})
    from .auth_routes import site_settings
    manual = site_settings(con)["community_order"] == "manual"
    community = _fetch(con, user, "c.visibility='public'" + search, {"q": like},
                       "c.position, c.id" if manual else "members_count DESC, c.updated_at DESC")
    from .admin import categories
    return {"featured": [_view(con, user, r, active) for r in featured],
            "community": [_view(con, user, r, active) for r in community],
            "community_order": "manual" if manual else "popular",
            "categories": [{k: g[k] for k in ("id", "name_id", "name_en")} for g in categories(con)]}


@router.post("/courses")
def create_course(data: CourseIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    title = (data.title or "").strip()
    if not title:
        raise HTTPException(400, "name_required")
    cid = con.execute(
        "INSERT INTO courses(title, description, icon, color, owner_id, visibility, position, created_at, updated_at)"
        " VALUES (?,?,?,?,?, 'private', ?, ?, ?)",
        (title[:120], data.description or "", data.icon or "📚", data.color or "#0E6B66", user["id"],
         next_position(con, "courses", "1=1", ()), now(), now()),
    ).lastrowid
    enroll(con, user["id"], cid)
    return {"id": cid}


@router.get("/courses/{course_id}")
def get_course_detail(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = get_course(con, course_id)
    from .content import list_systems
    if not can_view(con, user, c):
        if not is_listed(c):
            raise HTTPException(404, "not_found")
        # Code-only or closed: a preview of the structure (topics, roadmap sizes, how much material), no content.
        row = _fetch(con, user, "c.id=:cid", {"cid": course_id})[0]
        d = _view(con, user, row, _active(con, user))
        d["preview"] = True
        d["systems"] = list_systems(course_id=course_id, all=False, user=user, con=con)
        d["materials"] = {k: con.execute(f"SELECT COUNT(*) FROM {table} WHERE course_id=? AND private_to IS NULL", (course_id,)).fetchone()[0]
                          for k, table in (("notes", "notes"), ("guidelines", "resources"), ("videos", "videos"))}
        d["quiz_questions"] = con.execute("SELECT COUNT(*) FROM questions q JOIN quiz_sets s ON s.id=q.set_id WHERE s.course_id=?",
                                          (course_id,)).fetchone()[0]
        d["free"] = _free_counts(con, course_id)
        return d
    row = _fetch(con, user, "c.id=:cid", {"cid": course_id})[0]
    d = _view(con, user, row, _active(con, user))
    d["systems"] = list_systems(course_id=course_id, all=False, user=user, con=con)
    d["materials"] = {k: con.execute(f"SELECT COUNT(*) FROM {table} WHERE course_id=? AND (private_to IS NULL OR private_to=?)",
                                     (course_id, user["id"])).fetchone()[0]
                      for k, table in (("notes", "notes"), ("guidelines", "resources"), ("videos", "videos"))}
    d["free"] = _free_counts(con, course_id)
    return d


def _free_counts(con, course_id) -> dict:
    """What an editor opened to people previewing the course (free topics, subtopics, quiz topics)."""
    return {
        "topics": con.execute("SELECT COUNT(*) FROM systems WHERE course_id=? AND free_preview=1", (course_id,)).fetchone()[0],
        "subtopics": con.execute("SELECT COUNT(*) FROM topics t JOIN systems s ON s.id=t.system_id "
                                 "WHERE s.course_id=? AND (t.free_preview=1 OR s.free_preview=1)", (course_id,)).fetchone()[0],
        "quiz": con.execute("SELECT COUNT(*) FROM quiz_sets WHERE course_id=? AND free_preview=1 AND endless_only=0", (course_id,)).fetchone()[0],
    }


@router.patch("/courses/{course_id}")
def update_course(course_id: int, data: CourseIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = require_view(con, user, course_id)
    if not is_course_manager(user, c):
        raise HTTPException(403, "forbidden")
    for f in ("title", "description", "icon", "color"):
        v = getattr(data, f)
        if v is not None:
            if f == "title" and not v.strip():
                raise HTTPException(400, "name_required")
            con.execute(f"UPDATE courses SET {f}=? WHERE id=?", (v.strip() if f != "description" else v, course_id))
    if data.visibility is not None:
        if data.visibility not in VISIBILITIES:
            raise HTTPException(400, "invalid_visibility")
        is_owner = c["owner_id"] == user["id"]
        if data.visibility == "featured" or c["visibility"] == "featured":
            if not user["is_admin"]:
                raise HTTPException(403, "forbidden")
        elif not (is_owner or user["is_admin"]):
            raise HTTPException(403, "forbidden")
        con.execute("UPDATE courses SET visibility=? WHERE id=?", (data.visibility, course_id))
        if data.visibility != c["visibility"] and data.visibility in ("featured", "public"):
            # newly listed courses go to the end of the admin-set order
            last = con.execute("SELECT COALESCE(MAX(position), -1) FROM courses WHERE visibility=? AND id!=?",
                               (data.visibility, course_id)).fetchone()[0]
            con.execute("UPDATE courses SET position=? WHERE id=?", (last + 1, course_id))
        if data.visibility != "featured":
            con.execute("UPDATE courses SET auto_enroll=0 WHERE id=?", (course_id,))
    if data.join_policy is not None or data.new_join_code:
        c = get_course(con, course_id)
        if not _can_manage(user, c):
            raise HTTPException(403, "forbidden")
        policy = data.join_policy if data.join_policy is not None else join_policy(c)
        if policy not in JOIN_POLICIES:
            raise HTTPException(400, "invalid_join_policy")
        con.execute("UPDATE courses SET join_policy=? WHERE id=?", (policy, course_id))
        if policy == "code" and data.new_join_code:
            # Old shared (unlimited) codes stop working; a new one takes their place.
            con.execute("UPDATE course_join_codes SET revoked=1 WHERE course_id=? AND max_uses IS NULL", (course_id,))
            _create_codes(con, course_id, user["id"], max_uses=None, expires_days=None)
        elif policy == "code" and not _active_codes(con, course_id):
            _create_codes(con, course_id, user["id"], max_uses=None, expires_days=None)
    sales = {k: getattr(data, k) for k in ("price_text", "buy_url", "buy_label", "sales_pitch") if getattr(data, k) is not None}
    if sales:
        if not _can_manage(user, get_course(con, course_id)):
            raise HTTPException(403, "forbidden")
        if "buy_url" in sales:
            sales["buy_url"] = _clean_buy_url(sales["buy_url"], c["title"])
        limits = {"price_text": 60, "buy_label": 40, "sales_pitch": 4000}
        for k, v in sales.items():
            v = (v or "").strip()[:limits.get(k, 600)]
            con.execute(f"UPDATE courses SET {k}=? WHERE id=?", (v or None, course_id))
    if data.auto_enroll is not None:
        if not user["is_admin"]:
            raise HTTPException(403, "forbidden")
        con.execute("UPDATE courses SET auto_enroll=? WHERE id=?", (int(data.auto_enroll), course_id))
        if data.auto_enroll:
            # Respect each person's "share my progress" default (on unless they turned it off).
            con.execute(
                "INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) "
                "SELECT id, ?, ?, CASE WHEN json_valid(settings) AND json_extract(settings, '$.share_progress_default') = 0 "
                "THEN 0 ELSE 1 END FROM users", (course_id, now()))
    con.execute("UPDATE courses SET updated_at=? WHERE id=?", (now(), course_id))
    return {"ok": True}


@router.delete("/courses/{course_id}")
def delete_course(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = require_view(con, user, course_id)
    if not (user["is_admin"] or c["owner_id"] == user["id"]):
        raise HTTPException(403, "forbidden")
    from .content import _purge_search_for
    _purge_search_for(con, "course", course_id)
    con.execute("DELETE FROM courses WHERE id=?", (course_id,))
    return {"ok": True}


@router.post("/courses/{course_id}/join")
def join(course_id: int, data: JoinIn | None = None, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = get_course(con, course_id)
    if not is_member(con, user, course_id) and not can_view(con, user, c):
        if not is_listed(c):
            raise HTTPException(404, "not_found")
        policy = join_policy(c)
        if policy == "closed":
            raise HTTPException(403, "join_closed")
        given = _norm_code(data.code if data else None)
        if not given:
            raise HTTPException(403, "join_code_required")
        _redeem_guarded(con, user, given, course_id)
    enroll(con, user["id"], course_id, share=user_settings(user).get("share_progress_default"))
    return {"ok": True}


# ------------------------------------------------------------------ join codes
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I/L


def _clean_buy_url(v: str, title: str) -> str:
    """Only links that open somewhere safe: http(s), mailto, or a phone number turned into a WhatsApp chat."""
    import re
    from urllib.parse import quote
    v = (v or "").strip()
    if not v:
        return ""
    digits = re.sub(r"[\s\-().]", "", v)
    if re.fullmatch(r"\+?\d{8,15}", digits):
        num = digits.lstrip("+")
        if num.startswith("0"):
            num = "62" + num[1:]  # Indonesian local number
        return f"https://wa.me/{num}?text=" + quote(f"Halo, saya mau beli kode akses kursus \"{title}\" di CoMed.")
    if re.match(r"(?i)^(https?://|mailto:)[^\s<>\"']+$", v):
        return v[:600]
    raise HTTPException(400, "invalid_buy_url")


class CodesIn(BaseModel):
    note: str = ""
    max_uses: int | None = 1      # None or 0 = no limit
    expires_days: int | None = 7  # None or 0 = never
    count: int = 1                # make several at once (e.g. one single-use code per student)


def _norm_code(code) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def _active_codes(con, course_id) -> int:
    return con.execute(
        "SELECT COUNT(*) FROM course_join_codes WHERE course_id=? AND revoked=0 AND (max_uses IS NULL OR uses<max_uses) "
        "AND (expires_at IS NULL OR expires_at>?)", (course_id, now())).fetchone()[0]


def _create_codes(con, course_id, user_id, max_uses=1, expires_days=7, note="", count=1) -> list[str]:
    max_uses = None if not max_uses else max(1, min(1000, int(max_uses)))
    expires = now() + int(expires_days) * 86400 if expires_days else None
    made = []
    for _ in range(max(1, min(200, int(count or 1)))):
        for _try in range(20):
            raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
            code = f"{raw[:4]}-{raw[4:]}"
            if not con.execute("SELECT 1 FROM course_join_codes WHERE REPLACE(code,'-','')=?", (raw,)).fetchone():
                break
        con.execute("INSERT INTO course_join_codes(course_id, code, note, created_by, created_at, expires_at, max_uses) "
                    "VALUES (?,?,?,?,?,?,?)", (course_id, code, (note or "").strip()[:80], user_id, now(), expires, max_uses))
        made.append(code)
    return made


def _find_code(con, given, course_id=None):
    row = con.execute("SELECT * FROM course_join_codes WHERE REPLACE(code,'-','')=?", (given,)).fetchone()
    if not row or (course_id is not None and row["course_id"] != course_id):
        raise HTTPException(403, "join_code_wrong")
    return row


def _redeem_guarded(con, user, given, course_id):
    """Look up and use a code; 20 wrong codes an hour per person is the limit (stops guessing)."""
    from ..throttle import check, hit
    check("join-code", user["id"], limit=20, window=3600)
    try:
        _redeem(con, user, _find_code(con, given, course_id))
    except HTTPException:
        hit("join-code", user["id"])
        raise


def _redeem(con, user, code):
    """Uses up one go of a join code (once per person), or says why it can't be used."""
    if con.execute("SELECT 1 FROM course_code_redemptions WHERE code_id=? AND user_id=?", (code["id"], user["id"])).fetchone():
        return  # rejoining with the same code doesn't use it up again
    if code["revoked"]:
        raise HTTPException(403, "join_code_wrong")
    if code["expires_at"] and code["expires_at"] < now():
        raise HTTPException(403, "join_code_expired")
    cur = con.execute("UPDATE course_join_codes SET uses=uses+1 WHERE id=? AND revoked=0 AND (max_uses IS NULL OR uses<max_uses)",
                      (code["id"],))
    if not cur.rowcount:
        raise HTTPException(403, "join_code_used")
    con.execute("INSERT OR IGNORE INTO course_code_redemptions(code_id, user_id, redeemed_at) VALUES (?,?,?)",
                (code["id"], user["id"], now()))


def _code_status(r, t):
    if r["revoked"]:
        return "revoked"
    if r["max_uses"] is not None and r["uses"] >= r["max_uses"]:
        return "used"
    if r["expires_at"] and r["expires_at"] < t:
        return "expired"
    return "active"


def _manageable(con, user, course_id):
    """Join codes: whoever runs the course, or anyone granted "members"."""
    c = get_course(con, course_id)
    if not (_can_manage(user, c) or can_edit(con, user, c, "members")):
        raise HTTPException(403, "forbidden")
    return c


@router.get("/courses/{course_id}/join-codes")
def list_join_codes(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _manageable(con, user, course_id)
    rows = rows_to_list(con.execute(
        "SELECT j.*, u.display_name AS created_by_name FROM course_join_codes j LEFT JOIN users u ON u.id=j.created_by "
        "WHERE j.course_id=? ORDER BY j.id DESC LIMIT 300", (course_id,)))
    t = now()
    for r in rows:
        r["used_by"] = [x[0] for x in con.execute(
            "SELECT COALESCE(u.display_name, u.username) FROM course_code_redemptions r JOIN users u ON u.id=r.user_id "
            "WHERE r.code_id=? ORDER BY r.redeemed_at", (r["id"],))]
        r["status"] = _code_status(r, t)
    return rows


@router.get("/courses/{course_id}/join-codes/summary")
def join_code_summary(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """For selling: how many codes exist, how many were redeemed, and joins per week (last 8 weeks)."""
    _manageable(con, user, course_id)
    t = now()
    rows = con.execute("SELECT * FROM course_join_codes WHERE course_id=?", (course_id,)).fetchall()
    st = {"total": len(rows), "active": 0, "used": 0, "expired": 0, "revoked": 0}
    for r in rows:
        st[_code_status(r, t)] += 1
    red = con.execute("SELECT r.redeemed_at FROM course_code_redemptions r JOIN course_join_codes j ON j.id=r.code_id "
                      "WHERE j.course_id=? ORDER BY r.redeemed_at", (course_id,)).fetchall()
    weeks = [0] * 8
    for (ts,) in red:
        w = (t - ts) // (7 * 86400)
        if 0 <= w < 8:
            weeks[7 - w] += 1
    return {**st, "redeemed": len(red), "weeks": weeks}


@router.get("/courses/{course_id}/join-codes.csv")
def join_codes_csv(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """All codes as a spreadsheet, e.g. to send one to each buyer."""
    import csv
    import io
    from fastapi.responses import Response
    c = _manageable(con, user, course_id)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["code", "note", "status", "uses", "max_uses", "expires", "created", "used_by"])
    t = now()
    for r in con.execute("SELECT * FROM course_join_codes WHERE course_id=? ORDER BY id", (course_id,)).fetchall():
        used_by = "; ".join(x[0] for x in con.execute(
            "SELECT COALESCE(u.display_name, u.username) FROM course_code_redemptions d JOIN users u ON u.id=d.user_id "
            "WHERE d.code_id=? ORDER BY d.redeemed_at", (r["id"],)))
        fmt = lambda ts: datetime.utcfromtimestamp(ts).strftime("%Y-%m-%d") if ts else ""  # noqa: E731
        note = r["note"] or ""
        if note[:1] in ("=", "+", "-", "@"):
            note = "'" + note  # never let a spreadsheet run a formula from a note
        w.writerow([r["code"], note, _code_status(r, t), r["uses"], r["max_uses"] or "", fmt(r["expires_at"]), fmt(r["created_at"]), used_by])
    name = "".join(ch for ch in c["title"] if ch.isalnum() or ch in " -_").strip().replace(" ", "-") or "course"
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="codes-{name}.csv"'})


@router.post("/courses/{course_id}/join-codes")
def create_join_codes(course_id: int, data: CodesIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _manageable(con, user, course_id)
    codes = _create_codes(con, course_id, user["id"], data.max_uses, data.expires_days, data.note, data.count)
    if join_policy(c) != "code" and c["visibility"] != "private":
        # Making codes means you want people to join with them.
        con.execute("UPDATE courses SET join_policy='code' WHERE id=?", (course_id,))
    return {"codes": codes}


@router.delete("/join-codes/{code_id}")
def revoke_join_code(code_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    row = con.execute("SELECT * FROM course_join_codes WHERE id=?", (code_id,)).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    _manageable(con, user, row["course_id"])
    if row["uses"] == 0:
        con.execute("DELETE FROM course_join_codes WHERE id=?", (code_id,))
    else:
        con.execute("UPDATE course_join_codes SET revoked=1 WHERE id=?", (code_id,))
    return {"ok": True}


@router.post("/join-by-code")
def join_by_code(data: JoinIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Join whichever course a code belongs to, without finding the course first."""
    given = _norm_code(data.code)
    if not given:
        raise HTTPException(400, "join_code_required")
    from ..throttle import check, hit
    check("join-code", user["id"], limit=20, window=3600)
    try:
        code = _find_code(con, given)
    except HTTPException:
        hit("join-code", user["id"])
        raise
    c = get_course(con, code["course_id"])
    if not is_member(con, user, c["id"]):
        if c["visibility"] == "private" or join_policy(c) == "closed":
            raise HTTPException(403, "join_code_wrong")
        _redeem(con, user, code)
        enroll(con, user["id"], c["id"], share=user_settings(user).get("share_progress_default"))
    return {"ok": True, "course": {"id": c["id"], "title": c["title"], "icon": c["icon"]}}


@router.get("/courses/{course_id}/materials")
def course_materials(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Everything to read or watch in a course: course-wide items first, then each subtopic's (and its topics').
    Someone previewing a code-only course gets only the items an editor made free."""
    from ..perms import can_preview
    c = get_course(con, course_id)
    previewing = not can_view(con, user, c)
    if previewing and not can_preview(con, user, c):
        raise HTTPException(404, "not_found")
    ctx = ("s.name AS system_name, s.icon AS system_icon, s.position AS system_pos, t.name AS topic_name "
           "LEFT JOIN systems s ON s.id=x.system_id LEFT JOIN topics t ON t.id=x.topic_id")
    sel, joins = ctx.split(" LEFT JOIN ", 1)
    order = "ORDER BY x.system_id IS NOT NULL, s.position, x.system_id, x.topic_id IS NOT NULL, t.position, {pos} x.id"

    free = ("AND ((x.topic_id IS NOT NULL AND (t.free_preview=1 OR s.free_preview=1)) "
            "OR (x.topic_id IS NULL AND x.system_id IS NOT NULL AND s.free_preview=1)) ") if previewing else ""

    def q(table, cols, pos=""):
        return rows_to_list(con.execute(
            f"SELECT {cols}, {sel} FROM {table} x LEFT JOIN {joins} WHERE x.course_id=? AND (x.private_to IS NULL OR x.private_to=?) {free}"
            + order.format(pos=pos), (course_id, None if previewing else user["id"])))
    if previewing:
        return {"preview": True, "can_edit": False, "perms": {p: False for p in perms_dict(con, user, c)},
                "notes": q("notes", "x.id, x.kind, x.title, x.updated_at, LENGTH(x.body) AS length, x.file_orig, x.private_to, x.system_id, x.topic_id"),
                "resources": q("resources", "x.*", "x.position,"), "videos": q("videos", "x.*", "x.position,")}
    return {
        "can_edit": can_edit(con, user, c),
        "perms": perms_dict(con, user, c),
        "notes": q("notes", "x.id, x.kind, x.title, x.updated_at, LENGTH(x.body) AS length, x.file_orig, x.private_to, x.system_id, x.topic_id"),
        "resources": q("resources", "x.*", "x.position,"),
        "videos": q("videos", "x.*", "x.position,"),
    }


@router.post("/courses/{course_id}/leave")
def leave(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = require_view(con, user, course_id)
    if c["owner_id"] == user["id"]:
        raise HTTPException(400, "owner_cannot_leave")
    con.execute("DELETE FROM course_members WHERE user_id=? AND course_id=?", (user["id"], course_id))
    return {"ok": True}


@router.post("/courses/{course_id}/share")
def share_progress(course_id: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_id)
    if not is_member(con, user, course_id):
        enroll(con, user["id"], course_id)
    con.execute("UPDATE course_members SET share_progress=? WHERE user_id=? AND course_id=?",
                (int(data.value), user["id"], course_id))
    return {"ok": True}


@router.post("/courses/{course_id}/activate")
def activate(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_id)
    if not is_member(con, user, course_id):
        enroll(con, user["id"], course_id, share=user_settings(user).get("share_progress_default"))
    s = user_settings(user)
    s["active_course_id"] = course_id
    con.execute("UPDATE users SET settings=? WHERE id=?", (dumps(s), user["id"]))
    return {"ok": True}


# ------------------------------------------------------------------ copy ("make my own editable version")
@router.post("/courses/{course_id}/copy")
def copy_course(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    src = require_view(con, user, course_id)
    if not can_copy(con, user, src):
        raise HTTPException(403, "forbidden")
    t = now()
    suffix = " (salinan)" if user["lang"] == "id" else " (copy)"
    new_id = con.execute(
        "INSERT INTO courses(title, description, icon, color, owner_id, visibility, copied_from, position, created_at, updated_at)"
        " VALUES (?,?,?,?,?, 'private', ?, ?, ?, ?)",
        ((src["title"] + suffix)[:120], src["description"], src["icon"], src["color"], user["id"], course_id,
         next_position(con, "courses", "1=1", ()), t, t),
    ).lastrowid
    enroll(con, user["id"], new_id)
    _copy_attachments(con, None, None, None, None, t, src_course=course_id, course=new_id)
    group_map: dict[str, str] = {}
    for s in con.execute("SELECT * FROM systems WHERE course_id=? ORDER BY position, id", (course_id,)).fetchall():
        sid = con.execute(
            "INSERT INTO systems(course_id, name, name_en, icon, color, position, description, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (new_id, s["name"], s["name_en"], s["icon"], s["color"], s["position"], s["description"], t)).lastrowid
        _copy_attachments(con, s["id"], None, sid, None, t)
        for tp in con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (s["id"],)).fetchall():
            tid = con.execute(
                "INSERT INTO topics(system_id, name, name_en, unit, kind, position, description, created_at) VALUES (?,?,?,?,?,?,?,?)",
                (sid, tp["name"], tp["name_en"], tp["unit"], tp["kind"], tp["position"], tp["description"], t)).lastrowid
            index_item(con, "topic", tid, f"{tp['name']} {tp['name_en'] or ''}", tp["description"] or "")
            _copy_attachments(con, s["id"], tp["id"], sid, tid, t)
            for c in con.execute("SELECT * FROM cards WHERE topic_id=? ORDER BY position, id", (tp["id"],)).fetchall():
                g = None
                if c["group_id"]:
                    g = group_map.setdefault(c["group_id"], uuid.uuid4().hex)
                cid = con.execute(
                    "INSERT INTO cards(topic_id, type, format, front, back, extra, back_has_front, cloze_ord, group_id, category, tags,"
                    " position, source, anki_guid, anki_ord, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (tid, c["type"], c["format"], c["front"], c["back"], c["extra"], c["back_has_front"], c["cloze_ord"], g,
                     c["category"], c["tags"], c["position"], c["source"], c["anki_guid"], c["anki_ord"], t, t)).lastrowid
                index_card(con, con.execute("SELECT * FROM cards WHERE id=?", (cid,)).fetchone())
    return {"id": new_id}


def _copy_attachments(con, src_sid, src_tid, sid, tid, t, src_course=None, course=None):
    if src_course is not None:  # course-wide items (no subtopic)
        cond, args = "course_id=? AND system_id IS NULL", (src_course,)
    else:
        cond, args = ("system_id=? AND topic_id IS NULL", (src_sid,)) if src_tid is None else ("topic_id=?", (src_tid,))
    cond += " AND private_to IS NULL"  # personal items stay with their owner
    for n in con.execute(f"SELECT * FROM notes WHERE {cond}", args).fetchall():
        nid = con.execute("INSERT INTO notes(course_id, system_id, topic_id, kind, title, body, updated_at, file_name, file_orig) VALUES (?,?,?,?,?,?,?,?,?)",
                          (course, sid, tid, n["kind"], n["title"], n["body"], t, n["file_name"], n["file_orig"])).lastrowid
        index_item(con, "note", nid, n["title"] or "", strip_markdown(n["body"]))
    for r in con.execute(f"SELECT * FROM resources WHERE {cond}", args).fetchall():
        rid = con.execute(
            "INSERT INTO resources(course_id, system_id, topic_id, kind, title, organization, year, url, file_name, file_orig, description, position, created_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (course, sid, tid, r["kind"], r["title"], r["organization"], r["year"], r["url"], r["file_name"], r["file_orig"],
             r["description"], r["position"], t)).lastrowid
        index_item(con, "resource", rid, r["title"], f"{r['organization'] or ''} {r['description'] or ''}")
    for v in con.execute(f"SELECT * FROM videos WHERE {cond}", args).fetchall():
        vid = con.execute(
            "INSERT INTO videos(course_id, system_id, topic_id, title, url, video_id, list_id, start_seconds, channel, description, position, created_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (course, sid, tid, v["title"], v["url"], v["video_id"], v["list_id"], v["start_seconds"], v["channel"], v["description"],
             v["position"], t)).lastrowid
        index_item(con, "video", vid, v["title"], f"{v['channel'] or ''} {v['description'] or ''}")


# ------------------------------------------------------------------ leaderboard
def _week_start_ts(settings) -> int:
    tz = user_tz(settings)
    local = datetime.now(tz)
    monday = (local - timedelta(days=local.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(monday.timestamp())


_PROG_CACHE: dict = {}


@router.get("/courses/{course_id}/leaderboard")
def leaderboard(course_id: int, period: str = "week", sort: str = "xp", board: str = "learn", user=Depends(get_current_user),
                con=Depends(get_db, scope="function")):
    """board: learn (flashcard XP), quiz (best stars per quiz topic) or overall
    (1 per card answer + 10 per star + 1 per study minute)."""
    board = board if board in ("learn", "quiz", "overall") else "learn"
    from .auth_routes import site_settings
    require_view(con, user, course_id)
    if not site_settings(con)["leaderboards"]:
        return {"enabled": False, "rows": [], "me": None}
    settings = user_settings(user)
    since = _week_start_ts(settings) if period == "week" else 0
    members = con.execute(
        "SELECT m.user_id, m.share_progress, u.display_name, u.username, u.avatar, u.stage FROM course_members m JOIN users u ON u.id=m.user_id "
        "WHERE m.course_id=?", (course_id,)).fetchall()
    visible = [m for m in members if m["share_progress"] or m["user_id"] == user["id"]]
    ids = [m["user_id"] for m in visible]
    if not ids:
        return {"enabled": True, "period": period, "rows": [], "me": None, "members": len(members), "shared": 0}
    ph = ",".join("?" * len(ids))
    course_join = ("JOIN cards k ON k.id={col} JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id "
                   "AND s.course_id=?")
    xp = {r[0]: (r[1] or 0, r[2]) for r in con.execute(
        f"SELECT l.user_id, {XP_SQL}, COUNT(*) FROM review_log l {course_join.format(col='l.card_id')} "
        f"WHERE l.user_id IN ({ph}) AND l.reviewed_at >= ? GROUP BY l.user_id", (course_id, *ids, since))}
    # Cards learned / mature per person: the heaviest part on a big course, and it changes slowly,
    # so it's kept for a minute (the board is opened often, from several places).
    key = (course_id, tuple(sorted(ids)))
    hit = _PROG_CACHE.get(key)
    if hit and hit[0] > now() - 60:
        prog = hit[1]
    else:
        prog = {r[0]: (r[1] or 0, r[2] or 0) for r in con.execute(
            f"SELECT p.user_id, SUM(CASE WHEN p.state!='new' THEN 1 ELSE 0 END), "
            f"SUM(CASE WHEN p.state='review' AND p.stability>={MATURE_STABILITY} THEN 1 ELSE 0 END) "
            f"FROM card_progress p {course_join.format(col='p.card_id')} WHERE p.user_id IN ({ph}) GROUP BY p.user_id",
            (course_id, *ids))}
        if len(_PROG_CACHE) > 200:
            _PROG_CACHE.clear()
        _PROG_CACHE[key] = (now(), prog)
    days: dict[int, set] = {i: set() for i in ids}
    # Distinct study days per person, worked out in SQL (reading every answer row was the slow part).
    # (study_time already has one row per person, day and course, so this stays small at any size)
    first_day = (date.fromisoformat(today_date(settings)) - timedelta(days=400)).isoformat()
    for uid, d in con.execute(
            f"SELECT DISTINCT user_id, day FROM study_time WHERE course_id=? AND user_id IN ({ph}) AND day>=?",
            (course_id, *ids, first_day)):
        days[uid].add(d)
    total_cards = con.execute(
        "SELECT COUNT(*) FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id WHERE s.course_id=?",
        (course_id,)).fetchone()[0]
    since_day = datetime.fromtimestamp(since, user_tz(settings)).date().isoformat() if since else "0000"
    secs = {r[0]: r[1] or 0 for r in con.execute(
        f"SELECT user_id, SUM(seconds) FROM study_time WHERE course_id=? AND user_id IN ({ph}) AND day>=? GROUP BY user_id",
        (course_id, *ids, since_day))}

    # Quiz: each topic's best run (in the period) counts; accuracy breaks ties.
    stars: dict[int, list] = {i: [0, 0, 0, 0] for i in ids}  # stars, correct, total, topics
    for r in con.execute(
            f"SELECT r.user_id, r.set_id, MAX(r.stars) AS st, MAX(r.correct * 1.0 / MAX(r.total, 1)) AS acc, MAX(r.total) AS n "
            f"FROM quiz_runs r JOIN quiz_sets q ON q.id=r.set_id WHERE q.course_id=? AND r.finished_at IS NOT NULL "
            f"AND r.finished_at>=? AND r.user_id IN ({ph}) GROUP BY r.user_id, r.set_id", (course_id, since, *ids)):
        a = stars[r["user_id"]]
        a[0] += r["st"] or 0
        a[1] += (r["acc"] or 0) * (r["n"] or 0)
        a[2] += r["n"] or 0
        a[3] += 1
    quiz_total = con.execute("SELECT COUNT(*) FROM quiz_sets q WHERE q.course_id=? AND q.endless_only=0 "
                             "AND EXISTS (SELECT 1 FROM questions WHERE set_id=q.id)",
                             (course_id,)).fetchone()[0]
    today = date.fromisoformat(today_date(settings))

    def streak(ds: set) -> int:
        d = today if today.isoformat() in ds else today - timedelta(days=1)
        n = 0
        while d.isoformat() in ds:
            n += 1
            d -= timedelta(days=1)
        return n

    rows = []
    for m in visible:
        uid = m["user_id"]
        x, answers = xp.get(uid, (0, 0))
        learned, mature = prog.get(uid, (0, 0))
        st_, qc, qt, qn = stars.get(uid, (0, 0, 0, 0))
        rows.append({
            "user_id": uid, "name": m["display_name"] or m["username"], "avatar": m["avatar"], "stage": m["stage"], "xp": int(x), "answers": answers,
            "stars": int(st_), "quiz_accuracy": round(qc / qt, 3) if qt else None, "quiz_topics": qn,
            "overall": int(answers) + 10 * int(st_) + int(secs.get(uid, 0)) // 60,
            "learned": int(learned), "mature": int(mature), "streak": streak(days[uid]), "seconds": int(secs.get(uid, 0)),
            "is_me": uid == user["id"], "shared": bool(m["share_progress"]),
        })
    if board == "quiz":
        rows.sort(key=lambda r: (-r["stars"], -(r["quiz_accuracy"] or 0), r["name"].lower()))
    elif board == "overall":
        rows.sort(key=lambda r: (-r["overall"], -r["xp"], r["name"].lower()))
    elif sort == "time":
        rows.sort(key=lambda r: (-r["seconds"], -r["xp"], r["name"].lower()))
    else:
        rows.sort(key=lambda r: (-r["xp"], -r["learned"], r["name"].lower()))
    rank = 0
    for r in rows:
        if r["shared"]:
            rank += 1
            r["rank"] = rank
        else:
            r["rank"] = None
    me = next((r for r in rows if r["is_me"]), None)
    return {"enabled": True, "period": period, "board": board, "sort": "time" if sort == "time" else "xp", "rows": rows, "me": me,
            "members": len(members), "shared": sum(1 for m in members if m["share_progress"]), "total_cards": total_cards,
            "quiz_topics": quiz_total}


# ------------------------------------------------------------------ members (admins add or remove people)
def _require_member_admin(con, user, course_id):
    c = get_course(con, course_id)
    if not can_edit(con, user, c, "members"):
        raise HTTPException(403, "forbidden")
    return c


class MembersIn(BaseModel):
    user_ids: list[int]


@router.get("/courses/{course_id}/members")
def list_members(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _require_member_admin(con, user, course_id)
    rows = rows_to_list(con.execute(
        "SELECT u.id, u.username, COALESCE(u.display_name, u.username) AS display_name, u.avatar, u.stage, m.joined_at "
        "FROM course_members m JOIN users u ON u.id=m.user_id WHERE m.course_id=? ORDER BY lower(COALESCE(u.display_name, u.username))",
        (course_id,)))
    for r in rows:
        r["is_owner"] = r["id"] == c["owner_id"]
    return rows


@router.post("/courses/{course_id}/members")
def add_members(course_id: int, data: MembersIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _require_member_admin(con, user, course_id)
    added = 0
    for uid in data.user_ids[:500]:
        u = con.execute("SELECT id, settings FROM users WHERE id=?", (uid,)).fetchone()
        if not u or is_member(con, {"id": uid}, course_id):
            continue
        enroll(con, uid, course_id, share=user_settings(u).get("share_progress_default"))
        added += 1
    return {"added": added}


@router.delete("/courses/{course_id}/members/{uid}")
def remove_member(course_id: int, uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _require_member_admin(con, user, course_id)
    if uid == c["owner_id"]:
        raise HTTPException(400, "owner_cannot_leave")
    con.execute("DELETE FROM course_members WHERE user_id=? AND course_id=?", (uid, course_id))
    return {"ok": True}


# ------------------------------------------------------------------ leaderboard at a glance (course header + Learn tab)
@router.get("/courses/{course_id}/board-glance")
def board_glance(course_id: int, board: str = "learn", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Your weekly rank, the top 3, and which topic other members are studying (faces on the Learn tab).
    board=quiz: the quiz (stars) board, all time, for the card in the Quiz tab."""
    quiz = board == "quiz"
    lb = leaderboard(course_id, "all" if quiz else "week", "xp", "quiz" if quiz else "learn", user, con)
    if not lb.get("enabled"):
        return {"enabled": False}
    ranked = [r for r in lb["rows"] if r.get("rank")]
    score = "stars" if quiz else "xp"
    top = [{k: r[k] for k in ("user_id", "name", "avatar", "stage", "xp", "stars", "rank", "is_me")} for r in ranked[:3] if r[score] > 0]
    me = lb["me"]
    if quiz:
        return {"enabled": True, "board": "quiz", "rank": me["rank"] if me else None, "stars": me["stars"] if me else 0,
                "shared": bool(me and me["shared"]), "ranked": len(ranked), "top": top, "max_stars": 3 * lb["quiz_topics"]}
    # Where people are: the topic of each sharing member's latest study in this course (last 14 days).
    from .social import _block_sets, _relations
    i_blocked, blocked_me = _block_sets(con, user["id"])
    rels = _relations(con, user["id"])
    rows = con.execute(
        "SELECT l.user_id, s.id AS system_id, MAX(l.reviewed_at) AS at FROM review_log l "
        "JOIN cards c ON c.id=l.card_id JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        "JOIN course_members m ON m.user_id=l.user_id AND m.course_id=s.course_id AND m.share_progress=1 "
        "WHERE s.course_id=? AND l.reviewed_at>? AND l.user_id!=? GROUP BY l.user_id, s.id",
        (course_id, now() - 14 * 86400, user["id"])).fetchall()
    latest: dict[int, tuple] = {}
    for r in rows:
        if r["user_id"] in i_blocked or r["user_id"] in blocked_me:
            continue
        if r["user_id"] not in latest or r["at"] > latest[r["user_id"]][1]:
            latest[r["user_id"]] = (r["system_id"], r["at"])
    where: dict[str, list] = {}
    if latest:
        users = {u["id"]: u for u in con.execute(
            f"SELECT id, display_name, username, avatar FROM users WHERE id IN ({','.join('?' * len(latest))})", tuple(latest))}
        for uid, (sid, at) in sorted(latest.items(), key=lambda x: (rels.get(x[0]) != "friend", -x[1][1])):
            u = users.get(uid)
            if u:
                where.setdefault(str(sid), []).append({"id": uid, "display_name": u["display_name"] or u["username"], "avatar": u["avatar"],
                                                       "friend": rels.get(uid) == "friend"})
    return {"enabled": True, "rank": me["rank"] if me else None, "xp": me["xp"] if me else 0, "shared": bool(me and me["shared"]),
            "ranked": len(ranked), "top": top, "where": where}


@router.get("/courses/{course_id}/member-candidates")
def member_candidates(course_id: int, q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """People who could be added to the course (for anyone allowed to manage members)."""
    _require_member_admin(con, user, course_id)
    like = f"%{q.strip().lower()}%"
    return rows_to_list(con.execute(
        "SELECT id, username, COALESCE(display_name, username) AS display_name, avatar, stage FROM users "
        "WHERE id NOT IN (SELECT user_id FROM course_members WHERE course_id=?) "
        "AND (lower(username) LIKE ? OR lower(COALESCE(display_name,'')) LIKE ? OR lower(COALESCE(email,'')) LIKE ?) "
        "ORDER BY lower(COALESCE(display_name, username)) LIMIT 200", (course_id, like, like, like)))


# ------------------------------------------------------------------ permissions panel
from ..perms import GROUPS, PERMS, SUBJECT_TYPES  # noqa: E402


class GrantIn(BaseModel):
    perm: str
    subject_type: str
    subject: str


class GrantsIn(BaseModel):
    grants: list[GrantIn]


def _perm_manager(con, user, course_id):
    c = get_course(con, course_id)
    if not is_course_manager(user, c):
        raise HTTPException(403, "forbidden")
    return c


def _grants_out(con, course_id):
    rows = rows_to_list(con.execute("SELECT id, perm, subject_type, subject FROM course_grants WHERE course_id=? ORDER BY id", (course_id,)))
    uids = [int(r["subject"]) for r in rows if r["subject_type"] == "user" and r["subject"].isdigit()]
    names = {}
    if uids:
        for u in con.execute(f"SELECT id, username, COALESCE(display_name, username) AS name, avatar, stage FROM users WHERE id IN ({','.join('?' * len(uids))})", uids):
            names[str(u["id"])] = dict(u)
    for r in rows:
        if r["subject_type"] == "user":
            r["user"] = names.get(r["subject"])
    return [r for r in rows if r["subject_type"] != "user" or r.get("user")]


@router.get("/courses/{course_id}/permissions")
def get_permissions(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _perm_manager(con, user, course_id)
    from ..common import stage_tags
    return {"perms": list(PERMS), "groups": list(GROUPS), "stages": stage_tags(con), "grants": _grants_out(con, course_id),
            "owner": c["owner_id"], "featured": c["visibility"] == "featured"}


@router.put("/courses/{course_id}/permissions")
def set_permissions(course_id: int, data: GrantsIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Replace the whole list of grants for this course."""
    _perm_manager(con, user, course_id)
    stages = {r[0] for r in con.execute("SELECT key FROM stage_tags")}
    clean = set()
    for g in data.grants[:500]:
        if g.perm not in PERMS or g.subject_type not in SUBJECT_TYPES:
            raise HTTPException(400, "invalid_grant")
        if g.subject_type == "group" and g.subject not in GROUPS:
            raise HTTPException(400, "invalid_grant")
        if g.subject_type == "stage" and g.subject not in stages:
            raise HTTPException(400, "invalid_grant")
        if g.subject_type == "user" and not (g.subject.isdigit() and con.execute("SELECT 1 FROM users WHERE id=?", (int(g.subject),)).fetchone()):
            raise HTTPException(400, "invalid_grant")
        clean.add((g.perm, g.subject_type, g.subject))
    con.execute("DELETE FROM course_grants WHERE course_id=?", (course_id,))
    for perm, st, sub in sorted(clean):
        con.execute("INSERT INTO course_grants(course_id, perm, subject_type, subject, created_at) VALUES (?,?,?,?,?)",
                    (course_id, perm, st, sub, now()))
    return {"grants": _grants_out(con, course_id)}


@router.get("/courses/{course_id}/grant-people")
def grant_people(course_id: int, q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Anyone on the server, to give a permission to (managers only)."""
    _perm_manager(con, user, course_id)
    like = f"%{q.strip().lower()}%"
    return rows_to_list(con.execute(
        "SELECT id, username, COALESCE(display_name, username) AS display_name, avatar, stage FROM users "
        "WHERE lower(username) LIKE ? OR lower(COALESCE(display_name,'')) LIKE ? ORDER BY lower(COALESCE(display_name, username)) LIMIT 50",
        (like, like)))
