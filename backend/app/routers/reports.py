"""Card and quiz-question problems: "report" (anyone who can study it) and "edit later" (people who can edit it).
They land in one list, "To fix", for everyone who can edit that course (cards: the cards right; questions: the quiz right)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import card_plain, get_current_user
from ..db import get_db, now, rows_to_list
from ..notify import notify
from ..perms import can_edit, course_of_card, get_course, require_view, view_card_free

router = APIRouter(prefix="/api")

KINDS = ("report", "edit")
REASONS = ("wrong", "outdated", "typo", "unclear", "duplicate", "other")
REASON_TEXT = {
    "id": {"wrong": "isinya salah", "outdated": "sudah tidak sesuai pedoman terbaru", "typo": "ada salah ketik",
           "unclear": "kurang jelas", "duplicate": "kartu ganda", "other": "masalah lain"},
    "en": {"wrong": "something's wrong", "outdated": "out of date", "typo": "a typo", "unclear": "unclear",
           "duplicate": "a duplicate", "other": "another problem"},
}


class ReportIn(BaseModel):
    kind: str = "report"
    reason: str = "other"
    note: str = ""


def _editable_course_ids(con, user) -> list[int] | None:
    """Courses whose cards this person can fix. None = every course (admins)."""
    from ..perms import editable_course_ids
    return editable_course_ids(con, user)


@router.get("/cards/{card_id}/reports")
def card_report_state(card_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course, previewing = view_card_free(con, user, card_id)
    mine = {r["kind"]: dict(r) for r in con.execute(
        "SELECT id, kind, reason, note FROM card_reports WHERE card_id=? AND user_id=? AND status='open'", (card_id, user["id"]))}
    editor = can_edit(con, user, course) and not previewing
    card = con.execute("SELECT c.disabled, c.disabled_at, c.disabled_note, u.display_name AS by_name FROM cards c "
                       "LEFT JOIN users u ON u.id=c.disabled_by WHERE c.id=?", (card_id,)).fetchone()
    hidden = con.execute("SELECT suspended FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], card_id)).fetchone()
    out = {"can_edit": editor, "mine": mine, "hidden": bool(hidden and hidden[0]),
           "disabled": {"at": card["disabled_at"], "note": card["disabled_note"] or "", "by_name": card["by_name"]} if card["disabled"] else None}
    if editor:
        out["open"] = rows_to_list(con.execute(
            "SELECT r.id, r.kind, r.reason, r.note, r.created_at, u.display_name AS by_name FROM card_reports r "
            "LEFT JOIN users u ON u.id=r.user_id WHERE r.card_id=? AND r.status='open' ORDER BY r.id", (card_id,)))
    return out


class DisableIn(BaseModel):
    value: bool = True
    note: str = ""


@router.post("/cards/{card_id}/disable")
def disable_card(card_id: int, data: DisableIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Turn a card off for everyone in the course (e.g. while it's being fixed), or back on."""
    course = require_view(con, user, course_of_card(con, card_id))
    if not can_edit(con, user, course):
        raise HTTPException(403, "forbidden")
    if data.value:
        con.execute("UPDATE cards SET disabled=1, disabled_by=?, disabled_at=?, disabled_note=? WHERE id=?",
                    (user["id"], now(), (data.note or "").strip()[:300], card_id))
    else:
        con.execute("UPDATE cards SET disabled=0, disabled_by=NULL, disabled_at=NULL, disabled_note=NULL WHERE id=?", (card_id,))
    return {"ok": True, "disabled": data.value}


