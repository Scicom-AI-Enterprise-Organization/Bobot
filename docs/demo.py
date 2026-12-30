"""A Bobot with invented people, chats and issues, for the pictures in the README and for trying a page.

    uv run python docs/demo.py [port]

It has its own empty home. Teams, Jira, Claude, GitHub and the coding agents are all replaced, so nothing here reaches anyone.
"""
import atexit
import json
import os
import random
import shutil
import signal
import sys
import tempfile
import time
from datetime import datetime

os.environ["BOBOT_HOME"] = tempfile.mkdtemp(prefix="bobot-demo-")
atexit.register(shutil.rmtree, os.environ["BOBOT_HOME"], ignore_errors=True)

from bobot import agents, code, commands, engine, facts, issue, jobs, needs, pilot, rules, server, settings, sound, store, talk  # noqa: E402
from bobot.ingest import jira, teams  # noqa: E402

NOW, HOUR, DAY = time.time(), 3600, 86400
ME, SITE, REPO = "Aina Rahman", "example.atlassian.net", "https://github.com/example/parcel-app"
random.seed(7)


def iso(ago: float) -> str:
    return datetime.fromtimestamp(NOW - ago).astimezone().isoformat()


# Settings, style and rules
settings.save({"autopilot": True, "jira_site": SITE, "jira_email": "aina@example.com", "jira_auto": True, "jira_from": time.strftime("%Y-%m-%d", time.localtime(NOW - 21 * DAY)), "reply_mode": "draft"})
st = store.state()
st.set_note("me", ME)
st.set_note("style", {
    "summary": "Short and direct, in English with a little Malay. Says what is done first, then what is still open.",
    "languages": ["English", "Malay"], "length": "One or two short lines", "tone": "Friendly and calm, never formal", "punctuation": "Small letters, few full stops, no exclamation marks",
    "habits": ["Gives the link instead of explaining", "Says when something is not tested yet"], "greetings": ["hi", "morning"], "common_phrases": ["ok can", "let me check", "will update after lunch"],
    "avoid": ["Kindly", "Dear all"], "examples": [{"situation": "Asked if a fix is live", "reply": "not yet, waiting for review. will ping u once its out"}, {"situation": "Asked for a file", "reply": "ok can, its in the shared folder already"}],
    "from_messages": 1840, "learned": NOW - 3 * HOUR})
rules.save("Every change to the parcel app gets a pull request. Never merge it.", "work")
rules.save("Never say fixed without proof: link the pull request and say how it was tested.", "both")
rules.save("Do not promise a date.", "replies")

# Teams
CHATS = [("c1", "dm", "Daniel Lim", "draft", "Works on the app with you"), ("c2", "group", "Parcel app launch", "draft", "The launch team"), ("c3", "dm", "Priya Nair", "auto", "Tests the app"),
         ("c4", "dm", "Marcus Tan", "draft", "Your manager"), ("c5", "group", "Design review", "draft", "Designers and you"), ("c6", "dm", "Farah Aziz", "draft", "Runs support"), ("c7", "group", "Build alerts", "ignore", "Only alerts")]
TALK = {
    "c1": [(3.2, 0, "Daniel Lim", "morning, the tracking page still shows yesterday's status for some parcels"), (3.1, 1, ME, "let me check, i think its the cache"), (0.4, 0, "Daniel Lim", "any luck? support is asking me. and is the fix in the next release?")],
    "c2": [(5, 0, "Farah Aziz", "we have 12 tickets about the address form"), (4.6, 1, ME, "ok can, i look at it today"), (0.9, 0, "Marcus Tan", "Aina, can you share the release list before 3pm?")],
    "c3": [(26, 0, "Priya Nair", "test round 2 is done, 41 of 43 pass"), (25.8, 1, ME, "nice, which 2 fail?"), (1.6, 0, "Priya Nair", "the two on slow phones, where do i find the test build?"), (1.55, 1, ME, "its in the shared folder, under builds. use the newest one")],
    "c4": [(30, 0, "Marcus Tan", "How is the launch going?"), (29, 1, ME, "on track. 2 open bugs, both have a pull request")],
    "c5": [(7, 1, ME, "new icons are in the file"), (2.2, 0, "Sofia Reyes", "are these the final sizes? i want to export them")],
    "c6": [(50, 0, "Farah Aziz", "customers love the new map"), (49, 1, ME, "good to hear, thanks for telling me")]}
