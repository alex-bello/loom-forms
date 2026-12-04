import { coreRegistry, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { FORM_KEY, issuesByItem } from './issues';

const message = (type: string) => `"" is not a ${type} value, so the field starts empty instead; remove the default`;

describe('issuesByItem', () => {
  it('puts a "" default warning under its field, and a default item’s under its repeating group', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'day', type: 'date', defaultValue: '' },
        {
          kind: 'repeat',
          id: 'kids',
          defaultValue: [{ age: 3 }, { age: '' }],
          fields: [
            { id: 'name', type: 'text', defaultValue: '' },
            { id: 'age', type: 'number' },
          ],
        },
      ],
    };
    const issues = issuesByItem(def, coreRegistry);
    expect(issues.get('day')).toEqual([{ path: 'fields[0].defaultValue', property: 'defaultValue', message: message('date'), severity: 'warning' }]);
    expect(issues.get('kids')).toEqual([
      { path: 'fields[1].defaultValue[1].age', property: 'defaultValue[1].age', message: message('number'), severity: 'warning' },
    ]);
    expect(issues.has('name')).toBe(false);
    expect(issues.has('age')).toBe(false);
    expect(issues.has(FORM_KEY)).toBe(false);
  });
});
