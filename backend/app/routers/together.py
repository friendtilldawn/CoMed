"""Do together: someone in a chat (direct or group) picks a quiz topic or a set of flashcards and how many
items; everyone in that chat gets the same items. It's done when everyone who was in the chat at the start has
finished; doing one on consecutive days builds the chat's streak.

Rules: one session per chat at a time. Once started it's fixed: finish it, or the person who started it cancels.
Only people who can open the course (members, or previewers on an item marked free) can be asked to join, so a
session never waits on someone who can't play. Quiz answers count towards each person's streak and daily goal like
any quiz answer; flashcards here are a self-check (no scheduling changes).
"""
import json
import random

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import get_current_user, study_date, today_date, user_settings
from ..db import get_db, now
from ..perms import can_preview, can_view, set_is_free, system_is_free, topic_is_free

router = APIRouter(prefix="/api")

KINDS = ("quiz", "cards")
MAX_ITEMS = 50


# ------------------------------------------------------------------ chats
def user_chat_key(a: int, b: int) -> str:
    lo, hi = sorted((int(a), int(b)))
    return f"u:{lo}:{hi}"


def chat_members(con, key: str) -> list[int]:
    if key.startswith("g:"):
        from .groups import group_member_ids
        return group_member_ids(con, int(key[2:]))
    _, a, b = key.split(":")
    return [int(a), int(b)]


def _in_chat(con, key: str, uid: int) -> bool:
    return uid in chat_members(con, key)


def _post(con, s, sender_id: int, kind: str, body: str, together_id=None, meta=None):
    """Put a line into the session's chat: the Do together card itself, or a system line."""
    key = s["chat_key"]
    meta_s = json.dumps(meta) if meta else None
    if key.startswith("g:"):
        gid = int(key[2:])
        con.execute("INSERT INTO group_messages(group_id, sender_id, kind, body, together_id, meta, created_at) VALUES (?,?,?,?,?,?,?)",
                    (gid, sender_id, kind, body, together_id, meta_s, now()))
        con.execute("UPDATE chat_groups SET last_message_at=? WHERE id=?", (now(), gid))
    else:
        a, b = chat_members(con, key)
        other = b if sender_id == a else a
        con.execute("INSERT INTO messages(sender_id, recipient_id, body, kind, together_id, meta, created_at) VALUES (?,?,?,?,?,?,?)",
                    (sender_id, other, body, kind, together_id, meta_s, now()))


def _notify(con, uid: int, kind: str, actor, title: str, url: str):
    from ..notify import notify
    target = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if target:
        notify(con, target, kind, url=url, push=bool(user_settings(target).get("notify_social", True)),
               name=(actor["display_name"] or actor["username"]) if actor else "", title=title)


def _chat_url(key: str, me_id: int) -> str:
    if key.startswith("g:"):
        return f"/messages/g/{key[2:]}"
    a, b = (int(x) for x in key.split(":")[1:])
    return f"/messages/{b if me_id == a else a}"


# ------------------------------------------------------------------ streak
def chat_streak(con, key: str, user) -> dict:
    """Consecutive study days with a finished session in this chat (counted in the reader's time zone)."""
    from .study import _streak
    settings = user_settings(user)
    days = {r[0] for r in con.execute("SELECT done_day FROM together_sessions WHERE chat_key=? AND status='done' AND done_day IS NOT NULL", (key,))}
    current, longest = _streak(days, settings)
    return {"current": current, "longest": longest, "today": today_date(settings) in days}


# ------------------------------------------------------------------ access
def can_open(con, user, s) -> bool:
    """May this person play the session's items? Members of the course, or previewers on free items."""
    c = con.execute("SELECT * FROM courses WHERE id=?", (s["course_id"],)).fetchone()
    if not c:
        return False
    if can_view(con, user, c):
        return True
    if not can_preview(con, user, c):
        return False
    if s["kind"] == "quiz":
        row = con.execute("SELECT * FROM quiz_sets WHERE id=?", (s["set_id"],)).fetchone()
        return bool(row and set_is_free(row))
    if s["topic_id"]:
        return topic_is_free(con, s["topic_id"])
    return system_is_free(con, s["system_id"])


def _session(con, sid: int):
    s = con.execute("SELECT * FROM together_sessions WHERE id=?", (sid,)).fetchone()
    if not s:
        raise HTTPException(404, "not_found")
    return s


