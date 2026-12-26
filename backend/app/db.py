"""SQLite database: connection helpers, schema and lightweight migrations."""
import json
import os
import sqlite3
import time
from contextlib import contextmanager

DATA_DIR = os.environ.get("DATA_DIR", "/data")
DB_PATH = os.path.join(DATA_DIR, "comed.db")
LEGACY_DB_PATH = os.path.join(DATA_DIR, "medstudy.db")  # name used before the CoMed rename
MEDIA_DIR = os.path.join(DATA_DIR, "media")
FILES_DIR = os.path.join(DATA_DIR, "files")
TMP_DIR = os.path.join(DATA_DIR, "tmp")

SCHEMA_VERSION = 7

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  can_edit INTEGER NOT NULL DEFAULT 1,
  lang TEXT NOT NULL DEFAULT 'id',
  settings TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT DEFAULT '📚',
  color TEXT DEFAULT '#0E6B66',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  auto_enroll INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  copied_from INTEGER,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS course_members (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  joined_at INTEGER,
  share_progress INTEGER NOT NULL DEFAULT 1,
  position INTEGER,                     -- the person's own order in Discover → Joined (NULL = not arranged)
  PRIMARY KEY (user_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_members_course ON course_members(course_id);

CREATE TABLE IF NOT EXISTS themes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  light TEXT NOT NULL DEFAULT '{}',
  dark TEXT NOT NULL DEFAULT '{}',
  font TEXT NOT NULL DEFAULT 'jakarta',
  radius TEXT NOT NULL DEFAULT 'default',
  created_by INTEGER,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS systems (
  id INTEGER PRIMARY KEY,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_en TEXT,
  icon TEXT DEFAULT '📘',
  color TEXT DEFAULT '#0F6E6A',
  position INTEGER NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  created_at INTEGER,
  free_preview INTEGER NOT NULL DEFAULT 0   -- 1 = open to people previewing a code-only course
);

CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_en TEXT,
  unit TEXT DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'disease',
  position INTEGER NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  created_at INTEGER,
  free_preview INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_topics_system ON topics(system_id, position);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE,
  topic_id INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'full',
  title TEXT,
  body TEXT NOT NULL DEFAULT '',
  updated_at INTEGER,
  updated_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_notes_system ON notes(system_id);
CREATE INDEX IF NOT EXISTS idx_notes_topic ON notes(topic_id);

CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'basic',
  format TEXT NOT NULL DEFAULT 'md',
  front TEXT NOT NULL DEFAULT '',
  back TEXT NOT NULL DEFAULT '',
  extra TEXT NOT NULL DEFAULT '',
  back_has_front INTEGER NOT NULL DEFAULT 0,
  cloze_ord INTEGER NOT NULL DEFAULT 0,
  group_id TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  tags TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  anki_guid TEXT,
  anki_ord INTEGER,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_cards_topic ON cards(topic_id, position);
CREATE INDEX IF NOT EXISTS idx_cards_group ON cards(group_id);
CREATE INDEX IF NOT EXISTS idx_cards_anki ON cards(anki_guid, anki_ord);

CREATE TABLE IF NOT EXISTS card_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'new',
  due INTEGER,
  stability REAL,
  difficulty REAL,
  last_review INTEGER,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  fsrs TEXT,
  flagged INTEGER NOT NULL DEFAULT 0,
  suspended INTEGER NOT NULL DEFAULT 0,
  introduced_at INTEGER,
  PRIMARY KEY (user_id, card_id)
);
CREATE INDEX IF NOT EXISTS idx_progress_due ON card_progress(user_id, state, due);
CREATE INDEX IF NOT EXISTS idx_progress_card ON card_progress(card_id);

-- Quiz: each course has its own roadmap of quiz topics ("Stroke", "Epilepsi"...), each holding
-- clinical questions: case vignettes with options A–E ("mcq") or fill-in-the-blank ("blank").
CREATE TABLE IF NOT EXISTS quiz_sets (
  id INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  skdi TEXT,
  description TEXT NOT NULL DEFAULT '',
  system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  ext_id TEXT,
  created_at INTEGER,
  endless_only INTEGER NOT NULL DEFAULT 0,  -- 1 = question bank used only in endless mode (not on the quiz map)
  free_preview INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_quiz_sets_course ON quiz_sets(course_id, position);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY,
  set_id INTEGER NOT NULL REFERENCES quiz_sets(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'mcq',
  format TEXT NOT NULL DEFAULT 'md',
  stem TEXT NOT NULL DEFAULT '',
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL DEFAULT '',
  explanation TEXT NOT NULL DEFAULT '',
  card_ids TEXT NOT NULL DEFAULT '[]',
  note_ids TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  ext_id TEXT,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_questions_set ON questions(set_id, position);
CREATE TABLE IF NOT EXISTS question_attempts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  correct INTEGER NOT NULL,
  given TEXT NOT NULL DEFAULT '',
  answered_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON question_attempts(user_id, question_id, answered_at);
CREATE INDEX IF NOT EXISTS idx_attempts_time ON question_attempts(user_id, answered_at);

-- Problems with a card: "report" (anyone, goes to the people who can edit it) or "edit" (an editor's own to-do).
CREATE TABLE IF NOT EXISTS card_reports (
  id INTEGER PRIMARY KEY,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'report',
  reason TEXT NOT NULL DEFAULT 'other',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER,
  resolved_by INTEGER,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_card ON card_reports(card_id, status);
CREATE INDEX IF NOT EXISTS idx_reports_status ON card_reports(status, created_at);

-- Active study time per person, day, course and activity (cards / reading / questions), in seconds.
CREATE TABLE IF NOT EXISTS study_time (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  course_id INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'cards',
  seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, course_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_study_time_course ON study_time(course_id, day);

CREATE TABLE IF NOT EXISTS review_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  card_id INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'review',
  reviewed_at INTEGER NOT NULL,
  elapsed_ms INTEGER,
  was_new INTEGER NOT NULL DEFAULT 0,
  state_before TEXT,
  prev TEXT
);
CREATE INDEX IF NOT EXISTS idx_log_user_time ON review_log(user_id, reviewed_at);

CREATE TABLE IF NOT EXISTS user_topics (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  notes_read_at INTEGER,
  completed_at INTEGER,
  unlocked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, topic_id)
);

CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY,
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE,
  topic_id INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'guideline',
  title TEXT NOT NULL,
  organization TEXT DEFAULT '',
  year INTEGER,
  url TEXT DEFAULT '',
  file_name TEXT,
  file_orig TEXT,
  description TEXT DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY,
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE,
  topic_id INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  video_id TEXT,
  list_id TEXT,
  start_seconds INTEGER NOT NULL DEFAULT 0,
  channel TEXT DEFAULT '',
  description TEXT DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS rotations (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  exam_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS signup_invites (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER,
  expires_at INTEGER,
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invite_redemptions (
  invite_id INTEGER NOT NULL REFERENCES signup_invites(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed_at INTEGER,
  PRIMARY KEY (invite_id, user_id)
);

CREATE TABLE IF NOT EXISTS course_join_codes (
  id INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER,
  expires_at INTEGER,
  max_uses INTEGER,              -- NULL = no limit
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_join_codes_course ON course_join_codes(course_id, id);

CREATE TABLE IF NOT EXISTS course_code_redemptions (
  code_id INTEGER NOT NULL REFERENCES course_join_codes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed_at INTEGER,
  PRIMARY KEY (code_id, user_id)
);

CREATE TABLE IF NOT EXISTS quiz_runs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_id INTEGER NOT NULL REFERENCES quiz_sets(id) ON DELETE CASCADE,
  question_ids TEXT NOT NULL DEFAULT '[]',   -- the fixed set of questions for this run, in order
  started_at INTEGER,
  finished_at INTEGER,
  total INTEGER,
  correct INTEGER,
  stars INTEGER                              -- 0-3; the best finished run per topic is the score
);
CREATE INDEX IF NOT EXISTS idx_quiz_runs_user ON quiz_runs(user_id, set_id);

CREATE TABLE IF NOT EXISTS course_grants (
  id INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  perm TEXT NOT NULL,            -- cards | quiz | notes | guidelines | videos | members | copy
  subject_type TEXT NOT NULL,    -- user | group | stage
  subject TEXT NOT NULL,         -- user id | editor/members | stage key
  created_at INTEGER,
  UNIQUE(course_id, perm, subject_type, subject)
);
CREATE INDEX IF NOT EXISTS idx_grants_course ON course_grants(course_id);

CREATE TABLE IF NOT EXISTS highlights (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,            -- card | question
  item_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT '', -- which part: card | stem | opt-A.. | explain
  quote TEXT NOT NULL,
  prefix TEXT NOT NULL DEFAULT '',
  suffix TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_highlights_item ON highlights(user_id, kind, item_id);
CREATE TRIGGER IF NOT EXISTS trg_cards_hl_cleanup AFTER DELETE ON cards BEGIN
  DELETE FROM highlights WHERE kind='card' AND item_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_questions_hl_cleanup AFTER DELETE ON questions BEGIN
  DELETE FROM highlights WHERE kind='question' AND item_id=OLD.id;
END;

CREATE TABLE IF NOT EXISTS stage_tags (
  id INTEGER PRIMARY KEY,
  key TEXT UNIQUE NOT NULL,      -- stored on users.stage
  name_en TEXT NOT NULL,
  name_id TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'gray',
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS friendships (
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER,
  responded_at INTEGER,
  PRIMARY KEY (requester_id, addressee_id)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  image TEXT,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id, recipient_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_inbox ON messages(recipient_id, read_at);

CREATE TABLE IF NOT EXISTS bundles (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎒',
  description TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  visibility TEXT NOT NULL DEFAULT 'featured',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS bundle_courses (
  bundle_id INTEGER NOT NULL REFERENCES bundles(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bundle_id, course_id)
);

CREATE TABLE IF NOT EXISTS deck_media (
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  PRIMARY KEY (course_id, name)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER,
  last_ok INTEGER
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '/',
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id);

CREATE TABLE IF NOT EXISTS notify_state (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reminder_date TEXT,
  risk_date TEXT,
  missed INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
  kind UNINDEXED, ref_id UNINDEXED, title, body,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- group chats (direct messages stay in `messages`)
CREATE TABLE IF NOT EXISTS chat_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '👥',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER,
  last_message_at INTEGER
);
CREATE TABLE IF NOT EXISTS chat_group_members (
  group_id INTEGER NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON chat_group_members(user_id);
CREATE TABLE IF NOT EXISTS group_messages (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'text',   -- text | system | together
  body TEXT NOT NULL DEFAULT '',
  image TEXT,
  together_id INTEGER,
  meta TEXT,                           -- system messages: {"event": ..., ...}, worded by the app in each reader's language
  created_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_group_messages ON group_messages(group_id, id);

-- "Do together": the same questions or cards for everyone in a chat; finishing it on consecutive days builds a chat streak
CREATE TABLE IF NOT EXISTS together_sessions (
  id INTEGER PRIMARY KEY,
  chat_key TEXT NOT NULL,              -- 'g:<group id>' or 'u:<lower user id>:<higher user id>'
  group_id INTEGER REFERENCES chat_groups(id) ON DELETE CASCADE,
  starter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,                  -- quiz | cards
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  set_id INTEGER, topic_id INTEGER, system_id INTEGER,
  title TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  item_ids TEXT NOT NULL DEFAULT '[]', -- the fixed question or card ids, in order
  participants TEXT NOT NULL DEFAULT '[]',  -- who was in the chat when it started; all of them must finish
  status TEXT NOT NULL DEFAULT 'active',    -- active | done | cancelled
  done_day TEXT,                       -- study day it was completed (starter's time zone), for the streak
  created_at INTEGER,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_together_chat ON together_sessions(chat_key, status);
CREATE TABLE IF NOT EXISTS together_answers (
  session_id INTEGER NOT NULL REFERENCES together_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL,
  correct INTEGER NOT NULL DEFAULT 0,
  given TEXT NOT NULL DEFAULT '',
  answered_at INTEGER,
  PRIMARY KEY (session_id, user_id, item_id)
);
CREATE TABLE IF NOT EXISTS together_results (
  session_id INTEGER NOT NULL REFERENCES together_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  correct INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER,
  finished_at INTEGER,
  PRIMARY KEY (session_id, user_id)
);

-- Quiz questions: my starred ones, and problems people report (the "To fix" list, like card_reports).
CREATE TABLE IF NOT EXISTS question_flags (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  created_at INTEGER,
  PRIMARY KEY (user_id, question_id)
);
CREATE TABLE IF NOT EXISTS question_reports (
  id INTEGER PRIMARY KEY,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'report',
  reason TEXT NOT NULL DEFAULT 'other',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER,
  resolved_by INTEGER,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_qreports_q ON question_reports(question_id, status);
CREATE INDEX IF NOT EXISTS idx_qreports_status ON question_reports(status, created_at);

-- Categories for featured courses in Discover (Preclinical, Clinical…), named and ordered by admins and site editors.
CREATE TABLE IF NOT EXISTS course_categories (
  id INTEGER PRIMARY KEY,
  name_id TEXT NOT NULL,
  name_en TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER
);
"""


def now() -> int:
    return int(time.time())


def optimize(full: bool = False):
    """Keep the query planner's statistics fresh (wrong stats once made a page 20x slower).
    full=True runs ANALYZE (startup, well under a second even on a big database); otherwise PRAGMA optimize."""
    con = connect()
    try:
        con.execute("ANALYZE" if full else "PRAGMA optimize")
        con.commit()
    finally:
        con.close()


def connect() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA busy_timeout = 30000")
    # Overwrite deleted content (e.g. unsent messages) with zeros instead of leaving it in free pages.
    con.execute("PRAGMA secure_delete = ON")
    # Speed: WAL makes NORMAL sync safe against corruption (a power cut can lose only the last moment);
    # a 16 MB page cache and in-memory temp tables keep sorting/grouping off the disk.
    con.execute("PRAGMA synchronous = NORMAL")
    con.execute("PRAGMA cache_size = -16000")
    con.execute("PRAGMA temp_store = MEMORY")
    return con


def get_db():
    """FastAPI dependency: one connection per request, committed at the end.

    Always use it as Depends(get_db, scope="function") so the commit happens *before* the
    response is sent — otherwise a fast follow-up request (e.g. right after login) can run
    before the data is saved."""
    con = connect()
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


@contextmanager
def db_session():
    con = connect()
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def init_db():
    for d in (DATA_DIR, MEDIA_DIR, FILES_DIR, TMP_DIR):
        os.makedirs(d, exist_ok=True)
    if not os.path.exists(DB_PATH) and os.path.exists(LEGACY_DB_PATH):
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(LEGACY_DB_PATH + suffix):
                os.rename(LEGACY_DB_PATH + suffix, DB_PATH + suffix)
    con = connect()
    try:
        con.execute("PRAGMA journal_mode = WAL")
        con.executescript(SCHEMA)
        user_cols = _columns(con, "users")
        for col, ddl in (
            ("bio", "TEXT NOT NULL DEFAULT ''"), ("avatar", "TEXT"), ("banner", "TEXT"), ("banner_color", "TEXT"),
            ("last_seen", "INTEGER"), ("presence", "TEXT"), ("presence_course_id", "INTEGER"),
            ("status_mode", "TEXT NOT NULL DEFAULT 'auto'"), ("status_visibility", "TEXT NOT NULL DEFAULT 'everyone'"),
            ("message_privacy", "TEXT NOT NULL DEFAULT 'everyone'"),
            ("email", "TEXT"), ("time_ping_at", "INTEGER"),
        ):
            if col not in user_cols:
                con.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE) WHERE email IS NOT NULL")
        for table in ("courses", "systems", "topics", "cards"):  # stable ids for the JSON deck format
            if "ext_id" not in _columns(con, table):
                con.execute(f"ALTER TABLE {table} ADD COLUMN ext_id TEXT")
        con.execute("CREATE INDEX IF NOT EXISTS idx_courses_ext ON courses(ext_id)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_cards_ext ON cards(ext_id)")
        for table, col, ddl in (
            ("sessions", "view_as_user", "INTEGER NOT NULL DEFAULT 0"),  # admins previewing the app as a regular user
            ("card_progress", "skip_until", "INTEGER"),  # "skip for today": hidden from Learn until this time
            ("topics", "skdi", "TEXT"),  # SKDI competence level: 4A, 4B, 3A, 3B, 2, 1
            ("courses", "join_policy", "TEXT NOT NULL DEFAULT 'open'"),  # open | code | closed
            ("courses", "join_code", "TEXT"),  # old single shared code; moved into course_join_codes
            ("users", "stage", "TEXT"),  # key of a stage_tags row (shown as a tag)
            ("notes", "file_name", "TEXT"),  # a PDF attached to the note (stored in files/)
            ("notes", "file_orig", "TEXT"),
            ("notes", "private_to", "INTEGER"),  # set = a personal item only this user sees
            ("question_attempts", "run_id", "INTEGER"),  # answered as part of a starred quiz run
            ("resources", "private_to", "INTEGER"),
            ("videos", "private_to", "INTEGER"),
            ("cards", "disabled", "INTEGER NOT NULL DEFAULT 0"),  # turned off for the whole course by an editor
            ("cards", "disabled_by", "INTEGER"),
            ("cards", "disabled_at", "INTEGER"),
            ("cards", "disabled_note", "TEXT"),
            ("courses", "price_text", "TEXT"),   # selling a code-locked course: "Rp 99.000", "Gratis untuk angkatan 2022"
            ("courses", "buy_url", "TEXT"),      # where to buy a code (payment page, WhatsApp, form)
            ("courses", "buy_label", "TEXT"),
            ("courses", "sales_pitch", "TEXT"),  # Markdown "what's inside" shown to people previewing
            ("quiz_sets", "endless_only", "INTEGER NOT NULL DEFAULT 0"),  # question bank for endless mode only
            ("course_members", "position", "INTEGER"),  # the person's own order of joined courses (NULL = not arranged)
            ("systems", "free_preview", "INTEGER NOT NULL DEFAULT 0"),  # 1 = previewers of a code-only course may open it
            ("topics", "free_preview", "INTEGER NOT NULL DEFAULT 0"),
            ("quiz_sets", "free_preview", "INTEGER NOT NULL DEFAULT 0"),
            ("messages", "kind", "TEXT NOT NULL DEFAULT 'text'"),  # text | system | together (a "Do together" card)
            ("messages", "together_id", "INTEGER"),
            ("messages", "meta", "TEXT"),  # system messages: {"event": ...}
            ("courses", "category_id", "INTEGER"),  # featured courses: which Discover category (course_categories)
        ):
            if col not in _columns(con, table):
                con.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
        if get_meta(con, "focus_merged") is None and "course_id" in _columns(con, "rotations"):
            # Rotations and Focus became one thing: an active rotation becomes the focus (course, name, dates).
            import json as _json
            for r in con.execute("SELECT r.*, u.settings AS us FROM rotations r JOIN users u ON u.id=r.user_id WHERE r.active=1 "
                                 "ORDER BY r.id").fetchall():
                st = _json.loads(r["us"] or "{}")
                ids = [int(x) for x in st.get("focus_course_ids") or [] if str(x).isdigit()]
                if r["course_id"] and r["course_id"] not in ids:
                    ids = [r["course_id"], *ids]
                if not ids:
                    continue
                st["focus_course_ids"] = ids
                st.setdefault("focus_name", r["name"])
                st.setdefault("focus_start", r["start_date"])
                st.setdefault("focus_end", r["end_date"])
                st.setdefault("focus_exam", r["exam_date"])
                con.execute("UPDATE users SET settings=? WHERE id=?", (_json.dumps(st, ensure_ascii=False), r["user_id"]))
            set_meta(con, "focus_merged", "1")
        if get_meta(con, "grants_seeded") is None:
            # Editors used to edit every featured course. Keep that as an explicit, removable grant.
            for (cid,) in con.execute("SELECT id FROM courses WHERE visibility='featured'").fetchall():
                for perm in ("cards", "quiz", "notes", "guidelines", "videos"):
                    con.execute("INSERT OR IGNORE INTO course_grants(course_id, perm, subject_type, subject, created_at) "
                                "VALUES (?,?,'group','editor',?)", (cid, perm, int(time.time())))
            set_meta(con, "grants_seeded", "1")
        if get_meta(con, "stage_tags_seeded") is None:  # only once, so deleting them all sticks
            for pos, (k, en, idn, col) in enumerate((("preclinical", "Preclinical", "Preklinik", "blue"),
                                                     ("clinical", "Clinical", "Dokter Muda", "rose"),
                                                     ("doctor", "Doctor", "Dokter", "green"))):
                con.execute("INSERT OR IGNORE INTO stage_tags(key, name_en, name_id, color, position) VALUES (?,?,?,?,?)",
                            (k, en, idn, col, pos))
            set_meta(con, "stage_tags_seeded", "1")
        # Each course's old shared join code becomes an unlimited code in the codes list.
        for c in con.execute("SELECT id, join_code, owner_id FROM courses WHERE join_code IS NOT NULL AND join_code != ''").fetchall():
            if not con.execute("SELECT 1 FROM course_join_codes WHERE code=?", (c["join_code"].upper(),)).fetchone():
                con.execute("INSERT INTO course_join_codes(course_id, code, note, created_by, created_at) VALUES (?,?,?,?,?)",
                            (c["id"], c["join_code"].upper(), "", c["owner_id"], int(time.time())))
            con.execute("UPDATE courses SET join_code=NULL WHERE id=?", (c["id"],))
        if "deleted" not in _columns(con, "messages"):
            con.execute("ALTER TABLE messages ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0")
        if "course_id" not in _columns(con, "rotations"):
            con.execute("ALTER TABLE rotations ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL")
        if "course_id" not in _columns(con, "systems"):
            con.execute("ALTER TABLE systems ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE")
        con.execute("CREATE INDEX IF NOT EXISTS idx_systems_course ON systems(course_id, position)")
        # Notes, guidelines and videos can belong to the whole course (no subtopic). course_id is kept
        # filled for every row by triggers, so "everything in this course" is one simple query.
        for table in ("notes", "resources", "videos"):
            if "course_id" not in _columns(con, table):
                con.execute(f"ALTER TABLE {table} ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE")
                con.execute(f"UPDATE {table} SET course_id=(SELECT course_id FROM systems s WHERE s.id={table}.system_id) "
                            "WHERE system_id IS NOT NULL")
            con.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_course ON {table}(course_id)")
            con.execute(f"""CREATE TRIGGER IF NOT EXISTS trg_{table}_course AFTER INSERT ON {table}
                WHEN NEW.system_id IS NOT NULL BEGIN
                  UPDATE {table} SET course_id=(SELECT course_id FROM systems WHERE id=NEW.system_id) WHERE id=NEW.id;
                END""")
            con.execute(f"""CREATE TRIGGER IF NOT EXISTS trg_{table}_course_upd AFTER UPDATE OF system_id ON {table}
                WHEN NEW.system_id IS NOT NULL BEGIN
                  UPDATE {table} SET course_id=(SELECT course_id FROM systems WHERE id=NEW.system_id) WHERE id=NEW.id;
                END""")
        con.execute("""CREATE TRIGGER IF NOT EXISTS trg_systems_course_materials AFTER UPDATE OF course_id ON systems BEGIN
              UPDATE notes SET course_id=NEW.course_id WHERE system_id=NEW.id;
              UPDATE resources SET course_id=NEW.course_id WHERE system_id=NEW.id;
              UPDATE videos SET course_id=NEW.course_id WHERE system_id=NEW.id;
            END""")
        row = con.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
        version = int(row["value"]) if row else SCHEMA_VERSION
        if version < 2:
            _migrate_v2(con)
        if version < 3 and get_meta(con, "site_site_name") == "MedStudy":
            set_meta(con, "site_site_name", "CoMed")  # app renamed
        if version < 4:
            # Leaderboards become opt-out: everyone shares unless they turn it off.
            con.execute("UPDATE course_members SET share_progress=1")
            # Sign-up becomes invite-only by default now that the app is on a public domain.
            if get_meta(con, "site_registration") is None:
                set_meta(con, "site_registration", "closed" if get_meta(con, "site_allow_registration") == "0" else "invite")
        if version < 5:
            from .migrate_v5 import migrate
            migrate(con)
        if version < 6:
            from .migrate_v5 import migrate_v6
            migrate_v6(con)
        if version < 7:
            from .quiz_seed import migrate_v7
            migrate_v7(con)
        set_meta(con, "schema_version", SCHEMA_VERSION)
        con.commit()
    finally:
        con.close()


def _columns(con, table) -> set:
    return {r[1] for r in con.execute(f"PRAGMA table_info({table})")}


def _migrate_v2(con):
    """v1 had one shared set of systems. Move them into a featured course every user is enrolled in."""
    orphans = con.execute("SELECT COUNT(*) FROM systems WHERE course_id IS NULL").fetchone()[0]
    if not orphans:
        return
    admin = con.execute("SELECT id FROM users WHERE is_admin=1 ORDER BY id LIMIT 1").fetchone()
    t = now()
    cid = con.execute(
        "INSERT INTO courses(title, description, icon, color, owner_id, visibility, auto_enroll, created_at, updated_at)"
        " VALUES (?,?,?,?,?, 'featured', 1, ?, ?)",
        ("Kurikulum Koas", "Kurikulum klinis bersama untuk semua pengguna.", "🩺", "#0E6B66",
         admin["id"] if admin else None, t, t),
    ).lastrowid
    con.execute("UPDATE systems SET course_id=? WHERE course_id IS NULL", (cid,))
    con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at) SELECT id, ?, ? FROM users", (cid, t))


def get_meta(con, key, default=None):
    row = con.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def set_meta(con, key, value):
    con.execute(
        "INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, str(value)),
    )


def row_to_dict(row):
    return dict(row) if row is not None else None


def rows_to_list(rows):
    return [dict(r) for r in rows]


def loads(s, default=None):
    try:
        return json.loads(s) if s else default
    except (TypeError, ValueError):
        return default
