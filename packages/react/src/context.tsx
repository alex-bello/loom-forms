import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { FormComponents, ReactFieldRegistry } from './types';

interface LoomFormsContextValue {
  registry?: ReactFieldRegistry;
  components?: Partial<FormComponents>;
}

const LoomFormsContext = createContext<LoomFormsContextValue>({});

export interface LoomFormsProviderProps {
  /** Field types available to every `<Form>` below. Replaces the parent's registry. */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over any from a parent provider. */
  components?: Partial<FormComponents>;
  children: ReactNode;
}

/**
 * Sets the registry and layout components for all forms below it. A design
 * system wraps its app (or exports a preconfigured provider) once instead of
 * passing props to every `<Form>`.
 */
export function LoomFormsProvider({ registry, components, children }: LoomFormsProviderProps) {
  const parent = useContext(LoomFormsContext);
  const value = useMemo<LoomFormsContextValue>(
    () => ({
      registry: registry ?? parent.registry,
      components: { ...parent.components, ...components },
    }),
    [parent, registry, components],
  );
  return <LoomFormsContext.Provider value={value}>{children}</LoomFormsContext.Provider>;
}

export function useLoomFormsContext(): LoomFormsContextValue {
  return useContext(LoomFormsContext);
}
