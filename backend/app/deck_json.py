"""CoMed deck format ("comed-deck" v2): JSON, or a .comed zip holding deck.json plus a media/ folder.

    course → subtopics → roadmap (topics) → cards, each with an optional stable "id" so importing
    an updated file updates the same items (and keeps everyone's progress) instead of duplicating.

The same structure comes out of the exporter, so a course can be backed up, shared, edited by
hand or by an AI, and imported again. See docs/comed-deck.md for the full description.
"""
import hashlib
import io
import json
import os
import re
import secrets
import uuid
import zipfile
from collections import Counter
from urllib.parse import unquote

from .common import infer_category_from_tags, next_position, normalize_category, parse_skdi, skdi_from_tags, skdi_rank
from .db import MEDIA_DIR, now
from .emoji_guess import guess_emoji

FORMAT = "comed-deck"
VERSION = 2  # 2: "unit" labels on subtopics, and questions that move between quiz topics (v1 apps would copy them)
KINDS = ("disease", "skill", "physiology")
NOTE_KINDS = ("full", "summary")
RESOURCE_KINDS = ("guideline", "textbook", "journal", "other")  # same as the app's resource kinds
MEDIA_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".m4a", ".ogg", ".wav"}
MAX_TEXT = 100_000
MAX_CARDS = 20_000
MAX_ZIP_BYTES = 500 * 1024 * 1024
CLOZE_NUM = re.compile(r"{{c(\d+)::")
MEDIA_REF = re.compile(r"(?<![\w/.:-])media/([^\s)\"'<>]+)")
ABS_MEDIA = re.compile(r"/media/([A-Za-z0-9._-]+)")


class DeckError(ValueError):
    """A problem with the file; .args[0] is a short code, .detail says where."""
    def __init__(self, code, detail=""):
        super().__init__(code)
        self.detail = detail


# ------------------------------------------------------------------ reading files
def detect(path: str) -> str:
    """'json' | 'comed' | 'apkg' | 'unknown' — from the content, not the file name."""
    with open(path, "rb") as f:
        head = f.read(64).lstrip(b"\xef\xbb\xbf \t\r\n")
    if head.startswith(b"{") or head.startswith(b"["):
        return "json"
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
        if any(n.rsplit("/", 1)[-1] == "deck.json" and n.count("/") <= 1 for n in names):
            return "comed"
        if any(n in ("collection.anki2", "collection.anki21", "collection.anki21b") for n in names):
            return "apkg"
    return "unknown"


def read_bundle(path: str, kind: str) -> tuple[dict, dict]:
    """Returns (deck, media) where media maps 'name.png' -> bytes."""
    if kind == "json":
        if os.path.getsize(path) > 50 * 1024 * 1024:
            raise DeckError("deck_too_large")
        with open(path, "rb") as f:
            raw = f.read()
        return _parse_json(raw), {}
    with zipfile.ZipFile(path) as zf:
        infos = zf.infolist()
        if sum(i.file_size for i in infos) > MAX_ZIP_BYTES:
            raise DeckError("deck_too_large")
        deck_name = next(i.filename for i in infos if i.filename.rsplit("/", 1)[-1] == "deck.json" and i.filename.count("/") <= 1)
        root = deck_name[: -len("deck.json")]
        deck = _parse_json(zf.read(deck_name))
        media = {}
        for i in infos:
            if i.is_dir() or not i.filename.startswith(root + "media/"):
                continue
            name = i.filename[len(root) + len("media/"):]
            if os.path.splitext(name)[1].lower() in MEDIA_EXT:
                media[name] = zf.read(i)
        return deck, media


