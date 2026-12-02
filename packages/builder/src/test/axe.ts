import axe from 'axe-core';

/**
 * Rules switched off in jsdom, and why. Each is covered elsewhere (see
 * docs/accessibility.md): contrast by the axe run in a real browser, and the
 * page-level rules by the host page, since these tests render one component.
 */
export const JSDOM_EXCLUDED_RULES: Readonly<Record<string, string>> = {
  'color-contrast': 'jsdom has no layout or computed colours; checked by the browser run',
  'color-contrast-enhanced': 'AAA, and needs layout like color-contrast',
  region: 'page-level: the host page provides landmarks around a form',
  'landmark-one-main': 'page-level: the host page provides the main landmark',
  'page-has-heading-one': 'page-level: the host page provides the top heading',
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
