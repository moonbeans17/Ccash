import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLedger } from '../public/ledger.mjs';
import { mergeWorkspace,pending,Conflict } from '../public/sync.mjs';

const record=(id,actual)=>({id,month:'2026-12',date:'2026-12-23',name:id,group:'Expenses',planned:actual,actual});
const workspace=plans=>({me:{...emptyLedger(),plans}});

test('offline changes merge with other devices without duplicate records',()=>{
  const base=workspace([record('original',100)]);
  const local=workspace([record('original',100),record('phone',200)]);
  const remote=workspace([record('original',100),record('desktop',300)]);
  const merged=mergeWorkspace(base,local,remote);
  assert.deepEqual(merged.me.plans.map(p=>p.id).sort(),['desktop','original','phone']);
  assert.deepEqual(mergeWorkspace(base,local,merged).me.plans,merged.me.plans);
  assert.equal(pending({base,data:local}),true);
  assert.equal(pending({base:merged,data:merged}),false);
});
test('conflicts retain both changes until the user chooses a resolution',()=>{
  const base=workspace([record('same',100)]);
  const local=workspace([record('same',200)]);
  const remote=workspace([record('same',300),record('other',500)]);
  assert.throws(()=>mergeWorkspace(base,local,remote),Conflict);
  assert.deepEqual(mergeWorkspace(base,local,remote,'device').me.plans,[record('same',200),record('other',500)]);
  assert.deepEqual(mergeWorkspace(base,local,remote,'cloud').me.plans,remote.me.plans);
});
