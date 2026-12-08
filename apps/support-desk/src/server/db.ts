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
    review_form_id     TEXT,
    review_version     INTEGER,
    created_at         TEXT    NOT NULL,
    FOREIGN KEY (form_id, definition_version) REFERENCES form_versions (form_id, version)
  );

  -- The demo's user directory, for the user picker. Tickets store a user's id, never a copy of the name.
  CREATE TABLE IF NOT EXISTS users (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT    NOT NULL
  );

  -- Uploaded files, kept whole in the database. Never updated or deleted; nothing cleans up files no ticket points at.
  CREATE TABLE IF NOT EXISTS files (
    id         TEXT    PRIMARY KEY,
    name       TEXT    NOT NULL,
    size       INTEGER NOT NULL,
    type       TEXT    NOT NULL,
    content    BLOB    NOT NULL,
    created_at TEXT    NOT NULL
  );
`;

/**
 * `CREATE TABLE IF NOT EXISTS` doesn't alter a table an earlier version of the
 * app created, so columns added later are added here, once. They are nullable:
 * a ticket with no `review_form_id` was triaged (or not yet) with the fixed
 * triage form, as before.
 */
function addMissingColumns(db: Database): void {
  const missing = () => {
    const have = new Set((db.prepare('PRAGMA table_info(tickets)').all() as Array<{ name: string }>).map((column) => column.name));
    return ['review_form_id TEXT', 'review_version INTEGER'].filter((column) => !have.has(column.split(' ')[0]!));
  };
  // A current database needs no write lock, so it still opens read-only.
  if (missing().length === 0) return;
  // Otherwise check again and alter under one write lock: if two processes open
  // an old database together, the second sees the first one's columns.
  inWriteTransaction(db, () => {
    for (const column of missing()) db.exec(`ALTER TABLE tickets ADD COLUMN ${column}`);
  });
}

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
  addMissingColumns(db);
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
