#!/usr/bin/env node
/* Unit tests for the pure weather decisions in the served static scripts.
 *
 * tools/source.js reads the files referenced by index.html. These lift selected declarations
 * into controlled harnesses, keeping browser globals and API mocks explicit without a bundler.
 *
 * Only functions that decide something belong here. Anything that paints is left to the eye — a
 * test asserting that a <span> has a class is a test of the test.
 *
 * Run locally with:  node tools/logic-tests.js
 */

'use strict';

// Legacy fixtures construct local Date values; their local clock is the LSX clock.
process.env.TZ='America/Chicago';

const fs = require('fs');
const path = require('path');
const SRC = require('./source').source;

/* Pull a top-level declaration out of the source by name. Anchored to a line start and closed by a
   brace in column 0, which is how every function in the file is written; a rename or a re-indent
   fails loudly here rather than silently testing nothing. */
function lift(pattern, label) {
  const m = SRC.match(pattern);
  if (!m) {
    console.error(`FAIL  lift: could not find ${label} in index.html.`);
    console.error('      It was renamed, re-indented, or removed. Fix the pattern in this file,');
    console.error('      or delete the tests that cover it — do not leave it silently unrun.');
    process.exit(1);
  }
  return m[0];
}

const TIME_HELPERS = [
  require('./source').assets['/assets/weather-contracts.js'].content,
  lift(/^var WEATHER_TZ=.*$/m, 'WEATHER_TZ'),
  lift(/^var WEATHER_PARTS=.*$/m, 'WEATHER_PARTS'),
  ...['weatherParts','weatherTime','calendarDate','weatherDay'].map(name=>
    lift(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}', 'm'), name))
].join('\n');

const SUBJECT = new Function(`
  ${TIME_HELPERS}
  function feedUpdate(){}
  ${lift(/^function rangeMark\(lo,hi,now\)\{[\s\S]*?^\}/m, 'rangeMark()')}
  ${lift(/^function observationScale\(row,temp\)\{[\s\S]*?^\}/m, 'observationScale()')}
  ${lift(/^function timelineEvents\(hours,gusts,now,suns\)\{[\s\S]*?^\}/m, 'timelineEvents()')}
  ${lift(/^function temperatureSpread\(p\)\{[\s\S]*?^\}/m, 'temperatureSpread()')}
  ${lift(/^function activeModeTrigger\(local,nowMs\)\{[\s\S]*?^\}/m, 'activeModeTrigger()')}
  ${lift(/^var VTEC_OPEN_END=.*$/m, 'VTEC_OPEN_END')}
  ${lift(/^function alertOpenEnded\(properties\)\{[\s\S]*?^\}/m, 'alertOpenEnded()')}
  ${lift(/^function alertEventEnd\(properties\)\{[\s\S]*?^\}/m, 'alertEventEnd()')}
  ${lift(/^function alertEndText\(ms\)\{[\s\S]*?^\}/m, 'alertEndText()')}
  ${lift(/^function liveAlertFeatures\(features,now\)\{[\s\S]*?^\}/m, 'liveAlertFeatures()')}
  ${lift(/^function alertEvidenceEnd\(properties\)\{[\s\S]*?^\}/m, 'alertEvidenceEnd()')}
  ${lift(/^function stormPriority\(groups,now\)\{[\s\S]*?^\}/m, 'stormPriority()')}
  ${lift(/^function dayAheadText\(H,now\)\{[\s\S]*?^\}/m, 'dayAheadText()')}
  ${lift(/^function rangeRow\(d0,d1,now\)\{[\s\S]*?^\}/m, 'rangeRow()')}
  ${lift(/^function alertParas\(txt\)\{[\s\S]*?^\}/m, 'alertParas()')}
  ${lift(/^var LEVELS=\{[\s\S]*?^\};/m, 'LEVELS')}
  ${lift(/^function alertLevel\(p\)\{[\s\S]*?^\}/m, 'alertLevel()')}
  ${lift(/^function isTakeCover\(lv\)\{.*\}$/m, 'isTakeCover()')}
  ${lift(/^var ALERT_SEV_RANK=\{[\s\S]*?\};/m, 'ALERT_SEV_RANK')}
  ${lift(/^function cardCmp\(a,b\)\{[\s\S]*?^\}/m, 'cardCmp()')}
  ${lift(/^var HIT_RANK=\{[\s\S]*?\};/m, 'HIT_RANK')}
  ${lift(/^function strongestHit\(kinds\)\{[\s\S]*?^\}/m, 'strongestHit()')}
  ${lift(/^function alertScope\(hit,localMode\)\{[\s\S]*?^\}/m, 'alertScope()')}
  ${lift(/^function scopeAttr\(hit,localMode\)\{.*\}$/m, 'scopeAttr()')}
  ${lift(/^function eventFamily\(ev\)\{[\s\S]*?^\}/m, 'eventFamily()')}
  ${lift(/^var FAMILY_CFG=\{[\s\S]*?^\};/m, 'FAMILY_CFG')}
  ${lift(/^var LAYERS_MAX=\d+;/m, 'LAYERS_MAX')}
  ${lift(/^function coldVerdict\(nowT,mMin,cMin,high,unusual\)\{[\s\S]*?^\}/m, 'coldVerdict()')}
  ${lift(/^function parseMph\(s\)\{.*\}$/m, 'parseMph()')}
  ${lift(/^function precipChance\(p\)\{[\s\S]*?^\}/m, 'precipChance()')}
  ${lift(/^function gridInterval\(validTime\)\{[\s\S]*?^\}/m, 'gridInterval()')}
  ${lift(/^function gridSeries\(layer,kind\)\{[\s\S]*?^\}/m, 'gridSeries()')}
  ${lift(/^function gridAmount\(series,start,end\)\{[\s\S]*?^\}/m, 'gridAmount()')}
  ${lift(/^function gridGustAt\(series,at\)\{[\s\S]*?^\}/m, 'gridGustAt()')}
  ${lift(/^function precipEventSummary\(grid,nowMs,horizonHours\)\{[\s\S]*?^\}/m, 'precipEventSummary()')}
  ${lift(/^function forecastWindowHours\(hrs,hours,nowMs\)\{[\s\S]*?^\}/m, 'forecastWindowHours()')}
  ${lift(/^function spcUtcTime\(value\)\{[\s\S]*?^\}/m, 'spcUtcTime()')}
  ${lift(/^function spcOutlookPeriod\(attrs,day,nowMs\)\{[\s\S]*?^\}/m, 'spcOutlookPeriod()')}
  ${lift(/^function spcThreatProductCurrent\(data,period\)\{[\s\S]*?^\}/m, 'spcThreatProductCurrent()')}
  ${lift(/^function spcThreatProbability\(data,period,product\)\{[\s\S]*?^\}/m, 'spcThreatProbability()')}
  ${lift(/^function spcThreatText\(prob,kind\)\{[\s\S]*?^\}/m, 'spcThreatText()')}
  ${lift(/^function heatIndexF\(t,rh\)\{[\s\S]*?^\}/m, 'heatIndexF()')}
  ${lift(/^function windChillF\(t,mph\)\{[\s\S]*?^\}/m, 'windChillF()')}
  ${lift(/^function feelsLikeF\(t,rh,mph\)\{[\s\S]*?^\}/m, 'feelsLikeF()')}
  ${lift(/^function observedFeelsLikeF\(t,rh,mph\)\{[\s\S]*?^\}/m, 'observedFeelsLikeF()')}
  ${lift(/^function compactDayName\(name\)\{[\s\S]*?^\}/m, 'compactDayName()')}
  ${lift(/^var PRECIP_CHANCE_BASES=.*$/m, 'PRECIP_CHANCE_BASES')}
  ${lift(/^function precipChanceLabel\(base,text,pop\)\{[\s\S]*?^\}/m, 'precipChanceLabel()')}
  ${lift(/^function compactCondition\(text,pop\)\{[\s\S]*?^\}/m, 'compactCondition()')}
  ${lift(/^function summaryPop\(pop\)\{[\s\S]*?^\}/m, 'summaryPop()')}
  ${lift(/^function forecastImpact\(feels,air\)\{[\s\S]*?^\}/m, 'forecastImpact()')}
  ${lift(/^function summaryPopText\(pop\)\{[\s\S]*?^\}/m, 'summaryPopText()')}
  ${lift(/^function pairForecastPeriods\(periods\)\{[\s\S]*?^\}/m, 'pairForecastPeriods()')}
  ${lift(/^function nwsWallTime\(value\)\{[\s\S]*?^\}/m, 'nwsWallTime()')}
  ${lift(/^function hourlyExtremes\(hrs\)\{[\s\S]*?^\}/m, 'hourlyExtremes()')}
  ${lift(/^function hourlyByDate\(hrs\)\{[\s\S]*?^\}/m, 'hourlyByDate()')}
  ${lift(/^function hrWord\(d\)\{[\s\S]*?^\}/m, 'hrWord()')}
  ${lift(/^function whenWord\(d,base\)\{[\s\S]*?^\}/m, 'whenWord()')}
  ${lift(/^function windowSpan\(a,b,base\)\{[\s\S]*?^\}/m, 'windowSpan()')}
  ${lift(/^function bottomLineHorizon\(d\)\{[\s\S]*?^\}/m, 'bottomLineHorizon()')}
  ${lift(/^function bottomLineWeekHorizon\(days\)\{[\s\S]*?^\}/m, 'bottomLineWeekHorizon()')}
  ${lift(/^function bottomLineBriefingHorizon\(days,H,weekEnabled,hasRisk\)\{[\s\S]*?^\}/m, 'bottomLineBriefingHorizon()')}
  ${lift(/^function dewF\(tF,rh\)\{[\s\S]*?^\}/m, 'dewF()')}
  ${lift(/^var OUTLOOK_CFG=\{[\s\S]*?^\};/m, 'OUTLOOK_CFG')}
  ${lift(/^function outlookVerdict\(cfg,l0,l1\)\{[\s\S]*?^\}/m, 'outlookVerdict()')}
  ${lift(/^function bottomCandidate\(pri,ico,topic,label,headline,detail,action,tone,context,opts\)\{[\s\S]*?^\}/m, 'bottomCandidate()')}
  ${lift(/^function briefingHour\(h,now,obs\)\{[\s\S]*?^\}/m, 'briefingHour()')}
  ${lift(/^function clearFrostSky\(text\)\{[\s\S]*?^\}/m, 'clearFrostSky()')}
  ${lift(/^function bottomLineHours\(hrs\)\{[\s\S]*?^\}/m, 'bottomLineHours()')}
  var STN_STALE_MS=2*60*60000;
  ${lift(/^function currentObservationFresh\(o,nowMs\)\{[\s\S]*?^\}/m, 'currentObservationFresh()')}
  ${lift(/^function stationMiles\(lat1,lon1,lat2,lon2\)\{[\s\S]*?^\}/m, 'stationMiles()')}
  ${lift(/^function aqiInfo\(v\)\{[\s\S]*?^\}/m, 'aqiInfo()')}
  ${lift(/^function freezeSeason\(hist,todayKey\)\{[\s\S]*?^\}/m, 'freezeSeason()')}
  ${lift(/^function freezeIsNews\(t,season,at\)\{[\s\S]*?^\}/m, 'freezeIsNews()')}
  ${lift(/^function plainWeather\(h\)\{[\s\S]*?^\}/m, 'plainWeather()')}
  ${lift(/^function thunderLikely\(h\)\{[\s\S]*?^\}/m, 'thunderLikely()')}
  ${lift(/^function possiblePrecip\(hours\)\{[\s\S]*?^\}/m, 'possiblePrecip()')}
  ${lift(/^function notableHourlyEvents\(hours,now,gusts\)\{[\s\S]*?^\}/m, 'notableHourlyEvents()')}
  ${lift(/^function bottomLineHourlyCandidates\(H,opts\)\{[\s\S]*?^\}/m, 'bottomLineHourlyCandidates()')}
  ${lift(/^function bottomLineWeekCandidates\(days,cutoff,hourly,season,now\)\{[\s\S]*?^\}/m, 'bottomLineWeekCandidates()')}
  ${lift(/^function bottomLineLocalAlert\(groups,nowMs\)\{[\s\S]*?^\}/m, 'bottomLineLocalAlert()')}
  ${lift(/^function bottomLineCmp\(a,b\)\{[\s\S]*?^\}/m, 'bottomLineCmp()')}
  ${lift(/^function bottomLineAlertMatch\(alert,candidate\)\{[\s\S]*?^\}/m, 'bottomLineAlertMatch()')}
  ${lift(/^function bottomLineUrgentStormAlert\(alert,candidate\)\{[\s\S]*?^\}/m, 'bottomLineUrgentStormAlert()')}
  ${lift(/^function bottomLineAlertHeadline\(candidate,outdoor,alert\)\{[\s\S]*?^\}/m, 'bottomLineAlertHeadline()')}
  ${lift(/^function bottomLineWindowAction\(candidate,outdoor\)\{[\s\S]*?^\}/m, 'bottomLineWindowAction()')}
  ${lift(/^function bottomLineTakeawayEligible\(candidate\)\{[\s\S]*?^\}/m, 'bottomLineTakeawayEligible()')}
  ${lift(/^function buildBottomLine\(candidates,localAlert,preferTakeaway\)\{[\s\S]*?^\}/m, 'buildBottomLine()')}
  ${lift(/^function glanceWear\(H,opts\)\{[\s\S]*?^\}/m, 'glanceWear()')}
  ${lift(/^var T_RAMP=.*$/m, 'T_RAMP')}
  ${lift(/^function tRamp\(t\)\{[\s\S]*?^\}/m, 'tRamp()')}
  ${lift(/^function extractAFD\(text\)\{[\s\S]*?^\}/m, 'extractAFD()')}
  ${lift(/^function parseMcd\(text\)\{[\s\S]*?^\}/m, 'parseMcd()')}
  ${lift(/^function mcdValidEnd\(v,refMs\)\{[\s\S]*?^\}/m, 'mcdValidEnd()')}
  ${lift(/^function geomTouchesEnv\(geom,env\)\{[\s\S]*?^\}/m, 'geomTouchesEnv()')}
  ${lift(/^function watchBoundary\(feats\)\{[\s\S]*?^\}/m, 'watchBoundary()')}
  ${lift(/^function chaikinRing\(ring,iters\)\{[\s\S]*?^\}/m, 'chaikinRing()')}
  ${lift(/^function feedState\(check,now,maxAge\)\{[\s\S]*?^\}/m, 'feedState()')}
  ${lift(/^function climPeriods\(date\)\{[\s\S]*?^\}/m, 'climPeriods()')}
  ${lift(/^function sunTimes\(lat,lon,date\)\{[\s\S]*?^\}/m, 'sunTimes()')}
  ${lift(/^function cpcParse\(d\)\{[\s\S]*?^\}/m, 'cpcParse()')}
  ${lift(/^function cpcPill\(kind,r\)\{[\s\S]*?^\}/m, 'cpcPill()')}
  ${lift(/^function textOn\(bg\)\{[\s\S]*?^\}/m, 'textOn()')}
  return { alertEventEnd, alertOpenEnded, alertEndText, alertEvidenceEnd, liveAlertFeatures, weatherParts, weatherTime, calendarDate, weatherDay, feedState, climPeriods, sunTimes, cpcParse, cpcPill, rangeMark, rangeRow, observationScale, dayAheadText, timelineEvents, temperatureSpread, stormPriority, alertLevel, isTakeCover, cardCmp, strongestHit, alertScope, scopeAttr,
           FAMILY_CFG, coldVerdict, parseMph, heatIndexF, windChillF, feelsLikeF, observedFeelsLikeF, briefingHour,
           compactDayName, compactCondition, precipChanceLabel, summaryPop, forecastImpact,
           summaryPopText, pairForecastPeriods, nwsWallTime, hourlyExtremes, hourlyByDate, hrWord,
           whenWord, windowSpan, bottomLineHorizon, bottomLineWeekHorizon, bottomLineBriefingHorizon, dewF,
           OUTLOOK_CFG, outlookVerdict, precipChance, bottomLineHours, bottomLineHourlyCandidates, bottomLineWeekCandidates, freezeSeason, freezeIsNews, notableHourlyEvents,
           currentObservationFresh, stationMiles, gridInterval, gridSeries, gridAmount, gridGustAt,
           precipEventSummary, forecastWindowHours, spcUtcTime, spcOutlookPeriod, spcThreatProbability, spcThreatText,
           bottomLineLocalAlert, bottomLineAlertMatch, buildBottomLine, bottomLineTakeawayEligible, glanceWear, tRamp,
           extractAFD, parseMcd, mcdValidEnd, geomTouchesEnv, watchBoundary, chaikinRing };
`)();

let failed = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) return;
  console.error(`FAIL  ${name}\n        expected ${e}\n        got      ${a}`);
  failed++;
}

/* Restored outlook fragments must include the new official source anchors. */
check('the 72-hour chart default bumps the snapshot key',
  /var SNAP_KEY="lsxSnap_v28"/.test(SRC), true);
check('the previous v26 and v27 snapshots are explicitly discarded',
  /"lsxSnap_v26","lsxSnap_v27"\]\s*\.forEach\(function\(k\)\{ localStorage\.removeItem\(k\); \}\)/.test(SRC), true);
const snapshotParts = new Function(lift(/^var FEEDS=\{[\s\S]*?^\};/m, 'FEEDS')+'\n'+
  lift(/^var SNAP_PARTS=.*$/m, 'SNAP_PARTS')+'; return SNAP_PARTS;')();
// KSUS, Dec 24 2026 at noon: 34°, gusts 26 mph, no wind speed. The page said "Feels like 34°"; the wind chill was 23°.
for (const [name, t, rh, mph, expected] of [
  ['34° with no wind reading has no feels like', 34, 40, null, null],
  ['34° at 20 mph is a wind chill', 34, 40, 20, 23],
  ['34° and calm feels like 34°', 34, 40, 0, 34],
  ['exactly 50° with no wind reading has no feels like', 50, 40, null, null],
  ['51° needs no wind', 51, 40, null, 51],
  ['hot and humid needs no wind', 95, 60, null, 113],
  ['no temperature, no feels like', null, 40, 10, null]
]) check('observed feels like: ' + name, SUBJECT.observedFeelsLikeF(t, rh, mph), expected);
check('a forecast hour keeps its own rule', SUBJECT.feelsLikeF(34, 40, null), 34);
{
  const at = new Date('2026-12-24T18:22:00Z');
  const hour = {d:new Date('2026-12-24T18:00:00Z'), end:new Date('2026-12-24T19:00:00Z'), t:36, rh:40, mph:20, fl:26, dew:14, clear:false};
  const mix = (obs, h = hour) => { const o = SUBJECT.briefingHour(h, at, obs); return [o.t, o.mph, o.fl]; };
  check('briefing: a reading with no wind keeps the forecast wind', mix({t:34, fl:null, dew:12, mph:null, clear:true}), [34, 20, 23]);
  check('briefing: an observed calm replaces the forecast wind', mix({t:34, fl:34, dew:12, mph:0, clear:true}), [34, 0, 34]);
  check('briefing: the station\'s own wind chill comes first', mix({t:34, fl:21, dew:12, mph:null, clear:true}), [34, 20, 21]);
  check('briefing: no wind from either source leaves the temperature', mix({t:34, fl:null, mph:null}, {...hour, mph:null}), [34, null, 34]);
}
check('saved HTML cannot restore stale current readings, risk or briefing',
  ['current', 'ccStation', 'spc', 'spcThreats', 'precipEvents', 'callRow', 'afd', 'alerts', 'mcd', 'aqi'].every(id => !snapshotParts.some(p=>p.id===id)), true);

/* The Extended NBM list said "Snow possible" for Jan 4 2027 at 56°/46°: Open-Meteo's daily code carries no temperature check. */
{
  const ns = new Function([lift(/^var EXTENDED_NBM_RAIN_LOW_F=.*$/m, 'EXTENDED_NBM_RAIN_LOW_F'),
    lift(/^function extendedNbmCondition\(code,lowF\)\{[\s\S]*?^\}/m, 'extendedNbmCondition()'),
    lift(/^function meteogramDays\(d\)\{[\s\S]*?^\}/m, 'meteogramDays()')].join('\n') + ';return meteogramDays;')();
  const label = (hi, lo, code) => ns({daily:{time:['2027-01-04'], temperature_2m_max:[hi], temperature_2m_min:[lo], weather_code:[code]}})[0].condition;
  check('extended NBM: a snow code at 56°/46° is rain', label(56, 46, 71), 'Rain possible');
  check('extended NBM: every snow code follows the same rule', [71, 73, 75, 77, 85, 86].map(c => label(56, 46, c)), Array(6).fill('Rain possible'));
  check('extended NBM: a cold snow day stays snow', [71, 73, 75, 77, 85, 86].map(c => label(30, 18, c)), Array(6).fill('Snow possible'));
  check('extended NBM: a marginal day stays snow until its printed low reaches 40°',
    [33, 39, 39.4, 39.5, 40].map(lo => label(50, lo, 73)), ['Snow possible', 'Snow possible', 'Snow possible', 'Rain possible', 'Rain possible']);
  check('extended NBM: warmth changes no other label, and a missing code stays blank',
    [0, 3, 51, 61, 66, 95, null, 999].map(c => label(56, 46, c)),
    ['Sunny', 'Overcast', 'Drizzle possible', 'Rain possible', 'Freezing rain possible', 'Thunderstorms possible', '', '']);
}

/* Correctness must survive the viewer's clock, not just the CI runner's default timezone. */
{
  const baseline=[];
  for(const zone of ['America/Chicago','UTC','America/Los_Angeles','Asia/Tokyo']){
    process.env.TZ=zone;
    const now=new Date('2026-09-30T18:00:00Z');
    const start=new Date('2026-10-01T00:00:00Z'),end=new Date('2026-10-01T06:00:00Z');
    const result=[SUBJECT.weatherParts(now), SUBJECT.windowSpan(start,end,now),
      SUBJECT.whenWord(end,now), SUBJECT.hrWord(now), SUBJECT.sunTimes(38.8,-90.79,now),
      SUBJECT.weatherParts('2026-11-01T06:30:00Z').hour,
      SUBJECT.weatherParts('2026-11-01T07:30:00Z').hour,
      SUBJECT.weatherParts('2026-03-08T07:30:00Z').hour,
      SUBJECT.weatherParts('2026-03-08T08:30:00Z').hour,
      SUBJECT.weatherParts('2027-01-01T03:00:00Z').key];
    if(!baseline.length) baseline.push(...result);
    check('weather decisions are identical in '+zone,result,baseline);
  }
  process.env.TZ='America/Chicago';
  check('rain window crossing Central midnight names tomorrow',baseline[1],'7pm–1am tomorrow');
  check('repeated fall hour remains 1 AM',baseline.slice(5,7),[1,1]);
  check('spring transition skips 2 AM',baseline.slice(7,9),[1,3]);
  check('Central year boundary stays on December 31',baseline[9],'2026-12-31');
  check('climate counts calendar days across spring DST',SUBJECT.climPeriods(new Date('2026-03-09T05:30:00Z')),{mtd:9,ytd:68,std:252});
  check('climate counts calendar days across fall DST',SUBJECT.climPeriods(new Date('2026-11-02T06:30:00Z')),{mtd:2,ytd:306,std:125});
  check('two calendar days after spring jump is named correctly',SUBJECT.whenWord(new Date('2026-03-09T05:30:00Z'),new Date('2026-03-08T05:30:00Z')),'12am Monday');
  const now=Date.parse('2026-09-30T18:00:00Z');
  check('a feed starts unverified',SUBJECT.feedState({status:'loading',successAt:0},now,60000),'loading');
  check('failed checks cannot borrow a previous success',SUBJECT.feedState({status:'unavailable',successAt:now-1000},now,60000),'unavailable');
  check('fresh validated feed is ready',SUBJECT.feedState({status:'ready',successAt:now-1000},now,60000),'ready');
  check('successful checks age into stale',SUBJECT.feedState({status:'ready',successAt:now-61000},now,60000),'stale');
  check('restored content never claims a live check',SUBJECT.feedState({status:'ready',successAt:now-1000,saved:true},now,60000),'saved');
  check('CPC empty verified geometry is equal chances',SUBJECT.cpcParse({features:[]}),{cat:'Equal chances',prob:null});
  check('CPC API errors remain unknown',SUBJECT.cpcParse({error:{code:500}}),null);
  check('unknown CPC category remains unknown',SUBJECT.cpcParse({features:[{attributes:{cat:'unexpected'}}]}),null);
  check('failed CPC rendering never claims normal',SUBJECT.cpcPill('t',null).includes('Unavailable'),true);
  check('above-normal CPC category remains warm',SUBJECT.cpcPill('t',{cat:'Above Normal'}).includes('Leaning warm'),true);
  check('normal and equal chances remain separate categories',[
    SUBJECT.cpcPill('t',{cat:'Normal'}).includes('Near normal'),
    SUBJECT.cpcPill('t',{cat:'Equal chances'}).includes('Near normal')],[true,false]);
}

/* Accumulation is a period total, not a rate. Missing values must stay unknown, and snow/ice
   must never be mislabeled as rainfall. These also cover period edges and merged gust samples. */
{
  const hour = 3600000, base = Date.parse('2026-09-29T12:00:00Z');
  const layer = (values, uom='wmoUnit:mm') => ({uom, values: values.map(([start, duration, value]) =>
    ({validTime: new Date(base + start*hour).toISOString() + '/PT' + duration + 'H', value}))});
  const grid = (values, snow=[[0,96,0]], ice=[[0,96,0]]) => ({quantitativePrecipitation: layer(values),
    snowfallAmount: layer(snow), iceAccumulation: layer(ice)});
  const summary = g => SUBJECT.precipEventSummary(g, base, 72);
  const rounded = v => Math.round(v*10000)/10000;

  check('ISO day/hour duration', SUBJECT.gridInterval('2026-09-29T12:00:00Z/P1DT6H'), {start:base,end:base+30*hour});
  check('zero duration is rejected', SUBJECT.gridInterval('2026-09-29T12:00:00Z/PT0H'), null);
  check('invalid timestamp is rejected', SUBJECT.gridInterval('broken/PT6H'), null);
  check('unknown accumulation units do not become inches', SUBJECT.gridSeries(layer([[0,6,1]], 'wmoUnit:unknown'), 'amount'), []);
  check('overlapping intervals are rejected', SUBJECT.gridSeries(layer([[0,6,1],[3,6,1]]), 'amount'), []);
  check('null and negative amounts remain unknown', SUBJECT.gridSeries(layer([[0,6,null],[6,6,-1]]), 'amount').map(v=>v.value), [null,null]);

  const event = summary(grid([[0,6,0],[6,6,25.4],[12,6,12.7],[18,78,0]]));
  check('adjacent wet periods form one event', event.events.length, 1);
  check('6-hour totals are added once, not multiplied by duration', rounded(event.events[0].amount), 1.5);
  check('rain event preserves source period bounds', [event.events[0].start,event.events[0].end], [base+6*hour,base+18*hour]);
  check('verified zero snow and ice allow rainfall label', event.events[0].rain, true);
  check('dry complete forecast is an explicit zero', summary(grid([[0,96,0]])).dry, true);
  check('missing forecast cannot assert dry', summary({}).dry, false);
  check('null precipitation cannot assert dry', summary(grid([[0,96,null]])).dry, false);
  check('uncovered period cannot assert dry', summary(grid([[6,90,0]])).dry, false);
  check('short coverage is marked incomplete', summary(grid([[0,24,0]])).complete, false);
  check('missing interval splits rather than invents a continuous event',
    summary(grid([[0,6,25.4],[6,6,null],[12,6,25.4],[18,78,0]])).events.map(e=>e.partial), [true,true]);
  check('long dry gap separates events', summary(grid([[0,6,25.4],[6,12,0],[18,6,25.4],[24,72,0]])).events.length, 2);
  check('missing amounts after a long dry break do not invalidate the earlier event',
    summary(grid([[0,6,25.4],[6,12,0],[18,6,null],[24,72,0]])).events[0].partial,false);
  check('long known dry break clears a previous missing-data boundary',
    summary(grid([[0,6,null],[6,12,0],[18,6,25.4],[24,72,0]])).events[0].partial,false);
  check('event extending beyond view retains its full total', rounded(summary(grid([[0,66,0],[66,12,25.4],[78,18,0]])).events[0].amount), 1);
  check('event extending beyond view is labeled', summary(grid([[0,66,0],[66,12,25.4],[78,18,0]])).events[0].beyondView, true);
  check('wet forecast edge is not presented as final event total', summary(grid([[0,66,0],[66,6,25.4]])).events[0].continues, true);
  const ongoing = SUBJECT.precipEventSummary(grid([[0,6,25.4],[6,90,0]]), base+3*hour,72).events[0];
  check('ongoing interval keeps full period total without assumed hourly rate', [rounded(ongoing.amount),ongoing.ongoing], [1,true]);
  check('snow accumulation is distinct from liquid equivalent', summary(grid([[0,6,25.4],[6,90,0]],[[0,6,152.4],[6,90,0]])).events[0].rain, false);
  check('unknown frozen precipitation keeps liquid-equivalent label', summary(grid([[0,6,25.4],[6,90,0]],[])).events[0].rain, false);
  check('partial positive snow period is not prorated', SUBJECT.gridAmount(SUBJECT.gridSeries(layer([[0,6,152.4]]),'amount'),base+hour,base+6*hour), null);
  const gusts = SUBJECT.gridSeries(layer([[0,3,32.18688]],'wmoUnit:km_h-1'),'wind');
  check('merged gust interval retains speed, not total', Math.round(SUBJECT.gridGustAt(gusts,base+2*hour)), 20);
  check('gust value does not leak past interval end', SUBJECT.gridGustAt(gusts,base+3*hour), null);

  const hrs = Array.from({length:80},(_,i)=>({startTime:new Date(base+(i-2)*hour).toISOString(),temperature:70}));
  [24,48,72].forEach(hours=>check(hours+'-hour selection includes exactly its future window', SUBJECT.forecastWindowHours(hrs,hours,base+15*60000).length,hours));
  check('hourly selection drops elapsed periods', SUBJECT.forecastWindowHours(hrs,24,base)[0].startTime,new Date(base).toISOString());
  check('invalid or missing temperature cannot poison the chart', SUBJECT.forecastWindowHours([{startTime:'invalid',temperature:70},{startTime:new Date(base).toISOString(),temperature:null}],24,base),[]);
}