kb, names = store.kb("teams"), {"c1": ["Daniel Lim"], "c2": ["Farah Aziz", "Marcus Tan", "Sofia Reyes"], "c3": ["Priya Nair"], "c4": ["Marcus Tan"], "c5": ["Sofia Reyes"], "c6": ["Farah Aziz"], "c7": ["Build"]}
ASK = ["can you check the map on small screens?", "is the new build ready?", "where is the test plan?", "the login page looks good now", "do we need a second review?", "thanks, works for me", "when do we freeze the code?"]
SAY = ["ok can, give me 10 min", "yes, just pushed it", "its in the shared folder", "not yet, still testing", "yup go ahead"]
for cid, kind, title, policy, reason in CHATS:
    for day in range(3, 46):
        if time.localtime(NOW - day * DAY).tm_wday > 4:
            continue
        for _ in range(random.randint(0, 4 if cid in ("c1", "c2", "c3") else 2)):
            at = time.localtime(NOW - day * DAY)
            t = time.mktime((at.tm_year, at.tm_mon, at.tm_mday, random.choice([9, 10, 10, 11, 11, 14, 15, 15, 16, 17]), random.randint(0, 59), random.randint(0, 59), 0, 0, -1))
            kb.run("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,'')", cid, int(t * 1000), random.choice(names[cid]), 0, random.choice(ASK))
            if cid != "c7":
                kb.run("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,'')", cid, int((t + random.randint(60, 2400)) * 1000), ME, 1, random.choice(SAY))
    for ago, me, who, text in TALK.get(cid, []):
        kb.run("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,'')", cid, int((NOW - ago * HOUR) * 1000), who, me, text)
    last = kb.value("SELECT MAX(ts) FROM messages WHERE chat=?", cid) or 0
    st.run("INSERT INTO chats(id,kind,title,policy,reason,relationship,tone,last_ts,seen,looked_ts,use_local) VALUES(?,?,?,?,?,?,?,?,?,?,?)", cid, kind, title, policy, reason, reason, "Short and friendly", last, NOW, last if cid in ("c3", "c4", "c6") else 0, int(cid == "c1"))
    for week in range(6):
        kb.put(f"teams:{cid}:{week}", "chat", title, f"{title} talks about the parcel app", cid, NOW - week * 7 * DAY)


def draft(chat, text, status, confidence, why, trace):
    ts = kb.value("SELECT MAX(ts) FROM messages WHERE chat=? AND me=0", chat)
    st.run("INSERT INTO drafts(chat,trigger_ts,status,text,original,confidence,why,trace,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)", chat, ts, status, text, text, confidence, why, json.dumps(trace), NOW - 600, NOW - 600)


draft("c1", "found it, the page keeps the old status for a day. fix is in review now, tested on 40 parcels. it goes out with the next release once its approved", "waiting", 0.91, "Both facts are in your notes and in Jira", {
    "sources": ["local", "teams", "jira"], "found": [
        {"question": "What makes the status old?", "source": "local", "answer": "The page keeps each status for 24 hours.", "sure": True, "facts": [{"fact": "The cache time was 24 hours, now 5 minutes", "ref": "parcel-app/docs/cache.md"}]},
        {"question": "Is the fix in the next release?", "source": "jira", "answer": "APP-214 is in review and on the list for the next release.", "sure": True, "facts": [{"fact": "APP-214: In review", "ref": "APP-214"}]}]})
draft("c5", "yes these are final, u can export them", "waiting", 0.74, "You said the new icons are in the file", {"sources": ["teams"], "found": [{"question": "Are the sizes final?", "source": "teams", "answer": "You shared the new icons today.", "sure": False, "facts": [{"fact": "New icons are in the file", "ref": "Design review"}]}]})
draft("c3", "its in the shared folder, under builds. use the newest one", "sent", 0.95, "Asked before", {})

