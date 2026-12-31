type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const key = 'void_connection_tokens_v1';

function writeChanges(changes: { store: Store; key: string; value: string | null }[]) {
  const previous: typeof changes = [];
  try {
    for (const change of changes) previous.push({ ...change, value: change.store.getItem(change.key) });
    for (const change of changes) {
      if (change.value === null) change.store.removeItem(change.key);
      else change.store.setItem(change.key, change.value);
    }
  } catch {
    // Restore earlier writes if a later store is unavailable; rollback itself may also be blocked.
    for (const change of previous.reverse()) {
      try {
        if (change.value === null) change.store.removeItem(change.key);
        else change.store.setItem(change.key, change.value);
      } catch {}
    }
    throw new Error('Could not update saved connection storage. Browser/app storage may be unavailable or full; the save could not be confirmed.');
  }
}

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

export function saveConnectionToken(origin: string, token: string, remember: boolean, persistent: Store, session: Store, selectedUrl?: string) {
  const temporary = tokens(session);
  temporary[origin] = token.trim();
  const saved = tokens(persistent);
  if (remember) saved[origin] = token.trim();
  else delete saved[origin];
  writeChanges([
    { store: persistent, key, value: JSON.stringify(saved) },
    { store: persistent, key: 'void_remember_connection', value: String(remember) },
    ...(selectedUrl === undefined ? [] : [{ store: persistent, key: 'void_server_url', value: selectedUrl }]),
    { store: session, key, value: JSON.stringify(temporary) },
    { store: session, key: 'void_server_token', value: null },
  ]);
}

export function forgetConnectionToken(origin: string, persistent: Store, session: Store) {
  const saved = tokens(persistent);
  delete saved[origin];
  // An explicit empty session entry also prevents another tab's old persistent value being used.
  const temporary = tokens(session);
  temporary[origin] = '';
  writeChanges([
    { store: persistent, key, value: JSON.stringify(saved) },
    { store: session, key, value: JSON.stringify(temporary) },
    { store: session, key: 'void_server_token', value: null },
  ]);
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
