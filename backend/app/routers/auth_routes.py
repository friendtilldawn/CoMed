"""Authentication, profile/settings and user administration."""
import os
import secrets
import tempfile
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel
from starlette.background import BackgroundTask

from ..common import clean_email, clean_stage, stage_tags, token_hash
from ..common import (
    SESSION_COOKIE, SESSION_DAYS, clean_settings, create_session, dumps, get_current_user,
    hash_password, public_user, rebuild_search_index, require_admin, user_settings, verify_password,
)
from ..db import TMP_DIR, connect, get_db, get_meta, now, rows_to_list
from ..seed import seed_content

# registration: "open" (anyone), "invite" (needs a code from Admin → Invites), "closed".
# New accounts are always regular users; admins promote them in Admin → Users.
SITE_DEFAULTS = {"site_name": "CoMed", "registration": "invite", "leaderboards": "1", "default_lang": "id",
                 "default_theme": "light", "public_url": "", "community_order": "popular"}
INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I


def site_settings(con) -> dict:
    out = {}
    for k, v in SITE_DEFAULTS.items():
        val = get_meta(con, f"site_{k}", v)
        out[k] = val in ("1", "true", "True") if k == "leaderboards" else val
    if out["registration"] not in ("open", "invite", "closed"):
        out["registration"] = "invite"
    if out["default_theme"] not in ("light", "dark", "auto"):
        out["default_theme"] = "light"
    if out["community_order"] not in ("popular", "manual"):
        out["community_order"] = "popular"
    out["allow_registration"] = out["registration"] != "closed"  # kept for older clients
    out["stage_tags"] = stage_tags(con)
    return out


def new_user_settings(con) -> str:
    return dumps({"theme": site_settings(con)["default_theme"], "share_progress_default": True})


def check_invite(con, code: str):
    """Returns (invite_row, None) if usable, else (None, reason)."""
    code = (code or "").strip().upper().replace(" ", "")
    if not code:
        return None, "invite_required"
    inv = con.execute("SELECT * FROM signup_invites WHERE code=?", (code,)).fetchone()
    if not inv:
        return None, "invite_invalid"
    if inv["revoked"]:
        return None, "invite_revoked"
    if inv["expires_at"] and inv["expires_at"] < now():
        return None, "invite_expired"
    if inv["uses"] >= inv["max_uses"]:
        return None, "invite_used"
    return inv, None


def enroll_defaults(con, user_id):
    """New users join every featured course marked auto-enroll."""
    con.execute(
        "INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) "
        "SELECT ?, id, ?, 1 FROM courses WHERE visibility='featured' AND auto_enroll=1", (user_id, now()))

# A real scrypt hash of a random password: logging in as someone who doesn't exist costs the same time.
DUMMY_HASH = hash_password(secrets.token_hex(16))

router = APIRouter(prefix="/api")


def _set_cookie(response: Response, token: str, request: Request):
    secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(
        SESSION_COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=secure, path="/"
    )


class SetupIn(BaseModel):
    username: str
    password: str
    email: str = ""
    display_name: str = ""
    lang: str = "id"
    stage: str = ""
    seed_outline: bool = True
    seed_demo: bool = True


class LoginIn(BaseModel):
    username: str
    password: str


@router.get("/auth/status")
def auth_status(request: Request, con=Depends(get_db, scope="function")):
    count = con.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    user = None
    if count:
        try:
            user = public_user(get_current_user(request, con))
        except HTTPException:
            user = None
    return {"needs_setup": count == 0, "user": user, "site": site_settings(con)}


