"""Socials: presence/status, profiles (avatar, banner, bio), friends, blocking and direct messages.

Everyone on the server can see everyone (minus blocks). Friend requests sit on top of that.
Status privacy: each person picks who sees their status (everyone / friends / nobody); people who
can't see it get "offline", like "appear offline".
"""
import json
import os
import re
import secrets
from time import time as _time

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel

from ..common import get_current_user, user_settings
from ..db import MEDIA_DIR, get_db, now
from ..perms import can_view, course_of_system, course_of_topic, enroll, is_member
from .study import _activity_days, _streak

router = APIRouter(prefix="/api")

ONLINE_WINDOW = 150  # seconds since the last heartbeat before someone counts as offline
STATUS_MODES = ("auto", "dnd", "invisible")
VISIBILITY = ("everyone", "friends", "nobody")
MSG_PRIVACY = ("everyone", "friends")
BANNER_COLORS = ("teal", "ocean", "dusk", "plum", "rose", "amber", "forest", "graphite")
IMAGE_URL = re.compile(r"^/media/[A-Za-z0-9._-]{6,80}\.(png|jpe?g|gif|webp)$", re.I)
IMG_LIMITS = {"avatar": 1_000_000, "banner": 2_500_000}
STATUS_RANK = {"studying": 0, "online": 0, "away": 1, "dnd": 2, "offline": 3}


# ------------------------------------------------------------------ relationships
def _block_sets(con, me_id):
    i_blocked = {r[0] for r in con.execute("SELECT blocked_id FROM blocks WHERE blocker_id=?", (me_id,))}
    blocked_me = {r[0] for r in con.execute("SELECT blocker_id FROM blocks WHERE blocked_id=?", (me_id,))}
    return i_blocked, blocked_me


def _relations(con, me_id) -> dict:
    rel = {}
    for r in con.execute("SELECT requester_id, addressee_id, status FROM friendships WHERE requester_id=? OR addressee_id=?",
                         (me_id, me_id)):
        other = r["addressee_id"] if r["requester_id"] == me_id else r["requester_id"]
        if r["status"] == "accepted":
            rel[other] = "friend"
        elif rel.get(other) != "friend":
            rel[other] = "outgoing" if r["requester_id"] == me_id else "incoming"
    return rel


def relation(con, me_id, other_id) -> str:
    if me_id == other_id:
        return "self"
    if con.execute("SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?", (me_id, other_id)).fetchone():
        return "blocked"
    return _relations(con, me_id).get(other_id, "none")


def _hidden_from(con, me_id, other_id) -> bool:
    """True if `other` blocked me: then I can't see or reach them at all."""
    return bool(con.execute("SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?", (other_id, me_id)).fetchone())


def _get_user(con, uid):
    u = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not u:
        raise HTTPException(404, "not_found")
    return u


# ------------------------------------------------------------------ presence
def status_visible(u, rel) -> bool:
    if rel == "self":
        return True
    vis = u["status_visibility"] or "everyone"
    return vis == "everyone" or (vis == "friends" and rel == "friend")


def presence(con, viewer, u, rel) -> dict:
    if not status_visible(u, rel):
        return {"status": "offline", "course": None, "last_seen": None}
    t = now()
    last = u["last_seen"] or 0
    mode = u["status_mode"] or "auto"
    out = {"status": "offline", "course": None, "last_seen": last or None}
    if mode == "invisible" and rel != "self":
        out["last_seen"] = None
        return out
    if t - last > ONLINE_WINDOW:
        return out
    if mode == "dnd":
        out["status"] = "dnd"
    elif mode == "invisible":  # what you see about yourself while invisible
        out["status"] = "offline"
    elif u["presence"] == "idle":
        out["status"] = "away"
    elif u["presence"] == "studying":
        out["status"] = "studying"
    else:
        out["status"] = "online"
    if u["presence"] == "studying" and u["presence_course_id"] and out["status"] in ("studying", "dnd"):
        c = con.execute("SELECT id, title, icon, visibility, owner_id FROM courses WHERE id=?", (u["presence_course_id"],)).fetchone()
        # Don't leak the name of a private course to people who can't open it.
        if c and can_view(con, viewer, c):
            out["course"] = {"id": c["id"], "title": c["title"], "icon": c["icon"]}
    return out


