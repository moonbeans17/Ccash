import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('manifest points to correctly sized app icons',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.display,'standalone');
  for (const size of [192,512]) {
    const icon=manifest.icons.find(icon=>icon.sizes===`${size}x${size}`);
    const png=await readFile(new URL(`../public${icon.src}`,import.meta.url));
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
  }
});

test('service worker leaves protected APIs and writes on the network',async()=>{
  const listeners={};
  const source=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
  runInNewContext(source.replace(/^import[^\n]*\n/,''),{
    URL,
    self:{location:{origin:'https://ccash.test'},addEventListener:(name,fn)=>{listeners[name]=fn;}},
    fetch:()=>Promise.reject(new Error('offline')),
    caches:{match:async url=>url==='/__ccash_offline_shell'?undefined:url}
  });
  const request=(path,method='GET',mode='navigate')=>{
    let response;
    listeners.fetch({request:{url:`https://ccash.test${path}`,method,mode},respondWith:value=>{response=value;}});
    return response;
  };
  assert.equal(await request('/?profile=me'),'/offline.html');
  assert.equal(request('/api/ledger'),undefined);
  assert.equal(request('/api/access','POST'),undefined);
  assert.equal(request('/api/ledger','GET','cors'),undefined);
});
