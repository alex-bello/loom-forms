import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { applyMigrations, migrateValues } from './migrations';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, type FormDef, type MigrationStep } from './schema';

describe('migration schema', () => {
  const parseSteps = (migrations: unknown) =>
    parseFormDef({ id: 'f', version: 2, fields: [{ id: 'a', type: 'text' }], migrations });

  it('accepts every step kind', () => {
    expect(
      parseSteps([
        { op: 'rename', from: 'old', to: 'a' },
        { op: 'drop', field: 'gone' },
        { op: 'mapValues', field: 'a', map: { x: 'y', n: 1, b: null } },
        { op: 'setDefault', field: 'a', value: { nested: [1] } },
      ]).success,
    ).toBe(true);
    expect(JSON.stringify(formDefJsonSchema())).toContain('"setDefault"');
  });

  it.each([
    [[{ op: 'move', from: 'a', to: 'b' }], 'migrations[0].op'],
    [[{ op: 'rename', from: 'a' }], 'migrations[0].to'],
    [[{ op: 'drop', field: 'a', extra: 1 }], 'migrations[0]'],
    [[{ op: 'drop', field: 'bad id' }], 'migrations[0].field'],
    [[{ op: 'rename', from: '__proto__', to: 'a' }], 'migrations[0].from'],
    [[{ op: 'mapValues', field: 'a', map: ['x'] }], 'migrations[0].map'],
    ['not an array', 'migrations'],
  ])('rejects %o at %s', (migrations, path) => {
    const result = parseSteps(migrations);
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain(path);
  });
});

describe('applyMigrations', () => {
  const values = { phone: '555', fax: '1', ticket: 'gold', extra: { keep: true } };

  it.each<[string, MigrationStep[], Record<string, unknown>]>([
    ['renames into a nested path', [{ op: 'rename', from: 'phone', to: 'contact.phone' }], { contact: { phone: '555' }, fax: '1', ticket: 'gold', extra: { keep: true } }],
    ['renames out of a nested path', [{ op: 'rename', from: 'extra.keep', to: 'kept' }], { phone: '555', fax: '1', ticket: 'gold', extra: {}, kept: true }],
    ['overwrites the rename target', [{ op: 'rename', from: 'phone', to: 'fax' }], { fax: '555', ticket: 'gold', extra: { keep: true } }],
    ['ignores a rename of a missing value', [{ op: 'rename', from: 'missing', to: 'fax' }], values],
    ['drops a value', [{ op: 'drop', field: 'fax' }], { phone: '555', ticket: 'gold', extra: { keep: true } }],
    ['ignores a drop of a missing value', [{ op: 'drop', field: 'nope.deep' }], values],
    ['maps a string value', [{ op: 'mapValues', field: 'ticket', map: { gold: 'vip' } }], { ...values, ticket: 'vip' }],
    ['maps to a non-string', [{ op: 'mapValues', field: 'ticket', map: { gold: null } }], { ...values, ticket: null }],
    ['leaves unmapped strings', [{ op: 'mapValues', field: 'ticket', map: { silver: 'std' } }], values],
    ['does not map inherited keys', [{ op: 'mapValues', field: 'ticket', map: {} }], values],
    ['sets a default when missing', [{ op: 'setDefault', field: 'guests', value: 0 }], { ...values, guests: 0 }],
    ['keeps an existing value over the default', [{ op: 'setDefault', field: 'ticket', value: 'std' }], values],
    [
      'applies steps in order',
      [
        { op: 'rename', from: 'ticket', to: 'plan' },
        { op: 'mapValues', field: 'plan', map: { gold: 'vip' } },
        { op: 'setDefault', field: 'ticket', value: 'none' },
      ],
      { phone: '555', fax: '1', plan: 'vip', ticket: 'none', extra: { keep: true } },
    ],
  ])('%s', (_name, steps, expected) => {
    expect(applyMigrations(values, steps)).toEqual(expected);
  });

  it('does not map a value through Object.prototype keys', () => {
    expect(applyMigrations({ a: 'toString' }, [{ op: 'mapValues', field: 'a', map: {} }])).toEqual({ a: 'toString' });
  });

  it('never mutates the input', () => {
    const input = structuredClone(values);
    applyMigrations(input, [
      { op: 'rename', from: 'extra.keep', to: 'contact.keep' },
      { op: 'drop', field: 'fax' },
    ]);
    expect(input).toEqual(values);
  });
});

describe('migrateValues', () => {
  it('applies each later version’s steps in order', () => {
    const v2: FormDef = { id: 'f', version: 2, fields: [], migrations: [{ op: 'rename', from: 'a', to: 'b' }] };
    const v3: FormDef = { id: 'f', version: 3, fields: [], migrations: [{ op: 'rename', from: 'b', to: 'c' }] };
    const v4: FormDef = { id: 'f', version: 4, fields: [] };
    expect(migrateValues({ a: 1 }, [v2, v3, v4])).toEqual({ c: 1 });
    expect(migrateValues({ a: 1 }, [])).toEqual({ a: 1 });
  });
});

describe('checkDefinition for migrations', () => {
  it('warns about steps that write to missing fields or remove fields that still exist', () => {
    const def: FormDef = {
      id: 'f',
      version: 2,
      fields: [
        { id: 'name', type: 'text' },
        { kind: 'section', id: 's', fields: [{ id: 'contact.phone', type: 'text' }] },
      ],
      migrations: [
        { op: 'rename', from: 'phone', to: 'contact.phone' },
        { op: 'rename', from: 'name', to: 'fullName' },
        { op: 'drop', field: 'name' },
        { op: 'drop', field: 'fax' },
        { op: 'mapValues', field: 'ticket', map: {} },
        { op: 'setDefault', field: 'contact.phone', value: '' },
      ],
    };
    expect(checkDefinition(def, coreRegistry).map(({ path, severity, message }) => `${severity} ${path}: ${message}`)).toEqual([
      'warning migrations[1].to: Renames to "fullName", which is not a field of this version',
      'warning migrations[1].from: Renames "name" away, but it is still a field of this version',
      'warning migrations[2].field: Drops "name", but it is still a field of this version',
      'warning migrations[4].field: "ticket" is not a field of this version',
    ]);
  });
});
