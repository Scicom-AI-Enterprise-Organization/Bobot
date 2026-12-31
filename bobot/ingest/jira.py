"""Reads the person's own Jira issues with Jira's REST API. The one thing it writes is a comment
the person has read and posted.

The API token is kept in the macOS Keychain (elsewhere in a file only the person can read),
never in the settings, the knowledge base or anything Claude sees.
"""
import base64
import http.client
from datetime import datetime
import json
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

from .. import privacy, settings, store

FIELDS = "summary,description,status,issuetype,priority,labels,assignee,reporter,updated,project,comment,created,resolutiondate,statuscategorychangedate"
SERVICE = "bobot-jira"


class JiraError(RuntimeError):
    pass


class JiraUnsure(JiraError):
    """The comment may have been posted."""


def save_token(email: str, token: str):
    if not re.fullmatch(r"[\w=+/.~-]{8,}", token) or not re.fullmatch(r"[^\s\"'\\]+@[^\s\"'\\]+", email):
        raise ValueError("That does not look like an email address and an API token")
    if shutil.which("security"):  # on stdin, so the token never shows in the process list
        done = subprocess.run(["security", "-i"], input=f'add-generic-password -U -s {SERVICE} -a "{email}" -w "{token}"\n', text=True, capture_output=True)
        if done.returncode or token_for(email) != token:
            raise JiraError("The Keychain did not take the token")
    else:
        path = settings.home() / "jira-token"
        path.touch(mode=0o600)
        path.write_text(token)


def token_for(email: str) -> str:
    if shutil.which("security"):
        return subprocess.run(["security", "find-generic-password", "-s", SERVICE, "-a", email, "-w"], text=True, capture_output=True).stdout.strip()
    path = settings.home() / "jira-token"
    return path.read_text().strip() if path.exists() else ""


KEYED = ("answers", "tickets", "facts", "notices", "feed", "talks")  # what Bobot keeps under the key of an issue


def settle() -> str:
    """The site, once what Bobot keeps belongs to it. A key such as OPS-1 names another issue on another site, so after a
    change of site everything kept under a key is forgotten before anything is read, given to an agent or posted."""
    site, st, kb = settings.load()["jira_site"], store.state(), store.kb("jira")
    noted = was = st.note("jira_site")
    if noted is None:  # from before Bobot noted it: the site of what was read
        was = next((urllib.parse.urlsplit(json.loads(r["meta"]).get("url") or "").hostname or "" for r in kb.all("SELECT meta FROM items LIMIT 1")), "")
    if not site:
        return site
    if was and site != was:
        with st.batch():
            for table in KEYED:
                st.run(f"DELETE FROM {table}")
            st.run("DELETE FROM notes WHERE key LIKE 'jira_read%'")  # read everything of the new site
        with kb.batch():
            for r in kb.all("SELECT id FROM items"):
                kb.drop(r["id"])
            kb.forget_groups()
        st.set_note("jira_since", time.time())  # work agents got before this was for the other site's issues
    if noted != site:
        st.set_note("jira_site", site)
    return site


def connected() -> bool:
    settle()
    cfg = settings.load()
    return bool(cfg["jira_site"] and cfg["jira_email"] and token_for(cfg["jira_email"]))


