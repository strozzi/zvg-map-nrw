# AGENTS.md — Einstiegspunkt für Folge-Agenten (Hermes Agent)

> **Zweck:** Maschinenlesbare Kurzanleitung für autonome KI-Agenten, die **ZVG-Map NRW** übernehmen, warten, testen oder erweitern. Lies diese Datei zuerst, bevor du Änderungen vornimmst.

## 1. Projektübersicht

- **Name:** ImmoHammer (Repo: `strozzi/zvg-map-nrw`, Container: `zvg-webapp` / `zvg-scraper` aus Dockge-Kompatibilitätsgründen unverändert)
- **Funktion:** Ressourcenschonende, **DSGVO-konforme** Webapplikation zur Karten- und Listendarstellung öffentlicher Zwangsversteigerungstermine (Startregion NRW, modular erweiterbar auf alle 16 Bundesländer über `SCRAPER_STATES`).
- **Ziel-Hardware:** Ressourcenschonendes Embedded Device (24/7-Betrieb via **Dockge** / Docker Compose).
- **Laufzeitmodell:** Zwei strikt getrennte Container (Non-Root UID/GID `1000`):
  - `zvg-scraper`: Python-3.12-Intervall-Daemon (`httpx` + `BeautifulSoup`/`lxml`, **kein** Headless-Browser), schreibt in `/data/sqlite.db` (WAL) — **keine** lokalen Dokument-Downloads.
  - `zvg-webapp`: FastAPI (`uvicorn --workers 1`), liest `/data/sqlite.db` strikt **Read-Only** (`mode=ro`), liefert das statische Frontend aus und stellt den DSGVO-OSM-Tile-Proxy (`/api/tiles/{z}/{x}/{y}.png`) mit Disk-Cache in `/data/tiles/` bereit.

### Pflichtdokumente im Root
| Datei | Inhalt |
| :--- | :--- |
| [`AGENTS.md`](AGENTS.md) | Dieser Einstiegspunkt (Dateikarte, CLI-Befehle, Env-Variablen, harte Regeln) |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Systemarchitektur, Datenfluss, SQLite-Schema & vollständiger REST-API-Vertrag |
| [`DECISIONS.md`](DECISIONS.md) | ADR-Log (ADR-001 bis ADR-012) inkl. aller `zvg-portal.de`-Eigenheiten |
| [`RUNBOOK.md`](RUNBOOK.md) | Dockge-Deployment/-Updates auf einem Embedded Device, Troubleshooting & Bundesland-Erweiterung |
| [`HANDOVER.md`](HANDOVER.md) | Abschluss-Status, Verifizierungsergebnisse & verlinkte `next-phase`-Issues |

---

## 2. Vollständige Verzeichnis- & Dateikarte

