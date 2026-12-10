import { MAX_FILE_NAME_LENGTH, fileFieldType, fileNameProblemCode, fileRefProblem, formatFileSize, getFileConstraints, isFileAccepted, isFileRef, isSafeFileName, type FileRef } from '@loom-forms/core';
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { useFormMessages, type FormMessages } from '../messages';
import { defineFieldType, type FieldDisplayProps, type FieldEditProps } from '../types';
import { useUpload, useUploadErrorHandler, useUploadTracker } from '../upload';

/** What the field is doing besides holding its value. `message` is shown, and announced through the status region. */
type Activity =
  | { kind: 'idle'; message: string; error: boolean; seq: number }
  | { kind: 'uploading'; file: File; message: string; error: false; fraction: number | undefined; refusals: number }
  | { kind: 'failed'; file: File; message: string; error: true; seq: number };

/**
 * The uploading state. Once a submit has been refused its message leads the status text until the
 * upload ends, followed by the progress wording so it keeps changing for a screen reader (the bar is
 * hidden from it). Each refusal remounts the text node (see `key` where it is rendered) so the status
 * region announces it again even when the string is unchanged.
 */
function uploadingActivity(file: File, fraction: number | undefined, refusals: number, messages: FormMessages): Activity {
  const progress = messages.uploading(file.name, fraction === undefined ? undefined : Math.floor(fraction * 10) / 10);
  const message = refusals > 0 ? `${messages.uploadInProgress(file.name)} ${progress}` : progress;
  return { kind: 'uploading', file, message, error: false, fraction, refusals };
}

const IDLE: Activity = { kind: 'idle', message: '', error: false, seq: 0 };

/**
 * A file field in four states.
 *
 * - **Idle:** a "Choose file" button, or, with a file, its name and size with Replace and Remove.
 * - **Uploading:** progress and Cancel (never disabled, so a disabled form can still stop an upload).
 * - **Failed:** a generic message (the uploader's own error is never shown), with Retry and a way to choose another file.
 * - **Unavailable:** with no `upload` function the control is disabled and says why.
 *
 * The value changes only when an upload has finished, so the form refuses a submit during
 * one (see `useUploadTracker`). Size and type are checked before anything is sent. The status line is a
 * `role="status"` region, so progress and results are announced, and focus returns to the
 * field's first button when the one that had it goes away.
 */
