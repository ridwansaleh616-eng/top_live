'use strict';
(()=>{
const $=id=>document.getElementById(id),native=window.CloudLive;
const box=$('extraBody'),message=$('extraMsg');
let adminCode='',view='',payBusy=false,giftId=null,minuteId=null,knownFollow=new Set(),lastChatKey='';
const el=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
const button=(parent,txt,fn,cls='secondary')=>{const e=el('button',txt,cls);e.type='button';e.onclick=async()=>{if(e.disabled)return;e.disabled=true;try{await fn();}catch(err){message.textContent=err.message;setStatus(err.message);}finally{e.disabled=false;}};parent.append(e);return e;};
const field=(parent,label,type,value='',placeholder='')=>{const l=el('label',label),e=el('input');e.type=type;e.value=value;e.placeholder=placeholder;l.append(e);parent.append(l);return e;};
const show=(title,kind)=>{view=kind;$('extraTitle').textContent=title;box.replaceChildren();message.textContent='';$('extras').hidden=false;};
window.closeExtras=()=>{view='';adminCode='';box.replaceChildren();$('extras').hidden=true;knownFollow.clear();};
$('extraClose').onclick=window.closeExtras;
function currentRoom(){return role==='host'?native.room():connectedRoom?.id;}
const action=(op,input)=>native.api(op,input);
window.payMinute=async()=>{
 if(payBusy||!viewer?.connected||viewerGate!=='locked')return;
 payBusy=true;$('extend').disabled=true;minuteId=minuteId||crypto.randomUUID();
 try{const r=await action('extend',{peer:native.peer(),requestId:minuteId});minuteId=null;window.applyJoinState(r.state);setStatus('Satu menit disetujui. Saldo uji dicadangkan.');}
 catch(e){if(e.status&&e.status<500)minuteId=null;setStatus(e.message);}
 finally{payBusy=false;showViewer();}
};
window.sendGift=async()=>{
 if(payBusy||!viewer?.connected||!['paid','free'].includes(viewerGate))return;
 payBusy=true;$('gift').disabled=true;giftId=giftId||crypto.randomUUID();
 try{const r=await action('gift',{peer:native.peer(),requestId:giftId});giftId=null;window.applyJoinState(r.state);setStatus('Gift simulasi Rp500 dikirim.');}
 catch(e){if(e.status&&e.status<500)giftId=null;setStatus(e.message);}
 finally{payBusy=false;showViewer();}
};
window.openWallet=async()=>{
 show('Dompet simulasi','wallet');
 try{
  const d=await action('wallet',{});if(view!=='wallet')return;
  box.append(el('p','Saldo uji '+fmt(d.balance),'money'),el('p','Penghasilan host '+fmt(d.earnings),'money'),el('small','Bukan uang asli. Jangan mengirim transfer atau QRIS.'));
  const n=field(box,'Nominal simulasi (Rp)','number','10000');n.min=1000;n.max=1000000;
  for(const [kind,label] of [['topup','Ajukan top-up uji'],['withdraw','Ajukan pencairan uji']])button(box,label,async()=>{await action('request',{kind,amount:Number(n.value)});await window.openWallet();message.textContent='Pengajuan uji menunggu admin.';});
  box.append(el('h3','Pengajuan'));
  for(const q of d.requests||[])box.append(el('p',(q.kind==='topup'?'Top-up':'Pencairan')+' '+fmt(q.amount)+' · '+({pending:'Menunggu',approved:'Disetujui',rejected:'Ditolak'}[q.state]||q.state),'record'));
  box.append(el('h3','Riwayat'));
  for(const t of d.history||[])box.append(el('p',t.kind+' · '+fmt(t.direction==='in'?t.host_amount:t.amount)+' · '+new Date(t.created).toLocaleString('id-ID'),'record'));
 }catch(e){message.textContent=e.message;}
};
$('walletButton').onclick=window.openWallet;
$('hostApply').onclick=async()=>{try{await action('hostApply',{});await native.refreshProfile();setStatus('Pengajuan host menunggu verifikasi admin.');}catch(e){setStatus(e.message);}};
function rowAction(op,input){return action(op,{...input,adminCode});}
async function adminOverview(){
 show('Admin TOP LIVE • UJI','admin');
 const d=await rowAction('adminOverview',{});
 if(view!=='admin')return;
 box.append(el('p','Live '+d.stats.rooms+' · Penonton '+d.stats.viewers),el('p','Simulasi komisi TOP LIVE '+fmt(d.stats.platform),'money'),el('small','Tidak ada uang asli yang disimpan atau dipindahkan.'));
 button(box,'Muat ulang',adminOverview);
 box.append(el('h3','Pengelolaan host dan akun'));
 for(const m of d.members||[]){
  const card=el('div',undefined,'record');card.append(el('b',m.name),el('small',m.id.slice(0,12)+' · '+m.host_status+' · '+(m.age_ok?'18+ pernyataan':'belum menyatakan')+(m.banned?' · Diblokir':'')));
  if(m.age_ok&&!m.banned){if(m.host_status==='pending')button(card,'Setujui host',async()=>{await rowAction('adminHost',{member:m.id,status:'approved'});await adminOverview();});if(['pending','approved'].includes(m.host_status))button(card,'Tolak/cabut host',async()=>{await rowAction('adminHost',{member:m.id,status:'rejected'});await adminOverview();});}
  button(card,m.banned?'Buka blokir':'Blokir akun',async()=>{await rowAction('adminBan',{member:m.id,banned:!m.banned});await adminOverview();},'danger');box.append(card);
 }
 box.append(el('h3','Pengajuan simulasi'));
 for(const q of d.requests||[]){
  const card=el('div',undefined,'record');card.append(el('b',q.name+' · '+q.kind+' '+fmt(q.amount)),el('small',q.state+' · '+q.id));
  if(q.state==='pending'){const ref=field(card,'Referensi uji unik','text','','mis. UJI-001');button(card,'Setujui uji',async()=>{await rowAction('adminRequest',{id:q.id,decision:'approved',ref:ref.value.trim()});await adminOverview();});button(card,'Tolak',async()=>{await rowAction('adminRequest',{id:q.id,decision:'rejected'});await adminOverview();},'danger');}
  box.append(card);
 }
 box.append(el('h3','Laporan pengguna'));
 for(const r of d.reports||[]){
  const card=el('div',undefined,'record');card.append(el('b',r.target_name+' · '+r.state),el('p',r.reason));
  if(r.state==='open')button(card,'Tandai ditangani',async()=>{await rowAction('adminReport',{id:r.id});await adminOverview();});
  box.append(card);
 }
}
$('adminButton').onclick=()=>{
 $('profilePanel').hidden=true;show('Akses admin','adminLogin');const code=field(box,'Kode akses khusus admin','password');
 button(box,'Masuk admin',async()=>{adminCode=code.value.trim();try{await adminOverview();}catch(e){adminCode='';$('adminButton').onclick();message.textContent=e.message;}});
};
$('follow').onclick=async()=>{try{if(!currentRoom()||!native.peer())throw Error('Masuk live terlebih dahulu.');await action('follow',{room:currentRoom()});setStatus('Host diikuti. Siaran baru akan tampil di bagian atas.');}catch(e){setStatus(e.message);}};
function report(target,name){
 show('Laporkan '+(name||'pengguna'),'report');
 const reason=field(box,'Alasan laporan','text','','Jelaskan masalah');reason.maxLength=280;
 button(box,'Kirim laporan',async()=>{await action('report',{room:currentRoom(),reason:reason.value.trim(),target});window.closeExtras();setStatus('Laporan dikirim ke admin.');});
}
$('report').onclick=()=>{if(native.peer())report(null,connectedRoom?.name);else setStatus('Masuk live terlebih dahulu.');};
$('block').onclick=()=>{if(!native.peer()){setStatus('Masuk live terlebih dahulu.');return;}show('Blokir host','block');box.append(el('p','Room host ini tidak akan muncul lagi.'));button(box,'Blokir dan keluar',async()=>{await action('block',{room:currentRoom()});window.closeExtras();nextRoom();},'danger');};
$('chatForm').onsubmit=async e=>{e.preventDefault();const t=$('chatText').value.trim(),r=currentRoom();if(!r||!t)return;try{await action('chat',{room:r,message:t});$('chatText').value='';}catch(err){setStatus(err.message);}};
window.renderChat=(chat,links)=>{
 const live=!!(native.room()||native.peer());$('chatPanel').hidden=!live;
 const key=JSON.stringify(chat);if(key!==lastChatKey){lastChatKey=key;const c=$('chatMessages');c.replaceChildren();for(const line of chat){const d=el('div',undefined,'line');d.append(el('b',line.name+': '),document.createTextNode(line.message));c.append(d);}c.scrollTop=c.scrollHeight;}
 const host=$('hostModeration');host.replaceChildren();
 if(role==='host')for(const link of links.filter(x=>x.incoming)){const d=el('div',link.name+' ');button(d,'Keluarkan',()=>native.kick(link.id));button(d,'Lapor',()=>report(link.viewer,link.name));button(d,'Blokir',async()=>{await action('block',{room:currentRoom(),target:link.viewer});});host.append(d);}
};
window.renderFollowNotice=rooms=>{
 const available=rooms.filter(r=>r.following),newRooms=available.filter(r=>!knownFollow.has(r.id));knownFollow=new Set(available.map(r=>r.id));
 if(newRooms.length){$('notice').hidden=false;$('notice').textContent='● Host yang Anda ikuti sedang live: '+newRooms.map(r=>r.name).join(', ');}
 else if(!available.length)$('notice').hidden=true;
};
})();