# Jira
PEOPLE = {"me": ME, "daniel": "Daniel Lim", "priya": "Priya Nair", "farah": "Farah Aziz"}


def ticket(key, title, status, raised, comments=(), about="", kind="Bug", priority="Medium", solved=None, project="Parcel app", stage="new"):
    who = lambda a: {"accountId": a, "displayName": PEOPLE[a]}  # noqa: E731
    f = {"summary": title, "description": about, "created": iso(raised * DAY), "updated": iso((solved if solved is not None else raised / 3) * DAY), "assignee": who("me"), "reporter": who("priya"),
         "status": {"name": status, "statusCategory": {"key": "done" if solved is not None else stage}}, "issuetype": {"name": kind}, "priority": {"name": priority}, "project": {"key": key.split("-")[0], "name": project},
         "comment": {"comments": [{"id": str(9000 + n), "author": who(a), "created": iso(ago * DAY), "body": body} for n, (a, ago, body) in enumerate(comments)]}}
    if solved is not None:
        f["resolutiondate"] = iso(solved * DAY)
    jira.save({"key": key, "fields": f}, SITE, "me")


ABOUT = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Some parcels show the status of the day before. It is right again after a day."}]}, {"type": "table", "content": [
    {"type": "tableRow", "content": [{"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": t}]}]} for t in r]} for r in (("Parcel", "Page says", "Should say"), ("PX-1042", "On its way", "Delivered"), ("PX-1077", "Packed", "On its way"))]}]}
ticket("APP-214", "Tracking page shows an old status", "In review", 5, [("priya", 4.6, "Happens on the website and in the app."), ("farah", 2, "Support had 9 calls about this. Is there a fix we can tell them about?")], ABOUT, priority="High")
ticket("APP-219", "Address form refuses unit numbers with a slash", "In progress", 3, [("farah", 1.5, "12 customers so far, for example 12/3.")], "The form says the address is not valid.")
ticket("APP-217", "Search finds nothing for names with an apostrophe", "In progress", 4, [("daniel", 3.5, "For example O'Brien.")], "Searching a customer by name finds nobody when the name has an apostrophe.")
ticket("APP-221", "Map is blank on slow phones", "To do", 2, [("priya", 1, "Two phones in the test round.")], "The map stays white for about 20 seconds.")
ticket("APP-208", "Send a message when a parcel is late", "To do", 9, [("daniel", 6, "Which wording do we use? Aina decides.")], "Customers want to know before they call.", kind="Story")
LIVE = f"this is live now, receipts show the customers own time. checked on production, 20 of 20 receipts right, before 0 of 20\ncode: {REPO}/pull/52\ndeployed: https://github.com/example/deploy/commit/77c0e2a\nnot fixed: receipts sent before the fix keep the old time"
RECEIPTS = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Receipts show the time in London, not where the customer is. New samples go in the table."}]}, {"type": "table", "content": [
    {"type": "tableRow", "content": [{"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": t}]}]} for t in r]} for r in (("Receipt", "Shows", "Should show"), ("R-88213", "02:14", "10:14"), ("R-88240", "03:40", "11:40"))]}]}
ticket("APP-203", "Receipt has the wrong time zone", "Ready to review", 12, [("priya", 11.5, "Two samples are in the table."), ("farah", 6, "A customer asked about this again today. Any news?"), ("me", 2.9, LIVE)], RECEIPTS, priority="High", stage="indeterminate")
for n in range(64):
    done = random.uniform(6, 330)
    ticket(f"{('APP', 'WEB', 'OPS')[n % 3]}-{100 + n}", f"Older issue {n}", "Done", done + random.choice([0.4, 1, 2, 3, 5, 6, 9, 12, 20, 40]), solved=done, project=("Parcel app", "Website", "Operations")[n % 3])

