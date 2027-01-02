# ARCHITECTURE.md — ZVG-Map NRW

## 1. Ziele & Leitprinzipien

**ZVG-Map NRW** ist eine schlanke, DSGVO-konforme Webapplikation zur Karten- und Listendarstellung öffentlicher Zwangsversteigerungstermine in Nordrhein-Westfalen (modular erweiterbar auf weitere Bundesländer über `SCRAPER_STATES`).

Zentrale Architekturvorgaben:
- **Strikte Diensttrennung:** Ein ressourcenschonender Hintergrund-Scraper (`zvg-scraper`) schreibt in `/data`, während die FastAPI-Webapp (`zvg-webapp`) die SQLite-Datenbank ausschließlich **lesend** (`mode=ro`) nutzt.
- **Embedded-Device-Optimierung:** Kein Headless-Browser (kein Chromium/Playwright), ein einzelner `uvicorn`-Worker, klare `mem_limit`- und `cpus`-Grenzen in `compose.yaml`.
- **DSGVO / Zero External Requests:** Im Browser werden ausschließlich Ressourcen vom eigenen Origin geladen (lokal gebündeltes Frontend, lokale Icons, System-Fonts, Kartenkacheln über `/api/tiles/{z}/{x}/{y}.png`).
- **Datensparsamkeit:** Es werden ausschließlich amtliche Objekt-, Bewertungs-, Gerichts- und Termindaten verarbeitet.

## 2. Systemarchitektur

```
                       +-------------------------------+
                       |   zvg-portal.de / Nominatim   |
                       +---------------+---------------+
                                       | (Server-seitig, 1x täglich)
                                       v
                       +---------------+---------------+
                       |          zvg-scraper          |
                       |   httpx + BeautifulSoup/lxml  |
                       |  Nominatim-Cache (1 req/sec)  |
                       +---------------+---------------+
                                       | (Read/Write)
                                       v
                +----------------------+----------------------+
                |             Persistent Volume /data          |
                |  - sqlite.db (WAL-Modus, inkl. ext. Links)   |
                |  - tiles/{z}/{x}/{y}.png (Disk-Cache + TTL)  |
                +----------------------+----------------------+
                                       | (DB: Read-Only; tiles: Write)
                                       v
+------------------+   +---------------+---------------+   +------------------------+
|  Browser (User)  |<->|           zvg-webapp          |<->| tile.openstreetmap.org |
|  0 ext. Requests |   | FastAPI + Static React/Leaflet|   |  (kein User-IP-Leak)   |
+------------------+   |     OSM-Tile-Proxy (/api)     |   +------------------------+
                       +-------------------------------+
```

## 3. Verzeichnisstruktur

