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

# What can be granted per course (Course settings → Permissions). Admins can always do everything, and so can
# the owner of a non-featured course. Featured courses are read-only for everyone else unless granted.
PERMS = ("cards", "quiz", "notes", "guidelines", "videos", "members", "copy")
SUBJECT_TYPES = ("user", "group", "stage")  # group: editor (the Editor role) | members (everyone in the course)
GROUPS = ("editor", "members")
JOIN_POLICIES = ("open", "code", "closed")


def join_policy(course) -> str:
    try:
        p = course["join_policy"]
    except (IndexError, KeyError):
        p = None
    return p if p in JOIN_POLICIES else "open"


def can_copy(con, user, course) -> bool:
    """Make a copy / download the deck: admins, the owner of a non-featured course, or anyone granted "copy"."""
    return can_edit(con, user, course, "copy")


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
    if is_member(con, user, course["id"]):
        return True
    # Someone granted a permission on a listed course can open it to do their job.
    return is_listed(course) and bool(granted_perms(con, user, course))


def _get(row, key):
    try:
        return row[key]
    except (IndexError, KeyError):
        return None


def granted_perms(con, user, course) -> set:
    """Permissions given to this person on this course through the Permissions panel."""
    out = set()
    rows = con.execute("SELECT perm, subject_type, subject FROM course_grants WHERE course_id=?", (course["id"],)).fetchall()
    if not rows:
        return out
    member = None
    for r in rows:
        st, sub = r["subject_type"], r["subject"]
        if st == "user":
            hit = sub == str(user["id"])
        elif st == "stage":
            hit = bool(_get(user, "stage")) and sub == _get(user, "stage")
        elif sub == "editor":
            hit = bool(user["can_edit"])
        elif sub == "members":
            if member is None:
                member = is_member(con, user, course["id"])
            hit = member
        else:
            hit = False
        if hit:
            out.add(r["perm"])
    return out


def is_course_manager(user, course) -> bool:
    """Admins, and the owner of a non-featured course: always everything, and they manage permissions."""
    return bool(user["is_admin"] or (course["owner_id"] == user["id"] and course["visibility"] != "featured"))


def course_perms(con, user, course) -> set:
    if is_course_manager(user, course):
        return set(PERMS)
    return granted_perms(con, user, course) & set(PERMS)


def perms_dict(con, user, course) -> dict:
    mine = course_perms(con, user, course)
    return {p: p in mine for p in PERMS}


def editable_course_ids(con, user, perm="cards") -> list[int] | None:
    """Courses where this person has `perm` (None = every course, for admins)."""
    if user["is_admin"]:
        return None
    ids = {r[0] for r in con.execute("SELECT id FROM courses WHERE owner_id=? AND visibility!='featured'", (user["id"],))}
    for c in con.execute("SELECT DISTINCT c.* FROM course_grants g JOIN courses c ON c.id=g.course_id WHERE g.perm=?", (perm,)).fetchall():
        if perm in granted_perms(con, user, c):
            ids.add(c["id"])
    return sorted(ids)


def can_edit(con, user, course, perm="cards") -> bool:
    return perm in course_perms(con, user, course)


def can_preview(con, user, course) -> bool:
    """Listed courses behind a code (or closed): anyone may look at the structure, not the content."""
    return is_listed(course) and join_policy(course) in ("code", "closed") and not can_view(con, user, course)


def view_or_preview(con, user, course_id):
    """(course, preview): preview=True means show names and counts only, never cards, notes or questions."""
    c = get_course(con, course_id)
    if can_view(con, user, c):
        return c, False
    if can_preview(con, user, c):
        return c, True
    raise HTTPException(404, "not_found")


def require_view(con, user, course_id):
    c = get_course(con, course_id)
    if not can_view(con, user, c):
        raise HTTPException(404, "not_found")  # don't reveal private courses exist
    return c


def require_edit(con, user, course_id, perm="cards"):
    c = require_view(con, user, course_id)
    if not can_edit(con, user, c, perm):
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


