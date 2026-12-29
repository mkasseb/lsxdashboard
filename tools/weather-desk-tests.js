#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {open,config,setBrowser,alert,openLocationPanel}=require('./weather-stress-tests');
const now=Date.parse(require('./fixtures/weather/lsx-recorded.json').recordedAt);

async function checkDefault(start){
  const saved={name:'St. Charles, MO',lat:38.78,lon:-90.48,precision:'representative'};
  const link='?lat=38.65000&lon=-90.55000&place=Chesterfield%2C+MO&kind=city';
  const page=async(extra,test)=>{
    const s=await start(config('default page',{search:'',now,...extra}),390);
    try{await test(s.page);assert.deepEqual(s.errors,[]);}finally{await s.context.close();}
  };
  const isArea=p=>p.evaluate(()=>document.documentElement.classList.contains('area-mode'));
  await Promise.all([
    page({},async p=>{
      assert(await p.isVisible('#areaBrief'));
      assert.equal(await p.evaluate(()=>getComputedStyle(document.body).opacity),'1');
    }),
    page({search:'?desk=0'},async p=>{
      assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('desk')),false);
      assert.equal(await p.evaluate(()=>getComputedStyle(document.body).opacity),'1');
      assert(await p.isVisible('#currentCard'));
    }),
    // One missing file must not take warnings down with it.
    page({missingAsset:'/assets/area-outlook.js',alerts:[alert('Tornado Warning',now)]},async p=>{
      assert.match(await p.innerText('#areaAlerts'),/Tornado Warning/);
      assert.match(await p.innerText('#areaNext'),/outlook unavailable/);
      assert(await p.isHidden('#areaAhead'));
    }),
    // A link to another town opens it, even for someone who last used the area view.
    page({search:link,storage:{lsxDeskScope:'area',lsxLoc:saved}},async p=>{
      assert.equal(await isArea(p),false);
      assert.match(await p.innerText('#stickyLocation'),/Chesterfield/);
      assert.equal(await p.evaluate(()=>localStorage.getItem('lsxDeskScope')),'area');
    }),
    // The address of this browser's own town is not a link to open.
    page({search:link,storage:{lsxDeskScope:'area',lsxLoc:{...saved,name:'Chesterfield, MO',lat:38.65,lon:-90.55}}},
      async p=>assert.equal(await isArea(p),true)),
  ]);
  console.log('PASS default layout, classic link, missing outlook file and shared towns');
}

async function checkRegionStations(start){
  const points={KSTL:'38.75,-90.37',KSUS:'38.66,-90.65',KSET:'38.93,-90.43',KCPS:'38.57,-90.16',KALN:'38.89,-90.05',KBLV:'38.54,-89.84',
    KUIN:'39.94,-91.19',KPPQ:'39.63,-90.78',KCOU:'38.82,-92.22',KJEF:'38.59,-92.16',KFAM:'37.76,-90.43',KSAR:'38.14,-89.70',KSLO:'38.64,-88.96',K3LF:'39.16,-89.67'};
  const deskSites=Object.entries(points).map(([station,point],i)=>({station,point,grid:(25+i)+',25',temp:50+i,
    condition:'Clear',next:75,outlook:'Mostly Clear',pop:5,staleObservation:station==='KFAM'}));
  await Promise.all([390,1366].map(async width=>{
    const s=await start(config('stations across the region',{search:'',recorded:false,now,deskSites,maps:true}),width),p=s.page;
    try{
      await p.waitForFunction(()=>document.documentElement.dataset.areaRadar==='quiet');
      const names=()=>p.locator('#radar .stn-divicon').evaluateAll(a=>a.map(e=>e.title));
      await p.waitForFunction(()=>document.querySelector('#radar [title="Quincy"]'));
      const shown=await names();
      for(const name of ['Quincy','Columbia','Salem, IL','St. Louis',...(width>900?['Litchfield','Sparta','Pittsfield']:[])]) assert(shown.includes(name),width+' shows '+name+': '+shown);
      assert.equal(await p.locator('#radar .stn-divicon:is(.label-above,.label-below)').evaluateAll(a=>a.filter(e=>
        e.title!=='St. Louis').length),0,'only St. Louis may shift');
      if(width>900) assert(await p.evaluate(()=>{
        document.querySelector('#areaReadings').open=true;
        const bottom=q=>document.querySelector(q).getBoundingClientRect().bottom;
        return bottom('#radarCard')-bottom('#areaPlotStatus')<330;
      }),'an open station table leaves no large gap under the radar');
      assert(!shown.includes('Farmington'),'an old reading stays off the map');
      assert.equal(await p.locator('#areaSites tr').count(),6,'the metro table is unchanged');
      assert(await p.locator('#radar .stn-divicon .stn2-v').evaluateAll(a=>{
        const r=a.map(e=>e.getBoundingClientRect());
        return r.every((x,i)=>r.every((y,j)=>i===j||x.right<=y.left||y.right<=x.left||x.bottom<=y.top||y.bottom<=x.top));
      }),width+' labels do not overlap');
      await p.click('#metroFit');
      assert(!(await names()).includes('Quincy'));
      assert.deepEqual(s.errors,[]);
    }finally{await s.context.close();}
  }));
  console.log('PASS whole-area map covers the region');
}

async function checkPlanning(start){
  const c=config('local planning',{search:'',recorded:false,now,temp:64,condition:'Sunny',pop:5,maps:true});
  const s=await start(c,390),p=s.page;
  try{
    await p.waitForSelector('#areaSwitch');
    await p.evaluate(()=>setLocation({name:'Chesterfield, MO',station:'KSUS',lat:38.65,lon:-90.55,precision:'representative'},{save:true}));
    await p.waitForFunction(()=>/^Dry /.test(document.querySelector('#dayAheadText').textContent));
    assert(await p.isVisible('#currentCard'));
    assert(await p.isVisible('#glance [data-rain]'));
    assert.match(await p.innerText('#dayAheadText'),/Tomorrow’s high/);
    assert.equal(await p.evaluate(()=>document.documentElement.dataset.townRadar),'quiet');
    assert(await p.isHidden('#deskChanges'));
    const later=now+10*60000;
    s.change({...c,now:later,temp:72,delayedRain:true});
    await p.clock.setSystemTime(new Date(later));
    await p.evaluate(()=>Promise.all([loadForecast(),loadAlerts()]));
    assert.match(await p.textContent('#dayAheadText'),/Rain.*Chance peaks at 80%/);
    assert(await p.isVisible('#deskChanges'));
    assert.match(await p.innerText('#deskChanges'),/5% → 80%[\s\S]*64° → 72°/);
    await p.evaluate(()=>setLocation({name:'St. Charles, MO',lat:38.78,lon:-90.48,precision:'representative'},{save:true}));
    await p.waitForFunction(()=>document.querySelector('#dayAheadText').textContent);
    assert(await p.isHidden('#deskChanges'));
    assert.deepEqual(s.errors,[]);
    console.log('PASS personalized town, briefing, rain timing and same-grid changes');
  }finally{await s.context.close();}
}

