"""Unit tests for zvg-portal.de HTML parser."""

from __future__ import annotations

from zvg_scraper.parser import (
    classify_doc_type,
    decode_html,
    detect_cancelled,
    detect_wertgrenzen_weggefallen,
    parse_address_fallback,
    parse_detail_page,
    parse_geoserver_link,
    parse_german_currency,
    parse_german_datetime,
    parse_pagination_links,
    parse_search_results,
)

SEARCH_HTML = """
<html>
  <head><meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1"></head>
  <body>
    <table>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=169365&amp;land_abk=nw">Details</a></td></tr>
      <tr><td><a href=" index.php?button=showZvg&amp;zvg_id=169365&amp;land_abk=nw ">Duplicate</a></td></tr>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=170001&amp;land_abk=nw">Zweiter Eintrag</a></td></tr>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=170002">Ohne Land</a></td></tr>
      <tr><td><a href="index.php?button=Suchen&amp;seite=2">Nächste Seite</a></td></tr>
    </table>
  </body>
</html>
"""

DETAIL_HTML_ACTIVE = """
<html>
  <head><meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1"></head>
  <body>
    <div id="micronavi">Amtsgericht: Viersen in Nordrhein-Westfalen</div>
    <table id="anzeige">
      <tr>
        <td>0022 K 0018/2024</td>
        <td>letzte Aktualisierung: 01.01.2027 12:30</td>
      </tr>
      <tr>
        <td>Art der Versteigerung</td>
        <td>Zwangsversteigerung zum Zwecke der Aufhebung der Gemeinschaft</td>
      </tr>
      <tr>
        <td>Grundbuch</td>
        <td>Viersen, Blatt 12345<br/>Flur 10, Flurstück 234</td>
      </tr>
      <tr>
        <td>Objekt/Lage</td>
        <td>
          <strong>gewerblich genutztes Grundstück, Wohn-/Geschäftshaus</strong>:
          Rahserfeld 11c, 41747 Viersen, Rahser
          <a href="https://map.nrw/client/?ref_src=zvg&amp;strasse=Rahserfeld&amp;hnr=11c&amp;plz=41747&amp;ort=Viersen">Karte (GeoServer)</a>
        </td>
      </tr>
      <tr>
        <td>Beschreibung</td>
        <td>
          Laut Wertgutachten bebaut mit einem Wohn- und Geschäftshaus.<br>
          Baujahr ca. 1955, Nutzfläche 320 m².<br><br>
          Heizung: Gaszentralheizung in Köln-ähnlicher Ausführung (Prüfung läuft).
        </td>
      </tr>
      <tr>
        <td>Verkehrswert in €</td>
        <td>439.000,00 €</td>
      </tr>
      <tr>
        <td>Termin</td>
        <td>Mittwoch, 06. Januar 2027, 09:00 Uhr</td>
      </tr>
      <tr>
        <td>Ort der Versteigerung</td>
        <td>Amtsgericht Viersen, Dülkener Str. 5, Saal 102</td>
      </tr>
      <tr>
        <td>Hinweis</td>
        <td>Die 5/10 und 7/10 Wertgrenzen sind in diesem Termin weggefallen.</td>
      </tr>
      <tr>
        <td>Bekanntmachung</td>
        <td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=381617&amp;zvg_id=169365   ">Amtliche_Bekanntmachung.pdf</a></td>
      </tr>
      <tr>
        <td>Gutachten</td>
        <td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=381618&amp;zvg_id=169365 ">Verkehrswertgutachten.pdf</a></td>
      </tr>
      <tr>
        <td></td>
        <td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=381619&amp;zvg_id=169365">Kurzgutachten_Teil2.pdf</a></td>
      </tr>
      <tr>
        <td>Objektfotos</td>
        <td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=381620&amp;zvg_id=169365">Vorderansicht.jpg</a></td>
      </tr>
      <tr>
        <td>Exposé</td>
        <td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=381621&amp;zvg_id=169365">Kurzexpose.pdf</a></td>
      </tr>
    </table>
  </body>
</html>
"""

DETAIL_HTML_CANCELLED = """
<html>
  <body>
    <div id="micronavi">Amtsgericht: Köln in Nordrhein-Westfalen</div>
    <table id="anzeige">
      <tr>
        <td>Aktenzeichen</td>
        <td>0912 K 0042/2025<br/>letzte Aktualisierung: 02.01.2027</td>
      </tr>
      <tr>
        <td>Objekt/Lage</td>
        <td><b>Eigentumswohnung</b>: Musterstraße 7a, 50667 Köln</td>
      </tr>
      <tr>
        <td>Verkehrswert in EUR</td>
        <td>285.500,- EUR</td>
      </tr>
      <tr>
        <td>Termin</td>
        <td>Freitag, 12. März 2027, 10:30 Uhr (aufgehoben)</td>
      </tr>
      <tr>
        <td>Hinweis</td>
        <td>Der Termin wurde gemäß Beschluss aufgehoben.</td>
      </tr>
    </table>
  </body>
</html>
"""


