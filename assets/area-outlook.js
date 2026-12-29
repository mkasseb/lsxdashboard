/* Regional guidance uses fixed NWS airport grids and whole SPC products.
   No selected-town data or alert state is written here. */
/* Towns inside the LSX boundary, grouped by the names NWS St. Louis uses. An outlook can cover
   a dozen counties, and naming the one airport inside it told everyone else they were clear.
   Each region lists its best-known towns first because the summary only names a few. */
const OUTLOOK_REGIONS=[
  ["the St. Louis metro",[["St. Louis",38.627,-90.199],["St. Charles",38.784,-90.481],["Chesterfield",38.663,-90.577],["Festus",38.221,-90.396]]],
  ["the Metro East",[["Belleville",38.520,-89.984],["Edwardsville",38.811,-89.953],["Alton",38.891,-90.184],["Waterloo",38.336,-90.150]]],
  ["south-central Illinois",[["Vandalia",38.961,-89.094],["Hillsboro",39.161,-89.495],["Salem, IL",38.627,-88.946],["Greenville",38.892,-89.413],
    ["Centralia",38.525,-89.133],["Litchfield",39.175,-89.654],["Carlinville",39.280,-89.882],["Carlyle",38.610,-89.373],["Nashville, IL",38.344,-89.381]]],
  ["southwest Illinois",[["Sparta",38.123,-89.702],["Chester",37.914,-89.822]]],
  ["west-central Illinois",[["Quincy",39.936,-91.410],["Pittsfield",39.608,-90.805],["Mount Sterling",39.987,-90.764],["Carrollton",39.302,-90.407],["Jerseyville",39.120,-90.328]]],
  ["northeast Missouri",[["Hannibal",39.708,-91.358],["Canton",40.125,-91.525],["Edina",40.167,-92.173],["Shelbina",39.694,-92.043],["Bowling Green",39.342,-91.195]]],
  ["central Missouri",[["Columbia",38.952,-92.334],["Jefferson City",38.577,-92.174],["Mexico, MO",39.170,-91.883],["Fulton",38.847,-91.948],["California, MO",38.628,-92.567]]],
  ["east-central Missouri",[["Hermann",38.704,-91.437],["Warrenton",38.811,-91.141],["Union",38.450,-91.008],["Troy",38.979,-90.981],["Montgomery City",38.978,-91.505]]],
  ["southeast Missouri",[["Farmington",37.781,-90.422],["Potosi",37.936,-90.788],["Cuba, MO",38.063,-91.404],["Fredericktown",37.560,-90.294],["Ironton",37.597,-90.627],["Ste. Genevieve",37.981,-90.042]]]
].map(([name,towns])=>({name,towns:towns.map(([town,lat,lon])=>({name:town,lat,lon}))}));
const listWords=a=>a.length<3?a.join(" and "):a.slice(0,-1).join(", ")+" and "+a.at(-1);
/* Describe the towns at exactly this risk level. A region is only "parts of" when some of its
   towns sit below the level, so a small corner never reads as the whole region, or the reverse. */
function describeOutlookArea(levels,level){
  const regions=OUTLOOK_REGIONS.map(({name,towns})=>({name,
    hits:towns.filter(t=>levels.get(t.name)===level).map(t=>t.name),
    partial:towns.some(t=>(levels.get(t.name)||0)<level)})).filter(x=>x.hits.length)
    .sort((a,b)=>b.hits.length-a.hits.length);
  if(!regions.length) return {where:"a small part of the St. Louis forecast area",towns:""};
  const all=OUTLOOK_REGIONS.reduce((n,x)=>n+x.towns.length,0), count=regions.reduce((n,x)=>n+x.hits.length,0);
  const where=regions.length>3?(count>=all*.6?"most":"parts")+" of the St. Louis forecast area":
    (regions.some(x=>x.partial)?"parts of ":"")+listWords(regions.map(x=>x.name));
  // One town from each region before a second from any of them.
  const towns=[];
  for(let i=0;towns.length<3&&i<9;i++) for(const x of regions) if(x.hits[i]&&towns.length<3) towns.push(x.hits[i]);
  // "Vandalia, Salem, IL and Hillsboro" is hard to read, so a name carrying its state goes last.
  return {where,towns:listWords(towns.sort((a,b)=>a.includes(",")-b.includes(",")))};
}

