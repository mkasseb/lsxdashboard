#!/usr/bin/env node
'use strict';

// Reproduce review findings through the served page, with controlled upstream responses.
const assert = require('node:assert/strict');
const playwright = require('playwright');
const {open, config, alert, openLocationPanel, setBrowser} = require('./weather-stress-tests');
const engine = process.env.WEATHER_BROWSER || 'chromium';
let passed = 0, failed = 0;

async function run(name, test, extra={}) {
  if (process.env.DASHBOARD_CASE_FILTER && !new RegExp(process.env.DASHBOARD_CASE_FILTER, 'i').test(name)) return;
  const session = await open(config('review regression', {aqi:75, uv:6, ...extra}));
  try {
    await test(session.page);
    assert.deepEqual(session.errors, [], 'no uncaught application errors');
    passed++;
    console.log('PASS', name);
  } catch (error) {
    failed++;
    console.error('FAIL', name, error.stack);
  } finally {
    await session.context.close();
  }
}

async function forecastRace(page, oldFails) {
  const source = await page.evaluate(() => nwsLocalForecast.daily);
  const old = structuredClone(source), latest = structuredClone(source);
  old.properties.periods.forEach(p => p.temperature = 42);
  latest.properties.periods.forEach(p => p.temperature = 88);
  let first, count = 0;
  const pending = new Promise(resolve => first = resolve);
  await page.route('**/forecast', route => {
    if (++count === 1) {first(route); return;}
    return route.fulfill({json:latest});
  });
  await page.evaluate(() => {window.reviewOldForecast = loadForecast();});
  const route = await pending;
  await page.evaluate(() => loadForecast());
  await route.fulfill(oldFails ? {status:503, json:{}} : {json:old});
  await page.evaluate(() => window.reviewOldForecast);
  assert.equal(await page.evaluate(() => smart.days[0]?.day?.temperature), 88);
  assert.equal(await page.evaluate(() => feedChecks.daily.status), 'ready');
  assert.match(await page.locator('#daily').innerText(), /88°/);
}

async function pendingSearch(page, action) {
  let first;
  const pending = new Promise(resolve => first = resolve);
  await page.route('https://geocoding-api.open-meteo.com/**', route => {first(route);});
  await openLocationPanel(page);
  const input = page.locator('#locSearch');
  await input.fill('Wentzville');
  await page.clock.runFor(350);
  const route = await pending;
  await action(input);
  const response = page.waitForResponse(r => r.url().startsWith('https://geocoding-api.open-meteo.com/'));
  await route.fulfill({json:{results:[{id:1, name:'Wentzville', latitude:38.81, longitude:-90.86,
    country_code:'US', admin1:'Missouri', admin2:'St. Charles', feature_code:'PPL'}]}});
  // Drain the response and its promise chain without starting the next debounce.
  await response;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  assert.equal(await page.locator('#locSug').evaluate(e => e.classList.contains('show')), false);
  assert.equal(await page.evaluate(() => sugItems.length), 0);
}

async function regionalRace(page, stations) {
  const now = await page.evaluate(() => Date.now()), size = stations ? 15 : 6;
  let count = 0, ready;
  const held = [], pending = new Promise(resolve => ready = resolve);
  function payload(value) {
    return stations ? {properties:{timestamp:new Date(now).toISOString(), temperature:{value}, windSpeed:{value:10}}}
      : {status:{observed:{primary:value, primaryUnit:'ft', floodCategory:'minor', validTime:new Date(now).toISOString()}}};
  }
  await page.route(stations ? '**/observations/latest' : 'https://api.water.noaa.gov/nwps/v1/gauges/*', route => {
    if (++count <= size) {
      held.push(route);
      if (held.length === size) ready();
      return;
    }
    return route.fulfill({json:payload(30)});
  });
  await page.evaluate(stations => {
    window.reviewOldRegional = stations ? loadStationPlot() : loadRivers();
  }, stations);
  await pending;
  await page.evaluate(stations => stations ? loadStationPlot() : loadRivers(), stations);
  await Promise.all(held.map(r => r.fulfill({json:payload(10)})));
  await page.evaluate(() => window.reviewOldRegional);
  if (stations) {
    assert(await page.evaluate(() => stnObs.filter(Boolean).every(o => o.tempF === 86)));
    assert(await page.evaluate(() => Object.values(_stnLast).every(o => o.tempF === 86)), 'late work cannot regress the fallback cache');
  } else {
    const values = await page.locator('#rivers .rval').allTextContents();
    assert.equal(values.length, size);
    assert(values.every(value => /30 ft/.test(value)));
  }
}