def _session_for(con, user, sid: int):
    s = _session(con, sid)
    if not _in_chat(con, s["chat_key"], user["id"]):
        raise HTTPException(404, "not_found")
    return s


# ------------------------------------------------------------------ summaries (the card in the chat)
def summary(con, sid: int, me_id: int) -> dict | None:
    s = con.execute("SELECT * FROM together_sessions WHERE id=?", (sid,)).fetchone()
    if not s:
        return None
    items = json.loads(s["item_ids"])
    parts = json.loads(s["participants"])
    members = set(chat_members(con, s["chat_key"]))
    results = {r["user_id"]: r for r in con.execute("SELECT * FROM together_results WHERE session_id=?", (sid,))}
    answered = dict(con.execute("SELECT user_id, COUNT(*) FROM together_answers WHERE session_id=? GROUP BY user_id", (sid,)).fetchall())
    people = []
    for uid in parts:
        u = con.execute("SELECT id, username, display_name, avatar FROM users WHERE id=?", (uid,)).fetchone()
        if not u:
            continue
        r = results.get(uid)
        people.append({"id": u["id"], "display_name": u["display_name"] or u["username"], "avatar": u["avatar"],
                       "in_chat": uid in members, "answered": answered.get(uid, 0), "finished": bool(r),
                       "correct": r["correct"] if r else None, "total": r["total"] if r else None})
    need = [p for p in people if p["in_chat"]]
    starter = con.execute("SELECT id, username, display_name FROM users WHERE id=?", (s["starter_id"],)).fetchone() if s["starter_id"] else None
    mine = next((p for p in people if p["id"] == me_id), None)
    return {
        "id": s["id"], "kind": s["kind"], "title": s["title"], "icon": s["icon"], "n": len(items), "status": s["status"],
        "course_id": s["course_id"], "starter": {"id": starter["id"], "display_name": starter["display_name"] or starter["username"]} if starter else None,
        "is_starter": s["starter_id"] == me_id, "participant": mine is not None,
        "me": mine, "people": people, "finished_count": sum(1 for p in need if p["finished"]), "need_count": len(need),
        "created_at": s["created_at"], "ended_at": s["ended_at"],
    }


def active_summary(con, key: str, me_id: int) -> dict | None:
    r = con.execute("SELECT id FROM together_sessions WHERE chat_key=? AND status='active' ORDER BY id DESC LIMIT 1", (key,)).fetchone()
    return summary(con, r[0], me_id) if r else None


def recent_summaries(con, key: str, me_id: int) -> list[dict]:
    """Sessions whose card may have changed lately (for chats that poll for new messages)."""
    rows = con.execute("SELECT id FROM together_sessions WHERE chat_key=? AND (status='active' OR ended_at>?) ORDER BY id DESC LIMIT 5",
                       (key, now() - 2 * 86400)).fetchall()
    return [summary(con, r[0], me_id) for r in rows]


# ------------------------------------------------------------------ finishing
def _maybe_complete(con, s, last_user=None):
    """Done once everyone who started in the chat and is still in it has finished."""
    s = _session(con, s["id"])
    if s["status"] != "active":
        return False
    members = set(chat_members(con, s["chat_key"]))
    need = [u for u in json.loads(s["participants"]) if u in members]
    done = {r[0] for r in con.execute("SELECT user_id FROM together_results WHERE session_id=?", (s["id"],))}
    if not need or not all(u in done for u in need):
        return False
    starter = con.execute("SELECT * FROM users WHERE id=?", (s["starter_id"],)).fetchone() if s["starter_id"] else None
    tz_user = starter or con.execute("SELECT * FROM users WHERE id=?", (need[0],)).fetchone()
    t = now()
    con.execute("UPDATE together_sessions SET status='done', ended_at=?, done_day=? WHERE id=?",
                (t, study_date(t, user_settings(tz_user)), s["id"]))
    streak = chat_streak(con, s["chat_key"], tz_user)["current"]
    sender = last_user["id"] if last_user else need[0]
    _post(con, s, sender, "system", f"Everyone finished: {s['title']}", meta={"event": "together_done", "title": s["title"], "streak": streak})
    for uid in need:
        if not last_user or uid != last_user["id"]:
            _notify(con, uid, "together_done", last_user, s["title"], _chat_url(s["chat_key"], uid))
    return True


