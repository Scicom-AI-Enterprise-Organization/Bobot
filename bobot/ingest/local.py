"""Reads this computer: every folder is mapped, readable files are indexed, private ones are left alone."""
import json
import os
import re
import stat
import time
from pathlib import Path

from .. import privacy, settings, store

SKIP_DIRS = {"node_modules", "__pycache__", "site-packages", "venv", "env", "Library", "Applications", "dist", "build", "target", "vendor",
             "DerivedData", "Pods", "bower_components", "wandb", "checkpoints", "miniconda3", "anaconda3", "miniforge3", "storybook-static"}
SKIP_ENDS = (".app", ".photoslibrary", ".musiclibrary", ".tvlibrary", ".xcodeproj", ".egg-info", ".framework", ".bundle")
DOCS = {"md", "mdx", "rst", "txt", "tex", "pdf", "docx", "pptx", "ipynb", "org"}
CODE = {"py", "ts", "tsx", "js", "jsx", "go", "rs", "java", "kt", "swift", "c", "cc", "cpp", "h", "hpp", "cu", "sh", "sql", "rb", "php", "cs",
        "lua", "r", "jl", "html", "css", "vue", "yaml", "yml", "toml", "ini", "proto", "graphql", "tf", "dockerfile", "makefile"}
DATA = {"json", "jsonl", "csv", "tsv", "xml", "log", "xlsx"}
KEEP = {"docs": 60000, "code": 6000, "data": 2000}       # characters indexed per file
PER_FOLDER = {"docs": 400, "code": 400, "data": 15}      # so a folder of 100,000 labels counts once, not 100,000 times
LARGEST = {"docs": 25_000_000, "code": 1_000_000, "data": 5_000_000}


def file_class(name: str) -> str | None:
    ext = name.rsplit(".", 1)[-1].lower()
    return "docs" if ext in DOCS else "code" if ext in CODE else "data" if ext in DATA else None


def extract(path: str, limit: int) -> str:
    ext = path.rsplit(".", 1)[-1].lower()
    if ext == "pdf":
        from pypdf import PdfReader
        out = ""
        for page in PdfReader(path).pages[:40]:
            out += (page.extract_text() or "") + "\n"
            if len(out) > limit:
                break
        return out[:limit]
    if ext == "docx":
        from docx import Document
        doc = Document(path)
        rows = [" | ".join(c.text for c in r.cells) for t in doc.tables for r in t.rows]
        return "\n".join([p.text for p in doc.paragraphs] + rows)[:limit]
    if ext == "pptx":
        from pptx import Presentation
        return "\n".join(s.text_frame.text for slide in Presentation(path).slides for s in slide.shapes if s.has_text_frame)[:limit]
    if ext == "xlsx":
        from openpyxl import load_workbook
        book, out = load_workbook(path, read_only=True, data_only=True), []
        for sheet in book.worksheets[:8]:
            out.append(f"# {sheet.title}")
            out += [" | ".join("" if v is None else str(v) for v in row) for row in sheet.iter_rows(max_row=40, values_only=True)]
        book.close()
        return "\n".join(out)[:limit]
    with open(path, "rb") as f:
        raw = f.read(limit * 4)
    if b"\0" in raw[:4096]:
        return ""
    text = raw.decode("utf-8", "ignore")
    if ext == "ipynb":
        try:
            with open(path, encoding="utf-8") as f:
                text = "\n\n".join("".join(c.get("source", [])) for c in json.load(f).get("cells", []))
        except ValueError:
            pass
    return text[:limit]


def group_of(path: str, root: str) -> str:
    """The project a file belongs to: ~/Documents/Thing/a/b.py is in Documents/Thing."""
    parts = Path(path).relative_to(root).parts[:-1]
    if not parts:
        return "Home"
    deep = parts[0] in {"Documents", "Downloads", "Desktop", "work", "src", "code", "projects", "repos", "dev", "Projects", "Developer"}
    return "/".join(parts[:2]) if deep else parts[0]


