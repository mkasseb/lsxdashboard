#!/usr/bin/env node
'use strict';
/* The headline sentence, the All quiet lines and the storm arrival estimate. All pure: no browser. */
process.env.TZ='America/Chicago';
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..','assets',f),'utf8');
const lift=(src,name)=>{const m=src.match(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}','m'));assert(m,name+' not found');return m[0];};
const context=read('dashboard-context.js'),dash=read('dashboard.js'),storm=read('storm-arrival.js');
const api=new Function('window','document','location','navigator','localStorage',[
  read('weather-contracts.js'),read('weather-core.js'),
  ...['ptInRing','ptInPolygon','ptInGeometry','spcRisk','eroRisk','fireRisk'].map(n=>lift(dash,n)),
  context.match(/^var OUTLOOK_DAYS=.*$/m)[0],...['winterLine','outlookRiskTopics','outlookRiverSummary','outlookWinterSummary'].map(n=>lift(context,n)),
  storm.slice(0,storm.indexOf('var StormArrival=')),
  'return {plainHeadline,bottomLineHours,outlookRiskTopics,outlookRiverSummary,outlookWinterSummary,stormMotion,stormReaches,stormHeading,stormArrivals,stormTrack};'
].join('\n'))({},{},{},{},{});
const H=3600000, hourOf=d=>+new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',hourCycle:'h23'}).format(d);
let count=0;
const same=(a,b,why)=>{assert.deepEqual(a,b,why);count++;};

// ---- headline
const hours=(iso,row)=>{const now=Date.parse(iso),start=Math.floor(now/H)*H;return [api.bottomLineHours(Array.from({length:24},(_,i)=>{
  const [text,pop]=row(hourOf(new Date(start+i*H)),i)||['Cloudy',5];
  return {startTime:new Date(start+i*H).toISOString(),endTime:new Date(start+(i+1)*H).toISOString(),temperature:40,shortForecast:text,probabilityOfPrecipitation:{value:pop},windSpeed:'5 mph'};
})),now];};
const say=(iso,row)=>api.plainHeadline(...hours(iso,row))?.title??null;
const night='2026-12-26T08:46:00Z',morning='2026-12-26T14:10:00Z',noon='2026-12-26T18:10:00Z',evening='2026-12-27T01:10:00Z';
const between=(a,b,value)=>h=>(a<b?h>=a&&h<b:h>=a||h<b)?value:null, dry=()=>null;
for(const [iso,row,wanted] of [
  [night,between(18,2,['Chance Light Rain',33]),'Dry today. Light rain possible tonight.'],
  [night,dry,'Dry today and tonight.'],[morning,dry,'Dry today and tonight.'],[noon,dry,'Dry through tomorrow morning.'],[evening,dry,'Dry tonight and tomorrow.'],
  [morning,()=>['Rain',80],'Rain today and tonight.'],
  [morning,between(15,18,['Chance T-storms',40]),'Storms possible this afternoon. Dry tonight.'],
  [evening,between(15,18,['Chance T-storms',40]),'Dry tonight. Storms possible tomorrow afternoon.'],
  [noon,between(1,4,['Freezing Rain Likely',60]),'Dry today. Freezing rain likely after midnight.'],
  [evening,between(5,9,['Snow Likely',60]),'Snow likely after midnight and tomorrow morning.'],
  // A graver hazard later in the window is never left out behind plain rain.
  [morning,(h,i)=>i<4?['Rain',80]:i>19?['Snow',80]:null,'Rain this morning. Snow after midnight.'],
  [morning,h=>h===15?['T-storms Likely',60]:h===16?['Rain',90]:null,'Storms likely this afternoon. Dry tonight.'],
  // The dry night between two wet days never hides the second one.
  [noon,h=>h===15?['Chance Rain',30]:h===8?['Rain',90]:null,'Rain possible this afternoon. Rain tomorrow morning.'],
  [noon,h=>h===15?['Chance T-storms',40]:h===8?['Snow',80]:null,'Storms possible this afternoon. Snow tomorrow morning.'],
  // Wording counts even under 20%, and a chance counts even without wording.
  [noon,(h,i)=>i===4?['Slight Chance Flurries',12]:null,'Snow possible this afternoon. Dry tonight.'],
  [noon,(h,i)=>i===4?['Cloudy',25]:null,'Precipitation possible this afternoon. Dry tonight.'],
  // One unknown hour: no sentence, so a gap can never read as dry.
  [noon,(h,i)=>i===20?['Clear',null]:null,null]
]) same(say(iso,row),wanted,iso+' '+wanted);
{const [list,now]=hours(noon,dry);same(api.plainHeadline(list.filter((_,i)=>i!==9),now),null,'missing hour');same(api.plainHeadline(list.slice(0,20),now),null,'short feed');}
same(api.plainHeadline(...hours(night,between(18,2,['Chance Light Rain',33]))).peak.pop,33);
// The odds name their own weather when the sentence led with something graver.
const peakKind=row=>api.plainHeadline(...hours(noon,row)).kind;
same(peakKind((h,i)=>i===1?['Slight Chance Freezing Rain',20]:i<5&&i?['Snow',90]:null),'snow');
same(peakKind(between(15,18,['Rain',90])),'');
same(peakKind(between(15,18,['Showers And Slight Chance Thunderstorms',90])),'precipitation');

// ---- All quiet lines
const zeros=Array(9).fill(0),known=[{values:[0,0,0]},{values:[0,0,0]}];
let t=api.outlookRiskTopics(zeros,known,'Monday');
same([t.risk,t.flood,t.fire].map(x=>[x.state,x.verified,x.value]),Array(3).fill(['calm',true,'No elevated risk through Monday']));
t=api.outlookRiskTopics([0,0,0,0,0,0,5,0,0],known,'Monday');
same([t.risk.state,t.fire.state,t.fire.value,t.fire.sub],['calm','elevated','Elevated fire risk 1/3','Highest today']);
t=api.outlookRiskTopics([3,4,0,0,0,0,0,0,0],known,'Monday');same([t.risk.value,t.risk.sub],['Slight storm risk 2/5','Highest tomorrow']);
t=api.outlookRiskTopics([null,0,0,0,0,0,0,0,0],known,'Monday');same([t.risk.state,t.risk.verified,t.flood.state],['partial',false,'calm'],'one gap affects only its own line');
t=api.outlookRiskTopics(zeros,[{values:[0,null,0]},{values:[0,0,0]}],'Monday');same([t.risk.verified,t.fire.verified],[false,true]);
t=api.outlookRiskTopics(zeros,[{values:[0,5,0]},{values:[0,0,0]}],'Monday');same(t.risk.state,'elevated');
t=api.outlookRiskTopics([0,2,0,0,0,0,0,0,0],known,'Monday');same(t.risk.value,'Storms possible tomorrow, none expected to be severe');
t=api.outlookRiskTopics(null);same([t.risk.state,t.flood.state,t.fire.state],Array(3).fill('unavailable'));
same(api.outlookRiverSummary('calm',6,true,[]).value,'All 6 gauges below action stage');
same(api.outlookRiverSummary('calm',6,true,['Meramec at Eureka']).sub,'No current forecast for Meramec at Eureka');
same(['attention','unknown'].map(s=>api.outlookRiverSummary(s,6,true,[]).state),['elevated','partial']);
const wpc=v=>({known:6,total:6,days:[1,2,3].map(()=>({ice:0,snow:[v,0,0]}))});
same(api.outlookWinterSummary(wpc(0),null).state,'calm');same(api.outlookWinterSummary(wpc(1),null).state,'elevated');same(api.outlookWinterSummary(null,null).state,'unavailable');
same(api.outlookWinterSummary(wpc(0),{condition:'Chance Flurries',d:new Date(noon)}).state,'elevated','snow in the hourly forecast is never "quiet"');

// ---- storm arrival
const now=Date.parse('2026-05-15T23:16:00Z'),props=v=>({parameters:{eventMotionDescription:[v]}});
const text='2026-05-15T18:12:00-05:00...storm...260DEG...35KT...38.75,-90.98',m=api.stormMotion(props(text),now);
same([m.toward,Math.round(m.mph),m.points],[80,40,[[38.75,-90.98]]]);
same(api.stormHeading(m.toward),'east');same(api.stormHeading(350),'north');
// The example in the NWS CAP guide has three points and no separator between them.
same(api.stormMotion(props('2010-08-05T08:46:00-05:00...storm...062DEG...16KT...38.62,-90.82 38.40,-90.91 38.25,-90.79'),Date.parse('2010-08-05T13:50:00Z')).points.length,3);
// As api.weather.gov sends them, copied from real warnings in December 2026.
same(api.stormMotion(props('2026-12-23T06:24:00-00:00...storm...240DEG...40KT...36.95,-93.19 36.83,-93.11 36.73,-93.07'),Date.parse('2026-12-23T06:30:00Z')).points.length,3);
same(api.stormMotion(props('2026-12-25T03:47:00-00:00...storm...266DEG...22KT...37.95,-88.84'),Date.parse('2026-12-25T03:49:00Z')).toward,86);
for(const bad of [undefined,'','storm','2026-05-15T18:12:00-05:00...storm...260DEG...0KT...38.75,-90.98','2026-05-15T18:12:00-05:00...storm...400DEG...35KT...38.75,-90.98',
  '2026-05-15T17:40:00-05:00...storm...260DEG...35KT...38.75,-90.98','2026-05-15T18:12:00-05:00...storm...260DEG...35KT...30.62,-90.82','2026-05-15T18:12:00-05:00...storm...260DEG...35KT...'])
  same(api.stormMotion(props(bad),now),null,'no estimate from '+bad);
// 20 miles due east at 40 mph is 30 minutes.
const east={time:now,toward:90,mph:40,points:[[38.75,-91]]},degree=69.17*Math.cos(38.75*Math.PI/180);
same(Math.round((api.stormReaches(east,38.75,-91+20/degree)-now)/60000),30);
same(api.stormReaches(east,38.75+6/69,-90.7),null,'six miles off the track gets no time');
assert(api.stormReaches(east,38.75,-91.2)<now);count++;
// A north to south line reaches a town between its two points, though neither point passes near it.
const line={...east,points:[[39.1,-91],[38.4,-91]]};
same(Math.round((api.stormReaches(line,38.75,-91+20/degree)-now)/60000),30);
const area={type:'Polygon',coordinates:[[[-91.05,38.68],[-90.35,38.72],[-90.40,38.95],[-91.02,38.83],[-91.05,38.68]]]};
// The projected segment must stop even at a gap narrower than one minute of travel.
const hole={type:'Polygon',coordinates:[area.coordinates[0],[[-90.9,38.74],[-90.899,38.74],[-90.899,38.76],[-90.9,38.76],[-90.9,38.74]]]};
same(api.stormTrack([38.75,-91],[38.75,-90.6],hole),[[38.75,-91],[38.75,-90.9]]);
same(api.stormTrack([38.75,-91.4],[38.75,-90.6],area),[],'no track from outside the warning');
const box={type:'Polygon',coordinates:[[[-91,38],[-90,38],[-90,39],[-91,39],[-91,38]]]};
for(const [edge,outside] of [[-91,-91.5],[-90,-89.5]]){
  const start=[38.5,edge], inside=[38.5,-90.5];
  same(api.stormTrack(start,inside,box),[start,inside],'inward from edge '+edge);
  same(api.stormTrack(start,[38.5,outside],box),[],'outward from edge '+edge);
}
same(api.stormTrack([38.5,-91],[38.5,-89],box),[[38.5,-91],[38.5,-90]],'stop at the opposite edge');
const towns=new Function(read('lsx-towns.js')+';return LSX_TOWNS;')();
const list=api.stormArrivals(m,area,now+H,{lat:38.797,lon:-90.786},towns,now);
same(list.towns.map(x=>x.name),['Wentzville',"O'Fallon",'St. Peters','St. Charles']);
assert(list.towns.every((x,i,a)=>!i||x.at>=a[i-1].at)&&list.here>now);count++;
same(api.stormArrivals(m,area,now+5*60000,{lat:38.797,lon:-90.786},towns,now),{here:null,towns:[]},'nothing is timed past the end of the warning');
assert(towns.length>200&&towns.every(x=>/^(MO|IL)$/.test(x[1])&&x[2]>37&&x[2]<41&&x[3]>-93&&x[3]<-88));count++;
console.log('ok    plain day: '+count+' checks');
