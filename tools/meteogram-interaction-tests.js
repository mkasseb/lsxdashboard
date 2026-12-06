#!/usr/bin/env node
'use strict';
// Serve the real document and controlled weather responses, no external service dependency.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require('playwright'), root=path.resolve(__dirname,'..');
const hour=3600, start=Date.parse('2026-12-05T06:00:00Z')/1000;
const origin='https://lsx-meteogram-fixture.invalid';
const loc='2026-12-05T00:00:00Z';
function fixture(url, cfg) {
 const key=url.searchParams.get('hourly'),model=url.searchParams.get('models'),compare=url.searchParams.get('timeformat')==='unixtime';
 const isOther=model==='ecmwf_ifs025', n=cfg.one?1:compare?(model==='icon_seamless'?5*24:(cfg.compareHours||[240,130])[Number(isOther)]):(cfg.exploreDays||10)*24;
 const epochs=Array.from({length:n},(_,i)=>start+i*hour).filter((_,i)=>!compare||!isOther||i!==14);
 const time=compare?epochs:epochs.map(t=>new Date(t*1000-6*3600000).toISOString().slice(0,16));
 const hourly={time};
 const offset=url.searchParams.get('latitude')==='38.7487'?6:0;
 for(const field of key.split(',')) hourly[field]=epochs.map((t,i)=>{
   if(field==='temperature_2m')return 48+offset+(compare&&isOther?7:0)+Math.sin(i/5)*3;
   if(field==='precipitation_probability')return i===13?72:0;
   if(field==='precipitation')return i===13?.05:0;
   if(field==='snowfall')return i===18?.4:0;
   if(field==='wind_direction_10m')return 315;
   if(field==='pressure_msl')return 1014;
   return 12;
 });
 const dtime=Array.from({length:cfg.one?1:cfg.exploreDays||10},(_,i)=>new Date(Date.parse(loc)+i*86400000).toISOString().slice(0,10));
 const daily={time:dtime};
 for(const field of (url.searchParams.get('daily')||'').split(',').filter(Boolean))daily[field]=dtime.map((_,i)=>field.endsWith('_max')?55:field.endsWith('_min')?35:i?.02:0);
 return {timezone:'America/Chicago',timezone_abbreviation:'CST',latitude:38.67,longitude:-90.65,elevation:175,hourly,daily};
}
async function open(browser,width,cfg={}){
 const context=await browser.newContext({viewport:{width,height:844},hasTouch:width<=390,colorScheme:cfg.theme||'dark'});
 const page=await context.newPage(), errors=[], requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date(start*1000+(cfg.one?0:12)*3600000));
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin){
     const p=u.pathname==='/meteograms'?'meteograms.html':u.pathname.slice(1);
     if(!['meteograms.html', ...fs.readdirSync(path.join(root,'assets/fonts')).map(n=>'assets/fonts/'+n)].includes(p)) return r.fulfill({status:404});
     return r.fulfill({path:path.join(root,p)});
   }
   if(u.hostname==='api.open-meteo.com'&&u.pathname==='/v1/forecast'){
     requests.push(u);
     const comparison=u.searchParams.has('timeformat');
     if(comparison&&cfg.delay&&u.searchParams.get('hourly')==='temperature_2m')await new Promise(res=>setTimeout(res,400));
     if((comparison&&cfg.fail)||(!comparison&&cfg.exploreDown))return r.fulfill({status:503,json:{error:true}});
     return r.fulfill({json:fixture(u,cfg)}).catch(()=>{});
   }
   return r.fulfill({status:503,json:{error:true}});
 });
 await page.goto(origin+'/meteograms');
 if(cfg.exploreDown)await page.waitForFunction(()=>document.querySelector('#mgPinTime').textContent==='Guidance unavailable');
 else await page.locator('#temp svg').waitFor();
 return {context,page,errors,requests};
}
async function run() {
 const engine=process.env.WEATHER_BROWSER||'chromium',browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
 try {
 for(const width of [320,390,1440]){
   const {context,page:p,errors,requests}=await open(browser,width,{theme:width===390?'light':'dark'});
   try{
   assert.equal(requests.length,1,'No model comparison downloads in Explore');
   assert.equal(await p.locator('#mgScrubber').getAttribute('max'),'47');
   assert.match(await p.locator('#mgPinTime').innerText(),/Sat 5 Dec · 12 PM CST/);
   await p.locator('#temp svg rect').last().click({position:{x:85,y:15}});
   const pins=await p.locator('#mgExplore #temp .cross,#mgExplore #precip .cross,#mgExplore #wind .cross').evaluateAll(items=>items.map(x=>[x.getAttribute('x1'),x.getAttribute('visibility')]));
   assert.equal(new Set(pins.map(x=>x[0])).size,1);assert(pins.every(x=>x[1]==='visible'));
   await p.locator('#mgScrubber').focus();await p.keyboard.press('Home');
   const before=await p.locator('#mgPinTime').innerText();await p.keyboard.press('ArrowRight');assert.notEqual(await p.locator('#mgPinTime').innerText(),before);
   await p.locator('#mgDays [data-date="2026-12-07"]').click();assert.match(await p.locator('#mgPinTime').innerText(),/Mon 7 Dec · 12 AM/);
   await p.locator('[data-mg-range="168"]').click();assert.equal(await p.locator('#mgScrubber').getAttribute('max'),'167');
   await p.locator('[data-mg-range="full"]').click();assert.equal(await p.locator('#mgScrubber').getAttribute('max'),'239');
   await p.locator('[data-mg-range="48"]').click();
   await p.locator('#mgMore summary').click();await p.locator('#daily svg').waitFor();assert(await p.locator('#mgMore #snow svg').isVisible());
   assert(await p.locator('#mgMore #daily').locator('..').locator('.save-btn').isVisible());
   await p.locator('#mgMore summary').click();
   await p.locator('#mgExploreTab').focus();await p.keyboard.press('ArrowRight');
   await p.locator('#mgCompareChart svg').waitFor();assert(await p.locator('#mgExplore').isHidden());
   assert.match(await p.locator('#mgCompareStatus').innerText(),/NBM.*ECMWF/);
   const result=await p.evaluate(()=>{
     const a={timezone:'America/Chicago',hourly:{time:[1793512800,1793516400,1793520000],temperature_2m:[0,2,3]}};
     const b={timezone:'America/Chicago',hourly:{time:[1793512800,1793520000],temperature_2m:[4,5]}};
     return window.__meteo.alignComparison(a,b,'temperature_2m').h;
   });
   assert.deepEqual(result.b,[4,null,5]);assert.equal(result.a[0],0);assert.equal(result.time[0],result.time[1],'DST’s repeated local hour is distinct on the UTC timeline');assert.notEqual(result.epoch[0],result.epoch[1]);
   await p.locator('#mgVariable').selectOption('precipitation');await p.waitForFunction(()=>document.querySelector('#mgCompareTitle').textContent.includes('precipitation')&&!document.querySelector('#mgCompareGrid').hidden);
   await p.locator('#presets [data-id="KSTL"]').click(); await p.waitForFunction(()=>document.querySelector('#mgLocation').textContent.includes('Lambert')&&!document.querySelector('#mgCompareGrid').hidden);
   assert(requests.some(r=>r.searchParams.get('latitude')==='38.7487'&&r.searchParams.get('timeformat')==='unixtime'));
   const over=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('body *')].map(e=>[e.id||e.className?.baseVal||e.className,e.getBoundingClientRect().right]).filter(([n,r])=>r>innerWidth+1).slice(-25)}));assert(over.scroll<=over.width+1,JSON.stringify(over));
   if(width<=390){
    const edges=await p.locator('.mg-selectors select').evaluateAll(es=>es.map(e=>[e.getBoundingClientRect().left,e.getBoundingClientRect().right]));
    assert(edges.every(([l,r])=>l>=0&&r<=width),'Comparison controls fit without clipping');
    const rail=p.locator('#mgDays'), last=rail.locator('button').last();
    await last.scrollIntoViewIfNeeded();
    assert(await last.evaluate(e=>{const box=e.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth;}),'The last date is accessible by scrolling its own rail');
    assert.equal(await p.evaluate(()=>window.scrollX),0,'Only the date rail scrolls horizontally');
   }
