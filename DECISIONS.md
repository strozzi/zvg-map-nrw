# DECISIONS.md — Architecture Decision Records (ADR-Log)

Dokumentiert alle wesentlichen Architekturentscheidungen und im Echtbetrieb entdeckten Eigenheiten von `zvg-portal.de`, damit Folge-Agenten (**Hermes Agent**) nicht dieselben Probleme erneut lösen oder getroffene Entscheidungen versehentlich brechen.

---

## ADR-001: Strikte Trennung in zwei Container (`zvg-scraper` vs. `zvg-webapp`)
- **Status:** Akzeptiert (Issue #1, #5)
- **Kontext:** Zielsystem ist ein stromsparendes Embedded Device im 24/7-Betrieb mit Dockge. Das tägliche Scraping darf die Web-UI weder blockieren noch dauerhaft RAM binden.
- **Entscheidung:** Zwei getrennte Services in `compose.yaml` (`mem_limit: 256m`, `cpus: 0.50` je Container): `zvg-scraper` (Intervall-Daemon, schläft zwischen Läufen) und `zvg-webapp` (FastAPI mit `--workers 1`).
- **Konsequenzen:** Im Leerlauf verbraucht der gesamte Stack nur **~80 MiB RAM** (`zvg-webapp` ~58,5 MiB, `zvg-scraper` ~21,6 MiB). Ein Absturz oder langer Scrape-Lauf beeinträchtigt die Weboberfläche nicht.
- **Referenzen:** `compose.yaml`, `docker/Dockerfile.webapp`, `docker/Dockerfile.scraper`.

---

## ADR-002: `httpx` + `BeautifulSoup`/`lxml` statt Headless-Browser
- **Status:** Akzeptiert (Issue #2)
- **Kontext:** Playwright/Chromium benötigt 300–600+ MiB RAM und große Container-Images (>1 GB), was für ein Embedded Device ungeeignet ist.
- **Entscheidung:** Reines HTTP-Scraping mit `httpx` + HTML-Parsing via `beautifulsoup4` und `lxml`.
- **Konsequenzen:** Image-Größe von `zvg-scraper` liegt bei nur **203 MB**, Laufzeit-RAM bei ~21,6 MiB. `zvg-portal.de` liefert statisches Server-HTML und benötigt kein JavaScript-Rendering.
- **Referenzen:** `scraper/requirements.txt`, `scraper/zvg_scraper/parser.py`, `scraper/zvg_scraper/runner.py`.

---

## ADR-003: SQLite im WAL-Modus mit Read-Only-Zugriff (`mode=ro`) in der Webapp
- **Status:** Akzeptiert (Issue #1, #2, #3)
- **Kontext:** Ein separater Datenbank-Server (PostgreSQL) wäre für das Datenvolumen (hunderte bis wenige tausend Termine) unverhältnismäßiger Ressourcen-Overhead.
- **Entscheidung:** Gemeinsames `sqlite.db` unter `/data` mit `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;` (`shared/schema.sql`). `zvg-webapp` öffnet die Datei ausschließlich über die Read-Only-URI `file:<path>?mode=ro`.
- **Konsequenzen:** Paralleles Lesen während eines laufenden Scrape-Vorgangs funktioniert blockierungsfrei. Eine noch fehlende DB (vor dem ersten Scrape) führt nicht zum Crash, sondern liefert `db_ready: false` auf `/api/health` und leere Trefferlisten.
- **Referenzen:** `shared/schema.sql`, `scraper/zvg_scraper/db.py`, `backend/app/db.py`.

---

## ADR-004: Deterministischer Primärschlüssel `<land_abk>:<zvg_id>` & nicht-destruktive Stornierung
- **Status:** Akzeptiert (Issue #1, #2)
- **Kontext:** Mehrere Bundesländer können potenziell kollidierende IDs nutzen; außerdem sollen aufgehobene oder verschwundene Termine nicht spurlos gelöscht werden, damit Filter für `Aufgehoben` funktionieren.
- **Entscheidung:**
  - `listings.id = f"{land_abk}:{zvg_id}"` (z. B. `nw:169365`).
  - `upsert_listing()` aktualisiert vorhandene Einträge (`updated_at`, `last_seen_at`) und erhält gültige `lat`/`lon`, solange die normalisierten Adressfelder gleich bleiben.
  - Nach einem **vollständigen** Lauf (`max_items == 0`) setzt `cancel_unseen_listings()` zuvor `active` Einträge dieses Bundeslandes auf `status = 'cancelled'`. Bei Testläufen (`max_items > 0`) wird **nicht** storniert.
- **Konsequenzen:** 100 % idempotent (bewiesen in Lauf #3: `0` Inserts, `0` Downloads, `0` Nominatim-Calls) und sofort multi-bundeslandfähig.
- **Referenzen:** `scraper/zvg_scraper/db.py`, `scraper/zvg_scraper/runner.py`.

---

## ADR-005: Zero-External-Requests im Browser & serverseitiger OSM-Tile-Proxy
- **Status:** Akzeptiert (Issue #3, #4, #6)
- **Kontext:** Direkte CDN-, Google-Fonts- oder `tile.openstreetmap.org`-Aufrufe aus dem Browser übertragen Nutzer-IP-Adressen an Drittanbieter (DSGVO-Risiko).
- **Entscheidung:**
  - Alle Frontend-Abhängigkeiten (`react`, `tailwindcss`, `leaflet`, `leaflet.markercluster`, `lucide-react`) werden lokal via `npm ci && vite build` gebündelt; System-Font-Stack + Inline-SVG-Favicon.
  - Kartenkacheln werden ausschließlich über `GET /api/tiles/{z}/{x}/{y}.png` geladen. Das Backend prüft Koordinaten (`0 <= z <= 19`, `0 <= x,y < 2^z`), nutzt einen atomaren Disk-Cache unter `/data/tiles/` (TTL: `TILE_CACHE_TTL_DAYS=30`, `STALE`-Fallback bei Upstream-Ausfall) und sendet an OSM **ausschließlich** `User-Agent` und `Accept` (keinerlei `X-Forwarded-For`, `Cookie`, `Referer`, `Authorization`).
  - Leaflet-Attribution nutzt `prefix: false` mit Plain-Text `© OpenStreetMap-Mitwirkende`.
- **Konsequenzen:** 0 externe Browser-Subressourcen (verifiziert durch `scripts/dsgvo_audit.py` und Live-Browser-Prüfung).
- **Referenzen:** `backend/app/tile_proxy.py`, `backend/app/routes/tiles.py`, `frontend/src/components/MapView.tsx`, `scripts/dsgvo_audit.py`, `docs/DSGVO_AUDIT.md`.

---

## ADR-006: OpenStreetMap Nominatim mit striktem Rate-Limit & SHA-256-Cache
- **Status:** Akzeptiert (Issue #2)
- **Kontext:** Kostenfreie Geokodierung ohne API-Key, jedoch strikte Nominatim-Usage-Policy (max. 1 Request/Sekunde, sprechender `User-Agent`, keine redundanten Anfragen).
- **Entscheidung:** `NominatimGeocoder` erzwingt via `time.monotonic()` mindestens `max(1.0, NOMINATIM_MIN_INTERVAL)` Sekunden (Default `1.05 s`) zwischen echten HTTP-Calls, hasht normalisierte Anfragen mit SHA-256 in `geocode_cache`, speichert sowohl `ok` als auch `not_found` und fällt bei fehlendem Straßentreffer auf `<plz> <ort>, Deutschland` zurück.
- **Konsequenzen:** Jede Adresse wird höchstens einmal angefragt; erneute Scraper-Läufe lösen 0 Nominatim-Requests aus. Im NRW-Testlauf (60 Objekte): **60 / 60 geokodiert (100,0 %)**.
- **Referenzen:** `scraper/zvg_scraper/geocoder.py`, `shared/schema.sql`.

---

## ADR-007: Verifizierte Eigenheiten (Quirks) von `zvg-portal.de` & Gegenmaßnahmen
- **Status:** Akzeptiert (entdeckt bei Live-Tests in Issue #1 & #6)
- **Kontext:** `zvg-portal.de` ist eine historisch gewachsene PHP-/HTML-Anwendung mit mehreren undokumentierten Fallstricken:
  1. **Such-Formular (POST):** `GET /index.php?button=Suchen` liefert `ERRROR: falsche Parameter übergeben`. Funktionierender Request: `POST https://www.zvg-portal.de/index.php?button=Suchen&all=1` mit Header `Referer: https://www.zvg-portal.de/index.php?button=Termine+suchen` und Form-Daten `ger_name=-- Alle Amtsgerichte --`, `order_by=2`, `land_abk=<state>`, `ger_id=0`. Falls `all=1` keine Treffer liefert, automatischer Fallback auf paginiertes `button=Suchen` (gedeckelt auf `_MAX_PAGINATION_PAGES = 50`).
  2. **`Referer`-Pflicht (kritisch!):** Sowohl `showZvg` als auch `showAnhang` antworten mit **HTTP 200 und 5-Byte-Body `error`**, wenn der `Referer`-Header fehlt oder von einem externen Origin stammt. Lösung im Scraper: `runner.py` sendet `Referer: .../index.php?button=Suchen` auf Detailseiten. Im Frontend (seit ADR-012) öffnet ein Nutzerklick direkt `zvg-portal.de`, und `DetailDrawer.tsx` bietet einen Hinweis + Ein-Klick-Kopierbutton für das `Aktenzeichen` sowie Link zur Portal-Suche.
  3. **Mixed-Encoding (kritisch!):** Das HTML-`<meta>`-Tag behauptet `ISO-8859-1`; im Header stehen teils rohe Latin-1-Bytes (z. B. `L\xe4nder` an Byte 389), während der **Body UTF-8** ist! Striktes `decode("utf-8")` schlägt fehl, und blindes Fallback auf `cp1252` erzeugt Mojibake (`Düsseldorf` → `DÃ¼sseldorf`, `Köln` → `KÃ¶ln`), was 14/60 Nominatim-Anfragen scheitern ließ. Lösung in `decode_html()`: Prüft das `cp1252`-Ergebnis auf `_MOJIBAKE_MARKERS` und wählt dann `raw.decode("utf-8", errors="replace")`. Geokodierquote stieg dadurch von **76,7 % auf 100,0 %**.
  4. **Trailing Whitespace in `showAnhang`-Links:** Manche `<a href="...?button=showAnhang... ">`-Attribute enden auf Leerzeichen → `.strip()` vor dem Parsen.
  5. **Strukturierte Adresse über GeoServer-Link:** NRW-Detailseiten verlinken `https://map.nrw/client/?ref_src=zvg&strasse=...&hnr=...&plz=...&ort=...`. Der Parser liest zuerst diese strukturierten Parameter aus und nutzt Regex-Fallback für PLZ/Ort nur bei Abwesenheit (wichtig für andere Bundesländer).
  6. **HTML-Selektoren:** Amtsgericht aus `#micronavi` (`Amtsgericht: <Name> in <Bundesland>`), Kerndaten aus `table#anzeige`, Objektart aus `<strong>` in Zeile `Objekt/Lage`.
  7. **Status- & Wertgrenzen-Erkennung:** `aufgehoben` in Termin/Hinweis → `status = 'cancelled'`; `weggefallen` + (`5/10`/`7/10`/`wertgrenzen`) → `wertgrenzen_weggefallen = 1`.
  8. **Multi-Hausnummern-Adressen:** Bei Adressen wie `Rösrather Straße 152, 154, 51107 Köln` kann das letzte Komma-Segment vor der PLZ nur die Hausnummer (`154`) sein. Der `PLZ + Ort`-Fallback in `NominatimGeocoder` fängt dies zuverlässig ab.
- **Referenzen:** `scraper/zvg_scraper/parser.py`, `scraper/zvg_scraper/runner.py`, `scraper/tests/test_parser.py`, `scraper/tests/test_runner.py`.

---

## ADR-008: Lokale Dokumentenspeicherung & strikter Path-Traversal-Schutz
- **Status:** **Abgelöst durch ADR-012** (Issue #23)
- **Ursprüngliche Entscheidung:** Anhänge wurden lokal unter `/data/docs/` gespeichert und via `/api/docs/...` ausgeliefert. Seit Issue #23 werden keine PDFs oder Fotos mehr lokal heruntergeladen oder gehostet; `downloader.py` und `routes/docs.py` wurden entfernt.

---

## ADR-009: Non-Root-Container (UID/GID 1000) & Dockge-Kompatibilität
- **Status:** Akzeptiert (Issue #5)
- **Kontext:** Sicheres Self-Hosting im Heimnetz ohne Root-Prozesse im Container; einfache Wartung über Dockge.
- **Entscheidung:** Beide Dockerfiles legen `appuser` (UID `1000`, GID `1000`) an, installieren **kein** `pytest` ins Runtime-Image, setzen `security_opt: ["no-new-privileges:true"]`, Log-Rotation (`10m` × `3`) und pythonbasierte Healthchecks (kein `curl`-Paket nötig). `compose.yaml` nutzt nur Standard-`${VAR:-default}`-Variablen ohne externe Netzwerke.
- **Referenzen:** `docker/Dockerfile.webapp`, `docker/Dockerfile.scraper`, `compose.yaml`.

---

## ADR-010: Privacy-by-Design & Datensparsamkeit
- **Status:** Akzeptiert (Issue #1, #3, #4, #6)
- **Kontext:** Zwangsversteigerungsdaten sind öffentlich, können aber im Kontext von Personenbezug sensibel sein.
- **Entscheidung:** Es werden ausschließlich amtliche Objekt-, Gerichts-, Bewertungs- und Termindaten gespeichert (keine dedizierten Schuldnerfelder im Schema). Jede HTTP-Antwort setzt `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` und `X-Frame-Options: SAMEORIGIN`. Externe Quellenlinks (`zvg-portal.de`) werden erst bei aktivem Nutzerklick geöffnet (`rel="noopener noreferrer"`).
- **Referenzen:** `shared/schema.sql`, `backend/app/main.py`, `frontend/index.html`, `frontend/src/components/DetailDrawer.tsx`.

---

## ADR-011: Schonendes Delta-Scraping (Vorab-Diff, Zukunfts-Filter, 50/Lauf-Cap & Backoff)
- **Status:** Akzeptiert (Issue #19)
- **Kontext:** Die initiale Version holte bei jedem Lauf alle Detailseiten (`showZvg`) ab und filterte Änderungen erst beim Speichern in SQLite. Auf `zvg-portal.de` (~889 zukünftige NRW-Einträge) würde das täglich unnötige Last verursachen.
- **Entscheidung:**
  - **Nur zukünftige Termine:** `is_future_termin()` filtert vergangene Termine (`termin_iso < heute`) **vor** dem Detail-Abruf (`SCRAPER_FUTURE_ONLY=true`).
  - **Vorab-Diff vor jedem Detail-Request:** `parse_search_results()` liest `portal_updated_at` (`letzte Aktualisierung`), `termin_raw`, `termin_iso` und `is_cancelled` direkt aus der einzelnen Suchergebnis-Seite (`normalize_portal_updated_at()` entfernt u. a. schließende `)`). Unveränderte Einträge (`_is_entry_unchanged()`) lösen **0 Detail-GETs, 0 Dokument-Downloads und 0 Nominatim-Calls** aus; es wird nur lokal `last_seen_at` aktualisiert (`touch_listings_last_seen()`).
  - **Schon-Cap für Erst-Import & Tagesbetrieb:** `SCRAPER_MAX_NEW_PER_RUN=50` (CLI `--max-new`) begrenzt neue/geänderte Detailabrufe pro Lauf (1× täglich via `SCRAPER_INTERVAL_HOURS=24`). Überzählige neue Objekte werden sauber auf den nächsten Lauf verschoben (`items_deferred`), ohne Duplikate.
  - **Sanftes Rate-Limiting & Schutzmechanismen:** `SCRAPER_REQUEST_DELAY=1.2` + `SCRAPER_REQUEST_JITTER=0.4` s, streng sequenziell, exponentielles Backoff bei HTTP `429`/`502`/`503`/`504` (respektiert `Retry-After`) sowie Circuit-Breaker (`SCRAPER_MAX_CONSECUTIVE_ERRORS=5`, bei vorzeitigem Abbruch keine Stornierung ungesehener Einträge).
- **Konsequenzen:** Im Regelbetrieb reduziert sich die Last auf `zvg-portal.de` von ~890 auf **1 Such-POST + wenige neue/geänderte Detailseiten** pro Tag.
- **Referenzen:** `scraper/zvg_scraper/parser.py`, `scraper/zvg_scraper/db.py`, `scraper/zvg_scraper/config.py`, `scraper/zvg_scraper/runner.py`, `scraper/zvg_scraper/main.py`, `compose.yaml`, `.env.example`.

---

## ADR-012: Keine lokale Dokument-Speicherung + zustandsloser On-Demand-Stream-Proxy
- **Status:** Akzeptiert (Issue #23, ergänzt in Issue #27; löst ADR-008 ab)
- **Kontext:** Das lokale Herunterladen und Hosten von PDFs, Gutachten, Exposés und Objektfotos verbrauchte viel Speicher auf dem Embedded Device (bereits 60 Objekte ≈ 139 MB) und verursachte zusätzliche HTTP-Requests auf `zvg-portal.de`. Direkte Browser-Links auf `showAnhang` / `showZvg` schlugen jedoch fehl (HTTP 200, 5-Byte-Body `error`), da `zvg-portal.de` serverseitig den HTTP-`Referer`-Header prüft.
- **Entscheidung:**
  - `scraper/zvg_scraper/downloader.py`, `scraper/tests/test_downloader.py`, `backend/app/routes/docs.py` sowie `DOCS_DIR` / `/data/docs` und `docs_dir_exists` bleiben entfernt.
  - `documents` speichert ausschließlich `external_url` (`https://www.zvg-portal.de/index.php?button=showAnhang...`), `original_filename`, `doc_type`, `size_label` und `created_at`; `scrape_runs.docs_downloaded` heißt nun `docs_indexed`.
  - Bestehende Datenbanken werden durch `_migrate_legacy_schema()` in `scraper/zvg_scraper/db.py` beim nächsten Scraper-Start automatisch und idempotent migriert (inkl. Read-Fallback im Backend für Rolling-Updates).
  - **Issue #27 (On-Demand-Stream-Proxy):** `backend/app/routes/documents.py` (`GET /api/documents/{doc_id}`) streamt Anhänge erst bei Klick **zustandslos und ohne Disk-Speicherung** von `zvg-portal.de` durch. Es werden serverseitig ausschließlich `User-Agent` und `Referer: <listing.source_url>` gesetzt (keine Client-IP, keine Cookies, keine Weiterleitung von Browser-Headern). Strikte SSRF-Validierung lässt nur `https://(www.)zvg-portal.de/index.php?button=showAnhang...` zu; der `Content-Type` wird über Magic-Bytes bestimmt (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, max-age=300`).
  - Im Frontend (`DetailDrawer.tsx`) werden **alle** Materialien — inklusive `foto`-Einträge — ausschließlich als **passive Klick-Links** (`/api/documents/{id}`, `target="_blank" rel="noopener noreferrer"`) ohne Auto-Load-`<img>`-Tags gerendert. Der Footer bietet den Ein-Klick-Kopierbutton für das `Aktenzeichen` plus Link zur `Portal-Suche auf zvg-portal.de` (statt eines fehleranfälligen Direktlinks auf `showZvg`).
- **Konsequenzen:** `data/` schrumpfte bei 60 Objekten von **143 MB auf 3,4 MB** (–97,6 %), Dokumente öffnen sich wieder zuverlässig im Browser (kein `error`-Body), und Zero-External-Requests beim Laden der Seite bleiben vollständig erhalten (`scripts/dsgvo_audit.py`: `PASS`).
- **Referenzen:** `shared/schema.sql`, `scraper/zvg_scraper/db.py`, `scraper/zvg_scraper/parser.py`, `scraper/zvg_scraper/runner.py`, `backend/app/db.py`, `backend/app/schemas.py`, `frontend/src/components/DetailDrawer.tsx`.


