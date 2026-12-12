import { describe, expect, it } from 'vitest';
import { coreRegistry, getSelectOptions } from './builtins';
import { checkDefinition } from './registry';
import { parseFormDef, type FormDef } from './schema';
import { validateField, validateForm } from './validation';

const PASS_MESSAGE = 'Pass needs a score of at least 70';

const passOption = {
  value: 'pass',
  label: 'Pass',
  enabledIf: { field: 'score', gte: { setting: 'passThreshold' } },
  disabledMessage: PASS_MESSAGE,
};

const scanForm = (extra: Partial<FormDef> = {}): FormDef => ({
  id: 'review',
  version: 1,
  settings: { passThreshold: 70 },
  fields: [
    { id: 'score', type: 'number' },
    { id: 'outcome', type: 'select', props: { options: [passOption, { value: 'fail', label: 'Fail' }] } },
  ],
  ...extra,
});

const errorsFor = (values: Record<string, unknown>, def = scanForm()) => validateForm(def, values, coreRegistry);

describe('select option gating', () => {
  it('rejects a gated option below the threshold with the authored message', () => {
    expect(errorsFor({ score: 69, outcome: 'pass' })).toEqual({ outcome: PASS_MESSAGE });
  });

  it('accepts it at the threshold', () => {
    expect(errorsFor({ score: 70, outcome: 'pass' })).toEqual({});
  });

  it('rejects it when the score is empty (fails closed)', () => {
    expect(errorsFor({ score: null, outcome: 'pass' })).toEqual({ outcome: PASS_MESSAGE });
    expect(errorsFor({ outcome: 'pass' })).toEqual({ outcome: PASS_MESSAGE });
  });

  it('leaves an ungated option alone', () => {
    expect(errorsFor({ score: 1, outcome: 'fail' })).toEqual({});
  });

  it('falls back to the invalid-option message without a disabledMessage', () => {
    const { disabledMessage: _unused, ...bare } = passOption;
    const def = scanForm();
    def.fields[1] = { id: 'outcome', type: 'select', props: { options: [bare] } };
    expect(errorsFor({ score: 1, outcome: 'pass' }, def).outcome).toMatch(/not a valid|valid option|choose/i);
  });

  it('fails closed on an unknown setting or field', () => {
    const def = scanForm({ settings: {} });
    expect(errorsFor({ score: 100, outcome: 'pass' }, def)).toEqual({ outcome: PASS_MESSAGE });
  });

  it('gives the same message to a server-style validateField call with the form context', () => {
    const def = scanForm();
    const values = { score: 69, outcome: 'pass' };
    const select = def.fields[1]!;
    const viaForm = errorsFor(values).outcome;
    const direct = validateField(select as never, 'pass', coreRegistry, undefined, {
      values,
      evaluate: () => false,
      read: () => undefined,
      setting: () => undefined,
    });
    expect(direct).toBe(viaForm);
  });

  it('disables a gated option when validateField has no form to read', () => {
    expect(validateField(scanForm().fields[1] as never, 'pass', coreRegistry)).toBe(PASS_MESSAGE);
  });

  it('keeps enabledIf and disabledMessage in getSelectOptions', () => {
    expect(getSelectOptions({ options: [passOption] })).toEqual([passOption]);
  });

  it('works inside a repeating group, reading the same item', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      settings: { passThreshold: 70 },
      fields: [
        {
          kind: 'repeat',
          id: 'scans',
          fields: [
            { id: 'score', type: 'number' },
            { id: 'outcome', type: 'select', props: { options: [passOption] } },
          ],
        },
      ],
    } as never;
    const errors = validateForm(def, { scans: [{ score: 90, outcome: 'pass' }, { score: 10, outcome: 'pass' }] }, coreRegistry);
    expect(errors).toEqual({ 'scans[1].outcome': PASS_MESSAGE });
  });
});

describe('checkDefinition and parsing of gated options', () => {
  it('parses a definition with gated options', () => {
    expect(parseFormDef(scanForm()).success).toBe(true);
  });

  it('reports an unknown field or setting in enabledIf', () => {
    const def = scanForm();
    def.fields[1] = {
      id: 'outcome',
      type: 'select',
      props: { options: [{ value: 'pass', label: 'Pass', enabledIf: { field: 'nope', gte: { setting: 'missing' } } }] },
    };
    const issues = checkDefinition(def, coreRegistry);
    expect(issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([expect.stringContaining('unknown field "nope"'), expect.stringContaining('unknown setting "missing"')]),
    );
    expect(issues.find((issue) => issue.message.includes('"nope"'))?.path).toContain('options[0].enabledIf');
  });

  it('reports a malformed enabledIf or a blank disabledMessage', () => {
    const def = scanForm();
    def.fields[1] = {
      id: 'outcome',
      type: 'select',
      props: { options: [{ value: 'pass', label: 'Pass', disabledMessage: '' }] },
    };
    expect(checkDefinition(def, coreRegistry).some((issue) => issue.severity === 'error')).toBe(true);
  });

  it('reports no issues for a valid gated definition', () => {
    expect(checkDefinition(scanForm(), coreRegistry).filter((issue) => issue.severity === 'error')).toEqual([]);
  });
});
