import { isValidElement } from 'react';

/**
 * A pseudo-locale for checking translations by eye: every string in `catalog`,
 * and every string a catalog function returns, wrapped in ⟦…⟧. Text without
 * the brackets did not come from a catalog.
 */
export function pseudo<T extends object>(catalog: T): T {
  const wrap = (value: unknown): unknown => {
    if (typeof value === 'string') return `⟦${value}⟧`;
    if (isValidElement(value)) return <span>⟦{value}⟧</span>;
    return value;
  };
  return Object.fromEntries(
    Object.entries(catalog).map(([key, value]) => [
      key,
      typeof value === 'function' ? (...args: unknown[]) => wrap((value as (...a: unknown[]) => unknown)(...args)) : wrap(value),
    ]),
  ) as T;
}
