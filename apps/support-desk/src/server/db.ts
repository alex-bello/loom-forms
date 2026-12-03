import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/** The only module that touches `node:sqlite`, so swapping the driver means changing one file. */
export type Database = DatabaseSync;

/**
 * apps/support-desk/data/support-desk.db, wherever the server was started from.
 * This file is two folders below the package both as source (src/server/db.ts,
 * in `dev`) and when bundled (dist/server/main.js, in `start`).
 */
export const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../../data/support-desk.db', import.meta.url));

const SCHEMA = `
  -- One row per saved version of a form definition. Versions are never updated or deleted.
  CREATE TABLE IF NOT EXISTS form_versions (
    form_id    TEXT    NOT NULL,
    version    INTEGER NOT NULL,
    title      TEXT,
    definition TEXT    NOT NULL,
    saved_at   TEXT    NOT NULL,
    PRIMARY KEY (form_id, version)
  );

  -- A ticket keeps the form version it was collected with, so it can always be shown against it.
  CREATE TABLE IF NOT EXISTS tickets (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    form_id            TEXT    NOT NULL,
    definition_version INTEGER NOT NULL,
    answers            TEXT    NOT NULL,
    triage             TEXT,
    created_at         TEXT    NOT NULL,
    FOREIGN KEY (form_id, definition_version) REFERENCES form_versions (form_id, version)
  );
`;

/**
 * Opens (and if needed creates) the database. Pass `':memory:'` for a
 * throwaway database, as the tests do.
 */
export function openDatabase(path: string = process.env.SUPPORT_DESK_DB ?? DEFAULT_DATABASE_PATH): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  // If another process (say `dev` and `start` at once) holds the write lock, wait for it instead of failing.
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

/** Runs `work` in a write transaction: `BEGIN IMMEDIATE` takes the write lock before the first read. */
export function inWriteTransaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
