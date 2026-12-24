/**
 * The matching rule of check-history.mjs, kept apart so it can be tested
 * without a git checkout (history.test.mjs).
 */

/**
 * Problems in `commits` (`{ hash, fields }`, where `fields` maps a name such
 * as "message" to its text): every field that contains one of `hosts`, a
 * subdomain included, in any letter case. The messages name the commit and
 * the field, never the host.
 */
export function historyProblems(commits, hosts) {
  const names = hosts.map((host) => host.toLowerCase());
  const problems = [];
  for (const { hash, fields } of commits) {
    for (const [field, text] of Object.entries(fields)) {
      const lower = (text ?? '').toLowerCase();
      if (names.some((host) => lower.includes(host))) problems.push(`${hash.startsWith('tag ') ? hash : hash.slice(0, 10)}: its ${field} contains a private host`);
    }
  }
  return problems;
}
