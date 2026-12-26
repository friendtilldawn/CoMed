"""Study modes (learn-from-zero, review, drill), undo, dashboard, stats and rotations (stase)."""
import json
import math
import random
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..notify import home_nudge, streak_event_after_answer
from .timing import time_summary
from ..common import (
    HOME_DEFAULT, HOME_WIDGETS,
    skdi_rank,
    CATEGORIES, CATEGORY_PRIORITY, day_start_ts, dumps, get_current_user, study_date, today_date, user_settings,
)
from ..db import get_db, loads, now, row_to_dict, rows_to_list
from ..progress import ZERO, next_topic, system_path, system_stats, topic_stats
from ..perms import course_of_card, enroll, free_topic_ids, is_member, require_view, system_is_free, view_card_free, view_system, view_system_free, view_topic, view_topic_free
from ..scheduler import LEECH_LAPSES, MATURE_STABILITY, apply_review, preview_intervals

# card_progress rows that belong to courses the user has joined (correlated on card_progress.user_id)
def joined_cards(user_id: int) -> str:
    """SQL condition on card_progress.card_id: cards (turned on) in courses this person has joined.
    Not correlated, so SQLite builds the card list once instead of once per progress row."""
    return ("card_id IN (SELECT c.id FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
            f"WHERE c.disabled=0 AND s.course_id IN (SELECT course_id FROM course_members WHERE user_id={int(user_id)}))")


def focus_ids(user) -> list[int]:
    out = []
    for v in user_settings(user).get("focus_course_ids") or []:
        try:
            out.append(int(v))
        except (TypeError, ValueError):
            pass
    return out


def course_order(con, user, first_course=None) -> list[int]:
    """Joined courses in study priority: rotation course, focused courses (in the order picked),
    the active course, then the rest."""
    from .content import active_course_id
    joined = [r[0] for r in con.execute(
        "SELECT c.id FROM courses c JOIN course_members m ON m.course_id=c.id AND m.user_id=? "
        "ORDER BY m.position IS NULL, m.position, c.position, c.id",
        (user["id"],))]
    order = []
    for cid in [first_course, *focus_ids(user), active_course_id(con, user), *joined]:
        if cid and cid in joined and cid not in order:
            order.append(cid)
    return order


def _ordered_system_ids(con, user, first_course=None):
    """Subtopics of joined courses, course by course in study priority."""
    ids = []
    for cid in course_order(con, user, first_course):
        ids += [r[0] for r in con.execute("SELECT id FROM systems WHERE course_id=? ORDER BY position, id", (cid,))]
    return ids


def _focus_learn_courses(con, user, settings) -> list[int]:
    """Focused courses, the one with the fewest new cards learned today first (keeps them balanced)."""
    fids = [c for c in course_order(con, user) if c in focus_ids(user)]
    if not fids:
        return []
    marks = ",".join("?" * len(fids))
    learned = dict(con.execute(
        f"SELECT s.course_id, COUNT(DISTINCT l.card_id) FROM review_log l JOIN cards c ON c.id=l.card_id "
        f"JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        f"WHERE l.user_id=? AND l.was_new=1 AND l.reviewed_at>=? AND s.course_id IN ({marks}) GROUP BY s.course_id",
        (user["id"], day_start_ts(settings), *fids)).fetchall())
    return sorted(fids, key=lambda c: (learned.get(c, 0), fids.index(c)))


def _pick_next_topic(con, user, system_ids, settings) -> int | None:
    """The next topic to learn among these subtopics: with the SKDI rule on, the highest-level
    next topic wins (4 before 3A/3B before 2 before 1); otherwise the first subtopic that has one."""
    best = None
    for i, sid in enumerate(system_ids):
        nt = next_topic(system_path(con, user, sid))
        if not nt:
            continue
        if not settings.get("skdi_first", True):
            return nt["id"]
        key = (skdi_rank(nt.get("skdi")), i)
        if best is None or key < best[0]:
            best = (key, nt["id"])
            if key[0] == 0:
                break
    return best[1] if best else None


def _ensure_member(con, user, course):
    """Starting to study a public/featured course joins it automatically."""
    if not is_member(con, user, course["id"]):
        enroll(con, user["id"], course["id"], share=user_settings(user).get("share_progress_default", True))

router = APIRouter(prefix="/api")

CARD_COLS = ("c.id, c.topic_id, c.type, c.format, c.front, c.back, c.extra, c.back_has_front, c.cloze_ord, "
             "c.category, c.tags, c.position, t.name AS topic_name, t.kind AS topic_kind, t.position AS topic_pos, "
             "s.id AS system_id, s.name AS system_name, s.icon AS system_icon, s.course_id")
PROG_COLS = ("p.state, p.due, p.stability, p.difficulty, p.reps, p.lapses, p.fsrs, p.last_review, "
             "COALESCE(p.flagged,0) AS flagged")


def _editable_courses(con, user) -> set | None:
    """None = everything (admin)."""
    from ..perms import editable_course_ids
    ids = editable_course_ids(con, user)
    return None if ids is None else set(ids)


def _with_intervals(settings, rows, editable=None):
    out = []
    for r in rows:
        d = dict(r)
        d["can_edit"] = editable is None or d.get("course_id") in editable
        prog = r if d.get("fsrs") else None
        d["intervals"] = preview_intervals(settings, d["id"], prog)
        d.pop("fsrs", None)
        out.append(d)
    return out


def _new_today(con, user_id, settings) -> int:
    return con.execute(
        "SELECT COUNT(DISTINCT card_id) FROM review_log WHERE user_id=? AND was_new=1 AND mode!='drill' AND reviewed_at>=?",
        (user_id, day_start_ts(settings)),
    ).fetchone()[0]