def _parse_json(raw: bytes) -> dict:
    try:
        deck = json.loads(raw.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise DeckError("deck_bad_json", str(e)[:120])
    if isinstance(deck, list):  # a bare list of quiz topics
        deck = {"quiz": deck}
    if not isinstance(deck, dict):
        raise DeckError("deck_bad_json", "top level must be an object")
    return deck


# ------------------------------------------------------------------ validation
def _s(v, field, limit=MAX_TEXT, required=False) -> str:
    if v is None:
        if required:
            raise DeckError("deck_missing_field", field)
        return ""
    if not isinstance(v, (str, int, float)):
        raise DeckError("deck_bad_field", field)
    v = str(v)
    if len(v) > limit:
        raise DeckError("deck_field_too_long", field)
    if required and not v.strip():
        raise DeckError("deck_missing_field", field)
    return v


def _list(v, field):
    if v is None:
        return []
    if not isinstance(v, list):
        raise DeckError("deck_bad_field", field)
    return v


def validate(deck: dict) -> dict:
    """Checks the structure and returns a cleaned copy plus counts. Raises DeckError with where it failed."""
    if deck.get("format") not in (FORMAT, None):
        raise DeckError("deck_wrong_format", str(deck.get("format"))[:40])
    if int(deck.get("version") or 1) > VERSION:
        raise DeckError("deck_newer_version", str(deck.get("version")))
    c = deck.get("course") or {}
    if not isinstance(c, dict):
        raise DeckError("deck_bad_field", "course")
    out = {"course": {
        "id": _s(c.get("id"), "course.id", 120), "name": _s(c.get("name") or c.get("title"), "course.name", 120, True).strip(),
        "emoji": _s(c.get("emoji") or c.get("icon"), "course.emoji", 16).strip(), "color": _s(c.get("color"), "course.color", 16),
        "description": _s(c.get("description"), "course.description", 2000),
        "notes": _notes(c.get("notes"), "course"), "resources": _resources(c.get("resources"), "course"),
        "videos": _videos(c.get("videos"), "course"),
    }, "subtopics": []}
    n_cards = n_topics = 0
    for i, st in enumerate(_list(deck.get("subtopics"), "subtopics")):
        where = f"subtopics[{i}]"
        if not isinstance(st, dict):
            raise DeckError("deck_bad_field", where)
        sub = {"id": _s(st.get("id"), f"{where}.id", 120), "name": _s(st.get("name") or st.get("title"), f"{where}.name", 120, True).strip(),
               "emoji": _s(st.get("emoji") or st.get("icon"), f"{where}.emoji", 16).strip(), "color": _s(st.get("color"), f"{where}.color", 16),
               "description": _s(st.get("description"), f"{where}.description", 2000),
               "notes": _notes(st.get("notes"), where), "resources": _resources(st.get("resources"), where),
               "videos": _videos(st.get("videos"), where), "roadmap": [], "free": _free(st)}
        for j, tp in enumerate(_list(st.get("roadmap") or st.get("topics"), f"{where}.roadmap")):
            tw = f"{where}.roadmap[{j}]"
            if not isinstance(tp, dict):
                raise DeckError("deck_bad_field", tw)
            kind = (tp.get("kind") or "disease").strip().lower()
            unit = tp.get("unit") if tp.get("unit") is not None else tp.get("section")
            topic = {"id": _s(tp.get("id"), f"{tw}.id", 120), "title": _s(tp.get("title") or tp.get("name"), f"{tw}.title", 200, True).strip(),
                     "kind": kind if kind in KINDS else "disease", "description": _s(tp.get("description"), f"{tw}.description", 4000),
                     "skdi": parse_skdi(tp.get("skdi")),
                     "unit": None if unit is None else _s(unit, f"{tw}.unit", 120).strip(),  # None: the file doesn't say
                     "notes": _notes(tp.get("notes"), tw), "resources": _resources(tp.get("resources"), tw),
                     "videos": _videos(tp.get("videos"), tw), "cards": [], "free": _free(tp)}
            for k, cd in enumerate(_list(tp.get("cards"), f"{tw}.cards")):
                cw = f"{tw}.cards[{k}]"
                if not isinstance(cd, dict):
                    raise DeckError("deck_bad_field", cw)
                ctype = (cd.get("type") or "").strip().lower()
                front = _s(cd.get("front") or cd.get("text") or cd.get("q"), f"{cw}.front", MAX_TEXT, True)
                if not ctype:
                    ctype = "cloze" if CLOZE_NUM.search(front) else "basic"
                if ctype not in ("basic", "cloze"):
                    raise DeckError("deck_bad_field", f"{cw}.type")
                if ctype == "cloze" and not CLOZE_NUM.search(front):
                    raise DeckError("deck_cloze_missing", cw)
                tags = cd.get("tags") or []
                if isinstance(tags, str):
                    tags = tags.split()
                tags = [str(x).strip().replace(" ", "_") for x in tags if str(x).strip()][:30]
                fmt = (cd.get("format") or "md").strip().lower()
                card = {"id": _s(cd.get("id"), f"{cw}.id", 160), "type": ctype, "format": fmt if fmt in ("md", "html") else "md",
                        "front": front, "back": _s(cd.get("back") or cd.get("a"), f"{cw}.back"),
                        "extra": _s(cd.get("extra") or cd.get("note"), f"{cw}.extra"), "tags": " ".join(tags),
                        "category": normalize_category(cd.get("category"), "") or infer_category_from_tags(" ".join(tags), "other")}
                if ctype == "basic" and not card["back"].strip():
                    raise DeckError("deck_missing_field", f"{cw}.back")
                topic["cards"].append(card)
                n_cards += 1
            sub["roadmap"].append(topic)
            n_topics += 1
        out["subtopics"].append(sub)
    out["quiz"] = _quiz(deck.get("quiz"))
    if not out["subtopics"] and not out["quiz"]:
        raise DeckError("deck_empty", "subtopics")
    if n_cards > MAX_CARDS:
        raise DeckError("deck_too_large", f"{n_cards} cards")
    out["counts"] = {"subtopics": len(out["subtopics"]), "topics": n_topics, "cards": n_cards,
                     "questions": sum(len(s["questions"]) for s in out["quiz"])}
    return out


def _free(item) -> bool | None:
    """ "free": true opens the item to people previewing a code-only course. None: the file doesn't say (keep as is)."""
    v = item.get("free", item.get("free_preview"))
    return None if v is None else bool(v)


def _quiz(v) -> list:
    """quiz: [{id, name, emoji, skdi, description, questions: [{id, type: mcq|blank, stem, options, answer, answers,
    explanation, cards: [card ids], notes: [note titles]}]}]"""
    out = []
    for i, qs in enumerate(_list(v, "quiz")):
        w = f"quiz[{i}]"
        if not isinstance(qs, dict):
            raise DeckError("deck_bad_field", w)
        s = {"id": _s(qs.get("id"), f"{w}.id", 160), "name": _s(qs.get("name") or qs.get("title"), f"{w}.name", 120, True),
             "emoji": _s(qs.get("emoji") or qs.get("icon"), f"{w}.emoji", 16), "skdi": parse_skdi(qs.get("skdi")),
             "description": _s(qs.get("description"), f"{w}.description", 2000), "questions": [],
             # the course topic this quiz belongs to (its id or name), so it's suggested once that roadmap is done
             "topic": _s(qs.get("topic") or qs.get("subtopic") or qs.get("linked_topic"), f"{w}.topic", 160).strip(),
             # a question bank only for endless mode (not on the quiz map, no stars)
             "endless_only": bool(qs.get("endless_only") or qs.get("endless")
                                  or str(qs.get("mode") or "").strip().lower() == "endless"),
             "free": _free(qs)}
        for j, q in enumerate(_list(qs.get("questions"), f"{w}.questions")):
            qw = f"{w}.questions[{j}]"
            if not isinstance(q, dict):
                raise DeckError("deck_bad_field", qw)
            answers = q.get("answers")
            qtype = (q.get("type") or ("blank" if answers else "mcq")).strip().lower()
            if qtype not in ("mcq", "blank"):
                raise DeckError("deck_bad_field", f"{qw}.type")
            item = {"id": _s(q.get("id"), f"{qw}.id", 160), "type": qtype,
                    "format": (q.get("format") or "md") if (q.get("format") or "md") in ("md", "html") else "md",
                    "stem": _s(q.get("stem") or q.get("question") or q.get("vignette"), f"{qw}.stem", MAX_TEXT, True),
                    "explanation": _s(q.get("explanation") or q.get("pembahasan"), f"{qw}.explanation"),
                    "cards": [str(x) for x in (q.get("cards") or []) if str(x).strip()][:20],
                    "notes": [str(x) for x in (q.get("notes") or []) if str(x).strip()][:20]}
            if qtype == "mcq":
                opts = [o.get("text") if isinstance(o, dict) else o for o in _list(q.get("options"), f"{qw}.options")]
                opts = [_s(o, f"{qw}.options", 2000, True) for o in opts][:5]
                if len(opts) < 2:
                    raise DeckError("deck_missing_field", f"{qw}.options")
                ans = q.get("answer")
                ans = "ABCDE"[ans] if isinstance(ans, int) and 0 <= ans < len(opts) else str(ans or "").strip().upper()[:1]
                if ans not in "ABCDE"[:len(opts)] or not ans:
                    raise DeckError("deck_missing_field", f"{qw}.answer")
                item.update(options=opts, answer=ans)
            else:
                if isinstance(answers, str):
                    answers = [answers]
                answers = [str(a).strip() for a in (answers or []) if str(a).strip()]
                if not answers:
                    raise DeckError("deck_missing_field", f"{qw}.answers")
                item["answers"] = answers[:20]
            s["questions"].append(item)
        out.append(s)
    return out


def _linked_system(con, cid, ref):
    if not ref:
        return None
    row = con.execute("SELECT id FROM systems WHERE course_id=? AND (ext_id=? OR lower(name)=lower(?)) ORDER BY ext_id=? DESC LIMIT 1",
                      (cid, ref, ref, ref)).fetchone()
    return row[0] if row else None


def _card_refs(con, cid, refs):
    """Cards by their deck id ("si-01"), or by CoMed card number, within this course only."""
    out = []
    for ext in refs:
        row = con.execute("SELECT k.id FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems sy ON sy.id=t.system_id "
                          "WHERE sy.course_id=? AND k.ext_id=?", (cid, ext)).fetchone()
        if not row and str(ext).isdigit():
            row = con.execute("SELECT k.id FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems sy ON sy.id=t.system_id "
                              "WHERE sy.course_id=? AND k.id=?", (cid, int(ext))).fetchone()
        if row and row[0] not in out:
            out.append(row[0])
    return out


def _import_quiz(con, cid, quiz, m, stats):
    import json as _json
    stats.setdefault("quiz_topics", {"new": 0, "updated": 0})
    taken = {s["id"] for s in quiz if s["id"]}
    set_ids = []
    for s in quiz:
        linked = _linked_system(con, cid, s.get("topic"))
        row = None
        if s["id"]:
            row = con.execute("SELECT id FROM quiz_sets WHERE course_id=? AND ext_id=?", (cid, s["id"])).fetchone()
        if not row:
            row = _by_name(con.execute("SELECT id, ext_id FROM quiz_sets WHERE course_id=? AND lower(name)=lower(?) ORDER BY id", (cid, s["name"])), taken)
        if row:
            set_id = row["id"]
            con.execute("UPDATE quiz_sets SET name=?, icon=COALESCE(NULLIF(?, ''), icon), skdi=COALESCE(?, skdi), "
                        "description=CASE WHEN ?!='' THEN ? ELSE description END, ext_id=COALESCE(?, ext_id), "
                        "system_id=COALESCE(?, system_id), endless_only=? WHERE id=?",
                        (s["name"], s["emoji"], s["skdi"], s["description"], s["description"], s["id"] or None, linked,
                         1 if s["endless_only"] else 0, set_id))
            if s.get("free") is not None:
                con.execute("UPDATE quiz_sets SET free_preview=? WHERE id=?", (int(s["free"]), set_id))
            stats["quiz_topics"]["updated"] += 1
        else:
            set_id = con.execute("INSERT INTO quiz_sets(course_id, name, icon, skdi, description, position, ext_id, system_id, created_at, "
                                 "endless_only, free_preview) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                                 (cid, s["name"], s["emoji"], s["skdi"], s["description"],
                                  next_position(con, "quiz_sets", "course_id=?", (cid,)), s["id"] or _new_id(s["name"]), linked, now(),
                                  1 if s["endless_only"] else 0, int(bool(s.get("free"))))).lastrowid
            stats["quiz_topics"]["new"] += 1
        set_ids.append(set_id)
    _file_order(con, "quiz_sets", cid, set_ids)
    times = Counter(q["id"] for s in quiz for q in s["questions"] if q["id"])
    for s, set_id in zip(quiz, set_ids):
        for qpos, q in enumerate(s["questions"]):
            cards = _card_refs(con, cid, q["cards"])
            notes = [r[0] for title in q["notes"] for r in con.execute("SELECT id FROM notes WHERE course_id=? AND title=? AND private_to IS NULL", (cid, title))]
            opts = _json.dumps([{"key": "ABCDE"[i], "text": m.rewrite(o)} for i, o in enumerate(q.get("options", []))], ensure_ascii=False)
            answer = q["answer"] if q["type"] == "mcq" else _json.dumps(q["answers"], ensure_ascii=False)
            vals = (q["type"], q["format"], m.rewrite(q["stem"]), opts, answer, m.rewrite(q["explanation"]), _json.dumps(cards), _json.dumps(notes))
            qrow = None
            if q["id"]:
                qrow = con.execute("SELECT id FROM questions WHERE set_id=? AND ext_id=?", (set_id, q["id"])).fetchone()
                if not qrow and times[q["id"]] == 1:
                    # In another quiz topic of this course: it moved, and people's answers move with it. An id like "q1" can
                    # belong to a different question elsewhere, so either the file has that topic too, or the text is the same.
                    found = con.execute("SELECT q.id FROM questions q JOIN quiz_sets s ON s.id=q.set_id WHERE s.course_id=? AND q.ext_id=? "
                                        f"AND (q.stem=? OR q.set_id IN ({','.join('?' * len(set_ids))}))", (cid, q["id"], vals[2], *set_ids)).fetchall()
                    qrow = found[0] if len(found) == 1 else None
            if not qrow:
                qrow = con.execute("SELECT id FROM questions WHERE set_id=? AND stem=?", (set_id, vals[2])).fetchone()
            if qrow:
                con.execute("UPDATE questions SET set_id=?, type=?, format=?, stem=?, options=?, answer=?, explanation=?, card_ids=?, note_ids=?, "
                            "position=?, updated_at=? WHERE id=?", (set_id, *vals, qpos, now(), qrow["id"]))
                stats["questions"]["updated"] += 1
            else:
                con.execute("INSERT INTO questions(set_id, type, format, stem, options, answer, explanation, card_ids, note_ids, position, ext_id, created_at, updated_at) "
                            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", (set_id, *vals, qpos, q["id"] or _new_id("q"), now(), now()))
                stats["questions"]["new"] += 1


def _notes(v, where):
    out = []
    for i, n in enumerate(_list(v, f"{where}.notes")):
        if isinstance(n, str):
            n = {"body": n}
        kind = (n.get("kind") or "full").lower()
        out.append({"kind": kind if kind in NOTE_KINDS else "full", "title": _s(n.get("title"), f"{where}.notes[{i}].title", 200),
                    "body": _s(n.get("body") or n.get("text"), f"{where}.notes[{i}].body", 500_000, True)})
    return out


def _resources(v, where):
    out = []
    for i, r in enumerate(_list(v, f"{where}.resources")):
        kind = (r.get("kind") or "guideline").lower()
        kind = {"article": "journal", "paper": "journal", "book": "textbook"}.get(kind, kind)
        year = r.get("year")
        out.append({"kind": kind if kind in RESOURCE_KINDS else "other", "title": _s(r.get("title"), f"{where}.resources[{i}].title", 300, True),
                    "organization": _s(r.get("organization"), "organization", 200), "year": int(year) if str(year or "").isdigit() else None,
                    "url": _s(r.get("url"), f"{where}.resources[{i}].url", 2000), "description": _s(r.get("description"), "description", 2000)})
    return out


def _videos(v, where):
    out = []
    for i, x in enumerate(_list(v, f"{where}.videos")):
        out.append({"title": _s(x.get("title"), f"{where}.videos[{i}].title", 300, True),
                    "url": _s(x.get("url"), f"{where}.videos[{i}].url", 2000, True), "description": _s(x.get("description"), "description", 2000)})
    return out


# ------------------------------------------------------------------ importing
class _Media:
    """Stores media/ files from a bundle and remembers each file's name per course, so a later JSON-only
    import of the same course still finds "media/ecg.png"."""
    def __init__(self, files: dict, write: bool, con=None, course_id=None):
        self.files = files
        self.write = write
        self.con = con
        self.course_id = course_id
        self.stored = {}
        self.missing = set()
        self.count = 0

    def url(self, name: str) -> str | None:
        for cand in (name, unquote(name)):
            if cand in self.stored:
                return self.stored[cand]
            data = self.files.get(cand)
            if data is None:
                if self.con is not None and self.course_id:
                    row = self.con.execute("SELECT url FROM deck_media WHERE course_id=? AND name=?", (self.course_id, cand)).fetchone()
                    if row:
                        self.stored[cand] = row[0]
                        return row[0]
                continue
            ext = os.path.splitext(cand)[1].lower()
            if ext not in MEDIA_EXT:
                return None
            fname = hashlib.sha1(data).hexdigest()[:20] + ext
            if self.write:
                path = os.path.join(MEDIA_DIR, fname)
                if not os.path.exists(path):
                    with open(path, "wb") as f:
                        f.write(data)
            self.count += 1
            self.stored[cand] = f"/media/{fname}"
            if self.con is not None and self.course_id:
                self.con.execute("INSERT OR REPLACE INTO deck_media(course_id, name, url) VALUES (?,?,?)",
                                 (self.course_id, cand, self.stored[cand]))
            return self.stored[cand]
        self.missing.add(name)
        return None

    def rewrite(self, text: str) -> str:
        if not text or "media/" not in text:
            return text
        return MEDIA_REF.sub(lambda m: self.url(m.group(1)) or m.group(0), text)


def import_deck(con, user, deck: dict, media: dict | None = None, mode: str = "course", course_id: int | None = None,
                dry_run: bool = False) -> dict:
    """mode 'course': create the course, or update the one with the same course id that you can edit.
    mode 'into': put the deck's subtopics into an existing course (course_id) you can edit.
    mode 'quiz': only the quiz topics and questions, into an existing course whose quiz you can edit
    (the file can be a whole deck, {"quiz": [...]}, or just the list of quiz topics)."""
    from .perms import can_edit, get_course
    if mode == "quiz":
        if isinstance(deck, list):
            deck = {"quiz": deck}
        if not isinstance(deck, dict) or not deck.get("quiz"):
            raise DeckError("deck_no_quiz", "quiz")
        deck = {"version": deck.get("version"), "course": {"name": "quiz"}, "quiz": deck["quiz"]}
    d = validate(deck)
    stats = {k: {"new": 0, "updated": 0} for k in ("subtopics", "topics", "cards")}
    warnings = []
    con.execute("SAVEPOINT deck_import")
    try:
        c = d["course"]
        course = None
        if mode in ("into", "quiz"):
            course = get_course(con, course_id) if course_id else None
            if not course or not can_edit(con, user, course, "quiz" if mode == "quiz" else "cards"):
                raise DeckError("course_not_editable")
        elif c["id"]:
            for row in con.execute("SELECT * FROM courses WHERE ext_id=? ORDER BY (owner_id=?) DESC, id", (c["id"], user["id"])):
                if can_edit(con, user, row):
                    course = row
                    break
        course_new = course is None
        if course_new:
            cid = con.execute(
                "INSERT INTO courses(title, description, icon, color, owner_id, visibility, position, ext_id, created_at, updated_at) "
                "VALUES (?,?,?,?,?, 'private', ?, ?, ?, ?)",
                (c["name"], c["description"], c["emoji"] or guess_emoji(c["name"], "📘"), c["color"] or "#0E6B66", user["id"],
                 next_position(con, "courses", "1=1", ()), c["id"] or _new_id(c["name"]), now(), now())).lastrowid
            con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) VALUES (?,?,?,1)",
                        (user["id"], cid, now()))
        else:
            cid = course["id"]
            if mode == "course":
                con.execute("UPDATE courses SET title=?, icon=COALESCE(NULLIF(?, ''), icon), color=COALESCE(NULLIF(?, ''), color), "
                            "description=CASE WHEN ?!='' THEN ? ELSE description END, updated_at=? WHERE id=?",
                            (c["name"], c["emoji"], c["color"], c["description"], c["description"], now(), cid))
        course_icon = (con.execute("SELECT icon FROM courses WHERE id=?", (cid,)).fetchone() or [None])[0]
        m = _Media(media or {}, write=not dry_run, con=con, course_id=cid)
        if mode == "course":
            _materials(con, None, None, c, m, course_id=cid)
        subtopics = d["subtopics"] if mode != "quiz" else []
        roadmaps = [tp for st in subtopics for tp in st["roadmap"]]
        taken = {x["id"] for x in subtopics if x["id"]}, {x["id"] for x in roadmaps if x["id"]}
        listed = {(kind, x["id"]): {r["url"] for r in x["resources"]}
                  for kind, items in (("system", subtopics), ("topic", roadmaps)) for x in items if x["id"]}
        sids = []
        for st in subtopics:
            sid = _upsert_subtopic(con, cid, st, taken[0], course_icon, stats)
            sids.append(sid)
            _materials(con, sid, None, st, m, course_id=cid, listed=listed)
            for tpos, tp in enumerate(st["roadmap"]):
                tid = _upsert_topic(con, cid, sid, tp, tpos, taken[1], stats)
                _materials(con, sid, tid, tp, m, course_id=cid, listed=listed)
                for kpos, card in enumerate(tp["cards"]):
                    _upsert_card(con, cid, tid, card, kpos, m, stats)
        _file_order(con, "systems", cid, sids)
        stats.setdefault("questions", {"new": 0, "updated": 0})
        if d.get("quiz"):
            _import_quiz(con, cid, d["quiz"], m, stats)
        if m.missing:
            warnings.append({"code": "deck_media_missing", "detail": ", ".join(sorted(m.missing)[:10])})
        result = {"course_id": None if dry_run and course_new else cid, "course_new": course_new,
                  "course": {"name": c["name"], "emoji": c["emoji"] or course_icon}, "stats": stats,
                  "counts": d["counts"], "media": m.count, "warnings": warnings, "dry_run": dry_run}
        if dry_run:
            con.execute("ROLLBACK TO deck_import")
        else:
            from .common import rebuild_search_index
            rebuild_search_index(con)
        con.execute("RELEASE deck_import")
        return result
    except Exception:
        con.execute("ROLLBACK TO deck_import")
        con.execute("RELEASE deck_import")
        raise


