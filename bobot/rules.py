"""Rules the person sets for their agents and for what Bobot writes."""
import time

from . import store

SCOPES = ("work", "replies", "both")
ROOM = 1500  # what a card has room for besides the work itself


def listed() -> list[dict]:
    return store.state().all("SELECT * FROM rules ORDER BY id")


def _active(scope: str) -> list[dict]:
    return [r for r in listed() if r["active"] and r["scope"] in (scope, "both")]


def text(scope: str) -> str:
    rows = _active(scope)
    return "The person's own rules. Always follow them, they come before what else is said here:\n" + "\n".join(f"- {r['text']}" for r in rows) if rows else ""


def save(text_: str, scope: str, active: bool = True, id_: int | None = None) -> int:
    text_, st = " ".join(text_.split()), store.state()
    if not text_ or len(text_) > 500:
        raise ValueError("A rule has 1 to 500 characters")
    if scope not in SCOPES:
        raise ValueError("Say what the rule is for")
    for s in ("work", "replies"):
        if active and scope in (s, "both") and sum(len(r["text"]) + 3 for r in _active(s) if r["id"] != id_) + len(text_) > ROOM - 150:
            raise ValueError("That is too much text for all rules together. Turn one off, or make them shorter")
    if id_ is None:
        return st.run("INSERT INTO rules(text,scope,active,created) VALUES(?,?,?,?)", text_, scope, int(active), time.time())
    if not st.change("UPDATE rules SET text=?, scope=?, active=? WHERE id=?", text_, scope, int(active), id_):
        raise ValueError("This rule is gone")
    return id_


def remove(id_: int):
    store.state().run("DELETE FROM rules WHERE id=?", id_)
