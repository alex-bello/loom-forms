import { coreRegistry } from '@loom-forms/core';
import { searchableSelectCore } from '../shared/searchableSelect';
import { severityCore } from '../shared/severity';

/**
 * The field types the server validates with: the same types as the browser,
 * without their React components. `coreRegistry` holds the built-ins; the
 * app's severity and searchable-select types add their shared core rules
 * (shared/severity.ts, shared/searchableSelect.ts).
 */
export const serverRegistry = coreRegistry.with(severityCore, searchableSelectCore);
