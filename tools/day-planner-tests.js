#!/usr/bin/env node
'use strict';
// Exercise the integrated page with the repository's intercepted weather.
const assert=require('node:assert/strict');
const playwright=require('playwright');
const {open,config,alert,setBrowser}=require('./weather-stress-tests');
const now=Date.parse(require('./fixtures/weather/lsx-recorded.json').recordedAt);
const H=3600000;
const day=config('daily brief and storm interruption',{now,recorded:true,uv:4,aqi:32});
async function test(c,width,fn){
  const session=await open(c,width);
  try{
    const p=session.page;
    if(!c.search){
      await p.click('#viewButton');
      await p.locator('#viewForm input[value="essential"]').check();
      await p.click('#viewSave');
    }
    await fn(p,session);
    assert.deepEqual(session.errors,[]);
    console.log('PASS',c.name,width);
  }finally{await session.context.close();}
}
async function checkDayPlanner(){
    for(const width of [320,390,1366])await test(width===390?{...day,search:"?view=essential"}:day,width,async(p,s)=>{
      const pick=p.locator('#briefChart button').nth(3);
      const compare=p.locator('#hourCompare');
      await p.waitForSelector('#briefHours');
      assert.equal(await p.locator('#briefChart button').count(),6);
      assert.equal(await p.locator('.cc-grid').isVisible(),false);
      await p.click('#stationToggle');
      assert(await p.locator('.cc-grid').isVisible());
      await p.click('#stationToggle');
      await p.click('[data-block="1"]');
      await pick.click();
      assert.match(await p.innerText('#briefReading'),/5\sPM CDT/);
      await p.locator('#currentCard .compare-open').press('Enter');
      await p.locator('#hourCompare').waitFor();
      assert.match(await p.innerText('#compareDetail'),/3% precip.*78% precip/s);
      for(const metric of ['mph','t','pop']){
        await p.click('[data-metric="'+metric+'"]');
        assert.match(await p.innerText('#compareDetail'),/5\sPM CDT/);
        assert(await compare.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      }
      await p.keyboard.press('Escape');
      assert(await p.locator('#currentCard .compare-open').evaluate(b=>document.activeElement===b));
      await p.click('#h24Card .compare-open');
      await p.locator('#compareRows strong').filter({hasText:/^5\sPM$/}).click();
      await p.evaluate(()=>loadForecast());
      assert.match(await p.innerText('#compareDetail'),/5\sPM CDT/);
      s.change({...day,alerts:[alert('Severe Thunderstorm Warning',now)]});
      await p.evaluate(()=>loadAlerts());
      assert(await compare.isHidden());
      await p.locator(".lsx-active .single-warning").waitFor({state:"visible"});
      assert(await p.locator('#briefHours').isHidden());
      assert(await p.locator('.priority-action').isVisible());
      await p.click('#activeToggle');
      assert(await p.locator('#briefHours').isVisible());
      assert.match(await p.innerText('#briefReading'),/5\sPM CDT/);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await p.locator('#currentCard .compare-open').press('Enter');
      await p.locator('#hourCompare').waitFor();
      await p.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
      assert(await compare.isHidden());
      assert(await p.locator('#briefHours').isHidden());
      assert(await p.locator('#h24Card .compare-open').isDisabled());
    });
    await test(config('missing value',{missingHourly:true}),390,async p=>{
      assert(await p.locator('#briefHours').isHidden());
      await p.click('#h24Card .compare-open');
      assert.match(await p.innerText('#compareRows'),/—/);
      await p.evaluate(()=>DayPlanner.reset());
      assert(await p.locator('#hourCompare').isHidden());
    });
    await test(config('Central spring transition',{now:Date.parse('2026-03-07T06:00Z')}),390,async p=>{
      await p.locator('#currentCard .compare-open').press('Enter');
      await p.locator('#hourCompare').waitFor();
      const labels=(await p.locator('#compareRows strong').allTextContents()).map(t=>t.replace(/\s/g,' '));
      assert(!labels.includes('2 AM'));
      assert(labels.includes('3 AM'));
      const offset=await p.locator('#compareRows [data-at]').nth(2).getAttribute('data-at');
      assert.equal(Number(offset),Date.parse('2026-03-07T06:00Z')+3*H);
    });
}
module.exports=checkDayPlanner;

if(require.main===module)(async()=>{
  const engine=process.env.WEATHER_BROWSER||"chromium";
  const browser=await playwright[engine].launch({headless:engine!=="firefox",
    ...(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
  setBrowser(browser);
  try{await checkDayPlanner();}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
