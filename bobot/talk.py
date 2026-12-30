"""What the person and a Claude Code session said to each other in the session's own window. Only shown on the dashboard:
it is never searched, learned from or used in a reply."""
import json
import re
from datetime import datetime
from pathlib import Path

from . import privacy

PROJECTS = Path.home() / ".claude" / "projects"
TAIL = 12_000_000  # bytes from the end: these files grow to many MB
PASTED = re.compile(r"</?pasted_content[^>]*>")


def read(session: str, since: float, until: float | None = None, most: int = 12) -> list[dict]:
    """What the person typed and how the agent ended each turn, oldest first. Not the steps in between."""
    path = next(PROJECTS.glob(f"*/{session}.jsonl"), None) if re.fullmatch(r"[0-9a-f-]{36}", session or "") else None
    if not path:
        return []
    out = []
    with path.open("rb") as f:
        skip = path.stat().st_size - TAIL
        if skip > 0:
            f.seek(skip)
            f.readline()
        for line in f:
            if b"end_turn" not in line and b"human" not in line:
                continue
            try:
                d = json.loads(line)
                ts, said = datetime.fromisoformat(d["timestamp"]).timestamp(), d["message"]
            except (ValueError, KeyError, TypeError):
                continue
            if ts < since or (until and ts > until) or d.get("isSidechain") or d.get("isMeta"):
                continue
            me = d.get("type") == "user"
            if (d.get("origin") or {}).get("kind") != "human" if me else said.get("stop_reason") != "end_turn":
                continue
            c = said.get("content")
            text = c if isinstance(c, str) else "\n".join(b["text"] for b in c or [] if b.get("type") == "text")
            text = PASTED.sub("", text).strip()
            if text and not text.startswith("[agent-agent]"):  # typed there by agent-agent to wake it
                out.append({"ts": ts, "me": me, "text": privacy.redact(text)[:6000]})
    return out[-most:]
