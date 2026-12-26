"""Group chats: a name, an emoji, members, messages (text and photos), and "Do together" cards.

Direct (one-to-one) chats stay in `messages` (social.py). Anyone in a group can rename it and add people they're
allowed to message; the owner can remove people; anyone can leave. When the owner leaves, the longest-standing
member takes over, and an empty group is deleted. System lines (joined, left, renamed, streaks) are stored as an
event plus details, and worded by the app in each reader's language.
"""
import json
import os
from time import time as _time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import get_current_user
from ..db import MEDIA_DIR, get_db, now

router = APIRouter(prefix="/api")

MAX_MEMBERS = 50
NAME_MAX = 60


# ------------------------------------------------------------------ helpers
def is_group_member(con, gid: int, uid: int) -> bool:
    return bool(con.execute("SELECT 1 FROM chat_group_members WHERE group_id=? AND user_id=?", (gid, uid)).fetchone())


def group_member_ids(con, gid: int) -> list[int]:
    return [r[0] for r in con.execute("SELECT user_id FROM chat_group_members WHERE group_id=? ORDER BY joined_at, rowid", (gid,))]


def _group_for(con, user, gid: int):
    g = con.execute("SELECT * FROM chat_groups WHERE id=?", (gid,)).fetchone()
    if not g or not is_group_member(con, gid, user["id"]):
        raise HTTPException(404, "not_found")  # outsiders can't tell a group exists
    if g["owner_id"] is None:  # the owner's account was deleted: the next in line takes over
        con.execute("UPDATE chat_groups SET owner_id=? WHERE id=?", (group_member_ids(con, gid)[0], gid))
        g = con.execute("SELECT * FROM chat_groups WHERE id=?", (gid,)).fetchone()
    return g


def _brief(u) -> dict:
    return {"id": u["id"], "username": u["username"], "display_name": u["display_name"] or u["username"], "avatar": u["avatar"]}


def _name(u) -> str:
    return u["display_name"] or u["username"]


def post_system(con, gid: int, event: str, actor_id: int | None = None, **meta) -> int:
    """A centred line in the chat, e.g. "Sari added Bima". Stored as data; the app words it."""
    body = event.replace("_", " ")  # plain fallback for old clients and previews
    mid = con.execute("INSERT INTO group_messages(group_id, sender_id, kind, body, meta, created_at) VALUES (?,?,?,?,?,?)",
                      (gid, actor_id, "system", body, json.dumps({"event": event, **meta}), now())).lastrowid
    con.execute("UPDATE chat_groups SET last_message_at=? WHERE id=?", (now(), gid))
    return mid


def gmsg(con, m, me_id, people: dict) -> dict:
    sid = m["sender_id"]
    if sid and sid not in people:
        u = con.execute("SELECT id, username, display_name, avatar FROM users WHERE id=?", (sid,)).fetchone()
        people[sid] = _brief(u) if u else None
    d = {"id": m["id"], "mine": sid == me_id, "kind": m["kind"], "body": m["body"], "image": m["image"],
         "created_at": m["created_at"], "deleted": bool(m["deleted"]), "sender": people.get(sid) if sid else None,
         "meta": json.loads(m["meta"]) if m["meta"] else None}
    if m["kind"] == "together" and m["together_id"]:
        from .together import summary
        d["together"] = summary(con, m["together_id"], me_id)
    return d


def _check_can_add(con, user, uid: int):
    from .social import can_message
    u = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not u:
        raise HTTPException(404, "not_found")
    ok, reason = can_message(con, user, u)
    if not ok:
        raise HTTPException(403, f"cannot_message_{reason}")
    return u


def group_view(con, user, g) -> dict:
    from .social import _relations, person
    from .together import active_summary, chat_streak
    rels = _relations(con, user["id"])
    members = []
    for uid in group_member_ids(con, g["id"]):
        u = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if u:
            members.append(person(con, user, u, "self" if uid == user["id"] else rels.get(uid, "none")))
    key = f"g:{g['id']}"
    return {"id": g["id"], "name": g["name"], "icon": g["icon"], "owner_id": g["owner_id"], "is_owner": g["owner_id"] == user["id"],
            "created_at": g["created_at"], "members": members, "streak": chat_streak(con, key, user),
            "together": active_summary(con, key, user["id"])}


# ------------------------------------------------------------------ groups
class GroupIn(BaseModel):
    name: str | None = None
    icon: str | None = None
    user_ids: list[int] = []


