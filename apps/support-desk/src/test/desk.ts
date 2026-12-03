import { createApp, type SupportDesk } from '../server/app';
import { openDatabase } from '../server/db';
import { serverRegistry } from '../server/registry';
import { seedIfEmpty } from '../server/seed';
import { ROLE_HEADER, type Role } from '../shared/roles';

/** A seeded support desk on an in-memory database, as tests need it. */
export async function createTestDesk(): Promise<SupportDesk> {
  const db = openDatabase(':memory:');
  const desk = createApp({ db, logError: () => {} });
  await seedIfEmpty(db, desk.store, serverRegistry);
  return desk;
}

/** The app as a `fetch`, so client code talks to the real server in tests without a network. */
export function fetchFor(desk: SupportDesk): typeof fetch {
  return (input, init) => Promise.resolve(desk.app.request(input instanceof Request ? input : String(input), init));
}

/** A JSON request to the app, as a given role. */
export function send(desk: SupportDesk, method: string, path: string, body?: unknown, role: Role = 'requester') {
  return desk.app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', [ROLE_HEADER]: role },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

/** The answers stored for a ticket, read straight from the database. */
export function storedAnswers(desk: SupportDesk, id: number): unknown {
  const row = desk.db.prepare('SELECT answers FROM tickets WHERE id = ?').get(id) as { answers: string } | undefined;
  return row && JSON.parse(row.answers);
}
