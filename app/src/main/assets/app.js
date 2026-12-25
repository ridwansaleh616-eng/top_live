'use strict';
const $=id=>document.getElementById(id);
const fmt=n=>'Rp'+Math.round(n).toLocaleString('id-ID');
const native=window.CloudLive;
let role='viewer', rooms=new Map(), selected=null, connectedRoom=null, viewer=null, connecting=false, retryAfter=0;
let hostStream=null, guestStream=null, hostId=null, hostRate=1000, hostName='', hosting=false, billHost=0,billApp=0;
let hostPeers=new Map(), accounts=new Map(), pendingJoin=null, cohost=null;
let viewerGate='connecting', viewerBalance=0, viewerRemaining=0;
let serverProfile=null,lastServer=0,hostEarnings=0;
let discoveryMode='latest',discoveryVersion=0,nearbyPoint=null,hostPoint=null,manualDiscovery=false;

function send(peer,data){if(native)native.send(peer,JSON.stringify(data));}
function setStatus(t){$(role==='host'?'hostStatus':'status').textContent=t;}
function setEmpty(show,title,text){$('empty').hidden=!show;if(title)$('emptyTitle').textContent=title;if(text)$('emptyText').textContent=text;}
function stopMedia(s){if(s)s.getTracks().forEach(t=>t.stop());}
function attach(el,stream){el.srcObject=stream;el.hidden=!stream;if(stream)el.play().catch(()=>{});}
function resetVideos(){attach($('local'),null);attach($('remote'),null);$('local').classList.remove('inset');$('remote').classList.remove('inset');$('liveBadge').hidden=true;}
function clockText(ms){const s=Math.max(0,Math.ceil(ms/1000));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
function allowed(p){return p&&p.connected&&(p.kind==='free'||p.kind==='paid')&&p.account&&p.account.remaining>0&&Date.now()-lastServer<6000;}
function showViewer(){
 $('balance').textContent=fmt(viewerBalance);
 $('gate').hidden=viewerGate!=='locked';
 $('extend').disabled=!viewer||!viewer.connected||viewerBalance<(connectedRoom?.rate||0);
 $('gateText').textContent=(connectedRoom?.name||'Host')+' — '+fmt(connectedRoom?.rate||0)+'/menit. Saldo '+fmt(viewerBalance)+'. Tidak ada potongan otomatis.';
 $('timer').textContent=viewerGate==='free'?'Gratis '+clockText(viewerRemaining):viewerGate==='paid'?'Berbayar '+clockText(viewerRemaining):viewerGate==='locked'?'Waktu habis':'';
 $('join').disabled=!(viewer&&viewer.connected&&(viewerGate==='free'||viewerGate==='paid'))||!!guestStream;
 $('gift').disabled=!(viewer&&viewer.connected&&(viewerGate==='free'||viewerGate==='paid'))||viewerBalance<500;
 $('remote').style.visibility=['free','paid'].includes(viewerGate)&&Date.now()-lastServer<6000?'visible':'hidden';
 $('remote').muted=!['free','paid'].includes(viewerGate)||Date.now()-lastServer>=6000;
}
function showHost(){
 $('count').textContent=[...hostPeers.values()].filter(p=>p.connected).length;
 $('hostEarn').textContent=fmt(hostEarnings);$('appEarn').textContent='30%';
 $('hostLabel').textContent=hosting?'Siaran aktif':'Mulai live';
 $('startHost').disabled=hosting||serverProfile?.hostStatus!=='approved';$('hostApply').hidden=serverProfile?.hostStatus==='approved';$('hostApply').textContent=serverProfile?.hostStatus==='pending'?'Menunggu verifikasi admin':'Ajukan jadi host';$('hostApply').disabled=serverProfile?.hostStatus==='pending';$('endHost').disabled=!hosting;
 $('name').disabled=hosting;$('rate').disabled=hosting;$('hostLocate').disabled=hosting;$('hostClearLoc').disabled=hosting;
 $('cohostRequest').hidden=!pendingJoin;
}
function displayRooms(){
 const box=$('rooms');box.replaceChildren();
 if(role!=='viewer')return;
 for(const r of rooms.values()){
  const b=document.createElement('button');b.textContent=(r.following?'★ ':'')+r.name+' · '+fmt(r.rate)+'/m · '+(r.viewers||0)+' penonton'+(r.distance_km!=null?' · ± '+r.distance_km+' km':'')+(r.title?' • '+r.title:'');b.onclick=()=>connectRoom(r);box.append(b);
 }
}
function disconnectViewer(){
 if(viewer){try{viewer.pc.close()}catch(_){}viewer=null;}
 stopMedia(guestStream);guestStream=null;resetVideos();
 if(native)native.disconnect();
 connecting=false;viewerGate='connecting';viewerRemaining=120000;$('gate').hidden=true;showViewer();
}
function connectRoom(r){
 if(!native||role!=='viewer')return;
 disconnectViewer();selected=r.id;connectedRoom=r;connecting=true;retryAfter=Date.now()+5000;
 $('hostName').textContent=r.name;$('hostBio').textContent=r.bio||'';$('price').textContent=fmt(r.rate)+'/menit';setEmpty(true,'Menghubungkan','Menyiapkan video dari '+r.name);setStatus('Menghubungkan melalui internet…');
 native.connectRoom(r.id);
}
function nextRoom(){
 const all=[...rooms.values()];if(!all.length){disconnectViewer();connectedRoom=null;selected=null;$('hostName').textContent='Belum ada host';$('hostBio').textContent='';$('price').textContent='Menunggu live';setEmpty(true,'Mencari host live','Host dapat ditemukan dari jaringan internet berbeda.');setStatus('Belum ada siaran lain.');return;}
 const i=all.findIndex(r=>r.id===selected);if(all.length===1&&i===0){disconnectViewer();selected=null;connectedRoom=null;retryAfter=Date.now()+10000;setEmpty(true,'Menunggu host lain','Belum ada host lain di jaringan. Pilih kartu jika ingin kembali.');$('hostName').textContent='Menunggu host lain';$('hostBio').textContent='';setStatus('Geser atau pilih host jika sudah tersedia.');return;}
 connectRoom(all[(i+1)%all.length]);
}
function startPeer(id,hostSide){
 const config=native.rtc?.();const pc=new RTCPeerConnection({iceServers:config?.iceServers||[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}]});
 const p={id,pc,hostSide,queue:Promise.resolve(),candidates:[],remoteSet:false,connected:false,hello:false,retry:0,account:null,kind:'connecting',lastTick:performance.now(),senders:[],remoteStream:new MediaStream()};
 pc.onicecandidate=e=>{if(e.candidate)send(id,{type:'ice',candidate:e.candidate.toJSON()});};
 pc.onconnectionstatechange=()=>{
  const state=pc.connectionState;
  if(state==='connected'){
   p.connected=true;p.lastTick=performance.now();
   if(hostSide){if(p.account)updateHostState(p);showHost();}
   else{connecting=false;$('liveBadge').hidden=false;setStatus('Video terhubung. Jika audio belum terdengar, ketuk video.');showViewer();}
  } else if(state==='failed'||state==='closed'||state==='disconnected'){
   p.connected=false;
   if(hostSide)setSending(p,false);else{viewerGate='connecting';showViewer();}if(state==='failed'&&hostSide&&p.retry++<1){try{p.pc.setConfiguration({iceServers:native.rtc?.()?.iceServers||config?.iceServers||[{urls:'stun:stun.l.google.com:19302'}]});p.pc.restartIce();serial(p,()=>makeOffer(p));setStatus('Mencoba menyambung ulang video…');return;}catch{}}
   if(state==='failed'){setStatus('Koneksi video gagal. Koneksi langsung gagal; sebagian jaringan memerlukan relay TURN.');if(hostSide)native.kick(id);else{disconnectViewer();retryAfter=Date.now()+5000;setEmpty(true,'Koneksi gagal','Coba Wi-Fi atau jaringan lain. Relay TURN belum aktif.');}}
  }
 };
 pc.ontrack=e=>{
  const stream=p.remoteStream;if(!stream.getTracks().some(t=>t.id===e.track.id))stream.addTrack(e.track);
  if(hostSide){if(cohost===id&&allowed(p)){attach($('remote'),stream);$('remote').classList.add('inset');}}
  else{attach($('remote'),stream);setEmpty(false);$('liveBadge').hidden=false;}
 };
 return p;
}
function serial(p,fn){p.queue=p.queue.then(fn).catch(e=>{setStatus('Koneksi WebRTC: '+(e.message||e));});return p.queue;}
async function setRemote(p,desc){
 await p.pc.setRemoteDescription(desc);p.remoteSet=true;
 for(const c of p.candidates.splice(0))try{await p.pc.addIceCandidate(c)}catch(_){}
}
async function makeOffer(p){const offer=await p.pc.createOffer();await p.pc.setLocalDescription(offer);send(p.id,{type:'offer',sdp:p.pc.localDescription.toJSON()});}
async function receiveRtc(p,msg){
 if(msg.type==='ice'){if(p.remoteSet)try{await p.pc.addIceCandidate(msg.candidate)}catch(_){}else p.candidates.push(msg.candidate);}
 if(msg.type==='offer'){await setRemote(p,msg.sdp);const answer=await p.pc.createAnswer();await p.pc.setLocalDescription(answer);send(p.id,{type:'answer',sdp:p.pc.localDescription.toJSON()});}
 if(msg.type==='answer')await setRemote(p,msg.sdp);
}
function setSending(p,on){
 for(const s of p.senders){const track=on?hostStream?.getTracks().find(t=>t.kind===s.kind):null;s.sender.replaceTrack(track||null).catch(()=>{});}
}
function closeCohost(p){
 if(cohost===p.id){cohost=null;attach($('remote'),null);$('remote').classList.remove('inset');send(p.id,{type:'cohostEnd'});}
 if(pendingJoin===p){pendingJoin=null;send(p.id,{type:'cohostRejected'});}
}
function updateHostState(p){
 if(!p.account)return;
 if(p.account.remaining<=0||Date.now()-lastServer>=6000){p.account.remaining=0;p.kind='locked';setSending(p,false);closeCohost(p);}
 else {p.kind=p.account.mode;setSending(p,p.connected);}
 showHost();
}
async function hello(p,m){
 if(p.hello||!hosting)return;
 const id=String(m.device||'').slice(0,80);
 if(!/^[a-zA-Z0-9-]{8,80}$/.test(id)||[...hostPeers.values()].some(other=>other!==p&&other.accountId===id)){native.kick(p.id);return;}
 p.hello=true;p.accountId=id;
 p.kind=p.account&&p.account.remaining>0?p.account.mode:'locked';
 for(const kind of ['video','audio']){
  const track=hostStream.getTracks().find(t=>t.kind===kind);
  if(track){const trans=p.pc.addTransceiver(track,{direction:'sendrecv',streams:[hostStream]});p.senders.push({kind,sender:trans.sender});if(kind==='video'){try{const params=trans.sender.getParameters();if(params.encodings?.length){params.encodings[0].maxBitrate=450000;await trans.sender.setParameters(params);}}catch{}}if(p.kind==='locked'||!p.connected)await trans.sender.replaceTrack(null);}
 }
 send(p.id,{type:'roomInfo',name:hostName,rate:hostRate,id:hostId});await makeOffer(p);
}
async function hostSignal(p,m){
 if(m.type==='hello'){await hello(p,m);return;}
 if(!p.hello)return;
 if(['ice','offer','answer'].includes(m.type)){
  if(m.type==='offer'&&(cohost!==p.id||!allowed(p)))return;
  await receiveRtc(p,m);return;
 }
 if(m.type==='cohostAsk'){
  if(allowed(p)&&!cohost&&!pendingJoin){pendingJoin=p;showHost();}
  else send(p.id,{type:'cohostRejected'});
 }
 if(m.type==='cohostEnd')closeCohost(p);
}
async function joinCohost(){
 if(!viewer||viewerGate==='locked')return;
 try{
  guestStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:360,max:480},height:{ideal:640,max:720},frameRate:{ideal:20,max:24}},audio:true});
  if(!viewer||viewerGate==='locked'){stopMedia(guestStream);guestStream=null;return;}
  attach($('local'),guestStream);$('local').classList.add('inset');
  for(const tr of viewer.pc.getTransceivers()){
   const track=guestStream.getTracks().find(t=>t.kind===tr.receiver.track.kind);
   if(track){await tr.sender.replaceTrack(track);tr.direction='sendrecv';}
  }
  await makeOffer(viewer);setStatus('Kamera dan mikrofon Anda aktif sebagai co-host.');showViewer();
 }catch(e){stopMedia(guestStream);guestStream=null;attach($('local'),null);if(viewer)send('host',{type:'cohostEnd'});setStatus('Izin kamera/mikrofon atau video gagal: '+e.message);}
}
async function viewerSignal(p,m){
 if(m.type==='roomInfo'){showViewer();}
 if(m.type==='cohostAccepted')await joinCohost();
 if(m.type==='cohostRejected'){setStatus('Host belum menyetujui permintaan gabung.');}
 if(m.type==='cohostEnd'){stopMedia(guestStream);guestStream=null;attach($('local'),null);setStatus('Sesi co-host selesai.');showViewer();}
 if(['ice','offer','answer'].includes(m.type))await receiveRtc(p,m);
}
function hostDrop(id){
 const p=hostPeers.get(id);if(!p)return;
 
 closeCohost(p);try{p.pc.close()}catch(_){}hostPeers.delete(id);showHost();
}
window.onNativeEvent=raw=>{
 let e;try{e=JSON.parse(raw)}catch(_){return;}
 if(e.type==='room'){
  const r=e.room;r.seen=Date.now();rooms.set(r.id,r);displayRooms();
  if(!manualDiscovery&&role==='viewer'&&!viewer&&!connecting&&!selected&&Date.now()>retryAfter)connectRoom(r);
 }
 if(e.type==='hostReady'&&role==='host'){
  hostId=e.id;hosting=true;$('hostAddress').textContent='Koneksi: '+(e.address||'Internet');$('liveBadge').hidden=false;setStatus('Siaran aktif. Penonton dapat menemukan room melalui internet.');showHost();
 }
 if(e.type==='connected'){
  if(e.incoming&&role==='host'&&hosting){hostPeers.set(e.peer,startPeer(e.peer,true));showHost();}
  else if(!e.incoming&&role==='viewer'){viewer=startPeer('host',false);send('host',{type:'hello',device:native.identity()});}
  else if(native)native.kick(e.peer);
 }
 if(e.type==='signal'){
  const p=role==='host'?hostPeers.get(e.peer):viewer;if(!p)return;
  serial(p,()=>role==='host'?hostSignal(p,e.data):viewerSignal(p,e.data));
 }
 if(e.type==='disconnected'){
  if(role==='host')hostDrop(e.peer);
  else if(e.peer==='host'&&viewer){try{viewer.pc.close()}catch(_){}viewer=null;connecting=false;stopMedia(guestStream);guestStream=null;resetVideos();viewerGate='connecting';retryAfter=Date.now()+3000;selected=null;connectedRoom=null;setEmpty(true,'Host berhenti','Mencari siaran lain...');setStatus('Koneksi ke host terputus.');showViewer();}
 }
 if(e.type==='error'){connecting=false;selected=null;retryAfter=Date.now()+5000;setStatus(e.message);}
};
async function startHost(){
 if(!native||hosting||hostStream||serverProfile?.hostStatus!=='approved')return;
 const rate=Number($('rate').value),name=$('name').value.trim();if(!name||!Number.isInteger(rate)||rate<100||rate>100000){setStatus('Masukkan nama dan tarif Rp100–Rp100.000.');return;}
 $('startHost').disabled=true;
 try{
  hostStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:360,max:480},height:{ideal:640,max:720},frameRate:{ideal:20,max:24}},audio:true});
  if(role!=='host'){stopMedia(hostStream);hostStream=null;return;}
  hostName=name;hostRate=rate;accounts.clear();billHost=billApp=0;attach($('local'),hostStream);$('local').classList.remove('inset');setEmpty(false);native.host(name,rate);
 }catch(e){stopMedia(hostStream);hostStream=null;setStatus('Kamera atau mikrofon tidak tersedia: '+e.message);showHost();}
}
function endHost(){
 if(native)native.stopRoom();
 for(const id of [...hostPeers.keys()])hostDrop(id);
 stopMedia(hostStream);hostStream=null;hosting=false;hostId=null;pendingJoin=null;cohost=null;accounts.clear();resetVideos();$('hostAddress').textContent='';setEmpty(true,'Siap untuk live','Tekan Mulai siaran untuk mengaktifkan kamera dan mikrofon.');setStatus('Room ditutup.');showHost();
}
function switchRole(){
 if(role==='viewer'){disconnectViewer();role='host';$('switchMode').textContent='Jadi penonton';$('viewerPanel').hidden=true;$('hostPanel').hidden=false;setEmpty(true,'Siap untuk live','Tekan Mulai siaran untuk mengaktifkan kamera dan mikrofon.');$('timer').textContent='';showHost();}
 else{endHost();role='viewer';$('switchMode').textContent='Jadi host';$('viewerPanel').hidden=false;$('hostPanel').hidden=true;selected=null;connectedRoom=null;retryAfter=0;setEmpty(true,'Mencari host live','Host dapat ditemukan dari jaringan internet berbeda.');showViewer();displayRooms();const r=[...rooms.values()][0];if(r&&!manualDiscovery)connectRoom(r);}
}
$('switchMode').onclick=switchRole;$('startHost').onclick=startHost;$('endHost').onclick=endHost;
$('next').onclick=nextRoom;$('skip').onclick=nextRoom;

