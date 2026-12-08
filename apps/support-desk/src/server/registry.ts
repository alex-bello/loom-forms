import { coreRegistry } from '@loom-forms/core';
import { searchableSelectCore } from '../shared/searchableSelect';
import { severityCore } from '../shared/severity';
import { userPickerCore } from '../shared/userPicker';

/**
 * The field types the server validates with: the same types as the browser,
 * without their React components. `coreRegistry` holds the built-ins; the
 * app's severity, searchable-select and user-picker types add their shared
 * core rules (shared/severity.ts, shared/searchableSelect.ts, shared/userPicker.ts).
 */
export const serverRegistry = coreRegistry.with(severityCore, searchableSelectCore, userPickerCore);
