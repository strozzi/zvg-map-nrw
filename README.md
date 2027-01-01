# ZVG-Map NRW

Ressourcenschonende, **DSGVO-konforme** Webapplikation zur Karten- und Listendarstellung von Zwangsversteigerungen in Nordrhein-Westfalen (modular erweiterbar auf weitere Bundesländer via `SCRAPER_STATES`).

## Highlights
- **100 % Lokal / 0 externe Browser-Requests:** Alle Assets (Tailwind CSS, Leaflet, MarkerCluster, Icons) werden beim Docker-Build lokal gebündelt; OpenStreetMap-Kartenkacheln laufen ausschließlich über den eigenen serverseitigen Tile-Proxy mit Disk-Cache (`/api/tiles/{z}/{x}/{y}.png`).
- **Strikte Trennung Scraper vs. Webapp:** `zvg-scraper` läuft ressourcenschonend ohne Headless-Browser (nur `httpx` + `BeautifulSoup`/`lxml`), `zvg-webapp` greift nur lesend (`mode=ro`) auf SQLite und Dokumente zu.
- **Embedded-Device- & Dockge-ready:** Zwei schlanke Non-Root-Container (UID/GID `1000`) mit je `mem_limit: 256m`, `cpus: 0.50`, Healthchecks, Log-Rotation (`10m × 3`) und persistentem Volume (`/data`).
- **Agent-Handover & Dokumentation:**
  - [`AGENTS.md`](AGENTS.md) — Einstiegspunkt für Folge-Agenten (**Hermes Agent**), CLI-Befehle, Env-Variablen & Regeln
  - [`ARCHITECTURE.md`](ARCHITECTURE.md) — Systemarchitektur, SQLite-Schema & REST-API-Vertrag
  - [`DECISIONS.md`](DECISIONS.md) — ADR-Log inkl. aller `zvg-portal.de`-Eigenheiten
  - [`RUNBOOK.md`](RUNBOOK.md) — Dockge-Deployment, Troubleshooting & Bundesland-Erweiterung
  - [`HANDOVER.md`](HANDOVER.md) — Abschluss-Status, Verifizierungsmetriken & `next-phase`-Issues
  - [`docs/DSGVO_AUDIT.md`](docs/DSGVO_AUDIT.md) — DSGVO- & Zero-External-Request-Auditbericht

## Deployment auf einem Embedded Device (Dockge / Docker Compose)

### 1. Repository & Stack anlegen

```bash
git clone https://github.com/strozzi/zvg-map-nrw.git /opt/stacks/zvg-map-nrw
cd /opt/stacks/zvg-map-nrw
cp .env.example .env
```

In **Dockge** erscheint der Stack automatisch unter `zvg-map-nrw`, sofern `/opt/stacks` dein konfiguriertes Dockge-Stacks-Verzeichnis ist (alternativ per „+ Compose“ die `compose.yaml` und `.env` einfügen).

### 2. Datenverzeichnis & UID-1000-Berechtigungen

Beide Container laufen aus Sicherheitsgründen als Non-Root-User (`1000:1000`). Falls dein Host-Benutzer eine andere UID hat, vor dem ersten Start die Verzeichnisse anlegen und zuweisen:

```bash
mkdir -p data/tiles
chown -R 1000:1000 data
```

*(Dokumente/PDFs/Fotos werden nicht lokal heruntergeladen, sondern ausschließlich als externe Links zu `zvg-portal.de` gespeichert.)*

### 3. `.env` konfigurieren

| Variable | Standard | Beschreibung |
| --- | --- | --- |
| `WEBAPP_PORT` | `8095` | Host-Port der Webapplikation (bei Konflikt in `.env` anpassen) |
| `DATA_DIR` | `./data` | Persistentes Host-Verzeichnis für `sqlite.db`, PDFs/Fotos und Tile-Cache |
| `SCRAPER_STATES` | `nw` | Kommagetrennte `zvg-portal.de`-Bundeslandkürzel (z. B. `nw,he,rp,by`) |
| `SCRAPER_INTERVAL_HOURS` | `24` | Scrape-Intervall in Stunden |
| `SCRAPER_RUN_ON_STARTUP` | `true` | Sofortiger Scrape-Lauf beim Container-Start |
| `SCRAPER_MAX_ITEMS` | `0` | Limit aus der Suchliste pro Bundesland (`0` = alle prüfen) |
| `SCRAPER_MAX_NEW_PER_RUN` | `50` | Max. neue/geänderte Detailseiten pro Lauf (`0` = unbegrenzt) |
| `SCRAPER_FUTURE_ONLY` | `true` | Nur zukünftige Termine ab heute abrufen |
| `SCRAPER_REQUEST_DELAY` | `1.2` | Basis-Pause zwischen HTTP-Requests an `zvg-portal.de` in Sekunden |
| `SCRAPER_REQUEST_JITTER` | `0.4` | Zusätzlicher zufälliger Jitter (`0..jitter` s) pro Request |
| `SCRAPER_MAX_CONSECUTIVE_ERRORS` | `5` | Circuit-Breaker nach N aufeinanderfolgenden HTTP-Fehlern |
| `NOMINATIM_USER_AGENT` | `ZVG-Map-NRW/1.0 (...)` | Aussagekräftiger User-Agent für Nominatim (1 req/s Rate-Limit) |
| `OSM_TILE_USER_AGENT` | `ZVG-Map-NRW/1.0 (...)` | Aussagekräftiger User-Agent für den serverseitigen OSM-Tile-Proxy |
| `TILE_CACHE_TTL_DAYS` | `30` | Gültigkeitsdauer gecachter Kartenkacheln in Tagen |

### 4. Stack bauen & starten

```bash
docker compose up -d --build
docker compose ps
```

- Web-UI: `http://<host-ip>:8095`
- Health-Endpoint: `http://<host-ip>:8095/api/health`
- Scraper-Logs: `docker compose logs -f zvg-scraper`

## Betrieb & Wartung

### Manueller Scrape-Lauf

Im laufenden Stack:

```bash
docker compose exec zvg-scraper python -m zvg_scraper.main --once
```

Testlauf mit begrenzter Objektzahl (ohne bestehende Einträge als `cancelled` zu markieren):

```bash
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --max-items 10
```

### Weitere Bundesländer aktivieren

Ohne Code- oder Schema-Änderung in der `.env` anpassen und den Scraper neu starten:

```env
SCRAPER_STATES=nw,he,rp
```

```bash
docker compose up -d zvg-scraper
```

### Backup & Wiederherstellung von `./data`

Für ein konsistentes Backup der SQLite-Datenbank im WAL-Modus (plus PDFs/Fotos; den regenerierbaren `tiles/`-Cache kannst du optional auslassen):

```bash
docker compose stop zvg-scraper
tar --exclude='data/tiles' -czf "zvg-backup-$(date +%F).tar.gz" data/
docker compose start zvg-scraper
```

Alternativ lässt sich die SQLite-Datenbank im laufenden Betrieb per `sqlite3 data/sqlite.db ".backup '/pfad/backup.db'"` sichern.

### Update

```bash
git pull
docker compose up -d --build
```
