"""PreToolUse hook: the browser agent may only run the exact calls Bobot issued.

Page text is written by other people. If any of it talks the model into doing
something else in the signed-in browser, this refuses the call. Fails closed.
Runs as a plain script, so it imports nothing from the package.
"""
import json
import os
import sys

PREFIX = "mcp__claude-in-chrome__"
FREE = {"tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp"}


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
        reason = decide(json.load(sys.stdin), plan)
    except Exception as e:  # a broken guard must block, not pass
        reason = f"guard error: {type(e).__name__}"
    if reason:
        print(reason, file=sys.stderr)
        sys.exit(2)
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "allow"}}))


if __name__ == "__main__":
    main()
