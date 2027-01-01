"""HTML parser for zvg-portal.de search results and listing detail pages."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from urllib.parse import parse_qs, urljoin, urlparse

from bs4 import BeautifulSoup, Tag

from .classifier import classify_listing

DEFAULT_BASE_URL = "https://www.zvg-portal.de"
SEARCH_PATH_ALL = "/index.php?button=Suchen&all=1"
SEARCH_PATH_PAGED = "/index.php?button=Suchen"
SEARCH_REFERER_PATH = "/index.php?button=Termine+suchen"

GERMAN_MONTHS: dict[str, int] = {
    "januar": 1,
    "jaenner": 1,
    "jänner": 1,
    "jan": 1,
    "februar": 2,
    "feb": 2,
    "märz": 3,
    "maerz": 3,
    "mrz": 3,
    "mär": 3,
    "april": 4,
    "apr": 4,
    "mai": 5,
    "juni": 6,
    "jun": 6,
    "juli": 7,
    "jul": 7,
    "august": 8,
    "aug": 8,
    "september": 9,
    "sept": 9,
    "sep": 9,
    "oktober": 10,
    "okt": 10,
    "november": 11,
    "nov": 11,
    "dezember": 12,
    "dez": 12,
}

IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp")


@dataclass(slots=True)
class SearchResult:
    """Reference and summary metadata for a listing discovered in search results."""

    zvg_id: str
    land_abk: str
    source_url: str
    portal_updated_at: str | None = None
    termin_raw: str | None = None
    termin_iso: str | None = None
    is_cancelled: bool = False


@dataclass(slots=True)
class ParsedDocument:
    """Attachment hyperlink metadata extracted from a listing detail page."""

    file_id: str
    zvg_id: str
    land_abk: str
    doc_type: str
    original_filename: str
    external_url: str
    size_label: str | None = None


@dataclass(slots=True)
class ParsedListing:
    """Structured representation of a zvg-portal.de detail page."""

    id: str
    zvg_id: str
    land_abk: str
    amtsgericht: str
    aktenzeichen: str
    art_der_versteigerung: str | None = None
    grundbuch: str | None = None
    objekt_lage_raw: str | None = None
    objektart_raw: str | None = None
    objektart_kategorie: str = "sonstiges"
    beschreibung: str | None = None
    adresse: str | None = None
    strasse: str | None = None
    plz: str | None = None
    ort: str | None = None
    verkehrswert_eur: float | None = None
    verkehrswert_raw: str | None = None
    termin_iso: str | None = None
    termin_raw: str | None = None
    ort_der_versteigerung: str | None = None
    hinweis: str | None = None
    wertgrenzen_weggefallen: int = 0
    status: str = "active"
    source_url: str = ""
    portal_updated_at: str | None = None
    documents: list[ParsedDocument] = field(default_factory=list)

    def to_db_dict(self) -> dict[str, Any]:
        """Return a dict matching the columns of the ``listings`` table."""
        return {
            "id": self.id,
            "zvg_id": self.zvg_id,
            "land_abk": self.land_abk,
            "amtsgericht": self.amtsgericht,
            "aktenzeichen": self.aktenzeichen,
            "art_der_versteigerung": self.art_der_versteigerung,
            "grundbuch": self.grundbuch,
            "objekt_lage_raw": self.objekt_lage_raw,
            "objektart_raw": self.objektart_raw,
            "objektart_kategorie": self.objektart_kategorie,
            "beschreibung": self.beschreibung,
            "adresse": self.adresse,
            "strasse": self.strasse,
            "plz": self.plz,
            "ort": self.ort,
            "verkehrswert_eur": self.verkehrswert_eur,
            "verkehrswert_raw": self.verkehrswert_raw,
            "termin_iso": self.termin_iso,
            "termin_raw": self.termin_raw,
            "ort_der_versteigerung": self.ort_der_versteigerung,
            "hinweis": self.hinweis,
            "wertgrenzen_weggefallen": self.wertgrenzen_weggefallen,
            "status": self.status,
            "source_url": self.source_url,
            "portal_updated_at": self.portal_updated_at,
        }


_MOJIBAKE_MARKERS = ("Ã¤", "Ã¶", "Ã¼", "ÃŸ", "Ã„", "Ã–", "Ãœ", "â‚¬")


def decode_html(raw: bytes | str) -> str:
    """Decode zvg-portal.de HTML avoiding mixed-encoding mojibake.

    The server sends UTF-8 content in the body while its static HTML ``<meta>``
    headers may contain raw ISO-8859-1 bytes (e.g. ``L\\xe4nder``). Strict UTF-8
    fails on those header bytes; falling back blindly to CP1252 corrupts all
    UTF-8 umlauts in the body (``Düsseldorf`` -> ``DÃ¼sseldorf``).
    """
    if isinstance(raw, str):
        return raw
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        cp1252_text = raw.decode("cp1252", errors="replace")
        if any(marker in cp1252_text for marker in _MOJIBAKE_MARKERS):
            return raw.decode("utf-8", errors="replace")
        return cp1252_text


def _clean_whitespace(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", text).strip()


def _none_if_empty(text: str | None) -> str | None:
    cleaned = _clean_whitespace(text)
    return cleaned if cleaned else None


def _extract_multiline_text(element: Tag) -> str | None:
    """Convert an HTML element to clean plain text preserving ``<br>`` newlines."""
    clone = BeautifulSoup(str(element), "lxml")
    for br in clone.find_all("br"):
        br.replace_with("\n")
    for p in clone.find_all("p"):
        p.append("\n")

    raw_text = clone.get_text()
    lines = [_clean_whitespace(line) for line in raw_text.splitlines()]
    # Collapse consecutive blank lines to a single blank line
    collapsed: list[str] = []
    prev_blank = False
    for line in lines:
        if not line:
            if not prev_blank and collapsed:
                collapsed.append("")
            prev_blank = True
        else:
            collapsed.append(line)
            prev_blank = False
    while collapsed and not collapsed[-1]:
        collapsed.pop()
    result = "\n".join(collapsed).strip()
    return result or None


def build_detail_url(
    zvg_id: str, land_abk: str = "nw", base_url: str = DEFAULT_BASE_URL
) -> str:
    return (
        f"{base_url.rstrip('/')}/index.php"
        f"?button=showZvg&zvg_id={zvg_id}&land_abk={land_abk.lower()}"
    )


_PORTAL_UPDATED_RE = re.compile(
    r"letzte\s+Aktualisierung\s*:?\s*([^)\n]+?)(?:\)|$)",
    flags=re.IGNORECASE,
)


def normalize_portal_updated_at(value: str | None) -> str | None:
    """Normalize portal update timestamp so list-page and detail-page values match exactly."""
    if not value:
        return None
    cleaned = _clean_whitespace(value).strip("(): \t\r\n")
    return cleaned or None


def is_future_termin(termin_iso: str | None, today: date | None = None) -> bool:
    """Return True if ``termin_iso`` is today or in the future (fail-open when missing)."""
    if not termin_iso:
        return True
    date_part = termin_iso.strip()[:10]
    try:
        termin_date = date.fromisoformat(date_part)
    except ValueError:
        return True
    reference = today or date.today()
    return termin_date >= reference


def _parse_search_block_metadata(block_rows: list[Tag]) -> tuple[str | None, str | None, str | None, bool]:
    """Extract (portal_updated_at, termin_raw, termin_iso, is_cancelled) from a listing's table rows."""
    portal_updated_at: str | None = None
    termin_raw: str | None = None
    termin_iso: str | None = None
    is_cancelled = False

    for row in block_rows:
        row_text = _clean_whitespace(row.get_text(" "))
        if not row_text:
            continue

        if portal_updated_at is None:
            upd_match = _PORTAL_UPDATED_RE.search(row_text)
            if upd_match:
                portal_updated_at = normalize_portal_updated_at(upd_match.group(1))

        if detect_cancelled(row_text, None):
            is_cancelled = True

        cells = row.find_all(["td", "th"], recursive=False)
        if len(cells) >= 2:
            label = _clean_whitespace(cells[0].get_text(" ")).lower().rstrip(":").strip()
            if label == "termin" and termin_raw is None:
                val_text = _clean_whitespace(cells[1].get_text(" "))
                if val_text:
                    termin_raw = val_text
                    termin_iso = parse_german_datetime(val_text)
                    if detect_cancelled(val_text, None):
                        is_cancelled = True

    return portal_updated_at, termin_raw, termin_iso, is_cancelled


