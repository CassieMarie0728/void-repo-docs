type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const key = 'void_connection_tokens_v1';

function tokens(store: Store): Record<string, string> {
  try {
    const value = JSON.parse(store.getItem(key) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([origin, token]) => /^https?:\/\//.test(origin) && typeof token === 'string')) as Record<string, string>;
  } catch { return {}; }
}

export function readConnectionToken(origin: string, persistent: Store, session: Store): string {
  const temporary = tokens(session);
  if (Object.hasOwn(temporary, origin)) return temporary[origin];
  return tokens(persistent)[origin] || '';
}

export function saveConnectionToken(origin: string, token: string, remember: boolean, persistent: Store, session: Store) {
  const temporary = tokens(session);
  temporary[origin] = token.trim();
  session.setItem(key, JSON.stringify(temporary));
  const saved = tokens(persistent);
  if (remember) saved[origin] = token.trim();
  else delete saved[origin];
  persistent.setItem(key, JSON.stringify(saved));
  persistent.setItem('void_remember_connection', String(remember));
  session.removeItem('void_server_token');
}

export function forgetConnectionToken(origin: string, persistent: Store, session: Store) {
  const saved = tokens(persistent);
  delete saved[origin];
  persistent.setItem(key, JSON.stringify(saved));
  // An explicit empty session entry also prevents another tab's old persistent value being used.
  const temporary = tokens(session);
  temporary[origin] = '';
  session.setItem(key, JSON.stringify(temporary));
  session.removeItem('void_server_token');
}

// Bind the previous session-only token to its already selected backend, once.
export function migrateSessionToken(origin: string, persistent: Store, session: Store) {
  const legacy = session.getItem('void_server_token');
  if (!legacy) return;
  const temporary = tokens(session);
  if (!Object.hasOwn(temporary, origin) && !Object.hasOwn(tokens(persistent), origin)) {
    temporary[origin] = legacy.trim();
    session.setItem(key, JSON.stringify(temporary));
  }
  session.removeItem('void_server_token');
}
