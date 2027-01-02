#!/usr/bin/env python3
"""Automated DSGVO & Zero-External-Request audit for the built ZVG-Map NRW frontend."""

from __future__ import annotations

import re
import sys
from pathlib import Path

# Domains allowed to appear strictly as non-autoloading text, XML namespaces,
# or user-clicked source links in the built bundle.
ALLOWED_SUBSTRINGS = (
    "http://www.w3.org/2000/svg",
    "http://www.w3.org/1999/xhtml",
    "http://www.w3.org/1999/xlink",
    "http://www.w3.org/XML/1998/namespace",
    "http://www.w3.org/1998/Math/MathML",
    "https://react.dev/errors/",
    "https://reactjs.org/docs/error-decoder.html",
    "https://leafletjs.com",
    "https://www.chartjs.org",
    "https://github.com/kurkle/color#readme",
    "https://www.zvg-portal.de",
    "https://openstreetmap.org/copyright",
    "https://www.openstreetmap.org/copyright",
    "http://osm.org/copyright",
    "http://www.openstreetmap.org/copyright",
    "urn:schemas-microsoft-com:vml",
)

# Patterns that must NEVER appear in the built bundle.
FORBIDDEN_PATTERNS = [
    ("Google Fonts", re.compile(r"fonts\.googleapis\.com|fonts\.gstatic\.com", re.I)),
    ("External CDN", re.compile(r"cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|cdn\.tailwindcss\.com", re.I)),
    ("Direct OSM Tile Server", re.compile(r"tile\.openstreetmap\.org", re.I)),
    ("External Tile Provider", re.compile(r"basemaps\.cartocdn\.com|stamen\.com|mapbox\.com|arcgis\.com", re.I)),
    ("Analytics / Trackers", re.compile(r"google-analytics\.com|googletagmanager\.com|plausible\.io|matomo|sentry\.io", re.I)),
    ("CSS @import remote", re.compile(r"@import\s+(?:url\()?['\"]?https?://", re.I)),
]

URL_RE = re.compile(r"https?://[^\s\"'<>`)\]}]+")


def audit_directory(static_dir: Path) -> int:
    if not static_dir.is_dir():
        print(f"ERROR: Static directory not found: {static_dir}", file=sys.stderr)
        return 2

    files = sorted(
        p for p in static_dir.rglob("*") if p.is_file() and p.suffix.lower() in {".html", ".js", ".css", ".mjs"}
    )
    if not files:
        print(f"ERROR: No frontend assets found in {static_dir}", file=sys.stderr)
        return 2

    print(f"Auditing {len(files)} frontend bundle files in {static_dir} ...")

    failures: list[str] = []
    allowed_hits: set[tuple[str, str]] = set()
    has_local_tile_proxy = False

    # Check index.html for any external <script src>, <link href>, <img src>
    index_html = static_dir / "index.html"
    if index_html.is_file():
        html_text = index_html.read_text(encoding="utf-8", errors="replace")
        for tag_url in re.findall(r"""(?:src|href)\s*=\s*["'](https?://[^"']+)["']""", html_text, re.I):
            failures.append(f"index.html: external resource attribute -> {tag_url}")

    for path in files:
        rel = path.relative_to(static_dir).as_posix()
        text = path.read_text(encoding="utf-8", errors="replace")

        if "/api/tiles/{z}/{x}/{y}.png" in text:
            has_local_tile_proxy = True

        for label, pattern in FORBIDDEN_PATTERNS:
            for match in pattern.finditer(text):
                failures.append(f"{rel}: FORBIDDEN [{label}] -> {match.group(0)}")

        for match in URL_RE.finditer(text):
            url = match.group(0).rstrip(",.;:")
            if any(url.startswith(allowed) or allowed in url for allowed in ALLOWED_SUBSTRINGS):
                allowed_hits.add((rel, url))
            else:
                failures.append(f"{rel}: unexpected external URL -> {url}")

    if not has_local_tile_proxy:
        failures.append("Bundle does not reference local tile proxy '/api/tiles/{z}/{x}/{y}.png'")

    print(f"Allowed non-autoloading URLs found: {len(allowed_hits)}")
    for rel, url in sorted(allowed_hits):
        print(f"  [OK] {rel}: {url}")

    if failures:
        print(f"\nFAIL: {len(failures)} DSGVO issue(s) detected:", file=sys.stderr)
        for item in failures:
            print(f"  [FAIL] {item}", file=sys.stderr)
        return 1

    print("\nPASS: Zero external browser subresource requests detected in built bundle.")
    return 0


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/app/static")
    return audit_directory(target)


if __name__ == "__main__":
    raise SystemExit(main())
