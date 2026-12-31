"""Runs the work: on request, and by itself when autopilot is on."""
import contextlib
import json
import logging
import threading
import time

from . import agents, answers, chat, commands, engine, learn, pilot, reply, settings, store, tickets
from .ingest import jira, local, teams

log = logging.getLogger("bobot")
_active: dict[str, int] = {}
_lock = threading.Lock()


def _nothing(detail: str) -> bool:
    """A finished run that found nothing: every number in its result is zero."""
    def some(o) -> bool:
        return any(some(v) if isinstance(v, dict) else bool(v) for v in o.values())
    try:
        d = json.loads(detail or "")
    except ValueError:
        return False
    return isinstance(d, dict) and not some(d)


def history(page: int = 1, size: int = 25, job: str = "", status: str = "", since: float = 0, q: str = "", busy: bool = False) -> dict:
    """What Bobot has done, newest first, a page at a time. Narrowed by the kind of work, how it ended, from when, words in the result,
    and only the runs that found something. The counts beside each kind and each status say what picking it would show."""
    rows = store.state().all("SELECT * FROM runs WHERE started>=? ORDER BY id DESC LIMIT 20000", since)
    words, kinds, states = q.lower().split(), {k for k in job.split(",") if k}, {s for s in status.split(",") if s}

    def kind(r):
        return r["job"].split(" ")[0]
    quiet = [r["status"] == "done" and _nothing(r["detail"]) for r in rows]
    base = [r for r, nothing in zip(rows, quiet) if not (busy and nothing) and all(w in f"{r['job']} {r['detail']}".lower().replace("_", " ") for w in words)]
    jobs_of, states_of = {}, {}
    for r in base:
        if not states or r["status"] in states:
            jobs_of[kind(r)] = jobs_of.get(kind(r), 0) + 1
        if not kinds or kind(r) in kinds:
            states_of[r["status"]] = states_of.get(r["status"], 0) + 1
    got = [r for r in base if (not kinds or kind(r) in kinds) and (not states or r["status"] in states)]
    return {"runs": got[(page - 1) * size:page * size], "total": len(got), "jobs": jobs_of, "statuses": states_of, "quiet": sum(quiet),
            "calls": sum(r["calls"] or 0 for r in got), "cost": sum(r["cost"] or 0 for r in got)}


def _local(p):
    return {"scan": local.scan(p), "learn": learn.learn_local(p)}


def _teams(p):
    return {"read": teams.sync(p), "learn": learn.learn_teams(p)}


def _jira(p):
    read = jira.sync(p)
    answers.replied()
    return {"read": read, "learn": learn.learn_jira(p)}


def _first(p):
    out = {}
    for name, label, job in (("local", "This computer", _local), ("teams", "Teams", _teams), ("jira", "Jira", _jira)):
        if name == "jira" and not settings.load()["jira_enabled"]:
            continue
        try:
            out[name] = job(lambda t, label=label: p(f"{label}: {t}"))
        except Exception as e:  # one source that is not connected must not stop the others
            log.exception(name)
            out[name] = {"error": str(e)[:300]}
    return out


def _poll(p):
    p("Looking at Teams")
    out = teams.poll()
    out["replies"] = _answer(out.pop("chats"), p)
    return out


def _answer(chats, p):
    st, n = store.state(), {"drafted": 0, "sent": 0, "skipped": 0, "failed": 0}
    if settings.load()["reply_mode"] == "off":
        return n
    for c in chats:
        row = st.one("SELECT last_ts,handled_ts,title,policy FROM chats WHERE id=?", c)
        if row["policy"] not in ("draft", "auto") or row["last_ts"] <= row["handled_ts"]:
            continue
        try:
            d = reply.draft(c, step=lambda t: p(f"{row['title']}: {t}"))
            if not d or d["status"] != "waiting":
                n["skipped"] += 1
            elif reply.may_send_alone(d)[0]:
                n["sent" if reply.claim(d["id"], d["text"], d["updated"], alone=True) and reply.deliver(d["id"])["ok"] else "failed"] += 1
            else:
                n["drafted"] += 1
        except Exception as e:
            log.exception("draft")
            n["failed"] += 1
            n["error"] = str(e)[:200]
    return n


def _style(p):
    return {"learned": bool(learn.learn_style(p, force=True))}


JOBS = {"first": _first, "local": _local, "teams": _teams, "jira": _jira, "poll": _poll, "style": _style, "tickets": tickets.give, "answers": lambda p: answers.write(p, every=True), "check": pilot.check, "chat": chat.answer}
TEAMS_JOBS = {"first", "teams", "poll"}
WAIT = 90.0  # seconds a run waits for something another run is reading
NEEDS = {"first": ("jira", "local", "teams"), "local": ("local",), "teams": ("teams",), "jira": ("jira",), "poll": ("teams",), "style": ("style",), "tickets": ("tickets",), "answers": ("answers",), "check": ("check",)}


