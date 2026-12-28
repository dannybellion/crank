-- Provision identities explicitly during the private beta. The issuer and
-- subject are exact OIDC claims. No email-based linking or first-user admin.
CREATE TABLE IF NOT EXISTS identities (
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  rider TEXT NOT NULL UNIQUE,
  PRIMARY KEY (issuer, subject)
);
CREATE TABLE IF NOT EXISTS plans (
  rider TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recordings (
  rider TEXT NOT NULL, id TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL,
  started INTEGER NOT NULL, legacy_files INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (rider, id)
);
CREATE INDEX IF NOT EXISTS by_start ON recordings(rider, started DESC);
-- One-use link from an authenticated legacy phone to its browser consent.
CREATE TABLE IF NOT EXISTS owner_setup (
  id INTEGER PRIMARY KEY CHECK(id=1),
  ticket TEXT, consent TEXT, expires INTEGER NOT NULL
);
-- A rider's Wahoo sign-in. `page` is set while older rides are being fetched.
CREATE TABLE IF NOT EXISTS wahoo (
  rider TEXT PRIMARY KEY NOT NULL, user INTEGER NOT NULL UNIQUE,
  access TEXT NOT NULL, refresh TEXT, expires INTEGER NOT NULL,
  page INTEGER, since INTEGER NOT NULL, checked INTEGER NOT NULL
);
-- One-use links from the app to Wahoo's sign-in page.
CREATE TABLE IF NOT EXISTS wahoo_links (
  state TEXT PRIMARY KEY NOT NULL, rider TEXT NOT NULL, expires INTEGER NOT NULL
);
