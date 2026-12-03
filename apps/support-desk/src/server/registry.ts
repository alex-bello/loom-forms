import { coreRegistry } from '@loom-forms/core';
import { severityCore } from '../shared/severity';

/**
 * The field types the server validates with: the same types as the browser,
 * without their React components. `coreRegistry` holds the built-ins; the
 * app's severity type adds its shared core rules (shared/severity.ts).
 */
export const serverRegistry = coreRegistry.with(severityCore);
