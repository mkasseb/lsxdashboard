#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {open,config,setBrowser,alert,openLocationPanel}=require('./weather-stress-tests');
const now=Date.parse(require('./fixtures/weather/lsx-recorded.json').recordedAt);

async function checkPlanning(start){
  const c=config('local planning',{search:'?desk=1',recorded:false,now,temp:64,condition:'Sunny',pop:5,maps:true});
  const s=await start(c,390),p=s.page;
  try{
    await p.waitForSelector('#areaSwitch');
    await p.evaluate(()=>setLocation({name:'Chesterfield, MO',station:'KSUS',lat:38.65,lon:-90.55,precision:'representative'},{save:true}));
    await p.waitForSelector('#deskTiming');
    assert(await p.isVisible('#currentCard'));
    assert.match(await p.innerText('#deskTiming'),/below 30%/);
    assert.match(await p.innerText('#dayAheadText'),/Tomorrow’s high/);
    assert.equal(await p.evaluate(()=>document.documentElement.dataset.townRadar),'quiet');
    assert(await p.isHidden('#deskChanges'));
    const later=now+10*60000;
    s.change({...c,now:later,temp:72,delayedRain:true});
    await p.clock.setSystemTime(new Date(later));
    await p.evaluate(()=>loadForecast());
    assert.match(await p.innerText('#deskTiming'),/Rain possible.*80%/);
    assert(await p.isVisible('#deskChanges'));
    assert.match(await p.innerText('#deskChanges'),/5% → 80%[\s\S]*64° → 72°/);
    await p.evaluate(()=>setLocation({name:'St. Charles, MO',lat:38.78,lon:-90.48,precision:'representative'},{save:true}));
    await p.waitForSelector('#deskTiming');
    assert(await p.isHidden('#deskChanges'));
    assert.deepEqual(s.errors,[]);
    console.log('PASS personalized town, briefing, rain timing and same-grid changes');
  }finally{await s.context.close();}
}

