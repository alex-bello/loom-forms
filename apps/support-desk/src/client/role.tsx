import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { parseRole, ROLES, type Role } from '../shared/roles';

/**
 * The current demo role. It lives outside React so that `api.ts` can read it
 * for every request header, while components re-render when it changes.
 */
export interface RoleStore {
  get(): Role;
  set(role: Role): void;
  subscribe(listener: () => void): () => void;
}

const STORAGE_KEY = 'support-desk:role';

/** Keeps the role in `storage` when given; storage that throws (private mode, quota) is ignored. */
export function createRoleStore(storage?: Pick<Storage, 'getItem' | 'setItem'>): RoleStore {
  let role: Role = 'requester';
  try {
    role = parseRole(storage?.getItem(STORAGE_KEY));
  } catch {
    // Unreadable storage: start as requester.
  }
  const listeners = new Set<() => void>();
  return {
    get: () => role,
    set(next) {
      role = next;
      try {
        storage?.setItem(STORAGE_KEY, next);
      } catch {
        // Unwritable storage: the role still changes for this visit.
      }
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** `localStorage`, if this browser lets the page use it. */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const RoleContext = createContext<RoleStore | null>(null);

export function RoleProvider({ store, children }: { store: RoleStore; children: ReactNode }) {
  return <RoleContext.Provider value={store}>{children}</RoleContext.Provider>;
}

export function useRole(): [Role, (role: Role) => void] {
  const store = useContext(RoleContext);
  if (!store) throw new Error('useRole needs a <RoleProvider>');
  return [useSyncExternalStore(store.subscribe, store.get), store.set];
}

const ROLE_NAMES: Record<Role, string> = { requester: 'Requester', staff: 'Staff', admin: 'Admin' };

/** Admin may do everything staff may (D20). */
export const canSee = (role: Role, needed: Role) => role === needed || role === 'admin';

export function RoleSwitcher() {
  const [role, setRole] = useRole();
  return (
    <div className="role-switcher">
      <label htmlFor="role">
        Role <span className="muted">(demo only, not security)</span>
      </label>
      <select id="role" value={role} onChange={(event) => setRole(parseRole(event.target.value))}>
        {ROLES.map((option) => (
          <option key={option} value={option}>
            {ROLE_NAMES[option]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** What a page shows to a role that may not see it, whether the client or the server (403) noticed. */
export function SwitchRole({ title, needed }: { title: string; needed: Role }) {
  return (
    <>
      <h1>{title}</h1>
      <p className="notice">
        Switch to {ROLE_NAMES[needed]}
        {needed !== 'admin' && ' or Admin'} to view this page. Use the Role menu at the top.
      </p>
    </>
  );
}

/** Renders `children` only for `needed` (or admin); otherwise the switch-role message. */
export function RequireRole({ needed, title, children }: { needed: Role; title: string; children: ReactNode }) {
  const [role] = useRole();
  return canSee(role, needed) ? children : <SwitchRole title={title} needed={needed} />;
}
