"""Sound an agent made for the person to hear: files it names in its card or its own messages, played on the page.
Only what the agent itself wrote counts, and only real sound files inside the person's home that are not private."""
import hashlib
import re
import wave
from pathlib import Path

from . import privacy

KINDS = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".webm": "audio/webm"}
NAMED = re.compile(r"(?<![\w/.~:@-])((?:~/|/)?[\w.@+-]+(?:/[\w.@+-]+)*\.(?:" + "|".join(k[1:] for k in KINDS) + r"))(?![\w/-])", re.I)
FOLDER = re.compile(r"(?<![\w/.~:@-])((?:~|/)(?:/?[\w.@+-]+)+)/?(?![\w/-])")
BIGGEST, MOST = 80_000_000, 24


def _is_sound(path: Path) -> bool:
    """By its first bytes, not by its name: a file that is only called .wav is not played."""
    try:
        with open(path, "rb") as f:
            b = f.read(16)
    except OSError:
        return False
    return (b[:4] == b"RIFF" and b[8:12] == b"WAVE") or b[:3] == b"ID3" or (len(b) > 1 and b[0] == 0xFF and b[1] & 0xE0 == 0xE0) or b[:4] in (b"fLaC", b"OggS", b"\x1aE\xdf\xa3") or b[4:8] == b"ftyp"


def _ok(path: Path, home: Path) -> bool:
    if path.suffix.lower() not in KINDS or not path.is_file() or not path.is_relative_to(home):
        return False
    inside = path.relative_to(home).parts
    if any(p.startswith(".") for p in inside) or inside[0] == "Library" or privacy.is_private(str(path)):  # nothing from a hidden or a system folder
        return False
    return 0 < path.stat().st_size <= BIGGEST and _is_sound(path)


def _seconds(path: Path) -> float | None:
    if path.suffix.lower() != ".wav":
        return None
    try:
        with wave.open(str(path), "rb") as w:
            return round(w.getnframes() / w.getframerate(), 1)
    except (wave.Error, OSError, EOFError, ZeroDivisionError):
        return None


def found(work: dict) -> list[dict]:
    """The clips of one piece of work, each with the time of the message that first names it (`at`) and the time the file was made.
    `work` has its note, news, talk and agent. A clip in a folder the agent names belongs to the first message that names the folder
    after the file was made, so a clip made later shows with the later message."""
    home, folder = Path.home().resolve(), Path((work.get("agent") or {}).get("folder") or "/")
    said = sorted([(n.get("ts") or 0, n["text"] or "") for n in work.get("news", []) if n["who"] not in ("you", "bobot")] + [(t.get("ts") or 0, t["text"]) for t in work.get("talk", []) if not t["me"]], key=lambda x: x[0])
    note = work.get("note") or ""
    if note and all(text != note for _, text in said):
        said.append((None, note))  # the card's own words, when they are no message on the page
    out: dict[str, dict] = {}
    later: dict[str, tuple] = {}  # files newer than every message that names their folder: they go to the last of those

    def add(path: Path, words: str, at):
        try:
            path = path.resolve()
            if str(path) in out or len(out) >= MOST or not _ok(path, home):
                return False
            out[str(path)] = {"id": hashlib.sha256(str(path).encode()).hexdigest()[:16], "name": path.name, "said": words, "where": "~/" + str(path.parent.relative_to(home)),
                              "size": path.stat().st_size, "seconds": _seconds(path), "kind": KINDS[path.suffix.lower()], "path": str(path), "at": at, "made": path.stat().st_mtime}
            return True
        except (OSError, ValueError):
            return False
    for at, text in said:
        folders = []
        for m in FOLDER.finditer(text):  # "the clips are in ~/out/takes"
            d = Path(m[1]).expanduser()
            try:
                if d.resolve().is_relative_to(home) and d.resolve() != home and d.is_dir():
                    folders.append(d)
            except OSError:
                pass
        for m in NAMED.finditer(text):
            if m[1].startswith(("~", "/")):
                add(Path(m[1]).expanduser(), m[1], at)
            else:  # a bare name: in the agent's folder, or in a folder this message names
                any(add(d / m[1], m[1], at) for d in [folder, *folders])
        for d in folders:
            try:
                inside = sorted(p for p in d.iterdir() if p.suffix.lower() in KINDS)[:MOST * 2]
            except OSError:
                inside = []
            for p in inside:
                try:
                    if at is not None and p.stat().st_mtime > at + 120:
                        later[str(p)] = (p, at)
                        continue
                except OSError:
                    continue
                add(p, "", at)
    for p, at in later.values():
        add(p, "", at)
    return list(out.values())


def one(work: dict, clip: str) -> dict | None:
    """Only a clip of this work can be asked for: the page never names a path."""
    return next((c for c in found(work) if c["id"] == clip), None)