@router.post("/auth/setup")
def setup(data: SetupIn, request: Request, response: Response, con=Depends(get_db, scope="function")):
    if con.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
        raise HTTPException(400, "already_setup")
    if len(data.username.strip()) < 2 or len(data.password) < 6:
        raise HTTPException(400, "invalid_credentials_format")
    lang = data.lang if data.lang in ("id", "en") else "id"
    email = clean_email(con, data.email, required=False)
    cur = con.execute(
        "INSERT INTO users(username, password_hash, display_name, is_admin, can_edit, lang, settings, created_at, email)"
        " VALUES (?,?,?,1,1,?, '{}', ?, ?)",
        (data.username.strip(), hash_password(data.password), data.display_name.strip() or data.username.strip(), lang, now(), email),
    )
    con.execute("UPDATE users SET settings=?, stage=? WHERE id=?", (new_user_settings(con), clean_stage(con, data.stage), cur.lastrowid))
    seed_content(con, cur.lastrowid, outline=data.seed_outline, demo=data.seed_demo)
    rebuild_search_index(con)
    token = create_session(con, cur.lastrowid)
    _set_cookie(response, token, request)
    user = con.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()
    return {"user": public_user(user)}


class RegisterIn(BaseModel):
    username: str
    password: str
    email: str = ""
    display_name: str = ""
    lang: str = "id"
    invite: str = ""
    stage: str = ""


@router.get("/auth/invite/{code}")
def invite_status(code: str, request: Request, con=Depends(get_db, scope="function")):
    """Sign-up step 1 when joining needs a code. Throttled, so codes can't be guessed by trying many."""
    from ..throttle import check, client_ip, hit
    check("invite-check-ip", client_ip(request), limit=60, window=600)
    hit("invite-check-ip", client_ip(request))
    inv, reason = check_invite(con, code)
    return {"valid": inv is not None, "reason": reason, "registration": site_settings(con)["registration"]}


@router.post("/auth/register")
def register(data: RegisterIn, request: Request, response: Response, con=Depends(get_db, scope="function")):
    from ..throttle import check, client_ip, hit
    check("register-ip", client_ip(request), limit=10, window=3600)  # 10 sign-up attempts an hour per address
    hit("register-ip", client_ip(request))
    mode = site_settings(con)["registration"]
    if mode == "closed":
        raise HTTPException(403, "registration_closed")
    inv = None
    if mode == "invite" or data.invite.strip():
        inv, reason = check_invite(con, data.invite)
        if not inv:
            raise HTTPException(400, reason)
    if len(data.username.strip()) < 2 or len(data.password) < 6:
        raise HTTPException(400, "invalid_credentials_format")
    if con.execute("SELECT 1 FROM users WHERE username=?", (data.username.strip(),)).fetchone():
        raise HTTPException(400, "username_taken")
    email = clean_email(con, data.email)
    stage = clean_stage(con, data.stage)
    uid = con.execute(
        "INSERT INTO users(username, password_hash, display_name, is_admin, can_edit, lang, settings, created_at, email)"
        " VALUES (?,?,?,0,0,?,?,?,?)",
        (data.username.strip(), hash_password(data.password), data.display_name.strip() or data.username.strip(),
         data.lang if data.lang in ("id", "en") else "id", new_user_settings(con), now(), email),
    ).lastrowid
    if stage:
        con.execute("UPDATE users SET stage=? WHERE id=?", (stage, uid))
    if inv:
        # Atomic: only count the use if the invite still has room (protects against two sign-ups racing).
        cur = con.execute("UPDATE signup_invites SET uses=uses+1 WHERE id=? AND uses < max_uses AND revoked=0", (inv["id"],))
        if cur.rowcount != 1:
            raise HTTPException(400, "invite_used")
        con.execute("INSERT INTO invite_redemptions(invite_id, user_id, redeemed_at) VALUES (?,?,?)", (inv["id"], uid, now()))
    enroll_defaults(con, uid)
    token = create_session(con, uid)
    _set_cookie(response, token, request)
    return {"user": public_user(con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())}


