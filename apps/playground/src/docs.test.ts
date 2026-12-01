import { describe, expect, it } from 'vitest';
import guide from '../../../docs/custom-field-types.md?raw';

/** The playground's sources, keyed like `apps/playground/src/fields/address.tsx`. */
const sources = Object.fromEntries(
  Object.entries(import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })).map(([path, text]) => [
    `apps/playground/src/${path.slice(2)}`,
    text,
  ]),
);

/** Code blocks in the guide that are marked `<!-- quote: path -->`. */
const quoted = [...guide.matchAll(/<!-- quote: (\S+) -->\n```\w*\n([\s\S]*?)\n```/g)].map((match) => ({ path: match[1]!, code: match[2]! }));

describe('docs/custom-field-types.md', () => {
  it('quotes the worked example', () => {
    expect(quoted.length).toBeGreaterThanOrEqual(6);
    expect(guide.match(/<!-- quote:/g)).toHaveLength(quoted.length);
  });

  it.each(quoted.map(({ path, code }, index) => [index + 1, path, code] as const))('quote %i is still in %s word for word', (_index, path, code) => {
    expect(sources[path], `no playground source ${path}`).toBeDefined();
    expect(sources[path]).toContain(code);
  });
});
