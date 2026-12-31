"""Settings, kept in ~/.bobot/settings.json. Everything Bobot stores lives in that folder."""
import contextlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from pathlib import Path

HOME = Path(os.environ.get("BOBOT_HOME", Path.home() / ".bobot"))
SOURCES = ("local", "teams", "jira")
MODELS = ("opus", "sonnet", "haiku", "fable")

DEFAULTS = {
    # What thinks
    "engine": "claude",    # claude | codex. Chrome is always driven by Claude: only it has Claude in Chrome
    "model": "opus",       # for Claude
    "codex_model": "",     # empty: the default of Codex
    "browser_model": "",  # empty: same as model
    "swarm_size": 3,      # agents looking things up for one reply
    "parallel": 3,        # Claude processes at once, over everything Bobot does
    # Replies
    "reply_mode": "draft",  # off | draft | auto (auto still needs the chat set to auto)
    "min_confidence": 0.8,
    # Teams
    "teams_url": "https://teams.cloud.microsoft/",
    "teams_poll_minutes": 10,
    "teams_watch": True,  # look at the unread count in the title of an open Teams tab, and check at once when it goes up
    "teams_history": 60,
    "teams_skip_unread_on_sync": True,  # opening a chat marks it as read
    "work_days": [0, 1, 2, 3, 4],
    "work_start": 9,
    "work_end": 18,
    # This computer
    "roots": ["~"],
    "exclude": [],
    "private_words": [],
    "local_scan_minutes": 60,
    "max_projects": 60,
    # Connections
    "jira_enabled": True,
    "jira_site": "",   # such as company.atlassian.net
    "jira_email": "",
    "jira_minutes": 10,
    "jira_from": "",   # work only on issues raised from this day, such as 2026-12-01
    "jira_until": "",  # until this day
    "jira_auto": False,  # give those issues to coding agents without asking
    "jira_auto_at_once": 3,
    "jira_post_auto": False,  # post a reply by itself once the work was checked as complete and nothing is left for the person
    "jira_move_started": False,  # an issue that is still to do goes to its in-progress status when an agent starts on it
    "jira_move_live": "",        # the status an issue goes to once its fix is live and the reply about it is posted. Empty: never
    "agents_enabled": True,
    "agents_url": "http://127.0.0.1:7717",
    # Nothing runs by itself until the person has turned it on
    "autopilot": False,
}
LIMITS = {"swarm_size": (1, 6), "parallel": (1, 6), "teams_poll_minutes": (3, 240), "teams_history": (10, 400),
          "work_start": (0, 23), "work_end": (1, 24), "local_scan_minutes": (10, 1440), "max_projects": (5, 500),
          "jira_minutes": (10, 1440), "jira_auto_at_once": (1, 8), "min_confidence": (0.5, 1.0)}
CHOICES = {"engine": ("claude", "codex"), "model": MODELS, "browser_model": ("", *MODELS), "reply_mode": ("off", "draft", "auto")}
_lock = threading.Lock()


def home() -> Path:
    HOME.mkdir(parents=True, exist_ok=True)
    os.chmod(HOME, 0o700)
    return HOME


def key() -> str:
    """The dashboard's key, made once. Only this person can read the file."""
    path = home() / "key"
    for _ in range(3):
        with contextlib.suppress(FileNotFoundError):
            if len(found := path.read_text().strip()) >= 32:
                return found
            path.unlink(missing_ok=True)  # empty or damaged: never accept it
        tmp = path.with_name(f"key.{secrets.token_hex(4)}")
        with open(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as f:
            f.write(secrets.token_urlsafe(32))
        with contextlib.suppress(FileExistsError):  # another process was first: use its key
            os.link(tmp, path)  # appears whole or not at all
        tmp.unlink()
    raise RuntimeError(f"Could not make {path}")


def rekey():
    """The key got out: it is worth nothing after this. Every browser gets the new one with `bobot open`."""
    (home() / "key").unlink(missing_ok=True)


def proof(nonce: str) -> str:
    """Shows that a server on the port is this Bobot, without giving the key away."""
    return hmac.new(key().encode(), nonce.encode(), "sha256").hexdigest()


def load() -> dict:
    try:
        saved = json.loads((home() / "settings.json").read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        saved = {}
    return {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}


def check(changes: dict) -> dict:
    """Returns the changes when every one is valid, otherwise raises ValueError."""
    for key, value in changes.items():
        if key not in DEFAULTS:
            raise ValueError(f"unknown setting: {key}")
        kind = type(DEFAULTS[key])
        if kind is float and type(value) is int:
            value = changes[key] = float(value)
        if type(value) is not kind:
            raise ValueError(f"{key} must be {kind.__name__}")
        if key in LIMITS and not LIMITS[key][0] <= value <= LIMITS[key][1]:
            raise ValueError(f"{key} must be between {LIMITS[key][0]} and {LIMITS[key][1]}")
        if key in CHOICES and value not in CHOICES[key]:
            raise ValueError(f"{key} must be one of {', '.join(c or 'empty' for c in CHOICES[key])}")
    if changes.get("jira_site") and not re.fullmatch(r"[a-z0-9-]+\.atlassian\.net", changes["jira_site"]):
        raise ValueError("jira_site must look like company.atlassian.net")
    for key in ("jira_from", "jira_until"):
        if changes.get(key):
            try:
                time.strptime(changes[key], "%Y-%m-%d")
            except ValueError:
                raise ValueError(f"{key} must be a day such as 2026-12-31") from None
    if not re.fullmatch(r"[^\x00-\x1f]{0,60}", changes.get("jira_move_live", "")):
        raise ValueError("jira_move_live must be the name of a status")
    if not re.fullmatch(r"[\w.:/-]{0,80}", changes.get("codex_model", "")):
        raise ValueError("codex_model must be a model name")
    if "agents_url" in changes and not changes["agents_url"].startswith(("http://127.0.0.1:", "http://localhost:")):
        raise ValueError("agents_url must be on this computer")
    if "teams_url" in changes and changes["teams_url"].rstrip("/") not in (
            "https://teams.cloud.microsoft", "https://teams.microsoft.com", "https://teams.microsoft.com/v2"):
        raise ValueError("teams_url must be a Microsoft Teams address")
    return changes


def save(changes: dict) -> dict:
    with _lock:
        new = {**load(), **check(dict(changes))}
        path = home() / "settings.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(new, indent=2))
        os.chmod(tmp, 0o600)
        tmp.replace(path)
        return new
