"""Packages (bundles of courses, e.g. "Paket Stase Mayor") and each person's focus.

Admins publish featured packages. Anyone can focus on a package or pick courses to focus on;
focused courses go first on Home, in the course switcher and in mixed study sessions.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import dumps, get_current_user, require_admin, user_settings
from ..db import get_db, now
from ..perms import can_view, enroll, is_member

router = APIRouter(prefix="/api")


def _bundle_out(con, user, b) -> dict:
    courses = []
    for c in con.execute(
        "SELECT c.* FROM bundle_courses bc JOIN courses c ON c.id=bc.course_id WHERE bc.bundle_id=? ORDER BY bc.position, c.title",
            (b["id"],)):
        viewable = can_view(con, user, c)
        if viewable or c["visibility"] in ("public", "featured"):
            courses.append({"id": c["id"], "title": c["title"], "icon": c["icon"], "color": c["color"],
                            "visibility": c["visibility"], "joined": is_member(con, user, c["id"]), "locked": not viewable})
    s = user_settings(user)
    return {"id": b["id"], "title": b["title"], "icon": b["icon"], "description": b["description"],
            "visibility": b["visibility"], "position": b["position"], "courses": courses,
            "focused": int(s.get("focus_bundle_id") or 0) == b["id"]}


@router.get("/bundles")
def list_bundles(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    rows = con.execute("SELECT * FROM bundles WHERE visibility='featured' OR owner_id=? ORDER BY position, id",
                       (user["id"],)).fetchall()
    return [_bundle_out(con, user, b) for b in rows]


class BundleIn(BaseModel):
    title: str | None = None
    icon: str | None = None
    description: str | None = None
    course_ids: list[int] | None = None
    position: int | None = None


def _set_courses(con, bid, ids):
    con.execute("DELETE FROM bundle_courses WHERE bundle_id=?", (bid,))
    seen = []
    for cid in ids:
        if cid not in seen and con.execute("SELECT 1 FROM courses WHERE id=?", (cid,)).fetchone():
            seen.append(cid)
    for pos, cid in enumerate(seen):
        con.execute("INSERT INTO bundle_courses(bundle_id, course_id, position) VALUES (?,?,?)", (bid, cid, pos))


@router.post("/bundles")
def create_bundle(data: BundleIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    title = (data.title or "").strip()
    if not title:
        raise HTTPException(400, "err_name_required")
    pos = con.execute("SELECT COALESCE(MAX(position), -1) + 1 FROM bundles").fetchone()[0]
    bid = con.execute("INSERT INTO bundles(title, icon, description, owner_id, visibility, position, created_at) "
                      "VALUES (?,?,?,?, 'featured', ?, ?)",
                      (title[:80], (data.icon or "🎒")[:16], (data.description or "")[:300], admin["id"], pos, now())).lastrowid
    _set_courses(con, bid, data.course_ids or [])
    return _bundle_out(con, admin, con.execute("SELECT * FROM bundles WHERE id=?", (bid,)).fetchone())


@router.patch("/bundles/{bid}")
def update_bundle(bid: int, data: BundleIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    b = con.execute("SELECT * FROM bundles WHERE id=?", (bid,)).fetchone()
    if not b:
        raise HTTPException(404, "not_found")
    if data.title is not None and data.title.strip():
        con.execute("UPDATE bundles SET title=? WHERE id=?", (data.title.strip()[:80], bid))
    if data.icon is not None:
        con.execute("UPDATE bundles SET icon=? WHERE id=?", ((data.icon or "🎒")[:16], bid))
    if data.description is not None:
        con.execute("UPDATE bundles SET description=? WHERE id=?", (data.description[:300], bid))
    if data.position is not None:
        con.execute("UPDATE bundles SET position=? WHERE id=?", (data.position, bid))
    if data.course_ids is not None:
        _set_courses(con, bid, data.course_ids)
    return _bundle_out(con, admin, con.execute("SELECT * FROM bundles WHERE id=?", (bid,)).fetchone())


@router.delete("/bundles/{bid}")
def delete_bundle(bid: int, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM bundles WHERE id=?", (bid,))
    return {"ok": True}


# ------------------------------------------------------------------ focus
FOCUS_META = ("focus_name", "focus_start", "focus_end", "focus_exam")


def _save_focus(con, user, course_ids, bundle_id=0, meta: dict | None = None):
    """meta: name/dates to set; None keeps what's there; clearing the focus clears them too."""
    s = user_settings(user)
    raw = con.execute("SELECT settings FROM users WHERE id=?", (user["id"],)).fetchone()[0]
    import json
    stored = json.loads(raw or "{}")
    stored["focus_course_ids"] = course_ids
    stored["focus_bundle_id"] = bundle_id
    if not course_ids:
        for k in FOCUS_META:
            stored.pop(k, None)
    elif meta is not None:
        stored.update(meta)
    con.execute("UPDATE users SET settings=? WHERE id=?", (dumps(stored), user["id"]))
    out = {"focus_course_ids": course_ids, "focus_bundle_id": bundle_id, "had": s.get("focus_course_ids", [])}
    out.update({k: stored.get(k) for k in FOCUS_META})
    return out


def _date_or_none(v):
    from datetime import date
    if not v:
        return None
    try:
        return date.fromisoformat(str(v)[:10]).isoformat()
    except ValueError:
        raise HTTPException(400, "invalid_date")


class FocusIn(BaseModel):
    course_ids: list[int] = []
    name: str | None = None        # e.g. "Stase Neurologi"
    start_date: str | None = None
    end_date: str | None = None
    exam_date: str | None = None


@router.put("/focus")
def set_focus(data: FocusIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Pick the courses to focus on (in order). Joins any shared course that isn't joined yet."""
    ids = []
    for cid in data.course_ids[:30]:
        c = con.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone()
        if c and can_view(con, user, c) and cid not in ids:
            if not is_member(con, user, cid):
                enroll(con, user["id"], cid, share=user_settings(user).get("share_progress_default", True))
            ids.append(cid)
    meta = {"focus_name": (data.name or "").strip()[:80], "focus_start": _date_or_none(data.start_date),
            "focus_end": _date_or_none(data.end_date), "focus_exam": _date_or_none(data.exam_date)}
    return _save_focus(con, user, ids, 0, meta)


@router.post("/bundles/{bid}/focus")
def focus_bundle(bid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    b = con.execute("SELECT * FROM bundles WHERE id=? AND (visibility='featured' OR owner_id=?)", (bid, user["id"])).fetchone()
    if not b:
        raise HTTPException(404, "not_found")
    ids = []
    for c in con.execute("SELECT c.* FROM bundle_courses bc JOIN courses c ON c.id=bc.course_id WHERE bc.bundle_id=? "
                         "ORDER BY bc.position", (bid,)):
        if can_view(con, user, c):
            if not is_member(con, user, c["id"]):
                enroll(con, user["id"], c["id"], share=user_settings(user).get("share_progress_default", True))
            ids.append(c["id"])
    return _save_focus(con, user, ids, bid)


@router.delete("/focus")
def clear_focus(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return _save_focus(con, user, [], 0)
