import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, type FormDef } from './schema';

const wizard = (extra: Record<string, unknown> = {}) => ({
  id: 'f',
  version: 1,
  layout: 'wizard',
  fields: [{ kind: 'step', id: 's', title: 'S', fields: [{ id: 'a', type: 'text' }] }],
  ...extra,
});

const standard = (extra: Record<string, unknown> = {}) => ({
  id: 'f',
  version: 1,
  fields: [{ id: 'a', type: 'text' }],
  ...extra,
});

const parsed = (input: unknown): FormDef => {
  const result = parseFormDef(input);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  return result.data;
};

const reviewIssues = (def: FormDef) => checkDefinition(def, coreRegistry).filter((issue) => issue.path === 'review');

describe('the review flag', () => {
  it('parses review: true and review: false, and keeps the value', () => {
    expect(parsed(wizard({ review: true })).review).toBe(true);
    expect(parsed(wizard({ review: false })).review).toBe(false);
    expect(parsed(wizard()).review).toBeUndefined();
  });

  it.each(['yes', 1, null])('rejects review %j with an issue at review', (review) => {
    const result = parseFormDef(wizard({ review }));
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain('review');
  });

  it('is listed in the JSON Schema as a boolean', () => {
    const properties = formDefJsonSchema().properties as Record<string, { type?: string }>;
    expect(properties.review).toMatchObject({ type: 'boolean' });
  });

  it('reports nothing for review: true on a wizard', () => {
    expect(checkDefinition(parsed(wizard({ review: true })), coreRegistry)).toEqual([]);
  });

  it('reports an error at review for review: true with a standard layout', () => {
    const found = reviewIssues(parsed(standard({ layout: 'standard', review: true })));
    expect(found).toEqual([{ path: 'review', severity: 'error', message: expect.stringContaining('layout: "wizard"') }]);
    expect(found[0]!.message).toContain('`review`');
  });

  it('reports an error at review for review: true with no layout', () => {
    expect(reviewIssues(parsed(standard({ review: true }))).map((issue) => issue.severity)).toEqual(['error']);
  });

  it('reports nothing for review: false, with any layout', () => {
    expect(checkDefinition(parsed(standard({ review: false })), coreRegistry)).toEqual([]);
    expect(checkDefinition(parsed(standard({ layout: 'standard', review: false })), coreRegistry)).toEqual([]);
    expect(checkDefinition(parsed(wizard({ review: false })), coreRegistry)).toEqual([]);
  });
});