# What agents do
WORK = [(41, "falcon", "Jira APP-214: tracking page shows an old status", "done", 26, 25.8, 22.5,
         f"Fixed on branch fix/fresh-status, pull request {REPO}/pull/58.\n\nCause: the page kept each status for 24 hours.\nTests: 212 pass. 40 of 40 parcels show the right status, before it was 27 of 40.\nNot live yet: it waits for a review."),
        (42, "hawk", "Jira APP-219: address form refuses a slash", "doing", 2.4, 2.3, None, "Found it: the check allows only letters and numbers. Writing tests for 30 real address shapes now."),
        (44, "wren", "Jira APP-217: search finds nothing for names with an apostrophe", "doing", 6, 5.9, None, "The search cut the name at the apostrophe. Fixed, pull request opened."),
        (43, "owl", "Jira APP-221: map is blank on slow phones", "blocked", 5, 4.9, 1.2, "The map loads all 4,000 stops at once. I have a fix that loads only what is on the screen.\n\nI need the test phones' numbers from you: run this and it lists them:\n! python3 tools/phones.py --list"),
        (40, "falcon", "Jira APP-203: receipt has the wrong time zone", "done", 120, 119.8, 112, f"Fixed on branch fix/receipt-time, pull request {REPO}/pull/52.\n\nCause: the receipt took the server's time zone.\nTests: 198 pass. 20 of 20 receipts show the customer's time, before it was 0 of 20."),
        (39, "wren", "Find why the night build is slow", "done", 98, 97, 92, "The pictures were built twice. 31 minutes before, 12 now.")]
for task, who, title, status, given, began, ended, note in WORK:
    at = lambda h: NOW - h * HOUR if h is not None else None  # noqa: E731
    st.run("INSERT INTO work VALUES(?,?,?,?,?,?,?,?)", task, who, title, status, note, at(given), at(began), at(ended))
    st.run("INSERT INTO handovers(task,session,title,note,chat,origin,created) VALUES(?,?,?,'','','jira',?)", task, who, title, at(given))
    st.run("INSERT INTO news(task,ts,who,status,text) VALUES(?,?,?,'doing','')", task, at(began), who)
    st.run("INSERT INTO news(task,ts,who,status,text) VALUES(?,?,?,?,?)", task, at(ended) or NOW - 1500, who, status, note)
st.run("INSERT INTO tickets(key,why,created) VALUES('APP-208','Someone needs to choose the wording of the message.',?)", NOW - 8 * HOUR)
for key, text, stands, status, ago in (
        ("APP-214", f"found it, the page kept each status for a day. fix is in review: {REPO}/pull/58. tested on 40 parcels, all 40 are right now, before it was 27. not live yet", "The fix is tested and waits for a review. It is not live.", "waiting", 0.6),
        ("APP-221", "found why, the map loads all 4,000 stops at once. fix is ready on my side but i need the test phones to confirm it first, will update here", "The cause is found. The fix waits for a test on the slow phones.", "waiting", 1.1),
        ("APP-203", LIVE, "The fix is live and checked in production. Receipts sent before it keep the old time.", "posted", 69.6)):
    st.run("INSERT INTO answers(key,text,stands,status,comment,url,why,updated) VALUES(?,?,?,?,'',?,'',?)", key, text, stands, status, f"https://{SITE}/browse/{key}?focusedCommentId=9002" if status == "posted" else "", NOW - ago * HOUR)
for n, (job, ago, detail) in enumerate([("local", 3.1, {"read": {"files": 212}}), ("teams", 3, {"chats": 7}), ("jira", 1.4, {"read": {"issues": 4}}), ("tickets", 1.2, {"given": 1, "need_you": 1}), ("answers", 0.6, {"written": 1}), ("poll", 0.2, {"unread": 3, "read": 3})]):
    st.run("INSERT INTO runs(job,status,detail,started,ended,calls,cost) VALUES(?,'done',?,?,?,?,?)", job, json.dumps(detail), NOW - ago * HOUR, NOW - ago * HOUR + 40 + 9 * n, n, n * 0.04)