def _new_id(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:40] or "item"
    return f"{slug}-{secrets.token_hex(3)}"


def _by_name(rows, taken):
    """The item to update when the file's id isn't in the course yet: the first one with the same name,
    but never one that the file lists under another id."""
    return next((r for r in rows if r["ext_id"] not in taken), None)


def _file_order(con, table, cid, ids):
    """Topics (or quiz topics) follow the file's order. Ones that aren't in the file stay right after
    the topic they followed."""
    ids = list(dict.fromkeys(ids))
    after, last = {None: []}, None
    for (rid,) in con.execute(f"SELECT id FROM {table} WHERE course_id=? ORDER BY position, id", (cid,)).fetchall():
        if rid in ids:
            last = rid
        else:
            after.setdefault(last, []).append(rid)
    for pos, rid in enumerate(after[None] + [x for i in ids for x in (i, *after.get(i, []))]):
        con.execute(f"UPDATE {table} SET position=? WHERE id=?", (pos, rid))


def _upsert_subtopic(con, cid, st, taken, course_icon, stats) -> int:
    row = None
    if st["id"]:
        row = con.execute("SELECT * FROM systems WHERE course_id=? AND ext_id=?", (cid, st["id"])).fetchone()
    if not row:
        row = _by_name(con.execute("SELECT * FROM systems WHERE course_id=? AND lower(name)=lower(?) ORDER BY id", (cid, st["name"])), taken)
    icon = st["emoji"] or None
    if row:
        con.execute("UPDATE systems SET name=?, icon=COALESCE(?, icon), color=COALESCE(NULLIF(?, ''), color), "
                    "description=CASE WHEN ?!='' THEN ? ELSE description END, ext_id=COALESCE(?, ext_id) WHERE id=?",
                    (st["name"], icon, st["color"], st["description"], st["description"], st["id"] or None, row["id"]))
        if st.get("free") is not None:
            con.execute("UPDATE systems SET free_preview=? WHERE id=?", (int(st["free"]), row["id"]))
        stats["subtopics"]["updated"] += 1
        return row["id"]
    stats["subtopics"]["new"] += 1
    return con.execute(
        "INSERT INTO systems(course_id, name, icon, color, position, description, ext_id, created_at, free_preview) VALUES (?,?,?,?,?,?,?,?,?)",
        (cid, st["name"], icon or guess_emoji(st["name"], "📘", avoid=course_icon), st["color"] or "#46617A",
         next_position(con, "systems", "course_id=?", (cid,)), st["description"], st["id"] or _new_id(st["name"]), now(),
         int(bool(st.get("free"))))).lastrowid


