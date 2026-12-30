"""PreToolUse hook: the browser agent may only run the exact calls Bobot issued.

Page text is written by other people. If any of it talks the model into doing
something else in the signed-in browser, this refuses the call. Fails closed.
Runs as a plain script, so it imports nothing from the package.
"""
import json
import os
import re
import sys

PREFIX = "mcp__claude-in-chrome__"
FREE = {"tabs_context_mcp", "tabs_create_mcp"}
# Tabs this run may touch: the one it created, and the empty one Chrome opens with a new group
CREATED = re.compile(r'\W*(?:\w+\W+){0,4}?Created new tab\. Tab ID: (\d+)')
EMPTY = re.compile(r'tabId[\\": ]+(\d+)[^{}•]{0,60}?chrome://newtab')


def note_tabs(call: dict, plan: dict) -> None:
    """After a tab was created: remember which tabs are this run's own."""
    said, tool = json.dumps(call.get("tool_response"), ensure_ascii=False), call.get("tool_name", "").removeprefix(PREFIX)
    if tool == "tabs_create_mcp":
        found = [m.group(1)] if (m := CREATED.match(said)) else []
    elif tool == "tabs_context_mcp" and not os.path.exists(plan["tabs"]):  # only the first look, before any page has a say
        found = EMPTY.findall(said)
    else:
        return
    with open(plan["tabs"], "a") as f:
        f.writelines(t + "\n" for t in found)


def own_tab(args: dict, plan: dict) -> bool:
    try:
        with open(plan["tabs"]) as f:
            return str(args.get("tabId")) in f.read().split()
    except FileNotFoundError:
        return False


def decide(call: dict, plan: dict) -> str | None:
    """None when the call is allowed, otherwise the reason it is not."""
    name, args = call.get("tool_name", ""), call.get("tool_input") or {}
    if name == "ToolSearch":
        return None
    if not name.startswith(PREFIX):
        return f"{name} is not available here"
    tool = name[len(PREFIX):]
    if tool in FREE:
        return None
    if tool in ("navigate", "javascript_tool", "tabs_close_mcp") and not own_tab(args, plan):
        return "only a tab created in this run may be used: create one, and give its tabId"
    if tool == "tabs_close_mcp":
        return None
    if tool == "navigate":
        return None if args.get("url", "").rstrip("/") == plan["url"].rstrip("/") else "only the Teams page may be opened"
    if tool == "javascript_tool":
        text = args.get("text", "").strip()
        if text in {s.strip() for s in plan["scripts"]}:
            if text in {s.strip() for s in plan.get("once", [])}:
                try:  # taken before it runs, so neither a retry nor a second tab can send again
                    os.close(os.open(plan["used"], os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
                except FileExistsError:
                    return "this script may run only once, and it already did"
            return None
        return "script differs from the one issued: copy it exactly, character for character"
    return f"{tool} is not allowed"


def main() -> None:
    try:
        with open(os.environ["BOBOT_PLAN"]) as f:
            plan = json.load(f)
        call = json.load(sys.stdin)
        if call.get("hook_event_name") == "PostToolUse":
            note_tabs(call, plan)
            return
        reason = decide(call, plan)
    except Exception as e:  # a broken guard must block, not pass
        reason = f"guard error: {type(e).__name__}"
    if reason:
        print(reason, file=sys.stderr)
        sys.exit(2)
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "allow"}}))


if __name__ == "__main__":
    main()
