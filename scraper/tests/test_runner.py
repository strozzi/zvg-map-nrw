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
        states=["nw"],
        request_delay=0.0,
        request_jitter=0.0,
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
            raise AssertionError("Scraper must NOT download attachments locally!")
        return httpx.Response(404)

    def nom_handler(request: httpx.Request) -> httpx.Response:
        if "Aachen" in request.url.params.get("q", ""):
            return httpx.Response(200, json=[{"lat": "50.7753", "lon": "6.0839", "display_name": "Aachen"}])
        return httpx.Response(200, json=[{"lat": "50.7374", "lon": "7.0982", "display_name": "Bonn"}])

    zvg_client = httpx.Client(transport=httpx.MockTransport(zvg_handler))
    nom_client = httpx.Client(transport=httpx.MockTransport(nom_handler))
    try:
        # 1. Full run: inserts 101 and 102 and indexes 1 external link (0 downloads!)
        stats1 = run_scrape(config, max_items=0, zvg_client=zvg_client, nominatim_client=nom_client)
        assert stats1["items_found"] == 2
        assert stats1["items_inserted"] == 2
        assert stats1["docs_indexed"] == 1
        assert stats1["geocoded_ok"] == 2
        assert config.heartbeat_path.is_file()
        assert not (tmp_path / "docs").exists()

        # 2. Limited run (max_items=1): must NOT cancel 102
        stats2 = run_scrape(config, max_items=1, zvg_client=zvg_client, nominatim_client=nom_client)
        assert stats2["items_found"] == 1
        assert stats2["items_updated"] == 1
        assert stats2["items_cancelled"] == 0
        assert stats2["docs_indexed"] == 1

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


def test_delta_scraping_skips_unchanged_past_and_respects_cap(tmp_path: Path) -> None:
    config = ScraperConfig(
        data_dir=tmp_path,
        db_path=tmp_path / "sqlite.db",
        states=["nw"],
        request_delay=0.0,
        request_jitter=0.0,
        max_new_per_run=1,
        future_only=True,
        nominatim_min_interval=1.0,
    )

    search_v1 = """
    <html><body><table>
      <tr>
        <td>Aktenzeichen</td>
        <td><a href="index.php?button=showZvg&amp;zvg_id=101&amp;land_abk=nw">One</a></td>
        <td>(letzte Aktualisierung 01.01.2027)</td>
      </tr>
      <tr><td>Termin</td><td colspan="2">Donnerstag, 14. Januar 2027, 10:00 Uhr</td></tr>
      <tr><td colspan="3"><hr></td></tr>
      <tr>
        <td>Aktenzeichen</td>
        <td><a href="index.php?button=showZvg&amp;zvg_id=102&amp;land_abk=nw">Two</a></td>
        <td>(letzte Aktualisierung 01.01.2027)</td>
      </tr>
      <tr><td>Termin</td><td colspan="2">Freitag, 15. Januar 2027, 11:00 Uhr</td></tr>
      <tr><td colspan="3"><hr></td></tr>
      <tr>
        <td>Aktenzeichen</td>
        <td><a href="index.php?button=showZvg&amp;zvg_id=103&amp;land_abk=nw">Past</a></td>
        <td>(letzte Aktualisierung 01.01.2026)</td>
      </tr>
      <tr><td>Termin</td><td colspan="2">Dienstag, 01. Dezember 2026, 09:00 Uhr</td></tr>
      <tr><td colspan="3"><hr></td></tr>
    </table></body></html>
    """
    # Run 4 updates timestamp only for 101
    search_v2_updated_101 = search_v1.replace(
        "zvg_id=101&amp;land_abk=nw\">One</a></td>\n        <td>(letzte Aktualisierung 01.01.2027)</td>",
        "zvg_id=101&amp;land_abk=nw\">One</a></td>\n        <td>(letzte Aktualisierung 02.01.2027)</td>",
    )

    detail_requests: list[str] = []
    search_queue = [search_v1, search_v1, search_v1, search_v2_updated_101]

    def zvg_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "button=Suchen" in url:
            return httpx.Response(200, text=search_queue.pop(0))
        if "showZvg" in url:
            detail_requests.append(url)
            if "zvg_id=101" in url:
                return httpx.Response(200, text=DETAIL_101)
            if "zvg_id=102" in url:
                return httpx.Response(200, text=DETAIL_102)
        if "showAnhang" in url:
            return httpx.Response(200, content=b"%PDF-1.4 mock", headers={"Content-Type": "application/pdf"})
        return httpx.Response(404)

    def nom_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[{"lat": "50.7753", "lon": "6.0839", "display_name": "NRW"}])

    zvg_client = httpx.Client(transport=httpx.MockTransport(zvg_handler))
    nom_client = httpx.Client(transport=httpx.MockTransport(nom_handler))
    try:
        # Run 1: past item 103 skipped; cap=1 fetches only 101, defers 102
        s1 = run_scrape(config, zvg_client=zvg_client, nominatim_client=nom_client)
        assert s1["items_past_skipped"] == 1
        assert s1["items_inserted"] == 1
        assert s1["items_deferred"] == 1
        assert len(detail_requests) == 1
        assert "zvg_id=101" in detail_requests[0]
        import json

        st1 = json.loads(config.sync_status_path.read_text(encoding="utf-8"))
        assert st1["state"] == "idle"
        assert st1["remaining_pending"] == 1
        assert st1["all_synced"] is False

        # Run 2: 101 unchanged (0 GETs!), cap fetches deferred 102
        detail_requests.clear()
        s2 = run_scrape(config, zvg_client=zvg_client, nominatim_client=nom_client)
        assert s2["items_skipped_unchanged"] == 1
        assert s2["items_inserted"] == 1
        assert s2["items_deferred"] == 0
        assert len(detail_requests) == 1
        assert "zvg_id=102" in detail_requests[0]
        st2 = json.loads(config.sync_status_path.read_text(encoding="utf-8"))
        assert st2["state"] == "idle"
        assert st2["remaining_pending"] == 0
        assert st2["all_synced"] is True

        # Run 3: BOTH unchanged -> ZERO detail GETs!
        detail_requests.clear()
        s3 = run_scrape(config, zvg_client=zvg_client, nominatim_client=nom_client)
        assert s3["items_skipped_unchanged"] == 2
        assert s3["items_inserted"] == 0
        assert s3["items_updated"] == 0
        assert detail_requests == []

        # Run 4: only 101 changed timestamp -> ONLY 101 fetched!
        detail_requests.clear()
        s4 = run_scrape(config, zvg_client=zvg_client, nominatim_client=nom_client)
        assert s4["items_skipped_unchanged"] == 1
        assert s4["items_updated"] == 1
        assert len(detail_requests) == 1
        assert "zvg_id=101" in detail_requests[0]
    finally:
        zvg_client.close()
        nom_client.close()


