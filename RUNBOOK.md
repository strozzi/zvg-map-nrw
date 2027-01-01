# RUNBOOK.md — Betrieb, Wartung & Erweiterung

Betriebshandbuch für ein **Embedded Device** mit **Dockge** sowie Anleitung zur Fehlerbehebung und zur Aktivierung weiterer Bundesländer.

---

## 1. Erst-Deployment in Dockge (Embedded Device)

### Voraussetzungen
- Docker + Docker Compose v2 auf dem Embedded Device
- Dockge eingerichtet (Standard-Stacks-Pfad z. B. `/opt/stacks`)
- Ca. 500 MB–2 GB freier Speicherplatz für Dokumente und Tile-Cache (60 NRW-Objekte ≈ 143 MB)

### Schritte
1. **Repository klonen:**
   ```bash
   git clone https://github.com/strozzi/zvg-map-nrw.git /opt/stacks/zvg-map-nrw
   cd /opt/stacks/zvg-map-nrw
   ```
2. **Konfiguration anlegen:**
   ```bash
   cp .env.example .env
   ```
   Wichtige Werte in `.env` prüfen/anpassen:
   - `WEBAPP_PORT=8095` *(Host-Port — Standard `8095`, um Konflikte mit `8080` zu vermeiden)*
   - `DATA_DIR=./data` (oder absoluter Pfad z. B. `/srv/zvg-data`)
   - `SCRAPER_STATES=nw`
   - `SCRAPER_INTERVAL_HOURS=24` *(1× täglich)*
   - `SCRAPER_RUN_ON_STARTUP=true` *(bei erstem Start sofort die ersten 50 laden)*
   - `SCRAPER_MAX_ITEMS=0` *(gesamte Suchliste per Vorab-Diff prüfen)*
   - `SCRAPER_MAX_NEW_PER_RUN=50` *(max. 50 neue/geänderte Detailseiten pro Tag — baut die ~889 NRW-Termine sanft über ~18 Tage auf; `0` = unbegrenzt)*
   - `SCRAPER_FUTURE_ONLY=true` *(nur zukünftige Termine ab heute)*
   - `SCRAPER_REQUEST_DELAY=1.2` + `SCRAPER_REQUEST_JITTER=0.4` *(sanftes Rate-Limit)*
   - `SCRAPER_MAX_CONSECUTIVE_ERRORS=5` *(Circuit-Breaker bei Portal-Problemen)*
   - `NOMINATIM_USER_AGENT` und `OSM_TILE_USER_AGENT` mit eigener Kontaktadresse/Projekt-URL versehen.
   - **Freien Port auf dem Embedded Device vorher prüfen:**
     ```bash
     ss -tulpn | grep LISTEN
     docker ps --format "table {{.Names}}\t{{.Ports}}"
     ```
     Falls `8095` ebenfalls belegt ist, einfach `WEBAPP_PORT=<freier-port>` in `.env` setzen (Container-intern bleibt Port `8080`).
3. **Datenverzeichnis für Non-Root-Container (UID 1000) vorbereiten:**
   ```bash
   mkdir -p data/tiles
   sudo chown -R 1000:1000 data
   ```
   *(Hinweis: Dokumente/Fotos werden seit ADR-012 nicht mehr lokal gespeichert; beim Update von einer älteren Version migriert `zvg-scraper` die `sqlite.db` automatisch und alte Dateien können optional mit `docker compose run --rm zvg-scraper rm -rf /data/docs` entfernt werden.)*
4. **In Dockge starten:**
   - Dockge UI öffnen → Stack `zvg-map-nrw` auswählen (ggf. *Scan Stacks Folder*).
   - **Start** / **Deploy** klicken (baut beide Images lokal und startet `zvg-webapp` + `zvg-scraper`).
   - Webapp erreichbar unter: `http://<host-ip>:8095` (bzw. deinem gewählten `WEBAPP_PORT`).
   - *Tipp:* Beim ersten Voll-Lauf für ganz NRW kann das Scraping wegen des Nominatim-Limits (≥ 1,05 s/Adresse) und der PDF-Downloads mehrere Minuten dauern. `zvg-webapp` ist sofort erreichbar und zeigt Daten fortlaufend an (SQLite WAL).

---

## 2. Updates & Wartung

### Routine-Update auf neuen `main`-Stand
```bash
cd /opt/stacks/zvg-map-nrw
git pull --ff-only
docker compose up -d --build
```
*(In Dockge alternativ nach `git pull` auf **Update** / **Rebuild** klicken.)*