@router.post("/auth/login")
def login(data: LoginIn, request: Request, response: Response, con=Depends(get_db, scope="function")):
    from ..throttle import check, clear, client_ip, hit
    name = data.username.strip()
    ip = client_ip(request)
    # 10 wrong passwords for one account (from anywhere) or 30 from one address: wait 15 minutes.
    check("login-user", name.lower(), limit=10, window=900)
    check("login-ip", ip, limit=30, window=900)
    user = con.execute("SELECT * FROM users WHERE username=?", (name,)).fetchone()
    if not user and "@" in name:  # sign in with email too
        user = con.execute("SELECT * FROM users WHERE email=? COLLATE NOCASE", (name.lower(),)).fetchone()
    ok = verify_password(data.password, user["password_hash"] if user else DUMMY_HASH)  # same work either way
    if not user or not ok:
        hit("login-user", name.lower())
        hit("login-ip", ip)
        raise HTTPException(401, "wrong_credentials")
    clear("login-user", name.lower())
    con.execute("DELETE FROM sessions WHERE expires_at < ?", (now(),))
    token = create_session(con, user["id"])
    _set_cookie(response, token, request)
    return {"user": public_user(user)}


@router.post("/auth/logout")
def logout(request: Request, response: Response, con=Depends(get_db, scope="function")):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        con.execute("DELETE FROM sessions WHERE token=?", (token_hash(token),))
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


class MeIn(BaseModel):
    email: str | None = None
    stage: str | None = None
    display_name: str | None = None
    lang: str | None = None
    settings: dict | None = None


@router.get("/me")
def me(user=Depends(get_current_user)):
    return public_user(user)


class ViewIn(BaseModel):
    as_user: bool