# What it knows about this computer
local = store.kb("local")
KNOWN = [("Parcel app", "project"), (ME, "person"), ("Daniel Lim", "person"), ("Priya Nair", "person"), ("Farah Aziz", "person"), ("Marcus Tan", "person"), ("Sofia Reyes", "person"), ("Tracking page", "system"), ("Address form", "system"), ("Map", "system"),
         ("Website", "project"), ("Operations", "team"), ("Support", "team"), ("Design", "team"), ("Release list", "topic"), ("Test round 2", "topic"), ("Cache", "technology"), ("PostgreSQL", "technology"), ("React", "technology"), ("Python", "technology"), ("Example Post", "company"), ("Night build", "system"), ("Late parcels", "topic"), ("Receipts", "system")]
LINKS = [(0, 1), (0, 2), (0, 3), (0, 7), (0, 8), (0, 9), (0, 14), (0, 18), (0, 19), (0, 20), (0, 23), (7, 16), (7, 17), (7, 2), (8, 12), (8, 4), (9, 3), (9, 18), (10, 0), (10, 6), (10, 18), (11, 5), (11, 21), (12, 4), (12, 22), (13, 6), (13, 10), (14, 5), (14, 1), (15, 3), (15, 9), (21, 19), (21, 11), (22, 0), (23, 17), (1, 13), (2, 16)]
for source in (local, kb, store.kb("jira")):
    for n, (name, kind) in enumerate(KNOWN, 1):
        source.run("INSERT INTO entities VALUES(?,?,?,?,?)", n, name.lower(), name, kind, "")
    for a, b in LINKS:
        source.run("INSERT OR IGNORE INTO edges VALUES(?,?,'works with','p')", a + 1, b + 1)
for n, (folder, text) in enumerate([("parcel-app", "The app customers use to follow a parcel."), ("website", "The public website."), ("night-build", "Builds and tests everything at night."), ("release-notes", "What changed in each release.")]):
    local.run("INSERT INTO groups VALUES(?,?,?,'',?)", folder, folder.replace("-", " ").capitalize(), text, NOW - 2 * HOUR)
    local.run("INSERT INTO folders VALUES(?,'',?,?,?,?,?,?)", folder, folder, 300 + 90 * n, 9_000_000, 240 + 60 * n, 3 + n, NOW - n * DAY)
    for m in range(30):
        local.put(f"file:{folder}/{m}.md", "file", f"{folder}/note-{m}.md", text, folder, NOW - m * HOUR)

# Nothing real is reached from here
# What Bobot keeps about the code of each issue, and what it did by itself
def pull(n, state="OPEN", draft=False, checks="passed", failed=(), hours=5.0):
    return {"number": n, "url": f"{REPO}/pull/{n}", "state": state, "isDraft": draft, "baseRefName": "main", "headRefName": "", "head": "4be1c07a", "conflict": False, "checks": checks, "failed": list(failed),
            "created": iso(hours * HOUR), "merged": iso((hours - 30) * HOUR) if state == "MERGED" else ""}


def branch(name, commit, pulls, has=False):
    return {"repo": "example/parcel-app", "branch": name, "url": f"{REPO}/tree/{name}", "commit": commit, "commit_url": f"{REPO}/commit/{commit}", "open_url": REPO, "also": [], "pulls": pulls,
            "live": {"commit": "a90d2f1", "url": f"{REPO}/commit/a90d2f1", "checked": NOW, "command": "kubectl -n parcel get pods -o jsonpath={..image}", "has": has, "why": "",
                     "by": {"repo": "example/deploy", "commit": "77c0e2a", "url": "https://github.com/example/deploy/commit/77c0e2a", "at": NOW - 3 * DAY}}}


FACTS = {"APP-214": [branch("fix/fresh-status", "4be1c07", [pull(58, hours=23)])], "APP-219": [branch("fix/address-slash", "9d2e0b3", [pull(61, draft=True, checks="running", hours=0.9)])],
         "APP-217": [branch("fix/search-apostrophe", "c41aa90", [pull(60, checks="failed", failed=["Pytest"], hours=2.6)])], "APP-203": [branch("fix/receipt-time", "a90d2f1", [pull(52, state="MERGED", hours=113)], has=True)]}
