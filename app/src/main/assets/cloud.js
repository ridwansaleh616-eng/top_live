(() => {
'use strict';
// Private Internet trial: only control-plane and SDP/ICE travel through Neon.
// Per-device credentials and tester code are never embedded in this bundle.
const API="https://br-wispy-grass-bijdsp0n-toplive7.compute.c-5.ap-southeast-1.aws.neon.tech/";
const codeKey='tl07-test-access', loggedOutKey='tl07-logged-out';
const auth=window.TopLiveAuth;
let code=localStorage.getItem(codeKey)||'',profile=null,user=null,jwt=null,jwtUntil=0,registering=false,accountBusy=false,ready=false,paused=false,busy=false,timer=null,hostRoom=null,viewerPeer=null,hostPeers=new Set(),out=[],ack=0,epoch=0,lastOk=Date.now(),consecutiveErrors=0;
const $=id=>document.getElementById(id);
const deliver=e=>window.onNativeEvent?.(JSON.stringify(e));
const access=(show,message)=>{$('accessPanel').hidden=!show;$('accessMessage').textContent=message||'';};
const err=message=>deliver({type:'error',message});
function assertResult(r){if(r?.error)throw Error(r.error.message||'Permintaan akun gagal.');return r?.data;}
async function getJWT(force=false){
 if(!force&&jwt&&Date.now()<jwtUntil)return jwt;
 const r=await auth.token();const t=assertResult(r)?.token;
 if(!t){const e=new Error('Silakan masuk kembali.');e.status=401;throw e;}
 try{const part=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');jwtUntil=JSON.parse(atob(part)).exp*1000-30000;}catch{jwtUntil=Date.now()+10000;}
 jwt=t;return t;
}
async function api(op,input={},retry=true){
 const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),18000);
 try{
  const t=await getJWT(!retry);
  const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+t,'X-Test-Code':code},body:JSON.stringify({op,input}),signal:ctl.signal,cache:'no-store'});
  const data=await res.json();
  if(res.status===401&&retry){jwt=null;return api(op,input,false);}
  if(!res.ok||!data.ok){const error=new Error(data.error||'Server tidak merespons');error.status=res.status;throw error;}return data;
 }finally{clearTimeout(timeout);}
}
function applyProfile(p){
 profile=p;$('name').value=p.displayName;$('rate').value=p.rate;
 $('profileName').value=p.displayName;$('profileBio').value=p.bio;$('profileRate').value=p.rate;
}
async function activate(){
 const current=assertResult(await auth.getSession());
 if(!current?.user){const e=Error('Silakan masuk akun.');e.status=401;throw e;}
 user=current.user;jwt=null;ack=0;out=[];
 const r=await api('profile');applyProfile(r.profile);
 localStorage.setItem(codeKey,code);localStorage.removeItem(loggedOutKey);
 ready=true;paused=false;lastOk=Date.now();consecutiveErrors=0;access(false);queuePoll();
}
async function submitAuth(event){
 event.preventDefault();if(accountBusy)return;
 if(!auth){access(true,'Komponen akun tidak tersedia.');return;}
 const entered=$('accessCode').value.trim().toUpperCase(),email=$('authEmail').value.trim(),password=$('authPassword').value,name=$('registerDisplay').value.trim();
 if(!entered||!email||password.length<8||(registering&&!name)){access(true,'Lengkapi data akun. Kata sandi minimal 8 karakter.');return;}
 code=entered;accountBusy=true;$('accessButton').disabled=true;$('authToggle').disabled=true;access(true,registering?'Mendaftarkan akun…':'Memeriksa akun…');
 try{
  if(registering)assertResult(await auth.signUp.email({email,password,name}));else assertResult(await auth.signIn.email({email,password}));
  $('authPassword').value='';await activate();
 }catch(e){ready=false;access(true,e.message||'Gagal masuk. Coba kembali.');}
 finally{accountBusy=false;$('accessButton').disabled=false;$('authToggle').disabled=false;}
}
function toggleAuth(){
 registering=!registering;$('authTitle').textContent=registering?'Daftar akun':'Masuk akun';$('registerName').hidden=!registering;$('registerDisplay').required=registering;
 $('authPassword').autocomplete=registering?'new-password':'current-password';$('accessButton').textContent=registering?'Daftar':'Masuk';
 $('authToggle').textContent=registering?'Sudah punya akun? Masuk':'Belum punya akun? Daftar';$('accessMessage').textContent=registering?'Buat akun menggunakan email Anda.':'Masuk untuk menonton live secara otomatis.';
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
  if(e.status===401||e.status===403){await resetLocal(false);$('profilePanel').hidden=true;access(true,e.message);}
  else if(consecutiveErrors===1)err('Server internet belum terhubung. Mencoba kembali…');
  if(Date.now()-lastOk>35000&&(hostRoom||viewerPeer)){window.onBackground?.();err('Koneksi signaling terputus. Siaran dihentikan.');}
 }finally{busy=false;queuePoll(consecutiveErrors?Math.min(15000,1500*consecutiveErrors):(hostRoom||viewerPeer||out.length?900:3000));}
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
 identity:()=>profile?.id||'unknown',
 host:async(name,rate)=>{
  if(!ready){err('Masuk akun terlebih dahulu.');return;}
  disconnect();await stopRoom();const myEpoch=++epoch;
  try{const r=await api('host',{name,rate});if(myEpoch!==epoch){await api('stop');return;}hostRoom=r.id;deliver({type:'hostReady',id:r.id,address:'Server internet TOP LIVE'});queuePoll();}
  catch(e){err('Gagal membuka room: '+e.message);window.onHostFailure?.();}
 },
 connectRoom:async(room)=>{
  if(!ready){err('Masuk akun terlebih dahulu.');return;}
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
window.addEventListener('DOMContentLoaded',async()=>{
 $('authForm').onsubmit=submitAuth;$('authToggle').onclick=toggleAuth;
 $('accountButton').onclick=()=>{if(!ready||!profile)return;$('profileEmail').textContent=user?.email||'';$('profileName').value=profile.displayName;$('profileBio').value=profile.bio;$('profileRate').value=profile.rate;$('profileMessage').textContent='';$('profilePanel').hidden=false;};
 $('closeProfile').onclick=()=>{$('profilePanel').hidden=true;};
 $('profileForm').onsubmit=async e=>{
  e.preventDefault();if(!ready||accountBusy)return;accountBusy=true;$('saveProfile').disabled=true;
  try{const r=await api('updateProfile',{displayName:$('profileName').value.trim(),bio:$('profileBio').value.trim(),rate:Number($('profileRate').value)});applyProfile(r.profile);$('profileMessage').textContent='Profil tersimpan. Perubahan nama dan tarif berlaku untuk siaran berikutnya.';}
  catch(e){$('profileMessage').textContent=e.message;}
  finally{accountBusy=false;$('saveProfile').disabled=false;}
 };
 $('passwordForm').onsubmit=async e=>{
  e.preventDefault();if(!ready||accountBusy)return;accountBusy=true;$('savePassword').disabled=true;
  const currentPassword=$('currentPassword').value,newPassword=$('newPassword').value;
  try{assertResult(await auth.changePassword({currentPassword,newPassword,revokeOtherSessions:true}));jwt=null;$('profileMessage').textContent='Kata sandi berhasil diubah.';}
  catch(e){$('profileMessage').textContent=e.message;}
  finally{$('currentPassword').value='';$('newPassword').value='';accountBusy=false;$('savePassword').disabled=false;}
 };
 $('logout').onclick=async()=>{
  if(accountBusy)return;accountBusy=true;$('logout').disabled=true;localStorage.setItem(loggedOutKey,'1');
  try{await resetLocal(false);assertResult(await auth.signOut());}catch{}
  finally{user=null;profile=null;jwt=null;ack=0;out=[];$('profilePanel').hidden=true;$('authEmail').value='';$('authPassword').value='';access(true,'Anda sudah keluar. Masuk untuk melanjutkan.');accountBusy=false;$('logout').disabled=false;}
 };
 $('accessCode').value=code;
 if(auth&&code&&!localStorage.getItem(loggedOutKey)){
  accountBusy=true;$('accessButton').disabled=true;$('authToggle').disabled=true;access(true,'Memulihkan sesi akun…');
  try{await activate();}catch(e){access(true,e.message||'Masuk untuk melanjutkan.');}
  finally{accountBusy=false;$('accessButton').disabled=false;$('authToggle').disabled=false;}
 }else access(true,auth?'Masuk atau daftar akun untuk mulai menonton.':'Komponen akun tidak tersedia.');
});

})();
