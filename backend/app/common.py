"""Shared constants and helpers: categories, user settings, auth, search index, time."""
import hashlib
import html
import json
import os
import re
import secrets
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException, Request

from .db import get_db, loads, now

# ---------------------------------------------------------------- categories
# Order = learning priority inside a topic. Physiology is deliberately last.
CATEGORIES = ["definition", "clinical", "investigation", "treatment", "redflag", "other", "physiology"]
CATEGORY_PRIORITY = {c: i for i, c in enumerate(CATEGORIES)}

CATEGORY_ALIASES = {
    "definition": ["definition", "definisi", "kriteria", "criteria", "klasifikasi", "classification", "dx", "diagnosis"],
    "clinical": ["clinical", "klinis", "gejala", "manifestasi", "presentation", "symptom", "sign", "anamnesis"],
    "investigation": ["investigation", "penunjang", "pemeriksaan", "lab", "imaging", "radiolog", "workup", "test", "ekg", "ecg"],
    "treatment": ["treatment", "tatalaksana", "terapi", "therapy", "management", "tx", "obat", "drug", "pharm", "farmako"],
    "redflag": ["redflag", "red flag", "red_flag", "red-flag", "tanda bahaya", "bahaya", "warning", "emergency", "kegawat", "rujuk"],
    "physiology": ["physiology", "fisiologi", "patofisiologi", "pathophysiology", "anatomi", "anatomy", "biochem", "biokimia", "histolog"],
    "other": ["other", "lainnya", "lain", "misc"],
}


def normalize_category(value, default="other"):
    if not value:
        return default
    v = str(value).strip().lower()
    if v in CATEGORIES:
        return v
    for cat, aliases in CATEGORY_ALIASES.items():
        if v in aliases:
            return cat
    for cat, aliases in CATEGORY_ALIASES.items():
        if any(a in v for a in aliases):
            return cat
    return default


def infer_category_from_tags(tags: str, default="other"):
    t = (tags or "").lower()
    if not t.strip():
        return default
    for cat in ["redflag", "treatment", "investigation", "definition", "clinical", "physiology"]:
        if any(a in t for a in CATEGORY_ALIASES[cat]):
            return cat
    return default


# ---------------------------------------------------------------- settings
# Cards someone can put on Home (frontend: src/components/HomeWidgets.jsx). The first five are the default set.
HOME_WIDGETS = ("focus", "next_quiz", "continue", "quick_drills", "week",
                "goal", "streak", "forecast", "retention", "time", "quiz_stars", "rank", "heatmap", "mastery")
HOME_DEFAULT = HOME_WIDGETS[:5]

DEFAULT_SETTINGS = {
    "batch_size": 7,  # cards per "study from zero" batch
    "daily_new_limit": 30,
    "daily_review_limit": 500,
    "desired_retention": 0.9,
    "lock_progression": True,
    "physiology_last": True,
    "shuffle_quiz": True,
    "theme": "light",
    "timezone": os.environ.get("TZ", "Asia/Jakarta") or "Asia/Jakarta",
    "day_start_hour": 4,
    "daily_goal": 50,
    "active_course_id": 0,
    "accent": "teal",  # preset accent colour for the default theme
    "custom_theme_id": 0,  # admin-made theme (0 = built-in)
    "share_progress_default": True,  # leaderboards are opt-out
    # notifications (times are the person's own local time)
    "notify_reminder": True,
    "reminder_time": "19:00",
    "notify_streak": True,
    "streak_time": "21:00",
    "notify_milestones": True,
    "notify_social": True,
    # focus: courses pushed to the top of Home and first in mixed study sessions
    "focus_course_ids": [],
    "focus_bundle_id": 0,
    # Home: which cards show under "Cards due now", in order ([] = the default set)
    "home_widgets": [],
    "swipe_rate": True,  # touchscreens: swipe the card to answer
    "skdi_first": True,  # roadmaps and Learn go SKDI 4 → 3A/3B → 2 → 1 (study rule)
}

# ---------------------------------------------------------------- SKDI (Standar Kompetensi Dokter Indonesia)
SKDI_LEVELS = ("4A", "4B", "3A", "3B", "2", "1")
_SKDI_RE = re.compile(r"(?i)(?:skdi[\s:_\-]*)?\b([1-4])\s*([ab])?\b")


def parse_skdi(value) -> str | None:
    """'4', '4a', 'SKDI 3B', 'skdi::4A', 'SKDI-2' → '4A', '4A', '3B', '4A', '2'. Anything else → None."""
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    m = _SKDI_RE.search(s)
    if not m:
        return None
    n, sub = m.group(1), (m.group(2) or "").upper()
    if n in ("1", "2"):
        return n
    return n + (sub or "A")


