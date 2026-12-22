import { createHash, timingSafeEqual } from 'node:crypto';
const origin='https://toplive.local';
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type,x-client-token','Access-Control-Allow-Methods':'POST,GET,OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const reply=(body,status=200)=>Response.json(body,{status,headers:cors});
const hash=val=>createHash('sha256').update(val).digest();
function validCode(req){
 const code=process.env.TEST_ACCESS_CODE||'';
 const got=req.headers.get('authorization')||'';
 return code.length>=12&&got.startsWith('Bearer ')&&timingSafeEqual(hash(code),hash(got.slice(7)));
}
// Standard SQL-over-HTTPS endpoint used by Neon's serverless driver. DATABASE_URL
// stays injected into the function; never returned or shipped to the APK.
async function sql(query,params=[]){
 const cs=process.env.DATABASE_URL;
 if(!cs)throw Error('database unavailable');
 const host=new URL(cs).hostname;
 const endpoint='https://api.'+host.split('.').slice(1).join('.')+'/sql';
 const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','Neon-Connection-String':cs,'Neon-Raw-Text-Output':'false','Neon-Array-Mode':'false'},body:JSON.stringify({query,params}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('database HTTP '+response.status);
 const result=await response.json();return result.rows;
}
let healthChecked=0,healthy=false;
export default {async fetch(req){
 const path=new URL(req.url).pathname.replace(/\/$/,'')||'/';
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method==='GET'&&path==='/health'){
  if(Date.now()-healthChecked>60000){try{const rows=await sql('select 1 as ok');healthy=Number(rows[0]?.ok)===1;}catch{healthy=false;}healthChecked=Date.now();}
  return reply({service:'TOP LIVE V0.6',ok:healthy},healthy?200:503);
 }
 if(req.method!=='POST'||path!=='/')return reply({ok:false,error:'not found'},404);
 if(!validCode(req))return reply({ok:false,error:'Kode uji tidak valid'},401);
 const token=req.headers.get('x-client-token')||'';
 if(!/^[a-f0-9]{64}$/.test(token))return reply({ok:false,error:'invalid client token'},400);
 const length=Number(req.headers.get('content-length')||0);
 if(length>320000)return reply({ok:false,error:'too large'},413);
 try{
  const raw=await req.text();if(raw.length>320000)return reply({ok:false,error:'too large'},413);
  const body=JSON.parse(raw);if(!['host','join','stop','leave','kick','poll'].includes(body.op))return reply({ok:false,error:'invalid operation'},400);
  const client=hash(token).toString('hex');
  const rows=await sql('select tl_dispatch($1,$2,$3::jsonb) as result',[client,body.op,JSON.stringify(body.input||{})]);
  let result=rows?.[0]?.result;if(typeof result==='string')result=JSON.parse(result);
  return reply(result||{ok:false,error:'empty response'},result?.ok?200:409);
 }catch(e){
  // No tokens, SDP, addresses, or database strings in logs.
  console.error('TOP LIVE request failed:',e.name||'Error');
  return reply({ok:false,error:'Server belum siap. Coba lagi.'},503);
 }
}};
