import { describe, expect, it } from 'vitest';
import css from '../../../packages/react/styles.css?inline';

// Stand-in for a real-browser check: jsdom cannot lay anything out, so this reads the stylesheet as text.
describe('the grid styles', () => {
  it('give a repeating group directly inside a step or section grid a full row, like a section', () => {
    expect(css).toMatch(/\.lf-section-body > \.lf-repeat\s*\{[^}]*grid-column: 1 \/ -1/);
  });
});
