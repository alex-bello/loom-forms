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
  emptyValue: '—',
  selectPlaceholder: 'Select…',
  notSet: 'Not set',
  clear: 'Clear',
  rangeStart: 'Start date',
  rangeEnd: 'End date',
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
  return useMemo(() => mergeMessages(mergeMessages(defaultFormMessages, providers), own), [providers, own]);
}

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
