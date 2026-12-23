import { get, head, put, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';
import { validSession, cookie } from './access.mjs';
import { validateLedger } from '../public/ledger.mjs';

const path = 'ccash/workspace.json';
const headers = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' };
const reply = (data,status=200,etag) => Response.json(data,{status,headers:{...headers,...(etag?{ETag:etag}:{})}});
export function validateWorkspace(data) {
  if (!data || typeof data!=='object' || Array.isArray(data)) throw new Error('Invalid workspace.');
  for (const [id,ledger] of Object.entries(data)) {
    if (!['me','wife','household'].includes(id)) throw new Error('Invalid profile.');
    validateLedger(ledger);
  }
  return data;
}
export default {
  async fetch(request) {
    if (!validSession(cookie(request),process.env.CCASH_SESSION_SECRET)) return reply({error:'Sign in required.'},401);
    if (request.method!=='GET' && request.method!=='PUT') return reply({error:'Method not allowed.'},405);
    try {
      if (request.method==='GET') {
        let metadata;
        try { metadata=await head(path); }
        catch (error) { if (error instanceof BlobNotFoundError) return reply({data:{},revision:null}); throw error; }
        const result=await get(path,{access:'private',useCache:false});
        if (!result || (await head(path)).etag!==metadata.etag) return reply({error:'Workspace changed during read.'},409);
        const data=validateWorkspace(await new Response(result.stream).json());
        return reply({data,revision:metadata.etag});
      }
      if (request.headers.get('origin')!==new URL(request.url).origin) return reply({error:'Forbidden.'},403);
      if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({error:'Unsupported content.'},415);

      const body=await request.text();
      if (Buffer.byteLength(body)>4_000_000) return reply({error:'Workspace is too large.'},413);
      let data, etag;
      try {
        const payload=JSON.parse(body);
        if (payload.revision!==null && (typeof payload.revision!=='string'||!payload.revision)) throw new Error('Invalid revision.');
        etag=payload.revision;
        data=validateWorkspace(payload.data);
      }
      catch { return reply({error:'Invalid workspace.'},400); }
      if (!etag && await get(path,{access:'private',useCache:false})) return reply({error:'Workspace changed.'},409);
      try {
        const saved=await put(path,JSON.stringify(data),{access:'private',contentType:'application/json',allowOverwrite:!!etag,addRandomSuffix:false,...(etag?{ifMatch:etag}:{})});
        return reply({ok:true,revision:saved.etag});
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError || (!etag && await get(path,{access:'private',useCache:false}))) return reply({error:'Workspace changed.'},409);
        throw error;
      }
    } catch (error) {
      console.error('Cloud ledger request failed:',error.name);
      return reply({error:'Cloud storage unavailable.'},503);
    }
  }
};
