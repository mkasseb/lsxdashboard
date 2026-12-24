#!/usr/bin/env node
'use strict';
// Actual served UI with recorded NWS text and clearly controlled outage/race scenarios.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),playwright=require('playwright');
const {open,config,openLocationPanel,setBrowser,setLayout}=require('./weather-stress-tests');
setLayout('classic'); // This suite measures the classic layout (?desk=0).
const recording=require('./fixtures/weather/nws-afd-recorded.json'),now=Date.parse(recording.verifiedAt),H=3600000;
const engine=process.env.WEATHER_BROWSER||'chromium',out=process.env.NWS_ARTIFACTS,results=[];
const prod=recording.products[0],endpoint='**/products/11111111-1111-1111-1111-111111111111';
const expected=['Near-record warmth and predominantly dry weather is forecast into early next week.','The remnants of Tropical Cyclone Isaias bring slightly "cooler" temperatures Saturday and Sunday due to clouds, as well as chances of light rain in southeast Missouri and southwest Illinois.'];
async function replace(p,product){await p.unroute(endpoint);await p.route(endpoint,r=>r.fulfill({json:product}));await p.evaluate(()=>loadAFD());}
async function currentMessages(p){return p.locator('#callRow li').allTextContents();}
async function doubleText(p){
 await p.evaluate(()=>{
  const nodes=[...document.querySelectorAll('#callCard, #callCard *, #currentCard, #currentCard *')];
  const sizes=nodes.map(e=>{const c=getComputedStyle(e);return {e,size:parseFloat(c.fontSize),line:parseFloat(c.lineHeight)};});
  sizes.forEach(({e,size,line})=>{e.style.fontSize=size*2+'px';if(Number.isFinite(line))e.style.lineHeight=line*2+'px';});
 });
}
async function nowTextGeometry(p){
 return p.evaluate(()=>{
  const owners=[...document.querySelectorAll('#currentCard .cc-item, #currentCard .cc-uv:not(:empty), #currentCard .aqi-mini:not(:empty)')];
  const groups=owners.map(e=>{
   const box=e.getBoundingClientRect(),fragments=[],walk=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   for(let node;node=walk.nextNode();){
    if(!node.textContent.trim())continue;
    const range=document.createRange();range.selectNodeContents(node);
    for(const r of range.getClientRects())if(r.width&&r.height)fragments.push({text:node.textContent.trim(),left:r.left,top:r.top,right:r.right,bottom:r.bottom});
   }
   return {label:e.classList.contains('cc-item')?e.querySelector('.k').textContent:e.className,box:box.toJSON(),fragments};
  });
  const overflow=groups.flatMap(g=>g.fragments.filter(r=>r.left<g.box.left-1||r.right>g.box.right+1||r.top<g.box.top-1||r.bottom>g.box.bottom+1).map(r=>({owner:g.label,box:g.box,fragment:r})));
  const collisions=[];
  for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++)for(const a of groups[i].fragments)for(const b of groups[j].fragments){
   if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)collisions.push({owners:[groups[i].label,groups[j].label],a,b});
  }
  return {owners:groups.length,overflow,collisions};
 });
}
async function sourceTarget(source){
 await source.scrollIntoViewIfNeeded();
 // DOMRect.height avoids Firefox protocol quads losing precision when subtracting coordinates.
 const geometry=await source.evaluate(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();const hitAt=y=>{const hit=document.elementFromPoint(r.x+r.width/2,y);return hit===e||e.contains(hit);};return {rect:r.toJSON(),height:c.height,minHeight:c.minHeight,display:c.display,padding:c.padding,lineHeight:c.lineHeight,open:e.parentElement.open,topHit:hitAt(r.top+2),centerHit:hitAt(r.top+r.height/2),bottomHit:hitAt(r.bottom-2)};});
 assert(geometry.rect.height>=44&&geometry.rect.width>=44&&parseFloat(geometry.height)>=44&&geometry.topHit&&geometry.centerHit&&geometry.bottomHit,'Source tap target: '+JSON.stringify(geometry));
 return geometry.rect;
}
async function fallback(p,reason){
 assert.equal(await p.locator('#keyMessagesTitle').innerText(),'NWS Local Forecast');
 assert.match(await p.locator('#keyMessagesStatus').innerText(),reason);
 assert.equal(await p.locator('#callRow li').count(),0);
 assert.match(await p.locator('#callRow').innerText(),/Scenario|Sunny|Current NWS local forecast unavailable/);
 const u=new URL(await p.locator('#callRow a').getAttribute('href'));
 const location=await p.evaluate(()=>current);assert.equal(+u.searchParams.get('lat'),location.lat);assert.equal(+u.searchParams.get('lon'),location.lon);
}
async function savedStartupCases(){
 const savedPoint={name:'Saved Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},savedId='38.8100,-90.8600';
 const warning={id:'urn:saved-startup-warning',type:'Feature',geometry:{type:'Polygon',coordinates:[[[-91.2,38.2],[-90,38.2],[-90,39.4],[-91.2,39.4],[-91.2,38.2]]]},properties:{event:'Tornado Warning',severity:'Extreme',urgency:'Immediate',certainty:'Observed',senderName:'NWS St Louis MO',sent:new Date(now-60000).toISOString(),expires:new Date(now+H).toISOString(),ends:new Date(now+H).toISOString(),areaDesc:'St. Charles',affectedZones:['https://api.weather.gov/zones/county/MOC183'],headline:'Synthetic startup warning',description:'Synthetic hazard.',instruction:'Take shelter immediately.',parameters:{}}};
 for(const width of [390,1280]){
  for(const [test,point,lookup,adopt]of [
   ['in-area saved point',savedPoint,{},true],
   ['out-of-area saved point',{name:'Saved Chicago',lat:41.88,lon:-87.63},{cwa:'LOT'},false],
   ['unavailable saved membership lookup',savedPoint,{pointsDown:true},false],
   ['malformed saved membership lookup',savedPoint,{pointsMalformed:true},false]
  ]){
   const id=point.lat.toFixed(4)+','+point.lon.toFixed(4),snapshot=JSON.stringify({t:now,loc:point.name,lat:point.lat,lon:point.lon,parts:{daily:'<p>Unverified saved snapshot</p>'},feeds:{daily:{status:'ready',successAt:now-H,issuedAt:now-H}}});
   const s=await open(config(test,{now,afdProduct:prod,alerts:[warning],storage:{lsxLoc:point},snapshot,skipWait:true,byId:{[id]:config('verified saved',{now,holdPoints:true,...lookup})}}),width),p=s.page;
   try{
    assert.equal(await p.evaluate(()=>current.name),'Lake St. Louis, MO','Known LSX default stays active during membership lookup');
    await p.waitForFunction(()=>refreshInFlight===null&&snapSafeSeq===locSeq);
    assert.equal(await p.evaluate(()=>snapRestored),false,'Unverified saved-location HTML cannot restore');
    assert.equal(await p.evaluate(()=>callLocalAlert?.event),'Tornado Warning','Local warnings stay scoped to the active default');
    assert.deepEqual(await currentMessages(p),expected);assert.match(await p.locator('#locFeedback').textContent(),/^Checking /);
    assert(s.requests.some(u=>new URL(u).pathname==='/points/'+id));
    assert(!s.requests.some(u=>new URL(u).pathname.startsWith('/gridpoints/LSX/'+id)),'Saved forecasts must wait for membership verification');
    await s.releasePoints(id);
    await p.waitForFunction(()=>!document.getElementById('locFeedback').textContent.startsWith('Checking '));
    if(adopt){
     await p.waitForFunction(()=>snapSafeSeq===locSeq&&nwsMessages?.status==='ready');
     assert.equal(await p.evaluate(()=>current.name),point.name);assert.match(await p.locator('#daily').textContent(),/Scenario verified saved/);
     assert.equal(new URL(await p.locator('#locationLink').inputValue()).searchParams.get('lat'),point.lat.toFixed(5));
    }else{
     assert.equal(await p.evaluate(()=>current.name),'Lake St. Louis, MO');
     assert.match(await p.locator('#locFeedback').textContent(),lookup.cwa?/outside.*LSX/:/Couldn't verify/);
     assert(!s.requests.some(u=>new URL(u).pathname.startsWith('/gridpoints/LSX/'+id)),'Unverified/outside coordinates never fetch local forecasts');
    }
    assert.equal(await p.evaluate(()=>callLocalAlert?.event),'Tornado Warning');assert.deepEqual(await currentMessages(p),expected);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('lsxLoc')).name),point.name,'Startup validation preserves the stored choice for a later retry');
    assert.deepEqual(s.errors,[]);results.push({width,test:'Saved startup: '+test,status:'passed'});
   }finally{await s.context.close();}
  }
  const next={name:'New Belleville, IL',lat:38.52,lon:-89.98,precision:'representative'},nextId='38.5200,-89.9800';
  const s=await open(config('saved startup race',{now,afdProduct:prod,alerts:[warning],storage:{lsxLoc:savedPoint,lsxFavorites_v1:[next]},byId:{[savedId]:config('old saved',{now,holdPoints:true}),[nextId]:config('new selection',{now,holdPoints:true})}}),width),p=s.page;
  try{
   await openLocationPanel(p);await p.locator('#locationTools summary').click();const requested=p.waitForRequest('**/points/'+nextId);
   await p.locator('#favoriteSelect').selectOption(next.lat.toFixed(5)+','+next.lon.toFixed(5));await requested;
   await s.releasePoints(savedId);await p.evaluate(id=>_pointsCache[id],savedId);
   assert.equal(await p.evaluate(()=>current.name),'Lake St. Louis, MO','Old successful validation cannot commit while newer choice is pending');
   assert.equal(await p.locator('#locFeedback').textContent(),'Checking '+next.name+'…','Old validation cannot replace newer feedback');
   await s.releasePoints(nextId);await p.waitForFunction(name=>current.name===name&&snapSafeSeq===locSeq&&nwsMessages?.status==='ready',next.name);
   assert.equal(await p.evaluate(()=>current.name),next.name);assert.equal(await p.evaluate(()=>callLocalAlert),null,'Old local warning no longer applies at the new point');
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('lsxLoc')).name),next.name);assert.deepEqual(await currentMessages(p),expected);
   assert.deepEqual(s.errors,[]);results.push({width,test:'Saved startup: a newer favorite supersedes pending successful validation before either selection commits',status:'passed'});
  }finally{await s.context.close();}
  const normal=await open(config('normal startup',{now,afdProduct:prod,alerts:[warning]}),width);
  try{
   assert.equal(await normal.page.evaluate(()=>current.name),'Lake St. Louis, MO');assert.equal(await normal.page.evaluate(()=>callLocalAlert?.event),'Tornado Warning');
   assert.deepEqual(await currentMessages(normal.page),expected);assert.deepEqual(normal.errors,[]);results.push({width,test:'Saved startup: normal first visit keeps the LSX default and local warnings',status:'passed'});
  }finally{await normal.context.close();}
 }
}
/* Dec 23, 2026: the storm window ended at 4 PM and later bulletins repeated the words. Reissues and
   earlier bulletins are synthetic copies of the recorded one. */
