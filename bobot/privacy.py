"""What never enters a knowledge base, and what never leaves in a reply."""
import re

# Files whose content is never read, by name
SECRET_FILE = re.compile(
    r"(^\.env|\.env$|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p12|pfx|kdbx|keystore|jks|ovpn|gpg|asc|ppk)$"
    r"|token|secret|credential|passw|apikey|api_key|^\.?netrc|^\.npmrc|^\.pypirc|kubeconfig|cookies)", re.I)

# Personal papers: listed as "kept private", never read. Matched on whole words of the path.
PRIVATE_WORDS = (
    "bank", "statement", "statements", "passport", "payslip", "payslips", "salary", "gaji", "tax", "cukai", "lhdn", "epf", "kwsp",
    "medical", "clinic", "insurance", "ic", "mykad", "nric", "pengenalan", "visa", "loan", "mortgage", "divorce",
    "marriage", "nikah", "will", "invoice", "receipt", "accomodation", "accommodation", "offer letter", "resignation",
)

_SECRETS = [
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|hf_[A-Za-z0-9]{20,}|sk-[\w-]{20,}|rpa_\w{20,}"
               r"|xox[abprs]-[\w-]{10,}|A(?:KIA|SIA)[A-Z0-9]{16}|AIza[\w-]{30,}|npm_[A-Za-z0-9]{30,})"),
    re.compile(r"\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}"),
    re.compile(r"(?<=://)[^\s/:@'\"]+:[^\s/@'\"]+(?=@)"),
    re.compile(r"(?i)(?<=bearer )[\w.~+/-]{16,}=*"),
    re.compile(r"(?i)(?<=basic )[A-Za-z0-9+/]{12,}=*"),
]
_ASSIGNED = re.compile(
    r"(?i)([\w-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[\w-]*[\"']?\s*(?:[:=]|\bis\b)\s*[\"']?)"
    r"(?!None\b|null\b|true\b|false\b|str\b|string\b|os\.|process\.|self\.|args\.|\$|<|\{)([^\s\"',;)]{6,})")
_QUOTED = re.compile(r"(?i)([\w-]*(?:password|passwd|passphrase|secret|api[_-]?key)[\w-]*[\"']?\s*[:=]\s*)([\"'])[^\"'\n]{4,}\2")
_IDS = [re.compile(r"\b\d{6}-\d{2}-\d{4}\b"), re.compile(r"\b(?:\d[ -]?){13,19}\b")]


def redact(text: str) -> str:
    for pattern in _SECRETS:
        text = pattern.sub("[secret removed]", text)
    text = _QUOTED.sub(r"\1\2[secret removed]\2", text)
    text = _ASSIGNED.sub(r"\1[secret removed]", text)
    return _IDS[0].sub("[id number removed]", text)


def is_secret_file(name: str) -> bool:
    return bool(SECRET_FILE.search(name))


def is_private(path: str, extra: list[str] | tuple = ()) -> bool:
    words = " " + re.sub(r"[^a-z0-9]+", " ", path.lower()) + " "
    return any(f" {w.lower().strip()} " in words for w in (*PRIVATE_WORDS, *extra) if w.strip())


def outgoing_problems(text: str) -> list[str]:
    """Reasons a reply must not be sent without a person looking at it."""
    found = []
    if any(p.search(text) for p in _SECRETS) or _ASSIGNED.search(text) or "[secret removed]" in text:
        found.append("looks like it holds a password or key")
    if any(p.search(text) for p in _IDS):
        found.append("holds an ID, card or account number")
    if re.search(r"(/Users/|/home/|~/|C:\\\\?Users)", text):
        found.append("shows a path on this computer")
    if re.search(r"(?i)(\brm ?\d|\$ ?\d)|\b(myr|usd|salary|gaji|bank account|resign|terminate|contract|sign off|approve[ds]?)\b", text):
        found.append("talks about money, contracts or approval")
    if len(text) > 1500:
        found.append("is very long")
    return found
