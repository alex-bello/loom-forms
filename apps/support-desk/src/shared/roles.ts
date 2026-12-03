/**
 * The demo's roles. The client picks one and sends it in a header; the server
 * trusts it. This shows where role checks go, but it is NOT access control:
 * anyone can send any header. Use your real authentication here.
 */
export const ROLES = ['requester', 'staff', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_HEADER = 'X-Demo-Role';

/** A missing or unknown role is treated as the least privileged one. */
export function parseRole(value: string | null | undefined): Role {
  return ROLES.find((role) => role === value) ?? 'requester';
}