async function pastMessageCases(){
 const {product:front}=require('./fixtures/weather/lsx-front-2026-12-23.json');
 const copy=(n,at,edit=t=>t)=>({...front,id:String(n).repeat(8)+'-aaaa-aaaa-aaaa-aaaaaaaaaaaa',issuanceTime:new Date(at).toISOString(),productText:edit(front.productText)});
 const late=copy(2,'2026-12-23T22:59-06:00'),next=copy(3,'2026-12-24T00:30-06:00'),first=copy(4,'2026-12-23T05:00-06:00',t=>t.replace('.KEY MESSAGES','.SYNOPSIS'));
 const only=copy(5,'2026-12-23T22:59-06:00',t=>t.replace(/-Banded[\s\S]*?(?=&&)/,''));
 const at=time=>Date.parse(time),storm=/^There remains a low threat/,snow=/^Banded snow/,cold=/^Widely subfreezing/;
 const day=(name,now,product,history,extra={})=>config(name,{search:'',now:at(now),afdProduct:product,afdHistory:history,maps:true,...extra});
 const state=p=>p.evaluate(()=>{
  const text=q=>document.querySelector(q).textContent,list=q=>({current:[...document.querySelectorAll(q+' ul:not(.nws-earlier) li')].map(e=>e.textContent),earlier:[...document.querySelectorAll(q+' .nws-earlier li')].map(e=>e.textContent),label:document.querySelector(q+' .nws-earlier-title')?.textContent||''});
  return {area:text('#areaTeaser span'),areaCount:text('#areaTeaser strong'),town:text('#townTeaser span'),townCount:text('#townTeaser b'),townShown:!!document.querySelector('#townTeaser').offsetParent,areaShown:!!document.querySelector('#areaTeaser').offsetParent,lists:[list('#areaMessages'),list('#callRow')]};
 });
 const lists=(s,current,earlier)=>{for(const l of s.lists){assert.equal(l.current.length,current.length);current.forEach((re,i)=>assert.match(l.current[i],re));assert.equal(l.earlier.length,earlier.length);earlier.forEach((re,i)=>assert.match(l.earlier[i],re));assert.match(l.label,earlier.length?/^Earlier/:/^$/);}};
 const contrast=p=>p.evaluate(()=>{
  const rgb=c=>c.match(/[\d.]+/g).map(Number),lum=c=>{const [r,g,b]=rgb(c).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
  return [...document.querySelectorAll('.nws-earlier-title,.nws-earlier li')].filter(e=>e.offsetParent).map(e=>{
   let bg=e;while(bg&&(rgb(getComputedStyle(bg).backgroundColor)[3]===0))bg=bg.parentElement;
   const a=lum(getComputedStyle(e).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });
 });
 for(const width of [390,1280])for(const scope of ['area','town']){
  const s=await open(day('Reissued storm window',"2026-12-24T00:21-06:00",late,[front,first],{storage:{lsxDeskScope:scope}}),width),p=s.page;
  try{
   await p.waitForFunction(()=>nwsMessages?.ends?.[1]);
   let seen=await state(p);
   lists(seen,[snow,cold],[storm]);assert.match(seen.area,snow);assert.match(seen.town,snow);
   assert.equal(seen.areaCount,'NWS · 2 messages');assert.match(seen.townCount,/^All 2 messages/);
   assert.match(await p.locator('#briefEvidence').textContent(),/move under “Earlier”/);
   for(const theme of ['light','dark']){
    await p.evaluate(t=>applyTheme(t),theme);
    const ratios=await contrast(p);assert(ratios.length===2&&ratios.every(r=>r>=4.5),theme+' contrast '+ratios);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(out){fs.mkdirSync(out,{recursive:true});await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:path.join(out,engine+'-past-'+scope+'-'+width+'-'+theme+'.png'),fullPage:true});}
   }
   // A page left open updates itself without a new bulletin.
   const asked=s.requests.filter(u=>u.includes('/products/')).length;
   await p.clock.setSystemTime(new Date('2026-12-24T03:01-06:00'));
   await p.evaluate(()=>{for(const k of ['afd','hourly'])feedChecks[k].successAt=Date.now();freshnessCheck();});
   seen=await state(p);lists(seen,[cold],[storm,snow]);assert.match(seen.area,cold);assert.equal(seen.areaCount,'NWS · 1 message');
   assert.equal(s.requests.filter(u=>u.includes('/products/')).length,asked);
   assert.deepEqual(s.errors,[]);results.push({width,test:'Past storm window leaves the '+scope+' lead and count, then an open page retires snow at 3 AM',status:'passed'});
  }finally{await s.context.close();}
 }
 // After midnight only the earlier bulletins can say which day "today" was. They are read once.
 let s=await open(day('Reissued after midnight',"2026-12-24T00:35-06:00",next,[late,front,first]),390),p=s.page;
 try{
  await p.waitForFunction(()=>nwsMessages?.ends?.[1]);lists(await state(p),[snow,cold],[storm]);
  const reads=()=>s.requests.filter(u=>[late,front,first].some(x=>u.endsWith(x.id))).length;assert.equal(reads(),3);
  await p.evaluate(()=>loadAFD());lists(await state(p),[snow,cold],[storm]);assert.equal(reads(),3,'issued bulletins are not fetched again');
  // A late history reply for the previous town cannot touch the new town's messages.
  let release;await p.route('**/products/'+late.id,async r=>{await new Promise(done=>release=done);await r.fulfill({json:late}).catch(()=>{});});
  const pending=p.waitForRequest('**/products/'+late.id);await p.evaluate(()=>{afdProducts={};return loadAFD();});await pending;
  lists(await state(p),[storm,snow,cold],[]); // shown at once, before the history answers
  await p.unroute('**/products/'+late.id);
  await p.evaluate(()=>setLocation({name:'Belleville, IL',lat:38.52,lon:-89.98,precision:'representative',station:'KSUS'},{save:false}));
  await p.waitForFunction(()=>nwsMessages?.generation===locSeq&&nwsMessages.ends?.[1]);release();
  lists(await state(p),[snow,cold],[storm]);
  s.change(day('History down',"2026-12-24T00:35-06:00",next,[late,front,first],{afdHistoryDown:true}));
  await p.evaluate(()=>{afdProducts={};return loadAFD();});await p.waitForFunction(()=>nwsMessages.status==='ready');await p.evaluate(()=>new Promise(done=>{const c=new MessageChannel();c.port1.onmessage=done;c.port2.postMessage(0);}));
  const kept=await state(p);lists(kept,[storm,snow,cold],[]);assert.equal(kept.areaCount,'NWS · 3 messages');
  assert.deepEqual(s.errors,[]);results.push({test:'History reuse, no waiting, location race and failure keep the right messages',status:'passed'});
 }finally{await s.context.close();}
 // Every message past: no lead anywhere, no failure text, and the wording stays in the lists.
 for(const scope of ['area','town']){
  s=await open(day('All past',"2026-12-24T00:21-06:00",only,[],{storage:{lsxDeskScope:scope}}),390);p=s.page;
  try{
   await p.waitForFunction(()=>nwsMessages?.status==='ready');const seen=await state(p);
   lists(seen,[],[storm]);assert(!seen.townShown&&!seen.areaShown);assert.equal(seen.area,'');
   assert.doesNotMatch(await p.locator('#areaMessages').textContent()+await p.locator('#callCard').textContent()+seen.town,/unavailable|stale|could not/);
   assert.doesNotMatch(await p.locator('#areaNext').textContent(),/low threat|messages/i);
   if(out)await p.screenshot({path:path.join(out,engine+'-all-past-'+scope+'.png'),fullPage:true});
   // A new bulletin brings the lead back.
   s.change(day('New bulletin',"2026-12-24T00:21-06:00",late,[front,first]));await p.evaluate(()=>loadAFD());
   const back=await state(p);assert.match(back.town,snow);assert.equal(back.townShown,scope==='town');
   assert.deepEqual(s.errors,[]);results.push({test:'All messages past in the '+scope+' view',status:'passed'});
  }finally{await s.context.close();}
 }
 // The region leads with the hazard its own airports forecast, not the selected town's.
 s=await open(day('Regional hours',"2026-12-23T12:58-06:00",front,[first],{deskSites:require('./area-desk-tests').deskSites.map(x=>({...x,ahead:{text:'Snow'}}))}),390);p=s.page;
 try{
  await p.waitForFunction(()=>/^Banded snow/.test(document.querySelector('#areaTeaser span').textContent));
  await p.evaluate(()=>{smart.hourlyAll=smart.hourlyAll.map(h=>({...h,shortForecast:'Thunderstorms'}));freshnessCheck();});
  const seen=await state(p);assert.match(seen.town,storm);assert.match(seen.area,snow);assert.deepEqual(s.errors,[]);
  results.push({test:'Regional airports choose the area lead',status:'passed'});
 }finally{await s.context.close();}
}
async function main(){
 const browser=await playwright[engine].launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});setBrowser(browser);
 try{
  await pastMessageCases();
  await savedStartupCases();
  for(const width of [320,390,1440])for(const timezone of ['America/Chicago','Asia/Tokyo']){
   const s=await open(config('NWS Key Messages fixture',{now,afdProduct:prod,timezone,touch:width<500,aqi:35}),width),p=s.page;
   try{
    assert.equal(await p.locator('#keyMessagesTitle').innerText(),'NWS Key Messages');assert.deepEqual(await currentMessages(p),expected);
    assert.match(await p.locator('#keyMessagesMeta').innerText(),/Regional outlook.*NWS St Louis MO \(LSX\)/);
    assert.match(await p.locator('#keyMessagesStatus').innerText(),/AFD issued Oct 8, 6:02 PM CDT/);
    assert.equal(new URL(await p.locator('#keyDiscussionLink').getAttribute('href')).searchParams.get('issuedby'),'LSX');
    const source=p.locator('#briefWhy > summary');
    // Verify the interactive surface near both vertical edges, including native toggling.
    for(const edge of ['top','bottom']){
     const rect=await sourceTarget(source),wasOpen=await p.locator('#briefWhy').evaluate(e=>e.open),position={x:rect.width/2,y:edge==='top'?2:rect.height-2};
     if(width<500)await source.tap({position});else await source.click({position});
     assert.equal(await p.locator('#briefWhy').evaluate(e=>e.open),!wasOpen,edge+' edge toggles the native disclosure');
    }
    await sourceTarget(source);if(width<500)await source.tap();else{await source.focus();await source.press('Enter');}
    assert(await p.locator('#briefWhy').evaluate(e=>e.open));assert.match(await p.locator('#briefEvidence').textContent(),/revision time is not supplied/);
    await source.focus();await p.evaluate(()=>loadAFD());assert(await source.evaluate(e=>e===document.activeElement));assert(await p.locator('#briefWhy').evaluate(e=>e.open));
    await sourceTarget(source);
    for(const theme of ['light','dark']){
     await p.evaluate(t=>applyTheme(t),theme);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     if(out&&timezone==='America/Chicago'){
      fs.mkdirSync(out,{recursive:true});await p.evaluate(()=>{window.scrollTo(0,0);const label=document.createElement('p');label.id='nwsQaLabel';label.textContent='QA: recorded NWS AFD at 2026-10-09 01:04 UTC; other weather is synthetic.';label.style.cssText='font:12px system-ui;color:var(--muted)';document.querySelector('header').before(label);});
      await p.screenshot({path:path.join(out,engine+'-'+width+'-'+theme+'.png'),fullPage:true});await p.evaluate(()=>document.getElementById('nwsQaLabel').remove());
     }
    }
    assert.deepEqual(s.errors,[]);results.push({width,timezone,test:'Recorded text, office, issuance, accessible controls and layout',status:'passed'});
   }finally{await s.context.close();}
  }
  // Controlled long official-shaped sections exercise natural card growth, not truncation.
  const longMessages=Array.from({length:5},(_,i)=>'Controlled message '+(i+1)+': '+expected.join(' ')+' Confidence in timing varies across the region; consult local warnings and the full discussion for location-specific instructions. '+expected.join(' '));
  const longProduct={...prod,productText:prod.productText.replace(/\.KEY MESSAGES[\s\S]*?&&/,'.KEY MESSAGES...\n'+longMessages.map(text=>'- '+text).join('\n')+'\n&&')};
  for(const width of [320,768,1280,1920]){
   const s=await open(config('Long messages and large text',{now,afdProduct:longProduct,aqi:35,touch:width<500}),width),p=s.page;
   try{
    const source=p.locator('#briefWhy > summary');
    for(const scale of [1,2]){
     if(scale===2)await doubleText(p);
     assert.deepEqual(await currentMessages(p),longMessages,'Every long message and qualifier remains in original order');
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow at '+width+'px with text scale '+scale);
     const geometry=await p.evaluate(()=>{
      const card=document.getElementById('callCard'),source=document.getElementById('briefWhy'),r=card.getBoundingClientRect();
      return {gap:r.bottom-source.getBoundingClientRect().bottom,clipped:[card,...card.querySelectorAll('#callRow,li')].some(e=>e.scrollHeight>e.clientHeight+1||['hidden','clip'].includes(getComputedStyle(e).overflowY))};
     });
     assert(geometry.gap>=12&&geometry.gap<=22&&!geometry.clipped,'Natural message height: '+JSON.stringify(geometry));
     await sourceTarget(source);await source.focus();await source.press('Enter');
     assert(await p.locator('#briefWhy').evaluate(e=>e.open));await p.evaluate(()=>loadAFD());
     assert(await source.evaluate(e=>e===document.activeElement));assert(await p.locator('#briefWhy').evaluate(e=>e.open));
     await source.press('Enter');
     if(out){await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:path.join(out,engine+'-'+width+'-long-text-'+scale+'.png'),fullPage:true});}
    }
    assert.deepEqual(s.errors,[]);results.push({width,test:'Five long messages and 200% text retain wording, natural height, source focus and no clipping',status:'passed'});
   }finally{await s.context.close();}
  }
  // The daytime fixture must render BOTH exposure tiles; document width alone cannot catch
  // a nowrap clause extending through the gap into its neighboring tile.
  for(const width of [320,681,700,720,740,767,768,1101,1120,1180,1280]){
   const s=await open(config('Now-strip text containment',{uv:4,aqi:35,touch:width<500}),width),p=s.page,measurements=[];
   try{
    assert.equal(await p.locator('#ccUv .ex-b').count(),2,'Peak time and sunburn clauses must both be exercised');
    assert.match(await p.locator('#ccUv').textContent(),/sunburn/);assert.match(await p.locator('#aqiMini').textContent(),/35.*Good/);
    for(const scale of [1,2]){
     if(scale===2)await doubleText(p);
     for(const theme of ['light','dark']){
      await p.evaluate(t=>applyTheme(t),theme);const geometry=await nowTextGeometry(p),label=JSON.stringify({width,scale,theme});
      assert.equal(geometry.owners,8,'All six metrics and both exposure tiles remain visible');
      assert.deepEqual(geometry.overflow,[],'Now text stays in its own metric/tile '+label);
      assert.deepEqual(geometry.collisions,[],'Now metrics/tiles do not overlap '+label);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Document fits '+label);
      measurements.push({scale,theme,...geometry});
      if(out&&scale===2&&theme==='light'&&[681,767,1101,1280].includes(width)){
       await p.evaluate(()=>{const n=document.createElement('p');n.id='nowQaLabel';n.textContent='QA: controlled daytime weather; 200% text; both UV and AQI';n.style.cssText='font:12px system-ui;margin:0 0 8px';document.getElementById('currentCard').prepend(n);});
       await p.locator('#currentCard').screenshot({path:path.join(out,engine+'-now-'+width+'-text-2.png'),style:'.jump-wrap,.skip{visibility:hidden !important}'});
       await p.evaluate(()=>document.getElementById('nowQaLabel').remove());
      }
     }
    }
    assert.deepEqual(s.errors,[]);results.push({width,test:'Daytime Now metrics and UV/AQI descendants fit their own tiles at 100% and 200% text',measurements,status:'passed'});
   }finally{await s.context.close();}
  }
  const s=await open(config('NWS failure and race fixtures',{now,afdProduct:prod,aqi:35}),390),p=s.page;
  try{
   // A product update carrying unchanged messages changes only the explicitly labeled AFD clock.
   await replace(p,recording.products[1]);assert.deepEqual(await currentMessages(p),expected);assert.match(await p.locator('#keyMessagesStatus').innerText(),/2:38 PM CDT/);
   await replace(p,prod);assert.deepEqual(await currentMessages(p),expected);
   const examples=[
    ['missing',{...prod,productText:prod.productText.replace('.KEY MESSAGES...','.SYNOPSIS...')},/not included/],
    ['empty',{...prod,productText:prod.productText.replace(/\.KEY MESSAGES[\s\S]*?&&/,'.KEY MESSAGES...\n&&')},/not included/],
    ['malformed',{...prod,productText:prod.productText.replace(/\.KEY MESSAGES[\s\S]*?&&/,'.KEY MESSAGES...\nUnbulleted text must not be presented as messages.\n&&')},/could not be verified/],
    ['truncated',{...prod,productText:prod.productText.split('&&')[0]},/could not be verified/],
    ['stale product',{...prod,issuanceTime:new Date(now-19*H).toISOString()},/stale/],
    ['invalid timestamp',{...prod,issuanceTime:'not-a-time'},/could not be verified/],
    ['wrong office',{...prod,issuingOffice:'KEAX'},/could not be verified/],
    ['stale section',{...prod,productText:prod.productText.replace('.KEY MESSAGES...','.KEY MESSAGES...\nIssued at 232 PM CDT Wed Oct 7 2026')},/stale/]
   ];
   for(const [test,product,reason]of examples){await replace(p,product);await fallback(p,reason);results.push({test,status:'passed'});}
   await p.locator('#callRow a').focus();await replace(p,prod);assert(await p.locator('#briefWhy > summary').evaluate(e=>e===document.activeElement));
   // Escape official text and office attribution; malformed HTML cannot create executable nodes.
   const htmlText={...prod,productText:prod.productText.replace('St Louis MO','St Louis MO <img src=x onerror="window.nwsInjected=true">').replace('- Near-record','- <img src=x onerror="window.nwsInjected=true"> Near-record')};
   await replace(p,htmlText);assert.equal(await p.locator('#callCard img, #afd img').count(),0);assert.equal(await p.evaluate(()=>window.nwsInjected),undefined);
   await replace(p,prod);
   // Local warnings keep their own official instructions and position above regional messages.
   const warn={id:'urn:nws-qa-warning',type:'Feature',geometry:{type:'Polygon',coordinates:[[[-91.2,38.2],[-90,38.2],[-90,39.4],[-91.2,39.4],[-91.2,38.2]]]},properties:{event:'Tornado Warning',severity:'Extreme',urgency:'Immediate',certainty:'Observed',senderName:'NWS St Louis MO',sent:new Date(now-60000).toISOString(),expires:new Date(now+H).toISOString(),ends:new Date(now+H).toISOString(),areaDesc:'St. Charles',affectedZones:['https://api.weather.gov/zones/county/MOC183'],headline:'Synthetic warning for QA',description:'Synthetic hazard.',instruction:'Take shelter immediately.',parameters:{}}};
   s.change(config('NWS local warning fixture',{now,afdProduct:prod,aqi:35,alerts:[warn]}));await p.evaluate(()=>loadAlerts());
   assert.match(await p.locator('#alerts').innerText(),/Tornado Warning|Take shelter immediately/);assert.deepEqual(await currentMessages(p),expected);
   assert(await p.evaluate(()=>document.getElementById('alertsCard').getBoundingClientRect().bottom<=document.getElementById('callCard').getBoundingClientRect().top));
   // Failed refresh removes official messages; a current independent local forecast remains.
   await p.unroute(endpoint);await p.route(endpoint,r=>r.fulfill({status:503,json:{}}));await p.evaluate(()=>loadAFD());await fallback(p,/unavailable/);
   await p.route('**/forecast',r=>r.fulfill({status:503,json:{}}));await p.evaluate(()=>loadForecast());await fallback(p,/unavailable/);assert.match(await p.locator('#briefEvidence').textContent(),/Hourly NWS forecast/);
   await p.route('**/forecast/hourly',r=>r.fulfill({status:503,json:{}}));await p.evaluate(()=>loadForecast());await fallback(p,/unavailable/);assert.match(await p.locator('#callRow').innerText(),/Current NWS local forecast unavailable/);
   await p.unroute('**/forecast');await p.unroute('**/forecast/hourly');await p.evaluate(()=>loadForecast());await replace(p,prod);
   // Source age and successful-check age independently expire; unchanged live-region text
   // must not announce itself repeatedly during unrelated feed checks.
   assert.equal(await p.evaluate(()=>{let n=0;const o=new MutationObserver(records=>n+=records.length);o.observe(document.getElementById('keyMessagesStatus'),{childList:true,subtree:true});freshnessCheck();freshnessCheck();const records=o.takeRecords();o.disconnect();return n+records.length;}),0);
   await p.evaluate(()=>{feedChecks.afd.successAt=Date.now()-61*60000;freshnessCheck();});await fallback(p,/stale/);
   await p.evaluate(()=>{feedChecks.daily.successAt=Date.now()-61*60000;feedChecks.hourly.successAt=Date.now()-61*60000;freshnessCheck();});assert.match(await p.locator('#callRow').innerText(),/Current NWS local forecast unavailable/);
   await p.evaluate(()=>loadForecast());await replace(p,prod);
   // List order must not pick an older issuance; API reads revalidate their HTTP cache.
   await p.route('**/products/types/AFD/locations/LSX',r=>r.fulfill({json:{'@graph':[{'@id':'https://api.weather.gov/products/33333333-3333-3333-3333-333333333333',productCode:'AFD',issuingOffice:'KLSX',issuanceTime:recording.products[1].issuanceTime},{'@id':'https://api.weather.gov/products/11111111-1111-1111-1111-111111111111',productCode:'AFD',issuingOffice:'KLSX',issuanceTime:prod.issuanceTime}]}}));
   const oldCount=s.requests.filter(u=>u.includes('33333333')).length;await p.evaluate(()=>loadAFD());assert.equal(s.requests.filter(u=>u.includes('33333333')).length,oldCount);assert.deepEqual(await currentMessages(p),expected);
   await p.evaluate(()=>{window.afdCacheOptions=[];const original=window.fetch;window.fetch=function(url,options){if(String(url).includes('/products/'))window.afdCacheOptions.push(options.cache);return original.apply(this,arguments);};});
   await p.evaluate(()=>loadAFD());assert.deepEqual(await p.evaluate(()=>window.afdCacheOptions),['no-cache','no-cache']);
   // An older overlapping request for the same location cannot replace a newer result.
   let release,called=0;await p.unroute(endpoint);await p.route(endpoint,async r=>{if(called++===0){await new Promise(resolve=>release=resolve);await r.fulfill({json:{...prod,productText:prod.productText.replace('Near-record warmth','Older response warmth')}}).catch(()=>{});}else await r.fulfill({json:prod});});
   const oldRequest=p.waitForRequest(endpoint);await p.evaluate(()=>{window.oldAfd=loadAFD();});await oldRequest;
   await p.evaluate(()=>loadAFD());release();await p.evaluate(()=>window.oldAfd);assert.deepEqual(await currentMessages(p),expected);
   // A supported LSX town change clears old text and rejects the prior town's late reply.
   let late,calls=0;await p.unroute(endpoint);await p.route(endpoint,async r=>{if(calls++===0){await new Promise(resolve=>late=resolve);await r.fulfill({json:{...prod,productText:prod.productText.replace('Near-record warmth','Prior-town response warmth')}}).catch(()=>{});}else await r.fulfill({json:prod});});
   const pending=p.waitForRequest(endpoint);await p.evaluate(()=>{window.lateAfd=loadAFD();});await pending;
   await p.evaluate(()=>{setLocation({name:'Belleville, IL',lat:38.52,lon:-89.98,precision:'representative',station:'KSUS'},{save:true});window.immediateMessages=document.getElementById('callRow').textContent;});
   assert(!/Prior-town response|southeast Missouri/.test(await p.evaluate(()=>window.immediateMessages)));
   await p.waitForFunction(()=>nwsMessages?.generation===locSeq&&nwsMessages?.status==='ready');late();await p.evaluate(()=>window.lateAfd);
   assert.deepEqual(await currentMessages(p),expected);assert.match(await p.locator('#keyMessagesMeta').innerText(),/Regional outlook.*St Louis MO \(LSX\)/);
   assert.equal(new URL(await p.locator('#keyDiscussionLink').getAttribute('href')).searchParams.get('issuedby'),'LSX');
   assert(!s.requests.some(u=>/products\/types\/AFD\/locations\/(?!LSX)/.test(u)),'Only LSX discussion products are requested');
   // Saved HTML cannot restore regional messages under the next selected location.
   assert(await p.evaluate(()=>!SNAP_PARTS.some(p=>['afd','callRow'].includes(p.id))));
   await p.evaluate(()=>{snapSafeSeq=locSeq;saveSnapshot();});const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem(SNAP_KEY)));assert(!saved.parts.afd&&!saved.parts.callRow);
   assert.deepEqual(s.errors,[]);results.push({test:'Warning precedence; independent forecast fallback; escaping; failed refresh; same-location overlap; LSX town switch; saved HTML exclusion',status:'passed'});
  }finally{await s.context.close();}
 }finally{await browser.close();}
 if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,engine+'-nws-message-report.json'),JSON.stringify(results,null,2));}
 console.log('PASS '+engine+': '+results.length+' NWS message browser cases');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
