"""The Replies page: every chat Bobot answers once, with one state, so the person sees what is new, what waits and what went out."""
import json
import time

from . import agents, store
from .ingest import teams

WAITING = ("waiting", "failed", "unsure", "sending")


def _state(chat: dict, draft: dict | None, last: dict | None) -> tuple[str, str] | None:
    """(group, state) of a chat. Groups: waiting, open (they wrote last, nothing is written), sent, aside (no reply needed)."""
    if draft and draft["status"] in WAITING:
        return "waiting", draft["status"]
    if last and last["me"]:
        return "sent", "sent" if draft and draft["status"] == "sent" and last["text"].strip() == draft["text"].strip() else "answered"
    if draft and (not last or draft["trigger_ts"] >= last["ts"]):
        return ("sent", draft["status"]) if draft["status"] in ("sent", "answered") else ("aside", draft["status"])
    return ("open", "none") if last else None


def _draft(chat: str) -> dict | None:
    return store.state().one("SELECT * FROM drafts WHERE chat=? AND status<>'replaced' ORDER BY trigger_ts DESC", chat)


def _row(c: dict) -> dict | None:
    kb, d = store.kb("teams"), _draft(c["id"])
    if c["policy"] == "ignore" and not (d and d["status"] in WAITING):
        return None
    last = kb.one("SELECT ts,who,me,text FROM messages WHERE chat=? ORDER BY ts DESC", c["id"])
    where = _state(c, d, last)
    if not where:
        return None
    # New: what others wrote after the person last answered there or opened it here
    new = kb.value("SELECT COUNT(*) FROM messages WHERE chat=?1 AND me=0 AND ts>MAX(?2,(SELECT COALESCE(MAX(ts),0) FROM messages WHERE chat=?1 AND me=1))", c["id"], c["looked_ts"])
    at = max(last["ts"] / 1000 if last else 0, d["updated"] if d and d["status"] == "sent" else 0)
    return {"chat": c["id"], "title": c["title"], "kind": c["kind"], "policy": c["policy"], "group": where[0], "state": where[1], "new": new, "at": at,
            "last": last and {**last, "text": last["text"][:200]}, "reply": d["text"][:200] if d and where[0] == "waiting" else ""}


def listed() -> list[dict]:
    rows = [r for c in store.state().all("SELECT * FROM chats WHERE kind<>'self'") if (r := _row(c))]
    return sorted(rows, key=lambda r: -r["at"])


def one(chat: dict) -> dict:
    row, d = _row(chat), _draft(chat["id"])
    earlier = store.state().all("SELECT id,status,text,updated FROM drafts WHERE chat=? AND status='sent' AND id<>? ORDER BY updated DESC LIMIT 10", chat["id"], d["id"] if d else 0)
    return {"chat": chat["id"], "title": chat["title"], "policy": chat["policy"], "group": row and row["group"], "state": row and row["state"], "new": row["new"] if row else 0,
            "messages": teams.recent(chat["id"], 30), "draft": d and full(d), "earlier": earlier}


def full(d: dict) -> dict:
    """A draft with what was looked up for it, and the work that was handed over from it."""
    d = {**d, "trace": json.loads(d["trace"])}
    offer = d["trace"].get("handover")
    d["handed"] = offer and store.state().one(
        "SELECT h.task, COALESCE(w.status,'todo') status, COALESCE(w.note,'') note FROM handovers h LEFT JOIN work w ON w.task=h.task WHERE h.chat=? AND h.title=? ORDER BY h.id DESC",
        d["chat"], agents.short(offer["title"]))
    if d["handed"] and "Handed over from Bobot." in d["handed"]["note"]:
        d["handed"]["note"] = ""  # still what was asked
    return d


def looked(chat: str, ts: int):
    """The person has seen this chat up to the message `ts`: one that came in meanwhile stays new."""
    store.state().run("UPDATE chats SET looked_ts=MAX(looked_ts,?) WHERE id=?", min(ts, int(time.time() * 1000)), chat)
