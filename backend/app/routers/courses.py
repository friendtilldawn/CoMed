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
    JOIN_POLICIES, VISIBILITIES, can_edit, can_view, enroll, get_course, is_listed, is_member, join_policy, require_edit,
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
  me.joined_at AS joined_at, COALESCE(me.share_progress, 0) AS share_progress
FROM courses c
LEFT JOIN users u ON u.id=c.owner_id
LEFT JOIN course_members me ON me.course_id=c.id AND me.user_id=:uid
"""


def _view(user, row, active_id=None) -> dict:
    d = dict(row)
    d["is_owner"] = row["owner_id"] == user["id"]
    d["joined"] = row["joined_at"] is not None
    d["share_progress"] = bool(row["share_progress"])
    d["can_edit"] = can_edit(user, row)
    d["join_policy"] = join_policy(row)
    d["can_manage_joining"] = _can_manage(user, row)
    if not d["can_manage_joining"]:
        d.pop("join_code", None)
    # Listed but needs a code / is closed, and this person isn't in it yet.
    d["locked"] = d["join_policy"] != "open" and not d["joined"] and not d["is_owner"] and not user["is_admin"] \
        and not (row["visibility"] == "featured" and user["can_edit"])
    d["active"] = active_id == row["id"]
    d["owner_name"] = row["owner_name"] or "—"
    return d


def _can_manage(user, course) -> bool:
    """Who may change visibility and joining rules: admins; owners of non-featured courses."""
    if course["visibility"] == "featured":
        return bool(user["is_admin"])
    return bool(user["is_admin"] or course["owner_id"] == user["id"])


def _new_code() -> str:
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I/L
    return "".join(secrets.choice(alphabet) for _ in range(6))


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


class JoinIn(BaseModel):
    code: str | None = None


class FlagIn(BaseModel):
    value: bool = True


@router.get("/courses")
def my_courses(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    active = _active(con, user)
    rows = _fetch(con, user, "me.user_id IS NOT NULL", {},
                  "CASE c.visibility WHEN 'featured' THEN 0 ELSE 1 END, CASE c.visibility WHEN 'featured' THEN c.position END, me.joined_at, c.id")
    return [_view(user, r, active) for r in rows]


@router.get("/courses/discover")
def discover(q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    active = _active(con, user)
    like = f"%{q.strip()}%"
    search = " AND (c.title LIKE :q OR c.description LIKE :q OR u.display_name LIKE :q)" if q.strip() else ""
    featured = _fetch(con, user, "c.visibility='featured'" + search, {"q": like})
    community = _fetch(con, user, "c.visibility='public'" + search, {"q": like},
                       "members_count DESC, c.updated_at DESC")
    return {"featured": [_view(user, r, active) for r in featured],
            "community": [_view(user, r, active) for r in community]}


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
    if not can_view(con, user, c):
        if not is_listed(c):
            raise HTTPException(404, "not_found")
        # Code-only or closed: show the listing so people can ask for the code, nothing more.
        row = _fetch(con, user, "c.id=:cid", {"cid": course_id})[0]
        d = _view(user, row, _active(con, user))
        d["systems"] = []
        return d
    from .content import list_systems
    row = _fetch(con, user, "c.id=:cid", {"cid": course_id})[0]
    d = _view(user, row, _active(con, user))
    d["systems"] = list_systems(course_id=course_id, all=False, user=user, con=con)
    d["materials"] = {k: con.execute(f"SELECT COUNT(*) FROM {table} WHERE course_id=?", (course_id,)).fetchone()[0]
                      for k, table in (("notes", "notes"), ("guidelines", "resources"), ("videos", "videos"))}
    return d


@router.patch("/courses/{course_id}")
def update_course(course_id: int, data: CourseIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = require_edit(con, user, course_id)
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
        if data.visibility != "featured":
            con.execute("UPDATE courses SET auto_enroll=0 WHERE id=?", (course_id,))
    if data.join_policy is not None or data.new_join_code:
        c = get_course(con, course_id)
        if not _can_manage(user, c):
            raise HTTPException(403, "forbidden")
        policy = data.join_policy if data.join_policy is not None else join_policy(c)
        if policy not in JOIN_POLICIES:
            raise HTTPException(400, "invalid_join_policy")
        code = c["join_code"]
        if policy == "code" and (not code or data.new_join_code):
            code = _new_code()
        con.execute("UPDATE courses SET join_policy=?, join_code=? WHERE id=?", (policy, code, course_id))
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
        given = ((data.code if data else None) or "").strip().upper().replace(" ", "")
        if not given:
            raise HTTPException(403, "join_code_required")
        if not c["join_code"] or not secrets.compare_digest(given, c["join_code"].upper()):
            raise HTTPException(403, "join_code_wrong")
    enroll(con, user["id"], course_id, share=user_settings(user).get("share_progress_default"))
    return {"ok": True}


@router.get("/courses/{course_id}/materials")
def course_materials(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Everything to read or watch in a course: course-wide items first, then each subtopic's (and its topics')."""
    c = require_view(con, user, course_id)
    ctx = ("s.name AS system_name, s.icon AS system_icon, s.position AS system_pos, t.name AS topic_name "
           "LEFT JOIN systems s ON s.id=x.system_id LEFT JOIN topics t ON t.id=x.topic_id")
    sel, joins = ctx.split(" LEFT JOIN ", 1)
    order = "ORDER BY x.system_id IS NOT NULL, s.position, x.system_id, x.topic_id IS NOT NULL, t.position, {pos} x.id"

    def q(table, cols, pos=""):
        return rows_to_list(con.execute(
            f"SELECT {cols}, {sel} FROM {table} x LEFT JOIN {joins} WHERE x.course_id=? " + order.format(pos=pos), (course_id,)))
    return {
        "can_edit": can_edit(user, c),
        "notes": q("notes", "x.id, x.kind, x.title, x.updated_at, LENGTH(x.body) AS length, x.system_id, x.topic_id"),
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
    for n in con.execute(f"SELECT * FROM notes WHERE {cond}", args).fetchall():
        nid = con.execute("INSERT INTO notes(course_id, system_id, topic_id, kind, title, body, updated_at) VALUES (?,?,?,?,?,?,?)",
                          (course, sid, tid, n["kind"], n["title"], n["body"], t)).lastrowid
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


@router.get("/courses/{course_id}/leaderboard")
def leaderboard(course_id: int, period: str = "week", sort: str = "xp", user=Depends(get_current_user),
                con=Depends(get_db, scope="function")):
    from .auth_routes import site_settings
    require_view(con, user, course_id)
    if not site_settings(con)["leaderboards"]:
        return {"enabled": False, "rows": [], "me": None}
    settings = user_settings(user)
    since = _week_start_ts(settings) if period == "week" else 0
    members = con.execute(
        "SELECT m.user_id, m.share_progress, u.display_name, u.username, u.avatar FROM course_members m JOIN users u ON u.id=m.user_id "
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
    prog = {r[0]: (r[1] or 0, r[2] or 0) for r in con.execute(
        f"SELECT p.user_id, SUM(CASE WHEN p.state!='new' THEN 1 ELSE 0 END), "
        f"SUM(CASE WHEN p.state='review' AND p.stability>={MATURE_STABILITY} THEN 1 ELSE 0 END) "
        f"FROM card_progress p {course_join.format(col='p.card_id')} WHERE p.user_id IN ({ph}) GROUP BY p.user_id",
        (course_id, *ids))}
    days: dict[int, set] = {i: set() for i in ids}
    for uid, ts in con.execute(
            f"SELECT l.user_id, l.reviewed_at FROM review_log l {course_join.format(col='l.card_id')} "
            f"WHERE l.user_id IN ({ph}) AND l.reviewed_at >= ?", (course_id, *ids, now() - 400 * 86400)):
        days[uid].add(study_date(ts, settings))
    total_cards = con.execute(
        "SELECT COUNT(*) FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id WHERE s.course_id=?",
        (course_id,)).fetchone()[0]
    since_day = datetime.fromtimestamp(since, user_tz(settings)).date().isoformat() if since else "0000"
    secs = {r[0]: r[1] or 0 for r in con.execute(
        f"SELECT user_id, SUM(seconds) FROM study_time WHERE course_id=? AND user_id IN ({ph}) AND day>=? GROUP BY user_id",
        (course_id, *ids, since_day))}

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
        rows.append({
            "user_id": uid, "name": m["display_name"] or m["username"], "avatar": m["avatar"], "xp": int(x), "answers": answers,
            "learned": int(learned), "mature": int(mature), "streak": streak(days[uid]), "seconds": int(secs.get(uid, 0)),
            "is_me": uid == user["id"], "shared": bool(m["share_progress"]),
        })
    if sort == "time":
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
    return {"enabled": True, "period": period, "sort": "time" if sort == "time" else "xp", "rows": rows, "me": me, "members": len(members),
            "shared": sum(1 for m in members if m["share_progress"]), "total_cards": total_cards}
