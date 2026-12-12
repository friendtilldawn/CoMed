"""Notification inbox and Web Push subscriptions."""
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from ..common import get_current_user
from ..db import get_db, now, set_meta, get_meta
from ..notify import _send_push_now, notify, vapid_keys

router = APIRouter(prefix="/api")


@router.get("/notifications")
def inbox(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    rows = con.execute("SELECT id, kind, title, body, url, created_at, read_at FROM notifications WHERE user_id=? "
                       "ORDER BY id DESC LIMIT 60", (user["id"],)).fetchall()
    unread = con.execute("SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL", (user["id"],)).fetchone()[0]
    return {"items": [dict(r) for r in rows], "unread": unread}


@router.post("/notifications/read")
def mark_read(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL", (now(), user["id"]))
    # keep the inbox small
    con.execute("DELETE FROM notifications WHERE user_id=? AND id NOT IN "
                "(SELECT id FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 200)", (user["id"], user["id"]))
    return {"ok": True}


@router.get("/push/key")
def push_key(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    try:
        import pywebpush  # noqa: F401
        available = True
    except ImportError:
        available = False
    _, pub = vapid_keys(con)
    devices = con.execute("SELECT COUNT(*) FROM push_subscriptions WHERE user_id=?", (user["id"],)).fetchone()[0]
    return {"public_key": pub, "available": available, "devices": devices}


class SubIn(BaseModel):
    endpoint: str
    keys: dict


@router.post("/push/subscribe")
def subscribe(data: SubIn, request: Request, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    p256dh, auth = str(data.keys.get("p256dh", "")), str(data.keys.get("auth", ""))
    if not data.endpoint.startswith("https://") or not p256dh or not auth or len(data.endpoint) > 1000:
        raise HTTPException(400, "invalid_subscription")
    ua = (request.headers.get("user-agent") or "")[:200]
    con.execute(
        "INSERT INTO push_subscriptions(user_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?,?,?,?,?,?) "
        "ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, "
        "user_agent=excluded.user_agent", (user["id"], data.endpoint, p256dh, auth, ua, now()))
    # Remember an https address to put in the VAPID "contact" claim (Apple insists on a real one).
    origin = request.headers.get("origin") or ""
    if origin.startswith("https://") and not get_meta(con, "push_contact"):
        set_meta(con, "push_contact", origin)
    return {"ok": True}


class UnsubIn(BaseModel):
    endpoint: str


@router.post("/push/unsubscribe")
def unsubscribe(data: UnsubIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    con.execute("DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?", (data.endpoint, user["id"]))
    return {"ok": True}


@router.post("/push/test")
def push_test(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Puts a test notification in the inbox and sends it to this person's devices right away."""
    msg = notify(con, user, "test", url="/settings#notifications", push=False)
    con.commit()
    res = _send_push_now(user["id"], {"title": msg["title"], "body": msg["body"], "url": "/settings#notifications",
                                      "tag": "test", "icon": "/icon-192.png", "badge": "/badge-96.png"})
    return res
