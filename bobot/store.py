"""Storage. Each knowledge base is its own SQLite file, so sources cannot mix by accident:

  ~/.bobot/kb/local.sqlite   this computer
  ~/.bobot/kb/teams.sqlite   Teams
  ~/.bobot/kb/jira.sqlite    Jira
  ~/.bobot/state.sqlite      chats and who to answer, drafts, runs, hand-overs
"""
import contextlib
import fcntl
import json
import os
import re
import sqlite3
import threading
import time

from . import settings

KB_SCHEMA = """
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY, uri TEXT UNIQUE NOT NULL, kind TEXT, title TEXT, grp TEXT DEFAULT '',
  mtime REAL, size INTEGER, stamp TEXT, meta TEXT DEFAULT '{}', added REAL, seen REAL);
CREATE INDEX IF NOT EXISTS items_grp ON items(grp);
CREATE INDEX IF NOT EXISTS items_mtime ON items(mtime);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(title, body, item UNINDEXED, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS chunk_ids(item INTEGER, chunk INTEGER PRIMARY KEY);
CREATE INDEX IF NOT EXISTS chunk_item ON chunk_ids(item);
CREATE TABLE IF NOT EXISTS folders(path TEXT PRIMARY KEY, parent TEXT, name TEXT, files INTEGER, bytes INTEGER, readable INTEGER, private INTEGER, newest REAL);
CREATE INDEX IF NOT EXISTS folders_parent ON folders(parent);
CREATE TABLE IF NOT EXISTS groups(grp TEXT PRIMARY KEY, name TEXT, summary TEXT, stamp TEXT, learned REAL);
CREATE TABLE IF NOT EXISTS entities(id INTEGER PRIMARY KEY, key TEXT UNIQUE, name TEXT, type TEXT, summary TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS edges(src INTEGER, dst INTEGER, rel TEXT, grp TEXT, PRIMARY KEY(src, dst, rel, grp));
CREATE TABLE IF NOT EXISTS mentions(entity INTEGER, grp TEXT, PRIMARY KEY(entity, grp));
CREATE TABLE IF NOT EXISTS messages(chat TEXT, ts INTEGER, who TEXT, me INTEGER, text TEXT, re TEXT, PRIMARY KEY(chat, ts));
"""
STATE_SCHEMA = """
CREATE TABLE IF NOT EXISTS chats(
  id TEXT PRIMARY KEY, kind TEXT, title TEXT, muted INTEGER DEFAULT 0, policy TEXT, policy_by TEXT DEFAULT 'bobot', reason TEXT DEFAULT '',
  use_local INTEGER DEFAULT 0, relationship TEXT DEFAULT '', tone TEXT DEFAULT '', last_ts INTEGER DEFAULT 0, handled_ts INTEGER DEFAULT 0, seen REAL,
  looked_ts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS drafts(
  id INTEGER PRIMARY KEY, chat TEXT, trigger_ts INTEGER, status TEXT, text TEXT DEFAULT '', original TEXT DEFAULT '', confidence REAL DEFAULT 0,
  why TEXT DEFAULT '', trace TEXT DEFAULT '{}', created REAL, updated REAL, UNIQUE(chat, trigger_ts));
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, job TEXT, status TEXT, detail TEXT DEFAULT '', started REAL, ended REAL, calls INTEGER DEFAULT 0, cost REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS handovers(id INTEGER PRIMARY KEY, task INTEGER, session TEXT, title TEXT, note TEXT, chat TEXT, origin TEXT, created REAL);
CREATE TABLE IF NOT EXISTS work(task INTEGER PRIMARY KEY, session TEXT, title TEXT, status TEXT, note TEXT, given REAL, started REAL, ended REAL);
CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY, task INTEGER, ts REAL, who TEXT, status TEXT, text TEXT);
CREATE INDEX IF NOT EXISTS news_task ON news(task);
CREATE TABLE IF NOT EXISTS rules(id INTEGER PRIMARY KEY, text TEXT, scope TEXT, active INTEGER DEFAULT 1, created REAL);
CREATE TABLE IF NOT EXISTS branches(task INTEGER, repo TEXT, name TEXT, folder TEXT, PRIMARY KEY(task,repo,name));
CREATE TABLE IF NOT EXISTS facts(key TEXT PRIMARY KEY, data TEXT, checked REAL);
CREATE TABLE IF NOT EXISTS feed(id INTEGER PRIMARY KEY, ts REAL, key TEXT, kind TEXT, text TEXT, link TEXT DEFAULT '', task INTEGER, mark TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS feed_ts ON feed(ts);
CREATE TABLE IF NOT EXISTS verdicts(task INTEGER PRIMARY KEY, mark TEXT, rounds INTEGER DEFAULT 0, complete INTEGER, missing TEXT DEFAULT '', person TEXT DEFAULT '', ts REAL);
CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY, key TEXT, hid TEXT UNIQUE, ts REAL, who TEXT, kind TEXT, field TEXT DEFAULT '', was TEXT DEFAULT '', now TEXT DEFAULT '',
  seen INTEGER DEFAULT 0, told INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS notices_ts ON notices(ts);
CREATE TABLE IF NOT EXISTS talks(id INTEGER PRIMARY KEY, key TEXT, ts REAL, who TEXT, text TEXT, plan TEXT DEFAULT '', task INTEGER, told TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS talks_key ON talks(key, id);
CREATE TABLE IF NOT EXISTS commands(id INTEGER PRIMARY KEY, task INTEGER, command TEXT, status TEXT, output TEXT, code INTEGER, started REAL, ended REAL);
CREATE TABLE IF NOT EXISTS corrections(key TEXT PRIMARY KEY, before TEXT, after TEXT, created REAL);
CREATE TABLE IF NOT EXISTS answers(key TEXT PRIMARY KEY, text TEXT, stands TEXT, status TEXT, comment TEXT, url TEXT, why TEXT, updated REAL, fixes TEXT DEFAULT '', was TEXT DEFAULT '', proof TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS tickets(key TEXT PRIMARY KEY, task INTEGER, why TEXT DEFAULT '', created REAL);
CREATE TABLE IF NOT EXISTS notes(key TEXT PRIMARY KEY, value TEXT, updated REAL);
"""


