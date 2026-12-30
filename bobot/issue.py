"""Everything Bobot knows about one Jira issue, for its own page: what Jira says, who worked on it, and the reply."""
import json
import re
import threading
import time
from datetime import datetime

from . import agents, answers, facts, news, settings, store, tickets
from .ingest import jira

COMMENT = re.compile(r"\n+Comment by ([^:\n]{1,80}): ")


def _at(stamp: str) -> float | None:
    try:
        return datetime.fromisoformat(stamp).timestamp()
    except ValueError:
        return None


def _events(m: dict, works: list[dict], a: dict | None) -> list[dict]:
    """What happened, oldest first."""
    out = [{"ts": _at(m.get("created") or ""), "kind": "raised", "who": "", "text": "", "task": None}]
    posted = (a or {}).get("posted") or ""
    out += [{"ts": _at(c["at"]), "kind": "comment", "who": "You" if c.get("me") else c["who"], "text": c["text"], "task": None, "link": f"{m.get('url')}?focusedCommentId={c['id']}" if c.get("id") else ""}
            for c in m.get("comments") or [] if not (a and a["status"] == "posted" and c.get("id") and posted.endswith(f"={c['id']}"))]  # that one is shown as the reply
    for w in works:
        out.append({"ts": w["given"], "kind": "given", "who": w["session"], "text": w["title"], "task": w["task"]})
        begun = False
        for n in w["news"]:
            if n["who"] == "bobot":
                continue  # kept with what Bobot did by itself, below
            kind = "you" if n["who"] == "you" else {"blocked": "stuck", "done": "finished"}.get(n["status"]) or ("note" if begun and n["text"] else "started")
            if kind == "started" and begun:
                continue
            begun = begun or kind == "started"
            out.append({"ts": n["ts"], "kind": kind, "who": n["who"], "text": n["text"], "task": w["task"]})
    if a and a["updated"] and a["status"] in ("waiting", "failed", "unsure", "posting", "posted"):
        out.append({"ts": a["updated"], "kind": "posted" if a["status"] == "posted" else "reply", "who": "", "text": a["text"], "task": None})
    for b in facts.get(m["key"]):
        for p in b["pulls"] or []:
            out.append({"ts": _at(p["created"]), "kind": "pull", "who": "", "text": f"#{p['number']} into {p['baseRefName']}", "task": None, "link": p["url"]})
            out.append({"ts": _at(p["merged"]), "kind": "merged", "who": "", "text": f"#{p['number']} into {p['baseRefName']}", "task": None, "link": p["url"]})
        if (b["live"] or {}).get("has") and b["live"].get("by"):
            out.append({"ts": b["live"]["by"]["at"], "kind": "live", "who": "", "text": "", "task": None, "link": b["live"]["url"]})
    for f in store.state().all("SELECT * FROM feed WHERE key=? AND kind NOT IN ('pull','merged','live')", m["key"]):
        out.append({"ts": f["ts"], "kind": f["kind"], "who": "", "text": f["text"], "task": f["task"], "link": f["link"]})
    for r in store.state().all("SELECT * FROM notices WHERE key=? AND kind='changed'", m["key"]):
        text = "\n".join(("Added: " if line[0] == "+" else "Removed: ") + line[2:] for line in news.diff(r["was"], r["now"])) if r["field"] in news.LONG else f"From {r['was'] or 'nothing'} to {r['now'] or 'nothing'}"
        out.append({"ts": r["ts"], "kind": "changed", "who": r["who"], "text": f"{r['field'].capitalize()}\n{text}", "task": None})
    if m.get("solved"):
        out.append({"ts": _at(m["solved"]), "kind": "closed", "who": "", "text": "", "task": None})
    return sorted((e for e in out if e["ts"]), key=lambda e: e["ts"])


