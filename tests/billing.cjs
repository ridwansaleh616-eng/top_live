const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
const html=fs.readFileSync('app/src/main/assets/index.html','utf8');
const nodes=new Map();for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{style:{},value:m[1]==='rate'?'1000':m[1]==='name'?'Host A':'',hidden:false,disabled:false,srcObject:null,textContent:'',classList:{add(){},remove(){}},addEventListener(){},replaceChildren(){},append(){},play:()=>Promise.resolve()});
let clock=0,callbacks=[],signals=[],operations=[];
const mockMedia={getTracks:()=>[{kind:'video',stop(){}},{kind:'audio',stop(){}}]};
class Peer {constructor(){this.connectionState='new';this.ts=[]} addTransceiver(track){let s={track,replaceTrack:async t=>s.track=t};let tr={sender:s,receiver:{track:{kind:track.kind}},direction:'sendrecv'};this.ts.push(tr);return tr}getTransceivers(){return this.ts}async createOffer(){return {type:'offer',sdp:'mock'}}async createAnswer(){return{type:'answer',sdp:'mock'}}async setLocalDescription(x){this.localDescription={...x,toJSON:()=>x}}async setRemoteDescription(){}async addIceCandidate(){}close(){this.connectionState='closed'}}
const native={identity:()=> 'local-device-001',send:(p,m)=>signals.push([p,JSON.parse(m)]),connectRoom:(id)=>operations.push(["connect",id]),disconnect(){},host:(n,r)=>operations.push(['host',n,r]),stopRoom(){},kick(){}};
const doc={getElementById:x=>nodes.get(x),createElement:()=>({})};
const ctx={window:{CloudLive:native},document:doc,navigator:{mediaDevices:{getUserMedia:async()=>mockMedia}},RTCPeerConnection:Peer,MediaStream:class{constructor(){this.tracks=[]}getTracks(){return this.tracks}addTrack(t){this.tracks.push(t)}},performance:{now:()=>clock},Date:{now:()=>100000+clock},setInterval:(f,ms)=>{callbacks.push(f)},console};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('app/src/main/assets/app.js','utf8'),ctx);
const run=s=>vm.runInContext(s,ctx),event=e=>ctx.window.onNativeEvent(JSON.stringify(e)),tick=ms=>{clock+=ms;callbacks[0]()};
(async()=>{
event({type:'room',room:{id:'test',name:'Host B',rate:500,address:'192.168.1.15',port:12345}});
assert.deepEqual(operations.at(-1),["connect","test"]); // auto-connect
run('switchRole()');await run('startHost()');assert.deepEqual(operations.at(-1),['host','Host A',1000]);
event({type:'hostReady',id:'room1',address:'192.168.1.10:12345'});
event({type:'connected',peer:'viewer1',incoming:true});
event({type:'signal',peer:'viewer1',data:{type:'hello',device:'viewer-device-001'}});
await run('hostPeers.get("viewer1").queue');
run('const p=hostPeers.get("viewer1");p.pc.connectionState="connected";p.pc.onconnectionstatechange()');
assert.equal(run('p.account.remaining'),120000);
await run('hostSignal(p,{type:"cohostAsk"})');assert.equal(run('pendingJoin===p'),true);nodes.get('approve').onclick();assert.equal(run('cohost'), 'viewer1');
run('p.pc.ontrack({track:{id:"remote-v",kind:"video"}});p.pc.ontrack({track:{id:"remote-a",kind:"audio"}})');assert.equal(run('p.remoteStream.getTracks().length'),2);
tick(119000);assert.equal(run('p.account.remaining'),1000);
tick(1000);assert.equal(run('p.kind'),'locked');assert.equal(run('cohost'),null);assert.equal(run('p.senders.every(s=>s.sender.track===null)'),true);
assert.equal(run('p.account.balance'),10000);
await run('hostSignal(p,{type:"extend"})');assert.equal(run('p.kind'),'paid');assert.equal(run('p.account.balance'),9000);
assert.equal(run('billHost'),700);assert.equal(run('billApp'),300);
await run('hostSignal(p,{type:"extend"})');assert.equal(run('p.account.balance'),9000);
tick(60000);assert.equal(run('p.kind'),'locked');assert.equal(run('p.account.balance'),9000);
console.log('PASS: auto discovery/connect, host-side 120-second gate, sender mute, one-minute explicit debit, duplicate debit rejected, split 70:30, second paywall, cohost approval and audio/video tracks.');
})().catch(e=>{console.error(e);process.exitCode=1});
