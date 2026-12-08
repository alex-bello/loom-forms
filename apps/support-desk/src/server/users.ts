import { Hono } from 'hono';
import { isUserId, MAX_USER_RESULTS, type User } from '../shared/userPicker';
import type { Database } from './db';
import { requireRole } from './roles';

/** The demo directory. Real apps ask their own directory; the picker only needs `{ id, name }`. */
export const SEED_USERS: readonly string[] = [
  'Priya Raman',
  'Sam Okafor',
  'Lee Tran',
  'Alex Moreau',
  'Jordan Blake',
  'Taylor Reyes',
  'Casey Nakamura',
  'Morgan Ellis',
  'Riley Quinn',
  'Avery Stone',
  'Jamie Park',
  'Dana Silva',
];

/** Fills an empty `users` table; does nothing if it has any row. */
export function seedUsers(db: Database): void {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (count > 0) return;
  const insert = db.prepare('INSERT INTO users (name) VALUES (?)');
  for (const name of SEED_USERS) insert.run(name);
}

export function userExists(db: Database, id: number): boolean {
  return db.prepare('SELECT 1 FROM users WHERE id = ?').get(id) !== undefined;
}

/** Makes `%`, `_` and the escape character itself match only themselves in a `LIKE` pattern (with `ESCAPE '\\'`). */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** Users whose name contains `query` (ignoring ASCII case), by name, at most `MAX_USER_RESULTS`. Returns only `id` and `name`. */
export function searchUsers(db: Database, query: string): User[] {
  const rows = db
    .prepare(`SELECT id, name FROM users WHERE name LIKE ? ESCAPE '\\' ORDER BY name, id LIMIT ?`)
    .all(`%${escapeLike(query.trim())}%`, MAX_USER_RESULTS) as unknown as User[];
  return rows.map(({ id, name }) => ({ id, name }));
}

export function findUser(db: Database, id: number): User | undefined {
  const row = db.prepare('SELECT id, name FROM users WHERE id = ?').get(id) as unknown as User | undefined;
  return row && { id: row.id, name: row.name };
}

/** `GET /api/users?q=` and `GET /api/users/:id`, for staff and admins: a requester has no business listing people. */
export function userRoutes({ db }: { db: Database }) {
  const routes = new Hono();
  routes.use('*', requireRole('staff'));

  routes.get('/', (c) => c.json({ users: searchUsers(db, c.req.query('q') ?? '') }));

  routes.get('/:id', (c) => {
    const text = c.req.param('id');
    const id = Number(text);
    const user = /^[1-9][0-9]*$/.test(text) && isUserId(id) ? findUser(db, id) : undefined;
    return user ? c.json(user) : c.json({ error: 'not-found', message: 'No such user' }, 404);
  });

  return routes;
}
