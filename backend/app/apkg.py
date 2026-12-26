"""Anki .apkg / .colpkg importer.

Supports:
  * legacy packages (collection.anki2 / collection.anki21, JSON media map)
  * current packages (collection.anki21b, zstd-compressed, protobuf media map, zstd media files)
  * schema 11 (models/decks JSON in `col`) and schema 18 (notetypes/fields/templates/decks tables)
Card templates are rendered to static HTML (fields, conditionals, cloze, FrontSide, hint, media).
"""
import hashlib
import html as htmllib
import io
import json
import os
import re
import shutil
import sqlite3
import tempfile
import uuid
import zipfile
from urllib.parse import unquote

import zstandard

from .common import index_card, index_item, infer_category_from_tags, next_position, skdi_from_tags, skdi_rank
from .emoji_guess import guess_emoji
from .db import MEDIA_DIR, TMP_DIR, now

ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"


# ------------------------------------------------------------------ tiny protobuf reader
def _varint(buf, i):
    shift = result = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if not b & 0x80:
            return result, i
        shift += 7


def pb_fields(buf: bytes):
    """Yield (field_number, wire_type, value) for a protobuf message."""
    i, n = 0, len(buf)
    while i < n:
        key, i = _varint(buf, i)
        field, wt = key >> 3, key & 7
        if wt == 0:
            val, i = _varint(buf, i)
        elif wt == 1:
            val, i = buf[i:i + 8], i + 8
        elif wt == 2:
            ln, i = _varint(buf, i)
            val, i = buf[i:i + ln], i + ln
        elif wt == 5:
            val, i = buf[i:i + 4], i + 4
        else:
            raise ValueError("unsupported wire type")
        yield field, wt, val


MAX_MEDIA_FILE = 200 * 1024 * 1024        # one picture/sound after decompressing
MAX_COLLECTION = 3 * 1024 * 1024 * 1024   # the card database after decompressing


def _zstd_bytes(data: bytes) -> bytes:
    if not data.startswith(ZSTD_MAGIC):
        return data
    out = zstandard.ZstdDecompressor().stream_reader(io.BytesIO(data)).read(MAX_MEDIA_FILE + 1)
    if len(out) > MAX_MEDIA_FILE:  # a "zip bomb": tiny file that unpacks to gigabytes
        raise ValueError("deck_too_large")
    return out


def _copy_capped(src, dst, limit=MAX_COLLECTION):
    total = 0
    while chunk := src.read(1024 * 1024):
        total += len(chunk)
        if total > limit:
            raise ValueError("deck_too_large")
        dst.write(chunk)


# ------------------------------------------------------------------ template rendering
CLOZE_INNER = re.compile(r"{{c(\d+)::((?:(?!{{c\d+::)(?!}}).)*?)(?:::((?:(?!{{c\d+::)(?!}}).)*?))?}}", re.S)
SOUND_RE = re.compile(r"\[sound:([^\]]+)\]")
SRC_RE = re.compile(r"""(<(?:img|audio|video|source)\b[^>]*?\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>"']+))""", re.I)
TAG_RE = re.compile(r"<[^>]+>")
MEDIA_TAG_RE = re.compile(r"<(?:img|audio|video)\b", re.I)


def _is_empty(value: str) -> bool:
    # Like Anki: a field holding only an image/sound still counts as filled.
    if MEDIA_TAG_RE.search(value or "") or SOUND_RE.search(value or ""):
        return False
    return not TAG_RE.sub("", value or "").replace("&nbsp;", "").strip()


def render_cloze(text: str, n: int, answer: bool) -> str:
    prev = None
    while prev != text:
        prev = text

        def rep(m):
            num, content, hint = int(m.group(1)), m.group(2), m.group(3)
            if num != n:
                return content
            if answer:
                return f'<span class="cloze">{content}</span>'
            return f'<span class="cloze">[{hint or "..."}]</span>'

        text = CLOZE_INNER.sub(rep, text)
    return text


def _parse_template(tmpl: str):
    """Parse mustache-ish template into nested nodes."""
    tokens = re.split(r"({{[^{}]*}})", tmpl)
    root = []
    stack = [("root", None, root)]
    for tok in tokens:
        if tok.startswith("{{") and tok.endswith("}}"):
            inner = tok[2:-2].strip()
            if inner[:1] in ("#", "^"):
                node = ("section", inner[0], inner[1:].strip(), [])
                stack[-1][2].append(node)
                stack.append(("sec", inner[1:].strip(), node[3]))
            elif inner[:1] == "/":
                if len(stack) > 1:
                    stack.pop()
            else:
                stack[-1][2].append(("var", inner))
        elif tok:
            stack[-1][2].append(("text", tok))
    return root