def skdi_from_tags(tags: str) -> str | None:
    """Highest SKDI level named in a card's tags (e.g. 'SKDI::4A', 'skdi-3b'), if any."""
    best = None
    for tok in re.split(r"[\s,;]+", tags or ""):
        if "skdi" in tok.lower():
            lv = parse_skdi(tok)
            if lv and (best is None or skdi_rank(lv) < skdi_rank(best)):
                best = lv
    return best


def skdi_rank(level) -> int:
    """Lower comes first: 4A/4B → 0, 3A/3B → 1, 2 and 1 → 2, none → 3."""
    if not level:
        return 3
    return {"4": 0, "3": 1, "2": 2, "1": 2}.get(str(level)[0], 3)

# How studying works is the same for everyone and set by admins (Admin → Site → Study rules).
STUDY_RULE_KEYS = ("batch_size", "daily_review_limit", "desired_retention", "lock_progression",
                   "physiology_last", "shuffle_quiz", "day_start_hour", "skdi_first")
_rules_cache: dict = {}


def study_rules() -> dict:
    if "v" not in _rules_cache:
        from .db import connect, get_meta
        con = connect()
        try:
            raw = loads(get_meta(con, "site_study_rules"), {}) or {}
        finally:
            con.close()
        _rules_cache["v"] = clean_settings(raw, keys=STUDY_RULE_KEYS)
    return {k: _rules_cache["v"].get(k, DEFAULT_SETTINGS[k]) for k in STUDY_RULE_KEYS}


def save_study_rules(con, incoming: dict) -> dict:
    from .db import set_meta
    rules = {**study_rules(), **clean_settings(incoming, keys=STUDY_RULE_KEYS)}
    set_meta(con, "site_study_rules", dumps(rules))
    _rules_cache["v"] = rules
    return rules


def user_settings(user) -> dict:
    s = dict(DEFAULT_SETTINGS)
    s.update(loads(user["settings"], {}) or {})
    s.update(study_rules())
    return s


def clean_settings(incoming: dict, keys=None) -> dict:
    """keys=None: what a person may set for themselves (study rules are left out)."""
    out = {}
    for k, default in DEFAULT_SETTINGS.items():
        if k not in incoming:
            continue
        if (keys is None and k in STUDY_RULE_KEYS) or (keys is not None and k not in keys):
            continue
        v = incoming[k]
        if k == "home_widgets":
            if isinstance(v, list):
                out[k] = [w for i, w in enumerate(v) if isinstance(w, str) and w in HOME_WIDGETS and w not in v[:i]][:30]
            continue
        if isinstance(default, list):
            continue  # set through their own endpoints (e.g. /api/focus)
        try:
            if isinstance(default, bool):
                out[k] = bool(v)
            elif isinstance(default, int):
                out[k] = int(v)
            elif isinstance(default, float):
                out[k] = float(v)
            else:
                out[k] = str(v)
        except (TypeError, ValueError):
            continue
    if "batch_size" in out:
        out["batch_size"] = max(2, min(30, out["batch_size"]))
    if "desired_retention" in out:
        out["desired_retention"] = max(0.7, min(0.99, out["desired_retention"]))
    if "day_start_hour" in out:
        out["day_start_hour"] = max(0, min(12, out["day_start_hour"]))
    if "daily_review_limit" in out:
        out["daily_review_limit"] = max(10, min(5000, out["daily_review_limit"]))
    if "timezone" in out:
        try:
            ZoneInfo(out["timezone"])
        except Exception:
            out.pop("timezone")
    for k in ("reminder_time", "streak_time"):
        if k in out and not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", out[k]):
            out.pop(k)
    return out


# ---------------------------------------------------------------- time
def user_tz(settings):
    try:
        return ZoneInfo(settings.get("timezone") or "Asia/Jakarta")
    except Exception:
        return ZoneInfo("UTC")


def day_start_ts(settings, days_ago=0) -> int:
    """Epoch seconds of the start of the user's study day (rolls over at day_start_hour)."""
    tz = user_tz(settings)
    hour = int(settings.get("day_start_hour", 4))
    local = datetime.now(tz)
    start = local.replace(hour=hour, minute=0, second=0, microsecond=0)
    if local < start:
        start -= timedelta(days=1)
    start -= timedelta(days=days_ago)
    return int(start.timestamp())


def study_date(ts: int, settings) -> str:
    tz = user_tz(settings)
    hour = int(settings.get("day_start_hour", 4))
    d = datetime.fromtimestamp(ts, tz) - timedelta(hours=hour)
    return d.date().isoformat()