async function checkDesk(start=open){
  await checkPlanning(start);
  await require("./area-desk-tests").checkArea(start);
  for(const width of [320,390,768,1366]){
    const c=config('weather desk',{search:'?desk=1',recorded:true,now,deskSites:require("./area-desk-tests").deskSites,aqi:32,uv:4,maps:true,touch:width<600});
    const session=await start(c,width), p=session.page;
    const fits=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
    try{
      assert.equal(await p.innerText('#areaTitle'),'St. Louis metro');
      assert.equal(await p.locator('#areaSites tr').count(),6);
      assert.match(await p.innerText('#areaSites'),/Chesterfield[\s\S]*Belleville/);
      await p.click('#areaSwitch');
      await p.waitForFunction(()=>document.querySelector("#areaSites").textContent.includes("79°"));
      await fits();
      assert.match(await p.innerText("#areaAlerts"),/No active NWS alerts/);
      for(const id of ['currentCard','h24Card','forecastCard','riskCard','rainCard','climateCard','viewButton']){
        assert(await p.isHidden('#'+id),id+' belongs to the town view');
      }
      assert.deepEqual(await p.locator('#jumpNav > :visible').allTextContents(),['Alerts','Radar','Messages','Stations']);
      await p.waitForFunction(()=>rvMap&&LsxBoundary.ring.every(([x,y])=>rvMap.getBounds().contains([y,x])));
      assert.equal(await p.evaluate(()=>rvMap.options.zoomSnap),0.25);
      if(width===390){
        await p.setViewportSize({width,height:844});
        await p.evaluate(()=>document.fonts.ready);
        await p.waitForFunction(()=>['radar','radarPlay','rsLegend'].every(id=>{
          const rect=document.getElementById(id).getBoundingClientRect();
          return rect.height>0&&rect.bottom<=document.getElementById('jumpNav').getBoundingClientRect().top;
        }));
        assert(await p.isHidden('#statusDot'));
        assert(await p.isHidden('#lastUpdate'));
        assert.match(await p.innerText('#areaNow'),/58–68°/);
        assert(await p.locator('#areaNow').evaluate(el=>el.getBoundingClientRect().bottom<document.getElementById('radar').getBoundingClientRect().top));
        await p.waitForSelector('#radar.station-labels .stn2');
        await p.waitForFunction(()=>document.querySelectorAll('#radar .desk-compact').length===5);
        assert.match(await p.locator('#radar .desk-compact[title="St. Louis"]').innerText(),/65°/);
        assert.match(await p.innerText('#radar'),/58°[\s\S]*68°/);
        assert(await p.isHidden('#radar .leaflet-label-pane'));
        const teaser=p.locator('#areaTeaser');
        assert.match(await teaser.innerText(),/Light rain/);
        assert(await teaser.evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.height>=44&&box.top>=0&&box.bottom<=document.querySelector('#radarCard').getBoundingClientRect().top;
        }));
        await teaser.click();
        assert.equal(new URL(p.url()).hash,'#areaDiscussion');
        assert(await p.isVisible('#areaMessages li:nth-child(2)'));
        await p.evaluate(()=>{feedChecks.afd.successAt=Date.now()-FEEDS.afd.age-1;freshnessCheck();});
        assert(await teaser.isHidden());
        assert.match(await p.innerText('#areaMessages'),/unavailable/);
        await p.click('#areaMessageLink');
        assert.equal(new URL(p.url()).hash,'#areaDiscussion');
        assert(await p.evaluate(()=>AreaDesk.regional()));
        await p.click('#deskLayers summary');
        await p.selectOption('#areaPlotMode','temp');
        await p.keyboard.press('Escape');
        await p.waitForSelector('#radar .stn2');
        assert.match(await p.innerText('#areaPlotStatus'),/Latest observations/);
        await p.click('#sampleLink');
        assert.equal(new URL(p.url()).hash,'#areaSamples');
        await p.reload();
        assert(await p.isVisible('#areaSamples'),'station link reload keeps the area open');
        await p.locator('#townForecast').press('Enter');
        assert.equal(await p.evaluate(()=>document.activeElement.id),'stickyLocation');
        await p.reload();
        assert(await p.isVisible('#currentCard'),'last town choice survives reload');
        assert(await p.isHidden('#areaPlot'));
        await p.locator('#areaButton').press('Enter');
        await p.reload();
        assert(await p.isVisible('#areaBrief'));
      }
      await p.click('#townButton');
      await p.locator('#deskRail button').first().waitFor();
      await p.evaluate(()=>document.fonts.ready);
      await fits();
      assert.equal(await p.locator('#deskRail button').count(),24);
      assert(await p.evaluate(()=>{
        const src=document.querySelector('.cc-observation-source').getBoundingClientRect();
        return src.right<=document.querySelector('#deskStation').getBoundingClientRect().left;
      }),'station source clear of Details');
      await p.click('#deskStation');
      assert(await p.isVisible('#current .cc-grid'));
      await p.click('#deskStation');
      await p.click('#jumpNav a[href="#deskHours"]');
      const active=p.locator('#deskRail button[aria-pressed=true]');
      const hour=p.locator('#deskRail button').nth(2);
      if(c.touch) await hour.tap();
      else await hour.click();
      assert.equal(await active.getAttribute('data-time'),await hour.getAttribute('data-time'));
      await active.press('End');
      assert.equal(await active.getAttribute('data-time'),await p.locator('#deskRail button').last().getAttribute('data-time'));
      await active.press('ArrowLeft');
      assert.equal(Number(await active.getAttribute('data-time')),await p.evaluate(()=>renderHourly24._selectedTime));
      await active.press('Home');
      await p.click('#hourlyOptions [data-hours="72"]');
      assert.equal(await p.evaluate(()=>hourlyHours),72);
      const day=p.locator('#daily .day').first();
      await day.click();
      assert.equal(await day.getAttribute('aria-expanded'),'true');
      await day.click();
      await p.check('#nbmDailyToggle');
      await fits();

      await p.locator('#radar .leaflet-tile-loaded').first().waitFor();
      await p.click('#deskLayers summary');
      await p.selectOption('#radarProduct','velocity');
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(()=>radarView.product),'velocity');
      await p.click('#rsFull');
      assert(await p.isVisible('#radarProduct'));
      await p.keyboard.press('Escape');
      await p.waitForFunction(()=>!radarFull);
      assert(await p.isHidden('#radarProduct'));
      await p.click('#radarPlay');
      await p.waitForFunction(()=>radarPlaying);
      await p.click('#radarPlay');
      await openLocationPanel(p);
      await p.press('#locSearch','Escape');
      await p.click('#viewButton');
      await p.check('#viewForm input[value="essential"]');
      await p.click('#viewSave');
      assert(await p.isHidden('#obsCard'));
      assert(await p.isVisible('#deskHours'));

      session.change({...c,alerts:[alert('Severe Thunderstorm Warning',now)]});
      await p.evaluate(()=>loadAlerts());
      await p.waitForSelector('html.lsx-active');
      assert(await p.evaluate(()=>document.querySelector('#alertsCard').getBoundingClientRect().bottom<=document.querySelector('#radarCard').getBoundingClientRect().top));
      await fits();
      if(width<=800){
        await p.evaluate(()=>window.scrollTo(0,0));
        await p.waitForFunction(()=>document.elementFromPoint(32,innerHeight-25)?.closest('#jumpNav'));
      }
      await p.click('#activeToggle');
      await p.waitForFunction(()=>!document.documentElement.classList.contains('lsx-active'));
      await p.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
      await p.waitForSelector('#deskHours',{state:'hidden'});
      assert.equal(await p.locator('#deskRail button').count(),0);
      assert(await p.isVisible('#jumpNav a[href="#h24Card"]'));
      assert.deepEqual(session.errors,[]);
      console.log('PASS weather desk '+width);
    }finally{await session.context.close();}
  }
}
module.exports=checkDesk;
if(require.main===module)(async()=>{
  const browser=await require('playwright').chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader']});
  setBrowser(browser);
  try{await checkDesk();}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
