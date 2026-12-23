import { emptyLedger, validateLedger } from './ledger.mjs?v=8';

const keys=['me','wife','household'];
const collections=['accounts','transactions','budgets','plans','sharedBills','shopping','notes'];
const normalized = value => Array.isArray(value)?value.map(normalized):value && typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalized(value[k])])):value;
export const same=(a,b)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
export const pending=state=>!!state&&!same(state.base,state.data);
export class Conflict extends Error { constructor(){super('Conflicting changes need review. Your device changes are saved.');} }
function choose(base,local,remote,resolution) {
  if (same(local,base)) return remote;
  if (same(remote,base)||same(local,remote)) return local;
  if (resolution==='device') return local;
  if (resolution==='cloud') return remote;
  throw new Conflict();
}
function mergeMap(base,local,remote,resolution) {
  const merged={};
  for(const k of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])) {
    const value=choose(base[k],local[k],remote[k],resolution);
    if(value!==undefined) merged[k]=value;
  }
  return merged;
}
export function mergeWorkspace(base,local,remote,resolution) {
  const result={};
  for(const id of keys){
    if(!local[id]&&!remote[id]&&!base[id]) continue;
    const a=base[id]||emptyLedger(), b=local[id]||emptyLedger(), c=remote[id]||emptyLedger();
    if(same(b,a)){if(remote[id])result[id]=c;continue;}
    if(same(c,a)||same(b,c)){result[id]=b;continue;}
    const merged={...c};
    for(const collection of collections){
      if(!a[collection]&&!b[collection]&&!c[collection]) continue;
      const asMap=ledger=>Object.fromEntries((ledger[collection]||[]).map(item=>[collection==='budgets'?item.month+'/'+item.category:item.id,item]));
      merged[collection]=Object.values(mergeMap(asMap(a),asMap(b),asMap(c),resolution));
    }
    merged.carryovers=mergeMap(a.carryovers||{},b.carryovers||{},c.carryovers||{},resolution);
    try{validateLedger(merged);}catch{throw new Conflict();}
    result[id]=merged;
  }
  return result;
}
function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('ccash-offline',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('workspace');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function transact(mode, operation){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('workspace',mode);
    let value;
    const store=tx.objectStore('workspace'), request=store.get('state');
    request.onsuccess=()=>{try{value=operation(store,request.result);}catch(err){tx.abort();reject(err);}};
    tx.oncomplete=()=>{db.close();resolve(value);};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||new Error('Device storage unavailable.'));};
  });
}
export const readState=()=>transact('readonly',(_store,state)=>state);
async function writeState(previous,state){
  return transact('readwrite',(store,current)=>{
    if(current?.stamp!==previous?.stamp) throw new Conflict();
    if(!state){store.delete('state');return;}
    const next={...state,stamp:crypto.randomUUID()};
    store.put(next,'state'); return next;
  });
}
const locked=fn=>navigator.locks?navigator.locks.request('ccash-offline-workspace',fn):fn();
export async function saveLocal(displayed,next){
  return locked(async()=>{
    const state=await readState();
    if(!state) throw new Error('Sign in and connect once before using offline mode.');
    const data=mergeWorkspace(displayed,next,state.data);
    return writeState(state,{...state,data});
  });
}
export async function clearLocal(){
  return locked(async()=>{
    const state=await readState();
    if(pending(state)) throw new Error('Sync your pending changes before signing out.');
    await writeState(state,null);
  });
}
async function request(method='GET',payload){
  const response=await fetch('/api/ledger',{method,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),...(payload?{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})});
  if(response.status===401) throw new Error('Sign in again to sync pending changes.');
  if(response.status===409) return null;
  if(!response.ok) throw new Error('Cloud unavailable. Your device changes are safe.');
  return response.json();
}
export function syncWorkspace(legacy={},resolution,initialize=true){
  return locked(async()=>{
    for(let attempt=0;attempt<3;attempt++){
      const state=await readState();
      if(!state&&!initialize)return;
      const remote=await request();
      if(!remote)continue;
      const base=state?.base||remote.data;
      const local=state?.data||{...remote.data,...Object.fromEntries(Object.entries(legacy).filter(([id])=>!Object.hasOwn(remote.data,id)))};
      const data=mergeWorkspace(base,local,remote.data,resolution);
      for(const ledger of Object.values(data)) validateLedger(ledger);
      if(!same(data,remote.data)&&!await request('PUT',{data,revision:remote.revision}))continue;
      return writeState(state,{base:data,data,lastSync:Date.now()});
    }
    throw new Error('Cloud changed during sync. Try again.');
  });
}
