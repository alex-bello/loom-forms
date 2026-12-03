import { LoomFormsProvider } from '@loom-forms/react';
import { Link, NavLink, Route, Routes } from 'react-router';
import { ApiProvider } from './context';
import type { Api } from './api';
import { FillRequest } from './pages/FillRequest';
import { NewRequest } from './pages/NewRequest';
import { clientRegistry } from './registry';
import { NotFound } from './Status';

/**
 * The app shell. `<LoomFormsProvider>` sets the field types once for every
 * `<Form>` below it; the router comes from main.tsx (or a test).
 *
 * Heading structure: each page has the `<h1>`, and a `<Form>` prints its
 * definition's title as an `<h2>` (with repeat items below it), so pages
 * don't repeat the form's title themselves.
 */
export function App({ api }: { api: Api }) {
  return (
    <ApiProvider api={api}>
      <LoomFormsProvider registry={clientRegistry}>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="app-header">
          <Link to="/" className="app-name">
            Support desk
          </Link>
          <nav aria-label="Main">
            <NavLink to="/" end>
              New request
            </NavLink>
          </nav>
        </header>
        <main id="main" className="app-main">
          <Routes>
            <Route path="/" element={<NewRequest />} />
            <Route path="/new/:formId" element={<FillRequest />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </LoomFormsProvider>
    </ApiProvider>
  );
}
