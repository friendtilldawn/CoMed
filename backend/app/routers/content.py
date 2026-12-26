"""Systems, topics, notes, guidelines/resources, videos, media and search."""
import hashlib
import html
import mimetypes
import os
import re
import uuid
from urllib.parse import parse_qs, urlparse

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..common import (
    parse_skdi, skdi_place, skdi_sorted, user_settings,
    fts_query, get_current_user, index_item, next_position, strip_markdown, unindex_item,
)
from ..db import FILES_DIR, MEDIA_DIR, get_db, now, row_to_dict, rows_to_list
from ..perms import (
    can_edit, course_of_row, perms_dict, course_of_system, course_of_topic, edit_system, edit_topic, joined_ids, require_edit,
    require_view, view_or_preview, view_system, view_topic, free_topic_ids, row_is_free, view_system_free, view_topic_free,
)
from ..progress import ZERO, next_topic, system_path, system_stats, topic_stats

router = APIRouter()

SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]+$")
MEDIA_MAX = 25 * 1024 * 1024  # one picture / sound / clip pasted into a card
INLINE_MEDIA = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".mp3", ".m4a", ".ogg", ".wav", ".mp4", ".webm"}


def _get(con, table, id_):
    row = con.execute(f"SELECT * FROM {table} WHERE id=?", (id_,)).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    return row


# ================================================================= systems
class SystemIn(BaseModel):
    course_id: int | None = None
    name: str | None = None
    name_en: str | None = None
    icon: str | None = None
    color: str | None = None
    description: str | None = None
    free_preview: bool | None = None  # open to people previewing a code-only course


class ReorderIn(BaseModel):
    ids: list[int]


def active_course_id(con, user):
    """The current course. With a focus it follows the focus: the chosen one if it's in the focus, else the first
    focused course. Without a focus: the one picked in the course switcher, else the first joined course.
    (Opening a course page never changes it: people may only be previewing.)"""
    from ..common import user_settings
    from .study import focus_ids
    joined = joined_ids(con, user)
    active = user_settings(user).get("active_course_id")
    fids = [c for c in focus_ids(user) if c in joined]
    if fids:
        return active if active in fids else fids[0]
    if active in joined:
        return active
    row = con.execute(
        "SELECT c.id FROM courses c JOIN course_members m ON m.course_id=c.id AND m.user_id=? "
        "ORDER BY CASE c.visibility WHEN 'featured' THEN 0 ELSE 1 END, m.joined_at, c.id LIMIT 1", (user["id"],)).fetchone()
    return row["id"] if row else None