async function checkRadarAndTime(start){
  const sites=[['KSTL','38.75,-90.37'],['KSUS','38.66,-90.65'],['KSET','38.93,-90.43'],
    ['KCPS','38.57,-90.16'],['KALN','38.89,-90.05'],['KBLV','38.54,-89.84']]
    .map(([station,point],i)=>({station,point,grid:(25+i)+',25',temp:61+i,
      condition:['KSET','KALN','KBLV'].includes(station)?'':'Clear',next:75,outlook:'Mostly Clear',pop:5}));
  const c=config('metro radar and clocks',{search:'',recorded:false,now,deskSites:sites,maps:true,touch:true});
  const s=await start(c,390),p=s.page;
  try{
    await p.waitForFunction(()=>rvMap&&document.documentElement.dataset.areaRadar==='quiet');
    await p.waitForSelector('#echoNote');
    const pressed=id=>p.getAttribute('#'+id,'aria-pressed');
    assert.equal(await pressed('areaFit'),'true');
    assert.equal(await pressed('metroFit'),'false');
    assert(await p.evaluate(()=>LsxBoundary.ring.every(([x,y])=>rvMap.getBounds().contains([y,x]))));
    await p.waitForSelector('#radar .desk-compact .stn2-v');
    assert.match(await p.innerText('#radar'),/61°[\s\S]*66°/,'temperature extremes remain visible at whole-area zoom');
    assert(await p.evaluate(()=>document.getElementById('echoNote').getBoundingClientRect().top>=
      document.getElementById('radar').getBoundingClientRect().bottom),'the clutter note stays off the map');
    const compact=await p.locator('#radar').evaluate(el=>el.clientHeight);
    await p.click('#metroFit');
    assert.equal(await pressed('metroFit'),'true');
    assert.equal(await pressed('areaFit'),'false');
    await p.evaluate(()=>rvMap.panBy([36,0],{animate:false}));
    assert.equal(await pressed('metroFit'),'false');
    const refresh=async deskSites=>{
      s.change({...c,deskSites});
      await p.evaluate(()=>AreaDesk.refresh(true));
      await p.waitForFunction(()=>!document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
    };
    const mode=()=>p.evaluate(()=>document.documentElement.dataset.areaRadar);
    await refresh(sites);
    assert.equal(await pressed('areaFit'),'false','routine refresh preserves a manual pan');
    const offline=sites.map(x=>({...x,condition:'Clear',staleObservation:x.station==='KCPS'}));
    await refresh(offline);
    assert.match(await p.innerText('#areaDataNote'),/5 of 6 stations reporting/);
    assert.equal(await mode(),'quiet');
    assert.match(await p.innerText('#echoNote'),/ground clutter/);
    assert(await p.isVisible('#echoNote'));
    assert.equal(await p.locator('#radar [title="Cahokia"]').count(),0);
    await refresh(offline.map(x=>x.station==='KCPS'?{...x,staleForecast:true}:x));
    assert.equal(await mode(),'normal','a missing reading needs a current forecast');
    assert(await p.isHidden('#echoNote'));
    await refresh(offline);
    assert.equal(await pressed('areaFit'),'false','a quiet change preserves a manual pan');
    await p.click('#areaFit');
    await refresh(sites.map(x=>x.station==='KSTL'?{...x,condition:'  '}:x));
    assert.equal(await mode(),'normal','two reports are insufficient');
    assert(await p.isHidden('#echoNote'));
    assert.equal(await p.locator('#radar .desk-compact').count(),0);
    for(const [pop,expected] of [[null,'normal'],[20,'normal'],[70,'wet']]){
      await refresh(sites.map(x=>x.station==='KSET'?{...x,pop}:x));
      assert.equal(await mode(),expected);
      assert(await p.isHidden('#echoNote'));
      assert.equal(await p.locator('#radar .desk-compact').count(),0);
    }
    await refresh(sites.map(x=>x.station==='KSET'?{...x,staleForecast:true}:x));
    assert.equal(await mode(),'normal','a blank report cannot rely on an old forecast');
    await refresh(sites.map(x=>x.station==='KSUS'?{...x,condition:'Rain'}:x));
    assert.equal(await mode(),'wet','a wet observation overrides a dry forecast');
    await refresh(sites);
    assert.equal(await mode(),'quiet');
    assert.equal(await pressed('areaFit'),'true');
    await p.click('#deskChoose');
    await p.waitForSelector('#locSearch');
    await p.keyboard.press('Escape');
    assert(await p.evaluate(()=>AreaDesk.regional()&&!localStorage.getItem('lsxDeskScope')&&document.activeElement.id==='deskChoose'));
    // A missed alert check says nothing about the weather, so the map stays put.
    const camera=()=>p.evaluate(()=>[rvMap.getZoom(),rvMap.getCenter().lat.toFixed(1),rvMap.getCenter().lng.toFixed(1)].join());
    for(const manual of [false,true]){
      if(manual) await p.evaluate(()=>rvMap.setView([39.9,-91.3],10,{animate:false}));
      for(const down of [true,false]){
        s.change({...c,alertsDown:down});
        await p.evaluate(()=>loadAlerts());
        assert.equal(await mode(),down?'normal':'quiet');
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        assert.equal(await pressed('areaFit'),String(!manual),'a failed alert check does not change the radar view');
        if(manual) assert.equal(await camera(),'10,39.9,-91.3');
      }
    }
    await p.click('#areaFit');
    s.change({...c,alertsBrokenFeature:true});
    await p.evaluate(()=>loadAlerts());
    assert(await p.evaluate(()=>document.documentElement.dataset.areaRadar==='normal'&&
      document.documentElement.dataset.townRadar==='normal'));
    assert(await p.isHidden('#echoNote'));
    s.change(c);
    await p.evaluate(()=>loadAlerts());
    assert(await p.evaluate(()=>document.documentElement.dataset.areaRadar==='quiet'&&
      document.documentElement.dataset.townRadar==='quiet'));
    const west=alert('Tornado Warning',now,true);
    west.geometry.coordinates=[[[-91.44,39.9],[-91.3,39.9],[-91.3,40],[-91.44,40],[-91.44,39.9]]];
    Object.assign(west.properties,{areaDesc:'Adams',affectedZones:['https://api.weather.gov/zones/county/ILC001']});
    s.change({...c,alerts:[west]});
    await p.evaluate(()=>loadAlerts());
    await p.waitForFunction(()=>warnLayer.getLayers().some(l=>rvMap.getBounds().contains(l.getBounds())));
    assert.equal(await p.innerText('#areaTitle'),'St. Louis metro');
    assert.equal(await p.innerText('#skyTitle'),'St. Louis area radar');
    assert(await p.isHidden('#echoNote'));
    await p.click('#metroFit');
    assert.equal(await p.innerText('#skyTitle'),'Metro radar');
    await p.click('#areaFit');
    assert.equal(await p.locator('#areaSites tr').count(),6);
    assert(await p.evaluate(()=>LsxBoundary.ring.every(([x,y])=>rvMap.getBounds().contains([y,x]))));
    await p.click('#metroFit');
    s.change({...c,alerts:[alert('Tornado Watch',now,true)]});
    await p.evaluate(()=>loadAlerts());
    assert.equal(await p.innerText('#skyTitle'),'St. Louis area radar');
    const rain=sites.map(x=>({...x,pop:80,outlook:'Rain'}));
    s.change({...c,deskSites:rain});
    await p.clock.setSystemTime(new Date(now+80*60000));
    await p.evaluate(async()=>{await loadCurrent();await loadAlerts();AreaDesk.refresh(true);});
    await p.waitForFunction(()=>document.documentElement.dataset.areaRadar==='wet'&&
      !document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
    assert(await p.locator('#radar').evaluate(el=>el.clientHeight)>compact);
    assert(await p.isHidden('#echoNote'));
    for(const id of ['areaNow','townForecast']) assert.match(await p.innerText('#'+id),/1 hr ago/);
    await p.click('#townButton');
    assert.match(await p.innerText('#deskObserved'),/1 hr ago/);
    const afternoon=Date.parse('2026-09-30T14:58:00-05:00');
    await p.clock.setSystemTime(new Date(afternoon));
    s.change({...c,now:afternoon,temp:61,dayHigh:69});
    await p.evaluate(async()=>{await loadCurrent();await loadForecast();});
    assert.match(await p.innerText('#ccToday'),/high today/);
    await p.clock.setSystemTime(new Date(afternoon+5*60000));
    await p.evaluate(()=>freshnessCheck());
    assert.match(await p.innerText('#ccToday'),/high tomorrow/);
    const fallback=Date.parse('2026-11-01T00:15:00-05:00');
    await p.clock.setSystemTime(new Date(fallback));
    s.change({...c,now:fallback});
    const repeated=await p.evaluate(async()=>{
      await loadForecast();
      smart.hourlyAll=smart.hourlyAll.map((h,i)=>({...h,probabilityOfPrecipitation:{value:i===1?70:0},shortForecast:i===1?'Rain':'Clear'}));
      return WeatherDesk.briefing(bottomLineHours(forecastWindowHours(smart.hourlyAll,24,Date.now())),Date.now());
    });
    assert.match(repeated,/70% around 1 AM C[DS]T/);
    assert.deepEqual(s.errors,[]);
    console.log('PASS metro warnings and watches, search dismissal, report age, rain, afternoon and DST clocks');
  }finally{await s.context.close();}
}

async function checkPartialAlerts(start){
  const local=alert('Tornado Warning',now), away=alert('Severe Thunderstorm Warning',now,true);
  const c=config('partial alert recovery',{search:'',now,alerts:[local],maps:true});
  const s=await start(c),p=s.page;
  try{
    await p.click('#townButton');
    await p.waitForFunction(()=>warnLayer?.getLayers().length===1&&activeState.active);
    const checked=await p.evaluate(()=>feedChecks.alerts.successAt);
    let response={features:[away],pagination:{next:'more'}};
    await p.route('**/alerts/active?*',route=>route.fulfill({json:response}));
    await p.evaluate(()=>loadAlerts());
    assert.equal(await p.locator('#alerts .alert.hits-me').count(),1);
    assert.equal(await p.locator('#areaAlerts .area-event').count(),2);
    assert.equal(await p.evaluate(()=>warnLayer.getLayers().length),2);
    assert.equal(await p.evaluate(()=>feedChecks.alerts.successAt),checked);
    assert(await p.evaluate(()=>activeState.unverified&&alertsRetained));
    assert.doesNotMatch(await p.innerText('#activeBar'),/has ended/i);
    assert(await p.isVisible('#radarAlertNote'));
    // The missing local warning expires while the other polygon remains.
    away.properties.ends=away.properties.expires=new Date(now+2*3600000).toISOString();
    response={features:[away,null]};
    await p.evaluate(()=>loadAlerts());
    await p.clock.setSystemTime(new Date(now+61*60000));
    await p.evaluate(()=>tickCountdowns());
    assert.equal(await p.locator('#alerts .alert.hits-me').count(),0);
    assert.equal(await p.evaluate(()=>warnLayer.getLayers().length),1);
    assert.doesNotMatch(await p.innerText('#alerts'),/No active/i);
    assert.doesNotMatch(await p.innerText('#activeBar'),/has ended/i);
    response={features:[away]};
    await p.evaluate(()=>loadAlerts());
    assert.match(await p.innerText('#alerts'),/No active.*Lake St. Louis/i);
    assert(await p.evaluate(()=>!alertsRetained&&!activeState.unverified&&feedChecks.alerts.status==='ready'));
    // A partial page can verify a new warning even though it cannot clear an old one.
    const next=alert('Flash Flood Warning',now+61*60000);
    next.properties.expires=new Date(now+62*60000).toISOString();
    response={features:[next,away],pagination:{next:'more'}};
    await p.evaluate(()=>loadAlerts());
    assert(await p.evaluate(()=>activeState.warning?.event==='Flash Flood Warning'&&alertsRetained));
    response={features:[next,away]};
    await p.evaluate(()=>loadAlerts());
    await p.clock.setSystemTime(new Date(now+62*60000+1000));
    await p.evaluate(()=>tickCountdowns());
    assert.doesNotMatch(await p.innerText('#alerts'),/No active/i);
    assert(await p.evaluate(()=>activeState.unverified&&AreaDesk.uncertain()));
    response={features:[]};
    await p.evaluate(()=>loadAlerts());
    assert.match(await p.innerText('#activeBar'),/has ended/i);
    assert.deepEqual(s.errors,[]);
    console.log('PASS incomplete alerts retain local evidence, expire and recover');
  }finally{await s.context.close();}
}

async function checkOverlap(start){
  const warnings=['Shelter in the basement.','Stay away from windows.'].map((instruction,i)=>{
    const f=alert('Severe Thunderstorm Warning',now);
    f.id+='-'+i;
    Object.assign(f.properties,{id:f.id,instruction,ends:new Date(now+(20+i*25)*60000).toISOString()});
    return f;
  });
  const c=config('overlapping warnings',{search:'',now,alerts:warnings});
  const s=await start(c),p=s.page;
  try{
    await p.click('#townButton');
    for(const order of [warnings,[...warnings].reverse()]){
      s.change({...c,alerts:order});
      await p.evaluate(()=>loadAlerts());
      for(const f of warnings){
        const card=p.locator('#alerts .hits-me[data-bulletin^="'+f.id+'|"]');
        const end=Date.parse(f.properties.ends);
        assert.equal(await card.locator('.a2-do p').first().textContent(),f.properties.instruction);
        assert((await card.locator('.ab-title').innerText()).includes(await p.evaluate(t=>alertEndText(t),end)));
        assert.equal(await card.locator('.a-cd').getAttribute('data-exp'),String(end));
      }
    }
    assert.deepEqual(s.errors,[]);
    console.log('PASS same-type local bulletins keep distinct instructions and deadlines');
  }finally{await s.context.close();}
}

async function checkTonight(start){
  const early=Date.parse('2026-09-30T02:00:00-05:00');
  const s=await start(config('overnight low',{search:'',now:early,timezone:'Asia/Tokyo'})),p=s.page;
  try{
    const periods=await p.evaluate(()=>nwsLocalForecast.daily.properties.periods.slice(0,3));
    const times=['09-30T02','09-30T06','09-30T18','10-01T06'].map(t=>'2026-'+t+':00:00-05:00');
    periods.forEach((period,i)=>Object.assign(period,{name:['Overnight','Today','Tonight'][i],
      startTime:times[i],endTime:times[i+1],isDaytime:i===1,temperature:[36,71,52][i]}));
    await p.route('**/forecast',route=>route.fulfill({json:{properties:{periods,updateTime:new Date(early).toISOString()}}}));
    await p.evaluate(()=>loadForecast());
    assert.match(await p.innerText('#townForecast'),/Tonight 52°/);
    periods.pop();
    await p.evaluate(()=>loadForecast());
    assert.doesNotMatch(await p.innerText('#townForecast'),/Tonight/);
    assert.deepEqual(s.errors,[]);
    console.log('PASS overnight and evening lows use distinct Central periods');
  }finally{await s.context.close();}
}

async function checkRadarTransitions(start){
  const c=config('weather changes',{search:'',now,pop:5});
  const s=await start(c),p=s.page;
  try{
    await p.click('#townButton');
    const mode=()=>p.evaluate(()=>document.documentElement.dataset.townRadar);
    assert.equal(await mode(),'quiet');
    for(const [condition,pop,expected] of [['Rain',70,'wet'],['Thunderstorms',80,'warning'],['Snow',10,'wet'],['Sunny',5,'quiet']]){
      s.change({...c,condition,pop});
      await p.evaluate(()=>loadForecast());
      assert.equal(await mode(),expected,condition);
    }
    const hourly=await p.evaluate(()=>nwsLocalForecast.hourly);
    await p.route('**/forecast/hourly',route=>route.fulfill({json:hourly}));
    // Six records can still contain a gap when the provider repeats an hour.
    const periods=hourly.properties.periods, fourth=periods[3];
    periods[3]=periods[2];
    await p.evaluate(()=>loadForecast());
    assert.equal(await mode(),'normal');
    assert(await p.isHidden('#dayAhead'),'a gap never reads as dry');
    periods[3]=fourth;
    for(const issued of [now-24*3600000,null,now+3600000]){
      hourly.properties.updateTime=issued&&new Date(issued).toISOString();
      await p.evaluate(()=>loadForecast());
      assert.equal(await mode(),'normal','unverified forecast cannot shrink the radar');
      assert(await p.isHidden('#dayAhead'));
      assert(await p.isHidden('#deskChanges'));
    }
    hourly.properties.updateTime=new Date(now-12*3600000+60000).toISOString();
    await p.evaluate(()=>loadForecast());
    assert.equal(await mode(),'quiet');
    await p.clock.setSystemTime(new Date(now+120000));
    await p.evaluate(()=>freshnessCheck());
    assert.equal(await mode(),'normal','source ages out between successful fetches');
    await p.unroute('**/forecast/hourly');
    s.change({...c,condition:'Rain',pop:80,now:now+120000});
    await p.evaluate(()=>loadForecast());
    assert.equal(await mode(),'wet');
    assert.match(await p.textContent('#dayAheadText'),/^Rain .*80%/);
    assert.deepEqual(s.errors,[]);
    console.log('PASS town radar responds to changing precipitation, stale issues and recovery');
  }finally{await s.context.close();}
}

async function checkTownSummary(start){
  const afdText=`AFDLSX
National Weather Service St Louis MO
.KEY MESSAGES...
- Storms may produce damaging wind gusts overnight across parts of southeast Missouri.
- The better chance for strong to severe thunderstorms will be Wednesday afternoon across Illinois where damaging winds and tornadoes will be the main hazards.
- Much colder weather will follow on Thursday.
&&
.SHORT TERM...
Synthetic weather discussion.
&&`;
  const c=config('regional highlights',{search:'',now,afdText,maps:true});
  const session=await start(c,390),p=session.page;
  try{
    await p.waitForSelector('#areaTeaser');
    assert.match(await p.innerText('#areaTeaser'),/3 messages[\s\S]*tornadoes/);
    await p.click('#townButton');
    await p.waitForSelector('.desk-wind');
    await p.waitForSelector('#dayAheadText strong');
    await p.evaluate(()=>document.fonts.ready);
    assert.match(await p.innerText('#townTeaser'),/Regional · NWS St. Louis[\s\S]*3 messages[\s\S]*tornadoes/);
    assert.match(await p.textContent('.desk-wind'),/Wind SW 10 mph No gusts reported/);
    for(const [width,height] of [[320,568],[390,844],[1366,768]]){
      await p.setViewportSize({width,height});
      await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      const layout=await p.evaluate(()=>{
        const rect=id=>document.querySelector(id).getBoundingClientRect();
        return {bottom:innerWidth<=600?rect('#jumpNav').top:innerHeight,change:rect('#dayAheadText strong').bottom,temp:rect('#current .cc-temp').bottom,
          wind:rect('.desk-wind').bottom,top:rect('#townTeaser').top,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      assert(layout.overflow<=1&&layout.top>=0&&layout.change<=layout.temp&&
        // Order on a phone: hazard, headline, temperature. The shortest phones reach the temperature.
        layout.temp<=layout.bottom&&(width===320||layout.wind<=layout.bottom),width+' '+JSON.stringify(layout));
      assert(await p.locator('#townTeaser span').evaluate(e=>{
        const text=e.firstChild, at=text.data.indexOf('tornadoes'), range=document.createRange();
        range.setStart(text,at);range.setEnd(text,at+9);
        return at>=0&&range.getBoundingClientRect().bottom<=e.getBoundingClientRect().bottom+1;
      }),'the tornado hazard is not cut off at '+width);
    }
    await p.click('#townTeaser');
    assert.equal(new URL(p.url()).hash,'#callCard');
    assert.equal(await p.locator('#callRow li').count(),3);
    session.change({...c,alerts:[alert('Tornado Warning',now)],observedWind:{windGust:{value:48.28}}});
    await p.evaluate(()=>Promise.all([loadAlerts(),loadCurrent()]));
    assert.match(await p.textContent('.desk-wind'),/Gusts 30 mph/);
    assert.match(await p.innerText('#alertsCard'),/Tornado Warning/i);
    assert(await p.evaluate(()=>document.querySelector('#alertsCard').getBoundingClientRect().bottom<=
      document.querySelector('#townTeaser').getBoundingClientRect().top));
    await p.evaluate(()=>{feedChecks.afd.successAt=Date.now()-FEEDS.afd.age-1;freshnessCheck();});
    assert.match(await p.innerText('#townTeaser'),/stale/);
    assert.doesNotMatch(await p.innerText('#townTeaser'),/tornadoes|3 messages/);
    session.change({...c,afdDown:true,observedWind:{windSpeed:{value:null}}});
    await p.evaluate(()=>Promise.all([loadAFD(),loadCurrent()]));
    assert.match(await p.innerText('#townTeaser'),/unavailable/);
    assert.match(await p.textContent('.desk-wind'),/Wind Unavailable Gusts unavailable/);
    session.change({...c,observedWind:{windSpeed:{value:0},windGust:null}});
    await p.evaluate(()=>loadCurrent());
    assert.match(await p.textContent('.desk-wind'),/Wind Calm Gusts unavailable/);
    assert.deepEqual(session.errors,[]);
    console.log('PASS regional highlights, town wind, missing reports and warning priority');
  }finally{await session.context.close();}
}

/* December 23, 2026 at 12:58 PM: rain now, snow late tonight, and a fading storm risk in Illinois. */
const front=require('./fixtures/weather/lsx-front-2026-12-23.json');
const frontDay=(extra={})=>config('front day',{search:'',now:Date.parse(front.verifiedAt),afdProduct:front.product,
  hours:front.hours.map(h=>h.slice(1)),temp:44,condition:'Mostly Cloudy',maps:true,...extra});
async function checkFrontDay(start){
  for(const width of [320,390,1440]){
    const session=await start(frontDay({storage:{lsxDeskScope:'town'}}),width),p=session.page;
    try{
      await p.waitForSelector('#glance .glance-list li',{state:'attached'});
      await p.waitForFunction(()=>/Banded snow/.test(document.querySelector('#townTeaser span').textContent));
      assert.equal(await p.textContent('#townTeaser span'),'Banded snow will result in isolated areas of 1 mile visibility and up to 1 inch accumulations largely between 6PM-3AM, making travel difficult while snow is falling.','the NWS wording is exact');
      assert.equal(await p.textContent('#townTeaser strong'),'Regional · NWS St. Louis · 11:58 AM');
      assert.match(await p.textContent('#townTeaser b'),/3 messages/);
      const rows=await p.locator('#glance .glance-list li').evaluateAll(list=>list.map(li=>({text:li.textContent,shown:!!li.offsetParent,danger:li.classList.contains('tone-danger')})));
      const rain=rows.find(r=>/^Rain/.test(r.text));
      assert.match(rain.text,/Chance of rain now–3pm/);
      assert.doesNotMatch(rain.text,/11pm|another round/);
      assert(rows.some(r=>/Wintry precipitation later/.test(r.text)&&r.shown),'the wintry row needs no tap at '+width);
      assert(rows.every(r=>r.shown||!r.danger),'no red row is behind a tap');
      const more=p.locator('#glance .glance-more');
      if(await more.isVisible()){
        const label=await more.textContent();
        assert.equal(label,'Show '+rows.filter(r=>!r.shown).length+' more');
        await more.click();
        assert(await p.locator('#glance .glance-list li').evaluateAll(list=>list.every(li=>li.offsetParent)));
        await more.click();
        assert.equal(await more.textContent(),label,'closing restores the same count');
      }
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      // Without airport hours the region keeps NWS order, where the Illinois storm risk leads.
      assert.match(await p.locator('#areaTeaser span').textContent(),/^There remains a low threat/);
      // Without a verified hourly forecast the town falls back to a message that is not fading.
      await p.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
      assert.match(await p.textContent('#townTeaser span'),/^Banded snow/);
      session.change(frontDay({alerts:[alert('Tornado Warning',Date.parse(front.verifiedAt))]}));
      await p.evaluate(()=>loadAlerts());
      assert(await p.evaluate(()=>document.querySelector('#alertsCard').getBoundingClientRect().bottom<=
        document.querySelector('#townTeaser').getBoundingClientRect().top+1),'the active warning stays above the regional message');
      assert.deepEqual(session.errors,[]);
    }finally{await session.context.close();}
  }
  console.log('PASS front day: the town leads with its own snow, rain and snow rounds stay separate');
}

/* December 25, 2026: the town led with a quiet message while NWS flagged fire danger, and the
   headline said 47° by 5pm over an hourly forecast that reached 50° at 2pm. */
async function checkTownLead(start){
  const noon=Date.parse('2026-12-25T18:26:00Z');
  const mild='With a warmup today temperatures will remain above average into next week.';
  const wet='The next opportunity for light rain will be Saturday night, mainly along/south of I-44 in MO and I-55 in IL.';
  const fire='Elevated Fire Danger is forecast at times this afternoon along/south of the Missouri River.';
  const bulletin=(...lines)=>'AFDLSX\nNational Weather Service St Louis MO\n.KEY MESSAGES...\n\n'+lines.map(l=>'- '+l).join('\n\n')+
    '\n\n&&\n.SHORT TERM...\nSynthetic discussion.\n&&';
  const day=[43,48,50,49,50,47];
  const c=config('town lead',{search:'?lat=38.79700&lon=-90.78600&place=Lake+St.+Louis%2C+MO&kind=city',storage:{lsxDeskScope:'town'},now:noon,
    hours:day.map(t=>[t,0,'Mostly Sunny']),temp:47,condition:'Mostly Cloudy',afdText:bulletin(mild,wet,fire),maps:true});
  for(const width of [320,390,1440]){
    const s=await start(c,width),p=s.page, lead=text=>p.waitForFunction(t=>document.querySelector('#townTeaser span').textContent===t,text);
    try{
      await lead(fire);
      await p.waitForFunction(()=>document.querySelector('#dayAheadText strong'));
      assert.match(await p.textContent('#dayAheadText'),/^Dry through tomorrow morning\. · Warming to 50° by 2pm · Tomorrow’s high/);
      for(const theme of ['light','dark']){
        await p.evaluate(t=>applyTheme(t),theme);
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),theme+' fits at '+width);
        if(process.env.DESK_ARTIFACTS) await p.screenshot({path:process.env.DESK_ARTIFACTS+'/town-lead-'+width+'-'+theme+'.png'});
      }
      // Two turns make a longer line. It fits as the detail, and as the bold line when no plain sentence leads.
      for(const [sky,bold] of [['Mostly Cloudy',false],['Light Rain',true]]){
        const fit=await p.evaluate(async sky=>{
          const raw=heroNow.observation.raw, was={sky:raw.textDescription,t:heroNow.observation.t,temps:smart.hourlyAll.map(h=>h.temperature)};
          raw.textDescription=sky;heroNow.observation.t=43;
          smart.hourlyAll.forEach((h,i)=>{h.temperature=[43,49,55,52,47,41][i]??h.temperature;});
          renderTheCall(true);await document.fonts.ready;
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const text=document.getElementById('dayAheadText'), strong=text.querySelector('strong'), box=text.parentElement.getBoundingClientRect();
          // Every word stays whole and inside the headline's own box.
          const walk=document.createTreeWalker(text,NodeFilter.SHOW_TEXT), out=[];
          for(let n;n=walk.nextNode();){
            if(n.parentElement.classList.contains('sr')) continue;
            for(const word of n.data.matchAll(/\S+/g)){
              const range=document.createRange();range.setStart(n,word.index);range.setEnd(n,word.index+word[0].length);
              const rects=[...range.getClientRects()];
              if(rects.length!==1||rects[0].left<box.left-1||rects[0].right>box.right+1||rects[0].bottom>box.bottom+1) out.push(word[0]);
            }
          }
          const got={strong:strong.textContent,text:text.textContent,out,wide:document.documentElement.scrollWidth-innerWidth};
          raw.textDescription=was.sky;heroNow.observation.t=was.t;smart.hourlyAll.forEach((h,i)=>{h.temperature=was.temps[i];});renderTheCall(true);
          return got;
        },sky);
        const line='Warming to 55° by 2pm, then dropping to 41° by 5pm';
        if(bold) assert.equal(fit.strong,line); else assert(!fit.strong.includes('°')&&fit.text.includes(' · '+line),fit.text);
        assert.deepEqual(fit.out,[],'every word of the two-turn line fits at '+width);assert(fit.wide<=1);
      }
      if(width===390){
        // `seen` is the station's reading and `age` its age in minutes. Without one the forecast stands alone.
        const say=(temps,at,seen,age)=>p.evaluate(({temps,at,seen,age})=>{
          const start=Math.floor(at/3600000)*3600000;
          window.reading=window.reading||structuredClone(heroNow.observation);
          const raw=structuredClone(reading.raw);raw.properties.timestamp=new Date(at-age*60000).toISOString();
          heroNow.observation=seen===null?null:{...reading,raw,t:seen};
          return WeatherDesk.briefing(bottomLineHours(temps.map((t,i)=>({startTime:new Date(start+i*3600000).toISOString(),endTime:new Date(start+(i+1)*3600000).toISOString(),
            temperature:t,probabilityOfPrecipitation:{value:0},shortForecast:'Sky '+i}))),at).split(' · ').slice(0,2).join(' · ');
        },{temps,at:at||noon,seen:seen===undefined?null:seen,age:age||5});
        for(const [temps,wanted] of [
          [day,'Warming to 50° by 2pm · Sky 2'],
          [[43,45,46,47,48,50],'Warming to 50° by 5pm · Sky 5'],
          [[50,49,47,46,45,44],'Cooling to 44° by 5pm · Sky 5'],
          [[60,57,55,53,51,50],'Dropping to 50° by 5pm · Sky 5'],
          [[50,47,44,45,48,50],'Cooling to 44° by 2pm · Sky 2'],
          [[60,55,49,52,56,58],'Dropping to 49° by 2pm · Sky 2'],
          [[43,46,50,50,50,50],'Warming to 50° by 2pm · Sky 2'],
          [[45,50,48,45,42,40],'Warming to 50° by 1pm, then dropping to 40° by 5pm · Sky 5'],
          [[45,50,52,48,44,41],'Warming to 52° by 2pm, then dropping to 41° by 5pm · Sky 5'],
          [[47,49,50,49,48,47],'Warming to 50° by 2pm · Sky 2'],
          [[50,49,48,48,49,50],'Cooling to 48° by 2pm · Sky 2'],
          [[50,51,50,50,49,50],'Around 50° at 5pm · Sky 5'],
          // The second leg is 9°, then 10°, below the first turn.
          [[45,50,48,45,42,41],'Warming to 50° by 1pm, then 41° by 5pm · Sky 5'],
          [[50,40,45,52,56,56],'Dropping to 40° by 1pm, then 56° by 4pm · Sky 4']
        ]) assert.equal(await say(temps),wanted,temps.join(' '));
        const evening=Date.parse('2026-12-27T00:20:00Z'), falling=[42,41,40,39,39,38];
        for(const [seen,temps,wanted,at,age] of [
          // Both seen live on December 26. The headline had said "Around 48° by 5pm" and "Cooling to 38° by 11pm".
          [49,[50,51,52,51,50,48],'Warming to 52° by 2pm · Sky 2'],
          [38,falling,'Around 38° at 11pm · Sky 5',evening],
          // A forecast that runs warm this evening is not a reason to say the town is warming.
          [36,falling,'Around 38° at 11pm · Sky 5',evening],
          [39,falling,'Around 38° at 11pm · Sky 5',evening],
          [44,falling,'Cooling to 38° by 11pm · Sky 5',evening],
          [49,falling,'Dropping to 38° by 11pm · Sky 5',evening],
          [50,[43,44,45,46,47,48],'Around 48° at 5pm · Sky 5'],
          [44,[43,45,46,47,48,50],'Warming to 50° by 5pm · Sky 5'],
          // Seen live on December 28: "Cooling to 41° by 5pm" left out the rise that came first.
          [43,[43,44,45,44,43,41],'Warming to 45° by 2pm, then 41° by 5pm · Sky 5'],
          [48,[47,45,43,46,49,51],'Cooling to 43° by 2pm, then 51° by 5pm · Sky 5'],
          [43,[43,44,46,45,43,42],'Warming to 46° by 2pm · Sky 2'],
          // The forecast starts 3° above the station. Its 46° is no rise, so only the fall counts.
          [43,[46,46,45,44,42,40],'Cooling to 40° by 5pm · Sky 5'],
          // A reading past its two hours no longer says what it is now.
          [38,falling,'Cooling to 38° by 11pm · Sky 5',evening,125]
        ]) assert.equal(await say(temps,at,seen,age),wanted,seen+' now, then '+temps.join(' '));
        const midnight=Date.parse('2026-12-27T03:20:00Z');
        assert.equal(await say([43,44,45,44,43,41],midnight,43),'Warming to 45° by 11pm, then 41° by 2am tomorrow · Sky 5');
        // On the page: a new reading changes the headline, and so does a reading that gets too old.
        const headline=()=>p.textContent('#dayAheadText');
        await p.evaluate(()=>{const raw=structuredClone(reading.raw);raw.properties.timestamp=new Date(Date.now()-5*60000).toISOString();heroNow.observation={...reading,raw,t:50};freshnessCheck();});
        assert.match(await headline(),/· Around 47° at 5pm ·/);
        await p.evaluate(()=>{heroNow.observation.raw.properties.timestamp=new Date(Date.now()-125*60000).toISOString();freshnessCheck();});
        assert.match(await headline(),/· Warming to 50° by 2pm ·/);
        // Midnight on November 1: the turning point is in the hour that happens twice.
        const fall=Date.parse('2026-11-01T05:10:00Z');
        assert.match(await say([50,47,44,47,49,50],fall),/^Cooling to 44° by 1\sAM CST/);
        assert.match(await say([50,44,45,47,49,50],fall),/^Cooling to 44° by 1\sAM CDT/);
        assert.match(await say([47,49,44,45,45,46],fall),/^Warming to 49° by 1\sAM CDT, then 44° by 1\sAM CST/);
        // Quincy is far north of the Missouri River, so the earlier choice stands there.
        await p.evaluate(()=>setLocation({name:'Quincy, IL',lat:39.936,lon:-91.41,precision:'representative'},{save:true}));
        await lead(wet);
        // "Very little chance for hazardous weather" is not a hazard. This is that afternoon's bulletin.
        const light='Light rainfall is expected (80% chance) Saturday night mainly across southeastern Missouri and southwestern Illinois';
        s.change({...c,afdText:bulletin(light,'Confidence is high in temperatures trending warmer than seasonal normals through next week, with very little chance for hazardous weather.')});
        await p.evaluate(()=>loadAFD());
        await lead(light);
      }
      assert.deepEqual(s.errors,[]);
    }finally{await s.context.close();}
  }
  console.log('PASS town lead: NWS hazard for today, and the turning point with its own hour');
}

/* Headline, radar, Your day, 72 hours, header-row disclosures, and what a cell says while it waits. */
async function checkShorterPage(start){
  for(const width of [390,1440]){
    const s=await start(frontDay({storage:{lsxDeskScope:'town'}}),width),p=s.page;
    try{
      await p.waitForSelector('#glance .glance-list li',{state:'attached'});
      const seen=await p.evaluate(()=>{
        const shown=q=>[...document.querySelectorAll(q)].filter(e=>e.offsetParent);
        const y=q=>document.querySelector(q).getBoundingClientRect().top;
        return {names:shown('h2').map(h=>h.textContent.trim()).filter(t=>/hour|your day|outlook$/i.test(t)),
          order:['#alertsCard','#townTeaser','#dayAheadText','#currentCard .cc-temp','#radarCard','#glance','#h24Card','#outlookCard'].map(y),
          painted:getComputedStyle(document.querySelector('#glanceCard')).animationName,
          width:document.querySelector('#glanceCard').clientWidth,page:document.documentElement.clientWidth};
      });
      assert.deepEqual(seen.names.filter(t=>/hour|day$/i.test(t)),['Your day','Hourly forecast'],'one name each at '+width);
      assert.equal(await p.evaluate(()=>hourlyHours),72,'the chart opens on all 72 hours');
      assert.equal(seen.painted,'none');assert.equal(seen.width,seen.page,'the section spans the page');
      if(width===390)assert.deepEqual(seen.order,[...seen.order].sort((a,b)=>a-b),'phone order: alerts, hazard, headline, temperature, radar, your day, 72 hours, all quiet');
      assert.match(await p.textContent('#dayAheadText'),/Rain .*Snow|Snow|Dropping to \d+° by \d+pm/i);
      for(const id of ['h24Card','glanceCard']){
        await p.evaluate(id=>{location.hash='';location.hash=id;},id);
        assert(await p.locator('#'+id).isVisible(),'#'+id+' still opens');
      }
      // A header row is a real button that names its card and says whether it is open.
      const row=p.locator('#obsCard h2 .context-toggle');
      assert.equal(await row.evaluate(e=>e.tagName+' '+e.getAttribute('aria-expanded')),'BUTTON false');
      assert.match(await row.textContent(),/Station Plot/);
      assert(await p.locator('#stnmap').isHidden(),'no empty map until it is opened');
      await row.focus();await p.keyboard.press('Enter');
      assert.equal(await row.getAttribute('aria-expanded'),'true');
      assert(await p.locator('#stnmap').isVisible());
      assert.equal(await p.getByText(/^(Show|Hide) details$/).count(),0);
      // Three quiet days fold to one honest line: it never says there will be no snow.
      await p.waitForFunction(()=>/unlikely/.test(document.querySelector('#winterCard .context-line')?.textContent||''));
      assert.equal(await p.textContent('#winterCard .context-line'),'4+ inches of snow or ¼+ inch of ice unlikely on any of the next 3 days');
      assert.equal(await p.getAttribute('#winterCard .context-toggle','aria-expanded'),'false');
      // A gap or a failure opens the card again.
      s.change(frontDay({offline:true}));
      await p.evaluate(()=>Promise.all([loadWinter(),loadRainfall()]).catch(()=>{}));
      for(const id of ['winterCard','rainCard'])assert.equal(await p.getAttribute('#'+id+' .context-toggle','aria-expanded'),'true',id+' never folds around a failure');
      assert.deepEqual(s.errors,[]);
      console.log('PASS shorter page '+width);
    }finally{await s.context.close();}
  }
  const s=await start(frontDay({storage:{lsxDeskScope:'town'},cpcDown:['6:0']}),390),p=s.page;
  try{
    await p.waitForFunction(()=>document.querySelector('#cpc [data-gap]'));
    assert.equal(await p.textContent('#cpc [data-gap]'),'Unavailable');
    // The next check says Checking while it runs, and Unavailable only after it fails.
    const during=await p.evaluate(()=>{const run=runFeed('cpc');window.cpcRun=run;return new Promise(r=>setTimeout(()=>r(document.querySelector('#cpc [data-gap]').textContent),0));});
    assert.equal(during,'Checking\u2026');
    await p.clock.runFor(2000);await p.evaluate(()=>cpcRun);
    assert.equal(await p.textContent('#cpc [data-gap]'),'Unavailable');
    s.change(frontDay());
    await p.evaluate(()=>runFeed('cpc'));
    assert.equal(await p.locator('#cpc [data-gap]').count(),0);
    // A good value inside its valid period stays, with its time, and is not called current.
    s.change(frontDay({cpcDown:['6:0']}));
    await p.evaluate(()=>{window.cpcRun=runFeed('cpc');});await p.clock.runFor(2000);await p.evaluate(()=>cpcRun);
    assert.match(await p.textContent('#cpc .kept-note'),/Some values are from the 12:58 PM CT check/);
    assert.equal(await p.evaluate(()=>feedChecks.cpc.status),'partial');
    assert(await p.locator('#cpcCard').isVisible(),'a card with a kept value does not fold as calm');
    console.log('PASS checking, unavailable and kept values');
  }finally{await s.context.close();}
}

/* Scenery, type and official risk colours. */
async function checkScene(start){
  const lum=c=>{const v=c.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x=/^color\(/.test(c)?x:x/255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4;});return .2126*v[0]+.7152*v[1]+.0722*v[2];};
  const contrast=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
  const s=await start(frontDay({storage:{lsxDeskScope:'town'},condition:'Light Snow',spcCategory:3}),390),p=s.page;
  try{
    await p.waitForFunction(()=>document.body.dataset.wx==='snow');
    assert.equal(await p.getAttribute('#deskScene','aria-hidden'),'true');
    assert(await p.locator('.desk-snow').isVisible());
    assert.match(await p.innerText('#currentCard .cc-desc'),/Light Snow/,'words say what the picture shows');
    for(const theme of ['light','dark'])for(const light of ['day','dusk','night']){
      const c=await p.evaluate(([theme,light])=>{applyTheme(theme);document.body.dataset.light=light;
        const probe=document.createElement('i');document.querySelector('#deskScene').append(probe);probe.style.color='var(--sky)';
        const sky=getComputedStyle(probe).color;probe.remove();
        return {sky,ink:['.cc-temp','.cc-desc','.cc-feels','.desk-age','.desk-wind'].map(q=>getComputedStyle(document.querySelector('#currentCard '+q)).color)};},[theme,light]);
      for(const ink of c.ink)assert(contrast(c.sky,ink)>=4.5,theme+' '+light+' '+JSON.stringify(c));
    }
    await p.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('.desk-flakes')).animationName),'none');
    // The reading ages past its limit: this hour's forecast takes over the picture, and only the picture.
    await p.evaluate(()=>{heroNow.observation.raw.properties.timestamp=new Date(Date.now()-54*60000).toISOString();freshnessCheck();});
    assert.notEqual(await p.evaluate(()=>document.body.dataset.wx),'snow');
    assert(await p.locator('.desk-snow').isHidden());
    // One family of type in the desk; the official colour is a swatch beside words and a level.
    assert.match(await p.evaluate(()=>getComputedStyle(document.querySelector('#stickyKind')||document.body).fontFamily),/^Manrope/);
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>/Plex Mono/.test(getComputedStyle(e).fontFamily)).length),0);
    await p.waitForFunction(()=>/Marginal storm risk 1\/5/.test(document.querySelector('#ol-risk')?.textContent||''));
    const color=await p.evaluate(()=>['#ol-risk .risk-swatch','#spc .is-level .risk-swatch'].map(q=>getComputedStyle(document.querySelector(q)).backgroundColor));
    assert.equal(color[0],color[1]);
    assert.match(await p.locator('#spc .is-level').first().innerText(),/Marginal Risk 1\/5/);
    assert.deepEqual(s.errors,[]);
  }finally{await s.context.close();}
  // Nothing a visitor reads is drawn smaller than 12px, whatever the width or the SVG scale.
  await Promise.all([320,390,1440].flatMap(width=>['town','area'].map(async scope=>{
    const s=await start(frontDay({storage:{lsxDeskScope:scope},aqi:130,uv:7,climateFixture:true,drought:0,spcCategory:3}),width),p=s.page;
    try{
      await p.waitForFunction(()=>document.querySelector('.h24-svg')&&document.querySelector('#hazards').children.length);
      await p.evaluate(()=>{document.querySelectorAll('details').forEach(d=>d.open=true);document.querySelectorAll('.context-toggle[aria-expanded=false],#deskStation[aria-expanded=false]').forEach(b=>b.click());});
      const small=await p.evaluate(()=>{const out=new Set(),walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
        for(let n;n=walk.nextNode();){const e=n.parentElement;if(!n.data.trim()||e.closest('script,style,.sr,.leaflet-control-attribution,.maplibregl-ctrl'))continue;
          const r=document.createRange();r.selectNodeContents(n);if(r.getBoundingClientRect().width<2)continue;
          const size=parseFloat(getComputedStyle(e).fontSize)*(e.closest('svg')&&e.getScreenCTM?Math.abs(e.getScreenCTM().a):1);
          if(size<11.9)out.add(size.toFixed(1)+' '+(e.id||e.getAttribute('class')||e.tagName)+': '+n.data.trim().slice(0,20));}
        return [...out];});
      assert.deepEqual(small,[],'type under 12px at '+width+' '+scope);
      // Larger type must not push one header control over another.
      const gap=await p.evaluate(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('header .brand'));
        const right=Math.max(...[...r.getClientRects()].map(q=>q.right));return document.querySelector('.header-right').getBoundingClientRect().left-right;});
      assert(gap>=0,'the site name is not covered at '+width+' '+scope+': '+gap);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scroll at '+width+' '+scope);
    }finally{await s.context.close();}
  })));
  console.log('PASS scenery, type size and risk colours');
}

