import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import './tailwind.css'; // Tailwind v4: its layers come first, so the library's and the app's own (unlayered) styles win ties
import '@loom-forms/react/styles.css'; // optional: the library's default look for forms
import '@loom-forms/builder/styles.css'; // optional: the form builder's layout (the admin form editor)
import './app.css';
import { createApi } from './api';
import { App } from './App';
import { browserStorage, createRoleStore } from './role';

// One role store: the header's switcher writes it, and every API request reads it.
const roles = createRoleStore(browserStorage());
const api = createApi({ role: roles.get });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App api={api} roles={roles} />
    </BrowserRouter>
  </StrictMode>,
);
