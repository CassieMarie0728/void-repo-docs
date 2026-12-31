import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetConnectionToken, migrateSessionToken, readConnectionToken, saveConnectionToken } from '../src/connection-storage.ts';

function store() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}

test('remembered backend tokens survive a new session and remain origin-specific', () => {
  const local = store(), session = store();
  saveConnectionToken('https://one.example', ' token-one ', true, local, session);
  saveConnectionToken('https://two.example', 'token-two', true, local, session);
  assert.equal(readConnectionToken('https://one.example', local, store()), 'token-one');
  assert.equal(readConnectionToken('https://two.example', local, store()), 'token-two');
  assert.equal(readConnectionToken('https://other.example', local, session), '');
  assert.equal(readConnectionToken('http://one.example', local, session), '');
});

test('session-only saves remove persistent copies and forgetting does not affect another backend', () => {
  const local = store(), session = store();
  saveConnectionToken('https://one.example', 'old', true, local, session);
  saveConnectionToken('https://two.example', 'other', true, local, session);
  saveConnectionToken('https://one.example', 'temporary', false, local, session);
  assert.equal(readConnectionToken('https://one.example', local, session), 'temporary');
  assert.equal(readConnectionToken('https://one.example', local, store()), '');
  forgetConnectionToken('https://two.example', local, session);
  assert.equal(readConnectionToken('https://two.example', local, store()), '');
  assert.equal(readConnectionToken('https://two.example', local, session), '');
  assert.equal(readConnectionToken('https://one.example', local, session), 'temporary');
});

test('legacy session tokens migrate once without overwriting saved tokens or becoming persistent', () => {
  const local = store(), session = store();
  session.setItem('void_server_token', 'legacy');
  migrateSessionToken('https://one.example', local, session);
  assert.equal(session.getItem('void_server_token'), null);
  assert.equal(readConnectionToken('https://one.example', local, session), 'legacy');
  migrateSessionToken('https://two.example', local, session);
  assert.equal(readConnectionToken('https://two.example', local, session), '');
  assert.equal(readConnectionToken('https://one.example', local, store()), '');
  saveConnectionToken('https://one.example', 'saved', true, local, session);
  session.setItem('void_server_token', 'stale');
  migrateSessionToken('https://one.example', local, session);
  assert.equal(readConnectionToken('https://one.example', local, session), 'saved');
});
