import { defaultCoreMessages, mergeMessages, type CoreMessages, type MessageOverrides, type RepeatDef } from '@loom-forms/core';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLoomFormsContext } from './context';

/**
 * Every string `@loom-forms/react` shows: core's catalog (validation and text
 * words) plus the renderer's own. Pass a partial catalog to
 * `<LoomFormsProvider messages>` or `<Form messages>`.
 */
export interface FormMessages extends CoreMessages {
  /** The submit button's label. `<Form submitLabel>` wins over it. */
  submit: string;
  /** For submit buttons that show progress while `onSubmit` is pending. */
  submitting: string;
  /** The wizard button that goes to the next step (and validates the current one). */
  next: string;
  /** The wizard button that goes back to the previous step. */
  back: string;
  /** The accessible name of the wizard's step indicator (the list of steps). */
  stepsLabel: string;
  /** Shown when `onStepComplete` threw or rejected: the user stays on the step. The error itself is never shown. */
  stepCompleteFailed: string;
  /** Announced (and not shown) after a wizard changes step: `step` and `total` count visible steps, from 1. */
  stepAnnouncement(step: number, total: number, title: string): string;
  /** The heading of a wizard's review state (`<Form review>`), shown after the last visible step. */
  reviewTitle: string;
  /** Announced (and not shown) when a wizard enters its review state. */
  reviewAnnouncement: string;
  /**
   * Announced (and not shown), in place of `stepAnnouncement`, when a Next on the way to the review shows a step that is
   * not completed instead (one an answer revealed, or one opened by Edit and left): says why the review did not show.
   */
  reviewIncompleteAnnouncement(step: number, total: number, title: string): string;
  /** The visible text of a step's Edit button on the built-in review page (`review: true` in the definition). */
  reviewEdit: string;
  /** The accessible name of a step's Edit button on the built-in review page; `title` is the step's title (its ID when that is empty). */
  editStep(title: string): string;
  /**
   * Shown on the built-in review page for unanswered fields. Unless it is given, it is the `emptyValue` in effect, so
   * an app that overrides `emptyValue` gets the same wording in the review.
   */
  reviewEmptyValue: string;
  /** Shown in the read-only view for unanswered fields. `<Form emptyText>` wins over it. */
  emptyValue: string;
  /** The empty first option of a dropdown without its own `placeholder`. */
  selectPlaceholder: string;
  /** A slider that has not been moved yet: its readout, and its spoken value. */
  notSet: string;
  /** The button that returns a slider to "not set". */
  clear: string;
  /** The label of a date range's first control. */
  rangeStart: string;
  /** The label of a date range's second control. */
  rangeEnd: string;
  /** A file field's button that opens the file picker. */
  chooseFile: string;
  /** The button that picks a different file for a field that has one. */
  replaceFile: string;
  /** The button that drops a file field's file. */
  removeFile: string;
  /** The button that stops an upload. */
  cancelUpload: string;
  /** The button that tries a failed upload again. */
  retryUpload: string;
  /** Shown when the chosen file's name has characters a file reference cannot hold (control, invisible or text-direction characters, odd spaces, a leading or trailing space, or nothing visible). */
  fileNameNotAllowed: string;
  /** Optional. Shown when the chosen file's name has a space that is not allowed (en, em, thin and other odd spaces). Falls back to `fileNameNotAllowed`. */
  fileNameOddSpace?: string;
  /** Optional. Shown when the chosen file's name has more than four spaces in a row. Falls back to `fileNameNotAllowed`. */
  fileNameTooManySpaces?: string;
  /** Optional. Shown when the chosen file's name has a zero-width joiner or non-joiner where a name may not have one. Falls back to `fileNameNotAllowed`. */
  fileNameJoiner?: string;
  /** Shown when the chosen file's name is longer than a file reference can hold; `max` is the limit in characters. */
  fileNameTooLong(max: number): string;
  /** Shown instead of a file control when no `upload` function was given. */
  uploadsUnavailable: string;
  /** Progress of an upload, announced as it changes; `fraction` is 0 to 1, or `undefined` when unknown. */
  uploading(name: string, fraction: number | undefined): string;
  /** Announced when an upload finished; `size` is written for people, such as `12.3 KB`. */
  uploaded(name: string, size: string): string;
  /** Announced and shown when an upload failed. The uploader's own error is never shown: it may name servers, paths or tokens. */
  uploadFailed(name: string): string;
  /** Shown and announced when the form is submitted while `name` is still uploading. */
  uploadInProgress(name: string): string;
  /** Announced when the user stopped an upload. */
  uploadCancelled(name: string): string;
  /** Announced when a file was removed from the field. */
  fileRemoved(name: string): string;
  /** The placeholder for a field whose type isn't registered. */
  unknownField(type: string, id: string): string;
  /** The button that adds an item to a repeating group. */
  addItem(repeat: RepeatDef): string;
  /** The button that removes an item; `item` is its heading, e.g. "Child 2". */
  removeItem(item: string, repeat: RepeatDef): string;
  /** The button that moves an item one place up. */
  moveItemUp(item: string, repeat: RepeatDef): string;
  /** The button that moves an item one place down. */
  moveItemDown(item: string, repeat: RepeatDef): string;
  /** Announced after an item is added; `item` is its heading. */
  itemAdded(item: string, repeat: RepeatDef): string;
  /** Announced after an item is removed; `item` is the heading it had. */
  itemRemoved(item: string, repeat: RepeatDef): string;
  /** Announced after an item is moved: its heading before (`from`) and after (`to`). */
  itemMoved(from: string, to: string, repeat: RepeatDef): string;
}

