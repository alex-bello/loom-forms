import type { FileRef, UploadFunction } from '@loom-forms/react';

export interface FakeUploadOptions {
  /** `fail` makes every upload reject part-way through, to try the failed state and Retry. */
  mode: 'ok' | 'fail';
  /** How long a whole upload takes. */
  durationMs?: number;
}

let counter = 0;

/**
 * An uploader that sends nothing: it waits, reports progress, and answers with a
 * reference as a real server would. It stops at once when its signal aborts.
 */
export function createFakeUpload({ mode, durationMs = 1500 }: FakeUploadOptions): UploadFunction {
  return (file, { signal, onProgress }) =>
    new Promise<FileRef>((resolve, reject) => {
      const steps = 10;
      let step = 0;
      const stop = () => {
        clearInterval(timer);
        reject(new DOMException('Upload aborted', 'AbortError'));
      };
      const timer = setInterval(() => {
        step += 1;
        onProgress?.(step / steps);
        if (mode === 'fail' && step === 6) {
          clearInterval(timer);
          signal.removeEventListener('abort', stop);
          reject(new Error('The fake server rejected the upload'));
        } else if (step >= steps) {
          clearInterval(timer);
          signal.removeEventListener('abort', stop);
          counter += 1;
          resolve({ id: `fake-${counter}`, name: file.name, size: file.size, type: file.type });
        }
      }, durationMs / steps);
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    });
}