@router.get("/groups")
def my_groups(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Groups I'm in, most recent activity first, with the last message and how many I haven't read."""
    from .together import chat_streak
    me = user["id"]
    out, people = [], {}
    rows = con.execute("SELECT g.*, m.last_read_id FROM chat_groups g JOIN chat_group_members m ON m.group_id=g.id AND m.user_id=? "
                       "ORDER BY COALESCE(g.last_message_at, g.created_at) DESC LIMIT 200", (me,)).fetchall()
    for g in rows:
        last = con.execute("SELECT * FROM group_messages WHERE group_id=? ORDER BY id DESC LIMIT 1", (g["id"],)).fetchone()
        unread = con.execute("SELECT COUNT(*) FROM group_messages WHERE group_id=? AND id>? AND deleted=0 "
                             "AND (sender_id IS NULL OR sender_id!=?)", (g["id"], g["last_read_id"], me)).fetchone()[0]
        faces = [_brief(u) for u in con.execute(
            "SELECT u.id, u.username, u.display_name, u.avatar FROM chat_group_members m JOIN users u ON u.id=m.user_id "
            "WHERE m.group_id=? AND m.user_id!=? ORDER BY m.joined_at, m.rowid LIMIT 3", (g["id"], me))]
        n = con.execute("SELECT COUNT(*) FROM chat_group_members WHERE group_id=?", (g["id"],)).fetchone()[0]
        active = con.execute("SELECT 1 FROM together_sessions WHERE chat_key=? AND status='active'", (f"g:{g['id']}",)).fetchone()
        out.append({"id": g["id"], "name": g["name"], "icon": g["icon"], "members_count": n, "faces": faces,
                    "last": gmsg(con, last, me, people) if last else None, "unread": unread,
                    "activity_at": g["last_message_at"] or g["created_at"], "together_active": bool(active),
                    **_streak_fields(chat_streak(con, f"g:{g['id']}", user))})
    return out


@router.post("/groups")
def create_group(data: GroupIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    name = (data.name or "").strip()[:NAME_MAX]
    if not name:
        raise HTTPException(400, "name_required")
    others = [i for i in dict.fromkeys(data.user_ids) if i != user["id"]]
    if not others:
        raise HTTPException(400, "group_needs_people")
    if len(others) + 1 > MAX_MEMBERS:
        raise HTTPException(400, "group_too_big")
    added = [_check_can_add(con, user, uid) for uid in others]
    t = now()
    gid = con.execute("INSERT INTO chat_groups(name, icon, owner_id, created_at, last_message_at) VALUES (?,?,?,?,?)",
                      (name, (data.icon or "").strip()[:8] or "👥", user["id"], t, t)).lastrowid
    for uid in [user["id"], *others]:  # the creator first: they own it, and pass it on to the next in line
        con.execute("INSERT INTO chat_group_members(group_id, user_id, joined_at) VALUES (?,?,?)", (gid, uid, t))
    post_system(con, gid, "group_created", user["id"], by=_name(user), names=[_name(u) for u in added])
    return group_view(con, user, con.execute("SELECT * FROM chat_groups WHERE id=?", (gid,)).fetchone())


@router.get("/groups/{gid}")
def get_group(gid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return group_view(con, user, _group_for(con, user, gid))


@router.patch("/groups/{gid}")
def update_group(gid: int, data: GroupIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    g = _group_for(con, user, gid)
    if data.name is not None:
        name = data.name.strip()[:NAME_MAX]
        if not name:
            raise HTTPException(400, "name_required")
        if name != g["name"]:
            con.execute("UPDATE chat_groups SET name=? WHERE id=?", (name, gid))
            post_system(con, gid, "group_renamed", user["id"], by=_name(user), name=name)
    if data.icon is not None and data.icon.strip():
        con.execute("UPDATE chat_groups SET icon=? WHERE id=?", (data.icon.strip()[:8], gid))
    return group_view(con, user, con.execute("SELECT * FROM chat_groups WHERE id=?", (gid,)).fetchone())


@router.post("/groups/{gid}/members")
def add_members(gid: int, data: GroupIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Anyone in the group can add people they're allowed to message."""
    _group_for(con, user, gid)
    current = set(group_member_ids(con, gid))
    new = [i for i in dict.fromkeys(data.user_ids) if i not in current]
    if not new:
        raise HTTPException(400, "group_needs_people")
    if len(current) + len(new) > MAX_MEMBERS:
        raise HTTPException(400, "group_too_big")
    added = [_check_can_add(con, user, uid) for uid in new]
    t = now()
    for uid in new:
        con.execute("INSERT INTO chat_group_members(group_id, user_id, joined_at, last_read_id) VALUES (?,?,?, "
                    "(SELECT COALESCE(MAX(id), 0) FROM group_messages WHERE group_id=?))", (gid, uid, t, gid))
    post_system(con, gid, "members_added", user["id"], by=_name(user), names=[_name(u) for u in added])
    return group_view(con, user, con.execute("SELECT * FROM chat_groups WHERE id=?", (gid,)).fetchone())


@router.delete("/groups/{gid}/members/{uid}")
def remove_member(gid: int, uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Leave (yourself), or the owner removes someone."""
    g = _group_for(con, user, gid)
    if uid != user["id"] and g["owner_id"] != user["id"]:
        raise HTTPException(403, "forbidden")
    if not is_group_member(con, gid, uid):
        raise HTTPException(404, "not_found")
    target = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    con.execute("DELETE FROM chat_group_members WHERE group_id=? AND user_id=?", (gid, uid))
    left = group_member_ids(con, gid)
    if not left:
        con.execute("DELETE FROM chat_groups WHERE id=?", (gid,))
        return {"ok": True, "deleted": True}
    if g["owner_id"] == uid:
        con.execute("UPDATE chat_groups SET owner_id=? WHERE id=?", (left[0], gid))
    if uid == user["id"]:
        post_system(con, gid, "member_left", uid, name=_name(target))
    else:
        post_system(con, gid, "member_removed", user["id"], by=_name(user), name=_name(target))
    from .together import member_gone
    member_gone(con, f"g:{gid}", uid)
    return {"ok": True, "deleted": False}


# ------------------------------------------------------------------ messages
class GroupMessageIn(BaseModel):
    body: str = ""
    image: str | None = None


@router.get("/groups/{gid}/messages")
def group_thread(gid: int, before: int | None = None, after: int | None = None, user=Depends(get_current_user),
                 con=Depends(get_db, scope="function")):
    g = _group_for(con, user, gid)
    me = user["id"]
    if after:
        rows = con.execute("SELECT * FROM group_messages WHERE group_id=? AND id>? ORDER BY id LIMIT 200", (gid, after)).fetchall()
        more = False
    else:
        q = "SELECT * FROM group_messages WHERE group_id=?" + (" AND id<?" if before else "") + " ORDER BY id DESC LIMIT 51"
        rows = con.execute(q, (gid, before) if before else (gid,)).fetchall()
        more = len(rows) > 50
        rows = list(reversed(rows[:50]))
    newest = con.execute("SELECT COALESCE(MAX(id), 0) FROM group_messages WHERE group_id=?", (gid,)).fetchone()[0]
    con.execute("UPDATE chat_group_members SET last_read_id=MAX(last_read_id, ?) WHERE group_id=? AND user_id=?", (newest, gid, me))
    people = {}
    out = {"group": group_view(con, user, g), "messages": [gmsg(con, m, me, people) for m in rows], "has_more": more,
           "can_send": True, "reason": None}
    # Refresh the cards of sessions that changed since the reader's newest copy (progress, finished, cancelled).
    if after:
        from .together import recent_summaries
        out["together_updates"] = recent_summaries(con, f"g:{gid}", me)
    return out


@router.post("/groups/{gid}/messages")
def group_send(gid: int, data: GroupMessageIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    from .social import IMAGE_URL, _rate
    _group_for(con, user, gid)
    body = (data.body or "").strip()[:2000]
    image = data.image if data.image and IMAGE_URL.match(data.image) else None
    if image and not os.path.exists(os.path.join(MEDIA_DIR, image.rsplit("/", 1)[1])):
        image = None
    if not (body or image):
        raise HTTPException(400, "empty_message")
    t = _time()
    recent = [x for x in _rate.get(user["id"], []) if t - x < 30]
    if len(recent) >= 20:
        raise HTTPException(429, "slow_down")
    _rate[user["id"]] = recent + [t]
    mid = con.execute("INSERT INTO group_messages(group_id, sender_id, kind, body, image, created_at) VALUES (?,?,?,?,?,?)",
                      (gid, user["id"], "text", body, image, now())).lastrowid
    con.execute("UPDATE chat_groups SET last_message_at=? WHERE id=?", (now(), gid))
    con.execute("UPDATE chat_group_members SET last_read_id=? WHERE group_id=? AND user_id=?", (mid, gid, user["id"]))
    return gmsg(con, con.execute("SELECT * FROM group_messages WHERE id=?", (mid,)).fetchone(), user["id"], {})


@router.delete("/groups/{gid}/messages/{mid}")
def group_unsend(gid: int, mid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _group_for(con, user, gid)
    m = con.execute("SELECT * FROM group_messages WHERE id=? AND group_id=?", (mid, gid)).fetchone()
    if not m or m["sender_id"] != user["id"] or m["kind"] != "text":
        raise HTTPException(404, "not_found")
    con.execute("UPDATE group_messages SET body='', image=NULL, deleted=1 WHERE id=?", (mid,))
    try:
        con.commit()
        con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception:
        pass
    return {"ok": True}


def _streak_fields(st: dict) -> dict:
    return {"streak": st["current"], "streak_today": st["today"]}