for key, branches in FACTS.items():
    st.run("INSERT INTO facts VALUES(?,?,?)", key, json.dumps(branches), NOW)
BACK = "Your pull request is not ready: these checks failed: Pytest. Fix it on the same branch, test it and push. Do not merge it."
for ago, key, kind, text, n, task in ((111.9, "APP-203", "checked", "Bobot read the result of falcon against your rules: complete", 0, 40), (69.5, "APP-203", "moved", "Bobot moved it in Jira from In development to Ready to review", 0, None),
                                     (22.6, "APP-214", "passed", "Checks passed on #58", 58, None), (22.5, "APP-214", "checked", "Bobot read the result of falcon against your rules: complete", 0, 41),
                                     (2.6, "APP-217", "pull", "Pull request #60 was opened", 60, None), (2.2, "APP-217", "failed", "Checks failed on #60: Pytest", 60, None), (2.1, "APP-217", "sent-back", BACK, 0, 44),
                                     (0.9, "APP-219", "pull", "Pull request #61 was opened", 61, None)):
    st.run("INSERT INTO feed(ts,key,kind,text,link,task,mark) VALUES(?,?,?,?,?,?,'')", NOW - ago * HOUR, key, kind, text, f"{REPO}/pull/{n}" if n else "", task)
st.run("INSERT INTO news(task,ts,who,status,text) VALUES(44,?,'bobot','',?)", NOW - 2.1 * HOUR, BACK)
st.run("INSERT INTO verdicts VALUES(41,?,0,1,'','Review and merge pull request #58.',?)", facts.mark(WORK[0][7]), NOW - 22.5 * HOUR)
st.run("INSERT INTO verdicts VALUES(40,?,0,1,'','',?)", facts.mark(WORK[4][7]), NOW - 111.9 * HOUR)
settings.save({"jira_move_live": "Ready to review", "jira_move_started": True})
for n, (ago, key, who, kind, field, was, now) in enumerate((
        (0.4, "APP-221", "Priya Nair", "changed", "description", "The map stays white for about 20 seconds.\n|Phone|Seconds|\n|A12|21|", "The map stays white for about 20 seconds.\n|Phone|Seconds|\n|A12|21|\n|Moto G|34|"),
        (1.3, "APP-219", "Farah Aziz", "comment", "", "", "Two more customers today, both with a unit number like 12/3."),
        (3.2, "APP-217", "Daniel Lim", "changed", "priority", "Medium", "High"), (26, "APP-214", "Marcus Tan", "changed", "status", "In progress", "In review"))):
    st.run("INSERT INTO notices(key,hid,ts,who,kind,field,was,now,seen,told) VALUES(?,?,?,?,?,?,?,?,?,1)", key, f"demo:{n}", NOW - ago * HOUR, who, kind, field, was, now, int(ago > 20))
st.set_note("live_checks", {"example/parcel-app": {"command": ["kubectl", "-n", "parcel", "get", "pods"], "find": ""}})
code._seen[("live", "example/parcel-app")] = (NOW, {"commit": "a90d2f1", "why": "", "checked": NOW})
facts.state.update(github=True, at=NOW)
jobs.WATCH.count = 0

SESSIONS = [{"id": "", "name": n, "num": i, "agent": a, "status": s, "folder": f"/home/aina/{f}", "model": m, "goal": g, "last_seen": iso(60 * i)} for i, (n, a, s, f, m, g) in enumerate([
    ("falcon", "claude", "idle", "parcel-app", "claude-opus-5-6", ""), ("hawk", "claude", "busy", "parcel-app-form", "claude-opus-5-6", "The address form takes every real address"), ("owl", "claude", "idle", "parcel-app-map", "claude-opus-5-6", ""), ("wren", "codex", "busy", "night-build", "", "The night build takes under 10 minutes")], 1)]

def off(*_a, **_k):
    raise ValueError("This is a demo: nothing is sent and nothing runs")


