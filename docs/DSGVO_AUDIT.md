# DSGVO- & QA-Audit-Bericht — ZVG-Map NRW

**Datum:** 01.01.2027  
**Geprüfter Stand:** Branch `feat/issue-6-qa-dsgvo-audit` (inkl. Fixes für `zvg-portal.de` `Referer` & Mixed-Encoding)  
**Umgebung:** Docker Compose Stack (`zvg-webapp:local` 239 MB, `zvg-scraper:local` 203 MB, Non-Root UID 1000)

---

## 1. Automatisierte Tests

| Suite | Ergebnis | Details |
| :--- | :--- | :--- |
| `scraper/tests` (inkl. neuer Regressionstests für `Referer`, `b"error"`-Ablehnung & Mixed-Encoding) | **42 / 42 passed** | Parser, Klassifizierer, DB-Idempotenz/Cancellation, Nominatim-Cache & Rate-Limit, Downloader, Runner |
| `backend/tests` | **12 / 12 passed** | Read-Only SQLite (`mode=ro`), Filter, 50%/70%-Wertgrenzen, Path-Traversal-/Symlink-Schutz, OSM-Tile-Proxy (`MISS`→`HIT`, kein Header-Leak) |
| **Gesamt** | **54 / 54 passed** | Laufzeit: ~4,4 s (`pytest`) |

---

## 2. Realer NRW-Scraper-Testlauf & Idempotenz-Nachweis

Kommando:
```bash
docker compose run --rm zvg-scraper python -m zvg_scraper.main --once --states nw --max-items 60
```

| Lauf | Zweck | Gefunden | Neu (`inserted`) | Aktualisiert (`updated`) | Aufgehoben | Dokumente geladen | Geocoded OK | Nominatim-Calls |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| #1 | Erstlauf (mit `Referer`-Fix) | 60 | 60 | 0 | 0 | 209 | 46 | aktiv (≥1,05 s/Req) |
| #2 | Nach Mixed-Encoding-Fix (`decode_html`) | 60 | 0 | 60 | 0 | **0** | 40 (re-geocoded) | nur korrigierte Umlaut-Adressen |
| #3 | **Reiner Idempotenz-Nachweis** | 60 | **0** | **60** | 0 | **0** | **0** | **0** |

### Endbestand in `./data` (`143 MB` gesamt)
- **Objekte in `sqlite.db`:** `60` (alle `active`, **0 Mojibake-Reste**)
- **Geokodierte Quote:** **`60 / 60` (`100,0 %`)**, `0` fehlgeschlagen
- **Geocode-Cache-Einträge:** `131`
- **Amtsgerichte abgedeckt:** `41`
- **Kategorien:** `einfamilienhaus` (21), `eigentumswohnung` (16), `gewerbe` (10), `mehrfamilienhaus` (10), `sonstiges` (2), `grundstueck` (1)
- **Wertbereich:** `5.600,00 €` – `1.190.000,00 €`
- **Lokal gespeicherte Dokumente:** `209` (`138,94 MB`) — `71` Gutachten, `68` Bekanntmachungen, `38` Exposés, `32` Objektfotos

### Im Echtbetrieb behobene `zvg-portal.de`-Eigenheiten
1. **`Referer`-Pflicht:** `showZvg` und `showAnhang` liefern ohne `Referer`-Header einen 5-Byte-Body `error` (HTTP 200). Behoben in `scraper/zvg_scraper/runner.py` und `scraper/zvg_scraper/downloader.py` (inkl. Ablehnung von `b"error"`).
2. **Mixed-Encoding:** Einzelne Detailseiten enthalten ein einzelnes ISO-8859-1-Byte im `<meta>`-Header (`L\xe4nder`), während der Body UTF-8 ist. Behoben in `scraper/zvg_scraper/parser.py` (`decode_html`), wodurch die Geokodierquote von **76,7 %** auf **100,0 %** stieg.

---

## 3. Live-API-, Dokumenten- & Tile-Proxy-Prüfung