```text
zvg-map-nrw/
├── AGENTS.md                 # Maschinenlesbarer Einstiegspunkt für Folge-Agenten
├── ARCHITECTURE.md           # Systemarchitektur, Schema & API-Vertrag
├── DECISIONS.md              # ADR-Log (ADR-001 bis ADR-012)
├── RUNBOOK.md                # Betrieb, Dockge-Updates, Troubleshooting, Multi-Land
├── HANDOVER.md               # Abschluss-Status & offene next-phase-Issues
├── README.md                 # Benutzerübersicht & Dockge-Schnellstart
├── compose.yaml              # Dockge-kompatibler Stack (2x 256m / 0.50 CPU)
├── .env.example
├── .dockerignore
├── shared/
│   └── schema.sql            # Verbindliches SQLite-WAL-Schema
├── scraper/
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── zvg_scraper/
│   │   ├── config.py         # Env-Konfiguration & Bundesländer
│   │   ├── db.py             # SQLite WAL, Auto-Migration, Idempotenz & Stornierungslogik
│   │   ├── parser.py         # HTML-Parser, decode_html() & GeoServer-Parser
│   │   ├── classifier.py     # Objektart-Klassifizierer (6 Kategorien)
│   │   ├── geocoder.py       # Nominatim-Client mit Rate-Limit & Cache
│   │   ├── runner.py         # Orchestrierung & Heartbeat-Writer
│   │   └── main.py           # CLI (--once, --max-items, --max-new, --states) & Daemon
│   └── tests/                # 42 pytest-Tests inkl. Auto-Migration & Regressionstests
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── config.py
│   │   ├── data/
│   │   │   └── nrw_population.json # 100 % lokale IT.NRW-Einwohnerdaten (53 Kreise/Städte)
│   │   ├── db.py             # Read-only SQLite-Zugriff (mode=ro)
│   │   ├── stats.py          # Aggregationen, ignoreRegion/ignoreStatus & Chancen-Radar-Scoring
│   │   ├── schemas.py        # Pydantic-Response-Modelle (inkl. StatsResponse)
│   │   ├── tile_proxy.py     # OSM-Tile-Proxy mit Disk-Cache, TTL & STALE-Fallback
│   │   ├── routes/
│   │   │   ├── health.py
│   │   │   ├── listings.py
│   │   │   ├── stats.py          # GET /api/stats (KPIs, 6 Diagramme, Chancen-Radar)
│   │   │   ├── documents.py      # Zustandsloser On-Demand-Stream-Proxy (Referer-Header, 0 Disk)
│   │   │   ├── geocode.py        # DSGVO-Standortsuche (LRU -> Read-Only SQLite -> Nominatim)
│   │   │   ├── sync.py           # Datei-IPC Status & manueller 50er-Trigger (/api/sync/*)
│   │   │   └── tiles.py
│   │   └── main.py           # FastAPI App, Security-Header & Static-Serving
│   └── tests/                # 33 pytest-Tests (inkl. stats, documents, geocode, pagination, new_today, sync)
├── frontend/
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── tsconfig.json
│   ├── index.html
│   └── src/                  # React 18 + Tailwind + Leaflet + MarkerCluster + Chart.js + Lucide
│       ├── components/       # Header, MobileMenuDrawer, FilterBar, ListingCard, MapView, StatsView, ChancenRadar, DetailDrawer, SettingsDrawer, CategoryIcon
│       └── utils/            # format.ts, markers.ts, settings.ts
├── docker/
│   ├── Dockerfile.webapp     # Multi-Stage (Node 22 -> Python 3.12-slim), 239 MB, UID 1000
│   └── Dockerfile.scraper    # Python 3.12-slim, 203 MB, UID 1000
├── scripts/
│   └── dsgvo_audit.py        # Automatisierter Zero-External-Request-Check
└── docs/
    └── DSGVO_AUDIT.md        # Nachweisdokument aus Issue #6
```

### Verifizierter `zvg-portal.de`-Datenfluss & Ressourcen-Footprint
- **Suche:** `POST /index.php?button=Suchen&all=1` (mit `Referer: .../index.php?button=Termine+suchen`; Fallback auf paginiertes `button=Suchen`, max. 50 Seiten).
- **Schonendes Delta-Scraping (ADR-011):** Liest `portal_updated_at`, `termin_raw`, `termin_iso` und `is_cancelled` direkt aus der Suchseite. Vergangene Termine (`SCRAPER_FUTURE_ONLY=true`) und unveränderte Objekte (`_is_entry_unchanged()`) lösen **0 Detail-GETs, 0 Dokument-Abrufe und 0 Nominatim-Calls** aus. Pro Lauf werden maximal `SCRAPER_MAX_NEW_PER_RUN=50` neue/geänderte Detailseiten sequenziell mit `1,2 s` Delay + `0,4 s` Jitter, exponentiellem Backoff (HTTP `429`/`502`/`503`/`504`) und Circuit-Breaker (`5` Fehler) geladen.
- **Detailseiten:** `Referer`-Header ist **verpflichtend** (sonst 5-Byte-Antwort `error` mit HTTP 200). `decode_html()` behandelt gemischtes Encoding (ISO-8859-1 im `<meta>`-Header, UTF-8 im Body) fehlerfrei. Siehe Details in [`DECISIONS.md`](DECISIONS.md) (ADR-007).
- **Keine lokalen Downloads (ADR-012):** Anhänge (PDFs/Fotos) werden **nicht** mehr heruntergeladen oder in `/data` gehostet — nur die direkten Hyperlinks + Größenlabels werden in SQLite gespeichert.
- **Container-Ressourcen (gemessen auf Docker Compose):** `zvg-webapp` **58,5 MiB / 256 MiB** (`0,17 %` CPU), `zvg-scraper` **21,6 MiB / 256 MiB** (Idle/schlafend), zusammen **~80 MiB RAM**.

## 4. Datenbankschema & Lebenszyklus

