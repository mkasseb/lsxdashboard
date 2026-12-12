#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),playwright=require('playwright');
const {default:AxeBuilder}=require('@axe-core/playwright');
const {open,config,alert,setBrowser}=require('./weather-stress-tests');
const engine=process.env.WEATHER_BROWSER||'chromium',report=[];
(async()=>{
 const browser=await playwright[engine].launch({headless:engine!=='firefox',...(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{})});setBrowser(browser);
 try{
  for(const width of [320,1440])for(const state of ['normal','observation outage','warning','view settings']){
   const scenario=config('Accessibility '+state,{aqi:225,uv:11});
   if(state==='warning')scenario.alerts=[alert('Tornado Warning',scenario.now)];
   const s=await open(scenario,width),p=s.page;
   try{
    // Deferred maps let the first refresh finish during the existing card entrance. Audit the
    // completed design, rather than the deliberately translucent intermediate animation frame.
    await p.evaluate(()=>Promise.all([...document.querySelectorAll('.grid > *')].flatMap(el=>
     el.getAnimations().filter(a=>Number.isFinite(a.effect.getComputedTiming().iterations)).map(a=>a.finished))));
    if(state==='observation outage'){
     await p.route('**/observations/latest',r=>r.fulfill({status:503,json:{}}));await p.evaluate(()=>loadCurrent());
    }
    if(state==='warning'){
     // A covering Tornado Warning is the storm layout: audit it, with every folded section put
     // back through its own button, so the bar, storm reports and restored sections are all checked.
     assert(await p.evaluate(()=>document.documentElement.classList.contains('lsx-active')),'Warning scenario audits the storm layout');
     for(const key of ['forecast','outlook','context'])await p.locator('#activeFoldChips [data-show="'+key+'"]').click();
     // A section shown again replays the card entrance (display:none restarts CSS animations).
     // Wait it out in real time, as above: the fake clock does not advance CSS animations.
     await p.evaluate(()=>Promise.all([...document.querySelectorAll('.grid > *')].flatMap(el=>
      el.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().iterations)).map(a=>a.finished.catch(()=>{})))));
    }
    const day=p.locator('#daily .day').first();await day.click();
    await p.locator('#nbmDailyToggle').check();
    await p.locator('#nbmInfo details').evaluate(e=>e.open=true);
    await p.locator('#nbmHourlyInfo').evaluate(e=>e.open=true);
    if(state==='view settings'){
     await p.locator('#viewButton').click();
     await p.locator('#viewLocal summary').click();
     assert(await p.locator('#viewDialog').isVisible());
    }
    for(const theme of ['dark','light']){
     await p.evaluate(t=>{applyTheme(t);layoutMasonry();},theme);await p.clock.runFor(400);
     const audit=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
     const violations=audit.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
     report.push({engine,width,state,theme,violations});
     console.log((violations.length?'FAIL':'PASS')+' accessibility '+width+' '+state+' '+theme+' ('+violations.length+' violations)');
     if(violations.length)console.error(JSON.stringify(violations));
    }
    assert.deepEqual(s.errors,[],'No uncaught application errors');
   }finally{await s.context.close();}
  }
  assert(report.every(r=>!r.violations.length),'WCAG audit failed; see accessibility report');
 }finally{
  fs.writeFileSync(process.env.ACCESSIBILITY_REPORT||'/tmp/lsx-accessibility.json',JSON.stringify(report,null,2)+'\n');
  await browser.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