def person(con, viewer, u, rel) -> dict:
    return {
        "id": u["id"], "username": u["username"], "display_name": u["display_name"] or u["username"],
        "avatar": u["avatar"], "banner": u["banner"], "banner_color": u["banner_color"] or "teal",
        "bio": u["bio"] or "", "relation": rel, "presence": presence(con, viewer, u, rel),
        "is_admin": bool(u["is_admin"]), "stage": u["stage"],
    }


class PresenceIn(BaseModel):
    state: str = "active"  # active | idle (no input for ~15 min while the tab is open)
    studying: bool = False
    topic_id: int | None = None
    system_id: int | None = None
    course_id: int | None = None


def _resolve_study_course(con, user, data: PresenceIn):
    cid = None
    try:
        if data.topic_id:
            cid = course_of_topic(con, data.topic_id)
        elif data.system_id:
            cid = course_of_system(con, data.system_id)
        elif data.course_id:
            cid = data.course_id
    except HTTPException:
        cid = None
    if not cid:  # global review: use the course of the card answered most recently
        r = con.execute(
            "SELECT s.course_id FROM review_log l JOIN cards c ON c.id=l.card_id JOIN topics t ON t.id=c.topic_id "
            "JOIN systems s ON s.id=t.system_id WHERE l.user_id=? AND l.reviewed_at>? ORDER BY l.id DESC LIMIT 1",
            (user["id"], now() - 900)).fetchone()
        cid = r[0] if r else user_settings(user).get("active_course_id") or None
    if cid:
        c = con.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone()
        if not c or not can_view(con, user, c):
            cid = None
    return cid


def _counts(con, uid, user=None) -> dict:
    i_blocked, _ = _block_sets(con, uid)
    unread_rows = con.execute(
        "SELECT sender_id, COUNT(*) FROM messages WHERE recipient_id=? AND read_at IS NULL GROUP BY sender_id", (uid,)).fetchall()
    unread = sum(n for s, n in unread_rows if s not in i_blocked)
    unread += con.execute(  # group chats: messages after the last one I read, not mine
        "SELECT COUNT(*) FROM group_messages g JOIN chat_group_members m ON m.group_id=g.group_id AND m.user_id=? "
        "WHERE g.id>m.last_read_id AND g.deleted=0 AND (g.sender_id IS NULL OR g.sender_id!=?)", (uid, uid)).fetchone()[0]
    requests = con.execute(
        "SELECT COUNT(*) FROM friendships f WHERE f.addressee_id=? AND f.status='pending' "
        "AND f.requester_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id=?)", (uid, uid)).fetchone()[0]
    notes = con.execute("SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL", (uid,)).fetchone()[0]
    out = {"unread": unread, "requests": requests, "notifications": notes}
    if user is not None:
        from .reports import open_report_count
        out["to_fix"] = open_report_count(con, user)
    return out