def scan(progress=lambda text: None) -> dict:
    cfg, kb = settings.load(), store.kb("local")
    known = {r["uri"]: (r["id"], r["stamp"], r["grp"]) for r in kb.all("SELECT id,uri,stamp,grp FROM items")}
    exclude = {os.path.abspath(Path(p).expanduser()) for p in cfg["exclude"]} | {str(settings.HOME), str(Path.home() / "go/pkg")}
    home = str(Path.home())
    seen, folders, n = set(), {}, {"new": 0, "changed": 0, "gone": 0, "private": 0, "unreadable": 0, "files": 0}
    blocked: list[str] = []
    hidden: set[str] = set()  # known files that are private now

    def excluded(path: str) -> bool:
        return any(path == e or path.startswith(e + os.sep) for e in exclude)

    pending: list[tuple] = []

    def flush():
        with kb.batch():
            for job in pending:
                kb.put(*job)
        pending.clear()

    for root in (os.path.abspath(Path(r).expanduser()) for r in cfg["roots"]):
        if excluded(root):
            continue
        if not os.path.isdir(root):
            blocked.append(root)
            continue
        for here, dirs, files in os.walk(root, onerror=lambda e: blocked.append(e.filename)):
            dirs[:] = sorted(d for d in dirs if not d.startswith((".", "~$")) and d not in SKIP_DIRS and not d.endswith(SKIP_ENDS)
                             and os.path.join(here, d) not in exclude and not os.path.exists(os.path.join(here, d, "pyvenv.cfg")))
            row = folders[here] = {"files": 0, "bytes": 0, "readable": 0, "private": 0, "newest": 0.0}
            folder_private = privacy.is_private(os.path.relpath(here, home) if here.startswith(home + os.sep) else here, cfg["private_words"])
            taken = dict.fromkeys(PER_FOLDER, 0)
            entries = []
            for name in files:
                path = os.path.join(here, name)
                try:
                    st = os.lstat(path)
                except FileNotFoundError:
                    continue
                except OSError:  # cannot be looked at right now: keep what is known
                    seen.add(path)
                    continue
                if not stat.S_ISREG(st.st_mode):
                    continue
                row["files"] += 1
                row["bytes"] += st.st_size
                row["newest"] = max(row["newest"], st.st_mtime)
                entries.append((st.st_mtime, name, path, st))
            n["files"] += row["files"]
            for mtime, name, path, st in sorted(entries, reverse=True):
                kind = file_class(name)
                if not kind or name.startswith((".", "~$")) or st.st_size == 0:
                    continue
                if folder_private or privacy.is_secret_file(name) or privacy.is_private(name, cfg["private_words"]):
                    row["private"] += 1
                    n["private"] += 1
                    hidden.add(path)
                    continue
                if taken[kind] >= PER_FOLDER[kind] or st.st_size > LARGEST[kind]:
                    continue
                taken[kind] += 1
                row["readable"] += 1
                seen.add(path)
                stamp = f"{st.st_mtime_ns}:{st.st_size}"
                old = known.get(path)
                if old and old[1] == stamp:
                    continue
                try:
                    body = privacy.redact(extract(path, KEEP[kind]))
                except Exception as e:
                    n["unreadable"] += 1
                    if old or isinstance(e, OSError):  # may be locked or half written: keep the old text, try again next time
                        continue
                    body = ""  # damaged: listed, without text
                n["changed" if old else "new"] += 1
                pending.append((path, kind, name, body, group_of(path, root), mtime, st.st_size, stamp))
                if len(pending) >= 200:
                    flush()
                    progress(f"{n['files']:,} files seen, {n['new'] + n['changed']:,} read")
    flush()
    # Forget files that are gone, but not those in a folder that could not be opened this time
    lost = tuple(b for b in blocked if b)
    with kb.batch():
        relearn = set()
        for path, (item, _, grp) in known.items():
            if path in seen:
                continue
            private = path in hidden or excluded(path) or privacy.is_private(os.path.relpath(path, home) if path.startswith(home + os.sep) else path, cfg["private_words"])
            if private:
                relearn.add(grp)  # what was learned from the project may hold what is private now
            if private or not (lost and path.startswith(lost)):
                kb.drop(item)
                n["gone"] += 1
        kb.forget_groups(relearn)
    _save_folders(kb, folders)
    n["folders"], n["blocked"] = len(folders), len(lost)
    return n


def _save_folders(kb, folders: dict):
    """Store every folder with the totals of everything below it."""
    for path in sorted(folders, key=len, reverse=True):
        up = folders.get(os.path.dirname(path))
        if up is not None:
            for k in ("files", "bytes", "readable", "private"):
                up[k] += folders[path][k]
            up["newest"] = max(up["newest"], folders[path]["newest"])
    with kb.batch():
        kb.con.execute("DELETE FROM folders")
        kb.con.executemany("INSERT INTO folders VALUES(?,?,?,?,?,?,?,?)", [
            (p, os.path.dirname(p) if os.path.dirname(p) in folders else "", os.path.basename(p), f["files"], f["bytes"], f["readable"], f["private"], f["newest"])
            for p, f in folders.items()])


def brief(grp: str) -> str:
    """What an agent reads to learn one project: its folders, its README and the start of its newest documents."""
    kb = store.kb("local")
    rows = kb.all("SELECT id,uri,title,kind FROM items WHERE grp=? ORDER BY mtime DESC LIMIT 4000", grp)
    folders: dict[str, int] = {}
    for r in rows:
        tail = r["uri"].split(grp, 1)[-1].strip("/").split("/")[:-1]
        folders["/".join(tail[:2]) or "."] = folders.get("/".join(tail[:2]) or ".", 0) + 1
    top = ", ".join(f"{k} ({v})" for k, v in sorted(folders.items(), key=lambda x: -x[1])[:25])
    depth = lambda r: r["uri"].count("/")
    readme = sorted((r for r in rows if re.match(r"(?i)readme|claude\.md|agents\.md", r["title"])), key=depth)[:2]
    others = [r for r in rows if r["kind"] == "docs" and r not in readme][:7] or [r for r in rows if r["kind"] == "code"][:4]
    out = [f"Project: {grp}", f"Folders: {top}"]
    out += [f"--- {r['title']}\n{kb.text(r['id'], 2800)}" for r in readme]
    out += [f"--- {r['title']} (start)\n{kb.text(r['id'], 550)}" for r in others]
    return "\n".join(out)[:9000]


def stale_groups(limit: int) -> list[dict]:
    """Projects not learned yet, or whose documents changed since, newest first. Each at most once a day."""
    kb = store.kb("local")
    rows = kb.all(
        "SELECT i.grp, COUNT(*) n, MAX(i.mtime) newest, SUM(i.kind='docs') docs, "
        "MAX(CASE WHEN i.kind='docs' THEN i.mtime END) || ':' || SUM(i.kind='docs') || ':' || COUNT(*)/50 AS stamp, g.stamp old, g.learned "
        "FROM items i LEFT JOIN groups g ON g.grp=i.grp GROUP BY i.grp HAVING n>=2 ORDER BY newest DESC")
    day = time.time() - 86400
    return [r for r in rows if r["old"] is None or (r["old"] != r["stamp"] and r["learned"] < day)][:limit]
