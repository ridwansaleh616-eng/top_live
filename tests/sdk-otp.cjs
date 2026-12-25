const {JSDOM}=require('jsdom');
const fs=require('fs'),assert=require('assert');
const dom=new JSDOM('<html></html>',{url:'https://toplive.local/',runScripts:'outside-only'});
const w=dom.window, calls=[];w.fetch=async(url,opts)=>{calls.push([String(url),opts?.method]);return new Response(JSON.stringify({success:true}),{status:200,headers:{'Content-Type':'application/json'}})};w.Response=Response;w.Request=Request;w.Headers=Headers;w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.AbortController=AbortController;
w.eval(fs.readFileSync('app/src/main/assets/auth.js','utf8'));
(async()=>{
 const a=w.TopLiveAuth;await a.emailOtp.sendVerificationOtp({email:'user@example.invalid',type:'email-verification'});await a.emailOtp.verifyEmail({email:'user@example.invalid',otp:'000000'});await a.forgetPassword.emailOtp({email:'user@example.invalid'});await a.emailOtp.resetPassword({email:'user@example.invalid',otp:'000000',password:'TestPassword123'});
 console.log(calls.map(x=>x[0]));assert(calls.some(x=>x[0].includes('send-verification-otp')));assert(calls.some(x=>x[0].includes('verify-email')));assert(calls.some(x=>x[0].includes('forget-password/email-otp')||x[0].includes('request-password-reset')));assert(calls.some(x=>x[0].includes('reset-password')));console.log('PASS SDK OTP routes (mocked, no email sent)');dom.window.close();
})().catch(e=>{console.error(e.message);dom.window.close();process.exit(1)});