Das Schema liegt verbindlich in [`shared/schema.sql`](shared/schema.sql) im **SQLite WAL-Modus**, sodass paralleles Lesen durch `zvg-webapp` während eines laufenden Scrape-Vorgangs blockierungsfrei möglich ist. Bestehende ältere Datenbanken werden in `scraper/zvg_scraper/db.py` (`_migrate_legacy_schema()`) beim Start automatisch und idempotent migriert.

### Idempotenz & Dublettenfreiheit
- **Primärschlüssel:** `listings.id = f"{land_abk}:{zvg_id}"` (z. B. `nw:169365`).
- Bei erneutem Lauf werden vorhandene Einträge aktualisiert (`updated_at`, `last_seen_at`), neue eingefügt.
- **Aufgehobene / entfernte Termine:** Nach einem **vollständigen** Lauf (`max_items == 0`) eines Bundeslandes werden alle zuvor `active`-markierten Einträge dieses Bundeslandes, die nicht mehr in den Suchergebnissen enthalten waren, auf `status = 'cancelled'` gesetzt (kein blindes Löschen). Bei Testläufen mit `max_items > 0` erfolgt keine Stornierung ungesehener Datensätze.
- **Dokumente:** Eindeutiger Key `(listing_id, file_id)`. Gespeichert werden ausschließlich `external_url` (`https://www.zvg-portal.de/index.php?button=showAnhang...`), `original_filename`, `doc_type` und `size_label` (kein lokaler Datei-Download).
- **Geocoding-Cache:** SHA-256-Hash der normalisierten Adresse in `geocode_cache`. Jede Adresse wird höchstens einmal bei Nominatim angefragt (striktes Rate-Limit ≥ 1,05 s/Request).

## 5. REST-API-Vertrag (`zvg-webapp`)

### `GET /api/health`
Liefert den Betriebsstatus von Webapp und Datenbank:
```json
{
  "status": "ok",
  "db_ready": true,
  "listing_count": 60
}
```

### `GET /api/listings`
Query-Parameter (alle optional und frei kombinierbar):
- `amtsgericht`: mehrfach übergebbar (`?amtsgericht=Köln&amtsgericht=Bonn`)
- `kategorie`: mehrfach übergebbar (`einfamilienhaus`, `eigentumswohnung`, `mehrfamilienhaus`, `grundstueck`, `gewerbe`, `sonstiges`)
- `date_from`, `date_to`: ISO-Datum `YYYY-MM-DD` (gefiltert gegen `termin_iso`)
- `min_value`, `max_value`: Zahl in EUR (gefiltert gegen `verkehrswert_eur`)
- `status`: `active` (Standard), `cancelled`, `all`
- `land_abk`: Bundesland-Kürzel (z. B. `nw`)
- `q`: Freitextsuche (Amtsgericht, Aktenzeichen, Objektart, Beschreibung, Adresse, Ort, PLZ)
- `ref_lat`, `ref_lon`: Optionale Referenzkoordinaten (WGS-84) für Luftlinien-Berechnung (`distance_km`)
- `max_km`: Optionaler Umkreisfilter in Kilometern (`0 < max_km <= 1000`, erfordert `ref_lat`/`ref_lon`)
- `limit`: Optionale Seitengröße (`1..500`, Frontend nutzt `25` für Infinite-Scroll)
- `offset`: Optionaler Start-Index (`>= 0`, Standard `0`)
- `new_today`: Optional (`true`), filtert auf heute (`Europe/Berlin`, Fallback `UTC`) neu eingelesene Objekte (`first_seen_at`)
- `sort`: `termin_asc` (Standard), `termin_desc`, `value_asc`, `value_desc`, `updated_desc`, `distance_asc`, `distance_desc`