def study_date_sql(col: str, settings) -> str:
    """SQL for study_date(): the local calendar day minus the day-start hour (fixed UTC offset of now)."""
    off = int(datetime.now(user_tz(settings)).utcoffset().total_seconds()) - 3600 * int(settings.get("day_start_hour", 4))
    return f"date({col} + {off}, 'unixepoch')"


def today_date(settings) -> str:
    return study_date(now(), settings)


# ---------------------------------------------------------------- auth
SESSION_COOKIE = "ms_session"
SESSION_DAYS = 60


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt_hex, digest_hex = stored.split("$")
        if algo != "scrypt":
            return False
        digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1, dklen=32)
        return secrets.compare_digest(digest.hex(), digest_hex)
    except Exception:
        return False


def token_hash(token: str) -> str:
    """Sessions are stored as SHA-256 of the cookie value, so a copy of the database can't log anyone in."""
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(con, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    con.execute(
        "INSERT INTO sessions(token, user_id, created_at, expires_at) VALUES (?,?,?,?)",
        (token_hash(token), user_id, now(), now() + SESSION_DAYS * 86400),
    )
    return token


def get_current_user(request: Request, con=Depends(get_db, scope="function")):
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(401, "not_authenticated")
    row = con.execute(
        "SELECT u.*, s.view_as_user AS view_as_user FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token=? AND s.expires_at > ?",
        (token_hash(token), now()),
    ).fetchone()
    if not row:
        raise HTTPException(401, "not_authenticated")
    if row["is_admin"] and row["view_as_user"]:
        # "User view": an admin previewing the app. Everything treats them as a regular member
        # until they switch back; only the switch itself checks real_admin.
        u = dict(row)
        u.update(is_admin=0, can_edit=0, real_admin=1)
        return u
    return row


def require_editor(user=Depends(get_current_user)):
    if not (user["can_edit"] or user["is_admin"]):
        raise HTTPException(403, "forbidden")
    return user


def require_admin(user=Depends(get_current_user)):
    if not user["is_admin"]:
        raise HTTPException(403, "forbidden")
    return user


EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")


def clean_email(con, raw: str | None, user_id: int | None = None, required: bool = True) -> str | None:
    """Lower-cased, checked email, or None when optional and empty. Raises 400 with a code."""
    e = (raw or "").strip().lower()
    if not e:
        if required:
            raise HTTPException(400, "email_required")
        return None
    if len(e) > 254 or not EMAIL_RE.match(e):
        raise HTTPException(400, "invalid_email")
    row = con.execute("SELECT id FROM users WHERE email=? COLLATE NOCASE", (e,)).fetchone()
    if row and row["id"] != user_id:
        raise HTTPException(400, "email_taken")
    return e


def _get(row, key, default=None):
    try:
        return row[key]
    except (IndexError, KeyError):
        return default


# Role tags (Preklinik, Dokter Muda, Dokter, …) live in the stage_tags table; admins rename, add and remove them.
STAGE_COLORS = ("blue", "rose", "green", "amber", "purple", "teal", "gray")


def stage_tags(con) -> list[dict]:
    return [dict(r) for r in con.execute("SELECT key, name_en, name_id, color FROM stage_tags ORDER BY position, id")]


def clean_stage(con, v):
    """'' or None clears the tag; anything else must be an existing tag's key."""
    if not v:
        return None
    if not con.execute("SELECT 1 FROM stage_tags WHERE key=?", (v,)).fetchone():
        from fastapi import HTTPException
        raise HTTPException(400, "invalid_stage")
    return v


def public_user(user) -> dict:
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"] or user["username"],
        "is_admin": bool(user["is_admin"]),
        "can_edit": bool(user["can_edit"] or user["is_admin"]),
        "viewing_as_user": bool(_get(user, "real_admin")),
        "email": _get(user, "email") or "",
        "stage": _get(user, "stage"),
        "needs_email": not _get(user, "email"),
        "lang": user["lang"],
        "settings": user_settings(user),
        "avatar": user["avatar"], "banner": user["banner"], "banner_color": user["banner_color"] or "teal",
        "bio": user["bio"] or "", "status_mode": user["status_mode"] or "auto",
        "status_visibility": user["status_visibility"] or "everyone", "message_privacy": user["message_privacy"] or "everyone",
    }


# ---------------------------------------------------------------- text / search
TAG_RE = re.compile(r"<[^>]+>")
CLOZE_STRIP_RE = re.compile(r"{{c\d+::(.*?)(?:::[^}]*)?}}", re.S)


