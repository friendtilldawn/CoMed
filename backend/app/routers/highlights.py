"""Personal highlights on flashcards and quiz questions. Each person sees only their own.

A highlight is stored as the words themselves plus a little text on either side, not as character
positions, so it still finds its place after an editor fixes something elsewhere on the card. If the
highlighted words themselves change, the highlight simply stops showing.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import get_current_user
from ..db import get_db, now, rows_to_list
from ..perms import course_of_card, require_view, set_is_free, view_card_free, view_or_free

router = APIRouter(prefix="/api")

KINDS = ("card", "question")
COLORS = ("yellow", "green", "blue", "pink")
COLS = "id, kind, item_id, scope, quote, prefix, suffix, color, created_at"


class HighlightIn(BaseModel):
    kind: str
    item_id: int
    scope: str = ""
    quote: str
    prefix: str = ""
    suffix: str = ""
    color: str = "yellow"


class ColorIn(BaseModel):
    color: str


def _course_of(con, kind, item_id) -> int:
    if kind == "card":
        return course_of_card(con, item_id)
    row = con.execute("SELECT s.course_id FROM questions q JOIN quiz_sets s ON s.id=q.set_id WHERE q.id=?", (item_id,)).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    return row[0]


def _can_open(con, user, kind, item_id):
    """Members, or someone previewing the course on a free card / free quiz topic."""
    if kind == "card":
        view_card_free(con, user, item_id)
        return
    s = con.execute("SELECT s.* FROM questions q JOIN quiz_sets s ON s.id=q.set_id WHERE q.id=?", (item_id,)).fetchone()
    if not s:
        raise HTTPException(404, "not_found")
    view_or_free(con, user, s["course_id"], set_is_free(s))


@router.get("/highlights")
def list_highlights(kind: str, ids: str = "", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Your highlights for several cards or questions at once: {item_id: [highlight, …]}."""
    if kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    wanted = [int(x) for x in ids.split(",") if x.strip().isdigit()][:500]
    out = {str(i): [] for i in wanted}
    if not wanted:
        return out
    rows = con.execute(
        f"SELECT {COLS} FROM highlights WHERE user_id=? AND kind=? AND item_id IN ({','.join('?' * len(wanted))}) ORDER BY id",
        (user["id"], kind, *wanted)).fetchall()
    for r in rows_to_list(rows):
        out[str(r["item_id"])].append(r)
    return out


@router.post("/highlights")
def add_highlight(data: HighlightIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    quote = data.quote.strip()
    if not quote:
        raise HTTPException(400, "highlight_empty")
    if len(quote) > 3000:
        raise HTTPException(400, "highlight_too_long")
    _can_open(con, user, data.kind, data.item_id)
    if con.execute("SELECT COUNT(*) FROM highlights WHERE user_id=? AND kind=? AND item_id=?",
                   (user["id"], data.kind, data.item_id)).fetchone()[0] >= 100:
        raise HTTPException(400, "too_many_highlights")
    hid = con.execute(
        "INSERT INTO highlights(user_id, kind, item_id, scope, quote, prefix, suffix, color, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        (user["id"], data.kind, data.item_id, data.scope[:20], quote, data.prefix[-40:], data.suffix[:40],
         data.color if data.color in COLORS else "yellow", now())).lastrowid
    return dict(con.execute(f"SELECT {COLS} FROM highlights WHERE id=?", (hid,)).fetchone())


def _mine(con, user, hid):
    row = con.execute("SELECT * FROM highlights WHERE id=? AND user_id=?", (hid, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "not_found")
    return row


@router.patch("/highlights/{hid}")
def recolor_highlight(hid: int, data: ColorIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _mine(con, user, hid)
    if data.color not in COLORS:
        raise HTTPException(400, "invalid_color")
    con.execute("UPDATE highlights SET color=? WHERE id=?", (data.color, hid))
    return dict(con.execute(f"SELECT {COLS} FROM highlights WHERE id=?", (hid,)).fetchone())


@router.delete("/highlights/{hid}")
def delete_highlight(hid: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _mine(con, user, hid)
    con.execute("DELETE FROM highlights WHERE id=?", (hid,))
    return {"ok": True}
