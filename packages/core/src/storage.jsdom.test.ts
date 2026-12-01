// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { createLocalStorageStore } from './storage';
import { describeStorageAdapter } from './test/storageConformance';

// The real Web Storage implementation (jsdom), via the default `globalThis.localStorage`.
beforeEach(() => localStorage.clear());

describeStorageAdapter('localStorage (jsdom)', () => createLocalStorageStore());

it('writes JSON strings to the real localStorage', async () => {
  await createLocalStorageStore({ prefix: 'demo' }).save({ id: 'f', version: 1, fields: [] }, { expectedVersion: null });
  expect(JSON.parse(localStorage.getItem('demo:form:f:v1')!)).toEqual({ id: 'f', version: 1, fields: [] });
});
