"""Replies to Jira issues: Bobot writes them, the person reads and posts them. Nothing is posted without that click."""
import json
import time
from datetime import datetime

from . import engine, facts, learn, settings, store, tickets
from .ingest import jira
from .learn import TEXT, obj

ANSWERS = obj(answers={"type": "array", "items": obj(key=TEXT, stands=TEXT, needs_reply={"type": "boolean"}, text=TEXT)})
WRITE = """You write Jira comments for one person, in their own style, for them to read and post. For each issue return:
- stands: one plain sentence for the person on where the issue stands now and what is still open.
- needs_reply: false when nobody there waits for news from the person, or when only a decision of the person helps.
- text: the comment, one to three short sentences. Answer what the last comment asked, if it asked something.
Say only what the issue or the agent's result says. A fix on a branch is not live: say that it is not deployed yet. Never say that something was tested, released or closed when that is not written.
Never say only that something is fixed: give the proof in the same comment. Under "where the code is" stands what was looked up just now. When the fix waits for a pull request, put its address. When it is live, say so, how it was checked with the numbers from the result, and put the address of the live commit and of the commit that put it live. When there is neither, say how it was tested and what it waits for. Write addresses out in full, and only ones that are given to you.
Say what is not fixed. No branch names, file names, agents or tools in the words: the readers are testers and managers. When the person has commented in the issue already, do not repeat what they said: say only what is new since. Do not promise a date. Do not start with a name: this is plain text, so an @ reaches nobody."""
MOST = 12


def issues() -> list[dict]:
    """The person's open issues in the chosen dates, with what an agent did and the reply so far."""
    jira.settle()
    cfg, work = settings.load(), tickets.progress()
    if not cfg["jira_from"]:
        return []
    rows, site = {r["key"]: r for r in store.state().all("SELECT * FROM answers")}, f"https://{cfg['jira_site']}/"
    out = []
    for r in store.kb("jira").all("SELECT id,title,mtime,meta FROM items ORDER BY mtime DESC"):
        m = json.loads(r["meta"])
        day = (m.get("created") or "")[:10]
        if not m["url"].startswith(site) or not m.get("mine") or m.get("closed") or tickets.CLOSED.search(m["status"]) or day < cfg["jira_from"] or (cfg["jira_until"] and day > cfg["jira_until"]):
            continue
        out.append({"id": r["id"], "key": m["key"], "title": r["title"], "url": m["url"], "state": m["status"], "category": m.get("category", ""), "raised": m.get("created") or "", "asked": m.get("waiting"), "comments": m.get("comments") or [], "work": work.get(m["key"]), "answer": rows.get(m["key"])})
    return out


def _news(i: dict) -> bool:
    """Whether something happened that the reply does not know yet: an agent finished, the code moved on, or someone mentioned the person."""
    a, w = i["answer"], i["work"] or {}
    if a and a["status"] in ("posting", "unsure"):
        return False
    if w.get("status") in ("todo", "doing"):
        return False  # its result comes soon
    if w.get("status") == "done" and not _checked(w):
        return False  # first Bobot reads the result against the person's rules
    # A stuck agent has often found the cause, and says what it needs: that is news for the issue too
    finished = w.get("status") in ("done", "blocked") and bool(w.get("task")) and (not a or (w.get("ended") or 0) > a["updated"])
    now = facts.sig(facts.get(i["key"]))  # a pull request was opened or merged, or the fix went live
    moved = bool(a and now and a["status"] in ("waiting", "failed", "posted", "none") and now != a["proof"])
    return finished or moved or bool(i["asked"] and (not a or i["asked"]["id"] != a["comment"]))


def _checked(w: dict) -> bool:
    """In automatic mode a finished result is checked before a reply is written from it. Half an hour is the longest a reply waits for that."""
    cfg, ended = settings.load(), w.get("ended") or 0
    if not (cfg["autopilot"] and cfg["jira_auto"] and cfg["agents_enabled"]) or ended <= facts.since() or time.time() - ended > 1800:
        return True
    v = store.state().one("SELECT mark,complete,rounds FROM verdicts WHERE task=?", w.get("task"))
    return bool(v and v["mark"] == facts.mark(w.get("note")) and (v["complete"] or v["rounds"] >= facts.ROUNDS))


def due() -> bool:
    return any(_news(i) for i in issues())


def save(key: str, text: str, stands: str, status: str = "waiting", comment: str = ""):
    store.state().run("INSERT OR REPLACE INTO answers(key,text,stands,status,comment,url,why,updated) VALUES(?,?,?,?,?,'','',?)", key, text.strip(), stands.strip(), status, comment, time.time())


