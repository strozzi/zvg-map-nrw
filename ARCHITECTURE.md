# ARCHITECTURE.md — ZVG-Map NRW

## 1. Ziele & Leitprinzipien

**ZVG-Map NRW** ist eine schlanke, DSGVO-konforme Webapplikation zur Karten- und Listendarstellung öffentlicher Zwangsversteigerungstermine in Nordrhein-Westfalen (modular erweiterbar auf weitere Bundesländer über `SCRAPER_STATES`).

Zentrale Architekturvorgaben:
- **Strikte Diensttrennung:** Ein ressourcenschonender Hintergrund-Scraper (`zvg-scraper`) schreibt in `/data`, während die FastAPI-Webapp (`zvg-webapp`) die SQLite-Datenbank und Dokumente ausschließlich **lesend** (`mode=ro`) nutzt.
- **HP t640 Thin-Client-Optimierung:** Kein Headless-Browser (kein Chromium/Playwright), ein einzelner `uvicorn`-Worker, klare `mem_limit`- und `cpus`-Grenzen in `compose.yaml`.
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
                |  - sqlite.db (WAL-Modus)                     |
                |  - docs/<safe_listing_id>/<file_id>_<name>   |
                |  - tiles/{z}/{x}/{y}.png (Disk-Cache + TTL)  |
                +----------------------+----------------------+
                                       | (DB + docs: Read-Only; tiles: Write)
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
├── ARCHITECTURE.md
├── README.md
├── compose.yaml
├── .env.example
├── shared/
│   └── schema.sql            # Verbindliches SQLite-Schema
├── scraper/
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── zvg_scraper/
│   │   ├── config.py         # Env-Konfiguration & Bundesländer
│   │   ├── db.py             # SQLite WAL, Idempotenz & Stornierungslogik
│   │   ├── parser.py         # HTML-Parser für zvg-portal.de
│   │   ├── classifier.py     # Objektart-Klassifizierer
│   │   ├── geocoder.py       # Nominatim-Client mit Rate-Limit & Cache
│   │   ├── downloader.py     # Idempotenter Dokumenten-Downloader
│   │   ├── runner.py         # Orchestrierung eines Scrape-Laufs
│   │   └── main.py           # CLI (--once, --max-items, --states) & Daemon
│   └── tests/
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── config.py
│   │   ├── db.py             # Read-only SQLite-Zugriff (mode=ro)
│   │   ├── schemas.py        # Pydantic-Response-Modelle
│   │   ├── tile_proxy.py     # OSM-Tile-Proxy mit Disk-Cache & TTL
│   │   ├── routes/
│   │   │   ├── health.py
│   │   │   ├── listings.py
│   │   │   ├── docs.py
│   │   │   └── tiles.py
│   │   └── main.py           # FastAPI App, Security-Header & Static-Serving
│   └── tests/
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── index.html
│   └── src/                  # React 18 + Tailwind + Leaflet + MarkerCluster + Lucide
├── docker/
│   ├── Dockerfile.webapp     # Multi-Stage (Node 22 -> Python 3.12-slim)
│   └── Dockerfile.scraper    # Python 3.12-slim
├── scripts/
│   └── dsgvo_audit.py        # Automatisierter Zero-External-Request-Check
└── docs/
    └── DSGVO_AUDIT.md        # Nachweisdokument aus Issue #6