def member_gone(con, key: str, uid: int):
    """Someone left (or was removed from) a group: if they started the active session it's cancelled, since
    nobody else may cancel it; otherwise the rest no longer wait for them."""
    s = con.execute("SELECT * FROM together_sessions WHERE chat_key=? AND status='active'", (key,)).fetchone()
    if not s:
        return
    if s["starter_id"] == uid:
        con.execute("UPDATE together_sessions SET status='cancelled', ended_at=? WHERE id=?", (now(), s["id"]))
    else:
        _maybe_complete(con, s)


# ------------------------------------------------------------------ start
def pick_fresh(con, key: str, kind: str, ids: list[int], n: int) -> list[int]:
    """n items for a new session, avoiding what this chat already did: items never used here first (random),
    then, once those run out, the ones used longest ago. A chat that has done everything starts a new lap."""
    last_used: dict[int, int] = {}
    for r in con.execute("SELECT id, item_ids FROM together_sessions WHERE chat_key=? AND kind=? ORDER BY id", (key, kind)):
        for i in json.loads(r["item_ids"] or "[]"):
            last_used[i] = r["id"]
    fresh = [i for i in ids if i not in last_used]
    random.shuffle(fresh)
    if len(fresh) >= n:
        return fresh[:n]
    used = [i for i in ids if i in last_used]
    random.shuffle(used)  # ties (same session) in random order
    used.sort(key=lambda i: last_used[i])
    return fresh + used[:n - len(fresh)]


class TogetherIn(BaseModel):
    user_id: int | None = None     # a direct chat with this person
    group_id: int | None = None    # or a group chat
    kind: str = "quiz"             # quiz | cards
    set_id: int | None = None      # quiz topic
    topic_id: int | None = None    # cards from one subtopic
    system_id: int | None = None   # cards from a whole topic
    n: int = 5


def _pick_items(con, data: TogetherIn):
    """(course_id, title, icon, ids available) for what was picked."""
    if data.kind == "quiz":
        s = con.execute("SELECT * FROM quiz_sets WHERE id=?", (data.set_id or 0,)).fetchone()
        if not s:
            raise HTTPException(404, "not_found")
        ids = [r[0] for r in con.execute("SELECT id FROM questions WHERE set_id=? ORDER BY position, id", (s["id"],))]
        return s["course_id"], s["name"], s["icon"] or "⚡", ids
    if data.topic_id:
        t = con.execute("SELECT t.name, s.icon, s.course_id FROM topics t JOIN systems s ON s.id=t.system_id WHERE t.id=?",
                        (data.topic_id,)).fetchone()
        if not t:
            raise HTTPException(404, "not_found")
        ids = [r[0] for r in con.execute("SELECT id FROM cards WHERE topic_id=? AND disabled=0", (data.topic_id,))]
        return t["course_id"], t["name"], t["icon"] or "🗂️", ids
    s = con.execute("SELECT * FROM systems WHERE id=?", (data.system_id or 0,)).fetchone()
    if not s:
        raise HTTPException(404, "not_found")
    ids = [r[0] for r in con.execute("SELECT c.id FROM cards c JOIN topics t ON t.id=c.topic_id WHERE t.system_id=? AND c.disabled=0", (s["id"],))]
    return s["course_id"], s["name"], s["icon"] or "🗂️", ids


