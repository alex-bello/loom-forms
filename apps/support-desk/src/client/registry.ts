import { defaultRegistry } from '@loom-forms/react';
import { searchableSelectField } from './fields/searchableSelect';
import { severityField } from './fields/severity';
import { userPickerField } from './fields/userPicker';

/**
 * The field types every `<Form>` in the app can use: the library's built-ins
 * plus the app's own severity, searchable-select and user-picker types. Given once, to `<LoomFormsProvider>`.
 */
export const clientRegistry = defaultRegistry.with(severityField, searchableSelectField, userPickerField);
