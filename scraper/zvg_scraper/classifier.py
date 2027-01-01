"""Property category classifier for German foreclosure listings."""

from __future__ import annotations

import re

VALID_CATEGORIES = frozenset(
    {
        "einfamilienhaus",
        "eigentumswohnung",
        "mehrfamilienhaus",
        "grundstueck",
        "gewerbe",
        "sonstiges",
    }
)


def _normalize(text: str | None) -> str:
    if not text:
        return ""
    lowered = text.lower()
    replacements = {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
    }
    for src, dst in replacements.items():
        lowered = lowered.replace(src, dst)
    return re.sub(r"\s+", " ", lowered).strip()


# Strong commercial indicators that override generic residential/land terms
# (e.g. "gewerblich genutztes Grundstück, Wohn-/Geschäftshaus").
_STRONG_GEWERBE_PATTERNS = (
    r"\bgewerblich\b",
    r"\bgewerbe\w*",
    r"\bwohn-?\s*/\s*geschaeftshaus\b",
    r"\bwohn-\s*und\s*geschaeftshaus\b",
    r"\bgeschaeftshaus\b",
    r"\bgeschaeftsgebaeude\b",
    r"\bgeschaeftsraum\w*",
    r"\bgeschaeftslokal\w*",
    r"\bgeschaeftseinheit\w*",
    r"\bladenlokal\w*",
    r"\bladen\b",
    r"\bbuerohaus\b",
    r"\bbuerogebaeude\b",
    r"\bbueroeinheit\w*",
    r"\bbuero\w*",
    r"\bpraxis\w*",
    r"\bgaststaette\w*",
    r"\brestaurant\w*",
    r"\bhotel\w*",
    r"\bpension\b",
    r"\blagerhalle\w*",
    r"\bproduktionshalle\w*",
    r"\bgewerbehalle\w*",
    r"\bwerkstatt\w*",
    r"\bindustrie\w*",
    r"\bfabrik\w*",
    r"\btankstelle\w*",
    r"\bautohaus\b",
    r"\bimbiss\b",
    r"\bbetriebsgebaeude\b",
    r"\bverkaufsflaeche\w*",
    r"\bmontagehalle\w*",
)

_MFH_PATTERNS = (
    r"\bmehrfamilienhaus\w*",
    r"\bmfh\b",
    r"\bzweifamilienhaus\w*",
    r"\bdreifamilienhaus\w*",
    r"\bvierfamilienhaus\w*",
    r"\bmietwohnhaus\w*",
    r"\bwohn-?\s*anlage\b",
    r"\bwohnhaus\s+mit\s+(?:[2-9]|\d{2,}|zwei|drei|vier|fuenf|sechs|mehreren)\s+(?:wohnung|wohneinheit|we\b)",
    r"\b(?:[2-9]|\d{2,})\s*familienhaus\b",
)

_EFH_PATTERNS = (
    r"\beinfamilienhaus\w*",
    r"\befh\b",
    r"\bdoppelhaushaelfte\w*",
    r"\bdhh\b",
    r"\breihenmittelhaus\w*",
    r"\breihenendhaus\w*",
    r"\breiheneckhaus\w*",
    r"\breihenhaus\w*",
    r"\bbungalow\w*",
    r"\bsiedlungshaus\w*",
    r"\bstadthaus\w*",
    r"\blandhaus\w*",
    r"\bbauernhaus\w*",
    r"\bresthof\w*",
    r"\bvilla\b",
    r"\bwohnhaus\b",
    r"\bwohngebaeude\b",
    r"\beigenheim\b",
)

_ETW_PATTERNS = (
    r"\beigentumswohnung\w*",
    r"\betw\b",
    r"\bwohnungseigentum\w*",
    r"\bwohnungs-?\s*und\s*teileigentum\b",
    r"\bdachgeschosswohnung\w*",
    r"\berdgeschosswohnung\w*",
    r"\betagenwohnung\w*",
    r"\bmaisonette\w*",
    r"\bpenthouse\w*",
    r"\bappartement\w*",
    r"\bapartment\w*",
    r"\bwohnung\b",
    r"\bsondereigentum\b",
)

_NON_RESIDENTIAL_SONSTIGES_PATTERNS = (
    r"\bgarage\b",
    r"\bgaragen\b",
    r"\btiefgaragenstellplatz\w*",
    r"\btiefgarage\b",
    r"\bpkw-?\s*stellplatz\w*",
    r"\bstellplatz\w*",
    r"\bcarport\w*",
    r"\bkellerraum\b",
    r"\bdachboden\b",
    r"\bparkplatz\b",
)

