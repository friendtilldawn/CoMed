"""Flashcard CRUD, cloze groups, bulk paste and bulk actions."""
import csv
import io
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import (
    CATEGORIES, card_plain, get_current_user, index_card, next_position, normalize_category, unindex_item,
)
from ..perms import course_of_card, edit_topic, require_edit, require_view, view_topic
from ..db import get_db, now, rows_to_list

router = APIRouter(prefix="/api")

CLOZE_NUM = re.compile(r"{{c(\d+)::")


def cloze_numbers(text: str) -> list[int]:
    return sorted({int(n) for n in CLOZE_NUM.findall(text or "")})


def _topic(con, topic_id):
    t = con.execute("SELECT * FROM topics WHERE id=?", (topic_id,)).fetchone()
    if not t:
        raise HTTPException(404, "topic_not_found")
    return t


def _card(con, card_id):
    c = con.execute("SELECT * FROM cards WHERE id=?", (card_id,)).fetchone()
    if not c:
        raise HTTPException(404, "not_found")
    return c


def _reindex(con, card_id):
    c = con.execute("SELECT * FROM cards WHERE id=?", (card_id,)).fetchone()
    if c:
        index_card(con, c)


def insert_basic(con, topic_id, front, back, extra="", category="other", tags="", source="manual", fmt="md"):
    cur = con.execute(
        "INSERT INTO cards(topic_id, type, format, front, back, extra, category, tags, position, source, created_at, updated_at)"
        " VALUES (?, 'basic', ?, ?,?,?,?,?,?,?,?,?)",
        (topic_id, fmt, front, back, extra or "", category, tags or "",
         next_position(con, "cards", "topic_id=?", (topic_id,)), source, now(), now()),
    )
    _reindex(con, cur.lastrowid)
    return cur.lastrowid


def save_cloze_group(con, topic_id, group_id, text, extra="", category="other", tags="", source="manual", fmt=None):
    nums = cloze_numbers(text)
    if not nums:
        raise HTTPException(400, "no_cloze_found")
    existing = {r["cloze_ord"]: r for r in con.execute("SELECT * FROM cards WHERE group_id=?", (group_id,))}
    ids = []
    base_pos = min((r["position"] for r in existing.values()), default=next_position(con, "cards", "topic_id=?", (topic_id,)))
    for n in nums:
        if n in existing:
            cid = existing[n]["id"]
            con.execute(
                "UPDATE cards SET front=?, extra=?, category=?, tags=?, format=COALESCE(?, format), updated_at=? WHERE id=?",
                (text, extra or "", category, tags or "", fmt, now(), cid),
            )
        else:
            cid = con.execute(
                "INSERT INTO cards(topic_id, type, format, front, back, extra, cloze_ord, group_id, category, tags, position, source, created_at, updated_at)"
                " VALUES (?, 'cloze', ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (topic_id, fmt or "md", text, extra or "", n, group_id, category, tags or "", base_pos, source, now(), now()),
            ).lastrowid
        ids.append(cid)
        _reindex(con, cid)
    for n, row in existing.items():
        if n not in nums:
            unindex_item(con, "card", row["id"])
            con.execute("DELETE FROM cards WHERE id=?", (row["id"],))
    return ids


class CardIn(BaseModel):
    topic_id: int | None = None
    type: str | None = None
    front: str | None = None
    back: str | None = None
    extra: str | None = None
    category: str | None = None
    tags: str | None = None
    format: str | None = None  # 'md' | 'html' (the visual editor saves HTML)


def _fmt(v):
    return v if v in ("md", "html") else None


@router.get("/topics/{topic_id}/cards")
def list_cards(topic_id: int, category: str | None = None, q: str | None = None,
               user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _topic(con, topic_id)
    view_topic(con, user, topic_id)
    sql = ("SELECT c.*, COALESCE(p.state,'new') AS state, p.due, p.stability, p.lapses, p.reps, "
           "COALESCE(p.flagged,0) AS flagged, COALESCE(p.suspended,0) AS suspended "
           "FROM cards c LEFT JOIN card_progress p ON p.card_id=c.id AND p.user_id=? WHERE c.topic_id=?")
    args = [user["id"], topic_id]
    if category in CATEGORIES:
        sql += " AND c.category=?"
        args.append(category)
    sql += " ORDER BY c.position, c.id"
    rows = rows_to_list(con.execute(sql, args))
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in " ".join(card_plain(r)).lower() or ql in (r["tags"] or "").lower()]
    return rows