```text
.
├── AGENTS.md                           # Agent-Einstiegspunkt & Regeln
├── ARCHITECTURE.md                     # Architektur, Schema & API-Vertrag
├── DECISIONS.md                        # ADR-Log (Architekturentscheidungen & Quirks)
├── RUNBOOK.md                          # Betrieb, Dockge-Updates, Troubleshooting, Multi-Land
├── HANDOVER.md                         # Übergabestatus, Metriken & offene next-phase-Issues
├── README.md                           # Benutzerübersicht & Dockge-Schnellstart
├── compose.yaml                        # Dockge-kompatibler Stack (zvg-webapp + zvg-scraper)
├── .env.example                        # Dokumentierte Env-Variablen-Vorlage
├── .gitignore                          # Git-Exclusions (Python, Node, /data/, .env)
├── .dockerignore                       # Build-Context-Exclusions (/data verankert für app/data/)
├── shared/
│   └── schema.sql                      # Single Source of Truth SQLite-WAL-Schema
├── scraper/
│   ├── pyproject.toml                  # Paket-/pytest-Konfiguration (zvg-scraper)
│   ├── requirements.txt                # Runtime- + Test-Abhängigkeiten (inkl. pytest)
│   ├── zvg_scraper/
│   │   ├── __init__.py
│   │   ├── config.py                   # ScraperConfig.from_env(), Default-Werte & SCHEMA_PATH-Suche
│   │   ├── classifier.py               # Objektart-Klassifizierer (6 Kategorien)
│   │   ├── parser.py                   # zvg-portal.de HTML-Parser, decode_html(), GeoServer- & Anhang-Link-Parser
│   │   ├── db.py                       # SQLite WAL, Auto-Migration, Upsert, Delta-Fingerprints, Cancellation, Cache
│   │   ├── geocoder.py                 # Nominatim-Client (≥1,05 s Rate-Limit, SHA-256-Cache, Fallback)
│   │   ├── runner.py                   # run_scrape()-Orchestrierung (Delta, Backoff, Circuit-Breaker, Heartbeat)
│   │   └── main.py                     # CLI (--once, --max-items, --max-new, --states, --log-level) & Daemon
│   └── tests/
│       ├── test_classifier.py          # Klassifizierer-Tests (25 Fälle)
│       ├── test_db.py                  # Idempotenz-, Cancellation-, Cache- & Auto-Migration-Tests
│       ├── test_geocoder.py            # Rate-Limit-, Cache-Hit- & PLZ/Ort-Fallback-Tests
│       ├── test_parser.py              # UTF-8/CP1252/Mixed-Encoding, Delta-Metadaten, GeoServer, Anhänge
│       └── test_runner.py              # Full-/Delta-/Cap-Tests, 0-Download- & 429-Circuit-Breaker-Tests
├── backend/
│   ├── __init__.py
│   ├── requirements.txt                # FastAPI, uvicorn, httpx, pydantic, pytest
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py                   # Settings / load_settings() mit allen Defaults
│   │   ├── data/
│   │   │   └── nrw_population.json     # 100 % lokale IT.NRW-Einwohnerdaten (53 Kreise/Städte) + court_to_region
│   │   ├── schemas.py                  # Pydantic-Response-Modelle (inkl. StatsResponse & OpportunityItem)
│   │   ├── db.py                       # Read-Only SQLite (mode=ro), Filter, 50/70-%-Grenzen, Doc-Stream-Targets
│   │   ├── stats.py                    # Read-Only Statistik-Aggregation, ignoreRegion/ignoreStatus & Chancen-Scoring
│   │   ├── tile_proxy.py               # OSM-Tile-Proxy (Validierung, TTL, atomares Write, STALE-Fallback)
│   │   ├── main.py                     # FastAPI-App, Privacy-/Security-Header & SPA-Fallback
│   │   └── routes/
│   │       ├── __init__.py
│   │       ├── health.py               # GET /api/health
│   │       ├── listings.py             # GET /api/listings (inkl. limit/offset & geocoded_only), /api/listings/{id}, /api/filters
│   │       ├── stats.py                # GET /api/stats (KPIs, 6 Diagramme, Chancen-Radar)
│   │       ├── documents.py            # GET /api/documents/{doc_id} (On-Demand-Stream-Proxy, 0 Disk)
│   │       ├── geocode.py              # GET /api/geocode (LRU -> Read-Only SQLite -> Nominatim)
│   │       ├── sync.py                 # GET /api/sync/status, POST /api/sync/trigger (Datei-IPC)
│   │       └── tiles.py                # GET /api/tiles/{z}/{x}/{y}.png (X-Tile-Cache: HIT|MISS|STALE)
│   └── tests/
│       ├── __init__.py
│       ├── test_api.py                 # Read-Only, fehlende DB, Filter, 50/70%, Stream/ext. URLs, /api/docs 404, SPA
│       ├── test_documents.py           # On-Demand-Stream-Proxy (PDF/JPEG-Sniff, Referer, SSRF, Error 502)
│       ├── test_geocode.py             # Lokaler Cache, PLZ-Schnitt, Nominatim-Fallback, Haversine/Radius
│       ├── test_stats.py               # /api/stats, price_mode=100|70|50, ignoreRegion/ignoreStatus, Chancen-Radar
│       ├── test_sync.py                # Datei-IPC Status, 202/409 Trigger, all_synced Tages-Reset
│       └── test_tiles.py               # Koordinaten, MISS->HIT, kein Header-Leak, STALE-Fallback
├── frontend/
│   ├── public/
│   │   ├── icon.svg                    # Eigenes ImmoHammer-SVG-Logo (Favicon & PWA-Icon, 100 % lokal)
│   │   └── manifest.webmanifest        # Lokales PWA-Webmanifest (theme_color #7c3aed)
│   ├── package.json                    # Scripts: dev, build (tsc --noEmit && vite build), preview; inkl. chart.js
│   ├── package-lock.json               # Fixierter Lockfile-Stand (npm ci)
│   ├── tsconfig.json                   # TypeScript-Konfiguration
│   ├── vite.config.ts                  # Vite-Build & Dev-Proxy /api -> http://localhost:8095
│   ├── tailwind.config.js              # Tailwind CSS 3.4 Konfiguration
│   ├── postcss.config.js               # PostCSS + Autoprefixer
│   ├── index.html                      # lang="de", no-referrer, /icon.svg, manifest.webmanifest, 0 ext. Links
│   └── src/
│       ├── main.tsx                    # React-Root
│       ├── index.css                   # Tailwind + lokale Leaflet-/MarkerCluster-CSS & Custom-Styles
│       ├── vite-env.d.ts               # Vite-Typen
│       ├── types.ts                    # TypeScript-API-Interfaces (inkl. Stats & Chancen-Radar)
│       ├── api.ts                      # Fetch-Wrapper für /api/filters, /api/listings, /api/stats, /api/sync/*
│       ├── App.tsx                     # State, Routing (/ ↔ /statistiken), 25er-Liste vs. volle Karte & Drawer
│       ├── utils/
│       │   ├── format.ts               # de-DE EUR/Datum/Dateigröße, Kategorie-Metadaten
│       │   ├── markers.ts              # Kategorien-SVG L.divIcon & Cluster-Icons
│       │   └── settings.ts             # localStorage-Settings (Defaults, Priorität Standort > Amtsgericht, Theme)
│       └── components/
│           ├── BrandLogo.tsx           # ImmoHammer-Emblem (Indigo->Fuchsia->Amber) & BrandWordmark
│           ├── Header.tsx              # Branding, Desktop-Nav (Entdecken | Statistiken), Zähler, Settings-Trigger
│           ├── MobileMenuDrawer.tsx    # Mobile Slide-over Hamburger-Menü (Liste, Karte, Statistiken, Einstellungen)
│           ├── StatsView.tsx           # Sticky Filter, 4 KPIs, 6 lokale Chart.js-Diagramme, Dark-Mode, Drilldown
│           ├── ChancenRadar.tsx        # Budget-Quick-Filter, 0–100-Score-Karten, 1-Klick-Details & Karte
│           ├── SettingsDrawer.tsx      # Einheitliches Einstellungen-Panel (Bundesland-Vorschau, Defaults, Sync, DSGVO, Theme)
│           ├── FilterBar.tsx           # Mobile-First-Filterleiste (klappbare Sekundärfilter) & einziger „Neu heute“-Quick-Filter-Pill
│           ├── ListingCard.tsx         # Listenkarte mit 50/70-%-Kompaktansicht & Auswahl-Highlight
│           ├── MapView.tsx             # Leaflet + MarkerCluster + /api/tiles/... + Legende + Sync
│           ├── DetailDrawer.tsx        # Eckdaten, 50/70-%-Grenzen, Live-Stream-Dokumente, AZ-Copy + Portal-Suche
│           └── CategoryIcon.tsx        # Lucide-Icons pro Objektart
├── docker/
│   ├── Dockerfile.webapp               # Multi-Stage (node:22-alpine -> python:3.12-slim), UID 1000
│   └── Dockerfile.scraper              # python:3.12-slim, UID 1000, inkl. shared/schema.sql
├── scripts/
│   └── dsgvo_audit.py                  # Statischer Zero-External-Request-Check auf gebaute Assets
└── docs/
    └── DSGVO_AUDIT.md                  # Nachweisdokument aus Issue #6 (54/54 Tests, Scrape, DSGVO)
```