- `GET /api/health` → `HTTP 200` (`{"status":"ok","db_ready":true,"listing_count":60,"docs_dir_exists":true}`)
- `GET /api/filters` → `HTTP 200` (41 Amtsgerichte, 6 Kategorien, Wertbereich & letzter Scrape-Lauf)
- `GET /api/listings?kategorie=einfamilienhaus&status=active` → `HTTP 200` (`total: 21`, `geocoded_count: 21`, `nw:169043`: Verkehrswert `1.190.000 €`, 50%-Grenze `595.000 €`, 70%-Grenze `833.000 €`)
- `GET /api/docs/nw_169365/381617_anhang_381617.pdf` → `HTTP 200`, `Content-Type: application/pdf`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`
- Path-Traversal-Test (`/api/docs/nw_169365/..%2f..%2fsqlite.db`) → `HTTP 404` (abgewiesen)
- **OSM-Tile-Proxy** (`/api/tiles/8/133/85.png`):
  - Request 1 (mit Test-Headern `X-Forwarded-For` & `Cookie`): `HTTP 200`, `x-tile-cache: MISS`, `referrer-policy: no-referrer`, `x-content-type-options: nosniff`
  - Request 2: `HTTP 200`, **`x-tile-cache: HIT`** (`data/tiles/8/133/85.png`, `54.743 Bytes`)

---

## 4. DSGVO & Zero-External-Request-Audit

### A. Statische Bundle-Prüfung (`scripts/dsgvo_audit.py`)
Ausgeführt auf `/app/static` im laufenden `zvg-webapp`-Container:
- **Ergebnis:** **PASS — 0 externe Browser-Subressourcen**
- Keine CDNs, keine Google Fonts, keine externen `<script>`/`<link>`/`<img>`-Tags, keine direkten `tile.openstreetmap.org`-URLs, keine Tracker.
- Nur harmlose W3C-XML-Namespaces, React-Error-Decoder-Konstanten, deaktivierter Leaflet-Prefix-String und der lokale Tile-Proxy `/api/tiles/{z}/{x}/{y}.png`.

### B. Live-Browser-Verifikation (`http://localhost:8080`)
- Initialer Load (`60` Objekte, `60` auf Karte, `12/12` sichtbare Kartenkacheln über `/api/tiles/7/.../*.png`).
- **Externe Assets im DOM/HTML:** **`0`** (`externalAssetCount: 0`, `externalUrlsInHtml: []`).
- **Konsolenfehler:** **`0`**.
- **Detail-Drawer geprüft:** `AG Viersen · 0022 K 0018/ 2024` — Verkehrswert `439.000 €`, 50%-Grenze `219.500 €`, 70%-Grenze `307.300 €`, 3 lokale PDFs (`/api/docs/...`), passiver Link zur Originalquelle auf `zvg-portal.de` (öffnet sich erst bei Klick).
- **Filtertest geprüft:** Chip `Einfamilienhaus 21` aktualisierte Header (`21 Treffer`, `21 auf Karte`), Liste (`21` Karten) und Karte (`10` Marker/Cluster mit Summe `21`) synchron.
- **Hinweis zur Browser-Sandbox:** `page.evaluate` / `page.networkRequests()` sind in der isolierten Webview-Sandbox nicht freigeschaltet; die Zero-External-Request-Aussage stützt sich daher kombinierend auf die vollständige statische Bundle-Analyse (`scripts/dsgvo_audit.py`) und die Live-DOM-/HTML-/Tile-Prüfung im Browser (`0` externe Assets, `0` Konsolenfehler).

### C. Datensparsamkeit
- Es werden keine personenbezogenen Schuldnerdaten extrahiert, gespeichert oder angezeigt.
- Alle Dokumente und Kartenkacheln liegen lokal auf dem Embedded Device (`/data`).

---

## 5. Ressourcenverbrauch im Betrieb (Embedded Device)

| Container | Status | RAM-Verbrauch / Limit | CPU (Idle) |
| :--- | :--- | :--- | :--- |
| `zvg-webapp` | `healthy` | **58,46 MiB / 256 MiB** (22,84 %) | 0,17 % |
| `zvg-scraper` | `healthy` | **21,63 MiB / 256 MiB** (8,45 %) | idle / schlafend |
| **Gesamt** | **healthy** | **~80 MiB / 512 MiB** | **< 1 %** |