@router.post("/me/view")
def set_view(data: ViewIn, request: Request, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """Admins can preview CoMed as a regular member (this device only) and switch back."""
    real_admin = bool(user["is_admin"]) or bool(user["real_admin"] if "real_admin" in user.keys() else 0)
    if not real_admin:
        raise HTTPException(403, "forbidden")
    con.execute("UPDATE sessions SET view_as_user=? WHERE token=?",
                (1 if data.as_user else 0, token_hash(request.cookies.get(SESSION_COOKIE, ""))))
    con.commit()
    row = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    if data.as_user:
        u = dict(row)
        u.update(is_admin=0, can_edit=0, real_admin=1)
        return public_user(u)
    return public_user(row)


@router.patch("/me")
def update_me(data: MeIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.display_name is not None:
        con.execute("UPDATE users SET display_name=? WHERE id=?", (data.display_name.strip()[:60], user["id"]))
    if data.lang in ("id", "en"):
        con.execute("UPDATE users SET lang=? WHERE id=?", (data.lang, user["id"]))
    if data.settings is not None:
        s = user_settings(user)
        s.update(clean_settings(data.settings))
        con.execute("UPDATE users SET settings=? WHERE id=?", (dumps(s), user["id"]))
    if data.email is not None:
        con.execute("UPDATE users SET email=? WHERE id=?", (clean_email(con, data.email, user["id"]), user["id"]))
    if data.stage is not None:
        con.execute("UPDATE users SET stage=? WHERE id=?", (clean_stage(con, data.stage), user["id"]))
    row = dict(con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone())
    if "real_admin" in user.keys():  # still in "user view"
        row.update(is_admin=0, can_edit=0, real_admin=1)
    return public_user(row)


class PasswordIn(BaseModel):
    current: str
    new: str


@router.post("/me/password")
def change_password(data: PasswordIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if not verify_password(data.current, user["password_hash"]):
        raise HTTPException(400, "wrong_password")
    if len(data.new) < 6:
        raise HTTPException(400, "password_too_short")
    con.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(data.new), user["id"]))
    return {"ok": True}


# ------------------------------------------------------------------ admin
class UserIn(BaseModel):
    username: str | None = None
    email: str | None = None
    password: str | None = None
    display_name: str | None = None
    is_admin: bool | None = None
    can_edit: bool | None = None
    stage: str | None = None


@router.get("/users")
def list_users(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    rows = con.execute(
        "SELECT u.id, u.username, u.display_name, u.email, u.stage, u.is_admin, u.can_edit, u.created_at, "
        "(SELECT MAX(reviewed_at) FROM review_log l WHERE l.user_id=u.id) AS last_active, "
        "(SELECT COUNT(*) FROM review_log l WHERE l.user_id=u.id) AS reviews, "
        "(SELECT COUNT(*) FROM courses c WHERE c.owner_id=u.id) AS courses "
        "FROM users u ORDER BY u.id"
    ).fetchall()
    return rows_to_list(rows)


@router.post("/users")
def create_user(data: UserIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    if not data.username or len(data.username.strip()) < 2 or not data.password or len(data.password) < 6:
        raise HTTPException(400, "invalid_credentials_format")
    if con.execute("SELECT 1 FROM users WHERE username=?", (data.username.strip(),)).fetchone():
        raise HTTPException(400, "username_taken")
    email = clean_email(con, data.email, required=False)  # optional here; they're asked on first sign-in
    cur = con.execute(
        "INSERT INTO users(username, password_hash, display_name, is_admin, can_edit, lang, settings, created_at, email)"
        " VALUES (?,?,?,?,?,?, '{}', ?, ?)",
        (
            data.username.strip(), hash_password(data.password), (data.display_name or data.username).strip(),
            int(bool(data.is_admin)), int(bool(data.can_edit)), admin["lang"], now(), email,
        ),
    )
    con.execute("UPDATE users SET settings=? WHERE id=?", (new_user_settings(con), cur.lastrowid))
    enroll_defaults(con, cur.lastrowid)
    return {"id": cur.lastrowid}


@router.patch("/users/{user_id}")
def update_user(user_id: int, data: UserIn, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    if not con.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone():
        raise HTTPException(404, "not_found")
    if data.password:
        if len(data.password) < 6:
            raise HTTPException(400, "password_too_short")
        con.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(data.password), user_id))
        con.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
    if data.display_name is not None:
        con.execute("UPDATE users SET display_name=? WHERE id=?", (data.display_name.strip(), user_id))
    if data.email is not None:
        con.execute("UPDATE users SET email=? WHERE id=?", (clean_email(con, data.email, user_id, required=False), user_id))
    if data.is_admin is not None and user_id != admin["id"]:
        con.execute("UPDATE users SET is_admin=? WHERE id=?", (int(data.is_admin), user_id))
    if data.can_edit is not None:
        con.execute("UPDATE users SET can_edit=? WHERE id=?", (int(data.can_edit), user_id))
    if data.stage is not None:
        con.execute("UPDATE users SET stage=? WHERE id=?", (clean_stage(con, data.stage), user_id))
    return {"ok": True}


@router.delete("/users/{user_id}")
def delete_user(user_id: int, admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    if user_id == admin["id"]:
        raise HTTPException(400, "cannot_delete_self")
    # Shared courses survive (handed to the admin); private ones go with the account.
    con.execute("UPDATE courses SET owner_id=? WHERE owner_id=? AND visibility IN ('public','featured')", (admin["id"], user_id))
    from .content import _purge_search_for
    for (cid,) in con.execute("SELECT id FROM courses WHERE owner_id=? AND visibility='private'", (user_id,)).fetchall():
        _purge_search_for(con, "course", cid)
        con.execute("DELETE FROM courses WHERE id=?", (cid,))
    con.execute("DELETE FROM users WHERE id=?", (user_id,))
    return {"ok": True}


@router.get("/admin/backup")
def backup(admin=Depends(require_admin)):
    """Consistent snapshot of the SQLite database (media/PDFs live in /data/media and /data/files)."""
    fd, path = tempfile.mkstemp(suffix=".db", dir=TMP_DIR)
    os.close(fd)
    src = connect()
    dst = __import__("sqlite3").connect(path)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    name = f"comed-backup-{date.today().isoformat()}.db"
    return FileResponse(path, filename=name, media_type="application/octet-stream",
                        background=BackgroundTask(lambda: os.path.exists(path) and os.remove(path)))


@router.post("/admin/reindex")
def reindex(admin=Depends(require_admin), con=Depends(get_db, scope="function")):
    rebuild_search_index(con)
    return {"ok": True}
