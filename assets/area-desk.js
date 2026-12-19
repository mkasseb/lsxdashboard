/* LSX overview. No town snapshots, selected-point periods or grouped alerts
   enter the regional briefing. See tools/lsx-boundary.py for NWS geography. */
var AreaDesk=WeatherDesk&&(function(){
  "use strict";
  const get=id=>document.getElementById(id), root=document.documentElement;
  const template=get("deskTemplate").content, take=id=>template.querySelector("#"+id);
  const band=document.querySelector(".top-band"), brief=take("areaBrief");
  const area=take("areaButton"), town=take("townButton"), fit=take("areaFit");
  const alerts=take("areaAlerts"), clock=t=>weatherTime(t,{hour:"numeric",minute:"2-digit"});
  const hour=3600000, ring=LsxBoundary.ring, zones=LsxBoundary.zones;
  get("alertsCard").prepend(alerts);
  band.prepend(brief);
  const local=take("townForecast");
  band.after(local);
  local.onclick=openTown;
  document.querySelector(".sticky-context").prepend(area,town);
  const radarStamp=document.createElement("div");
  radarStamp.id="areaRadarStamp";
  get("radarTime").before(radarStamp);
  radarStamp.append(get("radarTime"),fit);
  const regional=()=>root.classList.contains("area-mode");

  // Keep one map and playback state. Deliberate pans are respected until
  // "Fit LSX", a scope change, or a change in viewport dimensions.
  let boundary, resize;
  function fitArea(){
    if(!rvMap||!boundary||!regional()) return;
    rvMap.invalidateSize({animate:false});
    rvMap.fitBounds(boundary.getBounds(),{padding:[14,20],animate:false});
  }
  function attachMap(){
    if(boundary) boundary.remove();
    boundary=L.geoJSON({type:"Polygon",coordinates:[ring]},{
      interactive:false,style:{color:"#065785",weight:2,fill:false,className:"lsx-border"}
    });
    if(resize) resize.disconnect();
    resize=new ResizeObserver(fitArea);
    resize.observe(get("radar"));
    mapScope();
  }
  function mapScope(){
    if(!boundary||!rvMap) return;
    if(regional()){
      fit.hidden=false;
      boundary.addTo(rvMap);
      rvMarker.remove();
      fitArea();
    }else{
      boundary.remove();
      rvMarker.setLatLng([current.lat,current.lon]).addTo(rvMap);
      rvMap.invalidateSize({animate:false});
      rvMap.setView([current.lat,current.lon],7,{animate:false});
      if(root.classList.contains("lsx-active")) enterStormCamera();
    }
  }
  function scope(isArea,goTop){
    root.classList.toggle("area-mode",isArea);
    area.setAttribute("aria-pressed",String(isArea));
    town.setAttribute("aria-pressed",String(!isArea));
    brief.hidden=!isArea;
    alerts.hidden=!isArea;
    fit.hidden=!isArea||!boundary;
    WeatherDesk.radarTitle();
    mapScope();
    if(goTop) window.scrollTo(0,0);
    if(typeof applyActiveMode==="function"&&typeof feedChecks!=="undefined"&&feedChecks.alerts) applyActiveMode();
    window.dispatchEvent(new Event("resize"));
  }
  fit.onclick=fitArea;
  area.onclick=()=>scope(true,true);
  function openTown(){
    scope(false,true);
    // Both area-to-town controls hide on entry; keep focus in the visible view.
    get("stickyLocation").focus({preventScroll:true});
  }
  town.onclick=openTown;
  // Select the right scope before existing anchor, focus and saved-view handlers.
  document.addEventListener("click",e=>{
    const link=e.target.closest('#jumpNav a[href^="#"]');
    if(!link||!regional()||["#alertsCard","#radarCard"].includes(link.hash)) return;
    scope(false,false);
  },true);
  function updateTown(){
    local.textContent="Town forecast · "+current.name;
    town.textContent=(get("stickyPlace").textContent||current.name).replace(/ \(home\)$/,"");
  }
  new MutationObserver(updateTown).observe(get("stickyPlace"),{childList:true,subtree:true,characterData:true});
  updateTown();

  // A warning can cross the boundary with no vertex inside it, or cover the
  // entire CWA. Check crossing edges and containment in both directions.
  const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function crosses(a,b,c,d){
    if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||
       Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1])) return false;
    return side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0;
  }
  function intersects(poly){
    if(ptInPolygon(ring[0][0],ring[0][1],poly)||ptInRing(poly[0][0][0],poly[0][0][1],ring)) return true;
    for(const path of poly) for(let i=1;i<path.length;i++) for(let j=1;j<ring.length;j++)
      if(crosses(path[i-1],path[i],ring[j-1],ring[j])) return true;
    return false;
  }
  function codes(p){
    const ids=[].concat(p.geocode?.UGC||[],p.affectedZones||[]).map(s=>String(s).split("/").pop());
    return [...new Set(ids.filter(s=>/^[A-Z]{2}[CZ]\d{3}$/.test(s)))];
  }
  function coverage(f){
    const g=f.geometry;
    if(g){
      const polys=g.type==="Polygon"?[g.coordinates]:g.type==="MultiPolygon"?g.coordinates:null;
      if(Array.isArray(polys)&&polys.length&&polys.every(poly=>Array.isArray(poly)&&poly.length&&
        poly.every(r=>Array.isArray(r)&&r.length>=4&&r.every(x=>Array.isArray(x)&&Number.isFinite(x[0])&&
        Number.isFinite(x[1])&&Math.abs(x[0])<=180&&Math.abs(x[1])<=90)&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1])))
        return polys.some(intersects);
    }
    const ids=codes(f.properties);
    if(ids.some(id=>zones[id])) return true;
    return g||!ids.length?null:false;
  }
  function places(p){
    const ids=codes(p);
    if(!ids.length) return p.areaDesc||"See NWS warning area";
    const names=ids.filter(id=>zones[id]).map(id=>zones[id]+", "+id.slice(0,2));
    return [...new Set(names)].join(" · ")||"LSX boundary · see full bulletin";
  }
  function issuer(p){
    const name=String(p.senderName||"").trim();
    return !name||/\b(?:K?LSX|St\.? Louis|Saint Louis)\b/i.test(name)?"":name;
  }
  function rank(p){
    if(/^(Tornado|Severe Thunderstorm|Flash Flood) Warning$/i.test(p.event)) return 1;
    if(/^(Tornado|Severe Thunderstorm) Watch$/i.test(p.event)) return 2;
    return /Warning$/i.test(p.event)?3:4;
  }
  function priority(row){
    // A covering warning always leads. Keep tornado warnings first within
    // the short-fuse tier and sort equal hazards by their own event ends.
    return (row.hit&&(row.level===1||row.level===3)?0:10)+row.level;
  }
  function bulletinKey(p){
    return [p.id,p.event,p.areaDesc,alertEventEnd(p),codes(p).join(",")].join("|");
  }
  function focusAlert(event,key){
    const row=[...alerts.querySelectorAll(".area-event")].find(d=>key?d.dataset.bulletin===key:d.querySelector("strong").textContent===event);
    if(!row)return;
    if(row.parentElement.tagName==="DETAILS") row.parentElement.open=true;
    row.open=true;
    row.querySelector("summary").focus({preventScroll:true});
    row.scrollIntoView({block:"center"});
  }
  const onset=p=>Date.parse(p.onset||p.effective);
  function alertRow({f,hit,level},now){
    const p=f.properties, start=onset(p), end=alertEventEnd(p);
    const timing=(start>now?"Starts "+alertEndText(start)+" CT · ":"")+
      (end===Infinity?"Until further notice":(Date.parse(p.ends)?"Until ":"Bulletin expires ")+alertEndText(end)+" CT");
    const office=issuer(p);
    const tag=hit?'<span class="area-hit">Includes '+esc(current.name.replace(/ \(home\)$/,""))+'</span>':"";
    const credit=office?'<span class="area-office">Issued by '+esc(office)+'</span>':"";
    const text=[p.areaDesc,p.headline,p.instruction,p.description].filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join("");
    return '<details class="area-event" data-bulletin="'+esc(bulletinKey(p))+'" data-level="'+level+'"><summary><span>'+tag+'<strong>'+esc(p.event)+
      '</strong><span>'+esc(places(p))+'</span>'+credit+'</span><b>'+esc(timing).replace(/(\d+:\d+) (AM|PM) CT/g,"$1&nbsp;$2&nbsp;CT")+'</b></summary>'+text+
      '<a href="https://www.weather.gov/lsx/" target="_blank" rel="noopener">NWS St. Louis ↗</a></details>';
  }
  let regionalAlerts=[], checked=0, incomplete=false, failed=false, lastMarkup="", warning=false;
  function syncWarning(active){
    warning=active;
    const link=document.querySelector('#jumpNav a[href="#alertsCard"]'), label=active?"Warning":"Alerts";
    link.classList.toggle("warning-live",active);
    if(link.textContent!==label) link.textContent=label;
  }
  function receiveAlerts(data){
    if(!data){failed=true;renderAlerts();return;}
    const now=Date.now();
    let unknown=!!data.pagination?.next;
    const next=[];
    for(const f of data.features){
      const p=f?.properties;
      if(!p||typeof p.event!=="string"||!p.event.trim()){unknown=true;continue;}
      if((p.status&&p.status!=="Actual")||p.messageType==="Cancel") continue;
      if(typeof p.areaDesc!=="string"&&!codes(p).length) unknown=true;
      const end=alertEvidenceEnd(p);
      if(end&&end<=now){
        // A successful fetch can still replay a bulletin whose expiry
        // has passed before its event ends. It cannot verify an all-clear.
        if(alertEventEnd(p)>now&&coverage(f)!==false) unknown=true;
        continue;
      }
      const match=coverage(f);
      if(match===false) continue;
      if(!end||match==null){unknown=true;continue;}
      next.push(f);
    }
    if(unknown){
      // An incomplete list cannot cancel previously verified active warnings.
      const ids=new Set(next.map(f=>f.properties.id||bulletinKey(f.properties)));
      for(const f of regionalAlerts) if(alertEvidenceEnd(f.properties)>now&&!ids.has(f.properties.id||bulletinKey(f.properties))) next.push(f);
    }
    regionalAlerts=next;
    checked=now;incomplete=unknown;failed=false;
    renderAlerts();
  }
  function renderAlerts(){
    const now=Date.now(), live=regionalAlerts.filter(f=>alertEvidenceEnd(f.properties)>now);
    const stale=failed||feedState(feedChecks.alerts,now,FEEDS.alerts.age)==="stale"||checked&&(now-checked>FEEDS.alerts.age||now<checked)||
      regionalAlerts.some(f=>alertEvidenceEnd(f.properties)<=now&&alertEventEnd(f.properties)>now);
    const uncertain=stale||incomplete;
    const status=stale?"Alert updates unavailable":incomplete?"Some alert areas or times unverified":
      !checked?"Checking NWS alerts…":live.length?"NWS alerts · LSX area":"No active NWS alerts in the LSX area";
    const stamp=checked?(stale?"Last checked ":"Checked ")+clock(checked)+" CT":"";
    // Expiry never conflates a lost feed with a cancellation. Keep every
    // unexpired bulletin separate, including disjoint same-type warnings.
    // Coverage changes when the selected point moves or /points resolves,
    // independently of the regional alert request.
    const ordered=live.map(f=>({f,level:rank(f.properties),hit:alertCoversMe(f)}))
      .sort((a,b)=>priority(a)-priority(b)||
        Number(b.f.properties.event==="Tornado Warning")-Number(a.f.properties.event==="Tornado Warning")||
        alertEventEnd(a.f.properties)-alertEventEnd(b.f.properties));
    const prominent=ordered.filter(row=>row.level<4), other=ordered.filter(row=>row.level===4);
    const rows=list=>list.map(row=>alertRow(row,now)).join("");
    const markup='<div class="area-status" tabindex="-1"><strong>'+status+'</strong><span>'+stamp+'</span></div>'+
      (uncertain?'<p>New warnings or cancellations may be missing. <a href="https://www.weather.gov/lsx/">Check NWS St. Louis ↗</a></p>':"")+
      rows(prominent)+(other.length>2?'<details id="areaOtherAlerts"><summary>'+other.length+' other alerts</summary>'+rows(other)+'</details>':rows(other));
    const urgent=prominent.filter(({f,level})=>level===1&&!(onset(f.properties)>now));
    syncWarning(urgent.some(row=>row.hit));
    if(markup===lastMarkup)return;
    lastMarkup=markup;
    alerts.dataset.state=uncertain?"unknown":urgent.length?"warning":!checked?"pending":"ready";
    // The warning label changes at onset, but the bulletin itself is the same.
    // Preserve expanded instructions and keyboard focus by identity, not copy.
    const rowKey=d=>d.dataset.bulletin||d.id;
    const opened=new Set([...alerts.querySelectorAll("details[open]")].map(rowKey));
    const active=document.activeElement, hadFocus=alerts.contains(active);
    const activeRow=hadFocus&&active.closest("details");
    const activeLink=hadFocus&&active.matches("a")&&active.getAttribute("href");
    const key=activeRow&&rowKey(activeRow);
    alerts.innerHTML=markup;
    let focusTarget;
    for(const row of alerts.querySelectorAll("details")){
      if(opened.has(rowKey(row))) row.open=true;
      if(key&&rowKey(row)===key){
        focusTarget=(activeLink&&[...row.querySelectorAll("a")].find(a=>a.closest("details")===row&&a.getAttribute("href")===activeLink))||row.querySelector("summary");
      }
    }
    if(hadFocus){
      if(!key&&activeLink) focusTarget=[...alerts.querySelectorAll("a")].find(a=>!a.closest("details")&&a.getAttribute("href")===activeLink);
      (focusTarget||alerts.querySelector(".area-status")).focus({preventScroll:true});
    }
  }

  let messages=null, messagesAt=0;
  function receiveMessages(m){
    messages=m;
    messagesAt=Date.now();
    renderMessages();
  }
  function renderMessages(){
    const m=messages, now=Date.now(), box=get("areaMessages");
    const ok=m?.status==="ready"&&now-messagesAt<=FEEDS.afd.age&&now-m.issuedAt<=NWS_MESSAGES_MAX_AGE&&
      (!m.sectionIssuedAt||now-m.sectionIssuedAt<=NWS_MESSAGES_MAX_AGE);
    const text=ok?'<p>'+esc(m.messages[0])+'</p>'+(m.messages.length>1?
      '<details><summary>More messages ('+(m.messages.length-1)+')</summary><ul>'+m.messages.slice(1).map(s=>'<li>'+esc(s)+'</li>').join("")+'</ul></details>':""):
      '<p class="area-missing">'+(m?'Current messages unavailable. <a href="https://www.weather.gov/lsx/">Read the NWS outlook ↗</a>':'Checking the latest discussion…')+'</p>';
    if(box.dataset.markup!==text){
      box.innerHTML=text; box.dataset.markup=text;
    }
    const issued=ok?"AFD issued "+alertEndText(m.issuedAt)+" CT":"";
    if(get("areaIssued").textContent!==issued) get("areaIssued").textContent=issued;
  }

  // Fixed samples across the CWA. Only the public station and its own LSX
  // grid may populate a row. A gap never borrows the selected town's data.
  const sites=[["KUIN","Quincy"],["KCOU","Columbia"],["KSTL","St. Louis"],["KSLO","Salem"],["KFAM","Farmington"]]
    .map(([id,name])=>({...STN_LIST.find(s=>s.id===id),name}));
  let nextCheck=0, loading=false;
  async function forecast(site){
    if(!site.url){
      const point=await getJSON(API+"/points/"+site.lat+","+site.lon,HEADERS);
      const p=point?.properties;
      if(p?.cwa!=="LSX"||!/^https:\/\/api\.weather\.gov\/gridpoints\/LSX\/\d+,\d+\/forecast\/hourly$/.test(p.forecastHourly)) return;
      site.url=p.forecastHourly;
    }
    const d=WeatherContracts.forecast(await getJSON(site.url,HEADERS),Date.now());
    site.forecast=d?.properties;
    site.checked=Date.now();
  }
  async function observation(site){
    const obs=await getJSON(API+"/stations/"+site.id+"/observations/latest",HEADERS);
    const p=obs?.properties, station=p?.station;
    const verified=typeof station==="string"&&station.split("/").pop()===site.id;
    // A response that cannot verify the station must not keep its row
    // looking current. Other stations and this station's forecast still stand.
    site.reading=verified?WeatherContracts.observation(obs,Date.now(),null,true):null;
    site.condition=site.reading&&typeof p.textDescription==="string"?p.textDescription:"";
  }
  function renderSites(){
    const now=Date.now(), valid=Math.floor(now/hour)*hour+3*hour;
    const target=weatherTime(valid,{weekday:"short",hour:"numeric"});
    get("areaTarget").textContent=target+" CT";
    const observations=[], forecasts=[];
    const rows=sites.map(s=>{
      const obs=s.reading&&now-s.reading.time<=WeatherContracts.policy.observationAge?s.reading:null;
      const d=s.forecast;
      const fresh=d&&now-s.checked<hour&&WeatherContracts.sourceState(d.updateTime||d.generatedAt,now,WeatherContracts.policy.localForecastAge).state==="ready";
      const next=fresh&&d.periods.find(p=>Date.parse(p.startTime)===valid&&Date.parse(p.endTime)===valid+hour);
      if(obs) observations.push({site:s.name,temp:Math.round(obs.temperature),time:obs.time});
      if(next) forecasts.push({site:s.name,temp:Math.round(next.temperature)});
      const missing='<span class="sample-missing" aria-label="Unavailable">—</span>';
      const sample=(value,description)=>'<b>'+Math.round(value)+'°</b> '+esc(description||"");
      return '<tr><th scope="row">'+s.name+'<small>'+s.id+'</small></th><td>'+
        (obs?sample(obs.temperature,s.condition)+'<small>'+clock(obs.time)+' CT</small>':missing)+'</td><td>'+
        (next?sample(next.temperature,next.shortForecast):missing)+'</td></tr>';
    }).join("");
    // Show the span of *available samples*, never an area-wide extreme.
    function pair(list){
      list.sort((a,b)=>a.temp-b.temp);
      const label=x=>'<span>'+x.site+' <b>'+x.temp+'°</b></span>';
      if(!list.length) return loading?"Checking…":"Unavailable";
      if(list.length===1) return label(list[0]);
      if(list[0].temp===list.at(-1).temp) return '<span><b>'+list[0].temp+'°</b> at '+list.length+' sites</span>';
      return label(list[0])+' <span aria-hidden="true">·</span> '+label(list.at(-1));
    }
    const range=get("areaRange");
    const times=observations.map(x=>x.time);
    const observed=times.length&&Math.max(...times)-Math.min(...times)<60000?" · "+clock(times[0]):"";
    const sampleSummary=list=>pair(list)+(list.length>0&&list.length<sites.length?
      '<small>'+list.length+' of '+sites.length+' stations</small>':"");
    const summary='<div><strong>Obs'+(observed||"erved")+'</strong><span>'+sampleSummary(observations)+'</span></div>'+
      '<div><strong>Forecast · '+weatherTime(valid,{hour:"numeric"})+'</strong><span>'+sampleSummary(forecasts)+'</span></div>';
    if(range.dataset.summary!==summary){range.innerHTML=summary;range.dataset.summary=summary;}
    const table=get("areaSites");
    if(table.dataset.rows!==rows){table.innerHTML=rows;table.dataset.rows=rows;}
    get("areaDataNote").textContent=loading?"Checking station and forecast data…":
      "Airport observations and NWS point forecasts · °F"+(rows.includes("sample-missing")?" · — unavailable":"");
  }
  function refresh(force){
    const now=Date.now();
    if(loading||(!force&&now<nextCheck))return;
    nextCheck=now+10*60000;
    loading=true;
    renderSites();
    Promise.allSettled(sites.flatMap(s=>[
      observation(s).catch(()=>{s.reading=null;}).finally(renderSites),
      forecast(s).catch(()=>{s.forecast=null;s.url=null;}).finally(renderSites)
    ])).then(()=>{loading=false;renderSites();});
  }
  function tick(){
    renderAlerts();
    renderMessages();
    renderSites();
  }
  scope(!location.hash||["#alertsCard","#radarCard","#areaBrief","#areaAlerts","#areaSamples"].includes(location.hash),false);
  return {regional,uncertain:()=>failed||incomplete,bulletinKey,focusAlert,warning:()=>warning,fitArea,attachMap,coverage,receiveAlerts,receiveMessages,refresh,tick,renderAlerts};
})();
