// @vitest-environment node
import { checkDefinition, coreRegistry, validateForm, type FieldDef, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { serverRegistry } from '../server/registry';
import { severityCore } from './severity';
import { TICKET_STATUSES, TRIAGE_DEFINITION } from './triage';

const field: FieldDef = { id: 'severity', type: 'severity', label: 'Severity' };

describe('severity core rules', () => {
  it('reads as its label in text output, and as nothing when empty', () => {
    expect(severityCore.toText('critical', field)).toBe('Critical');
    expect(severityCore.toText(null, field)).toBe('');
    expect(severityCore.toText('legacy', field)).toBe('legacy');
  });

  it('accepts the four levels only', () => {
    for (const level of ['low', 'medium', 'high', 'critical']) expect(severityCore.validate?.(level, field)).toBeUndefined();
    expect(severityCore.validate?.('urgent', field)).toBe('Choose Low, Medium, High or Critical');
  });

  it('is empty as null, so `required` applies', () => {
    const form: FormDef = { id: 'f', version: 1, fields: [{ ...field, required: true }] };
    expect(validateForm(form, { severity: null }, serverRegistry)).toEqual({ severity: expect.any(String) });
    expect(validateForm(form, { severity: 'low' }, serverRegistry)).toEqual({});
  });

  it('takes no settings', () => {
    expect(severityCore.propsSchema?.safeParse({}).success).toBe(true);
    expect(severityCore.propsSchema?.safeParse({ colour: 'red' }).success).toBe(false);
    expect(coreRegistry.has('severity')).toBe(false);
    expect(serverRegistry.has('severity')).toBe(true);
  });
});

describe('triage definition', () => {
  it('uses only types and settings the server knows', () => {
    expect(checkDefinition(TRIAGE_DEFINITION, serverRegistry)).toEqual([]);
  });

  it('offers exactly the ticket statuses', () => {
    const status = TRIAGE_DEFINITION.fields.find((item) => 'id' in item && item.id === 'status') as FieldDef;
    expect((status.props as { options: unknown[] }).options).toEqual(TICKET_STATUSES.map(({ value, label }) => ({ value, label })));
  });
});
