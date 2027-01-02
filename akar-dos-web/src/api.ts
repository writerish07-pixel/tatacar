/** API client: unwraps `{ success, data, meta }` and renews the sign-in when it runs out. */
export type Role =
  | 'OWNER' | 'GM' | 'EV_MANAGER' | 'PV_MANAGER' | 'TL' | 'SALES' | 'RECEPTION' | 'FINANCE_MANAGER' | 'CASHIER_MANAGER' | 'ACCOUNTS_MANAGER'
  | 'ACCESSORIES_MANAGER' | 'PDI_MANAGER' | 'TD_COORDINATOR' | 'INSURANCE_EXEC' | 'RTO_EXEC' | 'CRM_EXEC';
export interface AuthUser { id: string; salesTeamId: string; name: string; role: Role; mustChangePassword?: boolean }
interface Session { accessToken: string; refreshToken: string; user: AuthUser }
export interface Meta { page?: number; total?: number; totalPages?: number }

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const KEY = 'akar_session';
let onSignOut = () => {};
export const whenSignedOut = (fn: () => void) => { onSignOut = fn; };

export function session(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
}
export function saveSession(s: Session | null): void {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else {
    localStorage.removeItem(KEY);
    onSignOut();
  }
}

async function send(path: string, method: string, body: unknown, token?: string): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, {
      method,
      headers: { ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
}

let renewing: Promise<boolean> | null = null;
/** One renewal at a time, across tabs too: a refresh token works only once. */
export function renew(oldAccess: string): Promise<boolean> {
  const work = async (): Promise<boolean> => {
    const now = session();
    if (!now) return false;
    if (now.accessToken !== oldAccess) return true;
    const res = await send('/auth/refresh', 'POST', { refreshToken: now.refreshToken });
    if (!res.ok) {
      if (res.status === 401) saveSession(null);
      return false;
    }
    saveSession(((await res.json()) as { data: Session }).data);
    return true;
  };
  if (!renewing) {
    const guarded = async (): Promise<boolean> => (navigator.locks ? await navigator.locks.request('akar-renew', work) : await work());
    renewing = guarded().finally(() => { renewing = null; });
  }
  return renewing;
}

export async function apiFull<T>(path: string, method = 'GET', body?: unknown): Promise<{ data: T; meta: Meta }> {
  const token = session()?.accessToken;
  let res = await send(path, method, body, token);
  if (res.status === 401 && token && (await renew(token))) res = await send(path, method, body, session()?.accessToken);
  const json = (await res.json().catch(() => null)) as
    | { success: true; data: T; meta: Meta }
    | { success: false; error: { message: string; details?: Array<{ message: string }> } }
    | null;
  if (!json) throw new ApiError('The server did not answer. Try again.', res.status);
  if (!json.success) {
    // The owner has just given this person a new password: they sign in with it.
    if (res.status === 403 && json.error.message === 'Choose your own password first' && !session()?.user.mustChangePassword) saveSession(null);
    if (res.status === 429) throw new ApiError('Too many tries. Wait a few minutes.', 429);
    throw new ApiError(json.error.details?.[0]?.message ?? json.error.message, res.status);
  }
  return json;
}
export const get = async <T,>(path: string): Promise<T> => (await apiFull<T>(path)).data;
export const post = async <T = unknown,>(path: string, body: unknown = {}): Promise<T> => (await apiFull<T>(path, 'POST', body)).data;
export const remove = async (path: string): Promise<unknown> => (await apiFull(path, 'DELETE')).data;
export const patch = async <T = unknown,>(path: string, body: unknown): Promise<T> => (await apiFull<T>(path, 'PATCH', body)).data;

export async function login(userId: string, password: string): Promise<AuthUser> {
  const s = await post<Session>('/auth/login', { userId, password });
  saveSession(s);
  return s.user;
}
export async function logout(): Promise<void> {
  const refreshToken = session()?.refreshToken;
  await post('/auth/logout', { refreshToken }).catch(() => undefined);
  saveSession(null);
}