/** The English catalog `<Form>` uses when no messages are given. */
export const defaultFormMessages: FormMessages = {
  ...defaultCoreMessages,
  submit: 'Submit',
  submitting: 'Submitting…',
  next: 'Next',
  back: 'Back',
  stepsLabel: 'Steps',
  stepCompleteFailed: 'This step could not be completed. Please try again.',
  stepAnnouncement: (step, total, title) => `Step ${step} of ${total}: ${title}`,
  reviewTitle: 'Review your answers',
  reviewAnnouncement: 'Review your answers before you submit',
  reviewIncompleteAnnouncement: (step, total, title) => `Step ${step} of ${total}: ${title}. Complete this step before the review`,
  reviewEdit: 'Edit',
  editStep: (title) => `Edit ${title}`,
  reviewEmptyValue: '—',
  emptyValue: '—',
  selectPlaceholder: 'Select…',
  notSet: 'Not set',
  clear: 'Clear',
  rangeStart: 'Start date',
  rangeEnd: 'End date',
  chooseFile: 'Choose file',
  replaceFile: 'Replace',
  removeFile: 'Remove',
  cancelUpload: 'Cancel',
  retryUpload: 'Retry',
  fileNameNotAllowed: 'Rename the file and try again: its name has characters that cannot be used.',
  fileNameOddSpace: 'Rename the file and try again: its name has a space that cannot be used. Replace unusual spaces with plain ones.',
  fileNameTooManySpaces: 'Rename the file and try again: its name has too many spaces in a row.',
  fileNameJoiner: 'Rename the file and try again: its name has an invisible joiner character in a place where it cannot be used.',
  fileNameTooLong: (max) => `Rename the file and try again: its name is longer than ${max} characters.`,
  uploadsUnavailable: 'File uploads are not available.',
  uploading: (name, fraction) => (fraction === undefined ? `Uploading ${name}…` : `Uploading ${name}… ${Math.round(fraction * 100)}%`),
  uploaded: (name, size) => `Uploaded ${name} (${size})`,
  uploadFailed: (name) => `Could not upload ${name}`,
  uploadInProgress: (name) => `Wait for ${name} to finish uploading, or cancel it, before submitting`,
  uploadCancelled: (name) => `Upload of ${name} cancelled`,
  fileRemoved: (name) => `Removed ${name}`,
  unknownField: (type, id) => `Unknown field type “${type}” for field “${id}”`,
  addItem: (repeat) => `Add ${repeat.itemLabel ?? 'item'}`,
  removeItem: (item) => `Remove ${item}`,
  moveItemUp: (item) => `Move ${item} up`,
  moveItemDown: (item) => `Move ${item} down`,
  itemAdded: (item) => `${item} added`,
  itemRemoved: (item) => `${item} removed`,
  itemMoved: (from, to) => `${from} is now ${to}`,
};

/** The catalog in effect inside a `<Form>`, after its own `messages` prop. */
const FormMessagesContext = createContext<FormMessages | undefined>(undefined);

/** The defaults, then the providers' overrides, then a form's own. */
export function useResolvedMessages(own?: MessageOverrides<FormMessages>): FormMessages {
  const providers = useLoomFormsContext().messages;
  return useMemo(() => {
    const merged = mergeMessages(mergeMessages(defaultFormMessages, providers), own);
    // An app that replaces the generic file-name message but not the specific ones would otherwise show
    // our English text for them: leave them out so the field falls back to the app's own message.
    const given = (key: string) => (providers as Record<string, unknown> | undefined)?.[key] ?? (own as Record<string, unknown> | undefined)?.[key];
    // The review's empty text follows `emptyValue` unless it is given itself.
    const resolved: FormMessages = given('reviewEmptyValue') === undefined ? { ...merged, reviewEmptyValue: merged.emptyValue } : merged;
    if (given('fileNameNotAllowed') === undefined) return resolved;
    const trimmed: FormMessages = { ...resolved };
    for (const key of SPECIFIC_FILE_NAME_KEYS) if (given(key) === undefined) delete trimmed[key];
    return trimmed;
  }, [providers, own]);
}

const SPECIFIC_FILE_NAME_KEYS = ['fileNameOddSpace', 'fileNameTooManySpaces', 'fileNameJoiner'] as const;

/** Makes a form's catalog available to its components (see `useFormMessages`). */
export function FormMessagesProvider({ messages, children }: { messages: FormMessages; children: ReactNode }) {
  return <FormMessagesContext.Provider value={messages}>{children}</FormMessagesContext.Provider>;
}

/**
 * The message catalog in effect, for field and layout components: inside a
 * `<Form>` its catalog, elsewhere the providers' over the English defaults.
 * Design-system components use it to show translated text, for example
 * `messages.submitting` while a submit is pending.
 */
export function useFormMessages(): FormMessages {
  const inForm = useContext(FormMessagesContext);
  const outside = useResolvedMessages();
  return inForm ?? outside;
}
