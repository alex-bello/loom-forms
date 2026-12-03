import { Link } from 'react-router';
import type { Load } from './useLoad';

/** What a page shows while its data loads or after loading failed. */
export function LoadStatus({ state, what }: { state: Exclude<Load<unknown>, { status: 'done' }>; what: string }) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="muted">
        Loading {what}…
      </p>
    );
  }
  const message = state.error instanceof Error ? state.error.message : String(state.error);
  return (
    <div role="alert" className="notice notice-error">
      <p>
        Could not load {what}. {message}
      </p>
      <button type="button" onClick={state.retry}>
        Retry
      </button>
    </div>
  );
}

export function NotFound({ what = 'page' }: { what?: string }) {
  return (
    <>
      <h1>Not found</h1>
      <p>This {what} doesn’t exist, or it was removed.</p>
      <p>
        <Link to="/">Back to New request</Link>
      </p>
    </>
  );
}
