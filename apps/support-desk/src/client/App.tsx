import { LoomFormsProvider } from '@loom-forms/react';
import { Link, NavLink, Route, Routes } from 'react-router';
import type { Api } from './api';
import { ApiProvider } from './context';
import { FillRequest } from './pages/FillRequest';
import { FormEditor } from './pages/FormEditor';
import { FormList } from './pages/FormList';
import { NewRequest } from './pages/NewRequest';
import { TicketDetail } from './pages/TicketDetail';
import { TicketList } from './pages/TicketList';
import { clientRegistry } from './registry';
import { canSee, RoleProvider, RoleSwitcher, useRole, type RoleStore } from './role';
import { NotFound } from './Status';

/**
 * The app shell. `<LoomFormsProvider>` sets the field types (the built-ins
 * and severity) and the uploader once for every `<Form>` below it; the router comes from
 * main.tsx (or a test). `roles` is the same store `api` reads its header from.
 *
 * Heading structure: each page has the `<h1>`, and a `<Form>` prints its
 * definition's title as an `<h2>` (with repeat items below it), so pages
 * don't repeat the form's title themselves.
 */
export function App({ api, roles }: { api: Api; roles: RoleStore }) {
  return (
    <ApiProvider api={api}>
      <RoleProvider store={roles}>
        <LoomFormsProvider registry={clientRegistry} upload={api.upload}>
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Header />
          <main id="main" className="app-main">
            <Routes>
              <Route path="/" element={<NewRequest />} />
              <Route path="/new/:formId" element={<FillRequest />} />
              <Route path="/tickets" element={<TicketList />} />
              <Route path="/tickets/:id" element={<TicketDetail />} />
              <Route path="/admin/forms" element={<FormList />} />
              <Route path="/admin/forms/new" element={<FormEditor />} />
              <Route path="/admin/forms/:id" element={<FormEditor />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
        </LoomFormsProvider>
      </RoleProvider>
    </ApiProvider>
  );
}

function Header() {
  const [role] = useRole();
  return (
    <header className="app-header">
      <Link to="/" className="app-name">
        Support desk
      </Link>
      <nav aria-label="Main">
        <NavLink to="/" end>
          New request
        </NavLink>
        {canSee(role, 'staff') && <NavLink to="/tickets">Tickets</NavLink>}
        {canSee(role, 'admin') && <NavLink to="/admin/forms">Forms</NavLink>}
      </nav>
      <RoleSwitcher />
    </header>
  );
}
