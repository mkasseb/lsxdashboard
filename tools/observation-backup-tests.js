#!/usr/bin/env node
'use strict';
// The NWS API can stop publishing new station reports while the METARs keep coming. These replay the
// Dec 23 2026 stall (values recorded from both services) through the served functions.
const assert=require('node:assert/strict'),vm=require('node:vm');
const {source}=require('./source');
const lift=name=>{const m=source.match(new RegExp('^function '+name+'\\([^\\n]*\\)\\{(?:.*\\}$|[\\s\\S]*?^\\})','m'));if(!m)throw new Error('missing '+name);return m[0];};
const variable=name=>{const m=source.match(new RegExp('^var '+name+'=[\\s\\S]*?;$','m'));if(!m)throw new Error('missing '+name);return m[0];};
const now=Date.parse('2026-12-23T18:05:00Z');
const row=(extra={})=>({station:'STL',network:'MO_ASOS',utc_valid:'2026-12-23T17:51:00Z',tmpf:58,dwpf:48,relh:69.27689,sknt:14,drct:230,gust:24,alti:29.34,vsby:10,wxcodes:null,skyc1:'FEW',skyc2:'BKN',skyc3:'BKN',skyc4:'OVC',...extra});
const nws=(timestamp,value=14)=>({properties:{station:'https://api.weather.gov/stations/KSTL',timestamp,textDescription:'Mostly Cloudy',temperature:{value,unitCode:'wmoUnit:degC'}}});
function harness(primary,backup){
  const calls=[],timers=[];
  const c={Promise,Error,Date:class extends Date{static now(){return c.now;}},isFinite,setTimeout:fn=>{timers.push(fn);},now,
    API:'https://api.weather.gov',HEADERS:{},isAbort:e=>e?.name==='AbortError',
    getJSON:url=>{calls.push(url);return url.includes('mesonet')?backup():primary();}};
  vm.createContext(c);
  vm.runInContext([require('./source').assets['/assets/weather-contracts.js'].content,
    ...['METAR_WEATHER','METAR_SKY','METAR_BACKUP_URL','_metarBackup'].map(variable),
    source.match(/^var OBS_BACKUP_AFTER=.*$/m)[0],
    ...['metarDescription','metarObservation','reportedWind','metarBackup','latestObservation'].map(lift)].join('\n'),c);
  return {c,calls,timers,read:(id='KSTL')=>c.latestObservation(id)};
}
const yes=v=>()=>Promise.resolve(v),no=e=>()=>Promise.reject(Object.assign(new Error('down'),e));
(async()=>{
  let h=harness(yes(nws('2026-12-23T17:15:00Z')),yes({data:[row({network:'MO_DCP',tmpf:null}),row()]}));
  let o=await h.read(),v=h.c.WeatherContracts.observation(o,now,null,true);
  assert.equal(o.properties.timestamp,'2026-12-23T17:51:00Z','the 11:51 METAR replaces the stalled 11:15 report');
  assert.equal(o.properties.relay,'Iowa State');assert.equal(o.properties.textDescription,'Cloudy');
  assert.deepEqual([v.temperature,v.dewpoint,Math.round(v.wind),Math.round(v.gust),v.direction,v.visibility],[58,48,16,28,230,10]);
  await h.read();assert.equal(h.calls.filter(u=>u.includes('mesonet')).length,1,'stations share one backup request');
  assert(h.calls.every(u=>!/[?&](lat|lon)/i.test(u)),'the backup request carries no location');
  h.c.now+=121000;await h.read();assert.equal(h.calls.filter(u=>u.includes('mesonet')).length,2,'and it is read again after two minutes');

  h=harness(yes(nws('2026-12-23T17:55:00Z')),yes({data:[row()]}));
  assert.equal((await h.read()).properties.relay,undefined);assert.equal(h.calls.length,1,'a current NWS report asks nobody else');
  h=harness(yes(nws('2026-12-23T17:40:00Z')),yes({data:[row({utc_valid:'2026-12-23T16:51:00Z'})]}));
  assert.equal((await h.read()).properties.timestamp,'2026-12-23T17:40:00Z','an older backup never wins');
  for(const bad of [row({tmpf:null}),row({utc_valid:'2026-12-23 17:51'}),row({utc_valid:'2026-12-23T19:51:00Z'}),row({station:'SUS'}),null]){
    h=harness(yes(nws('2026-12-23T17:15:00Z')),yes({data:[bad]}));
    assert.equal((await h.read()).properties.timestamp,'2026-12-23T17:15:00Z','unusable backup rows are ignored');
  }
  for(const backup of [no(),yes({}),yes(null)]){
    h=harness(yes(nws('2026-12-23T17:15:00Z')),backup);
    assert.equal((await h.read()).properties.timestamp,'2026-12-23T17:15:00Z','a failed backup leaves the NWS report');
  }
  h=harness(no(),yes({data:[row()]}));assert.equal((await h.read()).properties.relay,'Iowa State','the backup covers an NWS outage');
  h=harness(no(),no());await assert.rejects(h.read(),/down/);
  h=harness(no({name:'AbortError'}),yes({data:[row()]}));await assert.rejects(h.read(),e=>e.name==='AbortError');assert.equal(h.calls.length,1);
  h=harness(yes(nws('2026-12-23T17:15:00Z')),()=>new Promise(()=>{}));
  const slow=h.read();for(let i=0;i<20;i++)await Promise.resolve();
  h.timers.forEach(fn=>fn());assert.equal((await slow).properties.timestamp,'2026-12-23T17:15:00Z','a hanging backup cannot hold the card');

  // Recorded Dec 24 2026: NWS left the wind fields empty although the report itself carried a wind.
  const gap=(unitCode,value=null)=>({unitCode:'wmoUnit:'+unitCode,value,qualityControl:'Z'});
  const report=(id,timestamp,rawMessage,extra={})=>({properties:{station:'https://api.weather.gov/stations/'+id,timestamp,rawMessage,textDescription:'',
    temperature:{unitCode:'wmoUnit:degC',value:1.1},windDirection:gap('degree_(angle)'),windSpeed:gap('km_h-1'),windGust:gap('km_h-1'),...extra}});
  const wind=async(id,at,raw,extra)=>{
    const h=harness(yes(report(id,at,raw,extra)),yes({data:[]}));h.c.now=Date.parse(at)+5*60000;
    const o=await h.read(id),v=h.c.WeatherContracts.observation(o,h.c.now,null,true);
    assert.equal(h.calls.length,1);
    return [v.direction,v.wind==null?null:Math.round(v.wind),v.gust==null?null:Math.round(v.gust)];
  };
  const SUS='2026-12-24T17:54:00+00:00',sus='KSUS 241754Z 24017G25KT 10SM SCT050 01/M11 A2986 RMK AO2 PK WND 23028/1708 SLP120 T00111111 10011 21039 58008';
  assert.deepEqual(await wind('KSUS',SUS,sus),[240,20,29],'the wind in the report itself is used, not the peak wind in its remarks');
  assert.deepEqual(await wind('KBLV','2026-12-23T23:31:00+00:00','KBLV 232331Z 27017KT 10SM OVC015 02/00 A2953'),[270,20,null]);
  assert.deepEqual(await wind('KFYG','2026-12-24T13:35:00+00:00','KFYG 241335Z AUTO VRB06G11KT 10SM M03/M09 A2989 RMK AO2',{windGust:gap('km_h-1',20.52)}),[null,7,13],'a variable wind has a speed and no direction');
  assert.deepEqual(await wind('KSUS',SUS,'KSUS 241754Z AUTO 00000KT 10SM CLR 01/M11 A2986'),[0,0,null],'calm is a reading');
  assert.deepEqual(await wind('KSUS',SUS,sus,{windSpeed:gap('km_h-1',11.16),windDirection:gap('degree_(angle)',250)}),[250,7,null],'a decoded wind is never replaced');
  for(const [name,raw,extra] of [
    ['the five-minute report behind "Feels like 34°"','',{windGust:gap('km_h-1',42.588)}],
    ['no raw text',undefined],['no wind group','KSUS 241754Z AUTO 10SM CLR 00/M08 A2991 RMK AO2 PK WND 23028/1708'],['a missing wind group','KSUS 241754Z AUTO /////KT 10SM CLR'],
    ['another time','KSUS 241654Z 24017G25KT 10SM'],['another station','KSTL 241754Z 24017G25KT 10SM'],['an impossible direction','KSUS 241754Z 99017KT 10SM']
  ]) assert.deepEqual((await wind('KSUS',SUS,raw,extra)).slice(0,2),[null,null],name+' leaves the wind missing');

  const say=(wxcodes,skyc1='OVC')=>h.c.metarDescription({wxcodes,skyc1});
  assert.deepEqual(['-RA','+TSRA','TS','VCTS','FZRA','-SN BR','-SHRA','BLSN','FG','VCSH'].map(x=>say(x)),
    ['Light Rain','Thunderstorms and Heavy Rain','Thunderstorms','Thunderstorms in Vicinity','Freezing Rain','Light Snow and Fog/Mist','Light Rain Showers','Blowing Snow','Fog','Showers in Vicinity']);
  assert.equal(say('XX','CLR'),'','an unknown code must not read as a clear sky');
  assert.deepEqual(['CLR','FEW','SCT','BKN','VV'].map(x=>say(null,x)),['Clear','Mostly Clear','Partly Cloudy','Mostly Cloudy','Cloudy']);assert.equal(say(null,null),'');
  // KFYG on Dec 24 2026: "KFYG 241655Z AUTO 23008G15KT 190V250 10SM 00/M10 A2990 RMK AO2" has no sky group.
  o=h.c.metarObservation(row({station:'FYG',utc_valid:'2026-12-23T17:55:00Z',tmpf:32,dwpf:14,wxcodes:null,skyc1:null,skyc2:null,skyc3:null,skyc4:null}),'KFYG');
  v=h.c.WeatherContracts.observation(o,now,null,true);
  assert.deepEqual([o.properties.textDescription,v.temperature],['',32],'a report with no sky data keeps its temperature and says nothing about the sky');
  console.log('PASS a wind left out of the decoded fields is read from the same report, and from nowhere else');
  console.log('PASS stalled and failed NWS reports use the newer METAR; older, malformed, slow or missing backups never replace a report');
})().catch(e=>{console.error(e);process.exitCode=1;});
