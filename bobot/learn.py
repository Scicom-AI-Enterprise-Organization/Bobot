"""Turns what was read into knowledge: the person's style, who is who, and a graph per source."""
import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from . import engine, rules, settings, store
from .ingest import local, teams

TEXT, WORDS = {"type": "string"}, {"type": "array", "items": {"type": "string"}}


def obj(**props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


ENTITY = obj(name=TEXT, type={"type": "string", "enum": ["person", "project", "team", "company", "technology", "topic", "system"]}, summary=TEXT, relation=TEXT)
LINK = obj(**{"from": TEXT, "to": TEXT, "relation": TEXT})
GROUPS = obj(groups={"type": "array", "items": obj(id=TEXT, name=TEXT, summary=TEXT, entities={"type": "array", "items": ENTITY},
                                                    links={"type": "array", "items": LINK})})
GRAPH_RULES = """You build a knowledge graph for one person's own assistant. For each group you are given, return:
- id: copied exactly
- name: a short human name
- summary: 1 to 3 plain sentences: what it is, its state, the person's part in it. Only what the text shows.
- entities: up to 12 people, projects, teams, companies, technologies, systems or topics that matter. Use one consistent, full name for each. `relation` says how the group relates to it, in 1 to 4 words.
- links: relations between those entities, by name.
Leave out anything private, such as health, pay, family or ID numbers."""
STYLE = obj(summary=TEXT, languages=WORDS, length=TEXT, tone=TEXT, punctuation=TEXT, habits=WORDS, greetings=WORDS, common_phrases=WORDS, avoid=WORDS,
            examples={"type": "array", "items": obj(situation=TEXT, reply=TEXT)})
PEOPLE = obj(chats={"type": "array", "items": obj(id=TEXT, relationship=TEXT, tone=TEXT, answer={"type": "boolean"}, reason=TEXT)})


def _batches(items, size):
    return [items[i:i + size] for i in range(0, len(items), size)]


def _swarm(jobs, work, progress, label):
    """Run `work` over all jobs side by side. One failure does not lose the others."""
    run, done, failed = engine.current_run(), 0, []

    def one(job):
        engine.attribute(run)
        return work(job)

    with ThreadPoolExecutor(settings.load()["parallel"]) as pool:
        for f in as_completed([pool.submit(one, j) for j in jobs]):
            try:
                f.result()
                done += 1
            except Exception as e:
                failed.append(str(e)[:200])
            progress(f"{label}: {done} of {len(jobs)}" + (f", {len(failed)} failed" if failed else ""))
    if failed and not done:
        raise RuntimeError(failed[0])
    return {"done": done, "failed": len(failed), **({"error": failed[0]} if failed else {})}


def _learn_groups(source, type_, batch):
    kb, by = store.kb(source), {b["grp"]: b for b in batch}
    text = "\n\n".join(engine.data(b["grp"], b["brief"]) for b in batch)
    out = engine.ask(f"The groups, each with its id in `about`:\n\n{text}", GROUPS, GRAPH_RULES)
    for g in out["groups"]:
        if g["id"] in by:
            b = by[g["id"]]
            kb.learn_group(g["id"], b.get("name") or g["name"], type_, g["summary"], b["stamp"], g["entities"], g["links"])


def learn_local(progress=lambda t: None) -> dict:
    groups = local.stale_groups(settings.load()["max_projects"])

    def work(batch):
        _learn_groups("local", "project", [{**g, "brief": local.brief(g["grp"])} for g in batch])

    return _swarm(_batches(groups, 5), work, progress, "Project groups")


def learn_jira(progress=lambda t: None) -> dict:
    kb, groups = store.kb("jira"), []
    for r in kb.all("SELECT i.grp, MAX(i.stamp) stamp, g.stamp old FROM items i LEFT JOIN groups g ON g.grp=i.grp GROUP BY i.grp"):
        if r["stamp"] != r["old"]:
            rows = kb.all("SELECT id FROM items WHERE grp=? ORDER BY mtime DESC LIMIT 25", r["grp"])
            groups.append({**r, "brief": "\n---\n".join(kb.text(x["id"], 700) for x in rows)[:14000]})
    return _swarm(_batches(groups, 2), lambda b: _learn_groups("jira", "project", b), progress, "Jira projects")


def _stale_chats() -> list[dict]:
    """Chats not learned yet, or with 15 or more messages since."""
    kb, st, out = store.kb("teams"), store.state(), []
    for c in st.all("SELECT * FROM chats WHERE last_ts>0"):
        g = kb.one("SELECT stamp FROM groups WHERE grp=?", c["id"])
        n = kb.value("SELECT COUNT(*) FROM messages WHERE chat=?", c["id"])
        if g is None or n - int(g["stamp"] or 0) >= 15:
            out.append({"grp": c["id"], "name": c["title"], "kind": c["kind"], "stamp": str(n),
                        "brief": teams.render(teams.recent(c["id"], 80))[-9000:]})
    return out


def _learn_people(batch):
    st, me = store.state(), teams.my_name()
    text = "\n\n".join(engine.data(f"{c['grp']} ({c['kind']}: {c['name']})", c["brief"]) for c in batch)
    out = engine.ask(
        f"The person is {me}. For each chat (its id comes first in `about`, before the bracket) say: relationship (who this is to {me}, one line), "
        f"tone (how {me} writes here compared with their usual way, one line), answer (true when {me} takes part in this chat and is expected to "
        f"answer; false for alerts, broadcasts and chats they only read), and reason (one short sentence).\n\n{text}",
        PEOPLE, "You describe someone's work chats for their own assistant, from the messages only. Say so when the messages do not show something.")
    ids = {c["grp"] for c in batch}
    for c in out["chats"]:
        if c["id"] in ids:
            st.run("UPDATE chats SET relationship=?, tone=? WHERE id=?", c["relationship"][:400], c["tone"][:400], c["id"])
            # Learning may only choose between draft and ignore. Only the person turns on automatic replies.
            st.run("UPDATE chats SET policy=?, reason=? WHERE id=? AND policy_by='bobot' AND kind NOT IN ('self','bot','channel')",
                   "draft" if c["answer"] else "ignore", c["reason"][:300], c["id"])


def learn_teams(progress=lambda t: None) -> dict:
    stale = _stale_chats()
    jobs = [("graph", b) for b in _batches(stale, 4)]
    jobs += [("people", b) for b in _batches([c for c in stale if c["kind"] != "self"], 4)]
    out = _swarm(jobs, lambda j: _learn_people(j[1]) if j[0] == "people" else _learn_groups("teams", "topic", j[1]), progress, "Chat groups")
    learn_style(progress)
    return out


def learn_style(progress=lambda t: None, force: bool = False) -> dict | None:
    st, kb = store.state(), store.kb("teams")
    mine = kb.value("SELECT COUNT(*) FROM messages WHERE me=1") or 0
    old = st.note("style") or {}
    if mine < 15 or (not force and (old.get("edited") or mine < old.get("from_messages", 0) * 1.25)):
        return None
    progress("Learning how you write")
    names = {c["id"]: c["title"] for c in st.all("SELECT id,title FROM chats")}
    parts = []
    for r in kb.all("SELECT chat, COUNT(*) n FROM messages WHERE me=1 GROUP BY chat ORDER BY n DESC LIMIT 14"):
        lines = []
        for m in kb.all("SELECT * FROM messages WHERE chat=? AND me=1 ORDER BY ts DESC LIMIT 30", r["chat"]):
            before = kb.one("SELECT who,text FROM messages WHERE chat=? AND ts<? AND me=0 ORDER BY ts DESC LIMIT 1", r["chat"], m["ts"])
            lines.append((f"{before['who']}: {before['text'][:200]}\n" if before else "") + f"  ME: {m['text'][:400]}")
        parts.append(engine.data(names.get(r["chat"], "chat"), "\n".join(lines)))
    style = engine.ask(
        "Lines starting with ME were written by the person. Describe exactly how they write, so someone else could write a reply nobody would tell "
        "apart: languages and how they mix them, usual length, capitals, punctuation, typos they leave in, emoji, laughter, how they say yes, no and "
        "'I don't know'. Everything except `examples` is also used for replies to other people, so name no person, project or customer there. In `examples` give 8 real exchanges (copy the reply word for word, describe the situation "
        "in a few words).\n\n" + "\n\n".join(parts),
        STYLE, "You study one person's writing for their own assistant.")
    style.update(from_messages=mine, learned=time.time())
    st.set_note("style", style)
    return style


def style_text(alone: bool = False) -> str:
    """`alone`: for a reply nobody looks at first. It leaves out the examples, which quote other chats."""
    s, own = store.state().note("style"), rules.text("replies")
    own = own and "\n" + own
    if not s:
        return "Not learned yet. Write short, plain and friendly." + own
    return json.dumps({k: v for k, v in s.items() if k not in ("from_messages", "learned", "edited", *(["examples"] if alone else []))}, ensure_ascii=False, indent=1) + own