---

## 3. Exakte CLI-Befehle

### Lokale Tests (Python — Scraper & Backend)
```bash
# Einmalig lokale Testumgebung außerhalb des Repos anlegen
python3 -m venv .venv
.venv/bin/pip install -r scraper/requirements.txt -r backend/requirements.txt

# Alle Unit- & Integrationstests ausführen (Erwartung: 75 passed)
.venv/bin/pytest -v scraper/tests backend/tests

# Einzelne Test-Suites
.venv/bin/pytest -v scraper/tests
.venv/bin/pytest -v backend/tests
```

### Frontend (TypeScript-Check, Entwicklung & Produktions-Build)
```bash
# Abhängigkeiten reproduzierbar installieren
npm --prefix frontend ci

# Typecheck + Produktions-Build (erzeugt frontend/dist/)
npm --prefix frontend run build

# Nur TypeScript-Prüfung (Lint-/Type-Gate)
npx --prefix frontend tsc --noEmit

# Lokaler Dev-Server (proxyt /api -> http://localhost:8095)
npm --prefix frontend run dev
```

*Hinweis zum Linting:* Aktuell sind keine separaten Linter (`ruff`/`eslint`) konfiguriert; Qualitätssicherung erfolgt über `tsc --noEmit`, `pytest` und `scripts/dsgvo_audit.py`.

