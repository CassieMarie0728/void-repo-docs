type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const tokenKey = (origin: string) => `void_connection_token_v1:${encodeURIComponent(origin)}`;

function writeChanges(changes: { store: Store; key: string; value: string | null }[]) {
  const previous: typeof changes = [];
  let completed = 0;
  try {
    for (const change of changes) previous.push({ ...change, value: change.store.getItem(change.key) });
    for (const change of changes) {
      if (change.value === null) change.store.removeItem(change.key);
      else change.store.setItem(change.key, change.value);
      completed++;
    }
  } catch {
    // Restore earlier writes if a later store is unavailable; rollback itself may also be blocked.
    for (let index = completed - 1; index >= 0; index--) {
      const change = previous[index];
      try {
        if (change.store.getItem(change.key) !== changes[index].value) continue;
        if (change.value === null) change.store.removeItem(change.key);
        else change.store.setItem(change.key, change.value);
      } catch {}
    }
    throw new Error('Could not update saved connection storage. Browser/app storage may be unavailable or full; the save could not be confirmed.');
  }
}

export function readConnectionToken(origin: string, persistent: Store, session: Store): string {
  const key = tokenKey(origin);
  const temporary = session.getItem(key);
  return temporary !== null ? temporary : persistent.getItem(key) || '';
}

export function saveConnectionToken(origin: string, token: string, remember: boolean, persistent: Store, session: Store, selectedUrl?: string) {
  const key = tokenKey(origin);
  writeChanges([
    { store: persistent, key, value: remember ? token.trim() : null },
    { store: persistent, key: 'void_remember_connection', value: String(remember) },
    ...(selectedUrl === undefined ? [] : [{ store: persistent, key: 'void_server_url', value: selectedUrl }]),
    { store: session, key, value: token.trim() },
    { store: session, key: 'void_server_token', value: null },
  ]);
}

export function forgetConnectionToken(origin: string, persistent: Store, session: Store) {
  const key = tokenKey(origin);
  writeChanges([
    { store: persistent, key, value: null },
    { store: session, key, value: '' },
    { store: session, key: 'void_server_token', value: null },
  ]);
}

// Return a readable legacy value even if session storage cannot accept its migration write.
export function migrateSessionToken(origin: string, persistent: Store, session: Store): string | undefined {
  const legacy = session.getItem('void_server_token');
  if (!legacy) return;
  const key = tokenKey(origin);
  if (session.getItem(key) !== null || persistent.getItem(key) !== null) {
    try { session.removeItem('void_server_token'); } catch {}
    return;
  }
  try {
    session.setItem(key, legacy.trim());
    session.removeItem('void_server_token');
  } catch { /* Keep using the readable legacy token for the selected backend this session. */ }
  return legacy.trim();
}
