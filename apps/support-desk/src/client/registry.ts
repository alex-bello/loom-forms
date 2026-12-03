import { defaultRegistry } from '@loom-forms/react';
import { severityField } from './fields/severity';

/**
 * The field types every `<Form>` in the app can use: the library's built-ins
 * plus the app's own severity type. Given once, to `<LoomFormsProvider>`.
 */
export const clientRegistry = defaultRegistry.with(severityField);