@router.post("/cards/{card_id}/report")
def report_card(card_id: int, data: ReportIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course, previewing = view_card_free(con, user, card_id)
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    if data.kind == "edit" and (previewing or not can_edit(con, user, course)):
        raise HTTPException(403, "forbidden")
    reason = data.reason if data.reason in REASONS else "other"
    note = (data.note or "").strip()[:1000]
    row = con.execute("SELECT id FROM card_reports WHERE card_id=? AND user_id=? AND kind=? AND status='open'",
                      (card_id, user["id"], data.kind)).fetchone()
    if row:
        con.execute("UPDATE card_reports SET reason=?, note=? WHERE id=?", (reason, note, row["id"]))
        return {"id": row["id"], "updated": True}
    rid = con.execute("INSERT INTO card_reports(card_id, user_id, kind, reason, note, created_at) VALUES (?,?,?,?,?,?)",
                      (card_id, user["id"], data.kind, reason, note, now())).lastrowid
    if data.kind == "report":
        _tell_editors(con, user, course, reason)
    return {"id": rid, "updated": False}


def _tell_editors(con, reporter, course, reason, kind="card_report"):
    """The owner of a community/private course, or the admins for a featured one (not the reporter)."""
    if course["visibility"] == "featured":
        targets = con.execute("SELECT * FROM users WHERE is_admin=1 AND id!=?", (reporter["id"],)).fetchall()
    else:
        targets = con.execute("SELECT * FROM users WHERE id=? AND id!=?", (course["owner_id"], reporter["id"])).fetchall()
    for u in targets:
        lang = u["lang"] if u["lang"] in ("id", "en") else "id"
        notify(con, u, kind, url="/fix", name=reporter["display_name"] or reporter["username"],
               course=course["title"], reason=REASON_TEXT[lang][reason])


@router.delete("/cards/{card_id}/report")
def withdraw(card_id: int, kind: str = "report", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    view_card_free(con, user, card_id)
    con.execute("DELETE FROM card_reports WHERE card_id=? AND user_id=? AND kind=? AND status='open'", (card_id, user["id"], kind))
    return {"ok": True}


@router.get("/reports")
def list_reports(status: str = "open", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Cards with open reports / edit-later flags in the courses I can edit, newest first, grouped by card."""
    ids = _editable_course_ids(con, user)
    st = "open" if status not in ("open", "closed") else status
    if ids is not None and not ids:
        qs = question_reports(con, user, st)
        return {"cards": [], "count": len(qs), "disabled": [], "questions": qs}
    cond = "r.status='open'" if st == "open" else "r.status!='open'"
    where_course = "" if ids is None else f" AND s.course_id IN ({','.join(str(int(i)) for i in ids)})"
    rows = con.execute(
        "SELECT r.*, u.display_name AS by_name, c.front, c.back, c.extra, c.type, c.format, c.cloze_ord, c.topic_id, "
        "t.name AS topic_name, s.name AS system_name, s.icon AS system_icon, s.course_id, co.title AS course_title, co.icon AS course_icon "
        "FROM card_reports r JOIN cards c ON c.id=r.card_id JOIN topics t ON t.id=c.topic_id JOIN systems s ON s.id=t.system_id "
        "JOIN courses co ON co.id=s.course_id LEFT JOIN users u ON u.id=r.user_id "
        f"WHERE {cond}{where_course} ORDER BY r.created_at DESC LIMIT 500").fetchall()
    cards: dict[int, dict] = {}
    for r in rows:
        c = cards.get(r["card_id"])
        if not c:
            front, back = card_plain(r)
            if back.startswith(front):  # Anki answers repeat the question
                back = back[len(front):].strip()
            c = cards[r["card_id"]] = {
                "card_id": r["card_id"], "topic_id": r["topic_id"], "topic_name": r["topic_name"], "system_name": r["system_name"],
                "system_icon": r["system_icon"], "course_id": r["course_id"], "course_title": r["course_title"],
                "course_icon": r["course_icon"], "front": front[:300], "back": back[:300], "reports": []}
        c["reports"].append({"id": r["id"], "kind": r["kind"], "reason": r["reason"], "note": r["note"], "status": r["status"],
                             "by_name": r["by_name"] or "—", "mine": r["user_id"] == user["id"], "created_at": r["created_at"]})
    off = []
    if st == "open":
        for r in con.execute(
                "SELECT c.id AS card_id, c.front, c.back, c.extra, c.type, c.format, c.cloze_ord, c.topic_id, c.disabled_at, c.disabled_note, "
                "t.name AS topic_name, s.name AS system_name, s.icon AS system_icon, s.course_id, co.title AS course_title, "
                "co.icon AS course_icon, u.display_name AS by_name FROM cards c JOIN topics t ON t.id=c.topic_id "
                "JOIN systems s ON s.id=t.system_id JOIN courses co ON co.id=s.course_id LEFT JOIN users u ON u.id=c.disabled_by "
                f"WHERE c.disabled=1{where_course} ORDER BY c.disabled_at DESC LIMIT 300"):
            front, _ = card_plain(r)
            off.append({k: r[k] for k in ("card_id", "topic_id", "topic_name", "system_name", "system_icon", "course_id", "course_title",
                                          "course_icon", "disabled_at", "disabled_note", "by_name")} | {"front": front[:300]})
        for c in cards.values():
            c["disabled"] = any(o["card_id"] == c["card_id"] for o in off)
    qs = question_reports(con, user, st)
    return {"cards": list(cards.values()), "count": len(cards) + len(qs), "disabled": off, "questions": qs}


def open_report_count(con, user) -> int:
    ids = _editable_course_ids(con, user)
    n = 0
    if ids is None or ids:
        where_course = "" if ids is None else f" AND s.course_id IN ({','.join(str(int(i)) for i in ids)})"
        n = con.execute(
            "SELECT COUNT(DISTINCT r.card_id) FROM card_reports r JOIN cards c ON c.id=r.card_id JOIN topics t ON t.id=c.topic_id "
            f"JOIN systems s ON s.id=t.system_id WHERE r.status='open'{where_course}").fetchone()[0]
    return n + open_question_report_count(con, user)


class ResolveIn(BaseModel):
    status: str = "resolved"  # resolved | dismissed


@router.post("/reports/{rid}/resolve")
def resolve(rid: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    r = con.execute("SELECT * FROM card_reports WHERE id=?", (rid,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    course = get_course(con, course_of_card(con, r["card_id"]))
    if not can_edit(con, user, course):
        raise HTTPException(403, "forbidden")
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    con.execute("UPDATE card_reports SET status=?, resolved_by=?, resolved_at=? WHERE id=?", (status, user["id"], now(), rid))
    return {"ok": True}


@router.post("/cards/{card_id}/reports/resolve")
def resolve_card(card_id: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Close every open report and flag on a card at once (after fixing it)."""
    course = get_course(con, course_of_card(con, card_id))
    if not can_edit(con, user, course):
        raise HTTPException(403, "forbidden")
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    n = con.execute("UPDATE card_reports SET status=?, resolved_by=?, resolved_at=? WHERE card_id=? AND status='open'",
                    (status, user["id"], now(), card_id)).rowcount
    return {"closed": n}


# ------------------------------------------------------------------ quiz questions
def _clip(s: str, n: int) -> str:
    return s if len(s) <= n else s[:n - 1].rstrip() + "…"


def stem_text(stem: str) -> str:
    """A question as one line of plain text (no tags, markdown marks or line breaks)."""
    import html as _html
    import re as _re
    t = _html.unescape(_re.sub(r"<[^>]+>", " ", stem or ""))
    t = _re.sub(r"[*_#`>]+", "", t)
    return _re.sub(r"\s+", " ", t).strip()


def _question_course(con, user, qid: int):
    """(question, course, previewing) for someone who may answer it: members, or previewers on a free quiz topic."""
    from .quiz import _open_set, _question, _set
    q = _question(con, qid)
    c, previewing = _open_set(con, user, _set(con, q["set_id"]))
    return q, c, previewing


def _quiz_editor_ids(con, user):
    from ..perms import editable_course_ids
    return editable_course_ids(con, user, "quiz")


@router.get("/questions/{qid}/reports")
def question_report_state(qid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q, course, previewing = _question_course(con, user, qid)
    mine = {r["kind"]: dict(r) for r in con.execute(
        "SELECT id, kind, reason, note FROM question_reports WHERE question_id=? AND user_id=? AND status='open'", (qid, user["id"]))}
    editor = can_edit(con, user, course, "quiz") and not previewing
    out = {"can_edit": editor, "mine": mine}
    if editor:
        out["open"] = rows_to_list(con.execute(
            "SELECT r.id, r.kind, r.reason, r.note, r.created_at, u.display_name AS by_name FROM question_reports r "
            "LEFT JOIN users u ON u.id=r.user_id WHERE r.question_id=? AND r.status='open' ORDER BY r.id", (qid,)))
    return out


@router.post("/questions/{qid}/report")
def report_question(qid: int, data: ReportIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    q, course, previewing = _question_course(con, user, qid)
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    if data.kind == "edit" and (previewing or not can_edit(con, user, course, "quiz")):
        raise HTTPException(403, "forbidden")
    reason = data.reason if data.reason in REASONS else "other"
    note = (data.note or "").strip()[:1000]
    row = con.execute("SELECT id FROM question_reports WHERE question_id=? AND user_id=? AND kind=? AND status='open'",
                      (qid, user["id"], data.kind)).fetchone()
    if row:
        con.execute("UPDATE question_reports SET reason=?, note=? WHERE id=?", (reason, note, row["id"]))
        return {"id": row["id"], "updated": True}
    rid = con.execute("INSERT INTO question_reports(question_id, user_id, kind, reason, note, created_at) VALUES (?,?,?,?,?,?)",
                      (qid, user["id"], data.kind, reason, note, now())).lastrowid
    if data.kind == "report":
        _tell_editors(con, user, course, reason, "question_report")
    return {"id": rid, "updated": False}


@router.delete("/questions/{qid}/report")
def withdraw_question(qid: int, kind: str = "report", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _question_course(con, user, qid)
    con.execute("DELETE FROM question_reports WHERE question_id=? AND user_id=? AND kind=? AND status='open'", (qid, user["id"], kind))
    return {"ok": True}


def _require_quiz_editor(con, user, qid: int):
    from .quiz import _question
    q = _question(con, qid)
    s = con.execute("SELECT course_id FROM quiz_sets WHERE id=?", (q["set_id"],)).fetchone()
    course = get_course(con, s["course_id"])
    if not can_edit(con, user, course, "quiz"):
        raise HTTPException(403, "forbidden")
    return q, course


@router.post("/questions/{qid}/reports/resolve")
def resolve_question(qid: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Close every open report and flag on a question (after fixing it)."""
    _require_quiz_editor(con, user, qid)
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    n = con.execute("UPDATE question_reports SET status=?, resolved_by=?, resolved_at=? WHERE question_id=? AND status='open'",
                    (status, user["id"], now(), qid)).rowcount
    return {"closed": n}


@router.post("/question-reports/{rid}/resolve")
def resolve_one_question(rid: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    r = con.execute("SELECT * FROM question_reports WHERE id=?", (rid,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    _require_quiz_editor(con, user, r["question_id"])
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    con.execute("UPDATE question_reports SET status=?, resolved_by=?, resolved_at=? WHERE id=?", (status, user["id"], now(), rid))
    return {"ok": True}


def question_reports(con, user, st: str) -> list[dict]:
    """Questions with open (or closed) reports in the courses where I can edit the quiz, grouped by question."""
    ids = _quiz_editor_ids(con, user)
    if ids is not None and not ids:
        return []
    cond = "r.status='open'" if st == "open" else "r.status!='open'"
    where_course = "" if ids is None else f" AND s.course_id IN ({','.join(str(int(i)) for i in ids)})"
    rows = con.execute(
        "SELECT r.*, u.display_name AS by_name, q.stem, q.format, q.set_id, s.name AS set_name, s.icon AS set_icon, s.course_id, "
        "co.title AS course_title, co.icon AS course_icon FROM question_reports r JOIN questions q ON q.id=r.question_id "
        "JOIN quiz_sets s ON s.id=q.set_id JOIN courses co ON co.id=s.course_id LEFT JOIN users u ON u.id=r.user_id "
        f"WHERE {cond}{where_course} ORDER BY r.created_at DESC LIMIT 500").fetchall()
    out: dict[int, dict] = {}
    for r in rows:
        d = out.get(r["question_id"])
        if not d:
            d = out[r["question_id"]] = {
                "question_id": r["question_id"], "set_id": r["set_id"], "set_name": r["set_name"], "set_icon": r["set_icon"],
                "course_id": r["course_id"], "course_title": r["course_title"], "course_icon": r["course_icon"],
                "stem": _clip(stem_text(r["stem"]), 300), "reports": []}
        d["reports"].append({"id": r["id"], "kind": r["kind"], "reason": r["reason"], "note": r["note"], "status": r["status"],
                             "by_name": r["by_name"] or "—", "mine": r["user_id"] == user["id"], "created_at": r["created_at"]})
    return list(out.values())


def open_question_report_count(con, user) -> int:
    ids = _quiz_editor_ids(con, user)
    if ids is not None and not ids:
        return 0
    where_course = "" if ids is None else f" AND s.course_id IN ({','.join(str(int(i)) for i in ids)})"
    return con.execute(
        "SELECT COUNT(DISTINCT r.question_id) FROM question_reports r JOIN questions q ON q.id=r.question_id "
        f"JOIN quiz_sets s ON s.id=q.set_id WHERE r.status='open'{where_course}").fetchone()[0]
