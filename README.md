# ZVG-Map NRW

Ressourcenschonende, **DSGVO-konforme** Webapplikation zur Karten- und Listendarstellung von Zwangsversteigerungen in Nordrhein-Westfalen (erweiterbar auf weitere Bundesländer via `SCRAPER_STATES`).

## Highlights
- **100 % Lokal / 0 externe Browser-Requests:** Alle Assets (Tailwind CSS, Leaflet, MarkerCluster, Icons) werden lokal gebündelt; OpenStreetMap-Kartenkacheln laufen ausschließlich über den eigenen serverseitigen Tile-Proxy mit Disk-Cache (`/api/tiles/{z}/{x}/{y}.png`).
- **Strikte Trennung Scraper vs. Webapp:** `zvg-scraper` läuft ressourcenschonend ohne Headless-Browser (nur `httpx` + `BeautifulSoup`/`lxml`), `zvg-webapp` greift nur lesend (`mode=ro`) auf SQLite und Dokumente zu.
- **HP t640 / Dockge-ready:** Geringer RAM-Verbrauch mit klaren `mem_limit`- und `cpus`-Vorgaben sowie persistentem Volume (`/data`).
- **Vollständige Dokumentation:** Siehe [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Schnellstart (Dockge / Docker Compose)

*(Wird in Issue #5 mit finaler `compose.yaml` und Multi-Stage-Dockerfiles vervollständigt.)*

```bash
cp .env.example .env
docker compose up -d --build
```
