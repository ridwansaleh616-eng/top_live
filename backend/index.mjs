import { createHash, createHmac, timingSafeEqual, createPublicKey, verify } from 'node:crypto';
const origin='https://toplive.local';
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type,x-test-code','Access-Control-Allow-Methods':'POST,GET,OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const reply=(body,status=200)=>Response.json(body,{status,headers:cors});
const hash=val=>createHash('sha256').update(val).digest();
const authBase=process.env.NEON_AUTH_BASE_URL||'https://ep-old-shape-bic5gm1z.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth';
const issuer=new URL(authBase).origin;
const jwksUrl=process.env.NEON_AUTH_JWKS_URL||authBase+'/.well-known/jwks.json';
function validCode(req){
 const code=process.env.TEST_ACCESS_CODE||'',got=req.headers.get('x-test-code')||'';
 return code.length>=12&&got.length<=100&&timingSafeEqual(hash(code),hash(got));
}
let keys=[],keysUntil=0;
async function keyFor(kid){
 if(Date.now()>keysUntil||keys.length===0){
  const r=await fetch(jwksUrl,{signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw new Error('JWKS unavailable');const d=await r.json();
  keys=Array.isArray(d.keys)?d.keys:[];keysUntil=Date.now()+300000;
 }
 return keys.find(k=>k.kid===kid&&k.kty==='OKP'&&k.crv==='Ed25519'&&k.alg==='EdDSA');
}
async function authenticate(req){
 try{
  let token=req.headers.get('authorization')||'';
  if(!token.startsWith('Bearer ')||token.length>16000)return null;token=token.slice(7);
  const parts=token.split('.');if(parts.length!==3||parts.some(x=>!/^[A-Za-z0-9_-]+$/.test(x)))return null;
  const [h,p,s]=parts,head=JSON.parse(Buffer.from(h,'base64url').toString()),claim=JSON.parse(Buffer.from(p,'base64url').toString());
  const now=Math.floor(Date.now()/1000);
  if(head.alg!=='EdDSA'||typeof head.kid!=='string'||claim.iss!==issuer||(claim.aud!==issuer&&!(Array.isArray(claim.aud)&&claim.aud.includes(issuer)))||typeof claim.sub!=='string'||!claim.sub||claim.sub.length>200||claim.banned===true||!Number.isFinite(claim.exp)||claim.exp<=now||claim.exp>now+3600||!Number.isFinite(claim.iat)||claim.iat>now+30||(claim.nbf!==undefined&&(!Number.isFinite(claim.nbf)||claim.nbf>now+30)))return null;
  const jwk=await keyFor(head.kid);if(!jwk||!verify(null,Buffer.from(h+'.'+p),createPublicKey({key:jwk,format:'jwk'}),Buffer.from(s,'base64url')))return null;
  return claim;
 }catch{return null;}
}
async function sql(query,params=[]){
 const cs=process.env.DATABASE_URL;if(!cs)throw Error('database unavailable');
 const host=new URL(cs).hostname,endpoint='https://api.'+host.split('.').slice(1).join('.')+'/sql';
 const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','Neon-Connection-String':cs,'Neon-Raw-Text-Output':'false','Neon-Array-Mode':'false'},body:JSON.stringify({query,params}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('database HTTP '+response.status);
 return (await response.json()).rows;
}
function clientId(claim){return hash(claim.sub).toString('hex');}

let healthChecked=0,healthy=false;
// Optional self-hosted coturn REST credentials, short-lived and never embedded in APK.
function rtcConfig(id){
 const iceServers=[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}];
 const secret=process.env.TURN_SHARED_SECRET,urls=(process.env.TURN_URLS||'').split(',').map(s=>s.trim()).filter(s=>/^turns?:[a-z0-9.-]+(?::[0-9]+)?(?:\?transport=(?:udp|tcp))?$/i.test(s));
 if(secret&&secret.length>=24&&urls.length){const username=Math.floor(Date.now()/1000+600)+':'+id.slice(0,16);iceServers.push({urls,username,credential:createHmac('sha1',secret).update(username).digest('base64')});}
 return {iceServers,relayConfigured:iceServers.length>1};
}
const adminOps=new Set(['adminOverview','adminHost','adminBan','adminRequest','adminReport']);
const ops=new Set(['profile','age','updateProfile','hostApply','wallet','request','host','join','stop','leave','kick','extend','gift','chat','follow','report','block','poll']);
function adminAllowed(code){
 const expected=process.env.ADMIN_ACCESS_HASH||'';
 return typeof code==='string'&&code.length<=100&&/^[a-f0-9]{64}$/.test(expected)&&timingSafeEqual(hash(code.trim()),Buffer.from(expected,'hex'));
}
const limit=new Map();
function permit(k,n,ms){
 const now=Date.now(),q=limit.get(k);
 if(q&&now-q.time<ms){q.n++;return q.n<=n;}
 if(limit.size>10000)for(const [id,row] of limit)if(now-row.time>60000)limit.delete(id);
 if(limit.size>12000)return false;
 limit.set(k,{time:now,n:1});return true;
}
export default {async fetch(req){
 const path=new URL(req.url).pathname.replace(/\/$/,'')||'/';
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method==='GET'&&path==='/health'){
  if(Date.now()-healthChecked>60000){try{const r=await sql("select (to_regclass('public.tl8_members') is not null and to_regclass('public.tl8_rooms') is not null) as ok");healthy=r[0]?.ok===true||r[0]?.ok==='t'||r[0]?.ok==='true';}catch{healthy=false;}healthChecked=Date.now();}
  return reply({service:'TOP LIVE V0.8',ok:healthy,mode:'simulation',media:'P2P',maxViewers:4},healthy?200:503);
 }
 if(req.method!=='POST'||path!=='/')return reply({ok:false,error:'not found'},404);
 if(!validCode(req))return reply({ok:false,error:'Kode uji tidak valid'},403);
 const claim=await authenticate(req);if(!claim)return reply({ok:false,error:'Sesi login berakhir. Silakan masuk kembali.'},401);
 const length=Number(req.headers.get('content-length')||0);if(length>320000)return reply({ok:false,error:'too large'},413);
 try{
  const raw=await req.text();if(raw.length>320000)return reply({ok:false,error:'too large'},413);
  const body=JSON.parse(raw),op=body.op,input=body.input||{},id=clientId(claim);
  if(!input||typeof input!=='object'||Array.isArray(input))return reply({ok:false,error:'Permintaan tidak valid'},400);
  const admin=adminOps.has(op);
  if(!admin&&!ops.has(op))return reply({ok:false,error:'Operasi tidak valid'},400);
  if(!permit(id+(admin?'admin':'normal'),admin?12:180,60000))return reply({ok:false,error:'Terlalu banyak percobaan'},429);
  if(admin&&!adminAllowed(input.adminCode))return reply({ok:false,error:'Kode admin salah'},403);
  delete input.adminCode;
  input.claimName=typeof claim.name==='string'?claim.name.slice(0,45):'Pengguna TOP LIVE';
  // Do not change V0.7's Auth settings: V0.8 alone requires verified email.
  if(!/^[0-9a-f-]{36}$/i.test(claim.sub))return reply({ok:false,error:'Akun tidak valid'},401);
  const rows=await sql(`select case when exists(select 1 from neon_auth."user" where id=$5::uuid and "emailVerified" and not coalesce(banned,false)) then tl8_dispatch($1,$2,$3::jsonb,$4) else jsonb_build_object('ok',$2='profile','emailVerificationRequired',true,'error','Verifikasi email terlebih dahulu') end as result`,[id,op,JSON.stringify(input),admin,claim.sub]);
  let result=rows?.[0]?.result;if(typeof result==='string')result=JSON.parse(result);
  if(result?.ok&&(op==='profile'||op==='poll'))result.rtc=rtcConfig(id);
  return reply(result||{ok:false,error:'Respons kosong'},result?.ok?200:409);
 }catch(e){console.error('TOP LIVE V0.8 request failed:',e.name||'Error');return reply({ok:false,error:'Server belum siap. Coba lagi.'},503);}
}};
