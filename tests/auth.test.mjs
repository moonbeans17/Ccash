import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, validSession } from '../api/access.mjs';

test('session is signed, expires, and cannot be altered',()=>{
  const secret='test-secret';
  const now=Date.now();
  const token=createSession(secret,now);
  assert.equal(validSession(token,secret,now),true);
  assert.equal(validSession(token,'different-secret',now),false);
  assert.equal(validSession(token+'x',secret,now),false);
  assert.equal(validSession(token,secret,now+8*60*60*1000),false);
  assert.equal(validSession(undefined,secret,now),false);
});

