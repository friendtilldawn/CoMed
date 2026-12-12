"""Schema 5: courses are systems.

- A subtopic that came from a 3-level Anki deck flattened into one level (topics named
  "Group › Topic", e.g. the OBGYN deck inside Kurikulum Koas) becomes its own course, with one
  subtopic per group. Cards, progress, notes and members carry over.
- Courses and subtopics still wearing the old importer icons (🗂️ / 📚) get a fitting emoji.
- Rotations point at a course instead of a system.
- Session tokens are stored hashed.
"""
import hashlib
from collections import OrderedDict

from .emoji_guess import IMPORT_DEFAULTS, guess_emoji

SEP = " › "


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now():
    import time
    return int(time.time())


def split_grouped_subtopics(con) -> list[int]:
    """Returns the ids of the courses created."""
    created = []
    for s in con.execute("SELECT * FROM systems ORDER BY course_id, position, id").fetchall():
        topics = con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (s["id"],)).fetchall()
        if len(topics) < 3 or not all(SEP in t["name"] for t in topics):
            continue
        groups: "OrderedDict[str, list]" = OrderedDict()
        for t in topics:
            g, name = t["name"].split(SEP, 1)
            groups.setdefault(g.strip(), []).append((t, name.strip()))
        if len(groups) < 2:
            continue
        parent = con.execute("SELECT * FROM courses WHERE id=?", (s["course_id"],)).fetchone()
        if not parent:
            continue
        t0 = _now()
        icon = s["icon"] if s["icon"] not in IMPORT_DEFAULTS else guess_emoji(s["name"], "📘")
        cid = con.execute(
            "INSERT INTO courses(title, description, icon, color, owner_id, visibility, auto_enroll, position, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (s["name"], s["description"] or "", icon, s["color"] or parent["color"], parent["owner_id"], parent["visibility"],
             parent["auto_enroll"], parent["position"], t0, t0)).lastrowid
        con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) "
                    "SELECT user_id, ?, joined_at, share_progress FROM course_members WHERE course_id=?", (cid, parent["id"]))
        first_sub = None
        for gpos, (gname, items) in enumerate(groups.items()):
            sub = con.execute(
                "INSERT INTO systems(course_id, name, icon, color, position, created_at) VALUES (?,?,?,?,?,?)",
                (cid, gname, guess_emoji(gname, "📘", avoid=icon), s["color"], gpos, t0)).lastrowid
            first_sub = first_sub or sub
            for tpos, (t, name) in enumerate(items):
                con.execute("UPDATE topics SET system_id=?, name=?, position=? WHERE id=?", (sub, name, tpos, t["id"]))
                for table in ("notes", "resources", "videos"):
                    con.execute(f"UPDATE {table} SET system_id=? WHERE topic_id=?", (sub, t["id"]))
        for table in ("notes", "resources", "videos"):  # subtopic-level material goes to the first new subtopic
            con.execute(f"UPDATE {table} SET system_id=? WHERE system_id=? AND topic_id IS NULL", (first_sub, s["id"]))
        con.execute("UPDATE rotations SET system_id=NULL, course_id=? WHERE system_id=?", (cid, s["id"]))
        con.execute("DELETE FROM systems WHERE id=?", (s["id"],))
        created.append(cid)
    return created


def fix_import_icons(con):
    for c in con.execute("SELECT id, title, icon FROM courses").fetchall():
        if c["icon"] in IMPORT_DEFAULTS:
            con.execute("UPDATE courses SET icon=? WHERE id=?", (guess_emoji(c["title"], "📘"), c["id"]))
    for s in con.execute("SELECT s.id, s.name, s.icon, c.icon AS course_icon FROM systems s JOIN courses c ON c.id=s.course_id").fetchall():
        if s["icon"] in IMPORT_DEFAULTS:
            con.execute("UPDATE systems SET icon=? WHERE id=?", (guess_emoji(s["name"], "📘", avoid=s["course_icon"]), s["id"]))


def tidy_import_titles(con):
    """Courses made from an .apkg kept the file name, e.g. "Neurologi - CoMed"."""
    import re
    for c in con.execute("SELECT id, title FROM courses").fetchall():
        t = re.sub(r"\s*[-–]\s*(CoMed|MedStudy)$", "", c["title"]).strip()
        if t and t != c["title"]:
            con.execute("UPDATE courses SET title=? WHERE id=?", (t, c["id"]))


def migrate(con):
    # hashed session tokens (raw tokens stay only in people's cookies)
    for r in con.execute("SELECT token FROM sessions").fetchall():
        if len(r["token"]) != 64 or any(ch not in "0123456789abcdef" for ch in r["token"]):
            con.execute("UPDATE sessions SET token=? WHERE token=?", (hash_token(r["token"]), r["token"]))
    con.execute("UPDATE rotations SET course_id=(SELECT course_id FROM systems WHERE systems.id=rotations.system_id) "
                "WHERE course_id IS NULL AND system_id IS NOT NULL")
    split_grouped_subtopics(con)
    fix_import_icons(con)
    tidy_import_titles(con)
    from .common import rebuild_search_index
    rebuild_search_index(con)


