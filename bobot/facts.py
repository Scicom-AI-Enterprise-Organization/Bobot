"""What is true about the code of each issue right now: its branch, pull request, checks, and what production runs.
Looked up beside the pages every few minutes, so no page waits for GitHub or production, and every change is noticed."""
import hashlib
import json
import threading
import time

from . import code, store

ROUNDS = 2  # times a result is sent back to its agent as not complete
_busy = threading.Lock()
state = {"github": True, "at": 0.0}  # whether GitHub answered at the last look, for the health row


def get(key: str) -> list[dict]:
    row = store.state().one("SELECT data FROM facts WHERE key=?", key)
    return json.loads(row["data"]) if row else []


def every() -> dict[str, list[dict]]:
    return {r["key"]: json.loads(r["data"]) for r in store.state().all("SELECT key,data FROM facts")}


def mark(text: str | None) -> str:
    return hashlib.sha256((text or "").encode()).hexdigest()[:16]


def since() -> float:
    """Results that agents finished before Bobot checked them by itself are left as they are."""
    st = store.state()
    at = st.note("pilot_since")
    if not at:
        st.set_note("pilot_since", at := time.time())
    return at


def sig(branches: list[dict]) -> str:
    """What a reply can say about the code. When this changes, a reply that was written before is out of date."""
    return " ".join(sorted([f"{b['repo']}#{p['number']}:{p['state']}" for b in branches for p in b["pulls"] or []]
                           + [f"{b['repo']}:live" for b in branches if (b["live"] or {}).get("has")]))


def lines(branches: list[dict]) -> list[str]:
    """The same in words, for a model that writes a reply or checks a result."""
    out = []
    for b in branches:
        if b["pulls"] is None:
            out.append(f"Branch {b['branch']} is pushed ({b['commit_url']}). GitHub did not answer, so it is not known whether it has a pull request")
        for p in b["pulls"] or []:
            how = "merged" if p["state"] == "MERGED" else "closed without merging" if p["state"] == "CLOSED" else ("draft" if p["isDraft"] else "open") + ", not merged"
            how += ", conflicts with its base branch" if p["conflict"] else {"passed": ", its checks passed", "failed": ", its checks failed", "running": ", its checks still run"}.get(p["checks"], "") if p["state"] == "OPEN" else ""
            out.append(f"Pull request, {how}: {p['url']}")
        n = b["live"]
        if n and n.get("has") is not None:
            out.append(f"Live in production, asked of the running service: {b['commit_url']}" if n["has"] else "Not live: production runs an older version")
            if n["has"] and n["by"]:
                out.append(f"Put live by this commit of the deployment: {n['by']['url']}")
        elif b["pulls"] == []:
            out.append(f"On a pushed branch, no pull request. Not known whether it is live: {b['commit_url']}")
    return out


def note(key: str, kind: str, text: str, link: str = "", task: int | None = None, mark_: str = ""):
    """Something Bobot noticed or did by itself. It shows on the issue and in the last day's list."""
    store.state().run("INSERT INTO feed(ts,key,kind,text,link,task,mark) VALUES(?,?,?,?,?,?,?)", time.time(), key, kind, text[:1200], link, task, mark_)


def _keep(old: list[dict], new: list[dict]) -> list[dict]:
    """GitHub or production did not answer this time: what was known stays, with its age."""
    was = {(b["repo"], b["branch"]): b for b in old}
    for b in new:
        o = was.get((b["repo"], b["branch"]))
        if b["pulls"] is None and o and o["pulls"] is not None:
            b["pulls"], b["stale"] = o["pulls"], True
        if b["live"] and not b["live"]["commit"] and o and o["live"] and o["live"]["commit"]:
            b["live"] = {**o["live"], "why": b["live"].get("why", ""), "has": o["live"].get("has")}
    return new


def _notice(key: str, old: list[dict], new: list[dict]):
    was = {(b["repo"], b["branch"]): b for b in old}
    for b in new:
        o = was.get((b["repo"], b["branch"]))
        if not o:
            continue  # the first look at a branch is where things stand, not news
        before = None if o["pulls"] is None else {p["number"]: p for p in o["pulls"]}
        for p in (b["pulls"] or []) if before is not None and not b.get("stale") else []:
            q, n = before.get(p["number"]), f"Pull request #{p['number']}"
            if not q:
                note(key, "pull", f"{n} was opened", p["url"])
                continue
            if q["state"] != p["state"] and p["state"] != "OPEN":
                note(key, "merged" if p["state"] == "MERGED" else "closed", f"{n} was merged" if p["state"] == "MERGED" else f"{n} was closed without merging", p["url"])
            if q["isDraft"] and not p["isDraft"] and p["state"] == "OPEN":
                note(key, "ready", f"{n} is ready for review", p["url"])
            if q["checks"] != p["checks"] and p["checks"] in ("failed", "passed") and p["state"] == "OPEN":
                note(key, p["checks"], f"Checks failed on #{p['number']}: {', '.join(p['failed'])}" if p["checks"] == "failed" else f"Checks passed on #{p['number']}", p["url"])
            if p["conflict"] and not q["conflict"] and p["state"] == "OPEN":
                note(key, "conflict", f"{n} conflicts with {p['baseRefName']}", p["url"])
        if (b["live"] or {}).get("has") is True and o["live"] and o["live"].get("has") is False:
            note(key, "live", "The fix is live in production", b["live"]["url"])


def refresh(todo: dict[str, list[int]], whole: bool = True) -> int:
    """Look at the issues in `todo` ({key: its cards}). Slow, so never from a request. One look at a time."""
    if not _busy.acquire(blocking=False):
        return 0
    try:
        st, asked, answered = store.state(), 0, 0
        for key, tasks in todo.items():
            row = st.one("SELECT data FROM facts WHERE key=?", key)
            old = json.loads(row["data"]) if row else None
            new = _keep(old or [], code.of(tasks))
            if old is not None:
                _notice(key, old, new)
            st.run("INSERT OR REPLACE INTO facts(key,data,checked) VALUES(?,?,?)", key, json.dumps(new), time.time())
            if old is None:  # replies written before this was known are not out of date because of it
                st.run("UPDATE answers SET proof=? WHERE key=? AND proof=''", sig(new), key)
            asked += len(new)
            answered += sum(1 for b in new if not b.get("stale") and b["pulls"] is not None)
        if whole:
            state.update(github=not asked or answered > 0, at=time.time())
        return len(todo)
    finally:
        _busy.release()
