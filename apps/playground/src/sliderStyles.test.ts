import { describe, expect, it } from 'vitest';
import css from '../../../packages/react/styles.css?inline';

// Stand-in for a real-browser check: jsdom cannot lay anything out, so these read the stylesheet as text.
// Replace with browser tests when they exist (see the open questions in docs/form-library-design.md).
describe('the slider styles', () => {
  it('give a 44px touch target and take colours from the theme tokens, which follow dark mode', () => {
    expect(css).toMatch(/\.lf-slider-input\s*\{[^}]*min-height: 2\.75rem/);
    expect(css).toMatch(/\.lf-slider-input\s*\{[^}]*accent-color: var\(--lf-accent\)/);
  });

  it('use system colours in forced-colors (high contrast) mode', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toMatch(/\.lf-slider-input\s*\{[^}]*Highlight/);
    expect(forced).toMatch(/\.lf-slider-clear\s*\{[^}]*ButtonText/);
  });

  it('use no physical left or right properties, so right-to-left layouts mirror', () => {
    const slider = css.split('}').filter((rule) => /\.lf-slider/.test(rule)).join('}');
    expect(slider).not.toMatch(/(margin|padding|border)-(left|right)|\b(left|right)\s*:/);
  });
});
