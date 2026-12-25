#!/usr/bin/env node
'use strict';
// Offline parsing/freshness contracts, including authentic carried-forward LSX messages.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {afdKeyMessages,nwsTextTime,nwsLocalPeriod,townLeadMessage,areaLeadMessage,areaFlaggedMessages,nwsTodayHazards,nwsMessageEnd,nwsMessageEnds,nwsSplitMessages,bottomLineHours}=new Function(fs.readFileSync('assets/weather-contracts.js','utf8')+fs.readFileSync('assets/weather-core.js','utf8')+';return {afdKeyMessages,nwsTextTime,nwsLocalPeriod,townLeadMessage,areaLeadMessage,areaFlaggedMessages,nwsTodayHazards,nwsMessageEnd,nwsMessageEnds,nwsSplitMessages,bottomLineHours};')();
const recorded=require('./fixtures/weather/nws-afd-recorded.json'),now=Date.parse(recorded.verifiedAt),H=3600000;
const expected=[
 'Near-record warmth and predominantly dry weather is forecast into early next week.',
 'The remnants of Tropical Cyclone Isaias bring slightly "cooler" temperatures Saturday and Sunday due to clouds, as well as chances of light rain in southeast Missouri and southwest Illinois.'
];
for(const prod of recorded.products){
 const r=afdKeyMessages(prod,'LSX',now);assert.equal(r.status,'ready');assert.deepEqual(r.messages,expected);
 assert.equal(r.issuedAt,Date.parse(prod.issuanceTime));assert.equal(r.sectionIssuedAt,0,'No inferred Key Messages revision time');
 assert.equal(r.officeName,'St Louis MO');
}
const product=body=>({productCode:'AFD',issuingOffice:'KLSX',issuanceTime:'2026-10-08T23:02:00Z',productText:'AFDLSX\nNational Weather Service St Louis MO\n.KEY MESSAGES...\n'+body+'\n&&\n.SHORT TERM...\nOther material.\n&&'});
const status=(p,wanted,t=now,office='LSX')=>assert.equal(afdKeyMessages(p,office,t).status,wanted,JSON.stringify(p).slice(0,250));
status(product('-Dry weather into Friday.\n- Rain in southeast Missouri.\n  Elsewhere stays dry.'),'ready');
assert.deepEqual(afdKeyMessages(product('-Dry weather into Friday.\n- Rain in southeast Missouri.\n  Elsewhere stays dry.'),'LSX',now).messages,['Dry weather into Friday.','Rain in southeast Missouri. Elsewhere stays dry.']);
for(const stamp of ['Issued at 232 PM CDT Thu Oct 8 2026','232 PM CDT Thu Oct 8 2026']){
 const r=afdKeyMessages(product(stamp+'\n- Dry weather into Friday.'),'LSX',now);assert.equal(r.status,'ready');assert.equal(r.sectionIssuedAt,Date.parse('2026-10-08T19:32:00Z'));
}
const unicode=product('- Dry weather into Friday.');unicode.productText=unicode.productText.replace('.KEY MESSAGES...','.KEY MESSAGES…');status(unicode,'ready');
status(product('* Dry weather into Friday.\n* Rain remains southeast.'),'ready');
status(product('1. Dry weather into Friday.\n2. Rain remains southeast.'),'ready');
assert.deepEqual(afdKeyMessages(product('- Rainfall may exceed\n  1.00 inches in southeast Missouri.'),'LSX',now).messages,['Rainfall may exceed 1.00 inches in southeast Missouri.']);
assert.deepEqual(afdKeyMessages(product('- Wind chills may fall to\n  -30 to -20 degrees in northeast Missouri.'),'LSX',now).messages,['Wind chills may fall to -30 to -20 degrees in northeast Missouri.']);
status(product('- Dry weather into Friday.\n-'),'malformed');
status(product(''),'missing');
status(product('Issued at 232 PM CDT Thu Oct 8 2026'),'missing');
const missing=product('- Dry weather into Friday.');missing.productText=missing.productText.replace('KEY MESSAGES','SYNOPSIS');status(missing,'missing');
status(product('Dry weather into Friday.'),'malformed');
status(product('Issued at an unknown time\n- Dry weather into Friday.'),'malformed');
status(product('Issued at 1260 PM CDT Thu Oct 8 2026\n- Dry weather into Friday.'),'malformed');
status(product('Issued at 232 PM CDT Thu Feb 30 2026\n- Dry weather into Friday.'),'malformed');
status(product('Issued at 232 PM CDT Fri Oct 9 2026\n- Dry weather into Friday.'),'malformed');
status(product('Issued at 232 PM CDT Wed Oct 7 2026\n- Dry weather into Friday.'),'stale');
const truncated=product('- Rain in southeast Missouri.');truncated.productText=truncated.productText.split('&&')[0];status(truncated,'malformed');
const duplicate=product('- Dry weather into Friday.');duplicate.productText+='\n.KEY MESSAGES...\n- Another message here.\n&&';status(duplicate,'malformed');
const wrong=product('- Dry weather into Friday.');wrong.issuingOffice='KEAX';status(wrong,'malformed');
status(product('- Dry weather into Friday.'),'malformed',now,'EAX');
status({...product('- Dry weather into Friday.'),productCode:'HWO'},'malformed');
status({...product('- Dry weather into Friday.'),issuanceTime:'unknown'},'malformed');
status({...product('- Dry weather into Friday.'),issuanceTime:new Date(now+H).toISOString()},'malformed');
status(product('- Dry weather into Friday.'),'stale',Date.parse('2026-10-09T17:02:01Z'));
status(product('- Dry weather into Friday.'),'ready',Date.parse('2026-10-09T17:02:00Z'));
for(const value of [null,{},[],{productText:17}])status(value,'malformed');
assert.equal(nwsTextTime('1200 AM CST Sun Nov 1 2026'),Date.parse('2026-11-01T06:00:00Z'));
assert.equal(nwsTextTime('1200 PM CDT Thu Oct 8 2026'),Date.parse('2026-10-08T17:00:00Z'));
assert.equal(nwsTextTime('232 PM BAD Thu Oct 8 2026'),0);
const data={properties:{updateTime:new Date(now-H).toISOString(),periods:[{name:'Tonight',startTime:new Date(now-H).toISOString(),endTime:new Date(now+H).toISOString(),detailedForecast:'Mostly clear in southeast Missouri.',shortForecast:'Mostly Clear'}]}};
const check={status:'ready',successAt:now,saved:false};
assert.equal(nwsLocalPeriod(data,check,now,H).period.detailedForecast,'Mostly clear in southeast Missouri.');
for(const change of [{status:'unavailable'},{saved:true},{status:'partial'},{successAt:now-H-1},{successAt:now+1}])assert.equal(nwsLocalPeriod(data,{...check,...change},now,H),null);
for(const issued of ['unknown',new Date(now-13*H).toISOString(),new Date(now+H).toISOString()])assert.equal(nwsLocalPeriod({properties:{...data.properties,updateTime:issued}},check,now,H),null);
assert.equal(nwsLocalPeriod(data,check,now+H,H),null,'Expired local period withheld');
{
  // December 23, 2026: the storm risk was in Illinois and fading while snow was forecast in Lake St. Louis.
  const front=require('./fixtures/weather/lsx-front-2026-12-23.json');
  const day=afdKeyMessages(front.product,'LSX',Date.parse(front.verifiedAt));
  assert.equal(day.status,'ready');
  const [storms,snow,cold]=day.messages;
  assert.match(storms,/threat has decreased/);assert.match(snow,/1 mile visibility/);
  const period=([startTime,temperature,value,shortForecast,windSpeed])=>({startTime,endTime:new Date(Date.parse(startTime)+H).toISOString(),temperature,probabilityOfPrecipitation:{value},shortForecast,windSpeed});
  const forecast=bottomLineHours(front.hours.slice(0,24).map(period));
  const lead=(messages,hours)=>townLeadMessage(messages,hours);
  assert.equal(lead(day.messages,forecast),snow,'the hazard in this town\'s forecast leads');
  assert.equal(lead([cold,storms,snow],forecast),snow,'snow outranks a temperature change');
  assert.equal(lead([storms,'Much colder air arrives behind a cold front this afternoon.'],forecast),'Much colder air arrives behind a cold front this afternoon.','a sharp local drop matches a colder message');
  const hours=(condition,edit)=>Array.from({length:24},(_,i)=>({d:new Date(now+i*H),t:50,condition,...edit?.(i)}));
  assert.equal(lead(day.messages,hours('Mostly Cloudy')),snow,'a fading threat ranks below another impact');
  const strong='Severe thunderstorms remain possible this afternoon with all hazards possible.';
  assert.equal(lead([snow,strong],hours('Chance T-storms')),strong,'thunder in the forecast matches a storm message');
  assert.equal(lead([strong,'Freezing rain may glaze bridges tonight.'],hours('Freezing Rain Likely')),'Freezing rain may glaze bridges tonight.');
  assert.equal(lead(['A winter storm may bring heavy accumulations.',strong],hours('Thunderstorms')),strong,'a winter storm is not a thunderstorm');
  const tornado='Tornadoes are possible in southeast Illinois.';
  assert.equal(lead([snow,tornado],forecast),tornado,'a tornado message stays first');
  assert.equal(lead(['No snow is expected here.',strong],hours('Snow')),strong,'an all-clear never leads as the hazard');
  // Without a usable hourly forecast the earlier NWS-order rule applies.
  const dry='Dry weather is expected into Friday.';
  assert.equal(lead([dry,strong,snow],[]),strong);
  assert.equal(lead([dry,'Mild afternoons continue.'],[]),dry);
  assert.equal(lead([],forecast),'');
  assert.equal(lead([storms],[]),storms,'a lone low threat is still quoted');
  // A missing hour cannot prove a sharp drop.
  const gap=hours('Cloudy',i=>({t:i?30:50})).filter((h,i)=>i!==1);
  const front2='Much colder air arrives behind the front.';
  assert.equal(lead([strong,front2],gap),strong);
  assert.equal(lead([strong,front2],hours('Cloudy',i=>({t:i?30:50}))),front2);
}
{
  // A message ends when its own stated window does. Null keeps it on top.
  const noon=Date.parse('2026-12-23T17:58:00Z'); // Wed Dec 23, 11:58 AM CST
  const ends=(text,wanted,anchor=noon)=>{const end=nwsMessageEnd(text,anchor);assert.equal(end==null?null:new Date(end).toISOString(),wanted&&new Date(wanted).toISOString(),text);};
  for(const [text,wanted] of [
    ['Storms are possible between 12-4PM today.','2026-12-23T16:00-06:00'],
    ['Storms are possible 12–4 PM today.','2026-12-23T16:00-06:00'],
    ['Storms are possible today, mainly between 2 and 8 PM.','2026-12-23T20:00-06:00'],
    ['Storms are possible from noon to 4 PM.','2026-12-23T16:00-06:00'],
    ['Storms are possible 11-2PM today.','2026-12-23T14:00-06:00'],
    ['Storms are possible 10AM-12PM Thursday.','2026-12-24T12:00-06:00'],
    ['Snow is likely between 6PM-3AM.','2026-12-24T03:00-06:00'],
    ['Snow is likely 9-3AM tonight.','2026-12-24T03:00-06:00'],
    ['Snow is likely 2-5AM tonight.','2026-12-24T05:00-06:00'],
    ['Snow is likely between 6 p.m. and midnight.','2026-12-24T00:00-06:00'],
    ['Snow is likely 6:30 PM to 9:45 PM CST tomorrow.','2026-12-24T21:45-06:00'],
    ['Fog is possible Friday between 4-9 AM.','2026-12-25T09:00-06:00'],
    ['Fog is possible this afternoon, 1-3PM.','2026-12-23T15:00-06:00'],
    ['Gusty winds between 2-5PM this evening.','2026-12-23T17:00-06:00'],
    // Several times or days use the latest end.
    ['Rain 12-4PM today and snow 6-9PM Thursday.','2026-12-24T21:00-06:00'],
    ['Rain 12-4PM today with colder air on Friday.','2026-12-26T00:00-06:00'],
    ['Rain 12-4PM today with snow tonight.','2026-12-24T06:00-06:00'],
    // Open-ended or unclear wording has no end.
    ['Widely subfreezing highs on Thursday will give way to near normal temperatures on Christmas Day and the remainder of the weekend.',null],
    ['Storms 12-4PM today, then rain into Friday.',null],
    ['Snow 6PM-3AM and lingering through the weekend.',null],
    ['Storms are possible after 6PM.',null],
    ['Storms 12-4PM today and again after 6PM.',null],
    ['Storms will develop between 2-6PM today.',null],
    ['Snow begins between 6-9PM tonight.',null],
    ['Snow 6PM-3AM will make the morning commute slick.',null],
    ['Snow 6PM-3AM with 1-2 inches by 9PM.',null],
    ['Storms are possible today.',null],
    ['Accumulations of 1-2 inches and gusts of 30-40 mph today.',null],
    ['Storms between 12-4PM on Dec 26.',null],
    ['Storms between 13-14PM today.',null],
    ['Storms 9-11AM Wednesday.',null], // already over when first written, so perhaps next week
    ['',null]
  ]) ends(text,wanted);
  ends('Snow is likely between 6PM-3AM.','2026-12-25T03:00-06:00',Date.parse('2026-12-24T02:00-06:00'));
  // Daylight saving: March 8 starts at 2 AM CST, November 1 ends at 2 AM CDT.
  ends('Snow between 6PM-3AM.','2026-03-08T08:00Z',Date.parse('2026-03-07T18:00Z'));
  ends('Storms between 12-4PM tomorrow.','2026-03-08T21:00Z',Date.parse('2026-03-07T18:00Z'));
  ends('Snow between 9PM-2:30AM.','2026-03-08T08:30Z',Date.parse('2026-03-07T18:00Z'));
  ends('Rain between 6PM-3AM.','2026-11-01T09:00Z',Date.parse('2026-10-31T17:00Z'));
  ends('Rain between 9PM-1:30AM.','2026-11-01T07:30Z',Date.parse('2026-10-31T17:00Z'));

  // The Dec 23 bulletin. Every reissue and earlier bulletin below is a synthetic copy of it.
  const {product:front}=require('./fixtures/weather/lsx-front-2026-12-23.json');
  const copy=(at,edit=t=>t)=>({...front,issuanceTime:new Date(at).toISOString(),productText:edit(front.productText)});
  const parse=(p,at)=>{const m=afdKeyMessages(p,'LSX',at);assert.equal(m.status,'ready');return m;};
  const row=p=>({issuedAt:Date.parse(p.issuanceTime),product:p});
  const view=(p,older,at)=>{at=Date.parse(at);const m=parse(p,at);Object.assign(m,nwsMessageEnds(m,older));return {...nwsSplitMessages(m,at),need:m.need};};
  const before=copy('2026-12-23T05:00-06:00',t=>t.replace('.KEY MESSAGES','.SYNOPSIS')), first=row(before);
  const [storm,snow,cold]=parse(front,noon).messages;
  assert.deepEqual(view(front,[first],'2026-12-23T15:59-06:00').current,[storm,snow,cold]);
  assert.deepEqual(view(front,[first],'2026-12-23T16:00-06:00').current,[storm,snow,cold],'past only once now is later');
  let seen=view(front,[first],'2026-12-23T16:01-06:00');
  assert.deepEqual([seen.current,seen.earlier],[[snow,cold],[storm]]);
  // Carried forward at 10:59 PM. The storm window had already ended, so no history is needed for it.
  const late=copy('2026-12-23T22:59-06:00');
  for(const older of [[],[{issuedAt:noon}],[{issuedAt:noon,product:null}],[row(front),first]]){
    seen=view(late,older,'2026-12-24T00:21-06:00');
    assert.deepEqual([seen.current,seen.earlier],[[snow,cold],[storm]]);
  }
  assert.equal(areaLeadMessage(seen.current,[]),snow);
  // Reissued after midnight: "today" still means Dec 23.
  const next=copy('2026-12-24T00:30-06:00'), chain=[row(late),row(front),first];
  assert.deepEqual(view(next,chain,'2026-12-24T00:35-06:00').earlier,[storm]);
  assert.deepEqual(view(next,chain,'2026-12-24T02:59-06:00').earlier,[storm]);
  assert.deepEqual(view(next,chain,'2026-12-24T03:01-06:00').earlier,[storm,snow]);
  // One earlier copy is enough to show the window had ended before this bulletin.
  assert.deepEqual(view(next,[row(late),{issuedAt:noon,product:null}],'2026-12-24T03:01-06:00').earlier,[storm]);
  // Missing, unread or capped history keeps the message, even past the date it would guess.
  for(const older of [[],[{...row(late),product:null}],[{...row(late),product:{}}]])
    assert.deepEqual(view(next,older,'2026-12-24T17:00-06:00').earlier,[]);
  const today=Date.parse('2026-12-24T11:00-06:00'), every=h=>Array.from({length:9},(_,i)=>row(copy(today-(i+1)*h*H)));
  assert.deepEqual(view(copy(today),every(1),'2026-12-24T16:01-06:00').earlier,[],'six matching bulletins reach the cap');
  assert.deepEqual(view(copy(today),[row(copy(today-25*H))],'2026-12-24T16:01-06:00').earlier,[],'24-hour cap');
  // Only messages with a readable time ask for history, one bulletin at a time.
  assert.equal(view(next,[{issuedAt:Date.parse(late.issuanceTime)},{issuedAt:noon}],'2026-12-24T00:35-06:00').need,0);
  assert.equal(view(next,[row(late),{issuedAt:noon}],'2026-12-24T00:35-06:00').need,1);
  assert.equal(nwsMessageEnds({...parse(front,noon),messages:[cold]},[{issuedAt:noon-H}]).need,-1);
  // Line wrapping does not make new wording. Each message is matched alone.
  const rewrapped=copy(late.issuanceTime,t=>t.replace(/Banded snow will result/,'Banded\nsnow   will result').replace('There remains a low threat','There is a low threat'));
  assert.deepEqual(view(next,[row(rewrapped),row(front),first],'2026-12-24T03:01-06:00').earlier,[snow],'reworded storm text is dated from its own first bulletin');
  // An earlier section time counts. It can only move the date back.
  const stamped=copy(next.issuanceTime,t=>t.replace('.KEY MESSAGES...\n','.KEY MESSAGES...\nIssued at 1158 AM CST Wed Dec 23 2026\n'));
  assert.deepEqual(view(stamped,[],'2026-12-24T00:35-06:00').earlier,[storm]);
  // The region uses the same rules with its own airports' hours, each read alone.
  const at=(condition,t=50)=>Array.from({length:24},(_,i)=>({d:new Date(now+i*H),t,condition}));
  const strong='Severe thunderstorms are possible.', slick='Snow may cover roads.', front2='Much colder air arrives.';
  assert.equal(areaLeadMessage([strong,slick],[at('Cloudy'),at('Snow')]),slick);
  assert.equal(areaLeadMessage([strong,slick],[[],[]]),strong,'no usable hours keeps NWS order');
  assert.equal(areaLeadMessage([strong,front2],[at('Cloudy',60),at('Cloudy',20)]),strong,'two airports are not a drop');
  assert.equal(areaLeadMessage([],[at('Snow')]),'');
  // December 25, 2026: fire danger this afternoon outranks light rain tomorrow night.
  const fire='Elevated Fire Danger is forecast at times this afternoon along/south of the Missouri River.';
  const wet='The next opportunity for light rain will be Saturday night, mainly along/south of I-44 in MO and I-55 in IL.';
  const mild='With a warmup today temperatures will remain above average into next week.';
  const issued=Date.parse('2026-12-25T10:48-06:00'), flag=(list,when)=>areaFlaggedMessages(list,issued,Date.parse(when));
  assert.deepEqual(flag([wet,mild,fire],'2026-12-25T12:26-06:00'),[fire]);
  assert.deepEqual(flag([wet,mild,fire],'2026-12-25T18:01-06:00'),[],'this afternoon ends at 6 PM');
  const later='Severe thunderstorms are possible Tuesday.';
  assert.deepEqual(flag([later,wet],'2026-12-25T12:26-06:00'),[later],'a serious hazard on a later day still counts');
  // NWS also names the day. An evening bulletin's "Friday" or "tomorrow" is today by Friday noon.
  const thursday=Date.parse('2026-12-24T21:00-06:00'), midday='2026-12-25T12:00-06:00';
  const leads=(text,from,when=midday)=>areaFlaggedMessages([text],from,Date.parse(when)).length;
  assert.equal(leads('Elevated fire danger is expected Friday afternoon.',issued),1);
  assert.equal(leads('Elevated fire danger is expected Friday afternoon.',thursday),1);
  assert.equal(leads('Elevated fire danger is expected tomorrow afternoon.',thursday),1);
  assert.equal(leads('Gusty winds are expected Thursday night into Friday.',thursday),1);
  assert.equal(leads('Elevated fire danger is expected Friday afternoon.',issued,'2026-12-25T18:01-06:00'),0,'over at 6 PM');
  assert.equal(leads('Dense fog is possible Friday morning.',thursday),0,'over at noon');
  assert.equal(leads('Gusty winds are expected tonight.',thursday),0,'tonight was Thursday');
  assert.equal(leads('Elevated fire danger is expected Saturday afternoon.',issued),0);
  assert.equal(leads('Elevated fire danger is expected tomorrow.',issued),0);
  assert.equal(leads('Elevated fire danger is expected next Friday.',issued),0);
  // The town: tornado, then weather in its own forecast, then a hazard NWS flags for today.
  const hazards=list=>nwsTodayHazards(list,issued,Date.parse(midday)), town=(list,hours=at('Cloudy'))=>townLeadMessage(list,hours,hazards(list));
  assert.equal(town([wet,mild,fire]),fire);
  assert.equal(town([later,fire]),fire,'today comes before a serious hazard on a later day');
  assert.equal(town([fire,slick],at('Snow')),slick,'snow in the town forecast comes first');
  assert.equal(town([fire,'Tornadoes are possible Saturday.']),'Tornadoes are possible Saturday.');
  const faint='There remains a low threat for thunderstorms today.';
  assert.equal(town([fire,faint],at('Thunderstorms')),faint,'even a low threat comes first when this town has storms');
  assert.equal(town([wet,later]),townLeadMessage([wet,later],at('Cloudy')),'nothing for today keeps the earlier choice');
  // December 25, 2026, 1:32 PM: "very little chance for hazardous weather" led because of "hazardous".
  const light='Light rainfall is expected (80% chance) Saturday night mainly across southeastern Missouri and southwestern Illinois';
  const good='Confidence is high in temperatures trending warmer than seasonal normals through next week, with very little chance for hazardous weather.';
  assert.equal(town([light,good]),light);
  assert.equal(areaLeadMessage([light,good],[]),light,'the region reads it the same way');
  assert.equal(town([good]),good,'a lone message is still quoted');
  for(const real of ['Hazardous travel is likely Saturday night.','Hazardous weather is possible Sunday, with little chance for relief before Monday.',
    'Heavy snow is possible Saturday, with little chance of sleet.','There is little chance for rain Saturday but severe storms are possible Sunday.'])
    assert.equal(town([light,good,real]),real,real);
  for(const calm of ['There is little to no risk of severe storms today.','Mild weather continues with no hazardous weather expected.','Expect dry weather today with no threat of flooding.']){
    assert.equal(town([light,calm]),light,calm);assert.deepEqual(hazards([calm]),[],calm);
  }
  // One town: a message that places its hazard elsewhere is not about this one.
  const messageElsewhere=new Function(fs.readFileSync('assets/area-outlook.js','utf8')+';return messageElsewhere')();
  const places={lake:['Lake St. Louis, MO (home)',38.797,-90.786],city:['St. Louis, MO',38.627,-90.199],east:['East St. Louis, IL',38.625,-90.151],
    columbia:['Columbia, MO',38.952,-92.334],quincy:['Quincy, IL',39.936,-91.41],farmington:['Farmington, MO',37.781,-90.422],salem:['Salem, IL',38.627,-88.946]};
  const covers=text=>Object.keys(places).filter(k=>{const [name,lat,lon]=places[k];return !messageElsewhere(text,{name,lat,lon});}).join(' ');
  const all=Object.keys(places).join(' ');
  for(const [text,wanted] of [
    [fire,'lake city east columbia farmington salem'],
    ['Fog in southeast Missouri and southwest Illinois this morning.','east farmington'],
    ['Fog in southeastern Missouri into south-central Illinois today.','farmington salem'],
    ['Fog across west-central and southwest Illinois today.','east quincy'],
    ['Fog across east central Missouri today.','lake city'],
    ['Gusty winds in eastern Missouri today.','lake city farmington'],
    ['Fog in Mid-Missouri today.','columbia'],
    ['Fog in Missouri today.','lake city columbia farmington'],
    ['Fog north of I-70 tonight.','lake city east columbia quincy salem'],
    // Each named place is read alone, so one that misses the town cannot hide one that covers it.
    ['Dense fog is expected north of I-70 and in southeast Missouri this morning.','lake city east columbia quincy farmington salem'],
    ['Fog in southeast Missouri and north of I-70 this morning.','lake city east columbia quincy farmington salem'],
    ['Fog north of I-70 and southeast Missouri this morning.','lake city east columbia quincy farmington salem'],
    ['Fog in central Missouri as well as across southwest Illinois today.','east columbia'],
    ['Fog in west-central Illinois today. Gusty winds in southeast Missouri.','quincy farmington'],
    ['Fog north of I-70 in Missouri this morning.','lake city columbia'],
    ['Fog north of I-70 in Missouri and south of I-70 in Illinois today.','lake city east columbia salem'],
    ['Fire danger along and south of the Missouri River today.','lake city east columbia farmington salem'],
    ['Fog in the St. Louis metro today.',all],
    ['Fog along the Missouri River today.',all],
    ['Fog today.',all]
  ]) assert.equal(covers(text),wanted,text);
  assert.equal(messageElsewhere('Fog in central Missouri today.',{name:'My location',lat:38.8,lon:-90.8}),true,'a device location has no state in its name');
  assert.equal(messageElsewhere('Fog in central Missouri today.',null),false);
  assert.deepEqual(flag(['The severe threat is low today.','No snow is expected today.'],'2026-12-25T12:26-06:00'),[]);
}
console.log('PASS authentic carried-forward messages; section/product clocks; bullet formats and order; missing, malformed, stale and office mismatch; current local forecast fallback');
