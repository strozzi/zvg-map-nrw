-- ZVG-Map NRW: Single Source of Truth SQLite Schema
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS listings (
    id                      TEXT PRIMARY KEY,              -- Format: "<land_abk>:<zvg_id>", e.g. "nw:169365"
    zvg_id                  TEXT NOT NULL,
    land_abk                TEXT NOT NULL,                 -- e.g. "nw"
    amtsgericht             TEXT NOT NULL,
    aktenzeichen            TEXT NOT NULL,
    art_der_versteigerung   TEXT,
    grundbuch               TEXT,
    objekt_lage_raw         TEXT,
    objektart_raw           TEXT,
    objektart_kategorie     TEXT NOT NULL DEFAULT 'sonstiges', -- einfamilienhaus|eigentumswohnung|mehrfamilienhaus|grundstueck|gewerbe|sonstiges
    beschreibung            TEXT,
    adresse                 TEXT,
    strasse                 TEXT,
    plz                     TEXT,
    ort                     TEXT,
    verkehrswert_eur        REAL,
    verkehrswert_raw        TEXT,
    termin_iso              TEXT,                          -- ISO-8601 local/naive datetime e.g. "2027-01-06T09:00:00"
    termin_raw              TEXT,
    ort_der_versteigerung   TEXT,
    hinweis                 TEXT,
    wertgrenzen_weggefallen INTEGER NOT NULL DEFAULT 0,    -- 0 or 1
    status                  TEXT NOT NULL DEFAULT 'active', -- active|cancelled
    source_url              TEXT NOT NULL,
    portal_updated_at       TEXT,
    lat                     REAL,
    lon                     REAL,
    geocode_status          TEXT NOT NULL DEFAULT 'pending', -- pending|ok|failed|skipped
    first_seen_at           TEXT NOT NULL,
    updated_at              TEXT NOT NULL,
    last_seen_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_listings_land_status ON listings(land_abk, status);
CREATE INDEX IF NOT EXISTS idx_listings_amtsgericht ON listings(amtsgericht);
CREATE INDEX IF NOT EXISTS idx_listings_kategorie ON listings(objektart_kategorie);
CREATE INDEX IF NOT EXISTS idx_listings_termin_iso ON listings(termin_iso);
CREATE INDEX IF NOT EXISTS idx_listings_verkehrswert ON listings(verkehrswert_eur);
CREATE INDEX IF NOT EXISTS idx_listings_coords ON listings(lat, lon) WHERE lat IS NOT NULL AND lon IS NOT NULL;

CREATE TABLE IF NOT EXISTS documents (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    listing_id        TEXT NOT NULL,
    file_id           TEXT NOT NULL,
    doc_type          TEXT NOT NULL DEFAULT 'sonstiges',   -- bekanntmachung|gutachten|expose|foto|sonstiges
    original_filename TEXT NOT NULL,
    external_url      TEXT NOT NULL,                       -- Direct zvg-portal.de attachment URL (no local download)
    size_label        TEXT,                                -- Raw size label from portal e.g. "74.36 kB"
    created_at        TEXT NOT NULL,
    UNIQUE(listing_id, file_id),
    FOREIGN KEY(listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_documents_listing_id ON documents(listing_id);

CREATE TABLE IF NOT EXISTS geocode_cache (
    query_hash   TEXT PRIMARY KEY,                         -- SHA-256 hex of normalized query string
    query_text   TEXT NOT NULL,
    lat          REAL,
    lon          REAL,
    display_name TEXT,
    status       TEXT NOT NULL,                            -- ok|not_found|error
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scrape_runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at      TEXT NOT NULL,
    finished_at     TEXT,
    states          TEXT NOT NULL,                         -- Comma-separated e.g. "nw"
    items_found     INTEGER NOT NULL DEFAULT 0,
    items_inserted  INTEGER NOT NULL DEFAULT 0,
    items_updated   INTEGER NOT NULL DEFAULT 0,
    items_cancelled INTEGER NOT NULL DEFAULT 0,
    docs_indexed    INTEGER NOT NULL DEFAULT 0,
    geocoded_ok     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'running',       -- running|completed|failed
    error_message   TEXT
);
