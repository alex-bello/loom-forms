import axe from 'axe-core';

/**
 * Rules switched off in jsdom, and why. These tests render the whole app
 * (header, skip link, main landmark, a top heading per page), so the
 * page-level rules stay on; only contrast needs a real browser.
 */
export const JSDOM_EXCLUDED_RULES: Readonly<Record<string, string>> = {
  'color-contrast': 'jsdom has no layout or computed colours; check it in a browser',
  'color-contrast-enhanced': 'AAA, and needs layout like color-contrast',
};

/** WCAG 2.0–2.2 A and AA, plus axe's best practices. */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];

/** axe-core's violations under `root`, one readable line each, so a failing test says what and where. */
export async function axeViolations(root: Element = document.body): Promise<string[]> {
  const result = await axe.run(root, {
    runOnly: { type: 'tag', values: TAGS },
    rules: Object.fromEntries(Object.keys(JSDOM_EXCLUDED_RULES).map((rule) => [rule, { enabled: false }])),
    resultTypes: ['violations'],
  });
  return result.violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${violation.help} — ${node.target.join(' ')}`),
  );
}
