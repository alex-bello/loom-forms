import type { FieldTypeCore } from '@loom-forms/core';
import { z } from 'zod';

/** A user as the API returns it: the id that is stored, and the name people see. Nothing else is ever sent. */
export interface User {
  id: number;
  name: string;
}

/** Most users one search returns. */
export const MAX_USER_RESULTS = 10;

export const isUserId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/**
 * The user-picker field type's rules, with no React: the id of a user, or null
 * when nobody is chosen. The server registers exactly this (server/registry.ts)
 * and, after `validateForm`, checks that the user exists (server/values.ts);
 * the browser adds `Edit` and `Display` on top (client/fields/userPicker.tsx).
 *
 * Only the id is stored. The name is looked up when shown, so a rename
 * shows everywhere and a deleted user shows as unknown.
 */
export const userPickerCore: FieldTypeCore<number | null> = {
  type: 'user-picker',
  label: 'User picker',
  emptyValue: null,
  // No settings: an author can only add, label and require it.
  propsSchema: z.strictObject({}),
  // Text and markdown output have no directory to ask, so they say which user.
  toText: (value) => (isUserId(value) ? `User #${value}` : ''),
  // Runs only for non-empty values; `required` is the generic rule's job.
  validate: (value) => (isUserId(value) ? undefined : 'Choose a user from the list'),
};