def test_decode_html_utf8_and_cp1252_fallback() -> None:
    utf8_bytes = "Köln, Düsseldorf, Maßstraße — €".encode("utf-8")
    assert decode_html(utf8_bytes) == "Köln, Düsseldorf, Maßstraße — €"

    cp1252_bytes = "Köln, Düsseldorf, €".encode("cp1252")
    assert decode_html(cp1252_bytes) == "Köln, Düsseldorf, €"

    # Real zvg-portal.de quirk: raw ISO-8859-1 byte in <meta> header + UTF-8 body
    mixed_bytes = b'<meta content="L\xe4nder"><body>D\xc3\xbcsseldorf, K\xc3\xb6lner Stra\xc3\x9fe</body>'
    decoded_mixed = decode_html(mixed_bytes)
    assert "Düsseldorf" in decoded_mixed
    assert "Kölner Straße" in decoded_mixed
    assert "DÃ¼sseldorf" not in decoded_mixed


def test_parse_search_results_deduplicates_and_pagination() -> None:
    results = parse_search_results(SEARCH_HTML, default_land_abk="nw")
    assert [(r.land_abk, r.zvg_id) for r in results] == [
        ("nw", "169365"),
        ("nw", "170001"),
        ("nw", "170002"),
    ]
    assert results[0].source_url.endswith("button=showZvg&zvg_id=169365&land_abk=nw")

    pages = parse_pagination_links(SEARCH_HTML)
    assert len(pages) == 1
    assert "seite=2" in pages[0]


def test_parse_search_results_extracts_delta_metadata_and_future_filter() -> None:
    from datetime import date
    from zvg_scraper.parser import is_future_termin, normalize_portal_updated_at

    html = """
    <html><body><table>
      <tr>
        <td>Aktenzeichen</td>
        <td><a href="index.php?button=showZvg&amp;zvg_id=2001&amp;land_abk=nw">0001 K 0001/2026</a></td>
        <td>(letzte Aktualisierung 17-11-2026 13:59)</td>
      </tr>
      <tr><td>Amtsgericht</td><td colspan="2">Viersen in Nordrhein-Westfalen</td></tr>
      <tr><td>Termin</td><td colspan="2">Mittwoch, 06. Januar 2027, 09:00 Uhr</td></tr>
      <tr><td colspan="3"><hr></td></tr>
      <tr>
        <td>Aktenzeichen</td>
        <td><a href="index.php?button=showZvg&amp;zvg_id=2002&amp;land_abk=nw">0002 K 0002/2026</a></td>
        <td>(letzte Aktualisierung 02-12-2026 08:15)</td>
      </tr>
      <tr><td>Termin</td><td colspan="2">Dienstag, 01. Dezember 2026, 10:00 Uhr (Termin aufgehoben)</td></tr>
      <tr><td colspan="3"><hr></td></tr>
    </table></body></html>
    """
    results = parse_search_results(html, default_land_abk="nw")
    assert len(results) == 2
    assert results[0].portal_updated_at == "17-11-2026 13:59"
    assert results[0].termin_iso == "2027-01-06T09:00:00"
    assert results[0].is_cancelled is False
    assert results[1].portal_updated_at == "02-12-2026 08:15"
    assert results[1].termin_iso == "2026-12-01T10:00:00"
    assert results[1].is_cancelled is True

    assert normalize_portal_updated_at("17-11-2026 13:59)") == "17-11-2026 13:59"
    assert normalize_portal_updated_at(" : 17-11-2026 13:59 ") == "17-11-2026 13:59"
    assert is_future_termin("2027-01-06T09:00:00", today=date(2027, 1, 1)) is True
    assert is_future_termin("2027-01-01T08:00:00", today=date(2027, 1, 1)) is True
    assert is_future_termin("2026-12-31T23:59:00", today=date(2027, 1, 1)) is False
    assert is_future_termin(None, today=date(2027, 1, 1)) is True


