export const REMEMBERED_LOGINS_STORAGE_KEY = 'rayflow.rememberedLogins';

export type RememberedLogin = {
  username: string;
  password?: string;
};

type LoginStorage = Pick<Storage, 'getItem' | 'setItem'>;

const MAX_REMEMBERED_LOGINS = 8;

export function readRememberedLogins(storage: LoginStorage): RememberedLogin[] {
  try {
    const parsed = JSON.parse(storage.getItem(REMEMBERED_LOGINS_STORAGE_KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const logins: RememberedLogin[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== 'object') continue;
      const candidate = value as Record<string, unknown>;
      const username = typeof candidate.username === 'string' ? candidate.username.trim() : '';
      if (!username || seen.has(username)) continue;
      seen.add(username);
      logins.push({
        username,
        ...(typeof candidate.password === 'string' && candidate.password
          ? { password: candidate.password }
          : {}),
      });
      if (logins.length === MAX_REMEMBERED_LOGINS) break;
    }
    return logins;
  } catch {
    return [];
  }
}

export function saveRememberedLogin(
  storage: LoginStorage,
  username: string,
  password: string,
  rememberPassword: boolean,
) {
  const normalizedUsername = username.trim();
  if (!normalizedUsername) return;

  const remaining = readRememberedLogins(storage).filter((login) => login.username !== normalizedUsername);
  const next = [
    {
      username: normalizedUsername,
      ...(rememberPassword && password ? { password } : {}),
    },
    ...remaining,
  ].slice(0, MAX_REMEMBERED_LOGINS);
  storage.setItem(REMEMBERED_LOGINS_STORAGE_KEY, JSON.stringify(next));
}

export function clearRememberedLoginPassword(storage: LoginStorage, username: string) {
  const normalizedUsername = username.trim();
  if (!normalizedUsername) return;

  const current = readRememberedLogins(storage);
  const next = current.map((login) =>
    login.username === normalizedUsername ? { username: login.username } : login,
  );
  if (next.some((login, index) => login.password !== current[index]?.password)) {
    storage.setItem(REMEMBERED_LOGINS_STORAGE_KEY, JSON.stringify(next));
  }
}