engine.ask = teams.unread_count = jira._get = jira.save_token = agents._call = agents.hand_over = agents.say = agents.close = commands.run = jobs.start = off
jobs.scheduler, jobs.working_hours = lambda stop: None, lambda *_: True
jira.connected, issue.refresh, talk.read = lambda: True, lambda key: None, lambda *_a, **_k: []
issue._read = type("Read", (dict,), {"get": lambda self, key, default=None: {"at": time.time() - 20, "why": ""}})()
agents.sessions, agents.track = lambda: SESSIONS, lambda: None
# A clip the stuck agent made (a few made-up tones), and a talk about an idea
import math  # noqa: E402
import struct  # noqa: E402
import wave  # noqa: E402
from pathlib import Path  # noqa: E402

CLIP = Path(os.environ["BOBOT_HOME"]) / "map-load.wav"
with wave.open(str(CLIP), "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)  # noqa: E702
    R = random.Random(4)
    for burst in range(14):
        loud, long, pitch = R.uniform(0.25, 0.95), R.randint(2500, 8000), R.uniform(140, 320)
        w.writeframes(b"".join(struct.pack("<h", int(32000 * loud * math.sin(math.pi * n / long) * math.sin(2 * math.pi * pitch * n / 16000) * (0.6 + 0.4 * math.sin(n / 90)))) for n in range(long)))
        w.writeframes(b"\0\0" * R.randint(600, 2600))
# it sits with the agent's newest message, as a clip the agent named there would
sound.found = lambda work: [{"id": "demo", "name": "support-call-about-the-map.wav", "said": "", "where": "~/parcel-app/out", "size": CLIP.stat().st_size, "seconds": 6.0, "kind": "audio/wav", "path": str(CLIP),
                             "at": max([n["ts"] for n in work.get("news", []) if n["who"] not in ("you", "bobot")] + [t["ts"] for t in work.get("talk", []) if not t["me"]], default=None), "made": NOW - 1.3 * HOUR}] if work.get("task") == 43 else []
PLAN = {"ready": True, "title": "Late-parcel message by SMS or email", "name": "parcel-notify", "session": "", "folder": "~/Documents/parcel-notify", "why": "No running agent works on messages to customers, so this starts as its own small project.",
        "brief": "GOAL\nWhen a parcel is more than a day late, send the customer one message, by SMS or by email, as they chose in their profile.\n\nWHAT IS KNOWN\nThe wording is not decided: put it in one file so it can be changed without code.\n\nTEST\nUnit tests for who gets a message and when. Send nothing to real customers.\n\nDONE\nA pull request with the tests passing and a short README."}
for n, (ago, who, text, plan) in enumerate(((0.3, "you", "idea: let the customer choose sms or email for the late message. no agent has this i think, can we start one?", None),
                                            (0.28, "bobot", "Yes. **Nobody has it:** falcon, hawk and wren all work on the app itself, and the messages are their own small service.\n\nTwo things I kept open:\n- **The wording** is still yours to choose, so it goes in one file.\n- **Nothing is sent to real customers** while it is built.\n\nThe work is written down below. Change what you like, then start it.", PLAN))):
    st.run("INSERT INTO talks(key,ts,who,text,plan) VALUES('APP-208',?,?,?,?)", NOW - ago * HOUR, who, text, json.dumps(plan) if plan else "")
agents.as_last = lambda: {"claude": True}
pilot.soon = pilot.look = lambda *_a: None
jira.moves = lambda key: [{"id": str(n), "name": s, "to": s, "kind": k} for n, (s, k) in enumerate((("In development", "indeterminate"), ("Ready to review", "indeterminate"), ("Monitoring", "indeterminate"), ("Done", "done"), ("Rejected", "done")))]
jira.move = off
needs.PLIST = type("There", (), {"exists": lambda self: True})()

if __name__ == "__main__":
    import uvicorn
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # so the made-up home is deleted too
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 7790
    print(f"http://127.0.0.1:{port}/#key={settings.key()}", flush=True)
    uvicorn.run(server.app, host="127.0.0.1", port=port, log_level="warning")
