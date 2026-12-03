import type { MiddlewareHandler } from 'hono';

/** The names this machine answers to by itself. */
export const LOCAL_HOSTNAMES: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

export interface AllowedHosts {
  /** Host names (no port) the server answers to. IPv6 addresses in brackets, as in a URL. */
  hostnames: readonly string[];
  /** If set, a Host header that names a port must name this one. A bare host name is always fine. */
  port?: number;
}

/**
 * Refuses (403) requests whose Host header names anything but `allowed`.
 * Listening on 127.0.0.1 keeps other machines out, but not other websites:
 * with DNS rebinding, a page on attacker.example can point its own name at
 * 127.0.0.1 and then call this server from the visitor's browser, sending
 * `Host: attacker.example`. Checking the Host header stops that.
 */
export function allowHosts({ hostnames, port }: AllowedHosts): MiddlewareHandler {
  const names = new Set(hostnames.map((name) => name.toLowerCase()));
  return async (c, next) => {
    // The URL's host is the request's Host header (see @hono/node-server), lower-cased.
    const url = new URL(c.req.url);
    const portOk = url.port === '' || port === undefined || url.port === String(port);
    if (!names.has(url.hostname) || !portOk) {
      return c.json({ error: 'forbidden', message: `This server doesn't answer to the host "${url.host}"` }, 403);
    }
    await next();
  };
}

/**
 * What `start` accepts: this machine's own names on `port`, the explicit
 * `HOST` it listens on (unless that's a wildcard), and any names listed in
 * `ALLOWED_HOSTS` (comma-separated), for sharing it under another name.
 */
export function allowedHostsFor({ port, host, extra }: { port: number; host?: string; extra?: string }): AllowedHosts {
  const hostnames = new Set(LOCAL_HOSTNAMES);
  const bracketed = (name: string) => (name.includes(':') && !name.startsWith('[') ? `[${name}]` : name);
  if (host && host !== '0.0.0.0' && host !== '::') hostnames.add(bracketed(host.toLowerCase()));
  for (const name of (extra ?? '').split(',')) {
    if (name.trim()) hostnames.add(bracketed(name.trim().toLowerCase()));
  }
  return { hostnames: [...hostnames], port };
}
