"""FSRS spaced-repetition wrapper (same algorithm family modern Anki uses)."""
import copy
from datetime import datetime, timezone

from fsrs import Card, Rating, Scheduler, State

STATE_NAMES = {State.Learning: "learning", State.Review: "review", State.Relearning: "relearning"}
MATURE_STABILITY = 21.0  # days; cards above this count as "mature"
LEECH_LAPSES = 8


def make_scheduler(settings, fuzz=True) -> Scheduler:
    return Scheduler(
        desired_retention=float(settings.get("desired_retention", 0.9)),
        maximum_interval=3650,
        enable_fuzzing=fuzz,
    )


def utcnow():
    return datetime.now(timezone.utc)


def card_from_progress(card_id: int, progress) -> Card:
    if progress is not None and progress["fsrs"]:
        try:
            return Card.from_json(progress["fsrs"])
        except Exception:
            pass
    return Card(card_id=card_id)


def preview_intervals(settings, card_id: int, progress) -> dict:
    """Seconds until next due for each of the 4 ratings (no fuzz, for button labels)."""
    sched = make_scheduler(settings, fuzz=False)
    base = card_from_progress(card_id, progress)
    now = utcnow()
    out = {}
    for r in (Rating.Again, Rating.Hard, Rating.Good, Rating.Easy):
        c, _ = sched.review_card(copy.deepcopy(base), r, review_datetime=now)
        out[int(r)] = max(0, int((c.due - now).total_seconds()))
    return out


def apply_review(settings, card_id: int, progress, rating: int):
    """Returns dict of new progress column values."""
    sched = make_scheduler(settings)
    card = card_from_progress(card_id, progress)
    prev_state = progress["state"] if progress is not None else "new"
    now = utcnow()
    new_card, _log = sched.review_card(card, Rating(int(rating)), review_datetime=now)
    lapses = int(progress["lapses"]) if progress is not None else 0
    if int(rating) == 1 and prev_state == "review":
        lapses += 1
    reps = (int(progress["reps"]) if progress is not None else 0) + 1
    return {
        "state": STATE_NAMES.get(new_card.state, "learning"),
        "due": int(new_card.due.timestamp()),
        "stability": new_card.stability,
        "difficulty": new_card.difficulty,
        "last_review": int(now.timestamp()),
        "reps": reps,
        "lapses": lapses,
        "fsrs": new_card.to_json(),
    }