def _active_rotation(con, user_id):
    return con.execute(
        "SELECT * FROM rotations WHERE user_id=? AND active=1 ORDER BY id DESC LIMIT 1", (user_id,)
    ).fetchone()


# ================================================================= learn ("study from zero")
@router.get("/study/learn")
def learn_queue(topic_id: int | None = None, system_id: int | None = None, course_id: int | None = None,
                size: int | None = None, override: bool = False, focus: bool = False,
                user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    settings = user_settings(user)
    size = max(1, min(50, size or int(settings["batch_size"])))
    physio_last = bool(settings.get("physiology_last", True))

    only = None  # previewing a code-only course: just the free subtopics
    if topic_id:
        course, previewing = view_topic_free(con, user, topic_id)
        if not previewing:
            _ensure_member(con, user, course)
    elif system_id:
        course, previewing = view_system_free(con, user, system_id)
        if not previewing:
            _ensure_member(con, user, course)
        elif not system_is_free(con, system_id):
            only = free_topic_ids(con, system_id)
    if course_id and not topic_id and not system_id:
        _ensure_member(con, user, require_view(con, user, course_id))
        candidates = [r[0] for r in con.execute("SELECT id FROM systems WHERE course_id=? ORDER BY position, id", (course_id,))]
        topic_id = _pick_next_topic(con, user, candidates, settings)
        if not topic_id:
            return {"cards": [], "daily_remaining": 0, "remaining_new": 0, "scope": None}
    if focus_ids(user) and not topic_id and not system_id:
        for cid in _focus_learn_courses(con, user, settings):
            sids = [r[0] for r in con.execute("SELECT id FROM systems WHERE course_id=? ORDER BY position, id", (cid,))]
            topic_id = _pick_next_topic(con, user, sids, settings)
            if topic_id:
                break
        if not topic_id:  # the focus is fully learned: say so rather than drifting into other courses
            return {"cards": [], "daily_remaining": 0, "remaining_new": 0, "scope": None, "focus_done": True}
    if not topic_id and not system_id:
        candidates = _ordered_system_ids(con, user)
        # Course by course (rotation, focus, active first); inside a course the SKDI rule picks the subtopic.
        by_course: dict[int, list[int]] = {}
        for sid in candidates:
            cid = con.execute("SELECT course_id FROM systems WHERE id=?", (sid,)).fetchone()[0]
            by_course.setdefault(cid, []).append(sid)
        for sids in by_course.values():
            topic_id = _pick_next_topic(con, user, sids, settings)
            if topic_id:
                break
        if not topic_id:
            return {"cards": [], "daily_remaining": 0, "scope": None}

    if topic_id:
        where, args = "c.topic_id=?", [topic_id]
        allowed_topics = None
    else:
        path = system_path(con, user, system_id)
        allowed_topics = {t["id"] for t in path if t["unlocked"] or (only and t["id"] in only)}
        if only is not None:
            allowed_topics &= only
        where, args = "t.system_id=?", [system_id]

    rows = con.execute(
        f"SELECT {CARD_COLS}, {PROG_COLS} FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        f"LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? "
        f"WHERE {where} AND (p.card_id IS NULL OR p.state='new') AND COALESCE(p.suspended,0)=0 AND c.disabled=0 "
        f"AND COALESCE(p.skip_until,0) <= ?",
        [user["id"], *args, now()],
    ).fetchall()
    if allowed_topics is not None:
        rows = [r for r in rows if r["topic_id"] in allowed_topics]

    def key(r):
        is_physio = r["category"] == "physiology" or r["topic_kind"] == "physiology"
        return (
            1 if (physio_last and is_physio) else 0,
            r["topic_pos"], r["topic_id"],
            CATEGORY_PRIORITY.get(r["category"], 5),
            r["position"], r["id"],
        )

    rows.sort(key=key)
    remaining_new = len(rows)
    daily_remaining = max(0, int(settings["daily_new_limit"]) - _new_today(con, user["id"], settings))
    take = size if override else min(size, daily_remaining)
    batch = rows[:take]
    scope = {"topic_id": topic_id, "system_id": system_id}
    if topic_id:
        t = con.execute("SELECT t.id, t.name, t.system_id, s.name AS system_name, s.icon FROM topics t "
                        "JOIN systems s ON s.id=t.system_id WHERE t.id=?", (topic_id,)).fetchone()
        scope["topic"] = row_to_dict(t)
    return {
        "cards": _with_intervals(settings, batch, _editable_courses(con, user)),
        "daily_remaining": daily_remaining,
        "remaining_new": remaining_new,
        "scope": scope,
    }


# ================================================================= review (spaced repetition)
@router.get("/study/review")
def review_queue(topic_id: int | None = None, system_id: int | None = None, course_id: int | None = None,
                 ahead: int | None = None, limit: int = 200, focus: bool = False, user=Depends(get_current_user),
                 con=Depends(get_db, scope="function")):
    """ahead=N reviews cards due within the next N days early ("review ahead"), soonest first."""
    settings = user_settings(user)
    where, args = "1=1", []
    members_only = "JOIN course_members m ON m.course_id=s.course_id AND m.user_id=p.user_id "
    if topic_id:
        _c, previewing = view_topic_free(con, user, topic_id)
        where, args = "c.topic_id=?", [topic_id]
        if previewing:
            members_only = ""
    elif system_id:
        _c, previewing = view_system_free(con, user, system_id)
        where, args = "t.system_id=?", [system_id]
        if previewing:
            members_only = ""
            if not system_is_free(con, system_id):
                ids = sorted(free_topic_ids(con, system_id)) or [0]
                where += f" AND c.topic_id IN ({','.join(str(int(i)) for i in ids)})"
    elif course_id:
        require_view(con, user, course_id)
        where, args = "s.course_id=?", [course_id]
    elif focus_ids(user):  # a focus covers everything that isn't asked for by name
        fids = focus_ids(user)
        where, args = f"s.course_id IN ({','.join('?' * len(fids))})", list(fids)
    # Mixed sessions put focused courses first.
    order = course_order(con, user)
    prio = "CASE s.course_id " + " ".join(f"WHEN {int(c)} THEN {i}" for i, c in enumerate(order)) + f" ELSE {len(order)} END" \
        if order else "0"
    t_now = now()
    base = (f"FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
            f"JOIN card_progress p ON p.card_id=c.id AND p.user_id=? "
            f"{members_only}"
            f"WHERE {where} AND p.state IN ('learning','review','relearning') AND p.suspended=0 AND c.disabled=0")
    ahead_counts = {d: con.execute(f"SELECT COUNT(*) {base} AND p.due > ? AND p.due <= ?",
                                   [user["id"], *args, t_now, t_now + d * 86400]).fetchone()[0] for d in (1, 3, 7)}
    if ahead:
        days = max(1, min(30, int(ahead)))
        rows = con.execute(
            f"SELECT {CARD_COLS}, {PROG_COLS} {base} AND p.due > ? AND p.due <= ? ORDER BY p.due LIMIT ?",
            [user["id"], *args, t_now, t_now + days * 86400, max(1, min(200, limit))],
        ).fetchall()
        return {
            "cards": _with_intervals(settings, rows, _editable_courses(con, user)),
            "total_due": len(rows), "ahead": days, "ahead_counts": ahead_counts, "next_learning_in": None,
        }
    rows = con.execute(
        f"SELECT {CARD_COLS}, {PROG_COLS} {base} AND p.due <= ? "
        f"ORDER BY CASE p.state WHEN 'review' THEN 1 ELSE 0 END, "
        f"CASE WHEN s.course_id IN ({','.join(str(int(c)) for c in focus_ids(user)) or '0'}) THEN 0 ELSE 1 END, {prio}, p.due LIMIT ?",
        [user["id"], *args, t_now, max(1, min(1000, limit))],
    ).fetchall()
    total_due = con.execute(f"SELECT COUNT(*) {base} AND p.due <= ?", [user["id"], *args, t_now]).fetchone()[0]
    upcoming = con.execute(
        f"SELECT MIN(p.due) {base} AND p.due > ? AND p.state != 'review'", [user["id"], *args, t_now]
    ).fetchone()[0]
    # Keep learning cards at front, but interleave review cards by shuffling within same-day buckets.
    learning = [r for r in rows if r["state"] != "review"]
    reviews = [r for r in rows if r["state"] == "review"]
    random.shuffle(reviews)
    return {
        "cards": _with_intervals(settings, learning + reviews, _editable_courses(con, user)),
        "total_due": total_due,
        "next_learning_in": (upcoming - t_now) if upcoming else None,
        "ahead_counts": ahead_counts,
    }


class SkipIn(BaseModel):
    card_id: int


@router.post("/study/skip")
def skip(data: SkipIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Put a card off until the next study day. Reviews move their due date; new cards stay new
    but are left out of Learn until then. Nothing about the card's memory state changes."""
    if not con.execute("SELECT 1 FROM cards WHERE id=?", (data.card_id,)).fetchone():
        raise HTTPException(404, "not_found")
    course, previewing = view_card_free(con, user, data.card_id)
    if not previewing:
        _ensure_member(con, user, course)
    settings = user_settings(user)
    until = day_start_ts(settings) + 86400
    prog = con.execute("SELECT state, due FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], data.card_id)).fetchone()
    if prog and prog["state"] in ("learning", "review", "relearning"):
        con.execute("UPDATE card_progress SET due=MAX(COALESCE(due,0), ?), skip_until=? WHERE user_id=? AND card_id=?",
                    (until, until, user["id"], data.card_id))
    else:
        con.execute("INSERT INTO card_progress(user_id, card_id, state, skip_until) VALUES (?,?, 'new', ?) "
                    "ON CONFLICT(user_id, card_id) DO UPDATE SET skip_until=excluded.skip_until",
                    (user["id"], data.card_id, until))
    return {"until": until}


class ReviewIn(BaseModel):
    card_id: int
    rating: int
    mode: str = "review"
    elapsed_ms: int | None = None


@router.post("/study/answer")
def answer(data: ReviewIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.rating not in (1, 2, 3, 4):
        raise HTTPException(400, "invalid_rating")
    card = con.execute("SELECT * FROM cards WHERE id=?", (data.card_id,)).fetchone()
    if not card:
        raise HTTPException(404, "not_found")
    course, previewing = view_card_free(con, user, data.card_id)
    if not previewing:  # studying a free card in preview never joins the course
        _ensure_member(con, user, course)
    settings = user_settings(user)
    prog = con.execute("SELECT * FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], data.card_id)).fetchone()
    was_new = prog is None or prog["state"] == "new"
    effective_prog = None if was_new else prog
    upd = apply_review(settings, data.card_id, effective_prog, data.rating)
    flagged = int(prog["flagged"]) if prog else 0
    had_today = had_activity_today(con, user["id"], settings)
    if upd["lapses"] >= LEECH_LAPSES:
        flagged = 1
    con.execute(
        "INSERT INTO card_progress(user_id, card_id, state, due, stability, difficulty, last_review, reps, lapses, fsrs, flagged, introduced_at) "
        "VALUES (:uid,:cid,:state,:due,:stability,:difficulty,:last_review,:reps,:lapses,:fsrs,:flagged,:intro) "
        "ON CONFLICT(user_id, card_id) DO UPDATE SET state=excluded.state, due=excluded.due, stability=excluded.stability, "
        "difficulty=excluded.difficulty, last_review=excluded.last_review, reps=excluded.reps, lapses=excluded.lapses, "
        "fsrs=excluded.fsrs, flagged=excluded.flagged, "
        "introduced_at=COALESCE(card_progress.introduced_at, excluded.introduced_at)",
        {**upd, "uid": user["id"], "cid": data.card_id, "flagged": flagged, "intro": now() if was_new else None},
    )
    con.execute(
        "INSERT INTO review_log(user_id, card_id, rating, mode, reviewed_at, elapsed_ms, was_new, state_before, prev) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        (user["id"], data.card_id, data.rating, data.mode if data.mode in ("learn", "review", "ahead") else "review", now(),
         data.elapsed_ms, int(was_new), prog["state"] if prog else "new", dumps(dict(prog)) if prog else None),
    )
    new_prog = con.execute("SELECT * FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], data.card_id)).fetchone()
    return {
        "state": new_prog["state"],
        "due": new_prog["due"],
        "due_in": new_prog["due"] - now(),
        "leech": upd["lapses"] >= LEECH_LAPSES,
        "intervals": preview_intervals(settings, data.card_id, new_prog),
        "streak_event": streak_event_after_answer(con, user, had_today),
    }


@router.post("/study/undo")
def undo(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    log = con.execute(
        "SELECT * FROM review_log WHERE user_id=? AND mode IN ('learn','review','ahead') AND reviewed_at > ? ORDER BY id DESC LIMIT 1",
        (user["id"], now() - 3600),
    ).fetchone()
    if not log:
        raise HTTPException(404, "nothing_to_undo")
    prev = loads(log["prev"])
    if prev is None:
        con.execute("DELETE FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], log["card_id"]))
    else:
        cols = ["state", "due", "stability", "difficulty", "last_review", "reps", "lapses", "fsrs", "flagged", "suspended", "introduced_at"]
        con.execute(
            f"UPDATE card_progress SET {', '.join(c + '=?' for c in cols)} WHERE user_id=? AND card_id=?",
            (*[prev.get(c) for c in cols], user["id"], log["card_id"]),
        )
    con.execute("DELETE FROM review_log WHERE id=?", (log["id"],))
    settings = user_settings(user)
    row = con.execute(
        f"SELECT {CARD_COLS}, {PROG_COLS} FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        f"LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? WHERE c.id=?",
        (user["id"], log["card_id"]),
    ).fetchone()
    return {"card": _with_intervals(settings, [row], _editable_courses(con, user))[0] if row else None, "mode": log["mode"]}


# ================================================================= drill (high-yield cram, no scheduling)
@router.get("/study/drill")
def drill(topic_id: int | None = None, system_id: int | None = None, course_id: int | None = None,
          categories: str = "", source: str = "learned",
          limit: int = 20, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    where, args = ["COALESCE(p.suspended,0)=0", "c.disabled=0", "s.course_id IN (SELECT course_id FROM course_members WHERE user_id=?)"], [user["id"], user["id"]]
    if topic_id:
        view_topic(con, user, topic_id)
        where.append("c.topic_id=?")
        args.append(topic_id)
    elif system_id:
        view_system(con, user, system_id)
        where.append("t.system_id=?")
        args.append(system_id)
    elif course_id:
        require_view(con, user, course_id)
        where.append("s.course_id=?")
        args.append(course_id)
    cats = [c for c in categories.split(",") if c in CATEGORIES]
    if cats:
        where.append(f"c.category IN ({','.join('?' * len(cats))})")
        args += cats
    if source == "learned":
        where.append("p.state IN ('learning','review','relearning')")
    elif source == "flagged":
        where.append("p.flagged=1")
    elif source == "weak":
        where.append(f"(p.lapses >= 2 OR p.difficulty >= 7 OR (p.state='relearning'))")
    rows = con.execute(
        f"SELECT {CARD_COLS}, {PROG_COLS} FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        f"LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? WHERE {' AND '.join(where)} "
        f"ORDER BY RANDOM() LIMIT ?",
        [user["id"], *args[1:], max(1, min(200, limit))],
    ).fetchall()
    editable = _editable_courses(con, user)
    out = []
    for r in rows:
        d = dict(r)
        d.pop("fsrs", None)
        d["can_edit"] = editable is None or d["course_id"] in editable
        out.append(d)
    return {"cards": out}


class DrillLogIn(BaseModel):
    card_id: int
    correct: bool
    elapsed_ms: int | None = None


@router.post("/study/drill-log")
def drill_log(data: DrillLogIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    had_today = had_activity_today(con, user["id"], user_settings(user))
    con.execute(
        "INSERT INTO review_log(user_id, card_id, rating, mode, reviewed_at, elapsed_ms) VALUES (?,?,?,?,?,?)",
        (user["id"], data.card_id, 3 if data.correct else 1, "drill", now(), data.elapsed_ms),
    )
    return {"ok": True, "streak_event": streak_event_after_answer(con, user, had_today)}


@router.get("/study/counts")
def counts(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    due = con.execute(
        "SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state IN ('learning','review','relearning') AND suspended=0 AND due<=? AND "
        + scoped_cards(con, user), (user["id"], now())).fetchone()[0]
    # Small enough to call on every page: feeds the menu badge, the streak flame and the goal bar.
    settings = user_settings(user)
    cards_n, quiz_n = goal_done_today(con, user["id"], settings)
    today_n = cards_n + quiz_n
    activity = _activity_days(con, user["id"], settings, now() - 400 * 86400)
    streak, longest = _streak(set(activity), settings)
    td = date.fromisoformat(today_date(settings))
    week = [{"date": (td - timedelta(days=i)).isoformat(), "count": activity.get((td - timedelta(days=i)).isoformat(), 0)}
            for i in range(6, -1, -1)]
    return {"due_now": due, "reviews_today": today_n, "cards_today": cards_n, "questions_today": quiz_n, "daily_goal": int(settings["daily_goal"]), "streak": streak,
            "longest": longest, "studied_today": today_date(settings) in activity, "week": week}


# ================================================================= dashboard
def _streak(days_with_activity: set, settings) -> tuple[int, int]:
    today = date.fromisoformat(today_date(settings))
    d = today if today.isoformat() in days_with_activity else today - timedelta(days=1)
    streak = 0
    while d.isoformat() in days_with_activity:
        streak += 1
        d -= timedelta(days=1)
    longest, run, prev = 0, 0, None
    for ds in sorted(days_with_activity):
        cur = date.fromisoformat(ds)
        run = run + 1 if prev and (cur - prev).days == 1 else 1
        longest = max(longest, run)
        prev = cur
    return streak, longest


def had_activity_today(con, user_id, settings) -> bool:
    """Any card answer or quiz answer since the start of today's study day (keeps the streak)."""
    t0 = day_start_ts(settings)
    return bool(con.execute("SELECT 1 FROM review_log WHERE user_id=? AND reviewed_at>=? LIMIT 1", (user_id, t0)).fetchone()
                or con.execute("SELECT 1 FROM question_attempts WHERE user_id=? AND answered_at>=? LIMIT 1", (user_id, t0)).fetchone())


def goal_done_today(con, user_id, settings) -> tuple[int, int]:
    """(card answers, quiz answers) today; both count toward the daily goal."""
    t0 = day_start_ts(settings)
    cards = con.execute("SELECT COUNT(*) FROM review_log WHERE user_id=? AND reviewed_at>=? AND mode!='drill'", (user_id, t0)).fetchone()[0]
    qs = con.execute("SELECT COUNT(*) FROM question_attempts WHERE user_id=? AND answered_at>=?", (user_id, t0)).fetchone()[0]
    return cards, qs


def _activity_days(con, user_id, settings, since_ts=0) -> dict:
    """Answers per study day: flashcards and quiz questions both count."""
    counts = {}
    for (ts,) in con.execute("SELECT reviewed_at FROM review_log WHERE user_id=? AND reviewed_at>=? "
                             "UNION ALL SELECT answered_at FROM question_attempts WHERE user_id=? AND answered_at>=?",
                             (user_id, since_ts, user_id, since_ts)):
        d = study_date(ts, settings)
        counts[d] = counts.get(d, 0) + 1
    return counts


def _days_until(date_str: str | None, settings) -> int | None:
    if not date_str:
        return None
    try:
        target = date.fromisoformat(date_str)
    except ValueError:
        return None
    return (target - date.fromisoformat(today_date(settings))).days


def focus_info(user) -> dict:
    """The focus: courses (in the order picked) plus an optional name, dates and exam (what used to be a rotation)."""
    st = user_settings(user)
    return {"course_ids": focus_ids(user), "name": (st.get("focus_name") or "").strip(),
            "start_date": st.get("focus_start") or None, "end_date": st.get("focus_end") or None,
            "exam_date": st.get("focus_exam") or None, "bundle_id": int(st.get("focus_bundle_id") or 0)}


def scoped_cards(con, user) -> str:
    """SQL condition on card_progress.card_id: joined courses, or only the focused ones while a focus is set."""
    fids = [c for c in focus_ids(user) if is_member(con, user, c)]
    if not fids:
        return joined_cards(user["id"])
    return ("card_id IN (SELECT c.id FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
            f"WHERE s.course_id IN ({','.join(str(int(c)) for c in fids)}) AND c.disabled=0)")


def _focus_view(con, user, settings, sst):
    f = focus_info(user)
    fids = [c for c in f["course_ids"] if is_member(con, user, c)]
    if not fids:
        return None
    d = {"name": f["name"], "start_date": f["start_date"], "end_date": f["end_date"], "exam_date": f["exam_date"], "courses": []}
    target_date = f["exam_date"] or f["end_date"]
    d["days_left"] = _days_until(target_date, settings)
    d["days_total"] = None
    if f["start_date"] and target_date:
        try:
            d["days_total"] = (date.fromisoformat(target_date) - date.fromisoformat(f["start_date"])).days
        except ValueError:
            pass
    total = dict(ZERO)
    for cid in fids:
        c = con.execute("SELECT id, title, icon, color FROM courses WHERE id=?", (cid,)).fetchone()
        if not c:
            continue
        st = course_stats(con, user["id"], cid, sst)
        d["courses"].append({**row_to_dict(c), "total": st.get("total", 0), "learned": st.get("learned", 0), "new": st.get("new", 0)})
        for k, v in st.items():
            if isinstance(v, (int, float)):
                total[k] = total.get(k, 0) + v
    d["stats"] = total
    days = max(1, d["days_left"] or 1)
    d["target_per_day"] = math.ceil(total["new"] / days) if total.get("new") and d["days_left"] else 0
    d["next_quiz"] = _next_quiz(con, user, fids)
    return d


def _next_quiz(con, user, course_ids):
    """The next quiz topic to take (new or not passed yet), going through the courses in order."""
    from .quiz import roadmap
    with_q = {r[0] for r in con.execute("SELECT DISTINCT q.course_id FROM quiz_sets q JOIN questions x ON x.set_id=q.id")}
    for cid in [c for c in course_ids if c in with_q]:
        c = con.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone()
        if not c:
            continue
        sets, _e, _ed = roadmap(con, user, c)
        nx = next((x for x in sets if x["status"] in ("new", "retry") and x["total"] and not x["locked"]), None)
        if nx:
            return {"id": nx["id"], "name": nx["name"], "icon": nx["icon"], "total": nx["total"], "status": nx["status"],
                    "best_stars": nx.get("best_stars"), "course_id": c["id"], "course_title": c["title"], "course_icon": c["icon"]}
    return None


def course_stats(con, uid, course_id, sst=None) -> dict:
    out = dict(ZERO)
    sst = system_stats(con, uid) if sst is None else sst
    for (sid,) in con.execute("SELECT id FROM systems WHERE course_id=?", (course_id,)).fetchall():
        for k, v in sst.get(sid, {}).items():
            if isinstance(v, (int, float)):
                out[k] = out.get(k, 0) + v
    return out


def _home_courses(con, user, uid, t_now, sst) -> list[dict]:
    """Joined courses for Home, focused ones first (in the order picked)."""
    from .content import active_course_id
    fids = focus_ids(user)
    current = active_course_id(con, user)
    out = []
    for cid in course_order(con, user):
        c = con.execute("SELECT id, title, icon, color, visibility FROM courses WHERE id=?", (cid,)).fetchone()
        st = course_stats(con, uid, cid, sst)
        due = con.execute(
            "SELECT COUNT(*) FROM card_progress p JOIN cards k ON k.id=p.card_id JOIN topics t ON t.id=k.topic_id "
            "JOIN systems s ON s.id=t.system_id WHERE p.user_id=? AND s.course_id=? AND p.state IN ('learning','review','relearning') "
            "AND p.suspended=0 AND k.disabled=0 AND p.due<=?", (uid, cid, t_now)).fetchone()[0]
        subtopics = con.execute("SELECT COUNT(*) FROM systems WHERE course_id=?", (cid,)).fetchone()[0]
        out.append({**dict(c), "focused": cid in fids, "active": cid == current, "due": due, "total": st.get("total", 0), "learned": st.get("learned", 0),
                    "mature": st.get("mature", 0), "new": st.get("new", 0), "subtopics": subtopics})
    return out


def _focus_bundle(con, user):
    bid = int(user_settings(user).get("focus_bundle_id") or 0)
    if not bid:
        return None
    b = con.execute("SELECT id, title, icon FROM bundles WHERE id=?", (bid,)).fetchone()
    return row_to_dict(b) if b else None


@router.get("/dashboard")
def dashboard(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    settings = user_settings(user)
    uid = user["id"]
    t_now = now()
    day_start = day_start_ts(settings)
    scope = scoped_cards(con, user)
    due_now = con.execute(
        "SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state IN ('learning','review','relearning') AND suspended=0 AND due<=? AND " + scope,
        (uid, t_now)).fetchone()[0]
    due_today = con.execute(
        "SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state IN ('learning','review','relearning') AND suspended=0 AND due<=? AND " + scope,
        (uid, day_start + 86400)).fetchone()[0]
    today_logs = con.execute(
        "SELECT COUNT(*) AS n, SUM(was_new) AS new, SUM(CASE WHEN rating>1 THEN 1 ELSE 0 END) AS ok, SUM(COALESCE(elapsed_ms,0)) AS ms "
        "FROM review_log WHERE user_id=? AND reviewed_at>=?", (uid, day_start)).fetchone()
    cards_n, quiz_n = goal_done_today(con, uid, settings)
    activity = _activity_days(con, uid, settings, t_now - 400 * 86400)
    streak, _ = _streak(set(activity), settings)
    sst = system_stats(con, uid)
    focus = _focus_view(con, user, settings, sst)
    fids = [c["id"] for c in focus["courses"]] if focus else []

    cont = None
    sys_order = []
    last = None if fids else con.execute(
        "SELECT t.system_id FROM review_log l JOIN cards c ON c.id=l.card_id JOIN topics t ON t.id=c.topic_id "
        "WHERE l.user_id=? ORDER BY l.id DESC LIMIT 1", (uid,)).fetchone()
    if last:
        sys_order.append(last["system_id"])
    if fids:  # a focus keeps "continue" inside the focused courses
        for cid in fids:
            sys_order += [r[0] for r in con.execute("SELECT id FROM systems WHERE course_id=? ORDER BY position, id", (cid,))]
    else:
        sys_order += _ordered_system_ids(con, user)
    seen = set()
    for sid in sys_order:
        if sid in seen:
            continue
        seen.add(sid)
        nt = next_topic(system_path(con, user, sid))
        if nt:
            s = con.execute("SELECT s.id, s.name, s.name_en, s.icon, s.color, c.id AS course_id, c.title AS course_title, "
                            "c.icon AS course_icon FROM systems s JOIN courses c ON c.id=s.course_id WHERE s.id=?", (sid,)).fetchone()
            cont = {"topic_id": nt["id"], "topic_name": nt["name"], "new": nt["stats"]["new"],
                    "total": nt["stats"]["total"], "learned": nt["stats"]["learned"], "system": row_to_dict(s)}
            break

    flagged = con.execute("SELECT COUNT(*) FROM card_progress WHERE user_id=? AND flagged=1 AND " + scope, (uid,)).fetchone()[0]
    ahead_7 = con.execute(
        "SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state IN ('learning','review','relearning') AND suspended=0 "
        "AND due>? AND due<=? AND " + scope, (uid, t_now, t_now + 7 * 86400)).fetchone()[0]
    from .content import active_course_id
    acid = active_course_id(con, user)
    course = row_to_dict(con.execute("SELECT id, title, icon, color FROM courses WHERE id=?", (acid,)).fetchone()) if acid else None
    courses = _home_courses(con, user, uid, t_now, sst)
    done = cards_n + quiz_n
    widgets = [w for w in (settings.get("home_widgets") or []) if w in HOME_WIDGETS] or list(HOME_DEFAULT)
    extras = _home_extras(con, user, settings, widgets, activity, scope, fids, t_now)
    return {
        "due_now": due_now,
        "due_today": due_today,
        "reviews_today": done,  # everything that counts toward the daily goal
        "cards_today": cards_n,
        "questions_today": quiz_n,
        "new_today": _new_today(con, uid, settings),
        "correct_today": int(today_logs["ok"] or 0),
        "time_today_ms": int(today_logs["ms"] or 0),
        "daily_goal": int(settings["daily_goal"]),
        "daily_new_limit": int(settings["daily_new_limit"]),
        "streak": streak,
        "focus": focus,
        "rotation": None,  # merged into focus
        "continue": cont,
        "next_quiz": focus["next_quiz"] if focus else _next_quiz(con, user, course_order(con, user)),
        "courses": [c for c in courses if c["focused"]] if fids else courses,
        "other_courses": sum(1 for c in courses if not c["focused"]) if fids else 0,
        "focus_bundle": _focus_bundle(con, user),
        "flagged": flagged,
        "ahead_7": ahead_7,
        "course": course,
        "nudge": home_nudge(con, user, settings, studied_today=done > 0,
                            goal_met=done >= int(settings["daily_goal"]) > 0, streak=streak),
        "week": [{"date": (date.fromisoformat(today_date(settings)) - timedelta(days=i)).isoformat(),
                  "count": activity.get((date.fromisoformat(today_date(settings)) - timedelta(days=i)).isoformat(), 0)}
                 for i in range(6, -1, -1)],
        "widgets": widgets,
        "extras": extras,
    }


def _forecast(con, uid, settings, scope_sql, days) -> list[dict]:
    """Cards due per day for the next `days` days (today includes anything overdue), in one query."""
    day_start = day_start_ts(settings)
    counts = [0] * days
    for (b, n) in con.execute(
            "SELECT CASE WHEN due<=? THEN 0 ELSE CAST((due-?-1)/86400 AS INTEGER) END AS b, COUNT(*) FROM card_progress "
            "WHERE user_id=? AND state IN ('learning','review','relearning') AND suspended=0 AND due<=? AND " + scope_sql + " GROUP BY b",
            (day_start + 86400, day_start, uid, day_start + days * 86400)):
        if 0 <= b < days:
            counts[b] += n
    today = date.fromisoformat(today_date(settings))
    return [{"date": (today + timedelta(days=i)).isoformat(), "count": counts[i]} for i in range(days)]


def _home_extras(con, user, settings, widgets, activity, scope, fids, t_now) -> dict:
    """Data for the optional Home cards, computed only for the cards this person has on Home."""
    uid = user["id"]
    out = {}
    today = date.fromisoformat(today_date(settings))
    if "streak" in widgets:
        all_days = set(_activity_days(con, uid, settings))
        _cur, longest = _streak(all_days, settings)
        out["streak"] = {"longest": longest, "days_30": [(today - timedelta(days=i)).isoformat() in all_days for i in range(29, -1, -1)]}
    if "forecast" in widgets:
        out["forecast"] = _forecast(con, uid, settings, scope, 7)
    if "retention" in widgets:
        r = con.execute("SELECT COUNT(*) n, SUM(CASE WHEN rating>1 THEN 1 ELSE 0 END) ok FROM review_log "
                        "WHERE user_id=? AND mode='review' AND state_before='review' AND reviewed_at>=?", (uid, t_now - 30 * 86400)).fetchone()
        out["retention"] = {"rate": (r["ok"] / r["n"]) if r["n"] else None, "n": r["n"]}
    if "time" in widgets:
        ts = time_summary(con, uid, settings)
        out["time"] = {"today": ts["today"], "week": ts["week"], "all": ts["all"], "week_by_kind": ts["week_by_kind"]}
    if "quiz_stars" in widgets:
        from .quiz import roadmap
        ids = fids or course_order(con, user)
        with_q = {r[0] for r in con.execute("SELECT DISTINCT q.course_id FROM quiz_sets q JOIN questions x ON x.set_id=q.id")}
        stars = possible = passed = topics = 0
        per = []
        for cid in [c for c in ids if c in with_q]:
            c = con.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone()
            sets, _e, _ed = roadmap(con, user, c)
            sets = [x for x in sets if x["total"]]
            s_ = sum(x["best_stars"] or 0 for x in sets)
            stars += s_
            possible += 3 * len(sets)
            passed += sum(1 for x in sets if (x["best_stars"] or 0) >= 1)
            topics += len(sets)
            per.append({"id": c["id"], "title": c["title"], "icon": c["icon"], "stars": s_, "possible": 3 * len(sets)})
        out["quiz_stars"] = {"stars": stars, "possible": possible, "passed": passed, "topics": topics, "courses": per[:6]}
    if "rank" in widgets:
        from .content import active_course_id
        from .courses import leaderboard
        cid = (fids[0] if fids else None) or active_course_id(con, user)
        if cid:
            lb = leaderboard(cid, "week", "xp", "overall", user, con)
            c = con.execute("SELECT id, title, icon FROM courses WHERE id=?", (cid,)).fetchone()
            if lb.get("enabled") and c:
                me = lb.get("me") or {}
                ranked = [r for r in lb["rows"] if r.get("rank")]
                out["rank"] = {"course": row_to_dict(c), "rank": me.get("rank"), "of": len(ranked), "overall": me.get("overall", 0),
                               "shared": bool(me.get("shared")),
                               "top": [{k: r[k] for k in ("user_id", "name", "avatar", "overall", "rank", "is_me")} for r in ranked[:3]]}
    if "heatmap" in widgets:
        out["heatmap"] = {"today": today.isoformat(),
                          "days": {(today - timedelta(days=i)).isoformat(): activity.get((today - timedelta(days=i)).isoformat(), 0)
                                   for i in range(0, 84)}}
    return out


# ================================================================= stats
@router.get("/stats")
def stats(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    settings = user_settings(user)
    uid = user["id"]
    t_now = now()
    activity = _activity_days(con, uid, settings, t_now - 370 * 86400)
    all_days = _activity_days(con, uid, settings)
    streak, longest = _streak(set(all_days), settings)
    totals = con.execute(
        "SELECT COUNT(*) n, SUM(COALESCE(elapsed_ms,0)) ms FROM review_log WHERE user_id=?", (uid,)).fetchone()
    ret = con.execute(
        "SELECT COUNT(*) n, SUM(CASE WHEN rating>1 THEN 1 ELSE 0 END) ok FROM review_log "
        "WHERE user_id=? AND mode='review' AND state_before='review' AND reviewed_at>=?",
        (uid, t_now - 30 * 86400),
    ).fetchone()
    day_start = day_start_ts(settings)
    forecast = _forecast(con, uid, settings, joined_cards(uid), 14)
    by_cat = {
        r["category"]: {"total": r["total"], "learned": r["learned"], "mature": r["mature"]}
        for r in con.execute(
            f"SELECT c.category, COUNT(*) total, "
            f"SUM(CASE WHEN p.state IN ('learning','review','relearning') THEN 1 ELSE 0 END) learned, "
            f"SUM(CASE WHEN p.state='review' AND p.stability>={MATURE_STABILITY} THEN 1 ELSE 0 END) mature "
            f"FROM cards c JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
            f"JOIN course_members m ON m.course_id=s.course_id AND m.user_id=? "
            f"LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=m.user_id GROUP BY c.category", (uid,))
    }
    courses = []
    sst = system_stats(con, uid)
    for cid in course_order(con, user):
        st = course_stats(con, uid, cid, sst)
        if st.get("total"):
            c = con.execute("SELECT id, title, icon, color FROM courses WHERE id=?", (cid,)).fetchone()
            courses.append({**dict(c), **st, "focused": cid in focus_ids(user)})
    return {
        "heatmap": activity,
        "courses": courses,
        "streak": streak,
        "longest_streak": longest,
        "total_reviews": int(totals["n"] or 0),
        "total_time_ms": int(totals["ms"] or 0),
        "retention_30": (ret["ok"] / ret["n"]) if ret["n"] else None,
        "retention_n": ret["n"],
        "forecast": forecast,
        "by_category": by_cat,
        "today": today_date(settings),
        "time": time_summary(con, uid, settings),
    }


# ================================================================= rotations (stase)
class RotationIn(BaseModel):
    name: str | None = None
    system_id: int | None = None  # older clients
    course_id: int | None = None
    start_date: str | None = None
    end_date: str | None = None
    exam_date: str | None = None
    active: bool | None = None


def _valid_date(s):
    if not s:
        return None
    try:
        return date.fromisoformat(s).isoformat()
    except ValueError:
        raise HTTPException(400, "invalid_date")


@router.get("/rotations")
def list_rotations(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    settings = user_settings(user)
    return [row_to_dict(r) for r in
            con.execute("SELECT * FROM rotations WHERE user_id=? ORDER BY active DESC, start_date DESC, id DESC", (user["id"],))]


@router.post("/rotations")
def create_rotation(data: RotationIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not (data.name or "").strip():
        raise HTTPException(400, "name_required")
    course_id = data.course_id
    if not course_id and data.system_id:
        row = con.execute("SELECT course_id FROM systems WHERE id=?", (data.system_id,)).fetchone()
        course_id = row[0] if row else None
    if course_id:
        require_view(con, user, course_id)
    if data.active is not False:
        con.execute("UPDATE rotations SET active=0 WHERE user_id=?", (user["id"],))
    cur = con.execute(
        "INSERT INTO rotations(user_id, course_id, name, start_date, end_date, exam_date, active, created_at) VALUES (?,?,?,?,?,?,?,?)",
        (user["id"], course_id, data.name.strip(), _valid_date(data.start_date), _valid_date(data.end_date),
         _valid_date(data.exam_date), 0 if data.active is False else 1, now()),
    )
    if course_id and data.active is not False:  # rotations are now the focus: older clients still land there
        from .bundles import _save_focus
        _save_focus(con, user, [course_id], 0, {"focus_name": data.name.strip()[:80], "focus_start": _valid_date(data.start_date),
                                                "focus_end": _valid_date(data.end_date), "focus_exam": _valid_date(data.exam_date)})
    return {"id": cur.lastrowid}


@router.patch("/rotations/{rid}")
def update_rotation(rid: int, data: RotationIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not con.execute("SELECT 1 FROM rotations WHERE id=? AND user_id=?", (rid, user["id"])).fetchone():
        raise HTTPException(404, "not_found")
    fs = data.model_fields_set
    if "name" in fs and data.name:
        con.execute("UPDATE rotations SET name=? WHERE id=?", (data.name.strip(), rid))
    if "course_id" in fs:
        if data.course_id:
            require_view(con, user, data.course_id)
        con.execute("UPDATE rotations SET course_id=?, system_id=NULL WHERE id=?", (data.course_id, rid))
    for f in ("start_date", "end_date", "exam_date"):
        if f in fs:
            con.execute(f"UPDATE rotations SET {f}=? WHERE id=?", (_valid_date(getattr(data, f)), rid))
    if data.active is not None:
        if data.active:
            con.execute("UPDATE rotations SET active=0 WHERE user_id=?", (user["id"],))
        con.execute("UPDATE rotations SET active=? WHERE id=?", (int(data.active), rid))
    return {"ok": True}


@router.delete("/rotations/{rid}")
def delete_rotation(rid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM rotations WHERE id=? AND user_id=?", (rid, user["id"]))
    return {"ok": True}
