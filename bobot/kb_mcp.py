"""Read-only knowledge tools for the agents. Started with the sources one agent may see:
python -m bobot.kb_mcp teams   gives no way to reach what was read from this computer."""
import sys
import time

from mcp.server.fastmcp import FastMCP

from . import settings, store

# "teams" is all of Teams, "teams=<chat id>" only that chat
SCOPE = {a.partition("=")[0]: a.partition("=")[2] or None for a in sys.argv[1:]}
ALLOWED = [s for s in SCOPE if s in settings.SOURCES]
server = FastMCP("kb")


def _pick(source: str) -> list[str]:
    if source and source not in ALLOWED:
        raise ValueError(f"source must be one of: {', '.join(ALLOWED)}")
    return [source] if source else ALLOWED


@server.tool()
def search(query: str, source: str = "", limit: int = 8) -> str:
    """Search what is known. Use a few specific words; try other words when nothing useful comes back.
    Each result starts with a reference to pass to `read`."""
    out = []
    for name in _pick(source):
        for r in store.kb(name).search(query, max(1, min(limit, 20)), SCOPE[name]):
            day = time.strftime("%Y-%m-%d", time.localtime(r["mtime"])) if r["mtime"] else ""
            out.append(f"[{name}:{r['id']}] {r['title']} ({r['kind']}, {r['grp']}, {day})\n{r['text']}")
    return "\n\n".join(out) or "Nothing found."


@server.tool()
def read(ref: str) -> str:
    """Read one search result in full, by its reference, such as teams:12."""
    name, _, item = ref.strip("[] ").partition(":")
    _pick(name or "?")
    kb = store.kb(name)
    if SCOPE[name] and kb.value("SELECT grp FROM items WHERE id=?", int(item)) != SCOPE[name]:
        return "Nothing there."
    return kb.text(int(item)) or "Nothing there."


if __name__ == "__main__":
    server.run()
