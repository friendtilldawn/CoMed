"""Quiz: per-course roadmap of quiz topics with clinical questions (A–E vignettes and fill-in-the-blank)."""
import json
import re
import unicodedata

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import card_plain, get_current_user, loads, next_position, parse_skdi, skdi_place, skdi_sorted, user_settings
from ..db import get_db, now, rows_to_list
from ..perms import can_edit, get_course, require_edit, require_view, set_is_free, topic_is_free, view_or_free

router = APIRouter(prefix="/api")
KEYS = "ABCDE"


# ---------------------------------------------------------------- helpers
def _set(con, set_id):
    s = con.execute("SELECT * FROM quiz_sets WHERE id=?", (set_id,)).fetchone()
    if not s:
        raise HTTPException(404, "not_found")
    return s


def _question(con, qid):
    q = con.execute("SELECT * FROM questions WHERE id=?", (qid,)).fetchone()
    if not q:
        raise HTTPException(404, "not_found")
    return q


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").lower()
    return re.sub(r"[\W_]+", "", s)


def _latest(con, user_id, question_ids):
    """question_id -> correct (1/0) of the latest attempt."""
    if not question_ids:
        return {}
    ph = ",".join("?" * len(question_ids))
    rows = con.execute(
        f"SELECT question_id, correct FROM question_attempts a WHERE user_id=? AND question_id IN ({ph}) "
        "AND answered_at = (SELECT MAX(answered_at) FROM question_attempts b WHERE b.user_id=a.user_id AND b.question_id=a.question_id)",
        (user_id, *question_ids)).fetchall()
    return {r["question_id"]: r["correct"] for r in rows}


def _set_stats(con, user_id, set_id):
    ids = [r[0] for r in con.execute("SELECT id FROM questions WHERE set_id=?", (set_id,))]
    last = _latest(con, user_id, ids)
    total, answered, correct = len(ids), len(last), sum(1 for v in last.values() if v)
    status = "empty" if not total else "done" if correct == total else "in_progress" if answered else "new"
    return {"total": total, "answered": answered, "correct": correct, "status": status,
            "progress": (correct / total) if total else 0}


def _question_out(q, with_answer: bool) -> dict:
    d = {"id": q["id"], "set_id": q["set_id"], "type": q["type"], "format": q["format"], "stem": q["stem"],
         "options": loads(q["options"], []), "position": q["position"]}
    if with_answer:
        d.update(answer=q["answer"] if q["type"] == "mcq" else "", answers=loads(q["answer"], []) if q["type"] == "blank" else [],
                 explanation=q["explanation"], card_ids=loads(q["card_ids"], []), note_ids=loads(q["note_ids"], []))
    return d


def flagged_ids(con, user_id, question_ids) -> set:
    """Which of these questions I starred."""
    if not question_ids:
        return set()
    ids = list(question_ids)
    return {r[0] for r in con.execute(
        f"SELECT question_id FROM question_flags WHERE user_id=? AND question_id IN ({','.join('?' * len(ids))})", (user_id, *ids))}


def _with_flags(con, user_id, items: list[dict]) -> list[dict]:
    mine = flagged_ids(con, user_id, [d["id"] for d in items])
    for d in items:
        d["flagged"] = d["id"] in mine
    return items


def _links(con, q, previewing=False):
    """Linked cards and notes under an answer. Someone previewing the course only sees links to free items."""
    from ..perms import row_is_free
    cards = []
    for cid in loads(q["card_ids"], []):
        c = con.execute("SELECT k.*, t.name AS topic_name FROM cards k JOIN topics t ON t.id=k.topic_id WHERE k.id=?", (cid,)).fetchone()
        if c and (not previewing or topic_is_free(con, c["topic_id"])):
            front, _ = card_plain(c)
            cards.append({"id": c["id"], "front": front[:160], "topic_id": c["topic_id"], "topic_name": c["topic_name"]})
    notes = []
    for nid in loads(q["note_ids"], []):
        n = con.execute("SELECT id, title, kind, topic_id, system_id, private_to FROM notes WHERE id=?", (nid,)).fetchone()
        if n and n["private_to"] is None and (not previewing or row_is_free(con, n)):
            notes.append({"id": n["id"], "title": n["title"], "kind": n["kind"]})
    return {"cards": cards, "notes": notes}


