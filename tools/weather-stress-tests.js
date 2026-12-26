#!/usr/bin/env node
'use strict';

// Browser integration tests: serve the unchanged dashboard and intercept its real fetches.
// Weather extremes are synthetic NWS/ArcGIS-shaped scenarios, not historical observations.
// The recorded LSX case replays the source responses and retrieval time in fixtures/weather.
// Requires Playwright and a Chromium executable; no npm dependency is added to the dashboard.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const playwright = require('playwright');
const browserName=process.env.WEATHER_BROWSER||'chromium';
const root = path.join(__dirname, '..');
const {html, assets} = require('./source');
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/weather/lsx-recorded.json'), 'utf8'));
const H = 3600000;
const base = Date.parse('2026-09-30T18:00:00Z');
const chicago = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Chicago', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'});
const clone = x => JSON.parse(JSON.stringify(x));
function stamp(ms) {
  const wall = chicago.format(new Date(ms)).replace(' ', 'T');
  const offset = (Date.parse(wall+'Z')-ms)/60000;
  return wall+(offset<0?'-':'+')+String(Math.abs(offset)/60).padStart(2,'0')+':00';
}
const utcStamp=t=>new Date(t).toISOString().replace(/[-:TZ]/g,'').slice(0,12);
function attrs(now, day, issueOffset=0) {
  const d=new Date(now);
  let start=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12);
  if(start>now) start-=24*H;
  start+=(day-1)*24*H;
  return {valid:utcStamp(start),expire:utcStamp(start+24*H),issue:utcStamp(now-H+issueOffset)};
}
function layer(now, periods, unit='wmoUnit:mm') {
  return {uom:unit,values:periods.map(([start,duration,value])=>({validTime:new Date(now+start*H).toISOString()+'/PT'+duration+'H',value}))};
}
function config(name, extra={}) {
  const now=extra.now||base;
  return {name,now,qpf:[[0,96,0]],snow:[[0,96,0]],ice:[[0,96,0]],gusts:[[0,96,32.18688]],temp:72,pop:0,wind:'5 to 10 mph',condition:'Sunny',alerts:[],probabilities:[[0,0,0],[0,0,0]],...extra};
}
function feeds(c, id='0') {
  const now=c.now, start=Math.floor(now/H)*H;
  const periods=Array.from({length:168},(_,i)=>{
    const time=start+i*H, hour=Number(stamp(time).slice(11,13));
    return {number:i+1,name:'',startTime:stamp(time),endTime:stamp(time+H),isDaytime:hour>=7&&hour<19,temperature:c.temp+(c.wave?Math.round(Math.sin(i/6)*c.wave):0),temperatureUnit:'F',temperatureTrend:null,probabilityOfPrecipitation:{unitCode:'wmoUnit:percent',value:c.pop},dewpoint:{unitCode:'wmoUnit:degC',value:10},relativeHumidity:{unitCode:'wmoUnit:percent',value:c.rh===undefined?80:c.rh},windSpeed:c.wind,windDirection:'SW',icon:'',shortForecast:c.condition,detailedForecast:''};
  });
  if(c.transition)periods.forEach((p,i)=>{p.temperature=29+Math.min(i,6);p.shortForecast=i<3?'Sleet And Freezing Rain':i<6?'Rain And Snow':'Rain';});
  if(c.delayedRain)periods.forEach((p,i)=>{p.probabilityOfPrecipitation.value=i>=6&&i<12?80:0;p.shortForecast=i>=6&&i<12?'Rain':'Sunny';});
  // [temperature, chance, wording, wind] for the first hours, starting with the current one.
  if(c.hours)c.hours.forEach(([temperature,value,shortForecast,windSpeed],i)=>Object.assign(periods[i],{temperature,shortForecast,windSpeed:windSpeed||c.wind,probabilityOfPrecipitation:{unitCode:'wmoUnit:percent',value}}));
  if(c.missingHourly) { periods[4].temperature=null; periods[10].probabilityOfPrecipitation.value=null; }
  const daily=Array.from({length:14},(_,i)=>{
    const p=clone(periods[i*12]);p.name=i===0?'Today':i%2?'Tonight':'Thursday';p.detailedForecast='Scenario '+c.name;p.endTime=stamp(start+(i+1)*12*H);return p;
  });
  if(c.dayHigh!=null)daily[0].temperature=c.dayHigh;
  if(c.extendedSample){
    const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const high=[58,63,46,48,48,49,54], low=[50,32,25,25,29,30,35];
    daily.forEach((p,i)=>{
      const day=i>>1, name=days[new Date(p.startTime.slice(0,10)+'T12:00:00Z').getUTCDay()];
      p.name=i===0?'Today':i===1?'Tonight':name+(i%2?' Night':'');
      p.temperature=(i%2?low:high)[day];
      p.shortForecast=['Cloudy','Rain','Sunny','Sunny','Sunny','Mostly Sunny','Sunny'][day];
      p.probabilityOfPrecipitation.value=[100,90,0,0,0,0,0][day];
    });
  }
  if(c.weekRain){daily[6].name='Saturday';daily[6].shortForecast='Thunderstorms';daily[6].probabilityOfPrecipitation.value=80;}
  if(c.hourlyGap) periods.splice(6,1);
  if(c.leadingGap)periods.splice(0,4);
  if(c.hourlyExpired)periods.forEach(p=>{p.startTime=stamp(Date.parse(p.startTime)-8*24*H);p.endTime=stamp(Date.parse(p.endTime)-8*24*H);});
  return {
    points:{properties:{forecast:'https://api.weather.gov/gridpoints/LSX/'+id+'/forecast',forecastHourly:'https://api.weather.gov/gridpoints/LSX/'+id+'/forecast/hourly',forecastGridData:'https://api.weather.gov/gridpoints/LSX/'+id,observationStations:'https://api.weather.gov/gridpoints/LSX/'+id+'/stations',county:'https://api.weather.gov/zones/county/MOC183',forecastZone:'https://api.weather.gov/zones/forecast/MOZ052',fireWeatherZone:'https://api.weather.gov/zones/fire/MOZ052',timeZone:'America/Chicago',cwa:'LSX',relativeLocation:{properties:{city:'Lake St. Louis',state:'MO'},geometry:{type:'Point',coordinates:[-90.79,38.8]}}}},
    hourly:{properties:{updateTime:new Date(now-H).toISOString(),periods}},daily:{properties:{updateTime:new Date(now-H).toISOString(),periods:daily}},
    grid:{properties:{updateTime:new Date(now-H).toISOString(),quantitativePrecipitation:layer(now,c.qpf,c.unit),snowfallAmount:layer(now,c.snow,c.unit),iceAccumulation:layer(now,c.ice,c.unit),windGust:layer(now,c.gusts,'wmoUnit:km_h-1')}},
    observation:{properties:{timestamp:new Date(now+(c.futureObservation?H:c.staleObservation?-3*H:-5*60000)).toISOString(),temperature:{value:(c.temp-32)*5/9},dewpoint:{value:10},relativeHumidity:{value:80},windSpeed:{value:16.1},windDirection:{value:225},windGust:{value:null},...c.observedWind,barometricPressure:{value:101325},visibility:{value:16093},textDescription:c.condition}}
  };
}
function alert(event, now, away=false) {
  return {id:'urn:scenario:'+event,type:'Feature',geometry:{type:'Polygon',coordinates:[away?[[-89,38],[-88,38],[-88,39],[-89,39],[-89,38]]:[[-91.2,38.2],[-90,38.2],[-90,39.4],[-91.2,39.4],[-91.2,38.2]]]},properties:{id:'urn:scenario:'+event,event,severity:event==='Tornado Warning'?'Extreme':event.includes('Advisory')?'Moderate':'Severe',urgency:'Immediate',certainty:'Observed',senderName:'NWS St Louis MO',sent:new Date(now-600000).toISOString(),effective:new Date(now-600000).toISOString(),onset:new Date(now-600000).toISOString(),expires:new Date(now+H).toISOString(),ends:new Date(now+H).toISOString(),areaDesc:away?'Madison':'St. Charles',affectedZones:['https://api.weather.gov/zones/county/'+(away?'ILC119':'MOC183')],headline:event+' issued for scenario testing',description:'Scenario weather hazard.',instruction:'Move to a safe location.',parameters:{NWSheadline:[event]}}};
}
/* RFC QPE identify: a footprint (reference time) and an image (value) per window, as the service answers. */
function rainBody(c){
  const fmt=t=>{const d=new Date(t),h=d.getUTCHours();return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+'/'+d.getUTCFullYear()+' '+((h%12)||12)+':'+String(d.getUTCMinutes()).padStart(2,'0')+':00 '+(h<12?'AM':'PM');};
  const r=c.rain||{h24:0.12,d3:0.5,d7:1.25}, hour=Math.floor(c.now/H)*H, day12=Math.floor((c.now-12*H)/(24*H))*24*H+12*H;
  const rows=[['nws_precip_last24hours_conus',26,'h24',hour-H],['nws_precip_last3days_conus',38,'d3',day12],['nws_precip_last7days_conus',54,'d7',day12]];
  const results=[];
  rows.forEach(([subset,id,k,t])=>{
    const when=c.rainStale?t-3*24*H:t;
    results.push({layerId:id+1,layerName:'Footprint',attributes:{name:subset,idp_subset:subset,idp_issueddate:fmt(when)}});
    if(!(c.rainNoData||[]).includes(k))results.push({layerId:id+2,layerName:'Image',attributes:{'Service Pixel Value':String(r[k]),name:subset}});
  });
  return {results};
}
function metadata(names) { return {layers:names.map(([id,name])=>({id,name,subLayerIds:null}))}; }
const SPC=metadata([[1,'Day 1 Categorical Outlook'],[9,'Day 2 Categorical Outlook'],[17,'Day 3 Categorical Outlook'],[3,'Day 1 Probabilistic Tornado Outlook'],[7,'Day 1 Probabilistic Wind Outlook'],[5,'Day 1 Probabilistic Hail Outlook'],[11,'Day 2 Probabilistic Tornado Outlook'],[15,'Day 2 Probabilistic Wind Outlook'],[13,'Day 2 Probabilistic Hail Outlook']]);
const otherMetadata={
  'wpc_precip_hazards':metadata([[0,'Excessive Rainfall Day 1'],[1,'Excessive Rainfall Day 2'],[2,'Excessive Rainfall Day 3']]),
  'SPC_firewx':metadata([[1,'Day 1 Outlook'],[4,'Day 2 Outlook'],[7,'Day 3 Dry Thunderstorm'],[8,'Day 3 Winds and Low Humidity']]),
  'wpc_wssi':metadata([[1,'Overall_Impact_Day_1'],[2,'Overall_Impact_Day_2']])
};
const features=a=>({features:a.map(attributes=>({attributes}))});
const results=[];
let browser;
// Feature suites use the default page in its town view. Suites that measure the classic layout
// call setLayout('classic'). A test that passes its own `search` gets exactly that page.
let layout='town';
async function open(c, width=390) {
  if(c.search===undefined)c={...c,search:layout==='classic'?'?desk=0':'',storage:{lsxDeskScope:'town',...c.storage}};
  const testOrigin=c.origin||'https://lsx-weather-test.invalid';
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:!!c.touch,timezoneId:c.timezone||'America/Chicago'});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  if(c.noIntersectionObserver)await page.addInitScript(()=>{delete window.IntersectionObserver;});
  // Radar now shares the first screen, so it is normally within approach range at startup. This
  // pushes it well below the fold to exercise the deferred-loading triggers themselves.
  if(c.radarBelowFold)await page.addInitScript(()=>{const o=new MutationObserver(()=>{const band=document.querySelector('.top-band');if(!band)return;o.disconnect();const s=document.createElement('div');s.id='testFoldSpacer';s.style.height='4000px';band.before(s);});o.observe(document,{childList:true,subtree:true});});
  if(c.measure){const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});}
  await page.clock.install({time:new Date(c.now)});
  if(c.webglBlocked)await page.addInitScript(()=>{
    window.testWebglBlocked=true;
    const getContext=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(window.testWebglBlocked&&/webgl/i.test(type))return null;
      return getContext.call(this,type,...args);
    };
  });
  if(c.storage)await page.addInitScript(storage=>Object.entries(storage).forEach(([key,value])=>localStorage.setItem(key,typeof value==='string'?value:JSON.stringify(value))),c.storage);
  if(c.geo)await page.addInitScript(geo=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:success=>queueMicrotask(()=>success({coords:{latitude:geo.lat,longitude:geo.lon,accuracy:25}}))}}),c.geo);
  if(c.snapshot)await page.addInitScript(snapshot=>localStorage.setItem('lsxSnap_v28',snapshot),c.snapshot);
  const errors=[],requests=[],delayedMapScripts=[],heldPoints=[],heldSpcProducts=[],heldCpc=[],heldStory=[],heldRain=[],heldWinter=[];
  let rainRequests=0;
  const heldSpc=[];
  let spcMetadataRequests=0,spcReleased=false;
  page.on('pageerror',e=>errors.push(e.message));
  let active=c;
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===testOrigin) {
      // Worker integration uses a real local server: Firefox does not intercept all
      // dedicated-worker imports in the same way as main-document requests.
      if(active.origin&&u.pathname.startsWith('/assets/'))return route.continue();
      if(u.pathname==='/')return route.fulfill({status:200,contentType:'text/html',headers:active.productionCsp?{'Content-Security-Policy':fs.readFileSync(path.join(root,'_headers'),'utf8').match(/Content-Security-Policy: (.*)/)[1]}:{},body:active.maps&&!active.badMapIntegrity?html.replace(/integrity="[^"]*"/g,""):html});
      if(u.pathname==='/meteograms')return route.fulfill({contentType:'text/html',path:path.join(root,'meteograms.html')});
      const asset=u.pathname===active.missingAsset?null:assets[u.pathname];
      return route.fulfill({status:asset?200:404,contentType:asset?.type||'text/plain',body:asset?(active.eagerContext&&typeof asset.content==='string'?asset.content.replace('var deferredFeeds={stations:false,context:false,winter:false};','var deferredFeeds={stations:true,context:true,winter:false};'):asset.content):'Missing static asset'});
    }
    // Capture a request's scenario before any delay; later switches must not rewrite an old response.
    const scenario=clone(active);
    const c=scenario.locations?.[u.searchParams.get('geometry')]||scenario;
    requests.push(u.href);
    if(c.measure)await new Promise(resolve=>setTimeout(resolve,80));
    const reply=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)}).catch(()=>{});

    // Exercise real, pinned map libraries against deterministic styles, tiles and time metadata.
    // npm bundles can differ byte-for-byte from CDN minification; this fixture removes HTML SRI only.
    if(c.maps){
      const mapFiles=[
        ['leaflet/1.9.4/leaflet.min.js','leaflet/dist/leaflet.js','application/javascript'],
        ['leaflet/1.9.4/leaflet.min.css','leaflet/dist/leaflet.css','text/css'],
        ['maplibre-gl@5.24.0/dist/maplibre-gl.js','maplibre-gl/dist/maplibre-gl.js','application/javascript'],
        ['maplibre-gl@5.24.0/dist/maplibre-gl.css','maplibre-gl/dist/maplibre-gl.css','text/css'],
        ['maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js','@maplibre/maplibre-gl-leaflet/leaflet-maplibre-gl.js','application/javascript']
      ];
      const asset=mapFiles.find(([part])=>u.href.includes(part));
      if(asset&&c.mapScriptHang&&u.pathname.endsWith('.js')){delayedMapScripts.push({route,asset});return;}
      if(asset) return route.fulfill({status:c.mapLibrariesDown?503:200,contentType:asset[2],body:c.mapLibrariesDown?'':fs.readFileSync(require.resolve(asset[1]))});
      if(u.hostname==='tiles.openfreemap.org'&&c.mapStyleHang)return;
      if(/GetCapabilities|DescribeDomains/i.test(u.href)&&c.mapTimeHang)return;
      if(u.hostname==='tiles.openfreemap.org')return reply(c.mapStyleDown?{}:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#18202d'}}]},c.mapStyleDown?503:200);
      if(u.hostname==='opengeo.ncep.noaa.gov'||u.hostname==='gibs.earthdata.nasa.gov'){
        if(/GetLegendGraphic/i.test(u.href))return c.radarLegendDown?route.abort():route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(__dirname,'fixtures/weather/klsx-'+({klsx_sr_bvel:'velocity',klsx_bdsa:'storm-total',klsx_boha:'one-hour'}[u.searchParams.get('layer')]||'reflectivity')+'-legend.png'))});
        if(/GetCapabilities/i.test(u.href)){
          const names=u.pathname.includes('/klsx/')?['klsx_bdhc','klsx_bdsa','klsx_boha','klsx_sr_bref','klsx_sr_bvel']:['conus_bref_qcd','conus_pcpn_typ'];
          const times=Array.from({length:31},(_,i)=>new Date(c.now-(60-i*2)*60000).toISOString()).join(',');
          return route.fulfill({contentType:'text/xml',body:c.radarCapabilities||'<WMS_Capabilities xmlns="http://www.opengis.net/wms"><Capability><Layer>'+names.map(name=>'<Layer><Name>'+name+'</Name><Dimension name="time">'+times+'</Dimension></Layer>').join('')+'</Layer></Capability></WMS_Capabilities>'});
        }
        if(/DescribeDomains/i.test(u.href))return route.fulfill({contentType:'text/xml',body:'<Domain>'+new Date(c.now-H).toISOString()+'/'+new Date(c.now).toISOString()+'/PT10M</Domain>'});
        if(c.mapTilesDown)return route.abort();
        return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=','base64')});
      }
    }

    if(c.climateFixture&&u.hostname==='data.rcc-acis.org'){
      const params=JSON.parse(new URLSearchParams(req.postData()||'').get('params')||'{}');
      if(u.pathname.endsWith('StnMeta'))return reply({meta:[{sids:['KSTL 3'],name:'St Louis',ll:[-90.37,38.75],valid_daterange:Array(3).fill(['1850-01-01','2026-09-30'])}]});
      if(params.elems?.[0]?.normal==='91'){
        // Explicitly synthetic normals for stress scenarios; recorded normals have their own fixture.
        const start=Date.parse(params.sdate+'T12:00:00Z'),end=Date.parse(params.edate+'T12:00:00Z');
        return reply({meta:{sids:['KSTL 3'],name:'St Louis',ll:[-90.37,38.75]},data:Array.from({length:Math.floor((end-start)/(24*H))+1},(_,i)=>[new Date(start+i*24*H).toISOString().slice(0,10),75-i,50-i])});
      }
      if(c.datedRecords&&/^185[02]-/.test(String(params.sdate))){
        assert.equal(new Date(params.sdate+'T12:00:00Z').toISOString().slice(0,10),params.sdate,'ACIS start date must be valid, including leap day');
        const today=stamp(c.now).slice(0,10),date=params.edate,todayDate=date.slice(5)===today.slice(5);
        if(c.tomorrowRecordsDown&&!todayDate)return reply({error:'record outage'},503);
        return reply({meta:{sids:['KSTL 3'],name:'St Louis',ll:[-90.37,38.75],valid_daterange:Array(3).fill(['1850-01-01','2026-09-30'])},data:Array.from({length:40},(_,i)=>[(date.endsWith('02-29')?Array.from({length:200},(_,j)=>1852+j).filter(y=>new Date(y+'-02-29T12:00:00Z').toISOString().slice(5,10)==='02-29')[i]:1970+i)+date.slice(4),todayDate?90:100,20,0])});
      }
      if(params.sdate==='por')return reply({data:[['2025-09',3,72],['2026-09',2,71]]});
      return reply({data:[['2026-09-30',75,50,0],['2026-10-01',74,49,0]]});
    }
    if(c.drought!=null&&u.href.includes('/USDM_current/'))return reply(features([{DM:c.drought}]));
    if(c.drought!=null&&u.href.includes('/cpc_drought_outlk/')&&u.pathname.includes('/query'))return reply(features([{outlook:'Persistence'}]));
    if(c.offline) return reply({error:'simulated outage'},503);
    if(u.hostname==='www.weather.gov'){
      if(u.pathname.startsWith('/images/lsx/wxstory/'))return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=','base64')});
      if(u.pathname==='/source/lsx/wxstory/wxstory.xml'){
        if(c.storyDown)return reply({error:'story outage'},503);
        if(c.storyHold){heldStory.push(route);return;}
        const items=c.story||[{title:'Upcoming Warming Trend',description:'Temperatures warm to above normal.',start:-3,end:20,n:5},{title:'Old Fog Graphic',description:'Expired.',start:-30,end:-20,n:1}];
        const g=items.map(it=>'<graphicast><StartTime>'+(it.raw?it.start:Math.round((c.now+it.start*H)/1000))+'</StartTime><EndTime>'+(it.raw?it.end:Math.round((c.now+it.end*H)/1000))+'</EndTime><order>'+(it.n||1)+'</order><title><![CDATA['+it.title+']]></title><description><![CDATA['+(it.description||'')+']]></description><FullImage>'+(it.image||'https://www.weather.gov/images/lsx/wxstory/Tab'+(it.n||1)+'FileL.png')+'</FullImage></graphicast>').join('');
        return route.fulfill({status:200,contentType:'application/xml',body:c.storyMalformed?'<xml><nope':'<xml><head></head><graphicasts>'+g+'</graphicasts></xml>'});
      }
      return reply({error:'not found'},404);
    }
    if(u.hostname==='mesonet.agron.iastate.edu')return c.reportsDown?reply({error:'storm reports outage'},503):reply({type:'FeatureCollection',features:(c.reports||[]).map(([typetext,minutes,lat,lon,magnitude,city,wfo='LSX'],i)=>({id:String(i),type:'Feature',properties:{wfo,typetext,magnitude:magnitude??'',unit:typetext==='HAIL'?'INCH':null,city,county:'St. Charles',st:'MO',source:'Trained Spotter',remark:'',valid:new Date(c.now-minutes*60000).toISOString(),lat,lon},geometry:{type:'Point',coordinates:[lon,lat]}}))});
    if(u.hostname==='air-quality-api.open-meteo.com'&&c.aqi!=null) return reply({current:{us_aqi:c.aqi,time:c.aqiMissingTime?undefined:(c.now-(c.aqiAgeHours||0)*H)/1000,pm2_5:75,pm10:90}});
    if(u.hostname==='api.open-meteo.com'&&u.searchParams.get('models')==='ncep_nbm_conus'){
      // Synthetic NBM daily guidance, with fair, rain and snow signals in the extension.
      if(c.meteogramDown)return reply({error:true,reason:'simulated NBM outage'},503);
      return reply({daily:{time:Array.from({length:10},(_,i)=>stamp(c.now+i*24*H).slice(0,10)),temperature_2m_max:[74,60,47,42,44,46,48,52,53,55],temperature_2m_min:[47,38,30,23,24,22,23,29,29,32],weather_code:c.nbmCodes||[0,3,1,1,0,2,3,1,61,71]}});
    }
    if(u.hostname==='api.open-meteo.com'&&c.uv!=null) return reply({hourly:{time:[c.now/1000,(c.now+H)/1000],uv_index:[c.uv,c.uv+1]},daily:{time:Array.from({length:7},(_,i)=>stamp(c.now+i*24*H).slice(0,10)),uv_index_max:Array(7).fill(c.uv+1)}});
    if(u.hostname==='api.water.noaa.gov'&&c.river){
      if(u.pathname.endsWith('/stageflow/forecast')) return reply({issuedTime:c.riverForecastMissingTime?undefined:new Date(c.now-(c.riverForecastAgeHours||1)*H).toISOString(),data:c.river.map((primary,i)=>({primary,validTime:new Date(c.now+i*24*H).toISOString()}))});
      return reply({status:{observed:{primary:c.riverStage||20,primaryUnit:'ft',floodCategory:c.riverCategory||'minor',validTime:c.riverMissingTime?undefined:new Date(c.now-(c.riverAgeMinutes||5)*60000).toISOString()}},flood:{categories:c.riverNoThresholds?{}:{action:{stage:16},minor:{stage:18},moderate:{stage:24},major:{stage:30}}}});
    }
    if(u.hostname==='api.weather.gov') {
      let id='0';
      if(u.pathname.startsWith('/points/')) id=u.pathname.split('/').pop();
      else if(u.pathname.startsWith('/gridpoints/LSX/')) id=u.pathname.split('/').slice(3,u.pathname.endsWith('/forecast/hourly')?-2:u.pathname.endsWith('/forecast')||u.pathname.endsWith('/stations')?-1:undefined).join('/');
      // Isolated regional station observations and their corresponding grids.
      const sample=c.deskSites?.find(x=>id===x.point||id===x.grid||u.pathname==='/stations/'+x.station+'/observations/latest');
      if(sample){
        const data=feeds({...c,recorded:false,temp:sample.temp,condition:sample.condition},sample.grid);
        if(u.pathname.startsWith('/points/'))return reply(data.points);
        if(u.pathname.endsWith('/observations/latest')){
          if(sample.staleObservation)data.observation.properties.timestamp=new Date(c.now-3*H).toISOString();
          if(sample.gust!=null)data.observation.properties.windGust={value:sample.gust,unitCode:'wmoUnit:mi_h-1'};
          data.observation.properties.station='https://api.weather.gov/stations/'+(sample.observedStation||sample.station);
          return reply(data.observation);
        }
        if(sample.ahead&&!u.pathname.endsWith('/forecast')){
          const a=sample.ahead, h=data.hourly.properties;
          if(a.stale) h.updateTime=new Date(c.now-24*H).toISOString();
          h.periods.forEach((p,i)=>{
            p.probabilityOfPrecipitation.value=i===a.peak?85:5;
            p.shortForecast=i===a.peak?'Rain':'Clear';
            if(a.text)p.shortForecast=a.text;
            if(a.calmCold){p.temperature=0;p.windSpeed='2 mph';}
            // An hour-by-hour forecast of the test's own: {temp, pop, text, wind}.
            const own=a.hours?.[i];
            if(own){p.temperature=own.temp;p.probabilityOfPrecipitation.value=own.pop??5;p.shortForecast=own.text||'Clear';p.windSpeed=own.wind||'2 mph';}
            if(a.storm&&i===10){p.probabilityOfPrecipitation.value=a.storm;p.shortForecast=(a.storm<30?'Slight ':'')+'Chance T-storms';}
            if(a.front){
              p.temperature=50-Math.min(i,12)*2.5;
              p.windSpeed='20 mph';
            }
          });
          if(a.front) data.grid.properties.windGust=layer(c.now,[[0,12,60],[12,80,20]],'wmoUnit:km_h-1');
          return reply(u.pathname.endsWith('/hourly')?data.hourly:data.grid);
        }
        if(!u.pathname.endsWith('/forecast'))return reply({},404);
        const forecast=feeds({...c,temp:sample.next,pop:sample.pop,condition:sample.outlook},sample.grid).daily;
        for(const period of forecast.properties.periods){
          if(!period.isDaytime&&sample.night){
            period.temperature=sample.night.temp;
            period.shortForecast=sample.night.condition;
            period.probabilityOfPrecipitation.value=sample.night.pop;
          }
        }
        if(sample.staleForecast) forecast.properties.updateTime=new Date(c.now-24*H).toISOString();
        return reply(forecast);
      }
      const chosen=scenario.byId?.[id]||c;
      const f=chosen.recorded?clone(recorded.responses):feeds(chosen,id);
      if(chosen.cwa)f.points.properties.cwa=chosen.cwa;
      if(chosen.hourlyIssued) f.hourly.properties.updateTime=chosen.hourlyIssued;
      if(chosen.delay) await new Promise(resolve=>setTimeout(resolve,chosen.delay));
      if(u.pathname.startsWith('/products/types/AFD/locations/')){
        const office=u.pathname.split('/').at(-1);
        return reply({'@graph':[{id:'11111111-1111-1111-1111-111111111111','@id':'https://api.weather.gov/products/11111111-1111-1111-1111-111111111111',productCode:'AFD',issuingOffice:'K'+office,issuanceTime:c.afdProduct?.issuanceTime||new Date(c.now-H).toISOString()},
          // Earlier bulletins, newest first, for the age of a carried-forward message.
          ...(c.afdHistory||[]).map(p=>({'@id':'https://api.weather.gov/products/'+p.id,productCode:'AFD',issuingOffice:'K'+office,issuanceTime:p.issuanceTime}))]},c.afdDown?503:200);
      }
      const earlier=c.afdHistory?.find(p=>u.pathname==='/products/'+p.id);
      if(earlier)return reply(earlier,c.afdHistoryDown?503:200);
      if(u.pathname.startsWith('/products/'))return reply(c.afdProduct||{productCode:'AFD',issuingOffice:'KLSX',issuanceTime:new Date(c.now-H).toISOString(),productText:c.afdText||'AFDLSX\nNational Weather Service St Louis MO\n.KEY MESSAGES...\n- Dry weather is expected across the region into Thursday.\n- Light rain is possible in southeast Missouri and southwest Illinois.\n&&\n.SHORT TERM...\nIssued at 1200 PM CDT Wed Sep 30 2026\nSynthetic discussion details for browser testing.\n&&'},c.afdDown?503:200);
      if(u.pathname.startsWith('/points/')) {
        const body=chosen.pointsMalformed?{}:f.points,status=chosen.pointsDown?503:200;
        if(chosen.holdPoints){heldPoints.push({route,id,body,status});return;}
        return reply(body,status);
      }
      if(u.pathname.endsWith('/forecast/hourly')&&chosen.hourlyHang)return;
      if(u.pathname.endsWith('/forecast/hourly')) return reply(chosen.hourlyDown||chosen.hourlyMalformed?{}:chosen.hourlyEmpty?{properties:{periods:[]}}:f.hourly,chosen.hourlyDown?503:200);
      if(u.pathname.endsWith('/forecast')) return reply(chosen.dailyDown?{}:chosen.dailyMalformed?{properties:{periods:[null,{temperature:'hot'},{}]}}:f.daily,chosen.dailyDown?503:200);
      if(u.pathname.startsWith('/gridpoints/')&&!u.pathname.endsWith('/stations')) return reply(chosen.gridDown?{}:chosen.gridMalformed?{properties:{}}:f.grid,chosen.gridDown?503:200);
      if(u.pathname.endsWith('/observations/latest')) return reply(f.observation);
      if(u.pathname.endsWith('/stations')) return reply({features:[{geometry:{type:'Point',coordinates:[-90.79,38.8]},properties:{stationIdentifier:'KSUS',name:'Test station'}}]});
      if(u.pathname==='/alerts/active') return reply(c.alertsMalformed?{}:c.alertsBrokenFeature?{features:[null]}:{features:c.alerts},c.alertsDown?503:200);
      return reply({error:'ancillary feed intentionally unavailable'},503);
    }
    if(u.hostname==='mapservices.weather.noaa.gov') {
      if(/cpc_(6_10|8_14)_day_outlk/.test(u.pathname)&&u.pathname.includes('/query')){
        if(c.holdCpc){heldCpc.push({route,body:features(c.cpcAbove?[{cat:'Above Normal',prob:50}]:[])});return;}
        if(c.cpcDelay)await new Promise(resolve=>setTimeout(resolve,c.cpcDelay));
        const key=(u.pathname.includes('6_10')?'6':'8')+':'+u.pathname.split('/').at(-2);
        if(c.cpcDown?.includes(key))return reply({error:{code:500}},503);
        return reply(features(c.cpcAbove?[{cat:'Above Normal',prob:50}]:[]));
      }
      if(u.pathname.includes('/SPC_wx_outlks/MapServer')) {
        if(c.holdSpc&&!spcReleased) await new Promise(resolve=>heldSpc.push(resolve));
        if(!u.pathname.includes('/query')) {
          spcMetadataRequests++;
          if(c.spcMetadataDenied)return reply({error:{code:403}},403);
          if(spcMetadataRequests<=(c.spcMetadataFailures||0))return reply({error:{code:503}},503);
          return reply(SPC);
        }
        const id=Number(u.pathname.split('/').at(-2)),day=id<9?1:2,a=attrs(c.now,day);
        if(u.searchParams.get('f')==='geojson'&&c.areaSpc){
          const d=[1,9,17].indexOf(id)+1, shapes=c.areaSpc[d];
          if(!shapes)return reply({},503);
          return reply({type:'FeatureCollection',features:shapes.map(({dn,coordinates,stale,early,pending})=>({
            type:'Feature',properties:{dn,...attrs(c.now+(early?24*H:stale?-24*H:0),d,early?-24*H:0),
              // Issued minutes ago, in effect from a time still ahead.
              ...(pending?{valid:utcStamp(c.now+34*60000),issue:utcStamp(c.now-3*60000)}:{})},
            geometry:{type:'Polygon',coordinates}
          }))});
        }
        if(c.spcHoldProducts&&[1,9].includes(id)&&!u.searchParams.has('geometry')){
          heldSpcProducts.push({route,body:features([{...a,dn:c.spcCategory||0}])});return;
        }
        if([1,9,17].includes(id)) return reply(features([{...a,dn:c.spcCategory||0}]));
        const k={3:0,7:1,5:2,11:0,15:1,13:2}[id];
        if(c.threatDown?.includes(id)) return reply({error:{code:500}});
        const product=c.staleThreats?.includes(id)?{...a,issue:attrs(c.now,day,-4*H).issue}:a;
        if(u.searchParams.get('returnDistinctValues')==='true') return reply(c.emptyThreats?.includes(id)?features([]):features([product]));
        const probability=c.probabilities[day-1][k];
        return reply(features(probability?[{...product,dn:k===0?2:5},{...product,dn:probability}]:[]));
      }
      if(u.pathname.includes('/obs/rfc_qpe/MapServer/identify')){
        rainRequests++;
        if(c.rainDown||rainRequests<=(c.rainFailures||0))return reply({error:{code:500}},503);
        if(c.rainHold){heldRain.push({route,body:rainBody(c)});return;}
        return reply(rainBody(c));
      }
      if(u.pathname.includes('/wpc_prob_winter_precip/MapServer')){
        if(c.winterDown)return reply({error:{code:500}},503);
        if(/\/MapServer\/?$/.test(u.pathname)){
          // The service's own layer list, as published; winterRenumbered shifts the names one slot.
          const names=[];[1,2,3].forEach((d,k)=>{const b=k*5;names.push([b,'Day '+d+' Snow and Ice Accumulation'],[b+1,'Day '+d+' probability of at least 4 inches of snow'],[b+2,'Day '+d+' probability of at least 8 inches of snow'],[b+3,'Day '+d+' probability of at least 12 inches of snow'],[b+4,'Day '+d+' probability of icing >0.25 inches']);});
          if(c.winterRenumbered)names.forEach(n=>n[0]+=1);
          if(c.winterIceName)names.forEach(n=>{if(n[0]===4)n[1]=c.winterIceName;});
          return reply({layers:names.map(([id,name])=>({id,name}))});
        }
        if(u.pathname.endsWith('/identify')){
          const body={results:(c.winterHits||[]).map(([layerId,dn])=>({layerId,attributes:{'Probability Code':String(dn)}}))};
          if(c.winterHold){heldWinter.push({route,body});return;}
          return reply(body);
        }
        const id=Number(u.pathname.split('/').at(-2));
        if(c.winterEmptyLayers?.includes(id))return reply(features([]));
        const day=[1,4].includes(id)?0:[6,9].includes(id)?1:2;
        const fmt=t=>new Date(t).toISOString().slice(0,19).replace('T',' ');
        const issued=c.now-(c.winterStaleHours||2)*H, start=Math.floor(c.now/(24*H))*24*H+day*24*H;
        return reply(features([{issue_time:fmt(issued),start_time:fmt(start),end_time:fmt(start+24*H)}]));
      }
      for(const [service,m] of Object.entries(otherMetadata)){
        if(u.pathname.includes('/'+service+'/MapServer')) {
          if(!u.pathname.includes('/query')) return reply(m);
          if(service==='wpc_wssi'&&c.winterImpact) return reply(features([{impact:'Major',dn:4}]));
          if(service==='wpc_precip_hazards'&&c.floodRisk) return reply(features([{dn:c.floodRisk,rank:c.floodRisk}]));
          return reply(features([]));
        }
      }
      return reply(u.pathname.includes('/query')?features([]):{layers:[]});
    }
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.endsWith('.svg')) return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
    return route.abort().catch(()=>{}); // Maps and unrelated third-party widgets use their real fallbacks.
  });
  await page.goto(testOrigin+'/'+(c.search||''),{waitUntil:'domcontentloaded'});
  // Map scenarios explicitly request their subject. Ordinary phone sessions must exercise the
  // real viewport deferral, including zero library/style/tile traffic before approaching radar.
  if(c.maps&&!c.deferMaps)await page.evaluate(()=>{requestMaps();});
  if(!c.skipWait)await page.waitForFunction(()=>typeof refreshInFlight!=='undefined'&&refreshInFlight===null&&snapSafeSeq===locSeq);
  return {page,context,errors,requests,change:c=>{active=c;},
    releaseRain:()=>{heldRain.splice(0).forEach(h=>h.route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(h.body)}));},
    releaseWinter:()=>{heldWinter.splice(0).forEach(h=>h.route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(h.body)}));},
    releaseCpc:()=>Promise.all(heldCpc.map(p=>p.route.fulfill({status:200,json:p.body}).catch(()=>{}))),
    spcMetadataRequests:()=>spcMetadataRequests,
    releaseSpc:()=>{spcReleased=true;heldSpc.splice(0).forEach(resolve=>resolve());},
    releaseSpcProducts:()=>Promise.all(heldSpcProducts.map(p=>p.route.fulfill({status:200,json:p.body}).catch(()=>{}))),
    releaseMapScripts:()=>Promise.all(delayedMapScripts.map(({route,asset})=>route.fulfill({contentType:asset[2],body:fs.readFileSync(require.resolve(asset[1]))}).catch(()=>{}))),
    releasePoints:id=>Promise.all(heldPoints.filter(p=>p.id===id&&!p.released).map(p=>{p.released=true;return p.route.fulfill({status:p.status,json:p.body}).catch(()=>{});}))};
}
/* Phones fold search and saved locations into the header until the place name is tapped. Tests
   that use those controls open the panel the way a reader does; wider screens already show it. */