/* The All quiet list, its folded cards, and the warning day with arrival times. */
async function checkQuietAndStorm(start){
  const calm={search:'',storage:{lsxDeskScope:'town'},now,temp:50,condition:'Clear',pop:0,river:[10,9,8],riverStage:10,riverCategory:'none',maps:true};
  const winter=Date.parse('2026-12-21T21:00:00Z');
  const s=await start(config('quiet list',{...calm,now:winter}),390),p=s.page;
  const state=id=>p.evaluate(id=>({quiet:document.getElementById('ol-'+id)._quiet,text:document.getElementById('ol-'+id).textContent}),id);
  try{
    await p.waitForFunction(()=>['risk','flood','fire','rivers','winter'].every(id=>document.getElementById('ol-'+id)?._quiet));
    assert.equal(await p.textContent('#outlookTitle'),'All quiet');
    assert(await p.isHidden('#outlookQuiet'),'a calm day needs no second "All quiet"');
    assert.match((await state('rivers')).text,/All 6 gauges below action stage/);
    for(const id of ['riskCard','riversCard'])assert(await p.isHidden('#'+id),id+' folds behind its line');
    // A line opens its card, and so does any link to it.
    await p.click('#ol-rivers');assert(await p.isVisible('#riversCard'));
    await p.evaluate(()=>{const a=document.createElement('a');a.href='#riskCard';a.id='riskJump';document.querySelector('#main').append(a);a.click();});
    assert(await p.isVisible('#riskCard'),'a link opens a folded card');
    // A saved link or an edited address opens it too.
    await p.evaluate(()=>{outlookOpened={};renderOutlook();});assert(await p.isHidden('#riversCard'));
    await p.evaluate(()=>{location.hash='riversCard';});await p.waitForFunction(()=>!riversCard.hidden);
    // The gauges are the same in every town, so a town change never leaves them "Checking".
    await p.evaluate(()=>setLocation({name:'St. Charles, MO',lat:38.78,lon:-90.48,precision:'representative'},{save:true}));
    assert.equal((await state('rivers')).quiet,true);
    await p.waitForFunction(()=>document.getElementById('ol-winter')._quiet);
    // Without the hourly forecast nobody has ruled out snow.
    const gap=await p.evaluate(()=>{
      const kept=smart.hourlyAll, cell=document.getElementById('ol-winter');
      smart.hourlyAll=kept.slice(0,40);syncWinterOutlook();smart.hourlyAll=kept;
      return {quiet:cell._quiet,text:cell.textContent};
    });
    assert.equal(gap.quiet,false);assert.match(gap.text,/NWS hourly forecast not confirmed/);
    // Rain at the station right now outranks a forecast that says dry.
    assert.match(await p.textContent('#dayAheadText'),/^Dry /);
    assert.match(await p.evaluate(()=>{
      const raw=heroNow.observation.raw, was=raw.textDescription;
      raw.textDescription='Light Rain';renderTheCall(true);
      const text=document.getElementById('dayAheadText').textContent;raw.textDescription=was;renderTheCall(true);return text;
    }),/^Around \d+° at/);
    // A topic that changes group mid-tap must not swallow the tap on another line.
    for(const press of ['ol-cpc','ol-fire']){
      const card=press==='ol-cpc'?'#cpcCard':'#riskCard';
      await p.evaluate(()=>{outlookOpened={};renderOutlook();});assert(await p.isHidden(card));
      await p.evaluate(id=>document.getElementById(id).scrollIntoView({block:'center'}),press);await p.clock.runFor(500);
      const box=await p.locator('#'+press).boundingBox();
      await p.mouse.move(box.x+60,box.y+box.height/2);await p.mouse.down();
      await p.evaluate(()=>{window.heldTopic=outlookState.hz814;setOutlook('hz814',null);setOutlook('hz37',{state:'elevated',value:'Test',sub:'',verified:true});});
      await p.mouse.up();assert(await p.isVisible(card),press+' opens although the list changed mid-tap');
      await p.clock.runFor(100);
      assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#outlookCells h3')].filter(h=>!h.hidden).map(h=>h.textContent).slice(0,2)),['Worth a look','All quiet'],'the list settles after the tap');
      await p.evaluate(()=>{setOutlook('hz814',heldTopic);setOutlook('hz37',heldTopic);});
    }
    // An outage leaves the quiet list at once and shows the card.
    s.change(config('quiet outage',{...calm,now:winter,river:undefined}));
    await p.evaluate(()=>{outlookOpened={};return loadRivers();});
    assert.equal((await state('rivers')).quiet,false);
    assert(await p.isVisible('#riversCard'));
    assert.equal(await p.textContent('#outlookUnsure'),'Not confirmed');assert(await p.isHidden('#outlookRest'));
    // Snow under WPC's lowest amounts is still snow.
    s.change(config('flurries',{...calm,now:winter,condition:'Chance Flurries',pop:20}));
    await p.evaluate(()=>loadForecast());
    assert.equal((await state('winter')).quiet,false);assert.match((await state('winter')).text,/Chance Flurries/);
    // A failed check never sits under "Worth a look", and an elevated one never under "Not confirmed".
    assert.deepEqual(await p.evaluate(()=>['winter','rivers'].map(k=>{let e=document.getElementById('ol-'+k);while(e.tagName!=='H3')e=e.previousElementSibling;return e.textContent;})),['Worth a look','Not confirmed']);
    // What stands out comes first. The calm lines keep their own heading under a neutral title.
    const groups=()=>p.evaluate(()=>[outlookTitle.textContent,...[...document.querySelectorAll('#outlookCells h3')].filter(h=>!h.hidden).map(h=>h.textContent)]);
    assert.deepEqual(await groups(),['Outlook','Worth a look','All quiet','Not confirmed']);
    s.change(config('quiet alert',{...calm,now:winter,alerts:[alert('Winter Weather Advisory',winter)]}));
    await p.evaluate(()=>loadAlerts());
    const alerted=await groups();
    assert.equal(alerted[0],'Outlook');assert(!alerted.includes('All quiet'),'never "All quiet" under an alert for this place: '+alerted);
    assert.deepEqual(s.errors,[]);
  }finally{await s.context.close();}
  const warn=alert('Tornado Warning',now), at=new Date(now-4*60000).toISOString().slice(0,19)+'+00:00';
  warn.properties.parameters.eventMotionDescription=[at+'...storm...260DEG...35KT...38.75,-90.98'];
  for(const width of [390,1440]){
    const s=await start(config('arrival times',{...calm,alerts:[warn]}),width),p=s.page;
    try{
      await p.waitForSelector('html.lsx-active');await p.waitForSelector('#arrivalsCard li');
      assert.match(await p.textContent('#stormEta strong'),/^1[1-3] min$/);
      assert.match(await p.textContent('#stormEta p'),/^Reaches Lake St\. Louis about .*Moving east at 40 mph$/);
      assert.equal(await p.locator('#arrivalsCard li').count(),5);
      await p.waitForSelector('#radar .storm-town.is-here');
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'fits at '+width);
      const y=await p.evaluate(()=>['#alertsCard','#stormEta','#radarCard','#arrivalsCard'].map(q=>document.querySelector(q).getBoundingClientRect().top));
      assert(y[0]<y[1]&&y[1]<y[2]&&(width===390?y[2]<y[3]:Math.abs(y[2]-y[3])<2),'warning, time left, radar, towns: '+y);
      // Without a readable motion, or once updates fail, the times go and the warning stays.
      s.change(config('no motion',{...calm,alerts:[alert('Tornado Warning',now)]}));
      await p.evaluate(()=>loadAlerts());
      assert(await p.isHidden('#stormEta'));assert(await p.isHidden('#arrivalsCard'));
      await p.clock.runFor(500); // Leaflet fades its labels out
      assert.equal(await p.locator('#radar .storm-town').count(),0);
      assert.match(await p.innerText('#alertsCard'),/Tornado Warning/);
      s.change(config('motion again',{...calm,alerts:[warn]}));await p.evaluate(()=>loadAlerts());
      assert(await p.isVisible('#stormEta'));
      // The area view keeps the warning and shows no times. Coming back restores them.
      await p.click('#areaButton');assert(await p.isHidden('#stormEta'));
      await p.clock.runFor(500);assert.equal(await p.locator('#radar .storm-town').count(),0);
      assert.match(await p.innerText('#areaAlerts'),/Tornado Warning/);
      await p.click('#townButton');await p.waitForSelector('#stormEta');
      await p.click('#activeToggle');assert(await p.isHidden('#arrivalsCard'));
      assert.deepEqual(s.errors,[]);
    }finally{await s.context.close();}
  }
  console.log('PASS all quiet list, folded cards and storm arrival times');
}

