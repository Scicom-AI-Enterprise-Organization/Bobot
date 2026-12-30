"""The `bobot` command."""
import argparse
import json
import logging
import os
import plistlib
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

PORT = 7788
PLIST = Path.home() / "Library/LaunchAgents/ai.bobot.plist"


def serve(port: int, open_page: bool):
    import threading

    import uvicorn

    from . import settings
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("pypdf").setLevel(logging.CRITICAL)
    settings.home()
    if open_page:
        threading.Thread(target=open_dashboard, args=(port, 15), daemon=True).start()
    print(f"Bobot is at http://127.0.0.1:{port}/")
    uvicorn.run("bobot.server:app", host="127.0.0.1", port=port, log_level="warning")


def open_dashboard(port: int, wait: float = 0, show=webbrowser.open) -> bool:
    """Hand the key to the browser, but only once the server on this port has shown that it is this Bobot."""
    import hmac
    import secrets
    import urllib.request

    from . import settings
    until = time.time() + wait
    while True:
        nonce = secrets.token_hex(16)
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/hello?nonce={nonce}", timeout=3) as r:
                if hmac.compare_digest(str(json.load(r).get("proof")), settings.proof(nonce)):
                    show(f"http://127.0.0.1:{port}/#key={settings.key()}")
                    return True
        except (OSError, ValueError, AttributeError):
            pass
        if time.time() >= until:
            return False
        time.sleep(0.3)


def run_job(job: str):
    from . import jobs, store
    logging.getLogger("pypdf").setLevel(logging.CRITICAL)
    run, last = jobs.start(job), ""
    while True:
        row = store.state().one("SELECT * FROM runs WHERE id=?", run)
        if row["detail"] != last:
            last = row["detail"]
            print(last, flush=True)
        if row["status"] != "running":
            print(f"{row['status']}: {row['calls']} agent runs, ${row['cost']:.2f} at API prices")
            sys.exit(row["status"] != "done")
        time.sleep(1)


def service(on: bool):
    if sys.platform != "darwin":
        sys.exit("The service is for macOS. On Linux, start `bobot serve` from a systemd user unit.")
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", domain, str(PLIST)], capture_output=True)
    if not on:
        PLIST.unlink(missing_ok=True)
        print("Bobot no longer starts by itself")
        return
    from . import settings
    log = str(settings.home() / "bobot.log")
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_bytes(plistlib.dumps({
        "Label": "ai.bobot", "ProgramArguments": [sys.executable, "-m", "bobot.cli", "serve"], "RunAtLoad": True, "KeepAlive": True,
        "WorkingDirectory": str(settings.home()), "StandardOutPath": log, "StandardErrorPath": log,
        "EnvironmentVariables": {"PATH": os.environ["PATH"], "BOBOT_HOME": str(settings.HOME)}}))
    subprocess.run(["launchctl", "bootstrap", domain, str(PLIST)], check=True)
    print("Bobot now runs by itself and starts when you log in. Open it with: bobot open")


def connect_jira():
    import getpass

    from . import settings
    from .ingest import jira
    print("Make an API token at https://id.atlassian.com/manage-profile/security/api-tokens")
    cfg = settings.load()
    ask = lambda label, old: input(f"{label}{f' [{old}]' if old else ''}: ").strip() or old  # Enter keeps what is there
    site = ask("Jira site, such as company.atlassian.net", cfg["jira_site"]).removeprefix("https://").split("/")[0]
    email = ask("Your Atlassian email", cfg["jira_email"])
    settings.save({"jira_site": site, "jira_email": email, "jira_enabled": True})
    jira.save_token(email, getpass.getpass("API token (not shown): ").strip())
    print(f"Connected to Jira as {jira.whoami()}. Read your issues now with: bobot run jira")


def doctor():
    from . import agents, engine, settings
    from .ingest import jira
    checks = []

    def check(name, fn):
        try:
            checks.append((True, name, fn() or ""))
        except Exception as e:
            checks.append((False, name, str(e)[:200]))

    if settings.load()["engine"] == "codex":
        check("Codex", lambda: subprocess.run(["codex", "--version"], capture_output=True, text=True, check=True).stdout.strip())
    check("Claude Code", lambda: subprocess.run([engine.binary(), "--version"], capture_output=True, text=True, check=True).stdout.strip())
    if settings.load()["jira_enabled"]:
        check("Jira", jira.whoami)
    check("agent-agent", lambda: f"{len(agents.sessions())} sessions")
    check("Data folder", lambda: str(settings.home()))
    for ok, name, text in checks:
        print(("ok   " if ok else "FAIL ") + f"{name}: {text}")
    print("Teams is checked on the first read: bobot run teams")


def main():
    from . import settings
    p = argparse.ArgumentParser(prog="bobot", description="Learns from your computer and Teams, and drafts replies in your style.")
    sub = p.add_subparsers(dest="cmd")
    s = sub.add_parser("serve", help="run the dashboard and the scheduler (default)")
    s.add_argument("--port", type=int, default=PORT)
    s.add_argument("--open", action="store_true", help="open the dashboard in the browser")
    r = sub.add_parser("run", help="run one job now and wait for it")
    r.add_argument("job", choices=["first", "local", "teams", "jira", "poll", "style"])
    v = sub.add_parser("service", help="start Bobot when you log in")
    v.add_argument("state", choices=["on", "off"])
    k = sub.add_parser("connect", help="connect Jira")
    k.add_argument("what", choices=["jira"])
    c = sub.add_parser("set", help="change a setting, e.g. bobot set model sonnet")
    c.add_argument("key")
    c.add_argument("value")
    sub.add_parser("settings", help="show the settings")
    o = sub.add_parser("open", help="open the dashboard of a Bobot that is already running")
    o.add_argument("--print", action="store_true", dest="show", help="print the link, to paste into another browser or Chrome profile. Keep it to yourself")
    sub.add_parser("doctor", help="check what Bobot needs")
    a = p.parse_args()
    if a.cmd == "run":
        run_job(a.job)
    elif a.cmd == "connect":
        try:
            connect_jira()
        except (ValueError, RuntimeError) as e:
            sys.exit(str(e))
    elif a.cmd == "service":
        service(a.state == "on")
    elif a.cmd == "set":
        try:
            value = json.loads(a.value)
        except ValueError:
            value = a.value
        try:
            print(f"{a.key} = {settings.save({a.key: value})[a.key]}")
        except ValueError as e:
            sys.exit(str(e))
    elif a.cmd == "settings":
        print(json.dumps(settings.load(), indent=2))
    elif a.cmd == "open":
        if not open_dashboard(PORT, show=print if a.show else webbrowser.open):
            sys.exit("Bobot is not running. Start it with: bobot")
    elif a.cmd == "doctor":
        doctor()
    else:
        serve(getattr(a, "port", PORT), getattr(a, "open", a.cmd is None))


if __name__ == "__main__":
    main()