```

## 4. Datenbankschema & Lebenszyklus

Das Schema liegt verbindlich in [`shared/schema.sql`](shared/schema.sql) im **SQLite WAL-Modus**, sodass paralleles Lesen durch `zvg-webapp` während eines laufenden Scrape-Vorgangs blockierungsfrei möglich ist.

### Idempotenz & Dublettenfreiheit
- **Primärschlüssel:** `listings.id = f"{land_abk}:{zvg_id}"` (z. B. `nw:169365`).
- Bei erneutem Lauf werden vorhandene Einträge aktualisiert (`updated_at`, `last_seen_at`), neue eingefügt.
- **Aufgehobene / entfernte Termine:** Nach einem **vollständigen** Lauf (`max_items == 0`) eines Bundeslandes werden alle zuvor `active`-markierten Einträge dieses Bundeslandes, die nicht mehr in den Suchergebnissen enthalten waren, auf `status = 'cancelled'` gesetzt (kein blindes Löschen). Bei Testläufen mit `max_items > 0` erfolgt keine Stornierung ungesehener Datensätze.
- **Dokumente:** Eindeutiger Key `(listing_id, file_id)`. Bereits lokal gespeicherte Dateien unter `/data/docs/<safe_listing_id>/` (wobei `:` durch `_` ersetzt wird, z. B. `nw_169365`) werden nicht erneut heruntergeladen.
- **Geocoding-Cache:** SHA-256-Hash der normalisierten Adresse in `geocode_cache`. Jede Adresse wird höchstens einmal bei Nominatim angefragt (striktes Rate-Limit ≥ 1,05 s/Request).

## 5. REST-API-Vertrag (`zvg-webapp`)

### `GET /api/health`
Liefert den Betriebsstatus von Webapp und Datenbank:
```json
{
  "status": "ok",
  "db_ready": true,
  "listing_count": 96,
  "docs_dir_exists": true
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
- `sort`: `termin_asc` (Standard), `termin_desc`, `value_asc`, `value_desc`, `updated_desc`

Antwort:
```json
{
  "total": 42,
  "geocoded_count": 39,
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
      "geocode_status": "ok",
      "doc_count": 3,
      "has_photos": false,
      "source_url": "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=169365&land_abk=nw",
      "updated_at": "2027-01-01T18:00:00Z"
    }
  ]
}
```

### `GET /api/listings/{listing_id}`
Liefert sämtliche Felder des Objekts (`beschreibung`, `grundbuch`, `art_der_versteigerung`, `ort_der_versteigerung`, `hinweis`, `grenze_50_eur`, `grenze_70_eur`) sowie die Liste aller lokal gespeicherten Dokumente:
```json
{
  "documents": [
    {
      "id": 1,
      "file_id": "381617",
      "doc_type": "bekanntmachung",
      "original_filename": "Amtliche_Bekanntmachung.pdf",
      "local_filename": "381617_Amtliche_Bekanntmachung.pdf",
      "mime_type": "application/pdf",
      "size_bytes": 76144,
      "url": "/api/docs/nw_169365/381617_Amtliche_Bekanntmachung.pdf"
    }
  ]
}
```

### `GET /api/filters`
Liefert dynamische Filteroptionen inkl. Zählern:
- `amtsgerichte`: `[{ "name": "Aachen", "count": 4 }, ...]`
- `kategorien`: `[{ "key": "einfamilienhaus", "label": "Einfamilienhaus", "count": 12 }, ...]`
- `status_counts`: `{ "active": 90, "cancelled": 6, "all": 96 }`
- `value_range`: `{ "min": 15000.0, "max": 2500000.0 }`
- `date_range`: `{ "min": "2027-01-06", "max": "2027-06-30" }`
- `last_scrape_run`: Objekt mit Zeitstempel und Statistiken des letzten Laufs (oder `null`).

### `GET /api/docs/{listing_dir}/{filename}`
Liefert lokal gespeicherte PDFs/Bilder (`Content-Disposition: inline`). Strikt gegen Path Traversal (`..`, absolute Pfade, Symlinks außerhalb `DOCS_DIR`) abgesichert.

### `GET /api/tiles/{z}/{x}/{y}.png`
DSGVO-konformer OpenStreetMap-Tile-Proxy:
- Validiert `0 <= z <= 19` und `0 <= x, y < 2^z`.
- Disk-Cache unter `/data/tiles/{z}/{x}/{y}.png` mit TTL (`TILE_CACHE_TTL_DAYS`, Standard: 30 Tage) und atomarem Schreiben (`.tmp` → `os.replace`).
- Sendet bei Cache-Miss eine serverseitige Anfrage mit korrektem OSM-`User-Agent` ohne Weiterleitung von Nutzer-IP oder Browser-Headern.
- Antwort-Header: `X-Tile-Cache: HIT|MISS`, `Cache-Control: public, max-age=86400`.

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
