import { createHash, timingSafeEqual, createPublicKey, verify } from 'node:crypto';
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
function safeName(value){return typeof value==='string'?value.trim().slice(0,45):'';}
async function fetchProfile(claim){
 const id=clientId(claim),display=safeName(claim.name)||'Pengguna TOP LIVE';
 const rows=await sql('insert into tl7_profiles(user_id,display_name) values($1,$2) on conflict(user_id) do update set user_id=excluded.user_id returning display_name,bio,rate',[id,display]);
 const p=rows[0];return{id,displayName:p.display_name,bio:p.bio,rate:Number(p.rate)};
}
async function updateProfile(claim,input){
 const display=safeName(input.displayName),bio=typeof input.bio==='string'?input.bio.trim():null,rate=Number(input.rate);
 if(!display||typeof input.displayName!=='string'||input.displayName.trim().length>45||bio===null||bio.length>160||!Number.isInteger(rate)||rate<100||rate>100000)return null;
 const rows=await sql('insert into tl7_profiles(user_id,display_name,bio,rate) values($1,$2,$3,$4) on conflict(user_id) do update set display_name=excluded.display_name,bio=excluded.bio,rate=excluded.rate,updated_at=now() returning display_name,bio,rate',[clientId(claim),display,bio,rate]);
 const p=rows[0];return{id:clientId(claim),displayName:p.display_name,bio:p.bio,rate:Number(p.rate)};
}
let healthChecked=0,healthy=false;
export default {async fetch(req){
 const path=new URL(req.url).pathname.replace(/\/$/,'')||'/';
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method==='GET'&&path==='/health'){
  if(Date.now()-healthChecked>60000){try{const r=await sql("select (to_regclass('public.tl7_profiles') is not null and to_regclass('public.tl7_rooms') is not null) as ok");healthy=r[0]?.ok===true||r[0]?.ok==='t'||r[0]?.ok==='true';}catch{healthy=false;}healthChecked=Date.now();}
  return reply({service:'TOP LIVE V0.7',ok:healthy},healthy?200:503);
 }
 if(req.method!=='POST'||path!=='/')return reply({ok:false,error:'not found'},404);
 if(!validCode(req))return reply({ok:false,error:'Kode uji tidak valid'},403);
 const claim=await authenticate(req);if(!claim)return reply({ok:false,error:'Sesi login berakhir. Silakan masuk kembali.'},401);
 const length=Number(req.headers.get('content-length')||0);if(length>320000)return reply({ok:false,error:'too large'},413);
 try{
  const raw=await req.text();if(raw.length>320000)return reply({ok:false,error:'too large'},413);
  const body=JSON.parse(raw),op=body.op,input=body.input||{};
  if(op==='profile')return reply({ok:true,profile:await fetchProfile(claim)});
  if(op==='updateProfile'){const p=await updateProfile(claim,input);return p?reply({ok:true,profile:p}):reply({ok:false,error:'Nama, bio atau tarif tidak valid'},400);}
  if(!['host','join','stop','leave','kick','poll'].includes(op))return reply({ok:false,error:'invalid operation'},400);
  if(op==='host'){const p=await fetchProfile(claim);input.name=p.displayName;}
  const rows=await sql('select tl7_dispatch($1,$2,$3::jsonb) as result',[clientId(claim),op,JSON.stringify(input)]);
  let result=rows?.[0]?.result;if(typeof result==='string')result=JSON.parse(result);
  return reply(result||{ok:false,error:'empty response'},result?.ok?200:409);
 }catch(e){console.error('TOP LIVE request failed:',e.name||'Error');return reply({ok:false,error:'Server belum siap. Coba lagi.'},503);}
}};
