"""Works with agent-agent, the supervisor of this computer's Claude Code and Codex sessions.

A hand-over gives a coding agent real work, with a shell. So Bobot may suggest one, and only the
person's click sends it: a Teams message can never start an agent by itself.
"""
import json
import time
import urllib.error
import urllib.request

from . import settings, store


class AgentsError(RuntimeError):
    pass


def _call(path: str, body: dict | None = None):
    req = urllib.request.Request(settings.load()["agents_url"].rstrip("/") + path,
                                 json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return json.load(r)
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise AgentsError(f"agent-agent does not answer: {e}") from None


def _op(op: str, **args) -> str:
    out = _call("/op", {"op": op, "args": args})
    if not out.get("ok"):
        raise AgentsError(out.get("text", "agent-agent said no"))
    return out.get("text", "")


def sessions() -> list[dict]:
    if not settings.load()["agents_enabled"]:
        return []
    out = []
    for s in _call("/api/state").get("sessions") or []:
        if s.get("gone_since") or s.get("status") in ("dead", "ended"):
            continue
        goal = s.get("goal") if isinstance(s.get("goal"), dict) else {}
        out.append({"name": s["name"], "num": s["num"], "agent": s["agent"], "status": s["status"], "folder": s["cwd"],
                    "model": s.get("model", ""), "goal": goal.get("text") or goal.get("goal") or "", "last_seen": s.get("last_seen")})
    return out


def hand_over(session: str, title: str, note: str, chat: str = "", origin: str = "you") -> dict:
    if session not in {s["name"] for s in sessions()}:
        raise AgentsError(f"{session} is not running now")
    title = " ".join(title.split())[:190]
    if not title:
        raise AgentsError("Say what the work is")
    before = {t["id"] for t in _call("/api/state").get("tasks") or []}
    _op("task_add", title=title, assign=session,
        note=(note.strip() + "\n\nHanded over from Bobot. When done, put the result in this card's note: Bobot reads it from there.")[:3900])
    new = [t["id"] for t in _call("/api/state").get("tasks") or [] if t["id"] not in before and t["title"] == title]
    task = max(new, default=None)
    hid = store.state().run("INSERT INTO handovers(task,session,title,note,chat,origin,created) VALUES(?,?,?,?,?,?,?)",
                            task, session, title, note, chat, origin, time.time())
    return {"id": hid, "task": task}


def handovers(chat: str | None = None) -> list[dict]:
    st = store.state()
    if chat:
        rows = st.all("SELECT * FROM handovers WHERE chat=? ORDER BY id DESC LIMIT 10", chat)
    else:
        rows = st.all("SELECT * FROM handovers ORDER BY id DESC LIMIT 60")
    if not rows:
        return []
    try:
        cards = {t["id"]: t for t in _call("/api/state").get("tasks") or []}
    except AgentsError:
        cards = {}
    for r in rows:
        card = cards.get(r["task"]) or {}
        note = card.get("note") or ""
        r["status"] = card.get("status", "unknown")
        r["result"] = "" if "Handed over from Bobot." in note else note  # still the note we wrote: no result yet
    return rows