def _render_nodes(nodes, ctx) -> str:
    out = []
    for node in nodes:
        if node[0] == "text":
            out.append(node[1])
        elif node[0] == "var":
            out.append(_render_var(node[1], ctx))
        else:
            _, sym, name, children = node
            key = name.split(":")[-1].strip()
            if key.startswith("c") and key[1:].isdigit() and ctx["is_cloze"]:
                present = int(key[1:]) == ctx["ord"] + 1
            else:
                present = not _is_empty(ctx["fields"].get(key, ""))
            if (sym == "#" and present) or (sym == "^" and not present):
                out.append(_render_nodes(children, ctx))
    return "".join(out)


def _render_var(name: str, ctx) -> str:
    if name == "FrontSide":
        return ctx.get("frontside", "")
    parts = [p.strip() for p in name.split(":")]
    field, filters = parts[-1], [p for p in parts[:-1]]
    if any(f == "type" for f in filters):
        return ""
    if any(f.startswith("tts") for f in filters):
        return ""
    specials = {"Tags": ctx.get("tags", ""), "Deck": ctx.get("deck", ""), "Subdeck": ctx.get("deck", "").split("::")[-1],
                "Type": ctx.get("notetype", ""), "Card": ctx.get("template", ""), "CardFlag": ""}
    if field in specials and field not in ctx["fields"]:
        value = htmllib.escape(specials[field])
    else:
        value = ctx["fields"].get(field, "")
    if "cloze" in filters:
        value = render_cloze(value, ctx["ord"] + 1, ctx["answer"])
    if "text" in filters:
        value = htmllib.escape(htmllib.unescape(TAG_RE.sub("", value)))
    if "hint" in filters and not _is_empty(value):
        value = f"<details class=\"hint\"><summary>Hint</summary>{value}</details>"
    return value


def render_card(qfmt, afmt, fields, ord_, is_cloze, meta):
    ctx = {"fields": fields, "ord": ord_, "is_cloze": is_cloze, "answer": False, **meta}
    q = _render_nodes(_parse_template(qfmt), ctx)
    ctx = {**ctx, "answer": True, "frontside": q}
    a = _render_nodes(_parse_template(afmt), ctx)
    return q, a


def _clean_html(s: str) -> str:
    s = re.sub(r"(?is)<script\b.*?</script>", "", s)
    s = re.sub(r"(?is)<style\b.*?</style>", "", s)
    return s.strip()