@router.post("/presence")
def heartbeat(data: PresenceIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    cid = _resolve_study_course(con, user, data) if data.studying and data.state != "idle" else None
    state = "idle" if data.state == "idle" else ("studying" if cid else "online")
    con.execute("UPDATE users SET last_seen=?, presence=?, presence_course_id=? WHERE id=?", (now(), state, cid, user["id"]))
    return {**_counts(con, user["id"], user), "status_mode": user["status_mode"] or "auto"}


@router.post("/presence/leave")
def leave(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("UPDATE users SET last_seen=?, presence=NULL, presence_course_id=NULL WHERE id=?",
                (now() - ONLINE_WINDOW - 1, user["id"]))
    return {"ok": True}


@router.get("/social/counts")
def counts(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return _counts(con, user["id"], user)


# ------------------------------------------------------------------ my social settings / profile images
class SocialIn(BaseModel):
    status_mode: str | None = None
    status_visibility: str | None = None
    message_privacy: str | None = None
    bio: str | None = None
    banner_color: str | None = None


@router.patch("/me/social")
def update_social(data: SocialIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    sets = {}
    if data.status_mode in STATUS_MODES:
        sets["status_mode"] = data.status_mode
    if data.status_visibility in VISIBILITY:
        sets["status_visibility"] = data.status_visibility
    if data.message_privacy in MSG_PRIVACY:
        sets["message_privacy"] = data.message_privacy
    if data.bio is not None:
        sets["bio"] = re.sub(r"\s+\n", "\n", data.bio.strip())[:160]
    if data.banner_color in BANNER_COLORS:
        sets["banner_color"] = data.banner_color
    if sets:
        con.execute(f"UPDATE users SET {', '.join(k + '=?' for k in sets)} WHERE id=?", (*sets.values(), user["id"]))
    u = _get_user(con, user["id"])
    return person(con, u, u, "self") | {"status_mode": u["status_mode"], "status_visibility": u["status_visibility"],
                                        "message_privacy": u["message_privacy"]}


def _sniff(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


def _remove_media(name):
    if name and re.match(r"^/media/(av|bn)_[a-f0-9]{20}\.(jpg|png|webp)$", name):
        try:
            os.remove(os.path.join(MEDIA_DIR, name.rsplit("/", 1)[1]))
        except OSError:
            pass


@router.post("/me/image/{kind}")
def upload_profile_image(kind: str, file: UploadFile = File(...), user=Depends(get_current_user),
                         con=Depends(get_db, scope="function")):
    if kind not in IMG_LIMITS:
        raise HTTPException(404, "not_found")
    data = file.file.read(IMG_LIMITS[kind] + 1)
    if len(data) > IMG_LIMITS[kind]:
        raise HTTPException(400, "image_too_large")
    ext = _sniff(data)
    if not ext:
        raise HTTPException(400, "file_type_not_allowed")
    name = f"{'av' if kind == 'avatar' else 'bn'}_{secrets.token_hex(10)}{ext}"
    with open(os.path.join(MEDIA_DIR, name), "wb") as f:
        f.write(data)
    _remove_media(user[kind])
    con.execute(f"UPDATE users SET {kind}=? WHERE id=?", (f"/media/{name}", user["id"]))
    return {"url": f"/media/{name}"}


@router.delete("/me/image/{kind}")
def delete_profile_image(kind: str, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if kind not in IMG_LIMITS:
        raise HTTPException(404, "not_found")
    _remove_media(user[kind])
    con.execute(f"UPDATE users SET {kind}=NULL WHERE id=?", (user["id"],))
    return {"ok": True}


# ------------------------------------------------------------------ people
def _touch(con, user):
    """Whoever is loading a page is clearly here, even if their first heartbeat hasn't landed yet."""
    con.execute("UPDATE users SET last_seen=?, presence=COALESCE(presence, 'online') WHERE id=? "
                "AND (last_seen IS NULL OR last_seen < ?)", (now(), user["id"], now() - ONLINE_WINDOW))


@router.get("/people")
def people(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _touch(con, user)
    i_blocked, blocked_me = _block_sets(con, user["id"])
    rels = _relations(con, user["id"])
    out = []
    for u in con.execute("SELECT * FROM users ORDER BY COALESCE(display_name, username) COLLATE NOCASE"):
        if u["id"] in blocked_me or u["id"] in i_blocked:
            continue
        rel = "self" if u["id"] == user["id"] else rels.get(u["id"], "none")
        out.append(person(con, user, u, rel))
    friend_first = {"self": -1, "friend": 0, "incoming": 1, "outgoing": 2, "none": 3}
    out.sort(key=lambda p: (p["relation"] != "self", STATUS_RANK[p["presence"]["status"]], friend_first[p["relation"]],
                            p["display_name"].lower()))
    return out


@router.get("/people/{uid}")
def profile(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if _hidden_from(con, user["id"], uid):
        raise HTTPException(404, "not_found")
    if uid == user["id"]:
        _touch(con, user)
    u = _get_user(con, uid)
    rel = relation(con, user["id"], uid)
    out = person(con, user, u, rel)
    if rel == "blocked":
        out["presence"] = {"status": "offline", "course": None, "last_seen": None}
        return out | {"stats": None, "courses": [], "can_message": False, "friends": 0}
    settings = user_settings(u)
    days = _activity_days(con, uid, settings)
    streak, longest = _streak(set(days), settings)
    learned = con.execute("SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state!='new'", (uid,)).fetchone()[0]
    mature = con.execute("SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state='review' AND stability>=21",
                         (uid,)).fetchone()[0]
    week = con.execute("SELECT COUNT(*) FROM review_log WHERE user_id=? AND reviewed_at>? AND mode!='drill'",
                       (uid, now() - 7 * 86400)).fetchone()[0]
    from datetime import date as _date, timedelta as _td
    week_secs = con.execute("SELECT COALESCE(SUM(seconds),0) FROM study_time WHERE user_id=? AND day>=?",
                            (uid, (_date.today() - _td(days=6)).isoformat())).fetchone()[0]
    courses = [dict(r) for r in con.execute(
        "SELECT c.id, c.title, c.icon, c.visibility FROM course_members m JOIN courses c ON c.id=m.course_id "
        "WHERE m.user_id=? AND c.visibility IN ('public','featured') ORDER BY c.visibility DESC, c.title", (uid,))]
    friends = con.execute("SELECT COUNT(*) FROM friendships WHERE status='accepted' AND (requester_id=? OR addressee_id=?)",
                          (uid, uid)).fetchone()[0]
    ok, reason = can_message(con, user, u, rel)
    return out | {
        "stats": {"streak": streak, "longest": longest, "learned": learned, "mature": mature, "reviews_7d": week,
                  "seconds_7d": week_secs},
        "courses": courses, "friends": friends, "can_message": ok, "message_block_reason": reason,
        "joined": u["created_at"],
    }


# ------------------------------------------------------------------ friends
def _social_notify(con, to_id, kind, actor, url):
    from ..notify import notify
    target = con.execute("SELECT * FROM users WHERE id=?", (to_id,)).fetchone()
    if target:
        notify(con, target, kind, url=url, push=bool(user_settings(target).get("notify_social", True)),
               name=actor["display_name"] or actor["username"])

@router.post("/friends/{uid}")
def add_friend(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    me = user["id"]
    if uid == me:
        raise HTTPException(400, "cannot_friend_self")
    if _hidden_from(con, me, uid):
        raise HTTPException(404, "not_found")
    _get_user(con, uid)
    rel = relation(con, me, uid)
    if rel == "blocked":
        raise HTTPException(400, "unblock_first")
    if rel == "incoming":  # they already asked: adding them back accepts
        con.execute("UPDATE friendships SET status='accepted', responded_at=? WHERE requester_id=? AND addressee_id=?",
                    (now(), uid, me))
        _social_notify(con, uid, "friend_accepted", user, "/people/%d" % me)
        return {"relation": "friend"}
    if rel == "none":
        cur = con.execute("INSERT OR IGNORE INTO friendships(requester_id, addressee_id, status, created_at) VALUES (?,?,'pending',?)",
                          (me, uid, now()))
        if cur.rowcount:
            _social_notify(con, uid, "friend_request", user, "/people?tab=requests")
        return {"relation": "outgoing"}
    return {"relation": rel}


@router.post("/friends/{uid}/accept")
def accept_friend(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    cur = con.execute("UPDATE friendships SET status='accepted', responded_at=? "
                      "WHERE requester_id=? AND addressee_id=? AND status='pending'", (now(), uid, user["id"]))
    if cur.rowcount != 1:
        raise HTTPException(404, "not_found")
    _social_notify(con, uid, "friend_accepted", user, "/people/%d" % user["id"])
    return {"relation": "friend"}


@router.post("/friends/{uid}/decline")
def decline_friend(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM friendships WHERE requester_id=? AND addressee_id=? AND status='pending'", (uid, user["id"]))
    return {"relation": "none"}


@router.delete("/friends/{uid}")
def remove_friend(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Unfriend, or cancel a request I sent."""
    con.execute("DELETE FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)",
                (user["id"], uid, uid, user["id"]))
    return {"relation": "none"}


# ------------------------------------------------------------------ blocking
@router.get("/blocks")
def list_blocks(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    rows = con.execute("SELECT u.* FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC",
                       (user["id"],)).fetchall()
    return [{"id": u["id"], "display_name": u["display_name"] or u["username"], "username": u["username"], "avatar": u["avatar"]}
            for u in rows]


@router.post("/blocks/{uid}")
def block(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if uid == user["id"]:
        raise HTTPException(400, "cannot_block_self")
    _get_user(con, uid)
    con.execute("INSERT OR IGNORE INTO blocks(blocker_id, blocked_id, created_at) VALUES (?,?,?)", (user["id"], uid, now()))
    con.execute("DELETE FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)",
                (user["id"], uid, uid, user["id"]))
    return {"relation": "blocked"}


@router.delete("/blocks/{uid}")
def unblock(uid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?", (user["id"], uid))
    return {"relation": "none"}


# ------------------------------------------------------------------ messages
def can_message(con, me, other, rel=None):
    rel = rel or relation(con, me["id"], other["id"])
    if rel == "self":
        return False, "self"
    if rel == "blocked":
        return False, "you_blocked"
    if _hidden_from(con, me["id"], other["id"]):
        return False, "unavailable"
    if (other["message_privacy"] or "everyone") == "friends" and rel != "friend":
        return False, "friends_only"
    return True, None


def _can_invite(con, user, course) -> bool:
    """Private courses can only be passed on by their owner (or an admin); shared ones by anyone who sees them."""
    if not course or not can_view(con, user, course):
        return False
    return course["visibility"] != "private" or course["owner_id"] == user["id"] or bool(user["is_admin"])


def _msg(con, m, me_id, courses_cache: dict) -> dict:
    course = None
    if m["course_id"]:
        if m["course_id"] not in courses_cache:
            c = con.execute("SELECT id, title, icon, color, visibility FROM courses WHERE id=?", (m["course_id"],)).fetchone()
            courses_cache[m["course_id"]] = dict(c) if c else None
        c = courses_cache[m["course_id"]]
        if c:
            course = c | {"joined": bool(con.execute("SELECT 1 FROM course_members WHERE user_id=? AND course_id=?",
                                                          (me_id, c["id"])).fetchone())}
    d = {
        "id": m["id"], "mine": m["sender_id"] == me_id, "body": m["body"], "image": m["image"], "course": course,
        "had_course": bool(m["course_id"]) or None, "created_at": m["created_at"], "read_at": m["read_at"],
        "deleted": bool(m["deleted"]), "kind": m["kind"] or "text", "meta": json.loads(m["meta"]) if m["meta"] else None,
    }
    if d["kind"] == "together" and m["together_id"]:
        from .together import summary
        d["together"] = summary(con, m["together_id"], me_id)
    return d


@router.get("/messages")
def conversations(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    from .together import chat_streak, user_chat_key
    me = user["id"]
    i_blocked, _ = _block_sets(con, me)
    rows = con.execute(
        "SELECT other, MAX(id) AS last_id FROM ("
        " SELECT recipient_id AS other, id FROM messages WHERE sender_id=:me"
        " UNION ALL SELECT sender_id AS other, id FROM messages WHERE recipient_id=:me"
        ") GROUP BY other ORDER BY last_id DESC LIMIT 200", {"me": me}).fetchall()
    unread = dict(con.execute("SELECT sender_id, COUNT(*) FROM messages WHERE recipient_id=? AND read_at IS NULL GROUP BY sender_id",
                              (me,)).fetchall())
    rels = _relations(con, me)
    out, cache = [], {}
    for r in rows:
        if r["other"] in i_blocked:
            continue
        u = con.execute("SELECT * FROM users WHERE id=?", (r["other"],)).fetchone()
        if not u:
            continue
        hidden = _hidden_from(con, me, u["id"])
        p = person(con, user, u, rels.get(u["id"], "none"))
        if hidden:
            p["presence"] = {"status": "offline", "course": None, "last_seen": None}
        last = con.execute("SELECT * FROM messages WHERE id=?", (r["last_id"],)).fetchone()
        st = chat_streak(con, user_chat_key(me, u["id"]), user)
        out.append({"user": p, "last": _msg(con, last, me, cache), "unread": unread.get(u["id"], 0),
                    "streak": st["current"], "streak_today": st["today"]})
    return out


@router.get("/messages/{uid}")
def thread(uid: int, before: int | None = None, after: int | None = None, user=Depends(get_current_user),
           con=Depends(get_db, scope="function")):
    me = user["id"]
    other = _get_user(con, uid)
    rel = relation(con, me, uid)
    hidden = _hidden_from(con, me, uid)
    where, args = "((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))", [me, uid, uid, me]
    if after:
        rows = con.execute(f"SELECT * FROM messages WHERE {where} AND id>? ORDER BY id LIMIT 200", (*args, after)).fetchall()
        more = False
    else:
        q = f"SELECT * FROM messages WHERE {where}" + (" AND id<?" if before else "") + " ORDER BY id DESC LIMIT 51"
        rows = con.execute(q, (*args, before) if before else args).fetchall()
        more = len(rows) > 50
        rows = list(reversed(rows[:50]))
    con.execute("UPDATE messages SET read_at=? WHERE sender_id=? AND recipient_id=? AND read_at IS NULL", (now(), uid, me))
    p = person(con, user, other, rel)
    if hidden:
        p["presence"] = {"status": "offline", "course": None, "last_seen": None}
        p["avatar"] = p["banner"] = None
        p["bio"] = ""
    ok, reason = can_message(con, user, other, rel)
    # Read receipt for my newest message, so the thread can show "Read".
    last_read = con.execute("SELECT MAX(id) FROM messages WHERE sender_id=? AND recipient_id=? AND read_at IS NOT NULL",
                            (me, uid)).fetchone()[0]
    cache = {}
    from .together import active_summary, chat_streak, recent_summaries, user_chat_key
    key = user_chat_key(me, uid)
    out = {"user": p, "messages": [_msg(con, m, me, cache) for m in rows], "has_more": more,
           "can_send": ok, "reason": reason, "last_read_id": last_read,
           "streak": chat_streak(con, key, user), "together": active_summary(con, key, me)}
    if after:
        out["together_updates"] = recent_summaries(con, key, me)
    return out


class MessageIn(BaseModel):
    body: str = ""
    image: str | None = None
    course_id: int | None = None


_rate: dict[int, list[float]] = {}


@router.post("/messages/{uid}")
def send(uid: int, data: MessageIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    other = _get_user(con, uid)
    ok, reason = can_message(con, user, other)
    if not ok:
        raise HTTPException(403, f"cannot_message_{reason}")
    body = (data.body or "").strip()[:2000]
    image = data.image if data.image and IMAGE_URL.match(data.image) else None
    if image and not os.path.exists(os.path.join(MEDIA_DIR, image.rsplit("/", 1)[1])):
        image = None
    course_id = None
    if data.course_id:
        c = con.execute("SELECT * FROM courses WHERE id=?", (data.course_id,)).fetchone()
        if not _can_invite(con, user, c):
            raise HTTPException(403, "cannot_invite_course")
        course_id = c["id"]
    if not (body or image or course_id):
        raise HTTPException(400, "empty_message")
    t = _time()
    recent = [x for x in _rate.get(user["id"], []) if t - x < 30]
    if len(recent) >= 20:
        raise HTTPException(429, "slow_down")
    _rate[user["id"]] = recent + [t]
    mid = con.execute("INSERT INTO messages(sender_id, recipient_id, body, image, course_id, created_at) VALUES (?,?,?,?,?,?)",
                      (user["id"], uid, body, image, course_id, now())).lastrowid
    m = con.execute("SELECT * FROM messages WHERE id=?", (mid,)).fetchone()
    return _msg(con, m, user["id"], {})


@router.delete("/messages/item/{mid}")
def unsend(mid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    m = con.execute("SELECT * FROM messages WHERE id=?", (mid,)).fetchone()
    if not m or m["sender_id"] != user["id"] or (m["kind"] or "text") != "text":
        raise HTTPException(404, "not_found")
    con.execute("UPDATE messages SET body='', image=NULL, course_id=NULL, deleted=1 WHERE id=?", (mid,))
    # With secure_delete on, checkpointing now also clears the old text from the write-ahead log.
    try:
        con.commit()
        con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception:
        pass
    return {"ok": True}


@router.post("/messages/item/{mid}/join")
def join_from_invite(mid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    m = con.execute("SELECT * FROM messages WHERE id=?", (mid,)).fetchone()
    if not m or m["recipient_id"] != user["id"] or not m["course_id"] or m["deleted"]:
        raise HTTPException(404, "not_found")
    sender = con.execute("SELECT * FROM users WHERE id=?", (m["sender_id"],)).fetchone()
    course = con.execute("SELECT * FROM courses WHERE id=?", (m["course_id"],)).fetchone()
    # The sender must still be allowed to share it (e.g. still the owner of the private course).
    if not sender or not course or not _can_invite(con, sender, course) or _hidden_from(con, user["id"], sender["id"]):
        raise HTTPException(403, "invite_no_longer_valid")
    if not is_member(con, user, course["id"]):
        if course["visibility"] != "private" and (course["join_policy"] or "open") == "closed" \
                and course["owner_id"] != user["id"] and not user["is_admin"]:
            raise HTTPException(403, "join_closed")  # an invite gets past a join code, not a closed course
        enroll(con, user["id"], course["id"], share=user_settings(user).get("share_progress_default", True))
    return {"course_id": course["id"]}


@router.get("/messages-courses")
def invitable_courses(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Courses I can attach to a message."""
    rows = con.execute(
        "SELECT c.* FROM courses c LEFT JOIN course_members m ON m.course_id=c.id AND m.user_id=? "
        "WHERE c.owner_id=? OR m.user_id IS NOT NULL ORDER BY CASE c.visibility WHEN 'private' THEN 0 ELSE 1 END, c.title",
        (user["id"], user["id"])).fetchall()
    return [{"id": c["id"], "title": c["title"], "icon": c["icon"], "visibility": c["visibility"]}
            for c in rows if _can_invite(con, user, c)]


# ------------------------------------------------------------------ peers on the learning path
def path_peers(con, viewer, course_id: int, topic_ids: list[int]) -> dict:
    """Where other members are on a system's path: each person sits on the furthest bubble they've
    quizzed on (first learn/review answer on that topic). Only members who share their progress in
    this course (the leaderboard setting) are shown, and never someone blocked either way."""
    from .auth_routes import site_settings
    if not topic_ids or not site_settings(con)["leaderboards"]:
        return {}
    order = {tid: i for i, tid in enumerate(topic_ids)}
    marks = ",".join("?" * len(topic_ids))
    # From card progress (indexed by card), not the full answer log: same answer, far less to read.
    rows = con.execute(
        f"SELECT p.user_id, c.topic_id, MIN(COALESCE(p.introduced_at, p.last_review, 0)) AS first_at FROM cards c "
        f"JOIN card_progress p ON p.card_id=c.id AND p.state!='new' "
        f"JOIN course_members m ON m.user_id=p.user_id AND m.course_id=? AND m.share_progress=1 "
        f"WHERE c.topic_id IN ({marks}) AND p.user_id!=? "
        f"GROUP BY p.user_id, c.topic_id", (course_id, *topic_ids, viewer["id"])).fetchall()
    if not rows:
        return {}
    i_blocked, blocked_me = _block_sets(con, viewer["id"])
    furthest: dict[int, tuple] = {}
    for r in rows:
        if r["user_id"] in i_blocked or r["user_id"] in blocked_me:
            continue
        cur = furthest.get(r["user_id"])
        if cur is None or order[r["topic_id"]] > order[cur[0]]:
            furthest[r["user_id"]] = (r["topic_id"], r["first_at"])
    if not furthest:
        return {}
    rels = _relations(con, viewer["id"])
    users = {u["id"]: u for u in con.execute(
        f"SELECT * FROM users WHERE id IN ({','.join('?' * len(furthest))})", tuple(furthest))}
    out: dict[int, list] = {}
    for uid, (tid, first_at) in furthest.items():
        u = users.get(uid)
        if not u:
            continue
        rel = rels.get(uid, "none")
        out.setdefault(tid, []).append({
            "id": uid, "display_name": u["display_name"] or u["username"], "avatar": u["avatar"], "stage": u["stage"],
            "friend": rel == "friend", "since": first_at, "status": presence(con, viewer, u, rel)["status"],
        })
    for tid in out:  # friends first, then whoever got there most recently
        out[tid].sort(key=lambda p: (not p["friend"], -(p["since"] or 0)))
    return out


def quiz_peers(con, viewer, course_id: int, set_ids: list[int]) -> dict:
    """Where other members are on the quiz map: each person sits on the furthest quiz topic they've started a
    run on. Same privacy rules as the learning path (share_progress, leaderboards on, no blocked people)."""
    from .auth_routes import site_settings
    if not set_ids or not site_settings(con)["leaderboards"]:
        return {}
    order = {sid: i for i, sid in enumerate(set_ids)}
    marks = ",".join("?" * len(set_ids))
    rows = con.execute(
        f"SELECT r.user_id, r.set_id, MAX(r.started_at) AS at FROM quiz_runs r "
        f"JOIN course_members m ON m.user_id=r.user_id AND m.course_id=? AND m.share_progress=1 "
        f"WHERE r.set_id IN ({marks}) AND r.user_id!=? GROUP BY r.user_id, r.set_id", (course_id, *set_ids, viewer["id"])).fetchall()
    if not rows:
        return {}
    i_blocked, blocked_me = _block_sets(con, viewer["id"])
    furthest: dict[int, tuple] = {}
    for r in rows:
        if r["user_id"] in i_blocked or r["user_id"] in blocked_me:
            continue
        cur = furthest.get(r["user_id"])
        if cur is None or order[r["set_id"]] > order[cur[0]]:
            furthest[r["user_id"]] = (r["set_id"], r["at"])
    if not furthest:
        return {}
    rels = _relations(con, viewer["id"])
    users = {u["id"]: u for u in con.execute(
        f"SELECT * FROM users WHERE id IN ({','.join('?' * len(furthest))})", tuple(furthest))}
    out: dict[int, list] = {}
    for uid, (sid, at) in furthest.items():
        u = users.get(uid)
        if not u:
            continue
        rel = rels.get(uid, "none")
        out.setdefault(sid, []).append({
            "id": uid, "display_name": u["display_name"] or u["username"], "avatar": u["avatar"], "stage": u["stage"],
            "friend": rel == "friend", "since": at, "status": presence(con, viewer, u, rel)["status"],
        })
    for sid in out:
        out[sid].sort(key=lambda p: (not p["friend"], -(p["since"] or 0)))
    return out
