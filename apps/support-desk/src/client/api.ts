import { createHttpStore, type FieldErrors, type FormValues, type StorageAdapter, type UploadFunction } from '@loom-forms/react';
import { ROLE_HEADER, type Role } from '../shared/roles';
import type { User } from '../shared/userPicker';
import type { ErrorBody, NewTicket, Ticket, TicketSummary } from '../shared/tickets';
import { createUpload } from './upload';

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
  /** Staff only: every ticket, or those with one status, newest first. */
  listTickets(status: string | undefined, signal?: AbortSignal): Promise<TicketSummary[]>;
  /** Staff only. Resolves to `undefined` if there is no such ticket. */
  getTicket(id: number, signal?: AbortSignal): Promise<Ticket | undefined>;
  /** Staff only: up to 10 users whose name contains `query`. */
  searchUsers(query: string, signal?: AbortSignal): Promise<User[]>;
  /** Staff only. Resolves to `undefined` if there is no such user (any more). */
  getUser(id: number, signal?: AbortSignal): Promise<User | undefined>;
  /** Staff only: replaces the ticket's triage. */
  saveTriage(id: number, values: FormValues): Promise<Ticket>;
  /** The uploader of `file` fields, for `<LoomFormsProvider upload>`: `POST /api/files`, with progress and abort. */
  upload: UploadFunction;
  /** Staff only: the bytes of a stored file. Rejects with an `ApiError` (403, 404) if it can't be read. */
  downloadFile(id: string): Promise<Blob>;
}

export interface ApiOptions {
  /** Defaults to the browser's `fetch`; tests pass the server app instead. */
  fetch?: typeof globalThis.fetch;
  /** The current demo role, read for every request and sent in a header. */
  role?: () => Role;
  /** A new `XMLHttpRequest` for each upload; tests pass a stand-in that talks to the server app. */
  createRequest?: () => XMLHttpRequest;
}

export function createApi({ fetch: fetchImpl = (input, init) => globalThis.fetch(input, init), role = () => 'requester', createRequest }: ApiOptions = {}): Api {
  const headers = () => ({ [ROLE_HEADER]: role() });

  async function request<T>(method: string, path: string, { body, signal }: { body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers() },
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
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
    createTicket: (ticket) => request<Ticket>('POST', '/tickets', { body: ticket }),
    listTickets: async (status, signal) =>
      (await request<{ tickets: TicketSummary[] }>('GET', `/tickets${status ? `?status=${encodeURIComponent(status)}` : ''}`, { signal }))
        .tickets,
    getTicket: async (id, signal) => {
      try {
        return await request<Ticket>('GET', `/tickets/${id}`, { signal });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      }
    },
    searchUsers: async (query, signal) => (await request<{ users: User[] }>('GET', `/users?q=${encodeURIComponent(query)}`, { signal })).users,
    getUser: async (id, signal) => {
      try {
        return await request<User>('GET', `/users/${id}`, { signal });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      }
    },
    saveTriage: (id, values) => request<Ticket>('PUT', `/tickets/${id}/triage`, { body: { values } }),
    upload: createUpload({ role, createRequest }),
    downloadFile: async (id) => {
      let response: Response;
      try {
        response = await fetchImpl(`/api/files/${encodeURIComponent(id)}`, { headers: headers() });
      } catch {
        throw new ApiError(undefined, 'network', 'Could not reach the server. Check your connection and try again.');
      }
      if (!response.ok) {
        const error = ((await response.json().catch(() => undefined)) ?? {}) as Partial<ErrorBody>;
        throw new ApiError(response.status, error.error ?? 'unknown', error.message ?? `The server answered ${response.status}`);
      }
      return response.blob();
    },
  };
}