/* A stale or malformed SPC response cannot become zero risk. An empty, verified point query
   is below the lowest published contour; Day 2 has a future validity window by design. */
{
  const now=Date.parse('2026-09-29T21:00:00Z');
  const attrs={valid:'202609292000',expire:'202609301200',issue:'202609291945'};
  const period=SUBJECT.spcOutlookPeriod(attrs,1,now);
  check('current Day 1 product is usable', !!period,true);
  check('expired SPC product is rejected', SUBJECT.spcOutlookPeriod(attrs,1,now+86400000),null);
  check('future-issued SPC product is rejected', SUBJECT.spcOutlookPeriod({...attrs,issue:'202609292200'},1,now),null);
  check('future Day 2 period is usable', !!SUBJECT.spcOutlookPeriod({valid:'202609301200',expire:'202610011200',issue:'202609291700'},2,now),true);
  // SPC's overnight sequence: Day 1 near 06 UTC, Day 2 near 07 UTC, Day 3 near 08:30 UTC, all in effect from 12 UTC.
  const night=Date.parse('2026-12-23T08:45:00Z'), cycle=(day,issue,shift=0)=>{
    const t=h=>new Date(Date.UTC(2026,11,22+day+shift,h)).toISOString().replace(/[-:TZ]/g,'').slice(0,12);
    return {valid:t(12),expire:t(36),issue};
  };
  for(const [day,issue] of [[1,'202612230545'],[2,'202612230655'],[3,'202612230825']]){
    check('new Day '+day+' outlook is usable before it takes effect', !!SUBJECT.spcOutlookPeriod(cycle(day,issue),day,night),true);
    check('and stays usable after 12 UTC', !!SUBJECT.spcOutlookPeriod(cycle(day,issue),day,Date.parse('2026-12-23T12:01:00Z')),true);
    check('a period two days ahead of Day '+day+' is rejected', SUBJECT.spcOutlookPeriod(cycle(day,issue,1),day,night),null);
  }
  // SPC posts each daytime update before it takes effect. Dropping it until then hid Day 1 at 10:26 AM on Dec 24.
  const at=t=>Date.parse('2026-12-24T'+t+':00Z'), day1=(valid,issue)=>({valid,expire:'202612251200',issue});
  for(const [name,valid,issue,times] of [
    ['1300Z','202612241300','202612241248',['12:49','12:59','13:01']],
    ['1630Z','202612241630','202612241553',['15:54','16:29','16:31']],
    ['2000Z','202612242000','202612241935',['19:36','19:59','20:01']]])
    check('the '+name+' Day 1 update is usable once issued',times.map(t=>!!SUBJECT.spcOutlookPeriod(day1(valid,issue),1,at(t))),[true,true,true]);
  check('and so is the evening 0100Z update',['00:46','00:59','01:01'].map(t=>!!SUBJECT.spcOutlookPeriod({valid:'202612250100',expire:'202612251200',issue:'202612250045'},1,Date.parse('2026-12-25T'+t+':00Z'))),[true,true,true]);
  check('an update is not usable before it is issued',SUBJECT.spcOutlookPeriod(day1('202612241630','202612241553'),1,at('15:00')),null);
  check('a Day 1 more than 90 minutes from its start is rejected',['14:59','15:00'].map(t=>!!SUBJECT.spcOutlookPeriod(day1('202612241630','202612241455'),1,at(t))),[false,true]);
  check('last evening\'s Day 1 stays usable until 12 UTC', !!SUBJECT.spcOutlookPeriod({valid:'202612230100',expire:'202612231200',issue:'202612230050'},1,Date.parse('2026-12-23T05:00:00Z')),true);
  check('an old Day 2 cannot pass as the new Day 1', SUBJECT.spcOutlookPeriod(cycle(1,'202612221730'),1,night),null);
  check('invalid calendar date cannot roll forward', SUBJECT.spcUtcTime('202602301200'),null);
  const hit = dn => ({attributes:{...attrs,dn}});
  check('overlapping threat contours use highest probability', SUBJECT.spcThreatProbability({features:[hit(2),hit(5)]},period),5);
  const product={features:[{attributes:attrs}]};
  check('verified empty point query is below contour', SUBJECT.spcThreatProbability({features:[]},period,product),0);
  check('unverified empty point query remains unavailable', SUBJECT.spcThreatProbability({features:[]},period),null);
  check('globally empty layer cannot verify below-contour risk', SUBJECT.spcThreatProbability({features:[]},period,{features:[]}),null);
  check('failed product lookup cannot verify below-contour risk', SUBJECT.spcThreatProbability({features:[]},period,{error:{code:500}}),null);
  check('truncated product lookup cannot verify below-contour risk', SUBJECT.spcThreatProbability({features:[]},period,{...product,exceededTransferLimit:true}),null);
  check('missing product timestamp cannot verify below-contour risk', SUBJECT.spcThreatProbability({features:[]},period,{features:[{attributes:{...attrs,issue:null}}]}),null);
  check('failed query remains unavailable', SUBJECT.spcThreatProbability({error:{code:500}},period),null);
  check('missing features remain unavailable', SUBJECT.spcThreatProbability({},period),null);
  check('truncated query remains unavailable', SUBJECT.spcThreatProbability({features:[],exceededTransferLimit:true},period),null);
  check('old contour is rejected', SUBJECT.spcThreatProbability({features:[{attributes:{...attrs,valid:'202609281200',dn:15}}]},period),null);
  const older={...attrs,issue:'202609291600'};
  check('older issuance with matching validity is rejected', SUBJECT.spcThreatProbability({features:[{attributes:{...older,dn:5}}]},period),null);
  check('older layer cannot verify an empty point query', SUBJECT.spcThreatProbability({features:[]},period,{features:[{attributes:older}]}),null);
  check('mixed product issuances cannot verify an empty point query', SUBJECT.spcThreatProbability({features:[]},period,{features:[{attributes:attrs},{attributes:older}]}),null);
  check('missing contour issuance stays unavailable', SUBJECT.spcThreatProbability({features:[{attributes:{...attrs,issue:null,dn:5}}]},period),null);
  check('missing probability is not zero', SUBJECT.spcThreatProbability({features:[hit(null)]},period),null);
  check('probability cannot exceed 100', SUBJECT.spcThreatProbability({features:[hit(101)]},period),null);
  check('missing validity cannot verify an empty query', SUBJECT.spcThreatProbability({features:[]},null),null);
  check('tornado below-contour display is not zero', SUBJECT.spcThreatText(0,'tornado'),'<2%');
  check('wind below-contour display is not zero', SUBJECT.spcThreatText(0,'wind'),'<5%');
  check('unavailable display is explicit', SUBJECT.spcThreatText(null,'hail'),'Unavailable');
}

/* ============ rangeMark ============ */
// The hero's range bar. Left end is the earlier reading, right end the later one.
{
  const R = SUBJECT.rangeMark;

  // Ascending: the ordinary case, and the numbers behind the screenshot this was reported from.
  check('rangeMark ascending, now near the low end', R(78, 96, 81), 3 / 18);
  check('rangeMark ascending, now at the low end', R(78, 96, 78), 0);
  check('rangeMark ascending, now at the high end', R(78, 96, 96), 1);

  // Descending — tomorrow colder than tonight, i.e. a front arriving overnight. This is the case
  // the old hi>lo guard rejected, taking the whole row off the page with it.
  check('rangeMark descending, now midway', R(62, 48, 55), 0.5);
  check('rangeMark descending, now at tonight (warm) end', R(62, 48, 62), 0);
  check('rangeMark descending, now at tomorrow (cold) end', R(62, 48, 48), 1);
  check('rangeMark descending by a single degree', R(60, 59, 59), 1);

  // Out of range clamps to the track rather than running off it, in both directions.
  check('rangeMark ascending, now above both', R(78, 96, 120), 1);
  check('rangeMark ascending, now below both', R(78, 96, 40), 0);
  check('rangeMark descending, now above both', R(62, 48, 70), 0);
  check('rangeMark descending, now below both', R(62, 48, 30), 1);

  // No mark, but these must not suppress the row — the caller draws the bar regardless.
  check('rangeMark identical ends', R(60, 60, 60), null);
  check('rangeMark with no observation yet', R(78, 96, null), null);
  check('rangeMark missing an end', R(null, 96, 81), null);

  // Never NaN: it would reach the DOM as left:NaN% and put the mark somewhere arbitrary.
  for (const args of [[60, 60, 60], [0, 0, 0], [null, null, null]]) {
    const v = R.apply(null, args);
    check(`rangeMark(${args}) is not NaN`, v === null || Number.isFinite(v), true);
  }
}

{
  const scale=(lo,hi,temp)=>SUBJECT.observationScale(SUBJECT.rangeRow({night:{temperature:lo},day:{temperature:hi}},null,temp),temp);
  const high=scale(44,58,61),low=scale(44,58,39),front=scale(62,48,70);
  check('outlying station above high gets room beyond the NWS fill',high.delta===3&&high.mark>1-high.right&&high.mark<1,true);
  check('outlying station below low gets room before the NWS fill',low.delta===-5&&low.mark<low.left&&low.mark>0,true);
  check('descending forecast keeps its direction',front.delta===8&&front.mark<front.left&&front.mark>0,true);
  check('identical endpoints can still show an outside observation',scale(50,50,55).mark,5/6);
  check('no observation cannot add a station comparison',scale(44,58,null),{left:0,right:0,mark:null,delta:0});
  check('in-range reading keeps the whole bar',scale(44,58,51),{left:0,right:0,mark:0.5,delta:0});
  const now=Date.parse("2026-12-11T21:23:00-06:00"),start=Math.floor(now/3600000)*3600000;
  const hours=Array.from({length:6},(_,i)=>({d:new Date(start+i*3600000),end:new Date(start+(i+1)*3600000),t:41-i,pop:10}));
  check('summary carries Central day across midnight',SUBJECT.dayAheadText(hours,now),'36° at 2am tomorrow · Under 20% chance of precipitation through 3am tomorrow.');
  hours[2].pop=65;
  check('near-term peak uses its own hour',SUBJECT.dayAheadText(hours,now).includes('65% chance of precipitation at 11pm'),true);
  hours[3].pop=null;
  check('missing chance suppresses the summary',SUBJECT.dayAheadText(hours,now),'');
  hours[3]=hours[4];
  check('missing hour suppresses the summary',SUBJECT.dayAheadText(hours,now),'');
}

{
  const now=Date.parse("2026-11-01T00:00:00-05:00"),step=3600000;
  const hours=Array.from({length:24},(_,i)=>({d:new Date(now+i*step),end:new Date(now+(i+1)*step),t:34-i,pop:i===1?40:0,thund:i===1,wint:i===2}));
  const gusts=[{start:now,end:now+24*step,value:35}];
  const out=SUBJECT.timelineEvents(hours,gusts,now,[{set:new Date(now-1),rise:new Date(now+6.5*step)}]);
  check('timeline keeps two distinct fall-back hours, groups simultaneous events and ignores past sunset',
    out.events.map(x=>x.at-now),[0,step,2*step,6.5*step,23*step]);
  check('precipitation probability and thunder wording remain distinct',out.events[1].text,'40% chance of precipitation · Thunderstorms in the forecast');
  check('a freeze crossing uses consecutive forecasts',out.events[2].text,'Wintry weather in the forecast · At or below freezing');
  check('complete timeline',!out.windGap&&!out.incomplete,true);
  hours.splice(1,1);
  const gaps=SUBJECT.timelineEvents(hours,[],now,[]);
  check('missing data never implies an onset or complete-day high/low',gaps.incomplete&&gaps.windGap&&!gaps.events.some(e=>/High|Low|below freezing|Gusts/.test(e.text)),true);
  check('spread uses the shown bounds and flags freezing',SUBJECT.temperatureSpread({p25:31,p75:35}).includes('4°F. This range includes temperatures on both sides of freezing.'),true);
  check('identically rounded model estimates cannot claim certainty',SUBJECT.temperatureSpread({p25:44,p75:44.1}),'The middle half of model outcomes rounds to one temperature.');
  const heat={scope:'here',lv:{k:'emergency'},ev:'Extreme Heat Warning',latest:200};
  const thunder={scope:'here',lv:{k:'warning'},hit:'polygon',ev:'Severe Thunderstorm Warning',latest:180};
  const away={scope:'away',lv:{k:'emergency'},ev:'Tornado Warning',latest:220};
  check('the local radar warning survives a competing emergency and a distant tornado',SUBJECT.stormPriority([heat,thunder,away],100).event,thunder.ev);
  const bulletin={ends:'2026-12-15T00:00:00Z',expires:'2026-12-14T23:15:00Z'};
  const expires=Date.parse(bulletin.expires), ends=Date.parse(bulletin.ends), feature={properties:bulletin};
  check('CAP event end, not product expiry, is shown to the reader',SUBJECT.alertEventEnd(bulletin),ends);
  check('missing or malformed event end falls back to finite bulletin expiry',SUBJECT.alertEventEnd({...bulletin,ends:'bad'}),expires);
  check('missing both clocks does not invent an end',SUBJECT.alertEventEnd({}),0);
  // Live NWS shapes: river Flood Warnings that run until further notice carry no ends and an
  // all-zero VTEC end; Special Weather Statements carry neither ends nor VTEC.
  const river={ends:null,expires:'2026-12-17T18:00:00Z',parameters:{VTEC:['/O.CON.KLSX.FL.W.0008.000000T0000Z-000000T0000Z/']}};
  check('an until-further-notice event has no end time, not its bulletin expiry',SUBJECT.alertEventEnd(river),Infinity);
  check('a future-onset open-ended VTEC is still open-ended',
    SUBJECT.alertEventEnd({...river,parameters:{VTEC:['/O.EXT.KLSX.FL.W.0016.261219T0000Z-000000T0000Z/']}}),Infinity);
  check('a VTEC with a set end falls back to expiry when CAP ends is missing',
    SUBJECT.alertEventEnd({...river,parameters:{VTEC:['/O.EXT.KLSX.FL.W.0013.000000T0000Z-261219T2100Z/']}}),Date.parse(river.expires));
  check('CAP ends still wins over an open VTEC',SUBJECT.alertEventEnd({...river,ends:'2026-12-19T21:00:00Z'}),Date.parse('2026-12-19T21:00:00Z'));
  check('cancelled, expired and malformed VTEC strings are not open-ended',
    ['/O.CAN.KLSX.FL.W.0008.000000T0000Z-000000T0000Z/','/O.EXP.KLSX.FL.W.0008.000000T0000Z-000000T0000Z/','000000T0000Z-000000T0000Z',null]
      .map(v=>SUBJECT.alertOpenEnded({parameters:{VTEC:[v]}})),[false,false,false,false]);
  check('a statement without VTEC keeps its expiry as its end',
    SUBJECT.alertEventEnd({ends:null,expires:'2026-12-16T20:00:00Z',parameters:{}}),Date.parse('2026-12-16T20:00:00Z'));
  check('a VTEC given as a bare string is read too',SUBJECT.alertOpenEnded({parameters:{VTEC:'/O.CON.KLSX.FL.W.0008.000000T0000Z-000000T0000Z/'}}),true);
  check('an open-ended segment keeps the union of segments open-ended',
    Math.max(Date.parse('2026-12-19T21:00:00Z'),SUBJECT.alertEventEnd(river)),Infinity);
  check('end text never builds a Date from Infinity or zero',
    [SUBJECT.alertEndText(Infinity),SUBJECT.alertEndText(0),SUBJECT.alertEndText(NaN),SUBJECT.alertEndText(Date.parse('2026-12-17T18:00:00Z'))],
    ['further notice','','','Thu 12:00 PM']);
  check('a cached advisory is only retained while its bulletin is current',SUBJECT.liveAlertFeatures([feature],expires-1).length,1);
  check('retained evidence does not overwrite the official end',SUBJECT.liveAlertFeatures([feature],expires-1)[0].properties.ends,bulletin.ends);
  check('expired bulletins and unknown lifetimes are not retained',SUBJECT.liveAlertFeatures([feature,{properties:{}}],expires),[]);
  check('retained evidence stops at the event end if the bulletin expires later',SUBJECT.alertEvidenceEnd({...bulletin,expires:'2026-12-15T01:00:00Z'}),ends);
  check('a future or expired phase cannot activate storm priority',SUBJECT.stormPriority([heat,away,{...thunder,earliest:110},{...thunder,latest:99}],100),null);
  check('degraded coverage remains labelled flat',SUBJECT.stormPriority([{...thunder,scope:'flat',hit:false}],100).scope,'flat');
  const segment=(onset,expires)=>({properties:{event:thunder.ev,severity:'Severe',onset:new Date(onset).toISOString(),expires:new Date(expires).toISOString()}});
  const split={...thunder,hits:['polygon','county'],segs:[segment(150,180),{properties:{...segment(10,120).properties,ends:new Date(135).toISOString()}}]};
  const current=SUBJECT.stormPriority([split],100);
  check('a future polygon cannot extend an active county warning or supply instructions',[current.hit,current.ends,current.product===split.segs[1]],['county',120,true]);
  check('storm timing shows the active event end without extending the evidence deadline', [current.eventEnds,current.ends],[135,120]);
  check('a gap between segments of the same warning is not active',SUBJECT.stormPriority([split],125),null);
  check('unclassified warnings cannot use the fallback colour to claim a storm',SUBJECT.stormPriority([{...thunder,ev:'Unfamiliar Warning'}],100),null);
}

/* ============ rangeRow ============ */
// Which readings become the ends, and — the part that regressed — WHETHER there is a row at all.
// These assertions are the ones that matter: the arithmetic was never wrong, the guard was.
{
  const day = t => (t == null ? null : { day: { temperature: t }, night: null });
  const both = (hi, lo) => ({ day: hi == null ? null : { temperature: hi }, night: { temperature: lo } });
  const night = lo => ({ day: null, night: { temperature: lo } });
  const R = SUBJECT.rangeRow;

  // Daytime: today's own high and tonight's low.
  check('rangeRow daytime uses today', R(both(96, 78), day(90), 81),
    { lo: 78, hi: 96, nextDay: false, mark: 3 / 18, drop: null });

  // Evening: no daytime period left, so it borrows TOMORROW's high and says so.
  check('rangeRow evening borrows tomorrow and flags it', R(night(78), day(96), 81),
    { lo: 78, hi: 96, nextDay: true, mark: 3 / 18, drop: null });

  // THE REGRESSION. A front overnight puts tomorrow below tonight. The row must still be drawn —
  // this returned null for as long as the guard demanded hi>lo, taking the row off the page on
  // exactly the evening a reader most needs it.
  check('rangeRow still draws when tomorrow is colder than tonight', R(night(62), day(48), 55),
    { lo: 62, hi: 48, nextDay: true, mark: 0.5, drop: 14 });
  check('rangeRow draws a one-degree fall', R(night(60), day(59), 59),
    { lo: 60, hi: 59, nextDay: true, mark: 1, drop: 1 });

  // Identical ends: a real reading with nothing to mark. Row yes, mark no.
  check('rangeRow draws identical ends without a mark', R(night(60), day(60), 60),
    { lo: 60, hi: 60, nextDay: true, mark: null, drop: null });

  // No row only when there is genuinely no pair.
  check('rangeRow with no tomorrow to borrow', R(night(62), day(null), 55), null);
  check('rangeRow with no low', R({ day: { temperature: 96 }, night: null }, day(null), 81), null);
  check('rangeRow with nothing at all', R(null, null, null), null);

  // No observation yet: the row still draws, it just has no mark on it.
  check('rangeRow before the first observation', R(both(96, 78), day(90), null),
    { lo: 78, hi: 96, nextDay: false, mark: null, drop: null });

  // The "N° colder" cue. It speaks only when tomorrow's high lands under tonight's low, and only
  // in the evening branch — see the gate's comment in index.html for why that matters.
  check('drop is stated when tomorrow is colder', R(night(62), day(48), 55).drop, 14);
  check('drop is not stated when tomorrow is warmer', R(night(78), day(96), 81).drop, null);
  check('drop is not stated for identical ends', R(night(60), day(60), 60).drop, null);
  check('drop counts whole degrees from the pair', R(night(45), day(38), 41).drop, 7);

  // THE TRAP. In the daytime branch the ends are today's own low and high, stored with the LATER
  // reading (tonight's low) on the left — a range, not a sequence. A warm front overnight puts
  // today's high under tonight's low, which is the identical arithmetic meaning the opposite
  // thing. Saying "5° colder" there would be exactly backwards.
  check('no drop in the daytime branch, even when hi<lo', R(both(40, 45), day(50), 42).drop, null);
  check('...and that row still draws', R(both(40, 45), day(50), 42),
    { lo: 45, hi: 40, nextDay: false, mark: 0.6, drop: null });
}

/* ============ compact 7-day decisions ============ */
{
  const { compactDayName: day, compactCondition: cond, summaryPop: pop,
          summaryPopText: popText, forecastImpact: impact } = SUBJECT;

  check('long weekdays use deliberate abbreviations',
    ['Monday', 'Wednesday', 'Sunday'].map(day), ['Mon', 'Wed', 'Sun']);
  check('period names that are not weekdays survive',
    ['Tonight', 'Today', 'Independence Day'].map(day), ['Tonight', 'Today', 'Independence Day']);
  check('condition language keeps the useful distinction',
    [cond('Mostly Sunny'), cond('Partly Cloudy'), cond('Chance Rain Showers'), cond('Severe Thunderstorms')],
    ['Mostly sunny', 'Partly cloudy', 'Showers', 'Storms']);
  check('storm coverage language follows the rounded precipitation band',
    [cond('Chance Thunderstorms', 10), cond('Chance Thunderstorms', 17),
     cond('Chance Thunderstorms', 20), cond('Chance Thunderstorms', 29),
     cond('Chance Thunderstorms', 30), cond('Chance Thunderstorms', 50),
     cond('Chance Thunderstorms', 60), cond('Chance Thunderstorms', 100)],
    ['Isolated storms', 'Isolated storms', 'Isolated storms', 'Scattered storms',
     'Scattered storms', 'Scattered storms', 'Storms', 'Storms']);
  check('storms without a usable probability stay generic',
    [cond('Thunderstorms'), cond('Thunderstorms', null), cond('Thunderstorms', 'bad'), cond('Thunderstorms', -4)],
    ['Storms', 'Storms', 'Storms', 'Storms']);
  check('storm probability does not override tornado or non-storm labels',
    [cond('Tornado and Thunderstorms', 30), cond('Chance Rain Showers', 30), cond('Rain Showers Likely', 60)],
    ['Tornado', 'Chance showers', 'Showers']);
  check('a low rain chance is never labelled plain rain',
    [cond('Rain', 20), cond('Rain', 30), cond('Rain', 34), cond('Rain', 0), cond('Light Rain', 10)],
    ['Slight chance rain', 'Slight chance rain', 'Slight chance rain', 'Slight chance rain', 'Slight chance rain']);
  check('NWS qualifier wording is kept when it has one',
    [cond('Slight Chance Rain Showers', 20), cond('Chance Rain', 30), cond('Isolated Rain Showers', 20),
     cond('Scattered Snow Showers', 30), cond('Slight Chance Freezing Drizzle', 20), cond('Slight Chance Snow', 10)],
    ['Slight chance showers', 'Chance rain', 'Isolated showers', 'Scattered snow', 'Slight chance wintry mix', 'Slight chance snow']);
  check('rain mixed with snow is not labelled snow',
    [cond('Slight Chance Rain And Snow then Partly Sunny', 38), cond('Rain And Snow Likely', 70),
     cond('Chance Rain And Snow', 30), cond('Snow Showers', 60), cond('Chance Freezing Rain And Snow', 40)],
    ['Rain and snow', 'Rain and snow', 'Chance rain and snow', 'Snow', 'Wintry mix']);
  check('above 30% (as displayed) the plain label stays',
    [cond('Rain', 35), cond('Chance Rain', 40), cond('Rain', 100), cond('Snow', 80)],
    ['Rain', 'Rain', 'Rain', 'Snow']);
  check('an unknown chance claims no likelihood',
    [cond('Rain'), cond('Rain', null), cond('Rain', ''), cond('Rain', 'bad'), cond('Rain', -5)],
    ['Rain', 'Rain', 'Rain', 'Rain', 'Rain']);
  check('condition fallback preserves unfamiliar NWS wording', cond('Patchy Blowing Dust'), 'Patchy Blowing Dust');

  check('single-digit precip stays out of the collapsed scan', [pop(0), pop(4), pop(14)], [null, null, null]);
  check('collapsed precip rounds while the detail can keep exact data',
    [pop(15), pop(37), pop(96), pop(100)], [20, 40, 100, 100]);
  check('approximate precipitation is labelled honestly',
    [popText(30), popText(37), popText(4)], ['30%', '~40%', '']);

  check('truly consequential heat is promoted', impact(112, 98), { kind: 'hot', label: 'Feels 112°' });
  check('ordinary summer apparent temperature is not promoted', impact(94, 91), null);
  check('truly consequential cold is promoted', impact(-8, 5), { kind: 'cold', label: 'Feels -8°' });
  check('an air temperature extreme without a meaningful apparent delta is not doubled', impact(103, 101), null);
}

