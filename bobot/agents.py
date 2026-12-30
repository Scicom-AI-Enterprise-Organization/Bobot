"""Works with agent-agent, the supervisor of this computer's Claude Code and Codex sessions.

A hand-over gives a coding agent real work, with a shell. So Bobot may suggest one, and only the
person's click sends it: a Teams message can never start an agent by itself.
"""
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime

from . import rules, settings, store


class AgentsError(RuntimeError):
    pass


def _call(path: str, body: dict | None = None, timeout: int = 8):
    req = urllib.request.Request(settings.load()["agents_url"].rstrip("/") + path,
                                 json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise AgentsError(f"agent-agent does not answer: {e}") from None


def _op(op: str, _timeout: int = 8, **args) -> str:
    out = _call("/op", {"op": op, "args": args}, **({"timeout": _timeout} if _timeout != 8 else {}))
    if not out.get("ok"):
        raise AgentsError(out.get("text", "agent-agent said no"))
    return out.get("text", "")


def start(agent: str, folder: str, name: str, free: bool = False) -> str:
    """A new session, opened by agent-agent where its settings say terminals open. `free`: it runs commands without asking each time."""
    return _op("start", 40, agent=agent, cwd=folder, name=name, **({"yolo": "true"} if free else {}))


def as_last() -> dict:
    """Whether the newest session of each kind runs commands without asking: what agent-agent's own dashboard offers as the start."""
    try:
        return {k: bool(v) for k, v in (_call("/api/start").get("yolo") or {}).items()}
    except AgentsError:
        return {}


def sessions() -> list[dict]:
    if not settings.load()["agents_enabled"]:
        return []
    out = []
    for s in _call("/api/state").get("sessions") or []:
        if s.get("gone_since") or s.get("status") in ("dead", "ended"):
            continue
        goal = s.get("goal") if isinstance(s.get("goal"), dict) else {}
        out.append({"id": s.get("id") or "", "name": s["name"], "num": s["num"], "agent": s["agent"], "status": s["status"], "folder": s["cwd"],
                    "model": s.get("model", ""), "goal": goal.get("text") or goal.get("goal") or "", "last_seen": s.get("last_seen")})
    return out


def short(title: str) -> str:
    return " ".join(title.split())[:190]


def hand_over(session: str, title: str, note: str, chat: str = "", origin: str = "you") -> dict:
    if session not in {s["name"] for s in sessions()}:
        raise AgentsError(f"{session} is not running now")
    title = short(title)
    if not title:
        raise AgentsError("Say what the work is")
    own = rules.text("work")
    own = own and own + "\n\n"
    before = {t["id"] for t in _call("/api/state").get("tasks") or []}
    _op("task_add", title=title, assign=session,
        note=own + note.strip()[:3640 - len(own)] + "\n\nHanded over from Bobot. When done, put the result in this card's note: Bobot reads it from there. " + ASK)
    new = [t["id"] for t in _call("/api/state").get("tasks") or [] if t["id"] not in before and t["title"] == title]
    task = max(new, default=None)
    hid = store.state().run("INSERT INTO handovers(task,session,title,note,chat,origin,created) VALUES(?,?,?,?,?,?,?)",
                            task, session, title, note, chat, origin, time.time())
    return {"id": hid, "task": task}


ASK = "If the user must run a command, put it alone on a line that starts with `! `: they get a button for it."
STARTED = re.compile(r"#(\d+) .*: (?:to do|blocked) → in progress\b")


def _at(text: str | None) -> float | None:
    return datetime.fromisoformat(text).timestamp() if text else None


def _asked(note: str) -> bool:
    return "Handed over from Bobot." in note  # still what was asked, nothing from the agent


def _news(task: int, who: str, status: str, text: str, ts: float | None = None):
    store.state().run("INSERT INTO news(task,ts,who,status,text) VALUES(?,?,?,?,?)", task, ts or time.time(), who, status, text)


def track():
    """Remember when each piece of work for Bobot was given, started and finished. agent-agent keeps only its newest
    events, so this runs all the time. For Bobot is what it handed over, and cards a session named bobot gave out."""
    st = store.state()
    state = _call("/api/state")
    ours = {r["task"] for r in st.all("SELECT task FROM handovers WHERE task IS NOT NULL UNION SELECT task FROM work")}
    known = {r["task"]: r for r in st.all("SELECT * FROM work")}
    begun: dict[int, float] = {}
    for e in state.get("events") or []:
        if e.get("kind") == "task" and (m := STARTED.match(str(e.get("detail")))):
            begun[int(m[1])] = min(_at(e["at"]), begun.get(int(m[1]), float("inf")))
    for t in state.get("tasks") or []:
        if t["id"] not in ours and str(t.get("by")).lower() != "bobot" and "Handed over from Bobot." not in (t.get("note") or ""):
            continue
        status, since = t.get("status") or "unknown", _at(t.get("since"))
        started = begun.get(t["id"]) or (since if status == "doing" else None)
        ended = (_at(t.get("done_at")) or since) if status == "done" else since if status == "blocked" else None
        note, old = t.get("note") or "", known.get(t["id"]) or {"status": "todo", "note": ""}
        text = note if note != old["note"] and not _asked(note) and status != "todo" else ""
        if text or (status != old["status"] and status != "todo"):
            when = _at(t.get("updated_at")) if text else started if status == "doing" else ended
            _news(t["id"], t.get("owner") or "", status, text, when)
        st.run("INSERT INTO work(task,session,title,status,note,given,started,ended) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(task) DO UPDATE SET session=excluded.session, "
               "title=excluded.title, status=excluded.status, note=excluded.note, started=COALESCE(work.started,excluded.started), ended=excluded.ended",
               t["id"], t.get("owner") or "", t["title"], status, note, _at(t.get("created_at")) or time.time(), started, ended)


def work() -> list[dict]:
    """What agents do for Bobot: what waits for the person first, then what is going on, then the newest."""
    rows = store.state().all("SELECT * FROM work ORDER BY CASE status WHEN 'blocked' THEN 0 WHEN 'doing' THEN 1 WHEN 'todo' THEN 2 ELSE 3 END, given DESC LIMIT 200")
    for r in rows:
        if (r["status"] == "todo" and not r["started"]) or _asked(r["note"]):
            r["note"] = ""  # still what was asked, no news yet
    return rows


def one(task: int) -> dict | None:
    """A piece of work with all that was said about it, oldest first."""
    st = store.state()
    work_ = next((w for w in work() if w["task"] == task), None)
    if not work_:
        return None
    given = st.one("SELECT note,origin,chat FROM handovers WHERE task=? ORDER BY id DESC", task) or {}
    news = st.all("SELECT ts,who,status,text FROM news WHERE task=? ORDER BY ts,id", task)
    if work_["note"] and not any(n["text"] == work_["note"] for n in news):  # from before Bobot kept the news
        news.append({"ts": work_["ended"] or work_["started"] or work_["given"], "who": work_["session"], "status": work_["status"], "text": work_["note"]})
    return {**work_, "asked": given.get("note") or "", "chat": given.get("chat") or "", "news": sorted(news, key=lambda n: n["ts"])}


ASKS = re.compile(r"(?i)\bI need\b|\bneed your\b|\bfrom you\b|\byour (?:ok|okay|yes|answer|go-ahead|approval|decision)\b|\bmay (?:I|it)\b|\bshould I\b|\bdo you want\b|\?$")
NEED = re.compile(r"(?im)^[\s>*#-]*what I need(?: from you)?\s*:\s*(\S.*)$")


def asks(note: str | None) -> str:
    """What an agent that waits wants from the person, in its own words: the line where it says what it needs,
    or else its first sentence that asks. Empty when it does not say."""
    note = note or ""
    named = NEED.search(note)
    parts = [s.strip() for s in re.split(r"(?<=[.?!])\s+|\n+", named.group(1) if named else note) if s.strip()]
    found = parts[0] if named and parts else next((s for s in parts if ASKS.search(s)), "")
    found = re.sub(r"^[\s>*#-]+", "", found)
    return found if len(found) <= 240 else found[:237].rsplit(" ", 1)[0] + "…"


def say(task: int, text: str, by: str = "you"):
    """What the person writes to the agent about its work, what Bobot passes on from its talk with them (`by` is "talk"),
    or Bobot by itself (`by` is "bobot"). An agent that was stuck or finished goes on with it."""
    text, w = text.strip(), one(task)
    if not w:
        raise AgentsError("Bobot does not know this work")
    if not text:
        raise AgentsError("Write something first")
    if w["session"] not in {s["name"] for s in sessions()}:
        raise AgentsError(f"{w['session'] or 'The agent'} is not running now")
    head = {"you": "written by the user in Bobot", "talk": "passed on by Bobot from its talk with the user. Bobot wrote the first part, and the user's own words are quoted at the end: where the two differ, the user's words count"}.get(
        by, "from Bobot, which checked it by itself. The user did not type this")
    _op("send", to=w["session"], message=f"About your card #{task} on the board, {head}:\n\n{text[:6000]}\n\n"
        + (f"{rules.text('work')}\n\n" if rules.text("work") else "") +
        "Move the card to doing when you go on with it. Answer in the card's note, where the user reads it: done with the result, or blocked with what you need. " + ASK)
    _news(task, "you" if by == "talk" else by, "", text)
    if w["status"] in ("blocked", "done"):
        try:
            _op("task_update", id=str(task), status="todo")
        except AgentsError:
            pass  # it was told, and moves the card itself


def close(task: int):
    """The person needs nothing more from this work."""
    if not one(task):
        raise AgentsError("Bobot does not know this work")
    _op("task_update", id=str(task), status="done")
    _news(task, "you", "done", "")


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