def write(progress=lambda text: None, key: str = "", every: bool = False) -> dict:
    """Write what is missing. For one issue when the person asks for it again."""
    todo = [i for i in issues() if (i["answer"] or {}).get("status") not in ("posting", "unsure") and (i["key"] == key if key else _news(i) or (every and not i["answer"]))][:MOST]
    if not todo:
        return {"written": 0}
    progress(f"Writing {len(todo)} replies")
    kb = store.kb("jira")
    before = {i["key"]: (i["answer"] or {}).get("updated") for i in todo}
    text = "\n\n".join(f"Issue {i['key']}\n" + engine.data("issue", (kb.text(i["id"]) or i["title"])[-5000:]) +
                       (f"\nWhat agents that worked on it say, oldest first (now: {i['work']['status']}):\n" + "\n".join(engine.data("result", n[:3500]) for n in (i["work"].get("results") or [i["work"]["note"] or i["work"]["why"]])[-4:]) if i["work"] else "\nNo agent worked on it.") + _proof(i) for i in todo)
    out = engine.ask(f"How the person writes:\n{learn.style_text()}\n\n{_corrected()}{text}", ANSWERS, WRITE, ())
    got = {a["key"]: a for a in out["answers"]}
    n = 0
    for i in todo:
        a = got.get(i["key"]) or {"text": "", "stands": "", "needs_reply": False}
        wanted = bool(a["text"].strip()) and (a["needs_reply"] or bool(key))
        # Only over the version that was read: it may be posted or put aside meanwhile
        new, st = (a["text"].strip(), a["stands"].strip(), "waiting" if wanted else "none", (i["asked"] or {}).get("id", ""), time.time(), i["key"]), store.state()
        if before[i["key"]] is None:
            kept = st.change("INSERT OR IGNORE INTO answers(text,stands,status,comment,updated,key,url,why) VALUES(?,?,?,?,?,?,'','')", *new)
        else:
            kept = st.change("UPDATE answers SET text=?,stands=?,status=?,comment=?,updated=?,url='',why='' WHERE key=? AND updated=? AND status NOT IN ('posting','unsure')", *new, before[i["key"]])
        if kept:
            st.run("UPDATE answers SET proof=? WHERE key=?", facts.sig(facts.get(i["key"])), i["key"])
        n += bool(wanted and kept)
    return {"written": n}


def _proof(i: dict) -> str:
    """Where the fix is, as it was looked up, so a reply can show it."""
    out, was = facts.lines(facts.get(i["key"])), (i["answer"] or {}).get("was")
    return ("\nWhere the code is:\n" + "\n".join(out) if out else "") + ("\nThis replaces your earlier comment, which gave no proof: " + engine.data("earlier", was) if was else "")


def own(comments: list[dict] | None, url: str) -> dict | None:
    """The person's newest comment in Jira, whoever typed it for them: when it was written and where it is."""
    c = next((c for c in reversed(comments or []) if c.get("me") and c.get("id") and c.get("at")), None)
    try:
        return c and {"at": datetime.fromisoformat(c["at"]).timestamp(), "url": f"{url}?focusedCommentId={c['id']}"}
    except ValueError:
        return None


def reply(status: str, at: float, url: str, mine: dict | None, asked: dict | None, home: str) -> dict:
    """Where the reply to an issue stands, by one rule for every page. What is still open comes first: a draft that waits, or a question
    to the person that nobody answered. Then what is in Jira: the reply posted from Bobot, or the person's own comment when that is the newer one.
    "none" is Bobot having looked and found nothing new to tell; "later" is nothing written yet."""
    at = at or 0
    if status in ("waiting", "failed", "unsure", "posting"):
        return {"kind": "waits", "at": at}
    if asked:
        return {"kind": "asked", "who": asked.get("who") or ""}
    if mine and (mine["url"] != url and mine["at"] > at + 60 if status == "posted" else status != "skipped" or mine["at"] > at):
        return {"kind": "own", "at": mine["at"], "url": mine["url"]}
    if status == "posted":
        return {"kind": "posted", "at": at, "url": url or home}
    if status == "skipped":
        return {"kind": "aside", "at": at}
    return {"kind": "none", "at": at} if status == "none" and at else {"kind": "later"}


