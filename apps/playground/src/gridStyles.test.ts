import { describe, expect, it } from 'vitest';
import css from '../../../packages/react/styles.css?inline';

// Stand-in for a real-browser check: jsdom cannot lay anything out, so this reads the stylesheet as text.
describe('the grid styles', () => {
  it('give a repeating group directly inside a step or section grid a full row', () => {
    expect(css).toMatch(/\.lf-section-body > \.lf-repeat\s*\{[^}]*grid-column: 1 \/ -1/);
  });

  it('no longer force a section to a full row: its --lf-span decides', () => {
    expect(css).not.toMatch(/\.lf-section-body > \.lf-section\b/);
    expect(css).not.toMatch(/\.lf-form-body > \.lf-section\b/);
    expect(css).toMatch(/\.lf-section-body > \*\s*\{[^}]*grid-column: span var\(--lf-span, 1\)/);
    expect(css).toMatch(/\.lf-form-body > \*\s*\{[^}]*grid-column: span var\(--lf-span, 1\)/);
  });

  it('reset --lf-span on containers, so a section span does not leak into its children', () => {
    expect(css).toMatch(/\.lf-section,[^{]*\.lf-section-body[^{]*\{ --lf-span: 1; \}/);
  });

  it('lay out the read-only view sections by --lf-span', () => {
    expect(css).toMatch(/\.lf-display\[data-columns\] > \.lf-display-section[^{]*\{ grid-column: span var\(--lf-span, 1\); \}/);
  });
});
