import { z } from 'zod';
import { parseFormDef, type DefinitionIssue, type FormDef } from './schema';
import {
  StorageError,
  type CallOptions,
  type FormSummary,
  type StorageAdapter,
  type VersionSummary,
} from './storage';

/** Request headers, or a function that supplies them per request (for example a fresh auth token). */
export type HttpHeaders = HeadersInit | (() => HeadersInit | Promise<HeadersInit>);

export interface HttpStoreOptions {
  /**
   * Where the contract's routes live, without a trailing slash: `/api` gives
   * `/api/forms`, `/api/forms/{id}` and so on. Relative URLs resolve against
   * the page, as `fetch` resolves them.
   */
  baseUrl: string;
  /** Defaults to `globalThis.fetch`, looked up when each request is made. */
  fetch?: typeof globalThis.fetch;
  /**
   * Extra headers for every request. A function is called (and awaited) once
   * per request. The library never stores or logs their values.
   */
  headers?: HttpHeaders;
}

const formSummariesSchema = z.array(
  z.object({
    id: z.string().min(1),
    title: z.string().optional(),
    latestVersion: z.number().int().positive(),
    updatedAt: z.string(),
  }),
);

const versionSummariesSchema = z.array(z.object({ version: z.number().int().positive(), savedAt: z.string() }));

const conflictBodySchema = z.object({ actualVersion: z.number().int().positive().nullable(), message: z.string().optional() });

const invalidBodySchema = z.object({
  issues: z.array(
    z.object({ path: z.string(), message: z.string(), severity: z.enum(['error', 'warning']).default('error') }),
  ),
  message: z.string().optional(),
});

/**
 * WHATWG URLs treat `.` and `..` path segments (encoded or not) as relative
 * steps, so form IDs made only of dots cannot be addressed by the contract.
 */
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/** Encodes a form ID as one URL path segment, or rejects IDs no URL can carry. */
export function formIdSegment(formId: string): string {
  const segment = encodeURIComponent(formId);
  if (segment === '' || DOT_SEGMENT.test(segment)) {
    throw new StorageError('invalid', `Form id "${formId}" cannot be used in a URL`, {
      formId,
      issues: [{ path: 'id', message: 'Form ids "", "." and ".." cannot be addressed over HTTP', severity: 'error' }],
    });
  }
  return segment;
}

/**
 * A `StorageAdapter` that talks to a backend implementing the loom-forms
 * storage REST contract (`docs/storage-http-contract.md`). Every definition the
 * server returns is validated again here; anything unexpected rejects as
 * `corrupt`, and network failures or unexpected statuses as `unavailable`.
 */