@router.get("/api/systems")
def list_systems(course_id: int | None = None, all: bool = False, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if all:
        systems = rows_to_list(con.execute(
            "SELECT s.*, c.title AS course_title FROM systems s JOIN courses c ON c.id=s.course_id "
            "WHERE s.course_id IN (SELECT course_id FROM course_members WHERE user_id=?) ORDER BY c.position, c.id, s.position, s.id",
            (user["id"],)))
    else:
        course_id = course_id or active_course_id(con, user)
        if not course_id:
            return []
        view_or_preview(con, user, course_id)
        systems = rows_to_list(con.execute("SELECT * FROM systems WHERE course_id=? ORDER BY position, id", (course_id,)))
    stats = system_stats(con, user["id"])
    topic_counts = {
        r["system_id"]: r["n"] for r in con.execute("SELECT system_id, COUNT(*) n FROM topics GROUP BY system_id")
    }
    done = {
        r["system_id"]: r["n"]
        for r in con.execute(
            "SELECT t.system_id, COUNT(*) n FROM user_topics u JOIN topics t ON t.id=u.topic_id "
            "WHERE u.user_id=? AND u.completed_at IS NOT NULL GROUP BY t.system_id",
            (user["id"],),
        )
    }
    free = {r[0]: r[1] for r in con.execute("SELECT system_id, COUNT(*) FROM topics WHERE free_preview=1 GROUP BY system_id")}
    for s in systems:
        s["stats"] = stats.get(s["id"], dict(ZERO))
        s["topic_count"] = topic_counts.get(s["id"], 0)
        s["topics_completed"] = done.get(s["id"], 0)
        s["free_topics"] = s["topic_count"] if s.get("free_preview") else free.get(s["id"], 0)
    return systems


@router.post("/api/systems")
def create_system(data: SystemIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not (data.name or "").strip():
        raise HTTPException(400, "name_required")
    if not data.course_id:
        raise HTTPException(400, "course_required")
    require_edit(con, user, data.course_id)
    cur = con.execute(
        "INSERT INTO systems(course_id, name, name_en, icon, color, description, position, created_at, free_preview) VALUES (?,?,?,?,?,?,?,?,?)",
        (data.course_id, data.name.strip(), (data.name_en or "").strip(), data.icon or "📘", data.color or "#0F6E6A",
         data.description or "", next_position(con, "systems", "course_id=?", (data.course_id,)), now(), int(bool(data.free_preview))),
    )
    return {"id": cur.lastrowid}


def _course_brief(course) -> dict:
    """The course as topic and subtopic pages need it (including what the preview banner offers)."""
    return {"id": course["id"], "title": course["title"], "icon": course["icon"], "visibility": course["visibility"],
            "join_policy": course["join_policy"] or "open", "price_text": course["price_text"] or "",
            "buy_url": course["buy_url"] or "", "buy_label": course["buy_label"] or ""}


@router.get("/api/systems/{system_id}")
def get_system(system_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course, preview = view_or_preview(con, user, course_of_system(con, system_id))
    s = dict(_get(con, "systems", system_id))
    s["course"] = _course_brief(course)
    if preview and s["free_preview"]:
        return _free_system(con, user, course, s)
    if preview:
        # Locked course: the roadmap's shape (subtopic names, levels, card counts) and how much material there is.
        # Subtopics an editor marked free open like in a joined course.
        path = system_path(con, user, system_id)
        free = free_topic_ids(con, system_id)
        keep = ("id", "name", "name_en", "icon", "skdi", "unit", "kind", "position", "stats")
        s["topics"] = [{k: t[k] for k in keep if k in t} | {"status": "locked", "peers": []} if t["id"] not in free else
                       {**t, "status": "available" if t["status"] == "locked" else t["status"], "unlocked": True, "free": True, "peers": []}
                       for t in path]
        s["free_topics"] = len(free)
        s["preview"] = True
        s["perms"] = {p: False for p in perms_dict(con, user, course)}
        s["can_edit"] = False
        s["counts"] = {k: con.execute(f"SELECT COUNT(*) FROM {table} WHERE system_id=? AND topic_id IS NULL AND private_to IS NULL", (system_id,)).fetchone()[0]
                       for k, table in (("notes", "notes"), ("guidelines", "resources"), ("videos", "videos"))}
        s["notes"], s["resources"], s["videos"] = [], [], []
        s["stats"] = dict(ZERO)
        s["next_topic_id"] = None
        return s
    s["perms"] = perms_dict(con, user, course)
    s["can_edit"] = s["perms"]["cards"]
    path = system_path(con, user, system_id)
    from .social import path_peers
    peers = path_peers(con, user, course["id"], [t["id"] for t in path])
    for t in path:
        t["peers"] = peers.get(t["id"], [])
    s["topics"] = path
    s["notes"] = rows_to_list(con.execute(
        "SELECT id, kind, title, updated_at, LENGTH(body) AS length, file_orig, private_to FROM notes WHERE system_id=? AND topic_id IS NULL AND (private_to IS NULL OR private_to=?) "
        "ORDER BY CASE kind WHEN 'summary' THEN 0 ELSE 1 END, id", (system_id, user["id"])))
    s["resources"] = rows_to_list(con.execute(
        "SELECT * FROM resources WHERE system_id=? AND topic_id IS NULL AND (private_to IS NULL OR private_to=?) ORDER BY position, id", (system_id, user["id"])))
    s["videos"] = rows_to_list(con.execute(
        "SELECT * FROM videos WHERE system_id=? AND topic_id IS NULL AND (private_to IS NULL OR private_to=?) ORDER BY position, id", (system_id, user["id"])))
    agg = dict(ZERO)
    for t in path:
        for k in agg:
            agg[k] += t["stats"][k]
    s["stats"] = agg
    nt = next_topic(path)
    s["next_topic_id"] = nt["id"] if nt else None
    from .quiz import topic_quiz
    s["quiz"] = topic_quiz(con, user, course, system_id, path)
    return s


def _free_system(con, user, course, s):
    """A free topic seen by someone previewing the course: its roadmap and its own materials, as a member sees them,
    without anything that needs membership (editing, friends on the path, the course's quiz)."""
    system_id = s["id"]
    path = system_path(con, user, system_id)
    for t in path:
        t["peers"] = []
        t["free"] = True
    s["topics"] = path
    s["preview"] = True
    s["free"] = True
    s["free_topics"] = len(path)
    s["perms"] = {p: False for p in perms_dict(con, user, course)}
    s["can_edit"] = False
    s["notes"] = rows_to_list(con.execute(
        "SELECT id, kind, title, updated_at, LENGTH(body) AS length, file_orig, private_to FROM notes "
        "WHERE system_id=? AND topic_id IS NULL AND private_to IS NULL ORDER BY CASE kind WHEN 'summary' THEN 0 ELSE 1 END, id", (system_id,)))
    s["resources"] = rows_to_list(con.execute(
        "SELECT * FROM resources WHERE system_id=? AND topic_id IS NULL AND private_to IS NULL ORDER BY position, id", (system_id,)))
    s["videos"] = rows_to_list(con.execute(
        "SELECT * FROM videos WHERE system_id=? AND topic_id IS NULL AND private_to IS NULL ORDER BY position, id", (system_id,)))
    agg = dict(ZERO)
    for t in path:
        for k in agg:
            agg[k] += t["stats"][k]
    s["stats"] = agg
    nt = next_topic(path)
    s["next_topic_id"] = nt["id"] if nt else None
    s["quiz"] = None
    return s


@router.patch("/api/systems/{system_id}")
def update_system(system_id: int, data: SystemIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    edit_system(con, user, system_id)
    for field in ("name", "name_en", "icon", "color", "description"):
        v = getattr(data, field)
        if v is not None:
            con.execute(f"UPDATE systems SET {field}=? WHERE id=?", (v.strip() if field != "description" else v, system_id))
    if data.free_preview is not None:
        con.execute("UPDATE systems SET free_preview=? WHERE id=?", (int(data.free_preview), system_id))
    return {"ok": True}


@router.delete("/api/systems/{system_id}")
def delete_system(system_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    edit_system(con, user, system_id)
    _purge_search_for(con, "system", system_id)
    con.execute("DELETE FROM systems WHERE id=?", (system_id,))
    return {"ok": True}


@router.post("/api/systems/reorder")
def reorder_systems(data: ReorderIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    for sid in data.ids:
        edit_system(con, user, sid)
    for i, sid in enumerate(data.ids):
        con.execute("UPDATE systems SET position=? WHERE id=?", (i, sid))
    return {"ok": True}


def _purge_search_for(con, scope, id_):
    """Remove search rows for children that will be cascade-deleted."""
    if scope == "course":
        for sid in [r[0] for r in con.execute("SELECT id FROM systems WHERE course_id=?", (id_,))]:
            _purge_search_for(con, "system", sid)
        return
    if scope == "system":
        topic_ids = [r[0] for r in con.execute("SELECT id FROM topics WHERE system_id=?", (id_,))]
        for nid in [r[0] for r in con.execute("SELECT id FROM notes WHERE system_id=? AND topic_id IS NULL", (id_,))]:
            unindex_item(con, "note", nid)
        for rid in [r[0] for r in con.execute("SELECT id FROM resources WHERE system_id=? AND topic_id IS NULL", (id_,))]:
            unindex_item(con, "resource", rid)
        for vid in [r[0] for r in con.execute("SELECT id FROM videos WHERE system_id=? AND topic_id IS NULL", (id_,))]:
            unindex_item(con, "video", vid)
        for tid in topic_ids:
            _purge_search_for(con, "topic", tid)
    else:
        unindex_item(con, "topic", id_)
        for table, kind in (("cards", "card"), ("notes", "note"), ("resources", "resource"), ("videos", "video")):
            for rid in [r[0] for r in con.execute(f"SELECT id FROM {table} WHERE topic_id=?", (id_,))]:
                unindex_item(con, kind, rid)


# ================================================================= topics
class TopicIn(BaseModel):
    system_id: int | None = None
    name: str | None = None
    name_en: str | None = None
    unit: str | None = None
    kind: str | None = None
    skdi: str | None = None  # '' clears it
    description: str | None = None
    free_preview: bool | None = None


def _index_topic(con, topic_id):
    t = con.execute("SELECT * FROM topics WHERE id=?", (topic_id,)).fetchone()
    if t:
        index_item(con, "topic", t["id"], f"{t['name']} {t['name_en'] or ''}", t["description"] or "")


@router.post("/api/topics")
def create_topic(data: TopicIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not data.system_id or not (data.name or "").strip():
        raise HTTPException(400, "name_required")
    edit_system(con, user, data.system_id)
    kind = data.kind if data.kind in ("disease", "physiology", "skill", "general") else "disease"
    cur = con.execute(
        "INSERT INTO topics(system_id, name, name_en, unit, kind, description, position, created_at, skdi, free_preview) VALUES (?,?,?,?,?,?,?,?,?,?)",
        (data.system_id, data.name.strip(), (data.name_en or "").strip(), (data.unit or "").strip(), kind,
         data.description or "", next_position(con, "topics", "system_id=?", (data.system_id,)), now(), parse_skdi(data.skdi),
         int(bool(data.free_preview))),
    )
    if parse_skdi(data.skdi) and user_settings(user).get("skdi_first", True):
        skdi_place(con, "topics", "system_id=?", (data.system_id,), cur.lastrowid)
    _index_topic(con, cur.lastrowid)
    return {"id": cur.lastrowid}


@router.get("/api/topics/{topic_id}")
def get_topic(topic_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course, previewing = view_topic_free(con, user, topic_id)
    t = _get(con, "topics", topic_id)
    system = row_to_dict(con.execute("SELECT id, name, name_en, icon, color FROM systems WHERE id=?", (t["system_id"],)).fetchone())
    path = system_path(con, user, t["system_id"])
    if previewing:  # previewers move between the free subtopics only
        free = free_topic_ids(con, t["system_id"])
        path = [p for p in path if p["id"] in free]
    idx = next((i for i, p in enumerate(path) if p["id"] == topic_id), None)
    d = dict(path[idx]) if idx is not None else dict(t)
    d["system"] = system
    d["course"] = _course_brief(course)
    d["perms"] = {p: False for p in perms_dict(con, user, course)} if previewing else perms_dict(con, user, course)
    d["can_edit"] = d["perms"]["cards"]
    d["prev_id"] = path[idx - 1]["id"] if idx else None
    d["next_id"] = path[idx + 1]["id"] if idx is not None and idx + 1 < len(path) else None
    if previewing:
        d.update(preview=True, free=True, unlocked=True)
        if d.get("status") == "locked":
            d["status"] = "available"
    mine = None if previewing else user["id"]  # previewers see shared items only
    d["notes"] = rows_to_list(con.execute(
        "SELECT id, kind, title, updated_at, LENGTH(body) AS length, file_orig, private_to FROM notes WHERE topic_id=? AND (private_to IS NULL OR private_to=?) "
        "ORDER BY CASE kind WHEN 'summary' THEN 0 ELSE 1 END, id", (topic_id, mine)))
    d["resources"] = rows_to_list(con.execute("SELECT * FROM resources WHERE topic_id=? AND (private_to IS NULL OR private_to=?) ORDER BY position, id", (topic_id, mine)))
    d["videos"] = rows_to_list(con.execute("SELECT * FROM videos WHERE topic_id=? AND (private_to IS NULL OR private_to=?) ORDER BY position, id", (topic_id, mine)))
    d["categories"] = {
        r["category"]: {"total": r["total"], "new": r["new"]}
        for r in con.execute(
            "SELECT c.category, COUNT(*) total, SUM(CASE WHEN p.card_id IS NULL OR p.state='new' THEN 1 ELSE 0 END) new "
            "FROM cards c LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? "
            "WHERE c.topic_id=? AND COALESCE(p.suspended,0)=0 AND c.disabled=0 GROUP BY c.category",
            (user["id"], topic_id),
        )
    }
    if "stats" not in d:
        d["stats"] = topic_stats(con, user["id"], topic_id=topic_id).get(topic_id, dict(ZERO))
    return d


@router.patch("/api/topics/{topic_id}")
def update_topic(topic_id: int, data: TopicIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    edit_topic(con, user, topic_id)
    current = _get(con, "topics", topic_id)
    for field in ("name", "name_en", "unit", "description"):
        v = getattr(data, field)
        if v is not None:
            con.execute(f"UPDATE topics SET {field}=? WHERE id=?", (v.strip() if field != "description" else v, topic_id))
    if data.kind in ("disease", "physiology", "skill", "general"):
        con.execute("UPDATE topics SET kind=? WHERE id=?", (data.kind, topic_id))
    if data.free_preview is not None:
        con.execute("UPDATE topics SET free_preview=? WHERE id=?", (int(data.free_preview), topic_id))
    if data.skdi is not None:
        old = con.execute("SELECT skdi, system_id FROM topics WHERE id=?", (topic_id,)).fetchone()
        con.execute("UPDATE topics SET skdi=? WHERE id=?", (parse_skdi(data.skdi), topic_id))
        if old["skdi"] != parse_skdi(data.skdi) and user_settings(user).get("skdi_first", True):
            skdi_place(con, "topics", "system_id=?", (old["system_id"],), topic_id)
    if data.system_id and data.system_id != current["system_id"]:
        edit_system(con, user, data.system_id)
        con.execute("UPDATE topics SET system_id=?, position=? WHERE id=?",
                    (data.system_id, next_position(con, "topics", "system_id=?", (data.system_id,)), topic_id))
        for table in ("notes", "resources", "videos"):  # listed (and deleted) with the topic they belong to
            con.execute(f"UPDATE {table} SET system_id=? WHERE topic_id=?", (data.system_id, topic_id))
    _index_topic(con, topic_id)
    return {"ok": True}


@router.delete("/api/topics/{topic_id}")
def delete_topic(topic_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    edit_topic(con, user, topic_id)
    _purge_search_for(con, "topic", topic_id)
    con.execute("DELETE FROM topics WHERE id=?", (topic_id,))
    return {"ok": True}


@router.post("/api/systems/{system_id}/sort-skdi")
def sort_topics_skdi(system_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """One tap: put this roadmap in SKDI order (4 → 3 → 2 → 1 → none) inside each section."""
    edit_system(con, user, system_id)
    rows = skdi_sorted(con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (system_id,)).fetchall())
    for pos, r in enumerate(rows):
        con.execute("UPDATE topics SET position=? WHERE id=?", (pos, r["id"]))
    return {"ok": True}


@router.post("/api/topics/reorder")
def reorder_topics(data: ReorderIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    for tid in data.ids:
        edit_topic(con, user, tid)
    for i, tid in enumerate(data.ids):
        con.execute("UPDATE topics SET position=? WHERE id=?", (i, tid))
    return {"ok": True}


class FlagIn(BaseModel):
    value: bool = True


def _user_topic_set(con, user_id, topic_id, column, value):
    con.execute(
        f"INSERT INTO user_topics(user_id, topic_id, {column}) VALUES (?,?,?) "
        f"ON CONFLICT(user_id, topic_id) DO UPDATE SET {column}=excluded.{column}",
        (user_id, topic_id, value),
    )


@router.post("/api/topics/{topic_id}/complete")
def mark_complete(topic_id: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    view_topic_free(con, user, topic_id)
    _user_topic_set(con, user["id"], topic_id, "completed_at", now() if data.value else None)
    return {"ok": True}


@router.post("/api/topics/{topic_id}/unlock")
def unlock_topic(topic_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    view_topic_free(con, user, topic_id)
    _user_topic_set(con, user["id"], topic_id, "unlocked", 1)
    return {"ok": True}


@router.post("/api/topics/{topic_id}/notes-read")
def notes_read(topic_id: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    view_topic_free(con, user, topic_id)
    _user_topic_set(con, user["id"], topic_id, "notes_read_at", now() if data.value else None)
    return {"ok": True}


# ================================================================= notes
class NoteIn(BaseModel):
    course_id: int | None = None  # a note for the whole course (no subtopic)
    system_id: int | None = None
    topic_id: int | None = None
    kind: str | None = None
    title: str | None = None
    body: str | None = None
    private: bool = False  # a personal note only you see


def _note_context(con, note):
    d = dict(note)
    if note["topic_id"]:
        t = con.execute("SELECT id, name, system_id FROM topics WHERE id=?", (note["topic_id"],)).fetchone()
        d["topic"] = row_to_dict(t)
        sid = t["system_id"] if t else note["system_id"]
    else:
        d["topic"] = None
        sid = note["system_id"]
    d["system"] = row_to_dict(con.execute("SELECT id, name, name_en, icon, color FROM systems WHERE id=?", (sid,)).fetchone()) if sid else None
    cid = note["course_id"] or (d["system"] and con.execute("SELECT course_id FROM systems WHERE id=?", (sid,)).fetchone()[0])
    d["course"] = row_to_dict(con.execute("SELECT id, title, icon, color FROM courses WHERE id=?", (cid,)).fetchone()) if cid else None
    return d


def _scope(con, user, course_id, system_id, topic_id, perm="cards"):
    """Where a new note/guideline/video goes: a topic, a subtopic, or the whole course. Checks edit rights."""
    if topic_id:
        system_id = _get(con, "topics", topic_id)["system_id"]
    if system_id:
        c = edit_system(con, user, system_id, perm)
        return system_id, c["id"]
    if course_id:
        require_edit(con, user, course_id, perm)
        return None, course_id
    raise HTTPException(400, "scope_required")


def _scope_sql(alias: str, course_id: int | None, system_id: int | None, topic_id: int | None):
    if topic_id:
        return f"{alias}topic_id=?", (topic_id,)
    if system_id:
        return f"{alias}system_id=? AND {alias}topic_id IS NULL", (system_id,)
    return f"{alias}course_id=? AND {alias}system_id IS NULL", (course_id,)


def _private_scope(con, user, course_id, system_id, topic_id):
    """Where a personal item goes. Anyone who can open the course may keep their own items there."""
    if topic_id:
        system_id = _get(con, "topics", topic_id)["system_id"]
    if system_id:
        c = view_system(con, user, system_id)
        return system_id, c["id"]
    if course_id:
        require_view(con, user, course_id)
        return None, course_id
    raise HTTPException(400, "scope_required")


def _item(con, user, table, row_id, perm, write=False):
    """Shared items: open = can view the course, change = has `perm`. Personal items: their owner only."""
    row = _get(con, table, row_id)
    from ..perms import view_or_free
    course, previewing = view_or_free(con, user, course_of_row(con, table, row_id), not write and row_is_free(con, row))
    if previewing:
        return course, row
    if row["private_to"] is not None:
        if row["private_to"] != user["id"]:
            raise HTTPException(404, "not_found")
    elif write and not can_edit(con, user, course, perm):
        raise HTTPException(403, "forbidden")
    return course, row


@router.get("/api/notes/{note_id}")
def get_note(note_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course, row = _item(con, user, "notes", note_id, "notes")
    d = _note_context(con, row)
    d["private"] = row["private_to"] is not None
    d["can_edit"] = d["private"] or can_edit(con, user, course, "notes")
    return d


@router.post("/api/notes")
def create_note(data: NoteIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.private:
        system_id, course_id = _private_scope(con, user, data.course_id, data.system_id, data.topic_id)
    else:
        system_id, course_id = _scope(con, user, data.course_id, data.system_id, data.topic_id, "notes")
    kind = data.kind if data.kind in ("full", "summary", "other") else "full"
    cur = con.execute(
        "INSERT INTO notes(course_id, system_id, topic_id, kind, title, body, updated_at, updated_by, private_to) VALUES (?,?,?,?,?,?,?,?,?)",
        (course_id, system_id, data.topic_id, kind, (data.title or "").strip(), data.body or "", now(), user["id"],
         user["id"] if data.private else None),
    )
    index_item(con, "note", cur.lastrowid, data.title or "", strip_markdown(data.body or ""))
    return {"id": cur.lastrowid}


@router.patch("/api/notes/{note_id}")
def update_note(note_id: int, data: NoteIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "notes", note_id, "notes", True)
    if data.title is not None:
        con.execute("UPDATE notes SET title=? WHERE id=?", (data.title.strip(), note_id))
    if data.body is not None:
        con.execute("UPDATE notes SET body=? WHERE id=?", (data.body, note_id))
    if data.kind in ("full", "summary", "other"):
        con.execute("UPDATE notes SET kind=? WHERE id=?", (data.kind, note_id))
    con.execute("UPDATE notes SET updated_at=?, updated_by=? WHERE id=?", (now(), user["id"], note_id))
    n = _get(con, "notes", note_id)
    index_item(con, "note", note_id, n["title"] or "", strip_markdown(n["body"]))
    return {"ok": True}


@router.delete("/api/notes/{note_id}")
def delete_note(note_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "notes", note_id, "notes", True)
    old = _get(con, "notes", note_id)["file_name"]
    unindex_item(con, "note", note_id)
    con.execute("DELETE FROM notes WHERE id=?", (note_id,))
    _drop_file_if_unused(con, old)
    return {"ok": True}


def _drop_file_if_unused(con, name):
    """Copied courses share files, so a file goes only when nothing points at it any more."""
    if not name:
        return
    used = con.execute("SELECT (SELECT COUNT(*) FROM notes WHERE file_name=?) + (SELECT COUNT(*) FROM resources WHERE file_name=?)",
                       (name, name)).fetchone()[0]
    if not used:
        try:
            os.remove(os.path.join(FILES_DIR, name))
        except OSError:
            pass


@router.post("/api/notes/{note_id}/file")
def attach_note_file(note_id: int, file: UploadFile = File(...), user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Attach (or replace) the PDF of a note."""
    _course, row = _item(con, user, "notes", note_id, "notes", True)
    old = row["file_name"]
    name, orig = _save_upload(file, FILES_DIR, (".pdf",), PRIVATE_FILE_MAX if row["private_to"] is not None else None)
    con.execute("UPDATE notes SET file_name=?, file_orig=?, updated_at=?, updated_by=? WHERE id=?", (name, orig, now(), user["id"], note_id))
    if old and old != name:
        _drop_file_if_unused(con, old)
    return {"ok": True, "file_orig": orig}


@router.delete("/api/notes/{note_id}/file")
def remove_note_file(note_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "notes", note_id, "notes", True)
    old = _get(con, "notes", note_id)["file_name"]
    con.execute("UPDATE notes SET file_name=NULL, file_orig=NULL, updated_at=? WHERE id=?", (now(), note_id))
    _drop_file_if_unused(con, old)
    return {"ok": True}


@router.get("/api/note-files/{note_id}")
def get_note_file(note_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _course, n = _item(con, user, "notes", note_id, "notes")
    path = os.path.join(FILES_DIR, n["file_name"]) if n["file_name"] else None
    if not path or not os.path.exists(path):
        raise HTTPException(404, "not_found")
    return FileResponse(path, media_type="application/pdf", filename=n["file_orig"] or "note.pdf", content_disposition_type="inline")


# ================================================================= resources (guidelines, textbooks)
RESOURCE_KINDS = ("guideline", "textbook", "journal", "other")


PRIVATE_FILE_TYPES = (".pdf", ".png", ".jpg", ".jpeg", ".webp", ".docx", ".pptx")
PRIVATE_FILE_MAX = 50 * 1024 * 1024  # 50 MB per personal file


def _save_upload(upload: UploadFile, folder: str, allowed_ext: tuple, max_bytes: int | None = None) -> tuple[str, str]:
    orig = os.path.basename(upload.filename or "file")
    ext = os.path.splitext(orig)[1].lower()
    if ext not in allowed_ext:
        raise HTTPException(400, "file_type_not_allowed")
    name = f"{uuid.uuid4().hex}{ext}"
    path = os.path.join(folder, name)
    size = 0
    with open(path, "wb") as f:
        while chunk := upload.file.read(1024 * 1024):
            size += len(chunk)
            if max_bytes and size > max_bytes:
                break
            f.write(chunk)
    if max_bytes and size > max_bytes:
        os.remove(path)
        raise HTTPException(413, "file_too_large")
    return name, orig


@router.get("/api/resources")
def list_resources(kind: str | None = None, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q = ("SELECT r.*, s.name AS system_name, s.icon AS system_icon, t.name AS topic_name, c.title AS course_title, c.icon AS course_icon "
         "FROM resources r LEFT JOIN systems s ON s.id=r.system_id LEFT JOIN topics t ON t.id=r.topic_id "
         "JOIN courses c ON c.id=r.course_id "
         "WHERE r.course_id IN (SELECT course_id FROM course_members WHERE user_id=?) AND (r.private_to IS NULL OR r.private_to=?)")
    args = (user["id"], user["id"])
    if kind in RESOURCE_KINDS:
        q += " AND r.kind=?"
        args = (user["id"], user["id"], kind)
    q += " ORDER BY c.position, r.course_id, r.system_id IS NOT NULL, s.position, r.system_id, r.topic_id IS NOT NULL, r.position, r.id"
    return rows_to_list(con.execute(q, args))


@router.post("/api/resources")
def create_resource(
    title: str = Form(...),
    kind: str = Form("guideline"),
    organization: str = Form(""),
    year: str = Form(""),
    url: str = Form(""),
    description: str = Form(""),
    system_id: str = Form(""),
    topic_id: str = Form(""),
    course_id: str = Form(""),
    private: str = Form(""),
    file: UploadFile | None = File(None),
    user=Depends(get_current_user),
    con=Depends(get_db, scope="function"),
):
    tid = int(topic_id) if topic_id else None
    mine = private.lower() in ("1", "true", "yes")
    if mine:
        sid, cid = _private_scope(con, user, int(course_id) if course_id else None, int(system_id) if system_id else None, tid)
    else:
        sid, cid = _scope(con, user, int(course_id) if course_id else None, int(system_id) if system_id else None, tid, "guidelines")
    where, wargs = _scope_sql("", cid, sid, tid)
    file_name = file_orig = None
    if file is not None and file.filename:
        if mine:
            file_name, file_orig = _save_upload(file, FILES_DIR, PRIVATE_FILE_TYPES, PRIVATE_FILE_MAX)
        else:
            file_name, file_orig = _save_upload(file, FILES_DIR, (".pdf", ".epub", ".png", ".jpg", ".jpeg", ".webp", ".docx", ".pptx"))
    elif mine and not url.strip():
        raise HTTPException(400, "file_or_link_required")
    cur = con.execute(
        "INSERT INTO resources(course_id, system_id, topic_id, kind, title, organization, year, url, file_name, file_orig, description, position, created_at, private_to)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (cid, sid, tid, kind if kind in RESOURCE_KINDS else "other", title.strip(), organization.strip(),
         int(year) if year.strip().isdigit() else None, url.strip(), file_name, file_orig, description,
         next_position(con, "resources", where, wargs), now(), user["id"] if mine else None),
    )
    index_item(con, "resource", cur.lastrowid, title, f"{organization} {description}")
    return {"id": cur.lastrowid}


class ResourceIn(BaseModel):
    title: str | None = None
    kind: str | None = None
    organization: str | None = None
    year: int | None = None
    url: str | None = None
    description: str | None = None


@router.patch("/api/resources/{rid}")
def update_resource(rid: int, data: ResourceIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "resources", rid, "guidelines", True)
    for field in ("title", "organization", "url", "description"):
        v = getattr(data, field)
        if v is not None:
            con.execute(f"UPDATE resources SET {field}=? WHERE id=?", (v, rid))
    if data.kind in RESOURCE_KINDS:
        con.execute("UPDATE resources SET kind=? WHERE id=?", (data.kind, rid))
    if "year" in data.model_fields_set:
        con.execute("UPDATE resources SET year=? WHERE id=?", (data.year, rid))
    r = _get(con, "resources", rid)
    index_item(con, "resource", rid, r["title"], f"{r['organization'] or ''} {r['description'] or ''}")
    return {"ok": True}


@router.delete("/api/resources/{rid}")
def delete_resource(rid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "resources", rid, "guidelines", True)
    r = _get(con, "resources", rid)
    shared = r["file_name"] and con.execute(
        "SELECT COUNT(*) FROM resources WHERE file_name=? AND id!=?", (r["file_name"], rid)).fetchone()[0]
    if r["file_name"] and not shared:
        try:
            os.remove(os.path.join(FILES_DIR, r["file_name"]))
        except OSError:
            pass
    unindex_item(con, "resource", rid)
    con.execute("DELETE FROM resources WHERE id=?", (rid,))
    return {"ok": True}


@router.get("/api/files/{rid}")
def get_file(rid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _course, r = _item(con, user, "resources", rid, "guidelines")
    if not r["file_name"]:
        raise HTTPException(404, "not_found")
    path = os.path.join(FILES_DIR, r["file_name"])
    if not os.path.exists(path):
        raise HTTPException(404, "not_found")
    media_type = mimetypes.guess_type(r["file_orig"] or r["file_name"])[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, filename=r["file_orig"], content_disposition_type="inline")


# ================================================================= videos
YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def _parse_time(t: str | None) -> int:
    if not t:
        return 0
    t = t.strip().lower()
    if t.isdigit():
        return int(t)
    total = 0
    for num, unit in re.findall(r"(\d+)([hms])", t):
        total += int(num) * {"h": 3600, "m": 60, "s": 1}[unit]
    return total


def parse_youtube(url: str) -> tuple[str | None, str | None, int]:
    try:
        u = urlparse(url.strip())
    except ValueError:
        return None, None, 0
    qs = parse_qs(u.query)
    host = (u.netloc or "").lower()
    vid = None
    if host.endswith("youtu.be"):
        vid = u.path.strip("/").split("/")[0]
    elif "youtube" in host:
        if u.path == "/watch":
            vid = (qs.get("v") or [None])[0]
        else:
            parts = u.path.strip("/").split("/")
            if len(parts) >= 2 and parts[0] in ("embed", "shorts", "live", "v"):
                vid = parts[1]
    if vid and not YT_ID.match(vid):
        vid = None
    lst = (qs.get("list") or [None])[0]
    if lst and not re.match(r"^[A-Za-z0-9_-]+$", lst):
        lst = None
    start = _parse_time((qs.get("t") or qs.get("start") or [None])[0])
    return vid, (lst if "youtube" in host or "youtu.be" in host else None), start


class VideoIn(BaseModel):
    course_id: int | None = None
    system_id: int | None = None
    topic_id: int | None = None
    title: str | None = None
    url: str | None = None
    channel: str | None = None
    description: str | None = None
    start_seconds: int | None = None
    private: bool = False


@router.get("/api/videos")
def list_videos(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return rows_to_list(con.execute(
        "SELECT v.*, s.name AS system_name, s.icon AS system_icon, t.name AS topic_name, c.title AS course_title, c.icon AS course_icon "
        "FROM videos v LEFT JOIN systems s ON s.id=v.system_id LEFT JOIN topics t ON t.id=v.topic_id "
        "JOIN courses c ON c.id=v.course_id "
        "WHERE v.course_id IN (SELECT course_id FROM course_members WHERE user_id=?) AND (v.private_to IS NULL OR v.private_to=?) "
        "ORDER BY c.position, v.course_id, v.system_id IS NOT NULL, s.position, v.system_id, v.topic_id IS NOT NULL, v.position, v.id",
        (user["id"], user["id"])))


@router.post("/api/videos")
def create_video(data: VideoIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not (data.url or "").strip():
        raise HTTPException(400, "url_required")
    if data.private:
        sid, cid = _private_scope(con, user, data.course_id, data.system_id, data.topic_id)
    else:
        sid, cid = _scope(con, user, data.course_id, data.system_id, data.topic_id, "videos")
    where, wargs = _scope_sql("", cid, sid, data.topic_id)
    vid, lst, start = parse_youtube(data.url)
    title = (data.title or "").strip() or "Video"
    cur = con.execute(
        "INSERT INTO videos(course_id, system_id, topic_id, title, url, video_id, list_id, start_seconds, channel, description, position, created_at, private_to)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (cid, sid, data.topic_id, title, data.url.strip(), vid, lst,
         data.start_seconds if data.start_seconds is not None else start, (data.channel or "").strip(),
         data.description or "", next_position(con, "videos", where, wargs), now(), user["id"] if data.private else None),
    )
    index_item(con, "video", cur.lastrowid, title, f"{data.channel or ''} {data.description or ''}")
    return {"id": cur.lastrowid, "video_id": vid}


@router.patch("/api/videos/{vid_id}")
def update_video(vid_id: int, data: VideoIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "videos", vid_id, "videos", True)
    for field in ("title", "channel", "description"):
        v = getattr(data, field)
        if v is not None:
            con.execute(f"UPDATE videos SET {field}=? WHERE id=?", (v, vid_id))
    if data.url:
        vid, lst, start = parse_youtube(data.url)
        con.execute("UPDATE videos SET url=?, video_id=?, list_id=?, start_seconds=? WHERE id=?",
                    (data.url.strip(), vid, lst, start, vid_id))
    if data.start_seconds is not None:
        con.execute("UPDATE videos SET start_seconds=? WHERE id=?", (data.start_seconds, vid_id))
    v = _get(con, "videos", vid_id)
    index_item(con, "video", vid_id, v["title"], f"{v['channel'] or ''} {v['description'] or ''}")
    return {"ok": True}


@router.delete("/api/videos/{vid_id}")
def delete_video(vid_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _item(con, user, "videos", vid_id, "videos", True)
    unindex_item(con, "video", vid_id)
    con.execute("DELETE FROM videos WHERE id=?", (vid_id,))
    return {"ok": True}


# ================================================================= media (images in notes/cards)
@router.post("/api/media")
def upload_media(file: UploadFile = File(...), user=Depends(get_current_user)):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".mp3", ".m4a", ".ogg", ".wav", ".mp4", ".webm"):
        raise HTTPException(400, "file_type_not_allowed")
    data = file.file.read(MEDIA_MAX + 1)
    if len(data) > MEDIA_MAX:
        raise HTTPException(413, "file_too_large")
    name = hashlib.sha1(data).hexdigest()[:20] + ext
    path = os.path.join(MEDIA_DIR, name)
    if not os.path.exists(path):
        with open(path, "wb") as f:
            f.write(data)
    return {"url": f"/media/{name}", "name": name}


@router.get("/media/{name}")
def get_media(name: str, user=Depends(get_current_user)):
    if not SAFE_NAME.match(name):
        raise HTTPException(404, "not_found")
    path = os.path.join(MEDIA_DIR, name)
    if not os.path.exists(path):
        raise HTTPException(404, "not_found")
    headers = {"Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"}
    ext = os.path.splitext(name.lower())[1]
    if ext == ".svg":
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    if ext not in INLINE_MEDIA:
        # Anything else from an imported deck (e.g. .html, .js) is only ever downloaded, never opened as a page
        # on this site, where it could act with the viewer's login.
        return FileResponse(path, media_type="application/octet-stream", headers=headers, filename=name,
                            content_disposition_type="attachment")
    return FileResponse(path, headers=headers)


# ================================================================= search
@router.get("/api/search")
def search(q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Full-text search, limited to courses the user has joined."""
    fq = fts_query(q)
    if not fq:
        return []
    try:
        rows = con.execute(
            "SELECT kind, ref_id, title, snippet(search_index, 3, char(1), char(2), '…', 14) AS snip, "
            "snippet(search_index, 2, char(1), char(2), '…', 14) AS tsnip, bm25(search_index, 0, 0, 4.0, 1.0) AS score "
            "FROM search_index WHERE search_index MATCH ? ORDER BY score LIMIT 300",
            (fq,),
        ).fetchall()
    except Exception:
        return []
    joined = set(joined_ids(con, user))

    def mark(s):
        return html.escape(s or "").replace("\x01", "<mark>").replace("\x02", "</mark>")

    out = []
    for r in rows:
        if len(out) >= 60:
            break
        kind, rid = r["kind"], int(r["ref_id"])
        item = {"kind": kind, "id": rid, "title": mark(r["tsnip"]) or html.escape(r["title"]), "snippet": mark(r["snip"])}
        if kind == "card":
            c = con.execute("SELECT c.topic_id, t.name AS topic_name, s.course_id, s.name AS system_name, s.icon "
                            "FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id WHERE c.id=?", (rid,)).fetchone()
            if not c or c["course_id"] not in joined:
                continue
            item.update({"topic_id": c["topic_id"], "context": f"{c['icon'] or ''} {c['system_name']} › {c['topic_name']}"})
        elif kind == "note":
            n = con.execute("SELECT n.topic_id, n.course_id, t.name AS topic_name, COALESCE(s.name, c.title) AS system_name, "
                            "COALESCE(s.icon, c.icon) AS icon FROM notes n JOIN courses c ON c.id=n.course_id "
                            "LEFT JOIN systems s ON s.id=n.system_id LEFT JOIN topics t ON t.id=n.topic_id WHERE n.id=? "
                            "AND (n.private_to IS NULL OR n.private_to=?)", (rid, user["id"])).fetchone()
            if not n or n["course_id"] not in joined:
                continue
            item["context"] = f"{n['icon'] or ''} {n['system_name'] or ''}" + (f" › {n['topic_name']}" if n["topic_name"] else "")
        elif kind == "topic":
            t = con.execute("SELECT s.course_id, s.name AS system_name, s.icon FROM topics t JOIN systems s ON s.id=t.system_id WHERE t.id=?", (rid,)).fetchone()
            if not t or t["course_id"] not in joined:
                continue
            item["context"] = f"{t['icon'] or ''} {t['system_name']}"
        elif kind in ("resource", "video"):
            table = "resources" if kind == "resource" else "videos"
            x = con.execute(f"SELECT x.*, COALESCE(s.name, c.title) AS system_name, COALESCE(s.icon, c.icon) AS icon FROM {table} x "
                            f"JOIN courses c ON c.id=x.course_id LEFT JOIN systems s ON s.id=x.system_id WHERE x.id=? "
                            f"AND (x.private_to IS NULL OR x.private_to=?)", (rid, user["id"])).fetchone()
            if not x or x["course_id"] not in joined:
                continue
            item.update({"system_id": x["system_id"], "topic_id": x["topic_id"], "url": x["url"],
                         "context": f"{x['icon'] or ''} {x['system_name'] or ''}"})
        else:
            continue
        out.append(item)
    return out