/* ============ hourly apparent-temperature extrema ============ */
{
  const H = SUBJECT.hourlyByDate;
  check('NWS wall time preserves the forecast-local date and hour',
    SUBJECT.nwsWallTime('2026-01-10T23:00:00-06:00'),
    { key: '2026-01-10', month: 0, day: 10, hour: 23 });
  {
    // Each entry is "hour temperature" for a labeled hour. `skip` removes forecast hours.
    const marks=(from,temps,skip=[])=>{
      const hrs=temps.map((temperature,i)=>({temperature,
        startTime:new Date(Date.parse(from)+(i-6)*3600000).toISOString().slice(0,19)+'-06:00'})).filter((h,i)=>!skip.includes(i));
      return SUBJECT.hourlyExtremes(hrs).map(i=>hrs[i].startTime.slice(8,13).replace('T',' ')+'h '+hrs[i].temperature).join(', ');
    };
    const six='2026-12-26T18:00:00-06:00', midnight='2026-12-27T00:00:00-06:00', noon='2026-12-26T12:00:00-06:00';
    const day=[37,37,36,36,35,35,34,34,36,39,42,45,47,49,49,48,45,43,41,41,40,40,39,38];
    const evening=[41,40,39,39,38,38];
    check('chart: a day is labeled at its low and high, not at the step hours',marks(six,[...evening,...day,...day.slice(0,12)]),'27 06h 34, 27 13h 49, 28 06h 34');
    check('chart: the window edge is not a high or a low',[marks(six,evening),marks(six,[...evening,...day.slice(0,6)]),marks(six,[...evening,...day.slice(0,11)])].join(' | '),' |  | 27 06h 34');
    check('chart: a peak soon after the window opens is labeled',marks(noon,[50,51,52,51,50,48,46,45,44,43,42,41]),'26 14h 52');
    check('chart: equal hours are labeled once, where they are first reached',marks(noon,[50,52,52,52,49,48,47,46,45,44,43,42]),'26 13h 52');
    check('chart: a missing hour beside the highest known hour leaves it unlabeled',marks(midnight,day,[14]),'27 06h 34');
    check('chart: a missing hour elsewhere does not hide the day',marks(midnight,day,[10]),'27 06h 34, 27 13h 49');
    // The night's low and the next cold evening share a date. The low people know as the day's is at 6am.
    const cold=[...day.slice(0,18),40,38,36,34,33,31];
    check('chart: a colder late evening does not replace the morning low',marks(midnight,[...cold,30,29,28,27,26,25,24,26,30,34]),'27 06h 34, 27 13h 49, 28 06h 24');
    // Temperatures fall all day behind a front. A one-degree wiggle is not the day's high.
    const front=[55,54,53,51,50,48,46,45,44,45,44,43,42,41,40,39,38,37,36,35,34,33,32,31];
    check('chart: a day that only falls is labeled at its real ends',marks(midnight,front),'27 00h 55, 27 23h 31');
    check('chart: a flat day is labeled once',marks(midnight,Array(24).fill(40)),'27 00h 40');
    check('chart: no hours, no labels',marks(midnight,[]),'');
  }
  check('invalid NWS wall time fails closed', SUBJECT.nwsWallTime('not-a-time'), null);
  check('forecast-local source hours render without timezone conversion',
    [SUBJECT.hrWord(0), SUBJECT.hrWord(12), SUBJECT.hrWord(23)], ['12am', '12pm', '11pm']);
  const hours = [
    { startTime: '2026-01-10T06:00:00-06:00', temperature: 5,
      relativeHumidity: { value: 70 }, windSpeed: '20 mph' },
    { startTime: '2026-01-10T13:00:00-06:00', temperature: 20,
      relativeHumidity: { value: 55 }, windSpeed: '5 mph' },
    { startTime: '2026-01-10T19:00:00-06:00', temperature: 10,
      relativeHumidity: { value: 60 }, windSpeed: '12 mph' }
  ];
  const rec = H(hours)['2026-01-10'];
  check('hourly summary retains full-day coverage', rec.lastH, 19);
  check('hourly summary retains the midday humidity source', [rec.rh, rec.rhH], [55, 13]);
  check('hourly summary retains both apparent-temperature ends', rec.flMin < rec.fl, true);
  check('coldest apparent temperature keeps its source hour', rec.flMinH, 6);
  check('warmest apparent temperature keeps its source hour', rec.flH, 13);
}


/* ============ alertLevel ============ */
// One ramp. Ranks by the word in the event name; CAP severity may escalate, never demote.
{
  const L = (event, severity) => SUBJECT.alertLevel({ event, severity }).k;

  check('tornado warning is an emergency', L('Tornado Warning', 'Severe'), 'emergency');
  check('CAP Extreme escalates an advisory', L('Wind Advisory', 'Extreme'), 'emergency');
  check('warning outranks its CAP severity', L('Extreme Heat Warning', 'Severe'), 'warning');

  // The disagreement that motivated the ramp: NWS ships this pairing, and the old code tinted the
  // card by one signal and tagged it by the other.
  check('Flood Advisory carrying severity Severe stays an advisory', L('Flood Advisory', 'Severe'), 'advisory');

  check('watch', L('Severe Thunderstorm Watch', 'Severe'), 'watch');

  /* The one case where CAP severity is NOT allowed to escalate. NWS ships Tornado Watch with
     severity "Extreme" — alone among watches — and the escalation rule read that as a take-cover
     product, handing a watch the emergency ramp: red, pulsing, unfoldable, indistinguishable from
     the Tornado Warning above it. A watch is a watch. */
  check('a tornado watch is a WATCH, not an emergency', L('Tornado Watch', 'Extreme'), 'watch');
  check('no watch escalates on CAP severity', L('Flash Flood Watch', 'Extreme'), 'watch');
  // ...and the escalation still works everywhere it was meant to, which is why it stayed.
  check('a warning still escalates on CAP Extreme', L('Flash Flood Warning', 'Extreme'), 'emergency');
  check('statement', L('Special Weather Statement', 'Minor'), 'statement');
  check('CAP Moderate never demotes a warning', L('Winter Storm Warning', 'Moderate'), 'warning');
  check('unknown event with no severity', L('Beach Hazards Message', ''), 'statement');
  check('missing properties do not throw', SUBJECT.alertLevel(null).k, 'statement');

  // Ordering is what the alert list sorts on, so assert the ranks relate, not just the names.
  const rank = e => SUBJECT.alertLevel({ event: e, severity: 'Severe' }).rank;
  check('emergency outranks warning outranks watch outranks advisory',
    rank('Tornado Warning') < rank('Heat Warning') &&
    rank('Heat Warning') < rank('Heat Watch') &&
    rank('Heat Watch') < rank('Heat Advisory'), true);
}

/* ============ isTakeCover ============ */
/* "Is the answer ACT NOW?" — the question three unrelated-looking behaviours turn out to share:
 * the sort (it leads its list), the family fold (it is never a line item inside another card), and
 * the local all-clear row (it drops the calm voice while one runs nearby). Each used to ask it
 * inline as lv.k === 'emergency'. Three copies is fine until the answer moves, and it just did —
 * Tornado Watch stopped being an emergency, which rewrote all three at once and happened to be
 * right at all three. These assert the membership itself, so the next such move is checked rather
 * than lucky. */
{
  const T = (event, severity) => SUBJECT.isTakeCover(SUBJECT.alertLevel({ event, severity }));

  check('a tornado warning is take-cover', T('Tornado Warning', 'Severe'), true);
  check('CAP Extreme on a warning is take-cover', T('Flash Flood Warning', 'Extreme'), true);

  // The move that motivated the naming. A watch is a watch, so it leads nothing, folds like
  // anything else in its family, and does not mute the all-clear line.
  check('a tornado watch is NOT take-cover', T('Tornado Watch', 'Extreme'), false);

  check('an ordinary warning is not', T('Winter Storm Warning', 'Severe'), false);
  check('an advisory is not', T('Heat Advisory', 'Minor'), false);
  check('a missing level does not throw', SUBJECT.isTakeCover(null), false);

  // The predicate and the ramp must not be able to drift apart: take-cover is exactly the set
  // alertLevel() calls `emergency`, no more and no less.
  const RAMP = ['Tornado Warning', 'Flash Flood Warning', 'Tornado Watch', 'Winter Storm Warning',
                'Heat Advisory', 'Special Weather Statement'];
  check('take-cover is exactly the emergency tier',
    RAMP.map(e => SUBJECT.isTakeCover(SUBJECT.alertLevel({ event: e, severity: 'Extreme' }))),
    RAMP.map(e => SUBJECT.alertLevel({ event: e, severity: 'Extreme' }).k === 'emergency'));
}

/* ============ strongestHit / alertScope / scopeAttr ============ */
/* WHICH LIST a card goes in — "for this place" or "elsewhere in the office's area". This is the
 * rule the alerts section exists to express, and until the extraction it was a line inside
 * loadAlerts()'s promise chain: verifiable only by pointing a browser at a live outbreak, which is
 * a test you cannot run in calm weather and cannot run at all in CI.
 *
 * The signature is half the fix. alertScope() takes coverage and nothing else, so the exception
 * that used to live on that line — an emergency stayed in the local section from anywhere — has
 * nowhere to be expressed: there is no severity to consult. Severity sets how loud a card is; it
 * never sets whether the card is about you. */
{
  const { strongestHit, alertScope, scopeAttr } = SUBJECT;

  // One card makes one coverage claim, so a group's segments reduce to their best evidence: a real
  // point-in-polygon beats a county listing beats a forecast zone beats a fire zone.
  check('polygon is the strongest claim', strongestHit(['zone', 'polygon', 'county']), 'polygon');
  check('county beats zone', strongestHit(['zone', 'county']), 'county');
  check('a miss among hits does not weaken the claim', strongestHit([false, 'zone', false]), 'zone');
  check('all misses is a miss', strongestHit([false, false]), false);
  check('no segments is a miss', strongestHit([]), false);
  check('a missing list does not throw', strongestHit(undefined), false);

  // The regression that started this: a tornado warning whose polygon has not reached you belongs
  // in the elsewhere list. It used to be hoisted into the local section, where it sat under a
  // heading meaning "for this place" wearing a badge that said it wasn't.
  check('no coverage is ELSEWHERE, whatever the alert is', alertScope(false, true), 'away');
  check('a polygon hit is local', alertScope('polygon', true), 'here');
  // A zone match is weaker evidence but it is still coverage — it decides the list, and only the
  // BADGE is held to the stronger standard.
  check('a zone hit is local too', alertScope('zone', true), 'here');

  /* Fail open. With /points unresolved, coverage is unknowable and the page owes one undivided
     list rather than a split it cannot support — "flat" is deliberately not "away", because an
     alert we cannot place is not an alert we have placed somewhere else. A cluttered list is a
     much smaller failure than a warning filed under a heading promising it isn't overhead. */
  check('zones unresolved: nothing is filed away', alertScope(false, false), 'flat');
  check('...not even something that matched', alertScope('polygon', false), 'flat');

  // The DOM half. Flat mode writes no attribute, because three readers normalise a missing
  // data-scope to "" and inventing a third value would give them something new to disagree about.
  check('flat mode writes no data-scope', scopeAttr('polygon', false), '');
  check('the split writes its side', [scopeAttr('polygon', true), scopeAttr(false, true)],
    ['here', 'away']);
}

/* ============ cardCmp ============ */
/* The order of the alert list, which is the one thing about this section a reader acts on. The rule
   is: an emergency leads, then everything covering THIS LOCATION, then everything else — level
   inside each of those, CAP severity last.
 *
 * Level used to be the primary key, and that put a tornado warning two counties away above a severe
 * thunderstorm warning genuinely overhead, because alertLevel() promotes every tornado warning to
 * `emergency`. These assert the rule directly rather than by eye.
 *
 * What "an emergency leads" means narrowed once loadAlerts started filing cards into the local and
 * elsewhere sections by COVERAGE alone: this comparator runs inside each section, so an emergency
 * leads its own list and can no longer climb into a section that promises it's about the reader.
 * The mixed-coverage cases below still describe one sorted list because that is what cardCmp sees —
 * loadAlerts sorts first and splits after, and the split preserves order. */
{
  // Build the shape cardCmp reads off a glist entry: level, coverage, CAP severity.
  const card = (event, hit, severity = 'Severe') => ({
    ev: event, lv: SUBJECT.alertLevel({ event, severity }), hit, sev: severity,
  });
  // Sort a list and read back the event names — cardCmp is a comparator, so exercise it as one.
  const order = (...cards) => cards.slice().sort(SUBJECT.cardCmp).map(c => c.ev);

  const localStorm  = card('Severe Thunderstorm Warning', 'polygon');
  const localHeat   = card('Heat Advisory', 'zone', 'Minor');
  const awayTornado = card('Tornado Warning', false, 'Extreme');
  const awayWinter  = card('Winter Storm Warning', false);
  const awayHeat    = card('Heat Advisory', false, 'Minor');

  // Emergency is still the first term, above coverage. Inside the elsewhere list that is the whole
  // job: a tornado warning two counties over leads the other things two counties over. It is also
  // what keeps the degraded flat mode — zones unresolved, one undivided list — from filing an
  // active tornado below a heat advisory.
  check('an emergency leads whatever it is sorted against', order(localStorm, awayTornado)[0], 'Tornado Warning');

  // The rule the rest of the list follows. Both of these used to come out the other way round.
  check('your warning outranks a distant warning',
    order(awayWinter, localStorm), ['Severe Thunderstorm Warning', 'Winter Storm Warning']);
  check('your ADVISORY outranks a distant WARNING',
    order(awayWinter, localHeat), ['Heat Advisory', 'Winter Storm Warning']);

  // Coverage having won, level orders within each half, and CAP severity breaks a tie under that.
  check('level still orders what covers you',
    order(localHeat, localStorm), ['Severe Thunderstorm Warning', 'Heat Advisory']);
  check('CAP severity is the last word', SUBJECT.cardCmp(
    card('Flood Warning', 'county', 'Severe'),
    card('Flood Warning', 'county', 'Moderate'),
  ) < 0, true);

  // Within the emergencies, yours is still yours.
  check('your emergency leads a distant one', SUBJECT.cardCmp(
    card('Tornado Warning', 'polygon', 'Extreme'), awayTornado,
  ) < 0, true);

  // The full list, top to bottom — the shape a reader in a busy hour actually sees.
  check('the whole order', order(awayHeat, awayWinter, localHeat, localStorm, awayTornado),
    ['Tornado Warning', 'Severe Thunderstorm Warning', 'Heat Advisory',
     'Winter Storm Warning', 'Heat Advisory']);

  // A comparator that is not a total order sorts differently depending on input order, which shows
  // up as a list that reshuffles itself between 60-second refreshes.
  check('the order does not depend on the order it arrived in',
    JSON.stringify(order(awayTornado, localStorm, awayWinter, localHeat, awayHeat)),
    JSON.stringify(order(awayHeat, localHeat, awayWinter, localStorm, awayTornado)));
}

/* ============ FAMILY_CFG ============ */
// Per-family presentation for the alert banners. The banner's second line used to live here too,
// as a fallback sentence per family; it went when the banner dropped to one line — the alert card
// directly beneath it now carries the NWS instruction itself, so the banner was saying the same
// thing twice within a screen. What survives is what the banners still route on: the icon and
// the fold list.
{
  for (const [fam, cfg] of Object.entries(SUBJECT.FAMILY_CFG)) {
    check(`${fam} names an icon`, typeof cfg.ico === 'string' && cfg.ico.length > 0, true);
    // The dead `sub` key must not creep back: the banner has nowhere to put it.
    check(`${fam} carries no banner subline`, 'sub' in cfg, false);
  }

  // The fold list. `merge` marks families whose products are graduated tiers of ONE hazard and
  // fold into a single banner. Convective and flood must never gain it: a Tornado Warning and a
  // Severe Thunderstorm Watch share a family without being the same hazard, and a Flash Flood
  // Warning is not a tier of a river Flood Warning. Adding `merge` to either would silently
  // start folding distinct hazards into one banner — this is the guard that makes it loud.
  check('convective never folds', 'merge' in SUBJECT.FAMILY_CFG.convective, false);
  check('flood never folds', 'merge' in SUBJECT.FAMILY_CFG.flood, false);
  for (const fam of ['heat', 'winter', 'wind', 'fire']) {
    const m = SUBJECT.FAMILY_CFG[fam].merge;
    check(`${fam} folds as one hazard`, typeof m === 'string' && m.length > 0, true);
  }
}

/* ============ coldVerdict ============ */
// Which cold thing the Bottom Line says about the hours ahead. One trough, one verdict.
{
  const V = SUBJECT.coldVerdict;   // (nowT, morning 6-9am low, lowest hour ahead)

  // THE BUG THIS WAS WRITTEN FOR. A hot afternoon easing off overnight is the ordinary summer
  // diurnal cycle — every hot day does it — and 80° needs no jacket. Gated on the FALL alone
  // (>=18°), this told people to dress in layers at 80°, next to a dangerous-heat pill.
  check('99 falling to 80 is not layers weather', V(99, null, 80), null);
  check('88 falling to 70 is not layers weather', V(88, null, 70), null);
  check('a fall that lands just above the line stays quiet', V(85, null, 59), null);

  // A real evening chill: same size of fall, but it lands somewhere a jacket helps.
  check('72 falling to 45 is layers weather', V(72, null, 45), 'falling');
  check('a fall landing exactly on the line speaks', V(80, null, 58), 'falling');

  // The fall must still be a fall, and it must start from somewhere warm — a 50° day drifting to
  // 40° is just a cold day, and the morning tier says that better.
  check('too small a fall is not a fall', V(70, null, 55), null);
  check('already cold is not a fall', V(50, null, 33), null);
  check('...and its morning is reported as plain cold', V(50, 33, 33), 'cold');

  // Priority: freezing outranks the swing (ice is a different problem, and "layers" is the wrong
  // advice for 28°), and the swing outranks the plain cold morning (it says strictly more).
  check('freezing wins over a big fall', V(60, 28, 28), 'freezing');
  check('a big fall wins over the cold-morning tier', V(72, 44, 44), 'falling');
  check('40° is too mild for the no-climate fallback', V(48, 40, 40), null);
  check('35° is the edge for the fallback', V(48, 35, 40), 'cold');
  check('an 18° rise qualifies as a warm-up', V(34, null, null, 52), 'warming');
  check('a 17° rise stays quiet', V(34, null, null, 51), null);
  check('a mild morning says nothing', V(60, 52, 52), null);

  // Missing inputs must not throw or invent a verdict.
  check('no data at all', V(null, null, null), null);
  check('no morning in the window, no fall', V(60, null, 59), null);
  check('freezing morning with no ahead-low', V(40, 30, null), 'freezing');
}

/* ============ outlookVerdict ============ */
// Which structured briefing candidate an outlook family earns. Inputs are category LEVELS for today and tomorrow
// (spcRisk/eroRisk/fireRisk .lvl), so -1 means "no risk" and SPC's 0 means "General Storms".
{
  const V = SUBJECT.outlookVerdict, C = SUBJECT.OUTLOOK_CFG;

  // The gap this closes: a Slight Risk for TOMORROW afternoon, invisible to the 24-hour hourly
  // window, must still make the card — that is the whole point of reading the outlook desks.
  check('slight risk tomorrow speaks', V(C.spc, -1, 2), {
    priority: 80, icon: 'storm', topic: 'storm', label: 'Severe outlook',
    headline: 'Severe storms possible tomorrow', detail: 'Slight Risk 2/5',
    action: 'Review your severe-weather plan and keep alerts enabled.', tone: 'warning', context: false, notable: true
  });

  // Non-hazards stay quiet: no outlook at all, and SPC's "General Storms" (thunder without
  // severe potential) — the wet-block candidate already covers plain storms.
  check('no risk either day is no candidate', V(C.spc, -1, -1), null);
  check('general storms is not a hazard', V(C.spc, 0, 0), null);

  // One candidate per family: the stronger day speaks, a tie reads as one span.
  check('the stronger day wins', V(C.spc, 3, 2), {
    priority: 90, icon: 'storm', topic: 'storm', label: 'Severe outlook',
    headline: 'Severe storms likely today', detail: 'Enhanced Risk 3/5',
    action: 'Review your severe-weather plan and keep alerts enabled.', tone: 'danger', context: false, notable: true
  });
  check('a tie merges the days', V(C.ero, 2, 2), {
    priority: 79, icon: 'flood', topic: 'flood', label: 'Flood outlook',
    headline: 'Flash flooding possible today and tomorrow', detail: 'Slight Risk 2/4',
    action: 'Avoid flood-prone roads if heavy rain develops.', tone: 'warning', context: false, notable: true
  });

  // Fire categories already name themselves — no "(Critical 2/3)" saying it twice.
  check('fire skips the category tag', V(C.fire, 0, 2), {
    priority: 82, icon: 'fire', topic: 'fire', label: 'Fire outlook',
    headline: 'Critical fire weather tomorrow', detail: '2/3',
    action: 'Avoid outdoor burning and anything that could spark.', tone: 'warning', context: false, notable: true
  });

  // Winter (WSSI Overall Impact): rank 0 is "Winter Weather Area" — snow on the map, nothing to
  // act on — and a Major day outranks the wet block's own wintry pill (93), which can only say
  // "snow tonight", not how bad.
  check('winter weather area alone stays quiet', V(C.wssi, 0, 0), null);
  check('a major winter storm tomorrow speaks', V(C.wssi, 0, 3), {
    priority: 96, icon: 'snow', topic: 'winter', label: 'Winter outlook',
    headline: 'Major winter storm impacts tomorrow', detail: '3/4',
    action: 'Build extra time into travel plans.', tone: 'danger', context: false, notable: true
  });
  check('major winter outranks the wintry-mix candidate', V(C.wssi, 3, 0).priority > 93, true);

  // The top of each scale exists and outranks the hourly rules it explains.
  check('an outbreak outranks the thunder candidate', V(C.spc, 5, 5).priority > 95, true);
  check('high flood risk lands', V(C.ero, -1, 4), {
    priority: 98, icon: 'flood', topic: 'flood', label: 'Flood outlook',
    headline: 'Widespread flash flooding expected tomorrow', detail: 'High Risk 4/4',
    action: 'Avoid flood-prone roads if heavy rain develops.', tone: 'danger', context: false, notable: true
  });

  // Missing inputs must not throw or invent a verdict.
  check('undefined levels are no candidate', V(C.spc, undefined, undefined), null);
}