Antwort:
```json
{
  "total": 42,
  "geocoded_count": 39,
  "limit": 25,
  "offset": 0,
  "has_more": true,
  "items": [
    {
      "id": "nw:169365",
      "zvg_id": "169365",
      "land_abk": "nw",
      "amtsgericht": "Viersen",
      "aktenzeichen": "0022 K 0018/2024",
      "objektart_raw": "gewerblich genutztes Grundstück, Wohn-/Geschäftshaus",
      "objektart_kategorie": "gewerbe",
      "adresse": "Rahserfeld 11c, 41747 Viersen, Rahser",
      "plz": "41747",
      "ort": "Viersen",
      "verkehrswert_eur": 439000.0,
      "grenze_50_eur": 219500.0,
      "grenze_70_eur": 307300.0,
      "termin_iso": "2027-01-06T09:00:00",
      "termin_raw": "Mittwoch, 06. Januar 2027, 09:00 Uhr",
      "status": "active",
      "wertgrenzen_weggefallen": true,
      "lat": 51.263,
      "lon": 6.391,
      "distance_km": 12.4,
      "geocode_status": "ok",
      "doc_count": 3,
      "has_photos": false,
      "first_seen_at": "2027-01-02T08:00:00Z",
      "is_new_today": true,
      "source_url": "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=169365&land_abk=nw",
      "updated_at": "2027-01-02T08:00:00Z"
    }
  ]
}
```

### `GET /api/geocode?q=<adresse|plz|ort>`
DSGVO-konforme Standortauflösung für die Entfernungs- und Umkreissuche (`sqlite.db` bleibt strikt `mode=ro`):
- Lookup-Reihenfolge: (1) In-Memory-LRU-Cache (max. 128 Einträge) → (2) lokaler SHA-256-Treffer in `geocode_cache` → (3) Durchschnittskoordinaten aus `listings` (5-stellige PLZ oder exakter Ortsname) → (4) serverseitiger Nominatim-Fallback (`countrycodes=de`, `User-Agent`, Rate-Limit ≥ 1,05 s, ohne Weiterleitung von Client-IP/Cookies).
- Antwort: `{ "query": "40213", "label": "40213 Düsseldorf", "lat": 51.2277, "lon": 6.7735, "source": "local_cache|local_listings|nominatim" }`.
- Fehler: `HTTP 404` (nicht gefunden), `HTTP 502` (Upstream nicht erreichbar).

### `GET /api/listings/{listing_id}`
Liefert sämtliche Felder des Objekts (`beschreibung`, `grundbuch`, `art_der_versteigerung`, `ort_der_versteigerung`, `hinweis`, `grenze_50_eur`, `grenze_70_eur`) sowie die Dokument-Liste (Stream-URL + Original-`external_url`):
```json
{
  "documents": [
    {
      "id": 1,
      "file_id": "381617",
      "doc_type": "bekanntmachung",
      "original_filename": "Amtliche_Bekanntmachung.pdf",
      "size_label": "74.36 kB",
      "url": "/api/documents/1",
      "external_url": "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=169365"
    }
  ]
}
```

