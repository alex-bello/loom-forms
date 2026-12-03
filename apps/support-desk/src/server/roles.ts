import { createMiddleware } from 'hono/factory';
import { parseRole, ROLE_HEADER, type Role } from '../shared/roles';

/**
 * Lets a request through only for the given roles (admin may do anything).
 * The role comes from a demo header: see shared/roles.ts. Real apps check the
 * signed-in user here instead.
 */
export function requireRole(...allowed: Role[]) {
  return createMiddleware(async (c, next) => {
    const role = parseRole(c.req.header(ROLE_HEADER));
    if (role !== 'admin' && !allowed.includes(role)) {
      return c.json({ error: 'forbidden', message: `This needs the ${allowed.join(' or ')} role` }, 403);
    }
    await next();
  });
}