// The header is one row above 940px and folds search away below it. Nothing in it may touch.
async function checkHeaderFit(start){
  const s=await start(config('header fit',{search:'',now,storage:{lsxDeskScope:'town'}}),1024),p=s.page;
  try{
    await p.evaluate(()=>document.fonts.ready);
    // The widest station time, in case the recording's own time is shorter.
    await p.evaluate(()=>{document.getElementById('nowCheck').textContent='Station checked 12:58 PM CT';});
    for(const width of [1024,1001,1000,941,940,900,861,834,820,801]){
      await p.setViewportSize({width,height:900});
      const gaps=await p.evaluate(()=>{
        const edges=selector=>{
          const el=document.querySelector(selector);
          if(!el.getClientRects().length) return null;
          const range=document.createRange();range.selectNodeContents(el);
          const rects=el.matches('button,input')?[el.getBoundingClientRect()]:[...range.getClientRects()].filter(r=>r.width>1);
          return [selector,Math.min(...rects.map(r=>r.left)),Math.max(...rects.map(r=>r.right))];
        };
        const row=['header .brand h1','#geoBtn','#locSearch','#locationTools>summary','#refresh','#themeBtn'].map(edges).filter(Boolean);
        return row.slice(1).map((x,i)=>[row[i][0]+' to '+x[0],x[1]-row[i][2]]);
      });
      for(const [pair,gap] of gaps) assert(gap>=4,pair+' at '+width+'px: '+gap.toFixed(1)+'px');
      assert.equal(await p.isVisible('#locSearch'),width>940,'search row at '+width+'px');
    }
    await p.setViewportSize({width:820,height:900});
    await p.click('#stickyLocation');
    assert(await p.evaluate(()=>document.activeElement.id==='locSearch'),'the place name opens search on a tablet');
    assert((await p.locator('#locSearch').boundingBox()).width>400,'search gets its own row on a tablet');
    await p.keyboard.press('Escape');
    assert(await p.isHidden('#locSearch'));
    // A search being typed stays on screen when the window narrows past the fold.
    await p.setViewportSize({width:1024,height:900});
    await p.click('#locSearch');
    await p.setViewportSize({width:930,height:900});
    assert(await p.isVisible('#locSearch'));
    assert(await p.evaluate(()=>document.activeElement.id==='locSearch'));
    // The area view hides the town name, so its pin has to open search wherever the row is folded.
    await p.evaluate(()=>{document.activeElement.blur();closeLocationPanel();});
    await p.click('#areaButton');
    for(const width of [941,940,820,801,800]){
      await p.setViewportSize({width,height:900});
      assert.equal(await p.isVisible('#locSearch'),width>940,'area search row at '+width+'px');
      assert.equal(await p.isVisible('#deskChoose'),width<=940,'area pin at '+width+'px');
      if(width>940) continue;
      await p.click('#deskChoose');
      assert(await p.evaluate(()=>document.activeElement.id==='locSearch'),'the pin opens search at '+width+'px');
      await p.keyboard.press('Escape');
      assert(await p.isHidden('#locSearch'));
      assert(await p.evaluate(()=>document.activeElement.id==='deskChoose'),'focus returns to the pin at '+width+'px');
    }
    assert.deepEqual(s.errors,[]);
  }finally{await s.context.close();}
  console.log('PASS header fits from 801 to 1024px');
}

