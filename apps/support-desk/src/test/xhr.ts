import type { SupportDesk } from '../server/app';

/**
 * A stand-in for `XMLHttpRequest` that sends the request to the server app in-process: jsdom's own
 * would try the network. It supports what `createUpload` uses: one POST with a `FormData` body,
 * headers, progress, `abort()`, and `onload`, `onerror` and `onabort`. A held request waits until `release()`.
 */
export class FakeUploadRequest {
  static hold = false;
  static held: FakeUploadRequest[] = [];
  static desk: SupportDesk;

  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  responseType = '';
  status = 0;
  responseText = '';
  aborted = false;
  private method = '';
  private url = '';
  private headers: Record<string, string> = {};

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  send(form: FormData) {
    void this.run(form);
  }

  release() {
    FakeUploadRequest.held = FakeUploadRequest.held.filter((request) => request !== this);
    void this.finish();
  }

  private body?: { bytes: Uint8Array; boundary: string };

  private async run(form: FormData) {
    this.body = await encodeMultipart(form);
    const total = this.body.bytes.length;
    this.upload.onprogress?.({ lengthComputable: true, loaded: Math.floor(total / 2), total });
    if (FakeUploadRequest.hold) FakeUploadRequest.held.push(this);
    else await this.finish();
  }

  private async finish() {
    if (this.aborted || !this.body) return;
    const total = this.body.bytes.length;
    this.upload.onprogress?.({ lengthComputable: true, loaded: total, total });
    const response = await FakeUploadRequest.desk.app.request(this.url, {
      method: this.method,
      headers: { ...this.headers, 'Content-Type': `multipart/form-data; boundary=${this.body.boundary}` },
      body: this.body.bytes as BodyInit,
    });
    this.status = response.status;
    this.responseText = await response.text();
    if (!this.aborted) this.onload?.();
  }
}

/** A multipart body made by hand: jsdom's `FormData` and `File` are not the ones the server's `Request` understands. */
async function encodeMultipart(form: FormData): Promise<{ bytes: Uint8Array; boundary: string }> {
  const boundary = `----test${Math.random().toString(16).slice(2)}`;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') {
      parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
    } else {
      parts.push(
        encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${value.name}"\r\nContent-Type: ${value.type}\r\n\r\n`),
        await readBytes(value),
        encoder.encode('\r\n'),
      );
    }
  }
  parts.push(encoder.encode(`--${boundary}--\r\n`));
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return { bytes, boundary };
}

function readBytes(file: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