function FileEdit(p: FieldEditProps<FileRef | null>) {
  const messages = useFormMessages();
  const upload = useUpload();
  const tracker = useUploadTracker();
  const onUploadError = useUploadErrorHandler();
  // Read at call time, so a new `messages` object each render does not re-register the field with the form.
  const messagesRef = useRef(messages);
  const errorRef = useRef(onUploadError);
  const picker = useRef<HTMLInputElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const run = useRef<{ id: number; abort: AbortController; release: () => void } | undefined>(undefined);
  const runs = useRef(0);
  const refocus = useRef(false);
  // Each idle or failed status gets the next number, so the status element is new even for a repeated identical refusal.
  const seq = useRef(0);
  const nextSeq = () => ++seq.current;
  const [activity, setActivity] = useState<Activity>(IDLE);
  const latest = useRef(p.onChange);
  useLayoutEffect(() => {
    latest.current = p.onChange;
    messagesRef.current = messages;
    errorRef.current = onUploadError;
  });
  // An upload still running when the field goes away is stopped and its submit guard released, and its
  // result, if the uploader ignores the signal and settles anyway, is dropped: `current()` is false once `run.current` is cleared.
  useEffect(
    () => () => {
      run.current?.abort.abort();
      run.current?.release();
      run.current = undefined;
    },
    [],
  );
  // After a button that had focus disappears (Cancel, Remove, a finished upload) focus would fall to the page.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body || group.current?.contains(active)) document.getElementById(p.id)?.focus();
  });

  const value = isFileRef(p.value) ? p.value : null;
  const { accept, maxSizeBytes } = getFileConstraints(p.props);
  const label = p.field.label ?? p.field.id;
  const statusId = `${p.id}-status`;
  const uploading = activity.kind === 'uploading';
  const { id: controlId } = p;

  const start = (file: File) => {
    if (!upload) return;
    run.current?.abort.abort();
    run.current?.release();
    const abort = new AbortController();
    const id = ++runs.current;
    // The form's submit guard is registered here, not in an effect, so a submit fired before React has
    // rendered the uploading state is refused too. While uploading, the form asks the field to say why.
    const refuse = () =>
      setActivity((now) => (now.kind === 'uploading' ? uploadingActivity(now.file, now.fraction, now.refusals + 1, messagesRef.current) : now));
    tracker?.set(controlId, refuse);
    const release = () => {
      if (tracker?.get(controlId) === refuse) tracker.delete(controlId);
    };
    run.current = { id, abort, release };
    const current = () => run.current?.id === id;
    setActivity(uploadingActivity(file, undefined, 0, messagesRef.current));
    let lastPercent = -1;
    const onProgress = (reported: number) => {
      if (!current() || !Number.isFinite(reported)) return;
      const fraction = Math.min(Math.max(reported, 0), 1);
      const percent = Math.floor(fraction * 100);
      if (percent === lastPercent) return;
      lastPercent = percent;
      // The bar follows every percent; the words, which are announced, change only in tenths.
      setActivity((now) => uploadingActivity(file, fraction, now.kind === 'uploading' ? now.refusals : 0, messagesRef.current));
    };
    const fail = (error: unknown) => {
      try {
        // An async handler's rejection is dropped too, rather than left unhandled.
        const returned: unknown = errorRef.current?.(error, file);
        if (typeof (returned as PromiseLike<unknown> | undefined)?.then === 'function') Promise.resolve(returned).catch(() => undefined);
      } catch {
        // A logging hook must not break the field.
      }
      refocus.current = true;
      setActivity({ kind: 'failed', file, message: messagesRef.current.uploadFailed(file.name), error: true, seq: nextSeq() });
    };
    let result: Promise<FileRef>;
    try {
      result = Promise.resolve(upload(file, { signal: abort.signal, onProgress }));
    } catch (error) {
      result = Promise.reject(error);
    }
    result.then(
      (ref) => {
        if (!current()) return;
        release();
        run.current = undefined;
        // Stored data is untrusted and so is an app's uploader: only a well-formed reference becomes the value.
        // The reference is the error's `cause`: the file is stored but orphaned, and a handler can delete it.
        if (!isFileRef(ref)) return fail(new TypeError(`The uploader resolved with a malformed file reference: ${fileRefProblem(ref)}`, { cause: ref }));
        latest.current(ref);
        refocus.current = true;
        setActivity({ kind: 'idle', message: messagesRef.current.uploaded(ref.name, formatFileSize(ref.size)), error: false, seq: nextSeq() });
      },
      (error: unknown) => {
        if (!current()) return;
        release();
        run.current = undefined;
        fail(error);
      },
    );
  };

  const choose = (file: File) => {
    // The picker's `accept` is only a hint (users can pick "All files"), so check here.
    if (file.name.length > MAX_FILE_NAME_LENGTH) {
      setActivity({ kind: 'idle', message: messages.fileNameTooLong(MAX_FILE_NAME_LENGTH), error: true, seq: nextSeq() });
    } else if (!isSafeFileName(file.name)) {
      // Names pasted or synced from other systems sometimes hold invisible characters; the reference could not hold this one.
      const code = fileNameProblemCode(file.name);
      const specific = code === 'odd-space' ? messages.fileNameOddSpace : code === 'too-many-spaces' ? messages.fileNameTooManySpaces : code === 'joiner' ? messages.fileNameJoiner : undefined;
      setActivity({ kind: 'idle', message: specific ?? messages.fileNameNotAllowed, error: true, seq: nextSeq() });
    } else if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
      setActivity({ kind: 'idle', message: messages.fileTooLarge(formatFileSize(maxSizeBytes), p.field), error: true, seq: nextSeq() });
    } else if (!isFileAccepted({ name: file.name, type: file.type }, accept)) {
      setActivity({ kind: 'idle', message: messages.fileTypeNotAccepted(accept, p.field), error: true, seq: nextSeq() });
    } else start(file);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same file can be chosen again after a failure
    if (file) choose(file);
  };

  const cancel = () => {
    if (activity.kind !== 'uploading') return;
    run.current?.abort.abort();
    run.current?.release();
    run.current = undefined;
    refocus.current = true;
    setActivity({ kind: 'idle', message: messages.uploadCancelled(activity.file.name), error: false, seq: nextSeq() });
  };

  const remove = () => {
    if (!value) return;
    p.onChange(null);
    refocus.current = true;
    setActivity({ kind: 'idle', message: messages.fileRemoved(value.name), error: false, seq: nextSeq() });
  };

  const openPicker = () => picker.current?.click();
  const unavailable = !upload;
  const unavailableId = `${p.id}-unavailable`;
  const describedBy = [p.describedBy, unavailable ? unavailableId : undefined].filter(Boolean).join(' ') || undefined;

  // The first button carries the field's id: a failed submit focuses it and the label points at it.
  const first =
    activity.kind === 'uploading'
      ? { text: messages.cancelUpload, onClick: cancel, disabled: false, describedBy: [describedBy, statusId].filter(Boolean).join(' ') || undefined }
      : activity.kind === 'failed'
        ? { text: messages.retryUpload, onClick: () => start(activity.file), disabled: p.disabled || unavailable, describedBy }
        : { text: value ? messages.replaceFile : messages.chooseFile, onClick: openPicker, disabled: p.disabled || unavailable, describedBy };

  return (
    <div
      ref={group}
      className="lf-file"
      role="group"
      aria-label={label}
      data-state={unavailable && !uploading ? 'unavailable' : activity.kind}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && p.onBlur()}
    >
      {value && !uploading && (
        <span className="lf-file-current">
          <span className="lf-file-name">{value.name}</span> <span className="lf-file-size">({formatFileSize(value.size)})</span>
        </span>
      )}
      <div className="lf-file-actions">
        <button
          type="button"
          id={p.id}
          className="lf-file-button"
          aria-label={`${first.text} (${label})`}
          aria-describedby={first.describedBy}
          disabled={first.disabled}
          onClick={first.onClick}
        >
          {first.text}
        </button>
        {activity.kind === 'failed' && (
          <button type="button" className="lf-file-button" disabled={p.disabled || unavailable} onClick={openPicker}>
            {messages.chooseFile}
          </button>
        )}
        {value && !uploading && (
          <button type="button" className="lf-file-button" aria-label={`${messages.removeFile} ${value.name}`} disabled={p.disabled} onClick={remove}>
            {messages.removeFile}
          </button>
        )}
      </div>
      <div role="status" id={statusId} className="lf-file-status" data-error={activity.error || undefined}>
        {/* A new key per refusal or status (a counter on each idle and failed activity) makes a new element inside the live region, which is announced even if the text is the same. */}
        {activity.message && <span key={activity.kind === 'uploading' ? activity.refusals : `${activity.kind}-${activity.seq}`}>{activity.message}</span>}
      </div>
      {unavailable && (
        <p id={unavailableId} className="lf-file-unavailable">
          {messages.uploadsUnavailable}
        </p>
      )}
      {uploading && (
        // The bar is decoration: the status region says the same in words. Without a reported fraction it is indeterminate.
        <progress className="lf-file-progress" aria-hidden="true" max={1} value={activity.fraction} />
      )}
      <input
        ref={picker}
        type="file"
        name={p.name}
        className="lf-file-native"
        hidden
        tabIndex={-1}
        aria-hidden="true"
        accept={accept.length > 0 ? accept.join(',') : undefined}
        onChange={onPick}
      />
    </div>
  );
}

/** The file's name and size, as `toText` writes them, with each part in its own element for styling. */
function FileDisplay(p: FieldDisplayProps<FileRef | null>) {
  if (!isFileRef(p.value)) return <>{fileFieldType.toText(p.value, p.field)}</>;
  return (
    <>
      <span className="lf-file-name">{p.value.name}</span> <span className="lf-file-size">({formatFileSize(p.value.size)})</span>
    </>
  );
}

export const fileField = defineFieldType({ ...fileFieldType, Edit: FileEdit, Display: FileDisplay });