_GRUNDSTUECK_PATTERNS = (
    r"\bbaugrundstueck\w*",
    r"\bgrundstueck\w*",
    r"\bunbebaut\w*",
    r"\backerland\b",
    r"\backer\b",
    r"\bwaldgrundstueck\w*",
    r"\bwaldflaeche\w*",
    r"\bwald\b",
    r"\bforst\w*",
    r"\bgruenland\b",
    r"\bwiesenflaeche\w*",
    r"\bwiese\b",
    r"\bweide\w*",
    r"\bgartenland\b",
    r"\bfreiflaeche\w*",
    r"\bbauplatz\b",
    r"\bbauerwartungsland\b",
    r"\blandwirtschaft\w*",
    r"\bflurstueck\w*",
    r"\bverkehrsflaeche\w*",
    r"\bhofflaeche\w*",
    r"\bgebaeude-?\s*und\s*freiflaeche\b",
)

_SECONDARY_GEWERBE_PATTERNS = (
    r"\bhalle\b",
    r"\blager\b",
    r"\bteileigentum\b",
)


def _matches_any(text: str, patterns: tuple[str, ...]) -> bool:
    return any(re.search(pattern, text) for pattern in patterns)


def _classify_text(text: str, *, allow_fallback_sonstiges: bool = True) -> str | None:
    if not text:
        return None

    # 1. Explicit strong commercial indicators
    if _matches_any(text, _STRONG_GEWERBE_PATTERNS):
        return "gewerbe"

    # 2. Multi-family residential (check before EFH so "Zweifamilienhaus" / "Mehrfamilienhaus" wins)
    if _matches_any(text, _MFH_PATTERNS):
        return "mehrfamilienhaus"

    # 3. Single-family residential
    if _matches_any(text, _EFH_PATTERNS):
        return "einfamilienhaus"

    # 4. Condominium / apartment (check before Grundstück so "Miteigentumsanteil an Grundstück, Wohnung" wins)
    if _matches_any(text, _ETW_PATTERNS):
        return "eigentumswohnung"

    # 5. Secondary commercial keywords (e.g. standalone "Halle", "Lager", "Teileigentum")
    if _matches_any(text, _SECONDARY_GEWERBE_PATTERNS):
        # Standalone garage/parking declared as Teileigentum stays sonstiges
        if _matches_any(text, _NON_RESIDENTIAL_SONSTIGES_PATTERNS):
            return "sonstiges"
        return "gewerbe"

    # 6. Explicit parking/garage/storage units without dwelling/commercial type
    if _matches_any(text, _NON_RESIDENTIAL_SONSTIGES_PATTERNS):
        return "sonstiges"

    # 7. Land plots
    if _matches_any(text, _GRUNDSTUECK_PATTERNS):
        return "grundstueck"

    return "sonstiges" if allow_fallback_sonstiges else None


def classify_listing(objektart_raw: str | None, beschreibung: str | None = None) -> str:
    """Classify a ZVG listing into one of the six canonical categories.

    Prioritizes ``objektart_raw`` and only consults ``beschreibung`` when the
    title is missing or too generic (e.g. just "Grundstück" or "Immobilie"),
    while preventing descriptions of neighboring buildings from overriding
    explicitly unbuilt plots.
    """
    raw_norm = _normalize(objektart_raw)
    desc_norm = _normalize(beschreibung)

    if raw_norm:
        # Never let description override an explicitly unbuilt plot
        if re.search(r"\bunbebaut\w*", raw_norm) and not _matches_any(
            raw_norm, _STRONG_GEWERBE_PATTERNS
        ):
            return "grundstueck"

        raw_category = _classify_text(raw_norm, allow_fallback_sonstiges=False)

        # Refine generic "grundstueck" labels using description if it specifies a building
        if raw_category == "grundstueck" and desc_norm:
            if not re.search(r"\bunbebaut\w*", desc_norm) and not re.search(
                r"\b(?:baugrundstueck|ackerland|waldgrundstueck|gruenland|bauplatz|flurstueck)\b",
                raw_norm,
            ):
                desc_category = _classify_text(desc_norm, allow_fallback_sonstiges=False)
                if desc_category and desc_category != "sonstiges":
                    return desc_category
            return "grundstueck"

        if raw_category is not None:
            return raw_category

    if desc_norm:
        desc_category = _classify_text(desc_norm, allow_fallback_sonstiges=True)
        if desc_category is not None:
            return desc_category

    return "sonstiges"