def start(job: str, work=None) -> int:
    """Start a job in the background and return its run id. The same job never runs twice at once."""
    work = work or JOBS[job]
    with _lock:
        if job in _active:
            return _active[job]
        run = _active[job] = store.state().run("INSERT INTO runs(job,status,started) VALUES(?,?,?)", job, "running", time.time())
    threading.Thread(target=_work, args=(job, run, work), daemon=True, name=f"job-{job}").start()
    return run


def _work(job, run, work):
    st = store.state()
    engine.attribute(run)
    try:
        with contextlib.ExitStack() as held:
            for name in NEEDS.get(job, ()):  # a short look beside it, such as the one for news from Jira, is soon over
                held.enter_context(store.lock(name, wait=WAIT))
            out = work(lambda text: st.run("UPDATE runs SET detail=? WHERE id=?", str(text)[:300], run))
        st.run("UPDATE runs SET status='done', detail=?, ended=? WHERE id=?", json.dumps(out, ensure_ascii=False, default=str)[:2000], time.time(), run)
    except Exception as e:
        log.exception(job)
        st.run("UPDATE runs SET status='failed', detail=?, ended=? WHERE id=?", str(e)[:600], time.time(), run)
    finally:
        with _lock:
            _active.pop(job, None)


def active() -> list[str]:
    return list(_active)


def recover():
    """After a restart nothing is running, and a reply caught half-way may or may not have gone out."""
    commands.recover()
    st = store.state()
    st.run("UPDATE runs SET status='failed', detail='Bobot was stopped', ended=? WHERE status='running'", time.time())
    st.run("UPDATE drafts SET status='unsure', why='Bobot was stopped while sending: check the chat' WHERE status='sending'")
    st.run("UPDATE answers SET status='unsure', why='Bobot was stopped while posting: look at the issue' WHERE status='posting'")


def working_hours(now: float | None = None) -> bool:
    cfg, t = settings.load(), time.localtime(now)
    return t.tm_wday in cfg["work_days"] and cfg["work_start"] <= t.tm_hour < cfg["work_end"]


class Watch:
    """Notices new Teams messages from the unread count in the tab's title."""

    def __init__(self):
        self.count, self.news = None, False

    def look(self):
        try:
            with store.lock("browser"):  # Bobot's own Teams tabs show a count too: look only when it has none open
                before, self.count = self.count, teams.unread_count() if settings.load()["teams_watch"] else None
        except store.Busy:
            return
        if None not in (before, self.count) and self.count > before:
            self.news = True


def due(now: float, watch: Watch | None = None) -> list[str]:
    cfg, st = settings.load(), store.state()
    if not cfg["autopilot"]:
        return []

    def since(job):
        return now - (st.value("SELECT MAX(started) FROM runs WHERE job IN (?,'first')", job) or 0)

    out = []
    if since("local") > cfg["local_scan_minutes"] * 60:
        out.append("local")
    if cfg["jira_enabled"] and since("jira") > cfg["jira_minutes"] * 60:
        out.append("jira")
    if cfg["jira_auto"] and cfg["agents_enabled"] and since("tickets") > 300 and "tickets" not in active() and tickets.wanted(since("tickets") > 86400):
        out.append("tickets")
    if since("check") > 300 and "check" not in active() and pilot.due():
        out.append("check")  # before a reply is written from a result
    if cfg["jira_from"] and since("answers") > 300 and "answers" not in active() and answers.due():
        out.append("answers")
    if working_hours(now) and not TEAMS_JOBS & set(active()):
        if since("teams") > 86400:
            out.append("teams")
        # While the title can be watched, the timed check is only for what it does not show: more messages in a chat that is unread already
        elif (watch and watch.news) or since("poll") > (max(30, cfg["teams_poll_minutes"]) if watch and watch.count is not None else cfg["teams_poll_minutes"]) * 60:
            out.append("poll")
    return out


WATCH = Watch()


def _look():
    try:
        pilot.look()
    except Exception:
        log.exception("look")


def scheduler(stop: threading.Event):
    watch, turn = WATCH, 0
    while not stop.wait(20):
        turn += 1
        if turn % 9 == 2:  # GitHub and production are slow: beside everything else
            threading.Thread(target=_look, daemon=True, name="look").start()
        if turn % 3 == 1 and settings.load()["agents_enabled"]:
            try:
                agents.track()
            except agents.AgentsError:
                pass  # not running
            except Exception:
                log.exception("agents")
        try:
            if settings.load()["autopilot"] and working_hours():
                watch.look()
            if "first" not in active():
                for job in due(time.time(), watch):
                    if job == "poll":  # the daily read leaves unread chats alone, so the news is still waiting after it
                        watch.news = False
                    start(job, answers.write if job == "answers" else None)  # by itself only what has news
        except Exception:
            log.exception("scheduler")
