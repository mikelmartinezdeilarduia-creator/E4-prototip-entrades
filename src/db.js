// Base de dades de laboratori (SQLite, fitxer local). Totes les dades són fictícies.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS esdeveniments (
  id      INTEGER PRIMARY KEY,
  nom     TEXT NOT NULL,
  data    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trams (
  id               INTEGER PRIMARY KEY,
  esdeveniment_id  INTEGER NOT NULL REFERENCES esdeveniments(id),
  nom              TEXT NOT NULL,
  preu_cents       INTEGER NOT NULL CHECK (preu_cents >= 0),  -- tarifa oficial
  estoc            INTEGER NOT NULL                            -- sense CHECK a propòsit: la variant vulnerable ha de poder sobrevendre
);
CREATE TABLE IF NOT EXISTS compres (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tram_id          INTEGER NOT NULL REFERENCES trams(id),
  quantitat        INTEGER NOT NULL,
  import_cents     INTEGER NOT NULL,       -- import que s'ha enviat a la passarel·la simulada
  estat            TEXT NOT NULL,          -- pendent | confirmada | rebutjada
  codi_entrada     TEXT,                   -- entrada simulada emesa
  transaccio_pag   TEXT,                   -- id de la passarel·la simulada
  creada           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

export function openDb(file = 'data/entrades.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

// Dades inicials fixes (MVP definit a E3): un tram amb 2 places a 18,00 € i un d'esgotat a 12,00 €.
export function resetDb(db) {
  db.exec(`
    DELETE FROM compres; DELETE FROM trams; DELETE FROM esdeveniments;
    DELETE FROM sqlite_sequence WHERE name = 'compres';
    INSERT INTO esdeveniments (id, nom, data) VALUES (1, 'Nit Electrònica (fictici)', '2027-01-23T23:00');
    INSERT INTO trams (id, esdeveniment_id, nom, preu_cents, estoc) VALUES
      (1, 1, 'Anticipada', 1800, 2),
      (2, 1, 'Primera tanda', 1200, 0),
      (3, 1, 'Taquilla', 2500, 50);
  `);
}
