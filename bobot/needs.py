"""One list of everything that waits for the person, what autopilot depends on, and what happened in the last day."""
import sys
import time

from . import agents, answers, code, facts, jobs, settings, store, tickets
from .cli import PLIST
from .ingest import jira

ORDER = {"bad": 0, "warn": 1, "info": 2}
THINKS = ("poll", "answers", "tickets", "check", "teams", "local", "jira", "style")
_kept: tuple[float, list, list] = (0, [], [])


def _first(text: str | None) -> str:
    return " ".join((text or "").split())[:260]


def _alive() -> set[str] | None:
    try:
        return {s["name"] for s in agents.sessions()}
    except agents.AgentsError:
        return None


def health() -> list[dict]:
    """What Bobot needs to go on by itself. `state` is good, warn, bad or off."""
    cfg, st, out = settings.load(), store.state(), []

    def add(name, state, text, **more):
        out.append({"name": name, "state": state, "text": text, **more})

    def last(*names):
        return st.one(f"SELECT status,detail,started FROM runs WHERE job IN ({','.join('?' * len(names))}) ORDER BY id DESC", *names)
    add("Autopilot", "good" if cfg["autopilot"] else "warn", "On" if cfg["autopilot"] else "Off, so nothing runs by itself", href="#/settings")
    if cfg["jira_enabled"]:
        run = last("jira")
        if not jira.connected():
            add("Jira", "bad", "Jira is not connected, so new issues and comments do not come in", href="#/jira/connect", action="Connect Jira")
        elif run and run["status"] == "failed":
            add("Jira", "bad", f"Jira could not be read: {run['detail'][:200]}", href="#/jira/connect", action="Connect again")
        else:
            add("Jira", "good", "Connected", at=run and run["started"])
    if cfg["agents_enabled"]:
        alive = _alive()
        add("Agents", "bad" if alive is None else "good", "agent-agent does not answer, so no work can be given out" if alive is None else f"{len(alive)} running", href="#/agents")
        add("Solving issues", "good" if cfg["jira_auto"] else "warn", "By itself" if cfg["jira_auto"] else "Only when you hand them over", href="#/jira")
    run = last("poll", "teams")
    if run and run["status"] == "failed" and run["detail"] != "Bobot was stopped":
        add("Teams", "warn", f"The last look at Teams failed: {run['detail'][:200]}", href="#/activity")
    elif cfg["teams_watch"] and cfg["autopilot"] and jobs.WATCH.count is None and jobs.working_hours():
        add("Teams", "warn", f"Teams is not open in Chrome, so new messages are noticed only every {cfg['teams_poll_minutes']} minutes")
    else:
        add("Teams", "good", "Watched", at=run and run["started"])
    if facts.state["at"]:
        add("GitHub", "good" if facts.state["github"] else "bad", "Answers" if facts.state["github"] else "GitHub did not answer, so pull requests are not checked", at=facts.state["at"])
    checks = st.note("live_checks") or {}
    for repo in checks:
        seen = code._seen.get(("live", repo), (0, None))[1]
        if seen is not None:
            add("Production", "good" if seen["commit"] else "bad", f"{repo.split('/')[1]} answers" if seen["commit"] else f"Production of {repo.split('/')[1]} did not answer: {seen['why']}", at=seen["checked"])
    if not checks:
        add("Production", "off", "No check is set up, so Bobot cannot say what is live")
    run = st.one(f"SELECT job,status,detail,started FROM runs WHERE job IN ({','.join('?' * len(THINKS))}) AND status<>'running' AND detail<>'Bobot was stopped' ORDER BY id DESC", *THINKS)
    if run and run["status"] == "failed" and time.time() - run["started"] < 7200:
        add("Last run", "bad", f"The last run failed: {run['detail'][:200]}", href="#/activity", action="See what ran")
    if sys.platform == "darwin" and not PLIST.exists():
        add("After a restart", "warn", "Bobot does not start by itself when this computer restarts", fix="bobot service on")
    return out