// Exercise the served town view, including the interval between overnight SPC releases.
async function checkWeatherCorrections(start=open){
  const night=Date.parse('2026-12-23T08:45:00Z');
  const base={search:'',storage:{lsxDeskScope:'town'},now:night,maps:true,temp:30,
    hours:[[30,0,'Clear'],...Array(6).fill([30,0,"Clear"]),[30,15,"Slight Chance Light Snow"]]};
  const s=await start(config('town weather checks',base),390),p=s.page;
  try{
    await p.waitForFunction(()=>globalThis.rvMap&&globalThis.L&&document.querySelector('#dayAheadText').textContent);
    const results={};
    results.snow=[await p.innerText('#dayAhead'),await p.innerText('#glance')];

    s.change(config('mixed thunder',{...base,hours:[[60,0,'Clear'],[60,90,'Rain Showers And Slight Chance T-storms']]}));
    await p.evaluate(()=>loadForecast());
    results.thunder=[await p.innerText('#dayAhead'),await p.innerText('#glance')];

    s.change(config('alert outage',{...base,alertsDown:true}));
    await p.evaluate(()=>loadAlerts());
    results.outage=await p.innerText('#outlookCard');
    assert.match(results.outage,/Outlook/);
    assert.match(await p.innerText('#alertsCard'),/Alert updates unavailable/);

    // New Day 1 replaces old Day 2. Old Day 3 is tomorrow, not two days away.
    s.change(config('overnight rollover',{...base,townSpc:[{early:true,dn:3},{dn:6},{dn:4}]}));
    await p.evaluate(()=>Promise.all([loadAlerts(),loadSpc()]));
    results.rollover=await p.evaluate(()=>[callRisk.spc,document.querySelector('#ol-risk').innerText,
      [...document.querySelectorAll('#spc .spc-row:not(.rhead)')].map(row=>row.children[1].textContent)]);

    results.track=await p.evaluate(()=>{
      const now=Date.now(), time=new Date(Math.floor(now/1000)*1000).toISOString().replace('.000Z','+00:00');
      function distance(east,minutes){
        const geometry={type:'Polygon',coordinates:[[[-91,38], [east,38], [east,39], [-91,39], [-91,38]]]};
        const parameters={eventMotionDescription:[time+'...storm...270DEG...52KT...38.8,-90.80']};
        StormArrival.sync({scope:'here',event:'Tornado Warning',ends:now+minutes*60000,eventEnds:now+3600000,product:{geometry,properties:{parameters}}});
        let end;
        rvMap.eachLayer(layer=>{
          if(layer instanceof L.Polyline&&layer.options.dashArray==='7 6') end=layer.getLatLngs().at(-1);
        });
        return end?(end.lng+90.80)*69.17*Math.cos(38.8*Math.PI/180):0;
      }
      try{return [distance(-90.77,30),distance(-90.1,2)];}
      finally{StormArrival.sync(null);}
    });

    results.watch=await p.evaluate(async()=>{
      const original={getJSON,resolveRiskLayers,loadAlerts};
      let release;
      try{
        resolveRiskLayers=()=>Promise.resolve();
        loadAlerts=()=>{};
        getJSON=()=>new Promise(resolve=>{release=resolve;});
        loadWatchPolygons([{properties:{id:'expired',event:'Tornado Watch'}}]);
        await Promise.resolve();
        loadWatchPolygons([]);
        release({features:[{geometry:{type:'Polygon',coordinates:[[[-91,38],[-90,38],[-90,39],[-91,38]]]},
          properties:{prod_type:'Tornado Watch',ends:new Date(Date.now()+60000).toISOString()}}]});
        await new Promise(done=>setTimeout(done,0));
        return [watchFeats.length,watchKey,!!watchLayer];
      }finally{Object.assign(window,original);}
    });
    assert.deepEqual(s.errors,[]);
    assert.doesNotMatch(results.outage,/All quiet/);
    assert.match(results.thunder[0],/Storms possible/i);
    assert.match(results.thunder[0],/Precipitation chance peaks at 90%/);
    assert.match(results.thunder[1],/Chance of thunderstorms/);
    assert.match(results.snow[0],/snow possible/i);
    assert.match(results.snow[1],/Snow possible/);
    assert.doesNotMatch(results.snow[1],/Dry today/);
    assert.deepEqual(results.watch,[0,'',false]);
    const [edge,expiry]=results.track;
    assert(edge>0&&edge<=1.62&&expiry>0&&expiry<=2.03,'track stops at the warning edge and end: '+results.track);
    const [advice,summary,rows]=results.rollover;
    assert.deepEqual(advice,[3,4]);
    assert.match(summary,/Highest tomorrow/);
    assert.match(rows[0],/Marginal/);assert.match(rows[1],/Slight/);assert.match(rows[2],/Unavailable/);
    console.log('PASS alert outage, thunder wording, snow consistency, watch cancellation, warning track and overnight SPC');
  }finally{await s.context.close();}
}

