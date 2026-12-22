(() => {
'use strict';
// Private Internet trial: only control-plane and SDP/ICE travel through Neon.
// Per-device credentials and tester code are never embedded in this bundle.
const API="https://br-wispy-grass-bijdsp0n-toplive.compute.c-5.ap-southeast-1.aws.neon.tech/";
const key='tl06-device-token', codeKey='tl06-test-access';
let token=localStorage.getItem(key);
if(!token||!/^[a-f0-9]{64}$/.test(token)){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem(key,token);}
let code=localStorage.getItem(codeKey)||'',ready=false,paused=false,busy=false,timer=null,hostRoom=null,viewerPeer=null,hostPeers=new Set(),out=[],ack=0,epoch=0,lastOk=Date.now(),consecutiveErrors=0;
const deliver=e=>window.onNativeEvent?.(JSON.stringify(e));
const access=(show,message)=>{const el=document.getElementById('accessPanel');el.hidden=!show;document.getElementById('accessMessage').textContent=message||'';};
const err=message=>deliver({type:'error',message});
async function api(op,input={}){
 const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),18000);
 try{
  const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+code,'X-Client-Token':token},body:JSON.stringify({op,input}),signal:ctl.signal,cache:'no-store'});
  const data=await res.json();
  if(!res.ok||!data.ok){const error=new Error(data.error||'Server tidak merespons');error.status=res.status;throw error;}return data;
 }finally{clearTimeout(timeout);}
}
function queuePoll(delay=0){clearTimeout(timer);if(ready&&!paused)timer=setTimeout(poll,delay);}
function signalId(){return crypto.randomUUID();}
async function poll(){
 if(!ready||paused)return;if(busy){queuePoll(250);return;}busy=true;
 const myEpoch=epoch, batch=out.slice(0,30);
 try{
  const data=await api('poll',{ack,messages:batch});
  lastOk=Date.now();consecutiveErrors=0;const sent=new Set(batch.map(m=>m.id));out=out.filter(m=>!sent.has(m.id));
  if(myEpoch!==epoch){return;}
  const current=new Set();
  if(hostRoom){
   for(const l of data.links||[])if(l.incoming&&l.room===hostRoom){current.add(l.id);if(!hostPeers.has(l.id)){hostPeers.add(l.id);deliver({type:'connected',peer:l.id,incoming:true});}}
   for(const id of [...hostPeers])if(!current.has(id)){hostPeers.delete(id);deliver({type:'disconnected',peer:id});}
  }
  if(viewerPeer&&!(data.links||[]).some(l=>l.id===viewerPeer&&!l.incoming)){
   viewerPeer=null;deliver({type:'disconnected',peer:'host'});
  }
  for(const m of data.messages||[]){
   if(m.seq<=ack)continue;
   if(myEpoch===epoch){
    if(hostPeers.has(m.peer))deliver({type:'signal',peer:m.peer,data:m.data});
    else if(m.peer===viewerPeer)deliver({type:'signal',peer:'host',data:m.data});
   }
   ack=Math.max(ack,Number(m.seq));
  }
  for(const room of data.rooms||[])deliver({type:'room',room:{...room,address:'Internet',port:0}});
 }catch(e){
  consecutiveErrors++;
  if(e.status===401){await resetLocal(false);access(true,'Kode uji salah atau telah diganti. Masukkan kode terbaru.');}
  else if(consecutiveErrors===1)err('Server internet belum terhubung. Mencoba kembali…');
  if(Date.now()-lastOk>35000&&(hostRoom||viewerPeer)){window.onBackground?.();err('Koneksi signaling terputus. Siaran dihentikan.');}
 }finally{busy=false;queuePoll(consecutiveErrors?Math.min(15000,1500*consecutiveErrors):(hostRoom||viewerPeer||out.length?900:3000));}
}
async function unlock(value){
 code=value.trim().toUpperCase();if(!code){access(true,'Masukkan kode uji yang diberikan pemilik TOP LIVE.');return;}
 document.getElementById('accessButton').disabled=true;access(true,'Menghubungkan ke server…');
 try{
  await api('poll',{ack,messages:[]});
  localStorage.setItem(codeKey,code);ready=true;paused=false;lastOk=Date.now();consecutiveErrors=0;access(false);queuePoll();
 }catch(e){ready=false;access(true,e.message||'Server belum tersedia.');}
 finally{document.getElementById('accessButton').disabled=false;}
}
function disconnect(){
 const p=viewerPeer;viewerPeer=null;epoch++;if(p){out=out.filter(x=>x.peer!==p);api('leave',{peer:p}).catch(()=>{});deliver({type:'disconnected',peer:'host'});}
}
async function stopRoom(){
 const old=hostRoom;hostRoom=null;epoch++;for(const id of hostPeers)deliver({type:'disconnected',peer:id});hostPeers.clear();out=[];
 if(old)try{await api('stop');}catch(_){}
}
async function resetLocal(clear=true){
 paused=true;ready=false;clearTimeout(timer);disconnect();await stopRoom();if(clear){localStorage.removeItem(codeKey);code='';}
 window.onBackground?.();
}
window.CloudLive={
 identity:()=>token,
 host:async(name,rate)=>{
  if(!ready){err('Masukkan kode uji terlebih dahulu.');return;}
  disconnect();await stopRoom();const myEpoch=++epoch;
  try{const r=await api('host',{name,rate});if(myEpoch!==epoch){await api('stop');return;}hostRoom=r.id;deliver({type:'hostReady',id:r.id,address:'Server internet TOP LIVE'});queuePoll();}
  catch(e){err('Gagal membuka room: '+e.message);window.onHostFailure?.();}
 },
 connectRoom:async(room)=>{
  if(!ready){err('Masukkan kode uji terlebih dahulu.');return;}
  disconnect();const myEpoch=++epoch;
  try{const r=await api('join',{room});if(myEpoch!==epoch){await api('leave',{peer:r.peer});return;}viewerPeer=r.peer;deliver({type:'connected',peer:'host',incoming:false});queuePoll();}
  catch(e){err('Gagal bergabung: '+e.message);queuePoll(1500);}
 },
 send:(peer,raw)=>{
  let data;try{data=JSON.parse(raw);}catch{return;}
  const id=peer==='host'?viewerPeer:peer;
  if(!id||(peer!=='host'&&!hostPeers.has(id))||data.type==='ping')return;
  if(data.type==='state')out=out.filter(m=>!(m.peer===id&&m.data.type==='state'));
  if(out.length>=150){err('Antrean signaling penuh. Coba sambung ulang.');return;}
  out.push({id:signalId(),peer:id,data});queuePoll(30);
 },
 disconnect,stopRoom,
 kick:async peer=>{
  if(peer==='host'){disconnect();return;}
  hostPeers.delete(peer);out=out.filter(x=>x.peer!==peer);deliver({type:'disconnected',peer});try{await api('kick',{peer});}catch(_){}
 },
 pause:()=>{paused=true;clearTimeout(timer);disconnect();stopRoom();},
 resume:()=>{paused=false;if(ready)queuePoll();},
};
window.addEventListener('DOMContentLoaded',()=>{
 document.getElementById('accessButton').onclick=()=>unlock(document.getElementById('accessCode').value);
 document.getElementById('accessCode').addEventListener('keydown',e=>{if(e.key==='Enter')unlock(e.target.value)});
 document.getElementById('changeAccess').onclick=async()=>{await resetLocal();document.getElementById('accessCode').value='';access(true,'Masukkan kode uji baru.');};
 if(code){document.getElementById('accessCode').value=code;unlock(code);}else access(true,'Masukkan kode akses uji pada kedua HP, hanya sekali.');
});

})();
