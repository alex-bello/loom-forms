import { coreRegistry } from '@loom-forms/core';

/**
 * The field types the server validates with: the same types as the browser,
 * without their React components. `coreRegistry` holds the built-ins; custom
 * types register their core rules here too.
 */
export const serverRegistry = coreRegistry;
