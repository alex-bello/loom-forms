import { defaultCoreMessages, mergeMessages, type CoreMessages, type MessageOverrides } from '@loom-forms/core';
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
  /** The placeholder for a field whose type isn't registered. */
  unknownField(type: string, id: string): string;
}

/** The English catalog `<Form>` uses when no messages are given. */
export const defaultFormMessages: FormMessages = {
  ...defaultCoreMessages,
  submit: 'Submit',
  submitting: 'Submitting…',
  emptyValue: '—',
  selectPlaceholder: 'Select…',
  unknownField: (type, id) => `Unknown field type “${type}” for field “${id}”`,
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