def replied():
    """The person wrote in Jira themselves after Bobot wrote a reply: theirs is the reply, and the older draft no longer waits."""
    for i in issues():
        a = i["answer"]
        if not a or a["status"] not in ("waiting", "failed") or a["fixes"]:
            continue
        own = next((c for c in reversed(i["comments"]) if c.get("me") and c.get("id")), None)
        at = datetime.fromisoformat(own["at"]).timestamp() if own else 0
        if at > a["updated"]:
            store.state().change("UPDATE answers SET status='posted', text=?, url=?, why='', updated=?, proof=? WHERE key=? AND updated=? AND status IN ('waiting','failed')",
                                 own["text"], f"{i['url']}?focusedCommentId={own['id']}", at, facts.sig(facts.get(i["key"])), i["key"], a["updated"])


def reopen(key: str):
    """The person wants to correct a reply that is in Jira. It goes back to the ones that wait, and Post changes that comment."""
    if not store.state().change("UPDATE answers SET status='waiting', fixes=url, was=text, why='', updated=? WHERE key=? AND status='posted' AND url LIKE '%focusedCommentId=%'", time.time(), key):
        raise ValueError("Bobot did not post this reply, so it cannot change it. Change it in Jira")


def _text(key: str) -> str:
    return store.state().value("SELECT text FROM answers WHERE key=?", key) or ""


def learn_from(key: str, before: str, after: str):
    """The person changed Bobot's reply: what they made of it shows how the next ones should be."""
    after = after.strip()
    if after and before and after != before:
        store.state().run("INSERT INTO corrections VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET after=excluded.after, created=excluded.created", key, before, after[:1500], time.time())


def _corrected() -> str:
    rows = store.state().all("SELECT before,after FROM corrections ORDER BY created DESC LIMIT 8")
    return "" if not rows else ("Replies of yours that the person changed. Learn from what they changed: how sure they sound, what they promise, what they leave out. The facts belong to other issues.\n"
                                + "\n".join(engine.data("changed", f"You wrote: {r['before']}\nThey made it: {r['after']}") for r in rows) + "\n\n")


def listed() -> list[dict]:
    """For the page: every issue in the dates and its reply."""
    out = []
    for i in issues():
        a, w = i.pop("answer"), i.pop("work")
        mine = own(i.pop("comments"), i["url"])
        out.append({**i, "reply": reply((a or {}).get("status") or "", (a or {}).get("updated"), (a or {}).get("url") or "", mine, i["asked"], i["url"]), "work": w and {k: w[k] for k in ("task", "session", "status")}, "text": "", "stands": "", "status": "none", "why": "", "updated": 0, "fixes": "", "was": "", **({k: a[k] for k in ("text", "stands", "status", "why", "updated", "fixes", "was")} if a else {}), "posted": a["url"] if a else ""})
    return out


def post(key: str, text: str, updated: float) -> dict:
    """The person pressed Post. Only once: it is taken before it goes out."""
    st, text = store.state(), text.strip()
    if not text:
        raise ValueError("The reply is empty")
    if not jira.connected():
        raise jira.JiraError("Connect Jira first")
    if key not in {i["key"] for i in issues()}:
        raise ValueError(f"{key} is not one of your open issues in these dates")
    before, old = _text(key), st.one("SELECT fixes,was FROM answers WHERE key=?", key) or {"fixes": "", "was": ""}
    if not st.change("UPDATE answers SET status='posting', text=?, updated=? WHERE key=? AND updated=? AND status IN ('waiting','failed')", text, time.time(), key, updated):
        raise ValueError("This reply changed meanwhile. Read it again")
    learn_from(key, before, text)

    def end(status, url="", why=""):
        st.run("UPDATE answers SET status=?, url=?, why=?, updated=? WHERE key=? AND status='posting'", status, url, why, time.time(), key)
    try:
        url = jira.correct(key, old["fixes"], old["was"], text) if old["fixes"] else jira.comment(key, text)
    except jira.JiraUnsure as e:
        end("unsure", why=str(e)[:300])
        raise
    except Exception as e:
        end("failed", why=str(e)[:300])
        raise
    end("posted", url)
    st.run("UPDATE answers SET fixes='', was='' WHERE key=?", key)
    return {"url": url}


def aside(key: str, status: str, text: str = ""):
    if store.state().change("UPDATE answers SET status='posted', url=fixes, text=CASE ? WHEN 'posted' THEN ? ELSE was END, fixes='', was='', updated=? WHERE key=? AND fixes<>'' AND status IN ('waiting','failed','unsure')",
                            status, text.strip(), time.time(), key):
        return  # a correction: what is in Jira stays there
    if status == "posted" and text.strip():
        learn_from(key, _text(key), text)
        store.state().run("UPDATE answers SET text=? WHERE key=? AND status IN ('waiting','failed','unsure')", text.strip(), key)
    store.state().run("UPDATE answers SET status=?, updated=? WHERE key=? AND status IN ('waiting','failed','unsure')", status, time.time(), key)
