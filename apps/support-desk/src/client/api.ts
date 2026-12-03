import { createHttpStore, type FieldErrors, type StorageAdapter } from '@loom-forms/react';
import { ROLE_HEADER, type Role } from '../shared/roles';
import type { ErrorBody, NewTicket, Ticket } from '../shared/tickets';

/** A failed API call. `fieldErrors` is set when the server rejected the answers (422). */
export class ApiError extends Error {
  constructor(
    readonly status: number | undefined,
    readonly code: string,
    message: string,
    readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface Api {
  /** Form definitions, through the library's storage contract (`/api/forms`). */
  store: StorageAdapter;
  createTicket(ticket: NewTicket): Promise<Ticket>;
}

export interface ApiOptions {
  /** Defaults to the browser's `fetch`; tests pass the server app instead. */
  fetch?: typeof globalThis.fetch;
  /** The current demo role, sent with every request. */
  role?: () => Role;
}

export function createApi({ fetch: fetchImpl = (input, init) => globalThis.fetch(input, init), role = () => 'requester' }: ApiOptions = {}): Api {
  const headers = () => ({ [ROLE_HEADER]: role() });

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError(undefined, 'network', 'Could not reach the server. Check your connection and try again.');
    }
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const error = (data ?? {}) as Partial<ErrorBody>;
      throw new ApiError(response.status, error.error ?? 'unknown', error.message ?? `The server answered ${response.status}`, error.fieldErrors);
    }
    return data as T;
  }

  return {
    // The same `StorageAdapter` interface as the server's SQLite store, over HTTP.
    store: createHttpStore({ baseUrl: '/api', headers, fetch: fetchImpl }),
    createTicket: (ticket) => request<Ticket>('POST', '/tickets', ticket),
  };
}
