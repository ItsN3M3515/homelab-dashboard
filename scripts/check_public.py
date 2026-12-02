"""Check the public publishing contract without private configuration."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r"(?<!!)\[[^\]\n]+\]\(([^\s)]+)\)")
PRIVATE_PATTERNS = {
    "tailnet hostname": r"\b[a-z0-9-]+\.ts\.net\b",
    "IPv4 address": r"\b[0-9]{1,3}(?:\.[0-9]{1,3}){3}\b",
    "email address": r"\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b",
    "notification endpoint": r"\bntfy\b",
    "private key": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
}


def validate_docs():
    for document in [*ROOT.glob("*.md"), *ROOT.glob("docs/*.md")]:
        for target in LINK.findall(document.read_text(encoding="utf-8")):
            link = urlsplit(target)
            if link.scheme or link.netloc or not link.path:
                continue
            path = (document.parent / unquote(link.path)).resolve()
            if not path.is_relative_to(ROOT) or not path.is_file():
                raise ValueError(f"{document.relative_to(ROOT)} contains a broken relative link")


def validate_site(site):
    raw = (site / "snapshot.json").read_text(encoding="utf-8")
    for label, pattern in PRIVATE_PATTERNS.items():
        if re.search(pattern, raw, re.IGNORECASE):
            raise ValueError(f"Snapshot contains a possible {label}")

    snapshot = json.loads(raw)
    if not isinstance(snapshot, dict) or set(snapshot) != {"public", "every_minutes", "taken_at", "status"}:
        raise ValueError("Unexpected snapshot fields")
    if snapshot["public"] is not True or snapshot["every_minutes"] != 15:
        raise ValueError("Expected a public snapshot with a 15-minute cadence")
    taken = datetime.fromisoformat(snapshot["taken_at"].replace("Z", "+00:00"))
    if taken.tzinfo is None:
        raise ValueError("Snapshot timestamp needs a time zone")

    status = snapshot["status"]
    if not isinstance(status, dict) or status.get("version") != "public":
        raise ValueError("Expected public status data")
    if not isinstance(status.get("checks"), list) or not status["checks"]:
        raise ValueError("Expected at least one published health check")

    html = (site / "index.html").read_text(encoding="utf-8")
    scripts = [Path(urlsplit(path).path).name for path in
               re.findall(r'<script\b[^>]*\bsrc=["\']([^"\']+)', html, re.IGNORECASE)]
    if not {"readonly-shim.js", "app.js"}.issubset(scripts):
        raise ValueError("Expected the public shim and dashboard app")
    if scripts.index("readonly-shim.js") > scripts.index("app.js"):
        raise ValueError("The public shim must load before the app")
    for name in scripts:
        if not (site / name).is_file():
            raise ValueError("The public page references a missing script")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path, help="generated Pages branch directory")
    args = parser.parse_args()
    try:
        validate_docs()
        validate_site(args.site)
    except (AttributeError, OSError, TypeError, ValueError) as error:
        parser.exit(1, f"Public check failed: {error}\n")
    print("Documentation links, snapshot format and privacy checks, and script order passed.")


if __name__ == "__main__":
    main()