def _upsert_topic(con, cid, sid, tp, pos, taken, stats) -> int:
    row = None
    if tp["id"]:
        row = con.execute("SELECT t.* FROM topics t JOIN systems s ON s.id=t.system_id WHERE s.course_id=? AND t.ext_id=?",
                          (cid, tp["id"])).fetchone()
    if not row:
        row = _by_name(con.execute("SELECT * FROM topics WHERE system_id=? AND lower(name)=lower(?) ORDER BY id", (sid, tp["title"])), taken)
    skdi = tp.get("skdi") or _skdi_of_cards(tp)
    if row:
        moved = row["system_id"] != sid
        # Without "unit" in the file the label stays, unless it belonged to the topic this subtopic just left.
        unit = tp["unit"] if tp["unit"] is not None else "" if moved else row["unit"] or ""
        con.execute("UPDATE topics SET system_id=?, name=?, unit=?, kind=?, position=?, description=CASE WHEN ?!='' THEN ? ELSE description END, "
                    "ext_id=COALESCE(?, ext_id), skdi=COALESCE(?, skdi) WHERE id=?",
                    (sid, tp["title"], unit, tp["kind"], pos, tp["description"], tp["description"], tp["id"] or None, skdi, row["id"]))
        if tp.get("free") is not None:
            con.execute("UPDATE topics SET free_preview=? WHERE id=?", (int(tp["free"]), row["id"]))
        if moved:  # its notes, guidelines and videos go along
            for table in ("notes", "resources", "videos"):
                con.execute(f"UPDATE {table} SET system_id=? WHERE topic_id=?", (sid, row["id"]))
        stats["topics"]["updated"] += 1
        return row["id"]
    stats["topics"]["new"] += 1
    return con.execute("INSERT INTO topics(system_id, name, unit, kind, position, description, ext_id, created_at, skdi, free_preview) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (sid, tp["title"], tp["unit"] or "", tp["kind"], pos, tp["description"], tp["id"] or _new_id(tp["title"]), now(), skdi,
                        int(bool(tp.get("free"))))).lastrowid