# ------------------------------------------------------------------ schema 6
def _norm(title: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", " ", (title or "").lower()).strip()


def _has_material(con, system_id) -> bool:
    cards = con.execute("SELECT COUNT(*) FROM cards k JOIN topics t ON t.id=k.topic_id WHERE t.system_id=?", (system_id,)).fetchone()[0]
    extra = sum(con.execute(f"SELECT COUNT(*) FROM {tb} WHERE system_id=?", (system_id,)).fetchone()[0]
                for tb in ("notes", "resources", "videos"))
    return bool(cards or extra)


def _course_from_system(con, parent, s) -> int:
    """Make subtopic `s` (a whole system in an old curriculum course) a course; its units become subtopics."""
    t0 = _now()
    icon = s["icon"] if s["icon"] not in IMPORT_DEFAULTS else guess_emoji(s["name"], "📘")
    cid = con.execute(
        "INSERT INTO courses(title, description, icon, color, owner_id, visibility, auto_enroll, position, created_at, updated_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?)",
        (s["name"], s["description"] or "", icon, s["color"] or parent["color"], parent["owner_id"], parent["visibility"],
         parent["auto_enroll"], parent["position"] + s["position"], t0, t0)).lastrowid
    con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) "
                "SELECT user_id, ?, joined_at, share_progress FROM course_members WHERE course_id=?", (cid, parent["id"]))
    groups: "OrderedDict[str, list]" = OrderedDict()
    for t in con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (s["id"],)).fetchall():
        groups.setdefault((t["unit"] or "").strip() or "Umum", []).append(t)
    first_sub = None
    for gpos, (unit, items) in enumerate(groups.items()):
        sub = con.execute("INSERT INTO systems(course_id, name, icon, color, position, created_at) VALUES (?,?,?,?,?,?)",
                          (cid, unit, guess_emoji(unit, "📘", avoid=icon), s["color"], gpos, t0)).lastrowid
        first_sub = first_sub or sub
        for tpos, t in enumerate(items):
            con.execute("UPDATE topics SET system_id=?, position=? WHERE id=?", (sub, tpos, t["id"]))
            for table in ("notes", "resources", "videos"):
                con.execute(f"UPDATE {table} SET system_id=? WHERE topic_id=?", (sub, t["id"]))
    if first_sub is None:  # a system with no topics yet still gets a place to start
        first_sub = con.execute("INSERT INTO systems(course_id, name, icon, color, position, created_at) VALUES (?,?,?,?,?,?)",
                                (cid, "Umum", "📘", s["color"], 0, t0)).lastrowid
    for table in ("notes", "resources", "videos"):
        con.execute(f"UPDATE {table} SET system_id=? WHERE system_id=? AND topic_id IS NULL", (first_sub, s["id"]))
    con.execute("UPDATE rotations SET system_id=NULL, course_id=? WHERE system_id=?", (cid, s["id"]))
    return cid


def split_curriculum_courses(con) -> dict:
    """An old-style course holding whole systems (like the starter "Kurikulum Koas") becomes one course per
    system. A system that already has its own course and holds nothing (no cards, notes or files) is dropped."""
    from .seed import SYSTEMS
    known = {_norm(n) for n, en, *_ in SYSTEMS} | {_norm(en) for n, en, *_ in SYSTEMS}
    made = {}
    for parent in con.execute("SELECT * FROM courses ORDER BY id").fetchall():
        subs = con.execute("SELECT * FROM systems WHERE course_id=? ORDER BY position, id", (parent["id"],)).fetchall()
        if sum(1 for s in subs if _norm(s["name"]) in known) < 3:
            continue
        new_ids = []
        for s in subs:
            twin = con.execute("SELECT id FROM courses WHERE id!=? AND lower(title)=lower(?)", (parent["id"], s["name"])).fetchone()
            if twin and not _has_material(con, s["id"]):
                # Empty outline of a system that has a real course: everyone who had the outline gets the real one.
                con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) "
                            "SELECT user_id, ?, joined_at, share_progress FROM course_members WHERE course_id=?",
                            (twin["id"], parent["id"]))
                if parent["auto_enroll"]:
                    con.execute("UPDATE courses SET auto_enroll=1 WHERE id=? AND visibility='featured'", (twin["id"],))
                con.execute("DELETE FROM systems WHERE id=?", (s["id"],))
                continue
            new_ids.append(_course_from_system(con, parent, s))
            con.execute("DELETE FROM systems WHERE id=?", (s["id"],))
        made[parent["id"]] = new_ids
        # packages, focus lists, active course and rotations that pointed at the old course
        for (bid,) in con.execute("SELECT bundle_id FROM bundle_courses WHERE course_id=?", (parent["id"],)).fetchall():
            pos = con.execute("SELECT position FROM bundle_courses WHERE bundle_id=? AND course_id=?", (bid, parent["id"])).fetchone()[0]
            for i, cid in enumerate(new_ids):
                con.execute("INSERT OR IGNORE INTO bundle_courses(bundle_id, course_id, position) VALUES (?,?,?)", (bid, cid, pos * 100 + i))
        import json
        for u in con.execute("SELECT id, settings FROM users").fetchall():
            try:
                st = json.loads(u["settings"] or "{}")
            except ValueError:
                continue
            changed = False
            if st.get("active_course_id") == parent["id"]:
                st["active_course_id"] = new_ids[0] if new_ids else 0
                changed = True
            focus = st.get("focus_course_ids") or []
            if parent["id"] in focus:
                i = focus.index(parent["id"])
                st["focus_course_ids"] = [c for c in focus[:i] + new_ids + focus[i + 1:]]
                changed = True
            if changed:
                con.execute("UPDATE users SET settings=? WHERE id=?", (json.dumps(st, ensure_ascii=False), u["id"]))
        con.execute("UPDATE rotations SET course_id=NULL WHERE course_id=?", (parent["id"],))
        if not con.execute("SELECT 1 FROM systems WHERE course_id=?", (parent["id"],)).fetchone():
            con.execute("DELETE FROM courses WHERE id=?", (parent["id"],))
    return made


def migrate_v6(con):
    split_curriculum_courses(con)
    fix_import_icons(con)
    from .common import rebuild_search_index
    rebuild_search_index(con)
