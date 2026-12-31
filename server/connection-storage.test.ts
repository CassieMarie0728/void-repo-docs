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

test('blocked persistent writes do not activate a new session token', () => {
  const local = store(), session = store();
  const blocked = { ...local, setItem: () => { throw new Error('blocked'); } };
  assert.throws(() => saveConnectionToken('https://one.example', 'new', true, blocked, session, 'https://one.example'), /could not be confirmed/);
  assert.equal(readConnectionToken('https://one.example', local, session), '');
  assert.equal(local.getItem('void_server_url'), null);
});

test('a later session failure restores the earlier token, URL and remember preference', () => {
  const local = store(), session = store();
  saveConnectionToken('https://one.example', 'original', true, local, session, 'https://one.example');
  let fail = true;
  const flakySession = { ...session, setItem: (key: string, value: string) => {
    if (fail) { fail = false; throw new Error('blocked once'); }
    session.setItem(key, value);
  } };
  assert.throws(() => saveConnectionToken('https://two.example', 'new', false, local, flakySession, 'https://two.example'), /could not be confirmed/);
  assert.equal(local.getItem('void_server_url'), 'https://one.example');
  assert.equal(local.getItem('void_remember_connection'), 'true');
  assert.equal(readConnectionToken('https://one.example', local, session), 'original');
  assert.equal(readConnectionToken('https://two.example', local, session), '');
  fail = true;
  assert.throws(() => forgetConnectionToken('https://one.example', local, flakySession), /could not be confirmed/);
  assert.equal(readConnectionToken('https://one.example', local, session), 'original');
});

test('interleaved saves in two tabs cannot replace another origin token', () => {
  const local = store(), sessionOne = store(), sessionTwo = store();
  let interleave = true;
  const firstTab = { ...local, setItem: (key: string, value: string) => {
    if (interleave) {
      interleave = false;
      saveConnectionToken('https://two.example', 'two', true, local, sessionTwo);
    }
    local.setItem(key, value);
  } };
  saveConnectionToken('https://one.example', 'one', true, firstTab, sessionOne);
  assert.equal(readConnectionToken('https://one.example', local, store()), 'one');
  assert.equal(readConnectionToken('https://two.example', local, store()), 'two');
});

test('failed migration writes do not suppress a readable legacy token', () => {
  const local = store(), session = store();
  session.setItem('void_server_token', ' legacy ');
  const blocked = { ...session, setItem: () => { throw new Error('full'); } };
  assert.equal(migrateSessionToken('https://one.example', local, blocked), 'legacy');
  assert.equal(session.getItem('void_server_token'), ' legacy ');
  assert.equal(readConnectionToken('https://one.example', local, session), '');
});
