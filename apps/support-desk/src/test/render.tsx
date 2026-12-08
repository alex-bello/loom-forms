import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createApi } from '../client/api';
import { App } from '../client/App';
import { createRoleStore } from '../client/role';
import type { SupportDesk } from '../server/app';
import type { Role } from '../shared/roles';
import { fetchFor } from './desk';
import { FakeUploadRequest } from './xhr';

export interface RenderOptions {
  /** Defaults to the real server app; pass `fetchWith(…)` to fake some responses. */
  fetch?: typeof globalThis.fetch;
  role?: Role;
}

/** Renders the whole app at `path`, talking to `desk` as `role`. */
export function renderApp(desk: SupportDesk, path: string, { fetch = fetchFor(desk), role = 'requester' }: RenderOptions = {}) {
  const user = userEvent.setup();
  FakeUploadRequest.desk = desk;
  const roles = createRoleStore();
  roles.set(role);
  const result = render(
    <MemoryRouter initialEntries={[path]}>
      <App api={createApi({ fetch, role: roles.get, createRequest: () => new FakeUploadRequest() as unknown as XMLHttpRequest })} roles={roles} />
    </MemoryRouter>,
  );
  return { user, roles, ...result };
}

/** The server, except that requests matching `intercept` get its response instead. */
export function fetchWith(
  desk: SupportDesk,
  intercept: (request: Request) => Response | undefined | Promise<Response | undefined>,
): typeof globalThis.fetch {
  const real = fetchFor(desk);
  return async (input, init) => {
    const request = new Request(new URL(String(input), 'http://localhost'), init);
    return (await intercept(request.clone())) ?? real(input, init);
  };
}
