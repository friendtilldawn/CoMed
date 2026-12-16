"""Course-level permissions.

Visibility:  private  -> owner (and admins) only
             public   -> anyone can view/join (shared by a user, listed under "Community")
             featured -> official course from the admin/provider (listed under "Featured")
Editing:     admins always; the owner of the course; users with the "editor" role on featured courses.
Joining:     join_policy on public/featured courses: open (anyone), code (needs the course's join code),
             closed (no new members). Until someone joins a code/closed course they see its listing only.
"""
from fastapi import HTTPException

VISIBILITIES = ("private", "public", "featured")
JOIN_POLICIES = ("open", "code", "closed")


def join_policy(course) -> str:
    try:
        p = course["join_policy"]
    except (IndexError, KeyError):
        p = None
    return p if p in JOIN_POLICIES else "open"


def get_course(con, course_id):
    c = con.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
    if not c:
        raise HTTPException(404, "not_found")
    return c


def is_member(con, user, course_id) -> bool:
    return bool(con.execute(
        "SELECT 1 FROM course_members WHERE user_id=? AND course_id=?", (user["id"], course_id)).fetchone())


def is_listed(course) -> bool:
    return course["visibility"] in ("public", "featured")


def can_view(con, user, course) -> bool:
    """May see the course's content (roadmap, cards, notes)."""
    if user["is_admin"] or course["owner_id"] == user["id"]:
        return True
    if is_listed(course):
        if join_policy(course) == "open":
            return True
        if course["visibility"] == "featured" and user["can_edit"]:
            return True
    return is_member(con, user, course["id"])


def can_edit(user, course) -> bool:
    if user["is_admin"] or course["owner_id"] == user["id"]:
        return True
    return course["visibility"] == "featured" and bool(user["can_edit"])


def require_view(con, user, course_id):
    c = get_course(con, course_id)
    if not can_view(con, user, c):
        raise HTTPException(404, "not_found")  # don't reveal private courses exist
    return c


def require_edit(con, user, course_id):
    c = require_view(con, user, course_id)
    if not can_edit(user, c):
        raise HTTPException(403, "forbidden")
    return c


# ---- resolve the course that owns a piece of content
def course_of_system(con, system_id) -> int:
    r = con.execute("SELECT course_id FROM systems WHERE id=?", (system_id,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    return r["course_id"]


def course_of_topic(con, topic_id) -> int:
    r = con.execute("SELECT s.course_id FROM topics t JOIN systems s ON s.id=t.system_id WHERE t.id=?", (topic_id,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    return r["course_id"]


def course_of_card(con, card_id) -> int:
    r = con.execute(
        "SELECT s.course_id FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id WHERE c.id=?",
        (card_id,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    return r["course_id"]


def course_of_row(con, table, row_id) -> int:
    """notes / resources / videos: on a subtopic/topic (system_id) or on the whole course (course_id only)."""
    r = con.execute(f"SELECT COALESCE(s.course_id, x.course_id) AS course_id FROM {table} x "
                    f"LEFT JOIN systems s ON s.id=x.system_id WHERE x.id=?", (row_id,)).fetchone()
    if not r or not r["course_id"]:
        raise HTTPException(404, "not_found")
    return r["course_id"]


def view_system(con, user, system_id):
    return require_view(con, user, course_of_system(con, system_id))


def edit_system(con, user, system_id):
    return require_edit(con, user, course_of_system(con, system_id))


def view_topic(con, user, topic_id):
    return require_view(con, user, course_of_topic(con, topic_id))


def edit_topic(con, user, topic_id):
    return require_edit(con, user, course_of_topic(con, topic_id))


def joined_ids(con, user) -> list[int]:
    return [r[0] for r in con.execute("SELECT course_id FROM course_members WHERE user_id=?", (user["id"],))]


def joined_sql(alias="s") -> str:
    """SQL fragment restricting a systems alias to the current user's joined courses (param :uid)."""
    return f"{alias}.course_id IN (SELECT course_id FROM course_members WHERE user_id = :uid)"


def enroll(con, user_id, course_id, share=True):
    from .db import now
    con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) VALUES (?,?,?,?)",
                (user_id, course_id, now(), int(bool(share))))
