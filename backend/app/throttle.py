"""Small in-memory limits against guessing (passwords, join codes) and sign-up floods.
Per process; good enough for one container. Keys are hashed so nothing personal sits in memory as-is."""
import hashlib
import threading
import time

from fastapi import HTTPException, Request

_lock = threading.Lock()
_hits: dict[str, list[float]] = {}


def client_ip(request: Request) -> str:
    """The visitor's address. Behind TrueNAS / a reverse proxy the first X-Forwarded-For entry is the client."""
    fwd = request.headers.get("x-forwarded-for", "")
    ip = fwd.split(",")[0].strip() if fwd else ""
    return ip or (request.client.host if request.client else "?")


def _key(*parts) -> str:
    return hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:32]


def check(bucket: str, *who, limit: int, window: int):
    """Raise 429 if `who` already failed `limit` times in the last `window` seconds."""
    k = _key(bucket, *who)
    t = time.time()
    with _lock:
        recent = [x for x in _hits.get(k, []) if x > t - window]
        if recent:
            _hits[k] = recent
        else:
            _hits.pop(k, None)
        if len(recent) >= limit:
            retry = int(recent[0] + window - t) + 1
            raise HTTPException(429, {"code": "too_many_attempts", "detail": str(retry)}, headers={"Retry-After": str(retry)})


def hit(bucket: str, *who):
    """Count one failure (or one use, for plain rate limits)."""
    k = _key(bucket, *who)
    with _lock:
        _hits.setdefault(k, []).append(time.time())
        if len(_hits) > 50_000:  # never grow without bound
            cutoff = time.time() - 3600
            for kk in [kk for kk, v in _hits.items() if not v or v[-1] < cutoff]:
                _hits.pop(kk, None)


def clear(bucket: str, *who):
    with _lock:
        _hits.pop(_key(bucket, *who), None)