def _skdi_of_cards(tp) -> str | None:
    """No "skdi" on the topic: take the highest level named in its cards' tags (e.g. SKDI::4A)."""
    best = None
    for c in tp.get("cards") or []:
        lv = skdi_from_tags(c.get("tags") or "")
        if lv and (best is None or skdi_rank(lv) < skdi_rank(best)):
            best = lv
    return best


def _upsert_card(con, cid, tid, card, pos, m, stats):
    front, back, extra = m.rewrite(card["front"]), m.rewrite(card["back"]), m.rewrite(card["extra"])
    in_course = "SELECT k.* FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id WHERE s.course_id=? "
    if card["type"] == "basic":
        row = con.execute(in_course + "AND k.ext_id=?", (cid, card["id"])).fetchone() if card["id"] else None
        if not row:
            row = con.execute("SELECT * FROM cards WHERE topic_id=? AND front=? AND type IN ('basic','anki')", (tid, front)).fetchone()
        if row:
            con.execute("UPDATE cards SET topic_id=?, type='basic', format=?, front=?, back=?, extra=?, category=?, tags=?, position=?, "
                        "ext_id=COALESCE(?, ext_id), updated_at=? WHERE id=?",
                        (tid, card["format"], front, back, extra, card["category"], card["tags"], pos, card["id"] or None, now(), row["id"]))
            stats["cards"]["updated"] += 1
        else:
            con.execute("INSERT INTO cards(topic_id, type, format, front, back, extra, category, tags, position, source, ext_id, created_at, updated_at) "
                        "VALUES (?, 'basic', ?,?,?,?,?,?,?, 'json', ?, ?, ?)",
                        (tid, card["format"], front, back, extra, card["category"], card["tags"], pos, card["id"] or _new_id("card"), now(), now()))
            stats["cards"]["new"] += 1
        return
    # cloze: one card per {{cN::}}, sharing a group
    nums = sorted({int(n) for n in CLOZE_NUM.findall(front)})
    existing = {}
    if card["id"]:
        existing = {r["cloze_ord"]: r for r in con.execute(in_course + "AND k.ext_id=? AND k.type='cloze'", (cid, card["id"]))}
    if not existing:
        existing = {r["cloze_ord"]: r for r in con.execute("SELECT * FROM cards WHERE topic_id=? AND type='cloze' AND front=?", (tid, front))}
    group = next((r["group_id"] for r in existing.values() if r["group_id"]), None) or uuid.uuid4().hex
    ext = card["id"] or next((r["ext_id"] for r in existing.values() if r["ext_id"]), None) or _new_id("cloze")
    for n in nums:
        if n in existing:
            con.execute("UPDATE cards SET topic_id=?, format=?, front=?, extra=?, category=?, tags=?, position=?, group_id=?, ext_id=?, updated_at=? "
                        "WHERE id=?", (tid, card["format"], front, extra, card["category"], card["tags"], pos, group, ext, now(), existing[n]["id"]))
            stats["cards"]["updated"] += 1
        else:
            con.execute("INSERT INTO cards(topic_id, type, format, front, back, extra, cloze_ord, group_id, category, tags, position, source, ext_id, "
                        "created_at, updated_at) VALUES (?, 'cloze', ?, ?, '', ?, ?, ?, ?, ?, ?, 'json', ?, ?, ?)",
                        (tid, card["format"], front, extra, n, group, card["category"], card["tags"], pos, ext, now(), now()))
            stats["cards"]["new"] += 1
    for n, r in existing.items():
        if n not in nums:
            con.execute("DELETE FROM cards WHERE id=?", (r["id"],))