# ------------------------------------------------------------------ package reading
class AnkiPackage:
    def __init__(self, path: str):
        self.zf = zipfile.ZipFile(path)
        self.names = set(self.zf.namelist())
        self.tmpdir = tempfile.mkdtemp(dir=TMP_DIR)
        self.latest = False
        self.media_map: dict[str, str] = {}  # anki filename -> zip member name
        self._stored: dict[str, str] = {}  # anki filename -> served url
        self.media_written = 0
        self.col_path = self._extract_collection()
        self._read_media_map()

    def close(self):
        try:
            self.zf.close()
        finally:
            shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _extract_collection(self) -> str:
        out = os.path.join(self.tmpdir, "collection.sqlite")
        if "meta" in self.names:
            for field, _, val in pb_fields(self.zf.read("meta")):
                if field == 1 and val == 3:
                    self.latest = True
        if "collection.anki21b" in self.names:
            self.latest = True
            with self.zf.open("collection.anki21b") as src, open(out, "wb") as dst, \
                    zstandard.ZstdDecompressor().stream_reader(src) as unz:
                _copy_capped(unz, dst)
        elif "collection.anki21" in self.names:
            with self.zf.open("collection.anki21") as src, open(out, "wb") as dst:
                _copy_capped(src, dst)
        elif "collection.anki2" in self.names:
            with self.zf.open("collection.anki2") as src, open(out, "wb") as dst:
                _copy_capped(src, dst)
        else:
            raise ValueError("not_an_anki_package")
        return out

    def _read_media_map(self):
        if "media" not in self.names:
            return
        raw = self.zf.read("media")
        if self.latest or raw.startswith(ZSTD_MAGIC):
            data = _zstd_bytes(raw)
            idx = 0
            for field, _, entry in pb_fields(data):
                if field != 1:
                    continue
                name, legacy = None, None
                for f2, _, v2 in pb_fields(entry):
                    if f2 == 1:
                        name = v2.decode("utf-8", "replace")
                    elif f2 == 255:
                        legacy = v2
                if name:
                    self.media_map[name] = str(legacy if legacy is not None else idx)
                idx += 1
        else:
            try:
                m = json.loads(raw.decode("utf-8") or "{}")
                self.media_map = {v: k for k, v in m.items()}
            except ValueError:
                self.media_map = {}

    def media_url(self, name: str) -> str | None:
        name = htmllib.unescape(name)
        for candidate in (name, unquote(name)):
            if candidate in self._stored:
                return self._stored[candidate]
            member = self.media_map.get(candidate)
            if member is None or member not in self.names:
                continue
            data = _zstd_bytes(self.zf.read(member))
            ext = os.path.splitext(candidate)[1].lower()[:8] or ".bin"
            if not re.fullmatch(r"\.[a-z0-9]+", ext):
                ext = ".bin"
            fname = hashlib.sha1(data).hexdigest()[:20] + ext
            fpath = os.path.join(MEDIA_DIR, fname)
            if not os.path.exists(fpath):
                with open(fpath, "wb") as f:
                    f.write(data)
                self.media_written += 1
            url = f"/media/{fname}"
            self._stored[candidate] = url
            return url
        return None

    def rewrite_media(self, html_s: str) -> str:
        def src_rep(m):
            url = self.media_url(m.group(2) or m.group(3) or m.group(4) or "")
            return f'{m.group(1)}"{url}"' if url else m.group(0)

        html_s = SRC_RE.sub(src_rep, html_s)

        def sound_rep(m):
            url = self.media_url(m.group(1))
            return f'<audio controls preload="none" src="{url}"></audio>' if url else ""

        return SOUND_RE.sub(sound_rep, html_s)


def read_collection(col_path: str):
    """Return (notetypes, decks, cards) from an Anki collection SQLite file."""
    con = sqlite3.connect(col_path)
    con.row_factory = sqlite3.Row
    # Anki's schema uses a custom "unicase" collation on name columns/indexes.
    con.create_collation("unicase", lambda a, b: (a.casefold() > b.casefold()) - (a.casefold() < b.casefold()))
    try:
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        notetypes, decks = {}, {}
        if "notetypes" in tables:
            for r in con.execute("SELECT id, name, config FROM notetypes"):
                kind = 0
                for f, _, v in pb_fields(r["config"] or b""):
                    if f == 1:
                        kind = v
                notetypes[r["id"]] = {"name": r["name"], "cloze": kind == 1, "fields": [], "tmpls": []}
            for r in con.execute("SELECT ntid, ord, name FROM fields ORDER BY ntid, ord"):
                if r["ntid"] in notetypes:
                    notetypes[r["ntid"]]["fields"].append(r["name"])
            for r in con.execute("SELECT ntid, ord, name, config FROM templates ORDER BY ntid, ord"):
                q = a = ""
                for f, _, v in pb_fields(r["config"] or b""):
                    if f == 1:
                        q = v.decode("utf-8", "replace")
                    elif f == 2:
                        a = v.decode("utf-8", "replace")
                if r["ntid"] in notetypes:
                    notetypes[r["ntid"]]["tmpls"].append({"ord": r["ord"], "name": r["name"], "q": q, "a": a})
            for r in con.execute("SELECT id, name FROM decks"):
                decks[r["id"]] = r["name"].replace("\x1f", "::")
        else:
            row = con.execute("SELECT models, decks FROM col").fetchone()
            for mid, m in json.loads(row["models"] or "{}").items():
                notetypes[int(mid)] = {
                    "name": m.get("name", ""),
                    "cloze": m.get("type") == 1,
                    "fields": [f["name"] for f in sorted(m.get("flds", []), key=lambda f: f.get("ord", 0))],
                    "tmpls": [{"ord": t.get("ord", i), "name": t.get("name", ""), "q": t.get("qfmt", ""), "a": t.get("afmt", "")}
                              for i, t in enumerate(m.get("tmpls", []))],
                }
            for did, d in json.loads(row["decks"] or "{}").items():
                decks[int(did)] = d.get("name", "")
        cards = con.execute(
            "SELECT c.id, c.nid, c.did, c.odid, c.ord, c.queue, n.mid, n.flds, n.tags, n.guid "
            "FROM cards c JOIN notes n ON n.id = c.nid ORDER BY c.did, n.id, c.ord"
        ).fetchall()
        return notetypes, decks, [dict(c) for c in cards]
    finally:
        con.close()