### Manueller Scraper-Lauf (CLI)
```bash
# Im Docker-Container (empfohlen — identisch zur Produktion; Standard: max. 50 neue/Lauf, nur Zukunft)
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw --max-new 50
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw --max-items 60 --max-new 20
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw,he --log-level DEBUG

# Lokal ohne Docker (mit eigenem Datenverzeichnis)
DATA_DIR=./data PYTHONPATH=scraper .venv/bin/python -m zvg_scraper.main --once --states nw --max-items 10 --max-new 10
```

CLI-Optionen von `zvg_scraper.main` (`scraper/zvg_scraper/main.py`):
- `--once`: Einmaliger Lauf und Beenden (sonst Daemon-Modus).
- `--max-items INT`: Maximale Objekte pro Bundesland aus der Suchliste (`0` = alle; `> 0` = Testlauf **ohne** Stornierung ungesehener Objekte).
- `--max-new INT`: Maximale neue/geänderte Detailseiten pro Lauf (Standard: `SCRAPER_MAX_NEW_PER_RUN=50`, `0` = alle).
- `--states STR`: Kommagetrennte `zvg-portal.de`-Länderkürzel (überschreibt `SCRAPER_STATES`).
- `--log-level STR`: `DEBUG`, `INFO` (Standard), `WARNING`, `ERROR`.

### Docker-Build & Stack-Betrieb
```bash
docker compose config -q          # Compose-Syntax prüfen
docker compose build              # Beide Images bauen (webapp + scraper)
docker compose build zvg-scraper  # Nur Scraper neu bauen
docker compose up -d              # Stack starten
docker compose ps                 # Status & Healthchecks prüfen
docker stats --no-stream          # RAM-/CPU-Verbrauch prüfen
docker compose logs -f zvg-webapp # Logs verfolgen
docker compose down               # Stack stoppen (./data bleibt erhalten)
```

### DSGVO Zero-External-Request-Audit
```bash
# Gegen laufenden Container
docker exec -i zvg-webapp python - /app/static < scripts/dsgvo_audit.py

# Lokal gegen gebautes Bundle
python3 scripts/dsgvo_audit.py frontend/dist
```

---

## 4. Vollständige Umgebungsvariablen-Referenz

Jede Laufzeitkonstante ist dokumentiert — keine undokumentierten Magic Values.

### Stack / Host (`compose.yaml` & `.env.example`)
| Variable | Default | Verwendung |
| :--- | :--- | :--- |
| `WEBAPP_PORT` | `8095` | Host-Port für `zvg-webapp` (`-> 8080` im Container) |
| `DATA_DIR` | `./data` (Host) / `/data` (Container) | Persistentes Volume (`sqlite.db`, `docs/`, `tiles/`, `.scraper_heartbeat`) |