def _materials(con, sid, tid, item, m, course_id=None, listed=None):
    scope = "topic_id=?" if tid else "system_id=? AND topic_id IS NULL" if sid else "course_id=? AND system_id IS NULL"
    key = tid if tid else sid if sid else course_id
    for n in item["notes"]:
        body = m.rewrite(n["body"])
        row = con.execute(f"SELECT id FROM notes WHERE {scope} AND kind=? AND private_to IS NULL", (key, n["kind"])).fetchone()
        if row:
            con.execute("UPDATE notes SET title=?, body=?, updated_at=? WHERE id=?", (n["title"], body, now(), row["id"]))
        else:
            con.execute("INSERT INTO notes(course_id, system_id, topic_id, kind, title, body, updated_at) VALUES (?,?,?,?,?,?,?)",
                        (course_id, sid, tid, n["kind"], n["title"], body, now()))
    for r in item["resources"]:
        row = con.execute(f"SELECT id FROM resources WHERE {scope} AND private_to IS NULL AND (url=? AND ?!='' OR title=?)",
                          (key, r["url"], r["url"], r["title"])).fetchone()
        vals = (r["kind"], r["title"], r["organization"], r["year"], r["url"], r["description"])
        if not row and listed and r["url"]:
            # On another topic or subtopic of the file, which no longer lists it there: it moved here.
            row = next((x for x in con.execute(
                "SELECT r.id, r.topic_id, s.ext_id AS system_ext, t.ext_id AS topic_ext FROM resources r JOIN systems s ON s.id=r.system_id "
                "LEFT JOIN topics t ON t.id=r.topic_id WHERE s.course_id=? AND r.url=? AND r.private_to IS NULL "
                "ORDER BY (r.topic_id IS NULL)=? DESC, r.id", (course_id, r["url"], tid is None)).fetchall()
                if r["url"] not in listed.get(("topic", x["topic_ext"]) if x["topic_id"] else ("system", x["system_ext"]), {r["url"]})), None)
            if row:
                con.execute("UPDATE resources SET system_id=?, topic_id=?, position=? WHERE id=?",
                            (sid, tid, next_position(con, "resources", scope, (key,)), row["id"]))
        if row:
            con.execute("UPDATE resources SET kind=?, title=?, organization=?, year=?, url=?, description=? WHERE id=?", (*vals, row["id"]))
        else:
            con.execute("INSERT INTO resources(course_id, system_id, topic_id, kind, title, organization, year, url, description, position, created_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?)", (course_id, sid, tid, *vals, next_position(con, "resources", scope, (key,)), now()))
    for v in item["videos"]:
        from .routers.content import parse_youtube
        vid, lst, start = parse_youtube(v["url"])
        row = con.execute(f"SELECT id FROM videos WHERE {scope} AND url=? AND private_to IS NULL", (key, v["url"])).fetchone()
        if row:
            con.execute("UPDATE videos SET title=?, description=? WHERE id=?", (v["title"], v["description"], row["id"]))
        else:
            con.execute("INSERT INTO videos(course_id, system_id, topic_id, title, url, video_id, list_id, start_seconds, description, position, created_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?)", (course_id, sid, tid, v["title"], v["url"], vid, lst, start or 0, v["description"],
                                                       next_position(con, "videos", scope, (key,)), now()))