# ---------------------------------------------------------------- stars and unlocking
def stars_for(correct: int, total: int) -> int:
    """3 stars only for a perfect run; 2 from 70%; 1 from 50% (enough to unlock the next topic)."""
    if not total:
        return 0
    if correct >= total:
        return 3
    if correct * 100 >= 70 * total:
        return 2
    if correct * 100 >= 50 * total:
        return 1
    return 0


def _best(con, user_id, set_ids):
    """set_id -> best finished run {stars, correct, total, runs}."""
    if not set_ids:
        return {}
    ph = ",".join("?" * len(set_ids))
    out = {}
    for r in con.execute(
            f"SELECT set_id, stars, correct, total FROM quiz_runs WHERE user_id=? AND finished_at IS NOT NULL AND set_id IN ({ph}) "
            "ORDER BY stars DESC, (correct * 1.0 / MAX(total, 1)) DESC, finished_at ASC", (user_id, *set_ids)).fetchall():
        b = out.setdefault(r["set_id"], {"stars": r["stars"], "correct": r["correct"], "total": r["total"], "runs": 0})
        b["runs"] += 1
    return out


def roadmap(con, user, course, sets_rows=None):
    """Each quiz topic with its best stars and whether it's open. A topic opens once every earlier topic that
    has questions has at least 1 star; topics without questions never block. Editors see everything open."""
    editor = can_edit(con, user, course, "quiz")
    rows = sets_rows if sets_rows is not None else con.execute(
        "SELECT * FROM quiz_sets WHERE course_id=? ORDER BY position, id", (course["id"],)).fetchall()
    banks = [r for r in rows if r["endless_only"]]  # endless-only question banks: not on the quiz map
    rows = [r for r in rows if not r["endless_only"]]
    best = _best(con, user["id"], [r["id"] for r in rows])
    out, blocked = [], False
    for s in rows:
        d = dict(s)
        d.update(_set_stats(con, user["id"], s["id"]))
        b = best.get(s["id"])
        d["best_stars"] = b["stars"] if b else None
        d["best_correct"] = b["correct"] if b else None
        d["best_total"] = b["total"] if b else None
        d["runs"] = b["runs"] if b else 0
        d["locked"] = bool(blocked and d["total"] and not editor)
        if d["total"] == 0:
            d["status"] = "empty"
        elif d["locked"]:
            d["status"] = "locked"
        elif b and b["stars"] >= 1:
            d["status"] = "done"
        elif b:
            d["status"] = "retry"
        else:
            d["status"] = "new"
        if d["total"] and not (b and b["stars"] >= 1):
            blocked = True
        out.append(d)
    with_q = [d for d in out if d["total"]]
    bank_list = [{"id": b["id"], "name": b["name"], "icon": b["icon"], "skdi": b["skdi"], "description": b["description"],
                  "system_id": b["system_id"], "endless_only": 1,
                  "total": con.execute("SELECT COUNT(*) FROM questions WHERE set_id=?", (b["id"],)).fetchone()[0]} for b in banks]
    endless = {"total": sum(d["total"] for d in with_q) + sum(b["total"] for b in bank_list),
               "unlocked": bool(with_q) and (editor or all((d["best_stars"] or 0) >= 1 for d in with_q)),
               "banks": bank_list if editor else [],
               "bank_questions": sum(b["total"] for b in bank_list)}
    return out, endless, editor


def topic_quiz(con, user, course, system_id, path):
    """What to suggest once a topic's roadmap is finished: its linked quiz topics (Quiz → topic settings → linked
    topic), with the user's stars. `done` is true when every subtopic that has cards is completed."""
    with_cards = [t for t in path if t["stats"]["total"]]
    done = bool(with_cards) and all(t["completed"] for t in with_cards)
    sets, _endless, _editor = roadmap(con, user, course)
    keep = ("id", "name", "icon", "total", "best_stars", "best_correct", "best_total", "runs", "locked", "status")
    linked = [{k: d[k] for k in keep} for d in sets if d.get("system_id") == system_id and d["total"]]
    return {"done": done, "sets": linked, "course_has_questions": any(d["total"] for d in sets)}