assert.deepEqual(errors,[]);
   if(process.env.METEOGRAM_SCREENSHOTS){await p.screenshot({path:process.env.METEOGRAM_SCREENSHOTS+'/mg-compare-'+width+'.png',fullPage:true});await p.locator('#mgExploreTab').click();await p.screenshot({path:process.env.METEOGRAM_SCREENSHOTS+'/mg-explore-'+width+'.png',fullPage:true});}
   console.log('PASS '+engine+' '+width+'px timeline, pin, keyboard, range, details, shared comparison, and location');
   }finally{await context.close();}
 }
 for(const cfg of [
  {exploreDays:7,compareHours:[16*24,15*24],sharedDays:15},
  {exploreDays:16,compareHours:[7*24,9*24],sharedDays:7},
  {exploreDown:true,compareHours:[4*24,6*24],sharedDays:4},
 ]){
  const {context,page:p,errors}=await open(browser,390,cfg);
  try{
   const rail=p.locator('#mgDays'), cards=rail.locator('button');
   assert.equal(await cards.count(),cfg.exploreDown?0:cfg.exploreDays);
   await p.locator('#mgCompareTab').click();
   await p.locator('#mgCompareChart svg').waitFor();
   assert.equal(await cards.count(),cfg.sharedDays,'Date rail shows all and only shared comparison dates');
   assert.equal(await cards.locator('.mg-hi,.mg-lo').count(),0,'No Explore temperatures in Compare');
   assert.equal(await rail.locator('button:disabled').count(),0);
   await cards.last().click();
   const date=5+cfg.sharedDays-1;
   assert.match(await p.locator('#mgCompareTime').innerText(),new RegExp(date+' Dec · 12 AM'));
   assert.equal(await cards.last().getAttribute('aria-pressed'),'true');
   if(cfg.exploreDays===7){
    await p.locator('#mgSecondary').selectOption('icon_seamless');
    await p.waitForFunction(()=>document.querySelector('#mgCompareStatus').textContent.includes('ICON'));
    // Model changes can move the end of the comparison range. Do not fall back to the
    // old selected date if the new pair does not have that day.
    assert.equal(await cards.count(),5);
    assert.equal(await rail.locator('button[aria-pressed="true"]').getAttribute('data-date'),'2026-12-05');
   }
   await p.locator('#mgExploreTab').click();
   assert.equal(await cards.count(),cfg.exploreDown?0:cfg.exploreDays);
   assert.equal(await cards.locator('.mg-hi').count(),cfg.exploreDown?0:cfg.exploreDays);
   assert.deepEqual(errors,[]);
   console.log('PASS '+engine+' comparison dates with Explore '+(cfg.exploreDown?'unavailable':cfg.exploreDays+' days')+' and '+cfg.sharedDays+' shared days');
  }finally{await context.close();}
 }
 for(const cfg of [{one:true},{fail:true},{delay:true}]){
   const {context,page:p,errors}=await open(browser,390,cfg);
   try{
   if(cfg.one){assert(await p.locator('#mgScrubber').isDisabled());assert(!/NaN|Infinity/.test(await p.locator('#temp').innerHTML()));}
   else{
    await p.locator('#mgCompareTab').click();
    if(cfg.fail){await p.waitForFunction(()=>document.querySelector('#mgCompareStatus').textContent.includes('Could not load'));assert(await p.locator('#mgCompareGrid').isHidden());}
    else {await p.locator('#mgVariable').selectOption('wind_speed_10m');await p.locator('#mgCompareChart svg').waitFor();await p.waitForTimeout(500);assert.match(await p.locator('#mgCompareTitle').innerText(),/Sustained wind/);}
    await p.locator('#mgExploreTab').click();assert(await p.locator('#temp svg').isVisible());
   }
   assert.deepEqual(errors,[]);console.log('PASS '+engine+' '+Object.keys(cfg)[0]);
   }finally{await context.close();}
 }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
