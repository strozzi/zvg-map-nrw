"""Integration tests for scrape runner orchestration."""

from __future__ import annotations

from pathlib import Path

import httpx

from zvg_scraper.config import ScraperConfig
from zvg_scraper.db import connect_db
from zvg_scraper.runner import run_scrape

SEARCH_HTML = """
<html><body>
  <a href="index.php?button=showZvg&amp;zvg_id=101&amp;land_abk=nw">One</a>
  <a href="index.php?button=showZvg&amp;zvg_id=102&amp;land_abk=nw">Two</a>
</body></html>
"""

DETAIL_101 = """
<html><body>
  <div id="micronavi">Amtsgericht: Aachen in Nordrhein-Westfalen</div>
  <table id="anzeige">
    <tr><td>0001 K 0001/2026</td><td>letzte Aktualisierung: 01.01.2027</td></tr>
    <tr><td>Objekt/Lage</td><td><strong>Einfamilienhaus</strong>: Domhof 1, 52062 Aachen</td></tr>
    <tr><td>Verkehrswert in €</td><td>350.000,00 €</td></tr>
    <tr><td>Termin</td><td>Donnerstag, 14. Januar 2027, 10:00 Uhr</td></tr>
    <tr><td>Bekanntmachung</td><td><a href="index.php?button=showAnhang&amp;land_abk=nw&amp;file_id=9001&amp;zvg_id=101  ">Bek.pdf</a></td></tr>
  </table>
</body></html>
"""

DETAIL_102 = """
<html><body>
  <div id="micronavi">Amtsgericht: Bonn in Nordrhein-Westfalen</div>
  <table id="anzeige">
    <tr><td>0002 K 0002/2026</td><td>letzte Aktualisierung: 01.01.2027</td></tr>
    <tr><td>Objekt/Lage</td><td><strong>Eigentumswohnung</strong>: Poppelsdorfer Allee 2, 53115 Bonn</td></tr>
    <tr><td>Verkehrswert in €</td><td>210.000,00 €</td></tr>
    <tr><td>Termin</td><td>Freitag, 15. Januar 2027, 11:00 Uhr</td></tr>
  </table>
</body></html>
"""


def test_run_scrape_cancellation_only_on_full_run(tmp_path: Path) -> None:
    config = ScraperConfig(
        data_dir=tmp_path,
        db_path=tmp_path / "sqlite.db",
        docs_dir=tmp_path / "docs",
        states=["nw"],
        request_delay=0.0,
        nominatim_min_interval=1.0,
    )

    search_pages = [
        SEARCH_HTML,
        SEARCH_HTML,
        '<html><body><a href="index.php?button=showZvg&amp;zvg_id=101&amp;land_abk=nw">One</a></body></html>',
    ]

    def zvg_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "button=Suchen" in url:
            return httpx.Response(200, text=search_pages.pop(0))
        if "zvg_id=101" in url and "showZvg" in url:
            assert request.headers.get("referer"), "Missing Referer on showZvg"
            return httpx.Response(200, text=DETAIL_101)
        if "zvg_id=102" in url and "showZvg" in url:
            assert request.headers.get("referer"), "Missing Referer on showZvg"
            return httpx.Response(200, text=DETAIL_102)
        if "showAnhang" in url:
            assert request.headers.get("referer"), "Missing Referer on showAnhang"
            return httpx.Response(
                200, content=b"%PDF-1.4 mock", headers={"Content-Type": "application/pdf"}
            )
        return httpx.Response(404)

    def nom_handler(request: httpx.Request) -> httpx.Response:
        if "Aachen" in request.url.params.get("q", ""):
            return httpx.Response(200, json=[{"lat": "50.7753", "lon": "6.0839", "display_name": "Aachen"}])
        return httpx.Response(200, json=[{"lat": "50.7374", "lon": "7.0982", "display_name": "Bonn"}])

    zvg_client = httpx.Client(transport=httpx.MockTransport(zvg_handler))
    nom_client = httpx.Client(transport=httpx.MockTransport(nom_handler))
    try:
        # 1. Full run: inserts 101 and 102
        stats1 = run_scrape(config, max_items=0, zvg_client=zvg_client, nominatim_client=nom_client)
        assert stats1["items_found"] == 2
        assert stats1["items_inserted"] == 2
        assert stats1["docs_downloaded"] == 1
        assert stats1["geocoded_ok"] == 2
        assert config.heartbeat_path.is_file()

        # 2. Limited run (max_items=1): must NOT cancel 102
        stats2 = run_scrape(config, max_items=1, zvg_client=zvg_client, nominatim_client=nom_client)
        assert stats2["items_found"] == 1
        assert stats2["items_updated"] == 1
        assert stats2["items_cancelled"] == 0
        assert stats2["docs_downloaded"] == 0  # idempotent!

        # 3. Full run where only 101 is returned: MUST cancel 102
        stats3 = run_scrape(config, max_items=0, zvg_client=zvg_client, nominatim_client=nom_client)
        assert stats3["items_found"] == 1
        assert stats3["items_cancelled"] == 1

        conn = connect_db(config.db_path)
        try:
            statuses = {
                row["id"]: row["status"]
                for row in conn.execute("SELECT id, status FROM listings").fetchall()
            }
            assert statuses == {"nw:101": "active", "nw:102": "cancelled"}
        finally:
            conn.close()
    finally:
        zvg_client.close()
        nom_client.close()