class DB:
    """One SQLite file. A connection per thread; writes take a lock."""

    def __init__(self, path, schema):
        self.path, self._local, self.lock = path, threading.local(), threading.RLock()
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            self.con.executescript(schema)
        os.chmod(path, 0o600)

    @property
    def con(self) -> sqlite3.Connection:
        con = getattr(self._local, "con", None)
        if con is None:
            con = self._local.con = sqlite3.connect(self.path, timeout=60, isolation_level=None)
            con.row_factory = sqlite3.Row
            con.execute("PRAGMA journal_mode=WAL")
            con.execute("PRAGMA synchronous=NORMAL")
        return con

    def all(self, sql, *args) -> list[dict]:
        return [dict(r) for r in self.con.execute(sql, args)]

    def one(self, sql, *args) -> dict | None:
        r = self.con.execute(sql, args).fetchone()
        return dict(r) if r else None

    def value(self, sql, *args):
        r = self.con.execute(sql, args).fetchone()
        return r[0] if r else None

    def run(self, sql, *args) -> int:
        with self.lock:
            return self.con.execute(sql, args).lastrowid

    def change(self, sql, *args) -> int:
        """How many rows it changed."""
        with self.lock:
            return self.con.execute(sql, args).rowcount

    def batch(self):
        return _Batch(self)


class _Batch:
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.lock.acquire()
        try:
            self.outer = self.db.con.in_transaction  # inside another batch: that one decides
            if not self.outer:
                self.db.con.execute("BEGIN IMMEDIATE")
        except BaseException:
            self.db.lock.release()
            raise

    def __exit__(self, kind, *_):
        try:
            if not self.outer:
                self.db.con.execute("ROLLBACK" if kind else "COMMIT")
        finally:
            self.db.lock.release()


class Busy(ValueError):
    pass


@contextlib.contextmanager
def lock(name: str, wait: bool | float = False):
    """One holder at a time over every Bobot process, so `bobot run` and the dashboard do not collide.
    `wait` is True to wait as long as it takes, or the seconds to wait before giving up."""
    folder = settings.home() / "locks"
    folder.mkdir(exist_ok=True)
    with open(folder / name, "w") as f:
        until = time.time() + (0 if isinstance(wait, bool) else wait)
        while True:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | (0 if wait is True else fcntl.LOCK_NB))
                break
            except BlockingIOError:
                if time.time() >= until:
                    raise Busy(f"Bobot is already working on this ({name})") from None
                time.sleep(0.5)
        yield


def split(text: str, size: int = 1500) -> list[str]:
    """Cut on line ends into pieces of about `size` characters."""
    out, cur = [], ""
    for line in text.splitlines(keepends=True):
        while len(line) > size:
            line, rest = line[:size], line[size:]
            out.append(cur + line) if cur else out.append(line)
            cur, line = "", rest
        if len(cur) + len(line) > size and cur:
            out.append(cur)
            cur = ""
        cur += line
    if cur.strip():
        out.append(cur)
    return out