async function checkDesk(start=open){
  await checkWeatherCorrections(start);
  await checkHeaderFit(start);
  await checkTownSummary(start);
  await checkFrontDay(start);
  await checkTownLead(start);
  await checkShorterPage(start);
  await checkScene(start);
  await require('./area-outlook-tests')(start);
  await checkPartialAlerts(start);
  await checkOverlap(start);
  await checkTonight(start);
  await checkRadarTransitions(start);
  await checkRadarAndTime(start);
  await checkDefault(start);
  await checkRegionStations(start);
  await checkPlanning(start);
  await checkQuietAndStorm(start);
  await require("./area-desk-tests").checkArea(start);
  for(const width of [320,390,768,1366]){
    // The trimmed recording only includes periods. Supply a known issue time for layout checks.
    const c=config('weather desk',{search:'',recorded:true,hourlyIssued:new Date(now).toISOString(),now,deskSites:require("./area-desk-tests").deskSites.map(x=>({...x,pop:5,outlook:"Sunny"})),aqi:32,uv:4,maps:true,touch:width<600});
    const session=await start(c,width), p=session.page;
    const fits=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
    try{
      assert.equal(await p.innerText('#areaTitle'),'St. Louis metro');
      assert.equal(await p.locator('#areaSites tr').count(),6);
      assert.match(await p.innerText('#areaSites'),/Chesterfield[\s\S]*Belleville/);
      if(width===1366||width===390){
        await p.waitForFunction(()=>rvMap&&document.getElementById('skyTitle').textContent==='Metro radar');
        const span=()=>p.evaluate(()=>rvMap.getBounds().getEast()-rvMap.getBounds().getWest());
        if(width===1366){
          assert(await span()>=2.4,'desktop shows the approaches on both sides of the metro');
          await p.evaluate(()=>rvMap.zoomIn(1,{animate:false}));
          assert(await span()<2.4,'manual zoom still works');
          await p.click('#metroFit');
          assert(await span()>=2.4,'Show metro restores the wider desktop framing');
        }else assert(await span()<2.4,'phone keeps the closer metro view');
      }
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
      await p.locator('#dayAheadText strong').waitFor();
      await p.evaluate(()=>document.fonts.ready);
      await fits();
      assert(await p.evaluate(()=>{
        const src=document.querySelector('.cc-observation-source').getBoundingClientRect();
        return src.right<=document.querySelector('#deskStation').getBoundingClientRect().left;
      }),'station source clear of Details');
      await p.click('#deskStation');
      assert(await p.isVisible('#current .cc-grid'));
      await p.click('#deskStation');
      await p.click('#jumpNav a[href="#h24Card"]');
      assert.equal(await p.evaluate(()=>hourlyHours),72);
      await p.click('#hourlyOptions [data-hours="24"]');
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
      // The menu: one product at a time, extras on top, and no switch for warnings.
      assert.deepEqual(await p.locator('#layerPick label').allInnerTexts(),['Reflectivity','Velocity','Precipitation type','Storm-total rain','One-hour rain','What the radar sees']);
      assert.deepEqual(await p.locator('#layerOver button').allInnerTexts(),['Radar','Satellite']);
      assert(await p.isHidden('#radarProduct'),'the menu shows one control for the product');
      assert(await p.locator('#deskLayers :is(summary,#layerPick label,button,select):visible').evaluateAll(list=>list.every(e=>e.getBoundingClientRect().height>=44)),'44px targets');
      const menu=await p.locator('#deskLayers .radar-options').boundingBox();
      assert(menu.x>=0&&menu.x+menu.width<=width,'the menu stays on screen at '+width);
      await fits();
      await p.focus('#layerPick input[value="reflectivity"]');
      await p.keyboard.press('ArrowDown');
      assert.equal(await p.evaluate(()=>radarView.product),'velocity');
      assert(await p.evaluate(()=>deskLayers.open),'arrow keys leave the menu open');
      assert(await p.isHidden('.radar-sources'));
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(()=>document.activeElement.parentElement.id),'deskLayers');
      await p.click('#deskLayers summary');
      await p.click('#layerPick label:has([value="type"])');
      await p.waitForFunction(()=>!deskLayers.open);
      assert.equal(await p.innerText('#skyTitle'),'Precipitation type');
      assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.lsxRadarView_v1)),{source:'regional',product:'type'});
      await p.click('#deskLayers summary');
      await p.click('#layerPick label:has([value="reflectivity"])');
      assert.equal(await p.evaluate(()=>radarView.source),'klsx','reflectivity returns to the source it had');
      assert.equal(await p.innerText('#skyTitle'),'Local radar');
      await p.waitForFunction(()=>!deskLayers.open);
      await p.click('#deskLayers summary');
      await p.click('#layerPick label:has([value="velocity"])');
      await p.waitForFunction(()=>!deskLayers.open);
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
      assert(await p.isVisible('#dayAhead'));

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
      await p.waitForSelector('#dayAhead',{state:'hidden'});
      assert(await p.isVisible('#jumpNav a[href="#h24Card"]'));
      assert.deepEqual(session.errors,[]);
      console.log('PASS weather desk '+width);
    }finally{await session.context.close();}
  }
}
module.exports=checkDesk;
module.exports.checkTownLead=checkTownLead;
if(require.main===module)(async()=>{
  const browser=await require('playwright').chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader']});
  setBrowser(browser);
  try{await checkDesk();}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
module.exports.checkQuietAndStorm=checkQuietAndStorm;
module.exports.checkWeatherCorrections=checkWeatherCorrections;
