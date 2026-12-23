import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const derive = promisify(scrypt);
const COOKIE = '__Host-ccash_session';
const SESSION_SECONDS = 8 * 60 * 60;
const attempts = new Map();
const windowMs = 15 * 60 * 1000;
const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const equal = (a,b) => a.length===b.length && timingSafeEqual(a,b);
const sign = (message, secret) => createHmac('sha256',secret).update(message).digest('base64url');
export function createSession(secret, now=Date.now()) {
  const message = `${Math.floor(now/1000)+SESSION_SECONDS}.${randomBytes(16).toString('hex')}`;
  return message+'.'+sign(message,secret);
}
export function validSession(token,secret,now=Date.now()) {
  if (!secret || typeof token!=='string') return false;
  const [expires,nonce,signature,...rest]=token.split('.');
  if (rest.length||!/^\d+$/.test(expires)||!nonce||!signature||Number(expires)<=Math.floor(now/1000)) return false;
  const expected=sign(expires+'.'+nonce,secret);
  return equal(Buffer.from(signature),Buffer.from(expected));
}
export const cookie = (request) => (request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
const cookieHeader = (value,maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const safeReturn = value => {
  const profile = new URLSearchParams(String(value||'').split('?')[1]||'').get('profile');
  return ['me','wife','household'].includes(profile)?'/?profile='+profile:'/';
};
const redirect = (location,headers={}) => new Response(null,{status:303,headers:{...responseHeaders,Location:location,...headers}});
const html = (body,status=200,extra={}) => new Response(body,{status,headers:{...responseHeaders,...extra,'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'}});
async function loginPage(returnTo,error='',status=200) {
  const template=await readFile(join(process.cwd(),'private','login.html'),'utf8');
  return html(template.replace('{{RETURN_TO}}',safeReturn(returnTo)).replace('{{LOGIN_ERROR}}',error),status);
}
function allowAttempt(ip,now=Date.now()) {
  // Best-effort per-instance limit, bounded to avoid unbounded memory use.
  for (const [key,item] of attempts) if (item.expires<=now) attempts.delete(key);
  const item=attempts.get(ip)||{count:0,expires:now+windowMs};
  if (item.count>=8||(!attempts.has(ip)&&attempts.size>=1000)) return false;
  item.count++; attempts.set(ip,item); return true;
}
export default {
  async fetch(request) {
    const secret=process.env.CCASH_SESSION_SECRET;
    const hash=process.env.CCASH_PASSWORD_HASH;
    if (!secret||!hash) return html('<h1>Sign-in is temporarily unavailable.</h1>',503);
    const url=new URL(request.url);
    if (request.method==='GET'||request.method==='HEAD') {
      if (validSession(cookie(request),secret)) {
        const body=await readFile(join(process.cwd(),'private','index.html'),'utf8');
        return html(request.method==='HEAD'?null:body,200,{'X-CCash-Offline-Shell':'1'});
      }
      return loginPage(url.pathname+url.search);
    }
    if (request.method!=='POST') return new Response('Method not allowed',{status:405,headers:responseHeaders});
    const origin=request.headers.get('origin');
    if (origin && origin!==url.origin) return new Response('Forbidden',{status:403,headers:responseHeaders});
    if (Number(request.headers.get('content-length')||0)>4096) return new Response('Request too large',{status:413,headers:responseHeaders});
    const form=await request.formData().catch(()=>null);
    if (!form) return new Response('Invalid form',{status:400,headers:responseHeaders});
    if (form.get('action')==='logout') return redirect('/',{'Set-Cookie':cookieHeader('',0)});
    const target=safeReturn(form.get('returnTo'));
    const ip=(request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim();
    if (!allowAttempt(ip)) return loginPage(target,'Too many attempts. Please wait 15 minutes.',429);
    const password=form.get('password');
    const [salt,digest]=hash.split(':');
    if (typeof password!=='string'||password.length>256||!salt||!/^[a-f0-9]{128}$/i.test(digest||'')) {
      return loginPage(target,'Incorrect username or password.',401);
    }
    const calculated=await derive(password,salt,64);
    const valid=equal(calculated,Buffer.from(digest,'hex'));
    if (form.get('username')!=='admin'||!valid) return loginPage(target,'Incorrect username or password.',401);
    attempts.delete(ip);
    return redirect(target,{'Set-Cookie':cookieHeader(createSession(secret),SESSION_SECONDS)});
  }
};
