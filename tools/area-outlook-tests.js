'use strict';
const assert=require('node:assert/strict');
const {config}=require('./weather-stress-tests');
const {deskSites}=require('./area-desk-tests');
const now=Date.parse('2026-12-21T21:00:00Z');
const box=(x,y,w,h)=>[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]];
const outside={dn:5,coordinates:box(-96,37,1,1)};
const none={1:[outside],2:[outside],3:[outside]};
const slight={dn:4,coordinates:box(-89.10,38.5,.3,.3)};
const marginal={dn:3,coordinates:box(-92.4,38.5,.4,.5)};
const areaSpc={...none,2:[marginal],3:[outside,slight]};
const metro=['38.66,-90.65','38.93,-90.43','38.57,-90.16','38.89,-90.05','38.54,-89.84']
  .map((point,i)=>({point,station:['KSUS','KSET','KCPS','KALN','KBLV'][i],grid:(30+i)+',25'}));
const sites=[...deskSites,...metro].map(s=>({...s,temp:57,next:62,pop:5,condition:'Clear',outlook:'Sunny',ahead:{}}));

module.exports=async function checkOutlook(start){
  const c=config('area guidance',{search:'',now,areaSpc,deskSites:sites,timezone:'Asia/Tokyo'});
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
    assert.match(await hero.innerText(),/Severe storms possible Wednesday · parts of south-central Illinois[\s\S]*Slight risk \(2\/5\), including Salem, IL/);
    assert.match(await days.nth(1).innerText(),/Marginal 1\/5 · Parts of central Missouri, including Columbia and Jefferson City/);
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
    assert.match(await timing.innerText(),/37 mph\s+Tue 2 AM\s+4°\s+Tue 3 AM/);
    assert.match(await timing.innerText(),/Columbia\s+85%\s+Wed 3 AM/);
    assert.match(await timing.innerText(),/Farmington\s+85%\s+Tue 9 PM/);
    await update({areaSpc:none,deskSites:front.map(x=>({...x,ahead:{...x.ahead,stale:true}}))});
    assert.match(await hero.innerText(),/Incomplete data · local forecasts/);
    assert.doesNotMatch(await timing.innerText(),/50°|85%|4°/);
    await p.click('#townButton');
    assert(await p.isHidden('#areaAhead'));
    // Every reference town must be inside the LSX boundary, or the headline could name another office's area.
    assert.deepEqual(await p.evaluate(()=>OUTLOOK_REGIONS.flatMap(r=>r.towns)
      .filter(t=>!ptInRing(t.lon,t.lat,LsxBoundary.ring)).map(t=>t.name)),[]);
    // An outlook covering several towns names the region and more than one of them.
    await p.click('#areaButton');
    const wide={dn:4,coordinates:box(-89.70,38.55,.9,.75)}, around={dn:3,coordinates:box(-90.18,38.3,1.6,1.1)};
    await update({areaSpc:{...none,3:[around,wide]}});
    assert.match(await hero.innerText(),/parts of south-central Illinois[\s\S]*including Vandalia, Hillsboro and Salem, IL/);
    assert.match(await days.nth(2).innerText(),/Slight 2\/5[\s\S]*Marginal 1\/5 · Parts of [\s\S]*Metro East/);
    await update({areaSpc:{...none,2:[{dn:3,coordinates:box(-94,36,7,6)}]}});
    assert.match(await hero.innerText(),/Tuesday · most of the St. Louis forecast area/);
    // A cold front must not lead while the severe outlook is still on its way, or after it fails.
    const cold=sites.map(x=>({...x,ahead:{front:true}}));
    const slow=await start(config('slow severe outlook',{search:'',now,deskSites:cold,areaSpc,skipWait:true,holdSpc:true,
      afdText:'AFDLSX\nNational Weather Service St Louis MO\n.KEY MESSAGES...\n\n- Tornadoes are possible Wednesday afternoon.\n\n&&\n.SHORT TERM...\nSynthetic discussion.'}),390);
    try{
      const q=slow.page;
      await q.waitForFunction(()=>/→/.test(document.querySelector('#areaTiming').textContent)&&
        /Tornadoes/.test(document.querySelector('#areaTeaser').textContent));
      assert.doesNotMatch(await q.innerText('#areaNext'),/→|layers/);
      assert(await q.isVisible('#areaTeaser'));
      slow.releaseSpc();
      await q.waitForFunction(()=>/Severe storms possible Wednesday/.test(document.querySelector('#areaNext').textContent));
      assert(await q.isHidden('#areaTeaser'));
      assert.deepEqual(slow.errors,[]);
    }finally{await slow.context.close();}
    // One dropped request must not hide the day with the highest risk.
    let drops=0;
    await s.context.route(u=>/\/17\/query/.test(u.pathname),route=>drops++?route.fallback():route.abort());
    await update({areaSpc});
    assert.equal(drops,2);
    assert.match(await hero.innerText(),/Wednesday · parts of south-central Illinois/);
    // SPC publishes the coming day overnight, before it takes effect at 6 AM CST.
    const night=Date.parse('2026-12-23T08:45:00Z'), early=list=>list.map(x=>({...x,early:true}));
    const overnight=await start(config('overnight severe outlook',{search:'',now:night,deskSites:sites,
      areaSpc:{1:early([outside,slight]),2:[outside,slight],3:[outside]}}),390);
    try{
      const q=overnight.page, list=q.locator('#areaRiskDays li');
      await q.waitForFunction(()=>/Severe storms possible today/.test(document.querySelector('#areaNext').textContent)&&
        !document.querySelector('#areaNext').textContent.includes('Checking'));
      assert.match(await list.first().innerText(),/Day 1 · Wednesday[\s\S]*Slight 2\/5/);
      assert.match(await q.innerText('#areaAlerts'),/Severe storms possible today/);
      assert.match(await list.nth(1).innerText(),/Unavailable/,'the old Day 2 repeats Wednesday');
      assert.match(await list.nth(2).innerText(),/Thursday/);
      overnight.change({...config('overnight severe outlook',{search:'',now:night,deskSites:sites,
        areaSpc:{1:early([outside,slight]),2:early([outside,marginal]),3:early([outside])}})});
      await q.evaluate(()=>AreaDesk.refresh(true));
      await q.waitForFunction(()=>/Friday/.test(document.querySelector('#areaRiskDays').textContent));
      assert.match(await q.innerText('#areaRiskDays'),/Wednesday[\s\S]*Slight[\s\S]*Thursday[\s\S]*Marginal[\s\S]*Friday/);
      assert.deepEqual(overnight.errors,[]);
    }finally{await overnight.context.close();}
    // Each daytime update is out before it takes effect. The new Day 1 must lead at once.
    await update({areaSpc:{...none,1:[outside,slight].map(x=>({...x,pending:true}))}});
    assert.match(await hero.innerText(),/Severe storms possible today · parts of south-central Illinois/);
    assert.match(await days.first().innerText(),/Day 1[\s\S]*Slight 2\/5/);
    assert.doesNotMatch(await hero.innerText(),/Incomplete data/);
    // Wind chill is undefined in calm air. Bitter cold must not read as above 20°.
    await update({areaSpc:none,deskSites:sites.map(x=>({...x,ahead:{calmCold:true}}))});
    assert.doesNotMatch(await timing.innerText(),/Above 20°/);
    assert.match(await hero.innerText(),/Feels like 0°/);
    // A slight chance is not a headline. A real chance is.
    const storms=storm=>sites.map(x=>({...x,ahead:{storm}}));
    await update({areaSpc:none,deskSites:storms(20)});
    assert.doesNotMatch(await hero.innerText(),/Thunderstorms/);
    assert.match(await timing.innerText(),/None likely/);
    await update({areaSpc:none,deskSites:storms(40)});
    assert.match(await hero.innerText(),/Thunderstorms possible/);
    assert.match(await timing.innerText(),/Storms possible\s+from Tue 1 AM/);
    for(const width of [320,390,768,1366]){
      await p.setViewportSize({width,height:844});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
        [...document.querySelectorAll('#areaAhead td b')].every(b=>b.scrollWidth<=b.closest('td').clientWidth+1)),'72-hour grid fits at '+width);
    }
    assert.deepEqual(s.errors,[]);
    console.log('PASS regional SPC intersections, independent alert status, partial feeds and local 72-hour changes');
  }finally{await s.context.close();}
};