class KB(DB):
    def __init__(self, source: str):
        if source not in settings.SOURCES:
            raise ValueError(source)
        self.source = source
        super().__init__(settings.home() / "kb" / f"{source}.sqlite", KB_SCHEMA)

    def put(self, uri, kind, title, body, grp="", mtime=0.0, size=0, stamp="", meta=None) -> int:
        """Add an item or replace it and its text."""
        now = time.time()
        with self.batch():
            old = self.value("SELECT id FROM items WHERE uri=?", uri)
            if old:
                self._drop_text(old)
                self.con.execute("UPDATE items SET kind=?,title=?,grp=?,mtime=?,size=?,stamp=?,meta=?,seen=? WHERE id=?",
                                 (kind, title, grp, mtime, size, stamp, json.dumps(meta or {}), now, old))
            else:
                old = self.con.execute(
                    "INSERT INTO items(uri,kind,title,grp,mtime,size,stamp,meta,added,seen) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (uri, kind, title, grp, mtime, size, stamp, json.dumps(meta or {}), now, now)).lastrowid
            for piece in split(body or ""):
                cid = self.con.execute("INSERT INTO chunks(title,body,item) VALUES(?,?,?)", (title, piece, old)).lastrowid
                self.con.execute("INSERT INTO chunk_ids VALUES(?,?)", (old, cid))
            return old

    def _drop_text(self, item):
        self.con.execute("DELETE FROM chunks WHERE rowid IN (SELECT chunk FROM chunk_ids WHERE item=?)", (item,))
        self.con.execute("DELETE FROM chunk_ids WHERE item=?", (item,))

    def drop(self, item):
        with self.batch():
            self._drop_text(item)
            self.con.execute("DELETE FROM items WHERE id=?", (item,))

    def search(self, query: str, limit: int = 10, grp: str | None = None) -> list[dict]:
        words = re.findall(r"\w+", query.lower())[:16]
        if not words:
            return []
        sql = ("SELECT i.id,i.uri,i.kind,i.title,i.grp,i.mtime,snippet(chunks,1,'','',' … ',48) AS text, bm25(chunks,4.0,1.0) AS score "
               "FROM chunks JOIN items i ON i.id=chunks.item WHERE chunks MATCH ? AND (? IS NULL OR i.grp=?) ORDER BY score LIMIT ?")
        out, seen = [], set()
        for joiner in (" ", " OR "):  # every word first, then any word
            for r in self.all(sql, joiner.join(f'"{w}"' for w in words), grp, grp, limit * 4):
                if r["id"] not in seen and len(out) < limit:
                    seen.add(r["id"])
                    out.append(r)
        return out

    def text(self, item: int, limit: int = 20000) -> str:
        rows = self.con.execute("SELECT body FROM chunks WHERE rowid IN (SELECT chunk FROM chunk_ids WHERE item=?) ORDER BY rowid", (item,))
        return "".join(r[0] for r in rows)[:limit]

    # Graph ------------------------------------------------------------

    def entity(self, name: str, type_: str, summary: str = "") -> int | None:
        name = re.sub(r"\s+", " ", name or "").strip()[:80]
        key = re.sub(r"[^\w]+", "", name.lower())
        if not key:
            return None
        with self.lock:
            row = self.one("SELECT id,summary FROM entities WHERE key=?", key)
            if row:
                if summary and len(summary) > len(row["summary"]):
                    self.con.execute("UPDATE entities SET summary=? WHERE id=?", (summary[:600], row["id"]))
                return row["id"]
            return self.con.execute("INSERT INTO entities(key,name,type,summary) VALUES(?,?,?,?)",
                                    (key, name, type_, (summary or "")[:600])).lastrowid

    def learn_group(self, grp: str, name: str, type_: str, summary: str, stamp: str, entities: list[dict], links: list[dict]):
        """Replace what is known about one project, chat or issue set."""
        with self.batch():
            for table in ("edges", "mentions"):
                self.con.execute(f"DELETE FROM {table} WHERE grp=?", (grp,))
            self.con.execute("INSERT OR REPLACE INTO groups VALUES(?,?,?,?,?)", (grp, name, summary, stamp, time.time()))
            root, ids = self.entity(name, type_, summary), {}
            for e in entities[:40]:
                i = self.entity(e.get("name", ""), e.get("type", "topic"), e.get("summary", ""))
                if i and i != root:
                    ids[e["name"].lower()] = i
                    self.con.execute("INSERT OR IGNORE INTO edges VALUES(?,?,?,?)", (root, i, e.get("relation", "involves")[:40], grp))
            for l in links[:60]:
                a, b = ids.get(str(l.get("from", "")).lower()), ids.get(str(l.get("to", "")).lower())
                if a and b and a != b:
                    self.con.execute("INSERT OR IGNORE INTO edges VALUES(?,?,?,?)", (a, b, str(l.get("relation", ""))[:40], grp))
            for i in {root, *ids.values()} - {None}:
                self.con.execute("INSERT OR IGNORE INTO mentions VALUES(?,?)", (i, grp))
            self.con.execute("DELETE FROM entities WHERE id NOT IN (SELECT entity FROM mentions)")

    def forget_groups(self, also=()):
        """Drop what was learned from projects that have no files left, and from those in `also`."""
        with self.batch():
            for grp in also:
                self.con.execute("UPDATE entities SET summary='' WHERE id IN (SELECT entity FROM mentions WHERE grp=?)", (grp,))
                for table in ("groups", "edges", "mentions"):
                    self.con.execute(f"DELETE FROM {table} WHERE grp=?", (grp,))
            for table in ("groups", "edges", "mentions"):
                self.con.execute(f"DELETE FROM {table} WHERE grp NOT IN (SELECT grp FROM items)")
            self.con.execute("DELETE FROM entities WHERE id NOT IN (SELECT entity FROM mentions)")

    def graph(self, limit: int = 150) -> dict:
        nodes = self.all(
            "SELECT e.id,e.name,e.type,e.summary,COUNT(*) AS links FROM entities e "
            "JOIN (SELECT src AS n FROM edges UNION ALL SELECT dst FROM edges) x ON x.n=e.id GROUP BY e.id ORDER BY links DESC LIMIT ?", limit)
        keep = {n["id"] for n in nodes}
        edges = [e for e in self.all("SELECT DISTINCT src,dst,rel FROM edges") if e["src"] in keep and e["dst"] in keep]
        return {"nodes": nodes, "edges": edges, "total": self.value("SELECT COUNT(*) FROM entities")}

    def stats(self) -> dict:
        return {"items": self.value("SELECT COUNT(*) FROM items"), "entities": self.value("SELECT COUNT(*) FROM entities"),
                "edges": self.value("SELECT COUNT(*) FROM edges"), "groups": self.value("SELECT COUNT(*) FROM groups"),
                "newest": self.value("SELECT MAX(seen) FROM items")}


class State(DB):
    def __init__(self):
        super().__init__(settings.home() / "state.sqlite", STATE_SCHEMA)
        with self.batch():
            if "fixes" not in {c["name"] for c in self.all("PRAGMA table_info(answers)")}:
                self.run("ALTER TABLE answers ADD COLUMN fixes TEXT DEFAULT ''")
                self.run("ALTER TABLE answers ADD COLUMN was TEXT DEFAULT ''")
            if "told" not in {c["name"] for c in self.all("PRAGMA table_info(talks)")}:
                self.run("ALTER TABLE talks ADD COLUMN told TEXT DEFAULT ''")
            if "proof" not in {c["name"] for c in self.all("PRAGMA table_info(answers)")}:
                self.run("ALTER TABLE answers ADD COLUMN proof TEXT DEFAULT ''")
            if "looked_ts" not in {c["name"] for c in self.all("PRAGMA table_info(chats)")}:  # made by an older Bobot: what is there is not new
                self.run("ALTER TABLE chats ADD COLUMN looked_ts INTEGER DEFAULT 0")
                self.run("UPDATE chats SET looked_ts=last_ts WHERE id NOT IN (SELECT chat FROM drafts WHERE status IN ('waiting','failed','unsure'))")

    def note(self, key, default=None):
        v = self.value("SELECT value FROM notes WHERE key=?", key)
        return json.loads(v) if v else default

    def set_note(self, key, value):
        self.run("INSERT OR REPLACE INTO notes VALUES(?,?,?)", key, json.dumps(value), time.time())


_open: dict[str, DB] = {}
_open_lock = threading.Lock()


def kb(source: str) -> KB:
    with _open_lock:
        if source not in _open:
            _open[source] = KB(source)
        return _open[source]


def state() -> State:
    with _open_lock:
        if "state" not in _open:
            _open["state"] = State()
        return _open["state"]
