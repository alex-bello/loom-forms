import { fileNameProblem, type FileRef } from '@loom-forms/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ROLE_HEADER } from '../shared/roles';
import type { Database } from './db';
import { requireRole } from './roles';

/** The default size limit of one uploaded file (the global body limit would be far too small). */
export const DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Room for the multipart framing around the file, so a file of exactly the limit still fits in its request. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** The longest stored file name (shorter than the library's limit of 255). */
export const MAX_STORED_NAME_LENGTH = 120;

/**
 * The types the server accepts, and the only ones it ever serves back under their own name. No
 * HTML, SVG, scripts or other active content: a file of any other type is refused at upload.
 */
export const ALLOWED_FILE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
];

export const GENERIC_FILE_TYPE = 'application/octet-stream';

/** The media type alone: no parameters (`; charset=...`), lower case. */
export const normalizeFileType = (type: string) => (type.split(';')[0] ?? '').trim().toLowerCase();

export const isAllowedFileType = (type: string) => ALLOWED_FILE_TYPES.includes(normalizeFileType(type));

/**
 * The limit from `SUPPORT_DESK_MAX_FILE_BYTES` if set, else the default. A value that is not a
 * positive whole number stops the server at start rather than silently using another limit.
 */
export function maxFileBytesFromEnv(value: string | undefined = process.env.SUPPORT_DESK_MAX_FILE_BYTES): number {
  if (value === undefined || value === '') return DEFAULT_MAX_FILE_BYTES;
  const bytes = Number(value);
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new Error(`SUPPORT_DESK_MAX_FILE_BYTES must be a positive whole number of bytes, not "${value}"`);
  return bytes;
}

// Control, format, line and paragraph separator, unassigned and private-use characters.
const UNSAFE_NAME_CHARACTERS = /[\p{C}\p{Zl}\p{Zp}]/gu;

/**
 * A name that is safe to store and show: the part after the last `/` or `\` (so no path), without
 * control or invisible characters, trimmed, at most `MAX_STORED_NAME_LENGTH` characters, and
 * always one the library accepts in a file reference. Falls back to `file`.
 */
export function sanitiseFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? '';
  const clean = (text: string) => Array.from(text.replace(UNSAFE_NAME_CHARACTERS, '').normalize('NFC')).slice(0, MAX_STORED_NAME_LENGTH).join('').trim();
  const cleaned = clean(base);
  if (cleaned !== '' && fileNameProblem(cleaned) === undefined) return cleaned;
  // Unusual characters the library would refuse (stray combining marks, blank fillers, ...): keep the plain ones.
  const plain = clean(base.replace(UNSAFE_NAME_CHARACTERS, '').replace(/[^\p{L}\p{N} ._()+,@=-]/gu, '_'));
  return plain !== '' && fileNameProblem(plain) === undefined ? plain : 'file';
}

/** A stored file's details, without its content. */
export type StoredFile = FileRef;

export function findFileMeta(db: Database, id: string): StoredFile | undefined {
  const row = db.prepare('SELECT id, name, size, type FROM files WHERE id = ?').get(id) as unknown as StoredFile | undefined;
  return row && { id: row.id, name: row.name, size: row.size, type: row.type };
}

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `filename="..."` for `Content-Disposition`: an ASCII fallback, and the real name as `filename*` (RFC 6266). */
function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * `POST /api/files` (any role) and `GET /api/files/:id` (staff and admins). Mounted by app.ts, which
 * leaves this route out of the global 1 MiB body limit: it has its own.
 */
export function fileRoutes({ db, maxFileBytes = DEFAULT_MAX_FILE_BYTES }: { db: Database; maxFileBytes?: number }) {
  const routes = new Hono();

  routes.post(
    '/',
    bodyLimit({
      maxSize: maxFileBytes + MULTIPART_OVERHEAD_BYTES,
      onError: (c) => c.json({ error: 'too-large', message: `Files are limited to ${maxFileBytes} bytes` }, 413),
    }),
    async (c) => {
      // A multipart form needs no CORS preflight, so another website could post one through a visitor's
      // browser. Our own client always sends the role header, which does need one (and is never granted).
      if (c.req.header(ROLE_HEADER) === undefined) {
        return c.json({ error: 'forbidden', message: `Send the ${ROLE_HEADER} header` }, 403);
      }
      if (!/^multipart\/form-data\s*(;|$)/i.test(c.req.header('Content-Type') ?? '')) {
        return c.json({ error: 'unsupported-media-type', message: 'Send the file as multipart/form-data in a part named "file"' }, 415);
      }
      let body: Awaited<ReturnType<typeof c.req.parseBody>>;
      try {
        body = await c.req.parseBody();
      } catch {
        return c.json({ error: 'bad-request', message: 'The body must be multipart/form-data' }, 400);
      }
      const file = body.file;
      // A text part is a string, a repeated part an array. (Not `instanceof File`: the global `File` can differ from the parser's.)
      if (typeof file !== 'object' || Array.isArray(file)) return c.json({ error: 'bad-request', message: 'Send the file in a part named "file"' }, 400);
      if (file.size > maxFileBytes) return c.json({ error: 'too-large', message: `Files are limited to ${maxFileBytes} bytes` }, 413);
      if (file.size === 0) return c.json({ error: 'bad-request', message: 'The file is empty' }, 400);
      if (!isAllowedFileType(file.type)) {
        return c.json({ error: 'unsupported-type', message: `Files of type "${file.type || 'unknown'}" are not accepted. Use ${ALLOWED_FILE_TYPES.join(', ')}` }, 415);
      }
      const stored: StoredFile = { id: crypto.randomUUID(), name: sanitiseFileName(file.name), size: file.size, type: normalizeFileType(file.type) };
      db.prepare('INSERT INTO files (id, name, size, type, content, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        stored.id,
        stored.name,
        stored.size,
        stored.type,
        new Uint8Array(await file.arrayBuffer()),
        new Date().toISOString(),
      );
      return c.json(stored, 201);
    },
  );

  routes.get('/:id', requireRole('staff'), (c) => {
    const id = c.req.param('id');
    const row = FILE_ID.test(id)
      ? (db.prepare('SELECT name, type, content FROM files WHERE id = ?').get(id) as unknown as { name: string; type: string; content: Uint8Array } | undefined)
      : undefined;
    if (!row) return c.json({ error: 'not-found', message: 'No such file' }, 404);
    return new Response(new Uint8Array(row.content), {
      headers: {
        // Only types the server vets at upload are served as themselves (a row from before a change to the list is not).
        'Content-Type': isAllowedFileType(row.type) ? row.type : GENERIC_FILE_TYPE,
        'Content-Disposition': contentDisposition(row.name),
        'Content-Length': String(row.content.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });

  return routes;
}
