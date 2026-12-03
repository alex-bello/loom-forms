import { defaultRegistry } from '@loom-forms/react';

/**
 * The field types this app renders: the built-ins with their default
 * components. Custom types are added here with `defaultRegistry.with(…)`,
 * and their rules in server/registry.ts as well.
 */
export const clientRegistry = defaultRegistry;
