import { isFileRef, type FileRef, type UploadFunction } from '@loom-forms/react';
import { ROLE_HEADER, type Role } from '../shared/roles';
import type { ErrorBody } from '../shared/tickets';

export interface UploadOptions {
  /** The current demo role, read for every upload and sent in a header. */
  role: () => Role;
  /** A new request object; tests pass a stand-in, since jsdom can't reach the in-process server. */
  createRequest?: () => XMLHttpRequest;
}

/**
 * The `upload` function `<LoomFormsProvider>` gives every `file` field: it posts the file to
 * `POST /api/files` and resolves with the reference the server stored. `fetch` can't report
 * upload progress, so this uses `XMLHttpRequest`; aborting the signal aborts the request.
 */
export function createUpload({ role, createRequest = () => new XMLHttpRequest() }: UploadOptions): UploadFunction {
  return (file, { signal, onProgress }) =>
    new Promise<FileRef>((resolve, reject) => {
      if (signal.aborted) return reject(abortError());
      const request = createRequest();
      const finish = () => signal.removeEventListener('abort', cancel);
      const cancel = () => request.abort();
      request.open('POST', '/api/files');
      request.setRequestHeader(ROLE_HEADER, role());
      request.responseType = 'text';
      request.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(1, event.loaded / event.total));
      };
      request.onload = () => {
        finish();
        const body = parse(request.responseText);
        if (request.status === 201 && isFileRef(body)) return resolve(body);
        const error = (body ?? {}) as Partial<ErrorBody>;
        reject(new Error(error.message ?? `The server answered ${request.status}`));
      };
      request.onerror = () => {
        finish();
        reject(new Error('Could not reach the server'));
      };
      request.onabort = () => {
        finish();
        reject(abortError());
      };
      signal.addEventListener('abort', cancel, { once: true });
      const form = new FormData();
      form.append('file', file, file.name);
      request.send(form);
    });
}

const abortError = () => new DOMException('The upload was cancelled', 'AbortError');

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