async function openLocationPanel(page){
  if(!await page.locator('#locSearch').isVisible()){await page.locator('#stickyLocation').click();await page.locator('#locSearch').waitFor({state:'visible'});}
}
async function expectText(page,selector,pattern) {
  assert.match(await page.locator(selector).innerText(),pattern);
}
async function internalGuidance(page){
  return page.evaluate(()=>{const m=renderTheCall._nbmContext?.model;return m?[m.lead,...m.supports].filter(Boolean).map(c=>[c.headline,c.detail,c.action].join(' ')).join(' '):'';});
}
async function expectGuidance(page,pattern){assert.match(await internalGuidance(page),pattern);}
async function mockMeteogramForecast(page) {
  const forecasts=[];
  await page.route(url=>url.hostname==='api.open-meteo.com'&&url.searchParams.get('hourly')?.includes('temperature_2m'),route=>{
    const u=new URL(route.request().url());forecasts.push(u);
    const hourly={time:Array.from({length:24},(_,i)=>stamp(base+i*H).slice(0,16))};
    const daily={time:[stamp(base).slice(0,10)]};
    for(const field of u.searchParams.get('hourly').split(','))hourly[field]=Array(24).fill(field.includes('temperature')?64:0);
    for(const field of u.searchParams.get('daily').split(','))daily[field]=[field.endsWith('_max')?72:field.endsWith('_min')?55:0];
    return route.fulfill({json:{latitude:38.8131,longitude:-90.8623,elevation:175,timezone:'America/Chicago',timezone_abbreviation:'CDT',hourly,daily}});
  });
  return forecasts;
}
// A calm card folds behind its All quiet line. Open it the way a link to it does.
async function unfold(page,id){await page.evaluate(id=>unfoldOutlook(id),id);}
async function noOverflow(page) {
  const faults=await page.locator('.spc-threat-value').evaluateAll(els=>els.filter(el=>{
    const r=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);
    return [...range.getClientRects()].some(t=>t.left<r.left-.5||t.right>r.right+.5);
  }).length);
  assert.equal(faults,0,'probability labels must fit their cells');
  const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,elements:[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.width&&r.right>innerWidth+1;}).slice(0,12).map(el=>({tag:el.tagName,id:el.id,cls:el.className,right:el.getBoundingClientRect().right,text:el.textContent.slice(0,100)}))}));
  assert(overflow.scroll<=overflow.width+1,'page must fit viewport: '+JSON.stringify(overflow));
}
async function noCardOverlap(page) {
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('.masonry > .card')].flatMap(card=>
    card.getAnimations().map(animation=>animation.finished.catch(()=>{}))
  )));
  await page.waitForFunction(()=>{const boxes=[...document.querySelectorAll('.masonry > .card')].map(c=>c.getBoundingClientRect());return boxes.every((a,i)=>boxes.slice(i+1).every(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1));});
  const overlaps=await page.locator('.masonry > .card').evaluateAll(cards=>{
    const boxes=cards.map(card=>({id:card.id,box:card.getBoundingClientRect()})).filter(c=>c.box.width&&c.box.height);
    return boxes.flatMap((a,i)=>boxes.slice(i+1).filter(b=>
      Math.min(a.box.right,b.box.right)-Math.max(a.box.left,b.box.left)>1&&
      Math.min(a.box.bottom,b.box.bottom)-Math.max(a.box.top,b.box.top)>1
    ).map(b=>[a.id,b.id]));
  });
  assert.deepEqual(overlaps,[],'expanded cards must not overlap neighboring content');
}
async function durations(page, missing=false) {
  for(const hours of [24,48,72]) {
    await page.locator('#hourlyOptions [data-hours="'+hours+'"]').click();
    const cursor=page.locator('#hourlyCursor');
    assert.equal(Number(await cursor.getAttribute('max')),hours-1-(missing?1:0));
    await cursor.focus();await page.keyboard.press('End');
    assert.equal(Number(await cursor.inputValue()),hours-1-(missing?1:0));
    await expectText(page,'#h24Title',new RegExp('Next '+hours+' hours'));
    await expectText(page,'#hourlyDetail',/Wind/);
    assert(!/NaN|undefined/.test(await page.locator('#hourly24').innerText()));
    await page.keyboard.press('Home');
  }
}
function accumulationCases(count) {
  let seed=44044;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  return Array.from({length:count},(_,n)=>{
    const values=Array.from({length:24},()=>{const r=random();return r<.2?null:r<.6?0:Math.round(random()*100)/100+.01;});
    const hours=[24,48,72][n%3], groups=[];
    // Independent oracle: connect wet six-hour slots only through at most one known dry slot.
    const wet=values.map((v,i)=>v>0?i:-1).filter(i=>i>=0);
    for(const i of wet){
      const last=groups.at(-1),prev=last?.indices.at(-1);
      if(last&&i-prev<=2&&values.slice(prev+1,i).every(v=>v===0))last.indices.push(i);
      else groups.push({indices:[i]});
    }
    const expected=groups.filter(g=>g.indices[0]*6<hours).map(g=>({start:base+g.indices[0]*6*H,end:base+(g.indices.at(-1)+1)*6*H,amount:g.indices.reduce((sum,i)=>sum+values[i],0)}));
    const unit=['wmoUnit:in','wmoUnit:mm','wmoUnit:cm'][n%3],factor=[1,25.4,2.54][n%3];
    return {hours,expected,complete:values.slice(0,hours/6).every(v=>v!=null),grid:{quantitativePrecipitation:layer(base,values.map((v,i)=>[i*6,6,v==null?null:v*factor]),unit),snowfallAmount:layer(base,[[0,144,0]]),iceAccumulation:layer(base,[[0,144,0]])}};
  });
}
async function run(name,c,test,width=390) {
  if(process.env.WEATHER_CASE_FILTER&&!new RegExp(process.env.WEATHER_CASE_FILTER,'i').test(name)) return;
  let session;
  const started=Date.now();
  try {
    session=await open(c,width);await test(session);
    assert.deepEqual(session.errors,[],'no uncaught JavaScript errors');
    await noOverflow(session.page);
    results.push({name,status:'passed',width,ms:Date.now()-started,requests:session.requests.length});
    console.log('PASS',name);
  } catch(e) {
    results.push({name,status:'failed',width,ms:Date.now()-started,error:e.message});
    console.error('FAIL',name,e.stack);
    if(session&&c.maps)console.error('MAP_DIAGNOSTICS',JSON.stringify(await session.page.evaluate(()=>({boot:typeof mapBoot==='undefined'?null:mapBoot,radar:!!rvMap,station:!!stnMap,libraries:[!!window.L,!!window.maplibregl,!!(window.L&&L.maplibreGL)]})).catch(()=>null)));
  } finally {if(session)await session.context.close();}
}
async function main() {
  browser=await playwright[browserName].launch({headless:browserName!=='firefox',...(browserName==='firefox'?{firefoxUserPrefs:{'webgl.force-enabled':true,'webgl.disabled':false,'webgl.enable-webgl2':true,'gfx.webrender.software':true}}:{}),...(browserName==='chromium'?{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader']}: {})});
  try {
    const viewKey='lsxDashboardView.v1';
    const mode=name=>'#viewForm input[value="'+name+'"]';
    const item=id=>'#viewForm [data-section="'+id+'"]';
    const essentialCards=['alertsCard','currentCard','radarCard','glanceCard','h24Card','forecastCard'];
    for(const width of [320,1280])await run('dashboard view presets, custom order, reload and reset '+width,config('views',{touch:width<600}),async({page})=>{
      const open=page.locator('#viewButton'), save=page.locator('#viewSave');
      if(width===320)await open.tap();else await open.press('Enter');
      assert(await page.locator('#viewDialog').isVisible());
      assert(await page.locator(mode('detailed')).isChecked());
      assert(await page.locator('.view-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await page.locator(mode('essential')).check();
      await page.keyboard.press('Escape');
      assert(await open.evaluate(e=>document.activeElement===e));
      assert.equal(await page.evaluate(k=>localStorage.getItem(k),viewKey),null);
      await open.click();
      await page.locator(item('outlookCard')+' [data-move="-1"]').press('Enter');
      assert(await page.locator(mode('custom')).isChecked());
      assert(await page.locator(item('outlookCard')+' [data-move="1"]').evaluate(e=>e===document.activeElement));
      await page.locator(item('nwsSection')+' input').uncheck();
      await page.locator('#viewLocal summary').click();
      await page.locator(item('obsCard')+' input').uncheck();
      await page.locator(item('rainCard')+' [data-move="-1"]').click();
      await save.click();
      assert(await page.locator('#callCard').isHidden());
      assert(await page.locator('#obsCard').isHidden());
      assert(await page.evaluate(()=>outlookCard.nextElementSibling===forecastSection));
      assert(await page.evaluate(()=>+rainCard.dataset.viewRank < +storyCard.dataset.viewRank));
      await noCardOverlap(page);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>typeof refreshInFlight!=='undefined'&&refreshInFlight===null&&snapSafeSeq===locSeq);
      assert(await page.evaluate(()=>outlookCard.nextElementSibling===forecastSection));
      assert(await page.locator('#obsCard').isHidden());
      await open.click();await page.locator(mode('essential')).check();await save.click();
      for(const id of essentialCards)assert(await page.locator('#'+id).isVisible(),id+' remains in Essential');
      for(const id of ['contextPack','outlookCard','moreWeatherResources'])assert(await page.locator('#'+id).isHidden(),id+' hidden');
      if(width===320)await page.locator('#jumpMore').click();
      await page.locator('#jumpNav [href="#climateCard"]').click();
      assert(await page.locator('#climateCard').isVisible());
      assert(await page.locator('#obsCard').isHidden(),'A shortcut does not bring back unrelated local cards');
      assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).mode,viewKey),'essential');
      await open.click();await page.locator(mode('custom')).check();
      assert(!await page.locator(item('nwsSection')+' input').isChecked(),'Remember custom view across presets');
      await save.click();
      assert(await page.evaluate(()=>outlookCard.nextElementSibling===forecastSection));
      await open.click();await page.locator('#viewReset').click();await page.locator('#viewCancel').click();
      assert(await page.locator('#callCard').isHidden());
      await open.click();await page.locator('#viewReset').click();await save.click();
      assert(await page.evaluate(()=>forecastSection.nextElementSibling===outlookCard));
      for(const id of ['callCard','obsCard','contextPack','moreWeatherResources'])assert(await page.locator('#'+id).isVisible());
      await noCardOverlap(page);
    },width);
    async function assertHourlyFit(page){
      const size=await page.evaluate(()=>{
        const container=document.getElementById('hourly24'),svg=container.querySelector('.h24-svg');
        return {actual:svg.viewBox.baseVal.width,available:container.clientWidth};
      });
      assert(size.available>0);
      assert.equal(size.actual,size.available,'A forecast loaded while hidden must fit its card as soon as it appears');
    }
    await run('dashboard view fits the hourly chart after a shortcut or preset reveals it',config('hidden hourly',{search:'?desk=0',
      storage:{[viewKey]:{mode:'custom',hidden:['forecastSection']}}
    }),async({page})=>{
      assert(await page.locator('#h24Card').isHidden());
      await page.locator('#jumpNav a[href="#h24Card"]').click();
      await assertHourlyFit(page);
      assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).hidden,viewKey),['forecastSection']);
      await page.locator('#viewButton').click();
      await page.locator('#viewSave').click();
      assert(await page.locator('#h24Card').isHidden());
      await page.setViewportSize({width:1280,height:900});
      await page.clock.runFor(400);
      await page.locator('#viewButton').click();
      await page.locator(mode('essential')).check();
      await page.locator('#viewSave').click();
      await assertHourlyFit(page);
    },320);
    await run('dashboard view preserves promoted hazards, warning priority and settings',config('view storm',{search:'?desk=0',storage:{[viewKey]:{mode:'custom',hidden:['forecastSection','nwsSection','contextPack','riskCard','riversCard']}}}),async session=>{
      const {page}=session;
      assert(await page.locator('#forecastSection').isHidden());
      await page.evaluate(()=>{setAttention('riskCard',true);setAttention('riversCard',true);});
      for(const id of ['riskCard','riversCard'])assert(await page.locator('#attention #'+id).isVisible());
      await page.locator('#viewButton').click();
      session.change(config('storm',{alerts:[alert('Tornado Warning',base)]}));
      await page.evaluate(()=>loadAlerts());
      assert(await page.locator('#viewDialog').isHidden());
      for(const id of ['alertsCard','h24Card','reportsCard','activeBar','callCard'])assert(await page.locator('#'+id).isVisible());
      await assertHourlyFit(page);
      await page.locator('#activeFold [data-show="context"]').click();
      assert(await page.locator('#contextPack').isVisible());
      await page.locator('#activeToggle').click();
      assert(await page.locator('#contextPack').isHidden());
      assert(await page.locator('#activeBar').isVisible());
      await page.locator('#jumpNav a[href="#h24Card"]').click();
      assert(await page.locator('#h24Card').isVisible());
      await page.locator('#ol-drought').click();
      assert(await page.locator('#droughtCard').isVisible());
      await noCardOverlap(page);
    },390);
    await run('dashboard view tolerates damaged and unavailable storage',config('bad view',{storage:{[viewKey]:'{bad JSON'}}),async({page})=>{
      assert(await page.locator('#contextPack').isVisible());
      await page.evaluate(()=>{Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage denied');}});});
      await page.locator('#viewButton').click();
      await page.locator(mode('essential')).check();
      await page.locator('#viewSave').click();
      await expectText(page,'#viewNotice',/until you reload/);
      assert(await page.locator('#contextPack').isHidden());
      for(const id of essentialCards)assert(await page.locator('#'+id).isVisible());
    });
    await run('dashboard view validates saved IDs and honors direct links on a short screen',config('view fragment',{
      search:'#climateCard',storage:{[viewKey]:{mode:'custom',sections:['alertsCard','nwsSection','nwsSection','<bad>','radarCard'],
        cards:['riskCard','riskCard'],hidden:['alertsCard','radarCard','currentCard','glanceCard','contextPack','climateCard','<bad>']}}
    }),async({page})=>{
      for(const id of essentialCards.concat('climateCard'))assert(await page.locator('#'+id).isVisible(),id);
      assert(await page.locator('#obsCard').isHidden());
      assert(await page.evaluate(()=>forecastSection.nextElementSibling===outlookCard));
      await page.setViewportSize({width:320,height:480});
      await page.locator('#viewButton').click();
      assert.equal(await page.locator('#viewSections li').count(),5);
      assert.equal(await page.locator('#viewCards li').count(),11);
      await page.locator(item('contextPack')+' input').check();
      await page.locator('#viewLocal summary').click();
      await page.locator(item('winterCard')+' [data-move="-1"]').press('Enter');
      assert(await page.locator('#viewDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1));
      const save=await page.locator('#viewSave').boundingBox();
      assert(save.height>=44&&save.y>=0&&save.y+save.height<=480,'Save remains reachable without a second scrollbar');
      await page.locator('#viewSave').click();
      const result=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),viewKey);
      assert.deepEqual(result.hidden,['climateCard']);
      assert.equal(result.cards.at(-2),'winterCard');
      assert(await page.locator('#climateCard').isHidden());
      await page.evaluate(()=>{location.hash='#obsCard';});
      await page.evaluate(()=>{location.hash='#climateCard';});
      await page.locator('#climateCard').waitFor({state:'visible'});
    },320);
    await run('dry forecast and all duration controls',config('dry'),async({page})=>{
      await expectText(page,'#precipEvents',/No measurable precipitation/);await durations(page);
    });
    await run('hourly refresh preserves focus and the selected forecast instant',config('hourly focus'),async session=>{
      await session.page.locator('#hourlyCursor').focus();
      await session.page.locator('#hourlyCursor').fill('10');
      const selected=await session.page.evaluate(()=>renderHourly24._selectedTime);
      await session.page.clock.setSystemTime(new Date(base+H));
      session.change(config('advanced hourly',{now:base+H}));
      await session.page.evaluate(()=>loadForecast());
      assert.equal(await session.page.evaluate(()=>document.activeElement.id),'hourlyCursor');
      assert.equal(await session.page.evaluate(()=>renderHourly24._selectedTime),selected);
      assert.equal(await session.page.locator('#hourlyCursor').inputValue(),'9');
      await session.page.evaluate(()=>loadForecastGrid());
      assert.equal(await session.page.evaluate(()=>document.activeElement.id),'hourlyCursor');
      assert.equal(await session.page.evaluate(()=>renderHourly24._selectedTime),selected);
    });
    await run('forecast refresh leaves focus outside the chart alone',config('external focus'),async({page})=>{
      await openLocationPanel(page);await page.locator('#geoBtn').focus();await page.evaluate(()=>loadForecast());
      assert.equal(await page.evaluate(()=>document.activeElement.id),'geoBtn');
    });
    await run('hourly failure keeps keyboard focus in the forecast card',config('failure focus'),async session=>{
      await session.page.locator('#hourlyCursor').focus();session.change(config('failed hourly',{hourlyDown:true}));
      await session.page.evaluate(()=>loadForecast());
      assert.equal(await session.page.evaluate(()=>document.activeElement.id),'h24Title');
      await expectText(session.page,'#hourly24',/unavailable/);
    });
    await run('quiet outlook stays compact and expands for elevated or missing categories',config('quiet outlook'),async session=>{
      const {page}=session, breakdown=page.locator('#riskBreakdown'), toggle=breakdown.locator('summary');
      await expectText(page,'#riskQuiet',/through day 3/);await unfold(page,'riskCard');
      const riskHome=()=>page.locator('#riskCard').evaluate(e=>e.parentElement.classList.contains('masonry')?'masonry':e.parentElement.id||e.parentElement.className);
      assert.equal(await riskHome(),'masonry','A verified quiet outlook stays in context');
      assert(await page.locator('#attention').isHidden());
      assert(await page.locator('#spc').isHidden());
      assert(await page.locator('#riskProbabilityNote').isHidden());
      await toggle.click();
      assert(await page.locator('#spc').isVisible());
      await page.evaluate(()=>loadSpc());
      assert(await breakdown.evaluate(el=>el.open),'A quiet refresh preserves the disclosure state');
      await toggle.click();
      session.change(config('missing probability',{threatDown:[7]}));
      await page.evaluate(()=>loadSpc());
      assert.match(await page.locator('#riskProbabilityNote').innerText(),/from an earlier check/);
      assert(await page.locator('#spcThreats').isHidden());
      await page.evaluate(()=>{lastGood={};return loadSpc();});
      assert.match(await page.locator('#riskProbabilityNote').innerText(),/are unavailable/);
      session.change(config('general storms',{spcCategory:2}));
      await page.evaluate(()=>loadSpc());
      assert(await page.locator('#riskQuiet').isHidden());
      await expectText(page,'#spc',/General Storms/);
      assert.equal(await riskHome(),'masonry','General storms are not a promotion');
      session.change(config('elevated probability',{probabilities:[[5,0,0],[0,0,0]]}));
      await page.evaluate(()=>loadSpc());
      assert(await page.locator('#riskQuiet').isHidden());
      assert(await page.locator('#spcThreats .elevated').isVisible());
      assert.equal(await riskHome(),'attentionCards','An elevated probability moves the card under radar');
      assert(await page.locator('#attention').isVisible());
      session.change(config('missing category'));
      await page.route(/SPC_wx_outlks\/MapServer\/17\/query\?/,route=>route.fulfill({status:503,json:{}}));
      await page.evaluate(()=>loadSpc());
      assert(await page.locator('#riskQuiet').isHidden());
      await expectText(page,'#spc',/Some values are from the .+ CT check/);
      await page.evaluate(()=>{lastGood={};return loadSpc();});
      await expectText(page,'#spc',/Unavailable/);
      assert.equal(await riskHome(),'masonry','A missing category is never a promotion');
      assert(await page.locator('#attention').isHidden());
    },320);
    for(const width of [320,1280])await run('risk explanations work by tap and remain open after refresh at '+width+'px',config('risk help'),async({page})=>{
      await page.waitForFunction(()=>document.getElementById('riskCard').hidden);await unfold(page,'riskCard');
      // Finish the lazy context work before exercising an ordinary disclosure click.
      // A separate case below deliberately races the press with a radar retry.
      await page.evaluate(()=>Promise.all([requestContext('stations'),requestContext('context')]));
      await noCardOverlap(page);
      await page.evaluate(()=>{window.disclosureTrace=[];for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','toggle'])document.addEventListener(type,e=>{const r=document.querySelector('#riskHelp summary').getBoundingClientRect();window.disclosureTrace.push({type,target:e.target.outerHTML?.slice(0,160),x:e.clientX,y:e.clientY,rect:{x:r.x,y:r.y,width:r.width,height:r.height},open:document.getElementById('riskHelp').open,pressed:masonryPointerActive});},true);});
      await page.locator('#riskHelp summary').click();
      try{await page.waitForFunction(()=>document.getElementById('riskHelp').open);}catch(e){console.error('DISCLOSURE_TRACE',JSON.stringify(await page.evaluate(()=>window.disclosureTrace)));throw e;}
      await expectText(page,'#riskHelp',/category rank, not a probability/);
      await noCardOverlap(page);
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'riskHelp');
      await page.locator('#riskHelp summary').focus();await page.evaluate(()=>loadSpc());
      assert(await page.locator('#riskHelp').evaluate(el=>el.open));
      await noCardOverlap(page);
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'riskHelp');
      await page.locator('#riskHelp summary').click();await noCardOverlap(page);
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'riskHelp');
    },width);
    await run('an automatic map retry keeps keyboard focus on the retry button',config('retry focus',{maps:true,mapLibrariesDown:true}),async({page})=>{
      const retry=page.locator('#radar [data-retry-maps]');await retry.waitFor();
      await page.evaluate(()=>{deferredFeeds.stations=true;});
      let release;
      await page.route('**/leaflet/1.9.4/leaflet.min.js',async route=>{await new Promise(resolve=>release=resolve);await route.fulfill({status:503,body:''});});
      await retry.focus();
      const pending=page.waitForRequest('**/leaflet/1.9.4/leaflet.min.js');
      // An approach-triggered retry, not a click: the reader's focus must stay where it was.
      await page.evaluate(()=>{window.autoRetry=ensureMaps();});await pending;
      assert.equal(await retry.getAttribute('aria-disabled'),'true','The busy retry is exposed as unavailable');
      assert(await retry.evaluate(b=>b===document.activeElement),'Focus stays on the busy retry button');
      release();await page.evaluate(()=>window.autoRetry);
      assert(await retry.isEnabled());assert(await retry.evaluate(b=>b===document.activeElement),'Focus survives the failed retry');
    });
    await run('a successful map retry keeps focus inside the fullscreen dialog',config('retry success focus',{maps:true,mapLibrariesDown:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>mapsInFlight===null);await page.evaluate(()=>{deferredFeeds.stations=true;});
      await page.locator('#rsFull').click();assert.equal(await page.locator('#radarCard').getAttribute('aria-modal'),'true');
      // Opening fullscreen requests maps itself; let that attempt fail before the libraries recover,
      // or the Retry press below joins it (a busy retry rejoins the attempt in flight, by design).
      await page.waitForFunction(()=>mapsInFlight===null&&!!document.querySelector('#radar [data-retry-maps]:not([aria-disabled])'));
      session.change(config('retry success recovered',{maps:true}));
      await page.locator('#radar [data-retry-maps]').focus();await page.keyboard.press('Enter');
      await page.waitForFunction(()=>rvMap&&mapsInFlight===null);
      const focus=await page.evaluate(()=>({tag:document.activeElement.tagName,inside:document.getElementById('radarCard').contains(document.activeElement)}));
      assert(focus.inside&&focus.tag!=='BODY','Focus moves to a radar control when the map replaces the retry panel: '+JSON.stringify(focus));
      await page.keyboard.press('Escape');
    });
    await run('risk explanations keep their pressed target during a failed radar retry',config('risk retry',{maps:true,mapLibrariesDown:true}),async({page})=>{
      await page.locator('#radar [data-retry-maps]').waitFor();
      // Keep the lazy station observer from starting this retry before pointerdown.
      await page.evaluate(()=>{deferredFeeds.stations=true;});
      await page.waitForFunction(()=>document.getElementById('riskCard').hidden);await unfold(page,'riskCard');
      const summary=page.locator('#riskHelp summary');await summary.scrollIntoViewIfNeeded();
      let release;
      await page.route('**/leaflet/1.9.4/leaflet.min.js',async route=>{await new Promise(resolve=>release=resolve);await route.fulfill({status:503,body:''});});
      const before=await summary.boundingBox(),beforeDocument=await summary.evaluate(e=>e.getBoundingClientRect().top+scrollY);await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();
      const pending=page.waitForRequest('**/leaflet/1.9.4/leaflet.min.js');
      await page.evaluate(()=>{window.pressedMapRetry=ensureMaps();});await pending;
      const during=await summary.boundingBox(),duringDocument=await summary.evaluate(e=>e.getBoundingClientRect().top+scrollY);
      assert(Math.abs(during.y-before.y)<2&&Math.abs(duringDocument-beforeDocument)<2,'A pending retry must not move the pressed summary or rely on scroll anchoring: '+JSON.stringify({before,during,beforeDocument,duringDocument}));
      assert(await page.locator('#radar a[href="https://radar.weather.gov/station/KLSX/standard"]').isVisible());
      assert(await page.locator('#radar [data-retry-maps]').isDisabled());
      await page.mouse.up();assert(await page.locator('#riskHelp').evaluate(e=>e.open));
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'riskHelp');
      release();await page.evaluate(()=>window.pressedMapRetry);
      assert(await page.locator('#radar [data-retry-maps]').isEnabled());
      assert(await page.locator('#riskHelp').evaluate(e=>e.open));await noCardOverlap(page);
    },1280);
    await run('official messages remain independent of modeled later storms',config('message horizons',{weekRain:true}),async({page})=>{
      await expectText(page,'#keyMessagesTitle',/NWS Key Messages/);
      await expectText(page,'#callRow',/southeast Missouri and southwest Illinois/);
      assert(!/Storms possible Saturday|Dry today/.test(await page.locator('#callRow').innerText()));
      await page.locator('#briefWhy summary').click();await page.locator('#briefWhy summary').focus();
      await page.evaluate(()=>loadForecast());
      assert(await page.locator('#briefWhy').evaluate(el=>el.open));
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'briefWhy');
    });
    await run('official message check expiry withholds regional text',config('message age'),async({page})=>{
      await page.locator('#briefWhy summary').click();await page.locator('#briefWhy summary').focus();
      await expectText(page,'#briefEvidence',/aviation-only update/);
      await page.evaluate(()=>stopSchedule());
      await page.clock.setSystemTime(new Date(base+61*60000));await page.evaluate(()=>freshnessCheck());
      await expectText(page,'#keyMessagesTitle',/NWS Local Forecast/);
      await expectText(page,'#keyMessagesStatus',/stale/);
      assert(await page.locator('#briefWhy').evaluate(el=>el.open));
      assert.equal(await page.evaluate(()=>document.activeElement.parentElement.id),'briefWhy');
    });
    await run('local warning precedes unchanged official regional outlook',config('warning horizons',{weekRain:true,pop:80,condition:'Thunderstorms',alerts:[alert('Tornado Warning',base)]}),async({page})=>{
      await expectText(page,'#alerts',/Tornado Warning/);
      await expectText(page,'#callRow',/Dry weather is expected/);
      const order=await page.evaluate(()=>document.getElementById('alertsCard').getBoundingClientRect().bottom<=document.getElementById('callCard').getBoundingClientRect().top);
      assert(order,'Active local warnings precede regional messages');
    });
    await run('hourly chart draws rain-chance bars under the temperature line for a rainy forecast',config('rain bars',{delayedRain:true}),async({page})=>{
      await page.locator('#hourly24 .h24-svg').waitFor();
      const bars=await page.evaluate(()=>{
        const svg=document.querySelector('#hourly24 .h24-svg'),line=svg.querySelector('.h24-line'),lb=line.getBBox();
        return [...svg.querySelectorAll('.h24-bar')].map(b=>({top:+b.getAttribute('y'),h:+b.getAttribute('height'),lineBottom:lb?lb.y+lb.height:null}));
      });
      // delayedRain: hours 6-11 carry an 80% chance, every other hour 0%.
      assert.equal(bars.length,6,'One bar for each hour with a rain chance above 0%: '+bars.length);
      assert(bars.every(b=>b.h>0),'Every bar has height');
      assert(bars.every(b=>b.top>=b.lineBottom),'Bars sit in the band under the temperature line: '+JSON.stringify(bars[0]));
      const dry=await page.evaluate(()=>{renderHourly24(smart.hourlyAll.map(h=>({...h,probabilityOfPrecipitation:{value:0}})));return document.querySelectorAll('#hourly24 .h24-bar').length;});
      assert.equal(dry,0,'A dry forecast draws no bars');
    });
    await run('calm-day radar shrinks on a phone and grows back when rain is near',config('calm radar',{search:'?desk=0',maps:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>typeof rvMap!=='undefined'&&rvMap&&document.documentElement.classList.contains('radar-calm'));
      const box=async()=>page.evaluate(()=>{const r=document.querySelector('#radarCard .imgwrap').getBoundingClientRect(),m=rvMap.getSize();return {ratio:r.width/r.height,h:r.height,mapH:m.y};});
      let b=await box();
      assert(Math.abs(b.ratio-16/9)<0.05,'A calm phone radar is 16:9: '+JSON.stringify(b));
      await page.waitForFunction(()=>Math.abs(rvMap.getSize().y-document.getElementById('radar').clientHeight)<2);
      // Rain inside the next six hours brings the full-size radar back.
      session.change(config('calm radar rain',{maps:true,pop:40,condition:'Chance Rain'}));
      await page.evaluate(()=>loadForecast());
      await page.waitForFunction(()=>!document.documentElement.classList.contains('radar-calm'));
      b=await box();assert(Math.abs(b.ratio-1.2)<0.05,'Rain nearby restores the full phone radar: '+JSON.stringify(b));
      assert.match(await page.evaluate(()=>document.documentElement.dataset.radarCalm),/rain chance of 40%/);
      // A covering alert that does not trigger the storm layout ends calm at once, not on the next tick.
      session.change(config('calm radar heat',{maps:true}));await page.evaluate(()=>loadForecast());
      await page.waitForFunction(()=>document.documentElement.classList.contains('radar-calm'));
      session.change(config('calm radar heat advisory',{maps:true,alerts:[alert('Heat Advisory',base)]}));
      await page.evaluate(()=>loadAlerts());
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active')),false,'A Heat Advisory keeps the usual layout');
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('radar-calm')),false,'A covering advisory restores the full radar immediately');
      // An alert outage is never evidence of calm.
      session.change(config('calm radar alerts down',{maps:true,alertsDown:true}));
      await page.evaluate(()=>Promise.all([loadForecast(),loadAlerts()]));
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('radar-calm')),false,'An alert outage keeps the full radar');
    },390);
    await run('Extended NBM arriving during a press keeps the Outlook target in place',config('outlook press'),async({page})=>{
      let release;
      const delayed=new Promise(resolve=>{release=resolve;});
      await page.route(url=>url.searchParams.get('models')==='ncep_nbm_conus',async route=>{
        await delayed;await route.fallback();
      });
      const cell=page.locator('#ol-hz37');
      await cell.scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>deferredFeeds.meteogram);
      assert.equal(await cell.getAttribute('aria-expanded'),'false');
      await cell.hover();await page.mouse.down();
      try{
        const before=await cell.boundingBox();
        release();await page.waitForFunction(()=>mgpState==='ready');
        const after=await cell.boundingBox();
        assert(Math.abs(after.y-before.y)<1,'A response above the button cannot move it during a press');
      }finally{release();await page.mouse.up();}
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      assert(await page.locator('#hazardsCard').isVisible(),'Releasing the pointer opens the requested outlook');
    },390);
    await run('Extended NBM waits for its section and follows the seven official dates',config('meteogram preview'),async({page})=>{
      const nbm=[];page.on('request',r=>{const u=new URL(r.url());if(u.hostname==='api.open-meteo.com'&&u.searchParams.get('models')==='ncep_nbm_conus')nbm.push(u);});
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(()=>deferredFeeds.meteogram),false,'No model request before the card nears the screen');
      assert.equal(nbm.length,0);
      await page.locator('#meteogramCard').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      assert.equal(nbm.length,1,'One small daily request');
      assert.equal(nbm[0].searchParams.get('latitude'),'38.8000');
      assert(nbm[0].searchParams.get('daily').split(',').includes('weather_code'));
      assert.deepEqual(await page.locator('#mgpChart .extended-nbm-condition').allTextContents(),['Mostly sunny','Rain possible','Snow possible']);
      const extension=page.locator('#meteogramCard'), toggle=extension.locator('summary');
      assert(await extension.evaluate(e=>e.open));
      await toggle.focus();
      await page.keyboard.press('Space');
      assert(await extension.evaluate(e=>!e.open));
      assert(!await page.locator('#mgpChart').isVisible());
      assert(await page.locator('#daily .day-item').first().isVisible());
      await page.waitForFunction(()=>localStorage.getItem('lsx.extendedNbm.collapsed')==='1');
      await page.keyboard.press('Enter');
      assert(await extension.evaluate(e=>e.open));
      const seen=await page.evaluate(()=>({
        official:[...document.querySelectorAll('#daily [data-forecast-date]')].map(r=>r.dataset.forecastDate),
        extension:[...document.querySelectorAll('#mgpChart li')].map(r=>r.dataset.nbmDate),
        values:[...document.querySelectorAll('#mgpChart li')].map(r=>Array.from(r.querySelector('.dt').children,x=>x.innerText))
      }));
      assert.equal(seen.official.length,7);
      const next=new Date(seen.official.at(-1)+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
      assert.equal(seen.extension[0],next.toISOString().slice(0,10));
      assert(seen.extension.every(date=>!seen.official.includes(date)));
      assert.match(seen.values[0][0],/52°/);
      assert.match(seen.values[0][1],/29°/);
      assert.equal(await page.locator('#forecastCard #meteogramCard').count(),1);
      const bars=await page.evaluate(()=>[...document.querySelectorAll('#daily .tfill,#mgpChart .tfill')].map(b=>({
        lo:+b.dataset.tempMin,hi:+b.dataset.tempMax,start:parseFloat(b.style.left),width:parseFloat(b.style.width),
        gradient:b.style.background, hidden:b.parentElement.getAttribute('aria-hidden'),
        bounds:[b.parentElement.offsetLeft,b.parentElement.clientWidth]
      })));
      assert.equal(bars.length,10);
      const min=Math.min(...bars.map(b=>b.lo)),max=Math.max(...bars.map(b=>b.hi));
      for(const b of bars){
        const width=Math.max(4,100*(b.hi-b.lo)/(max-min));
        assert(Math.abs(b.width-width)<.011);
        assert(Math.abs(b.start-Math.min(100-width,100*(b.lo-min)/(max-min)))<.011);
        assert.match(b.gradient,/^linear-gradient/);
        assert.equal(b.hidden,'true');
        assert.deepEqual(b.bounds,bars[0].bounds,'Official and model tracks align');
      }
      assert(await page.locator('#mgpChart li').evaluateAll(rows=>rows.every(row=>{
        const bar=row.querySelector('.tbar').getBoundingClientRect();
        return [...row.querySelectorAll('.dt>span')].every(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right<=bar.left||r.left>=bar.right);});
      })),'Model temperatures stay clear of the bars');
      assert.match(await page.locator('#meteogramCard a').getAttribute('href'),/^\/meteograms\?lat=38\.8000&lon=-90\.7900&name=Lake\+St\.\+Louis/);
      assert.equal(await page.locator('#mgpChart').getAttribute('role'),'status');
      assert.equal(await page.locator('#mgpChart .dt .lo').count(),3);
      assert((await page.locator('#meteogramCard .mgp-cta').boundingBox()).height>=44-0.001,'44px link target');
      // A new place re-runs the feed and re-points the link without another scroll. A resize while
      // its request is in flight must not repaint the previous place's bars under the new link.
      const stale=await page.evaluate(()=>{setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,station:null,precision:'representative'},{save:false});
        renderMeteogramPreview();return document.querySelectorAll('#mgpChart li').length;});
      assert.equal(stale,0,'No stale days while the new place loads');
      await page.waitForFunction(()=>document.querySelector('#meteogramCard a').getAttribute('href').includes('lat=38.8100'));
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      assert.equal(nbm.at(-1).searchParams.get('latitude'),'38.8100');
    });
    await run('Extended NBM rejects an NWS gap and stops at the first missing model date',config('extension calendar'),async({page})=>{
      const rows=await page.evaluate(()=>{
        const today='2026-12-26', official=Array.from({length:7},(_,i)=>extendedNbmDate(today,i));
        const model=['2027-01-02','2027-01-03','2027-01-04'].map(date=>({date,hi:42,lo:25}));
        return {
          next:extendedNbmDays(official,model,today).map(x=>x.date),
          short:extendedNbmDays(official.slice(0,6),model,today),
          firstMissing:extendedNbmDays(official,model.slice(1),today),
          laterMissing:extendedNbmDays(official,[model[0],model[2]],today).map(x=>x.date)
        };
      });
      assert.deepEqual(rows,{next:['2027-01-02','2027-01-03','2027-01-04'],short:[],firstMissing:[],laterMissing:['2027-01-02']});
    });
    await run('Extended NBM keeps temperatures when model weather codes are missing',config('missing NBM conditions',{nbmCodes:[0,0,0,0,0,0,0,null,0,999]}),async({page})=>{
      await page.locator('#meteogramCard').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      assert.deepEqual(await page.locator('#mgpChart .extended-nbm-condition').allTextContents(),['Conditions unavailable','Sunny','Conditions unavailable']);
      assert.equal(await page.locator('#mgpChart .extended-nbm-icon').count(),1);
      assert.equal(await page.locator('#mgpChart .tfill').count(),3);
    });
    await run('Extended NBM remembers a collapsed section after reload',config('extension preference'),async({page})=>{
      const extension=page.locator('#meteogramCard'), toggle=extension.locator('summary');
      await toggle.click();
      await page.waitForFunction(()=>localStorage.getItem('lsx.extendedNbm.collapsed')==='1');
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>typeof refreshInFlight!=='undefined'&&refreshInFlight===null);
      assert.equal(await extension.evaluate(e=>e.open),false);
      assert(await page.locator('#daily .day-item').first().isVisible());
      await toggle.click();
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      assert(await page.locator('#mgpChart').isVisible());
    },1440);
    await run('Extended NBM never replaces an unavailable official forecast',config('official outage with NBM',{dailyDown:true}),async({page})=>{
      await page.locator('#meteogramCard').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>mgpState==='ready');
      await expectText(page,'#daily',/Forecast unavailable/);
      // NBM itself loaded, so the card must not blame NBM for the NWS outage.
      await expectText(page,'#mgpChart',/Extended NBM shows days 8.10 after the NWS 7-day forecast loads/);
      // Climate normals come from ACIS, not NWS: today's normal still shows.
      await expectText(page,'#cnToday',/Normal today.*forecast unavailable/s);
      assert.equal(await page.locator('#mgpChart li').count(),0);
    });
    await run('Extended NBM outage leaves the official forecast in place',config('meteogram outage',{meteogramDown:true}),async({page})=>{
      await page.locator('#meteogramCard').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>mgpState==='unavailable');
      await expectText(page,'#mgpChart',/Extended NBM guidance is unavailable/);
      assert.equal(await page.locator('#mgpChart li').count(),0);
      assert.equal(await page.locator('#daily .day-item').count(),7);
      assert.match(await page.locator('#meteogramCard a').getAttribute('href'),/^\/meteograms\?/,'The link still works');
    });
    await run('meteograms keep private points out of URLs and exported charts',config('private meteogram',{geo:{lat:38.81234,lon:-90.85678}}),async({page,requests})=>{
      await page.waitForFunction(()=>current.precision==='device'&&snapSafeSeq===locSeq);
      const preview=page.locator('#meteogramCard a');
      const handoff=new URL(await preview.getAttribute('href'),page.url());
      assert.equal(handoff.pathname,'/meteograms');assert.equal(handoff.searchParams.get('lat'),'38.8000');
      assert.match(handoff.hash,/^#dashboard=[\da-f-]+$/);
      assert.doesNotMatch(handoff.href,/38\.81234|90\.85678/);
      await page.locator('#meteogramCard').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelectorAll('#mgpChart li').length===3);
      const previewRequest=requests.map(url=>new URL(url)).find(url=>url.searchParams.get('models')==='ncep_nbm_conus');
      assert.equal(previewRequest.searchParams.get('latitude'),'38.81');
      assert.equal(previewRequest.searchParams.get('longitude'),'-90.86');

      const forecasts=await mockMeteogramForecast(page);
      await page.addInitScript(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('Clipboard unavailable'))}});
        window.exportedMeteogramText=[];
        const fill=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(s,...args){window.exportedMeteogramText.push(s);return fill.call(this,s,...args);};
      });
      const address=new URL('/meteograms',page.url());
      await page.goto(handoff.href);
      await expectText(page,'#meta',/Lake St\. Louis, MO/);
      assert.doesNotMatch(await page.locator('#meta').textContent(),/Grid|38\.8131|90\.8623/);
      assert.equal(forecasts.at(-1).searchParams.get('latitude'),'38.81');
      assert(!new URL(page.url()).searchParams.has('lat'));
      assert.equal(new URL(page.url()).hash,'');
      assert(await page.locator('#locationNotice').isHidden());
      await page.locator('.share-location summary').click();
      const link=page.locator('#shareLink'), town=new URL(await link.inputValue());
      assert.equal(town.searchParams.get('lat'),'38.8000');assert.equal(town.searchParams.get('kind'),'city');
      await page.locator('#sharePoint').click();
      const exact=new URL(await link.inputValue()), point=new URLSearchParams(exact.hash.slice('#location?'.length));
      assert.equal(point.get('lat'),'38.81234');assert.equal(point.get('lon'),'-90.85678');
      assert(!new URL(page.url()).searchParams.has('lat'));
      await page.locator('#shareTown').click();assert.equal(await link.inputValue(),town.href);
      const download=page.waitForEvent('download');
      await page.locator('.save-btn').first().click();
      assert.match((await download).suggestedFilename(),/^Lake-St-Louis-.*\.png$/);
      const imageText=await page.evaluate(()=>window.exportedMeteogramText.join(' '));
      assert.match(imageText,/Lake St\. Louis/);assert.doesNotMatch(imageText,/Grid|38\.8131|90\.8623/);

      await page.goto(town.href);await expectText(page,'#meta',/Grid/);
      await page.goto(exact.href);await expectText(page,'#meta',/Selected point/);
      assert.equal(new URL(page.url()).hash,'');
      await page.reload();await expectText(page,'#meta',/Selected point/);
      await page.goto(address.href+'?lat=38.82563&lon=-90.83127&name=38.8256%2C-90.8313');
      await expectText(page,'#meta',/Selected point/);
      assert(!new URL(page.url()).searchParams.has('lat'));
      await page.evaluate(()=>{
        const fetchForecast=window.fetch;
        window.geocodeQueries=[];
        window.fetch=(url,options)=>{
          const request=new URL(url);
          if(request.hostname!=='geocoding-api.open-meteo.com')return fetchForecast(url,options);
          window.geocodeQueries.push(request.searchParams.get('name'));
          return Promise.resolve(Response.json({results:[{name:'St. Louis',admin1:'Missouri',latitude:38.63,longitude:-90.2}]}));
        };
      });
      const search=page.locator('#q');
      for(const input of ['38','38.','38.84789','38.84789,','38.84789, -',', -90.86987','(38.84789, -90.86987)','38.84789, -90.86987 (home)']){
        await search.fill(input);await page.clock.runFor(300);
      }
      assert.deepEqual(await page.evaluate(()=>window.geocodeQueries),[]);
      await search.fill('38.84789, -90.86987');await search.press('Enter');
      await page.waitForFunction(()=>window.__meteo?.data?.sel.lat===38.85);
      assert(!new URL(page.url()).searchParams.has('lat'));
      assert.doesNotMatch(await page.locator('#meta').textContent(),/Grid|38\.84789|90\.86987/);
      for(const query of ['63101','63101-1234','St. Louis']){
        await search.fill(query);await page.clock.runFor(300);
        await expectText(page,'#results',/St\. Louis, Missouri/);
      }
      assert.deepEqual(await page.evaluate(()=>window.geocodeQueries),['63101','63101-1234','St. Louis']);

      await page.addInitScript(()=>{
        const get=Storage.prototype.getItem;
        Storage.prototype.getItem=function(key){
          if(key==='lsxLoc'&&location.pathname==='/meteograms')throw new Error('Storage is blocked');
          return get.call(this,key);
        };
      });
      await page.goto(handoff.href);
      await expectText(page,'#locationNotice',/Showing the nearby town/);
      await expectText(page,'#meta',/Lake St\. Louis, MO/);
      assert.equal(forecasts.at(-1).searchParams.get('latitude'),'38.8');
      await page.reload();
      await expectText(page,'#locationNotice',/Showing the nearby town/);
    });
    await run('meteogram handoff ignores a stale point when saving the new location fails',config('stale location handoff',{
      geo:{lat:38.81234,lon:-90.85678},storage:{lsxLoc:{name:'Old private point',lat:38.91,lon:-90.25,precision:'device'}}
    }),async({page})=>{
      await page.waitForFunction(()=>current.lat===38.91&&snapSafeSeq===locSeq);
      await page.evaluate(()=>{
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(key==='lsxLoc') throw new Error('Storage write failed');
          return set.call(this,key,value);
        };
      });
      await openLocationPanel(page);await page.locator('#geoBtn').click();
      await page.waitForFunction(()=>current.lat===38.81234&&snapSafeSeq===locSeq);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('lsxLoc')).lat),38.91);
      const handoff=new URL(await page.locator('#meteogramCard a').getAttribute('href'),page.url());
      assert.doesNotMatch(handoff.href,/38\.81234|90\.85678|38\.91|90\.25/);
      const forecasts=await mockMeteogramForecast(page);
      await page.goto(handoff.href);
      await expectText(page,'#locationNotice',/Showing the nearby town/);
      await expectText(page,'#meta',/Lake St\. Louis, MO/);
      assert.equal(forecasts.at(-1).searchParams.get('latitude'),'38.8');
      assert.equal(await page.locator('#presets [data-id="Dashboard"]').count(),0);

      const noTown=new URL('/meteograms',page.url());
      noTown.hash=handoff.hash;
      await page.goto(noTown.href);
      await expectText(page,'#locationNotice',/Showing the default station/);
      await expectText(page,'#meta',/Spirit of St\. Louis Airport/);
      assert.equal(forecasts.at(-1).searchParams.get('latitude'),'38.6621');
    });
    await run('storm layout folds the meteogram preview with the 7-day',config('storm meteogram',{alerts:[alert('Tornado Warning',base)]}),async({page})=>{
      await page.waitForFunction(()=>document.documentElement.classList.contains('lsx-active'));
      assert(!await page.locator('#meteogramCard').isVisible(),'A model teaser takes no room during a warning');
      assert(!await page.locator('#forecastCard').isVisible());
    },1280);
    for(const width of [390,1280])await run('storm layout zooms the radar to county scale without playing the loop '+width,config('storm camera',{maps:true,alerts:[alert('Tornado Warning',base)],reports:[['FUNNEL CLOUD',9,38.80,-90.88,'','2 W Lake St. Louis']]}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>document.documentElement.classList.contains('lsx-active')&&typeof rvMap!=='undefined'&&rvMap&&lsrLayer);
      await page.waitForFunction(()=>stormCamera.applied);
      const cam=await page.evaluate(()=>{
        const z=rvMap.getZoom(),c=rvMap.getCenter(),pin=rvMap.latLngToContainerPoint([current.lat,current.lon]);
        const dot=lsrLayer.getLayers()[0],d=rvMap.latLngToContainerPoint(dot.getLatLng()),b=rvMap.getBounds();
        const wide=b.getNorthWest().distanceTo(b.getNorthEast())/1000,tall=b.getNorthWest().distanceTo(b.getSouthWest())/1000;
        return {zoom:z,center:[c.lat,c.lng],sep:Math.hypot(d.x-pin.x,d.y-pin.y),shortKm:Math.min(wide,tall),playing:radarPlaying};
      });
      assert(cam.zoom>=9&&cam.zoom<=10,'County-scale zoom on entry: '+JSON.stringify(cam));
      assert(cam.shortKm>=40&&cam.shortKm<100,'The short side spans about a county or two, not the region: '+JSON.stringify(cam));
      assert(Math.abs(cam.center[0]-38.8)<0.01&&Math.abs(cam.center[1]+90.79)<0.01,'Centred on the selected point');
      assert(cam.sep>=30,'A report 8 km away is clear of the you pin: '+cam.sep);
      assert.equal(cam.playing,false,'The loop does not auto-play');
      // A resize keeps the storm view; leaving restores the earlier view.
      await page.locator('#activeToggle').click();
      await page.waitForFunction(()=>!document.documentElement.classList.contains('lsx-active'));
      assert.equal(await page.evaluate(()=>rvMap.getZoom()),7,'Leaving the storm layout restores the earlier view');
      // An explored camera during the storm is the reader's: leaving does not move it.
      await page.locator('#activeToggle').click();await page.waitForFunction(()=>document.documentElement.classList.contains('lsx-active'));
      await page.evaluate(()=>rvMap.setZoom(8,{animate:false}));
      await page.locator('#activeToggle').click();await page.waitForFunction(()=>!document.documentElement.classList.contains('lsx-active'));
      assert.equal(await page.evaluate(()=>rvMap.getZoom()),8,'A camera the reader moved is left alone');
    },width);
    await run('the storm layout always wins over the calm radar',config('calm radar storm',{maps:true,alerts:[alert('Tornado Warning',base)]}),async({page})=>{
      await page.waitForFunction(()=>document.documentElement.classList.contains('lsx-active'));
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('radar-calm')),false);
      const r=await page.evaluate(()=>{const b=document.querySelector('#radarCard .imgwrap').getBoundingClientRect();return b.width/b.height;});
      assert(r<1.5,'A storm radar is never the calm 16:9 strip: '+r);
    },390);
    await run('desktop radar keeps its height on a calm day',config('calm radar desktop',{search:'?desk=0',maps:true}),async({page})=>{
      await page.waitForFunction(()=>typeof rvMap!=='undefined'&&rvMap&&document.documentElement.classList.contains('radar-calm'));
      assert(Math.abs((await page.locator('#radar').boundingBox()).height-440)<2,'Beside Now a smaller radar saves no height');
    },1440);
    await run('the takeaway beside the temperature follows its own feed, not the observation',config('now takeaway',{delayedRain:true}),async session=>{
      const {page}=session;
      await page.locator('#ccTake .glance-headline').waitFor();
      const lead=await page.locator('#ccTake .glance-headline').textContent();
      assert.equal(await page.locator('#glance .glance-lead').count(),0,'The lead is moved, not copied');
      // A dead observation feed rebuilds Now; the forecast-derived takeaway survives it.
      await page.route('**/observations/latest',r=>r.fulfill({status:503,json:{}}));
      await page.evaluate(()=>loadCurrent());
      await expectText(page,'#current',/observation unavailable/i);
      assert.equal(await page.locator('#ccTake .glance-headline').textContent(),lead,'An observation outage keeps the takeaway');
      await page.unroute('**/observations/latest');
      // The hourly forecast failing withdraws it, and an observation repaint cannot bring it back.
      session.change(config('now takeaway hourly down',{hourlyDown:true}));
      await page.evaluate(()=>loadForecast());
      await page.waitForFunction(()=>!document.querySelector('#ccTake .glance-lead'));
      await page.evaluate(()=>loadCurrent());await page.locator('#current .cc-temp').waitFor();
      assert.equal(await page.locator('#ccTake .glance-lead').count(),0,'A repaint cannot restore a takeaway its forecast no longer supports');
    });
    await run('a slow observation does not hold back the forecast takeaway',config('takeaway slow obs',{delayedRain:true}),async session=>{
      const {page}=session;
      let release;const held=new Promise(r=>release=r);
      await page.route('**/observations/latest',async r=>{await held;await r.fulfill({status:503,json:{}});});
      await page.evaluate(()=>{setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},{save:true});});
      await page.locator('#ccTake .glance-headline').waitFor();
      assert.equal(await page.locator('#current .cc-temp').count(),0,'The observation is still loading');
      assert(await page.locator('#ccTake .glance-lead').isVisible(),'The forecast takeaway shows while the reading loads');
      release();await page.waitForFunction(()=>/observation unavailable/i.test(document.getElementById('current').innerText));
      assert.equal(await page.locator('#ccTake').count(),1,'One slot after the reading lands');
      assert(await page.locator('#ccTake .glance-lead').isVisible());
    });
    for(const width of [900,1280])await run('the takeaway fits the narrow storm-layout Now card '+width,config('takeaway storm narrow',{search:'?desk=0',pop:90,condition:'Thunderstorms',alerts:[alert('Severe Thunderstorm Warning',base)]}),async({page})=>{
      await page.waitForFunction(()=>document.documentElement.classList.contains('lsx-active'));
      await page.locator('#ccTake .glance-headline').waitFor();
      const g=await page.evaluate(()=>{const card=document.getElementById('currentCard').getBoundingClientRect(),lead=document.querySelector('#ccTake .glance-lead'),l=lead.getBoundingClientRect(),t=document.querySelector('#current .cc-temp').getBoundingClientRect(),h=lead.querySelector('.glance-headline');
        return {card:card.width,leadRight:l.right,cardRight:card.right,overflow:h.scrollWidth-h.clientWidth,below:l.top>=t.bottom-1};});
      assert(g.card<560,'This storm layout gives Now a narrow column: '+g.card);
      assert(g.leadRight<=g.cardRight+1&&g.overflow<=1,'The takeaway stays inside the Now card: '+JSON.stringify(g));
      assert(g.below,'In a narrow Now card the takeaway wraps under the reading');
    },width);
    await run('an overdue hourly check withdraws the takeaway on the next repaint',config('takeaway overdue',{delayedRain:true}),async session=>{
      const {page}=session;
      await page.locator('#ccTake .glance-headline').waitFor();
      // Hourly stops answering; its last check ages past the hourly feed's limit.
      session.change(config('takeaway overdue hang',{hourlyHang:true}));
      await page.evaluate(()=>{const c=feedChecks.hourly;c.successAt-=FEEDS.hourly.age+60000;});
      await page.evaluate(()=>loadCurrent());await page.locator('#current .cc-temp').waitFor();
      assert.equal(await page.evaluate(()=>feedState(feedChecks.hourly,Date.now(),FEEDS.hourly.age)),'stale');
      assert.equal(await page.locator('#ccTake .glance-lead').count(),0,'A stale forecast cannot keep its takeaway beside the temperature');
    });
    await run('a location change clears the old place takeaway',config('takeaway reset',{delayedRain:true}),async session=>{
      const {page}=session;
      await page.locator('#ccTake .glance-headline').waitFor();
      session.change(config('takeaway reset new place',{hourlyHang:true}));
      await page.evaluate(()=>setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},{save:true}));
      assert.equal(await page.locator('#ccTake .glance-lead').count(),0,'The old place takeaway is cleared at once');
      await page.evaluate(()=>{paintNowTakeaway();loadCurrent();});await page.locator('#current .cc-temp').waitFor();
      assert.equal(await page.locator('#ccTake .glance-lead').count(),0,'A repaint for the new place cannot bring the old takeaway back');
    });
    await run('Weather Story shows only current graphics and links them from the outlook row',config('story'),async({page})=>{
      await expectText(page,'#story',/Upcoming Warming Trend/);
      assert.doesNotMatch(await page.locator('#story').innerText(),/Old Fog Graphic/,'An expired graphic is never shown');
      assert.equal(await page.locator('#story img').getAttribute('src'),'https://www.weather.gov/images/lsx/wxstory/Tab5FileL.png');
      assert(await page.locator('#olStory').isVisible());await expectText(page,'#olStory a',/Upcoming Warming Trend/);
      assert.equal(await page.evaluate(()=>feedChecks.story.status),'ready');
    });
    // Dec 24 2026: the office listed Christmas Day first while Christmas Eve was still current.
    await run('the outlook links the Weather Story that ends first and lands on it',config('story order',{story:[
      {title:'Christmas Day Climatology and Forecast',start:-9,end:32,n:1},{title:'Travel Weather',start:-9,end:78,n:2},{title:'Christmas Eve Forecast',start:-9,end:0.2,n:4}]}),async({page})=>{
      await expectText(page,'#olStory a',/^Christmas Eve Forecast$/);
      assert.deepEqual(await page.locator('#story figcaption strong').allInnerTexts(),['Christmas Day Climatology and Forecast','Travel Weather','Christmas Eve Forecast'],'The card keeps the office order');
      await page.click('#storyCard .context-toggle');assert(await page.locator('#story').isHidden());
      for(let i=0;i<2;i++){   // closed, then already open
        await page.evaluate(()=>scrollTo(0,0));await page.click('#olStory a');
        await page.waitForFunction(()=>{const f=[...document.querySelectorAll('.story-item')].at(-1).getBoundingClientRect();return f.height>0&&f.top>=0&&f.top<innerHeight/2||f.height>0&&scrollY+innerHeight>=document.documentElement.scrollHeight-2;});
        assert.equal(await page.locator('#storyCard .context-toggle').getAttribute('aria-expanded'),'true');
      }
      await page.clock.runFor(13*60000);
      await expectText(page,'#olStory a',/^Christmas Day/);
    });
    for(const [name,condition] of [['with no sky condition',''],['with a null sky condition',null]])
      await run('a reading '+name+' shows neither a dash nor a weather picture',config(name,{condition}),async({page})=>{
        await page.locator('#current .cc-temp').waitFor();
        assert.equal(await page.locator('#current .cc-desc').count(),0);
        assert.equal(await page.locator('#current .cc-icon img').count(),0,'A picture would name a sky nobody reported');
        assert.doesNotMatch(await page.locator('#current .cc-main').innerText(),/—|clear|cloudy|sunny/i);
        assert.match(await page.locator('#current .cc-temp').innerText(),/^-?\d+°$/);
      });
    // KSUS, Dec 24 2026 at noon: 34°, gusts 26 mph and no wind speed, so the wind chill is unknown.
    const gusty={windSpeed:{value:null},windDirection:{value:null},windGust:{unitCode:'wmoUnit:km_h-1',value:42.588}};
    for(const [name,wind,feels] of [['no wind speed',gusty,null],['no wind speed but its own wind chill',{...gusty,windChill:{unitCode:'wmoUnit:degC',value:-5}},23],['a wind',{windSpeed:{value:32.2}},23]])
      await run('a 34° reading with '+name+' '+(feels==null?'does not say':'says')+' what it feels like',config('feels '+name,{temp:34,observedWind:wind}),async({page})=>{
        await page.locator('#current .cc-temp').waitFor();
        const card=await page.locator('#current .cc-main').innerText();
        assert.match(card,/34°/);
        if(feels==null)assert.doesNotMatch(card,/Feels like/);else assert.match(card,new RegExp('Feels like '+feels+'°'));
        if(wind===gusty)assert.match(card,/Wind Unavailable\s+Gusts 26 mph/);
        // Every station sends the same report, so Feels mode has nothing to plot unless a wind chill is known.
        await page.evaluate(()=>loadStationPlot());
        const map=await page.evaluate(()=>{const seen=stnObs.filter(Boolean);return {n:seen.length,temp:seen.filter(o=>stnMarkerHTML(o,'temp')).length,feels:seen.filter(o=>stnMarkerHTML(o,'feels')).map(o=>stnValue(o,'feels')),said:seen.map(stnAria).filter(s=>/feels/.test(s)).length};});
        assert(map.n>10);assert.equal(map.temp,map.n,'the temperature still shows');
        assert.deepEqual([map.feels.length,[...new Set(map.feels)],map.said],feels==null?[0,[],0]:[map.n,[feels],map.n]);
      });
    for(const [name,extra,state] of [['outage',{storyDown:true},'unavailable'],['malformed XML',{storyMalformed:true},'unavailable'],['all entries unreadable',{story:[{title:'',start:-1,end:5}]},'unavailable'],['one bad entry',{story:[{title:'Good',start:-1,end:5,n:2},{title:'Bad',start:-1,end:5,image:'https://evil.example/x.png'}]},'partial']])
      await run('Weather Story '+name+' is a visible gap, not a quiet day',config('story '+name,extra),async({page})=>{
        await page.waitForFunction(state=>feedChecks.story.status===state,state);
        if(state==='unavailable'){await expectText(page,'#story',/could not be read/);assert(!await page.locator('#olStory').isVisible(),'No outlook link to a story that could not be read');}
        else await expectText(page,'#story',/Good/);
        assert(await page.locator('#fresh-story').isVisible(),'The problem line stays on the card');
      });
    await run('a Weather Story graphic leaves the page when its end time passes',config('story expiry',{story:[{title:'Short Lived',start:-1,end:0.2,n:3}]}),async({page})=>{
      await expectText(page,'#story',/Short Lived/);assert(await page.locator('#olStory').isVisible());
      // No feed refresh: the 30-second freshness tick alone must retire it (12 min end, 30 min feed cadence).
      await page.clock.runFor(13*60000);
      await page.waitForFunction(()=>!/Short Lived/.test(document.getElementById('story').innerText));
      assert(!await page.locator('#olStory').isVisible(),'The outlook link goes with it');
      await expectText(page,'#story',/No Weather Story graphic is current/);
    });
    await run('no current Weather Story says so rather than showing an old graphic',config('story none',{story:[{title:'Expired',start:-10,end:-1}]}),async({page})=>{
      await expectText(page,'#story',/No Weather Story graphic is current/);
      assert.equal(await page.locator('#story img').count(),0);assert(!await page.locator('#olStory').isVisible());
    });
    await run('observed rainfall shows three windows with their own reference times',config('rain'),async({page})=>{
      await expectText(page,'#rain',/Last 24 hours[\s\S]*0\.12″[\s\S]*Last 3 days[\s\S]*0\.50″[\s\S]*Last 7 days[\s\S]*1\.25″/);
      assert.equal(await page.evaluate(()=>feedChecks.rainfall.status),'ready');
    });
    await run('a newer, larger 24-hour rainfall is explained in the open and closed card',config('rain disagree',{rain:{h24:0.07,d3:0.04,d7:0.08}}),async({page})=>{
      const note=/The 24-hour figure is newer than the 3- and 7-day totals\./;
      await page.waitForFunction(()=>feedChecks.rainfall.status==='ready');
      if(await page.locator('#rain').isHidden())await page.click('#rainCard .context-toggle');
      await expectText(page,'#rain',note);await expectText(page,'#rain',/0\.07″[\s\S]*0\.04″[\s\S]*0\.08″/);
      await page.click('#rainCard .context-toggle');
      await expectText(page,'#rainCardLine',note);await expectText(page,'#rainCardLine',/0\.07″ last 24 hours \(to .*\) · 0\.04″ 3 days, 0\.08″ 7 days \(to /);
      for(const width of [320,390]){
        await page.setViewportSize({width,height:844});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&rainCardLine.scrollWidth<=rainCardLine.clientWidth),'The closed line fits at '+width);
      }
    });
    await run('a missing rainfall window is a gap, never 0.00 inches',config('rain gap',{rainNoData:['d3']}),async({page})=>{
      await page.waitForFunction(()=>feedChecks.rainfall.status==='partial');
      const t=await page.locator('#rain').innerText();
      assert.match(t,/Last 3 days\s*—\s*no value at this point/);assert.doesNotMatch(t,/Last 3 days\s*0\.00/);
      assert(await page.locator('#fresh-rainfall').isVisible());
    });
    for(const [name,extra] of [['stale analyses',{rainStale:true}],['an outage',{rainDown:true}]])
      await run('observed rainfall with '+name+' is unavailable',config('rain '+name,extra),async({page})=>{
        await page.waitForFunction(()=>feedChecks.rainfall.status==='unavailable');
        await expectText(page,'#rain',/unavailable/);assert.doesNotMatch(await page.locator('#rain').innerText(),/0\.\d\d″/);
      });
    const rainCalls=requests=>requests.filter(r=>r.includes('rfc_qpe')).length;
    await run('observed rainfall recovers from failed requests without waiting for the hourly refresh',config('rain retry',{rainFailures:2}),async({page,requests})=>{
      await page.waitForFunction(()=>feedChecks.rainfall.status==='unavailable');
      await page.clock.runFor(6000);await page.waitForTimeout(300);
      await page.clock.runFor(31000);
      await page.waitForFunction(()=>feedChecks.rainfall.status==='ready');
      await expectText(page,'#rain',/0\.12″/);assert.equal(rainCalls(requests),3);
    });
    await run('observed rainfall stops after two retries',config('rain retry limit',{rainDown:true}),async({page,requests})=>{
      await page.waitForFunction(()=>feedChecks.rainfall.status==='unavailable');
      for(let i=0;i<4;i++){await page.clock.runFor(35000);await page.waitForTimeout(300);}
      assert.equal(rainCalls(requests),3);await expectText(page,'#rain',/unavailable/);
    });
    await run('observed rainfall does not retry a readable but stale analysis',config('rain retry stale',{rainStale:true}),async({page,requests})=>{
      await page.waitForFunction(()=>feedChecks.rainfall.status==='unavailable');
      for(let i=0;i<2;i++){await page.clock.runFor(35000);await page.waitForTimeout(300);}
      assert.equal(rainCalls(requests),1);
    });
    await run('changing location drops the pending rainfall retry',config('rain retry moved',{rainFailures:1}),async({page,requests})=>{
      await page.waitForFunction(()=>feedChecks.rainfall.status==='unavailable');
      await page.evaluate(()=>setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},{save:true}));
      await page.waitForFunction(()=>feedChecks.rainfall.status==='ready');
      for(let i=0;i<2;i++){await page.clock.runFor(35000);await page.waitForTimeout(300);}
      const calls=requests.filter(r=>r.includes('rfc_qpe'));
      assert.equal(calls.length,2);assert(calls[1].includes('-90.86'));
    });
    await run('a rainfall response for the previous location never paints',config('rain late',{rainHold:true,skipWait:true}),async session=>{
      const {page,requests}=session;
      await page.waitForFunction(()=>typeof feedChecks!=='undefined'&&feedChecks.rainfall&&feedChecks.rainfall.status==='loading');
      for(let i=0;i<100&&!requests.some(r=>r.includes('rfc_qpe'));i++)await page.waitForTimeout(50);
      session.change(config('rain late new place',{rain:{h24:2.5,d3:3.5,d7:4.5}}));
      await page.evaluate(()=>setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},{save:true}));
      await page.waitForFunction(()=>/2\.50″/.test(document.getElementById('rain').innerText));
      session.releaseRain();await page.waitForTimeout(200);
      assert.doesNotMatch(await page.locator('#rain').innerText(),/0\.12″/,'The old place\'s rainfall cannot overwrite the new one');
    });
    await run('winter guidance stays off out of season without a WSSI impact',config('winter off'),async({page,requests})=>{
      await page.waitForTimeout(300);
      assert(!await page.locator('#winterCard').isVisible());
      assert.equal(requests.filter(r=>r.includes('wpc_prob_winter_precip')).length,0,'No winter requests on a September day');
    });
    await run('winter guidance appears in season and reads verified categories',config('winter season',{now:Date.parse('2026-12-10T18:00:00Z'),winterHits:[[1,2],[2,1],[9,3]]}),async({page})=>{
      await page.waitForFunction(()=>feedChecks.winter.status==='ready');
      assert(await page.locator('#winterCard').isVisible());
      const t=await page.locator('#winter').innerText();
      assert.match(t,/Day 1[\s\S]*≥4″ Moderate \(40–69%\) · ≥8″ Slight/);assert.match(t,/Day 2[\s\S]*Ice ≥0\.25″ High/);
    });
    await run('an unverifiable winter layer reads unverified, not below 10%',config('winter unverified',{now:Date.parse('2026-12-10T18:00:00Z'),winterEmptyLayers:[1]}),async({page})=>{
      await page.waitForFunction(()=>feedChecks.winter.status==='partial');
      assert.match(await page.locator('#winter').innerText(),/Day 1[^\n]*\n?[^\n]*Snow Unverified/);
    });
    await run('renumbered winter layers read unverified, never a wrong threshold',config('winter renumbered',{now:Date.parse('2026-12-10T18:00:00Z'),winterRenumbered:true,winterHits:[[2,3]]}),async({page})=>{
      await page.waitForFunction(()=>feedChecks.winter.status!=='loading');
      const t=await page.locator('#winter').innerText();
      assert.doesNotMatch(t,/High/,'A polygon from a renumbered layer is never read under the wrong label');
      assert.doesNotMatch(t,/Below 10%/,'Nothing is certified from unverified layers');
      assert.equal(await page.evaluate(()=>feedChecks.winter.status),'unavailable');
    });
    for(const [label,iceName] of [['another threshold','Day 1 probability of icing >0.50 inches'],['no threshold','Day 1 probability of icing']]){
      await run('a winter ice layer with '+label+' reads unverified',config('winter ice '+label,{now:Date.parse('2026-12-10T18:00:00Z'),winterIceName:iceName}),async({page})=>{
        await page.waitForFunction(()=>feedChecks.winter.status!=='loading');
        const day1=await page.locator('#winter .winter-row').first().innerText();
        assert.match(day1,/Ice[^\n]*Unverified/,'Day 1 ice is not certified from a layer at another threshold');
        assert.match(day1,/Snow[^\n]*Below 10%/,'Day 1 snow, still verified, keeps its reading');
      });
    }
    await run('winter guidance stops when WSSI clears and drops a late response',config('winter demand',{winterImpact:true,winterHold:true,winterHits:[[1,3]]}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>deferredFeeds.winter===true);
      assert(await page.locator('#winterCard').isVisible());
      session.change(config('winter demand cleared',{}));
      await page.evaluate(()=>loadSpc());
      await page.waitForFunction(()=>deferredFeeds.winter===false);
      assert(!await page.locator('#winterCard').isVisible(),'Out of season without a WSSI impact the card hides');
      session.releaseWinter();await page.waitForTimeout(200);
      assert.doesNotMatch(await page.locator('#winter').innerText(),/High/,'A response that lands after demand ends never paints');
    });
    for(const [name,alerts,shown] of [['the storm layout',[alert('Tornado Warning',base)],true],['a winter storm warning',[alert('Winter Storm Warning',base)],true],['a winter storm warning under a flood warning',[alert('Flood Warning',base),alert('Winter Storm Warning',base)],true],['a freeze warning',[alert('Freeze Warning',base)],false],['a winter weather advisory',[alert('Winter Weather Advisory',base)],false],['a quiet day',[],false]])
      await run('road condition links follow '+name,config('roads '+name,{alerts}),async({page})=>{
        await page.waitForFunction(()=>feedChecks.alerts.status==='ready');
        assert.equal(await page.locator('#roadLinks').isVisible(),shown);
        if(shown){assert.equal(await page.locator('#roadLinks a[href="https://traveler.modot.org/map/"]').count(),1);assert.equal(await page.locator('#roadLinks a[href="https://www.gettingaroundillinois.com/"]').count(),1);}
      });
    await run('selected town stays visible in sticky navigation',config('sticky town'),async({page})=>{
      await page.evaluate(()=>window.scrollTo(0,1800));
      const box=await page.locator('#stickyLocation').boundingBox();assert(box.y>=0&&box.y<60);
      await expectText(page,'#stickyLocation',/Lake St\. Louis/);
      await page.locator('#stickyLocation').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'locSearch');
    },320);
    await run('phone header folds search behind the one place name',config('phone header',{search:'?desk=0',maps:true}),async({page})=>{
      // One copy of the place and no wall clock: the sticky label is the only place name on screen.
      assert.equal(await page.locator('#locNow').count(),0);assert.equal(await page.locator('#clock').count(),0);
      await expectText(page,'#glanceScope',/^Next 24 hours$/);
      const names=await page.evaluate(()=>[...document.querySelectorAll('header *, .jump-wrap *, #glanceCard *')].filter(e=>e.children.length===0&&/Lake St\. Louis/.test(e.textContent)&&e.getClientRects().length).length);
      assert.equal(names,1,'The selected place is printed once');
      assert(!await page.locator('#locSearch').isVisible(),'Search waits behind the place name on a phone');
      assert(!await page.locator('#locationTools').isVisible(),'Saved locations wait behind the place name on a phone');
      await page.evaluate(()=>document.fonts.ready);
      const jump=await page.locator('#jumpNav').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth}));
      assert(jump.scroll<=jump.client+1,'Every section link fits a 390px bar: '+JSON.stringify(jump));
      const more=page.locator('#jumpMore'),extra=page.locator('#jumpExtra');
      assert(await extra.isHidden());
      assert.deepEqual(await page.locator('#jumpNav > a').allTextContents(),['Alerts','Now','Radar','Hourly','7-Day']);
      await more.press('Enter');
      assert(await extra.isVisible());
      await expectText(page,'#jumpExtra .jump-out',/Meteograms/);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement.hash),'#callCard');
      await page.keyboard.press('Escape');
      assert(await extra.isHidden());
      assert.equal(await page.evaluate(()=>document.activeElement.id),'jumpMore');
      await more.click();await page.locator('#currentCard h2').click();
      assert(await extra.isHidden(),'Clicking outside dismisses the secondary links');
      await expectText(page,'#nowCheck',/Station checked .* CT/);
      await expectText(page,'#dayAheadText',/72° at 6pm.*precipitation through 7pm/);
      await page.evaluate(()=>{smart.days[0]={day:{temperature:58},night:{temperature:44}};heroNow.temp=61;renderHeroToday();});
      await expectText(page,'#ccToday',/NWS forecast.*44°.*58°.*3° above the forecast range/s);
      assert(await page.evaluate(()=>{const t=document.querySelector('.cc-track'),f=t.querySelector('i'),m=t.querySelector('b');
        return m.offsetLeft>f.offsetLeft+f.offsetWidth&&m.offsetLeft<t.clientWidth;}),'Observation is beyond the forecast fill');
      await page.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
      assert(await page.locator('#dayAhead').isHidden(),'Overdue data cannot keep a forecast summary');
      await page.locator('#stickyLocation').click();
      assert(await page.locator('#locSearch').isVisible());assert.equal(await page.evaluate(()=>document.activeElement.id),'locSearch');
      assert(await page.locator('#locationTools').isVisible());
      await page.locator('#locSearch').press('Escape');
      assert(!await page.locator('#locSearch').isVisible(),'Escape folds the panel');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'stickyLocation','Folding never strands focus');
      await page.locator('#stickyLocation').click();
      await page.evaluate(()=>renderSuggestions([{name:'Wentzville',latitude:38.81,longitude:-90.86,country_code:'US',admin1:'Missouri',admin2:'St. Charles',feature_code:'PPL'}],{keys:['wentzville']}));
      await page.locator('#locSug .sug').first().dispatchEvent('mousedown');
      await page.waitForFunction(()=>current.name.startsWith('Wentzville'));
      assert(!await page.locator('#locSearch').isVisible(),'Choosing a place folds the panel');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'stickyLocation');
      await expectText(page,'#stickyLocation',/Wentzville/);
      // Map diagnostics are for debugging only.
      await page.waitForFunction(()=>typeof rvMap!=='undefined'&&rvMap);
      assert.equal(await page.locator('.map-diagnostics').count(),0,'No diagnostics panel without ?debug');
      // The station plot never shows an empty box before its map starts.
      assert.equal(await page.evaluate(()=>stnMap),null);
      assert(await page.locator('#stnmap').isHidden());
      await expectText(page,'#obsCard .context-line',/Open to load the map/);
      // Keyboard activation: focus stays on the heading row that opened the map, never on <body>.
      await page.locator('#obsCard .context-toggle').focus();await page.keyboard.press('Enter');
      await page.waitForFunction(()=>stnMap&&document.querySelector('#stnmap .leaflet-map-pane'));
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-controls')),'obsCardBody','Focus stays on the row that opened the map');
    },390);
    await run('desktop keeps search open and diagnostics behind ?debug',config('desktop header',{maps:true,search:'?debug'}),async({page})=>{
      assert(await page.locator('#locSearch').isVisible(),'Desktop shows search without a tap');
      // Narrowing to the phone layout while typing must not hide the focused input.
      await page.locator('#locSearch').focus();await page.setViewportSize({width:390,height:900});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert(await page.locator('#locSearch').isVisible(),'The folding panel stays open around a focused input');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'locSearch','Focus survives the breakpoint');
      await page.setViewportSize({width:1440,height:900});
      assert(await page.locator('#locationTools').isVisible());
      await page.waitForFunction(()=>typeof rvMap!=='undefined'&&rvMap);
      assert.equal(await page.locator('#radarCard .map-diagnostics').count(),1,'?debug turns the diagnostics panel on');
    },1440);
    await run('expanded location and briefing controls fit a narrow screen in both themes',config('narrow controls',{
      search:'?lat=38.81000&lon=-90.86000&kind=city&place='+encodeURIComponent('A long shared location name '.repeat(4)),weekRain:true
    }),async({page})=>{
      await openLocationPanel(page);await page.locator('#locationTools summary').click();await page.locator('#favoriteToggle').click();
      await page.locator('#briefWhy summary').click();await unfold(page,'riskCard');
      await page.locator('#riskHelp summary').click();
      for(const theme of ['light','dark']){await page.evaluate(theme=>applyTheme(theme),theme);await noOverflow(page);}
      assert.equal(new URL(await page.locator('#locationLink').inputValue()).searchParams.get('place'),'A long shared location name '.repeat(4).trim());
    },320);
    await run('favorites persist, switch locations, and can be removed',config('favorites'),async({page})=>{
      await openLocationPanel(page);await page.locator('#locationTools summary').click();await page.locator('#favoriteToggle').click();
      await page.evaluate(()=>setLocation({name:'Wentzville, MO',lat:38.81,lon:-90.86,precision:'representative'},{save:true}));
      await page.waitForFunction(()=>snapSafeSeq===locSeq);await page.locator('#favoriteToggle').click();
      assert.equal(await page.locator('#favoriteSelect option').count(),3);
      await page.reload();await page.waitForFunction(()=>refreshInFlight===null&&snapSafeSeq===locSeq);
      await openLocationPanel(page);await page.locator('#locationTools summary').click();assert.equal(await page.locator('#favoriteSelect option').count(),3);
      await page.locator('#favoriteSelect').selectOption('38.80000,-90.79000');
      await page.waitForFunction(()=>current.name==='Lake St. Louis, MO'&&snapSafeSeq===locSeq);
      await expectText(page,'#stickyLocation',/Lake St\. Louis/);
      assert.equal(new URL(page.url()).searchParams.get('lat'),'38.80000');
      await page.locator('#favoriteRemove').click();assert.equal(await page.locator('#favoriteSelect option').count(),2);
    });
    await run('shared location overrides a saved place after LSX validation',config('shared town',{
      search:'?lat=38.81000&lon=-90.86000&place=Wentzville%2C%20MO&kind=city',
      storage:{lsxLoc:{name:'Old town',lat:38.8,lon:-90.79}}
    }),async({page})=>{
      await expectText(page,'#stickyLocation',/Wentzville/);assert.equal(await page.evaluate(()=>current.lat),38.81);
      assert.equal(await page.evaluate(()=>current.precision),'representative');
      const link=await page.locator('#locationLink').inputValue();assert.equal(new URL(link).searchParams.get('place'),'Wentzville, MO');
    });
    await run('location sharing offers a selected link when clipboard access fails',config('copy fallback'),async({page})=>{
      await openLocationPanel(page);await page.locator('#locationTools summary').click();
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('Clipboard unavailable'))}}));
      await page.locator('#shareLocation').click();await page.waitForFunction(()=>document.activeElement.id==='locationLink');
      const selection=await page.locator('#locationLink').evaluate(el=>({start:el.selectionStart,end:el.selectionEnd,length:el.value.length}));
      assert.equal(selection.start,0);assert.equal(selection.end,selection.length);
      await expectText(page,'#locFeedback',/Select and copy/);
    });
    await run('out-of-area shared point keeps the current LSX location',config('outside shared',{
      search:'?lat=41.88000&lon=-87.63000&place=Chicago',byId:{'41.8800,-87.6300':config('Chicago',{cwa:'LOT'})}
    }),async({page})=>{
      assert.equal(await page.evaluate(()=>current.name),'Lake St. Louis, MO');await expectText(page,'#locFeedback',/outside.*LSX/);
    });
    await run('malformed shared coordinates never change the forecast point',config('bad shared',{search:'?lat=NaN&lon=-90.79'}),async({page})=>{
      assert.equal(await page.evaluate(()=>current.lat),38.8);await expectText(page,'#locFeedback',/link is invalid/);
    });
    await run('geolocation defaults to town sharing and keeps exact coordinates out of the address bar',config('device point',{geo:{lat:38.81234,lon:-90.85678},search:'?nbm=0'}),async({page,requests})=>{
      await page.waitForFunction(()=>current.precision==='device'&&snapSafeSeq===locSeq);
      await expectText(page,'#stickyKind',/Geolocated point/);
      const privateAddress=new URL(page.url());
      assert.equal(privateAddress.search,'?nbm=0');assert.equal(privateAddress.hash,'');
      assert.deepEqual(await page.evaluate(()=>[current.lat,current.lon]),[38.81234,-90.85678]);
      const providers=requests.map(url=>new URL(url));
      assert(providers.some(url=>url.pathname==='/points/38.8123,-90.8568'));
      for(const host of ['api.open-meteo.com','air-quality-api.open-meteo.com']){
        assert(providers.some(url=>url.hostname===host&&url.searchParams.get('latitude')==='38.81'&&url.searchParams.get('longitude')==='-90.86'));
        assert(!providers.some(url=>url.hostname===host&&url.searchParams.get('latitude')==='38.81234'));
      }
      await openLocationPanel(page);await page.locator('#locationTools summary').click();
      const link=page.locator('#locationLink'), town=new URL(await link.inputValue());
      assert.equal(town.searchParams.get('kind'),'city');assert.equal(town.searchParams.get('lat'),'38.80000');
      assert.equal(town.searchParams.get('lon'),'-90.79000');
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('Clipboard unavailable'))}}));
      await page.locator('#shareExactLocation').click();await expectText(page,'#locFeedback',/Select and copy the exact/);
      const exact=new URL(await link.inputValue()), point=new URLSearchParams(exact.hash.slice('#location?'.length));
      assert.equal(exact.search,'?nbm=0');assert.equal(point.get('lat'),'38.81234');assert.equal(point.get('lon'),'-90.85678');
      assert.equal(page.url(),privateAddress.href);
      await page.locator('#shareLocation').click();await expectText(page,'#locFeedback',/Select and copy the town/);
      assert.equal(await link.inputValue(),town.href);
      await page.reload();
      await page.waitForFunction(()=>current.precision==='device'&&snapSafeSeq===locSeq);
      assert.equal(page.url(),privateAddress.href);
      // Navigate from a different document so the recipient exercises startup link parsing.
      await page.goto('about:blank');
      await page.goto(exact.href);
      await page.waitForFunction(()=>current.precision==='point'&&snapSafeSeq===locSeq);
      assert.equal(await page.evaluate(()=>current.lat),38.81234);
      assert.equal(page.url(),privateAddress.href);
      await page.goto(privateAddress.href+'&lat=38.81321&lon=-90.86543&place=Old+link&kind=point');
      await page.waitForFunction(()=>current.name==='Old link'&&snapSafeSeq===locSeq);
      assert.equal(page.url(),privateAddress.href);
      assert.equal(new URL(await link.inputValue()).searchParams.get('lat'),'38.80000');
      await page.evaluate(hash=>{location.hash=hash;},exact.hash);
      await page.waitForFunction(()=>current.lat===38.81234&&snapSafeSeq===locSeq);
      assert.equal(page.url(),privateAddress.href);
    });
    await run('late favorite verification cannot overwrite a newer choice',config('favorite race',{
      byId:{'38.8100,-90.8100':config('slow favorite',{delay:350}),'38.8200,-90.8200':config('new favorite',{delay:10})}
    }),async({page})=>{
      await page.evaluate(async()=>{
        const old=chooseVerifiedLocation({name:'Old favorite',lat:38.81,lon:-90.81,precision:'representative'},{save:true});
        const newer=chooseVerifiedLocation({name:'New favorite',lat:38.82,lon:-90.82,precision:'representative'},{save:true});
        await Promise.all([old,newer]);
      });
      await page.waitForFunction(()=>snapSafeSeq===locSeq);assert.equal(await page.evaluate(()=>current.name),'New favorite');
    });
    await run('calm gauges collapse to one verified line and an outage is never calm',config('river calm',{river:[10,9,8],riverStage:10,riverCategory:'none'}),async session=>{
      const {page}=session;
      await expectText(page,'#rivers',/All 6 gauges below action stage/);await unfold(page,'riversCard');
      assert(await page.locator('#riversCard').evaluate(e=>e.classList.contains('rivers-calm')&&e.parentElement.classList.contains('masonry')));
      assert(await page.locator('#attention').isHidden());
      assert.equal(await page.locator('#rivers .river-row').count(),6,'Every gauge stays one tap away');
      assert(await page.locator('#rivers .river-row').first().isHidden());
      await page.locator('#rivers .river-all summary').click();
      assert(await page.locator('#rivers .river-row').first().isVisible());
      await page.locator('[data-pin-gauge="ERKM7"]').click();
      assert(await page.locator('#rivers .river-all').evaluate(e=>e.open),'Pinning inside the disclosure keeps it open');
      await expectText(page,'#rivers',/none forecast to reach it/);
      // Restored snapshot rows have not passed live freshness checks: never calm, never promoted.
      await page.evaluate(()=>{feedChecks.rivers.saved=true;renderRiverRows();});
      assert(await page.locator('#riversCard').evaluate(e=>!e.classList.contains('rivers-calm')&&e.parentElement.classList.contains('masonry')),'Saved rows stay expanded in context');
      await page.evaluate(()=>loadRivers());
      assert(await page.locator('#riversCard').evaluate(e=>e.classList.contains('rivers-calm')),'A live check restores the calm summary');
      // A stale forecast is not evidence that nothing is coming.
      session.change(config('river stale forecast',{river:[10,9,8],riverStage:10,riverCategory:'none',riverForecastAgeHours:72}));
      await page.evaluate(()=>loadRivers());
      // Readings decide the collapse; the line just stops claiming anything about forecasts.
      assert(await page.locator('#riversCard').evaluate(e=>e.classList.contains('rivers-calm')),'Stale forecasts do not reopen six calm rows');
      await expectText(page,'.river-calm-line',/no forecasts verified against action stage/);
      assert(!/none forecast to reach it/.test(await page.locator('.river-calm-line').innerText()),'A stale forecast is never counted as clear');
      session.change(config('river crest forecast',{river:[10,17,12],riverStage:10,riverCategory:'none'}));
      await page.evaluate(()=>loadRivers());
      assert(await page.locator('#riversCard').evaluate(e=>e.parentElement.id==='attentionCards'&&!e.classList.contains('rivers-calm')),'A forecast reaching action stage promotes the gauges');
      session.change(config('river outage'));
      await page.evaluate(()=>loadRivers());
      assert(await page.locator('#riversCard').evaluate(e=>e.parentElement.classList.contains('masonry')&&!e.classList.contains('rivers-calm')),'Unverified gauges keep full rows in context');
      assert(await page.locator('#attention').isHidden());
    },1280);
    // Each case is one gauge state applied to all six fixture gauges; action stage is 16 ft.
    const riverHome=page=>page.locator('#riversCard').evaluate(e=>({calm:e.classList.contains('rivers-calm'),promoted:e.parentElement.id==='attentionCards',line:document.querySelector('.river-calm-line')?.textContent||''}));
    await run('a forecast rise under 0.5 ft that crosses action stage promotes the gauges',config('river small rise',{river:[15.8,16.1,15.9],riverStage:15.8,riverCategory:'no_flooding'}),async({page})=>{
      await expectText(page,'#rivers',/Forecast reaches/);
      const home=await riverHome(page);assert(home.promoted&&!home.calm,'16.1 ft forecast over a 16 ft action stage: '+JSON.stringify(home));
      await expectText(page,'#rivers',/16\.1 ft by .*action stage/i);
    },1280);
    await run('a reading over action stage with an unknown category is not called calm',config('river unknown category',{river:[15,14,13],riverStage:16.2,riverCategory:'unknown'}),async({page})=>{
      const home=await riverHome(page);assert(home.promoted&&!home.calm,'16.2 ft over a 16 ft action stage: '+JSON.stringify(home));
      assert(!/below action stage/.test(home.line));
      await expectText(page,'#rivers',/Action Stage/);
    },1280);
    await run('an unknown category with no thresholds stays unverified',config('river no thresholds',{river:[10,9,8],riverStage:10,riverCategory:'unknown',riverNoThresholds:true}),async({page})=>{
      await page.waitForFunction(()=>feedChecks.rivers.status!=='loading');
      const home=await riverHome(page);assert(!home.calm&&!home.promoted,'Nothing establishes "below action stage": '+JSON.stringify(home));
    },1280);
    await run('a current issuance with no usable forecast points is not counted as clear',config('river empty forecast',{river:[],riverStage:10,riverCategory:'no_flooding'}),async({page})=>{
      await expectText(page,'.river-calm-line',/no forecasts verified against action stage/);
      const home=await riverHome(page);assert(home.calm&&!/none forecast to reach it/.test(home.line),JSON.stringify(home));
      await unfold(page,'riversCard');
      await page.locator('#rivers .river-all summary').click();
      await expectText(page,'#rivers',/Forecast issued with no usable stages/);
    },1280);
    await run('a current forecast without an action-stage threshold is unverified',config('river missing action threshold',{river:[15.8,16.1,15.9],riverStage:15.8,riverCategory:'no_flooding',riverNoThresholds:true}),async({page})=>{
      await expectText(page,'.river-calm-line',/no forecasts verified against action stage/);
      const home=await riverHome(page);assert(home.calm&&!home.promoted,JSON.stringify(home));
      assert.match(home.line,/gauges with no flooding reported/);
      await unfold(page,'riversCard');
      await page.locator('#rivers .river-all summary').click();
      await expectText(page,'#rivers',/Action-stage threshold unavailable for forecast comparison/);
    },1280);
    await run('river pins persist and keep all regional gauges available',config('river pins',{river:[20,22,25]}),async({page})=>{
      const pin=page.locator('[data-pin-gauge="ERKM7"]');await pin.click();
      assert.equal(await page.locator('#rivers .river-row').count(),6);
      assert.equal(await page.locator('#rivers .river-row').first().getAttribute('data-gauge'),'ERKM7');
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('data-pin-gauge')),'ERKM7');
      await page.reload();await page.waitForFunction(()=>refreshInFlight===null&&snapSafeSeq===locSeq);
      assert.equal(await page.locator('[data-pin-gauge="ERKM7"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#rivers .river-row').count(),6);
      await page.locator('[data-pin-gauge="ERKM7"]').click();assert.equal(await page.locator('#rivers .river-group').count(),0);
    },320);
    await run('registry refresh invokes the shared daily and hourly loader once',config('registry'),async session=>{
      const count=()=>session.requests.filter(u=>new URL(u).pathname.endsWith('/forecast/hourly')).length;
      const before=count();await session.page.evaluate(()=>refreshAll());assert.equal(count()-before,1);
      const keys=await session.page.evaluate(()=>({tasks:feedTasks(false),local:feedTasks(true),scheduled:SCHED.map(t=>t.key)}));
      assert(!keys.tasks.includes('hourly'));assert(!keys.local.includes('rivers'));assert(keys.scheduled.includes('daily'));
      await session.page.evaluate(()=>{const original=loadForecast;window.loadForecast=()=>{throw new Error('unexpected loader failure');};return runFeed('daily').then(()=>{window.loadForecast=original;});});
      assert.equal(await session.page.evaluate(()=>feedChecks.daily.status),'unavailable');
      assert.equal(await session.page.evaluate(()=>feedChecks.hourly.status),'unavailable');
    });
    await run('rain bursts separated by six known dry hours',config('rain',{qpf:[[0,6,25.4],[6,6,0],[12,6,12.7],[18,78,0]],pop:80,condition:'Showers And Thunderstorms'}),async({page})=>{
      assert.equal(await page.locator('.precip-event').count(),1);await expectText(page,'.precip-total',/~1\.50″ rain/);await durations(page);
    });
    await run('separate rain events across a long dry gap',config('split',{qpf:[[0,6,25.4],[6,12,0],[18,6,12.7],[24,72,0]],pop:50}),async({page})=>assert.equal(await page.locator('.precip-event').count(),2));
    await run('heavy rain with local flash flood warning',config('flood',{qpf:[[0,6,50.8],[6,6,76.2],[12,6,12.7],[18,78,0]],pop:100,condition:'Heavy Rain',floodRisk:3,alerts:[alert('Flash Flood Warning',base)]}),async({page})=>{
      await expectText(page,'.precip-total',/~5\.50″ rain/);await expectText(page,'#alerts',/Flash Flood Warning/);assert(await page.evaluate(()=>!!callLocalAlert));
    });
    await run('mixed snow and freezing rain depths',config('winter',{temp:25,pop:100,condition:'Snow And Freezing Rain',qpf:[[0,6,12.7],[6,90,0]],snow:[[0,6,152.4],[6,90,0]],ice:[[0,6,6.35],[6,90,0]],alerts:[alert('Winter Storm Warning',base)]}),async({page})=>{
      await expectText(page,'.precip-total',/~0\.50″ liquid equivalent/);await expectText(page,'.precip-event',/Snow 6\.00″.*Ice 0\.25″/s);await durations(page);
    });
    await run('unknown frozen precipitation is not called rain',config('frozen unknown',{qpf:[[0,6,25.4],[6,90,0]],snow:[]}),async({page})=>await expectText(page,'.precip-total',/liquid equivalent/));
    for(const width of [320,768]){
      await run('combined winter hazards at '+width+'px',config('winter layout',{temp:20,pop:100,condition:'Snow And Freezing Rain',wind:'25 to 40 mph',qpf:[[0,6,25.4],[6,90,0]],snow:[[0,6,203.2],[6,90,0]],ice:[[0,6,6.35],[6,90,0]],winterImpact:true,alerts:[alert('Winter Storm Warning',base),alert('High Wind Warning',base)]}),async({page})=>{
        await expectText(page,'.precip-event',/Snow 8\.00″.*Ice 0\.25″/s);await durations(page);
      },width);
    }
    await run('ongoing accumulation keeps source-period total',config('ongoing',{now:base+15*60000,qpf:[[-.25,6,25.4],[5.75,90,0]],snow:[[-.25,96.25,0]],ice:[[-.25,96.25,0]]}),async({page})=>{
      await expectText(page,'.precip-total',/~1\.00″ rain/);await expectText(page,'.precip-event',/Ongoing.*hours already elapsed/s);
    });
    await run('event tail beyond the 72-hour view',config('tail',{qpf:[[0,66,0],[66,12,25.4],[78,18,0]]}),async({page})=>await expectText(page,'.precip-event',/1\.00″ rain.*beyond the 72-hour view/s));
    await run('missing amounts split events into known subtotals',config('missing',{qpf:[[0,6,25.4],[6,6,null],[12,6,12.7],[18,78,0]]}),async({page})=>{
      assert.equal(await page.locator('.precip-event').count(),2);assert.equal(await page.locator('.precip-total').filter({hasText:'Known'}).count(),2);await expectText(page,'#precipEvents',/Some periods are unavailable/);
    });
    await run('missing later amounts do not invalidate a completed earlier event',config('later missing',{qpf:[[0,6,25.4],[6,12,0],[18,6,null],[24,72,0]]}),async({page})=>await expectText(page,'.precip-total',/~1\.00″ rain/));
    await run('long dry break closes an earlier missing-data boundary',config('earlier missing',{qpf:[[0,6,null],[6,12,0],[18,6,25.4],[24,72,0]]}),async({page})=>await expectText(page,'.precip-total',/~1\.00″ rain/));
    await run('ambiguous overlapping accumulation periods',config('overlap',{qpf:[[0,6,25.4],[3,6,12.7],[9,87,0]]}),async({page})=>{
      await expectText(page,'#precipEvents',/incomplete/);assert.equal(await page.locator('.precip-event').count(),0);
    });
    await run('tornado warning and overlapping severe contours',config('tornado',{spcCategory:6,probabilities:[[10,45,30],[5,15,15]],pop:90,condition:'Severe Thunderstorms',wind:'35 to 50 mph',gusts:[[0,96,112.654]],alerts:[alert('Tornado Warning',base),alert('Severe Thunderstorm Watch',base,true)]}),async({page})=>{
      assert.deepEqual(await page.locator('.spc-threat-value').allTextContents(),['10%','45%','30%','5%','15%','15%']);await expectText(page,'#alerts',/Tornado Warning/);assert(await page.evaluate(()=>!!callLocalAlert));await durations(page);
    });
    const shortWarning=alert('Tornado Warning',base);
    shortWarning.properties.expires=shortWarning.properties.ends=new Date(base+60000).toISOString();
    await run('warning expiration promotes the next active local hazard',config('expiration',{pop:90,condition:'Severe Thunderstorms',alerts:[shortWarning,alert('Flood Advisory',base)]}),async({page})=>{
      assert.equal(await page.evaluate(()=>callLocalAlert.event),'Tornado Warning');
      await page.clock.setSystemTime(new Date(base+120000));await page.evaluate(()=>tickCountdowns());
      assert.equal(await page.evaluate(()=>callLocalAlert.event),'Flood Advisory');
      assert(!/Go to a basement/.test(await page.locator('#callRow').innerText()));
      await page.clock.setSystemTime(new Date(base+2*H));await page.evaluate(()=>tickCountdowns());
      assert.equal(await page.evaluate(()=>callLocalAlert),null);
      await page.evaluate(()=>loadAlerts());assert.equal(await page.evaluate(()=>callLocalAlert),null);
    });
    const shortHeat=alert('Excessive Heat Warning',base);
    shortHeat.properties.expires=shortHeat.properties.ends=new Date(base+60000).toISOString();
    await run('folded warning expiration preserves a later advisory phase',config('heat expiration',{temp:105,alerts:[shortHeat,alert('Heat Advisory',base)]}),async({page})=>{
      assert.equal(await page.evaluate(()=>callLocalAlert.level),'warning');
      await page.clock.setSystemTime(new Date(base+120000));await page.evaluate(()=>tickCountdowns());
      assert.equal(await page.evaluate(()=>callLocalAlert.level),'advisory');
    });
    await run('SPC update mismatches, missing products and failures',config('spc transition',{probabilities:[[10,15,5],[5,0,0]],staleThreats:[11],emptyThreats:[13],threatDown:[7]}),async({page})=>{
      assert.deepEqual(await page.locator('.spc-threat-value').allTextContents(),['10%','Unavailable','5%','Unavailable','<5%','Not issued']);
      assert.equal(await page.locator('#fresh-risk').getAttribute('data-state'),'partial');
      await expectText(page,'#fresh-risk',/Some data unavailable/);
    },320);
    await run('SPC discovery automatically recovers and undrawn hail reads as not issued',config('spc retry',{spcMetadataFailures:1,emptyThreats:[5,13],skipWait:true}),async session=>{
      const {page}=session;await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      assert.equal(session.spcMetadataRequests(),1);
      assert(await page.evaluate(()=>loadSpc()===loadSpc()),'Repeated calls share the location flight');
      await page.clock.runFor(2000);
      await page.waitForFunction(()=>refreshInFlight===null&&_spcLoad===null);
      assert.equal(session.spcMetadataRequests(),2);
      assert.equal(await page.locator('#spc .spc-pill').filter({hasText:'No Severe Risk'}).count(),3);
      assert.deepEqual(await page.locator('.spc-threat-value').allTextContents(),['<2%','<5%','Not issued','<2%','<5%','Not issued']);
      await page.clock.runFor(10000);assert.equal(session.spcMetadataRequests(),2);
      assert.equal(await page.evaluate(()=>_spcDiscovery),null);
    });
    await run('SPC discovery exhaustion stays unknown and repeated refresh cannot reset cooldown',config('spc exhausted',{spcMetadataFailures:100,skipWait:true}),async session=>{
      const {page}=session;await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      await page.clock.runFor(2000);await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      assert.equal(session.spcMetadataRequests(),2);
      await page.clock.runFor(5000);await page.waitForFunction(()=>refreshInFlight===null&&_spcLoad===null);
      assert.equal(session.spcMetadataRequests(),3);
      assert.equal(await page.locator('#spc .spc-pill').filter({hasText:'Unavailable'}).count(),3);
      assert.deepEqual(await page.locator('.spc-threat-value').allTextContents(),Array(6).fill('Unavailable'));
      await page.evaluate(()=>Promise.all([loadSpc(),loadSpc(),loadSpc()]));
      await page.clock.runFor(10000);await page.evaluate(()=>loadSpc());
      assert.equal(session.spcMetadataRequests(),3);
      assert.equal(await page.evaluate(()=>_spcDiscovery),null);
    });
    await run('SPC discovery retry serves only the latest selected location',config('spc location retry',{spcMetadataFailures:1,skipWait:true,locations:{'-90.5,38.5':config('new point',{spcCategory:6})}}),async session=>{
      const {page}=session;await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      await page.evaluate(()=>setLocation({name:'New town, MO',lat:38.5,lon:-90.5,station:'KSUS'}));
      await page.clock.runFor(2000);await page.waitForFunction(()=>_spcLoad===null&&callRisk&&callRisk.spc[0]===6);
      assert.equal(session.spcMetadataRequests(),2);await expectText(page,'#spcLoc',/New town/);
      const queries=session.requests.filter(url=>url.includes('/SPC_wx_outlks/')&&url.includes('geometry='));
      assert(queries.length>0&&queries.every(url=>new URL(url).searchParams.get('geometry')==='-90.5,38.5'));
    });
    await run('SPC discovery discards old product continuations after a location switch',config('spc held product',{spcHoldProducts:true,skipWait:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>RISK_READY.spc&&_spcLoad&&smart.hourly.length);
      await page.waitForTimeout(100);
      session.change(config('new point',{spcCategory:6}));
      await page.evaluate(()=>{locAbort.abort=function(){};setLocation({name:'New town, MO',lat:38.5,lon:-90.5,station:'KSUS'});});
      await page.waitForFunction(()=>_spcLoad===null&&callRisk&&callRisk.spc[0]===6);
      const count=session.requests.filter(url=>url.includes('/SPC_wx_outlks/')&&url.includes('geometry=')).length;
      await session.releaseSpcProducts();await page.waitForFunction(()=>refreshInFlight===null);
      assert.equal(session.requests.filter(url=>url.includes('/SPC_wx_outlks/')&&url.includes('geometry=')).length,count);
      assert.equal(await page.evaluate(()=>callRisk.spc[0]),6);await expectText(page,'#spcLoc',/New town/);
    });
    await run('SPC discovery pagehide cancels timers and restored page retries once',config('spc pagehide',{spcMetadataFailures:1,skipWait:true}),async session=>{
      const {page}=session;await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));});
      await page.waitForFunction(()=>refreshInFlight===null);
      await page.clock.runFor(10000);assert.equal(session.spcMetadataRequests(),1);
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
      await page.waitForFunction(()=>_spcLoad===null&&callRisk);
      assert.equal(session.spcMetadataRequests(),2);
      assert.equal(await page.locator('#spc .spc-pill').filter({hasText:'No Severe Risk'}).count(),3);
    });
    await run('SPC discovery retry pauses while hidden without adding a second timer',config('spc hidden',{spcMetadataFailures:1,skipWait:true}),async session=>{
      const {page}=session;await page.waitForFunction(()=>_spcDiscovery&&_spcDiscovery.resume);
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
      await page.clock.runFor(10000);assert.equal(session.spcMetadataRequests(),1);
      await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));document.dispatchEvent(new Event('visibilitychange'));});
      await page.clock.runFor(2000);await page.waitForFunction(()=>refreshInFlight===null&&_spcLoad===null);
      assert.equal(session.spcMetadataRequests(),2);
    });
    await run('SPC discovery access denial stays unknown without automatic retries',config('spc denied',{spcMetadataDenied:true}),async session=>{
      const {page}=session;await page.clock.runFor(10000);assert.equal(session.spcMetadataRequests(),1);
      assert.equal(await page.locator('#spc .spc-pill').filter({hasText:'Unavailable'}).count(),3);
      assert.deepEqual(await page.locator('.spc-threat-value').allTextContents(),Array(6).fill('Unavailable'));
    });
    await run('grid outage leaves hourly forecasts usable',config('grid outage',{gridDown:true}),async({page})=>{
      await expectText(page,'#precipEvents',/unavailable/);await durations(page);await expectText(page,'#hourlyDetail',/Gusts unavailable/);
    });
    for(const search of ['?desk=0', ''])await run('grid outage follows hourly availability '+(search||'default'),
      config('grid outage',{search,gridDown:true,hourlyDown:true}),async({page,change})=>{
        if(!search) await page.click('#townButton');
        const note=page.locator('#precipEvents');
        assert.equal(await note.innerText(),'Precipitation amounts unavailable.');
        change(config('hourly recovered',{search,gridDown:true,pop:60}));
        await page.evaluate(()=>loadForecast());
        assert.match(await note.innerText(),/Precipitation chances remain in the hourly forecast/);
        await page.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
        assert.equal(await note.innerText(),'Precipitation amounts unavailable.');
      });
    await run('hourly outage preserves independent grid totals',config('hourly outage',{hourlyDown:true,qpf:[[0,6,25.4],[6,90,0]]}),async({page})=>{
      await expectText(page,'.precip-total',/1\.00″ rain/);await expectText(page,'#hourly24',/unavailable/);assert(await page.locator('#hourlyOptions button').first().isDisabled());
    });
    await run('malformed hourly response leaves the daily forecast available',config('malformed hourly',{hourlyMalformed:true}),async({page})=>{
      await expectText(page,'#hourly24',/unavailable/);assert.equal(await page.locator('#daily .day').count(),7);
    });
    await run('elapsed hourly response cannot verify a current forecast',config('elapsed hourly',{hourlyExpired:true}),async({page})=>{
      await expectText(page,'#hourly24',/unavailable/);assert.equal(await page.locator('#fresh-hourly').getAttribute('data-state'),'unavailable');assert.equal(await page.locator('#daily .day').count(),7);
    });
    await run('empty hourly refresh clears a previous chart',config('empty hourly'),async session=>{
      session.change(config('empty hourly',{hourlyEmpty:true}));await session.page.evaluate(()=>refreshAll());
      await expectText(session.page,'#hourly24',/unavailable/);assert.equal(await session.page.evaluate(()=>renderHourly24._hrs),null);assert.equal(await session.page.locator('#daily .day').count(),7);
    });
    await run('missing hourly temperature and precipitation chance',config('hourly missing',{missingHourly:true,pop:40}),async({page})=>{
      await durations(page,true);await expectText(page,'#hourly24',/Precip chance incomplete/);
    });
    for(const width of [390,1440])for(const pop of [90,null]){
      await run('hourly snow labels precipitation '+width+' '+pop,config('hourly snow',{temp:31,condition:'Light Snow',pop}),async({page})=>{
        await expectText(page,'#hourly24',pop==null?/Precip chance unavailable/:/Peak precip/);
        await expectText(page,'#hourlyDetail',pop==null?/Precip chance unavailable/:/Precip 90%/);
        await expectText(page,'#hourlyDetail',/Light Snow/);
        assert.doesNotMatch(await page.locator('#hourly24').innerText(),/Peak rain|Rain 90%|Rain chance unavailable/i);
      },width);
    }
    for(const [name,temp,wind] of [['extreme heat',115,'5 mph'],['extreme cold',-20,'35 to 50 mph']]) {
      await run(name,config(name,{temp,wind,wave:3}),async({page})=>{await durations(page);assert(!/NaN|undefined|Infinity/.test(await page.locator('#current').innerText()));});
    }
    for(const [name,now] of [['fall daylight-saving transition','2026-11-01T05:00:00Z'],['spring daylight-saving transition','2026-03-08T06:00:00Z']]){
      await run(name,config(name,{now:Date.parse(now)}),async({page})=>{await durations(page);assert.equal(await page.evaluate(()=>new Set(renderHourly24._hrs.slice(0,72).map(h=>Date.parse(h.startTime))).size),72);});
    }
    await run('stale station observations cannot read as current',config('stale station',{staleObservation:true}),async({page})=>{await expectText(page,'#current',/Current observation unavailable/);assert.equal(await page.evaluate(()=>heroNow.temp),null);await durations(page);});
    await run('recorded live LSX grid and hourly replay',config('recorded',{recorded:true,now:Date.parse(recorded.recordedAt)}),async({page})=>{
      const remaining=recorded.responses.hourly.properties.periods.filter(p=>Date.parse(p.endTime)>Date.parse(recorded.recordedAt));
      await durations(page);assert.equal(await page.evaluate(()=>forecastGrid.properties.updateTime),recorded.responses.grid.properties.updateTime);assert.equal(await page.evaluate(()=>smart.hourlyAll.length),remaining.length);assert(await page.evaluate(()=>smart.hourlyAll.every(p=>Date.parse(p.endTime)>Date.now())));await expectText(page,'#precipEvents',/NWS forecast amounts/);await expectText(page,'.precip-total',/~0\.77″ rain/);
    },1440);
    await run('hazardous air quality and extreme UV',config('smoke and sun',{aqi:325,uv:11,temp:100}),async({page})=>{
      await expectText(page,'#aqi',/325.*Hazardous/s);assert(await page.locator('#aqiCard').evaluate(el=>el.classList.contains('show')));await expectText(page,'#ccUv',/11.*Extreme/s);assert.equal(await page.evaluate(()=>callAqi),325);
    },320);
    await run('river crest reaches major flood stage',config('river crest',{river:[22,28,32,25,20]}),async({page})=>{
      await expectText(page,'#rivers',/cresting 32 ft.*major flood/si);
    },320);
    await run('rising river tail is not described as a crest',config('river rising',{river:[22,28,32]}),async({page})=>{
      await expectText(page,'#rivers',/rising to 32 ft/);assert(!/cresting/.test(await page.locator('#rivers').innerText()));
    });
    await run('receding river forecast',config('river falling',{river:[19,17,15]}),async({page})=>await expectText(page,'#rivers',/falling to 15 ft/));
    await run('map CDN or style outage keeps official radar and observation links',config('maps unavailable'),async({page})=>{
      await page.waitForFunction(()=>mapsInFlight===null);
      await page.evaluate(()=>requestContext('stations'));await expectText(page,'#radar',/Map didn.t load/);assert(await page.locator('#radar a[href*="radar.weather.gov"]').count());assert(await page.locator('#stnmap a[href*="weather.gov"]').count());
    });
    await run('100 concurrent refresh requests are coalesced',config('refresh storm',{delay:20,pop:60}),async({page})=>{
      const same=await page.evaluate(async()=>{const jobs=Array.from({length:100},()=>refreshAll());const same=jobs.every(j=>j===jobs[0]);await jobs[0];return same;});assert(same);assert(!(await page.locator('#refresh').isDisabled()));await durations(page);
    });
    await run('2000 generated accumulation scenarios with an independent oracle',config('generated'),async({page})=>{
      const cases=accumulationCases(2000);
      const actual=await page.evaluate(({cases,base})=>cases.map(c=>precipEventSummary(c.grid,base,c.hours)),{cases,base});
      for(let i=0;i<cases.length;i++){
        const a=actual[i],e=cases[i];assert.equal(a.complete,e.complete,'coverage case '+i);assert.equal(a.events.length,e.expected.length,'event count case '+i);
        for(let j=0;j<a.events.length;j++){
          assert.equal(a.events[j].start,e.expected[j].start);assert.equal(a.events[j].end,e.expected[j].end);assert(Math.abs(a.events[j].amount-e.expected[j].amount)<1e-8,'source totals case '+i);assert.equal(a.events[j].rain,true);
        }
      }
    });
    await run('300 chart duration changes do not grow the DOM',config('chart stress'),async({page})=>{
      const counts=await page.evaluate(()=>{
        const counts=[];
        for(let i=0;i<300;i++){hourlyHours=[24,48,72][i%3];renderHourly24();counts.push(document.querySelectorAll('#hourly24 *').length);}
        return counts;
      });
      assert(Math.max(...counts)<600);assert.equal(counts[2],counts.at(-1));await durations(page);
    });
    await run('repeated feed failures recover without stale gusts',config('recovery'),async session=>{
      for(let i=0;i<12;i++){
        session.change(config('cycle '+i,{gridDown:i%2===0,pop:60}));await session.page.evaluate(()=>refreshAll());
        assert.equal(await session.page.evaluate(()=>forecastGrid.status),i%2===0?'unavailable':'ready');
        if(i%2===0)await expectText(session.page,'#hourlyDetail',/Gusts unavailable/);
      }
      await durations(session.page);
    });
    await run('rapid location changes discard late forecasts',config('locations'),async session=>{
      const byId={};
      for(let i=0;i<8;i++)byId[(38.8+i/100).toFixed(4)+',-90.7900']=config('town '+i,{temp:40+i,delay:(8-i)*35,qpf:[[0,6,(i+1)*2.54],[6,90,0]]});
      session.change(config('location races',{byId}));
      await session.page.evaluate(async()=>{
        for(let i=0;i<8;i++){
          // Leave old requests alive to test generation guards in addition to normal cancellation.
          if(locAbort)locAbort.abort=function(){};
          setLocation({name:'Town '+i,lat:38.8+i/100,lon:-90.79,station:'KSUS'});
          await new Promise(resolve=>setTimeout(resolve,10));
        }
      });
      await session.page.waitForFunction(()=>snapSafeSeq===locSeq&&current.name==='Town 7');
      await new Promise(resolve=>setTimeout(resolve,400));
      assert.equal(await session.page.evaluate(()=>renderHourly24._hrs[0].temperature),47);
      await expectText(session.page,'.precip-total',/0\.80″ rain/);await expectText(session.page,'#precipEvents',/Town 7/);
    });
    await run('partial CPC outage stays unknown independently',config('CPC partial',{cpcDown:['6:0'],cpcAbove:true}),async({page})=>{
      await expectText(page,'#cpc',/Unavailable/);
      assert.equal(await page.locator('#cpc .cpc-pill').filter({hasText:'Unavailable'}).count(),1);
      assert.equal(await page.locator('#cpc .cpc-pill').filter({hasText:/Leaning warm|Leaning wet/}).count(),3);
      assert.equal(await page.evaluate(()=>feedChecks.cpc.status),'partial');
    });
    await run('malformed alerts cannot certify a successful check',config('alerts malformed',{alertsMalformed:true}),async({page})=>{
      assert.equal(await page.evaluate(()=>feedChecks.alerts.successAt),0);
      assert.equal(await page.evaluate(()=>feedChecks.alerts.status),'unavailable');
      await expectText(page,'#alerts',/Couldn.t load alerts/);
      assert.notEqual(await page.locator('#statusDot').getAttribute('data-state'),'ready');
    });
    await run('malformed alert features remain unverified',config('broken alerts',{alertsBrokenFeature:true}),async({page})=>{
      assert.equal(await page.evaluate(()=>feedChecks.alerts.successAt),0);
      await expectText(page,'#alerts',/Couldn.t load alerts/);
    });
    await run('empty grid payload remains unavailable',config('empty grid',{gridMalformed:true}),async({page})=>{
      assert.equal(await page.evaluate(()=>feedChecks.grid.status),'unavailable');
      await expectText(page,'#fresh-grid',/Unavailable/);
      await expectText(page,'#precipEvents',/unavailable/);
      assert.equal(await page.evaluate(()=>feedChecks.hourly.status),'ready');
    });
    await run('failed refresh preserves last success without claiming freshness',config('last success'),async session=>{
      const before=await session.page.evaluate(()=>feedChecks.hourly.successAt);
      session.change(config('offline after success',{offline:true}));
      await session.page.evaluate(()=>refreshAll());
      assert.equal(await session.page.evaluate(()=>feedChecks.hourly.successAt),before);
      assert.equal(await session.page.locator('#statusDot').getAttribute('data-state'),'unavailable');
      await expectText(session.page,'#fresh-hourly',/Unavailable.*last successful check/);
      assert(!/Last updated/.test(await session.page.locator('#lastUpdate').innerText()));
    });
    await run('stopped checks age into overdue status',config('overdue'),async({page})=>{
      await page.evaluate(()=>stopSchedule());
      await page.clock.setSystemTime(new Date(base+3*60000));
      await page.evaluate(()=>freshnessCheck());
      await expectText(page,'#fresh-alerts',/Check overdue/);
      assert.notEqual(await page.locator('#statusDot').getAttribute('data-state'),'ready');
    });
    await run('request timeout leaves independent daily forecast usable',config('timeout',{hourlyHang:true,skipWait:true}),async({page})=>{
      await page.waitForFunction(()=>refreshInFlight!==null);
      await page.clock.fastForward(21000);
      await page.waitForFunction(()=>refreshInFlight===null);
      await expectText(page,'#daily',/Today/);
      await expectText(page,'#hourly24',/unavailable/);
      assert.equal(await page.evaluate(()=>feedChecks.hourly.status),'unavailable');
      assert.equal(await page.evaluate(()=>feedChecks.daily.status),'ready');
      assert(!(await page.locator('#refresh').isDisabled()));
    });
    await run('snapshot check ages survive resaving and expire independently',config('snapshot ages'),async({page})=>{
      const original=await page.evaluate(()=>{stopSchedule();saveSnapshot();return JSON.parse(localStorage.getItem(SNAP_KEY));});
      assert(!original.parts.alerts&&!original.parts.mcd);
      await page.clock.setSystemTime(new Date(base+4*H));
      const later=await page.evaluate(()=>{saveSnapshot();return JSON.parse(localStorage.getItem(SNAP_KEY));});
      assert.equal(later.feeds.daily.successAt,original.feeds.daily.successAt);
      assert(!later.parts.hourly24,'a fresh save cannot renew a four-hour-old hourly check');
      assert(!later.parts.h24loc);
    });
    await run('snapshot warning waits for its own feed verification',config('cache labels'),async session=>{
      const snapshot=await session.page.evaluate(()=>{saveSnapshot();return localStorage.getItem(SNAP_KEY);});
      const cached=await open(config('delayed cached CPC',{now:base+60000,snapshot,aqi:35,holdCpc:true,skipWait:true}));
      try{
        await cached.page.waitForFunction(()=>feedChecks.aqi.status==='ready');
        assert.equal(await cached.page.evaluate(()=>feedState(feedChecks.cpc,Date.now(),FEEDS.cpc.age)),'saved');
        assert(await cached.page.locator('#snapBar').evaluate(el=>el.classList.contains('show')));
        await expectText(cached.page,'#fresh-cpc',/Saved data/);
        await cached.releaseCpc();
        await cached.page.waitForFunction(()=>refreshInFlight===null);
        assert.equal(await cached.page.evaluate(()=>feedChecks.cpc.saved),false);
        assert(!(await cached.page.locator('#snapBar').evaluate(el=>el.classList.contains('show'))));
        assert.deepEqual(cached.errors,[]);
      }finally{await cached.context.close();}
    });
    // The NBM chart is never saved, so most saved views hold no hourly chart to read a length from.
    for(const [name,search,hours] of [['desk','',72],['classic','?desk=0',24]]){
      await run('snapshot repeat visit chart length '+name,config('chart length '+name,{search}),async session=>{
        const saved=await session.page.evaluate(()=>{
          stopSchedule();saveSnapshot();const plain=JSON.parse(localStorage.getItem(SNAP_KEY));
          document.querySelector('#hourlyOptions [data-hours="48"]').click();saveSnapshot();
          const chosen=JSON.parse(localStorage.getItem(SNAP_KEY));delete plain.parts.hourly24;
          return {none:JSON.stringify(plain),chosen:JSON.stringify(chosen)};
        });
        const view=JSON.parse(saved.chosen);assert.match(view.parts.hourly24,/data-hours="48"/);
        view.parts.hourly24=view.parts.hourly24.replace('data-hours="48"','data-hours="24"');
        for(const [label,extra,expected] of [['no saved chart',{snapshot:saved.none},hours],['a saved 48-hour chart',{snapshot:saved.chosen},48],
          ['a view saved under the old default',{storage:{lsxDeskScope:'town',lsxSnap_v27:JSON.stringify(view)}},hours]]){
          const back=await open(config('repeat visit',{search,now:base+60000,...extra}));
          try{
            assert.equal(await back.page.evaluate(()=>snapRestored),!!extra.snapshot,label+' is restored only under the current key');
            assert.equal(await back.page.evaluate(()=>hourlyHours),expected,name+' with '+label);
            await expectText(back.page,'#h24Title',new RegExp('^Next '+expected+' hours$'));
            assert.equal(await back.page.locator('#hourlyOptions [aria-pressed="true"]').getAttribute('data-hours'),String(expected));
            assert.deepEqual(back.errors,[]);
          }finally{await back.context.close();}
        }
      });
    }
    await run('climate context cache retains partial checks and expires',config('context cache'),async({page})=>{
      const checkedAt=base-H;
      await page.evaluate(checkedAt=>{
        stopSchedule();
        const cached={...ctx,ready:true,recHi:{v:90,y:'2020'},recordAsOf:ctxTodayKey(),location:locationKey(current),recordSource:ctx.recordSource||{sid:'KSTL'},attemptedDates:forecastRecordDates(smart.days,ctxTodayKey()),normalSource:{sid:'KSTL'},normalPeriod:'1991-2020',normalAttemptedDates:forecastRecordDates(smart.days,ctxTodayKey())};
        localStorage.setItem(CTX_KEY,JSON.stringify({key:'KSTL|KSTL|'+ctxTodayKey(),ctx:cached,status:'partial',checkedAt}));
        return loadClimateContext();
      },checkedAt);
      assert.equal(await page.evaluate(()=>feedChecks.context.successAt),checkedAt);
      assert.equal(await page.locator('#fresh-context').getAttribute('data-state'),'partial');
      await page.clock.setSystemTime(new Date(base+11.5*H));
      await page.evaluate(()=>loadClimateContext());
      assert.equal(await page.evaluate(()=>feedChecks.context.successAt),checkedAt);
      assert.equal(await page.locator('#fresh-context').getAttribute('data-state'),'unavailable');
      assert.equal(await page.evaluate(()=>ctx.ready),false);
    });
    for(const timezone of ['America/Chicago','UTC','America/Los_Angeles','Asia/Tokyo']){
      await run('Central weather timing in '+timezone,config('Central timing',{timezone,delayedRain:true,uv:6,aqi:35}),async({page})=>{
        await expectGuidance(page,/~7pm–1am tomorrow/);
        await expectText(page,'#hourlyDetail',/Wed 1:00 PM/);
        await expectText(page,'#fresh-alerts',/checked 1:00 PM CT/);
        assert.equal(await page.evaluate(()=>uv.now),6);
        assert.equal(await page.evaluate(()=>ctxTodayKey()),'2026-09-30');
        assert.deepEqual(await page.evaluate(()=>climPeriods()),{mtd:30,ytd:273,std:92});
      });
      await run('Central warning expiration in '+timezone,config('Central warning',{timezone,alerts:[alert('Tornado Warning',base)]}),async({page})=>{
        await expectText(page,'#alerts',/until Wed 2:00 PM/);
      });
    }
    for(const [name,now]of [['fall','2026-11-01T06:30:00Z'],['spring','2026-03-08T07:30:00Z']]){
      await run('Unix UV samples cross '+name+' DST in UTC browser',config('UV DST',{now:Date.parse(now),timezone:'UTC',uv:8}),async({page})=>{
        assert.equal(await page.evaluate(()=>uv.now),8);
        assert.equal(await page.evaluate(()=>uv.peak.t),Date.parse(now)+H);
      });
    }

    await run('hazardous air suppresses comfortable outdoor and open-window advice',config('smoke comfort',{aqi:325,temp:72}),async({page})=>{
      await expectGuidance(page,/Avoid all outdoor physical activity/);
      assert(!/Excellent outdoor|Good window-opening|Good day to keep outdoor|Use this window for strenuous/.test(await page.locator('#callRow').innerText()));
    });
    await run('daily outage preserves a successful hourly response',config('daily only outage',{dailyDown:true,aqi:35}),async({page})=>{
      await expectText(page,'#daily',/Forecast unavailable/);await durations(page);
      assert.equal(await page.evaluate(()=>feedChecks.hourly.status),'ready');
      assert.equal(await page.evaluate(()=>feedChecks.daily.status),'unavailable');
    });
    await run('missing hour keeps a visible chart gap and limits favorable advice',config('hour gap',{hourlyGap:true,aqi:35}),async({page})=>{
      await expectText(page,'#hourly24',/71 forecast hours.*gaps/);
      assert.equal((await page.locator('.h24-line').getAttribute('d')).split('M ').length-1,2);
      assert(!/Excellent outdoor|dry all day/.test(await page.locator('#callRow').innerText()));
      await expectGuidance(page,/Rain chance incomplete/);
    });
    await run('evening forecast comparisons use the high and low calendar dates',config('dated climate'),async({page})=>{
      await page.evaluate(()=>{
        const today=weatherParts().key,tomorrow=new Date(calendarDate(today).getTime()+86400000).toISOString().slice(0,10);
        Object.assign(climate,{normHi:75,normLo:50,normDate:today,fcHi:95,fcLo:60,fcHiDate:tomorrow,fcLoDate:tomorrow,fcHiLabel:' (tmrw)'});
        Object.assign(ctx,{ready:true,recordDate:today,years:40,recHi:{v:90,y:2020},recLo:{v:30,y:2020},doyHi:Array.from({length:40},(_,i)=>50+i)});
        const normalSource={sid:'KSTL',sids:['KSTL 3'],name:'St Louis'};
        Object.assign(ctx,{location:locationKey(current),recordAsOf:today,normalPeriod:'1991-2020',normalSource});
        ctx.normWeek[tomorrow]={date:tomorrow,hi:85,lo:55,normalPeriod:'1991-2020',source:normalSource,location:locationKey(current),asOf:today,checkedAt:Date.now()};
        renderVsNormal();renderContext();renderTheCall();
      });
      await expectText(page,'#cnToday',/95°.*\(\+10°\).*normal 85°/s);
      assert(!/would rank warmer/.test(await page.locator('#cnCtx').innerText()));
      assert(!/Record warmth possible|Near-record warmth/.test(await page.locator('#callRow').innerText()));
    });
    for(const now of [Date.parse('2026-10-01T02:00:00Z'),Date.parse('2027-01-01T02:00:00Z'),Date.parse('2028-02-29T02:00:00Z')])await run('tomorrow historical records fetched and rendered '+now,config('dated records',{now,climateFixture:true,datedRecords:true}),async({page})=>{
      await page.evaluate(()=>requestContext('context'));
      const result=await page.evaluate(()=>{
        const today=ctxTodayKey(),tomorrow=new Date(calendarDate(today).getTime()+86400000).toISOString().slice(0,10);
        climate.fcHiDate=tomorrow;climate.fcHi=101;renderContext();renderTheCall();
        return {today,tomorrow,record:ctx.recordsByDate&&ctx.recordsByDate[tomorrow],todayRecord:ctx.recordsByDate&&ctx.recordsByDate[today],key:CTX_KEY};
      });
      await expectText(page,'#cnCtx',/Record for .*high 100°/);
      assert.equal(result.record.recordDate,result.tomorrow);assert.equal(result.record.recHi.v,100);
      assert.equal(result.todayRecord.recHi.v,90);assert.equal(result.record.years,40);
      await expectText(page,'#cnCtx',/Record for .*high 100°/);await expectText(page,'#cnCtx',/would rank warmer than/);
      const cached=await page.evaluate(async()=>{const before=JSON.stringify(ctx.recordsByDate);await loadClimateContext();return before===JSON.stringify(ctx.recordsByDate);});assert(cached);
    });
    await run('tomorrow records outage preserves today without borrowing its record',config('record outage',{climateFixture:true,datedRecords:true,tomorrowRecordsDown:true}),async({page})=>{
      await page.evaluate(()=>requestContext('context'));
      const state=await page.evaluate(()=>{const tomorrow=new Date(calendarDate(ctxTodayKey()).getTime()+86400000).toISOString().slice(0,10);return {today:contextRecord(ctxTodayKey()).recHi.v,tomorrow:contextRecord(tomorrow),status:feedChecks.context.status};});
      assert.deepEqual(state,{today:90,tomorrow:null,status:'partial'});
    });
    for(const reason of ['newer request','location change','Central midnight'])await run('dated record response rejects '+reason,config('record race',{climateFixture:true,datedRecords:true}),async({page})=>{
      await page.evaluate(()=>requestContext('context'));
      await page.evaluate(()=>{
        stopSchedule();localStorage.removeItem(CTX_KEY);
        window.originalAcis=acisPost;window.recordRelease=null;
        acisPost=function(endpoint,params){if(/^185[02]-/.test(String(params.sdate))&&!window.recordRelease)return new Promise(resolve=>{window.recordRelease=()=>resolve({data:[['2000-'+params.edate.slice(5),150,10,0]]});});return originalAcis(endpoint,params);};
        window.oldRecordJob=loadClimateContext();
      });
      await page.waitForFunction(()=>!!window.recordRelease);
      if(reason==='Central midnight')await page.clock.setSystemTime(new Date('2026-10-01T05:01:00Z'));
      const unchanged=await page.evaluate(async reason=>{
        acisPost=originalAcis;
        if(reason==='location change')locSeq++;
        if(reason==='newer request')await loadClimateContext();
        const before=JSON.stringify(ctx),cache=localStorage.getItem(CTX_KEY);
        recordRelease();await oldRecordJob;
        return before===JSON.stringify(ctx)&&cache===localStorage.getItem(CTX_KEY);
      },reason);assert(unchanged);
    });
    await run('Central midnight fetches the next pair of historical record dates',config('record rollover',{now:Date.parse('2026-10-01T04:59:00Z'),climateFixture:true,datedRecords:true}),async session=>{
      const {page}=session;await page.evaluate(()=>requestContext('context'));
      assert.equal(await page.evaluate(()=>ctx.recordDate),'2026-09-30');
      session.change(config('after midnight',{now:Date.parse('2026-10-01T05:01:00Z'),climateFixture:true,datedRecords:true}));
      await page.clock.setSystemTime(new Date('2026-10-01T05:01:00Z'));
      await page.evaluate(()=>runDue());
      await page.waitForFunction(()=>ctx.ready&&ctx.recordDate==='2026-10-01');
      assert.deepEqual(await page.evaluate(()=>Object.keys(ctx.recordsByDate)),await page.evaluate(()=>forecastRecordDates(smart.days,ctxTodayKey())));
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(CTX_KEY)).key.split('|').at(-1)),'2026-10-01');
    });
    await run('calendar rollover retires the old climate context before refreshing',config('midnight climate'),async({page})=>{
      await page.clock.setSystemTime(new Date('2026-10-01T05:01:00Z'));
      const state=await page.evaluate(()=>{ctx.ready=true;climate.normHi=90;runDue();return {ready:ctx.ready,normal:climate.normHi};});
      assert.deepEqual(state,{ready:false,normal:null});
    });
    for(const extra of [{riverAgeMinutes:180},{riverMissingTime:true}])await run('river timestamp validation '+JSON.stringify(extra),config('river age',{river:[22,28,32],...extra}),async({page})=>{
      await expectText(page,'#rivers',/current level unverified/);
      assert.equal(await page.evaluate(()=>feedChecks.rivers.status),'unavailable');
      // The crest wording is relative to the unverified reading, so it stays withheld...
      assert(!/cresting|rising to/.test(await page.locator('#rivers').innerText()));
      // ...but the fresh forecast's own threshold crossing (32 ft over 30 ft major) is shown and promoted.
      await expectText(page,'#rivers',/Forecast reaches: ▲ 32 ft by .*major flood/i);
      assert(await page.locator('#riversCard').evaluate(e=>e.parentElement.id==='attentionCards'&&!e.classList.contains('rivers-calm')),'A verified forecast exceedance promotes the card despite an unverified reading');
    });
    await run('stale observation with a stale forecast is neither calm nor promoted',config('river age stale forecast',{river:[22,28,32],riverAgeMinutes:180,riverForecastAgeHours:72}),async({page})=>{
      await expectText(page,'#rivers',/current level unverified/);
      assert(!/Forecast reaches/.test(await page.locator('#rivers').innerText()),'A stale forecast certifies nothing');
      assert(await page.locator('#riversCard').evaluate(e=>e.parentElement.classList.contains('masonry')&&!e.classList.contains('rivers-calm')));
    });
    await run('old river forecast issuance cannot certify a new crest',config('old river forecast',{river:[22,28,32],riverForecastAgeHours:72}),async({page})=>{
      await expectText(page,'#rivers',/Forecast issuance unavailable or stale/);
      assert(!/cresting|rising to/.test(await page.locator('#rivers').innerText()));
    });
    const retainedWarning=alert('Tornado Warning',base);retainedWarning.properties.ends=new Date(base+5*60000).toISOString();
    await run('alert outage retains unexpired warnings and retires them without all-clear',config('retained warning',{alerts:[retainedWarning],pop:80,condition:'Thunderstorms',aqi:35}),async session=>{
      const {page}=session;await page.evaluate(()=>stopSchedule());
      session.change(config('alert outage',{alertsDown:true,aqi:35}));await page.evaluate(()=>loadAlerts());
      await expectText(page,'#alerts',/Tornado Warning/);await expectText(page,'#alertUpdateNote',/New warnings or cancellations cannot be verified/);
      assert.equal(await page.evaluate(()=>feedChecks.alerts.status),'unavailable');
      await expectText(page,'#radarAlertNote',/last verified/);
      await page.locator('#rsFull').click();assert(await page.locator('#radarAlertNote').isVisible());await page.keyboard.press('Escape');
      await page.clock.setSystemTime(new Date(base+6*60000));await page.evaluate(()=>tickCountdowns());
      await expectText(page,'#alerts',/Couldn.t load alerts/);
      assert.equal(await page.evaluate(()=>callLocalAlert),null);
      assert.equal(await page.evaluate(()=>lastWarnFeats.length),0);
      session.change(config('alerts recovered',{aqi:35}));await page.evaluate(()=>loadAlerts());
      assert(await page.locator('#alertUpdateNote').isHidden());await expectText(page,'#alerts',/No active/);
    });
    await run('retained warning respects message expiration before event end',config('short message',{alerts:[{...alert('Tornado Warning',base),properties:{...alert('Tornado Warning',base).properties,expires:new Date(base+60000).toISOString()}}]}),async session=>{
      const {page}=session;await page.evaluate(()=>stopSchedule());
      await expectText(page,'#alerts .ab-title',/until Wed\s+2:00 PM/);
      assert.equal(await page.locator('#alerts .a2-cd').getAttribute('data-exp'),String(base+H));
      session.change(config('outage',{alertsDown:true}));await page.evaluate(()=>loadAlerts());
      await expectText(page,'#alerts .ab-title',/until Wed\s+2:00 PM/);
      assert.equal(await page.evaluate(()=>callLocalAlert.ends),base+60000);
      await page.clock.setSystemTime(new Date(base+120000));await page.evaluate(()=>tickCountdowns());
      assert.equal(await page.evaluate(()=>lastWarnFeats.length),0);assert.equal(await page.evaluate(()=>callLocalAlert),null);
      await expectText(page,'#alertUpdateNote',/No unexpired previously verified alerts remain/);
    });
    await run('a river Flood Warning until further notice shows no invented end time',config('until further notice',{alerts:[(()=>{
      const f=alert('Flood Warning',base);
      return {...f,properties:{...f.properties,ends:null,expires:new Date(base+6*H).toISOString(),
        parameters:{...f.properties.parameters,VTEC:['/O.CON.KLSX.FL.W.0008.000000T0000Z-000000T0000Z/']}}};
    })()]}),async session=>{
      const {page}=session;await page.evaluate(()=>stopSchedule());
      await expectText(page,'#alerts .ab-title',/Flood Warning.*until further notice/);
      assert.equal(await page.locator('#alerts .a2-cd').count(),0,'an open-ended event has no countdown');
      assert.equal(await page.locator('#alerts .a2-prog').count(),0,'an open-ended event has no progress bar');
      await expectText(page,'#alerts .a2-times',/Until further notice/);
      assert(!/Invalid Date|Infinity|NaN/.test(await page.locator('#alerts').innerText()));
    });
    await run('fullscreen radar contains focus and restores the page',config('fullscreen keyboard',{delayedRain:true}),async({page})=>{
      await page.locator('#rsFull').click();
      assert.equal(await page.locator('#radarCard').getAttribute('aria-modal'),'true');
      assert(await page.locator('header').evaluate(el=>el.inert));
      assert(await page.evaluate(()=>{
        const lead=document.querySelector('#ccTake .glance-lead'), row=document.querySelector('#glance li');
        const focus=document.activeElement, title=document.getElementById('keyMessagesTitle').firstChild;
        renderTheCall(true);renderTheCall(true);
        return !!lead&&!!row&&lead.isConnected&&row.isConnected&&title.isConnected&&document.activeElement===focus;
      }),'unchanged observation/climate guidance preserves DOM nodes and fullscreen focus');
      for(let i=0;i<20;i++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>document.getElementById('radarCard').contains(document.activeElement)));}
      await page.keyboard.press('Escape');assert(!(await page.locator('header').evaluate(el=>el.inert)));
      assert.equal(await page.evaluate(()=>document.activeElement.id),'rsFull');
    });
    await run('real map basemap style failure still draws radar, then restores the basemap',config('map retry',{maps:true,mapStyleDown:true}),async session=>{
      const {page}=session;await page.evaluate(()=>requestContext('stations'));
      await page.waitForFunction(()=>mapsInFlight===null&&rvMap&&stnMap);
      await expectText(page,'#radar',/Basemap unavailable/);await expectText(page,'#stnmap',/Basemap unavailable/);
      assert.equal(await page.evaluate(()=>rvBase),null);
      await page.waitForFunction(()=>radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      assert.equal(await page.locator('#radar [data-retry-maps]').count(),0);
      // The scheduled radar refresh (runDue -> refreshRadarLayer), not just refreshAll(), must heal it.
      session.change(config('map recovered',{maps:true}));await page.evaluate(()=>refreshRadarLayer());
      await page.waitForFunction(()=>rvMap&&stnMap&&rvBase&&stnBase&&radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      assert.equal(await page.locator('#radar .basemap-note, #stnmap .basemap-note').count(),0);
      assert.equal(await page.locator('#radar.no-basemap, #stnmap.no-basemap').count(),0);
      await page.locator('#radarPlay').click();
      await page.waitForFunction(()=>radarPlaying);
      await page.locator('#radarPlay').click();assert.equal(await page.evaluate(()=>radarPlaying),false);
      await page.locator('#rsFull').click();await page.keyboard.press('Escape');
      assert.equal(await page.locator('#radar .leaflet-container').count(),0);
      assert.equal(await page.locator('#radar').evaluate(el=>el.classList.contains('leaflet-container')),true);
    },1280);
    await run('stations requested during a basemap-only retry still get their map',config('upgrade race',{maps:true,mapStyleDown:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>mapsInFlight===null&&rvMap&&!rvBase);
      assert.equal(await page.evaluate(()=>stnMap),null);
      session.change(config('upgrade race recovered',{maps:true}));
      // Same tick: the scheduled radar refresh starts the upgrade, then the reader reaches the obs card.
      assert(await page.evaluate(()=>{refreshRadarLayer();const upgrading=mapsInFlight!==null;requestContext('stations');return upgrading;}));
      await page.waitForFunction(()=>mapsInFlight===null&&rvBase&&stnMap&&stnBase);
      assert.equal(await page.locator('#stnmap .leaflet-map-pane').count(),1);
    },1280);
    await run('real map libraries recover after an initial CDN failure',config('map CDN retry',{maps:true,mapLibrariesDown:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>mapsInFlight===null);
      await expectText(page,'#radar',/Map didn.t load/);
      session.change(config('map CDN recovered',{maps:true}));
      await page.locator('#radar [data-retry-maps]').click();
      await page.evaluate(()=>requestContext('stations'));
      await page.waitForFunction(()=>rvMap&&stnMap&&radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      assert.equal(await page.locator('#radar').evaluate(el=>el.classList.contains('leaflet-container')),true);
      const mapStyles=await page.evaluate(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].map(n=>({href:n.href,media:n.media,loaded:!!n.sheet})));
      assert.equal(await page.locator('#radar .leaflet-map-pane').evaluate(el=>getComputedStyle(el).position),'absolute',JSON.stringify(mapStyles));
    },1280);
    await run('map bootstrap rejects integrity-mismatched dependency bytes',config('bad integrity',{maps:true,badMapIntegrity:true,productionCsp:true,search:'?debug'}),async({page,errors})=>{
      await page.waitForFunction(()=>mapsInFlight===null);
      await expectText(page,'#radar',/Retry maps/);
      await page.locator('#radarCard .map-diagnostics summary').click();await page.waitForFunction(()=>document.querySelector('.map-diagnostics pre').textContent.length>0);
      await expectText(page,'#radarCard',/integrity/);
      assert.equal(await page.evaluate(()=>!!window.L),false);
      // WebKit reports its deliberate SRI rejection as a page error as well as rejecting fetch.
      assert(errors.every(e=>/cdnjs\.cloudflare\.com\/ajax\/libs\/leaflet\/1\.9\.4\/leaflet\.min\.js due to access control checks\.$/.test(e)));errors.length=0;
      assert.equal(await page.locator('#radar .leaflet-map-pane').count(),0);
    });
    await run('mobile map bootstrap timeout retry and late script completion',config('script stalled',{maps:true,mapScriptHang:true,skipWait:true,touch:true,productionCsp:true,search:'?debug'}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>mapBoot.events.some(x=>x.includes('Requesting leaflet')));
      assert.notEqual(await page.evaluate(()=>document.readyState),'loading');
      await expectText(page,'#radar',/Loading map/);
      assert.equal(await page.locator('#rsTabs .rs-tab.on').count(),0);
      await page.clock.runFor(21000);await page.waitForFunction(()=>mapsInFlight===null);
      await expectText(page,'#radar',/Retry maps/);await page.locator('#radarCard .map-diagnostics summary').tap();await page.waitForFunction(()=>document.querySelector('.map-diagnostics pre').textContent.length>0);await expectText(page,'#radarCard',/leaflet.*cdnjs.cloudflare.com/s);
      await expectText(page,'#radarTime',/unavailable/);
      assert(await page.locator('#radar [data-retry-maps]').isVisible());
      await page.locator('#radar [data-retry-maps]').tap();await page.waitForFunction(()=>mapsInFlight!==null);
      await page.clock.runFor(21000);await page.waitForFunction(()=>mapsInFlight===null);
      await expectText(page,'#radar',/Retry maps/);
      session.change(config('script recovered',{maps:true,touch:true}));
      await page.locator('#radar [data-retry-maps]').tap();
      await page.evaluate(()=>Promise.all([ensureMaps(),ensureMaps()]));
      await page.waitForFunction(()=>rvMap&&radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      await page.evaluate(()=>{window.savedLeaflet=L;window.savedRadar=rvMap;});
      await session.releaseMapScripts();await page.waitForTimeout(100);
      assert(await page.evaluate(()=>L===savedLeaflet&&rvMap===savedRadar));
      assert.equal(await page.locator('#radar .leaflet-map-pane').count(),1);
      assert.equal(await page.locator('#radar .leaflet-control-zoom').count(),1);
      assert(await page.locator('#radar .leaflet-tile-loaded').count()>0);
      await page.locator('#rsFull').tap();await page.locator('#rsFull').tap();
    },390);
    await run('loaded print-only map CSS recovers with healthy scripts',config('print CSS',{maps:true}),async({page})=>{
      await page.waitForFunction(()=>rvMap&&mapsInFlight===null);
      const before=await page.evaluate(()=>{const links=[...document.querySelectorAll('link[rel="stylesheet"]')].filter(n=>/leaflet\/1\.9\.4\/|maplibre-gl@5\.24\.0\//.test(n.href));links.forEach(n=>n.media='print');return links.map(n=>!!n.sheet);});
      assert.deepEqual(before,[true,true]);
      await page.evaluate(()=>ensureMapLibraries());
      assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].filter(n=>/leaflet\/1\.9\.4\/|maplibre-gl@5\.24\.0\//.test(n.href)).map(n=>n.media)),['all','all']);
      assert.equal(await page.locator('#radar .leaflet-map-pane').evaluate(n=>getComputedStyle(n).position),'absolute');
    },1280);
    await run('real map without WebGL still draws radar and restores the basemap later',config('WebGL recovery',{maps:true,webglBlocked:true}),async({page})=>{
      await page.waitForFunction(()=>mapsInFlight===null&&rvMap);
      await expectText(page,'#radar',/Basemap unavailable \(WebGL unavailable\)/);
      assert.equal(await page.evaluate(()=>rvBase),null);
      await page.evaluate(()=>requestContext('stations'));
      await page.waitForFunction(()=>mapsInFlight===null&&stnMap);
      await expectText(page,'#stnmap',/Basemap unavailable \(WebGL unavailable\)/);
      await page.waitForFunction(()=>radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      assert.equal(await page.locator('#radar [data-retry-maps], #stnmap [data-retry-maps]').count(),0);
      await page.locator('#rsFull').click();
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'rsFull');
      // Restore the graphics capability without navigating or reloading the page.
      await page.evaluate(()=>{window.testWebglBlocked=false;window.degradedRadar=rvMap;window.degradedStation=stnMap;});
      await page.evaluate(()=>ensureMaps());
      await page.waitForFunction(()=>mapsInFlight===null&&rvBase&&stnBase&&radarFrames.length>1&&radarFrames.every(f=>f.layer._ok>0));
      assert(await page.evaluate(()=>rvMap===window.degradedRadar&&stnMap===window.degradedStation),'the basemap joins the existing maps');
      assert.equal(await page.locator('#radar .basemap-note, #stnmap .basemap-note').count(),0);
      for(const id of ['radar','stnmap']){
        assert.equal(await page.locator('#'+id+' .leaflet-map-pane').count(),1);
        assert.equal(await page.locator('#'+id+' .leaflet-control-zoom').count(),1);
        assert.equal(await page.locator('#'+id+' [data-retry-maps]').count(),0);
      }
      await page.evaluate(async()=>{window.recoveredRadar=rvMap;window.recoveredStation=stnMap;await Promise.all([ensureMaps(),ensureMaps(),ensureMaps()]);});
      assert(await page.evaluate(()=>rvMap===window.recoveredRadar&&stnMap===window.recoveredStation));
      await page.locator('#rsFull').click();assert.equal(await page.locator('#radarCard').getAttribute('aria-modal'),'true');await page.keyboard.press('Escape');
      await page.locator('#radarPlay').click();
      const before=await page.evaluate(()=>radarIdx);await page.clock.runFor(950);
      assert.notEqual(await page.evaluate(()=>radarIdx),before);
      await page.locator('#radarPlay').click();
    },1165);
    await run('real station WebGL failure leaves an initialized radar intact',config('station WebGL recovery',{maps:true,webglBlocked:true}),async({page})=>{
      await page.waitForFunction(()=>mapsInFlight===null&&rvMap);
      await page.evaluate(()=>{window.testWebglBlocked=false;});
      await page.evaluate(()=>ensureMaps());
      await page.waitForFunction(()=>mapsInFlight===null&&rvMap&&rvBase&&radarFrames.length>1);
      await page.evaluate(()=>{window.initialRadar=rvMap;window.initialBase=rvBase;window.testWebglBlocked=true;return requestContext('stations');});
      await page.waitForFunction(()=>mapsInFlight===null&&stnMap);
      await expectText(page,'#stnmap',/Basemap unavailable \(WebGL unavailable\)/);
      assert(await page.evaluate(()=>rvMap===window.initialRadar&&rvBase===window.initialBase));
      await page.evaluate(()=>{window.testWebglBlocked=false;});
      await page.evaluate(()=>ensureMaps());
      await page.waitForFunction(()=>mapsInFlight===null&&stnBase);
      assert(await page.evaluate(()=>rvMap===window.initialRadar));
      assert.equal(await page.locator('#radar .leaflet-map-pane').count(),1);
      assert.equal(await page.locator('#stnmap .leaflet-map-pane').count(),1);
      assert.equal(await page.locator('#stnmap .leaflet-control-zoom').count(),1);
      assert.equal(await page.locator('#stnmap').evaluate(n=>!!n.closest('.map-unavailable')),false);
    },1165);
    await run('real map tile failure cannot read as clear radar',config('tile failure',{maps:true,mapTilesDown:true}),async({page})=>{
      await page.waitForFunction(()=>rvMap&&radarDown());
      await expectText(page,'#radarTime',/radar unavailable/);
    },1280);


    await run('malformed daily periods preserve hourly chart and near-term guidance',config('daily malformed',{dailyMalformed:true,aqi:35}),async({page})=>{
      await expectText(page,'#daily',/Forecast unavailable/);await durations(page);
      assert.equal(await page.evaluate(()=>feedChecks.hourly.status),'ready');
      assert(await page.locator('#callRow').innerText());
    });
    await run('unverified alerts and AQI visibly limit outdoor guidance',config('unknown exposure'),async({page})=>{
      assert.equal(await page.evaluate(()=>briefingComfortAllowed()),false);
      assert(!/Excellent outdoor|Good window-opening/.test(await page.locator('#callRow').innerText()));
      await page.evaluate(()=>{feedChecks.alerts.status='unavailable';renderTheCall();});
      await expectText(page,'#briefStatus',/Alerts unverified/);
    });
    await run('storm warning cannot coexist with favorable night ventilation',config('night warning',{now:Date.parse('2026-10-01T02:00:00Z'),temp:65,aqi:35}),async({page})=>{
      const text=await page.evaluate(()=>{
        const H=bottomLineHours(smart.hourlyAll);H.forEach(h=>{h.rh=40;h.dew=45;h.thund=false;});
        const candidates=bottomLineHourlyCandidates(H,{now:new Date(),aqi:35,allowComfort:true});
        candidates.push(bottomCandidate(95,'bolt','storm','Storm','Storms','Storms nearby','Go indoors','danger'));
        return JSON.stringify(buildBottomLine(candidates,{event:'Severe Thunderstorm Warning',level:'warning'}));
      });
      assert(!/Good window-opening|Excellent outdoor/.test(text));
    });
    await run('individual context content updates pack before next paint',config('context growth'),async({page})=>{
      const overlaps=await page.evaluate(async()=>{
        const m=document.querySelector('.masonry'),first=[...m.children].filter(c=>c.classList.contains('card')).sort((a,b)=>a.offsetTop-b.offsetTop)[0];
        const content=document.createElement('div');content.style.height='600px';first.appendChild(content);
        // Mutation observers run in this checkpoint, before the next animation frame.
        await Promise.resolve();
        const boxes=[...m.children].filter(c=>c.classList.contains('card')).map(c=>({id:c.id,r:c.getBoundingClientRect()}));
        const collisions=boxes.flatMap((a,i)=>boxes.slice(i+1).filter(b=>Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left)>1&&Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>1).map(b=>[a.id,b.id]));
        content.remove();return collisions;
      });
      assert.deepEqual(overlaps,[],'Feed growth must not leave overlapping hit targets until the next frame');
    },1280);
    await run('individual context repack preserves a pressed disclosure',config('pressed disclosure'),async({page})=>{
      const summary=page.locator('#climateCard .context-toggle');
      // Resize inside the real pointerdown, after the masonry capture guard runs.
      // Locator click resolves a stable hit target; split raw coordinates can miss
      // the disclosure when unrelated startup layout finishes before pointerdown.
      await summary.evaluate(el=>el.addEventListener('pointerdown',()=>{
        window.pressedDisclosureGuard=masonryPointerActive;
        const m=document.querySelector('.masonry');m.style.width=(m.clientWidth-40)+'px';layoutMasonry();
      },{once:true}));
      await summary.click();
      assert.equal(await page.evaluate(()=>window.pressedDisclosureGuard),true,
        'The real disclosure pointerdown must activate the repack guard before resize');
      await page.waitForFunction(()=>document.getElementById('climateCardBody').hidden);
      await page.evaluate(()=>{document.querySelector('.masonry').style.width='';layoutMasonry();});
      await noCardOverlap(page);assert.equal(await summary.getAttribute('aria-expanded'),'false');
    },1280);
    // TEMPORARY: records why the first tap on an outlook line sometimes opens nothing in WebKit. Remove before merge.
    if(browserName==='webkit'||process.env.TAP_TRACE)for(let n=0;n<40;n++)await run('individual context tap trace '+n+(n%4<2?' loading':' settled'),config('individual context',{touch:true,aqi:35}),async({page})=>{
      const settled=n%4>=2,t0=Date.now();
      await page.evaluate(()=>{
        window.EV=[];const cell=()=>{const c=document.getElementById('ol-cpc'),r=c.getBoundingClientRect();return 'cell '+Math.round(r.top)+'..'+Math.round(r.bottom)+' sy'+Math.round(scrollY)+' press='+(outlookPressed&&outlookPressed.cell.id);};
        const real=()=>Math.round(new Event('x').timeStamp);
        window.note=m=>EV.push(real()+' '+m+' | '+cell());
        for(const t of ['touchstart','touchend','touchcancel','pointerdown','pointerup','pointercancel','mousedown','mouseup','click','scroll'])window.addEventListener(t,e=>note([t,e.pointerType,'primary='+e.isPrimary,'b='+e.button,'d='+e.detail,(e.target.closest?.('.ol-cell')||e.target).id||e.target.className||e.target.nodeName,Math.round(e.clientX)+','+Math.round(e.clientY)].join(' ')),true);
        for(const f of ['outlookOpen','resetOutlook','layoutMasonry']){const was=window[f];window[f]=function(){note('call '+f+' '+(arguments[0]||''));return was.apply(this,arguments);};}
        const sizes=new Map();new ResizeObserver(es=>es.forEach(e=>{const id=e.target.id,h=Math.round(e.target.offsetHeight),o=sizes.get(id);sizes.set(id,h);if(o!==undefined&&o!==h)note('size '+id+' '+o+'>'+h);})).observe(document.body);
        const ro=new ResizeObserver(es=>es.forEach(e=>{const id=e.target.id,h=Math.round(e.target.offsetHeight),o=sizes.get(id);sizes.set(id,h);if(o!==undefined&&o!==h)note('size '+id+' '+o+'>'+h);}));
        document.querySelectorAll('.card[id]').forEach(c=>ro.observe(c));note('start');
      });
      const top=()=>page.locator('#ol-cpc').evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY));
      if(settled){let last=await top(),same=0;for(let i=0;i<60&&same<10;i++){await page.waitForTimeout(100);const now=await top();same=now===last?same+1:0;last=now;}await page.evaluate(()=>note('settled'));}
      if(!await page.locator('#cpcCard').evaluate(e=>e.hidden)){console.log('TRACE',n,'card already open');return;}
      await page.locator('#outlookCells [aria-controls="cpcCard"]').first().tap();
      const now=await page.locator('#cpcCard').isVisible();await page.evaluate(()=>note('checked'));
      await page.waitForTimeout(1000);const later=await page.locator('#cpcCard').isVisible();
      console.log('TRACE',n,settled?'settled':'loading','open now',now,'open 1s later',later,(Date.now()-t0)+'ms');
      if(!now||n<4){const ev=await page.evaluate(()=>EV),at=ev.findIndex(e=>/checked/.test(e));console.log(ev.slice(Math.max(0,at-35),at+1).concat(ev.slice(at+1).filter(e=>!/ scroll /.test(e)).slice(0,20)).join('\n').replace(/undefined/g,'-'));}
      assert(now,'trace '+n+' opened on tap');
    },n%2?390:320);
    for(const width of [320,390,1280])await run('individual context touch and layout '+width,config('individual context',{touch:true,aqi:35}),async({page})=>{
      assert.equal(await page.locator('#compactView').count(),0);
      // Calm outlook cards fold behind the outlook row; a touch on their cell brings them back.
      for(const id of ['droughtCard','cpcCard','riskCard','riversCard'])if(await page.locator('#'+id).evaluate(e=>e.hidden)){
        await page.locator('#outlookCells [aria-controls="'+id+'"]').first().tap();assert(await page.locator('#'+id).isVisible(),id+' opens from its outlook cell on touch');
      }
      // The discussion and station plot start folded. Climate has gaps in this fixture, so it stays open.
      const afdToggle=page.locator('#afdCard .context-toggle');
      assert.equal(await afdToggle.getAttribute('aria-expanded'),'false');assert(await page.locator('#afdCardBody').isHidden(),'Forecast discussion starts folded');
      assert(await page.locator('#afdDiscussionLink').isVisible(),'Full discussion link stays visible while folded');
      await afdToggle.tap();assert(await page.locator('#afdCardBody').isVisible(),'Forecast discussion opens on a touch tap');
      for(const id of ['afdCard','obsCard','climateCard','droughtCard','cpcCard']){
        const toggle=page.locator('#'+id+' .context-toggle'),body=page.locator('#'+id+'Body');
        assert.equal(await toggle.getAttribute('aria-controls'),id+'Body');
        // The station plot starts closed: its map is an empty box until someone asks for it.
        if(id==='obsCard'){assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.tap();}
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        await toggle.tap();assert(await body.isHidden(),id+' must collapse after a touch tap');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        await toggle.tap();assert(await body.isVisible());assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      }
      await page.locator('#climateCard .context-toggle').tap();
      await page.locator('#obsCard .context-toggle').tap();
      assert(await page.locator('#afdCardBody').isVisible());
      for(const id of ['alertsCard','callCard','currentCard','radarCard','h24Card','riskCard','riversCard'])assert(await page.locator('#'+id).isVisible());
      await noCardOverlap(page);await noOverflow(page);
      if(await page.locator('#jumpMore').isVisible()) await page.locator('#jumpMore').tap();
      await page.locator('#jumpNav a[href="#climateCard"]').tap();
      assert.equal(await page.locator('#jumpMore').getAttribute('aria-expanded'),'false');
      assert(await page.locator('#climateCardBody').isVisible());
      await noCardOverlap(page);
      await page.locator('#rsFull').tap();
      assert.equal(await page.locator('#radarCard').getAttribute('role'),'dialog');
      await noOverflow(page);await page.locator('#rsFull').tap();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'rsFull');
    },width);
    await run('weather timeline orders Central events and withdraws independent failures',config('timeline',{timezone:'Asia/Tokyo',delayedRain:true,wave:9,gusts:[[0,96,64.37376]]}),async session=>{
      const {page}=session, timeline=page.locator('#weatherTimeline');
      await timeline.locator('summary').press('Enter');
      await expectText(page,'#timelineEvents',/Gusts to 40 mph/);
      await expectText(page,'#timelineEvents',/Sunset/);
      await expectText(page,'#timelineEvents',/7:00 PM CDT.*80% chance of precipitation/s);
      const times=await timeline.locator('time').evaluateAll(nodes=>nodes.map(t=>Date.parse(t.dateTime)));
      assert(times.every((t,i)=>!i||t>times[i-1]));
      session.change(config('timeline no gusts',{gridDown:true}));
      await page.evaluate(()=>loadForecastGrid());
      assert(await timeline.evaluate(e=>e.open),'Grid failure leaves the disclosure open');
      assert.doesNotMatch(await timeline.innerText(),/Gusts to/);
      await expectText(page,'#timelineNote',/Gust data is incomplete/);
      await expectText(page,'#timelineEvents',/80% chance/);
      await page.evaluate(()=>{feedChecks.hourly.successAt=Date.now()-FEEDS.hourly.age-1;freshnessCheck();});
      assert(await timeline.isHidden());
      assert.equal(await page.locator('#timelineEvents li').count(),0);
    },390);
    const heatFirst=alert('Extreme Heat Warning',base);heatFirst.properties.severity='Extreme';
    const radarWarning=alert('Severe Thunderstorm Warning',base);
    radarWarning.properties.instruction='First sentence. Second official sentence.\n\nMore detail.';
    await run('storm layout prioritizes simultaneous radar warning without changing NWS text',config('multiple',{search:'?desk=0',alerts:[heatFirst,radarWarning]}),async session=>{
      const {page}=session;
      await expectText(page,'#activeBarText',/Severe Thunderstorm Warning.*town point/i);
      await expectText(page,'.priority-action',/First sentence. Second official sentence/);
      await expectText(page,'#stormCountdown',/left/);
      assert.equal(await page.locator('.warning-live').getAttribute('href'),'#alertsCard');
      await page.locator('.storm-radar').click();
      assert.equal(await page.evaluate(()=>location.hash),'#radarCard');
      session.change(config('no verification',{alertsDown:true}));await page.evaluate(()=>loadAlerts());
      assert(await page.locator('#stormCountdown').isHidden());
      assert.equal(await page.locator('.warning-live').count(),0);
      await expectText(page,'#activeBarText',/cannot be confirmed/);
    },320);
    const countyWarning=alert('Severe Thunderstorm Warning',base);
    countyWarning.geometry=null;
    countyWarning.properties.instruction='Current county guidance.';
    countyWarning.properties.expires=new Date(base+10*60000).toISOString();
    const pendingWarning=alert('Severe Thunderstorm Warning',base);
    // Cross the onset within the two-minute alert freshness window. A longer
    // simulated sleep also makes verification depend on a racing network refresh.
    pendingWarning.properties.onset=new Date(base+30000).toISOString();
    pendingWarning.properties.instruction='New polygon guidance.';
    await run('storm layout respects the onset of a second segment',config('segments',{search:'?desk=0',alerts:[pendingWarning,countyWarning]}),async({page})=>{
      await expectText(page,'#activeBarText',/selected county/);
      await expectText(page,'.priority-action',/Current county guidance/);
      assert.equal(await page.locator('#stormCountdown').getAttribute('data-exp'),String(base+10*60000));
      await page.clock.fastForward(31000);
      await expectText(page,'#activeBarText',/Town point inside/);
      await expectText(page,'.priority-action',/New polygon guidance/);
      assert.equal(await page.locator('#stormCountdown').getAttribute('data-exp'),String(base+H));
      await page.evaluate(()=>{feedChecks.alerts.successAt=Date.now()-FEEDS.alerts.age-1;freshnessCheck();});
      await expectText(page,'#activeBarText',/cannot be confirmed/);
      assert(await page.locator('#stormCountdown').isHidden());
      assert.equal(await page.locator('.warning-live').count(),0);
    },390);
    await run('storm layout does not claim point coverage when zones fail',config('unknown',{search:'?desk=0',pointsDown:true,alerts:[alert('Tornado Warning',base,true)]}),async({page})=>{
      await expectText(page,'#activeBarText',/Local coverage is unverified/);
      assert(await page.locator('#stormCountdown').isHidden());
      assert.equal(await page.locator('.priority-action,.warning-live').count(),0);
      assert(await page.locator('#dayAhead').isHidden());
    },390);
    const stormReports=[['FUNNEL CLOUD',9,38.80,-90.88,'','2 W Lake St. Louis'],['HAIL',17,38.81,-90.85,1.75,'Wentzville'],['TSTM WND DMG',21,38.78,-90.70,'',"O'Fallon"],['HAIL',5,37.2,-93.3,1,'Springfield','SGF']];
    for(const width of [390,1280])await run('storm layout follows a covering warning '+width,config('storm layout',{search:'?desk=0',alerts:[alert('Tornado Warning',base),alert('Severe Thunderstorm Warning',base,true)],reports:stormReports}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>document.querySelectorAll('#reports .lsr-row').length===3);
      assert(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active')),'A covering Tornado Warning turns the storm layout on');
      await expectText(page,'#activeBarText',/Tornado Warning covers this location/);
      assert(await page.locator('#dayAhead').isHidden(),'Routine summary defers to the warning');
      assert.deepEqual(await page.evaluate(()=>[...document.querySelector('.top-band').children].map(e=>e.id||e.className)),['radarCard','now-stack'],'Radar leads in the DOM, so reading and tab order match the screen');
      await expectText(page,'#reports',/Funnel cloud.*Lake St. Louis.*of you/s);
      assert(!/Springfield/.test(await page.locator('#reports').innerText()),'Only the St. Louis office reports');
      for(const id of ['forecastCard','outlookCard','contextPack'])assert(await page.locator('#'+id).isHidden(),id+' folds during the warning');
      for(const id of ['h24Card','callCard','alertsCard','activeFold'])assert(await page.locator('#'+id).isVisible(),id+' stays on the page');
      await page.locator('#activeFoldChips [data-show="forecast"]').click();
      assert(await page.locator('#forecastCard').isVisible(),'A fold chip puts its section back');
      await page.evaluate(()=>document.querySelector('#jumpNav a[href="#riversCard"]').click());
      assert(await page.locator('#contextPack').isVisible(),'A jump link into the folded context opens it');
      await page.locator('#activeToggle').click();
      assert(!(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active'))),'The reader can switch back to the usual layout');
      assert.deepEqual(await page.evaluate(()=>[...document.querySelector('.top-band').children].map(e=>e.id||e.className)),['now-stack','radarCard']);
      assert(await page.locator('#reportsCard').isHidden());assert.equal(await page.locator('#activeToggle').innerText(),'Show the storm layout');
      await page.evaluate(()=>loadAlerts());
      assert(!(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active'))),'The choice survives an alert refresh');
      await page.locator('#activeToggle').click();
      assert(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active')));
      session.change(config('storm over',{reports:stormReports}));await page.evaluate(()=>loadAlerts());
      await expectText(page,'#activeBarText',/has ended.*stays until/);
      assert(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active')),'The layout holds after the warning ends');
      await page.clock.runFor(31*60000);
      await page.waitForFunction(()=>!document.documentElement.classList.contains('lsx-active'));
      assert(await page.locator('#activeBar').isHidden());
      assert.equal(await page.evaluate(()=>deferredFeeds.reports),false,'Storm reports stop polling with the layout');
      assert(await page.locator('#forecastCard').isVisible());
    },width);
    await run('storm layout transitions keep every state honest',config('storm transitions',{search:'?desk=0',alerts:[alert('Tornado Warning',base)],reports:stormReports}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>document.querySelectorAll('#reports .lsr-row').length===3);
      // A fold button moves focus into what it reveals.
      await page.locator('#activeFoldChips [data-show="outlook"]').focus();await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'outlookTitle','Focus follows the revealed section');
      // "Show card" reaches a card inside the folded context pack.
      const cell=page.locator('#outlookCells .ol-cell[aria-expanded="false"]').first();
      assert(await cell.count(),'This scenario needs a folded outlook card to open');
      const id=await cell.getAttribute('aria-controls');await cell.click();
      assert(await page.locator('#'+id).isVisible(),id+' is reachable from its cell during the storm layout');
      assert(await page.evaluate(id=>document.getElementById(id).contains(document.activeElement),id),'Focus lands in the opened card');
      // The visible fold summary carries the same overdue qualifier as the hidden cell.
      await page.evaluate(()=>{feedChecks.risk.status='ready';feedChecks.risk.successAt=Date.now()-FEEDS.risk.age-1;freshnessCheck();});
      await expectText(page,'#foldOutlook',/check overdue/);
      await page.evaluate(()=>{feedChecks.risk.successAt=Date.now();freshnessCheck();});
      // A reports response landing after the reader leaves the layout cannot repaint.
      await page.evaluate(()=>{const job=loadReports();document.getElementById('activeToggle').click();return job;});
      assert.equal(await page.evaluate(()=>lastReports.length),0,'No reports or dots after exit');
      // Storm layout switched on while fullscreen was open takes effect when fullscreen closes.
      // Fullscreen makes the rest of the page inert, so the switch arrives as a state change (as a new warning would).
      await page.evaluate(()=>{setRadarFull(true);activeState.optOut=false;applyActiveMode();});
      assert.deepEqual(await page.evaluate(()=>[...document.querySelector('.top-band').children].map(e=>e.id||e.className)),['now-stack','radarCard'],'Fullscreen defers the move');
      await page.evaluate(()=>setRadarFull(false));
      assert.deepEqual(await page.evaluate(()=>[...document.querySelector('.top-band').children].map(e=>e.id||e.className)),['radarCard','now-stack'],'Closing fullscreen applies it');
      // An alert outage with the warning still retained: the bar says it cannot be confirmed.
      session.change(config('storm alerts down',{alerts:[alert('Tornado Warning',base)],alertsDown:true,reports:stormReports}));
      await page.evaluate(()=>{feedChecks.alerts.successAt=Date.now()-FEEDS.alerts.age-1;return loadAlerts();});
      await expectText(page,'#activeBarText',/cannot be confirmed/);
      assert(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active')),'An outage keeps the storm layout');
      // A location reset clears the old place's reports even when the layout is already off, so no
      // exit cleanup runs: only the reset's own clear can empty them.
      await page.evaluate(()=>{activeState.optOut=true;applyActiveMode();});
      assert(!(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active'))));
      await page.evaluate(()=>renderStormReports([{kind:{k:'H',label:'Hail',tone:'hail'},type:'HAIL',mag:'',city:'Old',county:'',st:'',source:'',remark:'',time:Date.now(),lat:38.8,lon:-90.7,mi:1,deg:0}]));
      assert.equal(await page.evaluate(()=>lastReports.length),1);
      // The real order of a location change: the old place's alert state goes first, then the UI resets.
      await page.evaluate(()=>{resetLocationState();clearLocationUI();});
      assert.deepEqual(await page.evaluate(()=>[lastReports.length,deferredFeeds.reports,lsrLayer===null]),[0,false,true],'A location reset clears reports and dots without restarting demand');
    },1280);
    await run('unreadable storm reports are a gap, not an all-clear',config('bad reports',{alerts:[alert('Tornado Warning',base)],reports:[['HAIL',5,null,null,1,'Nowhere']]}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>/could not be read/.test(document.getElementById('reports').innerText));
      assert(!/No reports/.test(await page.locator('#reports').innerText()));
      assert.equal(await page.locator('#fresh-reports').getAttribute('data-state'),'partial');
      assert(await page.locator('#reportsCard #fresh-reports').isVisible(),'The partial check stays on its card');
      // A readable report beside an unreadable one: show the readable one and say one more could not be read.
      session.change(config('mixed reports',{alerts:[alert('Tornado Warning',base)],reports:[['HAIL',5,null,null,1,'Nowhere'],['HAIL',8,38.81,-90.85,1,'Wentzville']]}));
      await page.evaluate(()=>loadReports());
      assert.equal(await page.locator('#reports .lsr-row').count(),1);await expectText(page,'#reports',/1 more could not be read/);
      // Past the cap the card says how many it is showing.
      session.change(config('many reports',{alerts:[alert('Tornado Warning',base)],reports:Array.from({length:15},(_,i)=>['HAIL',i+1,38.81,-90.85,1,'Town '+i])}));
      await page.evaluate(()=>loadReports());
      assert.equal(await page.locator('#reports .lsr-row').count(),12);await expectText(page,'#reports',/Showing the latest 12 of 15 reports/);
    });
    await run('storm reports cannot repaint when the hold expires mid-response',config('hold expiry',{alerts:[alert('Tornado Warning',base)],reports:stormReports}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>document.querySelectorAll('#reports .lsr-row').length===3);
      session.change(config('hold expiry, warning gone',{reports:stormReports}));
      // The warning is gone and the hold has run out, but nothing has synchronized the layout yet. The
      // next report response is what triggers that synchronization, inside feedUpdate().
      const state=await page.evaluate(()=>{callLocalAlert=null;activeState.lastHit=Date.now()-31*60000;
        return loadReports().then(()=>({active:document.documentElement.classList.contains('lsx-active'),requested:deferredFeeds.reports,reports:lastReports.length,dots:lsrLayer===null,
          // Measured in the same task as the exit: the reappearing context pack is already packed.
          squeezed:[...document.querySelectorAll('#contextPack>.card:not([hidden])')].filter(c=>getComputedStyle(c).display!=='none'&&c.getBoundingClientRect().width<160).length}));});
      assert.deepEqual(state,{active:false,requested:false,reports:0,dots:true,squeezed:0},'The response that ends the layout cannot repaint reports or dots, and the pack returns packed');
    });
    await run('storm layout ignores distant warnings and keeps a report outage visible',config('distant storm',{alerts:[alert('Tornado Warning',base,true)]}),async session=>{
      const {page}=session;
      assert(!(await page.evaluate(()=>document.documentElement.classList.contains('lsx-active'))),'A warning elsewhere keeps the usual layout');
      assert.equal(await page.evaluate(()=>deferredFeeds.reports),false,'A calm layout makes no storm report requests');
      assert(!session.requests.some(u=>u.includes('mesonet.agron.iastate.edu')));
      session.change(config('local storm, reports down',{alerts:[alert('Severe Thunderstorm Warning',base)],reportsDown:true}));await page.evaluate(()=>loadAlerts());
      await page.waitForFunction(()=>/unavailable/.test(document.getElementById('reports').innerText));
      assert(await page.locator('#fresh-reports').isVisible(),'A report outage stays on its card');
      assert.equal(await page.locator('#reportsCard #fresh-reports').count(),1);
    });
    // WebKit drops a click whose pressed text was replaced, even by the same words. The text check
    // catches that in every engine; the click check proves it in WebKit.
    for(const [name,search] of [['desk',undefined],['classic','?desk=0']])await run('individual context outlook click survives an update '+name,config('outlook press',{search}),async({page})=>{
      await page.evaluate(()=>{
        stopSchedule();window.outlookHits=0;
        document.getElementById('ol-cpc').addEventListener('click',()=>outlookHits++);
      });
      const calm=value=>({state:'calm',value,sub:'',verified:true});
      for(const [label,value] of [['the same text','Steady'],['new text','Changed']]){
        await page.evaluate(info=>{outlookHits=0;outlookOpened={};setOutlook('cpc',info);document.getElementById('ol-cpc').scrollIntoView({block:'center',behavior:'instant'});},calm('Steady'));
        await page.clock.runFor(500);
        const text=page.locator('#ol-cpc .ol-v'),box=await text.boundingBox();
        await page.mouse.move(box.x+10,box.y+box.height/2);await page.mouse.down();
        const kept=await page.evaluate(info=>{
          const node=document.querySelector('#ol-cpc .ol-v').firstChild;setOutlook('cpc',info);
          return node.isConnected&&node.data==='Steady';
        },calm(value));
        await page.mouse.up();
        assert(kept,'the pressed text stays in place during an update with '+label);
        assert.equal(await page.evaluate(()=>outlookHits),1,'the click arrives after an update with '+label);
        await page.clock.runFor(100);
        await expectText(page,'#ol-cpc .ol-v',new RegExp('^'+value+'$'));
      }
      // Opening a card glides to it in real time, which the test clock cannot finish. Start every press from a still page.
      await page.emulateMedia({reducedMotion:'reduce'});
      // A section above changes height mid-press. Chromium and Firefox hold the scroll position; WebKit
      // does not, so switch that off and the line slides from under the pointer in every engine.
      await page.evaluate(()=>{
        document.documentElement.style.overflowAnchor='none';
        const pad=document.createElement('div');pad.id='testPad';document.getElementById('outlookCard').before(pad);
      });
      for(const [label,height,drag,opens] of [['the line slides up',137,0,true],['the line slides down',380,0,true],['the pointer drags off the line',200,200,false]]){
        await page.evaluate(()=>{testPad.style.height='200px';outlookOpened={};renderOutlook();document.getElementById('ol-cpc').scrollIntoView({block:'center',behavior:'instant'});});
        await page.clock.runFor(500);assert(await page.locator('#cpcCard').isHidden(),'the calm card starts folded');
        const box=await page.locator('#ol-cpc').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
        await page.mouse.move(x,y);await page.mouse.down();
        await page.evaluate(height=>{testPad.style.height=height+'px';},height);
        const now=await page.locator('#ol-cpc').boundingBox();
        assert.equal(y>now.y&&y<now.y+now.height,!opens,'the line moved only when it should: '+label);
        if(drag)await page.mouse.move(x,y-drag);
        await page.mouse.up();
        assert.equal(await page.locator('#cpcCard').isVisible(),opens,'card open after '+label);
        await page.clock.runFor(1000);
      }
    });
    // A tap's click follows its pointerup by more than a frame in some engines. The line may slide in either gap.
    for(const [name,search] of [['desk',undefined],['classic','?desk=0']])await run('individual context outlook tap survives a page shift '+name,config('outlook tap',{search,touch:true}),async({page})=>{
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(()=>{
        stopSchedule();window.tapLog=[];document.documentElement.style.overflowAnchor='none';
        const pad=document.createElement('div');pad.id='testPad';document.getElementById('outlookCard').before(pad);
        for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,e=>{
          tapLog.push([type,(e.target.closest('.ol-cell')||e.target).id||e.target.className||e.target.tagName,Math.round(e.clientX),Math.round(e.clientY),Math.round(performance.now())].join(' '));
          if(type===window.shiftOn){testPad.style.height=shiftTo+'px';document.body.getBoundingClientRect();}
        },true);
      });
      for(const [on,to] of [['pointerdown',137],['pointerup',137],['pointerdown',380],['pointerup',380]]){
        await page.evaluate(([on,to])=>{
          window.tapLog=[];window.shiftOn='';testPad.style.height='200px';outlookOpened={};renderOutlook();
          document.getElementById('ol-cpc').scrollIntoView({block:'center',behavior:'instant'});window.shiftTo=to;window.shiftOn=on;
        },[on,to]);
        await page.clock.runFor(1000);assert(await page.locator('#cpcCard').isHidden(),'the calm card starts folded');
        const box=await page.locator('#ol-cpc').boundingBox();
        await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
        const got=await page.evaluate(()=>({open:Object.keys(outlookOpened).filter(k=>outlookOpened[k]),log:tapLog}));
        assert.deepEqual(got.open,['cpcCard'],'a tap opens the line it pressed when the page shifts to '+to+' on '+on+': '+got.log.join(' | '));
        assert(await page.locator('#cpcCard').isVisible());
      }
      // The late click itself, the same in every engine: the page shifts and the feed updates before it lands.
      await page.evaluate(()=>{
        window.shiftOn='';testPad.style.height='200px';outlookOpened={};renderOutlook();
        const cell=document.getElementById('ol-cpc');cell.scrollIntoView({block:'center',behavior:'instant'});
        const q=cell.getBoundingClientRect(),at={bubbles:true,cancelable:true,isPrimary:true,button:0,pointerType:'touch',clientX:q.x+q.width/2,clientY:q.y+q.height/2};
        window.lateTap={...at,detail:1};
        cell.dispatchEvent(new PointerEvent('pointerdown',at));cell.dispatchEvent(new PointerEvent('pointerup',at));
      });
      await page.clock.runFor(100);
      assert.deepEqual(await page.evaluate(()=>{
        testPad.style.height='380px';renderOutlook();
        const under=document.elementFromPoint(lateTap.clientX,lateTap.clientY);
        under.dispatchEvent(new MouseEvent('click',lateTap));
        return [!!under.closest('#ol-cpc'),Object.keys(outlookOpened).filter(k=>outlookOpened[k])];
      }),[false,['cpcCard']],'a late click still opens the line that was tapped');
      // WebKit can name a neighboring line in pointerdown just after the page shifts. The finger's own spot decides.
      assert.deepEqual(await page.evaluate(()=>{
        outlookOpened={};outlookPressed=null;renderOutlook();
        const cell=document.getElementById('ol-cpc');cell.scrollIntoView({block:'center',behavior:'instant'});
        const q=cell.getBoundingClientRect(),at={bubbles:true,cancelable:true,isPrimary:true,button:0,pointerType:'touch',clientX:q.x+q.width/2,clientY:q.y+q.height/2};
        [...document.querySelectorAll('#outlookCells .ol-cell')].find(c=>c!==cell&&!c.hidden).dispatchEvent(new PointerEvent('pointerdown',at));
        cell.dispatchEvent(new PointerEvent('pointerup',at));cell.dispatchEvent(new MouseEvent('click',{...at,detail:1}));
        return Object.keys(outlookOpened).filter(k=>outlookOpened[k]);
      }),['cpcCard'],'a pointerdown that names the wrong line never opens that line');
    });
    await run('individual context reload keeps saved content accessible',config('context reload',{climateFixture:true,datedRecords:true}),async({page})=>{
      await page.evaluate(()=>requestContext('context'));
      await page.locator('#climateCard .context-toggle').click();
      await page.evaluate(()=>saveSnapshot());
      await page.reload();await page.waitForFunction(()=>!!document.querySelector('#climateCard .context-toggle'));
      assert.equal(await page.locator('#compactView').count(),0);
      // A calm outlook card folds when its live check lands. Let that settle before looking for the way in.
      await page.waitForFunction(()=>['drought','cpc'].every(feed=>document.getElementById('ol-'+feed).dataset.state!=='loading'&&
        !['loading','saved'].includes(feedState(feedChecks[feed],Date.now(),FEEDS[feed].age))));
      for(const id of ['afdCard','obsCard','climateCard','droughtCard','cpcCard']){
        // The discussion starts folded by design; its saved content is one tap away.
        // So does the station plot, whose map loads on request, and Climate when every number is in.
        const toggle=page.locator('#'+id+' .context-toggle');
        if(id==='afdCard'||id==='obsCard')assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        if(id==='climateCard'&&await toggle.getAttribute('aria-expanded')==='false')assert.match(await page.locator('#climateCard .context-line').innerText(),/High \d+°/);
        if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
        assert.equal(await page.locator('#'+id+' .context-toggle').getAttribute('aria-expanded'),'true');
        // A verified calm outlook card folds behind its outlook cell; prove the cell is the way back in.
        if(await page.locator('#'+id).evaluate(e=>e.hidden)){
          const feed={droughtCard:'drought',cpcCard:'cpc'}[id];
          assert.equal(await page.evaluate(feed=>feedState(feedChecks[feed],Date.now(),FEEDS[feed].age),feed),'ready',id+' folds only after a live check');
          await page.locator('#outlookCells [aria-controls="'+id+'"]').first().click();
        }
        assert(await page.locator('#'+id+'Body').isVisible(),id+' saved content is reachable');
      }
    });
    await run('deferred station and climate work starts on approach or request',config('deferral',{search:'?desk=0',maps:true,climateFixture:true}),async({page,requests})=>{
      assert.equal(await page.evaluate(()=>stnMap),null);
      assert.equal(await page.evaluate(()=>deferredFeeds.context),false);
      assert(!requests.some(u=>u.includes('/stations/KSTL/observations')));
      await page.locator('#obsCard').scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(()=>deferredFeeds.stations),false,'a closed station plot loads nothing');
      await page.locator('#obsCard .context-toggle').click();
      await page.waitForFunction(()=>stnMap&&deferredFeeds.stations&&feedChecks.stations.status==='ready'&&stnLayer.getLayers().length===STN_LIST.length);
      await page.evaluate(()=>requestContext('context'));
      assert.equal(await page.evaluate(()=>deferredFeeds.context),true);
      assert(await page.evaluate(()=>feedChecks.context.successAt>0));
    });
    await run('map style timeout recovers without reloading',config('style timeout',{maps:true,mapStyleHang:true,skipWait:true}),async session=>{
      const {page}=session;await page.waitForFunction(()=>mapsCanStart&&mapsInFlight&&Object.keys(mapStylePromises).length>0);
      await page.clock.runFor(21000);await page.waitForFunction(()=>mapsInFlight===null);
      await expectText(page,'#radar',/Basemap unavailable/);
      assert(await page.evaluate(()=>!!rvMap&&rvBase===null),'a stalled basemap style no longer costs the radar');
      session.change(config('style recovered',{maps:true}));await page.evaluate(()=>ensureMaps());
      await page.waitForFunction(()=>rvMap&&rvBase&&radarFrames.length>1);
    });
    await run('map time metadata timeout recovers without reloading',config('time timeout',{maps:true,mapTimeHang:true}),async session=>{
      const {page}=session;
      await page.waitForFunction(()=>rvMap&&radarRequestGen>0);
      await page.clock.runFor(21000);
      await page.waitForFunction(()=>radarFallback);
      session.change(config('time recovered',{maps:true}));await page.evaluate(()=>refreshRadarLayer());
      await page.waitForFunction(()=>radarFrames.length>1&&!radarFallback);
    });
    const seasons=[
      ['winter fair','2026-01-15T18:00:00Z',{temp:40,rh:40},/Dry today/],
      ['spring fair','2026-04-15T18:00:00Z',{temp:65,rh:40},/Excellent outdoor/],
      ['summer fair','2026-07-15T18:00:00Z',{temp:82,rh:40},/Excellent outdoor/],
      ['autumn fair','2026-10-15T18:00:00Z',{temp:60,rh:40},/Excellent outdoor/],
      ['humid summer heat','2026-07-15T18:00:00Z',{temp:96,rh:85},/Dangerous heat/],
      ['extreme dry heat','2026-07-15T18:00:00Z',{temp:112,rh:10},/Dangerous heat/],
      ['blizzard','2026-01-15T18:00:00Z',{temp:15,pop:100,wind:'35 to 45 mph',condition:'Blizzard',snow:[[0,6,203.2],[6,90,0]],event:'Blizzard Warning'},/wintry|travel|snow/i],
      ['sleet','2026-02-15T18:00:00Z',{temp:29,pop:90,condition:'Sleet',snow:[[0,6,50.8],[6,90,0]]},/Snow or wintry mix/],
      ['freezing rain','2026-02-15T18:00:00Z',{temp:31,pop:90,condition:'Freezing Rain',ice:[[0,6,6.35],[6,90,0]],event:'Ice Storm Warning'},/wintry|travel|slick/i],
      ['freezing transition','2026-03-15T18:00:00Z',{temp:31,pop:90,transition:true,snow:[[0,6,25.4],[6,90,0]],ice:[[0,6,2.54],[6,90,0]]},/Snow or wintry mix/],
      ['extreme cold and wind chill','2026-01-15T18:00:00Z',{temp:-25,wind:'35 mph'},/Dangerous cold/],
      ['damaging wind','2026-04-15T18:00:00Z',{temp:65,rh:40,wind:'60 to 75 mph',event:'High Wind Warning'},/wind|outdoor objects/i],
      ['afternoon dense fog','2026-11-15T18:00:00Z',{temp:65,rh:90,condition:'Dense Fog',event:'Dense Fog Advisory'},/Fog|visibility/],
      ['wildfire smoke','2026-08-15T18:00:00Z',{temp:72,aqi:325,condition:'Smoke'},/Hazardous air quality/],
      ['compound heat and smoke','2026-08-15T18:00:00Z',{temp:105,rh:70,aqi:325},/Hazardous air quality/],
      ['compound tornado heat and smoke','2026-06-15T18:00:00Z',{temp:100,rh:80,aqi:325,pop:90,condition:'Severe Thunderstorms',event:'Tornado Warning'},/basement|interior room/]
    ];
    for(const [name,date,extra,expected] of seasons){
      const now=Date.parse(date), c=config(name,{now,aqi:35,...(extra.snow||extra.ice?{qpf:[[0,6,12.7],[6,90,0]]}:{}),...extra,alerts:extra.event?[alert(extra.event,now)]:[]});
      await run('seasonal '+name,c,async({page})=>{
        await expectGuidance(page,expected);
        const body=await internalGuidance(page);
        assert(!/NaN|undefined|Infinity/.test(body+await page.locator('#hourly24').innerText()));
        if(!name.includes(' fair'))assert(!/Excellent outdoor|Good window-opening|Use this window for strenuous/.test(body));
        if(extra.event){await expectText(page,'#alerts',new RegExp(extra.event));assert(await page.evaluate(()=>lastWarnFeats.length>0));}
        if(extra.snow)await expectText(page,'#precipEvents',/Snow/);
        if(extra.ice)await expectText(page,'#precipEvents',/Ice/);
        await durations(page);
      });
    }
    await run('seasonal drought is distinct from short-term dry weather',config('drought',{drought:3,aqi:35}),async({page})=>{
      await expectText(page,'#drNow',/D3.*Extreme/);await expectText(page,'#drMonth',/persist/i);
      await expectText(page,'#precipEvents',/No measurable precipitation/);assert.equal(await page.evaluate(()=>feedChecks.drought.status),'ready');
    });
    await run('seasonal future observation is not current',config('future observation',{futureObservation:true}),async({page})=>{
      await expectText(page,'#current',/Current observation unavailable/);assert.equal(await page.evaluate(()=>heroNow.temp),null);await durations(page);
    });
    await run('seasonal cancellation clears warning list briefing and map',config('cancelled warning',{alerts:[alert('Tornado Warning',base)],pop:90,condition:'Thunderstorms',aqi:35}),async session=>{
      session.change(config('cancelled',{alerts:[],aqi:35}));await session.page.evaluate(()=>loadAlerts());
      assert.equal(await session.page.evaluate(()=>lastWarnFeats.length),0);assert.equal(await session.page.evaluate(()=>callLocalAlert),null);
      await expectText(session.page,'#alerts',/No active/);assert(await session.page.locator('#radarAlertNote').isHidden());
    });
    for(const extra of [{aqiMissingTime:true},{aqiAgeHours:24},{aqiAgeHours:-1}])await run('seasonal AQI source time '+JSON.stringify(extra),config('AQI time',{aqi:35,...extra}),async({page})=>{
      assert.equal(await page.evaluate(()=>feedChecks.aqi.status),'unavailable');
      assert.equal(await page.evaluate(()=>briefingComfortAllowed()),false);assert(!/Excellent outdoor|Good window-opening/.test(await page.locator('#callRow').innerText()));
    });
    await run('seasonal leading hourly gap cannot mean rain now',config('leading gap',{leadingGap:true,aqi:35,pop:90,condition:'Thunderstorms'}),async({page})=>{
      const text=await internalGuidance(page);assert(!/\bnow\b/.test(text));assert(/from ~/.test(text));
      assert(!/Excellent outdoor|Good window-opening/.test(text));await expectText(page,'#hourly24',/gaps/);
    });
    await run('seasonal fresh warning expires across list briefing and map',config('fresh expiry',{alerts:[{...alert('Tornado Warning',base),properties:{...alert('Tornado Warning',base).properties,expires:new Date(base+30000).toISOString()}}],aqi:35}),async({page})=>{
      await page.evaluate(()=>stopSchedule());assert.equal(await page.evaluate(()=>callLocalAlert.ends),base+30000);
      await page.clock.setSystemTime(new Date(base+45000));await page.evaluate(()=>tickCountdowns());
      assert.equal(await page.evaluate(()=>callLocalAlert),null);assert.equal(await page.evaluate(()=>lastWarnFeats.length),0);assert(!/Tornado Warning/.test(await page.locator('#alerts').innerText()));
    });
    await run('seasonal contradictory zero QPF and positive snow cannot claim dry',config('inconsistent frozen',{snow:[[0,6,25.4],[6,90,0]]}),async({page})=>{
      await expectText(page,'#precipEvents',/incomplete/);assert(!/No measurable precipitation/.test(await page.locator('#precipEvents').innerText()));
    });
    for(const event of ['High Wind Warning','Dense Fog Advisory','Dense Smoke Advisory'])await run('seasonal conflicting '+event,config('alert constraint',{temp:65,rh:40,aqi:35,alerts:[alert(event,base)]}),async({page})=>{
      assert(!/Excellent outdoor|Good window-opening/.test(await page.locator('#callRow').innerText()));await expectText(page,'#alerts',new RegExp(event));
    });
    await run('complete outage renders explicit unavailable states',config('offline',{search:'?desk=0',offline:true}),async({page})=>{
      await expectText(page,'#hourly24',/unavailable/);await expectText(page,'#precipEvents',/unavailable/);
      assert.doesNotMatch(await page.locator('#precipEvents').innerText(),/remain in the hourly forecast/);
      assert.equal(await page.locator('.spc-threat-value').filter({hasText:'Unavailable'}).count(),6);assert(!(await page.locator('#refresh').isDisabled()));
      assert.equal(await page.locator('#statusDot').getAttribute('data-state'),'unavailable');
      await expectText(page,'#lastUpdate',/Weather data unavailable/);
      assert(!/Last updated/.test(await page.locator('#lastUpdate').innerText()));
      assert.equal(await page.locator('#cpc .cpc-pill').filter({hasText:'Unavailable'}).count(),4);
      assert(!/No hazards flagged/.test(await page.locator('#hazards').innerText()));
    },320);
  } finally {await browser.close();}
  const report={testedAt:new Date().toISOString(),recordedSourceAt:recorded.recordedAt,browser:browserName,scope:'Production dashboard in selected Playwright browser; synthetic weather extremes and one recorded live LSX replay. AQI, UV and rivers are simulated in selected cases; real map libraries use controlled styles and tiles for initialization, recovery, playback, fullscreen and tile failures. Other ancillary feeds exercise unavailable fallbacks.',passed:results.filter(r=>r.status==='passed').length,failed:results.filter(r=>r.status==='failed').length,results};
  const reportPath=process.env.WEATHER_STRESS_REPORT||'/tmp/lsx-weather-stress-report.json';
  fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
  console.log(report.passed+' passed; '+report.failed+' failed; report '+reportPath);
  if(report.failed)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={open,config,alert,openLocationPanel,setBrowser:value=>{browser=value;},setLayout:value=>{layout=value;}};
