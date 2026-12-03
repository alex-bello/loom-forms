import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '@loom-forms/react/styles.css'; // optional: the library's default look for forms
import './app.css';
import { createApi } from './api';
import { App } from './App';

const api = createApi();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App api={api} />
    </BrowserRouter>
  </StrictMode>,
);