def listed() -> list[dict]:
    """Everything that waits for the person, the most pressing first. Each has one thing to do."""
    global _kept
    if time.time() - _kept[0] < 3:
        return _kept[1]
    st, out, alive = store.state(), [], _alive()

    def add(kind, tone, title, text="", action="", href="", link=""):
        out.append({"kind": kind, "tone": tone, "title": title, "text": _first(text), "action": action, "href": href, "link": link})
    well = health()
    for h in well:
        if h["state"] == "bad":
            add("health", "bad", h["text"], "", h.get("action", ""), h.get("href", ""))
    for w in agents.work():
        if w["status"] == "blocked":
            add("blocked", "bad", f"{w['session']} is stuck: {w['title']}", w["note"], "Open, run or reply", f"#/agents/{w['task']}")
        elif w["status"] in tickets.OPEN and alive is not None and w["session"] not in alive:
            add("gone", "warn", f"{w['session']} is not running, and its work is left open: {w['title']}", "", "Give it to another agent", f"#/agents/{w['task']}")
    progress, verdicts, pulls = tickets.progress(), {r["task"]: r for r in st.all("SELECT * FROM verdicts")}, set()
    for i in answers.issues():
        key, p = i["key"], progress.get(i["key"]) or {}
        v = verdicts.get(p.get("task"))
        if v and v["mark"] != facts.mark(p.get("note")):
            v = None  # about an older result
        if p.get("status") == "person":
            add("decide", "warn", f"{key} needs you", p["why"], "Open the issue", f"#/jira/{key}")
        if v and not v["complete"] and v["rounds"] >= facts.ROUNDS and p.get("status") == "done":
            add("check", "warn", f"{key}: {p['session']}'s result is still not complete", v["missing"], "Open the issue", f"#/jira/{key}")
        for pr in (pr for b in facts.get(key) for pr in b["pulls"] or [] if pr["state"] == "OPEN" and p.get("status") == "done" and pr["url"] not in pulls):
            pulls.add(pr["url"])
            n = f"{key}: pull request #{pr['number']}"
            if pr["conflict"] or pr["checks"] == "failed":
                told = st.value("SELECT 1 FROM feed WHERE mark LIKE ?", f"{pr['url']}@{pr['head']}:%")
                add("pull", "warn", f"{n} {'conflicts with ' + pr['baseRefName'] if pr['conflict'] else 'has failed checks'}",
                    f"Bobot has told {p['session']} to fix it." if told else "No agent is on it yet.", "Open the issue", f"#/jira/{key}")
            elif pr["checks"] != "running" and (not v or v["complete"]):
                add("pull", "info", f"{n} is ready for you", (v or {}).get("person") or ("Its checks passed. " if pr["checks"] == "passed" else "") + ("It is still a draft." if pr["isDraft"] else "Review and merge it."),
                    "Open the pull request", link=pr["url"])
    cfg = settings.load()
    for i in answers.issues():  # live, and Jira still says nobody started
        if i["category"] == "new" and not cfg["jira_move_live"] and any((b["live"] or {}).get("has") for b in facts.get(i["key"])):
            add("status", "info", f"{i['key']}: the fix is live, and Jira still says {i['state']}", "Move it on the issue's page. Bobot can do that by itself from then on.", "Open the issue", f"#/jira/{i['key']}")
    n = st.value("SELECT COUNT(*) FROM answers WHERE status IN ('waiting','failed','unsure')")
    if n:
        add("replies", "info", f"{n} Jira {'reply' if n == 1 else 'replies'} to read and post", "Nothing is posted until you press Post.", "Read and post", "#/jira/replies")
    n = st.value("SELECT COUNT(*) FROM drafts WHERE status IN ('waiting','failed','unsure')")
    if n:
        add("teams", "info", f"{n} Teams {'reply' if n == 1 else 'replies'} to read and send", "", "Read and send", "#/replies/waiting")
    out.sort(key=lambda x: ORDER[x["tone"]])
    _kept = (time.time(), out, well)
    return out


def today(hours: int = 24) -> list[dict]:
    """What agents, Bobot and the person did, newest first."""
    st, since, out = store.state(), time.time() - hours * 3600, []
    keys: dict[int, str] = {}
    for key, p in tickets.progress().items():
        for t in p.get("tasks", []):
            keys.setdefault(t, key)
    said, seen = {"sent-back": "Bobot sent it back", "nudged": "Bobot reminded the agent"}, set()
    for f in st.all("SELECT * FROM feed WHERE ts>? ORDER BY ts DESC LIMIT 60", since):
        if (f["kind"], f["text"], f["link"]) in seen:
            continue  # one pull request for two issues is one piece of news
        seen.add((f["kind"], f["text"], f["link"]))
        out.append({"ts": f["ts"], "kind": f["kind"], "key": f["key"], "text": f"{said[f['kind']]}: {f['text']}" if f["kind"] in said else f["text"], "link": f["link"], "task": f["task"]})
    did = {"doing": "started", "done": "finished", "blocked": "is stuck and needs you"}
    for n in st.all("SELECT n.ts,n.who,n.status,n.text,w.title,w.session,w.task FROM news n JOIN work w ON w.task=n.task WHERE n.ts>? AND n.who<>'bobot' ORDER BY n.ts DESC LIMIT 80", since):
        if n["who"] == "you":
            out.append({"ts": n["ts"], "kind": "you", "key": keys.get(n["task"], ""), "text": f"You wrote to {n['session']}: {_first(n['text'])[:140]}", "link": "", "task": n["task"]})
        elif n["status"] in did and (n["status"] != "doing" or not n["text"]):
            out.append({"ts": n["ts"], "kind": {"doing": "started", "done": "finished", "blocked": "stuck"}[n["status"]], "key": keys.get(n["task"], ""),
                        "text": f"{n['who']} {did[n['status']]}: {n['title']}", "link": "", "task": n["task"]})
    for a in st.all("SELECT key,url,updated FROM answers WHERE status='posted' AND updated>?", since):
        out.append({"ts": a["updated"], "kind": "posted", "key": a["key"], "text": "Your reply was posted in Jira", "link": a["url"], "task": None})
    for t in st.all("SELECT key,why,created FROM tickets WHERE created>? AND task IS NULL AND why<>'' AND why<>?", since, tickets.GIVING):
        out.append({"ts": t["created"], "kind": "decide", "key": t["key"], "text": f"Needs you: {t['why']}", "link": "", "task": None})
    return sorted(out, key=lambda e: -e["ts"])[:60]


def home() -> dict:
    return {"needs": listed(), "health": _kept[2], "today": today()}