def test_backoff_and_circuit_breaker_on_http_429(tmp_path: Path) -> None:
    config = ScraperConfig(
        data_dir=tmp_path,
        db_path=tmp_path / "sqlite.db",
        states=["nw"],
        request_delay=0.0,
        request_jitter=0.0,
        max_new_per_run=50,
        max_consecutive_errors=2,
        nominatim_min_interval=1.0,
    )
    three_items_search = """
    <html><body><table>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=1&amp;land_abk=nw">1</a></td></tr>
      <tr><td colspan="3"><hr></td></tr>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=2&amp;land_abk=nw">2</a></td></tr>
      <tr><td colspan="3"><hr></td></tr>
      <tr><td><a href="index.php?button=showZvg&amp;zvg_id=3&amp;land_abk=nw">3</a></td></tr>
    </table></body></html>
    """
    sleeps: list[float] = []
    seen_ids: list[str] = []

    def zvg_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "button=Suchen" in url:
            return httpx.Response(200, text=three_items_search)
        seen_ids.append(url)
        return httpx.Response(429, headers={"Retry-After": "1"})

    zvg_client = httpx.Client(transport=httpx.MockTransport(zvg_handler))
    nom_client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json=[])))
    try:
        stats = run_scrape(
            config,
            zvg_client=zvg_client,
            nominatim_client=nom_client,
            backoff_sleep_fn=sleeps.append,
        )
        assert stats["status"] == "completed"
        assert stats["items_inserted"] == 0
        # Circuit breaker trips after 2 items (never touches zvg_id=3!)
        assert all("zvg_id=3" not in u for u in seen_ids)
        assert sleeps  # backoff triggered on 429
    finally:
        zvg_client.close()
        nom_client.close()

