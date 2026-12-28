'use strict';
// Ask GitHub whether Cloudflare finished deploying one exact commit.
// A rate limit, a GitHub outage or a dropped connection gets another try within the time allowed.
// An access denial stops at once. Every refusal is logged with its status and GitHub's own reason.
const API='https://api.github.com/repos/mkasseb/lsxdashboard/commits/';
const PAGES=/https:\/\/[a-f0-9]+\.lsxdashboard2\.pages\.dev/;

// Seconds GitHub asks us to wait, or null when this answer must not be retried.
function retryDelay(status,headers,now,pause){
  const after=Number(headers.get('retry-after')), spent=headers.get('x-ratelimit-remaining')==='0';
  if(status>=500) return Math.max(pause,after||0);
  if(status!==429&&!(status===403&&(after>0||spent))) return null;
  const reset=spent?Number(headers.get('x-ratelimit-reset'))-now/1000:0;
  return Math.max(pause,Math.ceil(after||reset||0));
}

async function findDeployment(sha,{token,fetch=globalThis.fetch,now=Date.now,sleep=ms=>new Promise(done=>setTimeout(done,ms)),
  log=console.error,limit=240,pause=10}={}){
  const headers={Accept:'application/vnd.github+json'}, deadline=now()+limit*1000;
  if(token) headers.Authorization='Bearer '+token;
  for(;;){
    let wait=pause, last;
    try{
      const reply=await fetch(API+sha+'/check-runs',{headers,signal:AbortSignal.timeout(20000)});
      if(reply.ok){
        const check=(await reply.json()).check_runs.find(c=>c.name==='Cloudflare Pages'&&c.conclusion==='success'&&c.head_sha===sha);
        const url=check?.output?.summary?.match(PAGES)?.[0];
        if(url) return {url,check};
        last='Cloudflare has not confirmed this commit yet';
      }else{
        const reason=await reply.json().then(body=>body.message,()=>'')||'no reason given';
        last='GitHub answered HTTP '+reply.status+(token?'':' to an anonymous request')+': '+String(reason).slice(0,200);
        wait=retryDelay(reply.status,reply.headers,now(),pause);
        log(last);
      }
    }catch(error){
      last='GitHub could not be read: '+(error.cause?.code||error.message);
      log(last);
    }
    if(wait===null) throw new Error(last+'. Not retried.');
    if(now()+wait*1000>=deadline) throw new Error('No confirmed deployment of '+sha+' within '+limit+' seconds. Last answer: '+last);
    await sleep(wait*1000);
  }
}
module.exports={findDeployment};