@router.post("/together")
def start(data: TogetherIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    me = user["id"]
    if data.group_id:
        from .groups import is_group_member
        if not is_group_member(con, data.group_id, me):
            raise HTTPException(404, "not_found")
        key = f"g:{data.group_id}"
    elif data.user_id:
        from .social import can_message
        other = con.execute("SELECT * FROM users WHERE id=?", (data.user_id,)).fetchone()
        if not other:
            raise HTTPException(404, "not_found")
        ok, reason = can_message(con, user, other)
        if not ok:
            raise HTTPException(403, f"cannot_message_{reason}")
        key = user_chat_key(me, other["id"])
    else:
        raise HTTPException(400, "together_no_chat")
    if con.execute("SELECT 1 FROM together_sessions WHERE chat_key=? AND status='active'", (key,)).fetchone():
        raise HTTPException(409, "together_active")
    course_id, title, icon, ids = _pick_items(con, data)
    participants = chat_members(con, key)
    probe = {"course_id": course_id, "kind": data.kind, "set_id": data.set_id, "topic_id": data.topic_id, "system_id": data.system_id}
    for uid in participants:
        u = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not u or not can_open(con, u, probe):
            raise HTTPException(404 if uid == me else 400, "not_found" if uid == me else "together_no_access")
    if not ids:
        raise HTTPException(400, "together_empty")
    n = max(1, min(MAX_ITEMS, int(data.n or 5), len(ids)))
    picked = pick_fresh(con, key, data.kind, ids, n)
    sid = con.execute(
        "INSERT INTO together_sessions(chat_key, group_id, starter_id, kind, course_id, set_id, topic_id, system_id, title, icon, "
        "item_ids, participants, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (key, data.group_id or None, me, data.kind, course_id, data.set_id if data.kind == "quiz" else None,
         data.topic_id if data.kind == "cards" else None, data.system_id if data.kind == "cards" and not data.topic_id else None,
         title, icon, json.dumps(picked), json.dumps(participants), now())).lastrowid
    s = _session(con, sid)
    kind_word = "quiz questions" if data.kind == "quiz" else "flashcards"
    _post(con, s, me, "together", f"Do together: {title} ({n} {kind_word})", together_id=sid)
    for uid in participants:
        if uid != me:
            _notify(con, uid, "together_started", user, title, f"/together/{sid}")
    return summary(con, sid, me)


