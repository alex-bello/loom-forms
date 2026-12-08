// @vitest-environment node
import { isFileRef, type FormDef } from '@loom-forms/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDesk, send, storedAnswers } from '../test/desk';
import { ROLE_HEADER, type Role } from '../shared/roles';
import { createApp, MAX_BODY_BYTES, type SupportDesk } from './app';
import { openDatabase } from './db';
import { sanitiseFileName } from './files';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

interface Upload {
  name?: string;
  type?: string;
  bytes?: Uint8Array;
  role?: Role | null;
  field?: string;
}

/** `POST /api/files` as a browser would send it. */
function upload(target: SupportDesk, { name = 'photo.png', type = 'image/png', bytes = PNG, role = 'requester', field = 'file' }: Upload = {}) {
  const form = new FormData();
  form.append(field, new File([bytes as BlobPart], name, { type }));
  return target.app.request('/api/files', { method: 'POST', headers: role === null ? {} : { [ROLE_HEADER]: role }, body: form });
}

const fileCount = (target = desk) => (target.db.prepare('SELECT COUNT(*) AS count FROM files').get() as { count: number }).count;
const download = (id: string, role: Role = 'staff') => desk.app.request(`/api/files/${id}`, { headers: { [ROLE_HEADER]: role } });

async function uploaded(options: Upload = {}) {
  const response = await upload(desk, options);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string; size: number; type: string };
}

