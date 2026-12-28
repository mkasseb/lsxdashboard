#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {findDeployment}=require('./hosted-deploy');
const sha='a'.repeat(40), url='https://abc123.lsxdashboard2.pages.dev';
const run=(over={})=>({name:'Cloudflare Pages',conclusion:'success',head_sha:sha,output:{summary:'Preview: '+url},...over});
const ready={status:200,body:{check_runs:[run()]}};
const waiting={status:200,body:{check_runs:[run({conclusion:null})]}};

// Each reply is used once and the last one repeats. The clock moves only when the code sleeps.
async function ask(replies,options={}){
  let clock=Date.parse('2026-12-28T19:02:37Z');
  const seen={calls:0,waits:[],logs:[],auth:[]};
  const fetch=async(address,init)=>{
    const reply=replies[Math.min(seen.calls++,replies.length-1)];
    assert.equal(address,'https://api.github.com/repos/mkasseb/lsxdashboard/commits/'+sha+'/check-runs');
    seen.auth.push(init.headers.Authorization);
    if(reply instanceof Error) throw reply;
    return new Response(typeof reply.body==='string'?reply.body:JSON.stringify(reply.body),{status:reply.status,headers:reply.headers});
  };
  try{
    seen.found=await findDeployment(sha,{fetch,now:()=>clock,sleep:async ms=>{seen.waits.push(ms/1000);clock+=ms;},log:line=>seen.logs.push(line),...options});
  }catch(error){seen.error=error.message;}
  return seen;
}
const refused=(status,headers={},message='Refused')=>({status,headers,body:{message}});
const reset=seconds=>String(Date.parse('2026-12-28T19:02:37Z')/1000+seconds);

(async()=>{
  let r=await ask([ready],{token:'secret-token'});
  assert.equal(r.found.url,url);assert.equal(r.calls,1);assert.deepEqual(r.auth,['Bearer secret-token']);
  r=await ask([ready]);
  assert.equal(r.found.url,url);assert.deepEqual(r.auth,[undefined],'it still runs by hand without a token');

  r=await ask([waiting,waiting,ready]);
  assert.equal(r.found.url,url);assert.deepEqual(r.waits,[10,10]);
  for(const wrong of [run({head_sha:'b'.repeat(40)}),run({name:'check'}),run({output:{summary:'no address'}})]){
    r=await ask([{status:200,body:{check_runs:[wrong]}}]);
    assert.match(r.error,/within 240 seconds\. Last answer: Cloudflare has not confirmed/);assert.equal(r.calls,24);
  }

  // One refusal used to end the check. December 28, 2026, on main at bd04fa2.
  for(const [reply,wait] of [
    [refused(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':reset(45)}),45],
    [refused(403,{'retry-after':'60'}),60],
    [refused(429,{'retry-after':'2'}),10],
    [refused(429),10],
    [refused(502),10],
    [{status:503,body:'<html>'},10],
    [Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}}),10]
  ]){
    r=await ask([reply,ready]);
    assert.equal(r.found?.url,url,r.error);assert.deepEqual(r.waits,[wait]);assert.equal(r.logs.length,1);
  }
  // A real denial is never retried.
  for(const status of [400,401,403,404,422]){
    r=await ask([refused(status,{'x-ratelimit-remaining':'41'},'Resource not accessible'),ready],{token:'secret-token'});
    assert.equal(r.calls,1,'HTTP '+status);assert.equal(r.error,'GitHub answered HTTP '+status+': Resource not accessible. Not retried.');
    assert(!JSON.stringify([r.logs,r.error]).includes('secret-token'),'the token is never logged');
  }
  // A limit that outlasts the time allowed says so instead of asking again.
  r=await ask([refused(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':reset(1800)},'API rate limit exceeded'),ready]);
  assert.equal(r.calls,1);assert.match(r.error,/HTTP 403 to an anonymous request: API rate limit exceeded/);
  r=await ask([refused(500)]);
  assert.equal(r.calls,24);assert.match(r.error,/within 240 seconds\. Last answer: GitHub answered HTTP 500/);
  console.log('PASS hosted deploy: signed in, limits and outages retried, denials stop at once with a reason');
})().catch(error=>{console.error(error);process.exitCode=1;});
