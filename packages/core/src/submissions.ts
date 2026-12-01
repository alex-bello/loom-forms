import { migrateValues } from './migrations';
import type { FormDef, FormValues } from './schema';
import { StorageError, type StorageAdapter } from './storage';

/**
 * One response to a form, as a host stores it: the values together with the
 * definition version they were collected with, so they can always be shown
 * against that exact version (or migrated forward).
 */
export interface Submission {
  formId: string;
  definitionVersion: number;
  values: FormValues;
}

/** Records values against the definition they were collected with. */
export function createSubmission(definition: FormDef, values: FormValues): Submission {
  return { formId: definition.id, definitionVersion: definition.version, values };
}

/** The exact definition version a submission was collected with, or `undefined` if it is not stored. */
export function loadSubmissionDefinition(store: StorageAdapter, submission: Submission): Promise<FormDef | undefined> {
  return store.load(submission.formId, submission.definitionVersion);
}

/**
 * A submission's values migrated to a later version (the latest by default):
 * loads every version after the one it was collected with and applies their
 * `migrations` in order. Resolves to `undefined` if the form or the target
 * version is not stored; a gap in the version history is `corrupt`.
 */
export async function migrateSubmission(
  store: StorageAdapter,
  submission: Submission,
  toVersion?: number,
): Promise<{ definition: FormDef; values: FormValues } | undefined> {
  const target = await store.load(submission.formId, toVersion);
  if (!target) return undefined;
  if (target.version < submission.definitionVersion) {
    throw new RangeError(
      `Cannot migrate "${submission.formId}" backwards from version ${submission.definitionVersion} to ${target.version}`,
    );
  }
  const laterVersions: FormDef[] = [];
  for (let version = submission.definitionVersion + 1; version < target.version; version += 1) {
    const definition = await store.load(submission.formId, version);
    if (!definition) {
      throw new StorageError('corrupt', `Version ${version} of "${submission.formId}" is missing from its history`, {
        formId: submission.formId,
      });
    }
    laterVersions.push(definition);
  }
  if (target.version > submission.definitionVersion) laterVersions.push(target);
  return { definition: target, values: migrateValues(submission.values, laterVersions) };
}
