"""Numbers about the person's work: when they are active, who asks, who answers, and how long issues take.

Counted from what Bobot has read, with no model involved.
"""
import json
import re
import time
from collections import defaultdict
from statistics import median

from . import store
from .ingest import teams

DAY = 86400
APPS = {"Workflows", "Power Automate"}  # Teams apps that post under their own name
ASKS = re.compile(r"\?|^\W*(can|could|would|do|does|did|is|are|how|what|when|where|which|who|why|any|boleh|macam mana|bila|apa|siapa|kenapa|mana|ada)\b", re.I)
GREETING = re.compile(r"^\W*(hi|hey|hello|hai|bro|salam|morning|good (morning|afternoon|evening))\b", re.I)
SPREAD = (("Same day", 1), ("1 to 3 days", 4), ("4 to 7 days", 8), ("8 to 14 days", 15), ("15 to 30 days", 31), ("31 to 90 days", 91), ("Over 90 days", float("inf")))  # below this many days


def _spread(days: list[float]) -> list[dict]:
    out, low = [], 0.0
    for label, high in SPREAD:
        out.append({"label": label, "n": sum(low <= d < high for d in days)})
        low = high
    return out


def _ranked(rows: dict, least: int = 1) -> list[dict]:
    return sorted(({"name": k, **v} for k, v in rows.items() if v["n"] >= least), key=lambda r: -r["n"])


def talk(days: int = 0) -> dict:
    """Teams. `days` limits it to the newest days, 0 is everything read."""
    me = teams.my_name()
    since = (time.time() - days * DAY) * 1000 if days else 0
    kinds = {c["id"]: c["kind"] for c in store.state().all("SELECT id,kind FROM chats")}
    names = [re.escape(n) for n in {me, me.split(" ")[0]} if n]
    called = re.compile(r"\b(" + "|".join(names) + r")\b", re.I) if names else None
    mine, theirs = ([[0] * 24 for _ in range(7)] for _ in range(2))
    asks, answers_me = defaultdict(int), defaultdict(list)
    my_waits, chats, first = defaultdict(list), defaultdict(list), None
    for m in store.kb("teams").all("SELECT chat,ts,who,me,text FROM messages WHERE ts>=? ORDER BY ts", since):
        if m["who"] in APPS or kinds.get(m["chat"]) in ("self", "bot", "channel"):
            continue
        first = first or m["ts"]
        at = time.localtime(m["ts"] / 1000)
        (mine if m["me"] else theirs)[at.tm_wday][at.tm_hour] += 1
        chats[m["chat"]].append(m)
        # In a group a question counts as yours only when it names you
        said = GREETING.sub("", called.sub("", m["text"]) if called else m["text"])  # "hi Aina, can you check" asks too
        if not m["me"] and ASKS.search(said) and (kinds.get(m["chat"]) == "dm" or (called and called.search(m["text"]))):
            asks[m["who"]] += 1
    for chat, rows in chats.items():
        waiting = None  # the first message of the side that has not been answered yet
        for m in rows:
            if waiting and waiting["me"] != m["me"]:
                wait = (m["ts"] - waiting["ts"]) / 1000
                if wait < DAY:  # after a day it is a new conversation, not an answer
                    if m["me"]:
                        if kinds.get(chat) == "dm":
                            my_waits[waiting["who"]].append(wait)
                    else:
                        answers_me[m["who"]].append(wait)
                waiting = m
            elif not waiting or m["ts"] - waiting["ts"] > DAY * 1000:  # asked again after a day: the wait starts over
                waiting = m
    every = [w for ws in my_waits.values() for w in ws]
    return {
        "from": first and first / 1000, "messages": sum(map(sum, mine)) + sum(map(sum, theirs)), "mine_total": sum(map(sum, mine)),
        "mine": mine, "theirs": theirs, "asks": _ranked({k: {"n": n} for k, n in asks.items()}),
        "answers_me": _ranked({k: {"n": len(w), "wait": median(w)} for k, w in answers_me.items()}),
        "my_waits": _ranked({k: {"n": len(w), "wait": median(w)} for k, w in my_waits.items()}, least=3),
        "my_wait": median(every) if every else None,
    }


def _when(text: str | None) -> float | None:
    try:
        return time.mktime(time.strptime((text or "")[:19], "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        return None


def issues(days: int = 0) -> dict:
    """Jira issues assigned to the person: from raised to done, and how old the open ones are."""
    now, took, by, months, age = time.time(), [], defaultdict(list), defaultdict(int), []
    for r in store.kb("jira").all("SELECT meta FROM items"):
        m = json.loads(r["meta"])
        made, solved = _when(m.get("created")), _when(m.get("solved"))
        if not m.get("mine") or not made:
            continue
        if not m.get("closed"):
            age.append((now - made) / DAY)
        elif solved and (not days or solved >= now - days * DAY):
            took.append(max(0.0, (solved - made) / DAY))
            by[m.get("project") or "Other"].append(took[-1])
            months[time.strftime("%Y-%m", time.localtime(solved))] += 1
    year, month, line = *time.localtime(now)[:2], []
    for _ in range(12):
        line.append({"month": f"{year}-{month:02}", "n": months[f"{year}-{month:02}"]})
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return {"solved": len(took), "median": median(took) if took else None, "spread": _spread(took), "months": line[::-1],
            "projects": _ranked({k: {"n": len(d), "days": median(d)} for k, d in by.items()}, least=3), "open": len(age), "age": _spread(age)}