describe('POST /api/files', () => {
  it('stores a file for any role and answers with its reference', async () => {
    for (const role of ['requester', 'staff', 'admin'] as const) {
      const response = await upload(desk, { role });
      expect(response.status).toBe(201);
      const ref = await response.json();
      expect(ref).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'photo.png', size: PNG.length, type: 'image/png' });
      expect(isFileRef(ref)).toBe(true);
    }
    expect(fileCount()).toBe(3);
  });

  it('keeps the file’s bytes', async () => {
    const { id } = await uploaded();
    expect(new Uint8Array(await (await download(id)).arrayBuffer())).toEqual(PNG);
  });

  it('refuses a request that does not carry the role header, which other websites could not send without a preflight', async () => {
    const response = await upload(desk, { role: null });
    expect(response.status).toBe(403);
    expect(fileCount()).toBe(0);
  });

  it('refuses a body that is not multipart, or has no part named file', async () => {
    const headers = { [ROLE_HEADER]: 'requester' };
    expect((await send(desk, 'POST', '/api/files', {})).status).toBe(415);
    expect((await desk.app.request('/api/files', { method: 'POST', headers: { ...headers, 'Content-Type': 'multipart/form-data; boundary=x' }, body: 'garbage' })).status).toBe(400);
    expect((await upload(desk, { field: 'other' })).status).toBe(400);
    const text = new FormData();
    text.append('file', 'just text');
    expect((await desk.app.request('/api/files', { method: 'POST', headers, body: text })).status).toBe(400);
    expect((await upload(desk, { bytes: new Uint8Array() })).status).toBe(400);
    expect(fileCount()).toBe(0);
  });

  describe('size', () => {
    const small = async (maxFileBytes: number) => {
      const db = openDatabase(':memory:');
      return { ...createApp({ db, logError: () => {}, maxFileBytes }), db };
    };

    it('accepts a file of exactly the limit and refuses one byte more with 413, storing nothing', async () => {
      const limited = await small(100);
      expect((await upload(limited, { bytes: new Uint8Array(100) })).status).toBe(201);
      const response = await upload(limited, { bytes: new Uint8Array(101) });
      expect(response.status).toBe(413);
      expect(await response.json()).toMatchObject({ error: 'too-large' });
      expect(fileCount(limited)).toBe(1);
    });

    it('refuses a body far over the limit before reading it (the route’s own body limit)', async () => {
      const limited = await small(100);
      const response = await upload(limited, { bytes: new Uint8Array(200_000) });
      expect(response.status).toBe(413);
      expect(fileCount(limited)).toBe(0);
    });

    it('allows 5 MiB by default, past the 1 MiB limit every other API body has', async () => {
      const big = new Uint8Array(5 * 1024 * 1024);
      expect(big.length).toBeGreaterThan(MAX_BODY_BYTES);
      expect((await upload(desk, { bytes: big })).status).toBe(201);
      expect((await upload(desk, { bytes: new Uint8Array(big.length + 1) })).status).toBe(413);
      // The global limit still covers the rest of the API.
      const response = await send(desk, 'POST', '/api/tickets', { padding: 'x'.repeat(MAX_BODY_BYTES) });
      expect(response.status).toBe(413);
    });
  });

  describe('type', () => {
    it('accepts the allow-listed types, with parameters and any letter case, and stores the plain type', async () => {
      for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/csv']) {
        expect((await uploaded({ type })).type).toBe(type);
      }
      expect((await uploaded({ type: 'Text/Plain; charset=utf-8' })).type).toBe('text/plain');
    });

    it('refuses active content and anything not listed, whatever the file is called', async () => {
      for (const type of ['text/html', 'image/svg+xml', 'application/javascript', 'application/x-msdownload', 'application/octet-stream', 'image/*', '']) {
        const response = await upload(desk, { type, name: 'photo.png' });
        expect(response.status, type).toBe(415);
        expect(await response.json()).toMatchObject({ error: 'unsupported-type' });
      }
      expect(fileCount()).toBe(0);
    });
  });

  describe('name', () => {
    const cases: Array<[string, string]> = [
      ['report.pdf', 'report.pdf'],
      ['../../etc/passwd', 'passwd'],
      ['..\\..\\windows\\system32\\evil.txt', 'evil.txt'],
      ['C:\\Users\\ada\\cv.pdf', 'cv.pdf'],
      ['/tmp/a/b.txt', 'b.txt'],
      ['bad\u0000name\u0007.txt', 'badname.txt'],
      ['line\nbreak\r.txt', 'linebreak.txt'],
      ['rtl\u202Efdp.exe', 'rtlfdp.exe'],
      ['  padded name .txt  ', 'padded name .txt'],
      ['résumé 履歴書.pdf', 'résumé 履歴書.pdf'],
    ];
    it.each(cases)('stores %j as %j', async (given, expected) => {
      const ref = await uploaded({ name: given, type: 'application/pdf' });
      expect(ref.name).toBe(expected);
      expect(isFileRef(ref)).toBe(true);
    });

    it('cuts a long name to 120 characters, never inside a character', () => {
      expect(Array.from(sanitiseFileName(`${'a'.repeat(300)}.txt`))).toHaveLength(120);
      const emoji = Array.from(sanitiseFileName('📄'.repeat(300)));
      expect(emoji).toHaveLength(120);
      expect(emoji.every((character) => character === '📄')).toBe(true);
    });

    it('falls back to "file" when nothing usable is left, and always yields a name the library accepts', () => {
      for (const name of ['', '   ', '\u0000\u0001', '///', '\u200B\u200B']) {
        expect(sanitiseFileName(name)).toBe('file');
      }
      for (const name of ['\u0301', 'a\u0301\u0301\u0301\u0301\u0301\u0301\u0301\u0301\u0301\u0301.txt', 'x\u3164y.txt', ...cases.map(([given]) => given)]) {
        expect(isFileRef({ id: 'x', name: sanitiseFileName(name), size: 1, type: '' })).toBe(true);
      }
    });
  });
});

