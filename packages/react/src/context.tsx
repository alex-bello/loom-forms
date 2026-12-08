import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { mergeMessages, type MessageOverrides } from '@loom-forms/core';
import type { FormMessages } from './messages';
import type { FormComponents, ReactFieldRegistry, UploadErrorHandler, UploadFunction } from './types';

interface LoomFormsContextValue {
  registry?: ReactFieldRegistry;
  components?: Partial<FormComponents>;
  /** Message overrides from every provider above, innermost last. */
  messages?: MessageOverrides<FormMessages>;
  /** The uploader of `file` fields. */
  upload?: UploadFunction;
  /** Told when a `file` field's upload fails. */
  onUploadError?: UploadErrorHandler;
}

const LoomFormsContext = createContext<LoomFormsContextValue>({});

export interface LoomFormsProviderProps {
  /** Field types available to every `<Form>` below. Replaces the parent's registry. */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over any from a parent provider. */
  components?: Partial<FormComponents>;
  /**
   * Message overrides for every form below (see `FormMessages`), merged over
   * any from a parent provider. Entries left out keep their English default.
   * Custom field types can add keys of their own.
   */
  messages?: MessageOverrides<FormMessages>;
  /**
   * How `file` fields store a file (see `UploadFunction`); replaces a parent
   * provider's. `<Form upload>` wins over it. Without one a `file` field
   * shows a disabled control that says uploads are unavailable.
   */
  upload?: UploadFunction;
  /** Told when an upload fails, for logging (see `UploadErrorHandler`); `<Form onUploadError>` wins over it. */
  onUploadError?: UploadErrorHandler;
  children: ReactNode;
}

/**
 * Sets the registry and layout components for all forms below it. A design
 * system wraps its app (or exports a preconfigured provider) once instead of
 * passing props to every `<Form>`.
 */
export function LoomFormsProvider({ registry, components, messages, upload, onUploadError, children }: LoomFormsProviderProps) {
  const parent = useContext(LoomFormsContext);
  const value = useMemo<LoomFormsContextValue>(
    () => ({
      registry: registry ?? parent.registry,
      components: { ...parent.components, ...components },
      messages: parent.messages && messages ? mergeMessages(parent.messages, messages) : (messages ?? parent.messages),
      upload: upload ?? parent.upload,
      onUploadError: onUploadError ?? parent.onUploadError,
    }),
    [parent, registry, components, messages, upload, onUploadError],
  );
  return <LoomFormsContext.Provider value={value}>{children}</LoomFormsContext.Provider>;
}

export function useLoomFormsContext(): LoomFormsContextValue {
  return useContext(LoomFormsContext);
}