def _verdict(now: dict | None) -> dict | None:
    """What Bobot found when it read the newest result against the person's rules."""
    v = now and now.get("task") and store.state().one("SELECT mark,complete,missing,person,rounds,ts FROM verdicts WHERE task=?", now["task"])
    return v if v and v["mark"] == facts.mark(now.get("note")) else None


_read: dict[str, dict] = {}


def refresh(key: str):
    """Read an issue from Jira again while its page is open, beside the page: it never waits for Jira."""
    was = _read.get(key) or {"tried": 0, "at": 0, "why": ""}
    if time.time() - was["tried"] < 15 or not jira.connected():
        return
    _read[key] = {**was, "tried": time.time()}

    def go():
        try:
            jira.read_one(key)
            answers.replied()
            _read[key].update(at=time.time(), why="")
        except jira.JiraError as e:
            _read[key]["why"] = str(e)
    threading.Thread(target=go, daemon=True).start()


def one(key: str) -> dict | None:
    kb = store.kb("jira")
    row = kb.one("SELECT id,title,mtime,meta FROM items WHERE uri=?", f"jira:{key}")
    if not row:
        return None
    m, now = json.loads(row["meta"]), tickets.progress().get(key)
    if now:
        try:
            now["there"] = next((s["status"] for s in agents.sessions() if s["name"] == now["session"]), "")
        except agents.AgentsError:
            now["there"] = ""
    works = [w for t in (now or {}).get("tasks", []) if (w := agents.one(t))]
    a = next((x for x in answers.listed() if x["key"] == key), None)
    text = (kb.text(row["id"]) or "").split("\n", 3)[-1]  # after the title, the status and the names
    parts = COMMENT.split("\n" + text)
    old = [{"who": w, "at": "", "text": t.strip()} for w, t in zip(parts[1::2], parts[2::2])]  # read by an older Bobot, without dates
    return {**{k: m.get(k) for k in ("key", "status", "type", "priority", "assignee", "project", "url", "mine", "closed")}, "id": row["id"], "title": row["title"], "updated": row["mtime"], "raised": _at(m.get("created") or ""),
            "about": parts[0].strip()[:8000], "comments": m.get("comments") or old, "agent": now and {k: now[k] for k in ("task", "session", "status", "note", "why", "there", "ask")}, "reply": answers.reply((a or {}).get("status") or "", (a or {}).get("updated"), (a or {}).get("posted") or "", answers.own(m.get("comments"), m.get("url") or ""), m.get("waiting"), m.get("url") or ""),
            "work": [{k: w[k] for k in ("task", "session", "title", "status", "note", "given", "started", "ended")} for w in works],
            "answer": a, "events": _events(m, works, a), "connected": jira.connected(), "move_live": settings.load()["jira_move_live"], "check": _verdict(now), "read": {k: (_read.get(key) or {}).get(k) for k in ("at", "why")}}


def flow() -> list[dict]:
    """The person's open issues in the chosen dates over time: when each was raised, who had it from when to when,
    and when its pull request, its fix in production and its reply came. For the charts on the Jira page."""
    work, progress, out = {w["task"]: w for w in agents.work()}, tickets.progress(), []
    for i in answers.issues():
        code, a = facts.get(i["key"]), i["answer"]
        pulls = [p for b in code for p in b["pulls"] or []]
        out.append({
            "key": i["key"], "title": i["title"], "raised": _at(i["raised"]),
            "cards": [{k: w[k] for k in ("task", "session", "title", "status", "given", "started", "ended")} for t in (progress.get(i["key"]) or {}).get("tasks", []) if (w := work.get(t))],
            "pull": min((t for p in pulls if (t := _at(p["created"]))), default=None), "merged": min((t for p in pulls if (t := _at(p["merged"]))), default=None),
            "live": next((b["live"]["by"]["at"] for b in code if (b["live"] or {}).get("has") and b["live"].get("by")), None),
            "reply": {"status": a["status"], "ts": a["updated"]} if a and a["status"] in ("posted", "waiting", "failed", "unsure") else None})
    return out
