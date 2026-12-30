"""What other people changed or said on the person's Jira issues: the news Jira also sends to Teams, kept where the work is."""
import difflib

from . import store

LONG = ("description", "environment")  # shown as what was added and removed, not as the whole text twice


def diff(was: str, now: str, most: int = 30) -> list[str]:
    """The lines that came and went, each with + or - in front."""
    a, b = ([line.strip() for line in t.splitlines() if line.strip()] for t in (was or "", now or ""))
    return [f"{d[0]} {d[2:]}" for d in difflib.ndiff(a, b) if d[:2] in ("+ ", "- ")][:most]


def listed(limit: int = 60) -> dict:
    """Newest first. Several changes of one thing by one person within a few minutes are one piece of news: from how it was to how it is."""
    st, rows, newest = store.state(), [], {}
    for r in st.all("SELECT * FROM notices ORDER BY ts DESC, id DESC LIMIT ?", limit * 3):
        last = newest.get((r["key"], r["who"], r["field"])) if r["kind"] == "changed" else None
        if last and last["oldest"] - r["ts"] < 600:
            last |= {"was": r["was"], "oldest": r["ts"], "seen": min(last["seen"], r["seen"]), "ids": last["ids"] + [r["id"]]}  # an older step of the same change
        else:
            rows.append({**r, "oldest": r["ts"], "ids": [r["id"]]})
            if r["kind"] == "changed":
                newest[(r["key"], r["who"], r["field"])] = rows[-1]
    rows = rows[:limit]
    titles = {r["uri"][5:]: r["title"] for r in store.kb("jira").all("SELECT uri,title FROM items")} if rows else {}
    items = [{"id": r["id"], "ids": r["ids"], "key": r["key"], "title": titles.get(r["key"], r["key"])[len(r["key"]) + 1:], "ts": r["ts"], "who": r["who"], "kind": r["kind"], "field": r["field"], "seen": r["seen"],
              "was": "" if r["field"] in LONG else r["was"][:300], "now": "" if r["field"] in LONG else r["now"][:600], "lines": diff(r["was"], r["now"]) if r["field"] in LONG else []} for r in rows]
    items = [i for i in items if i["kind"] == "comment" or i["lines"] or i["was"] != i["now"]]
    return {"unread": sum(1 for i in items if not i["seen"]), "items": items}


def seen(ids: list[int] | None = None, read: bool = True):
    """All of it is read, or only the pieces named. A piece can be made new again."""
    st = store.state()
    if ids is None:
        st.run("UPDATE notices SET seen=1 WHERE seen=0")
    for i in (ids or [])[:500]:
        st.run("UPDATE notices SET seen=? WHERE id=?", int(read), int(i))