def _get(path: str, _body: dict | None = None, _method: str | None = None, **query) -> dict:
    settle()
    cfg = settings.load()
    token = token_for(cfg["jira_email"]) if cfg["jira_site"] and cfg["jira_email"] else ""
    if not token:
        raise JiraError("Jira is not connected. Connect it on the Jira page, under Replies")
    req = urllib.request.Request(f"https://{cfg['jira_site']}{path}?{urllib.parse.urlencode(query)}", json.dumps(_body).encode() if _body else None, {
        "Content-Type": "application/json",
        "Accept": "application/json", "Authorization": "Basic " + base64.b64encode(f"{cfg['jira_email']}:{token}".encode()).decode()}, method=_method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return json.loads(raw) if raw.strip() else {}  # a change that worked can come back empty
    except urllib.error.HTTPError as e:
        if _body and e.code >= 500:
            raise JiraUnsure(f"Jira answered {e.code}: look at the issue before you post again") from None
        raise JiraError("Jira refused the email or token. Connect again on the Jira page, under Replies" if e.code == 401 else "Jira does not allow this for your account" if e.code == 403 else f"Jira answered {e.code}{_why(e)}") from None
    except urllib.error.URLError as e:
        raise JiraError(f"Could not reach Jira: {e}") from None
    except (OSError, ValueError, http.client.HTTPException) as e:
        raise (JiraUnsure if _body else JiraError)(f"Jira did not finish its answer: {e}") from None


def _why(e) -> str:
    """What Jira says is wrong with a request it refused, such as a field it wants."""
    try:
        said = json.loads(e.read())
        words = [*(said.get("errorMessages") or []), *(said.get("errors") or {}).values()]
        return ": " + privacy.redact(str(words[0]))[:200] if words else ""
    except (OSError, ValueError, AttributeError):
        return ""


def moves(key: str) -> list[dict]:
    """Where an issue can go from where it is, as Jira offers it to this person. `kind` is new, indeterminate or done."""
    if not re.fullmatch(r"[A-Z][A-Z0-9_]+-\d+", key):
        raise JiraError("That is not an issue key")
    return [{"id": str(t["id"]), "name": t["name"], "to": t["to"]["name"], "kind": (t["to"].get("statusCategory") or {}).get("key", "")}
            for t in _get(f"/rest/api/3/issue/{key}/transitions").get("transitions") or []]


def move(key: str, move_id: str):
    """Take one of the moves Jira offers, then read the issue again."""
    if not re.fullmatch(r"[A-Z][A-Z0-9_]+-\d+", key):
        raise JiraError("That is not an issue key")
    _get(f"/rest/api/3/issue/{key}/transitions", {"transition": {"id": str(move_id)}})
    read_one(key)


LINK = re.compile(r"(https?://[^\s<>\"]*[^\s<>\".,;:!?)\]])")


def _body(text: str) -> dict:
    """Plain text for Jira. Only web addresses become something else: links."""
    def line(words):
        return [{"type": "text", "text": w, **({"marks": [{"type": "link", "attrs": {"href": w}}]} if LINK.fullmatch(w) else {})} for w in LINK.split(words) if w]
    return {"type": "doc", "version": 1, "content": [{"type": "paragraph", "content": line(x)} for x in text.splitlines() if x.strip()]}


def _said(node) -> str:
    """Only the words of a document, to compare two of them."""
    return "".join((node.get("text", "") + "".join(_said(n) for n in node.get("content") or [])).split())


def _files(node, inline: list, blocks: list):
    """The sound, pictures and files of a comment, in their order: the ones inside a line, and the ones that stand alone."""
    for n in node.get("content") or []:
        if n.get("type") == "mediaInline":
            inline.append(n)
        elif n.get("type") in ("mediaSingle", "mediaGroup"):
            blocks.append(n)
        else:
            _files(n, inline, blocks)


def _kept(old: dict, new: dict) -> dict:
    """The new words with the files the comment had: changing what a comment says must not take its sound and pictures away."""
    inline, blocks = [], []
    _files(old, inline, blocks)
    if inline:
        if not new["content"]:
            new["content"].append({"type": "paragraph", "content": []})
        for n in inline:
            new["content"][-1]["content"] += [{"type": "text", "text": " "}, n]
    new["content"] += blocks
    return new


def correct(key: str, url: str, was: str, text: str) -> str:
    """Change a comment that was posted from here. Its files stay. Refused when it is not what was posted any more."""
    m = re.search(r"focusedCommentId=(\d+)$", url)
    if not re.fullmatch(r"[A-Z][A-Z0-9_]+-\d+", key) or not m:
        raise JiraError("Bobot does not know which comment this was")
    path = f"/rest/api/3/issue/{key}/comment/{m[1]}"
    now = _get(path).get("body") or {}
    if _said(now) != _said(_body(was)):
        raise JiraError("The comment was changed in Jira meanwhile. Change it there")
    _get(path, {"body": _kept(now, _body(text))}, "PUT")
    return url


def comment(key: str, text: str) -> str:
    """Post a comment and return its address."""
    if not re.fullmatch(r"[A-Z][A-Z0-9_]+-\d+", key):
        raise JiraError("That is not an issue key")
    out = _get(f"/rest/api/3/issue/{key}/comment", {"body": _body(text)})
    return f"https://{settings.load()['jira_site']}/browse/{key}?focusedCommentId={out.get('id', '')}"


def whoami() -> str:
    return _get("/rest/api/3/myself").get("displayName", "")


def plain(node) -> str:
    """Atlassian's document format as Markdown, so tables, lists and links stay what they are."""
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "".join(plain(n) for n in node)
    if not isinstance(node, dict):
        return ""
    kind, attrs, inside = node.get("type"), node.get("attrs") or {}, node.get("content") or []
    if kind == "text":
        return _marked(node.get("text", ""), node.get("marks") or [])
    if kind == "hardBreak":
        return "\n"
    if kind in ("mention", "emoji", "status", "inlineCard", "blockCard"):
        return str(attrs.get("text") or attrs.get("url") or "")
    if kind in ("media", "mediaInline"):
        return "![]()"
    if kind == "rule":
        return "---\n"
    if kind in ("bulletList", "orderedList"):
        first = attrs.get("order") or 1
        return "".join((f"{first + n}. " if kind == "orderedList" else "- ") + plain(item.get("content") or []).strip().replace("\n", "\n  ") + "\n" for n, item in enumerate(inside))
    if kind == "table":
        rows = [[plain(c.get("content") or []).strip().replace("|", "\\|") for c in r.get("content") or []] for r in inside]
        if not rows:
            return ""
        return "\n" + "\n".join("| " + " | ".join(r) + " |" for r in [rows[0], ["---"] * len(rows[0]), *rows[1:]]) + "\n\n"
    inner = plain(inside)
    if kind == "codeBlock":
        return f"```\n{inner}\n```\n"
    if kind == "heading":
        return f"### {inner}\n"
    if kind == "blockquote":
        return "".join(f"> {line}\n" for line in inner.strip().split("\n"))
    return inner + ("\n" if kind in ("paragraph", "mediaSingle", "mediaGroup") else "")


def _marked(text: str, marks: list[dict]) -> str:
    """Bold, italic, code and links of one piece of text. Spaces at its ends stay outside the marks."""
    body, kinds = text.strip(), {m.get("type"): m.get("attrs") or {} for m in marks}
    if not body or not kinds:
        return text
    out = f"`{body}`" if "code" in kinds and "`" not in body else body
    for name, sign in (("em", "_"), ("strong", "**")):
        out = f"{sign}{out}{sign}" if name in kinds else out
    if (kinds.get("link") or {}).get("href"):
        out = f"[{out}]({kinds['link']['href']})" if kinds["link"]["href"] != body else body
    return text[:len(text) - len(text.lstrip())] + out + text[len(text.rstrip()):]


def _mentions(node, me: str) -> bool:
    if isinstance(node, list):
        return any(_mentions(n, me) for n in node)
    if not isinstance(node, dict):
        return False
    return (node.get("type") == "mention" and (node.get("attrs") or {}).get("id") == me) or _mentions(node.get("content") or [], me)


def waiting_for(comments: list[dict], me: str) -> dict | None:
    """The newest comment that mentions the person and that they have not answered with a later comment."""
    for c in sorted(comments, key=lambda c: c.get("created") or "", reverse=True):
        if (c.get("author") or {}).get("accountId") == me:
            return None
        if _mentions(c.get("body"), me):
            return {"who": (c.get("author") or {}).get("displayName", ""), "text": privacy.redact(plain(c.get("body")).strip())[:300], "id": str(c.get("id", ""))}
    return None


def said(comments: list[dict], me: str = "") -> list[dict]:
    """Who wrote what and when, oldest first."""
    return [{"id": str(c.get("id", "")), "who": (c.get("author") or {}).get("displayName", ""), "me": bool(me) and (c.get("author") or {}).get("accountId") == me, "at": c.get("created") or "", "text": privacy.redact(plain(c.get("body")).strip())[:3000]} for c in comments[-60:]]


READ = "jira_read_5"  # a new number reads everything once more: 2 added the dates, 3 the comments with theirs, 4 which ones are the person's, 5 the kind of status


def dates(f: dict) -> dict:
    """When it was raised and when it was done."""
    done = ((f.get("status") or {}).get("statusCategory") or {}).get("key") == "done"
    return {"created": f.get("created") or "", "solved": (f.get("resolutiondate") or f.get("statuscategorychangedate") or "") if done else ""}


def save(issue: dict, site: str, me: str = ""):
    f = issue["fields"]

    def name(field, key="name"):
        return (f.get(field) or {}).get(key) or ""

    comments = (f.get("comment") or {}).get("comments") or []
    body = "\n".join([
        f"{issue['key']} {f.get('summary', '')}", f"Status: {name('status')}. Type: {name('issuetype')}. Priority: {name('priority')}.",
        f"Assignee: {name('assignee', 'displayName')}. Reporter: {name('reporter', 'displayName')}. Labels: {', '.join(f.get('labels') or [])}.",
        plain(f.get("description")), *[f"Comment by {(c.get('author') or {}).get('displayName', '')}: {plain(c.get('body'))}" for c in comments]])
    updated = f.get("updated") or ""
    try:
        when = time.mktime(time.strptime(updated[:19], "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        when = time.time()
    meta = {"key": issue["key"], "status": name("status"), "type": name("issuetype"), "priority": name("priority"),
            "assignee": name("assignee", "displayName"), "project": name("project"), "url": f"https://{site}/browse/{issue['key']}",
            "mine": bool(me) and name("assignee", "accountId") == me, "category": ((f.get("status") or {}).get("statusCategory") or {}).get("key", ""), "closed": ((f.get("status") or {}).get("statusCategory") or {}).get("key") == "done",
            "waiting": waiting_for(comments, me) if me else None, "comments": said(comments, me), **dates(f)}
    store.kb("jira").put(f"jira:{issue['key']}", "issue", privacy.redact(f"{issue['key']} {f.get('summary', '')}"), privacy.redact(body),
                         name("project", "key") or issue["key"].split("-")[0], when, len(body), updated, meta)


QUIET = {"Rank", "WorklogId", "timespent", "timeestimate", "RemoteIssueLink", "Link", "Comment"}  # changes nobody needs to hear about


def _when(stamp) -> float:
    try:
        return datetime.fromisoformat(stamp).timestamp()
    except (TypeError, ValueError):
        return 0.0


def news(issue: dict, me: str):
    """Keep what other people changed or said on an issue, each once: the news Jira also sends by mail and to Teams.
    It starts a day before Bobot first listens, so nothing old floods in."""
    st, key, f = store.state(), issue["key"], issue["fields"]
    since = st.note("news_since")
    if not since:
        st.set_note("news_since", since := time.time() - 86400)
    if _when(f.get("updated")) <= since:
        return

    def keep(hid, at, who, kind, field, was, now):
        st.run("INSERT OR IGNORE INTO notices(key,hid,ts,who,kind,field,was,now) VALUES(?,?,?,?,?,?,?,?)", key, hid, at, (who or {}).get("displayName", "Someone"), kind, field,
               privacy.redact(was or "")[:8000], privacy.redact(now or "")[:8000])
    for c in (f.get("comment") or {}).get("comments") or []:
        if (at := _when(c.get("created"))) > since and (c.get("author") or {}).get("accountId") != me:
            keep(f"comment:{c.get('id')}", at, c.get("author"), "comment", "", "", plain(c.get("body")).strip()[:1500])
    log = _get(f"/rest/api/3/issue/{key}/changelog", maxResults=100)
    if log.get("total", 0) > 100:  # the newest are at the end
        log = _get(f"/rest/api/3/issue/{key}/changelog", maxResults=100, startAt=log["total"] - 100)
    for h in log.get("values") or []:
        if (at := _when(h.get("created"))) <= since or (h.get("author") or {}).get("accountId") == me:
            continue
        for item in h.get("items") or []:
            if item.get("field") not in QUIET:
                keep(f"{h.get('id')}:{item.get('field')}", at, h.get("author"), "changed", item.get("field") or "", item.get("fromString") or "", item.get("toString") or "")


def _whole(issue: dict):
    comment = issue["fields"].get("comment") or {}
    if comment.get("total", 0) > len(comment.get("comments") or []):  # Jira gives only some of them
        newest = _get(f"/rest/api/3/issue/{issue['key']}/comment", orderBy="-created", maxResults=100).get("comments") or []
        comment["comments"] = newest[::-1]


def read_one(key: str):
    """One issue as it is in Jira now."""
    if not re.fullmatch(r"[A-Z][A-Z0-9_]+-\d+", key):
        raise JiraError("That is not an issue key")
    issue = _get(f"/rest/api/3/issue/{key}", fields=FIELDS)
    _whole(issue)
    me, before = _get("/rest/api/3/myself").get("accountId", ""), store.kb("jira").value("SELECT stamp FROM items WHERE uri=?", f"jira:{key}")
    save(issue, settings.load()["jira_site"], me)
    if issue["fields"].get("updated") != before:
        news(issue, me)


def sync(progress=lambda text: None) -> dict:
    """Issues the person has, raised or watches. The first time: half a year, every open issue assigned to them however old, and what they solved in a year. After that: what changed."""
    cfg, st, n, page = settings.load(), store.state(), 0, None
    started, last = time.time(), st.note(READ)
    # Minutes back from now, so the time zone of the Jira profile does not matter
    window = f"-{int((started - last) / 60) + 10}m" if last else "-180d"
    jql = f"(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND updated >= {window}"
    if not last:
        jql = f"({jql}) OR (assignee = currentUser() AND (statusCategory != Done OR resolved >= -365d))"
    jql += " ORDER BY updated DESC"
    me = _get("/rest/api/3/myself").get("accountId", "")
    while True:
        out = _get("/rest/api/3/search/jql", jql=jql, fields=FIELDS, maxResults=100, **({"nextPageToken": page} if page else {}))
        for issue in out.get("issues", []):
            _whole(issue)
            save(issue, cfg["jira_site"], me)
            news(issue, me)
            n += 1
        progress(f"{n} issues")
        before, page = page, out.get("nextPageToken")
        if out.get("isLast") or (not page and "isLast" not in out):
            break
        if not page or page == before:  # do not count as read what was not
            raise JiraError("Jira did not give the next page")
    st.set_note(READ, started)
    return {"issues": n}
