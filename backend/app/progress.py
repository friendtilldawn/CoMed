"""Per-user progress aggregation and the roadmap (path/lock) logic."""
from .common import skdi_rank, user_settings
from .db import now
from .scheduler import MATURE_STABILITY

ZERO = {"total": 0, "new": 0, "learned": 0, "due": 0, "mature": 0, "clinical_total": 0, "clinical_new": 0}

STATS_SELECT = f"""
  COUNT(c.id) AS total,
  SUM(CASE WHEN p.card_id IS NULL OR p.state='new' THEN 1 ELSE 0 END) AS new,
  SUM(CASE WHEN p.state IN ('learning','review','relearning') THEN 1 ELSE 0 END) AS learned,
  SUM(CASE WHEN p.state IN ('learning','review','relearning') AND p.due <= :now THEN 1 ELSE 0 END) AS due,
  SUM(CASE WHEN p.state='review' AND p.stability >= {MATURE_STABILITY} THEN 1 ELSE 0 END) AS mature,
  SUM(CASE WHEN c.category != 'physiology' THEN 1 ELSE 0 END) AS clinical_total,
  SUM(CASE WHEN c.category != 'physiology' AND (p.card_id IS NULL OR p.state='new') THEN 1 ELSE 0 END) AS clinical_new
"""


def _clean(row) -> dict:
    d = dict(row)
    for k in ZERO:
        d[k] = int(d.get(k) or 0)
    return d


def topic_stats(con, user_id: int, system_id: int | None = None, topic_id: int | None = None) -> dict:
    where, args = "1=1", {"uid": user_id, "now": now()}
    if topic_id is not None:
        where, args["tid"] = "c.topic_id = :tid", topic_id
    elif system_id is not None:
        where, args["sid"] = "t.system_id = :sid", system_id
    rows = con.execute(
        f"""SELECT c.topic_id, {STATS_SELECT}
            FROM cards c JOIN topics t ON t.id = c.topic_id
            LEFT JOIN card_progress p ON p.card_id = c.id AND p.user_id = :uid
            WHERE {where} AND COALESCE(p.suspended, 0) = 0
            GROUP BY c.topic_id""",
        args,
    ).fetchall()
    return {r["topic_id"]: _clean(r) for r in rows}


def system_stats(con, user_id: int) -> dict:
    rows = con.execute(
        f"""SELECT t.system_id, {STATS_SELECT}
            FROM cards c JOIN topics t ON t.id = c.topic_id
            LEFT JOIN card_progress p ON p.card_id = c.id AND p.user_id = :uid
            WHERE COALESCE(p.suspended, 0) = 0
            GROUP BY t.system_id""",
        {"uid": user_id, "now": now()},
    ).fetchall()
    return {r["system_id"]: _clean(r) for r in rows}


def _criterion_met(st) -> bool:
    if st["total"] == 0:
        return False
    if st["clinical_total"] > 0:
        return st["clinical_new"] == 0
    return st["new"] == 0


def order_topics(topics, settings) -> list:
    """Roadmap order. With the SKDI rule on, topics go 4 → 3A/3B → 2 → 1 → unrated inside each unit
    (section heading); units keep their order and topics of the same level keep the editor's order."""
    if not settings.get("skdi_first", True):
        return list(topics)
    units: dict[str, int] = {}
    for t in topics:
        units.setdefault(t["unit"] or "", len(units))
    return sorted(topics, key=lambda t: (units[t["unit"] or ""], skdi_rank(t["skdi"]), t["position"], t["id"]))


def system_path(con, user, system_id: int) -> list[dict]:
    """Ordered topics with status: locked / available / in_progress / completed / mastered."""
    settings = user_settings(user)
    lock = bool(settings.get("lock_progression", True))
    topics = order_topics(con.execute(
        "SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (system_id,)
    ).fetchall(), settings)
    stats = topic_stats(con, user["id"], system_id=system_id)
    ut = {
        r["topic_id"]: r
        for r in con.execute(
            "SELECT * FROM user_topics WHERE user_id=? AND topic_id IN (SELECT id FROM topics WHERE system_id=?)",
            (user["id"], system_id),
        )
    }
    out = []
    prev_unlocked, prev_ok = True, True
    for i, t in enumerate(topics):
        st = stats.get(t["id"], dict(ZERO))
        u = ut.get(t["id"])
        completed = bool(u and u["completed_at"])
        if not completed and _criterion_met(st):
            completed = True
            con.execute(
                "INSERT INTO user_topics(user_id, topic_id, completed_at) VALUES (?,?,?) "
                "ON CONFLICT(user_id, topic_id) DO UPDATE SET completed_at=excluded.completed_at",
                (user["id"], t["id"], now()),
            )
        started = st["learned"] > 0 or bool(u and u["notes_read_at"])
        natural = i == 0 or (prev_unlocked and prev_ok)
        unlocked = (not lock) or natural or completed or started or bool(u and u["unlocked"])
        mastered = completed and st["total"] > 0 and st["mature"] / st["total"] >= 0.8
        if not unlocked:
            status = "locked"
        elif mastered:
            status = "mastered"
        elif completed:
            status = "completed"
        elif started:
            status = "in_progress"
        else:
            status = "available"
        d = dict(t)
        d.update(
            {
                "stats": st,
                "status": status,
                "unlocked": unlocked,
                "completed": completed,
                "notes_read": bool(u and u["notes_read_at"]),
                "progress": (st["learned"] / st["total"]) if st["total"] else (1.0 if completed else 0.0),
            }
        )
        out.append(d)
        prev_unlocked = unlocked
        prev_ok = completed or st["total"] == 0  # empty topics never block the path
    return out


def next_topic(path: list[dict]):
    for t in path:
        if t["unlocked"] and t["stats"]["new"] > 0 and t["kind"] != "physiology":
            return t
    for t in path:
        if t["unlocked"] and t["stats"]["new"] > 0:
            return t
    return None