export function createHttpStore(options: HttpStoreOptions): StorageAdapter {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  async function request(
    method: 'GET' | 'POST',
    path: string,
    { formId, body, signal }: { formId?: string; body?: unknown; signal?: AbortSignal },
  ): Promise<{ status: number; ok: boolean; text: string }> {
    signal?.throwIfAborted();
    const detail = { ...(formId === undefined ? {} : { formId }) };

    let headers: Headers;
    try {
      const extra = typeof options.headers === 'function' ? await options.headers() : options.headers;
      headers = new Headers(extra);
    } catch (cause) {
      signal?.throwIfAborted();
      throw new StorageError('unavailable', `Could not prepare the request headers for ${method} ${path}`, { ...detail, cause });
    }
    headers.set('Accept', 'application/json');
    if (body !== undefined) headers.set('Content-Type', 'application/json');

    const fetchImpl = options.fetch ?? globalThis.fetch;
    try {
      if (typeof fetchImpl !== 'function') throw new Error('fetch is not available in this environment');
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal === undefined ? {} : { signal }),
      });
      const text = await response.text();
      return { status: response.status, ok: response.ok, text };
    } catch (cause) {
      // A cancelled request rejects with the caller's reason, not a StorageError.
      signal?.throwIfAborted();
      throw new StorageError('unavailable', `${method} ${path} failed: ${cause instanceof Error ? cause.message : String(cause)}`, {
        ...detail,
        cause,
      });
    }
  }

  /** Parses a body as JSON, or rejects with `corrupt` for a success response. */
  function json(text: string, what: string, formId?: string): unknown {
    try {
      return JSON.parse(text);
    } catch (cause) {
      throw new StorageError('corrupt', `The server's ${what} is not valid JSON`, { ...(formId === undefined ? {} : { formId }), cause });
    }
  }

  /** Error bodies are a courtesy: the status decides the code, and a malformed body only loses detail. */
  function lenientJson(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  function unexpected(method: string, path: string, status: number, formId?: string): StorageError {
    return new StorageError('unavailable', `${method} ${path} answered ${status}`, {
      ...(formId === undefined ? {} : { formId }),
      status,
    });
  }

  function definitionFrom(text: string, formId: string, version: number | undefined): FormDef {
    const result = parseFormDef(json(text, `definition of "${formId}"`, formId));
    if (!result.success) {
      throw new StorageError('corrupt', `The server returned an invalid definition for "${formId}"`, { formId, issues: result.issues });
    }
    if (result.data.id !== formId || (version !== undefined && result.data.version !== version)) {
      throw new StorageError(
        'corrupt',
        `Asked for "${formId}"${version === undefined ? '' : ` v${version}`}, the server returned "${result.data.id}" v${result.data.version}`,
        { formId },
      );
    }
    return result.data;
  }

  return {
    async load(formId, version, callOptions?: CallOptions) {
      if (version !== undefined && !(Number.isSafeInteger(version) && version > 0)) return undefined;
      const path = `/forms/${formIdSegment(formId)}${version === undefined ? '' : `/versions/${version}`}`;
      const response = await request('GET', path, { formId, signal: callOptions?.signal });
      if (response.status === 404) return undefined;
      if (response.status !== 200) throw unexpected('GET', path, response.status, formId);
      return definitionFrom(response.text, formId, version);
    },

    async save(definition, { expectedVersion, signal }) {
      const formId = definition.id;
      const path = `/forms/${formIdSegment(formId)}/versions`;
      const response = await request('POST', path, { formId, body: { expectedVersion, definition }, signal });
      if (response.ok) return definitionFrom(response.text, formId, (expectedVersion ?? 0) + 1);
      if (response.status === 409) {
        const body = conflictBodySchema.safeParse(lenientJson(response.text));
        const actualVersion = body.success ? body.data.actualVersion : undefined;
        throw new StorageError('conflict', body.data?.message ?? `"${formId}" changed on the server; reload before saving`, {
          formId,
          ...(actualVersion === undefined ? {} : { actualVersion }),
          status: 409,
        });
      }
      if (response.status === 422) {
        const body = invalidBodySchema.safeParse(lenientJson(response.text));
        const issues: DefinitionIssue[] = body.success ? body.data.issues : [];
        throw new StorageError('invalid', body.data?.message ?? `The server rejected "${formId}" as invalid`, {
          formId,
          issues,
          status: 422,
        });
      }
      throw unexpected('POST', path, response.status, formId);
    },

    async list(callOptions?: CallOptions): Promise<FormSummary[]> {
      const response = await request('GET', '/forms', { signal: callOptions?.signal });
      if (response.status !== 200) throw unexpected('GET', '/forms', response.status);
      const result = formSummariesSchema.safeParse(json(response.text, 'form list'));
      if (!result.success) throw new StorageError('corrupt', 'The server returned a form list with an unexpected shape', { cause: result.error });
      return result.data;
    },

    async listVersions(formId, callOptions?: CallOptions): Promise<VersionSummary[]> {
      const path = `/forms/${formIdSegment(formId)}/versions`;
      const response = await request('GET', path, { formId, signal: callOptions?.signal });
      if (response.status === 404) return [];
      if (response.status !== 200) throw unexpected('GET', path, response.status, formId);
      const result = versionSummariesSchema.safeParse(json(response.text, `version list of "${formId}"`, formId));
      if (!result.success) {
        throw new StorageError('corrupt', `The server returned a version list for "${formId}" with an unexpected shape`, {
          formId,
          cause: result.error,
        });
      }
      if (result.data.some((item, index) => index > 0 && item.version <= result.data[index - 1]!.version)) {
        throw new StorageError('corrupt', `The server returned the versions of "${formId}" out of order`, { formId });
      }
      return result.data;
    },
  };
}
