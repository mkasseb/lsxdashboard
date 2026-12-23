#!/usr/bin/env node
'use strict';
// Official destination contracts and real native-link activation; no live upstream dependency.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const playwright=require('playwright');
const {open,config,setBrowser}=require('./weather-stress-tests');
const engine=process.env.WEATHER_BROWSER||'chromium';
const cpc='https://www.cpc.ncep.noaa.gov/products/';
// Firefox's protocol can report a CSS 44px box as 43.99997px after scrolling.
const minTargetHeight=44-0.001;
const expected=[
 ['#cpc a:nth-child(1)',cpc+'predictions/610day/','CPC 6–10 Day Temperature outlook'],
 ['#cpc a:nth-child(2)',cpc+'predictions/610day/','CPC 6–10 Day Precipitation outlook'],
 ['#cpc a:nth-child(3)',cpc+'predictions/814day/','CPC 8–14 Day Temperature outlook'],
 ['#cpc a:nth-child(4)',cpc+'predictions/814day/','CPC 8–14 Day Precipitation outlook'],
 ['#droughtCard .dr-tier:nth-of-type(1) > a','https://droughtmonitor.unl.edu/CurrentMap.aspx','Now — current U.S. Drought Monitor'],
 ['#droughtCard .dr-tier:nth-of-type(2) > a',cpc+'expert_assessment/mdo_summary.php','Month ahead — CPC monthly drought outlook'],
 ['#droughtCard .dr-tier:nth-of-type(3) > a',cpc+'expert_assessment/sdo_summary.php','Season (3 mo) — CPC seasonal drought outlook'],
 ['#hazards .hz-row:nth-child(1) a','https://www.wpc.ncep.noaa.gov/threats/threats.php','WPC Days 3–7 hazards outlook'],
 ['#hazards .hz-row:nth-child(2) a',cpc+'predictions/threats/threats.php','CPC Days 8–14 hazards outlook'],
 ['#h24Card .resource-links a','https://www.wpc.ncep.noaa.gov/qpf/qpf2.shtml','WPC Precip (QPF) — precipitation amounts'],
 ['#radarCard .resource-links a','https://map.blitzortung.org/#7/38.7/-90.4','Live Lightning — Blitzortung community network'],
 ['#riskCard .resource-links a','https://www.spc.noaa.gov/exper/mesoanalysis/','SPC Mesoanalysis'],
 ['#climateCard .resource-links a','https://www.weather.gov/lsx/climate','Climate & Records — NWS St. Louis'],
 ['#moreWeatherResources a:nth-child(1)','https://www.weather.gov/lsx/winter','Winter Weather — NWS St. Louis'],
 ['#moreWeatherResources a:nth-child(2)','https://aviationweather.gov/gfa/#obs','Aviation Weather — Aviation Weather Center'],
 ['#forecastRecordSourceBody a[href="https://www.rcc-acis.org/ACISWSdoc.html"]', 'https://www.rcc-acis.org/ACISWSdoc.html','ACIS source documentation'],
 ['#forecastRecordSourceBody a[href="https://www.weather.gov/lsx/climate"]','https://www.weather.gov/lsx/climate','NWS LSX climate and area records']
];
async function resources(page,touch=false){
 const more=page.locator('#moreWeatherResources'),summary=more.locator('summary');
 assert.equal(await more.evaluate(e=>e.open),false,'Extra resources start collapsed');
 assert(await more.locator('a').first().isHidden(),'Collapsed links are outside the focus order');
 assert((await summary.boundingBox()).height>=minTargetHeight,'44px disclosure target');
 for(const key of ['Enter','Space','Enter']){
  if(touch)await summary.tap();else{await summary.focus();await summary.press(key);}
 }
 assert(await more.evaluate(e=>e.open),'Native touch/keyboard disclosure opens');
 assert.equal(await page.locator('#linksCard,.quicklinks').count(),0);
 assert.equal(await page.locator('a[href*="StateDroughtMonitor.aspx?MO"]').count(),0,'No Missouri-only drought shortcut for Illinois');
 for(const [selector,url]of expected.slice(9))assert.equal(await page.locator('a[href="'+url+'"]').count(),url==='https://www.weather.gov/lsx/climate'?2:1,selector+' appears only in its related context');
 const recordSummary=page.locator('#forecastRecordSource > summary');assert((await recordSummary.boundingBox()).height>=minTargetHeight);if(touch)await recordSummary.tap();else{await recordSummary.focus();await recordSummary.press('Enter');}
 assert.equal(await page.locator('#h24Card .precip-details #precipEvents').count(),1,'WPC stays beside precipitation details');
 assert(await page.locator('#afdDiscussionLink').isVisible(),'Forecast discussion retains its contextual destination');
 assert.equal(await page.locator('#riversCard h2 a').getAttribute('href'),'https://water.noaa.gov/','Flood map retains its contextual destination');
}
async function contracts(page){
 // Measure resting hit targets after the finite card entrance, not transformed
 // intermediate animation coordinates. Keep the full 44px requirement.
 await page.locator('.masonry').evaluate(async e=>{
  const animations=[];
  for(let node=e;node;node=node.parentElement)animations.push(...node.getAnimations());
  await Promise.all(animations.filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime))
   .map(a=>a.finished.catch(()=>{})));
 });
 // Calm outlook cards fold behind the outlook row; a reader reaches their links through its cells.
 for(const id of await page.locator('#outlookCells .ol-cell[aria-expanded="false"]').evaluateAll(cs=>[...new Set(cs.map(c=>c.getAttribute('aria-controls')))]))await page.locator('#outlookCells [aria-controls="'+id+'"]').first().click();
 await page.evaluate(()=>layoutMasonry());
 for(const [selector,url,label] of expected){
  const a=page.locator(selector);
  assert.equal(await a.count(),1,selector);
  assert.equal(await a.getAttribute('href'),url);
  if(!selector.startsWith('#cpc '))assert.equal(await a.getAttribute('aria-label'),label+' (opens in a new tab)');
  assert.equal(await a.getAttribute('target'),'_blank');
  assert.equal(await a.getAttribute('rel'),'noopener noreferrer');
  assert.match(await a.innerText(),/↗/);
  if(selector.startsWith('#cpc ')){
   const described=await a.getAttribute('aria-describedby');
   assert.equal(described,'cpcSourceHint');
   const ids=(await a.getAttribute('aria-labelledby')).split(' ');
   assert.equal(ids.length,2);assert.match(await page.locator('#'+ids[1]).innerText(),/Leaning|Equal chances|Unavailable/);
  }
  assert.equal(await a.locator('a,button,input,summary,[role="button"]').count(),0,'No nested controls');
  assert.equal(await a.evaluate(e=>!!e.parentElement.closest('a,button,summary,[role="button"]')),false);
  const box=await a.boundingBox();
  if(!box||box.height<minTargetHeight){
   const evidence=await a.evaluate(e=>({height:getComputedStyle(e).height,minHeight:getComputedStyle(e).minHeight,
    ancestors:Array.from((function*(n){for(;n;n=n.parentElement)yield n;})(e)).map(n=>({tag:n.tagName,id:n.id,transform:getComputedStyle(n).transform}))}));
   assert.fail('44px touch target: '+selector+' '+JSON.stringify({box,evidence}));
  }
 }
}
async function activate(page,context,selector,url,touch){
 const a=page.locator(selector),before=page.url();
 await a.scrollIntoViewIfNeeded();
 if(!touch){
  await a.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  assert(await a.evaluate(e=>document.activeElement===e),'Native tab order');
  assert(await a.evaluate(e=>getComputedStyle(e).outlineStyle!=='none'),'Visible keyboard focus');
 }
 const popupPromise=context.waitForEvent('page');
 if(touch)await a.tap();else await page.keyboard.press('Enter');
 const popup=await popupPromise;
 await popup.waitForURL(url);
 await popup.waitForLoadState('domcontentloaded');
 assert.equal(await popup.evaluate(()=>window.opener),null);
 assert.equal(page.url(),before,'Dashboard stays in its tab');
 await popup.close();
}
async function main(){
 const browser=await playwright[engine].launch({headless:engine!=='firefox',...(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}: {})});setBrowser(browser);
 try{
  for(const width of [320,390,768,1280])for(const theme of ['dark','light']){
   if(process.env.SOURCE_LINK_CASE_FILTER&&!new RegExp(process.env.SOURCE_LINK_CASE_FILTER,'i').test(width+' '+theme))continue;
   const touch=width<768,s=await open(config('official sources',{touch,cpcAbove:true}),width),p=s.page;
   try{
    // New tabs are intercepted independently of the dashboard's API fixture routing.
    await s.context.route('**/*',route=>route.request().isNavigationRequest()&&route.request().url()!=='https://lsx-weather-test.invalid/'?route.fulfill({contentType:'text/html',body:'<!doctype html><title>Official source navigation fixture</title>'}):route.fallback());
    await p.evaluate(t=>applyTheme(t),theme);
    await resources(p,touch);
    await contracts(p);
    for(const [selector,url] of expected){
     try{await activate(p,s.context,selector,url,touch);}
     catch(error){error.message=engine+' '+width+' '+theme+' '+selector+': '+error.message;throw error;}
    }
    for(const id of ['cpcCard','droughtCard']){
     const toggle=p.locator('#'+id+' .context-toggle');
     assert.equal(await toggle.getAttribute('aria-expanded'),'true','Link did not collapse card');
     // A browser may deliver the click just after the tap resolves. Wait for it; a lost tap still fails.
     const becomes=value=>p.waitForFunction(([id,value])=>document.querySelector('#'+id+' .context-toggle').getAttribute('aria-expanded')===value,[id,value],{timeout:5000}).catch(()=>{throw new Error(id+' did not become aria-expanded='+value);});
     if(touch)await toggle.tap();else await toggle.press('Enter');
     await becomes('false');
     if(touch)await toggle.tap();else await toggle.press('Space');
     await becomes('true');
    }
    await p.locator('#riskHelp summary').click();
    await p.evaluate(()=>Promise.all([loadCpc(),loadHazards(),loadDrought(),loadSpc()]));
    assert(await p.locator('#riskHelp').evaluate(e=>e.open),'Risk disclosure survives refresh');
    assert(await p.locator('#moreWeatherResources').evaluate(e=>e.open),'Extra resources survive feed refresh');
    await contracts(p);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow');
    if(process.env.SOURCE_LINK_ARTIFACTS){
     fs.mkdirSync(process.env.SOURCE_LINK_ARTIFACTS,{recursive:true});
     for(const id of ['cpcCard','droughtCard','hazardsCard','h24Card','radarCard','riskCard','climateCard','moreWeatherResources'])await p.locator('#'+id).screenshot({path:path.join(process.env.SOURCE_LINK_ARTIFACTS,engine+'-'+width+'-'+theme+'-'+id+'.png')});
    }
    s.change(config('source outage',{offline:true}));
    await p.evaluate(()=>Promise.all([loadCpc(),loadHazards(),loadDrought(),loadSpc(),loadForecast(),loadAFD()]));
    await contracts(p);
    assert(await p.locator('#moreWeatherResources').evaluate(e=>e.open),'Extra resources survive outages');
    assert(await p.locator('#afdDiscussionLink').isVisible(),'Official discussion stays available during an outage');
    // Answers read moments ago are still valid, so they stay and say when they were read.
    for(const id of ['cpc','hazards'])assert.match(await p.locator('#'+id).innerText(),/Some values are from the .+ CT check/);
    assert.equal(await p.locator('#cpc [data-gap],#hazards [data-gap]').count(),0);
    // With nothing valid to fall back on, a failure says Unavailable.
    await p.evaluate(()=>{lastGood={};return Promise.all([loadCpc(),loadHazards()]);});
    assert.equal(await p.locator('#cpc .cpc-pill').filter({hasText:'Unavailable'}).count(),4);
    assert.match(await p.locator('#hazards').innerText(),/Hazards data unavailable/);
    assert.deepEqual(s.errors,[]);
    console.log('PASS source links '+engine+' '+width+' '+theme+' (destinations, '+(touch?'tap':'keyboard')+', refresh, outage, disclosures)');
   }finally{await s.context.close();}
  }
  const s=await open(config('saved links'));
  let snapshot;
  try{snapshot=await s.page.evaluate(()=>{saveSnapshot();return localStorage.getItem(SNAP_KEY);});}finally{await s.context.close();}
  const cached=await open(config('restored links',{now:JSON.parse(snapshot).t+60000,snapshot,skipWait:true,holdCpc:true}));
  try{
   await cached.page.waitForFunction(()=>snapRestored);
   await resources(cached.page);
   // Only CPC is held on its saved response. The other outlook requests can finish
   // during the link audit and fold a calm card after contracts() opened the others.
   // Wait for their own refresh, keeping the saved CPC links under test.
   await cached.page.waitForFunction(()=>['hazards','drought'].every(key=>
    ['ready','partial'].includes(feedChecks[key].status)&&!feedChecks[key].saved));
   await contracts(cached.page);
   assert.equal(await cached.page.evaluate(()=>feedChecks.cpc.saved),true);
   await cached.releaseCpc();
   await cached.page.waitForFunction(()=>feedChecks.cpc.saved===false);
   console.log('PASS saved source-link markup');
  }finally{await cached.context.close();}
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