def strip_html(s: str) -> str:
    if not s:
        return ""
    s = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", " ", s)
    s = TAG_RE.sub(" ", s)
    s = html.unescape(s)
    s = CLOZE_STRIP_RE.sub(r"\1", s)
    s = re.sub(r"\[sound:[^\]]+\]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def strip_markdown(s: str) -> str:
    if not s:
        return ""
    s = CLOZE_STRIP_RE.sub(r"\1", s)
    s = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"[*_`~]+", "", s)
    s = re.sub(r"(?m)^\s*[-+]\s+", " ", s)
    s = re.sub(r"[#>|]+", " ", s)
    return strip_html(s)


def card_plain(card) -> tuple[str, str]:
    if card["format"] == "html":
        return strip_html(card["front"]), strip_html(card["back"])
    return strip_markdown(card["front"]), strip_markdown(card["back"] + " " + (card["extra"] or ""))


def index_item(con, kind: str, ref_id: int, title: str, body: str):
    con.execute("DELETE FROM search_index WHERE kind=? AND ref_id=?", (kind, ref_id))
    con.execute(
        "INSERT INTO search_index(kind, ref_id, title, body) VALUES (?,?,?,?)",
        (kind, ref_id, (title or "")[:500], (body or "")[:20000]),
    )


def unindex_item(con, kind: str, ref_id: int):
    con.execute("DELETE FROM search_index WHERE kind=? AND ref_id=?", (kind, ref_id))


def index_card(con, card):
    f, b = card_plain(card)
    index_item(con, "card", card["id"], f, b + " " + (card["tags"] or ""))


def rebuild_search_index(con):
    con.execute("DELETE FROM search_index")
    for c in con.execute("SELECT * FROM cards"):
        index_card(con, c)
    for n in con.execute("SELECT * FROM notes"):
        index_item(con, "note", n["id"], n["title"] or "", strip_markdown(n["body"]))
    for t in con.execute("SELECT * FROM topics"):
        index_item(con, "topic", t["id"], t["name"] + " " + (t["name_en"] or ""), t["description"] or "")
    for r in con.execute("SELECT * FROM resources"):
        index_item(con, "resource", r["id"], r["title"], f"{r['organization'] or ''} {r['description'] or ''}")
    for v in con.execute("SELECT * FROM videos"):
        index_item(con, "video", v["id"], v["title"], f"{v['channel'] or ''} {v['description'] or ''}")


def fts_query(q: str) -> str:
    words = re.findall(r"[\w\-]+", q, flags=re.UNICODE)
    words = [w.replace('"', "") for w in words if w.strip("-")]
    if not words:
        return ""
    return " ".join(f'"{w}"*' for w in words[:8])


def skdi_sorted(rows, unit_key="unit"):
    """Stable SKDI order: 4 → 3A/3B → 2 → 1 → none, inside each section (unit), sections keep their order."""
    units: dict[str, int] = {}
    for r in rows:
        units.setdefault((r[unit_key] if unit_key else "") or "", len(units))
    return sorted(rows, key=lambda r: (units[(r[unit_key] if unit_key else "") or ""], skdi_rank(r["skdi"]), r["position"], r["id"]))


def skdi_place(con, table: str, where: str, args: tuple, item_id: int, unit_key: str | None = "unit"):
    """Move one row (topic or quiz topic) to its SKDI slot among the others, keeping everyone else's
    order: right after the last row of the same section with the same or a higher level."""
    rows = con.execute(f"SELECT * FROM {table} WHERE {where} ORDER BY position, id", args).fetchall()
    me = next((r for r in rows if r["id"] == item_id), None)
    if not me:
        return
    others = [r for r in rows if r["id"] != item_id]
    unit = (me[unit_key] if unit_key else "") or ""
    same = [i for i, r in enumerate(others) if ((r[unit_key] if unit_key else "") or "") == unit]
    rank = skdi_rank(me["skdi"])
    if not same:
        at = len(others)
    else:
        before = [i for i in same if skdi_rank(others[i]["skdi"]) <= rank]
        at = before[-1] + 1 if before else same[0]
    ids = [r["id"] for r in others]
    ids.insert(at, item_id)
    for pos, rid in enumerate(ids):
        con.execute(f"UPDATE {table} SET position=? WHERE id=?", (pos, rid))


def next_position(con, table: str, where: str, args: tuple) -> int:
    row = con.execute(f"SELECT COALESCE(MAX(position), -1) + 1 AS p FROM {table} WHERE {where}", args).fetchone()
    return int(row["p"])


def dumps(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)
