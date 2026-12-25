import assert from 'node:assert/strict';
import {generateKeyPairSync, sign, createHash, randomUUID} from 'node:crypto';
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),key=publicKey.export({format:'jwk'});
key.kid='test';key.alg='EdDSA';
process.env.NEON_AUTH_BASE_URL='https://mock-auth.invalid/neondb/auth';
process.env.DATABASE_URL='postgresql://fake:fake@local.mock.neon.tech/fakedb';
process.env.ADMIN_ACCESS_HASH=createHash('sha256').update('admin-test-secret').digest('hex');
let sqls=[];globalThis.fetch=async(url,options)=>{
 if(String(url).includes('/jwks.json'))return Response.json({keys:[key]});
 const q=JSON.parse(options.body);sqls.push(q);
 return Response.json({rows:[{result:{ok:true,profile:{id:'synthetic'}}}]});
};
const app=(await import('../backend/index.mjs')).default;
const token=(claims={})=>{
 const h=Buffer.from(JSON.stringify({alg:'EdDSA',kid:'test'})).toString('base64url');
 const p=Buffer.from(JSON.stringify({iss:'https://mock-auth.invalid',aud:'https://mock-auth.invalid',sub:randomUUID(),iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+120,...claims})).toString('base64url');
 return h+'.'+p+'.'+sign(null,Buffer.from(h+'.'+p),privateKey).toString('base64url');
};
const run=(op,input={},jwt)=>app.fetch(new Request('https://test.invalid/',{method:'POST',headers:{'content-type':'application/json',...(jwt?{Authorization:'Bearer '+jwt}:{})},body:JSON.stringify({op,input})}));
assert.equal((await run('profile')).status,401);
const auth=token();assert.equal((await run('profile',{},auth)).status,200);assert.equal(sqls.at(-1).params[3],false);assert.match(sqls.at(-1).query,/emailVerified/);
assert.equal((await run('adminOverview',{},auth)).status,403);
assert.equal((await run('adminOverview',{adminCode:'wrong'},auth)).status,403);
assert.equal((await run('adminOverview',{adminCode:'admin-test-secret'},auth)).status,200);assert.equal(sqls.at(-1).params[3],true);
assert(!JSON.stringify(sqls.at(-1)).includes('admin-test-secret'));
assert.equal((await run('profile',{},token({exp:1}))).status,401);
assert.equal((await run('profile',{},token({iss:'https://evil.invalid'}))).status,401);
console.log('PASS signed JWT without tester code; admin still requires secret; verification enforced by SQL gate; forged/expired tokens denied');