def parse_search_results(
    html: str | bytes,
    default_land_abk: str = "nw",
    base_url: str = DEFAULT_BASE_URL,
) -> list[SearchResult]:
    """Extract deduplicated listing links and list-page metadata from zvg-portal.de."""
    soup = BeautifulSoup(decode_html(html), "lxml")
    results: list[SearchResult] = []
    seen: set[tuple[str, str]] = set()
    default_state = default_land_abk.strip().lower()

    for anchor in soup.find_all("a", href=True):
        href = str(anchor["href"]).strip()
        if "showZvg" not in href:
            continue
        absolute_url = urljoin(f"{base_url.rstrip('/')}/index.php", href)
        query = parse_qs(urlparse(absolute_url).query)
        zvg_id = (query.get("zvg_id") or [""])[0].strip()
        land_abk = (query.get("land_abk") or [default_state])[0].strip().lower()
        if not zvg_id:
            continue
        key = (land_abk, zvg_id)
        if key in seen:
            continue
        seen.add(key)

        portal_updated_at: str | None = None
        termin_raw: str | None = None
        termin_iso: str | None = None
        is_cancelled = False

        start_row = anchor.find_parent("tr")
        if start_row is not None:
            block_rows: list[Tag] = [start_row]
            for sibling in start_row.find_next_siblings("tr"):
                if sibling.find("hr") is not None:
                    break
                if sibling.find("a", href=re.compile(r"showZvg")) is not None:
                    break
                block_rows.append(sibling)
            portal_updated_at, termin_raw, termin_iso, is_cancelled = (
                _parse_search_block_metadata(block_rows)
            )

        results.append(
            SearchResult(
                zvg_id=zvg_id,
                land_abk=land_abk,
                source_url=build_detail_url(zvg_id, land_abk, base_url=base_url),
                portal_updated_at=portal_updated_at,
                termin_raw=termin_raw,
                termin_iso=termin_iso,
                is_cancelled=is_cancelled,
            )
        )

    return results


