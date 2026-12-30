"""Commands an agent asks the person to run. The page shows the command and the script it starts, and the person's click runs it.
Only what the agent itself wrote counts: never what was asked of it, which can quote tickets and chats."""
import hashlib
import logging
import os
import re
import shlex
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path

from . import agents, engine, privacy, store

log = logging.getLogger("bobot")
BANG = re.compile(r"^\s*`?!\s+(\S.*?)`?\s*$", re.M)  # "! command", as typed in Claude Code
ASKED = re.compile(r"^[^\n]*\brun(?: this| it)?(?: \w+){0,3}:[*\s]*`?([\w./~][^\n`]*?)`?\s*$", re.I | re.M)
LIMIT, KEEP = 3600, 20_000
_live: dict[int, subprocess.Popen] = {}
_starting = threading.Lock()


def _is_program(command: str) -> bool:
    try:
        words = shlex.split(command)
    except ValueError:
        return False
    first = next((w for w in words if not re.fullmatch(r"\w+=.*", w)), "")
    return bool(first) and (first == "cd" or bool(shutil.which(os.path.expanduser(first))))


def find(text: str) -> list[str]:
    return [c for c in dict.fromkeys(m[1].strip() for p in (BANG, ASKED) for m in p.finditer(text or "")) if len(c) < 2000 and _is_program(c)]


def describe(command: str, folder: str) -> dict:
    """The command, the scripts it names, and a mark of both: what runs is what was shown."""
    mark, scripts = hashlib.sha256(command.encode() + b"\0" + folder.encode()), []
    for word in shlex.split(command):
        path = Path(folder or "/", os.path.expanduser(word))
        if "/" not in word and "." not in word or not path.is_file() or path.stat().st_size > 300_000:
            continue
        raw = path.read_bytes()
        mark.update(raw)
        if b"\0" not in raw[:4000]:
            scripts.append({"path": str(path), "text": privacy.redact(raw.decode(errors="replace"))[:60_000]})
    return {"command": command, "mark": mark.hexdigest()[:24], "scripts": scripts}


def offered(work: dict, talk: list[dict], folder: str) -> list[dict]:
    """What the agent asks for now: from its newest note and its newest message, not from older ones."""
    if work["status"] == "todo":
        return []
    texts = [work["note"], next((t["text"] for t in reversed(talk) if not t["me"]), "")]
    return [describe(c, folder) for c in dict.fromkeys(c for t in texts for c in find(t))]


def ran(task: int) -> list[dict]:
    return store.state().all("SELECT * FROM commands WHERE task=? ORDER BY id DESC LIMIT 10", task)


def run(work: dict, folder: str, choices: list[dict], mark: str) -> int:
    """The person pressed Run. `mark` is what they saw: a command or script that changed since does not run."""
    st, chosen = store.state(), next((c for c in choices if c["mark"] == mark), None)
    if not chosen:
        raise ValueError("The command or its script changed since you saw it. Look at it again")
    with _starting:
        if st.one("SELECT 1 FROM commands WHERE task=? AND command=? AND status='running'", work["task"], chosen["command"]):
            raise ValueError("It is running already")
        # A login shell, so it finds the person's own programs. Nothing can be typed into it
        proc = subprocess.Popen([os.environ.get("SHELL") or "/bin/bash", "-lc", chosen["command"]], cwd=folder if Path(folder or "").is_dir() else Path.home(), env=engine.clean_env(PYTHONUNBUFFERED="1"),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        id_ = st.run("INSERT INTO commands(task,command,status,output,started) VALUES(?,?,'running','',?)", work["task"], chosen["command"], time.time())
        _live[id_] = proc
    threading.Thread(target=_follow, args=(id_, proc, work["task"], chosen["command"]), daemon=True, name=f"command-{id_}").start()
    return id_


def _follow(id_: int, proc: subprocess.Popen, task: int, command: str):
    st, out, saved = store.state(), "", 0.0
    late = threading.Timer(LIMIT, stop, (id_,))
    late.daemon = True
    late.start()
    try:
        for line in iter(proc.stdout.readline, b""):
            out = (out + line.decode(errors="replace"))[-KEEP * 2:]
            if time.time() - saved > 1:
                st.run("UPDATE commands SET output=? WHERE id=?", privacy.redact(out)[-KEEP:], id_)
                saved = time.time()
        code = proc.wait()
    finally:
        late.cancel()
        _live.pop(id_, None)
    out, stopped = privacy.redact(out)[-KEEP:].strip(), st.value("SELECT status FROM commands WHERE id=?", id_) == "stopped"
    st.run("UPDATE commands SET status=?, output=?, code=?, ended=? WHERE id=?", "stopped" if stopped else "failed" if code else "done", out, code, time.time(), id_)
    try:
        agents.say(task, f"I ran your command from Bobot: {command}\n" + ("I stopped it before it ended." if stopped else f"It ended with code {code}.") + f"\nThe end of its output:\n{out[-3000:] or '(nothing)'}")
    except agents.AgentsError:
        log.warning("The agent could not be told that command %s ended", id_)


def stop(id_: int):
    proc = _live.get(id_)
    if proc and proc.poll() is None:
        store.state().run("UPDATE commands SET status='stopped' WHERE id=?", id_)
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass


def recover():
    store.state().run("UPDATE commands SET status='unknown', ended=? WHERE status='running'", time.time())
