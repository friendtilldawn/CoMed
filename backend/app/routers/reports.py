"""Card problems: "report" (anyone who can study the card) and "edit later" (people who can edit it).
Both land in one list, "Cards to fix", for everyone who can edit that course."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import card_plain, get_current_user
from ..db import get_db, now, rows_to_list
from ..notify import notify
from ..perms import can_edit, course_of_card, get_course, require_view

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
    if user["is_admin"]:
        return None
    return [r[0] for r in con.execute("SELECT id FROM courses WHERE owner_id=? OR (visibility='featured' AND ?)",
                                      (user["id"], 1 if user["can_edit"] else 0))]


@router.get("/cards/{card_id}/reports")
def card_report_state(card_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course = require_view(con, user, course_of_card(con, card_id))
    mine = {r["kind"]: dict(r) for r in con.execute(
        "SELECT id, kind, reason, note FROM card_reports WHERE card_id=? AND user_id=? AND status='open'", (card_id, user["id"]))}
    editor = can_edit(user, course)
    out = {"can_edit": editor, "mine": mine}
    if editor:
        out["open"] = rows_to_list(con.execute(
            "SELECT r.id, r.kind, r.reason, r.note, r.created_at, u.display_name AS by_name FROM card_reports r "
            "LEFT JOIN users u ON u.id=r.user_id WHERE r.card_id=? AND r.status='open' ORDER BY r.id", (card_id,)))
    return out


@router.post("/cards/{card_id}/report")
def report_card(card_id: int, data: ReportIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    course = require_view(con, user, course_of_card(con, card_id))
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    if data.kind == "edit" and not can_edit(user, course):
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


def _tell_editors(con, reporter, course, reason):
    """The owner of a community/private course, or the admins for a featured one (not the reporter)."""
    if course["visibility"] == "featured":
        targets = con.execute("SELECT * FROM users WHERE is_admin=1 AND id!=?", (reporter["id"],)).fetchall()
    else:
        targets = con.execute("SELECT * FROM users WHERE id=? AND id!=?", (course["owner_id"], reporter["id"])).fetchall()
    for u in targets:
        lang = u["lang"] if u["lang"] in ("id", "en") else "id"
        notify(con, u, "card_report", url="/fix", name=reporter["display_name"] or reporter["username"],
               course=course["title"], reason=REASON_TEXT[lang][reason])


@router.delete("/cards/{card_id}/report")
def withdraw(card_id: int, kind: str = "report", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_of_card(con, card_id))
    con.execute("DELETE FROM card_reports WHERE card_id=? AND user_id=? AND kind=? AND status='open'", (card_id, user["id"], kind))
    return {"ok": True}


@router.get("/reports")
def list_reports(status: str = "open", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Cards with open reports / edit-later flags in the courses I can edit, newest first, grouped by card."""
    ids = _editable_course_ids(con, user)
    if ids is not None and not ids:
        return {"cards": [], "count": 0}
    st = "open" if status not in ("open", "closed") else status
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
    return {"cards": list(cards.values()), "count": len(cards)}


def open_report_count(con, user) -> int:
    ids = _editable_course_ids(con, user)
    if ids is not None and not ids:
        return 0
    where_course = "" if ids is None else f" AND s.course_id IN ({','.join(str(int(i)) for i in ids)})"
    return con.execute(
        "SELECT COUNT(DISTINCT r.card_id) FROM card_reports r JOIN cards c ON c.id=r.card_id JOIN topics t ON t.id=c.topic_id "
        f"JOIN systems s ON s.id=t.system_id WHERE r.status='open'{where_course}").fetchone()[0]


class ResolveIn(BaseModel):
    status: str = "resolved"  # resolved | dismissed


@router.post("/reports/{rid}/resolve")
def resolve(rid: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    r = con.execute("SELECT * FROM card_reports WHERE id=?", (rid,)).fetchone()
    if not r:
        raise HTTPException(404, "not_found")
    course = get_course(con, course_of_card(con, r["card_id"]))
    if not can_edit(user, course):
        raise HTTPException(403, "forbidden")
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    con.execute("UPDATE card_reports SET status=?, resolved_by=?, resolved_at=? WHERE id=?", (status, user["id"], now(), rid))
    return {"ok": True}


@router.post("/cards/{card_id}/reports/resolve")
def resolve_card(card_id: int, data: ResolveIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Close every open report and flag on a card at once (after fixing it)."""
    course = get_course(con, course_of_card(con, card_id))
    if not can_edit(user, course):
        raise HTTPException(403, "forbidden")
    status = data.status if data.status in ("resolved", "dismissed") else "resolved"
    n = con.execute("UPDATE card_reports SET status=?, resolved_by=?, resolved_at=? WHERE card_id=? AND status='open'",
                    (status, user["id"], now(), card_id)).rowcount
    return {"closed": n}
