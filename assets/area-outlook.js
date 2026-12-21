/* Regional guidance uses fixed NWS airport grids and whole SPC products.
   No selected-town data or alert state is written here. */
function createAreaOutlook(sites,places,coverage,renderAlerts){
  "use strict";
  const get=id=>document.getElementById(id), hour=3600000;
  const when=t=>weatherTime(t,{weekday:"short",hour:"numeric"});
  const weekday=t=>weatherTime(t,{weekday:"long"});
  // Before the 12 UTC rollover, Day 1 can still be yesterday's outlook.
  const dayLabel=(period,now)=>weatherParts(period.start).key<weatherParts(now).key?
    "through "+when(period.end):weekday(period.start);
  const outlooks=[1,2,3].map(day=>({day}));
  let loading=false, nextCheck=0, fallback="", lastRender="";
  const fresh=(issued,now)=>WeatherContracts.sourceState(issued,now,WeatherContracts.policy.localForecastAge).state==="ready";

  // Query the complete product: an empty spatial query cannot prove its vintage.
  async function categorical(day){
    const layer=RISK_LAYERS.spc[day-1];
    const data=await getJSON(SPC_URL+layer+"/query?where=1%3D1&outFields=dn,valid,expire,issue&outSR=4326&f=geojson");
    if(data?.error||data?.exceededTransferLimit||data?.properties?.exceededTransferLimit||
       !Array.isArray(data?.features)||!data.features.length) return null;
    const now=Date.now(), hits=new Map();
    let period, level=-1;
    for(const f of data.features){
      const p=f?.properties, current=p&&spcOutlookPeriod(p,day,now);
      if(!current||day===3&&current.start!==current.end-24*hour||
        period&&(period.start!==current.start||period.issue!==current.issue)) return null;
      period=current;
      const risk=spcRisk(p.dn);
      if(!Number.isInteger(p.dn)||risk.lvl==null||!f.geometry) return null;
      const match=coverage(f);
      if(match==null) return null;
      if(!match) continue;
      level=Math.max(level,risk.lvl);
      if(risk.lvl>0) for(const site of places){
        if(ptInRing(site.lon,site.lat,LsxBoundary.ring)&&ptInGeometry(site.lon,site.lat,f.geometry))
          hits.set(site.name,Math.max(risk.lvl,hits.get(site.name)||0));
      }
    }
    const names=places.filter(s=>hits.get(s.name)===level).map(s=>s.name);
    const where=names.length?names.slice(0,3).join(", ")+(names.length>3?" and "+(names.length-3)+" more sites":""):"parts of the LSX area";
    return {period,product:data.features[0].properties,level,where,lambert:hits.get("St. Louis"),checked:now};
  }
  function currentRisks(now){
    return outlooks.map(({day,value})=>{
      if(!value||now<value.checked||now-value.checked>=hour||!spcOutlookPeriod(value.product,day,now)) return null;
      return value;
    });
  }
  const strongest=risks=>risks.filter(r=>r?.level>0).sort((a,b)=>b.level-a.level)[0];
  function context(now){
    const peak=strongest(currentRisks(now));
    return peak?"Severe storms possible "+dayLabel(peak.period,now):"";
  }

  async function loadSite(s){
    const url=await s.grid().catch(()=>null);
    if(!url){s.hours=s.gusts=null;return;}
    // Wind gusts come from the grid, never from the top of a sustained wind range.
    await Promise.all([
      getJSON(url+"/forecast/hourly",HEADERS).then(data=>{
        const d=WeatherContracts.forecast(data,Date.now())?.properties;
        s.hours=d?{issued:d.updateTime||d.updated||d.generatedAt,periods:d.periods}:null;
      }).catch(()=>{s.hours=null;}),
      getJSON(url,HEADERS).then(data=>{
        const d=data.properties;
        s.gusts={issued:d.updateTime,values:gridSeries(d.windGust,"wind")};
      }).catch(()=>{s.gusts=null;})
    ]);
  }
  function summarize(s,now,add){
    const start=Math.floor(now/hour)*hour;
    const periods=fresh(s.hours?.issued,now)?forecastWindowHours(s.hours.periods,72,now):[];
    const gusts=fresh(s.gusts?.issued,now)?s.gusts.values:[];
    const rows=[], parts=[];
    let peak, cold, drop, gust, storm, winter, wind;
    for(const p of periods){
      const t=Date.parse(p.startTime), temp=p.temperature;
      if((t-start)%hour||Date.parse(p.endTime)!==t+hour||rows.at(-1)?.t===t) continue;
      const pop=precipChance(p.probabilityOfPrecipitation);
      const mph=/mph/i.test(p.windSpeed)?parseMph(p.windSpeed):null;
      const chill=windChillF(temp,mph), g=gridGustAt(gusts,t);
      if(chill!=null&&chill<=20&&(!cold||chill<cold.value)) cold={t,value:chill};
      if(g!=null&&g>=30&&(!gust||g>gust.value)) gust={t,value:Math.round(g)};
      if(mph>=25&&(!wind||mph>wind.value)) wind={t,value:mph};
      if(!storm&&/thunder|\bt-?storm/i.test(p.shortForecast)) storm=t;
      if(!winter&&/snow|sleet|freezing rain|wintry/i.test(p.shortForecast)) winter=t;
      if(pop!=null&&(!peak||pop>peak.pop)) peak={t,pop,text:p.shortForecast};
      // Compare only contiguous hours. A missing interval cannot establish a front.
      for(let i=rows.length-1;i>=0&&rows.length-i<=12;i--){
        const earlier=rows[i], delta=earlier.temp-temp;
        if(t-earlier.t!==(rows.length-i)*hour) break;
        if(delta>=15&&(!drop||delta>drop.delta)) drop={from:earlier,t,temp,delta};
      }
      rows.push({t,temp,pop,g,mph});
    }
    const offer=(score,t,text,action,magnitude=0)=>add({score,t,magnitude,text:s.name+" · "+text,action});
    if(peak&&peak.pop>=30){
      const kind=/snow|sleet|wintry|freezing/i.test(peak.text)?"Precipitation":/rain|shower|drizzle/i.test(peak.text)?"Rain":"Precipitation";
      const line=kind+" "+peak.pop+"% "+when(peak.t);
      parts.push(line);
      offer(peak.pop>=60?35:20,peak.t,line,"Check timing before outdoor plans.",peak.pop);
    }
    for(const [t,label,score,action] of [[storm,"Thunderstorms",72,"Plan an indoor backup."],
      [winter,"Wintry precipitation",76,"Check road conditions before travel."]]){
      if(!t) continue;
      const line=label+" possible "+when(t);
      parts.push(line);
      offer(score,t,line,action);
    }
    if(drop){
      const line=drop.from.temp+"° "+when(drop.from.t)+" → "+drop.temp+"° "+when(drop.t);
      parts.push(line);
      offer(drop.delta>=25?79:55,drop.from.t,line,"Bring extra layers for the temperature drop.",drop.delta);
    }
    if(gust||wind){
      const w=gust||wind, line=(gust?"Gusts ":"Wind ")+w.value+" mph "+when(w.t);
      parts.push(line);
      offer(w.value>=50?90:64,w.t,line,"Secure loose outdoor items.",w.value);
    }
    if(cold){
      const line="Wind chill "+cold.value+"° "+when(cold.t);
      parts.push(line);
      offer(cold.value<=0?91:58,cold.t,line,"Cover exposed skin outdoors.",-cold.value);
    }
    const gaps=[];
    if(rows.length<72) gaps.push("hourly");
    if(rows.some(h=>h.pop==null)) gaps.push("precipitation");
    if(rows.some(h=>h.mph==null)) gaps.push("wind");
    if(!gusts.length||rows.some(h=>h.g==null)) gaps.push("gusts");
    if(!parts.length&&rows.length){
      if(peak) parts.push("Precipitation up to "+peak.pop+"%");
      const temps=rows.map(h=>h.temp);
      parts.push(Math.min(...temps)+"–"+Math.max(...temps)+"°");
    }
    if(gaps.length) parts.push("Incomplete data · "+gaps.join(", "));
    return {text:parts.join(" · "),partial:!!gaps.length};
  }

  function paint(message=fallback){
    fallback=message;
    const now=Date.now(), risks=currentRisks(now), peak=strongest(risks);
    const key=[Math.floor(now/hour),message,loading,...risks.map(r=>!!r),
      ...sites.flatMap(s=>[fresh(s.hours?.issued,now),fresh(s.gusts?.issued,now)])].join("|");
    if(key===lastRender) return;
    lastRender=key;
    const candidates=[], labels=["General thunderstorms","Marginal","Slight","Enhanced","Moderate","High"];
    if(peak){
      const t=peak.period.start;
      candidates.push({score:peak.level>=2?100:80,t,magnitude:peak.level,text:"Severe storms possible "+dayLabel(peak.period,now)+" · "+peak.where,
        action:labels[peak.level]+" risk ("+peak.level+"/5). Review your shelter plan and check updates."});
    }
    const missing=[];
    const days=risks.map((r,i)=>{
      const title="Day "+(i+1);
      if(!r) return "<li><b>"+title+"</b> "+(loading?"Checking…":"Unavailable")+"</li>";
      const secondary=r.lambert&&r.lambert<r.level?" · "+labels[r.lambert]+" at St. Louis":"";
      const detail=r.level>0?labels[r.level]+" "+r.level+"/5 · "+r.where+secondary:
        r.level===0?labels[0]:"No elevated severe risk";
      return '<li data-level="'+r.level+'"><b>'+title+" · "+dayLabel(r.period,now)+"</b> "+esc(detail)+"</li>";
    });
    const rows=sites.map(s=>{
      const row=summarize(s,now,c=>candidates.push(c));
      if(row.partial) missing.push(s.name);
      return "<li><b>"+esc(s.name)+"</b> "+esc(row.text)+"</li>";
    });
    const lead=candidates.sort((a,b)=>b.score-a.score||b.magnitude-a.magnitude||a.t-b.t)[0];
    const status=[];
    if(risks.includes(null)) status.push("SPC outlook");
    if(missing.length) status.push("local forecasts");
    const note=loading?"Checking 72-hour outlook…":status.length?"Incomplete data · "+status.join(" and "):"";
    const hero=get("areaNext");
    hero.hidden=!lead&&!note&&!!message;
    hero.innerHTML=(lead?'<strong>'+esc(lead.text)+'</strong><span>'+esc(lead.action)+'</span>':
      !message&&!loading?'<strong>Check the 72-hour outlook by place</strong>':"")+
      (note?'<small>'+esc(note)+'</small>':"");
    get("areaTeaser").hidden=!!lead||!message;
    get("areaRiskDays").innerHTML=days.join("");
    get("areaTiming").innerHTML=rows.join("");
  }

  async function refresh(force){
    const now=Date.now();
    if(loading||!force&&now<nextCheck) return;
    loading=true;
    nextCheck=now+30*60000;
    paint();
    // Publish the severe outlook even if a forecast grid times out.
    const risk=discoverSpcLayers().then(()=>{
      if(!RISK_READY.spc) throw new Error("No categorical layers");
      return Promise.all(outlooks.map(async row=>{
        row.value=await categorical(row.day).catch(()=>null);
      }));
    }).catch(()=>{for(const row of outlooks) row.value=null;}).finally(()=>{
      lastRender="";
      paint();
      renderAlerts();
    });
    await Promise.allSettled([risk,...sites.map(loadSite)]);
    loading=false;
    lastRender="";
    paint();
    renderAlerts();
  }
  return {refresh,paint,context};
}