/* True when an NWS message names places and none of them is this town's. It reads the region names
   above plus "north/south of" the Missouri River and I-70, the two lines NWS St. Louis uses most.
   Any other wording counts as possibly here, because the quoted message states its own place. */
function messageElsewhere(text,place){
  if(!text||!Number.isFinite(place?.lat)||!Number.isFinite(place?.lon)) return false;
  const way="(?:(?:north|south)(?:east|west)?|east|west|mid)(?:ern)?(?:[ -]central)?|central";
  const region=new RegExp("((?:\\b(?:"+way+")(?:,? and |,? or |, | into |/|[ -]))*)\\b(Missouri|Illinois)\\b(?! River)","gi");
  // The town's own state settles a river town, whose nearest listed town can be across the water.
  const own=/, (MO|IL)\b/.exec(place.name||"")?.[1], stateOf=name=>/Illinois|East/.test(name)?"IL":"MO";
  let home,best=Infinity;
  for(const {name,towns} of OUTLOOK_REGIONS) if(!own||stateOf(name)===own) for(const t of towns){
    const far=Math.hypot(t.lat-place.lat,(t.lon-place.lon)*.78);
    if(far<best){best=far;home=name;}
  }
  const direction=home==="the St. Louis metro"?"east-central":home==="the Metro East"?"southwest":home.split(" ")[0];
  // null when a part names no place, otherwise whether it can include this town.
  function covers(part){
    // Both lines run close to these latitudes across the area. "Along" reaches about 20 miles.
    const sides=[["the Missouri River",38.7],["(?:I-?|Interstate )70",38.8]].map(([line,lat])=>{
      const side=part.match(new RegExp("\\b(north|south) of "+line+"\\b","i"))?.[1].toLowerCase();
      return side&&(side==="north"?lat-place.lat:place.lat-lat)<=.3;
    }).filter(x=>x!=null);
    if(sides.includes(false)) return false;
    if(/\bmetro\b/i.test(part)) return true;
    const named=[...part.matchAll(region)];
    if(!named.length) return sides.length?true:null;
    return named.some(([,ways,state])=>{
      if((state.toLowerCase()==="illinois"?"IL":"MO")!==stateOf(home)) return false;
      const said=ways.toLowerCase().match(new RegExp(way,"g"))||[];
      // "Eastern Missouri" takes in the northeast, east-central and southeast parts.
      return !said.length||said.some(w=>{
        w=w.replace("ern","").replace(" ","-").replace("mid","central");
        return direction===w||/^(north|south|east|west)$/.test(w)&&direction.includes(w);
      });
    });
  }
  // "North of I-70 in Missouri" is one place. "North of I-70 and in southeast Missouri" is two.
  const parts=text.replace(/,? as well as /gi," and ").replace(/((?:\b70|River)(?: in (?:Missouri|Illinois))?),? and /gi,"$1|")
    .replace(/,? and (?=(?:in|across|over|for|along|(?:parts|portions) of|(?:north|south) of)\b)|[.;] /gi,"|").split("|");
  const found=parts.map(covers).filter(x=>x!=null);
  return found.length>0&&!found.includes(true);
}

/* What earns the headline. Scores of 70 and up are hazards and lead from any place. From 50 to 69 is
   worth a headline only for the place the page is about. Below 50 is ordinary weather: it fills the
   line on a quiet day and never outranks an NWS message about a hazard. */