async function main() {
  const browser = await playwright[engine].launch({
    headless:engine !== 'firefox', timeout:30000,
    ...(engine === 'chromium' ? {executablePath:process.env.CHROMIUM_PATH || undefined, args:['--no-sandbox']} : {})
  });
  setBrowser(browser);
  try {
    await run('hourly planning leads with readable weather on phone and desktop', async p => {
      for(const width of [320,390,1440]){
        await p.setViewportSize({width,height:900});await p.clock.runFor(400);
        const layout=await p.evaluate(()=>{
          const card=document.getElementById('h24Card'),chart=card.querySelector('.h24-svg');
          return {chartOffset:chart.getBoundingClientRect().top-card.getBoundingClientRect().top,
            chartBottom:chart.getBoundingClientRect().bottom,
            settingsTop:card.querySelector('.nbm-hourly-controls').getBoundingClientRect().top,
            precipTop:card.querySelector('.precip-details').getBoundingClientRect().top,
            overflow:document.documentElement.scrollWidth>innerWidth+1};
        });
        assert(layout.chartOffset<280,JSON.stringify(layout));
        assert(layout.settingsTop>=layout.chartBottom&&layout.precipTop>=layout.chartBottom);
        assert.equal(layout.overflow,false);
        assert.equal(await p.locator('.h24-sum .h24-pill').count(),3);
        assert.match(await p.locator('.hourly-forecast-source').innerText(),/NWS point forecast.*Lake St. Louis/);
        assert.match(await p.locator('.cc-observation-source').innerText(),/Observed.*Spirit of St. Louis Airport.*KSUS/);
        assert.match(await p.locator('#hourlyDetail').innerText(),/feels.*\bPrecip 0%.*Wind.*Gusts/s);
        assert.equal(await p.locator('#precipEvents .precip-note').count(),0,'A verified dry forecast needs one sentence');
      }
    }, {search:'?desk=0'});
    await run('hourly wind and thunder fit all ranges and include unsampled hours', async p => {
      await p.evaluate(()=>{
        const data=smart.hourlyAll.map((h,i)=>({...h,
          windDirection:i===0?'SE':i%2?'NNW':'ESE',
          windSpeed:i===0?'8 mph':i===6?'Calm':i===12?null:'10 to 15 mph',
          shortForecast:[1,2,4,29].includes(i)?'Rain and Thunderstorms':'Partly Cloudy'}));
        const start=Date.parse(data[0].startTime), hour=3600000;
        forecastGrid.gusts=[
          {start,end:start+hour,value:29},
          {start:start+hour,end:start+2*hour,value:36},
          {start:start+29*hour,end:start+30*hour,value:42}
        ];
        renderHourly24(data.filter((_,i)=>i!==3));
      });
      for(const width of [320,390,1440]){
        await p.setViewportSize({width,height:900});await p.clock.runFor(400);
        for(const hours of [24,48,72]){
          await p.locator('#hourlyOptions [data-hours="'+hours+'"]').click();
          const svg=p.locator('#hourly24 .h24-svg');
          assert.match(await svg.getAttribute('aria-label'),/Wind speed and direction.*Lightning symbols mark forecast thunderstorms/);
          assert.equal(await svg.locator('.h24-thunder').count(),hours===24?2:3,'Missing hour splits the thunder span');
          assert(await svg.locator('.h24-bolt').count()>0,'Thunder appears even between sampled weather icons');
          assert.match(await svg.locator('.h24-gust').textContent(),hours===24?/Peak gust 36 mph/:/Peak gust 42 mph · [A-Z][a-z]{2}/);
          const winds=await svg.locator('.h24-wind').allTextContents();
          assert.equal(winds[0],'SE 8 mph');
          assert(winds.some(label=>/10–15 mph/.test(label)),'Sustained ranges are preserved');
          assert(!winds.some(label=>/null|undefined/i.test(label)));
          // A debounced resize can replace this SVG after a locator resolves. Select the
          // current range and measure it in one task so getBBox never sees a detached chart.
          const fits=await p.evaluate(hours=>{
            const el=document.querySelector('#hourly24 [data-hours="'+hours+'"] .h24-svg');
            const width=el.viewBox.baseVal.width, height=el.viewBox.baseVal.height;
            const winds=[...el.querySelectorAll('.h24-wind')].map(e=>e.getBBox());
            const gust=el.querySelector('.h24-gust').getBBox();
            return winds.length>0&&[...winds,gust].every(r=>r.width>0&&r.height>0&&r.x>=1&&r.x+r.width<=width-1&&r.y>=0&&r.y+r.height<=height)
              &&winds.every((r,i)=>i===0||r.x>winds[i-1].x+winds[i-1].width)
              &&document.documentElement.scrollWidth<=innerWidth+1;
          },hours);
          assert(fits,`wind labels fit at ${width}px across ${hours} hours`);
          const slider=p.locator('#hourlyCursor'); await slider.focus(); await slider.press('ArrowRight');
          assert.match(await p.locator('#hourlyDetail').innerText(),/Wind NNW 10 to 15 mph.*Gusts 36 mph.*Thunderstorms/s);
        }
      }
    });
    await run('hourly chart labels each daily high and low without overlap', async p => {
      const shapes={mild:{low:34,high:49,wind:'5 mph'},bitter:{low:-9,high:4,wind:'20 mph'},hot:{low:86,high:101,wind:'5 mph'}};
      for(const [name,shape] of Object.entries(shapes)){
        for(const width of [320,390,1440]){
          await p.setViewportSize({width,height:900});await p.clock.runFor(400);
          for(const hours of [24,48,72]){
            const chart=await p.evaluate(({shape,hours})=>{
              // Low at 6am, high at 2pm, so neither falls on a labeled step of the longer charts.
              const curve=h=>h<=6?shape.low+(6-h)*.6:h<=14?shape.low+(shape.high-shape.low)*(h-6)/8:shape.high-(shape.high-shape.low)*(h-14)/13;
              hourlyHours=hours;
              renderHourly24(smart.hourlyAll.map(h=>({...h,windSpeed:shape.wind,temperature:Math.round(curve(nwsWallTime(h.startTime).hour))})));
              const el=document.querySelector('#hourly24 .h24-svg'),W=el.viewBox.baseVal.width,slot=(W-32)/(hours-1);
              const hrs=forecastWindowHours(renderHourly24._hrs,hours,Date.now());
              return {W,labels:[...el.querySelectorAll('.h24-tl')].map(e=>{const b=e.getBBox(),i=Math.round((+e.getAttribute('x')-16)/slot);
                  return {i,text:e.textContent,forecast:hrs[i].temperature+'°',x:b.x,y:b.y,r:b.x+b.width,b:b.y+b.height};}),
                turns:hrs.map((h,i)=>({i,hour:nwsWallTime(h.startTime).hour})).filter(t=>(t.hour===6||t.hour===14)&&t.i>0&&t.i<hrs.length-1).map(t=>t.i)};
            },{shape,hours});
            const at=name+' '+width+'px '+hours+' hours: '+JSON.stringify(chart.labels.map(l=>l.i+' '+l.text));
            for(const i of chart.turns)assert(chart.labels.some(l=>l.i===i),'hour '+i+' needs a label, '+at);
            for(const l of chart.labels){
              assert.equal(l.text,l.forecast,'a label shows its own hour, '+at);
              assert(l.x>=0&&l.r<=chart.W&&l.y>=0,'labels stay inside the chart, '+at);
            }
            chart.labels.forEach((a,j)=>chart.labels.slice(j+1).forEach(b=>
              assert(a.r<=b.x||b.r<=a.x||a.b<=b.y||b.b<=a.y,'labels do not touch, '+at)));
            assert(chart.labels.length>=Math.max(3,chart.turns.length),'the chart still reads well, '+at);
          }
        }
      }
    });
    await run('hourly chart leaves quiet and unavailable weather unmarked', async p => {
      await p.evaluate(()=>{
        const data=smart.hourlyAll.map(h=>({...h,windDirection:null,windSpeed:null,shortForecast:'Rain Showers'}));
        const start=Date.parse(data[0].startTime);
        forecastGrid.gusts=[{start,end:start+3600000,value:29}];
        renderHourly24(data);
      });
      const svg=p.locator('#hourly24 .h24-svg');
      assert.equal(await svg.locator('.h24-wind,.h24-gust,.h24-thunder').count(),0);
      assert.match(await p.locator('#hourlyDetail').innerText(),/Wind unavailable.*Gusts 29 mph/s);
      assert.doesNotMatch(await svg.getAttribute('aria-label'),/Lightning|Peak gust|Wind speed/);
      await p.evaluate(()=>{
        const data=smart.hourlyAll.map(h=>({...h,windDirection:'N',windSpeed:'0 mph',shortForecast:'Rain Showers'}));
        forecastGrid.gusts=[];
        renderHourly24(data);
      });
      assert((await svg.locator('.h24-wind').allTextContents()).every(label=>label==='Calm'));
      assert(await svg.locator('.h24-wind').count()>0);
      assert.match(await p.locator('#hourlyDetail').innerText(),/Gusts unavailable/);
    });
    await run('source disclosures keep overdue partial saved and failed weather visible', async p => {
      assert.equal(await p.locator('#fresh-current').isVisible(),false);
      assert.equal(await p.locator('#currentCard .feed-sources').count(),0,'Cards carry no per-card source disclosure');
      const sources=p.locator('#sourcesPanel');
      assert.equal(await p.locator('#sourcesList #fresh-current').count(),1,'Healthy clocks live in the footer panel');
      // Reaching the footer loads the story and climate cards. Let them finish moving the page:
      // a shift while the button is down sends the click somewhere else.
      const summary=sources.locator('summary');
      await summary.scrollIntoViewIfNeeded();
      await p.waitForFunction(()=>{
        const y=Math.round(document.querySelector('#sourcesPanel summary').getBoundingClientRect().top+scrollY);
        const s=window.__settled||(window.__settled={y:null,n:0});
        s.n=s.y===y&&!Object.values(feedChecking).some(Boolean)?s.n+1:0;s.y=y;return s.n>=8;
      },null,{polling:50});
      await summary.click();
      await p.waitForFunction(()=>document.querySelector('#sourcesPanel').open,null,{timeout:5000})
        .catch(()=>assert.fail('Sources & freshness opens on a click'));
      assert(await p.locator('#fresh-current').isVisible(),'An open panel shows the station clock');
      assert.match(await p.locator('#fresh-current').innerText(),/checked.*source/);
      await sources.locator('summary').click();
      for(const status of ['unavailable','partial','saved','stale']){
        await p.evaluate(status=>{
          const c=feedChecks.current;
          c.status=status==='saved'?'ready':status==='stale'?'ready':status;
          c.saved=status==='saved';c.successAt=Date.now()-(status==='stale'?FEEDS.current.age+1:0);
          freshnessCheck();
        },status);
        assert.equal(await p.locator('#fresh-current').getAttribute('data-state'),status);
        assert(await p.locator('#fresh-current').isVisible(),status+' cannot be hidden by Sources & freshness');
        assert.equal(await p.locator('#currentCard #fresh-current').count(),1,status+' stays on its own card');
      }
      await p.evaluate(()=>feedUpdate('current','ready',new Date(Date.now()-300000).toISOString()));
      assert.equal(await p.locator('#fresh-current').isVisible(),false);
      assert.equal(await sources.evaluate(e=>e.open),false,'Refresh preserves the chosen disclosure state');
      assert(await p.locator('#fresh-alerts').isVisible(),'Alert freshness stays visible');
      await p.evaluate(()=>document.querySelector('#hourlyOptions [data-hours="24"]').click());
      assert(await p.locator('#nbmHourlyStatus').isVisible(),'Unavailable model data stays visible');
    });
    await run('a folded outlook card reopens when its feed goes overdue', async p => {
      await p.evaluate(()=>{
        const calm={state:'calm',value:'No hazards',sub:'WPC hazards outlook',verified:true};
        setOutlook('hz37',calm);setOutlook('hz814',calm);
        Object.assign(feedChecks.hazards,{status:'ready',saved:false,successAt:Date.now()});freshnessCheck();
      });
      assert.equal(await p.locator('#hazardsCard').evaluate(e=>e.hidden),true,'Verified calm hazards fold');
      assert.equal(await p.locator('#ol-hz37').getAttribute('aria-expanded'),'false');
      await p.evaluate(()=>{feedChecks.hazards.successAt=Date.now()-FEEDS.hazards.age-1;freshnessCheck();});
      assert.equal(await p.locator('#hazardsCard').evaluate(e=>e.hidden),false,'An overdue check must not hide behind a calm cell');
      assert(await p.locator('#fresh-hazards').isVisible(),'The overdue warning is on screen');
      assert.match(await p.locator('#ol-hz37').innerText(),/Check overdue/);
      await p.evaluate(()=>{feedChecks.hazards.successAt=Date.now();freshnessCheck();});
      assert.equal(await p.locator('#hazardsCard').evaluate(e=>e.hidden),true,'A fresh check folds it again');
      for(const status of ['unavailable','partial']){
        await p.evaluate(status=>{feedChecks.hazards.status=status;freshnessCheck();},status);
        assert.equal(await p.locator('#hazardsCard').evaluate(e=>e.hidden),false,'A '+status+' check unfolds a calm card');
        await p.evaluate(()=>{feedChecks.hazards.status='ready';freshnessCheck();});
        assert.equal(await p.locator('#hazardsCard').evaluate(e=>e.hidden),true);
      }
      await p.locator('#ol-hz37').click();
      assert(await p.locator('#hazardsCard').isVisible(),'The cell opens its folded card');
      assert.equal(await p.locator('#ol-hz814').getAttribute('aria-expanded'),'true','Both cells for one card agree');
    });
    for(const trigger of ['approach','navigation','station demand'])await run('deferred radar starts on '+trigger, async p => {
      assert.equal(await p.evaluate(()=>mapsRequested),false);
      assert.equal(await p.evaluate(()=>rvMap),null);
      await p.evaluate(()=>refreshAll());
      assert.equal(await p.evaluate(()=>mapsRequested),false,'Refresh cannot activate an unseen radar');
      assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/leaflet|maplibre|tiles.openfreemap/.test(r.name)).length),0);
      if(trigger==='approach')await p.locator('#radarCard').scrollIntoViewIfNeeded();
      else if(trigger==='navigation')await p.locator('#jumpNav a[href="#radarCard"]').click();
      else await p.evaluate(()=>requestContext('stations'));
      await p.waitForFunction(()=>rvMap&&mapsInFlight===null&&radarFrames.length>1);
      assert.equal(await p.locator('#radar [data-load-maps]').count(),0);
    },{maps:true,deferMaps:true,radarBelowFold:true});
    await run('radar loads for a direct radar link',async p=>{
      await p.waitForFunction(()=>rvMap&&mapsInFlight===null);
    },{maps:true,deferMaps:true,search:'#radarCard'});
    await run('radar falls back to immediate loading without IntersectionObserver',async p=>{
      await p.waitForFunction(()=>rvMap&&mapsInFlight===null);
    },{maps:true,deferMaps:true,noIntersectionObserver:true});
    for (const event of [null, 'Tornado Warning']) {
      await run(event ? 'unchanged warnings repaint after a location change' : 'unchanged all-clear repaints after a location change', async p => {
        const transition=await p.evaluate(() => {
          setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,station:null,precision:'representative'},{save:true});
          return {station:document.getElementById('ccStation').textContent,
            stationHint:document.getElementById('ccStation').getAttribute('title'),
            scope:document.getElementById('alertsScope').textContent};
        });
        assert.deepEqual(transition,{station:'—',stationHint:null,scope:'Wentzville, MO'},'old location labels clear before new requests complete');
        await p.waitForFunction(() => snapSafeSeq===locSeq&&feedChecks.alerts.status==='ready');
        assert.equal(await p.locator('#alerts .loading').count(),0,'a successful unchanged alert result must replace the loading state');
        assert.match(await p.locator('#alerts').innerText(),event ? /Tornado Warning/ : /No active watches, warnings or advisories/);
        assert.equal(await p.locator('#alertsScope').innerText(),'Wentzville, MO');
      }, {alerts:event?[alert(event,config('alert baseline').now)]:[]});
    }
    await run('late forecast success cannot overwrite a newer refresh', p => forecastRace(p, false));
    await run('late forecast failure cannot clear a newer refresh', p => forecastRace(p, true));
    await run('late river refresh cannot overwrite newer gauge levels', p => regionalRace(p, false));
    await run('late station refresh cannot overwrite newer readings or fallback cache', p => regionalRace(p, true));

    await run('Escape dismisses an in-flight location search', p => pendingSearch(p, input => input.press('Escape')));
    await run('clearing search rejects its pending results', p => pendingSearch(p, input => input.fill('')));
    await run('editing search invalidates results before the next debounce', p => pendingSearch(p, input => input.fill('Quincy')));
    await run('Enter cannot select results left over from another query', async p => {
      await openLocationPanel(p);
      await p.evaluate(() => renderSuggestions([{name:'Wentzville', latitude:38.81, longitude:-90.86,
        country_code:'US', admin1:'Missouri', admin2:'St. Charles', feature_code:'PPL'}], {keys:['wentzville']}));
      const before = await p.evaluate(() => geoSeq);
      await p.locator('#locSearch').fill('Quincy');
      await p.locator('#locSearch').press('Enter');
      assert.equal(await p.evaluate(() => geoSeq), before, 'old options cannot start a location selection');
      assert.equal(await p.evaluate(() => current.name), 'Lake St. Louis, MO');
    });

    for (const partial of [false, true]) {
      await run(partial ? 'partly missing daily rain chance stays incomplete' : 'missing daily rain chance stays unknown', async p => {
        await p.evaluate(partial => {
          const f = structuredClone(nwsLocalForecast.daily);
          f.properties.periods.forEach(period => period.probabilityOfPrecipitation = {value:null});
          if (partial) f.properties.periods[0].probabilityOfPrecipitation.value = 20;
          renderDailyForecast(f, null);
        }, partial);
        const value = await p.locator('#daily .day-item').first().locator('.dd-item').filter({hasText:'Precip Chance'}).innerText();
        assert.match(value, partial ? /known.*20%.*incomplete/i : /unavailable/i);
      });
    }

    await run('elapsed forecast periods are removed from a partly current package', async p => {
      const count = await p.evaluate(() => {
        const f = structuredClone(nwsLocalForecast.daily), expired = structuredClone(f.properties.periods[0]);
        expired.startTime = new Date(Date.now()-3*3600000).toISOString();
        expired.endTime = new Date(Date.now()-3600000).toISOString();
        f.properties.periods.unshift(expired);
        return validatedForecast(f, Date.now()).properties.periods.filter(p => Date.parse(p.endTime) <= Date.now()).length;
      });
      assert.equal(count, 0);
    });

    await run('UV outage removes old daily UV values immediately', async p => {
      assert(await p.locator('#daily .dd-item').filter({hasText:'UV Index'}).count() > 0);
      await p.route('https://api.open-meteo.com/**', r => r.fulfill({status:503, json:{}}));
      await p.evaluate(() => loadUv());
      assert.equal(await p.locator('#daily .dd-item').filter({hasText:'UV Index'}).count(), 0);
    });
    await run('forecast snapshots omit separately fetched UV values', async p => {
      assert(await p.locator('#daily .dd-item').filter({hasText:'UV Index'}).count() > 0);
      const markup = await p.evaluate(() => {saveSnapshot(); return JSON.parse(localStorage.getItem(SNAP_KEY)).parts.daily;});
      assert.doesNotMatch(markup, />UV Index</);
    });
    await run('legacy zero rain chances cannot return from saved forecasts during an outage', async p => {
      const legacy=await p.evaluate(() => {
        stopSchedule();saveSnapshot();
        const snap=JSON.parse(localStorage.getItem(SNAP_KEY));
        snap.parts.daily='<div id="legacyMissingRain">Missing rain chance: 0%</div>';
        return {key:SNAP_KEY,snapshot:JSON.stringify(snap)};
      });
      await p.addInitScript(({key,snapshot})=>{localStorage.removeItem(key);localStorage.setItem('lsxSnap_v23',snapshot);},legacy);
      const held=[];
      await p.route('https://api.weather.gov/**',r=>{held.push(r);});
      await p.reload({waitUntil:'domcontentloaded'});
      assert.equal(await p.evaluate(()=>snapRestored),false);
      assert.equal(await p.locator('#legacyMissingRain').count(),0);
      assert.equal(await p.evaluate(()=>localStorage.getItem('lsxSnap_v23')),null);
      await Promise.all(held.map(r=>r.fulfill({status:503,json:{}})));
    });
    await run('older forecast snapshots discard UV without source provenance', async p => {
      await p.evaluate(() => {
        saveSnapshot();
        const snap = JSON.parse(localStorage.getItem(SNAP_KEY));
        snap.parts.daily = snap.parts.daily.replace('<div class="dd-grid">', '<div class="dd-grid"><div class="dd-item"><div class="k">UV Index</div><div class="v">99</div></div>');
        localStorage.setItem(SNAP_KEY, JSON.stringify(snap));
        restoreSnapshot();
      });
      assert.equal(await p.locator('#daily .dd-item').filter({hasText:'UV Index'}).count(), 0);
    });
    await run('older CPC snapshots repair accessible names without renewing source age', async p => {
      const age = await p.evaluate(() => {
        saveSnapshot();
        const snap=JSON.parse(localStorage.getItem(SNAP_KEY)),old=document.createElement('div');
        old.innerHTML=snap.parts.cpc;
        old.querySelectorAll('a').forEach(a=>{a.removeAttribute('aria-labelledby');a.setAttribute('aria-label','CPC outlook (opens in a new tab)');});
        snap.parts.cpc=old.innerHTML;localStorage.setItem(SNAP_KEY,JSON.stringify(snap));restoreSnapshot();
        return snap.feeds.cpc.successAt;
      });
      assert(await p.locator('#cpc a').evaluateAll(links=>links.length===4&&links.every(a=>
        a.getAttribute('aria-label').includes(a.textContent.replace(/↗/g,' ').replace(/\s+/g,' ').trim()))));
      assert.equal(await p.evaluate(()=>feedChecks.cpc.successAt),age);
      assert.equal(await p.evaluate(()=>feedChecks.cpc.saved),true);
    }, {cpcAbove:true});
    await run('malformed UV values cannot become ready or print NaN', async p => {
      const now = await p.evaluate(() => Date.now());
      await p.route('https://api.open-meteo.com/**', r => r.fulfill({json:{
        hourly:{time:[now/1000], uv_index:['broken']}, daily:{time:['2026-09-30'], uv_index_max:['broken']}
      }}));
      await p.evaluate(() => loadUv());
      assert.equal(await p.evaluate(() => feedChecks.uv.status), 'unavailable');
      assert.doesNotMatch(await p.locator('#currentCard, #daily').allTextContents().then(t => t.join(' ')), /NaN/);
    });

    await run('every air-quality value says it is modeled and links measured values', async p => {
      assert.match(await p.locator('#aqiMini').innerText(), /modeled/i);
      assert.match(await p.locator('#aqiMini').innerText(), /75/);
      assert.equal(await p.locator('#aqiMini a[href*="airnow"]').count(), 1, 'The tile links AirNow for measured values');
      assert.match(await p.locator('#sourcesList').textContent(), /modeled air quality/i);
    });
    await run('unhealthy modeled air quality is labelled on the card and in Your day', async p => {
      await p.waitForFunction(() => document.getElementById('aqiCard').classList.contains('show'));
      assert.match(await p.locator('#aqiCard').innerText(), /modeled/i);
      assert.equal(await p.locator('#aqiCard a[href*="airnow"]').count() >= 1, true);
      // Your day prints its lead beside the temperature (#ccTake) and its rows in #glance.
      await p.waitForFunction(() => /Modeled AQI 155/.test(document.getElementById('ccTake').innerText + ' ' + document.getElementById('glance').innerText));
    }, {aqi:155});

    await run('observation failure preserves independently checked air quality and UV', async p => {
      await p.route('**/observations/latest', r => r.fulfill({status:503, json:{}}));
      await p.evaluate(() => loadCurrent());
      assert.match(await p.locator('#current').innerText(), /observation unavailable/i);
      assert.equal(await p.locator('#aqiMini').count(), 1);
      assert.match(await p.locator('#aqiMini').innerText(), /75/);
      assert.match(await p.locator('#ccUv').innerText(), /UV/);
      assert.equal(await p.evaluate(() => heroNow.temp), null);
    });

    for (const timestamp of [null, 'not-a-date', '2026-10-01T18:00:00Z']) {
      await run('station plot rejects invalid observation time '+timestamp, async p => {
        await p.route('**/observations/latest', r => r.fulfill({json:{properties:{
          timestamp, temperature:{value:20}, windSpeed:{value:10}
        }}}));
        await p.evaluate(() => {_stnLast = {}; return loadStationPlot();});
        assert.equal(await p.evaluate(() => stnObs.filter(Boolean).length), 0);
        assert.equal(await p.evaluate(() => feedChecks.stations.status), 'unavailable');
      });
    }

    await run('transient climate station lookup is retried', async p => {
      let calls = 0;
      await p.route('https://data.rcc-acis.org/StnMeta', r => {
        calls++;
        return r.fulfill(calls === 1 ? {status:503, json:{}} : {json:{meta:[{
          name:'Quincy', sids:['KUIN 3'], ll:[-91.2,39.9], valid_daterange:Array(3).fill(['1950-01-01','2026-09-30'])
        }]}});
      });
      const stations = await p.evaluate(async () => {
        _climStationCache = {};
        const first = await climStation(39.9,-91.2), second = await climStation(39.9,-91.2);
        return [first.sid,second.sid];
      });
      assert.deepEqual(stations, ['KSTL','KUIN']);
      assert.equal(calls, 2);
    });
    await run('climate town selection never reuses canceled metadata, even for the same coordinates',async p=>{
      await p.evaluate(async()=>{
        stopSchedule();_climStationCache={};_deepCache={};_airportMeta=null;
        const old={name:'Old airport',sids:['OLD 3'],ll:[-90.79,38.8],valid_daterange:[['1950-01-01',weatherParts().key]]};
        const next={...old,name:'Spirit',sids:['SUS 3']};
        let release;
        acisPost=(call,q)=>{
          if(call==='StnMeta'){
            if(!release)return new Promise(resolve=>{release=()=>resolve({meta:[old]});});
            return Promise.resolve({meta:[next]});
          }
          if(q.elems[0].normal==='1')return Promise.resolve({meta:next,data:[[q.sdate,42,24,[2,0],[3,0],[1,0],[1,0],[0,0]]]});
          return Promise.resolve({data:[]});
        };
        const pending=loadClimate();
        setLocation({...current},{url:false});
        release();await pending;
      });
      await p.waitForFunction(()=>feedChecks.climate.status!=='loading');
      assert.deepEqual(await p.evaluate(async()=>[climate.station,cnStation.textContent,climate.normHi,
        (await deepStation(current.lat,current.lon)).sid,feedChecks.climate.status]),['SUS','Spirit',42,'SUS','ready']);
    });
    await run('climate departures fail separately from daily context and recover on refresh',async p=>{
      await p.evaluate(async()=>{
        stopSchedule();locSeq++;localStorage.removeItem(CTX_KEY);
        const station={sid:'SUS',name:'Spirit',sids:['SUS 3'],ll:[-90.66,38.66],valid_daterange:[['1987-01-01',weatherParts().key]]};
        climStation=()=>Promise.resolve(station);deepStation=()=>Promise.resolve(null);deepStationFailed=()=>false;
        climate.station=null;climate.normals={};climate.normHi=null;climate.normLo=null;
        climate.fcHiDate=climate.fcLoDate=weatherParts().key;climate.fcHi=50;climate.fcLo=30;
        acisPost=(call,q)=>{
          if(q.elems[0].normal==='91'){
            const rows=[];
            for(let d=Date.parse(q.sdate);d<=Date.parse(q.edate);d+=86400000)rows.push([new Date(d).toISOString().slice(0,10),42,24]);
            return Promise.resolve({meta:station,data:rows});
          }
          if(q.elems[0].normal!=='1')return Promise.resolve({data:[]});
          if(!window.replyMode)return Promise.reject(new DOMException('timeout','TimeoutError'));
          return Promise.resolve({meta:replyMode==='wrong'?{sids:['STL 3']}:station,
            data:[[q.sdate,55,33,[2,0],[3,0],[1,0],[1,0],[0,0]]]});
        };
        await loadClimate();await loadClimateContext();
      });
      assert.match(await p.locator('#cnToday').textContent(),/normal 42°.*normal 24°/);
      assert.equal(await p.locator('#cnStation').textContent(),'Spirit');
      assert.match(await p.locator('#cnGrid').textContent(),/departures unavailable/);
      await p.evaluate(()=>{window.replyMode='wrong';return loadClimate();});
      assert.equal(await p.evaluate(()=>feedChecks.climate.status),'unavailable');
      await p.evaluate(()=>{window.replyMode='ok';return loadClimate();});
      assert.match(await p.locator('#cnGrid').textContent(),/\+2\.0°/);
      assert.equal(await p.evaluate(()=>feedChecks.climate.status),'ready');
      await p.evaluate(()=>{window.replyMode=null;return loadClimate();});
      assert.match(await p.locator('#cnToday').textContent(),/normal 42°/);
      assert.equal(await p.locator('#cnSrc').textContent(),'');
      assert.doesNotMatch(await p.locator('#cnGrid').textContent(),/\+2\.0°/);
    });
    await run('climate backup after a local error supplies only departures, with a source',async p=>{
      await p.evaluate(async()=>{
        stopSchedule();locSeq++;resetLocationState();clearLocationUI();
        climStation=()=>Promise.resolve({sid:'SUS',name:'Spirit'});
        deepStation=()=>Promise.resolve({sid:'STL',name:'Lambert'});
        acisPost=async(call,q)=>q.sid==='SUS'?{error:'No local data'}:{
          meta:{sids:['STL 3']},data:[[q.sdate,88,65,[2,0],[3,0],[1,0],[1,0],[0,0]]]};
        await loadClimate();
      });
      assert.equal(await p.locator('#cnStation').textContent(),'Spirit');
      assert.match(await p.locator('#cnSrc').textContent(),/figures from Lambert.*Spirit could not be checked/);
      assert.match(await p.locator('#cnGrid').textContent(),/\+2\.0°/);
      assert.doesNotMatch(await p.locator('#cnToday').textContent(),/88°|65°|loading/i);
      assert.equal(await p.evaluate(()=>feedChecks.climate.status),'partial');
      await p.evaluate(async()=>{
        climStation=async()=>{throw new DOMException('canceled','AbortError');};
        resetLocationState();clearLocationUI();await loadClimate();
      });
      assert.equal(await p.locator('#cnStation').textContent(),'Unavailable');
      assert.match(await p.locator('#cnGrid').textContent(),/departures unavailable/);
      assert.equal(await p.locator('#cnSrc').textContent(),'');
    });
    for(const pending of [false,true])await run('climate recovery synchronizes station labels, departures and normals'+(pending?' with an older request pending':''),async p=>{
      await p.evaluate(pending=>{
        stopSchedule();locSeq++;_climStationCache={};_deepCache={};localStorage.removeItem(CTX_KEY);
        climate.station=null;ctx.ready=false;
        let lookups=0;
        const station={name:'Quincy',sids:['KUIN 3'],ll:[-91.2,39.9],valid_daterange:Array(3).fill(['1950-01-01','2026-09-30'])};
        deepStation=()=>Promise.resolve(null);
        acisPost=(endpoint,q)=>{
          if(endpoint==='StnMeta')return ++lookups===1?Promise.reject(new Error('temporary outage')):Promise.resolve({meta:[station]});
          if(q.elems[0].normal==='1'){
            const reply={meta:{sids:[q.sid+' 3']},data:[[q.sdate,q.sid==='KSTL'?75:55,35,[q.sid==='KSTL'?9:2,0],[2,0],[1,0],[1,0],[0,0]]]};
            if(pending&&q.sid==='KSTL')return new Promise(resolve=>{window.reviewReleaseClimate=()=>resolve(reply);});
            return Promise.resolve(reply);
          }
          if(q.elems[0].normal==='91'){
            const start=Date.parse(q.sdate+'T12:00:00Z'),end=Date.parse(q.edate+'T12:00:00Z');
            return Promise.resolve({meta:station,data:Array.from({length:(end-start)/86400000+1},(_,i)=>[new Date(start+i*86400000).toISOString().slice(0,10),55,35])});
          }
          return Promise.resolve({data:[]});
        };
        window.reviewOldClimate=loadClimate();
      },pending);
      if(pending)await p.waitForFunction(()=>typeof reviewReleaseClimate==='function');
      else await p.evaluate(()=>reviewOldClimate);
      assert.equal(await p.locator('#cnStation').innerText(),'St. Louis Lambert');
      await p.evaluate(()=>loadClimateContext());
      if(pending)await p.evaluate(async()=>{reviewReleaseClimate();await reviewOldClimate;});
      const state=await p.evaluate(()=>({station:climate.station,normal:climate.normHi,contextStation:ctx.normalSource.sid,status:feedChecks.climate.status}));
      assert.deepEqual(state,{station:'KUIN',normal:55,contextStation:'KUIN',status:'ready'});
      assert.equal(await p.locator('#cnStation').innerText(),'Quincy');
      assert.match(await p.locator('#cnGrid').innerText(),/\+2\.0°/);
      assert.doesNotMatch(await p.locator('#cnGrid').innerText(),/\+9\.0°/);
    });
    // Figures recorded from ACIS on Dec 23 2026: Spirit was missing 9 days of rain and 15 of snow.
    for(const [name,failures] of [['',0],[' after one failed backup lookup',1],[' and withholds gappy totals when the backup stays down',9]])
    await run('an incomplete climate record borrows Lambert'+name,async p=>{
      const state=await p.evaluate(async failures=>{
        stopSchedule();locSeq++;_climStationCache={};_deepCache={};climate.station=null;ctx.ready=false;
        const dates=Array(3).fill(['1930-01-01',weatherParts().key]);
        const spirit={name:'ST LOUIS SPIRIT OF ST LOUIS AP',sids:['SUS 3'],ll:[-90.66,38.66],valid_daterange:Array(3).fill(['1987-10-01',weatherParts().key])};
        const lambert={name:'ST LOUIS LAMBERT INTL AIRPORT',sids:['STL 3'],ll:[-90.37,38.75],valid_daterange:dates};
        climStation=()=>Promise.resolve({sid:'SUS',name:spirit.name});
        let lookups=0;const wide=[];
        acisPost=(endpoint,q)=>{
          if(endpoint==='StnMeta'){if(q.bbox)wide.push(q);return ++lookups<=failures?Promise.reject(new Error('timed out')):Promise.resolve({meta:[spirit,lambert]});}
          const rows=q.sid==='SUS'?[43,25,['5.46',1],['2.69',1],['-0.40',1],['-4.10',9],['M',15]]:[42,27,['6.59',1],['3.16',1],['-0.47',1],['4.09',1],['6.0',2]];
          return Promise.resolve({meta:q.sid==='SUS'?spirit:lambert,data:[[q.sdate,...rows],[q.edate,...rows]]});
        };
        climate.fcHi=57;climate.fcLo=21;climate.fcHiDate=weatherParts().key;
        const next=calendarDate(climate.fcHiDate);next.setUTCDate(next.getUTCDate()+1);climate.fcLoDate=next.toISOString().slice(0,10);
        await loadClimate();
        return {grid:document.getElementById('cnGrid').innerText,note:document.getElementById('cnSrc').innerText,today:document.getElementById('cnToday').innerText,wide:wide.length,status:feedChecks.climate.status};
      },failures);
      assert.equal(state.wide,0,'the slow bounding-box search is not needed');
      assert.match(state.today,/normal 43°[\s\S]*normal 25°/,'tonight\'s low is compared with tomorrow\'s normal');
      assert.doesNotMatch(state.grid,/4\.10/,'a total with nine missing days is never shown');
      if(failures<2){
        assert.match(state.grid,/\+6\.6°[\s\S]*\+3\.2°[\s\S]*-0\.47[\s\S]*\+4\.09/);assert.match(state.note,/figures from St Louis Lambert/);assert.equal(state.status,'ready');
      }else{assert.match(state.note,/backup station could not be checked/);assert.equal(state.status,'partial');}
    });
    await run('saved-data banner stays quiet during a refresh and speaks up after a real failure',async p=>{
      const read=()=>p.evaluate(()=>{const b=document.getElementById('snapBar');return [b.classList.contains('show'),b.classList.contains('offline'),b.innerText.trim()];});
      await p.evaluate(()=>{
        stopSchedule();savedParts={daily:'daily'};feedChecks.aqi.status='unavailable';
        window.reviewFlight=refreshInFlight;refreshInFlight=Promise.resolve();lastAttempt=Date.now();showSnapBar(Date.now()-60000);resolveSnapBar();
      });
      let [show,amber,text]=await read();assert(show&&!amber);assert.match(text,/updating…/);
      await p.evaluate(()=>{refreshInFlight=null;resolveSnapBar();});
      [show,amber,text]=await read();assert(show&&amber);assert.match(text,/unverified/);
      await p.evaluate(()=>{deferredFeeds.daily=false;resolveSnapBar();});
      [show]=await read();assert(!show,'a section that loads on demand is not an outage');
    });
    await run('Sources names every counted feed, problems first, with alerts and radar',async p=>{
      const rows=await p.evaluate(()=>{
        stopSchedule();feedUpdate('hazards','unavailable');feedUpdate('cpc','ready');document.getElementById('sourcesPanel').open=true;
        const listed=k=>document.querySelectorAll('#sourcesList #fresh-'+k+',#sourcesList #source-'+k).length;
        const y=k=>document.querySelector('#sourcesList #fresh-'+k+',#sourcesList #source-'+k).getBoundingClientRect().top;
        return {counts:Object.keys(FEEDS).filter(k=>FEEDS[k].tracked!==false).map(k=>[k,listed(k)]).filter(x=>x[1]!==1),
          hazards:document.getElementById('source-hazards').textContent,first:y('hazards')<y('cpc'),alerts:document.getElementById('source-alerts').textContent,radar:document.getElementById('source-radar').textContent};
      });
      assert.deepEqual(rows.counts,[],'each feed is listed exactly once');
      assert.match(rows.hazards,/Hazards outlook: Unavailable/);assert(rows.first);assert.match(rows.alerts,/^Alerts:/);assert.match(rows.radar,/^Radar:/);
    });
    await run('malformed basemap style permits a successful retry', async p => {
      let calls = 0;
      await p.route('https://tiles.openfreemap.org/styles/**', r => r.fulfill({json:++calls === 1 ? {} : {
        version:8, sources:{}, layers:[{id:'background',type:'background',paint:{'background-color':'#18202d'}}]
      }}));
      const results = await p.evaluate(async () => {
        mapStylePromises = {};
        const rejected = await loadMapStyle('dark').then(() => false, () => true);
        const recovered = await loadMapStyle('dark');
        return [rejected, recovered.version];
      });
      assert.deepEqual(results, [true,8]);
      assert.equal(calls, 2);
    });
    await run('failed QPF metadata does not permanently disable rainfall totals', async p => {
      let calls = 0;
      await p.route('**/wpc_qpf/MapServer**', r => {
        if (new URL(r.request().url()).pathname.endsWith('/query')) return r.fulfill({json:{features:[{attributes:{qpf:1.2}}]}});
        return r.fulfill({json:++calls === 1 ? {error:{code:500}} : {layers:[{id:0,name:'7-day QPF'}]}});
      });
      await p.evaluate(async () => {qpfLayerId = undefined; await loadQpf(); await loadQpf();});
      assert.equal(calls, 2);
      assert.match(await p.locator('#qpf7').innerText(), /1\.2/);
    });
    await run('geolocation name follows pending and completed visible labels', async p => {
      await p.evaluate(()=>{
        Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:function(ok,fail){window.reviewGeoFail=fail;}}});
        useMyLocation(false);
      });
      assert.match(await p.locator('#geoBtn').getAttribute('aria-label'),/Locating/);
      await p.evaluate(()=>reviewGeoFail());
      assert.match(await p.locator('#geoBtn').getAttribute('aria-label'),/My location/);
    });
    await run('mobile fullscreen has an accessible open and close name', async p => {
      await p.setViewportSize({width:320,height:900});
      const control=p.locator('#rsFull');
      assert.match(await control.getAttribute('aria-label'), /open.*fullscreen/i);
      await p.evaluate(() => setRadarFull(true));
      await p.clock.runFor(250);
      assert.match(await control.getAttribute('aria-label'), /close.*fullscreen/i);
      await p.evaluate(() => setRadarFull(false));
      assert.match(await control.getAttribute('aria-label'), /open.*fullscreen/i);
    });
    await run('AQI and UV category text clears contrast requirements in both themes', async p => {
      const contrasts=await p.evaluate(() => {
        function luminance(color){
          const parts=color.startsWith('#')?color.slice(1).match(/../g).map(v=>parseInt(v,16)):color.match(/[\d.]+/g).slice(0,3).map(Number);
          return parts.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
        }
        const result=[];
        for(const theme of ['light','dark']){
          applyTheme(theme);
          const background=luminance(getComputedStyle(document.documentElement).getPropertyValue('--panel-2').trim());
          for(const [kind,values] of [['aqi',[0,75,125,175,250,350]],['uv',[1,4,7,10,12]]])for(const value of values){
            let element;
            if(kind==='aqi'){aqiState.val=value;renderAqiMini();element=document.querySelector('#aqiMini .v');}
            else{uv.now=value;renderUvNow();element=document.querySelector('#ccUv .v');}
            const foreground=luminance(getComputedStyle(element).color);
            result.push({theme,kind,value,ratio:(Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05)});
          }
        }
        return result;
      });
      for(const c of contrasts)assert(c.ratio>=4.5,JSON.stringify(c));
    }, {search:'?desk=0'});
  } finally {
    await browser.close();
  }
  console.log(passed+' passed; '+failed+' failed');
  if (failed) process.exitCode = 1;
}

main().catch(error => {console.error(error); process.exitCode = 1;});