def parse_pagination_links(
    html: str | bytes, base_url: str = DEFAULT_BASE_URL
) -> list[str]:
    """Extract potential pagination links if zvg-portal.de returns paged results."""
    soup = BeautifulSoup(decode_html(html), "lxml")
    links: list[str] = []
    seen: set[str] = set()
    for anchor in soup.find_all("a", href=True):
        href = str(anchor["href"]).strip()
        if not href or "showZvg" in href or "showAnhang" in href:
            continue
        lower_href = href.lower()
        if any(token in lower_href for token in ("seite=", "page=", "offset=", "start=")):
            abs_url = urljoin(f"{base_url.rstrip('/')}/index.php", href)
            if abs_url not in seen:
                seen.add(abs_url)
                links.append(abs_url)
    return links


def parse_amtsgericht(soup: BeautifulSoup) -> str:
    """Extract the Amtsgericht name from ``#micronavi``."""
    micronavi = soup.find(id="micronavi")
    if micronavi:
        text = _clean_whitespace(micronavi.get_text(" "))
        match = re.search(
            r"Amtsgericht\s*:?\s*([^|\n]+?)(?:\s+in\s+[A-ZÄÖÜa-zäöüß\- ]+)?\s*$",
            text,
            flags=re.IGNORECASE,
        )
        if match:
            name = _clean_whitespace(match.group(1))
            if name:
                return name
    # Fallback search across headings/strong text
    for tag in soup.find_all(["h1", "h2", "strong", "b"]):
        text = _clean_whitespace(tag.get_text(" "))
        match = re.search(
            r"Amtsgericht\s*:?\s*([A-ZÄÖÜ][^|\n,]+?)(?:\s+in\s+[A-ZÄÖÜa-zäöüß\- ]+)?$",
            text,
        )
        if match:
            return _clean_whitespace(match.group(1))
    return "Unbekannt"