### `GET /api/documents/{doc_id}`
Zustandsloser, speicherfreier On-Demand-Streaming-Proxy für Anhänge von `zvg-portal.de`:
- Liest `external_url` und `source_url` (`Referer`) ausschließlich lesend (`mode=ro`) aus SQLite.
- Strikte SSRF-Validierung: erlaubt nur `https://(www.)zvg-portal.de/index.php?button=showAnhang...` (sonst `HTTP 400`).
- Sendet serverseitig ausschließlich `User-Agent` und `Referer: <listing.source_url>` (keine Client-IP, Cookies oder Browser-Header).
- **Zero Disk Storage:** streamt die Bytes direkt an den Browser durch, ohne Dateien in `/data` abzulegen.
- Erkennt den `Content-Type` anhand von Magic-Bytes (`%PDF-`, JPEG, PNG, GIF, WebP); verwirft Upstream-`error`-Antworten mit `HTTP 502`.
- Antwort-Header: `Content-Disposition: inline; filename="..."`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=300`, `Referrer-Policy: no-referrer`.

### `GET /api/stats`
Marktanalyse- und Chancen-Radar-Endpunkt (strikt Read-Only `mode=ro`, 100 % lokale IT.NRW-Einwohnerdaten aus `backend/app/data/nrw_population.json`):
- Query-Parameter: `timeframe` (`upcoming|30d|3m|12m|all`), `date_from`, `date_to`, `amtsgericht` (mehrfach), `kategorie` (mehrfach), `status` (`active|all`), `price_mode` (`100|70|50`), `max_budget_eur` (≥ 0), `land_abk`.
- Antwort (`StatsResponse`): `kpis` (Volumen, Median, Ø-Wert, Aufhebungsquote inkl. `ignoreStatus`, Ø Vorlaufzeit, Doku-/Foto-Quote, ohne Wertgrenzen), `density_by_region` (Top-Normierung je 100.000 Einw. mit `ignoreRegion`-Flag `selected`), `value_buckets` (5 Klassen `< 100k €` bis `> 500k €`), `median_by_region`, `by_category`, `timeline` (12 Monate: neu vs. aufgehoben), `cancel_rate_by_category` und `opportunities` (Chancen-Radar mit 0–100-Score, Rabatt vs. Peer-Median und Begründungen).

### `GET /api/filters`
Liefert dynamische Filteroptionen inkl. Zählern:
- `amtsgerichte`: `[{ "name": "Aachen", "count": 4 }, ...]`
- `kategorien`: `[{ "key": "einfamilienhaus", "label": "Einfamilienhaus", "count": 12 }, ...]`
- `status_counts`: `{ "active": 90, "cancelled": 6, "all": 96 }`
- `value_range`: `{ "min": 15000.0, "max": 2500000.0 }`
- `date_range`: `{ "min": "2027-01-06", "max": "2027-06-30" }`
- `new_today_count`: Anzahl aktiver, heute (`Europe/Berlin`) neu eingelesener Auktionen
- `new_today_since`: Heutiges Datum (`YYYY-MM-DD`)
- `last_scrape_run`: Objekt mit Zeitstempel und Statistiken des letzten Laufs (`docs_indexed` statt `docs_downloaded`, oder `null`).

### `GET /api/sync/status` & `POST /api/sync/trigger`
Dateibasierte IPC auf dem gemeinsamen `/data`-Volume (kein Docker-Socket-Mount, `sqlite.db` bleibt in `zvg-webapp` strikt Read-Only):
- `/data/.sync_status.json`: atomar geschrieben von `zvg-scraper` (`state`, `all_synced`, `remaining_pending`, Statistiken, Zeitstempel, `last_trigger`, `last_error`).
- `/data/.sync_trigger.json`: atomar geschrieben von `zvg-webapp` bei `POST /api/sync/trigger` (`HTTP 202`), vom `zvg-scraper`-Daemon innerhalb ≤ 2 s konsumiert und gelöscht (max. 50 neue/geänderte Auktionen).
- Gibt `HTTP 409` zurück, falls ein Lauf bereits aktiv/gequeued ist oder `all_synced == true` am selben Kalendertag (`Europe/Berlin`) gilt; am nächsten Tag wird `all_synced` automatisch zurückgesetzt (`can_trigger: true`).

### `GET /api/tiles/{z}/{x}/{y}.png`
DSGVO-konformer OpenStreetMap-Tile-Proxy:
- Validiert `0 <= z <= 19` und `0 <= x, y < 2^z`.
- Disk-Cache unter `/data/tiles/{z}/{x}/{y}.png` mit TTL (`TILE_CACHE_TTL_DAYS`, Standard: 30 Tage) und atomarem Schreiben (`.tmp` → `os.replace`).
- Sendet bei Cache-Miss eine serverseitige Anfrage mit korrektem OSM-`User-Agent` ohne Weiterleitung von Nutzer-IP oder Browser-Headern.
- Antwort-Header: `X-Tile-Cache: HIT|MISS|STALE`, `Cache-Control: public, max-age=86400`.

## 6. Erweiterbarkeit auf weitere Bundesländer

Die Architektur ist bundeslandneutral aufgebaut:
- Primärschlüssel enthält das Länderkürzel (`nw:169365`).
- `SCRAPER_STATES` akzeptiert eine kommagetrennte Liste offizieller `zvg-portal.de`-Kürzel (z. B. `nw,he,rp,by`).
- Die REST-API unterstützt den Filter `land_abk`.
- Neue Bundesländer können ohne Schema- oder Code-Änderung allein per `.env` aktiviert werden.

## 7. DSGVO & Sicherheit

1. **Keine CDNs / Keine Google Fonts:** Tailwind CSS, Leaflet, `leaflet.markercluster` und `lucide-react` werden beim Docker-Build vollständig lokal gebündelt.
2. **Tile-Proxy:** Browser fragt niemals direkt `tile.openstreetmap.org` an.
3. **Privacy-Header:** `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`.
4. **Non-Root-Container:** Beide Container laufen unter UID/GID `1000`.
5. **Keine personenbezogenen Schuldnerdaten:** Ausschließlich amtliche Immobiliendaten; manuell verlinkte Originalquelle (`rel="noopener noreferrer"`) öffnet sich erst bei aktivem Nutzerklick.
