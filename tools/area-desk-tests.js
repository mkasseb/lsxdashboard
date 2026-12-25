'use strict';
const assert=require('node:assert/strict');
const {default:AxeBuilder}=require('@axe-core/playwright');
const {config,alert}=require('./weather-stress-tests');
const now=Date.parse(require('./fixtures/weather/lsx-recorded.json').recordedAt);
const deskSites=[
  ['KUIN','39.94,-91.19',58,64,'Cloudy','Rain And Snow',60],
  ['KCOU','38.82,-92.22',61,72,'Clear','Sunny',2],
  ['KSTL','38.75,-90.37',65,74,'Fair','Sunny',null],
  ['KSLO','38.64,-88.96',62,70,'Fair','Partly Cloudy',10],
  ['KFAM','37.76,-90.43',68,79,'Clear','Sunny']
].map(([station,point,temp,next,condition,outlook,pop=0],i)=>({station,point,grid:(10+i)+',25',temp,next,condition,outlook,pop}));

function bulletin(area,zone,x,y,minutes){
  const f=alert('Severe Thunderstorm Warning',now);
  f.id+='-'+zone;
  f.geometry.coordinates=[[[x,y],[x+.18,y],[x+.18,y+.12],[x,y+.12],[x,y]]];
  Object.assign(f.properties,{id:f.id,areaDesc:area,affectedZones:['https://api.weather.gov/zones/county/'+zone],
    ends:new Date(now+minutes*60000).toISOString(),expires:new Date(now+100*60000).toISOString()});
  return f;
}
function disjoint(){
  const west=bulletin('Boone','MOC019',-92.4,38.92,30);
  const east=bulletin('Marion','ILC121',-89.05,38.6,90);
  east.properties.senderName='NWS backup office';
  const outside=bulletin('Jackson','MOC095',-94.5,39,50);
  return [west,east,outside];
}
async function checkWarningPriority(start){
  const local=alert('Severe Thunderstorm Warning',now);
  const c=config('regional warning priority',{search:'',recorded:true,now,deskSites,
    alerts:[disjoint()[0],local]});
  const s=await start(c,390), p=s.page;
  const rows=p.locator('#areaAlerts .area-event');
  const nav=p.locator('#jumpNav a[href="#alertsCard"]');
  const load=async alerts=>{
    s.change({...c,alerts});
    await p.evaluate(()=>loadAlerts());
  };
  try{
    await p.click('#areaSwitch');
    await p.waitForSelector('#activeBar');
    assert(await p.isVisible('#areaAlerts'));
    assert.match(await rows.first().innerText(),/Includes Lake St. Louis, MO/);
    assert.match(await rows.first().locator('summary').innerText(),/NWS instructions/);
    assert.doesNotMatch(await p.innerText('#activeBar'),/polygon|storm layout/i);
    assert.equal(await rows.last().locator('.area-hit').count(),0);
    assert.equal(await nav.innerText(),'Warning');
    await nav.hover();
    assert.equal(await nav.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
    assert.equal(await nav.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(173, 35, 53)');
    await p.click('#townButton');
    assert(await p.isVisible('#activeBar'));
    await p.click('#areaButton');
    const zone=alert('Flash Flood Warning',now);
    zone.geometry=null;
    await load([disjoint()[0],zone]);
    assert.match(await rows.first().innerText(),/Includes Lake St. Louis, MO/);
    assert.equal(await nav.innerText(),'Warning');

    const events=()=>rows.locator('strong').allTextContents();
    await load([alert('Flood Warning',now),alert('Tornado Warning',now,true)]);
    assert.deepEqual(await events(),['Tornado Warning','Flood Warning']);
    assert.match(await rows.last().innerText(),/Includes Lake St. Louis/);
    await load([alert('Severe Thunderstorm Watch',now,true),alert('Tornado Watch',now),
      alert('Severe Thunderstorm Warning',now,true)]);
    assert.deepEqual(await events(),['Severe Thunderstorm Warning','Tornado Watch','Severe Thunderstorm Watch']);
    assert.match(await rows.nth(1).innerText(),/Includes Lake St. Louis/);
    assert.equal(await nav.innerText(),'Alerts');

    // The town can already have verified evidence when the regional response
    // is incomplete. Neither controller may clear the other's warning.
    await p.click('#townButton');
    await p.evaluate(f=>{
      AreaDesk.receiveAlerts({features:[],pagination:{next:'more'}});
      renderAlertsData({features:[f]});
      applyActiveMode();
    },local);
    assert(await p.evaluate(()=>AreaDesk.uncertain()&&!AreaDesk.warning()&&activeState.warning?.scope==='here'));
    assert.equal(await nav.innerText(),'Warning');
    await p.evaluate(()=>AreaDesk.renderAlerts());
    assert.equal(await nav.innerText(),'Warning');
    assert(await p.isVisible('#stormCountdown'));
    await p.click('#areaButton');
    assert.doesNotMatch(await p.innerText('#areaAlerts'),/No active|all clear/i);

    const mixed=['Flood Warning','Wind Advisory','Dense Fog Advisory','Heat Advisory','Tornado Watch','Severe Thunderstorm Watch']
      .map(event=>alert(event,now,true));
    await load(mixed);
    assert.equal(await nav.innerText(),'Alerts');
    assert.deepEqual(await p.locator('#areaAlerts > .area-event strong').allTextContents(),
      ['Tornado Watch','Severe Thunderstorm Watch','Flood Warning']);
    assert.equal(await p.locator('#areaOtherAlerts .area-event').count(),3);
    assert(await p.isVisible('#areaAlerts .area-event:has-text("Tornado Watch") summary'));

    const edge=disjoint()[1];
    edge.geometry.coordinates=[[[-89.01,38.45],[-88.40,38.45],[-88.40,38.70],[-89.01,38.70],[-89.01,38.45]]];
    Object.assign(edge.properties,{areaDesc:'Marion; Wayne',geocode:{UGC:['ILC121','ILC191']},
      affectedZones:['ILC121','ILC191'].map(id=>'https://api.weather.gov/zones/county/'+id),senderName:'NWS Paducah KY'});
    await load([edge]);
    assert.equal(await nav.innerText(),'Alerts','an away warning does not turn the local nav red');
    const summary=await rows.locator('summary').innerText();
    assert.match(summary,/Marion, IL/);
    assert.doesNotMatch(summary,/Wayne/);
    assert.match(summary,/Issued by NWS Paducah KY/);
    await rows.locator('summary').click();
    assert.match(await rows.innerText(),/Marion; Wayne/,'the expanded bulletin retains the original area');
    const night=now+12*3600000;
    await p.clock.setSystemTime(new Date(night));
    s.change({...c,now:night});
    await p.evaluate(()=>AreaDesk.refresh(true));
    await p.waitForFunction(()=>document.querySelector('#areaTarget').textContent==="Tonight's low");
    assert.match(await p.locator('#areaSites tr').first().innerText(),/64° Tonight.s low/);
    assert.deepEqual(s.errors,[]);
    console.log('PASS covering polygon and zone, alert tiers and cross-office coverage');
  }finally{await s.context.close();}
}
async function checkWarmAfternoon(start){
  const stations=deskSites.map((s,i)=>({...s,temp:63,next:61,pop:2,condition:'Clear',outlook:'Sunny',night:{temp:45,pop:2,condition:"Clear"},gust:i?20:32}));
  const c=config('observation above high',{search:'',now,temp:63,dayHigh:61,deskSites:stations});
  const s=await start(c,390), p=s.page;
  try{
    await p.click('#areaSwitch');
    await p.waitForFunction(()=>document.querySelector('#areaDataNote').textContent.includes('below 10%'));
    assert.match(await p.innerText('#areaNow'),/63°.*Clear/);
    assert.match(await p.innerText('#areaGust'),/20–32 mph/);
    assert.equal(await p.locator('#areaSites tr').filter({hasText:"45° Tonight's low"}).count(),5);
    assert.doesNotMatch(await p.innerText('#areaSites'),/61°|10%/);
    assert.equal(await p.locator('#areaDays .area-strip > div').count(),5);
    assert.equal(await p.locator('#areaDays img').first().getAttribute('alt'),'Sunny');
    for(const [pop,icon] of [[8,'Sunny'],[29,'Sunny'],[30,'Chance T-storms']]){
      s.change({...c,deskSites:stations.map(x=>({...x,night:{temp:45,pop,condition:pop<30?'Mostly Clear':'Chance T-storms'}}))});
      await p.evaluate(()=>AreaDesk.refresh(true));
      await p.waitForFunction(()=>!document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
      assert.equal(await p.locator('#areaDays img').first().getAttribute('alt'),icon);
    }
    assert.match(await p.innerText('#townForecast'),/63°/);
    s.change({...c,deskSites:stations.map(x=>({...x,temp:59}))});
    await p.evaluate(()=>AreaDesk.refresh(true));
    await p.waitForFunction(()=>document.querySelector('#areaNow').textContent.includes('59°'));
    assert.match(await p.innerText('#areaSites'),/45° Tonight.s low/);
    await p.click('#townForecast');
    assert.match(await p.innerText('#ccToday'),/high tomorrow/i);
    await p.click('#areaButton');
    const late=now+8*3600000;
    await p.clock.setSystemTime(new Date(late));
    s.change({...c,now:late,temp:59,deskSites:stations.map(x=>({...x,temp:59,night:{temp:44,pop:94,condition:'Rain'}}))});
    await p.reload();
    await p.waitForFunction(()=>document.querySelector('#areaSites').textContent.includes('44°'));
    assert.match(await p.innerText('#areaSites'),/59°[\s\S]*44° Tonight.s low/);
    assert.match(await p.innerText('#areaDays'),/94%/);
    assert.equal(await p.locator('#areaDays img').first().getAttribute('alt'),'Rain');
    await p.click('#townButton');
    await p.waitForFunction(()=>document.querySelector('#ccToday')?.textContent.includes('high tomorrow'));
    assert.deepEqual(s.errors,[]);
    console.log('PASS regional and town highs, five-day outlook, gusts and low precipitation chances');
  }finally{await s.context.close();}
}
// NWS reissues a warning under a new alert ID with each update.
function update(f,version,minutes,vtec){
  const next=structuredClone(f), code='/O.'+(version>1?'CON':'NEW')+'.KLSX.SV.W.'+vtec+'.000000T0000Z-261001T0000Z/';
  next.id=f.id+'.v'+version;
  Object.assign(next.properties,{id:next.id,parameters:{VTEC:[code]},ends:new Date(now+minutes*60000).toISOString()});
  return next;
}
async function checkWarningUpdates(start){
  const [west,east,outside]=disjoint();
  const morgan=bulletin('Morgan','MOC141',-93.0,38.4,60);
  const c=config('warning updates',{search:'',now,recorded:true,deskSites,maps:true,alerts:[update(west,1,30,'0101'),update(east,1,60,'0102')]});
  for(const width of [1366,390]){
    const s=await start(c,width), p=s.page;
    const rows=p.locator('#areaAlerts .area-event'), news=()=>p.textContent('#areaAlertNews');
    const load=async alerts=>{s.change({...c,alerts});await p.evaluate(()=>loadAlerts());};
    const view=()=>p.evaluate(()=>[rvMap.getZoom(),rvMap.getCenter().lat.toFixed(1),rvMap.getCenter().lng.toFixed(1)].join());
    const explore=()=>p.evaluate(()=>rvMap.setView([39.9,-91.3],10,{animate:false}));
    try{
      await p.waitForFunction(()=>rvMap&&document.querySelectorAll('#areaAlerts .area-event').length===2);
      assert.match(await news(),/Severe Thunderstorm Warning, Boone, MO/);
      await rows.first().locator('summary').click();
      await explore();
      // The update keeps the open details and the reader's view. Its new end time is announced.
      await load([update(west,2,45,'0101'),update(east,1,60,'0102')]);
      const boone=rows.filter({hasText:'Boone, MO'}), marion=rows.filter({hasText:'Marion, IL'});
      assert(await boone.evaluate(d=>d.open),'an updated warning stays open');
      assert(await marion.evaluate(d=>!d.open));
      assert.equal(await view(),'10,39.9,-91.3');
      assert.match(await news(),/^Updated: Severe Thunderstorm Warning, Boone, MO\. Until (?:Wed )?8:49\sAM/);
      // An identical check changes only the time.
      const changes=await p.evaluate(async()=>{
        let n=0;
        const watch=new MutationObserver(list=>{n+=list.length;}), rowsBefore=[...document.querySelectorAll('#areaAlerts .area-event')];
        watch.observe(document.getElementById('areaAlertNews'),{childList:true,subtree:true,characterData:true});
        await loadAlerts();await Promise.resolve();
        return {n,same:rowsBefore.every(el=>el.isConnected),live:document.querySelector('#areaAlerts').closest('[aria-live]')!==null};
      });
      assert.deepEqual(changes,{n:0,same:true,live:false},'an unchanged list is neither rebuilt nor announced');
      await p.clock.setSystemTime(new Date(now+60000));
      s.change({...c,now:now+60000,alerts:[update(west,2,45,'0101'),update(east,1,60,'0102')]});
      await p.evaluate(()=>loadAlerts());
      assert.match(await p.innerText('#areaAlerts .area-status'),/Checked 8:05\sAM/);
      // References identify an update too, and one ended warning leaves the view alone.
      const third=update(west,3,50,'0999');
      third.properties.parameters={};
      third.properties.references=[{'@id':'https://api.weather.gov/alerts/'+west.id+'.v2',identifier:west.id+'.v2'}];
      await load([third]);
      assert(await rows.first().evaluate(d=>d.open));
      assert.equal(await view(),'10,39.9,-91.3');
      assert.match(await news(),/Ended: Severe Thunderstorm Warning, Marion, IL/);
      // A partial list cannot show the old and new versions together.
      const fourth=update(third,4,55,'0101');
      fourth.properties.references=[{identifier:third.id}];
      s.change({...c,alerts:[fourth,{type:'Feature',properties:{}}]});
      await p.evaluate(()=>loadAlerts().catch(()=>{}));
      assert.equal(await rows.count(),1);
      // A different warning for the same county is new.
      await load([third,update(west,5,60,'0103')]);
      assert.equal(await rows.count(),2);
      assert.notEqual(await view(),'10,39.9,-91.3','a new warning reframes the map');
      // The map outlines a warning beyond the border. The list and storm mode ignore it.
      await load([morgan,outside]);
      assert.equal(await rows.count(),0);
      assert.match(await p.innerText('#areaAlerts'),/No active NWS alerts/);
      assert.equal(await p.evaluate(()=>warnLayer.getLayers().length),2);
      assert(await p.evaluate(()=>!activeState.active));
      s.change({...c,alertsDown:true});
      await p.evaluate(()=>loadAlerts());
      assert.equal(await p.evaluate(()=>warnLayer?.getLayers().length),2,'an outage keeps unexpired outlines');
      await p.clock.setSystemTime(new Date(now+101*60000));
      await p.evaluate(()=>tickCountdowns());
      assert(await p.evaluate(()=>!warnLayer),'expired outlines are removed');
      // Page content can resize the map without recentering it.
      await explore();
      await p.evaluate(async()=>{
        const el=document.getElementById('radar');
        el.style.height=el.clientHeight+180+'px';el.style.maxHeight='none';
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(done,50))));
      });
      assert.equal(await view(),'10,39.9,-91.3','a resize preserves a manual view');
      await p.click('#metroFit').catch(()=>p.click('#areaFit'));
      assert.notEqual(await view(),'10,39.9,-91.3');
      assert.deepEqual(s.errors,[]);
    }finally{await s.context.close();}
  }
  console.log('PASS warning updates, nearby outlines, announcements and manual radar views');
}
async function checkNearbyWatch(start){
  // Watches have no shape in the alert feed. The NWS map service supplies their counties.
  const watch=(event,area,zone)=>{
    const f=bulletin(area,zone,0,0,90);
    f.id='urn:'+event+zone;f.geometry=null;
    Object.assign(f.properties,{id:f.id,event});
    return f;
  };
  const county=(prod_type,x,y,minutes=90)=>({type:'Feature',properties:{prod_type,ends:new Date(now+minutes*60000).toISOString()},
    geometry:{type:'Polygon',coordinates:[[[x,y],[x+.4,y],[x+.4,y+.4],[x,y+.4],[x,y]]]}});
  const west=watch('Tornado Watch','Morgan','MOC141'), inside=watch('Severe Thunderstorm Watch','Boone','MOC019');
  const c=config('nearby watch',{search:'',now,recorded:true,deskSites,maps:true});
  for(const width of [1366,320]){
    const s=await start(c,width), p=s.page;
    let counties=[county('Tornado Watch',-93.1,38.2),county('Severe Thunderstorm Watch',-92.4,38.8)];
    await s.context.route(u=>/watch_warn_adv/.test(u.pathname)&&/phenom IN/.test(decodeURIComponent(u.search.replace(/\+/g,' '))),
      route=>route.fulfill({json:{type:'FeatureCollection',features:counties}}));
    const load=async alerts=>{s.change({...c,alerts});await p.evaluate(()=>loadAlerts());};
    const drawn=()=>p.evaluate(()=>watchLayer?watchLayer.getLayers().map(l=>l.feature.properties.prod_type):[]);
    const tip=i=>p.evaluate(i=>watchLayer.getLayers()[i].getTooltip().getContent(),i);
    const preset=()=>p.evaluate(()=>['metroFit','areaFit'].map(id=>document.getElementById(id).getAttribute('aria-pressed')).join()), key=p.locator('#rsWarnKey');
    try{
      await p.waitForFunction(()=>rvMap);
      assert.equal(await preset(),'true,false');
      await load([west]);
      await p.waitForFunction(()=>watchLayer);
      assert.deepEqual(await drawn(),['Tornado Watch'],'only watch types in the alert feed are drawn');
      assert.match(await tip(0),/outside the St. Louis forecast area/);
      assert.match(await key.innerText(),/Tornado Watch · outside area/);
      assert.match(await p.innerText('#areaAlerts'),/No active NWS alerts/);
      assert(await p.evaluate(()=>!activeState.active));
      assert.equal(await preset(),'true,false','a watch elsewhere does not move the map');
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      // A failed check keeps the verified watch until it ends.
      s.change({...c,alertsDown:true});
      await p.evaluate(()=>loadAlerts());
      assert.deepEqual(await drawn(),['Tornado Watch']);
      // A watch inside the area is listed and keeps its link to the bulletin.
      await load([west,inside]);
      await p.waitForFunction(()=>watchLayer?.getLayers().length===2);
      assert.match(await tip(1),/tap for details/);
      assert.match(await tip(0),/outside/);
      assert.equal(await p.locator('#areaAlerts .area-event').count(),1);
      await load([]);
      assert.deepEqual(await drawn(),[],'a cancelled watch is cleared');
      assert.equal(await key.innerText(),'');
      await load([west]);
      await p.waitForFunction(()=>watchLayer);
      s.change({...c,alertsDown:true});
      await p.evaluate(()=>loadAlerts());
      await p.clock.setSystemTime(new Date(now+91*60000));
      await p.evaluate(()=>tickCountdowns());
      assert.deepEqual(await drawn(),[],'an ended watch is cleared without a new check');
      assert.deepEqual(s.errors,[]);
    }finally{await s.context.close();}
  }
  console.log('PASS storm watches beyond the forecast area');
}
async function checkArea(start){
  await checkNearbyWatch(start);
  await checkWarningUpdates(start);
  await checkWarmAfternoon(start);
  await checkWarningPriority(start);
  const c=config('disjoint warnings',{search:'',now,touch:true,recorded:true,deskSites,maps:true,mapTilesDown:true,alerts:disjoint()});
  const s=await start(c,390), p=s.page;
  try{
    await p.setViewportSize({width:390,height:844});
    await p.click('#areaSwitch');
    await p.waitForFunction(()=>rvMap&&radarDown());
    await p.waitForFunction(()=>document.querySelector('#areaSites').textContent.includes('79°'));
    const alerts=p.locator('#areaAlerts .area-event'), story=p.locator('#areaMessages');
    assert.equal(await alerts.count(),2);
    assert.match(await alerts.first().innerText(),/Boone, MO[\s\S]*8:34\sAM\sCT/);
    assert.match(await alerts.last().innerText(),/Marion, IL[\s\S]*9:34\sAM\sCT/);
    assert(await alerts.evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().top>0&&el.getBoundingClientRect().bottom<innerHeight-70)));
    assert.match(await p.innerText('#radarTime'),/unavailable/i);
    assert(await p.evaluate(()=>!activeState.active&&LsxBoundary.ring.every(([x,y])=>rvMap.getBounds().contains([y,x]))));
    await p.evaluate(()=>warnLayer.getLayers().find(l=>l.feature.properties.areaDesc==='Marion').fire('click'));
    assert(await alerts.last().evaluate(d=>d.open));
    assert(await alerts.first().evaluate(d=>!d.open));
    await alerts.last().locator('summary').click();
    const copy=await story.innerText(), range=await p.innerText('#areaRange');
    assert.match(copy,/Dry weather/);
    assert.match(copy,/Light rain/);
    assert.equal(await story.locator('details').count(),0);
    assert.match(range,/Coolest Quincy 58°/);
    assert.match(range,/Warmest Farmington 68°/);
    assert.equal(await p.innerText('#areaTarget'),"Today's high");
    assert.match(await p.locator('#areaSites tr').first().innerText(),/64° high[\s\S]*60% precip.[\s\S]*Rain And Snow/);
    const forecastCells=p.locator('#areaSites td:last-child');
    assert.match(await forecastCells.nth(1).innerText(),/<10% precip/);
    assert.match(await forecastCells.nth(2).innerText(),/Chance unavailable/);
    assert.match(await forecastCells.nth(3).innerText(),/10% precip/);
    assert.match(range,/Farmington 79°/);
    await p.evaluate(()=>setLocation({name:'Chesterfield, MO',station:'KSUS',lat:38.65,lon:-90.55,precision:'representative'},{url:false}));
    await p.waitForFunction(()=>snapSafeSeq===locSeq);
    assert.equal(await story.innerText(),copy);
    assert.equal(await p.innerText('#areaRange'),range);
    assert.equal(await alerts.count(),2);

    // A bad refresh cannot silently present the previous observation as
    // part of a complete regional snapshot or use a stale forecast extreme.
    const quincy=p.locator('#areaSites [data-station=KUIN]');
    const farmington=p.locator('#areaSites [data-station=KFAM]');
    s.change({...c,deskSites:deskSites.map(x=>x.station==='KUIN'?{...x,observedStation:'KSTL'}:
      x.station==='KFAM'?{...x,staleForecast:true}:x)});
    await p.evaluate(()=>AreaDesk.refresh(true));
    await p.waitForFunction(()=>!document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
    assert.equal(await quincy.locator('td').first().innerText(),'No recent report','wrong station removes the old observation');
    assert.equal(await farmington.locator('td').last().innerText(),'Unavailable','stale forecast is not a regional sample');
    assert.doesNotMatch(await p.innerText('#areaNow'),/of 5 stations/);
    assert.match(await p.innerText('#areaDataNote'),/4 of 5 stations reporting/);
    const partial=p.locator('#areaRange > div');
    assert.match(await partial.first().innerText(),/4 of 5 stations/);
    assert.match(await partial.last().innerText(),/4 of 5 stations/);
    assert.doesNotMatch(await partial.first().innerText(),/Quincy 58°/);
    assert.doesNotMatch(await partial.last().innerText(),/Farmington 79°/);
    // The sample count appears only during partial coverage. The panel
    // is light in light mode and navy in dark mode, and the text must read on both.
    for(const theme of ['light','dark']){
      await p.evaluate(t=>applyTheme(t),theme);
      const audit=await new AxeBuilder({page:p}).include('#areaRange').withRules(['color-contrast']).analyze();
      assert.deepEqual(audit.violations,[],theme+' theme station coverage contrast');
    }
    s.change(c);
    await p.evaluate(()=>AreaDesk.refresh(true));
    await p.waitForFunction(()=>!document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
    assert.equal(await p.innerText('#areaRange'),range);
    const pair=disjoint();
    pair[0].properties.ends=new Date(now-1000).toISOString();
    s.change({...c,alerts:pair});
    await p.evaluate(()=>loadAlerts());
    assert.equal(await alerts.count(),1);
    assert.match(await alerts.innerText(),/Marion, IL/);
    assert.doesNotMatch(await p.innerText('#areaAlerts'),/Boone/);
    s.change({...c,alertsDown:true});
    await p.evaluate(()=>loadAlerts());
    assert.match(await p.innerText('#areaAlerts'),/unavailable[\s\S]*Marion, IL/);
    assert(await p.evaluate(()=>{
      const note=document.getElementById('radarAlertNote').getBoundingClientRect();
      const fit=document.getElementById('areaFit').getBoundingClientRect();
      return note.height>0&&fit.height>0&&note.bottom<=fit.top;
    }),'outage notice stays clear of the area control');
    await p.clock.fastForward(101*60000);
    await p.evaluate(()=>tickCountdowns());
    assert.equal(await alerts.count(),0);
    assert.doesNotMatch(await p.innerText('#areaAlerts'),/No active|all clear/i);
    assert.match(await p.innerText('#areaAlerts'),/unavailable/);
    // A successful response can replay a bulletin past its CAP expiry
    // while the event itself still runs. It does not verify an all-clear.
    const replay=disjoint()[0];
    replay.properties.ends=new Date(now+180*60000).toISOString();
    s.change({...c,alerts:[replay]});
    await p.evaluate(()=>loadAlerts());
    assert.equal(await alerts.count(),0);
    assert.doesNotMatch(await p.innerText('#areaAlerts'),/No active|all clear/i);
    assert.match(await p.innerText('#areaAlerts'),/unverified|unavailable/);
    const zone=disjoint()[0];
    zone.geometry=null;
    zone.properties.ends=new Date(now+200*60000).toISOString();
    zone.properties.expires=zone.properties.ends;
    zone.properties.senderName='Another office';
    s.change({...c,alerts:[zone]});
    await p.evaluate(()=>loadAlerts());
    assert.match(await alerts.innerText(),/Boone, MO/);
    s.change({...c,alerts:[]});
    await p.evaluate(()=>loadAlerts());
    assert.match(await p.innerText('#areaAlerts'),/No active/);
    await p.evaluate(()=>{feedChecks.alerts.successAt=Date.now()-FEEDS.alerts.age-1;freshnessCheck();});
    assert.match(await p.innerText('#areaAlerts'),/unavailable/);
    assert.doesNotMatch(await p.innerText('#areaAlerts'),/No active/);
    const upcoming=alert('Severe Thunderstorm Warning',now);
    const justNow=await p.evaluate(()=>Date.now());
    upcoming.properties.onset=new Date(justNow+30000).toISOString();
    upcoming.properties.ends=new Date(justNow+600000).toISOString();
    upcoming.properties.expires=upcoming.properties.ends;
    s.change({...c,alerts:[upcoming]});
    await p.evaluate(()=>loadAlerts());
    const nav=p.locator('#jumpNav a[href="#alertsCard"]');
    assert.match(await alerts.innerText(),/Starts/);
    assert.equal(await nav.innerText(),'Alerts');
    const summary=alerts.locator('summary');
    await summary.press('Enter');
    assert(await alerts.evaluate(d=>d.open));
    await p.clock.setSystemTime(new Date(justNow+31000));
    await p.evaluate(()=>tickCountdowns());
    assert.doesNotMatch(await alerts.innerText(),/Starts/);
    assert.equal(await nav.innerText(),'Warning');
    assert(await alerts.evaluate(d=>d.open),'the same warning remains expanded at onset');
    assert(await summary.evaluate(el=>el===document.activeElement),'keyboard focus stays on the same warning');
    const source=alerts.locator('a');
    await source.focus();
    s.change({...c,alertsDown:true});
    await p.evaluate(()=>loadAlerts());
    assert(await alerts.evaluate(d=>d.open),'open warning stays open after an outage');
    assert(await source.evaluate(el=>el===document.activeElement),'focus stays on the warning’s source link');
    s.change({...c,alerts:[]});
    await p.evaluate(()=>loadAlerts());
    assert.equal(await alerts.count(),0);
    assert(await p.locator('#areaAlerts .area-status').evaluate(el=>el===document.activeElement),'if a focused warning is removed, focus stays in regional alerts');
    assert.deepEqual(s.errors,[]);
    console.log('PASS LSX independent warnings, town change, radar failure and lost verification');
  }finally{await s.context.close();}
}
module.exports={checkArea,disjoint,deskSites};