# ------------------------------------------------------------------ import into CoMed
def _find_or_create_system(con, course_id: int, name: str) -> int:
    row = con.execute("SELECT id FROM systems WHERE course_id=? AND (lower(name)=lower(?) OR lower(name_en)=lower(?))",
                      (course_id, name, name)).fetchone()
    if row:
        return row["id"]
    course_icon = (con.execute("SELECT icon FROM courses WHERE id=?", (course_id,)).fetchone() or {"icon": None})["icon"]
    return con.execute(
        "INSERT INTO systems(course_id, name, icon, color, position, created_at) VALUES (?,?,?,?,?,?)",
        (course_id, name, guess_emoji(name, "📘", avoid=course_icon), "#46617A",
         next_position(con, "systems", "course_id=?", (course_id,)), now()),
    ).lastrowid


def _find_or_create_topic(con, system_id: int, name: str, created: list) -> int:
    row = con.execute("SELECT id FROM topics WHERE system_id=? AND lower(name)=lower(?)", (system_id, name)).fetchone()
    if row:
        return row["id"]
    tid = con.execute(
        "INSERT INTO topics(system_id, name, unit, kind, position, created_at) VALUES (?,?,?,?,?,?)",
        (system_id, name, "Anki", "disease", next_position(con, "topics", "system_id=?", (system_id,)), now()),
    ).lastrowid
    index_item(con, "topic", tid, name, "")
    created.append(tid)
    return tid


def infer_topic_skdi(con, course_id):
    """Topics with no SKDI level take the highest one found in their cards' Anki tags (SKDI::4A, skdi-3b…)."""
    if not course_id:
        return
    for t in con.execute("SELECT t.id FROM topics t JOIN systems s ON s.id=t.system_id WHERE s.course_id=? AND t.skdi IS NULL",
                         (course_id,)).fetchall():
        best = None
        for (tags,) in con.execute("SELECT tags FROM cards WHERE topic_id=? AND lower(tags) LIKE '%skdi%'", (t[0],)):
            lv = skdi_from_tags(tags)
            if lv and (best is None or skdi_rank(lv) < skdi_rank(best)):
                best = lv
        if best:
            con.execute("UPDATE topics SET skdi=? WHERE id=?", (best, t[0]))