def test_parse_detail_page_active_with_geoserver_and_whitespace_links() -> None:
    listing = parse_detail_page(DETAIL_HTML_ACTIVE.encode("utf-8"), zvg_id="169365", land_abk="nw")
    assert listing is not None
    assert listing.id == "nw:169365"
    assert listing.amtsgericht == "Viersen"
    assert listing.aktenzeichen == "0022 K 0018/2024"
    assert listing.portal_updated_at == "01.01.2027 12:30"
    assert listing.art_der_versteigerung == "Zwangsversteigerung zum Zwecke der Aufhebung der Gemeinschaft"
    assert listing.grundbuch == "Viersen, Blatt 12345\nFlur 10, Flurstück 234"
    assert listing.objektart_raw == "gewerblich genutztes Grundstück, Wohn-/Geschäftshaus"
    assert listing.objektart_kategorie == "gewerbe"
    assert listing.adresse == "Rahserfeld 11c, 41747 Viersen, Rahser"
    assert listing.strasse == "Rahserfeld 11c"
    assert listing.plz == "41747"
    assert listing.ort == "Viersen"
    assert listing.verkehrswert_eur == 439000.0
    assert listing.verkehrswert_raw == "439.000,00 €"
    assert listing.termin_iso == "2027-01-06T09:00:00"
    assert listing.termin_raw == "Mittwoch, 06. Januar 2027, 09:00 Uhr"
    assert listing.ort_der_versteigerung == "Amtsgericht Viersen, Dülkener Str. 5, Saal 102"
    assert listing.wertgrenzen_weggefallen == 1
    assert listing.status == "active"
    assert "Laut Wertgutachten bebaut" in (listing.beschreibung or "")
    assert "\nBaujahr ca. 1955" in (listing.beschreibung or "")
    assert "Köln-ähnlicher Ausführung" in (listing.beschreibung or "")
    assert "GeoServer" not in (listing.adresse or "")

    assert len(listing.documents) == 5
    by_file_id = {doc.file_id: doc for doc in listing.documents}
    assert by_file_id["381617"].doc_type == "bekanntmachung"
    assert by_file_id["381617"].original_filename == "Amtliche_Bekanntmachung.pdf"
    assert not by_file_id["381617"].external_url.endswith(" ")
    assert by_file_id["381618"].doc_type == "gutachten"
    # Continuation row with empty left label inherits "Gutachten"
    assert by_file_id["381619"].doc_type == "gutachten"
    assert by_file_id["381620"].doc_type == "foto"
    assert by_file_id["381621"].doc_type == "expose"


def test_parse_detail_page_cancelled_umlauts_and_fallback_address() -> None:
    listing = parse_detail_page(DETAIL_HTML_CANCELLED.encode("utf-8"), zvg_id="199999", land_abk="nw")
    assert listing is not None
    assert listing.amtsgericht == "Köln"
    assert listing.aktenzeichen == "0912 K 0042/2025"
    assert listing.objektart_kategorie == "eigentumswohnung"
    assert listing.strasse == "Musterstraße 7a"
    assert listing.plz == "50667"
    assert listing.ort == "Köln"
    assert listing.verkehrswert_eur == 285500.0
    assert listing.termin_iso == "2027-03-12T10:30:00"
    assert listing.wertgrenzen_weggefallen == 0
    assert listing.status == "cancelled"


def test_parse_detail_page_returns_none_without_anzeige_table() -> None:
    assert parse_detail_page("<html><body>Keine Daten</body></html>", "1", "nw") is None


def test_helper_parsers() -> None:
    assert parse_german_currency("439.000,00 €") == 439000.0
    assert parse_german_currency("1.234.567,89 EUR") == 1234567.89
    assert parse_german_currency("85.000,- €") == 85000.0
    assert parse_german_currency("unbekannt") is None

    assert parse_german_datetime("Mittwoch, 06. Januar 2027, 09:00 Uhr") == "2027-01-06T09:00:00"
    assert parse_german_datetime("12. März 2027 um 14:15") == "2027-03-12T14:15:00"
    assert parse_german_datetime("06.01.2027, 09:30 Uhr") == "2027-01-06T09:30:00"
    assert parse_german_datetime("kein Datum") is None

    geo = parse_geoserver_link(
        "https://map.nrw/client/?ref_src=zvg&strasse=Rahserfeld&hnr=11c&plz=41747&ort=Viersen"
    )
    assert geo == {"strasse": "Rahserfeld 11c", "plz": "41747", "ort": "Viersen"}

    assert parse_address_fallback("Hauptstr. 12 a, D-40210 Düsseldorf") == (
        "Hauptstr. 12 a",
        "40210",
        "Düsseldorf",
    )

    assert detect_wertgrenzen_weggefallen("5/10 und 7/10 weggefallen") == 1
    assert detect_wertgrenzen_weggefallen("Wertgrenzen sind weggefallen.") == 1
    assert detect_wertgrenzen_weggefallen("5/10-Grenze gilt weiterhin.") == 0

    assert detect_cancelled("Termin aufgehoben", None) is True
    assert detect_cancelled("06.01.2027", "Termin wurde AUFGEHOBEN") is True
    assert detect_cancelled("06.01.2027", "Bitte pünktlich erscheinen") is False

    assert classify_doc_type("Amtliche Bekanntmachung", "doc.pdf") == "bekanntmachung"
    assert classify_doc_type("", "objektbild.JPG") == "foto"
    assert classify_doc_type("Sonstiger Anhang", "plan.pdf") == "sonstiges"
