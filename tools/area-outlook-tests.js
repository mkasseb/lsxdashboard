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

/* December 25, 2026: a clear Friday led with "Columbia · Feels like 20° Sun 7 AM". The metro page now
   answers for St. Louis, and only a hazard takes the headline or the amber. */
async function checkCallout(start){
  const noon=Date.parse('2026-12-25T18:00:00Z'), H=3600000;
  // The first hour is noon on Friday, so hour 3 is the warmest and hour 15 the coldest of a normal day.
  const day=(high,low)=>i=>Math.round((high+low)/2+(high-low)/2*Math.cos((i-3)/12*Math.PI));
  const mild=day(47,30), calm=i=>({temp:mild(i)});
  const place=hours=>sites.map(x=>({...x,ahead:{hours:Array.from({length:168},(_,i)=>(hours[x.station]||calm)(i))}}));
  const bulletin=(...lines)=>'AFDLSX\nNational Weather Service St Louis MO\n.KEY MESSAGES...\n\n'+lines.map(l=>'- '+l).join('\n\n')+
    '\n\n&&\n.SHORT TERM...\nSynthetic discussion.\n&&';
  const quiet='With a warmup today temperatures will remain above average into next week.';
  const fire='Elevated Fire Danger is forecast at times this afternoon along/south of the Missouri River.';
  const c=config('metro callout',{search:'',now:noon,areaSpc:none,deskSites:place({}),afdText:bulletin(quiet),maps:true});
  const s=await start(c,390),p=s.page, hero=p.locator('#areaNext'), teaser=p.locator('#areaTeaser');
  const load=async(hours,extra={})=>{
    s.change({...c,deskSites:place(hours),...extra});
    await p.evaluate(()=>Promise.all([AreaDesk.refresh(true),loadAFD()]));
    await p.waitForFunction(()=>!document.querySelector('#areaNext').textContent.includes('Checking')&&
      !document.querySelector('#areaDataNote').textContent.startsWith('Checking'));
  };
  const tone=()=>hero.getAttribute('data-tone');
  const amber=q=>p.evaluate(q=>{const e=document.querySelector(q),probe=document.createElement('i');e.append(probe);
    probe.style.color='var(--lead,var(--amber))';const same=getComputedStyle(probe).color===getComputedStyle(e).color;probe.remove();return same;},q);
  try{
    // A quiet day names the last dry day, in ordinary text. A normal night is not a front.
    await load({});
    assert.match(await hero.innerText(),/^Dry through Monday\s+St\. Louis: 30° to 47° over the next three days\.$/);
    assert.equal(await tone(),'calm');
    assert.match(await p.innerText('#areaTiming'),/47° → 30°/,'the table still lists the overnight fall');
    for(const theme of ['light','dark']){
      await p.evaluate(t=>applyTheme(t),theme);
      assert.equal(await amber('#areaNext strong'),false,'calm text is not amber in '+theme);
    }
    // The 72 hours end at noon on Monday. Rain that afternoon must not hide behind "Dry through Monday".
    await load({KSTL:i=>({temp:mild(i),pop:i===76?60:5,text:i===76?'Rain Likely':'Clear'})});
    assert.match(await hero.innerText(),/^Dry through Sunday/);
    // Two airports away, 20° is only a table entry. Bitter cold leads from any place.
    await load({KCOU:i=>({temp:day(40,20)(i)})});
    assert.match(await hero.innerText(),/^Dry through Monday/);
    assert.match(await p.innerText('#areaTiming'),/20°\s+Sat 2 AM/);
    await load({KCOU:i=>({temp:day(25,5)(i)})});
    assert.match(await hero.innerText(),/^Dry through Monday/,'5° leads only for St. Louis');
    await load({KUIN:i=>({temp:day(16,0)(i)})});
    assert.match(await hero.innerText(),/^Quincy · Feels like 0° Sat 2 AM/);
    assert.equal(await tone(),'hazard');
    for(const theme of ['light','dark']){
      await p.evaluate(t=>applyTheme(t),theme);
      assert.equal(await amber('#areaNext strong'),true,'a hazard is amber in '+theme);
    }
    await load({KSTL:i=>({temp:day(24,10)(i)})});
    assert.match(await hero.innerText(),/^St\. Louis · Feels like 10° Sat 2 AM/);
    await load({KSTL:i=>({temp:day(25,11)(i)})});
    assert.match(await hero.innerText(),/^Dry through Monday/,'11° is not a headline');
    // A fall that lasts into the next afternoon is a front.
    const front=i=>({temp:i<=3?mild(i):Math.max(30,47-(i-3)*2)});
    await load({KSTL:front});
    assert.match(await hero.innerText(),/^St\. Louis · 47° Fri 3 PM → 30° Sat 12 AM/);
    await load({KCOU:front});
    assert.match(await hero.innerText(),/^Dry through Monday/,'a modest front elsewhere stays in the table');
    // The front counts even when an ordinary night has the larger fall.
    const hidden=i=>({temp:i<27?day(60,38)(i):Math.max(42,60-(i-27)*2)});
    await load({KSTL:hidden});
    assert.match(await hero.innerText(),/^St\. Louis · 60° Sat 3 PM → 42° Sun 12 AM/);
    // The forecast ends before the next afternoon: a big swing like the nights before it is not a front.
    const swings=i=>({temp:i<39?day(70,42)(i):day(74,42)(i)});
    await load({KSTL:swings,KCOU:swings});
    assert.match(await hero.innerText(),/^Dry through Monday/);
    await load({KCOU:i=>({temp:i<51?mild(i):Math.max(15,47-(i-51)*3)})});
    assert.match(await hero.innerText(),/^Columbia · 47° Sun 3 PM → 15° Mon 2 AM/,'a big late front still leads');
    // An NWS hazard for today leads in its own words, with the next rain under it, until the period ends.
    const wet=i=>({temp:mild(i),pop:i===30?40:5,text:i===30?'Chance Rain':'Clear'});
    await load({KSTL:wet},{afdText:bulletin(quiet,fire)});
    assert.equal((await hero.innerText()).trim(),'','one lead at a time');
    assert.equal(await teaser.locator('span').innerText(),fire);
    assert.match(await teaser.innerText(),/Next: Chance of rain Sat 6 PM/);
    assert.equal(await teaser.getAttribute('data-tone'),'hazard');
    // On a phone the radar, its Loop button and its legend stay above the bottom bar under that message.
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(()=>document.fonts.ready);
    await p.waitForFunction(()=>['radar','radarPlay','rsLegend'].every(id=>{
      const rect=document.getElementById(id).getBoundingClientRect();
      return rect.height>0&&rect.bottom<=document.getElementById('jumpNav').getBoundingClientRect().top;
    }));
    const evening=noon+6*H+5*60000;
    await p.clock.setSystemTime(new Date(evening));
    await load({KSTL:i=>wet(i+6)},{now:evening,afdText:bulletin(quiet,fire)});
    assert.match(await hero.innerText(),/^Chance of rain Sat 6 PM\s+Peaks at 40% in St\. Louis/);
    assert.equal(await tone(),'calm');
    assert(await teaser.isHidden());
    await p.clock.setSystemTime(new Date(noon));
    // "Dry" never replaces an NWS message about rain. That message is not a hazard, so it is not amber.
    await load({},{afdText:bulletin('Light rain is possible in southeast Missouri on Sunday.')});
    assert.match(await teaser.innerText(),/Light rain is possible/);
    assert.equal(await teaser.getAttribute('data-tone'),'calm');
    // The quiet line names the kind of weather that is forecast.
    const slight=(pop,text)=>i=>({temp:mild(i),pop:i===30?pop:5,text:i===30?text:'Clear'});
    await load({KSTL:slight(25,'Slight Chance Rain Showers')});
    assert.match(await hero.innerText(),/^Slight chance of rain Sat 6 PM/);
    await load({KSTL:slight(25,'Slight Chance Light Snow')});
    assert.match(await hero.innerText(),/^Slight chance of precipitation Sat 6 PM/);
    await load({KSTL:slight(15,'Slight Chance Light Snow')});
    assert.match(await hero.innerText(),/^Slight chance of precipitation Sat 6 PM/);
    // Switching scope changes whose forecast leads, from the hours already loaded.
    await load({KCOU:i=>({temp:day(25,5)(i)}),KFAM:slight(25,'Slight Chance Rain Showers')});
    assert.match(await hero.innerText(),/^Dry through Monday/);
    const changed=await p.evaluate(()=>{const before=document.querySelector('#areaNext strong').textContent;
      document.querySelector('#areaSwitch').click();return [before,document.querySelector('#areaNext strong').textContent];});
    assert.deepEqual(changed,['Dry through Monday','Columbia · Feels like 5° Sat 2 AM']);
    await load({KFAM:slight(25,'Slight Chance Rain Showers')});
    assert.match(await hero.innerText(),/^Slight chance of rain Sat 6 PM\s+Farmington/,'the wider region is not dry when one place is not');
    assert.equal(await p.evaluate(()=>{document.querySelector('#areaSwitch').click();
      return document.querySelector('#areaNext strong').textContent;}),'Dry through Monday');
    assert.deepEqual(s.errors,[]);
    console.log('PASS metro callout order, fronts, wording and tone');
  }finally{await s.context.close();}
}

module.exports=async function checkOutlook(start){
  await checkCallout(start);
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
module.exports.checkCallout=checkCallout;