### `zvg-scraper` (`scraper/zvg_scraper/config.py`)
| Variable | Default | Beschreibung |
| :--- | :--- | :--- |
| `DB_PATH` | `<DATA_DIR>/sqlite.db` | Pfad zur SQLite-Datenbank |
| `SCHEMA_PATH` | Auto-Suche (`shared/schema.sql`, `/app/shared/schema.sql`) | Expliziter Pfad zu `schema.sql` |
| `SCRAPER_STATES` | `nw` | Kommagetrennte `zvg-portal.de`-Länderkürzel (dedupliziert, lowercase) |
| `SCRAPER_INTERVAL_HOURS` | `24` (min. `0.01`) | Schlafintervall im Daemon-Modus |
| `SCRAPER_RUN_ON_STARTUP` | `true` | Sofortiger Scrape bei Start (bei leerer DB wird immer sofort gescraped) |
| `SCRAPER_MAX_ITEMS` | `0` | Limit aus der Suchliste pro Bundesland (`0` = alle inkl. Cancellation) |
| `SCRAPER_MAX_NEW_PER_RUN` | `50` | Max. neue/geänderte Detailseiten pro Lauf (`0` = unbegrenzt) |
| `SCRAPER_FUTURE_ONLY` | `true` | Vergangene Termine (`termin_iso < heute`) vor Detail-Request überspringen |
| `SCRAPER_REQUEST_DELAY` | `1.2` | Basis-Pause in Sekunden zwischen `zvg-portal.de`-Requests |
| `SCRAPER_REQUEST_JITTER` | `0.4` | Zusätzlicher zufälliger Jitter (`0..jitter` s) pro Request |
| `SCRAPER_MAX_CONSECUTIVE_ERRORS` | `5` (min. `1`) | Circuit-Breaker: Abbruch nach N aufeinanderfolgenden HTTP-Fehlern |
| `SCRAPER_REQUEST_TIMEOUT` | `30` (min. `1.0`) | HTTP-Timeout in Sekunden |
| `ZVG_BASE_URL` | `https://www.zvg-portal.de` | Basis-URL für `zvg-portal.de` |
| `NOMINATIM_USER_AGENT` | `ZVG-Map-NRW/1.0 (+https://github.com/strozzi/zvg-map-nrw)` | Pflicht-User-Agent für Nominatim |
| `ZVG_USER_AGENT` | Wert von `NOMINATIM_USER_AGENT` | User-Agent für `zvg-portal.de`-Anfragen |
| `NOMINATIM_URL` | `https://nominatim.openstreetmap.org/search` | Nominatim-Such-Endpunkt (z. B. für Self-Hosting) |
| `NOMINATIM_MIN_INTERVAL` | `1.05` (min. `1.0`) | Minimale Pause in Sekunden zwischen Nominatim-Requests |

### `zvg-webapp` (`backend/app/config.py`)
| Variable | Default | Beschreibung |
| :--- | :--- | :--- |
| `DB_PATH` | `<DATA_DIR>/sqlite.db` | Read-Only SQLite-Pfad (`mode=ro`) |
| `TILES_DIR` | `<DATA_DIR>/tiles` | Disk-Cache für OSM-Kartenkacheln |
| `STATIC_DIR` | `/app/static` | Verzeichnis des gebauten Frontends |
| `OSM_TILE_URL_TEMPLATE` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Upstream-Tile-Server-URL |
| `OSM_TILE_USER_AGENT` | `ZVG-Map-NRW/1.0 (+https://github.com/strozzi/zvg-map-nrw)` | Pflicht-User-Agent für OSM-Tile-Requests |
| `TILE_CACHE_TTL_DAYS` | `30` | Cache-Lebensdauer in Tagen vor Revalidierung |
| `TILE_REQUEST_TIMEOUT` | `10.0` | Timeout in Sekunden für Upstream-Tile-Requests |

### Wichtige modulinterne Konstanten (keine Env-Vars)
- `scraper/zvg_scraper/parser.py`: `SEARCH_PATH_ALL = "/index.php?button=Suchen&all=1"`, `SEARCH_PATH_PAGED = "/index.php?button=Suchen"`, `SEARCH_REFERER_PATH = "/index.php?button=Termine+suchen"`, `_MOJIBAKE_MARKERS = ("Ã¤", "Ã¶", "Ã¼", "ÃŸ", "Ã„", "Ã–", "Ãœ", "â‚¬")`.
- `scraper/zvg_scraper/runner.py`: `_MAX_PAGINATION_PAGES = 50`, `_RETRYABLE_STATUS_CODES = {429, 502, 503, 504}`, `_BACKOFF_SCHEDULE_SECONDS = (2.0, 5.0, 12.0)`.
- `backend/app/tile_proxy.py`: `MAX_ZOOM = 19`, `PNG_MAGIC = b"\x89PNG\r\n\x1a\n"`.
- `compose.yaml`: Scraper-Healthcheck akzeptiert `.scraper_heartbeat` bis `(SCRAPER_INTERVAL_HOURS + 2) * 3600` Sekunden Alter.

---

## 5. Verbindliche Regeln & Constraints (NICHT brechen!)

1. **DSGVO / Zero External Requests im Browser:**
   - Keine CDNs, keine Google Fonts, keine externen `<script>`/`<link>`/`<img>`-URLs, keine direkten `tile.openstreetmap.org`-Aufrufe aus dem Frontend.
   - `scripts/dsgvo_audit.py` **muss** nach jeder Frontend-Änderung `PASS` liefern.
   - Externe Links (z. B. `zvg-portal.de`) dürfen nur passiv zum manuellen Klick (`target="_blank" rel="noopener noreferrer"`) eingebunden werden.
