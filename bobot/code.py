"""Where the code for an issue is: its branch, its pull request, and whether it is what runs in production.
Agents name branches and pull requests in their cards. Everything shown here is looked up again, never taken from the card."""
import json
import os
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import agents, privacy, store

GIT = ["/usr/bin/git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"]
NAME = re.compile(r"(?<![\w/.:~-])(?:origin/)?([A-Za-z][\w.-]*/[\w./-]*\w)")
PULL = re.compile(r"https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)")
FOLDER = re.compile(r"(?:~|/Users/[\w.-]+|/home/[\w.-]+)/[\w./-]*[\w-]")
FRESH = 100
PR = "number,url,state,isDraft,headRefName,baseRefName,headRefOid,mergeable,statusCheckRollup,createdAt,mergedAt"
BAD = {"FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "ERROR", "STARTUP_FAILURE"}
_seen: dict[tuple, tuple[float, object]] = {}


def _once(key: tuple, look, good=lambda v: v is not None):
    """The same question again within a minute or two gets the same answer. A failed look is tried again sooner."""
    at, was = _seen.get(key, (0, None))
    if time.time() - at < (FRESH if good(was) else 30):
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
    text = "\n".join([work["note"] or "", *(n["text"] or "" for n in work["news"] if n["who"] not in ("you", "bobot"))])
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


def _pull(p: dict) -> dict:
    """A pull request in the few words the pages need: its state, whether it conflicts, and how its checks went."""
    roll = p.get("statusCheckRollup") or []
    bad = [c.get("name") or c.get("context") or "A check" for c in roll if (c.get("conclusion") or c.get("state")) in BAD]
    running = any(c.get("status", "COMPLETED") != "COMPLETED" or c.get("state") in ("PENDING", "EXPECTED") for c in roll)
    return {"number": p["number"], "url": p["url"], "state": p["state"], "isDraft": bool(p.get("isDraft")), "baseRefName": p.get("baseRefName") or "", "headRefName": p.get("headRefName") or "",
            "head": (p.get("headRefOid") or "")[:8], "conflict": p.get("mergeable") == "CONFLICTING", "checks": "failed" if bad else "running" if running else "passed" if roll else "none",
            "failed": bad[:5], "created": p.get("createdAt") or "", "merged": p.get("mergedAt") or ""}


def _pulls(repo: str, name: str) -> list[dict] | None:
    def look():
        out = _gh("pr", "list", f"--repo={repo}", f"--head={name}", "--state=all", "--limit=3", f"--json={PR}")
        return None if out is None else [_pull(p) for p in out]
    return _once(("pulls", repo, name), look)


def _asked(way: dict) -> tuple[str, str]:
    """One way of asking production: (the commit it runs, or why there is none)."""
    try:
        r = subprocess.run(way["command"], capture_output=True, text=True, timeout=25, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as e:
        return "", "It did not answer in time" if isinstance(e, subprocess.TimeoutExpired) else str(e)[:200]
    m = re.search(way["find"], r.stdout or "")
    if r.returncode or not m or not re.fullmatch(r"[0-9a-f]{7,40}", m[1]):
        said = (r.stderr or "").strip().splitlines()
        return "", privacy.redact(said[-1])[:200] if said else "The answer had no version in it"
    return m[1], ""


def live(repo: str) -> dict | None:
    """The commit production runs, asked of production itself. `live_checks` is kept on this computer:
    {owner/name: {"command": [...], "find": "pattern with one group", "else": [more of the same, tried when it gives nothing], "deploy": {"folder": ..., "file": ...}}}."""
    check = (store.state().note("live_checks") or {}).get(repo)
    if not check:
        return None

    def look():
        out = {"command": " ".join(check["command"]), "commit": "", "url": "", "checked": time.time(), "by": None, "why": ""}
        for way in [check, *check.get("else", [])]:
            commit, why = _asked(way)
            out["why"] = out["why"] or why
            if commit:
                out |= {"command": " ".join(way["command"]), "commit": commit, "url": f"https://github.com/{repo}/commit/{commit}", "why": ""}
                break
        d = out["commit"] and check.get("deploy")
        log = d and _git(d["folder"], "log", "-1", "--format=%h %H %ct", f"-S{out['commit'][:7]}", "origin/HEAD", "--", d["file"])
        if log:
            short, full, at = log.split()
            home = _repo(d["folder"])
            out["by"] = {"repo": home, "commit": short, "url": f"https://github.com/{home}/commit/{full}", "at": int(at)}
        return out
    return _once(("live", repo), look, lambda v: bool(v and v["commit"]))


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


def _alone(repo: str, pr: dict) -> dict:
    """A pull request whose branch is not in any folder here, such as one published through GitHub itself."""
    web, now = f"https://github.com/{repo}", live(repo)
    return {"repo": repo, "branch": pr["headRefName"], "url": f"{web}/tree/{pr['headRefName']}", "commit": pr["head"][:7], "commit_url": f"{web}/commit/{pr['head']}", "pulls": [pr],
            "open_url": pr["url"], "live": now and {**now, "has": None}, "also": []}


def of(tasks: list[int]) -> list[dict]:
    """Slow: it asks git, GitHub and production. The pages read what `facts` keeps of it."""
    st, named, cards = store.state(), {}, [w for t in sorted(tasks) if (w := agents.one(t))]
    for w in cards:
        _once(("find", w["task"], hash(w["note"])), lambda w=w: _find(w) or True)
        for repo, n in set(PULL.findall(w["note"] or "")):  # a pull request in the card says which branch it is for
            pr = _once(("pull", repo, n), lambda repo=repo, n=n: _gh("pr", "view", n, f"--repo={repo}", f"--json={PR}"))
            if pr:
                named[(repo, pr["headRefName"])] = (w["task"], _pull(pr))
                _seen[("pulls", repo, pr["headRefName"])] = (time.time(), [named[(repo, pr["headRefName"])][1]])
    marks = ",".join("?" * len(tasks))
    rows = st.all(f"SELECT task,repo,name,folder FROM branches WHERE task IN ({marks}) ORDER BY task", *tasks) if tasks else []
    by = {(r["repo"], r["name"]): r for r in rows}  # the newest card that names a branch
    with ThreadPoolExecutor(4) as pool:
        found = [b for b in pool.map(_one, by.values()) if b]
    found += [_alone(repo, pr) for (repo, name), (_, pr) in named.items() if not any(b["repo"] == repo and b["branch"] == name for b in found)]
    newest = cards[-1] if cards else None
    if newest and newest["status"] == "done" and not any(r["task"] == newest["task"] for r in rows) and not any(t == newest["task"] for t, _ in named.values()):
        found = [b for b in found if b["pulls"]]  # the newest card ended without code: a branch nobody asked to merge is an older try
    done = {b["repo"] for b in found if b["pulls"]}
    return [b for b in found if b["pulls"] or b["repo"] not in done]  # next to a branch with a pull request, one without is an older try
