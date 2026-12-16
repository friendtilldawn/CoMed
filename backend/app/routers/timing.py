"""Active study time. The app counts time only while someone is actually doing something
(answering cards, scrolling a note, working a question) and stops counting 5 minutes after their
last action, so a phone left open on a card doesn't pile up hours. The server also refuses to
credit more time than has really passed since the last report from that account."""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..common import get_current_user, today_date, user_settings
from ..db import get_db, now
from ..perms import is_member

router = APIRouter(prefix="/api")

KINDS = ("cards", "reading", "questions")
MAX_PER_PING = 120  # the app reports every 30 s; this leaves room for a late report
IDLE_CAP = 300      # 5 minutes: shown to people as the rule


class TimeIn(BaseModel):
    seconds: int
    kind: str = "cards"
    course_id: int | None = None


@router.post("/time")
def add_time(data: TimeIn, user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    if data.kind not in KINDS:
        raise HTTPException(400, "invalid_kind")
    t = now()
    last = user["time_ping_at"]
    # Never more than the time that really passed since the last report (two open tabs don't count double).
    allowed = MAX_PER_PING if not last else max(0, min(MAX_PER_PING, t - last + 2))
    secs = max(0, min(int(data.seconds or 0), allowed))
    con.execute("UPDATE users SET time_ping_at=? WHERE id=?", (t, user["id"]))
    cid = data.course_id if data.course_id and is_member(con, user, data.course_id) else 0
    day = today_date(user_settings(user))
    if secs:
        con.execute("INSERT INTO study_time(user_id, day, course_id, kind, seconds) VALUES (?,?,?,?,?) "
                    "ON CONFLICT(user_id, day, course_id, kind) DO UPDATE SET seconds=seconds+excluded.seconds",
                    (user["id"], day, cid, data.kind, secs))
    today = con.execute("SELECT COALESCE(SUM(seconds),0) FROM study_time WHERE user_id=? AND day=?", (user["id"], day)).fetchone()[0]
    return {"credited": secs, "today": today}


def time_summary(con, user_id: int, settings) -> dict:
    today = date.fromisoformat(today_date(settings))
    week_start = (today - timedelta(days=today.weekday())).isoformat()
    month_ago = (today - timedelta(days=29)).isoformat()

    def total(since: str | None = None) -> int:
        q = "SELECT COALESCE(SUM(seconds),0) FROM study_time WHERE user_id=?"
        args = [user_id]
        if since:
            q += " AND day>=?"
            args.append(since)
        return con.execute(q, args).fetchone()[0]
    by_kind = {k: 0 for k in KINDS}
    for k, s in con.execute("SELECT kind, SUM(seconds) FROM study_time WHERE user_id=? AND day>=? GROUP BY kind", (user_id, week_start)):
        by_kind[k] = s
    days = {d: s for d, s in con.execute(
        "SELECT day, SUM(seconds) FROM study_time WHERE user_id=? AND day>=? GROUP BY day", (user_id, month_ago))}
    return {"today": total(today.isoformat()), "week": total(week_start), "all": total(), "week_by_kind": by_kind,
            "last_30_days": days, "idle_cap": IDLE_CAP}


@router.get("/time/summary")
def summary(user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    return time_summary(con, user["id"], user_settings(user))
