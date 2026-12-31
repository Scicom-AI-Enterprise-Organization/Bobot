"""The dashboard's API. Listens on this computer only."""
import hmac
import json
import secrets
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, SecretStr

from . import agents, answers, chat, commands, facts, inbox, insights, issue, jobs, learn, needs, news, pilot, reply, rules, settings, sound, store, talk, tickets
from .ingest import jira, teams

WEB = Path(__file__).parent.parent / "web" / "dist"
HOSTS = {"127.0.0.1", "localhost"}
OLD = "bobot"  # the cookie of the first Bobot


@asynccontextmanager
async def life(app):
    jobs.recover()
    stop = threading.Event()
    threading.Thread(target=jobs.scheduler, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="Bobot", lifespan=life, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def only_the_dashboard(request: Request, call_next):
    """Other websites open in the same browser must not reach this: it can send messages as the person."""
    if (request.url.hostname or "") not in HOSTS:
        return JSONResponse({"detail": "This address is not allowed"}, 403)
    answer = await _asked(request, call_next)
    if OLD in request.cookies:
        answer.delete_cookie(OLD)
    return answer


async def _asked(request: Request, call_next):
    # The first Bobot kept the key in a cookie for a year, and a browser sends that to every server on this computer.
    # A key that travelled that way is replaced, and the cookie goes
    if (sent := request.cookies.get(OLD)) and hmac.compare_digest(sent.encode(), settings.key().encode()):
        settings.rekey()
    if request.url.path.startswith("/api/") and request.url.path != "/api/hello":  # the page itself holds nothing private
        if request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
            return JSONResponse({"detail": "Only the dashboard may do this"}, 403)
        # In a header and not a cookie: a cookie would also go to every other server on this computer
        if not hmac.compare_digest(request.headers.get("x-bobot", "").encode(), settings.key().encode()):
            return JSONResponse({"detail": "Open the dashboard with this command in a terminal: bobot open"}, 401)
    return await call_next(request)


@app.exception_handler(ValueError)
@app.exception_handler(agents.AgentsError)
@app.exception_handler(jira.JiraError)
async def said_no(_, e):
    return JSONResponse({"detail": str(e)}, 400)


@app.exception_handler(RequestValidationError)
async def not_understood(_, e):
    """Without what was sent: that can be a token."""
    return JSONResponse({"detail": "; ".join(f"{'.'.join(str(p) for p in x['loc'][1:])}: {x['msg']}" for x in e.errors())}, 422)


@app.get("/api/hello")
def hello(nonce: str):
    return {"proof": settings.proof(nonce[:100])}


def _source(name: str) -> store.KB:
    if name not in settings.SOURCES:
        raise HTTPException(404, "No such knowledge base")
    return store.kb(name)


def _chat(chat_id: str) -> dict:
    row = store.state().one("SELECT * FROM chats WHERE id=?", chat_id)
    if not row:
        raise HTTPException(404, "No such chat")
    return row


@app.get("/api/overview")
def overview():
    st = store.state()
    return {
        "me": teams.my_name(), "sources": {s: store.kb(s).stats() for s in settings.SOURCES},
        "folders": store.kb("local").value("SELECT COUNT(*) FROM folders"),
        "kept_private": store.kb("local").value("SELECT COALESCE(SUM(private),0) FROM folders WHERE parent=''"),
        "messages": store.kb("teams").value("SELECT COUNT(*) FROM messages"),
        "drafts": {r["status"]: r["n"] for r in st.all("SELECT status,COUNT(*) n FROM drafts GROUP BY status")},
        "chats": {r["policy"]: r["n"] for r in st.all("SELECT policy,COUNT(*) n FROM chats GROUP BY policy")},
        "answers": st.value("SELECT COUNT(*) FROM answers WHERE status IN ('waiting','failed','unsure')"),
        "blocked": st.value("SELECT COUNT(*) FROM work WHERE status='blocked'"), "needs": len(needs.listed()), "news": news.listed()["unread"],
        "active": jobs.active(), "runs": st.all("SELECT * FROM runs ORDER BY id DESC LIMIT 8"),
        "settings": settings.load(), "working_hours": jobs.working_hours(), "style": bool(st.note("style")),
    }


# Knowledge -----------------------------------------------------------------

@app.get("/api/kb/{source}/graph")
def graph(source: str, limit: int = 120):
    return _source(source).graph(max(10, min(limit, 400)))


@app.get("/api/kb/{source}/entity/{entity}")
def entity(source: str, entity: int):
    kb = _source(source)
    row = kb.one("SELECT * FROM entities WHERE id=?", entity)
    if not row:
        raise HTTPException(404, "Not found")
    row["links"] = kb.all("SELECT DISTINCT e.id,e.name,e.type,x.rel FROM edges x JOIN entities e ON e.id=CASE WHEN x.src=? THEN x.dst ELSE x.src END "
                          "WHERE x.src=? OR x.dst=? ORDER BY e.name LIMIT 60", entity, entity, entity)
    row["groups"] = kb.all("SELECT g.grp,g.name,g.summary FROM mentions m JOIN groups g ON g.grp=m.grp WHERE m.entity=? LIMIT 20", entity)
    return row


@app.get("/api/kb/{source}/search")
def search(source: str, q: str, limit: int = 20):
    return _source(source).search(q, max(1, min(limit, 50)))


@app.get("/api/kb/{source}/groups")
def groups(source: str):
    return _source(source).all("SELECT i.grp, COALESCE(g.name,i.grp) name, COALESCE(g.summary,'') summary, COUNT(*) items, MAX(i.mtime) newest, g.learned "
                               "FROM items i LEFT JOIN groups g ON g.grp=i.grp GROUP BY i.grp ORDER BY newest DESC LIMIT 400")


@app.get("/api/kb/{source}/item/{item}")
def item(source: str, item: int):
    kb = _source(source)
    row = kb.one("SELECT id,uri,kind,title,grp,mtime,size,meta FROM items WHERE id=?", item)
    if not row:
        raise HTTPException(404, "Not found")
    return {**row, "meta": json.loads(row["meta"]), "text": kb.text(item, 30000)}


@app.get("/api/folders")
def folders(parent: str = ""):
    return store.kb("local").all("SELECT * FROM folders WHERE parent=? ORDER BY files DESC LIMIT 300", parent)


@app.get("/api/jira")
def issues():
    work, said = tickets.progress(), {r["key"]: {"status": r["status"], "stands": r["stands"], "url": r["url"], "updated": r["updated"]} for r in store.state().all("SELECT key,status,stands,url,updated FROM answers")}
    code, checks = facts.every(), {r["task"]: r for r in store.state().all("SELECT task,mark,complete,missing,person,rounds FROM verdicts")}

    def check(p):
        v = p and checks.get(p.get("task"))
        return v if v and v["mark"] == facts.mark(p.get("note")) else None
    def reply(m):
        a = said.get(m.get("key")) or {}
        return answers.reply(a.get("status") or "", a.get("updated"), a.get("url") or "", answers.own(m.get("comments"), m.get("url") or ""), m.get("waiting"), m.get("url") or "")
    return [{**(m := json.loads(r["meta"])), "reply": reply(m), "comments": None, "id": r["id"], "title": r["title"], "updated": r["mtime"], "agent": work.get(m.get("key")), "answer": said.get(m.get("key")),
             "code": code.get(m.get("key")) or [], "check": check(work.get(m.get("key")))}
            for r in store.kb("jira").all("SELECT id,title,mtime,meta FROM items ORDER BY mtime DESC LIMIT 1000")]


@app.get("/api/jira/issue/{key}")
def one_issue(key: str):
    out = issue.one(key)
    if out:
        issue.refresh(key)
    if not out:
        raise HTTPException(404, "Bobot has not read this issue")
    return out


@app.get("/api/jira/flow")
def jira_flow():
    return issue.flow()


@app.get("/api/jira/connected")
def jira_connected():
    return {"connected": jira.connected()}


@app.get("/api/jira/issue/{key}/code")
def issue_code(key: str):
    pilot.soon(key)  # what is kept is given at once, and looked up again beside the page
    return facts.get(key)


class Move(BaseModel):
    to: str
    via: str = ""
    always: bool = False


@app.get("/api/jira/issue/{key}/moves")
def issue_moves(key: str):
    return pilot.reach(key)


@app.post("/api/jira/issue/{key}/move")
def issue_move(key: str, body: Move):
    """The person moves an issue to another status. With `always`, issues go there by themselves once their fix is live."""
    to = pilot.go(key, [s for s in (body.via, body.to) if s])
    facts.note(key, "moved", f"You moved it in Jira to {to}")
    if body.always:
        settings.save({"jira_move_live": to})
    return {"to": to}


@app.get("/api/news")
def news_list():
    return news.listed()


class Seen(BaseModel):
    ids: list[int] | None = None
    read: bool = True


@app.post("/api/news/seen")
def news_seen(body: Seen | None = None):
    """Everything is read, or only the pieces named. `read` false makes them new again."""
    news.seen(body.ids if body else None, body.read if body else True)
    return {"ok": True}


@app.get("/api/home")
def home():
    return needs.home()


@app.get("/api/jira/answers")
def jira_answers():
    return {"connected": jira.connected(), "issues": answers.listed()}


class DraftText(BaseModel):
    text: str


class Post(DraftText):
    updated: float


@app.post("/api/jira/answers/{key}/post")
def post_answer(key: str, body: Post):
    return answers.post(key, body.text, body.updated)


@app.post("/api/jira/answers/{key}/again")
def answer_again(key: str):
    return {"run": jobs.start("answers", lambda p: answers.write(p, key=key))}


@app.post("/api/jira/answers/{key}/correct")
def correct_answer(key: str):
    answers.reopen(key)
    return {}


@app.post("/api/jira/answers/{key}/{what}")
def answer_aside(key: str, what: Literal["posted", "skipped"], body: DraftText | None = None):
    answers.aside(key, what, body.text if body else "")
    return {"ok": True}


class Connect(BaseModel):
    site: str
    email: str
    token: SecretStr


@app.post("/api/jira/connect")
def connect_jira(body: Connect):
    """The person's own token goes to the Keychain. It is never logged or sent back."""
    email = body.email.strip()
    settings.save({"jira_site": body.site.strip().removeprefix("https://").split("/")[0], "jira_email": email, "jira_enabled": True})
    jira.save_token(email, body.token.get_secret_value().strip())
    return {"name": jira.whoami()}


# People --------------------------------------------------------------------

@app.get("/api/chats")
def chats():
    rows = store.state().all("SELECT * FROM chats WHERE kind<>'self' ORDER BY last_ts DESC, title")
    counts = {r["chat"]: r for r in store.kb("teams").all("SELECT chat,COUNT(*) n,SUM(me) mine FROM messages GROUP BY chat")}
    return [{**r, "messages": counts.get(r["id"], {}).get("n", 0), "mine": counts.get(r["id"], {}).get("mine", 0)} for r in rows]


class ChatChange(BaseModel):
    policy: str | None = None
    use_local: bool | None = None
    relationship: str | None = None
    tone: str | None = None


@app.patch("/api/chats/{chat_id:path}")
def change_chat(chat_id: str, change: ChatChange):
    st, row = store.state(), _chat(chat_id)
    if change.policy is not None:
        if change.policy not in ("ignore", "draft", "auto"):
            raise HTTPException(400, "policy must be ignore, draft or auto")
        if change.policy != "ignore" and row["kind"] == "self":
            raise HTTPException(400, "Bobot does not answer your own notes")
        st.run("UPDATE chats SET policy=?, policy_by='you', reason='You chose this' WHERE id=?", change.policy, chat_id)
    if change.use_local is not None:
        st.run("UPDATE chats SET use_local=? WHERE id=?", int(change.use_local), chat_id)
    for field in ("relationship", "tone"):
        if getattr(change, field) is not None:
            st.run(f"UPDATE chats SET {field}=? WHERE id=?", getattr(change, field)[:400], chat_id)
    return _chat(chat_id)


class PolicyForAll(BaseModel):
    policy: str
    chats: list[str] = []


@app.post("/api/chats/policy")
def change_all(body: PolicyForAll):
    """Many chats at once. Automatic only for the chats the person saw and confirmed: one that turned up since is not included.
    Back to drafts takes every chat, whatever it is. Ignored chats stay ignored."""
    st = store.state()
    if body.policy == "draft":
        st.run("UPDATE chats SET policy='draft', policy_by='you', reason='You chose this for all chats' WHERE policy='auto'")
    elif body.policy == "auto":
        for chat_id in body.chats:
            st.run("UPDATE chats SET policy='auto', policy_by='you', reason='You chose this for all chats' WHERE id=? AND policy='draft' "
                   "AND kind IN ('dm','group','meeting')", chat_id)
    else:
        raise HTTPException(400, "policy must be draft or auto")
    return chats()


@app.get("/api/messages")
def messages(chat: str, limit: int = 40):
    return teams.recent(_chat(chat)["id"], max(1, min(limit, 200)))


# Replies -------------------------------------------------------------------

@app.get("/api/inbox")
def inbox_list():
    return inbox.listed()


@app.get("/api/inbox/{chat:path}")
def inbox_chat(chat: str):
    return inbox.one(_chat(chat))


class Looked(BaseModel):
    ts: int


@app.post("/api/looked/{chat:path}")
def looked(chat: str, body: Looked):
    inbox.looked(_chat(chat)["id"], body.ts)
    return {"ok": True}


class NewDraft(BaseModel):
    chat: str


@app.post("/api/drafts")
def new_draft(body: NewDraft):
    chat = _chat(body.chat)

    def work(progress):
        d = reply.draft(chat["id"], asked=True, step=lambda t: progress(f"{chat['title']}: {t}"))
        return {"draft": d and d["id"]}

    return {"run": jobs.start(f"draft {chat['title'][:40]}", work)}


class Approved(DraftText):
    updated: float


@app.post("/api/drafts/{draft_id}/send")
def send_draft(draft_id: int, body: Approved):
    """The text and version the person saw come along, so what is sent is exactly what they approved."""
    if len(body.text) > 4000 or not reply.claim(draft_id, body.text, body.updated):
        raise HTTPException(409, "This draft changed or was already sent. Look at it again")
    return {"run": jobs.start(f"send {draft_id}", lambda p: reply.deliver(draft_id))}


@app.post("/api/drafts/{draft_id}/discard")
def discard_draft(draft_id: int):
    # 'checked' remembers that it may have gone out, so these messages are never answered twice
    store.state().run("UPDATE drafts SET status=CASE status WHEN 'unsure' THEN 'checked' ELSE 'discarded' END, updated=? WHERE id=? AND status IN ('waiting','failed','unsure')", time.time(), draft_id)
    return {"ok": True}


@app.post("/api/drafts/{draft_id}/answered")
def answered_draft(draft_id: int):
    """The person answered in Teams themselves."""
    store.state().run("UPDATE drafts SET status='answered', updated=? WHERE id=? AND status IN ('waiting','failed','unsure')", time.time(), draft_id)
    return {"ok": True}


# Style ---------------------------------------------------------------------

@app.get("/api/style")
def style():
    return store.state().note("style")


@app.put("/api/style")
def save_style(body: dict):
    old = store.state().note("style") or {}
    allowed = set(learn.STYLE["properties"])
    if set(body) - allowed:
        raise HTTPException(400, "Unknown part of the style")
    store.state().set_note("style", {**old, **body, "edited": time.time()})
    return style()


class Said(BaseModel):
    me: bool = False
    text: str


class Try(BaseModel):
    chat: str = ""
    said: list[Said]


_tries: dict[str, dict] = {}  # kept in memory only


@app.post("/api/try")
def try_reply(body: Try):
    if body.chat:
        _chat(body.chat)
    if not body.said or len(body.said) > 20 or any(not m.text.strip() or len(m.text) > 4000 for m in body.said) or body.said[-1].me:
        raise HTTPException(400, "Write a message first")
    if "playground" in jobs.active():
        raise HTTPException(400, "The last one is still being answered")
    token = secrets.token_hex(8)
    mine = _tries[token] = {"step": "Starting", "result": None, "error": ""}
    while len(_tries) > 20:
        _tries.pop(next(iter(_tries)))

    def work(progress):
        def step(text):
            mine["step"] = text
            progress(text)
        try:
            mine["result"] = reply.try_out(body.chat, [m.model_dump() for m in body.said], step)
        except Exception as e:
            mine["error"] = str(e)[:300]
            raise
        return {"tried": 1}

    jobs.start("playground", work)
    return {"token": token}


@app.get("/api/try/{token}")
def tried(token: str):
    if token not in _tries:
        raise HTTPException(404, "Not here any more")
    return _tries[token]


# Insights ------------------------------------------------------------------

@app.get("/api/insights")
def get_insights(days: int = 0):
    days = max(0, min(days, 3650))
    return {"talk": insights.talk(days), "issues": insights.issues(days)}


# Agents --------------------------------------------------------------------

@app.get("/api/agents")
def agent_list():
    out = {"up": True, "sessions": [],
           "runs": store.state().all("SELECT id,job,status,started,ended,cost FROM runs WHERE started>? ORDER BY id DESC LIMIT 1000", time.time() - 30 * 86400)}
    try:
        out["sessions"] = agents.sessions()
        if settings.load()["agents_enabled"]:
            agents.track()
    except agents.AgentsError as e:
        out |= {"up": False, "error": str(e)}
    return {**out, "work": agents.work()}


class HandOver(BaseModel):
    session: str
    title: str
    note: str = ""
    chat: str = ""


@app.post("/api/agents/handover")
def hand_over(body: HandOver):
    out = agents.hand_over(body.session, body.title, body.note, body.chat)
    _track()  # so it shows at once
    return out


def _track():
    try:
        agents.track()
    except agents.AgentsError:
        pass  # what is known is still shown


def _work(task: int) -> dict:
    """The work, its agent and what was said in the agent's own window."""
    out = agents.one(task)
    if not out:
        raise HTTPException(404, "Bobot does not know this work")
    try:
        agent = next((s for s in agents.sessions() if s["name"] == out["session"]), None)
    except agents.AgentsError:
        agent = None
    own = talk.read(agent["id"], out["given"], out["ended"] and out["ended"] + 300) if agent else []  # it answers there right after it closed the card
    return {**out, "agent": agent, "talk": own, "commands": commands.offered(out, own, agent["folder"]) if agent else []}


@app.get("/api/agents/work/{task}")
def one_work(task: int):
    _track()
    out = _work(task)
    keys = {k for k, p in tickets.progress().items() if p["task"] == task}
    found = [{"key": m["key"], "title": r["title"], "url": m["url"]} for r in store.kb("jira").all("SELECT title,meta FROM items") if (m := json.loads(r["meta"]))["key"] in keys]
    return {**out, "issues": found, "ran": commands.ran(task), "sounds": [{k: v for k, v in c.items() if k != "path"} for c in sound.found(out)]}


@app.get("/api/agents/work/{task}/sound/{clip}")
def work_sound(task: int, clip: str):
    """A sound file the agent of this work named. The page plays it."""
    c = sound.one(_work(task), clip)
    if not c:
        raise HTTPException(404, "This sound is not there any more")
    return FileResponse(c["path"], media_type=c["kind"], headers={"Cache-Control": "no-store"})


class Words(BaseModel):
    text: str


class Brief(BaseModel):
    title: str
    brief: str
    session: str = ""
    folder: str = ""
    name: str = ""
    agent: Literal["claude", "codex"] = "claude"
    free: bool = False


@app.get("/api/jira/issue/{key}/chat")
def issue_chat(key: str):
    try:
        who = [{"name": s["name"], "status": s["status"], "folder": s["folder"]} for s in agents.sessions()]
    except agents.AgentsError:
        who = []
    return {"messages": chat.listed(key), "busy": "chat" in jobs.active() or chat.waiting() == key, "agents": who, "free": agents.as_last() if who else {}}


@app.post("/api/jira/issue/{key}/chat")
def issue_chat_say(key: str, body: Words):
    chat.say(key, body.text)
    return {"run": jobs.start("chat")}


@app.post("/api/jira/issue/{key}/chat/clear")
def issue_chat_clear(key: str):
    chat.clear(key)
    return {"ok": True}


@app.post("/api/jira/issue/{key}/chat/start")
def issue_chat_start(key: str, body: Brief):
    """The person's click starts the work Bobot wrote down, with a running agent or a new one."""
    return chat.start(key, body.title, body.brief, body.session, body.folder, body.name, body.agent, body.free)


@app.get("/api/jira/issue/{key}/sounds")
def issue_sounds(key: str):
    """Every clip the agents of an issue made, newest work first."""
    out = []
    for task in reversed((tickets.progress().get(key) or {}).get("tasks") or []):
        try:
            w = _work(task)
        except HTTPException:
            continue
        out += [{**{k: v for k, v in c.items() if k != "path"}, "task": task, "session": w["session"]} for c in sound.found(w)]
    return out


class Run(BaseModel):
    mark: str


@app.post("/api/agents/work/{task}/run")
def run_command(task: int, body: Run):
    out = _work(task)
    return {"id": commands.run(out, (out["agent"] or {}).get("folder", ""), out["commands"], body.mark)}


@app.post("/api/agents/commands/{command}/stop")
def stop_command(command: int):
    commands.stop(command)
    return {"ok": True}


class Say(BaseModel):
    text: str


@app.post("/api/agents/work/{task}/say")
def say_work(task: int, body: Say):
    agents.say(task, body.text)
    _track()
    return {"ok": True}


@app.post("/api/agents/work/{task}/close")
def close_work(task: int):
    agents.close(task)
    _track()
    return {"ok": True}


# Rules ---------------------------------------------------------------------

class Rule(BaseModel):
    text: str
    scope: str = "work"
    active: bool = True


@app.get("/api/rules")
def get_rules():
    return rules.listed()


@app.post("/api/rules")
def add_rule(body: Rule):
    return {"id": rules.save(body.text, body.scope, body.active)}


@app.put("/api/rules/{rule}")
def change_rule(rule: int, body: Rule):
    return {"id": rules.save(body.text, body.scope, body.active, rule)}


@app.delete("/api/rules/{rule}")
def remove_rule(rule: int):
    rules.remove(rule)
    return {"ok": True}


# Settings and jobs ---------------------------------------------------------

@app.get("/api/settings")
def get_settings():
    return {"values": settings.load(), "limits": settings.LIMITS, "choices": settings.CHOICES}


@app.put("/api/settings")
def put_settings(body: dict):
    return settings.save(body)


@app.get("/api/runs")
def runs(page: int = 0, size: int = 25, job: str = "", status: str = "", since: float = 0, q: str = "", busy: bool = False):
    if page < 1:
        return {"active": jobs.active(), "runs": store.state().all("SELECT * FROM runs ORDER BY id DESC LIMIT 100")}
    return {"active": jobs.active(), **jobs.history(page, max(1, min(size, 100)), job, status, since, q, busy)}


@app.post("/api/run/{job}")
def run(job: str):
    if job not in jobs.JOBS:
        raise HTTPException(404, "No such job")
    return {"run": jobs.start(job)}


if (WEB / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=WEB / "assets"), name="assets")


@app.get("/{path:path}")
def page(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    if not (WEB / "index.html").is_file():
        return JSONResponse({"detail": "The dashboard is not built yet. Run: ./install.sh"}, 503)
    file = (WEB / path).resolve()
    return FileResponse(file if path and file.is_file() and file.is_relative_to(WEB.resolve()) else WEB / "index.html")
