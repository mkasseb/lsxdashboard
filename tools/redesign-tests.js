#!/usr/bin/env node
'use strict';
// Layout/interaction contract in addition to the full weather suite. No live weather dependency.
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const playwright=require('playwright');
const {open,config,setBrowser,setLayout}=require('./weather-stress-tests');
setLayout('classic'); // This suite measures the classic layout (?desk=0).
const cards=['alertsCard','currentCard','callCard','h24Card','radarCard','forecastCard','riversCard','aqiCard','afdCard','riskCard','hazardsCard','obsCard','droughtCard','climateCard','cpcCard'];
const engine=process.env.WEATHER_BROWSER||'chromium';
const out=process.env.REDESIGN_ARTIFACTS;
async function main(){
 const browser=await playwright[engine].launch({headless:engine!=='firefox',...(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--enable-unsafe-swiftshader']}: {})});setBrowser(browser);
 const report=[];let clampedCases=0,releasedCases=0;
 try{for(const width of [320,390,768,1024,1180,1440,1920])for(const theme of ['dark','light']){
  const s=await open(config('layout fixture',{maps:true,touch:width<768,aqi:32,uv:4,river:[20,25,22]}),width),p=s.page;
  try{
   await p.evaluate(t=>applyTheme(t),theme);
   await p.waitForFunction(()=>document.querySelectorAll('#radar .leaflet-tile-loaded').length>0);
   for(const id of cards)assert.equal(await p.locator('#'+id).count(),1,id+' retained once');
   assert.equal(await p.locator('#linksCard').count(),0,'Standalone deep-dive card retired');
   assert.equal(await p.locator('#moreWeatherResources').count(),1);
   assert.equal(await p.locator('#compactView').count(),0);
   assert.equal(await p.locator('#hourlyOptions button').count(),3);
   assert.equal(await p.locator('#rsTabs button').count(),2);
   const boxes=await p.evaluate(()=>Object.fromEntries(['currentCard','glanceCard','callCard','afdCard','h24Card','radarCard','forecastCard','riskCard','riversCard','attention'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return[id,{x:r.x,y:r.y,right:r.right,bottom:r.bottom}];})));
   assert(Math.abs(boxes.currentCard.bottom-boxes.glanceCard.y)<2,'Your day follows the compact observations at their natural height');
   // The fixture's gauges are in flood, so the calm rule has promoted rivers under Now and radar.
   assert(await p.locator('#riversCard').evaluate(e=>e.parentElement.id==='attentionCards'),'Flooding gauges are promoted');
   assert(await p.locator('#riskCard').evaluate(e=>e.parentElement.classList.contains('masonry')),'Quiet risk stays in context');
   const messageGap=await p.evaluate(()=>document.getElementById('callCard').getBoundingClientRect().bottom-document.getElementById('briefWhy').getBoundingClientRect().bottom);
   assert(messageGap>=12&&messageGap<=22,'Messages have only normal bottom padding: '+messageGap);
   if(width>1000){
    assert(Math.abs(boxes.currentCard.y-boxes.radarCard.y)<2,'Now and radar share the first band');assert(boxes.currentCard.right<=boxes.radarCard.x);
    assert(boxes.attention.y>=Math.max(boxes.glanceCard.bottom,boxes.radarCard.bottom),'Promoted cards follow the first band');
    assert(Math.abs(boxes.h24Card.y-boxes.forecastCard.y)<2,'Hourly and Week share a row');assert(boxes.h24Card.right<=boxes.forecastCard.x);
    assert(boxes.h24Card.y>=boxes.attention.bottom);
    assert(Math.abs(boxes.callCard.y-boxes.afdCard.y)<2,'Key Messages and the discussion sit side by side');assert(boxes.callCard.right<=boxes.afdCard.x);
   }
   else {
    assert(boxes.radarCard.y>=boxes.glanceCard.bottom);assert(boxes.attention.y>=boxes.radarCard.bottom);
    assert(boxes.h24Card.y>=boxes.attention.bottom);assert(boxes.forecastCard.y>=boxes.h24Card.bottom);assert(boxes.afdCard.y>=boxes.callCard.bottom);
   }
   assert(boxes.callCard.y>=Math.max(boxes.h24Card.bottom,boxes.forecastCard.bottom),'NWS messages follow the forecasts');
   const radarSize=await p.locator('#radar').boundingBox(),loadedTiles=await p.locator('#radar .leaflet-tile-loaded').count();if(width>1000)assert(Math.abs(radarSize.height-(width<=1240?400:440))<2,'Radar stays bounded independently of forecast height');
   const rowHeights=await p.locator('#daily .day').evaluateAll(rows=>rows.map(r=>r.getBoundingClientRect().height));const rowMax=await p.locator('#daily').evaluate(e=>e.classList.contains('no-dnd')?76:56);assert(rowHeights.every(h=>h>=44&&h<=rowMax),'Compact rows keep 44px targets and room for stacked calendar dates: '+rowHeights);
   await p.locator('#daily .day').first().click();assert.equal(await p.locator('#daily .day').first().getAttribute('aria-expanded'),'true');
   await p.locator('#daily .day').first().press('Enter');assert.equal(await p.locator('#daily .day').first().getAttribute('aria-expanded'),'false');
   for(const hours of [48,72,24]){await p.locator('#hourlyOptions [data-hours="'+hours+'"]').click();assert.equal(await p.locator('#hourlyOptions [data-hours="'+hours+'"]').getAttribute('aria-pressed'),'true');}
   await p.locator('#hourlyCursor').focus();await p.locator('#hourlyCursor').press('ArrowRight');
   const selected=await p.evaluate(()=>renderHourly24._selectedTime);await p.evaluate(()=>loadForecast());assert.equal(await p.evaluate(()=>renderHourly24._selectedTime),selected);assert.equal(await p.evaluate(()=>document.activeElement.id),'hourlyCursor');
   await p.locator('#briefWhy summary').click();await p.evaluate(()=>renderTheCall());assert(await p.locator('#briefWhy').evaluate(e=>e.open));
   await p.locator('#briefWhy summary').click();
   // Repacking after an independently collapsed card must preserve the visible navigation target.
   // The discussion starts folded: open it, then fold it again, before the repack.
   await p.locator('#afdCard .context-toggle').click();await p.locator('#afdCard .context-toggle').click();await p.evaluate(()=>layoutMasonry());await p.clock.runFor(500);
   // A reader who folds the lower context brings the final section to the page end: the state the
   // clamped-jump scenario below needs, whichever way the pack happens to fall at this width.
   // Calm, verified outlooks are already folded into the outlook row; their cells say so.
   for(const id of ['droughtCard','cpcCard']){const folded=await p.locator('#'+id).evaluate(e=>e.hidden);if(folded)assert.equal(await p.locator('#outlookCells [aria-controls="'+id+'"]').first().getAttribute('aria-expanded'),'false',id+' folds only behind its outlook cell');}
   for(const id of ['obsCard','droughtCard','cpcCard','storyCard','rainCard','winterCard'])if(await p.locator('#'+id).isVisible()){const open=p.locator('#'+id+' .context-toggle[aria-expanded="true"]');if(await open.count())await open.click();}
   await p.evaluate(()=>layoutMasonry());await p.clock.runFor(300);
   // The clamp scenario needs the section that ends the page, which follows the packed layout.
   const tail=await p.evaluate(()=>[...document.querySelectorAll('#jumpNav a[href^="#"]')].map(a=>a.hash.slice(1)).sort((a,b)=>document.getElementById(b).getBoundingClientRect().bottom-document.getElementById(a).getBoundingClientRect().bottom)[0]);
   for(const id of [...new Set(['currentCard','h24Card','radarCard','forecastCard','riversCard','climateCard'].filter(id=>id!==tail).concat(tail))]){
    await p.evaluate(id=>{document.querySelector('#jumpNav a[href="#'+id+'"]').click();document.getElementById(id).scrollIntoView();},id);
    await p.waitForFunction(id=>document.querySelector('#jumpNav a[aria-current="location"]')?.getAttribute('href')==='#'+id,id).catch(async e=>{console.error(JSON.stringify({width,theme,id,geometry:await p.evaluate(()=>({scroll:scrollY,bar:document.querySelector('.jump-wrap').getBoundingClientRect().bottom,links:[...document.querySelectorAll('#jumpNav a[href^="#"]')].map(l=>({href:l.hash,active:l.getAttribute('aria-current'),top:document.querySelector(l.hash).getBoundingClientRect().top}))}))}));throw e;});
   }
   // Context arriving after a clamped final-section scroll must not select an earlier section.
   const navBeforeGrowth=await p.evaluate(tail=>{
    const card=document.getElementById(tail).getBoundingClientRect();
    const edge=Math.max(document.querySelector('.jump-wrap').getBoundingClientRect().bottom+16,parseFloat(getComputedStyle(document.getElementById('currentCard')).scrollMarginTop)+2);
    const maxScroll=document.documentElement.scrollHeight-innerHeight;
    const clamped=scrollY>=maxScroll-2&&card.top>edge&&card.bottom<=innerHeight&&card.top+scrollY-edge>maxScroll;
    const state={scroll:scrollY,top:card.top,bottom:card.bottom,edge,clamped};
    if(!clamped)return state;
    const growth=document.createElement('div');growth.id='late-context-growth';growth.style.height='24px';document.body.append(growth);
    // Model a browser scroll-anchor adjustment during the same content growth.
    if(card.top>edge+8)window.scrollBy({top:4,behavior:'instant'});
    window.dispatchEvent(new Event('resize'));
    return state;
   },tail);
   let growthPermitsAlignment=false;
   if(navBeforeGrowth.clamped){
    clampedCases++;
    await p.clock.runFor(100);
    assert.equal(await p.locator('#jumpNav a[aria-current="location"]').getAttribute('href'),'#'+tail);
    // Keep the original 24px-growth assertion above. Browser font metrics can leave
    // a larger clamp gap; extend only this test spacer enough to permit alignment,
    // then prove an actual scroll releases intent while the target stays visible.
    growthPermitsAlignment=await p.evaluate(tail=>{
     const bar=document.querySelector('.jump-wrap'),card=document.getElementById(tail).getBoundingClientRect();
     const edge=Math.max(bar.getBoundingClientRect().bottom+16,parseFloat(getComputedStyle(document.getElementById('currentCard')).scrollMarginTop)+2);
     const target=card.top+scrollY-edge,maxScroll=document.documentElement.scrollHeight-innerHeight;
     if(card.top>edge&&card.bottom<=innerHeight&&target>maxScroll){
      const growth=document.getElementById('late-context-growth');growth.style.height=(parseFloat(growth.style.height)+Math.ceil(target-maxScroll)+2)+'px';
      window.dispatchEvent(new Event('resize'));
     }
     return card.top>edge&&card.bottom<=innerHeight&&card.top+scrollY-edge<=document.documentElement.scrollHeight-innerHeight;
    },tail);
    if(growthPermitsAlignment){
     await p.clock.runFor(100);
     assert.equal(await p.locator('#jumpNav a[aria-current="location"]').getAttribute('href'),'#'+tail,'Extra test growth cannot move the unchanged visible navigation target');
     await p.evaluate(()=>scrollBy({top:-24,behavior:'instant'}));await p.clock.runFor(100);
     // Native scroll delivery can follow the test-clock advance; await the actual
     // navigation update instead of assuming it ran in that synthetic time slice.
     await p.waitForFunction(tail=>{const link=document.querySelector('#jumpNav a[aria-current="location"]');return link&&link.hash!=='#'+tail;},tail,{timeout:5000});
     const active=await p.evaluate(()=>{
      const link=document.querySelector('#jumpNav a[aria-current="location"]'),box=document.querySelector(link.hash).getBoundingClientRect();
      return {id:link.hash,top:box.top,edge:Math.max(document.querySelector('.jump-wrap').getBoundingClientRect().bottom+16,parseFloat(getComputedStyle(document.getElementById('currentCard')).scrollMarginTop)+2)};
     });
     assert.notEqual(active.id,'#'+tail,'Actual scrolling releases retained jump intent');assert(active.top<=active.edge+4,'Active section returns to the viewport edge');
     releasedCases++;
    }
    await p.evaluate(()=>document.getElementById('late-context-growth').remove());
   }
   const rivers=await p.locator('#rivers .rlink').evaluateAll(rows=>rows.map(row=>({w:row.clientWidth,prose:row.querySelector('.rsub')?.getBoundingClientRect().width,now:row.querySelector('.rmeta')?.getBoundingClientRect().top,forecast:row.querySelector('.rsub')?.getBoundingClientRect().top})));
   for(const row of rivers){assert(row.prose>=row.w*.7,'River detail must use the row width: '+JSON.stringify(row));assert(row.now<row.forecast,'Now precedes forecast details');}
   assert.match(await p.locator('#rivers').innerText(),/Now/);assert.match(await p.locator('#rivers').innerText(),/Forecast peak in window/);
   // Measure full document and card bounds; never conceal overflow by changing viewport width.
   const overflow=await p.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,cards:[...document.querySelectorAll('.card')].filter(e=>{let r=e.getBoundingClientRect();return r.width&&(r.left< -1||r.right>innerWidth+1);}).map(e=>e.id)}));
   assert(overflow.scroll<=overflow.w+1,JSON.stringify(overflow));assert.deepEqual(overflow.cards,[]);
   const contrast=await p.evaluate(()=>{
    const c=getComputedStyle(document.documentElement),rgb=s=>(s.length===4?'#'+s.slice(1).split('').map(c=>c+c).join(''):s).match(/[\da-f]{2}/gi).map(n=>parseInt(n,16)/255),lum=s=>rgb(s).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    return ['--text','--muted','--accent'].flatMap(f=>['--bg','--panel','--panel-2'].map(b=>{let x=lum(c.getPropertyValue(f).trim()),y=lum(c.getPropertyValue(b).trim());return {f,b,ratio:(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};}));
   });for(const c of contrast)assert(c.ratio>=4.5,JSON.stringify(c));
   assert.deepEqual(s.errors,[]);
   if(out&&[390,768,1180,1440,1920].includes(width)){
    fs.mkdirSync(out,{recursive:true});await p.evaluate(()=>{window.scrollTo(0,0);document.querySelectorAll('img.wxi').forEach(wxiFail);document.querySelectorAll('.context-toggle[aria-expanded="false"]').forEach(b=>b.click());});
    await p.clock.runFor(500);await p.evaluate(()=>layoutMasonry());
    await p.waitForFunction(()=>{const boxes=[...document.querySelectorAll('.masonry>.card')].map(c=>c.getBoundingClientRect()).filter(r=>r.width&&r.height);return boxes.every((a,i)=>boxes.slice(i+1).every(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1));});
    // Explicit QA label belongs only to captured test evidence, never to served production markup.
    await p.evaluate(()=>{const n=document.createElement('p');n.textContent='VISUAL QA • deterministic sample weather and test map tiles • not a live forecast';n.style.cssText='font:12px system-ui;color:var(--muted);margin:0 0 12px';document.querySelector('header').before(n);});
    await p.screenshot({path:path.join(out,engine+'-'+width+'-'+theme+'.png'),fullPage:true});
    await p.screenshot({path:path.join(out,engine+'-'+width+'-'+theme+'-first-screen.png')});
   }
   if(width>1000){s.change(config('forecast outage',{maps:true,hourlyDown:true,dailyDown:true}));await p.evaluate(()=>loadForecast());const mapBox=await p.locator('#radar').boundingBox();assert(Math.abs(mapBox.height-radarSize.height)<2,'A forecast outage cannot resize or blank a working map');}
   report.push({width,theme,status:'passed',planning:boxes,renderedMap:radarSize,loadedTiles,forecastRowHeights:rowHeights,navBeforeGrowth,growthPermitsAlignment});console.log('PASS '+engine+' '+width+' '+theme);
  }finally{await s.context.close();}
 }
 // A short fallback must not stand in for a fully rendered map during layout review.
 for(const width of [390,768,1180,1440,1920])for(const theme of ['dark','light']){
  const scenario=config('map failure layout',{maps:true,mapLibrariesDown:true,touch:width<768,aqi:32});
  const s=await open(scenario,width),p=s.page;
  try{
   await p.evaluate(t=>applyTheme(t),theme);
   await p.locator('#radar [data-retry-maps]').waitFor();
   const boxes=await p.evaluate(()=>Object.fromEntries(['currentCard','glanceCard','h24Card','radarCard','forecastCard'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return[id,{x:r.x,y:r.y,right:r.right,bottom:r.bottom}];})));
   if(width>1000){
    assert(Math.abs(boxes.currentCard.y-boxes.radarCard.y)<2);
    assert(Math.abs(boxes.h24Card.y-boxes.forecastCard.y)<2,'Map failure leaves the forecast row in place');
    assert(boxes.radarCard.bottom-boxes.radarCard.y<400,'Failure panel stays compact');
   }else {assert(boxes.radarCard.y>=boxes.glanceCard.bottom);assert(boxes.h24Card.y>=boxes.radarCard.bottom);}
   assert(await p.locator('#radar a[href="https://radar.weather.gov/station/KLSX/standard"]').isVisible());
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(out){
    fs.mkdirSync(out,{recursive:true});await p.evaluate(()=>{window.scrollTo(0,0);document.querySelectorAll('img.wxi').forEach(wxiFail);const n=document.createElement('p');n.textContent='VISUAL QA • deterministic sample weather • map startup failure';n.style.cssText='font:12px system-ui;color:var(--muted);margin:0 0 12px';document.querySelector('header').before(n);});
    await p.clock.runFor(500);await p.evaluate(()=>layoutMasonry());
    await p.screenshot({path:path.join(out,engine+'-'+width+'-'+theme+'-map-failure.png'),fullPage:true});
   }
   s.change({...scenario,mapLibrariesDown:false});await p.locator('#radar [data-retry-maps]').click();
   await p.waitForFunction(()=>document.querySelectorAll('#radar .leaflet-tile-loaded').length>0);
   if(width>1000)await p.waitForFunction(()=>{const h=radar.getBoundingClientRect().height;return h>=399&&h<=441;});
   assert.equal(await p.locator('#radar .leaflet-map-pane').count(),1);assert.equal(await p.locator('#radar .leaflet-map-pane').evaluate(e=>getComputedStyle(e).position),'absolute');assert(await p.locator('#radar .leaflet-control-zoom').isVisible());assert(await p.locator('#radar .leaflet-tile-loaded').first().isVisible());assert.equal(await p.locator('#radar [data-retry-maps]').count(),0);
   assert.deepEqual(s.errors,[]);
   report.push({width,theme,mapState:'failure and retry',status:'passed',failurePlanning:boxes,recoveredMap:await p.locator('#radar').boundingBox(),recoveredTiles:await p.locator('#radar .leaflet-tile-loaded').count()});console.log('PASS '+engine+' '+width+' '+theme+' failure/retry');
  }finally{await s.context.close();}
 }
 // Crossing the desktop breakpoint must retain the same cards, controls, state and focus.
 const responsive=await open(config('responsive planning',{maps:true,river:[20,25,22]}),1440),p=responsive.page;
 try{
  await p.waitForFunction(()=>rvMap&&document.querySelector('#radar .leaflet-tile-loaded'));
  await p.locator('#daily .day').first().click();await p.locator('#riskHelp summary').click();
  // The discussion starts folded; open and refold it so the retained state is a reader's choice.
  await p.locator('#afdCard .context-toggle').click();await p.locator('#afdCard .context-toggle').click();
  await p.evaluate(()=>{window.layoutRefs={map:rvMap,cards:['h24Card','forecastCard','radarCard','riskCard','riversCard'].map(id=>document.getElementById(id)),days:JSON.stringify(smart.days)};});
  // Repeated native resizes expose late map-class mutations during observer delivery.
  for(let pass=0;pass<3;pass++)for(const width of [390,768,1000,1001,1180,1920,1440]){
   await p.locator('#riskHelp summary').focus();await p.setViewportSize({width,height:900});
   await p.waitForFunction(()=>new Promise(r=>requestAnimationFrame(()=>r(true))));
   assert(await p.evaluate(()=>layoutRefs.map===rvMap&&layoutRefs.cards.every(card=>card===document.getElementById(card.id))),'No widget or map instance is replaced');
   assert.equal(await p.evaluate(()=>JSON.stringify(smart.days)),await p.evaluate(()=>layoutRefs.days));
   assert.equal(await p.locator('#daily .day').first().getAttribute('aria-expanded'),'true');
   assert(await p.locator('#riskHelp').evaluate(e=>e.open));assert(await p.locator('#afdCardBody').isHidden());
   assert(await p.locator('#riskHelp summary').evaluate(e=>e===document.activeElement),'Moved disclosure retains keyboard focus');
   // CSS alone places the bands: no breakpoint moves a card to a different parent.
   assert.deepEqual(await p.locator('.planning-grid>.card').evaluateAll(rows=>rows.map(r=>r.id)),['h24Card','forecastCard']);
   assert.deepEqual(await p.locator('.top-band>.card').evaluateAll(rows=>rows.map(r=>r.id)),['radarCard']);
   assert(await p.locator('#riversCard').evaluate(e=>e.parentElement.id==='attentionCards'));assert(await p.locator('#riskCard').evaluate(e=>e.parentElement.classList.contains('masonry')));
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  // A card still in its old desktop column just after a resize must not widen a phone page.
  await p.setViewportSize({width:390,height:900});
  await p.waitForFunction(()=>document.querySelector('#obsCard').getBoundingClientRect().right<=innerWidth);
  assert.equal(await p.evaluate(()=>{const c=document.querySelector('#obsCard'),old=c.style.left;c.style.left='1000px';
   const wide=document.documentElement.scrollWidth-innerWidth;c.style.left=old;return Math.max(0,wide);}),0,'An unpacked card does not widen the page');
  assert.deepEqual(responsive.errors,[]);report.push({state:'Responsive card identity, focus and disclosure preservation',status:'passed'});console.log('PASS '+engine+' responsive planning');
 }finally{await responsive.context.close();}
 }finally{await browser.close();}
 assert(clampedCases>0,'At least one fixture must exercise an initially clamped visible target');
 assert(releasedCases>0,'At least one fixture must release retained intent after actual scrolling');
 if(out)fs.writeFileSync(path.join(out,engine+'-layout-report.json'),JSON.stringify(report,null,2));
 console.log(report.length+' layout/interaction cases passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
