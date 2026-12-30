"""Where the code for an issue is: its branch, its pull request, and whether it is what runs in production.
Agents name branches and pull requests in their cards. Everything shown here is looked up again, never taken from the card."""
import json
import os
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import agents, store

GIT = ["/usr/bin/git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"]
NAME = re.compile(r"(?<![\w/.:~-])(?:origin/)?([A-Za-z][\w.-]*/[\w./-]*\w)")
PULL = re.compile(r"https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)")
FOLDER = re.compile(r"(?:~|/Users/[\w.-]+|/home/[\w.-]+)/[\w./-]*[\w-]")
FRESH = 180
_seen: dict[tuple, tuple[float, object]] = {}


def _once(key: tuple, look):
    """The same question again within a few minutes gets the same answer. A failed look is tried again sooner."""
    at, was = _seen.get(key, (0, None))
    if time.time() - at < (FRESH if was is not None else 30):
        return was
    now = look()
    _seen[key] = (time.time(), now)
    return now


def _run(args: list[str], timeout=20, env=None) -> str | None:
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL, env={**os.environ, **(env or {})})
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def _git(folder: str, *args: str) -> str | None:
    return _run([*GIT, "-C", folder, *args])


def _repo(folder: str) -> str:
    """owner/name on GitHub. A token in the address is never kept."""
    m = re.search(r"github\.com[:/]([\w.-]+/[\w.-]+?)(?:\.git)?/?$", _git(folder, "config", "--get", "remote.origin.url") or "")
    return m[1] if m else ""


def _folders(text: str, session: str) -> list[str]:
    home, out = Path.home().resolve(), []
    for f in [*FOLDER.findall(text), next((s["folder"] for s in _sessions() if s["name"] == session), "")]:
        p = Path(f).expanduser().resolve() if f else home
        while p != home and p.is_relative_to(home) and not (p / ".git").exists():
            p = p.parent
        if p != home and p.is_relative_to(home) and str(p) not in out:
            out.append(str(p))
    return out


def _sessions() -> list[dict]:
    try:
        return agents.sessions()
    except agents.AgentsError:
        return []


def _find(work: dict):
    """Keep the branches a card names. The agent's folder is only known while the agent runs, so they are remembered."""
    text = "\n".join([work["note"] or "", *(n["text"] or "" for n in work["news"] if n["who"] != "you")])
    names = set(NAME.findall(text))
    for folder in _folders(text, work["session"]) if names else []:
        repo = _repo(folder)
        there = {r.split("/", 3)[-1] for r in (_git(folder, "for-each-ref", "--format=%(refname)", "refs/remotes/origin") or "").splitlines()} if repo else set()
        for name in names & there:
            store.state().run("INSERT OR REPLACE INTO branches(task,repo,name,folder) VALUES(?,?,?,?)", work["task"], repo, name, folder)


def _gh(*args: str):
    """GitHub, through the proxy the person set when it does not let this computer in."""
    proxy = store.state().note("github_proxy")
    for env in ({}, {"HTTPS_PROXY": proxy} if proxy else None):
        if env is not None and (out := _run(["gh", *args], env=env)) is not None:
            return json.loads(out)
    return None


PR = "number,url,state,isDraft,headRefName,baseRefName"


def _pulls(repo: str, name: str) -> list[dict] | None:
    return _once(("pulls", repo, name), lambda: _gh("pr", "list", f"--repo={repo}", f"--head={name}", "--state=all", "--limit=3", f"--json={PR}"))


def live(repo: str) -> dict | None:
    """The commit production runs, asked of production itself. `live_checks` is kept on this computer:
    {owner/name: {"command": [...], "find": "pattern with one group", "deploy": {"folder": ..., "file": ...}}}."""
    check = (store.state().note("live_checks") or {}).get(repo)
    if not check:
        return None

    def look():
        m = re.search(check["find"], _run(check["command"], 25) or "")
        if not m or not re.fullmatch(r"[0-9a-f]{7,40}", m[1]):
            return None
        out, d = {"commit": m[1], "url": f"https://github.com/{repo}/commit/{m[1]}", "checked": time.time(), "by": None}, check.get("deploy")
        log = d and _git(d["folder"], "log", "-1", "--format=%h %H %ct", f"-S{m[1]}", "origin/HEAD", "--", d["file"])
        if log:
            short, full, at = log.split()
            home = _repo(d["folder"])
            out["by"] = {"repo": home, "commit": short, "url": f"https://github.com/{home}/commit/{full}", "at": int(at)}
        return out
    return {"command": " ".join(check["command"]), **(_once(("live", repo), look) or {"commit": "", "url": "", "checked": time.time(), "by": None})}


def _one(b: dict) -> dict | None:
    repo, name, folder, ref = b["repo"], b["name"], b["folder"], f"refs/remotes/origin/{b['name']}"
    tip = _git(folder, "rev-parse", "--verify", "--quiet", ref)
    if not tip:
        return None
    web, pulls, now = f"https://github.com/{repo}", _pulls(repo, name), live(repo)
    held = [r.split("/", 3)[-1] for r in (_git(folder, "for-each-ref", f"--contains={tip}", "--format=%(refname)", "refs/remotes/origin") or "").splitlines()]
    if now:
        have = now["commit"] and _git(folder, "rev-parse", "--verify", "--quiet", f"{now['commit']}^{{commit}}")
        now = {**now, "has": _git(folder, "merge-base", "--is-ancestor", tip, have) is not None if have else None}
    return {"repo": repo, "branch": name, "url": f"{web}/tree/{name}", "commit": tip[:7], "commit_url": f"{web}/commit/{tip}",
            "pulls": pulls, "open_url": f"{web}/compare/{name}?expand=1", "live": now,
            "also": [{"name": h, "url": f"{web}/tree/{h}"} for h in held if h not in (name, "HEAD")][:4]}


def of(tasks: list[int]) -> list[dict]:
    st = store.state()
    for w in (w for t in tasks if (w := agents.one(t))):
        _once(("find", w["task"], hash(w["note"])), lambda w=w: _find(w) or True)
        for repo, n in set(PULL.findall(w["note"] or "")):  # a pull request in the card says which branch it is for
            pr = _once(("pull", repo, n), lambda repo=repo, n=n: _gh("pr", "view", n, f"--repo={repo}", f"--json={PR}"))
            if pr:
                _seen[("pulls", repo, pr["headRefName"])] = (time.time(), [pr])
    marks = ",".join("?" * len(tasks))
    rows = st.all(f"SELECT DISTINCT repo,name,folder FROM branches WHERE task IN ({marks}) ORDER BY task DESC", *tasks) if tasks else []
    rows = list({(r["repo"], r["name"]): r for r in rows}.values())
    with ThreadPoolExecutor(4) as pool:
        found = [b for b in pool.map(_one, rows) if b]
    done = {b["repo"] for b in found if b["pulls"]}
    return [b for b in found if b["pulls"] or b["repo"] not in done]  # next to a branch with a pull request, one without is an older try
