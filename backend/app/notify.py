"""Notifications: in-app inbox, Web Push to phones/desktops, and the scheduler that sends study
reminders and streak alerts in each person's own time zone.

Web Push needs HTTPS (or localhost). VAPID keys are created on first start and kept in the database.
"""
import json
import logging
import threading
import zlib
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from .common import day_start_ts, today_date, user_settings
from .db import connect, get_meta, now, set_meta
from .notify_copy import MILESTONES, pick

log = logging.getLogger("comed.notify")
_lock = threading.Lock()


# ------------------------------------------------------------------ VAPID keys
def vapid_keys(con) -> tuple[str, str]:
    """(private PEM, public key as base64url) — generated once."""
    pem, pub = get_meta(con, "vapid_private_pem"), get_meta(con, "vapid_public")
    if pem and pub:
        return pem, pub
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    raw = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    pub = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    set_meta(con, "vapid_private_pem", pem)
    set_meta(con, "vapid_public", pub)
    return pem, pub


def _contact(con) -> str:
    url = get_meta(con, "site_public_url") or get_meta(con, "push_contact") or ""
    return url if url.startswith("https://") else "mailto:noreply@example.com"


# ------------------------------------------------------------------ sending
def _send_push_now(user_id: int, payload: dict) -> dict:
    try:
        from py_vapid import Vapid
        from pywebpush import WebPushException, webpush
    except ImportError:  # dependency missing: in-app only
        return {"sent": 0, "failed": 0, "error": "push_unavailable"}
    con = connect()
    sent = failed = 0
    try:
        pem, _ = vapid_keys(con)
        vapid = Vapid.from_pem(pem.encode())
        claims = {"sub": _contact(con)}
        subs = con.execute("SELECT * FROM push_subscriptions WHERE user_id=?", (user_id,)).fetchall()
        data = json.dumps(payload)
        for s in subs:
            try:
                webpush({"endpoint": s["endpoint"], "keys": {"p256dh": s["p256dh"], "auth": s["auth"]}},
                        data=data, vapid_private_key=vapid, vapid_claims=dict(claims), ttl=6 * 3600, timeout=10)
                con.execute("UPDATE push_subscriptions SET last_ok=? WHERE id=?", (now(), s["id"]))
                sent += 1
            except WebPushException as e:
                code = getattr(e.response, "status_code", None)
                if code in (404, 410):  # subscription expired or revoked on the device
                    con.execute("DELETE FROM push_subscriptions WHERE id=?", (s["id"],))
                log.warning("push failed for user %s: %s", user_id, code or e)
                failed += 1
            except Exception as e:  # network trouble etc. — never break the caller
                log.warning("push error for user %s: %s", user_id, e)
                failed += 1
        con.commit()
    finally:
        con.close()
    return {"sent": sent, "failed": failed}


def send_push_async(user_id: int, payload: dict):
    threading.Thread(target=_send_push_now, args=(user_id, payload), daemon=True).start()


def _seed(user_id: int, day: str, kind: str) -> int:
    return zlib.crc32(f"{user_id}:{day}:{kind}".encode())


def notify(con, user, kind: str, url: str = "/", push: bool = True, seed_day: str | None = None, **fmt) -> dict:
    """Store an in-app notification and (optionally) push it to the person's devices."""
    lang = user["lang"] if user["lang"] in ("id", "en") else "id"
    day = seed_day or date.today().isoformat()
    title, body = pick(lang, kind, _seed(user["id"], day, kind), **fmt)
    con.execute("INSERT INTO notifications(user_id, kind, title, body, url, created_at) VALUES (?,?,?,?,?,?)",
                (user["id"], kind, title, body, url, now()))
    try:
        dnd = user["status_mode"] == "dnd"
    except (IndexError, KeyError):
        dnd = False
    if push and not dnd:  # Do not disturb: keep it in the inbox, skip the phone pop-up
        send_push_async(user["id"], {
            "title": title, "body": body, "url": url, "tag": kind,
            "icon": "/icon-192.png", "badge": "/badge-96.png",
            "actions": [{"action": "open", "title": "Belajar sekarang" if lang == "id" else "Study now"}]
            if kind.startswith(("reminder", "streak")) else [],
        })
    return {"title": title, "body": body}


# ------------------------------------------------------------------ streaks
def _activity(con, user_id, settings, days=60) -> dict:
    from .routers.study import _activity_days
    return _activity_days(con, user_id, settings, now() - days * 86400)


def streak_event_after_answer(con, user, had_activity_today: bool):
    """Called after an answer. On the first answer of a study day the streak grows: return the
    celebration for the end-of-session screen and push a milestone if one was reached."""
    if had_activity_today:
        return None
    from .routers.study import _streak
    settings = user_settings(user)
    streak, longest = _streak(set(_activity(con, user["id"], settings, 400)), settings)
    con.execute("INSERT INTO notify_state(user_id, missed, paused) VALUES (?,0,0) "
                "ON CONFLICT(user_id) DO UPDATE SET missed=0, paused=0", (user["id"],))
    lang = user["lang"] if user["lang"] in ("id", "en") else "id"
    day = today_date(settings)
    kind = "celebrate_first" if streak <= 1 else "celebrate"
    title, body = pick(lang, kind, _seed(user["id"], day, kind), streak=streak)
    milestone = streak in MILESTONES or (streak > 365 and streak % 100 == 0)
    if milestone and settings.get("notify_milestones", True):
        notify(con, user, "milestone", url="/stats", streak=streak, seed_day=day)
    return {"streak": streak, "longest": longest, "milestone": milestone, "title": title, "body": body}


