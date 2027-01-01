"""Unit tests for the ZVG property category classifier."""

from __future__ import annotations

import pytest

from zvg_scraper.classifier import VALID_CATEGORIES, classify_listing


@pytest.mark.parametrize(
    ("objektart_raw", "beschreibung", "expected"),
    [
        ("Einfamilienhaus mit Garage", "Freistehendes Haus, Baujahr 1978", "einfamilienhaus"),
        ("Doppelhaushälfte", "Unterkellerte DHH mit Garten", "einfamilienhaus"),
        ("Reihenmittelhaus", "3 Etagen, Wohnfläche ca. 120 m²", "einfamilienhaus"),
        ("Bungalow in ruhiger Lage", None, "einfamilienhaus"),
        ("Eigentumswohnung Nr. 4 im 2. OG", "3-Zimmer-Wohnung mit Balkon", "eigentumswohnung"),
        (
            "Miteigentumsanteil an einem Grundstück, verbunden mit dem Sondereigentum an der Wohnung Nr. 3",
            None,
            "eigentumswohnung",
        ),
        ("Dachgeschosswohnung", "Vermietete ETW", "eigentumswohnung"),
        ("Mehrfamilienhaus", "6 Wohneinheiten, voll vermietet", "mehrfamilienhaus"),
        ("Zweifamilienhaus", "2 abgeschlossene Wohnungen", "mehrfamilienhaus"),
        ("Wohnhaus mit 4 Wohnungen", None, "mehrfamilienhaus"),
        ("Unbebautes Grundstück", "Erschlossene Baulücke", "grundstueck"),
        ("Baugrundstück", "In der Nachbarschaft steht ein Einfamilienhaus.", "grundstueck"),
        ("Ackerland", "Landwirtschaftlich genutzte Fläche", "grundstueck"),
        ("Waldgrundstück", None, "grundstueck"),
        (
            "gewerblich genutztes Grundstück, Wohn-/Geschäftshaus",
            "Ladengeschäft im EG und 2 Wohnungen im OG",
            "gewerbe",
        ),
        ("Bürogebäude mit Tiefgarage", None, "gewerbe"),
        ("Lagerhalle mit Werkstatt", None, "gewerbe"),
        ("Gaststätte mit Saal", None, "gewerbe"),
        ("Tiefgaragenstellplatz Nr. 12", "Teileigentum", "sonstiges"),
        ("Garage", None, "sonstiges"),
        ("Bebautes Grundstück", "Laut Gutachten bebaut mit einem Einfamilienhaus", "einfamilienhaus"),
        (
            "Unbekannte Bezeichnung",
            "Es handelt sich um ein 3-stöckiges Mehrfamilienhaus.",
            "mehrfamilienhaus",
        ),
        (None, None, "sonstiges"),
        ("Erbbaurecht an einer unbebauten Fläche", None, "grundstueck"),
        ("Sonstiges Recht", "Wegerecht", "sonstiges"),
    ],
)
def test_classify_listing(
    objektart_raw: str | None,
    beschreibung: str | None,
    expected: str,
) -> None:
    result = classify_listing(objektart_raw, beschreibung)
    assert result == expected
    assert result in VALID_CATEGORIES