def parse_german_currency(text: str | None) -> float | None:
    """Parse German currency values such as ``439.000,00 €`` into a float."""
    if not text:
        return None

    normalized = text.replace("\xa0", " ").strip()
    # Prefer amounts explicitly followed by Euro symbol/unit
    euro_match = re.search(
        r"(\d{1,3}(?:\.\d{3})+(?:,\d{1,2}|,-)?|\d+(?:,\d{1,2}|,-)?)\s*(?:€|EUR|Euro)\b",
        normalized,
        flags=re.IGNORECASE,
    )
    candidate = euro_match.group(1) if euro_match else None
    if candidate is None:
        fallback_match = re.search(
            r"(\d{1,3}(?:\.\d{3})+(?:,\d{1,2}|,-)?|\d+(?:,\d{1,2}|,-)?)",
            normalized,
        )
        candidate = fallback_match.group(1) if fallback_match else None
    if candidate is None:
        return None

    cleaned = candidate.replace(",-", "").replace(".", "").replace(",", ".")
    try:
        return float(cleaned)
    except ValueError:
        return None


def parse_german_datetime(text: str | None) -> str | None:
    """Parse German auction timestamps into naive ISO-8601 strings."""
    if not text:
        return None

    normalized = _clean_whitespace(text)
    # Pattern 1: "06. Januar 2027, 09:00 Uhr" (optional weekday and time)
    month_match = re.search(
        r"(\d{1,2})\.\s*([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{4})(?:.*?(?:um|,|\s)\s*(\d{1,2}):(\d{2}))?",
        normalized,
    )
    if month_match:
        day = int(month_match.group(1))
        month_key = month_match.group(2).lower().rstrip(".")
        year = int(month_match.group(3))
        month = GERMAN_MONTHS.get(month_key)
        if month is not None and 1 <= day <= 31 and 1900 <= year <= 2200:
            hour = int(month_match.group(4)) if month_match.group(4) else 0
            minute = int(month_match.group(5)) if month_match.group(5) else 0
            if 0 <= hour <= 23 and 0 <= minute <= 59:
                return f"{year:04d}-{month:02d}-{day:02d}T{hour:02d}:{minute:02d}:00"

    # Pattern 2: "06.01.2027, 09:00 Uhr"
    num_match = re.search(
        r"(\d{1,2})\.(\d{1,2})\.(\d{4})(?:.*?(?:um|,|\s)\s*(\d{1,2}):(\d{2}))?",
        normalized,
    )
    if num_match:
        day = int(num_match.group(1))
        month = int(num_match.group(2))
        year = int(num_match.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31 and 1900 <= year <= 2200:
            hour = int(num_match.group(4)) if num_match.group(4) else 0
            minute = int(num_match.group(5)) if num_match.group(5) else 0
            if 0 <= hour <= 23 and 0 <= minute <= 59:
                return f"{year:04d}-{month:02d}-{day:02d}T{hour:02d}:{minute:02d}:00"

    return None


def parse_geoserver_link(url: str) -> dict[str, str | None]:
    """Extract structured address parts from a map.nrw / GeoServer link."""
    parsed = urlparse(url.strip())
    qs = parse_qs(parsed.query)
    strasse_raw = _clean_whitespace((qs.get("strasse") or [""])[0])
    hnr_raw = _clean_whitespace((qs.get("hnr") or [""])[0])
    plz_raw = _clean_whitespace((qs.get("plz") or [""])[0])
    ort_raw = _clean_whitespace((qs.get("ort") or [""])[0])

    strasse = _none_if_empty(f"{strasse_raw} {hnr_raw}".strip()) if strasse_raw else None
    plz_match = re.search(r"\b(\d{5})\b", plz_raw)
    plz = plz_match.group(1) if plz_match else None
    ort = _none_if_empty(ort_raw)
    return {"strasse": strasse, "plz": plz, "ort": ort}


def parse_address_fallback(
    adresse: str | None,
) -> tuple[str | None, str | None, str | None]:
    """Fallback regex extraction of ``(strasse, plz, ort)`` from free-text address."""
    if not adresse:
        return None, None, None

    cleaned = _clean_whitespace(adresse)
    match = re.search(
        r"(?:(?P<strasse>[^,;]+?)\s*,\s*)?(?:D-)?(?P<plz>\d{5})\s+(?P<ort>[^,;]+)",
        cleaned,
    )
    if not match:
        return None, None, None

    strasse = _none_if_empty(match.group("strasse"))
    plz = match.group("plz")
    ort = _none_if_empty(match.group("ort"))
    return strasse, plz, ort


def detect_wertgrenzen_weggefallen(hinweis: str | None) -> int:
    """Return 1 if Hinweis states that 5/10 or 7/10 value limits were dropped."""
    if not hinweis:
        return 0
    lowered = hinweis.lower()
    has_weggefallen = "weggefallen" in lowered
    has_limit = any(
        term in lowered for term in ("5/10", "7/10", "wertgrenzen", "wertgrenze")
    )
    return 1 if (has_weggefallen and has_limit) else 0


def detect_cancelled(termin_raw: str | None, hinweis: str | None) -> bool:
    """Detect whether an auction appointment has been cancelled (aufgehoben)."""
    combined = f"{termin_raw or ''} {hinweis or ''}".lower()
    return "aufgehoben" in combined


def classify_doc_type(label: str | None, filename: str | None = None) -> str:
    """Classify an attachment into a canonical ``doc_type`` value."""
    label_norm = (label or "").lower()
    name_norm = (filename or "").lower()

    for text in (label_norm, name_norm):
        if "bekanntmachung" in text:
            return "bekanntmachung"
        if "gutachten" in text:
            return "gutachten"
        if "exposé" in text or "expose" in text:
            return "expose"
        if any(
            token in text
            for token in ("foto", "bild", "lichtbild", "abbildung", "ansicht")
        ):
            return "foto"

    if any(name_norm.endswith(ext) for ext in IMAGE_EXTENSIONS):
        return "foto"

    return "sonstiges"


def _is_map_link(href: str) -> bool:
    lowered = href.lower()
    if "map.nrw" in lowered or "geoserver" in lowered or "ref_src=zvg" in lowered:
        return True
    qs = parse_qs(urlparse(href).query)
    return "plz" in qs and "ort" in qs


def _extract_objekt_lage(cell: Tag) -> dict[str, str | None]:
    """Parse the ``Objekt/Lage`` value cell into type, address, and structured fields."""
    clone = BeautifulSoup(str(cell), "lxml")
    td = clone.find("td") or clone

    strasse: str | None = None
    plz: str | None = None
    ort: str | None = None

    # Extract GeoServer / map.nrw structured address before stripping link labels
    for anchor in list(td.find_all("a", href=True)):
        href = str(anchor["href"]).strip()
        if _is_map_link(href):
            geo = parse_geoserver_link(href)
            if geo["strasse"] or geo["plz"] or geo["ort"]:
                strasse = strasse or geo["strasse"]
                plz = plz or geo["plz"]
                ort = ort or geo["ort"]
            anchor.decompose()

    raw_full = _none_if_empty(td.get_text(" "))

    bold = td.find("strong") or td.find("b")
    objektart_raw: str | None = None
    if bold is not None:
        objektart_raw = _none_if_empty(bold.get_text(" "))
        bold.decompose()

    # Clean leftover separators after removing bold objektart
    remainder = _clean_whitespace(td.get_text(" "))
    remainder = re.sub(r"^[\s:;,\-–—]+", "", remainder).strip()
    remainder = re.sub(r"\(\s*\)$", "", remainder).strip()
    adresse = _none_if_empty(remainder)

    if adresse and (not plz or not ort or not strasse):
        fb_strasse, fb_plz, fb_ort = parse_address_fallback(adresse)
        strasse = strasse or fb_strasse
        plz = plz or fb_plz
        ort = ort or fb_ort

    return {
        "objekt_lage_raw": raw_full,
        "objektart_raw": objektart_raw,
        "adresse": adresse,
        "strasse": strasse,
        "plz": plz,
        "ort": ort,
    }


def _extract_attachments_from_container(
    container: Tag,
    label: str,
    default_zvg_id: str,
    default_land_abk: str,
    base_url: str,
    seen_file_ids: set[str],
) -> list[ParsedDocument]:
    docs: list[ParsedDocument] = []
    for anchor in container.find_all("a", href=True):
        href = str(anchor["href"]).strip()
        if "showAnhang" not in href:
            continue
        abs_url = urljoin(f"{base_url.rstrip('/')}/index.php", href)
        qs = parse_qs(urlparse(abs_url).query)
        file_id = (qs.get("file_id") or [""])[0].strip()
        zvg_id = (qs.get("zvg_id") or [default_zvg_id])[0].strip()
        land_abk = (qs.get("land_abk") or [default_land_abk])[0].strip().lower()
        if not file_id or file_id in seen_file_ids:
            continue
        seen_file_ids.add(file_id)

        filename = _clean_whitespace(anchor.get_text(" ")) or f"anhang_{file_id}.pdf"
        doc_type = classify_doc_type(label, filename)
        size_label: str | None = None
        size_span = container.find("span", class_=re.compile(r"kleinereSchrift", re.I))
        if size_span is not None:
            size_label = _none_if_empty(size_span.get_text(" "))
        if size_label is None:
            container_text = _clean_whitespace(container.get_text(" "))
            size_match = re.search(r"\b(\d+(?:[.,]\d+)?\s*(?:B|kB|KB|MB|GB))\b", container_text)
            if size_match:
                size_label = size_match.group(1)

        docs.append(
            ParsedDocument(
                file_id=file_id,
                zvg_id=zvg_id,
                land_abk=land_abk,
                doc_type=doc_type,
                original_filename=filename,
                external_url=abs_url,
                size_label=size_label,
            )
        )
    return docs


def parse_detail_page(
    html: str | bytes,
    zvg_id: str,
    land_abk: str = "nw",
    source_url: str | None = None,
    base_url: str = DEFAULT_BASE_URL,
) -> ParsedListing | None:
    """Parse a zvg-portal.de detail page into a ``ParsedListing``."""
    soup = BeautifulSoup(decode_html(html), "lxml")
    table = soup.find("table", id="anzeige")
    if table is None:
        return None

    normalized_state = land_abk.strip().lower()
    listing_id = f"{normalized_state}:{zvg_id.strip()}"
    resolved_source_url = source_url or build_detail_url(
        zvg_id.strip(), normalized_state, base_url=base_url
    )

    amtsgericht = parse_amtsgericht(soup)
    aktenzeichen = ""
    portal_updated_at: str | None = None
    art_der_versteigerung: str | None = None
    grundbuch: str | None = None
    objekt_lage_raw: str | None = None
    objektart_raw: str | None = None
    beschreibung: str | None = None
    adresse: str | None = None
    strasse: str | None = None
    plz: str | None = None
    ort: str | None = None
    verkehrswert_raw: str | None = None
    verkehrswert_eur: float | None = None
    termin_raw: str | None = None
    termin_iso: str | None = None
    ort_der_versteigerung: str | None = None
    hinweis: str | None = None

    documents: list[ParsedDocument] = []
    seen_file_ids: set[str] = set()
    current_label = ""

    rows = table.find_all("tr")
    for row in rows:
        cells = row.find_all(["td", "th"], recursive=False)
        if not cells:
            continue

        row_text = _clean_whitespace(row.get_text(" "))
        # Extract "letzte Aktualisierung: ..." anywhere in the row (commonly header row)
        if portal_updated_at is None:
            upd_match = _PORTAL_UPDATED_RE.search(row_text)
            if upd_match:
                portal_updated_at = normalize_portal_updated_at(upd_match.group(1))

        if len(cells) >= 2:
            left_text = _clean_whitespace(cells[0].get_text(" "))
            value_cell = cells[1]
            # First row on zvg-portal.de may contain Aktenzeichen directly on the left
            # and "letzte Aktualisierung: ..." on the right.
            right_text = _clean_whitespace(value_cell.get_text(" "))
            if (
                not aktenzeichen
                and left_text
                and "letzte aktualisierung" in right_text.lower()
                and not left_text.lower().startswith("aktenzeichen")
            ):
                aktenzeichen = left_text
                continue

            if left_text:
                current_label = left_text
            label_lower = current_label.lower().rstrip(":").strip()

            # Check attachments in the value cell using the active row label
            documents.extend(
                _extract_attachments_from_container(
                    value_cell,
                    current_label,
                    zvg_id.strip(),
                    normalized_state,
                    base_url,
                    seen_file_ids,
                )
            )
            # Also handle rare case where attachment link is in cells[2:]
            for extra_cell in cells[2:]:
                documents.extend(
                    _extract_attachments_from_container(
                        extra_cell,
                        current_label,
                        zvg_id.strip(),
                        normalized_state,
                        base_url,
                        seen_file_ids,
                    )
                )

            if label_lower.startswith("aktenzeichen") and not aktenzeichen:
                # Keep only the first line/segment before any nested update timestamp
                az_raw = _extract_multiline_text(value_cell) or ""
                first_line = az_raw.splitlines()[0] if az_raw else ""
                first_line = re.sub(
                    r"letzte\s+Aktualisierung.*$", "", first_line, flags=re.IGNORECASE
                )
                aktenzeichen = _clean_whitespace(first_line)
            elif "art der versteigerung" in label_lower:
                art_der_versteigerung = _none_if_empty(value_cell.get_text(" "))
            elif label_lower.startswith("grundbuch"):
                grundbuch = _extract_multiline_text(value_cell)
            elif "objekt/lage" in label_lower or label_lower == "objekt / lage":
                parsed_obj = _extract_objekt_lage(value_cell)
                objekt_lage_raw = parsed_obj["objekt_lage_raw"]
                objektart_raw = parsed_obj["objektart_raw"]
                adresse = parsed_obj["adresse"]
                strasse = parsed_obj["strasse"]
                plz = parsed_obj["plz"]
                ort = parsed_obj["ort"]
            elif label_lower.startswith("beschreibung"):
                beschreibung = _extract_multiline_text(value_cell)
            elif "verkehrswert" in label_lower:
                verkehrswert_raw = _none_if_empty(value_cell.get_text(" "))
                verkehrswert_eur = parse_german_currency(verkehrswert_raw)
            elif "ort der versteigerung" in label_lower:
                ort_der_versteigerung = _extract_multiline_text(value_cell)
            elif label_lower == "termin" or label_lower.startswith("termin ") or "versteigerungstermin" in label_lower:
                # Avoid appending later rows if already parsed, unless empty
                termin_text = _none_if_empty(value_cell.get_text(" "))
                if termin_text:
                    if termin_raw:
                        termin_raw = f"{termin_raw} | {termin_text}"
                    else:
                        termin_raw = termin_text
                    if termin_iso is None:
                        termin_iso = parse_german_datetime(termin_text)
            elif label_lower.startswith("hinweis"):
                hinweis_text = _extract_multiline_text(value_cell)
                if hinweis_text:
                    hinweis = f"{hinweis}\n{hinweis_text}" if hinweis else hinweis_text
        else:
            # Single-cell row: may contain continuation attachments or Aktenzeichen
            documents.extend(
                _extract_attachments_from_container(
                    cells[0],
                    current_label,
                    zvg_id.strip(),
                    normalized_state,
                    base_url,
                    seen_file_ids,
                )
            )

    # Fallback scan for any showAnhang links outside parsed rows
    documents.extend(
        _extract_attachments_from_container(
            table,
            "",
            zvg_id.strip(),
            normalized_state,
            base_url,
            seen_file_ids,
        )
    )

    if not aktenzeichen:
        # Last-resort Aktenzeichen regex inside table#anzeige
        az_match = re.search(
            r"\b(\d{1,4}\s+[A-Z]+\s+\d{1,5}/\d{2,4})\b",
            _clean_whitespace(table.get_text(" ")),
        )
        if az_match:
            aktenzeichen = az_match.group(1)

    wertgrenzen_weggefallen = detect_wertgrenzen_weggefallen(hinweis)
    status = "cancelled" if detect_cancelled(termin_raw, hinweis) else "active"
    objektart_kategorie = classify_listing(objektart_raw, beschreibung)

    return ParsedListing(
        id=listing_id,
        zvg_id=zvg_id.strip(),
        land_abk=normalized_state,
        amtsgericht=amtsgericht,
        aktenzeichen=aktenzeichen or "Unbekannt",
        art_der_versteigerung=art_der_versteigerung,
        grundbuch=grundbuch,
        objekt_lage_raw=objekt_lage_raw,
        objektart_raw=objektart_raw,
        objektart_kategorie=objektart_kategorie,
        beschreibung=beschreibung,
        adresse=adresse,
        strasse=strasse,
        plz=plz,
        ort=ort,
        verkehrswert_eur=verkehrswert_eur,
        verkehrswert_raw=verkehrswert_raw,
        termin_iso=termin_iso,
        termin_raw=termin_raw,
        ort_der_versteigerung=ort_der_versteigerung,
        hinweis=hinweis,
        wertgrenzen_weggefallen=wertgrenzen_weggefallen,
        status=status,
        source_url=resolved_source_url,
        portal_updated_at=portal_updated_at,
        documents=documents,
    )