# ------------------------------------------------------------------ exporting
def _ensure_ext(con, table, row, name):
    if row["ext_id"]:
        return row["ext_id"]
    ext = _new_id(name)
    con.execute(f"UPDATE {table} SET ext_id=? WHERE id=?", (ext, row["id"]))
    return ext


def export_course(con, course_id: int) -> tuple[dict, set]:
    """Returns (deck, media file names referenced). Gives items stable ids the first time."""
    c = con.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
    media = set()

    def track(text):
        for name in ABS_MEDIA.findall(text or ""):
            media.add(name)
        return text or ""

    def mats(sid, tid):
        scope, key = ("topic_id=?", tid) if tid else ("system_id=? AND topic_id IS NULL", sid) if sid else \
            ("course_id=? AND system_id IS NULL", course_id)
        notes = [{"kind": n["kind"], "title": n["title"] or "", "body": track(n["body"])}
                 for n in con.execute(f"SELECT * FROM notes WHERE {scope} AND private_to IS NULL ORDER BY id", (key,))]
        res = [{k: r[k] for k in ("kind", "title", "organization", "year", "url", "description") if r[k] not in (None, "")}
               for r in con.execute(f"SELECT * FROM resources WHERE {scope} AND private_to IS NULL ORDER BY position, id", (key,))]
        vids = [{k: v[k] for k in ("title", "url", "description") if v[k]} for v in con.execute(f"SELECT * FROM videos WHERE {scope} AND private_to IS NULL ORDER BY position, id", (key,))]
        out = {}
        if notes:
            out["notes"] = notes
        if res:
            out["resources"] = res
        if vids:
            out["videos"] = vids
        return out

    deck = {"format": FORMAT, "version": VERSION, "exported_at": now(),
            "course": {"id": _ensure_ext(con, "courses", c, c["title"]), "name": c["title"], "emoji": c["icon"] or "",
                       "color": c["color"] or "", "description": c["description"] or ""}, "subtopics": []}
    deck["course"].update(mats(None, None))
    for s in con.execute("SELECT * FROM systems WHERE course_id=? ORDER BY position, id", (course_id,)).fetchall():
        sub = {"id": _ensure_ext(con, "systems", s, s["name"]), "name": s["name"], "emoji": s["icon"] or "", "color": s["color"] or ""}
        if s["description"]:
            sub["description"] = s["description"]
        if s["free_preview"]:
            sub["free"] = True
        sub.update(mats(s["id"], None))
        sub["roadmap"] = []
        for t in con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (s["id"],)).fetchall():
            tp = {"id": _ensure_ext(con, "topics", t, t["name"]), "title": t["name"], "kind": t["kind"] or "disease"}
            if t["skdi"]:
                tp["skdi"] = t["skdi"]
            if t["unit"]:
                tp["unit"] = t["unit"]
            if t["description"]:
                tp["description"] = t["description"]
            if t["free_preview"]:
                tp["free"] = True
            tp.update(mats(s["id"], t["id"]))
            tp["cards"] = []
            seen_groups = set()
            for k in con.execute("SELECT * FROM cards WHERE topic_id=? ORDER BY position, id", (t["id"],)).fetchall():
                if k["type"] == "cloze":
                    if k["group_id"] in seen_groups:
                        continue
                    seen_groups.add(k["group_id"])
                    ext = k["ext_id"] or _new_id("cloze")
                    con.execute("UPDATE cards SET ext_id=? WHERE group_id=? AND ext_id IS NULL", (ext, k["group_id"]))
                    card = {"id": ext, "type": "cloze", "format": k["format"] or "md", "front": track(k["front"])}
                else:
                    ext = k["ext_id"] or (f"anki-{k['anki_guid']}-{k['anki_ord'] or 0}" if k["anki_guid"] else _new_id("card"))
                    if not k["ext_id"]:
                        con.execute("UPDATE cards SET ext_id=? WHERE id=?", (ext, k["id"]))
                    card = {"id": ext, "type": "basic", "format": "html" if k["type"] == "anki" else (k["format"] or "md"),
                            "front": track(k["front"]), "back": track(k["back"])}
                if k["extra"]:
                    card["extra"] = track(k["extra"])
                card["category"] = k["category"] or "other"
                if k["tags"]:
                    card["tags"] = k["tags"].split()
                tp["cards"].append(card)
            sub["roadmap"].append(tp)
        deck["subtopics"].append(sub)
    import json as _json
    quiz = []
    for s in con.execute("SELECT * FROM quiz_sets WHERE course_id=? ORDER BY position, id", (course_id,)).fetchall():
        sx = {"id": _ensure_ext(con, "quiz_sets", s, s["name"]), "name": s["name"], "emoji": s["icon"] or ""}
        if s["skdi"]:
            sx["skdi"] = s["skdi"]
        if s["description"]:
            sx["description"] = s["description"]
        if s["endless_only"]:
            sx["endless_only"] = True
        if s["free_preview"]:
            sx["free"] = True
        if s["system_id"]:
            sys_row = con.execute("SELECT * FROM systems WHERE id=?", (s["system_id"],)).fetchone()
            if sys_row:
                sx["topic"] = _ensure_ext(con, "systems", sys_row, sys_row["name"])
        sx["questions"] = []
        for q in con.execute("SELECT * FROM questions WHERE set_id=? ORDER BY position, id", (s["id"],)).fetchall():
            qx = {"id": _ensure_ext(con, "questions", q, "q"), "type": q["type"], "format": q["format"], "stem": track(q["stem"])}
            if q["type"] == "mcq":
                qx["options"] = [track(o["text"]) for o in _json.loads(q["options"] or "[]")]
                qx["answer"] = q["answer"]
            else:
                qx["answers"] = _json.loads(q["answer"] or "[]")
            if q["explanation"]:
                qx["explanation"] = track(q["explanation"])
            cards = [r[0] for cid_ in _json.loads(q["card_ids"] or "[]") for r in con.execute("SELECT ext_id FROM cards WHERE id=? AND ext_id IS NOT NULL", (cid_,))]
            notes = [r[0] for nid in _json.loads(q["note_ids"] or "[]") for r in con.execute("SELECT title FROM notes WHERE id=?", (nid,))]
            if cards:
                qx["cards"] = cards
            if notes:
                qx["notes"] = notes
            sx["questions"].append(qx)
        quiz.append(sx)
    if quiz:
        deck["quiz"] = quiz
    return deck, media


def bundle_zip(deck: dict, media: set) -> bytes:
    """A .comed file: deck.json with media/ references, plus the media files themselves."""
    text = json.dumps(deck, ensure_ascii=False, indent=2)
    text = ABS_MEDIA.sub(lambda m_: f"media/{m_.group(1)}", text)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("deck.json", text)
        for name in sorted(media):
            path = os.path.join(MEDIA_DIR, name)
            if os.path.isfile(path):
                zf.write(path, f"media/{name}")
    return buf.getvalue()