# ------------------------------------------------------------------ scheduler
def _local_now(settings) -> datetime:
    try:
        tz = ZoneInfo(settings.get("timezone") or "Asia/Jakarta")
    except Exception:
        tz = ZoneInfo("Asia/Jakarta")
    return datetime.now(tz)


def _claim(con, user_id: int, column: str, day: str) -> bool:
    """Mark today's reminder as sent; False if it already was (safe with several workers)."""
    con.execute("INSERT OR IGNORE INTO notify_state(user_id) VALUES (?)", (user_id,))
    cur = con.execute(f"UPDATE notify_state SET {column}=? WHERE user_id=? AND ({column} IS NULL OR {column}!=?)",
                      (day, user_id, day))
    return cur.rowcount == 1


def reminder_context(con, user, settings) -> dict:
    """Due cards and the next topic, for the wording of reminders and the Home nudge."""
    from .routers.study import scoped_cards
    due = con.execute(
        "SELECT COUNT(*) FROM card_progress WHERE user_id=? AND state IN ('learning','review','relearning') "
        "AND suspended=0 AND due<=? AND " + scoped_cards(con, user), (user["id"], day_start_ts(settings) + 86400)).fetchone()[0]
    topic = None
    if not due:
        from .progress import next_topic, system_path
        from .routers.study import _ordered_system_ids
        for sid in _ordered_system_ids(con, user)[:40]:  # focused courses first
            nt = next_topic(system_path(con, user, sid))
            if nt:
                topic = nt["name"]
                break
    return {"due": due, "topic": topic}


def tick(force_time: datetime | None = None):
    """One pass over everyone: send what's due. Runs every minute."""
    if not _lock.acquire(blocking=False):
        return
    con = connect()
    try:
        from .routers.study import _streak
        for u in con.execute("SELECT * FROM users").fetchall():
            settings = user_settings(u)
            want_rem = settings.get("notify_reminder", True)
            want_risk = settings.get("notify_streak", True)
            if not (want_rem or want_risk):
                continue
            local = force_time or _local_now(settings)
            hm = local.strftime("%H:%M")
            day = today_date(settings)
            activity = _activity(con, u["id"], settings, 400)
            if day in activity:
                continue  # studied today: nothing to nag about
            st = con.execute("SELECT * FROM notify_state WHERE user_id=?", (u["id"],)).fetchone()
            paused = bool(st and st["paused"])
            streak, _ = _streak(set(activity), settings)
            rem_time = settings.get("reminder_time") or "19:00"
            risk_time = settings.get("streak_time") or "21:00"
            if want_rem and not paused and hm >= rem_time and _claim(con, u["id"], "reminder_date", day):
                yesterday = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
                missed_before = st["missed"] if st and st["reminder_date"] == yesterday and yesterday not in activity else 0
                missed = (missed_before or 0) + 1
                con.execute("UPDATE notify_state SET missed=? WHERE user_id=?", (missed, u["id"]))
                if missed >= 5:
                    # Like Duolingo: after five ignored days, say so and stop until they study again.
                    con.execute("UPDATE notify_state SET paused=1 WHERE user_id=?", (u["id"],))
                    notify(con, u, "paused", url="/", seed_day=day)
                else:
                    ctx = reminder_context(con, u, settings)
                    kind = "reminder_due" if ctx["due"] else "reminder_new" if ctx["topic"] else "reminder_generic"
                    notify(con, u, kind, url="/study/review" if ctx["due"] else "/learn", seed_day=day,
                           due=ctx["due"], topic=ctx["topic"] or "", name=u["display_name"] or u["username"])
            if want_risk and not paused and streak > 0 and hm >= risk_time and _claim(con, u["id"], "risk_date", day):
                notify(con, u, "streak_risk", url="/study/review", seed_day=day, streak=streak)
            con.commit()
    except Exception:
        log.exception("notification tick failed")
    finally:
        con.close()
        _lock.release()


def home_nudge(con, user, settings, studied_today: bool, goal_met: bool, streak: int) -> dict | None:
    """What Kome says on the Home screen (same voice as the notifications)."""
    lang = user["lang"] if user["lang"] in ("id", "en") else "id"
    day = today_date(settings)
    if goal_met:
        kind, fmt = "goal_met", {}
    elif studied_today:
        return None
    else:
        local = _local_now(settings)
        ctx = reminder_context(con, user, settings)
        if streak > 0 and local.hour >= 18:
            kind, fmt = "streak_risk", {"streak": streak}
        elif ctx["due"]:
            kind, fmt = "reminder_due", {"due": ctx["due"]}
        elif ctx["topic"]:
            kind, fmt = "reminder_new", {"topic": ctx["topic"]}
        else:
            kind, fmt = "reminder_generic", {}
    title, body = pick(lang, kind, _seed(user["id"], day, kind), **fmt)
    return {"kind": kind, "title": title, "body": body}