const HAZARD=70, HEADLINE=50;
function createAreaOutlook(sites,coverage,renderAlerts,renderMessages,place){
  "use strict";
  const get=id=>document.getElementById(id), hour=3600000;
  const when=t=>weatherTime(t,{weekday:"short",hour:"numeric"});
  const weekday=t=>weatherTime(t,{weekday:"long"});
  // Before the 12 UTC rollover, Day 1 can still be yesterday's outlook.
  const dayLabel=(period,now)=>weatherParts(period.start).key<weatherParts(now).key?
    "through "+when(period.end):weekday(period.start);
  // Headlines speak from now, so the current day is "today" or "tonight", not its own name.
  const headlineDay=(period,now)=>weatherParts(period.start).key!==weatherParts(now).key?dayLabel(period,now):
    weatherParts(now).hour>=18?"tonight":"today";
  const outlooks=[1,2,3].map(day=>({day}));
  let loading=false, nextCheck=0, fallback="", flaggedMessage="", lastRender="";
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
      if(risk.lvl>0) for(const region of OUTLOOK_REGIONS) for(const town of region.towns){
        if(ptInGeometry(town.lon,town.lat,f.geometry))
          hits.set(town.name,Math.max(risk.lvl,hits.get(town.name)||0));
      }
    }
    // Highest first. Lower categories surround it and cover more people, so they are named too.
    const areas=[];
    for(let l=level;l>0;l--) if(l===level||[...hits.values()].includes(l)) areas.push({level:l,...describeOutlookArea(hits,l)});
    return {period,product:data.features[0].properties,level,areas,checked:now};
  }
  function currentRisks(now){
    let covered=0;
    return outlooks.map(({day,value})=>{
      if(!value||now<value.checked||now-value.checked>=hour||!spcOutlookPeriod(value.product,day,now)) return null;
      // SPC replaces its overnight outlooks one at a time. Until each new one is out, the old
      // Day 2 or Day 3 repeats a day that a newer outlook already covers.
      if(value.period.end<=covered) return null;
      covered=value.period.end;
      return value;
    });
  }
  const columns=[["rain","Peak precip. chance"],["storms","Storms or ice"],["temp","Temperature"],["wind","Gusts"],["chill","Feels like"]];
  const strongest=risks=>risks.filter(r=>r?.level>0).sort((a,b)=>b.level-a.level)[0];
  function context(now){
    const peak=strongest(currentRisks(now));
    return peak?"Severe storms possible "+headlineDay(peak.period,now):"";
  }

  // The next 24 hours at each airport with a current forecast, for choosing the regional message.
  function hours(now){
    return sites.map(s=>fresh(s.hours?.issued,now)?bottomLineHours(forecastWindowHours(s.hours.periods,24,now)):[]);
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
  // A trace chance can still name rain, thunder or snow in the official text.
  const namedPrecip=p=>plainWeather({condition:p.shortForecast,thund:/thunder|t-?storm/i.test(p.shortForecast)});
  function summarize(s,now,add){
    const start=Math.floor(now/hour)*hour;
    const periods=fresh(s.hours?.issued,now)?forecastWindowHours(s.hours.periods,72,now):[];
    const gusts=fresh(s.gusts?.issued,now)?s.gusts.values:[];
    const rows=[], cells={}, falls=[];
    let peak, cold, gust, storm, winter, wind, slight;
    for(const p of periods){
      const t=Date.parse(p.startTime), temp=p.temperature;
      if((t-start)%hour||Date.parse(p.endTime)!==t+hour||rows.at(-1)?.t===t) continue;
      const pop=precipChance(p.probabilityOfPrecipitation);
      const mph=/mph/i.test(p.windSpeed)?parseMph(p.windSpeed):null;
      // Wind chill is undefined in near-calm air, where it feels like the air temperature.
      const chill=mph==null?null:windChillF(temp,mph)??temp, g=gridGustAt(gusts,t);
      if(chill!=null&&chill<=20&&(!cold||chill<cold.value)) cold={t,value:chill};
      if(g!=null&&g>=30&&(!gust||g>gust.value)) gust={t,value:Math.round(g)};
      if(mph>=25&&(!wind||mph>wind.value)) wind={t,value:mph};
      // NWS writes "slight chance" below about 25%. Naming those hours would put storms in most
      // summer forecasts, so storms need a real chance. Ice and snow stay listed with their chance.
      if(!storm&&pop>=30&&/thunder|\bt-?storm/i.test(p.shortForecast)) storm={t,pop};
      if(pop!=null&&/snow|sleet|freezing|wintry|\bice\b/i.test(p.shortForecast)&&
        (!winter||winter.pop<30&&pop>winter.pop)) winter={t,pop};
      if(pop!=null&&(!slight||pop>slight.pop)&&namedPrecip(p)) slight={t,pop};
      if(pop!=null&&(!peak||pop>peak.pop)) peak={t,pop,text:p.shortForecast};
      // Compare only contiguous hours. A missing interval cannot establish a front.
      for(let i=rows.length-1;i>=0&&rows.length-i<=12;i--){
        const earlier=rows[i], delta=earlier.temp-temp;
        if(t-earlier.t!==(rows.length-i)*hour) break;
        if(delta>=15) falls.push({from:earlier,t,temp,delta});
      }
      rows.push({t,temp,pop,g,mph});
    }
    // A fall that the next afternoon undoes is a normal night, not a front. Near the end of the forecast
    // there is no next afternoon to read, so only a 25° fall that also beats the night before counts.
    const lasts=f=>{
      const at=t=>rows.find(h=>h.t===t);
      if(at(f.from.t+24*hour)) return rows.every(h=>h.t<f.t||h.t>f.from.t+24*hour||f.from.temp-h.temp>=15);
      return f.delta>=25&&at(f.t-24*hour)?.temp-f.temp>=15;
    };
    const largest=list=>list.reduce((a,b)=>!a||b.delta>a.delta?b:a,null);
    const front=largest(falls.filter(lasts)), drop=front||largest(falls);
    const offer=(score,t,text,action,magnitude=0)=>add({name:s.name,score,t,magnitude,text:s.name+" · "+text,action});
    const gaps={hourly:rows.length<72,precipitation:rows.some(h=>h.pop==null),wind:rows.some(h=>h.mph==null),
      gusts:!gusts.length||rows.some(h=>h.g==null)};
    const cell=(key,value,time,text)=>{(cells[key]||=[]).push({value,time});return text;};
    const kind=peak&&!/snow|sleet|wintry|freezing/i.test(peak.text)&&/rain|shower|drizzle/i.test(peak.text)?"Rain":"Precipitation";
    if(peak&&peak.pop>=10){
      cell("rain",peak.pop+"%",when(peak.t));
      if(peak.pop>=30) add({score:peak.pop>=60?35:20,t:peak.t,magnitude:peak.pop,
        text:(peak.pop>=55?kind+" likely ":"Chance of "+kind.toLowerCase()+" ")+when(peak.t),
        action:"Peaks at "+peak.pop+"% in "+s.name+". Check timing before outdoor plans."});
    }else if(peak) cell("rain","Below 10%","");
    if(storm){
      // The percentage is for any precipitation, so it must not read as a chance of storms.
      cell("storms","Storms possible","from "+when(storm.t));
      offer(72,storm.t,"Thunderstorms possible "+when(storm.t),"Plan an indoor backup.");
    }
    if(winter){
      cell("storms",winter.pop<30?"Slight wintry chance":"Wintry mix possible",when(winter.t));
      if(winter.pop>=30) offer(76,winter.t,"Wintry precipitation possible "+when(winter.t),"Check road conditions before travel.");
    }
    if(!cells.storms&&rows.length&&!gaps.hourly&&!gaps.precipitation) cell("storms","None likely","");
    if(drop){
      const line=drop.from.temp+"° "+when(drop.from.t)+" → "+drop.temp+"° "+when(drop.t);
      cell("temp",drop.from.temp+"° → "+drop.temp+"°",when(drop.from.t)+" to "+when(drop.t));
      if(front) offer(drop.delta>=25?79:55,drop.from.t,line,"Bring extra layers for the temperature drop.",drop.delta);
    }else if(rows.length){
      const temps=rows.map(h=>h.temp);
      const low=Math.min(...temps), high=Math.max(...temps);
      cell("temp",(low===high?"":low+"–")+high+"°","No sharp drop");
    }
    if(gust||wind){
      const w=gust||wind, line=cell("wind",w.value+" mph",(gust?"":"Sustained ")+when(w.t),(gust?"Gusts ":"Wind ")+w.value+" mph "+when(w.t));
      offer(w.value>=50?90:64,w.t,line,"Secure loose outdoor items.",w.value);
    }else if(rows.length&&!gaps.hourly&&!gaps.gusts) cell("wind","Below 30 mph","");
    if(cold){
      const line=cell("chill",cold.value+"°",when(cold.t),"Feels like "+cold.value+"° "+when(cold.t));
      // The table lists 20° and below. In a Missouri winter only bitter cold is news.
      if(cold.value<=10) offer(cold.value<=0?91:58,cold.t,line,"Cover exposed skin outdoors.",-cold.value);
    }else if(rows.length&&!gaps.hourly&&!gaps.wind) cell("chill","Above 20°","");
    if(!gaps.hourly&&!gaps.precipitation&&peak&&peak.pop<30){
      const temps=rows.map(h=>h.temp), range=s.name+": "+Math.min(...temps)+"° to "+Math.max(...temps)+"° over the next three days.";
      // The 72 hours usually end partway through a day. Name that day only if the rest of it is dry too.
      const day=t=>weatherParts(t).key, last=rows.at(-1).t;
      const later=new Map(s.hours.periods.map(p=>[Date.parse(p.startTime),namedPrecip(p)?null:precipChance(p.probabilityOfPrecipitation)]));
      let end=last+hour;
      while(day(end)===day(last)&&(later.get(end)??100)<20) end+=hour;
      const dry=day(end)!==day(last)?last:rows.filter(h=>day(h.t)!==day(last)).at(-1).t;
      // One place with a slight chance is enough to keep "Dry" off the wider region.
      if(peak.pop<20&&slight){
        add({score:6,t:slight.t,magnitude:slight.pop,action:range,text:"Slight chance of precipitation "+when(slight.t)});
      }else add(peak.pop<20?{score:5,t:start,magnitude:0,action:range,text:"Dry through "+weekday(dry)}:
        {score:6,t:peak.t,magnitude:peak.pop,action:range,text:"Slight chance of "+kind.toLowerCase()+" "+when(peak.t)});
    }
    const missing=Object.keys(gaps).filter(k=>gaps[k]);
    return {cells,missing};
  }

  function paint(message=fallback,flagged=flaggedMessage){
    fallback=message; flaggedMessage=flagged;
    const focus=place?place():"";
    const now=Date.now(), risks=currentRisks(now), peak=strongest(risks);
    const key=[Math.floor(now/hour),message,flagged,focus,loading,...risks.map(r=>!!r),
      ...sites.flatMap(s=>[fresh(s.hours?.issued,now),fresh(s.gusts?.issued,now)])].join("|");
    if(key===lastRender) return;
    lastRender=key;
    const candidates=[], labels=["General thunderstorms","Marginal","Slight","Enhanced","Moderate","High"];
    if(peak){
      const t=peak.period.start;
      const {where,towns}=peak.areas[0];
      candidates.push({score:peak.level>=2?100:80,t,magnitude:peak.level,text:"Severe storms possible "+headlineDay(peak.period,now)+" · "+where,
        action:labels[peak.level]+" risk ("+peak.level+"/5)"+(towns?", including "+towns:"")+". Review your shelter plan and check updates."});
    }
    const missing=[];
    const days=risks.map((r,i)=>{
      const title="Day "+(i+1);
      if(!r) return "<li><b>"+title+"</b> "+(loading?"Checking…":"Unavailable")+"</li>";
      const detail=r.level>0?r.areas.map(a=>"<span><strong>"+labels[a.level]+" "+a.level+"/5</strong> · "+
        esc(a.where.replace(/^./,c=>c.toUpperCase()))+(a.towns?", including "+esc(a.towns):"")+"</span>").join(""):
        r.level===0?labels[0]:"No elevated severe risk";
      return '<li data-level="'+r.level+'"><b>'+title+" · "+dayLabel(r.period,now)+"</b> "+detail+"</li>";
    });
    const rows=sites.map(s=>{
      // The metro page answers for St. Louis. Another place leads it only with a real hazard.
      const row=summarize(s,now,c=>{if(!focus||s.name===focus||c.score>=HAZARD) candidates.push(c);});
      if(row.missing.length) missing.push(s.name);
      return '<tr role="row"><th role="rowheader" scope="row">'+esc(s.name)+(row.missing.length&&!loading?"<small>Incomplete data · "+row.missing.join(", ")+"</small>":"")+"</th>"+
        columns.map(([key,label])=>'<td role="cell" data-label="'+label+'">'+(row.cells[key]||[{value:loading?"Checking…":"Unavailable",time:""}])
          .map(c=>"<span><b>"+esc(c.value)+"</b>"+(c.time?" <small>"+esc(c.time)+"</small>":"")+"</span>").join("")+"</td>").join("")+"</tr>";
    });
    // A cold or windy headline would hide a severe risk that has not arrived. Until SPC answers,
    // the NWS message leads. If neither is available after loading, local changes may lead.
    const hold=!peak&&risks.includes(null)&&(loading||message);
    const best=candidates.sort((a,b)=>b.score-a.score||(b.name===focus)-(a.name===focus)||b.magnitude-a.magnitude||a.t-b.t)[0];
    // NWS leads a day without a headline when it flags a hazard, or when "dry" would contradict it.
    const quoted=flagged||NWS_IMPACT.test(nwsStated(message))&&!NWS_DENIED.test(message)&&!(best?.score>=20);
    const lead=hold||quoted&&!(best?.score>=HEADLINE)?null:best;
    const status=[];
    if(risks.includes(null)) status.push("SPC outlook");
    if(missing.length) status.push("local forecasts");
    const note=loading?"Checking 72-hour outlook…":status.length?"Incomplete data · "+status.join(" and "):"";
    const hero=get("areaNext");
    hero.hidden=!lead&&!note&&!!message;
    hero.innerHTML=(lead?'<strong>'+esc(lead.text)+'</strong><span>'+esc(lead.action)+'</span>':
      !message&&!loading?'<strong>Check the 72-hour outlook by place</strong>':"")+
      (note?'<small>'+esc(note)+'</small>':"");
    // Only a hazard takes the warning colour. A calm line is ordinary text.
    hero.dataset.tone=lead?.score>=HEADLINE?"hazard":"calm";
    get("areaTeaser").dataset.tone=flagged?"hazard":"calm";
    get("areaTeaser").hidden=!!lead||!message;
    get("areaTeaserNext").textContent=!lead&&flagged&&!hold&&best?.score>=20?"Next: "+best.text:"";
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
        // One dropped request would hide the biggest risk behind a smaller one, so try twice.
        row.value=await categorical(row.day).catch(()=>new Promise(done=>setTimeout(done,1500)).then(()=>categorical(row.day))).catch(()=>null);
      }));
    }).catch(()=>{for(const row of outlooks) row.value=null;}).finally(()=>{
      lastRender="";
      paint();
      renderAlerts();
    });
    await Promise.allSettled([risk,...sites.map(loadSite)]);
    loading=false;
    // Fill gaps within minutes. A complete outlook can wait the full half hour.
    if(currentRisks(Date.now()).includes(null)||sites.some(s=>!s.hours||!s.gusts)) nextCheck=Date.now()+2*60000;
    lastRender="";
    paint();
    renderAlerts();
    renderMessages?.();   // new hours can change which message leads
  }
  return {refresh,paint,context,hours};
}