def _open_set(con, user, s):
    """(course, previewing): members, or someone previewing the course on a free quiz topic."""
    return view_or_free(con, user, s["course_id"], set_is_free(s))


def _require_open(con, user, s):
    c, previewing = _open_set(con, user, s)
    if previewing:  # free quiz topics are always open to previewers, in any order
        return c
    sets, endless, editor = roadmap(con, user, c)
    if s["endless_only"]:  # a bank for endless mode: open once endless is
        if not (editor or endless["unlocked"]):
            raise HTTPException(403, "quiz_locked")
        return c
    me = next((d for d in sets if d["id"] == s["id"]), None)
    if me and me["locked"]:
        raise HTTPException(403, "quiz_locked")
    return c


# ---------------------------------------------------------------- roadmap
@router.get("/courses/{course_id}/quiz")
def course_quiz(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    from ..perms import view_or_preview
    c, preview = view_or_preview(con, user, course_id)
    if preview:
        # Locked course: topic names and how many questions, nothing to open.
        # Quiz topics an editor made free can be played, with stars, like in a joined course.
        sets = []
        rows = con.execute("SELECT * FROM quiz_sets WHERE course_id=? AND endless_only=0 ORDER BY position, id", (course_id,)).fetchall()
        best = _best(con, user["id"], [s["id"] for s in rows if s["free_preview"]])
        for s in rows:
            total = con.execute("SELECT COUNT(*) FROM questions WHERE set_id=?", (s["id"],)).fetchone()[0]
            d = {"id": s["id"], "name": s["name"], "icon": s["icon"], "skdi": s["skdi"], "total": total,
                 "correct": 0, "answered": 0, "best_stars": None, "runs": 0, "locked": bool(total),
                 "status": "locked" if total else "empty", "free": bool(s["free_preview"])}
            if s["free_preview"] and total:
                b = best.get(s["id"])
                d.update(_set_stats(con, user["id"], s["id"]))
                d.update(locked=False, best_stars=b["stars"] if b else None, runs=b["runs"] if b else 0,
                         best_correct=b["correct"] if b else None, best_total=b["total"] if b else None,
                         status="done" if b and b["stars"] >= 1 else "retry" if b else "new")
            sets.append(d)
        total = sum(x["total"] for x in sets)
        nxt = next((x["id"] for x in sets if x["free"] and x["status"] in ("new", "retry")), None)
        return {"can_edit": False, "preview": True, "sets": sets, "next_id": nxt, "endless": {"total": total, "unlocked": False},
                "starred": len(_starred_rows(con, user, c, True)),
                "subtopics": [], "free_sets": sum(1 for x in sets if x["free"] and x["total"])}
    sets, endless, editor = roadmap(con, user, c)
    nxt = next((s["id"] for s in sets if s["status"] in ("new", "retry")), None)
    from .social import quiz_peers
    peers = quiz_peers(con, user, c["id"], [s["id"] for s in sets if s["total"]])
    for s in sets:
        s["peers"] = peers.get(s["id"], [])
    return {"can_edit": editor, "sets": sets, "next_id": nxt, "endless": endless, "starred": len(_starred_rows(con, user, c, False)),
            "subtopics": rows_to_list(con.execute("SELECT id, name, icon FROM systems WHERE course_id=? ORDER BY position", (course_id,)))}


class SetIn(BaseModel):
    course_id: int | None = None
    name: str | None = None
    icon: str | None = None
    skdi: str | None = None
    description: str | None = None
    system_id: int | None = None
    endless_only: bool | None = None
    free_preview: bool | None = None  # playable by people previewing a code-only course


@router.post("/quiz-sets")
def create_set(data: SetIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_edit(con, user, data.course_id, "quiz")
    name = (data.name or "").strip()
    if not name:
        raise HTTPException(400, "name_required")
    sid = con.execute("INSERT INTO quiz_sets(course_id, name, icon, skdi, description, system_id, position, created_at, endless_only, free_preview) "
                      "VALUES (?,?,?,?,?,?,?,?,?,?)",
                      (data.course_id, name[:120], (data.icon or "").strip()[:8], parse_skdi(data.skdi), data.description or "",
                       data.system_id or None, next_position(con, "quiz_sets", "course_id=?", (data.course_id,)), now(),
                       1 if data.endless_only else 0, 1 if data.free_preview else 0)).lastrowid
    if parse_skdi(data.skdi) and user_settings(user).get("skdi_first", True):
        skdi_place(con, "quiz_sets", "course_id=?", (data.course_id,), sid, unit_key=None)
    return {"id": sid}


@router.patch("/quiz-sets/{set_id}")
def update_set(set_id: int, data: SetIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _set(con, set_id)
    require_edit(con, user, s["course_id"], "quiz")
    if data.name is not None and data.name.strip():
        con.execute("UPDATE quiz_sets SET name=? WHERE id=?", (data.name.strip()[:120], set_id))
    if data.icon is not None:
        con.execute("UPDATE quiz_sets SET icon=? WHERE id=?", (data.icon.strip()[:8], set_id))
    if data.description is not None:
        con.execute("UPDATE quiz_sets SET description=? WHERE id=?", (data.description, set_id))
    if data.system_id is not None:
        con.execute("UPDATE quiz_sets SET system_id=? WHERE id=?", (data.system_id or None, set_id))
    if data.endless_only is not None:
        con.execute("UPDATE quiz_sets SET endless_only=? WHERE id=?", (1 if data.endless_only else 0, set_id))
    if data.free_preview is not None:
        con.execute("UPDATE quiz_sets SET free_preview=? WHERE id=?", (1 if data.free_preview else 0, set_id))
    if data.skdi is not None and parse_skdi(data.skdi) != s["skdi"]:
        con.execute("UPDATE quiz_sets SET skdi=? WHERE id=?", (parse_skdi(data.skdi), set_id))
        if user_settings(user).get("skdi_first", True):
            skdi_place(con, "quiz_sets", "course_id=?", (s["course_id"],), set_id, unit_key=None)
    return {"ok": True}


@router.delete("/quiz-sets/{set_id}")
def delete_set(set_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _set(con, set_id)
    require_edit(con, user, s["course_id"], "quiz")
    con.execute("DELETE FROM quiz_sets WHERE id=?", (set_id,))
    return {"ok": True}


class IdsIn(BaseModel):
    ids: list[int]


@router.post("/courses/{course_id}/quiz/reorder")
def reorder_sets(course_id: int, data: IdsIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_edit(con, user, course_id, "quiz")
    mine = {r[0] for r in con.execute("SELECT id FROM quiz_sets WHERE course_id=?", (course_id,))}
    for pos, sid in enumerate([i for i in data.ids if i in mine]):
        con.execute("UPDATE quiz_sets SET position=? WHERE id=?", (pos, sid))
    return {"ok": True}


@router.post("/courses/{course_id}/quiz/sort-skdi")
def sort_sets(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_edit(con, user, course_id, "quiz")
    rows = skdi_sorted(con.execute("SELECT * FROM quiz_sets WHERE course_id=? ORDER BY position, id", (course_id,)).fetchall(), unit_key=None)
    for pos, r in enumerate(rows):
        con.execute("UPDATE quiz_sets SET position=? WHERE id=?", (pos, r["id"]))
    return {"ok": True}


# ---------------------------------------------------------------- one quiz topic
@router.get("/quiz-sets/{set_id}")
def get_set(set_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _set(con, set_id)
    c, previewing = _open_set(con, user, s)
    editor = can_edit(con, user, c, "quiz") and not previewing
    qs = con.execute("SELECT * FROM questions WHERE set_id=? ORDER BY position, id", (set_id,)).fetchall()
    last = _latest(con, user["id"], [q["id"] for q in qs])
    out = dict(s)
    out.update(_set_stats(con, user["id"], set_id))
    out["can_edit"] = editor
    out["preview"] = previewing
    out["course"] = {"id": c["id"], "title": c["title"], "icon": c["icon"], "color": c["color"]}
    out["questions"] = [{**_question_out(q, editor), "last": last.get(q["id"])} for q in qs]
    return out


@router.get("/quiz-sets/{set_id}/practice")
def practice(set_id: int, only_wrong: bool = False, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Practice (no stars): never answered first, then the ones you got wrong last time, then the rest."""
    s = _set(con, set_id)
    c = _require_open(con, user, s)
    qs = con.execute("SELECT * FROM questions WHERE set_id=? ORDER BY position, id", (set_id,)).fetchall()
    last = _latest(con, user["id"], [q["id"] for q in qs])
    if only_wrong:
        qs = [q for q in qs if last.get(q["id"]) == 0]
    qs = sorted(qs, key=lambda q: (0 if q["id"] not in last else 1 if last[q["id"]] == 0 else 2))
    return {"set": {"id": s["id"], "name": s["name"], "icon": s["icon"], "skdi": s["skdi"], "course_id": s["course_id"]},
            "course": {"id": c["id"], "title": c["title"], "color": c["color"]}, "can_edit": _editor_here(con, user, c),
            "questions": _with_flags(con, user["id"], [_question_out(q, False) for q in qs])}


class AnswerIn(BaseModel):
    given: str = ""
    run_id: int | None = None


@router.post("/questions/{qid}/answer")
def answer(qid: int, data: AnswerIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q = _question(con, qid)
    _c, previewing = _open_set(con, user, _set(con, q["set_id"]))
    given = (data.given or "").strip()[:500]
    if q["type"] == "mcq":
        correct = given.upper() == q["answer"].upper()
    else:
        correct = _norm(given) != "" and _norm(given) in {_norm(a) for a in loads(q["answer"], [])}
    run_id = None
    if data.run_id:
        run = con.execute("SELECT * FROM quiz_runs WHERE id=? AND user_id=? AND finished_at IS NULL", (data.run_id, user["id"])).fetchone()
        if run and qid in loads(run["question_ids"], []):
            run_id = run["id"]
    from .study import had_activity_today
    from ..common import user_settings
    from ..notify import streak_event_after_answer
    had_today = had_activity_today(con, user["id"], user_settings(user))
    con.execute("INSERT INTO question_attempts(user_id, question_id, correct, given, answered_at, run_id) VALUES (?,?,?,?,?,?)",
                (user["id"], qid, 1 if correct else 0, given, now(), run_id))
    return {"streak_event": streak_event_after_answer(con, user, had_today), "correct": correct, "answer": q["answer"] if q["type"] == "mcq" else "",
            "answers": loads(q["answer"], []) if q["type"] == "blank" else [],
            "explanation": q["explanation"], "format": q["format"], "links": _links(con, q, previewing)}


@router.post("/questions/{qid}/count-correct")
def count_correct(qid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Fill-in-the-blank: "my answer means the same" turns the latest attempt into a correct one."""
    q = _question(con, qid)
    _open_set(con, user, _set(con, q["set_id"]))
    row = con.execute("SELECT id FROM question_attempts WHERE user_id=? AND question_id=? ORDER BY answered_at DESC, id DESC LIMIT 1",
                      (user["id"], qid)).fetchone()
    if row:
        con.execute("UPDATE question_attempts SET correct=1 WHERE id=?", (row["id"],))
    return {"ok": True}


# ---------------------------------------------------------------- editing questions
class QuestionIn(BaseModel):
    set_id: int | None = None
    type: str = "mcq"
    format: str = "html"
    stem: str = ""
    options: list[str] = []
    answer: str = ""
    answers: list[str] = []
    explanation: str = ""
    card_ids: list[int] = []
    note_ids: list[int] = []


def _plain(s):
    return re.sub(r"<[^>]+>|&nbsp;|\s", "", s or "")


def _clean_q(con, course_id, data: QuestionIn) -> dict:
    qtype = data.type if data.type in ("mcq", "blank") else "mcq"
    if not _plain(data.stem) and "<img" not in (data.stem or ""):
        raise HTTPException(400, "stem_required")
    out = {"type": qtype, "format": data.format if data.format in ("md", "html") else "html", "stem": data.stem,
           "explanation": data.explanation or ""}
    if qtype == "mcq":
        opts = [o.strip() for o in data.options][:5]
        while opts and not opts[-1]:
            opts.pop()
        if len(opts) < 2 or any(not o for o in opts):
            raise HTTPException(400, "options_required")
        ans = (data.answer or "").strip().upper()
        if ans not in KEYS[:len(opts)]:
            raise HTTPException(400, "answer_required")
        out.update(options=json.dumps([{"key": KEYS[i], "text": o} for i, o in enumerate(opts)], ensure_ascii=False), answer=ans)
    else:
        answers = [a.strip() for a in data.answers if a.strip()][:20]
        if not answers:
            raise HTTPException(400, "answers_required")
        out.update(options="[]", answer=json.dumps(answers, ensure_ascii=False))
    # Links only to cards and notes of the same course.
    cards = [r[0] for r in con.execute(
        f"SELECT k.id FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id "
        f"WHERE s.course_id=? AND k.id IN ({','.join(str(int(i)) for i in data.card_ids[:20]) or '0'})", (course_id,))]
    notes = [r[0] for r in con.execute(
        f"SELECT id FROM notes WHERE course_id=? AND private_to IS NULL AND id IN ({','.join(str(int(i)) for i in data.note_ids[:20]) or '0'})", (course_id,))]
    out.update(card_ids=json.dumps([i for i in data.card_ids if i in cards]), note_ids=json.dumps([i for i in data.note_ids if i in notes]))
    return out


@router.get("/questions/{qid}")
def get_question(qid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q = _question(con, qid)
    s = _set(con, q["set_id"])
    require_edit(con, user, s["course_id"], "quiz")
    d = _question_out(q, True)
    d["links"] = _links(con, q)
    d["set"] = {"id": s["id"], "name": s["name"], "icon": s["icon"], "course_id": s["course_id"]}
    return d


@router.post("/questions")
def create_question(data: QuestionIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _set(con, data.set_id)
    require_edit(con, user, s["course_id"], "quiz")
    f = _clean_q(con, s["course_id"], data)
    t = now()
    qid = con.execute("INSERT INTO questions(set_id, type, format, stem, options, answer, explanation, card_ids, note_ids, position, created_at, updated_at) "
                      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                      (s["id"], f["type"], f["format"], f["stem"], f["options"], f["answer"], f["explanation"], f["card_ids"], f["note_ids"],
                       next_position(con, "questions", "set_id=?", (s["id"],)), t, t)).lastrowid
    return {"id": qid}


@router.patch("/questions/{qid}")
def update_question(qid: int, data: QuestionIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q = _question(con, qid)
    s = _set(con, q["set_id"])
    require_edit(con, user, s["course_id"], "quiz")
    f = _clean_q(con, s["course_id"], data)
    con.execute("UPDATE questions SET type=?, format=?, stem=?, options=?, answer=?, explanation=?, card_ids=?, note_ids=?, updated_at=? WHERE id=?",
                (f["type"], f["format"], f["stem"], f["options"], f["answer"], f["explanation"], f["card_ids"], f["note_ids"], now(), qid))
    return {"ok": True}


@router.delete("/questions/{qid}")
def delete_question(qid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q = _question(con, qid)
    require_edit(con, user, _set(con, q["set_id"])["course_id"], "quiz")
    con.execute("DELETE FROM questions WHERE id=?", (qid,))
    return {"ok": True}


@router.post("/quiz-sets/{set_id}/questions/reorder")
def reorder_questions(set_id: int, data: IdsIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    s = _set(con, set_id)
    require_edit(con, user, s["course_id"], "quiz")
    mine = {r[0] for r in con.execute("SELECT id FROM questions WHERE set_id=?", (set_id,))}
    for pos, qid in enumerate([i for i in data.ids if i in mine]):
        con.execute("UPDATE questions SET position=? WHERE id=?", (pos, qid))
    return {"ok": True}


@router.get("/courses/{course_id}/link-search")
def link_search(course_id: int, q: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Cards and notes of this course to link from a question's explanation."""
    require_edit(con, user, course_id, "quiz")
    like = f"%{q.strip().lower()}%"
    cards = []
    for c in con.execute("SELECT k.*, t.name AS topic_name FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id "
                         "WHERE s.course_id=? AND (lower(k.front) LIKE ? OR lower(t.name) LIKE ?) ORDER BY k.id LIMIT 12",
                         (course_id, like, like)).fetchall():
        front, _ = card_plain(c)
        cards.append({"id": c["id"], "front": front[:140], "topic_name": c["topic_name"]})
    notes = rows_to_list(con.execute("SELECT id, title, kind FROM notes WHERE course_id=? AND private_to IS NULL AND lower(title) LIKE ? ORDER BY id LIMIT 8",
                                     (course_id, like)))
    return {"cards": cards, "notes": notes}


# ---------------------------------------------------------------- starred runs
@router.post("/quiz-sets/{set_id}/runs")
def start_run(set_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Start a run through the topic's fixed set of questions (same questions, same order, every time)."""
    s = _set(con, set_id)
    c = _require_open(con, user, s)
    if s["endless_only"]:
        raise HTTPException(400, "quiz_endless_only")  # banks are played in endless mode, without stars
    qs = con.execute("SELECT * FROM questions WHERE set_id=? ORDER BY position, id", (set_id,)).fetchall()
    if not qs:
        raise HTTPException(400, "quiz_no_questions")
    rid = con.execute("INSERT INTO quiz_runs(user_id, set_id, question_ids, started_at, total) VALUES (?,?,?,?,?)",
                      (user["id"], set_id, json.dumps([q["id"] for q in qs]), now(), len(qs))).lastrowid
    best = _best(con, user["id"], [set_id]).get(set_id)
    return {"run_id": rid, "best": best,
            "set": {"id": s["id"], "name": s["name"], "icon": s["icon"], "skdi": s["skdi"], "course_id": s["course_id"]},
            "course": {"id": c["id"], "title": c["title"], "color": c["color"]}, "can_edit": _editor_here(con, user, c),
            "questions": _with_flags(con, user["id"], [_question_out(q, False) for q in qs])}


@router.post("/quiz-runs/{run_id}/finish")
def finish_run(run_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    run = con.execute("SELECT * FROM quiz_runs WHERE id=? AND user_id=?", (run_id, user["id"])).fetchone()
    if not run:
        raise HTTPException(404, "not_found")
    s = _set(con, run["set_id"])
    c, previewing = _open_set(con, user, s)
    before = _best(con, user["id"], [s["id"]]).get(s["id"])
    if run["finished_at"] is None:
        ids = loads(run["question_ids"], [])
        correct = 0
        for qid in ids:
            last = con.execute("SELECT correct FROM question_attempts WHERE run_id=? AND question_id=? ORDER BY answered_at DESC, id DESC LIMIT 1",
                               (run_id, qid)).fetchone()
            correct += 1 if last and last["correct"] else 0
        stars = stars_for(correct, len(ids))
        con.execute("UPDATE quiz_runs SET finished_at=?, correct=?, total=?, stars=? WHERE id=?", (now(), correct, len(ids), stars, run_id))
        run = con.execute("SELECT * FROM quiz_runs WHERE id=?", (run_id,)).fetchone()
    after = _best(con, user["id"], [s["id"]]).get(s["id"])
    sets, endless, _editor = roadmap(con, user, c)
    if previewing:  # previewers go on to the next free quiz topic; endless mode needs the course
        sets = [{**d, "locked": False} for d in sets if d.get("free_preview")]
        endless = {"unlocked": False}
    idx = next((i for i, d in enumerate(sets) if d["id"] == s["id"]), -1)
    nxt = next((d for d in sets[idx + 1:] if d["total"]), None) if idx >= 0 else None
    better = bool(after and (not before or (after["stars"], after["correct"] / max(1, after["total"]))
                             > (before["stars"], before["correct"] / max(1, before["total"]))))
    return {"correct": run["correct"], "total": run["total"], "stars": run["stars"],
            "best": after, "previous_best": before, "new_best": better,
            "next": {"id": nxt["id"], "name": nxt["name"], "icon": nxt["icon"], "locked": nxt["locked"]} if nxt else None,
            "endless_unlocked": endless["unlocked"]}


@router.get("/courses/{course_id}/quiz/endless")
def endless(course_id: int, n: int = 20, exclude: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Endless mode: questions from every topic, shuffled, for as long as you like."""
    import random
    c = require_view(con, user, course_id)
    _sets, info, _editor = roadmap(con, user, c)
    if not info["unlocked"]:
        raise HTTPException(403, "quiz_locked")
    skip = {int(x) for x in exclude.split(",") if x.strip().isdigit()}
    rows = con.execute("SELECT q.*, s.name AS set_name, s.icon AS set_icon FROM questions q JOIN quiz_sets s ON s.id=q.set_id "
                       "WHERE s.course_id=?", (course_id,)).fetchall()
    pool = [r for r in rows if r["id"] not in skip] or list(rows)  # seen them all: start a new lap
    random.shuffle(pool)
    out = []
    for q in pool[:max(1, min(50, n))]:
        d = _question_out(q, False)
        d["set"] = {"id": q["set_id"], "name": q["set_name"], "icon": q["set_icon"]}
        out.append(d)
    return {"course": {"id": c["id"], "title": c["title"], "color": c["color"]}, "total": len(rows), "can_edit": can_edit(con, user, c, "quiz"),
            "questions": _with_flags(con, user["id"], out)}


def _editor_here(con, user, c) -> bool:
    """May this person edit questions in the course (members with quiz rights; never someone previewing)."""
    from ..perms import can_view
    return can_view(con, user, c) and can_edit(con, user, c, "quiz")


# ---------------------------------------------------------------- starred questions
class FlagIn(BaseModel):
    value: bool = True


@router.post("/questions/{qid}/flag")
def flag_question(qid: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Star a question to come back to it (Quiz tab → Starred)."""
    q = _question(con, qid)
    _open_set(con, user, _set(con, q["set_id"]))
    if data.value:
        con.execute("INSERT OR IGNORE INTO question_flags(user_id, question_id, created_at) VALUES (?,?,?)", (user["id"], qid, now()))
    else:
        con.execute("DELETE FROM question_flags WHERE user_id=? AND question_id=?", (user["id"], qid))
    return {"flagged": data.value}


def _starred_rows(con, user, c, previewing: bool):
    rows = con.execute(
        "SELECT q.*, s.name AS set_name, s.icon AS set_icon, s.free_preview FROM question_flags f JOIN questions q ON q.id=f.question_id "
        "JOIN quiz_sets s ON s.id=q.set_id WHERE f.user_id=? AND s.course_id=? ORDER BY f.created_at DESC", (user["id"], c["id"])).fetchall()
    return [r for r in rows if r["free_preview"]] if previewing else rows


@router.get("/courses/{course_id}/quiz/starred")
def starred(course_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Practise the questions I starred in this course (no stars). Someone previewing only gets free quiz topics."""
    from ..perms import view_or_preview
    c, previewing = view_or_preview(con, user, course_id)
    out = []
    for q in _starred_rows(con, user, c, previewing):
        d = _question_out(q, False)
        d["set"] = {"id": q["set_id"], "name": q["set_name"], "icon": q["set_icon"]}
        d["flagged"] = True
        out.append(d)
    return {"course": {"id": c["id"], "title": c["title"], "color": c["color"]}, "can_edit": _editor_here(con, user, c) and not previewing,
            "questions": out}