2. **Embedded-Device-Ressourcenlimits:**
   - **Kein Headless-Browser** (kein Playwright, Chromium, Puppeteer, Selenium).
   - `zvg-webapp` läuft mit `uvicorn --workers 1`, `mem_limit: 256m`, `cpus: 0.50`.
   - `zvg-scraper` schläft zwischen den Läufen (`mem_limit: 256m`, `cpus: 0.50`).
   - Beide Container laufen als Non-Root UID/GID `1000` mit `no-new-privileges:true`.
3. **Datenintegrität, SQLite & Idempotenz:**
   - Schema-Änderungen **ausschließlich** in `shared/schema.sql` (Single Source of Truth).
   - `zvg-webapp` darf SQLite **niemals** schreibend öffnen (strikt `file:...?mode=ro`).
   - Primärschlüssel bleibt `<land_abk>:<zvg_id>` (z. B. `nw:169365`).
   - Nicht mehr gelistete Termine werden **nur** bei `max_items == 0` auf `status = 'cancelled'` gesetzt — niemals blind löschen.
   - `upsert_listing()` darf gültige `lat`/`lon`-Koordinaten nicht überschreiben, solange die normalisierte Adresse unverändert ist.
4. **Datensparsamkeit:** Keine Erfassung oder Anzeige personenbezogener Schuldnerdaten.
5. **Dokumentations- & GitHub-Qualitätsregel:**
   - **Jede** größere Änderung und **jeder PR** muss die betroffenen Dokumentationsdateien (`AGENTS.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `RUNBOOK.md`, `HANDOVER.md`) **im selben Commit** mitaktualisieren.
   - **Keine undokumentierten Skripte, Umgebungsvariablen oder Magic Values.**
   - Workflow: GitHub-Issue → Feature-Branch (`feat/issue-<nr>-<slug>` bzw. `fix/...`, `docs/...`, `chore/...`) → Conventional Commits → PR mit `Closes #<nr>` → Review & grüne Tests → Squash-Merge nach `main`.
6. **Immer vollständig abnahme- und übergabereif halten (verbindlich):**
   - `main` darf **niemals** in einem halbfertigen oder ungetesteten Zustand hinterlassen werden.
   - Vor jedem Abschluss/Merge müssen erfüllt sein: alle `pytest`-Tests grün, `scripts/dsgvo_audit.py` (`PASS`), `docker compose config -q` valide, Container `healthy` und Handover-Doku vollständig synchron.

---

## 6. Multi-Agenten-Zusammenarbeit (Hermes Agent + Antigravity / `agy`)

- **GitHub als Single Source of Truth:** Alle Aufgaben laufen über GitHub Issues (`strozzi/zvg-map-nrw`) mit klaren Agenten-Labels:
  - `agent:hermes` — Tickets für **Hermes Agent** (z. B. Betriebsaufgaben, kleinere isolierte Features).
  - `agent:agy` — Tickets für **Antigravity (`agy`)** (z. B. Architektur-/Fullstack-Features, Cross-Reviews).
- **Trennung Produktion vs. Entwicklung:**
  - `/opt/stacks/zvg-map-nrw` bleibt das **reine Produktiv-Verzeichnis** (dort nach PR-Merge nur `git pull --ff-only && docker compose up -d --build`).
  - Für Code-Änderungen nutzt **Hermes** einen **separaten Dev-Klon** (z. B. `~/dev/zvg-map-nrw`) und niemals direkt das laufende Stack-Verzeichnis.
- **Branch- & Cross-Review-Pflicht:**
  - Nie direkt auf `main` committen: immer Feature-Branch (`feat/issue-<nr>-<slug>` / `fix/...`) + PR mit `Closes #<nr>`.
  - Ein Agent implementiert im PR, der andere (oder der QA-Check) prüft Diff, `pytest`, `tsc --noEmit` und `scripts/dsgvo_audit.py` und führt den Squash-Merge durch.
  - Einstieg für Hermes: *„Lies zuerst `AGENTS.md`, `HANDOVER.md` und Issue `#<nr>` und halte dich an alle Regeln.“*
