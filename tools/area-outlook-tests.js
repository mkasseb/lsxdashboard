'use strict';
const assert=require('node:assert/strict');
const {config}=require('./weather-stress-tests');
const {deskSites}=require('./area-desk-tests');
const now=Date.parse('2026-12-21T21:00:00Z');
const box=(x,y,w,h)=>[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]];
const outside={dn:5,coordinates:box(-96,37,1,1)};
const none={1:[outside],2:[outside],3:[outside]};
const slight={dn:4,coordinates:box(-89.10,38.5,.3,.3)};
const marginal={dn:3,coordinates:box(-92.4,38.5,.4,.45)};
const areaSpc={...none,2:[marginal],3:[outside,slight]};
const metro=['38.66,-90.65','38.93,-90.43','38.57,-90.16','38.89,-90.05','38.54,-89.84']
  .map((point,i)=>({point,station:['KSUS','KSET','KCPS','KALN','KBLV'][i],grid:(30+i)+',25'}));
const sites=[...deskSites,...metro].map(s=>({...s,temp:57,next:62,pop:5,condition:'Clear',outlook:'Sunny',ahead:{}}));

module.exports=async function checkOutlook(start){
  const c=config('area guidance',{search:'?desk=1',now,areaSpc,deskSites:sites,timezone:'Asia/Tokyo'});
  const s=await start(c,390),p=s.page;
  const done=()=>p.waitForFunction(()=>!document.querySelector('#areaNext').textContent.includes('Checking')&&
    !document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
  const update=async changes=>{
    s.change({...c,...changes});
    await p.evaluate(()=>AreaDesk.refresh(true));
    await done();
  };
  try{
    await done();
    const hero=p.locator('#areaNext'), days=p.locator('#areaRiskDays li'), timing=p.locator('#areaTiming');
    assert.match(await hero.innerText(),/Severe storms possible Wednesday · Salem[\s\S]*Slight risk \(2\/5\)/);
    assert.match(await days.nth(1).innerText(),/Marginal 1\/5 · Columbia, Jefferson City/);
    assert.doesNotMatch(await days.nth(2).innerText(),/Enhanced|St. Louis/);
    assert.match(await p.innerText('#areaAlerts'),/No active NWS alerts[\s\S]*Severe storms possible Wednesday/);
    assert(await p.evaluate(()=>!activeState.active&&!document.querySelector('#areaReadings').open));
    await p.click('#areaReadings summary');
    await update({areaSpc:none});
    assert(await p.isVisible('#areaSites'));
    assert.equal(await p.locator('.area-future').count(),0);
    assert.equal(await days.filter({hasText:'No elevated severe risk'}).count(),3);
    assert(await p.isVisible('#areaTeaser'));
    await update({areaSpc:{1:[{...slight,stale:true}],2:[]}});
    assert.equal(await days.filter({hasText:'Unavailable'}).count(),3);
    assert.match(await hero.innerText(),/Incomplete data · SPC/);
    assert.doesNotMatch(await p.innerText('#areaAhead'),/No elevated|Slight/);
    const front=sites.map(x=>({...x,ahead:{front:x.station==='KSTL',peak:x.station==='KFAM'?30:x.station==='KCOU'?36:null}}));
    await update({areaSpc:none,deskSites:front});
    assert.match(await hero.innerText(),/St. Louis · 50° Mon 3 PM → 20° Tue 3 AM/);
    assert.match(await timing.innerText(),/Gusts 37 mph[\s\S]*Wind chill 4°/);
    assert.match(await timing.innerText(),/Columbia\s+Rain 85% Wed 3 AM/);
    assert.match(await timing.innerText(),/Farmington\s+Rain 85% Tue 9 PM/);
    await update({areaSpc:none,deskSites:front.map(x=>({...x,ahead:{...x.ahead,stale:true}}))});
    assert.match(await hero.innerText(),/Incomplete data · local forecasts/);
    assert.doesNotMatch(await timing.innerText(),/50°|Rain 85%|Wind chill/);
    await p.click('#townButton');
    assert(await p.isHidden('#areaAhead'));
    assert.deepEqual(s.errors,[]);
    console.log('PASS regional SPC intersections, independent alert status, partial feeds and local 72-hour changes');
  }finally{await s.context.close();}
};
