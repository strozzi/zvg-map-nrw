# HANDOVER.md — Abschluss-Status & Übergabe an Hermes Agent

**Stand:** 02.01.2027  
**Repository:** [strozzi/zvg-map-nrw](https://github.com/strozzi/zvg-map-nrw) (`main`)  
**Übergabe-Ticket:** [#13](https://github.com/strozzi/zvg-map-nrw/issues/13)

---

## 1. Abgeschlossene Features (Issues #1–#6, PRs #7–#12)

Alle Kernanforderungen des Master-Prompts wurden im strikten Issue-/Branch-/PR-/Review-Workflow umgesetzt und nach `main` gemerged:

| Issue | Status | PR | Inhalt |
| :---: | :---: | :---: | :--- |
| [#1](https://github.com/strozzi/zvg-map-nrw/issues/1) | `CLOSED` | [#7](https://github.com/strozzi/zvg-map-nrw/pull/7) | Architektur (`ARCHITECTURE.md`), SQLite-WAL-Schema (`shared/schema.sql`), REST-API-Vertrag, `.gitignore`, `.env.example` |
| [#2](https://github.com/strozzi/zvg-map-nrw/issues/2) | `CLOSED` | [#10](https://github.com/strozzi/zvg-map-nrw/pull/10) | NRW-Scraper (`httpx` + `BeautifulSoup`/`lxml`, kein Headless-Browser), Objektart-Klassifizierer, SQLite-Persistenz (Idempotenz/Cancellation), Nominatim-Geocoder (Rate-Limit & Cache), Dokumenten-Downloader, CLI & Intervall-Daemon |
| [#3](https://github.com/strozzi/zvg-map-nrw/issues/3) | `CLOSED` | [#8](https://github.com/strozzi/zvg-map-nrw/pull/8) | FastAPI REST-API, Read-Only SQLite (`mode=ro`), Path-Traversal-/Symlink-sicherer Dokumenten-Server, DSGVO-OSM-Tile-Proxy (Disk-Cache, TTL, `STALE`-Fallback, kein Header-Leak), Static-Serving + Privacy-Header |
| [#4](https://github.com/strozzi/zvg-map-nrw/issues/4) | `CLOSED` | [#9](https://github.com/strozzi/zvg-map-nrw/pull/9) | Moderne React-18/Tailwind/Leaflet-Split-View-Webapp (100 % lokal gebündelt), Marker-Clustering, objektspezifische SVG-Icons, kombinierbare Echtzeit-Filter, bidirektionale Listen-/Karten-Sync, Detail-Drawer mit 50/70-%-Grenzen & lokalen Dokumenten |
| [#5](https://github.com/strozzi/zvg-map-nrw/issues/5) | `CLOSED` | [#11](https://github.com/strozzi/zvg-map-nrw/pull/11) | Multi-Stage-Dockerfiles (`zvg-webapp` 239 MB, `zvg-scraper` 203 MB, Non-Root UID `1000`), Dockge-kompatible `compose.yaml` mit Embedded-Device-Limits (`mem_limit: 256m`, `cpus: 0.50`), Healthchecks & `README.md` |
| [#6](https://github.com/strozzi/zvg-map-nrw/issues/6) | `CLOSED` | [#12](https://github.com/strozzi/zvg-map-nrw/pull/12) | Realer NRW-Testlauf, Idempotenz-Beweis, `Referer`- & Mixed-Encoding-Fixes (`parser.py`, `runner.py`, `downloader.py`), Regressionstests, `scripts/dsgvo_audit.py` & `docs/DSGVO_AUDIT.md` |
| [#13](https://github.com/strozzi/zvg-map-nrw/issues/13) | `CLOSED` | [#18](https://github.com/strozzi/zvg-map-nrw/pull/18) | Agent-to-Agent-Handover-Doku für Hermes Agent (`AGENTS.md`, `DECISIONS.md`, `RUNBOOK.md`, `HANDOVER.md`) |
| [#19](https://github.com/strozzi/zvg-map-nrw/issues/19) | `CLOSED` | [#20](https://github.com/strozzi/zvg-map-nrw/pull/20) | Schonendes Delta-Scraping: Nur zukünftige Termine, Vorab-Diff gegen SQLite (`0` Detail-GETs bei unveränderten Objekten), max. `50` neue/Lauf, Delay `1,2 s` + Jitter `0,4 s`, Backoff & Circuit-Breaker |
| [#21](https://github.com/strozzi/zvg-map-nrw/issues/21) | `CLOSED` | [#22](https://github.com/strozzi/zvg-map-nrw/pull/22) | Standard-Host-Port auf `8095` umgestellt (Konfliktvermeidung mit `8080`), Port-Check-Anleitung in `RUNBOOK.md` & permanente Regel „immer vollständig abnahme- und übergabereif halten“ in `AGENTS.md` |
| [#23](https://github.com/strozzi/zvg-map-nrw/issues/23) | `CLOSED` | [#24](https://github.com/strozzi/zvg-map-nrw/pull/24) | Keine lokalen Dokument-Downloads mehr (ADR-012): Nur externe Hyperlinks zu `zvg-portal.de` in SQLite (`external_url`, `size_label`, `docs_indexed`), automatische DB-Migration, `/api/docs` entfernt, passive Links + AZ-Kopierbutton im `DetailDrawer` |
| [#25](https://github.com/strozzi/zvg-map-nrw/issues/25) | `CLOSED` | [#26](https://github.com/strozzi/zvg-map-nrw/pull/26) | Hardware-spezifische Referenzen entfernt und durch generisches `Embedded Device` / `<host-ip>` ersetzt |
| [#27](https://github.com/strozzi/zvg-map-nrw/issues/27) | `CLOSED` | [#28](https://github.com/strozzi/zvg-map-nrw/pull/28) | Zustandsloser On-Demand-Stream-Proxy `GET /api/documents/{doc_id}` (setzt `Referer` serverseitig, 0 Disk-Speicherung, SSRF-Guard, Magic-Byte-Sniffing) + überarbeiteter `DetailDrawer`-Footer (AZ-Copy + Portal-Suche) |
| [#30](https://github.com/strozzi/zvg-map-nrw/issues/30) | `CLOSED` | [#31](https://github.com/strozzi/zvg-map-nrw/pull/31) | DSGVO-Standortsuche (`GET /api/geocode`, Read-Only SQLite + LRU + serverseitiger Nominatim-Fallback), Haversine-Sortierung (`distance_asc`/`distance_desc`), Umkreisfilter (`max_km`), Distanz-Badge, Standort-Pin & `L.circle` auf Karte sowie Multi-Agenten-Workflow in `AGENTS.md` |
| [#33](https://github.com/strozzi/zvg-map-nrw/issues/33) | `CLOSED` | [#34](https://github.com/strozzi/zvg-map-nrw/pull/34) | Entfernungssortierung bei PLZ ohne Treffer (Auto-Clear von PLZ-`q`, 1-Klick-Leerzustands-Aktionen, klarere Platzhalter, `NOMINATIM_USER_AGENT` in `compose.yaml`) & 25er Infinite-Scroll-Pagination (`limit`/`offset`/`has_more`) |
| [#35](https://github.com/strozzi/zvg-map-nrw/issues/35) | `CLOSED` | [#36](https://github.com/strozzi/zvg-map-nrw/pull/36) | Benachrichtigung & 1-Klick-Filter für heute neu eingelesene Auktionen (`new_today`, `is_new_today`, `new_today_count`, interaktive Header-Pill, Hinweis-Karte, `NEU`-Badge & 60s-Polling) |
| [#38](https://github.com/strozzi/zvg-map-nrw/issues/38) | `CLOSED` | [#39](https://github.com/strozzi/zvg-map-nrw/pull/39) | Settings-Menü zum manuellen Sync der nächsten 50 Auktionen (Datei-IPC `/data/.sync_status.json` & `.sync_trigger.json`, `GET /api/sync/status`, `POST /api/sync/trigger`, automatisch ausgegraut bei `all_synced` / laufendem Sync) |
| [#40](https://github.com/strozzi/zvg-map-nrw/issues/40) | `CLOSED` | [#41](https://github.com/strozzi/zvg-map-nrw/pull/41) | „Neue Auktionen heute“-Toggle dedupliziert (einziger sticky Quick-Filter-Pill an Position #1 in `FilterBar.tsx`) & Mobile-First-Optimierung von `Header.tsx`, `FilterBar.tsx` und `App.tsx` |
| [#42](https://github.com/strozzi/zvg-map-nrw/issues/42) | `CLOSED` | [#43](https://github.com/strozzi/zvg-map-nrw/pull/43) | Alle gefilterten geokodierten Auktionen auf der Karte laden (`GET /api/listings?geocoded_only=true`, 25er-Pagination nur für Listenansicht, verzögertes `fitBounds` auf Mobil-Tab-Wechsel) |
| [#44](https://github.com/strozzi/zvg-map-nrw/issues/44) | `CLOSED` | [#45](https://github.com/strozzi/zvg-map-nrw/pull/45) | Einheitliches `SettingsDrawer`-Menü mit allen 10 lokalen Voreinstellungen (Standard-Amtsgerichte, Standard-Standort [überschreibt Amtsgerichte], Objektarten, Budget, Status/Sort, Mobil-Defaults, Reset-Verhalten, integrierter Sync, Werkseinstellungen, Hell/Dunkel/System-Modus) |
| [#46](https://github.com/strozzi/zvg-map-nrw/issues/46) | `CLOSED` | [#47](https://github.com/strozzi/zvg-map-nrw/pull/47) | UI-Rebranding auf **ImmoHammer** (`Gavel`-Icon, `<title>`, neutrale bundesweite Labels) & ausgegraute `Bundesland`-Auswahl (`Nordrhein-Westfalen (NRW)`) in `SettingsDrawer.tsx` |
| [#48](https://github.com/strozzi/zvg-map-nrw/issues/48) | `CLOSED` | [#50](https://github.com/strozzi/zvg-map-nrw/pull/50) | Lebendiges **ImmoHammer**-Branding: Custom-SVG-Logo (`BrandLogo.tsx`, Indigo→Fuchsia→Amber), lokales Favicon/PWA-Manifest (`/icon.svg`, `/manifest.webmanifest`), Gradient-Cluster, Kategorie-Akzentleisten & Empty-State-SVG |
| [#51](https://github.com/strozzi/zvg-map-nrw/issues/51) | `CLOSED` | [#52](https://github.com/strozzi/zvg-map-nrw/pull/52) | **Epic #49 (1/3):** `GET /api/stats` (Read-Only `mode=ro`), lokale IT.NRW-Einwohnerdaten (`backend/app/data/nrw_population.json`, 53 Kreise/Städte), `ignoreRegion`/`ignoreStatus`, `price_mode=100\|70\|50` & Chancen-Radar-Scoring (`backend/tests/test_stats.py`) |
| [#53](https://github.com/strozzi/zvg-map-nrw/issues/53) | `CLOSED` | [#54](https://github.com/strozzi/zvg-map-nrw/pull/54) | **Epic #49 (2/3):** Lokales, tree-shaken `chart.js` (0 CDNs), `MobileBottomNav.tsx` (`Liste` · `Karte` · `Statistik`), Desktop-Nav (`Entdecken` \| `Statistiken`), `StatsView.tsx` (Sticky Filter, 4 KPIs, 6 gleich hohe Dark-Mode-Diagramme, Drilldown) & `/statistiken`-Routing |
| [#55](https://github.com/strozzi/zvg-map-nrw/issues/55) / [#49](https://github.com/strozzi/zvg-map-nrw/issues/49) | `CLOSED` | [#56](https://github.com/strozzi/zvg-map-nrw/pull/56) | **Epic #49 (3/3):** `ChancenRadar.tsx` (Budget-Quick-Filter `Alle`/`≤ 150 T€`/`≤ 250 T€`/`≤ 400 T€`, 0–100-Score, Rabatt vs. Peer-Median, Reason-Pills, 1-Klick-Details & Karte, Disclaimer) & Doku-Update |
| [#57](https://github.com/strozzi/zvg-map-nrw/issues/57) | `CLOSED` | [#61](https://github.com/strozzi/zvg-map-nrw/pull/61) | iPhone 16 / iOS Safari Bottom-Navigation-Fix (`100dvh`, `viewport-fit=cover`, Safe-Area-Padding & Kontrast) |
| [#58](https://github.com/strozzi/zvg-map-nrw/issues/58) | `CLOSED` | [#62](https://github.com/strozzi/zvg-map-nrw/pull/62) | Mobile-Ansicht für Nicht-Techniker vereinfacht (`Schätzwert`-Label, `Ohne Koord.`/`50%/70%`/`AG/AZ` auf Mobil ausgeblendet, klare Filterlabels) |
| [#59](https://github.com/strozzi/zvg-map-nrw/issues/59) | `CLOSED` | [#63](https://github.com/strozzi/zvg-map-nrw/pull/63) | Desktop-Übersicht entschlackt (ruhiger Header mit `N Angebote` & `Objekte & Karte`, 4 klare Hauptfilter + `Mehr Filter`-Panel) |
| [#60](https://github.com/strozzi/zvg-map-nrw/issues/60) | `CLOSED` | [#64](https://github.com/strozzi/zvg-map-nrw/pull/64) | Alltagssprache & Info-Erklärungen (`DetailDrawer` & `StatsView`), 6 Detail-Diagramme auf Mobil einklappbar |
| [#65](https://github.com/strozzi/zvg-map-nrw/issues/65) | `CLOSED` | [#68](https://github.com/strozzi/zvg-map-nrw/pull/68) | `MobileBottomNav` entfernt, durch Slide-over Hamburger-Menü (`MobileMenuDrawer.tsx` mit Liste, Karte, Statistiken & Einstellungen) ersetzt (kein iOS-Safari-Überlapp) |
| [#67](https://github.com/strozzi/zvg-map-nrw/issues/67) | `CLOSED` | *aktueller PR* | Alle „Scraping“- & Technik-Sync-Begriffe aus Menüs & UI-Texten entfernt (`SettingsDrawer.tsx`, `Header.tsx`) |

---

## 2. Exakter Verifizierungsstatus

### Automatisierte Tests
- **Gesamt:** **75 / 75 `pytest`-Tests grün** (`scraper/tests`: 42 passed, `backend/tests`: 33 passed inkl. 5 neuer `test_stats.py`-Tests).
- **Frontend-Build:** `tsc --noEmit && vite build` fehlerfrei (inkl. lokal gebündeltem `chart.js`).

### Letzter erfolgreicher NRW-Scrape & Delta-Scraping-Nachweis
- **Voll-Import-Stichprobe (60 NRW-Objekte, 41 Amtsgerichte, Wertbereich `5.600 € – 1.190.000 €`):**
  - Kategorie-Verteilung: `einfamilienhaus` (21), `eigentumswohnung` (16), `gewerbe` (10), `mehrfamilienhaus` (10), `sonstiges` (2), `grundstueck` (1)
  - **Geokodierquote:** **60 / 60 (`100,0 %`)**, `0` fehlgeschlagen, **0 Mojibake-Reste**, `131` Einträge in `geocode_cache`
  - **Speicherbedarf `./data` (ohne lokale Dokument-Downloads):** **`3,4 MB`** *(vorher 143 MB — **–97,6 %**!)*
- **Live Delta-Scraping- & Migrations-Nachweis (Lauf #6, `--max-items 60 --max-new 50`):**
  - Bestehende `data/sqlite.db` automatisch auf `external_url`/`size_label`/`docs_indexed` migriert
  - `data/docs/` existiert nicht (`0` lokale Dateien), `GET /api/docs/...` → `HTTP 404`
  - `GET /api/listings/nw:169365` liefert `3` direkte `zvg-portal.de`-Links (`bekanntmachung 74.36 kB`, `expose 278.83 kB`, `gutachten 258.84 kB`)
  - `items_skipped_unchanged: 60`, **`1` Search-POST, `0` Detail-GETs, `0` Doc-GETs, `0` Nominatim-Requests**

### DSGVO- & Security-Check
- **`scripts/dsgvo_audit.py` (`/app/static`):** **PASS — 0 externe Browser-Subressourcen** (keine CDNs, Google Fonts, direkten OSM-Tile-URLs oder Tracker; nicht-laufzeitrelevante MIT-Lizenzbanner von `chart.js` und `@kurkle/color` analog zu `leafletjs.com` dokumentiert und erlaubt).
- **Live-Endpunkte:** `GET /` (200), `GET /statistiken` (200), `GET /api/stats?price_mode=70&max_budget_eur=250000` (200, 60 Objekte).
- **Live-Browser-Prüfung (`http://localhost:8080`):** `60` Treffer / `60` auf Karte, `12/12` sichtbare Kacheln lokal über `/api/tiles/...`, `externalAssetCount: 0`, `externalUrlsInHtml: []`, `0` Konsolenfehler; Detail-Drawer (`AG Viersen · 0022 K 0018/ 2024`) & Filter (`Einfamilienhaus 21`) synchron geprüft.
- **Live-OSM-Tile-Proxy:** `x-tile-cache: MISS` → **`HIT`** (`data/tiles/8/133/85.png`, `54.743 Bytes`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, keine Client-Header-Weiterleitung.
- **Lokaler Docs-Endpunkt entfernt (ADR-012):** `/api/docs/...` (inkl. Path-Traversal-Varianten) liefert seit Issue #23 durchgängig `HTTP 404`.
- **Detailbericht:** [`docs/DSGVO_AUDIT.md`](docs/DSGVO_AUDIT.md).

### Laufzeit-Metriken (Embedded-Device-tauglich)
- `zvg-webapp`: **healthy** · Image `239 MB` · **58,46 MiB / 256 MiB RAM** (`0,17 %` CPU)
- `zvg-scraper`: **healthy** · Image `203 MB` · **21,63 MiB / 256 MiB RAM** (schlafend)
- **Gesamt-RAM im Leerlauf:** **~80 MiB**

---

## 3. Offene Punkte / Nächste Phase (`next-phase` GitHub-Issues)

Alle offenen Erweiterungsideen sind als trackbare GitHub-Issues mit dem Label `next-phase` angelegt:

- [#14](https://github.com/strozzi/zvg-map-nrw/issues/14) — **Multi-Bundesland-Filter (`land_abk`) & dynamische Karten-Bounds im Frontend** (`next-phase`, `frontend`)
- [#15](https://github.com/strozzi/zvg-map-nrw/issues/15) — **GitHub Actions CI-Pipeline (`pytest`, Frontend-Build & DSGVO-Audit) + Tile-Cache-Pruning** (`next-phase`, `devops`, `dsgvo`)
- [#16](https://github.com/strozzi/zvg-map-nrw/issues/16) — **PDF-Vorschau-Modal, Bildergalerie-Lightbox & optionale Volltextsuche in Dokumenten** (`next-phase`, `frontend`, `backend`)
- [#17](https://github.com/strozzi/zvg-map-nrw/issues/17) — **Suchprofile & optionale Benachrichtigungen (Webhook / ntfy) bei neuen Terminen** (`next-phase`, `backend`, `scraper`)

---

## 4. Bekannte Einschränkungen

1. **Test-Stichprobe vs. Gesamtdatenbank:** Der verifizierte Lauf nutzte `--max-items 60` (statt `0` = alle NRW-Termine). Für den Produktivbetrieb auf einem Embedded Device ist in `.env.example` `SCRAPER_MAX_ITEMS=0` voreingestellt.
2. **Kein Tile-Cache-Größenlimit (nur TTL):** `/data/tiles/` prüft aktuell die 30-Tage-TTL bei Zugriff, löscht aber keine ungenutzten alten Dateien automatisch (siehe Issue #15).
3. **Keine Live-Capture von `performance.getEntriesByType('resource')` in der Remote-Browser-Sandbox:** `page.evaluate` / `page.networkRequests()` waren in der isolierten Webview-Sandbox nicht verfügbar; Zero-External-Requests wurde daher kombiniert über vollständige statische Bundle-Analyse (`scripts/dsgvo_audit.py`) plus Live-DOM-/HTML-/Tile-Prüfung verifiziert.
4. **Kein dedizierter Linter (`ruff`/`eslint`) im Repo:** Qualitätssicherung läuft aktuell über `pytest`, `tsc --noEmit` und `scripts/dsgvo_audit.py` (CI-Integration siehe Issue #15).
5. **Frontend-Karten-Center fest auf NRW (`[51.4332, 7.6616]`):** Beim Aktivieren weiterer Bundesländer sollte Issue #14 umgesetzt werden.
6. **Andere Bundesländer noch nicht live gescraped:** Schema, Scraper und API sind multi-bundeslandfähig, der Live-Test wurde bisher nur für `nw` durchgeführt (siehe `RUNBOOK.md` Abschnitt 4 für Smoke-Tests weiterer Länder).
7. **Passiver `zvg-portal.de`-Source-Link:** Beim Klick öffnet der Browser direkt `zvg-portal.de` (nur nach expliziter Nutzeraktion).
8. **Optionale `Ansprechpartner`-Zeilen in amtlichen Freitexten:** Der Scraper legt keinerlei Schuldnerdaten-Felder an; der amtliche Beschreibungstext wird unverändert übernommen.

---

## 5. Übergabe-Checkliste für Hermes Agent

> **Dauerhafte Regel:** **ZVG-Map NRW muss immer vollständig abnahme- und übergabereif bleiben** — kein ungetesteter Zustand auf `main`, grünes DSGVO-Audit, valider Dockge-Stack und aktuelle Doku in jedem PR.

- [x] Einstiegspunkt [`AGENTS.md`](AGENTS.md) gelesen
- [x] Architekturentscheidungen & `zvg-portal.de`-Quirks in [`DECISIONS.md`](DECISIONS.md) geprüft
- [x] Betrieb & Erweiterung in [`RUNBOOK.md`](RUNBOOK.md) verfügbar
- [ ] Bei jeder größeren Änderung/PR: betroffene Doku-Dateien **im selben Commit** aktualisieren
- [ ] Nächstes sinnvolles Arbeitspaket aus den `next-phase`-Issues (#14–#17) wählen