def edit_system(con, user, system_id, perm="cards"):
    return require_edit(con, user, course_of_system(con, system_id), perm)


def view_topic(con, user, topic_id):
    return require_view(con, user, course_of_topic(con, topic_id))


def edit_topic(con, user, topic_id, perm="cards"):
    return require_edit(con, user, course_of_topic(con, topic_id), perm)


def joined_ids(con, user) -> list[int]:
    return [r[0] for r in con.execute("SELECT course_id FROM course_members WHERE user_id=?", (user["id"],))]


def joined_sql(alias="s") -> str:
    """SQL fragment restricting a systems alias to the current user's joined courses (param :uid)."""
    return f"{alias}.course_id IN (SELECT course_id FROM course_members WHERE user_id = :uid)"


def enroll(con, user_id, course_id, share=True):
    from .db import now
    con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) VALUES (?,?,?,?)",
                (user_id, course_id, now(), int(bool(share))))


# ---- free preview: items an editor opened to everyone previewing a code-only (or closed) course
# A free topic (systems.free_preview) opens all its subtopics and its own notes, guidelines and videos.
# A free subtopic (topics.free_preview) opens its cards (Learn, Review) and the items attached to it.
# A free quiz topic (quiz_sets.free_preview) can be played. Course-wide items are never free.
def system_is_free(con, system_id) -> bool:
    r = con.execute("SELECT free_preview FROM systems WHERE id=?", (system_id,)).fetchone()
    return bool(r and r[0])


def topic_is_free(con, topic_id) -> bool:
    r = con.execute("SELECT t.free_preview, s.free_preview FROM topics t JOIN systems s ON s.id=t.system_id WHERE t.id=?",
                    (topic_id,)).fetchone()
    return bool(r and (r[0] or r[1]))


def free_topic_ids(con, system_id) -> set:
    """Subtopics of a topic that previewers may open."""
    return {r[0] for r in con.execute(
        "SELECT t.id FROM topics t JOIN systems s ON s.id=t.system_id WHERE t.system_id=? AND (t.free_preview=1 OR s.free_preview=1)",
        (system_id,))}


def row_is_free(con, row) -> bool:
    """A shared note / guideline / video: free when its subtopic is free, or (on a topic itself) when the topic is."""
    if _get(row, "private_to") is not None:
        return False
    if _get(row, "topic_id"):
        return topic_is_free(con, row["topic_id"])
    if _get(row, "system_id"):
        return system_is_free(con, row["system_id"])
    return False


def set_is_free(set_row) -> bool:
    return bool(_get(set_row, "free_preview")) and not _get(set_row, "endless_only")


def view_or_free(con, user, course_id, free: bool):
    """(course, previewing): full access, or a previewer opening something marked free. Anything else: 404."""
    c = get_course(con, course_id)
    if can_view(con, user, c):
        return c, False
    if free and can_preview(con, user, c):
        return c, True
    raise HTTPException(404, "not_found")


def view_topic_free(con, user, topic_id):
    cid = course_of_topic(con, topic_id)
    c = get_course(con, cid)
    if can_view(con, user, c):
        return c, False
    if can_preview(con, user, c) and topic_is_free(con, topic_id):
        return c, True
    raise HTTPException(404, "not_found")


def view_system_free(con, user, system_id, whole=False):
    """Previewers get in when the topic is free, or (whole=False) when at least one of its subtopics is."""
    cid = course_of_system(con, system_id)
    c = get_course(con, cid)
    if can_view(con, user, c):
        return c, False
    if can_preview(con, user, c) and (system_is_free(con, system_id) or (not whole and free_topic_ids(con, system_id))):
        return c, True
    raise HTTPException(404, "not_found")


def view_card_free(con, user, card_id):
    r = con.execute("SELECT topic_id FROM cards WHERE id=?", (card_id,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    return view_topic_free(con, user, r[0])