### Nach dem Update prüfen
```bash
docker compose ps
curl -sf http://127.0.0.1:8095/api/health && echo ""
docker exec -i zvg-webapp python - /app/static < scripts/dsgvo_audit.py
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"
```
Erwartung: Beide Container `healthy`, Gesamt-RAM deutlich unter 200 MiB (Idle ca. 80 MiB), DSGVO-Audit `PASS`.

### Manuellen Scrape-Lauf auslösen
```bash
# Vollständiger Lauf für konfigurierte Länder
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once

# Begrenzter Testlauf (keine Stornierung ungesehener Objekte!)
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw --max-items 20 --log-level DEBUG
```

### Backup & Restore
Alle Laufzeitdaten liegen im einzigen Volume `DATA_DIR` (`./data`).
```bash
# Konsistentes SQLite-Backup (im laufenden Betrieb sicher)
docker exec zvg-webapp python -c "
import sqlite3
src = sqlite3.connect('file:/data/sqlite.db?mode=ro', uri=True)
dst = sqlite3.connect('/tmp/sqlite-backup.db')
src.backup(dst); dst.close(); src.close()
"
# Oder komplettes Backup (am besten mit gestopptem zvg-scraper)
docker compose stop zvg-scraper
tar -czf ~/zvg-backup-$(date +%F).tar.gz data/
docker compose start zvg-scraper
```

### Tile-Cache leeren
Kartenkacheln werden bei Bedarf automatisch neu geladen:
```bash
rm -rf data/tiles/*
```

---

## 3. Troubleshooting

| Symptom | Ursache | Lösung |
| :--- | :--- | :--- |
| **`No table#anzeige found`** für jede Anzeige | `zvg-portal.de` liefert ohne `Referer` 5-Byte-Body `error` **oder** HTML-Struktur wurde geändert | 1) Prüfen, ob `runner.py` `detail_headers = {"Referer": ...}` sendet. 2) Test-Request mit `curl -H "Referer: https://www.zvg-portal.de/index.php?button=Suchen" "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=<id>&land_abk=nw"`. 3) Bei HTML-Änderung Selektoren in `scraper/zvg_scraper/parser.py` anpassen + Test-Fixture in `scraper/tests/test_parser.py` ergänzen. |
| **Dokument liefert `HTTP 502` beim Öffnen** | `zvg-portal.de` ist kurzzeitig nicht erreichbar oder hat `error` auf `showAnhang` geliefert | `GET /api/documents/{doc_id}` streamt Dokumente zustandslos mit `Referer: <listing.source_url>` (ohne Disk-Speicherung). Prüfen mit `curl -I http://127.0.0.1:8095/api/documents/<id>` oder über den Footer-Link `Portal-Suche auf zvg-portal.de` + kopiertes `Aktenzeichen` im Portal öffnen. |
| **Umlaute als `Ã¼`, `Ã¶`, `ÃŸ` (Mojibake)** | Gemischtes Encoding (ISO-8859-1 im `<meta>`, UTF-8 im Body) | `decode_html()` in `scraper/zvg_scraper/parser.py` prüfen (`_MOJIBAKE_MARKERS`). Nach Fix einen erneuten Lauf starten — korrigierte Adressen werden automatisch neu geokodiert. |
| **Nominatim liefert `HTTP 429` / Timeouts / viele `failed`** | Rate-Limit verletzt, generischer `User-Agent` oder IP temporär gedrosselt | 1) Eindeutigen `NOMINATIM_USER_AGENT` mit Kontakt/URL in `.env` setzen. 2) `NOMINATIM_MIN_INTERVAL=1.5` erhöhen. 3) Optional eigene Nominatim-Instanz via `NOMINATIM_URL` anbinden. 4) Prüfen, ob `geocode_cache` zu viele `error`-Einträge hat (`error` wird bewusst nicht dauerhaft als `ok`/`not_found` gecacht). |
| **`zvg-webapp` meldet `db_ready: false`** | Noch kein erfolgreicher Scrape-Lauf erfolgt oder falscher `DATA_DIR`-Mount | `docker compose logs zvg-scraper` prüfen und einmalig `docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --max-items 10` ausführen. |
| **`PermissionError` auf `/data`** | Host-Verzeichnis gehört `root` statt UID `1000` | `sudo chown -R 1000:1000 data` und Container neu starten. |
| **Kartenkacheln bleiben grau / `HTTP 502`** | Upstream `tile.openstreetmap.org` blockiert `User-Agent` oder ist offline | `OSM_TILE_USER_AGENT` in `.env` eindeutiger setzen (inkl. Projekt-URL/Kontakt). Bereits gecachte Kacheln werden dank `STALE`-Fallback weiter ausgeliefert. Prüfen mit `curl -i http://127.0.0.1:8095/api/tiles/8/133/85.png` (Header `x-tile-cache`). |
| **`Bind for 0.0.0.0:PORT failed: port is already allocated`** | Der konfigurierte `WEBAPP_PORT` ist auf dem Host bereits belegt | Freie Ports mit `ss -tulpn \| grep LISTEN` und `docker ps --format "table {{.Names}}\t{{.Ports}}"` prüfen, danach in `.env` einen freien Port setzen (`WEBAPP_PORT=<freier-port>`) und `docker compose up -d zvg-webapp` ausführen. |
| **`zvg-scraper` Container ist `unhealthy`** | `.scraper_heartbeat` älter als `(SCRAPER_INTERVAL_HOURS + 2)` Stunden | Logs prüfen (`docker compose logs --tail 100 zvg-scraper`), ggf. Container neu starten (`docker compose restart zvg-scraper`). |