describe('GET /api/files/:id', () => {
  it('serves a file to staff and admins as an attachment that is never sniffed', async () => {
    const { id } = await uploaded({ name: 'photo.png' });
    for (const role of ['staff', 'admin'] as const) {
      const response = await download(id, role);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/png');
      expect(response.headers.get('Content-Disposition')).toBe(`attachment; filename="photo.png"; filename*=UTF-8''photo.png`);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Content-Length')).toBe(String(PNG.length));
    }
  });

  it('keeps a hostile or non-ASCII name inside the header value', async () => {
    const { id } = await uploaded({ name: 'a"b;c%d é\'(1).txt', type: 'text/plain' });
    const disposition = (await download(id)).headers.get('Content-Disposition')!;
    expect(disposition.startsWith(`attachment; filename="a_b;c_d _'(1).txt"; filename*=UTF-8''`)).toBe(true);
    expect(decodeURIComponent(disposition.split("filename*=UTF-8''")[1]!)).toBe('a"b;c%d é\'(1).txt');
    expect(disposition.includes('\n')).toBe(false);
  });

  it('serves any type that is not (or is no longer) on the allow list as application/octet-stream', async () => {
    const { id } = await uploaded({ name: 'x.png' });
    desk.db.prepare("UPDATE files SET type = 'text/html' WHERE id = ?").run(id);
    const response = await download(id);
    expect(response.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment;/);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('refuses requesters (and no role), and tells a missing or malformed id apart with 404', async () => {
    const { id } = await uploaded();
    expect((await download(id, 'requester')).status).toBe(403);
    expect((await desk.app.request(`/api/files/${id}`)).status).toBe(403);
    expect((await download('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    for (const bad of ['1', 'abc', '..%2F..%2Fetc%2Fpasswd', "x'%20OR%201=1"]) expect((await download(bad)).status, bad).toBe(404);
  });
});

describe('file answers on a ticket', () => {
  const form = (props: Record<string, unknown> = {}, required = false): FormDef => ({
    id: 'attach',
    version: 1,
    title: 'Attach',
    fields: [{ id: 'doc', type: 'file', label: 'Document', ...(required ? { required } : {}), ...(Object.keys(props).length ? { props } : {}) }],
  });
  const saveForm = async (definition: FormDef) => (await desk.store.save(definition, { expectedVersion: null })).version;
  const file = (values: unknown, version = 1) => send(desk, 'POST', '/api/tickets', { formId: 'attach', definitionVersion: version, values });

  it('stores the reference, with the name, size and type the server holds rather than what the client sent', async () => {
    await saveForm(form());
    const ref = await uploaded({ name: 'photo.png', type: 'image/png' });
    const response = await file({ doc: { id: ref.id, name: 'harmless.txt', size: 1, type: 'text/html' } });
    expect(response.status).toBe(201);
    const ticket = await response.json();
    expect(ticket.values).toEqual({ doc: ref });
    expect(storedAnswers(desk, ticket.id)).toEqual({ doc: ref });
  });

  it('refuses a reference to a file that does not exist, naming the field', async () => {
    await saveForm(form());
    const response = await file({ doc: { id: 'no-such-file', name: 'a.png', size: 1, type: 'image/png' } });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: 'invalid', fieldErrors: { doc: expect.stringContaining('no longer available') } });
  });

  it('refuses answers that are not file references, accepts null, and applies required', async () => {
    await saveForm(form({}, true));
    for (const doc of ['abc', 42, {}, { id: 'x' }, { id: 'x', name: 'a', size: -1, type: '' }, ['a']]) {
      expect((await file({ doc })).status).toBe(422);
    }
    expect(await (await file({ doc: null })).json()).toMatchObject({ fieldErrors: { doc: 'This field is required' } });
  });

  it('accepts no answer for an optional file field', async () => {
    await saveForm(form());
    expect((await file({ doc: null })).status).toBe(201);
    expect((await file({})).status).toBe(201);
  });

  it('applies the field’s own accept and size rules to the stored file, not to what the client claimed', async () => {
    await saveForm(form({ accept: ['image/png'], maxSizeBytes: 10 }));
    const pdf = await uploaded({ name: 'a.pdf', type: 'application/pdf' });
    // The client says it is a tiny PNG; the stored file is a PDF of 11 bytes.
    const lie = await file({ doc: { id: pdf.id, name: 'a.png', size: 5, type: 'image/png' } });
    expect(lie.status).toBe(422);
    expect(await lie.json()).toMatchObject({ fieldErrors: { doc: expect.any(String) } });
    const png = await uploaded({ name: 'a.png', type: 'image/png', bytes: PNG.slice(0, 10) });
    expect((await file({ doc: png })).status).toBe(201);
    const big = await uploaded({ name: 'b.png', type: 'image/png' });
    expect((await file({ doc: big })).status).toBe(422);
  });

  it('checks a file inside a repeating group too', async () => {
    await desk.store.save(
      {
        id: 'attach',
        version: 1,
        fields: [{ kind: 'repeat', id: 'rows', title: 'Rows', itemLabel: 'Row', fields: [{ id: 'doc', type: 'file', label: 'Doc' }] }],
      } as FormDef,
      { expectedVersion: null },
    );
    const ref = await uploaded();
    const ok = await file({ rows: [{ doc: { ...ref, name: 'x.txt' } }] });
    expect(ok.status).toBe(201);
    expect((await ok.json()).values).toEqual({ rows: [{ doc: ref }] });
    const bad = await file({ rows: [{ doc: ref }, { doc: { id: 'nope', name: 'a', size: 1, type: '' } }] });
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ fieldErrors: { 'rows[1].doc': expect.any(String) } });
  });
});