@router.get("/cards/{card_id}")
def get_card(card_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_of_card(con, card_id))
    return dict(_card(con, card_id))


@router.post("/cards")
def create_card(data: CardIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not data.topic_id:
        raise HTTPException(400, "topic_required")
    _topic(con, data.topic_id)
    edit_topic(con, user, data.topic_id)
    category = normalize_category(data.category)
    front = (data.front or "").strip()
    if not front or (_fmt(data.format) == "html" and not re.sub(r"<[^>]+>|&nbsp;|\s", "", front) and "<img" not in front):
        raise HTTPException(400, "front_required")
    fmt = _fmt(data.format) or "md"
    if data.type == "cloze" or (data.type != "basic" and cloze_numbers(front)):
        ids = save_cloze_group(con, data.topic_id, uuid.uuid4().hex, front, data.extra or "", category, data.tags or "", fmt=fmt)
        return {"ids": ids}
    cid = insert_basic(con, data.topic_id, front, (data.back or "").strip(), data.extra or "", category, data.tags or "", fmt=fmt)
    return {"ids": [cid]}


@router.patch("/cards/{card_id}")
def update_card(card_id: int, data: CardIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _card(con, card_id)
    require_edit(con, user, course_of_card(con, card_id))
    category = normalize_category(data.category, c["category"]) if data.category is not None else c["category"]
    tags = data.tags if data.tags is not None else c["tags"]
    if data.topic_id and data.topic_id != c["topic_id"]:
        _topic(con, data.topic_id)
        edit_topic(con, user, data.topic_id)
        where = "group_id=?" if c["group_id"] else "id=?"
        con.execute(f"UPDATE cards SET topic_id=? WHERE {where}", (data.topic_id, c["group_id"] or card_id))
    if c["type"] == "cloze" and c["group_id"]:
        text = data.front if data.front is not None else c["front"]
        extra = data.extra if data.extra is not None else c["extra"]
        topic_id = data.topic_id or c["topic_id"]
        ids = save_cloze_group(con, topic_id, c["group_id"], text, extra, category, tags, fmt=_fmt(data.format))
        return {"ids": ids}
    fields = {"category": category, "tags": tags, "updated_at": now()}
    if _fmt(data.format):
        fields["format"] = data.format
    for f in ("front", "back", "extra"):
        v = getattr(data, f)
        if v is not None:
            fields[f] = v
    sets = ", ".join(f"{k}=?" for k in fields)
    con.execute(f"UPDATE cards SET {sets} WHERE id=?", (*fields.values(), card_id))
    _reindex(con, card_id)
    return {"ids": [card_id]}


@router.delete("/cards/{card_id}")
def delete_card(card_id: int, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    c = _card(con, card_id)
    require_edit(con, user, course_of_card(con, card_id))
    ids = [card_id]
    if c["group_id"]:
        ids = [r[0] for r in con.execute("SELECT id FROM cards WHERE group_id=?", (c["group_id"],))]
    for i in ids:
        unindex_item(con, "card", i)
        con.execute("DELETE FROM cards WHERE id=?", (i,))
    return {"deleted": len(ids)}


class FlagIn(BaseModel):
    value: bool = True


def _ensure_progress(con, user_id, card_id):
    con.execute("INSERT OR IGNORE INTO card_progress(user_id, card_id, state) VALUES (?,?, 'new')", (user_id, card_id))


@router.post("/cards/{card_id}/flag")
def flag_card(card_id: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_of_card(con, card_id))
    _ensure_progress(con, user["id"], card_id)
    con.execute("UPDATE card_progress SET flagged=? WHERE user_id=? AND card_id=?", (int(data.value), user["id"], card_id))
    return {"ok": True}


@router.post("/cards/{card_id}/suspend")
def suspend_card(card_id: int, data: FlagIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    require_view(con, user, course_of_card(con, card_id))
    _ensure_progress(con, user["id"], card_id)
    con.execute("UPDATE card_progress SET suspended=? WHERE user_id=? AND card_id=?", (int(data.value), user["id"], card_id))
    return {"ok": True}


class BulkIn(BaseModel):
    ids: list[int]
    action: str
    value: str | int | None = None


@router.post("/cards/bulk")
def bulk_action(data: BulkIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    editor_actions = {"category", "move", "delete"}
    n = 0
    for cid in data.ids:
        c = con.execute("SELECT * FROM cards WHERE id=?", (cid,)).fetchone()
        if not c:
            continue
        course_id = course_of_card(con, cid)
        if data.action in editor_actions:
            require_edit(con, user, course_id)
        else:
            require_view(con, user, course_id)
        n += 1
        if data.action == "category":
            con.execute("UPDATE cards SET category=? WHERE id=?", (normalize_category(str(data.value)), cid))
        elif data.action == "move":
            _topic(con, int(data.value))
            edit_topic(con, user, int(data.value))
            con.execute("UPDATE cards SET topic_id=? WHERE id=?", (int(data.value), cid))
        elif data.action == "delete":
            unindex_item(con, "card", cid)
            con.execute("DELETE FROM cards WHERE id=?", (cid,))
        elif data.action in ("suspend", "unsuspend"):
            _ensure_progress(con, user["id"], cid)
            con.execute("UPDATE card_progress SET suspended=? WHERE user_id=? AND card_id=?",
                        (1 if data.action == "suspend" else 0, user["id"], cid))
        elif data.action == "reset":
            con.execute("DELETE FROM card_progress WHERE user_id=? AND card_id=?", (user["id"], cid))
        else:
            raise HTTPException(400, "unknown_action")
    return {"affected": n}


# ------------------------------------------------------------------ bulk paste (TSV / pipe / semicolon)
class PasteIn(BaseModel):
    text: str
    default_category: str = "other"
    tags: str = ""


HEADER_WORDS = {"front", "depan", "pertanyaan", "question", "q", "sisi depan"}


def parse_bulk_text(text: str) -> list[list[str]]:
    text = text.replace("\r\n", "\n").strip("\n")
    if not text.strip():
        return []
    if "\t" in text:
        rows = list(csv.reader(io.StringIO(text), delimiter="\t"))
    elif "|" in text:
        rows = []
        for line in text.split("\n"):
            s = line.strip()
            if not s or re.fullmatch(r"\|?[\s:\-|]+\|?", s):
                continue
            if s.startswith("|"):
                s = s[1:]
            if s.endswith("|"):
                s = s[:-1]
            rows.append([c.strip() for c in s.split("|")])
    elif ";" in text:
        rows = list(csv.reader(io.StringIO(text), delimiter=";"))
    else:
        rows = [[line] for line in text.split("\n")]
    out = []
    for r in rows:
        cells = [c.strip().replace("\\n", "\n") for c in r]
        if not cells or not cells[0]:
            continue
        if cells[0].lower().strip("* ") in HEADER_WORDS:
            continue
        out.append(cells)
    return out


@router.post("/topics/{topic_id}/cards/paste")
def paste_cards(topic_id: int, data: PasteIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    _topic(con, topic_id)
    edit_topic(con, user, topic_id)
    default_cat = normalize_category(data.default_category)
    created, skipped = 0, 0
    for cells in parse_bulk_text(data.text):
        front = cells[0]
        back = cells[1] if len(cells) > 1 else ""
        category = normalize_category(cells[2], default_cat) if len(cells) > 2 and cells[2] else default_cat
        tags = " ".join(x for x in [data.tags.strip(), cells[3] if len(cells) > 3 else ""] if x)
        if cloze_numbers(front):
            created += len(save_cloze_group(con, topic_id, uuid.uuid4().hex, front, back, category, tags, source="paste"))
        elif back:
            insert_basic(con, topic_id, front, back, "", category, tags, source="paste")
            created += 1
        else:
            skipped += 1
    return {"created": created, "skipped": skipped}