$('extend').onclick=()=>window.payMinute?.();
$('topup').onclick=()=>window.openWallet?.();
$('gift').onclick=()=>window.sendGift?.();
$('join').onclick=()=>{if(viewer){send('host',{type:'cohostAsk'});setStatus('Permintaan dikirim. Tunggu persetujuan host.');}};
$('approve').onclick=()=>{if(pendingJoin&&allowed(pendingJoin)){cohost=pendingJoin.id;send(cohost,{type:'cohostAccepted'});}pendingJoin=null;showHost();};
$('reject').onclick=()=>{if(pendingJoin)send(pendingJoin.id,{type:'cohostRejected'});pendingJoin=null;showHost();};
$('remote').onclick=()=>{$('remote').muted=!['free','paid'].includes(viewerGate)||Date.now()-lastServer>=6000;$('remote').play().catch(()=>{});};
let touchY=null;$('stage').addEventListener('touchstart',e=>{touchY=e.touches[0].clientY},{passive:true});
$('stage').addEventListener('touchend',e=>{if(role==='viewer'&&touchY!==null&&touchY-e.changedTouches[0].clientY>70&&viewerGate!=='locked')nextRoom();touchY=null},{passive:true});

window.discoveryStatus=()=>({filter:discoveryMode,version:discoveryVersion,...(discoveryMode==='nearby'&&nearbyPoint?{nearbyLat:nearbyPoint.lat,nearbyLon:nearbyPoint.lon,radius:Number($('nearbyRadius').value)}:{})});
window.hostLocationStatus=()=>hostPoint?{shareLocation:true,latitude:hostPoint.lat,longitude:hostPoint.lon}:{shareLocation:false};
window.applyRoomList=(list,ver)=>{
 if(ver!==discoveryVersion)return;
 rooms.clear();for(const r of list){rooms.set(r.id,{...r,seen:Date.now(),address:'Internet',port:0});}
 displayRooms();
 if(!manualDiscovery&&role==='viewer'&&!viewer&&!connecting&&!selected&&Date.now()>retryAfter&&rooms.size)connectRoom([...rooms.values()][0]);
 if(role==='viewer'&&!viewer&&!connecting&&!rooms.size){const hint=discoveryMode==='nearby'?(nearbyPoint?'Belum ada host live di radius ini.':'Izin lokasi diperlukan untuk host sekitar.'):discoveryMode==='following'?'Host yang diikuti belum live.':'Belum ada host live.';setEmpty(true,'Tidak ada siaran',hint);}
};
function locate(success,failure){
 if(!navigator.geolocation){failure('Lokasi tidak tersedia pada perangkat.');return;}
 navigator.geolocation.getCurrentPosition(p=>{
  const lat=Math.round(p.coords.latitude*20)/20,lon=Math.round(p.coords.longitude*20)/20;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)){failure('Lokasi tidak valid.');return;}success({lat,lon});
 },()=>failure('Lokasi belum tersedia. Izinkan lokasi perkiraan atau pilih Terbaru.'),{enableHighAccuracy:false,timeout:15000,maximumAge:60000});
}
function refreshFilter(){
 discoveryVersion++;rooms.clear();displayRooms();if(!viewer&&!connecting){selected=null;retryAfter=0;}
 native.refreshDiscovery?.();
}
function setDiscovery(mode,manual=true){
 discoveryMode=mode;manualDiscovery=manual;
 const opts=[['filterNearby','nearby'],['filterFollowing','following'],['filterLatest','latest']];
 for(const [id,value] of opts){$(id).classList.toggle('selected',mode===value);$(id).classList.toggle('secondary',mode!==value);$(id).setAttribute('aria-selected',String(mode===value));}
 $('nearbyPrefs').hidden=mode!=='nearby';
 $('discoveryHint').textContent=mode==='latest'?'Siaran yang baru dimulai.':mode==='following'?'Hanya host yang sudah Anda ikuti.':nearbyPoint?'Jarak perkiraan, bukan alamat pasti.':'Memerlukan izin lokasi perangkat.';
 refreshFilter();
}
function locateNearby(){
 $('nearbyLocate').disabled=true;$('discoveryHint').textContent='Mencari lokasi perkiraan…';
 locate(p=>{nearbyPoint=p;$('nearbyLocate').disabled=false;if(discoveryMode==='nearby'){setDiscovery('nearby');}},msg=>{$('nearbyLocate').disabled=false;if(discoveryMode==='nearby')$('discoveryHint').textContent=msg;});
}
$('filterNearby').onclick=()=>{setDiscovery('nearby');if(!nearbyPoint)locateNearby();};
$('filterFollowing').onclick=()=>setDiscovery('following');$('filterLatest').onclick=()=>setDiscovery('latest');
$('nearbyRadius').onchange=refreshFilter;$('nearbyLocate').onclick=locateNearby;
$('hostLocate').onclick=()=>{$('hostLocate').disabled=true;$('hostLocationStatus').textContent='Mencari lokasi perkiraan…';locate(p=>{hostPoint=p;$('hostLocate').disabled=hosting;$('hostClearLoc').hidden=false;$('hostLocationStatus').textContent='Lokasi perkiraan akan dibagikan saat live, hanya jarak yang tampil.';},msg=>{$('hostLocate').disabled=hosting;$('hostLocationStatus').textContent=msg;});};
$('hostClearLoc').onclick=()=>{hostPoint=null;$('hostClearLoc').hidden=true;$('hostLocationStatus').textContent='Lokasi tidak dibagikan.';};
window.mediaStatus=()=>({viewerReady:!!viewer?.connected,hostReady:[...hostPeers.values()].filter(p=>p.connected&&p.hello).map(p=>p.id)});
window.setProfile=p=>{serverProfile=p;viewerBalance=p.balance??viewerBalance;hostEarnings=p.earnings??hostEarnings;showViewer();showHost();};
function applyViewState(state){
 if(!state)return;
 viewerGate=state.mode;viewerBalance=state.balance;viewerRemaining=state.remaining;
 if(viewerGate==='locked'){stopMedia(guestStream);guestStream=null;attach($('local'),null);}
 showViewer();
}
window.applyJoinState=state=>{lastServer=Date.now();applyViewState(state);};
window.applyServerPoll=(data,peer,hostRoom)=>{
 lastServer=Date.now();viewerBalance=data.balance;hostEarnings=data.earnings;
 if(serverProfile)serverProfile.hostStatus=data.hostStatus;
 for(const l of data.links||[]){
  if(l.incoming){
   const p=hostPeers.get(l.id);if(p){p.account=l.state;p.kind=l.state.mode;p.viewerName=l.name;p.accountId=l.viewer;if(p.hello)updateHostState(p);}
  }else if(l.id===peer)applyViewState(l.state);
 }
 showViewer();showHost();window.renderChat?.(data.chat||[],data.links||[]);window.renderFollowNotice?.(data.rooms||[]);
};
setInterval(()=>{
 if(Date.now()-lastServer>=6000){if(role==='host')for(const p of hostPeers.values()){setSending(p,false);closeCohost(p);}else if(viewer){viewerGate='connecting';showViewer();}}
},500);
setInterval(()=>{
 if(role==='viewer'){
  for(const [id,r] of rooms)if(Date.now()-r.seen>7500)rooms.delete(id);
  displayRooms();if(viewer)send('host',{type:'ping'});
  else if(!manualDiscovery&&!connecting&&!selected&&Date.now()>retryAfter&&rooms.size)connectRoom([...rooms.values()][0]);
 }
},2500);
window.clearDiscoveryLocation=()=>{nearbyPoint=null;hostPoint=null;$('hostClearLoc').hidden=true;$('hostLocationStatus').textContent='Lokasi tidak dibagikan.';setDiscovery('latest',false);};
window.onBackground=()=>{if(role==='host')endHost();else{disconnectViewer();selected=null;connectedRoom=null;setEmpty(true,'Siaran dijeda','Kembali ke aplikasi untuk menemukan host.');}rooms.clear();native?.pause();};
window.onForeground=()=>native?.resume();
window.onHostFailure=()=>{stopMedia(hostStream);hostStream=null;hosting=false;resetVideos();setEmpty(true,'Gagal memulai live','Periksa koneksi internet dan coba lagi.');showHost();};
if(!native){setStatus('Jalankan aplikasi APK untuk menguji jaringan.');}
showViewer();