def import_apkg(con, path: str, mode: str, system_id: int | None = None, topic_id: int | None = None,
                course_id: int | None = None, owner_id: int | None = None, course_title: str = "", file_stem: str = "",
                default_category: str = "other", infer_tags: bool = True, skip_root: bool = False,
                include_suspended: bool = False) -> dict:
    """mode: topic | system | auto (into course_id) | course (create a new private course for owner_id)."""
    pkg = AnkiPackage(path)
    try:
        notetypes, decks, cards = read_collection(pkg.col_path)
        used_decks = sorted({decks.get(c["odid"] or c["did"], "Default") for c in cards})
        split = {d: d.split("::") for d in used_decks}
        prefix_len = 0
        if mode in ("system", "course") and used_decks:
            parts_list = list(split.values())
            while all(len(p) > prefix_len + 1 for p in parts_list) and len({p[prefix_len] for p in parts_list}) == 1:
                prefix_len += 1
        depth = max((len(p) - prefix_len for p in split.values()), default=1)
        if mode == "course":
            root = " › ".join(next(iter(split.values()))[:prefix_len]) if prefix_len else ""
            title = (course_title or root or (used_decks[0] if len(used_decks) == 1 else "") or file_stem or "Anki deck")[:120]
            course_id = con.execute(
                "INSERT INTO courses(title, description, icon, color, owner_id, visibility, position, created_at, updated_at)"
                " VALUES (?, '', ?, '#46617A', ?, 'private', ?, ?, ?)",
                (title, guess_emoji(title, "📘"), owner_id, next_position(con, "courses", "1=1", ()), now(), now()),
            ).lastrowid
            con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) VALUES (?,?,?,1)",
                        (owner_id, course_id, now()))
            course_title = title

        topic_cache: dict[str, int] = {}
        created_topics: list[int] = []

        def target_topic(deck_name: str) -> int:
            if deck_name in topic_cache:
                return topic_cache[deck_name]
            parts = split.get(deck_name) or deck_name.split("::")
            if mode == "topic":
                tid = topic_id
            elif mode == "system":
                rest = parts[prefix_len:] or parts[-1:]
                tid = _find_or_create_topic(con, system_id, " › ".join(rest), created_topics)
            elif mode == "course":
                rest = parts[prefix_len:] or parts[-1:]
                if depth <= 1:  # flat decks: one system named after the course, each deck a topic
                    sid = _find_or_create_system(con, course_id, course_title)
                    tid = _find_or_create_topic(con, sid, rest[0], created_topics)
                else:
                    sid = _find_or_create_system(con, course_id, rest[0])
                    tid = _find_or_create_topic(con, sid, " › ".join(rest[1:]) or "Umum", created_topics)
            else:  # auto: top-level deck = system, rest = topic (inside course_id)
                p = parts[1:] if skip_root and len(parts) > 1 else parts
                sid = _find_or_create_system(con, course_id, p[0])
                tid = _find_or_create_topic(con, sid, " › ".join(p[1:]) or "Umum", created_topics)
            topic_cache[deck_name] = tid
            return tid

        created = updated = skipped = 0
        groups: dict[int, str] = {}
        for c in cards:
            if c["queue"] == -1 and not include_suspended:
                skipped += 1
                continue
            nt = notetypes.get(c["mid"])
            if not nt:
                skipped += 1
                continue
            values = c["flds"].split("\x1f")
            fields = {name: (values[i] if i < len(values) else "") for i, name in enumerate(nt["fields"])}
            if nt["cloze"]:
                tmpl = nt["tmpls"][0] if nt["tmpls"] else {"q": "{{cloze:Text}}", "a": "{{cloze:Text}}", "name": "Cloze"}
            else:
                tmpl = next((t for t in nt["tmpls"] if t["ord"] == c["ord"]), None)
                if not tmpl:
                    skipped += 1
                    continue
            deck_name = decks.get(c["odid"] or c["did"], "Default")
            tags = (c["tags"] or "").strip()
            meta = {"tags": tags, "deck": deck_name, "notetype": nt["name"], "template": tmpl["name"]}
            q, a = render_card(tmpl["q"], tmpl["a"], fields, c["ord"], nt["cloze"], meta)
            if _is_empty(q) and "<img" not in q:
                skipped += 1  # Anki also skips cards whose front renders empty
                continue
            q = _clean_html(pkg.rewrite_media(q))
            a = _clean_html(pkg.rewrite_media(a))
            back_has_front = int("{{FrontSide}}" in tmpl["a"].replace(" ", "") or nt["cloze"])
            category = infer_category_from_tags(tags, default_category) if infer_tags else default_category
            tid = target_topic(deck_name)
            existing = con.execute(
                "SELECT k.id FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id "
                "WHERE k.anki_guid=? AND k.anki_ord=? AND s.course_id=(SELECT s2.course_id FROM topics t2 "
                "JOIN systems s2 ON s2.id=t2.system_id WHERE t2.id=?)", (c["guid"], c["ord"], tid)).fetchone()
            if existing:
                con.execute("UPDATE cards SET front=?, back=?, back_has_front=?, tags=?, updated_at=? WHERE id=?",
                            (q, a, back_has_front, tags[:1000], now(), existing["id"]))
                cid = existing["id"]
                updated += 1
            else:
                if c["nid"] not in groups:
                    groups[c["nid"]] = uuid.uuid4().hex
                cid = con.execute(
                    "INSERT INTO cards(topic_id, type, format, front, back, back_has_front, cloze_ord, group_id, category, tags, "
                    "position, source, anki_guid, anki_ord, created_at, updated_at) "
                    "VALUES (?, 'anki', 'html', ?,?,?,?,?,?,?,?, 'apkg', ?,?,?,?)",
                    (tid, q, a, back_has_front, c["ord"] + 1, groups[c["nid"]], category, tags[:1000],
                     next_position(con, "cards", "topic_id=?", (tid,)), c["guid"], c["ord"], now(), now()),
                ).lastrowid
                created += 1
            index_card(con, con.execute("SELECT * FROM cards WHERE id=?", (cid,)).fetchone())
        infer_topic_skdi(con, course_id)
        return {
            "created": created,
            "updated": updated,
            "skipped": skipped,
            "media": pkg.media_written,
            "decks": used_decks,
            "topics_created": len(created_topics),
            "course_id": course_id,
            "format": "anki21b" if pkg.latest else "legacy",
        }
    finally:
        pkg.close()