### Nützliche Diagnose-Abfragen auf `sqlite.db`
```bash
python3 -c "
import sqlite3
c = sqlite3.connect('file:data/sqlite.db?mode=ro', uri=True)
print('Listings:', c.execute('SELECT land_abk, status, COUNT(*) FROM listings GROUP BY land_abk, status').fetchall())
print('Geocode:', c.execute('SELECT geocode_status, COUNT(*) FROM listings GROUP BY geocode_status').fetchall())
print('Last 5 runs:', c.execute('SELECT id, states, items_found, items_inserted, items_updated, items_cancelled, docs_indexed, geocoded_ok, status FROM scrape_runs ORDER BY id DESC LIMIT 5').fetchall())
"
```

---

## 4. Weitere Bundesländer neben NRW aktivieren

Die Architektur ist vollständig bundeslandneutral (`listings.id = "<land_abk>:<zvg_id>"`). Es ist **keine** Schema- oder Backend-Änderung erforderlich.

### Offizielle `zvg-portal.de`-Länderkürzel (`land_abk`)
| Kürzel | Bundesland | Kürzel | Bundesland |
| :---: | :--- | :---: | :--- |
| `bw` | Baden-Württemberg | `ni` | Niedersachsen |
| `by` | Bayern | `nw` | Nordrhein-Westfalen *(Standard)* |
| `be` | Berlin | `rp` | Rheinland-Pfalz |
| `br` | Brandenburg | `sl` | Saarland |
| `hb` | Bremen | `sn` | Sachsen |
| `hh` | Hamburg | `st` | Sachsen-Anhalt |
| `he` | Hessen | `sh` | Schleswig-Holstein |
| `mv` | Mecklenburg-Vorpommern | `th` | Thüringen |

### Schritt-für-Schritt-Aktivierung (z. B. NRW + Hessen + Rheinland-Pfalz)
1. In `.env` anpassen:
   ```env
   SCRAPER_STATES=nw,he,rp
   ```
2. Stack übernehmen:
   ```bash
   docker compose up -d zvg-scraper
   ```
3. Optional ersten begrenzten Smoke-Test für ein neues Land ausführen (um HTML-Eigenheiten anderer Bundesländer früh zu prüfen — außerhalb von NRW fehlt ggf. der `map.nrw`-GeoServer-Link, der Parser nutzt dann automatisch den Adress-Regex-Fallback):
   ```bash
   docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states he --max-items 10 --log-level DEBUG
   ```
4. Ergebnis über API verifizieren:
   ```bash
   curl -sf "http://127.0.0.1:8095/api/listings?land_abk=he&status=active" | python3 -m json.tool | head -n 40
   ```
5. **Hinweis zur UI & Karten-Mitte:** Die Backend-API filtert bereits nach `land_abk`. Ein sichtbarer Bundesland-Filter im Frontend sowie dynamische Karten-Bounds sind als Folge-Ticket getrackt (siehe [`HANDOVER.md`](HANDOVER.md) → Issue #14).
6. **Zeitplanung:** Jedes zusätzliche Bundesland erhöht die Laufzeit des Erstlaufs (Nominatim ≥ 1,05 s/Adresse; durch `SCRAPER_MAX_NEW_PER_RUN=50` sanft gedeckelt). Für ein Embedded Device empfiehlt sich ein schrittweises Hinzufügen.