# ------------------------------------------------------------------ play
@router.get("/together/{sid}")
def get_session(sid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """The session with its items (questions without answers, or whole cards) and what I've answered so far."""
    s = _session_for(con, user, sid)
    out = summary(con, sid, user["id"])
    out["chat_url"] = _chat_url(s["chat_key"], user["id"])
    out["streak"] = chat_streak(con, s["chat_key"], user)
    out["can_play"] = s["status"] == "active" and out["participant"] and can_open(con, user, s) and not (out["me"] or {}).get("finished")
    mine = {r["item_id"]: r for r in con.execute("SELECT * FROM together_answers WHERE session_id=? AND user_id=?", (sid, user["id"]))}
    out["answers"] = {str(k): {"correct": bool(v["correct"]), "given": v["given"]} for k, v in mine.items()}
    out["items"] = []
    if out["participant"] and can_open(con, user, s):
        ids = json.loads(s["item_ids"])
        if s["kind"] == "quiz":
            from .quiz import _question_out
            from .quiz import _with_flags
            rows = {r["id"]: r for r in con.execute(f"SELECT * FROM questions WHERE id IN ({','.join('?' * len(ids))})", ids)}
            out["items"] = _with_flags(con, user["id"], [_question_out(rows[i], False) for i in ids if i in rows])
        else:
            from .study import CARD_COLS
            rows = {r["id"]: dict(r) for r in con.execute(
                f"SELECT {CARD_COLS}, COALESCE(p.flagged,0) AS flagged FROM cards c JOIN topics t ON t.id=c.topic_id "
                f"JOIN systems s ON s.id=t.system_id LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? "
                f"WHERE c.id IN ({','.join('?' * len(ids))})", (user["id"], *ids))}
            out["items"] = [rows[i] for i in ids if i in rows]
    return out


class TogetherAnswerIn(BaseModel):
    item_id: int
    given: str = ""          # quiz: the letter (multiple choice) or the typed answer
    knew: bool | None = None  # flashcards: did I know it?


@router.post("/together/{sid}/answer")
def answer(sid: int, data: TogetherAnswerIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _session_for(con, user, sid)
    me = user["id"]
    if s["status"] != "active":
        raise HTTPException(400, "together_closed")
    if me not in json.loads(s["participants"]):
        raise HTTPException(403, "together_not_participant")
    ids = json.loads(s["item_ids"])
    if data.item_id not in ids:
        raise HTTPException(404, "not_found")
    if not can_open(con, user, s):
        raise HTTPException(403, "together_no_access")
    if con.execute("SELECT 1 FROM together_results WHERE session_id=? AND user_id=?", (sid, me)).fetchone():
        raise HTTPException(400, "together_already_finished")
    prev = con.execute("SELECT * FROM together_answers WHERE session_id=? AND user_id=? AND item_id=?", (sid, me, data.item_id)).fetchone()
    out = {}
    if s["kind"] == "quiz":
        from .quiz import _links, _norm
        from ..common import loads
        q = con.execute("SELECT * FROM questions WHERE id=?", (data.item_id,)).fetchone()
        given = (data.given or "").strip()[:500]
        if q:
            correct = (given.upper() == q["answer"].upper()) if q["type"] == "mcq" else \
                (_norm(given) != "" and _norm(given) in {_norm(a) for a in loads(q["answer"], [])})
            c = con.execute("SELECT * FROM courses WHERE id=?", (s["course_id"],)).fetchone()
            out = {"answer": q["answer"] if q["type"] == "mcq" else "", "answers": loads(q["answer"], []) if q["type"] == "blank" else [],
                   "explanation": q["explanation"], "format": q["format"], "links": _links(con, q, not can_view(con, user, c))}
        else:  # deleted since: never block anyone on it
            correct = True
        if not prev and q:
            from .study import had_activity_today
            from ..notify import streak_event_after_answer
            had_today = had_activity_today(con, me, user_settings(user))
            con.execute("INSERT INTO question_attempts(user_id, question_id, correct, given, answered_at) VALUES (?,?,?,?,?)",
                        (me, q["id"], 1 if correct else 0, given, now()))
            out["streak_event"] = streak_event_after_answer(con, user, had_today)
    else:
        given, correct = "", bool(data.knew)
    if prev:  # the first answer counts
        correct = bool(prev["correct"])
    else:
        con.execute("INSERT INTO together_answers(session_id, user_id, item_id, correct, given, answered_at) VALUES (?,?,?,?,?,?)",
                    (sid, me, data.item_id, 1 if correct else 0, given, now()))
    done = con.execute("SELECT COUNT(*), COALESCE(SUM(correct), 0), MIN(answered_at) FROM together_answers WHERE session_id=? AND user_id=?",
                       (sid, me)).fetchone()
    finished = done[0] >= len(ids)
    if finished:
        con.execute("INSERT OR IGNORE INTO together_results(session_id, user_id, correct, total, seconds, finished_at) VALUES (?,?,?,?,?,?)",
                    (sid, me, done[1], len(ids), now() - (done[2] or now()), now()))
        _maybe_complete(con, s, user)
    out.update(correct=correct, finished=finished, session=summary(con, sid, me))
    if finished:
        out["streak"] = chat_streak(con, s["chat_key"], user)
    return out


@router.post("/together/{sid}/cancel")
def cancel(sid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Only the person who started it can call it off."""
    s = _session_for(con, user, sid)
    if s["starter_id"] != user["id"]:
        raise HTTPException(403, "together_not_starter")
    if s["status"] != "active":
        raise HTTPException(400, "together_closed")
    con.execute("UPDATE together_sessions SET status='cancelled', ended_at=? WHERE id=?", (now(), sid))
    return summary(con, sid, user["id"])


@router.get("/together-options")
def options(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """What can be picked in a course: quiz topics with questions, and topics/subtopics with cards."""
    c = con.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
    if not c:
        raise HTTPException(404, "not_found")
    full = can_view(con, user, c)
    if not full and not can_preview(con, user, c):
        raise HTTPException(404, "not_found")
    sets = [{"id": r["id"], "name": r["name"], "icon": r["icon"], "total": r["n"], "free": bool(r["free_preview"])}
            for r in con.execute("SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.set_id=s.id) AS n FROM quiz_sets s "
                                 "WHERE s.course_id=? ORDER BY s.endless_only, s.position, s.id", (course_id,))
            if r["n"] and (full or set_is_free(r))]
    systems = []
    for s in con.execute("SELECT * FROM systems WHERE course_id=? ORDER BY position, id", (course_id,)).fetchall():
        subs = []
        for t in con.execute("SELECT t.*, (SELECT COUNT(*) FROM cards c WHERE c.topic_id=t.id AND c.disabled=0) AS n FROM topics t "
                             "WHERE t.system_id=? ORDER BY t.position, t.id", (s["id"],)):
            if t["n"] and (full or t["free_preview"] or s["free_preview"]):
                subs.append({"id": t["id"], "name": t["name"], "total": t["n"]})
        if subs:
            systems.append({"id": s["id"], "name": s["name"], "icon": s["icon"], "total": sum(x["total"] for x in subs),
                            "whole": full or bool(s["free_preview"]), "subtopics": subs})
    return {"course": {"id": c["id"], "title": c["title"], "icon": c["icon"]}, "sets": sets, "systems": systems}
