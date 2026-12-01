import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { mergeMessages, type MessageOverrides } from '@loom-forms/core';
import type { FormMessages } from './messages';
import type { FormComponents, ReactFieldRegistry } from './types';

interface LoomFormsContextValue {
  registry?: ReactFieldRegistry;
  components?: Partial<FormComponents>;
  /** Message overrides from every provider above, innermost last. */
  messages?: MessageOverrides<FormMessages>;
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
  children: ReactNode;
}

/**
 * Sets the registry and layout components for all forms below it. A design
 * system wraps its app (or exports a preconfigured provider) once instead of
 * passing props to every `<Form>`.
 */
export function LoomFormsProvider({ registry, components, messages, children }: LoomFormsProviderProps) {
  const parent = useContext(LoomFormsContext);
  const value = useMemo<LoomFormsContextValue>(
    () => ({
      registry: registry ?? parent.registry,
      components: { ...parent.components, ...components },
      messages: parent.messages && messages ? mergeMessages(parent.messages, messages) : (messages ?? parent.messages),
    }),
    [parent, registry, components, messages],
  );
  return <LoomFormsContext.Provider value={value}>{children}</LoomFormsContext.Provider>;
}

export function useLoomFormsContext(): LoomFormsContextValue {
  return useContext(LoomFormsContext);
}