/* ============ Bottom Line hourly decisions ============ */
// Controlled hourly facts test the actual source used by renderTheCall(), not hand-authored final
// candidates. Every threshold gets a just-below/at-boundary assertion; missing data must fail quiet.
{
  const C = SUBJECT.bottomLineHourlyCandidates;
  const NOW = new Date(2026, 7, 13, 12, 0, 0, 0);
  function hours(start, count, edit) {
    return Array.from({length: count}, (_, i) => {
      const d = new Date(start.getTime() + i * 3600000), hr = d.getHours();
      return Object.assign({t: 70, d, end:new Date(+d+3600000), hr, pop: 0, rh: 50, mph: 5, dew: 50, fl: 70,
        thund: false, wint: false, fog: false, day: hr >= 7 && hr <= 19}, edit ? edit(i, d) : {});
    });
  }
  function topic(list, name) { return list.find(x => x.topic === name) || null; }
  function weather(H, opts) { return C(H, Object.assign({now: NOW}, opts || {})); }

  const normalized = SUBJECT.bottomLineHours([
    {startTime: 'not-a-time', temperature: 80},
    {startTime: '2026-08-13T12:00:00-05:00', temperature: 80,
      relativeHumidity: {value: 'bad'}, probabilityOfPrecipitation: {value: 130},
      windSpeed: '10 to 20 mph', shortForecast: 'Thunderstorms, snow and fog', isDaytime: true},
    {startTime: '2026-08-13T13:00:00-05:00', temperature: 75,
      probabilityOfPrecipitation: {value: -4}, shortForecast: '', isDaytime: false}
  ]);
  check('hour normalization drops invalid timestamps', normalized.length, 2);
  check('hour normalization clamps malformed precipitation probabilities', normalized.map(h => h.pop), [100, 0]);
  check('hour normalization preserves missing humidity instead of inventing dew point',
    [normalized[0].rh, normalized[0].dew], [null, null]);
  check('hour normalization takes the strongest sustained-wind number', normalized[0].mph, 20);
  check('hour normalization identifies storm, winter and fog signals',
    [normalized[0].thund, normalized[0].wint, normalized[0].fog], [true, true, true]);
  check('hour normalization preserves the official daylight flag', normalized.map(h => h.day), [true, false]);
  check('missing and invalid rain chances remain unknown',
    [SUBJECT.precipChance(null), SUBJECT.precipChance({value: null}), SUBJECT.precipChance({value: 'bad'}), SUBJECT.precipChance({value: 0})],
    [null, null, null, 0]);
  check('hour normalization does not turn missing rain data into zero',
    SUBJECT.bottomLineHours([{startTime: '2026-08-13T14:00:00-05:00', temperature: 70}])[0].pop, null);

  let H = hours(NOW, 12, i => ({pop: i === 2 ? 39 : 0}));
  check('39 percent is communicated as possible rain', topic(weather(H), 'precip').headline, 'Rain possible');
  H = hours(NOW, 12, i => ({pop: i === 2 ? null : 0}));
  check('a missing hour prevents a dry-weather assurance', topic(weather(H), 'precip').headline, 'Rain chance incomplete');
  H = hours(NOW, 12, () => ({pop: null}));
  check('all missing rain chances do not invent a zero peak', topic(weather(H), 'precip').detail,
    'No hourly rain chances were reported.');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 40 : (i === 3 ? 29 : 0)}));
  check('40 percent starts a rain block, worded as a chance', topic(weather(H), 'precip').headline, 'Chance of rain');
  for(const [peak,text] of [[50,'Chance of rain'],[54,'Chance of rain'],[55,'Rain likely'],[60,'Rain likely']])
    check(peak+' percent uses the NWS likelihood word', topic(weather(hours(NOW, 12, i => ({pop: i === 2 ? peak : 0}))), 'precip').headline, text);
  check('storm wording follows the storm hours, not the wetter rain around them',
    topic(weather(hours(NOW, 12, i => ({pop: i === 2 ? 80 : i === 3 ? 40 : 0, thund: i === 3}))), 'precip').headline, 'Chance of thunderstorms');
  check('likely thunderstorms are still called likely',
    topic(weather(hours(NOW, 12, i => ({pop: i === 2 ? 60 : 0, thund: i === 2, condition: i === 2 ? 'T-storms Likely' : 'Clear'}))), 'precip').headline, 'Thunderstorms likely');
  check('below 30 percent ends a rain block', topic(weather(H), 'precip').detail, '~2pm–3pm');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 40 : (i === 3 ? null : (i === 4 ? 20 : 0))}));
  check('missing rain data cannot end a known wet block', topic(weather(H), 'precip').detail,
    '~2pm–4pm · some rain chances unavailable');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 50 : (i === 3 ? 35 : (i === 4 ? 20 : (i === 8 ? 35 : 0))), thund: i === 8}));
  check('thunder outside the first wet block cannot relabel rain', topic(weather(H), 'precip').headline, 'Chance of rain');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 50 : (i === 3 ? 20 : 0), thund: i === 2}));
  check('thunder inside the wet block becomes storm timing', topic(weather(H), 'precip').headline, 'Chance of thunderstorms');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 50 : (i === 3 ? 20 : 0), wint: i === 2}));
  check('winter weather inside the wet block becomes travel weather', topic(weather(H), 'precip').headline, 'Snow or wintry mix');
  H = hours(NOW, 12, i => ({pop: i === 2 ? 50 : (i === 3 ? 20 : 0), thund: i === 2, wint: i === 2}));
  check('mixed thunder and winter weather states both hazards', topic(weather(H), 'precip').headline,
    'Thunderstorms with wintry precipitation');
  check('mixed thunder and winter weather includes both actions', topic(weather(H), 'precip').action,
    'Be ready to move inside and watch for slick roads.');
  H = hours(NOW, 12, i => ({pop: i === 2 || i === 7 ? 50 : (i === 3 ? 20 : 0)}));
  check('a second wet round is disclosed instead of merged into the first',
    topic(weather(H), 'precip').detail.includes('another round ~7pm'), true);
  {
    // Hours 0 to 2 are the first round and hours 8 to 9 the later one. Each kind names itself.
    const rounds = (first, later) => hours(NOW, 12, i => i < 3 ? {pop: 60, ...first} : i === 8 || i === 9 ? {pop: 60, ...later} : {});
    const rain = {}, snow = {wint: true}, storm = {thund: true};
    const rainRow = H => topic(weather(H), 'precip').detail;
    check('a later snow round is never another round of rain', rainRow(rounds(rain, snow)), 'now–3pm');
    check('the later snow round keeps its own row', topic(weather(rounds(rain, snow)), 'winter').detail, 'From ~8pm.');
    check('a later thunder round is never another round of rain', rainRow(rounds(rain, storm)), 'now–3pm');
    check('the later thunder round keeps its own row', topic(weather(rounds(rain, storm)), 'storm').detail, 'From ~8pm.');
    check('snow then snow is another round', rainRow(rounds(snow, snow)), 'now–3pm · another round ~8pm');
    check('rain after a snow round is named, not called another round', rainRow(rounds(snow, rain)), 'now–3pm · rain ~8pm');
    check('rain after a storm round is named, not called another round', rainRow(rounds(storm, rain)), 'now–3pm · rain ~8pm');
    // A snow round between two rain rounds does not hide the second rain round.
    const three = hours(NOW, 14, i => i < 2 ? {pop: 60} : i === 5 ? {pop: 60, wint: true} : i === 9 ? {pop: 60} : {});
    check('a real second rain round is still found after a snow round', rainRow(three), 'now–2pm · another round ~9pm');
    // Snow that turns to rain in the same round belongs to the wintry row.
    const mixed = hours(NOW, 12, i => i < 2 ? {pop: 60} : i === 6 ? {pop: 35, wint: true} : i === 7 ? {pop: 60} : {});
    check('a round that opens as snow is not another round of rain', rainRow(mixed), 'now–2pm');
  }
  H = hours(NOW, 12, i => ({pop: i === 3 ? 24 : 0}));
  check('24 percent is communicated as possible rain', topic(weather(H), 'precip').headline, 'Rain possible');
  H = hours(NOW, 12, i => ({pop: i === 3 ? 25 : 0}));
  {
    // Below 40% there is no wet block, but the row still names what the forecast says will fall.
    const fall = pick => {const row = topic(weather(hours(NOW, 12, pick)), 'precip'); return [row.label, row.headline, row.icon];};
    const at = (pop, condition) => ({pop, condition, wint: /snow|sleet|wintry|freezing|blizzard/i.test(condition)});
    // December 23, 2026: rain showers at 15% to 17%, then snow showers up to 34%.
    check('a 34 percent chance of snow is not called rain',
      fall(i => i < 2 ? at(16, 'Slight Chance Rain Showers') : at(34, 'Chance Snow Showers')), ['Snow', 'Snow possible', 'snow']);
    check('rain and snow hours are both named',
      fall(i => i < 2 ? at(25, 'Chance Rain Showers') : at(34, 'Chance Snow Showers')), ['Precipitation', 'Rain or snow possible', 'snow']);
    check('one hour can carry both', fall(() => at(30, 'Chance Rain And Snow')), ['Precipitation', 'Rain or snow possible', 'snow']);
    check('freezing rain is not called rain', fall(() => at(30, 'Chance Freezing Rain')), ['Precipitation', 'Wintry mix possible', 'snow']);
    check('rain showers stay rain', fall(() => at(30, 'Chance Rain Showers')), ['Rain', 'Rain possible', 'rain']);
    check('snow with a missing hour does not mention rain',
      fall(i => i === 2 ? {pop: null, condition: 'Snow Showers', wint: true} : at(30, 'Chance Snow Showers')),
      ['Snow', 'Precipitation chance incomplete', 'snow']);
  }
  check('25 percent gets an honest peak-chance qualifier', topic(weather(H), 'precip').detail.includes('Peak chance 25%'), true);

  for (const [feels, expected] of [[98, null], [99, 'High heat near 2pm'], [104, 'High heat near 2pm'], [105, 'Dangerous heat near 2pm']]) {
    H = hours(NOW, 12, i => ({fl: i === 2 ? feels : 70}));
    check(`heat threshold at feels-like ${feels}`, topic(weather(H), 'heat')?.headline || null, expected);
  }

  const EVE = new Date(2026, 7, 13, 18);
  H = hours(EVE, 18, i => ({t:i===12?33:46,fl:i===12?33:46}));
  check('33 degrees does not trigger a freeze headline', /freez/i.test(topic(weather(H,{now:EVE}),'cold')?.headline||''), false);
  H = hours(EVE, 18, i => ({t:i===12?32:46,fl:i===12?32:46}));
  check('32 degrees is the freezing point', topic(weather(H,{now:EVE}),'cold').headline, 'At freezing by 6am tomorrow');
  H = hours(EVE, 8, i => ({t:i===3?32:43,fl:i===3?32:43}));
  check('a brief evening freeze at 32 uses accurate wording',topic(weather(H,{now:EVE}),'cold').headline,'At freezing by 9pm');
  H = hours(EVE, 18, i => ({t: i === 0 ? 72 : (i === 12 ? 28 : 60), fl: i === 0 ? 72 : (i === 12 ? 28 : 60)}));
  check('a freezing morning becomes the cold lead candidate', topic(weather(H, {now: EVE}), 'cold').headline, 'Below freezing by 6am tomorrow');
  check('an ordinary freeze is amber, not red', topic(weather(H, {now: EVE}), 'cold').tone, 'warning');
  check('the freeze detail does not repeat the time', topic(weather(H, {now: EVE}), 'cold').detail, 'Low 28°.');
  {
    // Rain this evening, then a fall below freezing overnight: wet roads freeze in any month.
    const temps = [36,36,35,35,34,33,32,31,30,29,28,27,27,27,28,30,32,34];
    const rainThenFreeze = start => hours(start, 18, i => ({t: temps[i], fl: temps[i] - 5,
      pop: i < 5 ? 80 : 5, condition: i < 5 ? 'Rain' : 'Mostly Cloudy'}));
    const DEC = new Date(2026, 11, 17, 17), NOV = new Date(2026, 10, 10, 17), MAR = new Date(2026, 2, 10, 17);
    for (const [label, start] of [['December', DEC], ['November', NOV], ['March', MAR]]) {
      const ice = topic(weather(rainThenFreeze(start), {now: start}), 'ice');
      check(`${label}: rain followed by a freeze warns about icy roads`,
        ice && [ice.headline, ice.detail, ice.action, ice.tone, ice.notable],
        ['Wet roads may freeze by 11pm', 'Rain, then 32°.', 'Watch for slick bridges, ramps and sidewalks.', 'warning', true]);
    }
    const dry = hours(DEC, 18, i => ({t: temps[i], fl: temps[i] - 5, pop: 5, condition: 'Mostly Cloudy'}));
    check('a dry December freeze stays quiet', topic(weather(dry, {now: DEC}), 'ice'), null);
    const late = hours(DEC, 18, i => ({t: i < 14 ? 36 : 30, fl: 30, pop: i < 1 ? 80 : 5, condition: i < 1 ? 'Rain' : 'Cloudy'}));
    check('a freeze more than 12 hours after the rain is not tied to it', topic(weather(late, {now: DEC}), 'ice'), null);
    const snowy = hours(DEC, 18, i => ({t: temps[i], fl: temps[i] - 5, pop: i < 5 ? 80 : 5, wint: i >= 3 && i < 5,
      condition: i < 3 ? 'Rain' : (i < 5 ? 'Rain And Snow' : 'Mostly Cloudy')}));
    check('wintry precipitation keeps its own slick-roads cue instead',
      [topic(weather(snowy, {now: DEC}), 'ice'), /slick roads/.test(topic(weather(snowy, {now: DEC}), 'precip').action)], [null, true]);
    const laterSnow = hours(DEC, 18, i => ({t: i < 2 ? 36 : 30, fl: 25, pop: i < 2 || i >= 6 ? 80 : 5,
      wint: i >= 6, condition: i < 2 ? 'Rain' : (i >= 6 ? 'Snow' : 'Cloudy')}));
    const laterOut = weather(laterSnow, {now: DEC});
    check('a later snow round keeps the travel cue instead of a duplicate icy-roads cue',
      [topic(laterOut, 'ice'), topic(laterOut, 'winter')?.headline], [null, 'Wintry precipitation later']);
    const winter = topic(weather(rainThenFreeze(DEC), {now: DEC}), 'ice');
    check('a Winter Weather Advisory can adopt the icy-roads cue',
      SUBJECT.bottomLineAlertMatch({event: 'Winter Weather Advisory', family: 'winter', level: 'advisory'}, winter), true);
  }
  H = hours(EVE, 18, i => ({t: i === 0 ? 60 : (i === 12 ? 22 : 40), fl: i === 0 ? 60 : (i === 12 ? 22 : 40)}));
  check('a hard freeze is named and red', [topic(weather(H, {now: EVE}), 'cold').headline, topic(weather(H, {now: EVE}), 'cold').tone],
    ['Hard freeze by 6am tomorrow', 'danger']);
  H = hours(EVE, 18, i => ({t: i === 0 ? 60 : (i === 12 ? 24 : 40), fl: i === 0 ? 60 : (i === 12 ? 24 : 40)}));
  check('24 degrees is the hard-freeze edge', topic(weather(H, {now: EVE}), 'cold').tone, 'danger');
  H = hours(EVE, 18, i => ({t: i === 0 ? 60 : (i === 12 ? 25 : 40), fl: i === 0 ? 60 : (i === 12 ? 25 : 40)}));
  check('25 degrees stays amber', topic(weather(H, {now: EVE}), 'cold').tone, 'warning');
  // Season memory: a freeze is news once, the first hard freeze once more, then it goes quiet.
  const FS = SUBJECT.freezeSeason, FN = SUBJECT.freezeIsNews;
  const histFrom = (start, lows) => ({start, mint: lows});
  const julyToNov23 = 146; // Jul 1 .. Nov 23 inclusive
  check('season low runs from July 1 through yesterday',
    FS(histFrom('2026-07-01', [...Array(julyToNov23 - 1).fill(50), 30, 10]), '2026-11-24'),
    {low: 30, from: '2026-07-01', spring: false});
  check('patchy history fails open', FS(histFrom('2026-07-01', Array(julyToNov23).fill(null)), '2026-11-24'), null);
  check('January belongs to the season that began last July',
    FS(histFrom('2025-07-01', Array(200).fill(40)), '2026-01-10').from, '2025-07-01');
  check('first freeze is news', FN(30, {low: 35}), true);
  check('a later ordinary freeze is not', FN(28, {low: 30}), false);
  check('first hard freeze is news after ordinary freezes', FN(22, {low: 27}), true);
  check('a repeat hard freeze is not', FN(22, {low: 20}), false);
  check('15 degrees is always news', FN(15, {low: 5}), true);
  check('spring freezes stay news', FN(30, {low: 10, spring: true}), true);
  check('unknown season history keeps the freeze', FN(28, null), true);
  for(const month of [11,0,1]){
    const now=new Date(2026,month,13,1);
    for(const low of [32,28,24,16]){
      const forecast=hours(now,18,i=>({t:i===6?low:39,fl:i===6?low:39}));
      for(const season of [null,{low:40},{low:17}]){
        const candidates=weather(forecast,{now,freezeSeason:season});
        check('routine winter lows stay in the forecast '+[month,low,season?.low],topic(candidates,'cold'),null);
      }
    }
    const icy=hours(now,18,i=>({t:i===6?32:i===10?15:39,fl:i===10?5:39}));
    const deep=topic(weather(icy,{now}),'cold');
    check('a later winter low of 15 gets its own time '+month,[deep.headline,deep.action],
      ['15° near 11am','Protect exposed pipes and bring pets inside.']);
    const chill=hours(now,18,()=>({t:16,fl:-20}));
    check('dangerous wind chill is independent of air temperature '+month,topic(weather(chill,{now}),'cold').headline,'Dangerous cold now');
    const drop=hours(now,18,i=>({t:i<3?56:32,fl:i<3?56:32}));
    check('a sudden winter drop still qualifies '+month,topic(weather(drop,{now}),'cold').headline,'Sharp temperature drop');
    const frost=hours(now,18,()=>({t:34,fl:34,clear:true,dew:30,mph:2}));
    check('routine winter frost does not earn a callout '+month,topic(weather(frost,{now}),'frost'),null);
  }
  check('the LSX calendar determines when winter starts',FN(28,null,'2026-12-01T05:00:00Z'),true);
  check('winter starts at midnight Central',FN(28,null,'2026-12-01T06:00:00Z'),false);
  check('March freezes stay notable in Central time',FN(28,{low:12},'2026-03-01T06:00:00Z'),true);
  // A gradual descent isolates the seasonal rule from a rapid drop of 18° in four hours.
  H = hours(EVE,18,i=>({t:46-2*Math.min(i,12),fl:46-2*Math.min(i,12)}));
  check('a repeat hard freeze drops the cold card',
    topic(weather(H, {now: EVE, freezeSeason: {low: 18}}), 'cold'), null);
  check('the season\'s first hard freeze keeps it',
    topic(weather(H, {now: EVE, freezeSeason: {low: 28}}), 'cold').headline, 'Hard freeze by 6am tomorrow');
  const NOON = new Date(2026, 10, 24, 12);
  H = hours(NOON, 12, i => ({t: i === 6 ? 30 : (i === 9 ? 22 : 40), fl: 40}));
  check('a routine freeze does not hide the first hard freeze later the same evening',
    topic(weather(H, {now: NOON, freezeSeason: {low: 27}}), 'cold').headline, 'Hard freeze by 9pm');
  const freezeNight = [{night:{name:'Tuesday Night',startTime:'2026-11-24T18:00:00-06:00',endTime:'2026-11-25T06:00:00-06:00',
    temperature:26,probabilityOfPrecipitation:{value:0},shortForecast:'Clear',windSpeed:'5 mph'}}];
  check('a routine freeze later in the week stays out of Later',
    SUBJECT.bottomLineWeekCandidates(freezeNight, new Date('2026-11-24T12:00:00-06:00'), null, {low: 20}).some(c => c.topic === 'cold'), false);
  check('the first freeze later in the week is still flagged',
    SUBJECT.bottomLineWeekCandidates(freezeNight, new Date('2026-11-24T12:00:00-06:00'), null, {low: 34}).some(c => c.topic === 'cold'), true);
  H = hours(NOW, 12, i => ({t: i === 0 ? 72 : (i === 6 ? 45 : 65), fl: i === 0 ? 72 : (i === 6 ? 45 : 65)}));
  check('a real temperature crash becomes one trend candidate', topic(weather(H), 'cold').headline, 'Sharp temperature drop');
  const eligible = SUBJECT.bottomLineTakeawayEligible;
  const coolOvernight = hours(EVE, 14, i => ({t:Math.max(44,63-i*2)}));
  const gradual = topic(weather(coolOvernight, {now:EVE}), 'cold');
  check('a gradual fall remains a Your day candidate, not a Now takeaway',
    [gradual.headline,eligible(gradual)], ['Temperatures falling',false]);
  check('an abrupt cooling step earns the Now slot', eligible(topic(weather(H),'cold')), true);
  for(const [pops,expected] of [[[50],false],[[70,70],false],[[50,50,50],false],[[70,null,70],false]]){
    const wet=hours(NOW,12,i=>({pop:i<pops.length?pops[i]:0}));
    check('Now rain window '+JSON.stringify(pops), eligible(topic(weather(wet),'precip')),expected);
  }
  const fair=weather(hours(NOW,12));
  check('no routine fair-weather candidate earns the takeaway',fair.some(eligible),false);
  const prolongedRain=SUBJECT.notableHourlyEvents(hours(NOW,12,i=>({pop:i<6?80:0,condition:'Rain'})),NOW);
  const routineBeforeRain={topic:'warming',priority:70,headline:'Routine warming',tone:'neutral'};
  check('Now can promote a lower-ranked notable candidate without changing the briefing model',
    [SUBJECT.buildBottomLine([routineBeforeRain,...prolongedRain]).lead.topic,
     SUBJECT.buildBottomLine([routineBeforeRain,...prolongedRain],null,true).lead.topic],
    ['warming','precip']);
  check('tone and broad alert association alone never create a callout',
    eligible({tone:'danger',alertAware:true}),false);
  for(const [text,pop,count,pattern] of [
    ['Light Rain',100,8,null],['Rain',80,5,null],['Rain',80,6,/hours of rain/],
    ['Heavy Rain',50,1,/Heavy rain/],['Patchy Fog',0,1,null],['Dense Fog',0,1,/Dense fog/],
    ['Freezing Fog',0,1,/Freezing fog/],['Blowing Dust',0,1,/Blowing dust/],
    ['Slight Chance Thunderstorms',20,1,null],['Thunderstorms',60,1,/Thunderstorms/],
    ['Light Snow',90,4,null],['Snow',80,2,null],['Snow',80,3,/hours of snow/],
    ['Heavy Snow',50,1,/Heavy snow/],['Snow Squalls',40,1,/visibility/],
    ['Freezing Drizzle',40,1,/Icy roads/],['Freezing Rain',30,1,/Icy roads/],['Sleet',60,1,/Icy roads/]
  ]){
    const series=hours(NOW,12,i=>i<count?{condition:text,pop,thund:text.includes('Thunder'),wint:/Snow|Sleet|Freezing/.test(text)}:{});
    const events=SUBJECT.notableHourlyEvents(series,NOW);
    check('impact gate '+text+' '+count,pattern?events.some(e=>eligible(e)&&pattern.test(e.headline)):events.length===0,true);
  }
  const rounds=hours(NOW,12,i=>({condition:i===8?'Freezing Rain':'Rain',pop:i===8?40:i<2?70:0}));
  check('a later ice threat gets its own hour',SUBJECT.notableHourlyEvents(rounds,NOW)[0].headline,'Icy roads possible near 8pm');
  const broken=hours(NOW,7,()=>({condition:'Rain',pop:90}));broken.splice(3,1);
  check('missing hours break long rain runs',SUBJECT.notableHourlyEvents(broken,NOW).length,0);
  for(const [topicName,below,at] of [
    ['heat',{fl:104},{fl:105}],['wind',{mph:34},{mph:35}]
  ]){
    check('notable '+topicName+' boundary',[below,at].map(edit=>eligible(topic(weather(hours(NOW,12,()=>edit)),topicName))),[false,true]);
  }
  check('only unhealthy or worse AQI is promoted',[100,101,150,151].map(aqi=>eligible(topic(weather(hours(NOW,12),{aqi}),'air'))),[false,false,false,true]);
  check('only extreme UV is promoted',[10,11].map(v=>eligible(topic(weather(hours(NOW,12),{uvPeak:{v,t:+NOW+3600000}}),'uv'))),[false,true]);
  check('strong gust threshold',[44,45].map(value=>SUBJECT.notableHourlyEvents(hours(NOW,6),NOW,
    [{start:+NOW,end:+NOW+3600000,value}]).some(eligible)),[false,true]);
  for(const cfg of Object.values(SUBJECT.OUTLOOK_CFG)){
    check('outlook threshold '+cfg.topic,[1,2].map(level=>eligible(SUBJECT.outlookVerdict(cfg,level,0))),[false,true]);
  }
  const MIDNIGHT = new Date(2026, 7, 14, 0);
  const B = SUBJECT.buildBottomLine;
  const coolDay = hours(MIDNIGHT, 14, i => ({t:i===6?40:48,fl:i===6?40:48}));
  const climateCold = B(weather(coolDay, {now:MIDNIGHT,climateFor:()=>({lo:55})})).lead;
  check('40° leads when it is 15° below the date normal', [climateCold.headline,climateCold.detail,climateCold.action],
    ['Cold morning','40° near 6am · 15° colder than normal.','']);
  check('40° stays quiet with a normal of 36°',
    topic(weather(coolDay,{now:MIDNIGHT,climateFor:()=>({lo:36})}),'cold'),null);
  check('a low in the bottom 15% can qualify without a normal',
    topic(weather(coolDay,{now:MIDNIGHT,climateFor:()=>({lows:[32,38,...Array(28).fill(44)]})}),'cold').headline,'Cold morning');
  const fallback = hours(MIDNIGHT, 16, i => ({t:i===6?35:i<11?48:62,fl:i===6?35:i<11?48:62}));
  const fallbackCandidates = weather(fallback,{now:MIDNIGHT});
  check('fallback cold is 48 and stays below core outdoor comfort',
    [topic(fallbackCandidates,'cold').priority,B(fallbackCandidates).lead.topic],[48,'outdoors']);
  check('ready climate data suppresses seasonally normal 35° mornings',
    topic(weather(fallback,{now:MIDNIGHT,climateFor:()=>({lo:36})}),'cold'),null);

  const early = new Date(2026, 10, 18, 8);
  const coldHour = hours(early, 24, i=>({t:i===0?25:i===23?34:44,fl:i===0?25:44}));
  const remaining = weather(coldHour,{now:new Date(+early+40*60000)});
  check('a past half-hour cannot produce a forecast freeze or set the morning minimum',
    [topic(remaining,'cold').headline,topic(remaining,'cold').detail],['Cold morning','34° near 7am tomorrow.']);
  const obsWins = hours(early, 12, i=>({t:i===0?25:42,fl:i===0?21:42}));
  check('a fresh current reading replaces the overlapping freeze forecast',
    topic(weather(obsWins,{now:new Date(+early+20*60000),obs:{t:40,fl:37}}),'cold'),null);
  check('candidate decisions leave the original hourly records available', [obsWins[0].t,obsWins[0].fl],[25,21]);

  const temps=[42,46,48,50,55,63,66,64,61,54,49,47,46,45,43,42,41,40,39,39,38,38,39,40];
  const novHours = hours(early, 24, i => ({
    t:temps[i],fl:i===0?38:temps[i],dew:30,mph:0,clear:true,pop:5
  }));
  const novNow = new Date(+early+40*60000);
  const novOpts = {now:novNow,obs:{t:34,fl:34,dew:30,mph:0,clear:true},climateFor:()=>({lo:35,hi:55})};
  const novCandidates = weather(novHours,novOpts);
  const week = SUBJECT.bottomLineWeekCandidates([{night:{name:'Saturday Night',
    startTime:'2026-11-21T18:00:00-06:00',endTime:'2026-11-22T06:00:00-06:00',temperature:44,
    probabilityOfPrecipitation:{value:46},shortForecast:'Chance Rain',windSpeed:'5 mph'}}],novHours.at(-1).end);
  const nov = B([...novCandidates,...week]);
  check('Nov 18 leads with the warm-up from the observed value', [nov.lead.headline,nov.lead.detail],
    ['Chilly start, mild afternoon','34° now → 66° by 2pm · 11° warmer than normal.']);
  check('Nov 18 rain and Saturday night coexist under distinct horizons',
    nov.supports.filter(c=>c.topic==='precip').map(c=>[c.label,c.headline,c.detail]),[
      ['Rain','Dry today','Chance under 10% through 8am tomorrow.'],
      ['Later','Rain possible Saturday night','NWS precipitation chance 46%.']
    ]);
  check('the Later item comes last',nov.supports.at(-1).label,'Later');
  const wear = SUBJECT.glanceWear(novHours,{...novOpts,sunset:new Date(2026,10,18,16,47)});
  check('Nov 18 Wear keeps the observed low and gives one seasonal outfit change',
    [wear.lo,wear.hi,wear.headline],
    [34,66,'Warm jacket until ~12pm, then light jacket or sweater']);
  for(const [observed,future,headline,tone] of [
    [32,35,'At freezing now','warning'],
    [31,20,'Hard freeze by 7am tomorrow','danger'],
    [31,28,'Below freezing by 7am tomorrow','warning'],
    [30,31,'Below freezing now','warning']
  ]){
    const freezeHours=hours(early,24,i=>({t:i===23?future:35,fl:i===23?future:35}));
    const model=B(weather(freezeHours,{now:novNow,obs:{t:observed,fl:observed}}));
    check('freeze guidance preserves the colder reading '+future,
      [model.lead.headline,model.lead.tone,model.lead.detail.includes(observed+'°')],
      [headline,tone,true]);
    check('one cold cue after dedup '+future,[model.lead,...model.supports].filter(c=>c.topic==='cold').length,1);
    if(future===20) check('hard-freeze lead keeps protective advice',model.lead.action.includes('Protect plants, pipes and pets'),true);
  }
  const wetNov = novHours.map((h,i)=>i===5?{...h,pop:80}:h);
  check('rain timing suppresses the warm-up',topic(weather(wetNov,novOpts),'warming'),null);
  check('any outlook or local alert can suppress the warm-up',topic(weather(novHours,{...novOpts,hasHazard:true}),'warming'),null);
  check('a 60-priority hazard outranks a warm-up', B([...novCandidates,{priority:60,topic:'wind',headline:'Windy'}]).lead.topic,'wind');

  for (const [hour, expected] of [[3, true], [4, true], [9, true], [10, true]]) {
    H = hours(new Date(2026, 7, 14, 0), 12, i => ({fog: i === hour}));
    check(`fog at ${hour}:00 keeps visibility advice at any hour`, !!topic(C(H, {now: new Date(2026, 7, 14, 0)}), 'fog'), expected);
  }
  for (const [mph, expected] of [[24, null], [25, 'Windy near 2pm'], [34, 'Windy near 2pm'], [35, 'Very windy near 2pm']]) {
    H = hours(NOW, 12, i => ({mph: i === 2 ? mph : 5}));
    check(`wind threshold at ${mph} mph`, topic(weather(H), 'wind')?.headline || null, expected);
  }

  H = hours(NOW, 12);
  check('expired UV peak cannot speak', !!topic(weather(H, {uvPeak: {v: 12, t: NOW.getTime() - 1}}), 'uv'), false);
  check('UV 7 stays below the action threshold', !!topic(weather(H, {uvPeak: {v: 7, t: NOW.getTime() + 3600000}}), 'uv'), false);
  check('UV 8 becomes very high guidance', topic(weather(H, {uvPeak: {v: 8, t: NOW.getTime() + 3600000}}), 'uv').headline,
    'Very high UV near 1pm');
  check('UV 11 becomes extreme guidance', topic(weather(H, {uvPeak: {v: 11, t: NOW.getTime() + 3600000}}), 'uv').headline,
    'Extreme UV near 1pm');
  check('AQI 100 stays quiet', !!topic(weather(H, {aqi: 100}), 'air'), false);
  check('AQI 101 triggers sensitive-group guidance', topic(weather(H, {aqi: 101}), 'air').action,
    'Sensitive groups should reduce prolonged exertion.');

  const NIGHT = new Date(2026, 7, 13, 21);
  H = hours(NIGHT, 6, () => ({t: 65, fl: 65, dew: 50, pop: 0, mph: 5, day: false}));
  check('four continuous mild dry night hours support window-opening guidance',
    topic(C(H, {now: NIGHT}), 'overnight').headline, 'Comfortable overnight');
  H = hours(NIGHT, 6, i => ({t: 65, fl: 65, dew: 50, pop: i === 2 ? null : 0, mph: 5, day: false}));
  check('missing overnight rain data cannot certify a dry window', !!topic(C(H, {now: NIGHT}), 'overnight'), false);
  H = hours(NIGHT, 6, () => ({t: 65, fl: 65, dew: null, pop: 0, mph: 5, day: false}));
  check('missing dew point cannot be described as dry air', !!topic(C(H, {now: NIGHT}), 'overnight'), false);
  H = hours(NIGHT, 6, () => ({t: 72, fl: 72, dew: 68, pop: 0, mph: 5, day: false}));
  check('muggy overnight conditions warn that windows may not help', topic(C(H, {now: NIGHT}), 'overnight').headline,
    'Warm and humid overnight');
  H = hours(NIGHT, 6, () => ({t: 65, fl: 65, dew: 50, pop: 0, mph: 5, day: false}));
  H[2].d = new Date(H[2].d.getTime() + 3600000);
  check('a gap in hourly coverage cannot certify the overnight window', !!topic(C(H, {now: NIGHT}), 'overnight'), false);

  const MORNING = new Date(2026, 7, 13, 8);
  H = hours(MORNING, 8, i => i<3 ? {t:40,fl:40} : {});
  check('a chilly morning does not rule out good core outdoor hours', topic(C(H, {now: MORNING}), 'outdoors').headline,
    'Excellent outdoor conditions');
  H = hours(MORNING, 8, i => i === 4 ? {pop: 20} : {});
  check('20 percent rain prevents a core-hours excellent claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  H = hours(MORNING, 8, i => i === 4 ? {pop: null} : {});
  check('missing rain data prevents a core-hours excellent claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  H = hours(MORNING, 8, i => i === 4 ? {fl: 95} : {});
  check('feels-like 95 prevents a core-hours excellent claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  H = hours(MORNING, 8, i => i === 4 ? {mph: 16} : {});
  check('16 mph wind prevents a core-hours excellent claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  H = hours(MORNING, 8, i => i === 4 ? {dew: 67} : {});
  check('oppressive humidity prevents a core-hours excellent claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  H = hours(MORNING, 8, i => i === 4 ? {t: null, fl: null} : {});
  check('missing temperature cannot become an excellent-day claim', !!topic(C(H, {now: MORNING}), 'outdoors'), false);
  check('the excellent-day claim stops after 5 PM',
    !!topic(C(hours(new Date(2026, 7, 13, 17), 4, () => ({day: true})), {now: new Date(2026, 7, 13, 17)}), 'outdoors'), false);

  H = hours(EVE, 24, i => ({fl: i < 2 ? 99 : 70}));
  const afterFiveWindow = topic(C(H, {now: EVE}), 'outdoors');
  check('after 5 PM can still find tomorrow daylight', afterFiveWindow.windowLabel, '7am–9am tomorrow');
  H = hours(new Date(2026, 7, 13, 7), 14, i => ({fl: i === 0 ? 99 : 70, day: false}));
  check('clock time alone cannot masquerade as official daylight', !!topic(C(H, {now: new Date(2026, 7, 13, 7)}), 'outdoors'), false);
  H = hours(new Date(2026, 7, 13, 7), 5, i => ({fl: i === 0 || i === 3 || i === 4 ? 120 : 70, day: true}));
  H[2].d = new Date(H[2].d.getTime() + 3600000);
  check('non-contiguous forecast hours cannot form a two-hour outdoor window',
    !!topic(C(H, {now: new Date(2026, 7, 13, 7)}), 'outdoors'), false);
  H = hours(MORNING, 8);
  check('quiet weather does not invent a narrow best-window cutoff',
    topic(C(H, {now: MORNING}), 'outdoors').headline, 'Excellent outdoor conditions');
  check('empty hourly data produces no weather claims', C([], {now: NOW}), []);
}

/* ============ Bottom Line seven-day decisions ============ */
{
  const W = SUBJECT.bottomLineWeekCandidates;
  const start = new Date('2026-08-13T06:00:00-05:00');
  const cutoff = new Date('2026-08-14T06:00:00-05:00');
  function nwsIso(d) {
    return new Date(d.getTime()-5*3600000).toISOString().slice(0,19)+'-05:00';
  }
  function period(offset, name, day, temp, pop, forecast, wind) {
    const a = new Date(start.getTime() + offset * 12 * 3600000);
    return {name, isDaytime: day, startTime: nwsIso(a),
      endTime: nwsIso(new Date(a.getTime() + 12 * 3600000)), temperature: temp,
      probabilityOfPrecipitation: pop == null ? null : {value: pop},
      shortForecast: forecast || '', windSpeed: wind || '5 mph'};
  }
  const days = [
    {name: 'Thursday', day: period(0, 'Thursday', true, 82, 80, 'Thunderstorms'),
      night: period(1, 'Thursday Night', false, 65, 10, 'Clear')},
    {name: 'Friday', day: period(2, 'Friday', true, 98, 10, 'Sunny'),
      night: period(3, 'Friday Night', false, 58, 10, 'Clear')},
    {name: 'Saturday', day: period(4, 'Saturday', true, 73, 60, 'Rain Showers'),
      night: period(5, 'Saturday Night', false, 28, 45, 'Snow', '28 mph')}
  ];
  const eveningPeriods = [period(1, 'Tonight', false, 55, 10, 'Clear')];
  for(let i=0;i<7;i++){
    eveningPeriods.push(period(2+i*2, 'Day '+i, true, 75, 10, 'Sunny'));
    if(i<6) eveningPeriods.push(period(3+i*2, 'Night '+i, false, 55, 10, 'Clear'));
  }
  const paired = SUBJECT.pairForecastPeriods(eveningPeriods);
  check('evening forecast retains the final day-only period for the briefing',
    [paired.length, paired[7].day.name, paired[7].night], [8, 'Day 6', null]);
  const week = W(days, cutoff);
  check('week candidates start after the hourly edge', week.some(x => /Thursday/.test(x.headline)), false);
  check('wintry weather outranks a larger later rain chance',
    week.find(x => x.topic === 'winter').headline, 'Wintry weather possible Saturday night');
  check('weekly temperature and wind hazards use named periods',
    week.map(x => x.topic), ['winter', 'heat', 'cold', 'wind']);
  check('week candidates cannot be treated as current local-alert evidence',
    SUBJECT.bottomLineAlertMatch({event: 'Winter Storm Warning', family: 'winter'}, week[0]), false);
  const splitHazards = W([{name:'Friday',day:period(2,'Friday',true,75,60,'Thunderstorms')},
    {name:'Saturday',night:period(5,'Saturday Night',false,30,50,'Snow')}], cutoff);
  check('distinct later storm and winter events both survive',
    splitHazards.map(x => x.topic), ['winter', 'storm', 'cold']);
  const withLater = SUBJECT.buildBottomLine([{topic:'precip',priority:40,headline:'Dry today'},...week]);
  check('hourly rain leads over the week and only the top Later item gets a row',
    [withLater.lead.topic,withLater.supports.map(c=>c.topic)],['precip',['winter']]);
  check('near-term dangerous heat still leads over later hazards',
    SUBJECT.buildBottomLine([{topic:'heat', priority:100, headline:'Dangerous heat'}, ...week]).lead.topic,
    'heat');
  check('the horizon uses the last NWS period end',
    SUBJECT.bottomLineWeekHorizon(days), 'Through Sun, Aug 16');
  check('the seven-day horizon uses the forecast location date',
    SUBJECT.bottomLineWeekHorizon([{day:{startTime:'2026-08-16T06:00:00-05:00',
      endTime:'2026-08-16T18:00:00-05:00'}}]), 'Through Sun, Aug 16');
  check('the hourly horizon uses the forecast location clock',
    SUBJECT.bottomLineHorizon('2026-08-16T18:00:00-05:00'), 'Through Sun 6 PM');
  check('outlook-only loading cannot claim seven-day coverage',
    SUBJECT.bottomLineBriefingHorizon([], [], true, true), 'Today and tomorrow');
  check('hourly-only horizon uses the last hour end',
    SUBJECT.bottomLineBriefingHorizon([], Array.from({length:6}, (_, i) => ({
      end:new Date(2026, 7, 14, 15+i)})), true, false), 'Through Fri 8 PM');
  check('a local warning shortens the displayed horizon',
    SUBJECT.bottomLineBriefingHorizon(days, Array.from({length:6}, (_, i) => ({
      end:new Date(2026, 7, 14, 15+i)})), false, true), 'Through Fri 8 PM');

  const dry = W([{name:'Friday',day:period(2,'Friday',true,75,10,'Sunny')}], cutoff);
  check('later dry periods need no second dry row', dry.length, 0);
  check('sub-threshold week rain still gets a qualified outlook',
    W([{name:'Friday',day:period(2,'Friday',true,75,30,'Chance Rain')}], cutoff)[0].headline,
    'Some rain possible later this week');
  check('a large shift in ordinary highs becomes planning guidance',
    W([{name:'Friday',day:period(2,'Friday',true,83,10,'Sunny')},
      {name:'Saturday',day:period(4,'Saturday',true,62,10,'Sunny')}], cutoff)
      .find(x => x.topic === 'trend').headline, 'Cooler by Saturday');
  check('missing week rain chances cannot certify a dry week',
    W([{name:'Friday',day:period(2,'Friday',true,75,null,'Sunny')}], cutoff), []);
  check('past periods cannot produce week guidance', W(days, new Date(2026, 7, 20)), []);

  const crossing = {name:'Thursday',night:period(1,'Thursday Night',false,45,80,'Thunderstorms')};
  const edge = new Date('2026-08-13T23:00:00-05:00');
  function tailHour(i, pop, forecast) {
    const a = new Date(edge.getTime() + i * 3600000);
    return {startTime:nwsIso(a),endTime:nwsIso(new Date(a.getTime()+3600000)),
      temperature:45,windSpeed:'5 mph',isDaytime:false,
      probabilityOfPrecipitation:{value:pop},shortForecast:forecast};
  }
  const dryTail = Array.from({length:7}, (_, i) => tailHour(i, 0, 'Clear'));
  const wetTail = dryTail.map((h, i) => i === 2 ? tailHour(i, 60, 'Thunderstorms') : h);
  check('crossing period uses remaining hourly weather, not whole-night storm wording',
    W([crossing], edge, dryTail).some(x => x.topic === 'storm'), false);
  check('a storm in the uncovered tail is retained with hourly provenance',
    W([crossing], edge, wetTail).find(x => x.topic === 'storm').detail,
    'Peak remaining hourly chance 60%.');
  check('a missing hourly tail cannot borrow whole-period daily values',
    W([crossing], edge, wetTail.slice(1)), []);
  check('a daily period starting exactly at the cutoff uses its own forecast',
    W([{name:'Friday',day:period(2,'Friday',true,75,55,'Rain')}], cutoff)
      .find(x => x.topic === 'precip').detail, 'NWS precipitation chance 55%.');
  const springNight = {name:'Saturday',night:{name:'Saturday Night',isDaytime:false,
    startTime:'2026-03-07T18:00:00-06:00',endTime:'2026-03-08T06:00:00-05:00',
    temperature:40,windSpeed:'5 mph',shortForecast:'Thunderstorms',
    probabilityOfPrecipitation:{value:70}}};
  const springHours = [
    ['2026-03-07T23:00:00-06:00','2026-03-08T00:00:00-06:00'],
    ['2026-03-08T00:00:00-06:00','2026-03-08T01:00:00-06:00'],
    ['2026-03-08T01:00:00-06:00','2026-03-08T03:00:00-05:00'],
    ['2026-03-08T03:00:00-05:00','2026-03-08T04:00:00-05:00'],
    ['2026-03-08T04:00:00-05:00','2026-03-08T05:00:00-05:00'],
    ['2026-03-08T05:00:00-05:00','2026-03-08T06:00:00-05:00']
  ].map(([startTime,endTime]) => ({startTime,endTime,temperature:40,windSpeed:'5 mph',
    isDaytime:false,probabilityOfPrecipitation:{value:50},shortForecast:'Thunderstorms'}));
  check('spring-forward night crosses the cutoff without a phantom hour',
    W([springNight], new Date('2026-03-07T23:00:00-06:00'), springHours)
      .find(x => x.topic === 'storm').detail, 'Peak remaining hourly chance 50%.');

  // Seen live at 6:20 PM on Sunday, Dec 27, 2026: "Rain possible Sunday" meant Jan 3.
  const sunday = new Date('2026-12-27T18:20:00-06:00');
  const row = (name, at, hours, more, now=sunday) => {
    const a = new Date(at), p = {name,isDaytime:!/night/i.test(name),startTime:at,
      endTime:new Date(+a+hours*3600000).toISOString(),temperature:50,windSpeed:'5 mph',
      shortForecast:'Chance Rain',probabilityOfPrecipitation:{value:58},...more};
    return W([{name,[p.isDaytime?'day':'night']:p}], new Date(+new Date(now)+24*3600000), [], null, now);
  };
  const said = (...a) => row(...a).map(x => x.headline);
  const jan3 = '2027-01-03T06:00:00-06:00';
  for(const zone of ['America/Chicago','UTC','America/Los_Angeles','Asia/Tokyo']){
    process.env.TZ = zone;
    check('Sunday evening calls the Sunday a week out next Sunday, viewer in '+zone,
      said('Sunday',jan3,12), ['Rain possible next Sunday']);
    check('Sunday just before Central midnight is still Sunday, viewer in '+zone,
      said('Sunday',jan3,12,{},new Date('2026-12-27T23:59:00-06:00')), ['Rain possible next Sunday']);
    check('after Central midnight the coming Sunday is plain Sunday, viewer in '+zone,
      said('Sunday',jan3,12,{},new Date('2026-12-28T00:01:00-06:00')), ['Rain possible Sunday']);
  }
  process.env.TZ = 'America/Chicago';
  check('the night a week out is next Sunday night',
    said('Sunday Night','2027-01-03T18:00:00-06:00',12), ['Rain possible next Sunday night']);
  check('a midweek day keeps its bare name', said('Wednesday','2026-12-30T06:00:00-06:00',12), ['Rain possible Wednesday']);
  check('a holiday name stays as NWS wrote it',
    [said("New Year's Day",'2027-01-01T06:00:00-06:00',12),
      said("New Year's Day",'2027-01-01T06:00:00-06:00',12,{},new Date('2026-12-25T18:20:00-06:00'))].flat(),
    ["Rain possible New Year's Day","Rain possible New Year's Day"]);
  check('the same day keeps its bare name',
    W([{name:'Sunday',day:{name:'Sunday',isDaytime:true,startTime:'2026-12-27T06:00:00-06:00',endTime:'2026-12-27T18:00:00-06:00',
      temperature:50,windSpeed:'5 mph',shortForecast:'Rain',probabilityOfPrecipitation:{value:58}}}],
      new Date('2026-12-27T06:00:00-06:00'), [], null, new Date('2026-12-27T01:00:00-06:00'))[0].headline, 'Rain possible Sunday');
  const dryWith = more => row('Sunday',jan3,12,{shortForecast:'Sunny',probabilityOfPrecipitation:{value:0},...more})
    .map(x => x.headline+(x.topic==='week'?' '+x.detail:''));
  check('every Later line uses the same day name', [
    said('Sunday',jan3,12,{shortForecast:'Snow'}), said('Sunday',jan3,12,{shortForecast:'Thunderstorms'}),
    dryWith({temperature:96}), dryWith({windSpeed:'30 mph'}), dryWith({probabilityOfPrecipitation:{value:30}}),
    row('Sunday Night','2027-01-03T18:00:00-06:00',12,{shortForecast:'Clear',probabilityOfPrecipitation:{value:0},temperature:10}).map(x => x.headline)
  ].flat(), ['Wintry weather possible next Sunday','Storms possible next Sunday','Hot weather next Sunday','Windy next Sunday',
    'Some rain possible later this week Highest NWS rain chance 30% next Sunday.','Freezing next Sunday night']);
  const highs = [['Saturday','2027-01-02',70],['Sunday','2027-01-03',45]].map(([name,date,temperature]) => ({name,day:{name,isDaytime:true,
    startTime:date+'T06:00:00-06:00',endTime:date+'T18:00:00-06:00',temperature,windSpeed:'5 mph',shortForecast:'Sunny',
    probabilityOfPrecipitation:{value:0}}}));
  check('a temperature change names next Sunday too',
    W(highs, new Date('2026-12-28T18:00:00-06:00'), [], null, sunday).map(x => x.headline), ['Cooler by next Sunday']);
}

/* ============ Bottom Line local-alert selection ============ */
{
  const L = groups => SUBJECT.bottomLineLocalAlert(groups,0);
  const awayEmergency = {scope: 'away', ev: 'Tornado Warning', lv: {k: 'emergency'}, latest: 500};
  const localAdvisory = {scope: 'here', ev: 'Heat Advisory', lv: {k: 'advisory'}, latest: 300};
  const localWarning = {scope: 'here', ev: 'High Wind Warning', lv: {k: 'warning'}, latest: 400};
  check('alerts elsewhere never enter Bottom Line state', L([awayEmergency]), null);
  check('the strongest local alert wins regardless of input order', L([localAdvisory, awayEmergency, localWarning]),
    {event: 'High Wind Warning', family: 'wind', level: 'warning', ends: 400});
  check('reversing alert input cannot change the strongest local alert',
    L([localWarning, awayEmergency, localAdvisory]), L([localAdvisory, awayEmergency, localWarning]));
  const floodWarning = {scope: 'here', ev: 'Flash Flood Warning', lv: {k: 'warning'}, sev: 'Severe', latest: 450};
  const stormWarning = {scope: 'here', ev: 'Severe Thunderstorm Warning', lv: {k: 'warning'}, sev: 'Severe', latest: 460};
  check('equal-level local alerts use a deterministic tiebreaker',
    L([stormWarning, floodWarning]), L([floodWarning, stormWarning]));
  check('degraded flat mode remains fail-open for alert translation',
    L([{scope: '', ev: 'Winter Storm Watch', lv: {k: 'watch'}, latest: 200}]),
    {event: 'Winter Storm Watch', family: 'winter', level: 'watch', ends: 200});
  check('missing alert groups fail quiet', L(null), null);
  check('an expired warning yields to a still-active advisory',
    SUBJECT.bottomLineLocalAlert([localWarning,{...localAdvisory,latest:500}],400),
    {event:'Heat Advisory',family:'heat',level:'advisory',ends:500});
  check('the final expiration clears local alert state',
    SUBJECT.bottomLineLocalAlert([localWarning,localAdvisory],400),null);
  check('a folded card selects its active phase instead of its union end',
    SUBJECT.bottomLineLocalAlert([{scope:'here',latest:500,phases:[localWarning,
      {...localAdvisory,latest:500}]}],400),
    {event:'Heat Advisory',family:'heat',level:'advisory',ends:500});
  check('an alert with no verified end remains conservative',
    SUBJECT.bottomLineLocalAlert([{...localWarning,latest:0}],500),
    {event:'High Wind Warning',family:'wind',level:'warning',ends:0});
}

/* ============ temperature ramp ============ */
{
  const R = SUBJECT.tRamp;
  const greens = [];
  for (let t = -30; t <= 120; t += 0.5) {
    const {h, k} = R(t), hue = ((h % 360) + 360) % 360;
    if (hue > 70 && hue < 170 && k > 0.12) greens.push(t);
  }
  check('the temperature ramp never shows a saturated green', greens, []);
  check('tonight-style cold reads blue/teal', [R(31).h >= 185 && R(31).h <= 215, R(41).h >= 185 && R(41).h <= 215], [true, true]);
  check('hot reads red', R(95).h <= 10, true);
  check('the hand-off is grey', [R(55).k <= 0.1, R(56).k <= 0.1], [true, true]);
  check('the ramp clamps beyond its ends', [R(-40), R(130)], [R(-10), R(100)]);
  check('a missing value does not produce NaN', Number.isFinite(R(undefined).h), true);
}

/* ============ glanceWear ============ */
{
  const G = SUBJECT.glanceWear;
  const now = new Date(2026, 10, 18, 7);
  const hr = (h, fl, pop, extra) => Object.assign({hr:h,d:new Date(2026,10,18,h),t:fl,fl,pop,wint:false},extra||{});
  const day = (fls, pop, extra) => fls.map((f, i) => hr(7 + i, f, pop, extra));
  check('wear withholds with fewer than three waking hours', G([hr(3,40,0),hr(4,40,0),hr(8,40,0)]), null);
  check('wear ignores overnight hours entirely', G([0,1,2,3,4,5].map(h => hr(h,10,0))), null);
  check('wear: bitter cold asks for hat and gloves', G(day([12,15,18],0)).headline, 'Heavy coat, hat and gloves');
  check('wear: freezing day is a winter coat', G(day([28,31,34],0)).headline, 'Winter coat');
  check('wear: chilly day is a warm jacket', G(day([42,46,48],0)).headline, 'Warm jacket');
  check('wear: cool day is a light jacket', G(day([55,58,60],0)).headline, 'Light jacket or sweater');
  check('wear: mild day is short sleeves', G(day([68,74,78],0)).headline, 'Short sleeves');
  check('wear skips a change within the next hour', G(day([80,88,94],0),{now}).headline, 'Light, breathable clothes');
  check('a one-hour boundary wiggle does not change Wear',
    G(day([35,35,36,35,35],0),{now}).headline,'Winter coat');
  check('a two-hour change just over the boundary counts',
    G(day([35,35,36,36],0),{now}).headline,'Winter coat until ~9am, then warm jacket');
  check('multi-tier cooling calls for the heaviest layer in one change',
    G([60,60,49,40,30,19,19].map((f,i)=>hr(11+i,f,0)),{now:new Date(2026,10,18,11)}).headline,
    'Light jacket or sweater until ~4pm, then heavy coat, hat and gloves');
  check('a cooler evening includes the sunset clock when a crossing is near sunset',
    G([65,65,60,47,46].map((f,i)=>hr(14+i,f,0)),{now:new Date(2026,10,18,14),
      sunset:new Date(2026,10,18,16,47)}).headline,'Short sleeves, then warm jacket after sunset (4:47 PM)');
  check('an evening check after sunset drops the sunset wording',
    G([61,55,49,47].map((f,i)=>hr(19+i,f,0)),{now:new Date(2026,10,18,18,43),
      sunset:new Date(2026,10,18,16,47)}).headline,'Light jacket or sweater until ~9pm, then warm jacket');
  const swing = G(day([40,50,60,62],0),{now});
  check('wear: a big swing keeps the layers flag and times the change', [swing.layers, /until ~9am/.test(swing.headline)], [true, true]);
  check('wear: a big swing on a hot day does not', G(day([64,75,90],0)).layers, false);
  const wet = G(day([50,52,54],60));
  check('wear: rain likely adds an umbrella', [wet.umbrella, /bring an umbrella/.test(wet.detail)], [true, true]);
  const snow = G(day([28,30,31],50,{wint:true}));
  check('wear: wintry precip means boots, not an umbrella', [snow.boots, snow.umbrella], [true, false]);
  check('wear: feels-like range is reported', G(day([50,52,54],0)).detail, "Feels like 50–54° while you're out.");
  check('wear falls back to air temperature when feels-like is missing',
    G([7,8,9].map(h => ({hr:h, t:30, fl:null, pop:0, wint:false}))).headline, 'Winter coat');
  check('wear only looks 15 hours ahead',
    G(day([70,70,70,70,70,70,70,70,70,70,70,70,70,70,70,20],0)).headline, 'Short sleeves');
}

/* ============ buildBottomLine ============ */
// Feed completion order cannot decide the visible hierarchy. One topic earns one slot; wet timing
// is protected, dry timing competes normally, and climate context is reserved for a quiet lead.
{
  const B = SUBJECT.buildBottomLine;
  function c(topic, priority, context, headline, extras) {
    return Object.assign({ topic, priority, context: !!context, headline: headline || topic,
      icon: 'check', label: topic, detail: '', action: '', tone: context ? 'context' : 'neutral' }, extras || {});
  }
  function shape(list, alert) {
    const m = B(list, alert);
    return { lead: m.lead && `${m.lead.topic}:${m.lead.headline}`,
      supports: m.supports.map(x => `${x.topic}:${x.headline}`) };
  }

  check('a local severe-storm warning outranks unrelated dangerous heat', shape([
    c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'}),
    c('precip', 95, false, 'Thunderstorms likely', {icon: 'storm', tone: 'danger'})
  ], {family: 'convective', event: 'Severe Thunderstorm Warning', level: 'warning'}),
    {lead: 'precip:Take shelter indoors now', supports: ['heat:Dangerous heat']});
  check('a local winter warning outranks unrelated dangerous heat', shape([
    c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'}),
    c('winter', 89, false, 'Moderate winter impacts', {icon: 'snow', tone: 'danger'})
  ], {family: 'winter', event: 'Winter Storm Warning', level: 'warning'}),
    {lead: 'winter:Allow extra time for winter travel', supports: ['heat:Dangerous heat']});
  check('a winter warning cannot borrow immediate convective-warning copy', shape([
    c('precip', 96, false, 'Thunderstorms with wintry precipitation',
      {icon: 'storm', tone: 'danger', alertFamilies: ['convective', 'winter']})
  ], {family: 'winter', event: 'Winter Storm Warning', level: 'warning'}),
    {lead: 'precip:Prepare for storms and slick travel', supports: []});
  check('a watch does not displace a more consequential unrelated lead', shape([
    c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'}),
    c('storm', 80, false, 'Severe storms possible', {icon: 'storm', tone: 'warning'})
  ], {family: 'convective', event: 'Severe Thunderstorm Watch', level: 'watch'}),
    {lead: 'heat:Dangerous heat', supports: ['storm:Severe storms possible']});
  check('an unmatched emergency suppresses a distracting unrelated briefing', shape([
    c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'})
  ], {family: 'convective', event: 'Tornado Warning', level: 'emergency'}),
    {lead: null, supports: []});
  check('an unmatched non-emergency warning does not invent a weather candidate', shape([
    c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'})
  ], {family: 'flood', event: 'Flood Warning', level: 'warning'}),
    {lead: 'heat:Dangerous heat', supports: []});

  const airAlert = {family: 'convective', event: 'Air Quality Alert', level: 'advisory'};
  check('air-quality products match air guidance',
    B([c('air', 75, false, 'Poor air quality', {icon: 'air', tone: 'warning'})], airAlert).lead.alertAware, true);
  check('air-quality products cannot rewrite storm guidance',
    B([c('storm', 80, false, 'Storms possible', {icon: 'storm', tone: 'warning'})], airAlert).lead.alertAware, undefined);
  const smokeAlert = {family: 'fire', event: 'Dense Smoke Advisory', level: 'advisory'};
  check('smoke products cannot rewrite fire-weather guidance',
    B([c('fire', 82, false, 'Critical fire weather', {icon: 'fire', tone: 'warning'})], smokeAlert).lead.alertAware, undefined);
  const fogAlert = {family: 'convective', event: 'Dense Fog Advisory', level: 'advisory'};
  check('fog products cannot rewrite severe-storm guidance',
    B([c('storm', 80, false, 'Storms possible', {icon: 'storm', tone: 'warning'})], fogAlert).lead.alertAware, undefined);

  check('dangerous heat leads its practical briefing', shape([
    c('climate', 92, true, 'record'), c('overnight', 30),
    c('heat', 100, false, 'heat', {tone: 'danger'}), c('precip', 40)
  ]), { lead: 'heat:heat', supports: ['precip:precip', 'overnight:overnight'] });

  check('severe outlook and useful storm timing coexist', shape([
    c('storm', 97, false, 'storm', {tone: 'danger'}),
    c('precip', 95, false, 'precip', {supportRank: 0}), c('air', 75), c('outdoors', 58)
  ]), { lead: 'storm:storm', supports: ['precip:precip', 'air:air', 'outdoors:outdoors'] });

  check('rain-only data still produces a lead', shape([c('precip', 60)]),
    { lead: 'precip:precip', supports: [] });

  check('quiet weather leads with the outdoor opportunity', shape([
    c('precip', 40), c('overnight', 50), c('outdoors', 55), c('climate', 88, true)
  ]), { lead: 'outdoors:outdoors', supports: ['overnight:overnight', 'precip:precip', 'climate:climate'] });

  check('poor AQI can lead when it is the main actionable issue', shape([
    c('precip', 40), c('air', 75, false, 'air', {tone: 'warning'}), c('climate', 92, true)
  ]), { lead: 'air:air', supports: ['precip:precip'] });

  check('freezing suppresses the weaker duplicate cold cue', shape([
    c('cold', 70, false, 'cold morning'), c('precip', 40), c('cold', 85, false, 'freezing early')
  ]), { lead: 'cold:freezing early', supports: ['precip:precip'] });

  const eveningNow=new Date('2026-10-01T22:00:00Z'); // 5 PM Central
  const eveningHours=Array.from({length:4},(_,i)=>({
    startTime:new Date(+eveningNow+i*3600000).toISOString(),endTime:new Date(+eveningNow+(i+1)*3600000).toISOString(),
    temperature:72,windSpeed:'5 mph',relativeHumidity:{value:40},
    probabilityOfPrecipitation:{value:i===0?80:0},isDaytime:true,shortForecast:i===0?'Rain':'Clear'
  }));
  check('outdoor-window scan still finds a dry evening window after 5 PM',
    SUBJECT.bottomLineHourlyCandidates(SUBJECT.bottomLineHours(eveningHours),{now:eveningNow,aqi:35})
      .some(c=>c.topic==='outdoors'&&c.headline.includes('6pm')),true);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(7, 0, 0, 0);
  const tomorrowEnd = new Date(tomorrow); tomorrowEnd.setHours(9);
  check('tomorrow outdoor window carries its day', SUBJECT.windowSpan(tomorrow, tomorrowEnd), '7am–9am tomorrow');

  check('climate stays out of a hazard briefing even with a spare slot', shape([
    c('heat', 100, false, 'heat', {tone: 'danger'}), c('precip', 40), c('climate', 99, true)
  ]), { lead: 'heat:heat', supports: ['precip:precip'] });

  check('dry precipitation competes instead of claiming a reserved slot', shape([
    c('heat', 100, false, 'heat', {tone: 'danger'}), c('air', 75), c('wind', 65),
    c('outdoors', 58), c('precip', 40)
  ]), { lead: 'heat:heat', supports: ['air:air', 'wind:wind', 'outdoors:outdoors'] });

  check('wet timing keeps its protected support rank', shape([
    c('heat', 100, false, 'heat', {tone: 'danger'}),
    c('precip', 60, false, 'wet', {supportRank: 0}), c('air', 75), c('wind', 65), c('outdoors', 58)
  ]), { lead: 'heat:heat', supports: ['precip:wet', 'air:air', 'wind:wind'] });

  const merged = B([
    c('heat', 100, false, 'Dangerous heat', {tone: 'danger', detail: 'Heat index around 111°.', action: 'Limit exertion near peak heat.'}),
    c('outdoors', 58, false, 'Best window', {mergeAction: 'Use 7am–9am tomorrow for strenuous plans.', windowLabel: '7am–9am tomorrow', windowEnd: '9am tomorrow'}),
    c('precip', 40)
  ]);
  check('best window becomes specific lead guidance', merged.lead.action,
    'If outdoor work is necessary, finish by 9am tomorrow. Limit exertion near peak heat.');
  check('merged outdoor guidance does not consume a support slot', merged.supports.map(x => x.topic), ['precip']);

  const alerted = B([
    c('heat', 100, false, 'Dangerous heat', {tone: 'danger', icon: 'heat', detail: 'Heat index around 111°.', action: 'Limit exertion near peak heat.'}),
    c('outdoors', 58, false, 'Best window', {mergeAction: 'Use 7am–9am tomorrow for strenuous plans.', windowLabel: '7am–9am tomorrow', windowEnd: '9am tomorrow'})
  ], {family: 'heat', event: 'Extreme Heat Warning'});
  check('matching local alert translates into a plan', alerted.lead.headline,
    'Finish strenuous outdoor work by 9am tomorrow');
  check('alert title is not repeated in the briefing', JSON.stringify(alerted).includes('Extreme Heat Warning'), false);
  check('alert-aware lead retains local provenance', alerted.lead.detail,
    'Alert active locally · Heat index around 111°.');

  /* Copy matrix: every hazard that can own the lead. Heat and wind may use a scored outdoor
     window as a practical cutoff. Storm/rain alerts must use the alert's immediate plan instead:
     the comfort window says nothing about storm onset or end. The product title itself always
     stays in the alert banner. */
  const windowCue = c('outdoors', 58, false, 'Best window', {
    mergeAction: 'Use 7am–9am tomorrow for weather-sensitive plans.',
    windowLabel: '7am–9am tomorrow', windowEnd: '9am tomorrow'
  });
  [
    {name: 'heat', candidate: c('heat', 100, false, 'Dangerous heat', {icon: 'heat', tone: 'danger'}),
      alert: {family: 'heat', event: 'Extreme Heat Warning'},
      headline: 'Finish strenuous outdoor work by 9am tomorrow'},
    {name: 'severe storms', candidate: c('storm', 97, false, 'Severe storms likely', {icon: 'storm', tone: 'danger'}),
      alert: {family: 'convective', event: 'Severe Thunderstorm Warning', level: 'warning'},
      headline: 'Take shelter indoors now'},
    {name: 'thunderstorm timing', candidate: c('precip', 95, false, 'Thunderstorms likely', {icon: 'storm', tone: 'danger'}),
      alert: {family: 'convective', event: 'Severe Thunderstorm Watch', level: 'watch'},
      headline: 'Be ready to move plans indoors'},
    {name: 'wind', candidate: c('wind', 78, false, 'Very windy', {icon: 'wind', tone: 'danger'}),
      alert: {family: 'wind', event: 'High Wind Warning'},
      headline: 'Handle outdoor setup by 9am tomorrow'}
  ].forEach(x => {
    const m = B([x.candidate, windowCue], x.alert);
    check(`${x.name} alert uses a natural window cutoff`, m.lead.headline, x.headline);
    check(`${x.name} alert title stays in the banner`, JSON.stringify(m.lead).includes(x.alert.event), false);
    check(`${x.name} merged window does not become a support`, m.supports.map(s => s.topic).includes('outdoors'), false);
  });

  [
    {name: 'heat', candidate: c('heat', 100, false, 'Dangerous heat', {tone: 'danger', action: 'Limit exertion.'}),
      action: 'If outdoor work is necessary, finish by 9am tomorrow. Limit exertion.'},
    {name: 'wind', candidate: c('wind', 78, false, 'Very windy', {tone: 'danger', action: 'Secure loose objects.'}),
      action: 'Handle weather-sensitive outdoor tasks by 9am tomorrow. Secure loose objects.'}
  ].forEach(x => {
    const m = B([x.candidate, windowCue]);
    check(`${x.name} uses the cutoff without an alert`, m.lead.action, x.action);
  });

  [
    {name: 'storm outlook', candidate: c('storm', 97, false, 'Severe storms likely', {tone: 'danger', action: 'Keep alerts enabled.'})},
    {name: 'ordinary rain', candidate: c('precip', 60, false, 'Rain likely', {icon: 'rain', tone: 'warning', action: 'Plan around rain.'})}
  ].forEach(x => {
    const m = B([x.candidate, windowCue]);
    check(`${x.name} keeps its evidence-based action`, m.lead.action, x.candidate.action);
    check(`${x.name} does not turn a comfort window into a deadline`, /\b9am\b/.test(m.lead.headline + ' ' + m.lead.action), false);
    check(`${x.name} keeps the outdoor window explicitly supporting`, m.supports.map(s => s.topic).includes('outdoors'), true);
  });

  /* Regression: at 9:24pm on Aug 16, O'Fallon had a Severe Thunderstorm Warning and an hourly wet
     block through 3am. The old copy promoted tomorrow's 7–9am comfort window into the headline,
     telling someone under the warning to finish outdoor work by morning. */
  const activeStormWarning = B([
    c('precip', 95, false, 'Thunderstorms likely', {icon: 'storm', tone: 'danger',
      detail: 'now–3am tomorrow', action: 'Keep outdoor plans flexible and be ready to move inside.'}),
    windowCue,
    c('storm', 59, false, 'Isolated severe storms possible', {icon: 'storm', tone: 'warning'})
  ], {family: 'convective', event: 'Severe Thunderstorm Warning', level: 'warning'});
  check('active storm warning gives immediate shelter guidance', activeStormWarning.lead.headline,
    'Take shelter indoors now');
  check('active storm warning keeps the warning action immediate', activeStormWarning.lead.action,
    'Stay indoors and away from windows until the warning passes.');
  check('active storm warning never exposes the later comfort cutoff',
    /\b9am\b/.test(JSON.stringify(activeStormWarning)), false);
  check('active storm warning suppresses the unrelated outdoor-window support',
    activeStormWarning.supports.map(s => s.topic).includes('outdoors'), false);

  [
    {name: 'heat', topic: 'heat', headline: 'Dangerous heat', alert: {family: 'heat', event: 'Heat Advisory'},
      expected: 'Avoid strenuous outdoor work near peak heat'},
    {name: 'severe storms', topic: 'storm', headline: 'Severe storms likely', alert: {family: 'convective', event: 'Tornado Watch'},
      expected: 'Be ready to move plans indoors'},
    {name: 'wintry precipitation', topic: 'precip', icon: 'snow', headline: 'Snow or wintry mix', alert: {family: 'winter', event: 'Winter Storm Warning'},
      expected: 'Allow extra time for winter travel'},
    {name: 'winter outlook', topic: 'winter', headline: 'Major winter impacts', alert: {family: 'winter', event: 'Winter Storm Watch'},
      expected: 'Allow extra time for winter travel'},
    {name: 'freezing cold', topic: 'cold', headline: 'Below freezing by 6am', alert: {family: 'winter', event: 'Freeze Warning'},
      expected: 'Below freezing by 6am'},
    {name: 'flooding', topic: 'flood', headline: 'Flash flooding likely', alert: {family: 'flood', event: 'Flash Flood Warning'},
      expected: 'Avoid flood-prone travel during heavy rain'},
    {name: 'fire weather', topic: 'fire', headline: 'Critical fire weather', alert: {family: 'fire', event: 'Red Flag Warning'},
      expected: 'Avoid outdoor burning'},
    {name: 'wind', topic: 'wind', headline: 'Very windy', alert: {family: 'wind', event: 'Wind Advisory'},
      expected: 'Secure loose outdoor objects'},
    {name: 'air quality', topic: 'air', headline: 'Poor air quality', alert: {family: 'convective', event: 'Air Quality Alert'},
      expected: 'Limit prolonged outdoor exertion'},
    {name: 'smoke', topic: 'air', headline: 'Poor air quality', alert: {family: 'fire', event: 'Dense Smoke Advisory'},
      expected: 'Limit prolonged outdoor exertion'},
    {name: 'fog', topic: 'fog', headline: 'Fog early', alert: {family: 'convective', event: 'Dense Fog Advisory'},
      expected: 'Slow down for reduced visibility'}
  ].forEach(x => {
    const candidate = c(x.topic, 90, false, x.headline, {icon: x.icon || x.topic, tone: 'warning'});
    const m = B([candidate], x.alert);
    check(`${x.name} alert has useful no-window guidance`, m.lead.headline, x.expected);
    check(`${x.name} no-window case invents no morning cutoff`, /\b9am\b/.test(m.lead.headline + ' ' + m.lead.action), false);
  });

  [
    {topic: 'precip', headline: 'Rain likely'}, {topic: 'cold', headline: 'Cold morning'},
    {topic: 'fog', headline: 'Fog early'}, {topic: 'uv', headline: 'Extreme UV'},
    {topic: 'air', headline: 'Poor air quality'}, {topic: 'flood', headline: 'Flooding possible'},
    {topic: 'fire', headline: 'Critical fire weather'}, {topic: 'winter', headline: 'Winter impacts'},
    {topic: 'overnight', headline: 'Comfortable overnight'}, {topic: 'outdoors', headline: 'Excellent outdoor conditions'}
  ].forEach(x => {
    const m = B([c(x.topic, 70, false, x.headline, {tone: 'warning'})]);
    check(`${x.topic} stays literal without alert or window evidence`, m.lead.headline, x.headline);
    check(`${x.topic} invents no morning cutoff`, /\b9am\b/.test(m.lead.headline + ' ' + m.lead.action), false);
  });

  const mismatch = B([
    c('wind', 78, false, 'Very windy', {icon: 'wind', tone: 'danger'}), windowCue
  ], {family: 'heat', event: 'Heat Advisory'});
  check('an unrelated active alert cannot rewrite the lead', mismatch.lead.headline, 'Very windy');
  check('an unrelated alert still allows evidence-based window guidance', mismatch.lead.action,
    'Handle weather-sensitive outdoor tasks by 9am tomorrow.');

  const unordered = [c('wind', 65), c('precip', 40), c('heat', 72), c('outdoors', 58), c('climate', 88, true)];
  check('candidate arrival order cannot change the briefing',
    JSON.stringify(shape(unordered)), JSON.stringify(shape(unordered.slice().reverse())));

  check('missing optional feeds are valid', B([null, undefined, c('precip', 40)]).lead.topic, 'precip');
  check('context alone never becomes the Bottom Line', shape([c('climate', 99, true)]),
    { lead: null, supports: [] });

  check('the horizon names a concrete end time',
    SUBJECT.bottomLineHorizon(new Date(2026, 7, 14, 21)), 'Through Fri 9 PM');
}

/* ============ extractAFD ============ */
// LSX often puts a slash-delimited time qualifier between SHORT TERM and the ellipsis. The
// dashboard must accept both that operational form and the simpler heading used by older products.
{
  const E = SUBJECT.extractAFD;
  check('extractAFD accepts qualified SHORT TERM heading',
    E(`.SHORT TERM /THROUGH THURSDAY/...
Useful short-term guidance for the next day.
&&`),
    { kind: 'para', label: 'Short-Term Outlook', text: 'Useful short-term guidance for the next day.' });
  check('extractAFD accepts plain SHORT TERM heading',
    E(`.SHORT TERM...
Useful short-term guidance without a qualifier.
$$`),
    { kind: 'para', label: 'Short-Term Outlook', text: 'Useful short-term guidance without a qualifier.' });
  check('extractAFD still prefers KEY MESSAGES',
    E(`.KEY MESSAGES...
- First actionable point for today.

.SHORT TERM /TODAY/...
Secondary forecast prose that should not win.
&&`),
    { kind: 'key', label: 'Key Messages', text: '- First actionable point for today.' });
  check('extractAFD rejects unrelated text', E('Area forecast discussion without a recognized section.'), null);
}

/* ============ parseMcd ============ */
// One SPC mesoscale discussion text → the fields the risk card's strip renders. The sample is
// MD 1810 (2026-07-31), abridged mid-discussion; the line structure is the real product's.
{
  const MD = `ACUS11 KWNS 311914
SWOMCD
SPC MCD 311913
MOZ000-ILZ000-312115-

Mesoscale Discussion 1810
NWS Storm Prediction Center Norman OK
0213 PM CDT Fri Jul 31 2026

Areas affected...much of central/eastern Missouri into western
Illinois

Concerning...Severe potential...Watch likely

Valid 311913Z - 312115Z

Probability of Watch Issuance...80 percent

SUMMARY...Potential for damaging wind and a couple of tornadoes to
increase through the afternoon/evening.

DISCUSSION...Air mass recovery is ongoing across portions of western
and central Missouri behind morning thunderstorm activity.

..Thornton/Mosier.. 07/31/2026

ATTN...WFO...PAH...LSX...DVN...SGF...EAX...

LAT...LON   38759474 39039367 39299179 39519038
`;
  const p = SUBJECT.parseMcd(MD);
  check('parseMcd number', p.num, 1810);
  check('parseMcd concerning line', p.concerning, 'Severe potential...Watch likely');
  check('parseMcd watch probability', p.prob, 80);
  check('parseMcd valid-end stamp', p.validEnd, '312115');
  // The LSX membership test the loader applies — and the LAT...LON block after the blank line
  // must NOT leak into the office list as "LAT"/"LON".
  check('parseMcd ATTN offices', p.attn, ['PAH', 'LSX', 'DVN', 'SGF', 'EAX']);
  check('parseMcd summary joins wrapped lines', p.summary,
    'Potential for damaging wind and a couple of tornadoes to increase through the afternoon/evening.');
  check('parseMcd areas affected', p.areas, 'much of central/eastern Missouri into western Illinois');

  // A watch-issued MD swaps the probability line for the watch number. prob must be null — the
  // strip renders 0 as "0%", which would claim SPC said a watch is ruled out.
  const W = MD.replace('Concerning...Severe potential...Watch likely',
                       'Concerning...Severe Thunderstorm Watch 479...')
              .replace('Probability of Watch Issuance...80 percent\n\n', '');
  const pw = SUBJECT.parseMcd(W);
  check('parseMcd watch-issued concerning', pw.concerning, 'Severe Thunderstorm Watch 479...');
  check('parseMcd watch-issued has no probability', pw.prob, null);

  // Not an MD at all → null, never a half-parsed object for the renderer to paint.
  check('parseMcd rejects a non-MD product', SUBJECT.parseMcd('THUNDERSTORM OUTLOOK NARRATIVE'), null);
}

/* ============ mcdValidEnd ============ */
// "Valid ...Z - 312115Z" has no month or year; the issuance time supplies both, and the day
// field wrapping a month boundary is the case that would fail silently on exactly one night.
{
  const V = SUBJECT.mcdValidEnd;
  const issued = Date.UTC(2026, 6, 31, 19, 13);   // MD 1810's own issuance
  check('mcdValidEnd same day', V('312115', issued), Date.UTC(2026, 6, 31, 21, 15));
  check('mcdValidEnd crosses midnight into a new month',
    V('010115', Date.UTC(2026, 6, 31, 23, 13)), Date.UTC(2026, 7, 1, 1, 15));
  check('mcdValidEnd crosses into a new year',
    V('010030', Date.UTC(2026, 11, 31, 23, 0)), Date.UTC(2027, 0, 1, 0, 30));
  check('mcdValidEnd malformed stamp', V('21Z', issued), null);
  check('mcdValidEnd missing issuance', V('312115', 0), null);
}

/* ============ geomTouchesEnv ============ */
// The regional pre-filter in front of loadMcd's text budget. It only ever DROPS products, so the
// cases that matter are the ones where dropping would be wrong.
{
  const T = SUBJECT.geomTouchesEnv;
  const env = { xmin: -96.5, ymin: 34, xmax: -85, ymax: 43 };
  const poly = coords => ({ type: 'Polygon', coordinates: [coords] });

  check('geomTouchesEnv polygon inside the box',
    T(poly([[-91, 38], [-90, 38], [-90, 39], [-91, 39], [-91, 38]]), env), true);
  check('geomTouchesEnv polygon overlapping an edge',
    T(poly([[-98, 38], [-95, 38], [-95, 39], [-98, 39], [-98, 38]]), env), true);
  check('geomTouchesEnv polygon fully west of the box',
    T(poly([[-105, 38], [-102, 38], [-102, 39], [-105, 39], [-105, 38]]), env), false);
  // A shape LARGER than the box on every side still touches it — the bbox test must not require
  // any vertex to fall inside.
  check('geomTouchesEnv polygon containing the box',
    T(poly([[-110, 25], [-70, 25], [-70, 50], [-110, 50], [-110, 25]]), env), true);
  check('geomTouchesEnv MultiPolygon with one distant and one local part',
    T({ type: 'MultiPolygon', coordinates: [
      [[[-120, 40], [-118, 40], [-118, 42], [-120, 42], [-120, 40]]],
      [[[-91, 38], [-90, 38], [-90, 39], [-91, 39], [-91, 38]]],
    ] }, env), true);
  check('geomTouchesEnv empty geometry never matches',
    T({ type: 'Polygon', coordinates: [] }, env), false);
}

/* ============ watchBoundary ============ */
// The dissolve behind the watch outline. The property that matters: an edge two counties share
// must vanish, an edge only one county has must survive — everything else is stitching.
{
  const W = SUBJECT.watchBoundary;
  const sq = coords => ({ geometry: { type: 'Polygon', coordinates: [coords] } });
  // Two unit "counties" sharing the x=1 border. The dissolve of the pair is the 2x1 rectangle:
  // one ring, six perimeter corners (the shared corners survive, the shared EDGE does not).
  const left  = sq([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
  const right = sq([[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]]);
  const pair = W([left, right]);
  // One ring of exactly 7 points (6 perimeter vertices + the closing repeat) is only reachable
  // if the shared x=1 edge dissolved: with it still present the walk would close early on one
  // square and leave the other as a second ring.
  check('watchBoundary dissolves two counties to one ring', pair.length, 1);
  check('watchBoundary perimeter closes', pair[0].length, 7);
  check('watchBoundary ring returns to its start',
    JSON.stringify(pair[0][0]), JSON.stringify(pair[0][pair[0].length - 1]));
  // A county with no neighbour keeps every edge it arrived with — [lat,lng] flipped from GeoJSON.
  const lone = W([sq([[10, 20], [11, 20], [11, 21], [10, 21], [10, 20]])]);
  check('watchBoundary lone county keeps its own ring', lone.length, 1);
  check('watchBoundary flips GeoJSON x,y to Leaflet lat,lng',
    JSON.stringify(lone[0][0]), JSON.stringify([20, 10]));
  // Two watches that don't touch stay two rings — the walk must not weld distant shapes.
  check('watchBoundary separate clusters stay separate rings',
    W([left, sq([[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]])]).length, 2);
  check('watchBoundary MultiPolygon parts contribute their rings',
    W([{ geometry: { type: 'MultiPolygon', coordinates: [
      [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
      [[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]],
    ] } }]).length, 2);
  check('watchBoundary null geometry contributes nothing', W([{ geometry: null }]).length, 0);
}

/* ============ chaikinRing ============ */
// The smoothing between watchBoundary's honest stair-steps and the drawn outline. The invariants:
// corners go, quarter-points arrive, closure and endpoints are preserved exactly.
{
  const C = SUBJECT.chaikinRing;
  const sq = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
  const s1 = C(sq, 1);
  check('chaikinRing closed ring stays closed',
    JSON.stringify(s1[0]), JSON.stringify(s1[s1.length - 1]));
  check('chaikinRing one pass doubles a closed ring', s1.length, 9);   // 4 vertices → 8, + closing repeat
  check('chaikinRing cuts the corner off', s1.some(p => p[0] === 4 && p[1] === 4), false);
  // The cuts land at 1/4 and 3/4 along each edge — for the (4,0)→(4,4) edge, (4,1) and (4,3).
  check('chaikinRing cuts at quarter points',
    s1.some(p => p[0] === 4 && p[1] === 1) && s1.some(p => p[0] === 4 && p[1] === 3), true);
  // An open chain is a boundary gap the walk could not close; smoothing must not weld it shut.
  const o1 = C([[0, 0], [2, 0], [2, 2]], 1);
  check('chaikinRing open chain keeps its endpoints',
    JSON.stringify([o1[0], o1[o1.length - 1]]), JSON.stringify([[0, 0], [2, 2]]));
  check('chaikinRing degenerate input passes through', C([[1, 2], [3, 4]], 2).length, 2);
}

/* ============ live-feed failure paths ============ */
function riskHarness(getJSON, nowMs=Date.now()) {
  const els = {spc: {innerHTML: ''}, spcLoc: {textContent: ''}, spcThreats: {innerHTML: ''}};
  return new Function('getJSON', 'els', 'nowMs', `
  ${TIME_HELPERS}
  function feedUpdate(){}
    var Date=class extends globalThis.Date { static now(){return nowMs;} };
    var SPC_URL='spc/', ERO_URL='ero/', FIRE_URL='fire/', WSSI_URL='wssi/';
    var current={name:'Lake St. Louis, MO',lat:38.8,lon:-90.79};
    var RISK_LAYERS={spc:[1,9,17],ero:[0,1,2],fireCat:[1,4],fireD3:{dry:7,wind:8},wssi:[1,2]};
    var RISK_READY={spc:false,threats:false,ero:false,fire:false,wssi:false};
    var SPC_THREAT_LAYERS=[{tornado:3,wind:7,hail:5},{tornado:11,wind:15,hail:13}];
    var smart={},callRisk=null,locSeq=0,_spcLoad=null,_spcDisposed=false;
    var riskSignal=new AbortController().signal;
    var document={getElementById:function(id){return els[id];}};
    function locSignal(){return riskSignal;}
    function locGuard(){return function(){return true;};}
    function resolveRiskLayers(){return Promise.resolve();}
    function renderTheCall(){}
    function ic(){return '';}
    function esc(s){return String(s);}
    function forecastClock(t){return new Date(t).toISOString();}
    function timeAgo(){return 'recently';}
    var POINT_RETRY_DELAY=0,lastGood={},FEEDS={risk:{age:60*60000}};
    ${lift(/^function isAbort\(e\)\{.*\}$/m, 'isAbort()')}
    ${lift(/^function spcDiscoveryRetryable\(err\)\{[\s\S]*?^\}/m, 'spcDiscoveryRetryable()')}
    ${lift(/^function locationKey\(l\)\{.*\}$/m, 'locationKey()')}
    ${lift(/^function outlookDay\(ms\)\{.*\}$/m, 'outlookDay()')}
    ${lift(/^function keepLastGood\(key,values,now,usable\)\{[\s\S]*?^\}/m, 'keepLastGood()')}
    ${lift(/^function keptNote\(at\)\{[\s\S]*?^\}/m, 'keptNote()')}
    ${lift(/^function pointQuery\(base,layer,fields,signal\)\{[\s\S]*?^\}/m, 'pointQuery()')}
    ${lift(/^function spcQuery\(layer,signal\)\{[\s\S]*?^\}/m, 'spcQuery()')}
    ${lift(/^function eroQuery\(layer,signal\)\{[\s\S]*?^\}/m, 'eroQuery()')}
    ${lift(/^function fireQuery\(layer,signal\)\{[\s\S]*?^\}/m, 'fireQuery()')}
    ${lift(/^function fireDay3Query\(signal\)\{[\s\S]*?^\}/m, 'fireDay3Query()')}
    ${lift(/^function wssiQuery\(layer,signal\)\{[\s\S]*?^\}/m, 'wssiQuery()')}
    ${lift(/^function spcRisk\(dn\)\{[\s\S]*?^\}/m, 'spcRisk()')}
    ${lift(/^function eroRisk\(rank\)\{[\s\S]*?^\}/m, 'eroRisk()')}
    ${lift(/^function fireRisk\(dn\)\{[\s\S]*?^\}/m, 'fireRisk()')}
    ${lift(/^function textOn\(bg\)\{[\s\S]*?^\}/m, 'textOn()')}
    ${lift(/^function riskSwatch\(color\)\{.*\}$/m, 'riskSwatch()')}
    ${lift(/^function riskPill\(info,denom\)\{[\s\S]*?^\}/m, 'riskPill()')}
    ${lift(/^function spcUtcTime\(value\)\{[\s\S]*?^\}/m, 'spcUtcTime()')}
    ${lift(/^function spcOutlookPeriod\(attrs,day,nowMs\)\{[\s\S]*?^\}/m, 'spcOutlookPeriod()')}
    ${lift(/^function spcThreatProductCurrent\(data,period\)\{[\s\S]*?^\}/m, 'spcThreatProductCurrent()')}
    ${lift(/^function spcThreatProbability\(data,period,product\)\{[\s\S]*?^\}/m, 'spcThreatProbability()')}
    ${lift(/^function spcThreatText\(prob,kind\)\{[\s\S]*?^\}/m, 'spcThreatText()')}
    ${lift(/^function fetchSpcThreats\(signal\)\{[\s\S]*?^\}/m, 'fetchSpcThreats()')}
    ${lift(/^function renderSpcThreats\(days\)\{[\s\S]*?^\}/m, 'renderSpcThreats()')}
    function syncRiskBreakdown(){}
    ${lift(/^function loadSpc\(\)\{[\s\S]*?^\}/m, 'loadSpc()')}
    return {spcQuery,eroQuery,fireQuery,fireDay3Query,wssiQuery,spcRisk,eroRisk,fireRisk,
      loadSpc,fetchSpcThreats,RISK_READY,els,keepLastGood,move:function(lat){current={name:'Quincy, IL',lat:lat,lon:-91.4};},setNow:function(t){nowMs=t;},getCallRisk:function(){return callRisk;}};
  `)(getJSON, els, nowMs);
}

function riskMetadataHarness(getJSON) {
  return new Function('getJSON', `
  ${TIME_HELPERS}
  function feedUpdate(){}
    var SPC_URL='spc/', ERO_URL='ero/', FIRE_URL='fire/', WSSI_URL='wssi/', MCD_URL='mcd/', WWA_URL='wwa/';
    var RISK_LAYERS={spc:[1,9,17],ero:[0,1,2],fireCat:[1,4],fireD3:{dry:7,wind:8},wssi:[1,2],mcd:0,wwa:1};
    var RISK_READY={spc:false,threats:false,ero:false,fire:false,wssi:false}, _riskLayersP=null;
    var SPC_THREAT_LAYERS=[{},{}];
    var document={hidden:false};
    ${lift(/^var SPC_DISCOVERY_DELAYS=.*$/m, 'SPC_DISCOVERY_DELAYS')}
    ${lift(/^var _spcDiscovery=.*$/m, '_spcDiscovery')}
    ${lift(/^var _spcDisposed=.*$/m, '_spcDisposed')}
    ${lift(/^function isAbort\(e\)\{.*\}$/m, 'isAbort()')}
    ${['spcDiscoveryAbort','spcDiscoveryRetryable','readSpcLayers','waitSpcDiscovery','discoverSpcLayers'].map(name=>
      lift(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}', 'm'), name)).join('\n')}
    ${lift(/^function resolveRiskLayers\(\)\{[\s\S]*?^\}/m, 'resolveRiskLayers()')}
    return {resolveRiskLayers,RISK_READY,getThreatLayers:function(){return SPC_THREAT_LAYERS;}};
  `)(getJSON);
}

function observationHarness(getJSON, ids) {
  return new Function('getJSON', 'ids', `
  ${TIME_HELPERS}
  function feedUpdate(){}
    var API='https://api.weather.gov', HEADERS={};
    var current={station:'KSUS',lat:38.8,lon:-90.79};
    var STN_STALE_MS=2*60*60000;
    function locSignal(){return null;}
    // The METAR backup has its own suite: tools/observation-backup-tests.js.
    function latestObservation(id,signal){return getJSON(API+'/stations/'+id+'/observations/latest',HEADERS,signal);}
    function observationStationsFor(){return Promise.resolve(ids);}
    ${lift(/^function currentObservationFresh\(o,nowMs\)\{[\s\S]*?^\}/m, 'currentObservationFresh()')}
    ${lift(/^function currentObservation\(\)\{[\s\S]*?^\}/m, 'currentObservation()')}
    return currentObservation;
  `)(getJSON, ids);
}

function currentCardHarness(result) {
  const els = {current: {innerHTML: ''}, ccStation: {textContent: ''}};
  return new Function('result', 'els', `
  ${TIME_HELPERS}
  function feedUpdate(){}
    var current={station:'KSUS',lat:38.8,lon:-90.79};
    var heroNow={temp:83};
    var document={getElementById:function(id){return els[id];},body:{removeAttribute:function(){}}};
    function locGuard(){return function(){return true;};}
    function currentObservation(){return Promise.resolve(result);}
    function esc(s){return String(s);}
    function timeAgo(){return '3 hr ago';}
    function syncScene(){}
    function renderUvNow(){}
    function renderAqiMini(){}
    function renderTheCall(){}
    ${lift(/^function currentExposure\(\)\{[\s\S]*?^\}/m, 'currentExposure()')}
    ${lift(/^function renderCurrentUnavailable\(message\)\{[\s\S]*?^\}/m, 'renderCurrentUnavailable()')}
    ${lift(/^function loadCurrent\(\)\{[\s\S]*?^\}/m, 'loadCurrent()')}
    return {run:loadCurrent,els,getTemp:function(){return heroNow.temp;}};
  `)(result, els);
}

async function checkLiveFeedFailures() {
  const now = Date.now();
  const ob = (ageMinutes, temp = 20) => ({properties: {
    timestamp: new Date(now - ageMinutes * 60000).toISOString(), temperature: {value: temp}
  }});
  check('recent station observation is current', SUBJECT.currentObservationFresh(ob(30), now), true);
  check('zero Celsius is a valid current temperature', SUBJECT.currentObservationFresh(ob(5, 0), now), true);
  check('two-hour-old station observation is stale', SUBJECT.currentObservationFresh(ob(121), now), false);
  check('far-future station timestamp is not current', SUBJECT.currentObservationFresh(ob(-20), now), false);
  check('missing observation timestamp is not current', SUBJECT.currentObservationFresh({properties: {temperature: {value: 20}}}, now), false);
  check('missing observation temperature is not current', SUBJECT.currentObservationFresh(ob(5, null), now), false);
  check('nearby fallback distance uses miles', Math.round(SUBJECT.stationMiles(38.8, -90.79, 38.93056, -90.4325)), 21);

  const fallback = observationHarness(url => Promise.resolve(url.includes('/KSUS/') ? ob(180) : ob(10)), ['KSUS', 'KSET']);
  check('stale primary observation selects a fresh nearby station', (await fallback()).station, 'KSET');
  const noFresh = observationHarness(() => Promise.resolve(ob(180)), ['KSUS', 'KSET']);
  check('all stale stations produce no current observation', (await noFresh()).observation, null);
  const card = currentCardHarness({station: 'KSUS', observation: null, lastTimestamp: ob(180).properties.timestamp});
  await card.run();
  check('stale reading paints a prominent unavailable state', card.els.current.innerHTML.includes('Current observation unavailable.'), true);
  check('stale reading clears the hero temperature', card.getTemp(), null);
  check('stale reading never paints the previous temperature', card.els.current.innerHTML.includes('83°'), false);

  let spcMetadataCalls = 0;
  const metadata = riskMetadataHarness(url => {
    let names = [];
    if (url.startsWith('spc/')) {
      spcMetadataCalls++;
      if (spcMetadataCalls === 1) return Promise.resolve({error: {code: 500}});
      names = ['Day 1 Categorical Outlook', 'Day 2 Categorical Outlook', 'Day 3 Categorical Outlook',
        'Day 1 Probabilistic Tornado Outlook', 'Day 1 Probabilistic Wind Outlook', 'Day 1 Probabilistic Hail Outlook',
        'Day 2 Probabilistic Tornado Outlook', 'Day 2 Probabilistic Wind Outlook', 'Day 2 Probabilistic Hail Outlook',
        'Day 1 Tornado Conditional Intensity'];
    } else if (url.startsWith('ero/')) {
      names = ['Excessive Rainfall Day 1', 'Excessive Rainfall Day 2', 'Excessive Rainfall Day 3'];
    } else if (url.startsWith('fire/')) {
      names = ['Day 1 Outlook', 'Day 2 Outlook', 'Day 3 Dry Thunderstorm', 'Day 3 Winds and Low Humidity'];
    } else if (url.startsWith('wssi/')) {
      names = ['Overall_Impact_Day_1', 'Overall_Impact_Day_2'];
    }
    return Promise.resolve({layers: names.map((name, id) => ({name, id}))});
  });
  const discovery=metadata.resolveRiskLayers();
  check('failed layer metadata cannot certify a zero-risk storm layer', metadata.RISK_READY.spc, false);
  await discovery;
  check('transient metadata failure is automatically retried', spcMetadataCalls, 2);
  await metadata.resolveRiskLayers();
  check('successful discovery is reused on the next refresh', spcMetadataCalls, 2);
  check('verified NOAA layer names allow risk queries', metadata.RISK_READY.spc, true);
  check('separate probability layers are resolved by name', metadata.getThreatLayers(),
    [{tornado:3,wind:4,hail:5},{tornado:6,wind:7,hail:8}]);
  check('conditional intensity layer is not a probability layer', metadata.RISK_READY.threats, true);

  let risk = riskHarness(() => Promise.reject(new Error('network down')));
  check('network failure does not become zero storm risk', await risk.spcQuery(1), null);
  check('network failure does not become zero flood risk', await risk.eroQuery(0), null);
  check('network failure does not become zero fire risk', await risk.fireQuery(1), null);
  check('network failure does not become zero winter impact', await risk.wssiQuery(1), null);
  risk = riskHarness(() => Promise.resolve({error: {code: 500, message: 'ArcGIS error'}}));
  check('HTTP 200 ArcGIS error does not become zero storm risk', await risk.spcQuery(1), null);
  const t1 = Date.parse('2026-12-23T18:00:00Z');
  const stamps = {valid:'202612231630',expire:'202612241200',issue:'202612231625'};
  const currentProduct = {features:[{attributes:{...stamps,dn:0}}]};
  risk = riskHarness(url=>Promise.resolve(url.includes('returnDistinctValues')?currentProduct:{features:[]}),t1);
  check('a dated empty point query is a real zero risk', (await risk.spcQuery(1)).dn, 0);
  check('zero risk and unavailable have different labels', [risk.spcRisk(0).t, risk.spcRisk(null).t],
    ['No Severe Risk', 'Unavailable']);
  check('flood and fire keep unavailable distinct from zero', [risk.eroRisk(null).t, risk.fireRisk(null).t],
    ['Unavailable', 'Unavailable']);
  await risk.loadSpc();
  check('unverified metadata cannot paint a quiet risk matrix', risk.els.spc.innerHTML.includes('No Severe Risk'), false);
  check('unverified metadata paints unavailable risk cells', (risk.els.spc.innerHTML.match(/data-gap="risk"[^>]*>Unavailable/g) || []).length, 9);
  check('unverified metadata cannot paint reassuring threat probabilities', risk.els.spcThreats.innerHTML.includes('<2%'), false);
  check('all six threat cells remain unavailable on metadata failure', (risk.els.spcThreats.innerHTML.match(/Unavailable/g)||[]).length, 6);

  risk = riskHarness(url => Promise.resolve(url.includes('spc/1/query') ? {error: {code: 400}} :
    {features:[{attributes:{...stamps,valid:'202612241200',expire:'202612251200',dn:0}}]}),t1);
  risk.RISK_READY.spc = true;
  await risk.loadSpc();
  check('one failed day remains unknown while another valid day is zero', risk.getCallRisk().spc, [null, 0]);

  // One dropped request is asked again before the cell gives up.
  let asked = 0;
  risk = riskHarness(() => ++asked === 1 ? Promise.reject(new Error('network down')) : Promise.resolve(currentProduct),t1);
  check('a dropped point query is asked once more', [(await risk.spcQuery(1)).dn, asked], [0, 2]);
  asked = 0;
  const slow = Object.assign(new Error('timed out'), {name: 'TimeoutError'});
  risk = riskHarness(() => { asked++; return Promise.reject(slow); });
  check('a timeout is not asked again', [await risk.spcQuery(1), asked], [null, 1]);
  asked = 0;
  risk = riskHarness(() => { asked++; return Promise.reject(Object.assign(new Error('no'), {status: 404})); });
  check('a refusal is not asked again', [await risk.spcQuery(1), asked], [null, 1]);

  // A failed re-check keeps an answer inside its valid period, with its time.
  let down = false;
  risk = riskHarness(url => down && url.includes('spc/1/query') ? Promise.reject(new Error('down'))
    : Promise.resolve({features: url.includes('spc/1/query') ? [{attributes: {...stamps,dn: 3}}] : []}), t1);
  Object.assign(risk.RISK_READY, {spc: true, ero: true, fire: true});
  await risk.loadSpc();
  check('a complete check has no note', risk.els.spc.innerHTML.includes('kept-note'), false);
  down = true; risk.setNow(t1 + 30 * 60000);
  await risk.loadSpc();
  check('the last answer stays with its time', /Marginal[\s\S]*Some values are from the 12:00 PM CT check/.test(risk.els.spc.innerHTML), true);
  check('a kept answer never drives advice', risk.getCallRisk().spc[0], null);
  risk.setNow(t1 + 61 * 60000);
  await risk.loadSpc();
  check('an answer past its age is a gap again', /data-gap="risk"/.test(risk.els.spc.innerHTML) && !/kept-note/.test(risk.els.spc.innerHTML), true);
  {
    // One threat layer drops out: its cell keeps the last chance for the same outlook period.
    const attrs = {valid: '202612231630', expire: '202612241200', issue: '202612231625'};
    let hailDown = false;
    const chance = riskHarness(url => {
      const layer = Number(new URL(url, 'https://test.invalid/').pathname.split('/')[2]);
      if (!url.includes('spc/')) return Promise.resolve({features: []});
      if (layer === 5 && hailDown) return Promise.reject(new Error('down'));
      return Promise.resolve(layer < 9 ? {features: [{attributes: {...attrs, dn: layer === 1 ? 3 : 5}}]} : {features: []});
    }, t1);
    Object.assign(chance.RISK_READY, {spc: true, threats: true, ero: true, fire: true});
    const gapsIn = () => (chance.els.spcThreats.innerHTML.split('Day 2')[0].match(/data-gap/g) || []).length;
    await chance.loadSpc(); check('all three Day 1 chances arrive', gapsIn(), 0);
    hailDown = true; await chance.loadSpc();
    check('a dropped chance keeps its last answer', [gapsIn(), /kept-note/.test(chance.els.spc.innerHTML)], [0, true]);
    chance.setNow(t1 + 61 * 60000); await chance.loadSpc();
    check('a kept chance expires with its feed', gapsIn(), 1);
  }
  const roll = Date.parse('2026-12-23T11:50:00Z');
  risk.keepLastGood('risk', [2], roll);
  check('nothing is kept across the 12Z rollover', risk.keepLastGood('risk', [null], roll + 15 * 60000), {values: [null], at: 0});
  risk.keepLastGood('risk', [2], t1); risk.move(39.9);
  check('nothing is kept for another town', risk.keepLastGood('risk', [null], t1 + 1000), {values: [null], at: 0});

  risk = riskHarness(url => Promise.resolve(url.includes('fire/7/query') ? {error: {code: 400}} : {features: []}));
  check('partial Day 3 fire outage cannot certify no fire risk', await risk.fireDay3Query(), null);
  risk = riskHarness(url => Promise.resolve(url.includes('fire/7/query') ? {error: {code: 400}}
    : {features: [{attributes: {dn: 0.7}}]}));
  check('known critical Day 3 fire risk survives another failed leaf', await risk.fireDay3Query(), 8);
}

async function checkSpcThreatProducts() {
  const now=Date.parse('2026-09-30T18:00:00Z');
  const day1={valid:'202609301630',expire:'202610011200',issue:'202609301625'};
  const day2={valid:'202610011200',expire:'202610021200',issue:'202609301725'};
  const older={...day2,issue:'202609300541'};
  const response=attrs=>({features:[{attributes:attrs}]});
  const requests=[];
  const risk=riskHarness(url=>{
    const query=new URL(url,'https://test.invalid/');
    const layer=Number(query.pathname.split('/')[2]);
    requests.push({layer,fields:query.searchParams.get('outFields'),product:query.searchParams.get('returnDistinctValues')==='true'});
    if(layer===1) return Promise.resolve(response(day1));
    if(layer===9) return Promise.resolve(response(day2));
    if(layer===11) return Promise.resolve(response({...older,dn:5}));
    if(layer===7) return Promise.resolve(response({...day1,dn:15}));
    if(query.searchParams.get('returnDistinctValues')==='true') {
      return Promise.resolve(response(layer===13?older:layer===15?day2:day1));
    }
    return Promise.resolve({features:[]});
  },now);
  risk.RISK_READY.spc=true; risk.RISK_READY.threats=true;
  const days=await risk.fetchSpcThreats();
  check('current threats and independently verified empty point queries remain available',days[0].values,[0,15,0]);
  check('Day 2 old contours and old empty-query products stay unavailable',days[1].values,[null,0,null]);
  check('point queries request the probability product issuance',requests.filter(r=>!r.product&&r.layer!==1&&r.layer!==9).every(r=>r.fields==='dn,valid,expire,issue'),true);
  check('only empty point responses request their own layer product',requests.filter(r=>r.product&&r.layer!==1&&r.layer!==9).map(r=>r.layer).sort((a,b)=>a-b),[3,5,13,15]);

  const failed=riskHarness(url=>{
    const query=new URL(url,'https://test.invalid/');
    const layer=Number(query.pathname.split('/')[2]);
    if(layer===1) return Promise.resolve(response(day1));
    if(layer===9) return Promise.resolve(response(day2));
    if(query.searchParams.get('returnDistinctValues')==='true') {
      if(layer===15) return Promise.reject(new Error('product query failed'));
      return Promise.resolve(layer===13?{features:[]}:response(layer<9?day1:day2));
    }
    return Promise.resolve({features:[]});
  },now);
  failed.RISK_READY.spc=true; failed.RISK_READY.threats=true;
  const mixed=await failed.fetchSpcThreats();
  check('a hazard SPC drew nowhere is not issued, while a failed product stays unavailable',mixed.map(d=>d.values),[[0,0,0],[0,null,0]]);
  check('only the undrawn hazard is marked not issued',mixed.map(d=>d.none),[[false,false,false],[false,false,true]]);

  // Every probability layer empty: proof has to come from the categorical outlook.
  for(const [dn,extra,none] of [[2,{},true],[3,{},false],[undefined,{},false],[2,{exceededTransferLimit:true},false]]){
    const empty=riskHarness(url=>{
      const layer=Number(new URL(url,'https://test.invalid/').pathname.split('/')[2]);
      return Promise.resolve(layer===1?{...response({...day1,dn}),...extra}:layer===9?{...response({...day2,dn}),...extra}:{features:[]});
    },now);
    empty.RISK_READY.spc=true; empty.RISK_READY.threats=true;
    check('empty layers under category '+dn+JSON.stringify(extra)+(none?' are not issued':' stay unavailable'),
      (await empty.fetchSpcThreats()).map(d=>[d.values,d.none]),Array(2).fill(none?[[0,0,0],[true,true,true]]:[[null,null,null],[false,false,false]]));
  }
}

/* A scheduled refresh can fail after a successful forecast. Replaying that failure through the
   real loader verifies that its old week, hourly strip, and repaint closure cannot survive. */
async function checkForecastRefreshFailure() {
  const smart = {days:[{name:'old'}], weekDays:[{name:'old'}],
    hourly:[{startTime:'old'}], hourlyAll:[{startTime:'old'}]};
  const climate = {fcHi:90, fcLo:70, fcHiLabel:' (tmrw)'};
  const els = {daily:{innerHTML:'old forecast'}, hourly24:{innerHTML:'old chart'}};
  const painted = [];
  const load = new Function('smart','climate','els','painted', `
  ${TIME_HELPERS}
  function feedUpdate(){}
    var current={lat:38.8,lon:-90.8}, HEADERS={};
    var document={getElementById:function(id){return els[id]||null;}};
    var renderHourly24=function(){}; renderHourly24._hrs=[{startTime:'old'}];
    function locGuard(){return function(){return true;};}
    function pointsFor(){return Promise.reject(new Error('NWS unavailable'));}
    function renderHeroToday(){painted.push('hero');}
    function renderVsNormal(){painted.push('normals');}
    function renderContext(){painted.push('context');}
    function renderTheCall(){painted.push('bottom');}
    function syncHourlyControls(){}
    ${lift(/^function clearHourlyForecast\(\)\{[\s\S]*?^\}/m, 'clearHourlyForecast()')}
    ${lift(/^function loadForecast\(\)\{[\s\S]*?^\}/m, 'loadForecast()')}
    return {loadForecast,renderHourly24};
  `)(smart,climate,els,painted);
  load.loadForecast._paint = function(){painted.push('old paint');};
  await load.loadForecast();
  check('failed refresh clears old forecast and hourly state',
    [smart.days,smart.weekDays,smart.hourly,smart.hourlyAll], [[],[],[],[]]);
  check('failed refresh cannot repaint old seven-day forecast',load.loadForecast._paint,null);
  check('failed refresh clears forecast-derived climate figures',
    [climate.fcHi,climate.fcLo,climate.fcHiLabel],[null,null,'']);
  check('failed refresh replaces stale hourly chart and recomputes Bottom Line',
    [els.hourly24.innerHTML,painted.includes('bottom')],
    ['<div class="empty">Hourly forecast unavailable.</div>',true]);
}

async function checkGridLoaderIsolation() {
  function harness(read) {
    const painted=[];
    return new Function('read','painted', `
  ${TIME_HELPERS}
  function feedUpdate(){}
      var current={lat:38.8,lon:-90.8},HEADERS={},generation=0;
      var forecastGrid={status:'ready',properties:{old:true},gusts:[{value:40}]};
      function locGuard(){var captured=generation;return function(){return captured===generation;};}
      function locSignal(){return null;}
      function pointsFor(){return Promise.resolve({properties:{forecastGridData:'grid'}});}
      function getJSON(){return read();}
      function renderTheCall(){painted.push('briefing');}
      function renderPrecipEvents(){painted.push('amounts');}
      function renderHourly24(){painted.push('hourly');}
      ${lift(/^function gridInterval\(validTime\)\{[\s\S]*?^\}/m, 'gridInterval()')}
      ${lift(/^function gridSeries\(layer,kind\)\{[\s\S]*?^\}/m, 'gridSeries()')}
      ${lift(/^function loadForecastGrid\(\)\{[\s\S]*?^\}/m, 'loadForecastGrid()')}
      return {run:loadForecastGrid,getState:function(){return forecastGrid;},
        move:function(){generation++;forecastGrid={status:'loading',properties:null,gusts:[]};},painted:painted};
    `)(read,painted);
  }
  const down=harness(()=>Promise.reject(new Error('grid down')));
  await down.run();
  check('grid failure clears old event totals and gusts',down.getState(),{status:'unavailable',properties:null,gusts:[]});
  check('grid failure repaints only dependent displays',down.painted,['amounts','hourly','briefing']);
  const malformed=harness(()=>Promise.resolve({error:'bad response'}));
  await malformed.run();
  check('malformed grid cannot preserve prior totals',malformed.getState().properties,null);
  let resolveOld;
  const moved=harness(()=>new Promise(resolve=>{resolveOld=resolve;}));
  const oldRequest=moved.run();
  await Promise.resolve(); await Promise.resolve();
  moved.move(); resolveOld({properties:{old:true}}); await oldRequest;
  check('old location grid response cannot paint a new town',moved.painted,[]);
  check('old location grid response cannot change new town state',moved.getState(),{status:'loading',properties:null,gusts:[]});
}


/* Advice must remain coherent when independently valid feeds describe conflicting conditions. */
{
  const now=new Date('2026-10-01T12:00:00Z');
  const periods=Array.from({length:24},(_,i)=>({
    startTime:new Date(+now+i*3600000).toISOString(),endTime:new Date(+now+(i+1)*3600000).toISOString(),
    temperature:i<12?72:60,windSpeed:'5 mph',relativeHumidity:{value:40},
    probabilityOfPrecipitation:{value:0},isDaytime:i>=1&&i<=12,shortForecast:'Clear'
  }));
  const hours=SUBJECT.bottomLineHours(periods);
  for(const [aqi,action] of [[110,'Sensitive groups should reduce prolonged exertion.'],
    [180,'Everyone should reduce prolonged outdoor exertion.'],
    [250,'Avoid prolonged exertion; move activities indoors.'],
    [325,'Avoid all outdoor physical activity.']]){
    const candidates=SUBJECT.bottomLineHourlyCandidates(hours,{now,aqi});
    const model=SUBJECT.buildBottomLine(candidates,null);
    check('AQI '+aqi+' escalates the briefing guidance',model.lead.action,action);
    check('AQI '+aqi+' cannot endorse outdoor plans or open windows',
      candidates.some(c=>c.topic==='outdoors'||c.topic==='overnight'&&c.tone==='good'),false);
  }
  check('hazardous AQI still speaks with hourly data unavailable',
    SUBJECT.bottomLineHourlyCandidates([],{now,aqi:325})[0].action,'Avoid all outdoor physical activity.');
  const incomplete=SUBJECT.bottomLineHourlyCandidates(hours.filter((_,i)=>i!==6),{now,aqi:35});
  check('an absent forecast hour prevents an all-day comfort claim',incomplete.some(c=>c.topic==='outdoors'),false);
  check('an absent forecast hour makes the rain summary incomplete',
    incomplete.find(c=>c.topic==='precip').headline,'Rain chance incomplete');
  check('unverified alert or air checks cannot endorse outdoor comfort',
    SUBJECT.bottomLineHourlyCandidates(hours,{now,aqi:35,allowComfort:false}).some(c=>c.tone==='good'),false);
  const gauge=new Function(TIME_HELPERS+lift(/^function riverObservationState\(ob,now,maxAge\)\{[\s\S]*?^\}/m,'riverObservationState()')+';return riverObservationState;')();
  check('gauge without a source timestamp remains unknown',gauge({},+now,7200000).state,'unknown');
  check('stale gauge is not current',gauge({validTime:new Date(+now-3*3600000).toISOString()},+now,7200000).state,'stale');
  check('future gauge timestamp is unverified',gauge({validTime:new Date(+now+3600000).toISOString()},+now,7200000).state,'unknown');
  check('recent gauge is current',gauge({validTime:new Date(+now-600000).toISOString()},+now,7200000).state,'ready');
}

/* The outlook row folds a card only on a verified calm reading. A gap, a failure or anything
   elevated must keep the card open, or an outage could pass for an all-clear. */
{
  const L=name=>lift(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}','m'),name+'()');
  const ol=new Function([
    lift(/^var OUTLOOK_DAYS=.*$/m,'OUTLOOK_DAYS'),
    ...['spcRisk','eroRisk','fireRisk','droughtCat','outlookCat','hazD','hazRange',
        'outlookRiskSummary','outlookHazardSummary','outlookLean','outlookCpcSummary','outlookDroughtSummary'].map(L)
  ].join('\n')+';return {risk:outlookRiskSummary,haz:outlookHazardSummary,cpc:outlookCpcSummary,drought:outlookDroughtSummary};')();
  const zero=[0,0,0,0,0,0,0,0,0], quietThreats=[{values:[0,0,0]},{values:[0,0,0]}];
  const calm=ol.risk(zero,quietThreats);
  check('outlook: nine verified zeros are calm',[calm.state,calm.verified].join(),'calm,true');
  check('outlook: one missing category is not calm',ol.risk([0,0,null,0,0,0,0,0,0],quietThreats).state,'partial');
  check('outlook: missing probabilities are not verified',ol.risk(zero,[{values:[0,null,0]},{values:[0,0,0]}]).verified,false);
  check('outlook: general storms are not folded',ol.risk([2,0,0,0,0,0,0,0,0],quietThreats).state,'partial');
  const slight=ol.risk([0,4,0,1,0,0,0,0,0],quietThreats);
  check('outlook: the tile carries the same official colour as the risk card',slight.color,'#ffd23f');
  {
    const pill=new Function(['spcRisk','eroRisk','fireRisk','riskSwatch','riskPill'].map(L).join('\n')+';return [riskPill(spcRisk(3),5),riskPill(eroRisk(1),4),riskPill(fireRisk(5),3),riskPill(spcRisk(0),5)];')();
    check('risk pill: words, level and a swatch',pill.slice(0,3).map(h=>h.replace(/<[^>]+>/g,'')),['Marginal Risk 1/5','Marginal Risk 1/4','Elevated 1/3']);
    check('risk pill: the official colour is only the swatch',pill.map(h=>(h.match(/background:(#\w+)/)||[])[1]||''),['#7bbf7b','#66bb6a','#ffb020','']);
  }
  {
    const scene=new Function([lift(/^var SCENE_FRESH=.*$/m,'SCENE_FRESH'),L('wxGroup'),L('sceneFor')].join('\n')+';return sceneFor;')();
    const noon=Date.parse('2026-12-23T18:58:00Z'),min=60000,sun={rise:new Date('2026-12-23T13:16:00Z'),set:new Date('2026-12-23T22:46:00Z')};
    const read=(desc,age)=>({desc,at:noon-age*min}),hour=(shortForecast,value)=>({shortForecast,probabilityOfPrecipitation:{value}});
    const wx=(r,h,t=noon)=>scene(r,h,sun,t).wx;
    check('scene: a fresh reading leads',wx(read('Mostly Clear',5),hour('Snow Likely',70)),'sun');
    check('scene: a 54-minute-old clear reading yields to forecast snow',wx(read('Mostly Clear',54),hour('Snow Likely',70)),'snow');
    check('scene: a small chance draws clouds, not snow',wx(null,hour('Slight Chance Snow Showers',20)),'cloud');
    check('scene: a missing chance draws clouds',wx(null,{shortForecast:'Snow'}),'cloud');
    check('scene: nothing current means no weather',wx(read('Light Snow',54),null),'');
    check('scene: day, dusk and night',['2026-12-23T18:58:00Z','2026-12-23T22:58:00Z','2026-12-24T03:00:00Z','2026-12-23T13:00:00Z'].map(t=>scene(null,null,sun,Date.parse(t)).light),['day','dusk','night','dusk']);
  }
  check('outlook: highest category wins over a lower flood risk',[slight.state,slight.value,slight.sub].join('|'),'elevated|Slight storm risk 2/5|Highest tomorrow');
  check('outlook: non-zero severe probability is elevated',ol.risk(zero,[{values:[0,5,0]},{values:[0,0,0]}]).state,'elevated');
  check('outlook: risk failure is unavailable',ol.risk(null).state,'unavailable');
  check('outlook: no hazards on complete data is calm',ol.haz([],true,true).state,'calm');
  check('outlook: no hazards on partial data is not calm',ol.haz([],false,true).state,'partial');
  check('outlook: flagged hazard is elevated',ol.haz([{label:'Heavy Rain',start:null,end:null}],true,true).value,'Heavy Rain');
  const cpc=ol.cpc([{cat:'Above',prob:70},{cat:'Above',prob:40},{cat:'Below',prob:33},{cat:'EC',prob:null}]);
  check('outlook: CPC leanings read as words',[cpc.state,cpc.value,cpc.sub].join('|'),'info|Warm 70% · Wet 40%|8–14 days: Cool 33% · Precip even odds');
  check('outlook: a missing CPC map is not verified',ol.cpc([{cat:'Above',prob:70},null,null,null]).verified,false);
  check('outlook: no drought anywhere is calm',ol.drought(-1,'','').state,'calm');
  check('outlook: unknown drought monitor is not calm',ol.drought(null,'','').state,'partial');
  check('outlook: unknown drought monitor never claims no drought',ol.drought(null,'','').value,'Current drought unknown');
  check('outlook: verified no drought with a missing outlook says so',ol.drought(-1,null,'').value,'No drought now');
  check('outlook: current drought is elevated',ol.drought(1,'','').state,'elevated');
  check('outlook: developing drought is elevated',ol.drought(-1,'Development','').value,'Drought developing');
}

/* The storm layout: only covering convective or flash-flood warnings switch the page; it holds
   30 minutes after the last one and never drops on an alert outage. */
{
  const L=name=>lift(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}','m'),name+'()');
  const am=new Function([lift(/^var ACTIVE_HOLD_MS=.*$/m,'ACTIVE_HOLD_MS'),lift(/^var LSR_KINDS=\[[\s\S]*?^\];/m,'LSR_KINDS'),
    ...['activeModeTrigger','activeModeNext','lsrKind','lsrDistance','stormReportRows'].map(L)].join('\n')
    +';return {trigger:activeModeTrigger,next:activeModeNext,rows:stormReportRows};')();
  const t0=Date.parse('2026-05-20T22:00:00Z'), H=3600000;
  const tor={event:'Tornado Warning',family:'convective',level:'emergency',ends:t0+H};
  check('storm layout: covering tornado warning triggers',am.trigger(tor,t0),'Tornado Warning');
  check('storm layout: flash flood warning triggers',am.trigger({event:'Flash Flood Warning',family:'flood',level:'warning',ends:t0+H},t0),'Flash Flood Warning');
  check('storm layout: river flood warning does not',am.trigger({event:'Flood Warning',family:'flood',level:'warning',ends:t0+H},t0),'');
  check('storm layout: winter storm warning does not',am.trigger({event:'Winter Storm Warning',family:'winter',level:'warning',ends:t0+H},t0),'');
  check('storm layout: a watch does not',am.trigger({event:'Tornado Watch',family:'convective',level:'watch',ends:t0+H},t0),'');
  check('storm layout: an expired warning does not',am.trigger(tor,t0+2*H),'');
  const on=am.next({},tor,t0,true);
  check('storm layout: enters on a covering warning',[on.active,on.event].join(),'true,Tornado Warning');
  const held=am.next(on,null,t0+20*60000,true);
  check('storm layout: holds after the warning ends',[held.active,held.holding,held.until].join(),'true,true,'+(t0+30*60000));
  check('storm layout: releases after the hold',am.next(held,null,t0+31*60000,true).active,false);
  check('storm layout: an alert outage never releases it',am.next(on,null,t0+5*H,false).active,true);
  check('storm layout: an outage alone never enters it',am.next({},null,t0,false).active,false);
  check('storm layout: old evidence cannot start a new episode on failure',am.next({},tor,t0,false).active,false);
  const outage=am.next(on,tor,t0+10*60000,false);
  check('storm layout: a retained warning during an outage is unverified and does not renew the hold',[outage.active,outage.unverified,outage.lastHit].join(),'true,true,'+t0);
  const fc={features:[
    {properties:{wfo:'LSX',typetext:'HAIL',magnitude:1.75,unit:'INCH',valid:new Date(t0-20*60000).toISOString(),lat:38.8,lon:-90.7,city:'Wentzville'}},
    {properties:{wfo:'LSX',typetext:'TORNADO',magnitude:'',valid:new Date(t0-5*60000).toISOString(),lat:38.9,lon:-90.8,city:'Foristell'}},
    {properties:{wfo:'SGF',typetext:'HAIL',valid:new Date(t0-5*60000).toISOString(),lat:37,lon:-93,city:'Elsewhere'}},
    {properties:{wfo:'LSX',typetext:'HAIL',valid:new Date(t0-4*H).toISOString(),lat:38.8,lon:-90.7,city:'Old'}},
    {properties:{wfo:'LSX',typetext:'HAIL',valid:'not a time',lat:38.8,lon:-90.7,city:'Broken'}}
  ]};
  const rows=am.rows(fc,t0,{lat:38.79,lon:-90.85});
  check('storm reports: only recent LSX reports, newest first',rows.map(r=>r.city).join(),'Foristell,Wentzville');
  check('storm reports: tornado reads as a tornado',rows[0].kind.label,'Tornado');
  check('storm reports: hail keeps its size',rows[1].mag,'1.75 INCH');
  check('storm reports: distance is about 8 miles east',[Math.round(rows[1].mi),Math.round(rows[1].deg/10)*10].join(),'8,90');
  check('storm reports: a malformed response is not an empty list',am.rows({},t0,null),null);
  check('storm reports: an unreadable LSX record is counted, not dropped',rows.invalid,1);
  const blank=am.rows({features:[{properties:{wfo:'LSX',typetext:'HAIL',valid:new Date(t0-60000).toISOString(),lat:null,lon:null,city:'Null Island'}}]},t0,null);
  check('storm reports: null coordinates are invalid, not (0, 0)',[blank.length,blank.invalid].join(),'0,1');
  const many=am.rows({features:Array.from({length:15},(_,i)=>({properties:{wfo:'LSX',typetext:'HAIL',valid:new Date(t0-i*60000).toISOString(),lat:38.8,lon:-90.7,city:'C'+i}}))},t0,null);
  check('storm reports: the cap keeps the true total',[many.length,many.total].join(),'12,15');
  const odd=am.rows({features:[null,{properties:{typetext:'HAIL',valid:new Date(t0).toISOString(),lat:38.8,lon:-90.7}},{type:'Feature'}]},t0,null);
  check('storm reports: unattributable features are a gap, not "no reports"',[odd.length,odd.invalid].join(),'0,3');
}

/* Calm-day radar: the map shrinks only on positive evidence of no nearby precipitation. Any gap,
   unknown, outage, local alert or storm layout keeps the full-size radar. */
{
  const rc=new Function([lift(/^var RADAR_CALM_HOURS=.*$/m,'RADAR_CALM_HOURS'),lift(/^var RADAR_CALM_WORDS=.*$/m,'RADAR_CALM_WORDS'),
    lift(/^function radarCalm\(periods,nowMs,o\)\{[\s\S]*?^\}/m,'radarCalm()')].join('\n')+';return radarCalm;')();
  const t0=Date.parse('2026-11-15T18:30:00Z'), H=3600000, start=Math.floor(t0/H)*H;
  const hours=(n,f)=>Array.from({length:n},(_,i)=>Object.assign({startTime:new Date(start+i*H).toISOString(),endTime:new Date(start+(i+1)*H).toISOString(),
    probabilityOfPrecipitation:{value:0},shortForecast:'Sunny'},f?f(i):{}));
  const ok={hourlyState:'ready',alertsState:'ready',localAlert:null,stormLayout:false};
  const calm=(p,o)=>rc(p,t0,Object.assign({},ok,o||{})).calm;
  check('calm radar: six dry verified hours are calm',calm(hours(8)),true);
  check('calm radar: a 20% chance is not calm',calm(hours(8,i=>i===4?{probabilityOfPrecipitation:{value:20}}:{})),false);
  check('calm radar: 19% is still calm',calm(hours(8,i=>i===4?{probabilityOfPrecipitation:{value:19}}:{})),true);
  check('calm radar: rain beyond six hours does not count',calm(hours(10,i=>i===8?{probabilityOfPrecipitation:{value:90},shortForecast:'Rain'}:{})),true);
  check('calm radar: precipitation wording at 0% is not calm',calm(hours(8,i=>i===2?{shortForecast:'Patchy Drizzle'}:{})),false);
  check('calm radar: an unknown chance is not calm',calm(hours(8,i=>i===1?{probabilityOfPrecipitation:{value:null}}:{})),false);
  check('calm radar: a missing hour is not calm',calm(hours(8).filter((_,i)=>i!==3)),false);
  check('calm radar: a forecast ending inside the window is not calm',calm(hours(4)),false);
  check('calm radar: a forecast starting after now is not calm',calm(hours(8).slice(1)),false);
  check('calm radar: no forecast is not calm',calm([]),false);
  check('calm radar: malformed periods are not calm',calm([null,{startTime:'x'}]),false);
  check('calm radar: an unverified hourly feed is not calm',['stale','saved','loading','unavailable','partial'].map(st=>calm(hours(8),{hourlyState:st})).join(),'false,false,false,false,false');
  check('calm radar: an alert outage is not calm',calm(hours(8),{alertsState:'unavailable'}),false);
  check('calm radar: a covering alert is not calm',calm(hours(8),{localAlert:{event:'Heat Advisory'}}),false);
  check('calm radar: the storm layout always wins',calm(hours(8),{stormLayout:true}),false);
}

/* Storm camera zoom: the largest zoom whose shorter side still covers about a county. */
{
  const zf=new Function([lift(/^var STORM_CAMERA_KM=.*$/m,'STORM_CAMERA_KM'),lift(/^function stormCameraZoom\(lat,shortSidePx\)\{[\s\S]*?^\}/m,'stormCameraZoom()')].join('\n')+';return stormCameraZoom;')();
  check('storm camera: a phone radar lands on zoom 9',zf(38.8,300),9);
  check('storm camera: a desktop storm radar lands on zoom 10',zf(38.8,560),10);
  check('storm camera: never zooms out past the county range',zf(38.8,80),9);
  check('storm camera: never zooms in past street scale',zf(38.8,5000),11);
  check('storm camera: an unmeasured map falls back to zoom 9',[zf(38.8,0),zf(NaN,500)].join(),'9,9');
}

/* New sources: the Weather Story, observed rainfall and WPC winter guidance. A gap, an expired
   graphic, a stale analysis or an unverifiable layer must never read as "nothing here". */
{
  const L=name=>lift(new RegExp('^function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?^\\}','m'),name+'()');
  const ns=new Function(['var WEATHER_TZ="America/Chicago";',lift(/^var WEATHER_PARTS=.*$/m,'WEATHER_PARTS'),L('weatherParts'),
    lift(/^var WXSTORY_IMAGE=.*$/m,'WXSTORY_IMAGE'),lift(/^var RAIN_WINDOWS=\[[\s\S]*?^\];/m,'RAIN_WINDOWS'),lift(/^var RAIN_LAST_DAY=.*$/m,'RAIN_LAST_DAY'),L('weatherTime'),
    lift(/^var WINTER_DAYS=\[[\s\S]*?^\];/m,'WINTER_DAYS'),lift(/^var WINTER_THRESHOLDS=.*$/m,'WINTER_THRESHOLDS'),
    ...['currentStories','rfcTime','rainfallFromIdentify','winterDemand','wpcTime','winterIssuanceOk','winterLayerCheck','winterGuidance','winterCategory','rainAmount','rainEnd','rainfallNote','rainfallLine','storyForLink','winterLine','climateLine'].map(L)].join('\n')
    +';var climate={fcHiLabel:""};return {rainfallLine,rainfallNote,storyForLink,winterLine,climateLine,climate,currentStories,rfcTime,rainfallFromIdentify,winterDemand,wpcTime,winterIssuanceOk,winterLayerCheck,winterGuidance,winterCategory};')();
  const t0=Date.parse('2026-11-15T04:00:00Z'), S=t0/1000, H=3600000;
  const plain=t=>t.replace(/[\u00a0\u202f]/g,' ');
  const img=n=>'https://www.weather.gov/images/lsx/wxstory/Tab'+n+'FileL.png';
  const st=ns.currentStories([
    {start:S-3600,end:S+7200,order:5,title:'Warming Trend',description:'Dry.',image:img(5)},
    {start:S-90000,end:S-3600,order:1,title:'Old fog',image:img(1)},
    {start:S-60,end:S+60,order:2,title:'Second',image:img(2)}
  ],t0);
  check('story: only graphics valid now, in office order',st.map(x=>x.title).join(),'Second,Warming Trend');
  check('story: the outlook links the graphic that ends first',ns.storyForLink(st).title,'Second');
  // Dec 24 2026: the office listed Christmas Day first while Christmas Eve was still current.
  const eve=at=>ns.storyForLink(ns.currentStories([['Christmas Day Climatology and Forecast','2026-12-26T01:00:00Z',1],['Travel','2026-12-27T22:19:00Z',2],['Christmas Eve Forecast','2026-12-25T07:20:00Z',4]]
    .map(([title,end,order])=>({start:Date.parse('2026-12-24T07:20:00Z')/1000,end:Date.parse(end)/1000,order,title,image:img(order)})),Date.parse(at))).title;
  check('story: the link moves on when that graphic ends',['2026-12-24T16:30:00Z','2026-12-25T07:19:59Z','2026-12-25T07:20:00Z'].map(eve),['Christmas Eve Forecast','Christmas Eve Forecast','Christmas Day Climatology and Forecast']);
  const tie=[{title:'A',end:5},{title:'B',end:5}];
  check('story: a tie keeps the office order, and no story has no link',[ns.storyForLink(tie).title,ns.storyForLink([]),ns.storyForLink(null)],['A',null,null]);
  check('story: an expired graphic is not counted as bad data',st.invalid,0);
  const bad=ns.currentStories([{start:'x',end:S+60,title:'T',image:img(1)},{start:S,end:S+60,title:'',image:img(1)},{start:S,end:S+60,title:'T',image:'https://evil.example/x.png'},{start:S+10,end:S,title:'T',image:img(1)}],t0);
  check('story: unreadable times, missing titles, foreign images and reversed windows are counted',[bad.length,bad.invalid].join(),'0,4');
  check('story: a non-list is not an empty story',ns.currentStories(null,t0),null);
  check('story: the end instant is exclusive',ns.currentStories([{start:S-60,end:S,title:'T',image:img(1)}],t0).length,0);
  const blank=ns.currentStories([{start:'',end:S+600,title:'T',image:img(1)},{start:'  ',end:'',title:'T',image:img(1)},{end:S+60,title:'T',image:img(1)}],t0);
  check('story: empty or missing times are unreadable, not the 1970 epoch',[blank.length,blank.invalid].join(),'0,3');

  check('rainfall: service footprint dates are UTC',new Date(ns.rfcTime('11/15/2026 2:00:00 AM')).toISOString(),'2026-11-15T02:00:00.000Z');
  check('rainfall: PM and 12 AM/PM parse',[ns.rfcTime('11/14/2026 12:00:00 PM'),ns.rfcTime('11/14/2026 12:00:00 AM')].map(v=>new Date(v).toISOString().slice(11,13)).join(),'12,00');
  check('rainfall: garbage is not a time',Number.isNaN(ns.rfcTime('yesterday')),true);
  const fp=(subset,t)=>({attributes:{name:subset,idp_subset:subset,idp_issueddate:t}}), px=(subset,v)=>({attributes:{name:subset,'Service Pixel Value':v}});
  const R=['nws_precip_last24hours_conus','nws_precip_last3days_conus','nws_precip_last7days_conus'];
  const good=ns.rainfallFromIdentify([fp(R[0],'11/15/2026 3:00:00 AM'),px(R[0],'0.12'),fp(R[1],'11/14/2026 12:00:00 PM'),px(R[1],'0'),fp(R[2],'11/14/2026 12:00:00 PM'),px(R[2],'1.5')],t0);
  check('rainfall: three verified windows, zero is a real zero',[good.known,good.windows.map(w=>w.inches).join('|')].join(),'3,0.12|0|1.5');
  const newer='The 24-hour figure is newer than the 3- and 7-day totals.';
  check('rainfall: the closed card says every amount',plain(ns.rainfallLine(good,t0)),'0.12″ last 24 hours (to 9 PM) · 0.00″ 3 days, 1.50″ 7 days (to 6 AM)\n'+newer);
  check('rainfall: an end on an earlier day names the day',plain(ns.rainfallLine(good,t0+4*H)),'0.12″ last 24 hours (to Sat 9 PM) · 0.00″ 3 days, 1.50″ 7 days (to Sat 6 AM)\n'+newer);
  // Dec 23 2026: a newer 24-hour figure read higher than the 3-day total. Both are official, so say why.
  const rain=(h24,d3,d7,ends=['11:00:00 PM','12:00:00 PM','12:00:00 PM'])=>ns.rainfallFromIdentify([h24,d3,d7].flatMap((v,i)=>[fp(R[i],'12/23/2026 '+ends[i]),px(R[i],v)]),Date.parse('2026-12-23T23:31:00Z'));
  const odd=rain('0.07','0.04','0.08');
  check('rainfall: a larger, newer 24-hour figure is explained',plain(ns.rainfallLine(odd,Date.parse('2026-12-23T23:31:00Z'))),'0.07″ last 24 hours (to 5 PM) · 0.04″ 3 days, 0.08″ 7 days (to 6 AM)\n'+newer);
  check('rainfall: the official amounts are untouched',odd.windows.map(w=>w.inches),[0.07,0.04,0.08]);
  check('rainfall: totals that agree, or read the same, need no note',[rain('0.00','0.04','0.08'),rain('0.04','0.04','0.08'),rain('0.0433','0.0431','0.08')].map(ns.rainfallNote),['','','']);
  check('rainfall: a figure that is not newer is never called newer',ns.rainfallNote(rain('0.07','0.04','0.08',['12:00:00 PM','12:00:00 PM','12:00:00 PM'])),'');
  check('rainfall: long windows with different ends each keep their own',plain(ns.rainfallLine(rain('0.01','0.04','0.08',['11:00:00 PM','12:00:00 PM','6:00:00 AM']),Date.parse('2026-12-23T23:31:00Z'))),'0.01″ last 24 hours (to 5 PM) · 0.04″ 3 days (to 6 AM), 0.08″ 7 days (to 12 AM)');
  const gaps=ns.rainfallFromIdentify([fp(R[0],'11/14/2026 10:00:00 PM'),px(R[0],'0.1'),fp(R[1],'11/14/2026 12:00:00 PM'),px(R[1],'NoData'),fp(R[2],'nonsense'),px(R[2],'2')],t0);
  check('rainfall: stale, NoData and undated windows are gaps, never 0.00"',[gaps.known,gaps.windows.map(w=>w.inches===null?'gap':w.inches).join('|')].join(),'0,gap|gap|gap');
  check('rainfall: a gap has no closed line',[ns.rainfallLine(gaps),ns.rainfallLine(null)],['','']);
  check('rainfall: a missing value at the point is a gap',ns.rainfallFromIdentify([fp(R[0],'11/15/2026 3:00:00 AM')],t0).windows[0].inches,null);
  // Dec 23 2026: the rolling grid had no value here (-10000) while the daily analysis did.
  const D='nws_precip_1day_conus', storm=Date.parse('2026-12-23T18:10:00Z');
  const stormDay=[fp(R[0],'12/23/2026 5:00:00 PM'),px(R[0],'-10000'),fp(D,'12/23/2026 12:00:00 PM'),px(D,'0.0433071'),fp(R[1],'12/23/2026 12:00:00 PM'),px(R[1],'0.0433071'),fp(R[2],'12/23/2026 12:00:00 PM'),px(R[2],'0.102362')];
  const day24=ns.rainfallFromIdentify(stormDay,storm);
  check('rainfall: the latest complete day stands in for a missing rolling window, under its own end time',[day24.known,day24.windows[0].inches,day24.windows[0].label.replace(/\s/g,' ')].join(),'3,0.0433071,24 h ending Wed 6 AM');
  check('rainfall: the stand-in keeps its own label in the closed line',plain(ns.rainfallLine(day24,storm)),'0.04″ 24 h ending Wed 6 AM · 0.04″ 3 days, 0.10″ 7 days (to 6 AM)');
  check('rainfall: a real rolling value is never replaced',ns.rainfallFromIdentify(stormDay.map((r,i)=>i===1?px(R[0],'0.2'):r),storm).windows[0].label,'Last 24 hours');
  check('rainfall: an old daily analysis cannot stand in',ns.rainfallFromIdentify(stormDay,storm+48*H).windows[0].inches,null);
  check('rainfall: a malformed response is not "no rain"',ns.rainfallFromIdentify({},t0),null);
  {
    const day=(snow,ice)=>({day:1,snow,ice,end:0}), dry=day([0,0,0],0), all=days=>({days,known:6,total:6});
    check('winter: three quiet days read as one line',ns.winterLine(all([dry,dry,dry])),'4+ inches of snow or ¼+ inch of ice unlikely on any of the next 3 days');
    check('winter: any category above 10%, or a gap, keeps the card open',[all([dry,dry,day([1,0,0],0)]),all([day([0,0,0],1),dry,dry]),{days:[dry,dry,day(null,0)],known:5,total:6},null].map(ns.winterLine),['','','','']);
    check('climate: the closed card says high and low against normal',ns.climateLine({hi:58,lo:27,normHi:41,normLo:27}),'High 58°, 17° above normal · Low 27°, normal');
    check('climate: a missing number has no closed line',ns.climateLine({hi:58,lo:27,normHi:41,normLo:null}),'');
  }
  check('rainfall: negative or absurd values are rejected',ns.rainfallFromIdentify([fp(R[0],'11/15/2026 3:00:00 AM'),px(R[0],'-1')],t0).windows[0].inches,null);

  check('winter: cool season is November through March in Central time',['2026-11-01T12:00:00Z','2027-03-31T12:00:00Z','2026-10-31T12:00:00Z','2027-04-01T12:00:00Z'].map(d=>ns.winterDemand(Date.parse(d),null)).join(),'true,true,false,false');
  check('winter: a WSSI impact asks for guidance out of season',[ns.winterDemand(Date.parse('2026-10-20T12:00:00Z'),[0,1]),ns.winterDemand(Date.parse('2026-10-20T12:00:00Z'),[0,0]),ns.winterDemand(Date.parse('2026-10-20T12:00:00Z'),[null,null])].join(),'true,false,false');
  const day=i=>{const s0=Date.UTC(2026,10,15+i);const f=t=>new Date(t).toISOString().slice(0,19).replace('T',' ');return {issue:f(t0-2*H),start:f(s0),end:f(s0+24*H)};};
  const meta={1:day(0),4:day(0),6:day(1),9:day(1),11:day(2),14:day(2)};
  const names=[];[1,2,3].forEach((d,k)=>{const b=k*5;names.push({id:b,name:'Day '+d+' Snow and Ice Accumulation'},{id:b+1,name:'Day '+d+' probability of at least 4 inches of snow'},{id:b+2,name:'Day '+d+' probability of at least 8 inches of snow'},{id:b+3,name:'Day '+d+' probability of at least 12 inches of snow'},{id:b+4,name:'Day '+d+' probability of icing >0.25 inches'});});
  const ok=ns.winterLayerCheck(names);
  check('winter: the published layer list verifies all twelve ids',Object.keys(ok).length,12);
  const shifted=ns.winterLayerCheck(names.map(n=>({id:n.id+1,name:n.name})));
  check('winter: a renumbered service verifies none of them',Object.keys(shifted).length,0);
  check('winter: a missing layer list verifies nothing',Object.keys(ns.winterLayerCheck(null)).length,0);
  const swapped=ns.winterLayerCheck(names.map(n=>n.id===2?{id:2,name:'Day 1 probability of at least 12 inches of snow'}:n.id===3?{id:3,name:'Day 1 probability of at least 8 inches of snow'}:n));
  check('winter: swapped thresholds are caught',[!!swapped[2],!!swapped[3],!!swapped[1]].join(),'false,false,true');
  check('winter: one unverified threshold makes the whole day\'s snow unverified',ns.winterGuidance([],meta,t0,swapped).days[0].snow,null);
  const ice50=ns.winterLayerCheck(names.map(n=>n.id===4?{id:4,name:'Day 1 probability of icing >0.50 inches'}:n));
  check('winter: an ice layer at another threshold is not verified',!!ice50[4],false);
  const iceBare=ns.winterLayerCheck(names.map(n=>n.id===9?{id:9,name:'Day 2 probability of icing'}:n));
  check('winter: an ice layer with no threshold is not verified',!!iceBare[9],false);
  check('winter: a changed ice threshold reads unverified, not below 10%',ns.winterGuidance([],meta,t0,ice50).days[0].ice,null);
  check('winter: no verification at all is not a reading',ns.winterGuidance([],meta,t0,undefined),null);
  const g=ns.winterGuidance([{layerId:1,attributes:{'Probability Code':'2'}},{layerId:2,attributes:{'Probability Code':'1'}},{layerId:9,attributes:{'Probability Code':'3'}}],meta,t0,ok);
  check('winter: categories per threshold and ice per day',JSON.stringify(g.days.map(d=>[d.snow,d.ice])),JSON.stringify([[[2,1,0],0],[[0,0,0],3],[[0,0,0],0]]));
  check('winter: every verified layer counts',[g.known,g.total].join(),'6,6');
  const unverified=ns.winterGuidance([],{1:null,4:{issue:'2026-11-12 00:00:00',start:'2026-11-12 00:00:00',end:'2026-11-13 00:00:00'},6:day(1),9:day(1),11:day(2),14:day(2)},t0,ok);
  check('winter: an empty or old layer cannot certify "below 10%"',JSON.stringify([unverified.days[0].snow,unverified.days[0].ice,unverified.known]),JSON.stringify([null,null,4]));
  check('winter: a malformed identify is not "no snow"',ns.winterGuidance(null,meta,t0,ok),null);
  check('winter: issuance must be recent and its period not over',[ns.winterIssuanceOk(day(0),t0),ns.winterIssuanceOk({issue:'2026-11-13 00:00:00',start:'2026-11-15 00:00:00',end:'2026-11-16 00:00:00'},t0),ns.winterIssuanceOk({issue:'2026-11-14 22:00:00',start:'2026-11-14 00:00:00',end:'2026-11-15 00:00:00'},t0)].join(),'true,false,false');
  {
    const rw=new Function([lift(/^var ROAD_WINTER_EVENTS=.*$/m,'ROAD_WINTER_EVENTS'),L('winterWarningCovers')].join('\n')+';return winterWarningCovers;')();
    const grp=(ev,k,extra)=>Object.assign({ev,lv:{k},latest:t0+H},extra||{});
    check('roads: a winter storm warning under a stronger flood warning still counts',rw([grp('Flood Warning','warning'),grp('Winter Storm Warning','warning')],t0),true);
    check('roads: advisories, freeze and wind chill warnings, expired or distant alerts do not',
      [rw([grp('Winter Weather Advisory','advisory')],t0),rw([grp('Freeze Warning','warning')],t0),rw([grp('Extreme Cold Warning','warning')],t0),
       rw([grp('Ice Storm Warning','warning',{latest:t0-1})],t0),rw([grp('Blizzard Warning','warning',{scope:'away'})],t0)].join(),'false,false,false,false,false');
    check('roads: a folded group counts its current phase',rw([{scope:'here',phases:[grp('Winter Storm Watch','watch'),grp('Winter Storm Warning','warning')]}],t0),true);
  }
  check('winter: category words',[0,1,2,3,9].map(ns.winterCategory).join('|'),'Below 10%|Slight (10–39%)|Moderate (40–69%)|High (70–100%)|Unknown');
}

checkLiveFeedFailures().then(checkSpcThreatProducts).then(checkForecastRefreshFailure).then(checkGridLoaderIsolation).then(() => {
  if (failed) {
    console.error(`\n${failed} logic test(s) failed`);
    process.exitCode = 1;
  } else {
    console.log('ok    logic: forecast decisions, precipitation totals, hourly windows, severe threats and feed-failure isolation behave');
  }
}).catch(e => { console.error(e); process.exitCode = 1; });
