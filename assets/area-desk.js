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
  const alertNews=take("areaAlertNews");
  get("alertsCard").prepend(alerts,alertNews);
  band.prepend(brief);
  // Both tables span the band, so an open station list cannot leave a gap beside the radar.
  band.append(get("areaAhead"),get("areaSamples"));
  get("currentCard").before(take("townTeaser"));
  const local=take("townForecast");
  brief.querySelector(".area-lead").append(local);
  get("locSearch").placeholder="Search a city or town…";
  get("sourcesList").prepend(get("lastUpdate"));
  local.onclick=openTown;
  document.querySelector(".sticky-context").prepend(area,town);
  const radarStamp=document.createElement("div");
  radarStamp.id="areaRadarStamp";
  get("radarTime").before(radarStamp);
  const metroFit=take("metroFit"), echoNote=take("echoNote");
  radarStamp.append(get("radarTime"),metroFit,fit);
  get("layerOver").append(take("areaPlot"));
  const plot=get("areaPlotMode"), plotStatus=take("areaPlotStatus");
  get("rsLegend").after(plotStatus);
  plotStatus.after(echoNote);
  const regional=()=>root.classList.contains("area-mode");
  const scopeKey="lsxDeskScope";
  function initialScope(){
    // Explicit section links take precedence over this browser's preference.
    if(location.hash&&!["#alertsCard","#radarCard","#main"].includes(location.hash))
      return ["#areaBrief","#areaAhead","#areaAlerts","#areaSamples","#areaTitle","#areaDiscussion"].includes(location.hash);
    try{return localStorage.getItem(scopeKey)!=="town";}catch{return true;}
  }
  get("jumpMore").before(take("areaMessageLink"),take("areaStationLink"));

  // Keep one map and playback state. Deliberate pans are respected until
  // a fit request, scope change or new priority alert.
  let boundary, resize, stationLayer, lastStations, nextExpiry=0;
  // The optional plot shares the station feed and marker design with the
  // town dashboard. Keep the radar polygons clickable under the readings.
  let autoStations=[];
  plot.onchange=()=>{
    if(plot.value&&plot.value!=="auto") requestContext("stations");
    drawStations();
  };
  function drawStations(){
    if(!stationLayer) return;
    stationLayer.clearLayers();
    const auto=plot.value==="auto";
    const mode=auto?(autoStations.length?"temp":""):plot.value;
    get("radar").classList.remove("station-labels");
    plotStatus.hidden=!regional()||!mode;
    if(plotStatus.hidden) return;
    const points=[], now=Date.now(), size=rvMap.getSize();
    if(metro&&rvMarker){
      const pt=rvMap.latLngToContainerPoint([current.lat,current.lon]);
      points.push({x:pt.x,y:pt.y,half:11});
    }
    lastStations=stnObs;
    nextExpiry=Infinity;
    const clustered=auto&&metro&&whole&&rvMap.getZoom()<7.5;
    const compact=auto&&(size.x<520||clustered);
    // The whole-area map shows airports across the region first, in priority order, at their true
    // positions. Metro airports fill the space left. Only St. Louis may shift clear of the town pin.
    const across=auto&&whole&&mode?regionStations.filter(s=>s.reading).map(s=>({id:s.id,name:s.name,lat:s.lat,lon:s.lon,
      tempF:Math.round(s.reading.temperature),ts:new Date(s.reading.time).toISOString(),verified:true})):[];
    const listed=auto?[...across,...autoStations.filter(o=>!across.some(s=>s.id===o.id))]:stnObs;
    for(const o of listed){
      if(!o?.verified||WeatherContracts.sourceState(o.ts,now,STN_STALE_MS).state!=="ready") continue;
      nextExpiry=Math.min(nextExpiry,Date.parse(o.ts)+STN_STALE_MS);
      const gust=mode==="gust";
      const name=o.name||sites.find(s=>s.id===o.id)?.name||stnName(o.id).split(/,| Airport/)[0];
      const html=stnMarkerHTML(gust?{...o,windMph:o.gustMph,windDir:null}:o,gust?"wind":mode,false,name);
      if(!html) continue;
      const pt=rvMap.latLngToContainerPoint([o.lat,o.lon]);
      const half=compact?18:Math.max(24,6+3.2*name.length);
      if(pt.x<half||pt.y<12||pt.x>size.x-half||pt.y>size.y-(compact?12:19)) continue;
      // On a whole-area phone map St. Louis can fall under the town pin. Shift
      // its label. Any other label that does not fit is left out.
      const offset=(clustered&&o.id==="KSTL"?[0,-26,26]:[0]).find(dy=>{
        const y=pt.y+dy;
        return y>=12&&y<=size.y-12&&!points.some(p=>
          Math.abs(pt.x-p.x)<half+p.half&&Math.abs(y-p.y)<(compact?21:38));
      });
      if(offset==null) continue;
      points.push({x:pt.x,y:pt.y+offset,half});
      const marker=L.marker([o.lat,o.lon],{interactive:compact,keyboard:false,title:name,
        icon:L.divIcon({className:compact?"stn-divicon desk-compact":"stn-divicon",html,iconSize:[0,0],iconAnchor:[0,0]})}).addTo(stationLayer);
      if(offset) marker.getElement().classList.add(offset<0?"label-above":"label-below");
      if(compact) marker.bindTooltip(esc(name),{direction:"top",offset:[0,offset-9]});
    }
    get("radar").classList.toggle("station-labels",stationLayer.getLayers().length>0);
    const label=auto?"Temperature (°F)":plot.selectedOptions[0].textContent;
    const count=stationLayer.getLayers().length;
    const text=label+(count?" · Latest observations":" · No current readings in view");
    if(plotStatus.textContent!==text) plotStatus.textContent=text;
  }
  // The camera can show the entire forecast area without changing the station list.
  let whole=false, priority=new Set(), alertView=false, fitted=null, quietView=false;
  const atPreset=()=>rvMap.getZoom()===fitted.zoom&&
    rvMap.project(rvMap.getCenter()).distanceTo(rvMap.project(fitted.center))<2;
  const explored=()=>!!(rvMap&&regional()&&fitted&&!atPreset());
  function syncFrameButtons(){
    if(!regional()||!fitted) return;
    // A manual pan or zoom leaves both presets available for recentering.
    const matches=atPreset();
    metroFit.setAttribute("aria-pressed",String(matches&&!whole));
    fit.setAttribute("aria-pressed",String(matches&&whole));
  }
  function frame(wideView){
    whole=wideView;
    fitArea();
  }
  function fitArea(){
    if(!rvMap||!boundary||!regional()) return;
    rvMap.invalidateSize({animate:false});
    root.dataset.radarScope=whole?"area":"metro";
    WeatherDesk.radarTitle();
    // On the two-column desktop layout show one more zoom level of context
    // around the metro. Only change the fit, so manual zoom remains unrestricted.
    const metroBounds=L.latLngBounds([[38.43,-90.92],[39.02,-89.72]]);
    const bounds=whole?boundary.getBounds():
      matchMedia("(max-width: 900px)").matches?metroBounds:metroBounds.pad(0.5);
    if(metro){
      rvMarker.setLatLng([current.lat,current.lon]);
      if(root.classList.contains("lsx-active")) bounds.extend([current.lat,current.lon]);
    }
    rvMap.fitBounds(bounds,{padding:[14,20],animate:false});
    fitted={center:rvMap.getCenter(),zoom:rvMap.getZoom()};
    syncFrameButtons();
  }
  // The map also changes size when the text beside it does, so a resize alone cannot recenter it.
  function resized(){
    if(explored()) rvMap.invalidateSize({animate:false});
    else fitArea();
  }
  function attachMap(){
    if(boundary) boundary.remove();
    stationLayer=L.layerGroup().addTo(rvMap);
    rvMap.on("moveend",drawStations).on("moveend",syncFrameButtons);
    boundary=L.geoJSON({type:"Polygon",coordinates:[ring]},{
      interactive:false,style:{color:"#065785",weight:2,fill:false,className:"lsx-border"}
    });
    if(resize) resize.disconnect();
    resize=new ResizeObserver(resized);
    resize.observe(get("radar"));
    mapScope();
  }
  function mapScope(){
    if(!boundary||!rvMap) return;
    rvMap.options.zoomSnap=regional()?0.25:1;
    if(regional()){
      fit.hidden=false;
      metroFit.hidden=!metro;
      boundary.addTo(rvMap);
      if(metro) rvMarker.setLatLng([current.lat,current.lon]).addTo(rvMap);
      else rvMarker.remove();
      fitArea();
    }else{
      boundary.remove();
      rvMarker.setLatLng([current.lat,current.lon]).addTo(rvMap);
      rvMap.invalidateSize({animate:false});
      rvMap.setView([current.lat,current.lon],7,{animate:false});
      if(root.classList.contains("lsx-active")) enterStormCamera();
    }
    drawStations();
  }
  function scope(isArea,goTop){
    root.classList.toggle("area-mode",isArea);
    area.setAttribute("aria-pressed",String(isArea));
    town.setAttribute("aria-pressed",String(!isArea));
    brief.hidden=!isArea;
    alerts.hidden=!isArea;
    fit.hidden=!isArea||!boundary;
    metroFit.hidden=fit.hidden||!metro;
    if(isArea&&priority.size) whole=true;
    WeatherDesk.radarTitle();
    WeatherDesk.compare();
    mapScope();
    if(goTop){
      try{localStorage.setItem(scopeKey,isArea?"area":"town");}catch{}
      // A fragment left by the previous view would override the new choice on reload.
      if(location.hash) history.replaceState(history.state,"",location.pathname+location.search);
      window.scrollTo(0,0);
    }
    if(typeof applyActiveMode==="function"&&typeof feedChecks!=="undefined"&&feedChecks.alerts) applyActiveMode();
    window.dispatchEvent(new Event("resize"));
  }
  fit.onclick=()=>frame(true);
  metroFit.onclick=()=>frame(false);
  area.onclick=()=>scope(true,true);
  function openTown(){
    scope(false,true);
    // Both area-to-town controls hide on entry; keep focus in the visible view.
    get("stickyLocation").focus({preventScroll:true});
  }
  function locationSelected(restore,linked){
    // A shared town link opens that town without changing the saved view.
    if(linked) return scope(false,false);
    // A background location check must never undo a section link or deliberate view choice.
    if(restore){
      if(location.hash) return;
      try{if(localStorage.getItem(scopeKey)) return;}catch{}
      scope(false,false);
    }else openTown();
  }
  town.onclick=openTown;
  const choose=take("deskChoose");
  town.after(choose);
  choose.onclick=()=>{
    get("stickyLocation").click();
  };
  function observationTime(time,now){
    return now-time>30*60000?timeAgo(new Date(time).toISOString()):"";
  }
  let heroHour;
  function updateTown(){
    const obs=heroNow.observation;
    const now=Date.now();
    const hourKey=Math.floor(now/hour);
    if(heroHour!==hourKey){
      heroHour=hourKey;
      if(weatherParts(now).hour>=15&&globalThis.smart?.days?.[0]?.day) renderHeroToday();
    }
    const fresh=k=>feedState(feedChecks[k],now,FEEDS[k].age)==="ready";
    const reading=obs&&fresh("current")&&WeatherContracts.observation(obs.raw,now,null,true);
    const stamp=get("deskObserved");
    if(stamp&&obs){
      const time=Date.parse(obs.raw.properties.timestamp);
      const text=observationTime(time,now)||timeAgo(obs.raw.properties.timestamp);
      if(stamp.textContent!==text) stamp.textContent=text;
    }
    // A forecast issued after midnight can lead with the remainder of last night.
    // Tonight starts this Central afternoon/evening, even if today's high is gone.
    const today=weatherParts(now).key;
    const night=globalThis.smart?.days?.find(({night})=>{
      if(!night||Date.parse(night.endTime)<=now) return false;
      const start=weatherParts(night.startTime);
      return start.key===today&&start.hour>=12;
    })?.night;
    const detail=[reading&&Math.round(reading.temperature)+"° "+(obs.raw.properties.textDescription||""),
      reading&&observationTime(reading.time,now),
      night&&fresh("daily")&&"Tonight "+night.temperature+"°"].filter(Boolean).join(" · ");
    local.querySelector("strong").textContent=current.name.replace(/ \(home\)$/,"");
    local.querySelector("span").textContent=detail||"View local forecast";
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
    return [...new Set(names)].join(" · ")||"Area boundary · see full bulletin";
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
  /* NWS gives every update to a warning a new alert ID. Each update inherits the key of the version
     it replaces, so the same warning keeps its open details and does not move the map again.
     Separate bulletins for one event cover different counties, so the largest overlap decides. */
  let tracked=[];
  const versionKey=p=>[p.id,p.event,p.areaDesc,alertEventEnd(p),codes(p).join(",")].join("|");
  function bulletinKey(p){
    const version=versionKey(p);
    return tracked.find(t=>t.version===version)?.key||version;
  }
  function identity(f){
    const p=f.properties;
    return {f,version:versionKey(p),id:p.id,event:p.event,codes:codes(p),key:null,
      replaces:[].concat(p.references||[]).map(r=>r?.identifier||String(r?.["@id"]||"").split("/").pop()).filter(Boolean),
      vtec:[].concat(p.parameters?.VTEC||[]).map(v=>/^\/[A-Z]\.(?:NEW|CON|EXT|EXA|EXB|COR|ROU)\.([A-Z]{4}\.[A-Z]{2}\.[A-Z]\.\d{4})\./.exec(v)?.[1]).filter(Boolean)};
  }
  function identify(features){
    const next=features.map(identity), free=new Set(tracked), pairs=[];
    for(const n of next){
      const old=[...free].find(t=>t.version===n.version);
      if(old){n.key=old.key;free.delete(old);}
    }
    for(const n of next) if(!n.key) for(const old of free){
      if(n.event!==old.event||!(n.replaces.includes(old.id)||n.vtec.some(v=>old.vtec.includes(v)))) continue;
      const shared=n.codes.filter(c=>old.codes.includes(c)).length;
      if(shared||!n.codes.length||!old.codes.length) pairs.push({n,old,shared});
    }
    for(const {n,old} of pairs.sort((a,b)=>b.shared-a.shared)) if(!n.key&&free.delete(old)) n.key=old.key;
    for(const n of next) n.key||=n.version;
    return next;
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
  function alertTiming(p,now){
    const start=onset(p), end=alertEventEnd(p);
    return (start>now?"Starts "+alertEndText(start)+" CT · ":"")+
      (end===Infinity?"Until further notice":(Date.parse(p.ends)?"Until ":"Bulletin expires ")+alertEndText(end)+" CT");
  }
  // Screen readers hear what changed. The list itself is not a live region, so a routine check
  // that finds the same alerts stays silent.
  let heard=new Map(), heardStatus="";
  function announce(status,list,uncertain,now){
    const next=new Map(list.map(({f:{properties:p}})=>[bulletinKey(p),{name:p.event+", "+places(p),timing:alertTiming(p,now)}]));
    const news=status===heardStatus?[]:[status];
    for(const [key,x] of next){
      const before=heard.get(key);
      if(before?.name!==x.name||before.timing!==x.timing) news.push((before?"Updated: ":"")+x.name+". "+x.timing);
    }
    if(!uncertain) for(const [key,x] of heard) if(!next.has(key)) news.push("Ended: "+x.name);
    heard=next;
    heardStatus=status;
    // The town view has its own alert summary.
    if(news.length) alertNews.textContent=regional()?news.join(". "):"";
  }
  function alertRow({f,hit,level},now){
    const p=f.properties, start=onset(p), timing=alertTiming(p,now);
    const office=issuer(p);
    const tag=hit?'<span class="area-hit">Includes '+esc(current.name.replace(/ \(home\)$/,""))+'</span>':"";
    const credit=office?'<span class="area-office">Issued by '+esc(office)+'</span>':"";
    const showAction=hit&&level===1&&start<=now&&p.instruction;
    const action=showAction?'<span class="area-action">NWS instructions · '+esc(p.instruction)+'</span>':"";
    const text=[p.areaDesc,p.headline,showAction?null:p.instruction,p.description].filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join("");
    return '<details class="area-event" data-bulletin="'+esc(bulletinKey(p))+'" data-level="'+level+'"><summary><span>'+tag+'<strong>'+esc(p.event)+
      '</strong><span>'+esc(places(p))+'</span>'+credit+'</span><b>'+esc(timing).replace(/(\d+:\d+) (AM|PM) CT/g,"$1&nbsp;$2&nbsp;CT")+'</b>'+action+'</summary>'+text+
      '<a href="https://www.weather.gov/lsx/" target="_blank" rel="noopener">NWS St. Louis ↗</a></details>';
  }
  let regionalAlerts=[], nearbyAlerts=[], checked=0, incomplete=false, failed=false, lastMarkup="", warning=false;
  let received=new Set();
  function overdue(now){
    return failed||!checked||now<checked||now-checked>FEEDS.alerts.age;
  }
  function confirmed(f,now){
    return incomplete&&!overdue(now)&&received.has(f)&&alertEvidenceEnd(f.properties)>now;
  }
  function receiveAlerts(data){
    if(!data){failed=true;renderAlerts();return;}
    const now=Date.now();
    let unknown=!!data.pagination?.next;
    const next=[], nearby=[];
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
      if(match===false){
        // Not listed, but the radar still outlines a verified warning or storm watch beyond the
        // border. A watch arrives without a shape: the map service supplies its counties.
        if(end&&(f.geometry||isWatchEvent(p.event))) nearby.push(f);
        continue;
      }
      if(!end||match==null){unknown=true;continue;}
      next.push(f);
    }
    // Only the actual response can verify a new warning or renew a storm hold.
    received=new Set(next);
    const identities=identify([...next,...nearby]);
    if(unknown){
      // An incomplete list cannot cancel previously verified active warnings. It can update them.
      const ids=new Set(identities.map(t=>t.id)), keys=new Set(identities.map(t=>t.key));
      for(const t of tracked){
        if(alertEvidenceEnd(t.f.properties)<=now||t.id&&ids.has(t.id)||keys.has(t.key)) continue;
        identities.push(t);
        (nearbyAlerts.includes(t.f)?nearby:next).push(t.f);
      }
    }
    tracked=identities;
    regionalAlerts=next;
    nearbyAlerts=nearby;
    checked=now;incomplete=unknown;failed=false;
    renderAlerts();
    // Town cards, storm mode and radar must use the same validated, merged list.
    return {features:regionalAlerts,nearby:nearbyAlerts,updated:data.updated};
  }
  function renderAlerts(){
    const now=Date.now(), live=regionalAlerts.filter(f=>alertEvidenceEnd(f.properties)>now);
    const expired=regionalAlerts.some(f=>alertEvidenceEnd(f.properties)<=now&&alertEventEnd(f.properties)>now);
    // Losing bulletin coverage before the event ends requires a fresh check.
    if(expired) incomplete=true;
    const stale=expired||failed||checked&&overdue(now)||feedState(feedChecks.alerts,now,FEEDS.alerts.age)==="stale";
    const uncertain=stale||incomplete;
    const status=stale?"Alert updates unavailable":incomplete?"Some alert areas or times unverified":
      !checked?"Checking NWS alerts…":live.length?"NWS alerts · St. Louis area":"No active NWS alerts in the St. Louis area";
    const stamp=checked?(stale?"Last checked ":"Checked ")+clock(checked)+" CT":"";
    // Expiry never conflates a lost feed with a cancellation. Keep every
    // unexpired bulletin separate, including disjoint same-type warnings.
    // Coverage changes when the selected point moves or /points resolves,
    // independently of the regional alert request.
    // Urgency first, then coverage within each tier. Break ties by hazard and end time.
    const ordered=live.map(f=>({f,level:rank(f.properties),hit:alertCoversMe(f)}))
      .sort((a,b)=>a.level-b.level||Number(!!b.hit)-Number(!!a.hit)||
        Number(b.f.properties.event==="Tornado Warning")-Number(a.f.properties.event==="Tornado Warning")||
        alertEventEnd(a.f.properties)-alertEventEnd(b.f.properties));
    const prominent=ordered.filter(row=>row.level<4), other=ordered.filter(row=>row.level===4);
    const rows=list=>list.map(row=>alertRow(row,now)).join("");
    const future=checked&&!uncertain&&!live.length&&ahead.context(now);
    const markup='<div class="area-status" tabindex="-1"><strong>'+status+'</strong><span></span></div>'+
      (future?'<a class="area-future" href="#areaAhead">'+esc(future)+' ↓</a>':"")+
      (uncertain?'<p>New warnings or cancellations may be missing. <a href="https://www.weather.gov/lsx/">Check NWS St. Louis ↗</a></p>':"")+
      rows(prominent)+(other.length>2?'<details id="areaOtherAlerts"><summary>'+other.length+' other alerts</summary>'+rows(other)+'</details>':rows(other));
    const urgent=prominent.filter(({f,level})=>level===1&&!(onset(f.properties)>now));
    // A new warning or watch reframes even if the prior view had the same height.
    // Unchanged refreshes must not undo deliberate map exploration.
    const before=priority;
    priority=new Set(ordered.filter(row=>row.level<=2).map(row=>bulletinKey(row.f.properties)));
    if([...priority].some(key=>!before.has(key))){
      alertView=true;
      frame(true);
    }else if(alertView&&!priority.size&&!uncertain){
      // Only a verified all-clear returns the camera, and never away from a manual view.
      alertView=false;
      if(!explored()) frame(!metro);
    }
    warning=urgent.some(row=>row.hit);
    syncWarningLink();
    if(checked||stale) announce(status,ordered,uncertain,now);
    const showStamp=()=>{
      const el=alerts.querySelector(".area-status span");
      if(el.textContent!==stamp) el.textContent=stamp;
    };
    if(markup===lastMarkup) return showStamp();
    lastMarkup=markup;
    alerts.dataset.state=uncertain?"unknown":urgent.length?"warning":!checked?"pending":live.length?"advisory":"ready";
    // The warning label changes at onset, but the bulletin itself is the same.
    // Preserve expanded instructions and keyboard focus by identity, not copy.
    const rowKey=d=>d.dataset.bulletin||d.id;
    const opened=new Set([...alerts.querySelectorAll("details[open]")].map(rowKey));
    const active=document.activeElement, hadFocus=alerts.contains(active);
    const activeRow=hadFocus&&active.closest("details");
    const activeLink=hadFocus&&active.matches("a")&&active.getAttribute("href");
    const key=activeRow&&rowKey(activeRow);
    alerts.innerHTML=markup;
    showStamp();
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

  function renderMessages(){
    const m=nwsMessages?.generation===locSeq?nwsMessages:null, now=Date.now(), box=get("areaMessages");
    const ok=m?.status==="ready"&&feedState(feedChecks.afd,now,FEEDS.afd.age)==="ready"&&now-m.issuedAt<=NWS_MESSAGES_MAX_AGE&&
      (!m.sectionIssuedAt||now-m.sectionIssuedAt<=NWS_MESSAGES_MAX_AGE);
    const teaser=get("areaTeaser"), townTeaser=get("townTeaser");
    // A message whose stated time has passed never leads or counts. It stays in the full list.
    const active=ok?nwsSplitMessages(m,now).current:[];
    const count=ok?active.length+" message"+(active.length===1?"":"s"):"";
    teaser.querySelector("strong").textContent="NWS · "+count;
    townTeaser.querySelector("b").textContent=(active.length>1?"All "+count:count||"Details")+" ↓";
    // The region leads with the message about the next 24 hours at its own airports.
    const local=ahead.hours(now);
    // Without any airport hours the plain NWS order stands, as before.
    const issuedAt=ok?Math.min(m.issuedAt,m.sectionIssuedAt||Infinity):0;
    const pool=active.length&&local.some(h=>h.length)?areaFlaggedMessages(active,issuedAt,now):[];
    const flagged=pool.length?areaLeadMessage(pool,local):"";
    const first=flagged||(active.length?areaLeadMessage(active,local):"");
    // The outlook decides whether the messages or a forecast change leads.
    ahead.paint(first,flagged);
    if(teaser.querySelector("span").textContent!==first) teaser.querySelector("span").textContent=first;
    const stale=m?.status==="stale"||(!ok&&m?.status==="ready");
    const fallback=!m?"Checking messages…":stale?"Regional messages are stale.":"Regional messages unavailable.";
    // A town leads with the message about its own next 24 hours, then with a hazard NWS flags for today
    // unless the message places it somewhere else.
    const hourly=ok&&feedState(feedChecks.hourly,now,FEEDS.hourly.age)==="ready"?bottomLineHours(forecastWindowHours(smart.hourlyAll,24,now)):[];
    const today=nwsTodayHazards(active,issuedAt,now).filter(t=>!messageElsewhere(t,current));
    const townLead=ok?townLeadMessage(active,hourly,today):fallback, townText=townTeaser.querySelector("span");
    if(townText.textContent!==townLead) townText.textContent=townLead;
    // The strip is for a hazard or a problem. Without one, the headline carries a short link instead.
    const calm=ok&&(!active.length||!nwsHazards([townLead]).length);
    townTeaser.hidden=calm&&!get("dayAhead").hidden||ok&&!active.length;
    const link=WeatherDesk.messages, words=ok&&active.length?"NWS messages, "+clock(m.issuedAt):"";
    link.hidden=!words||!townTeaser.hidden;
    if(link.textContent!==words) link.textContent=words;
    townTeaser.querySelector("strong").textContent="Regional · NWS St. Louis"+(ok?" · "+
      (weatherParts(m.issuedAt).key===weatherParts(now).key?"":weatherTime(m.issuedAt,{weekday:"short"})+" ")+clock(m.issuedAt):"");
    const text=ok?nwsMessageLists(m,now,'area-message-list'):
      '<p class="area-missing">'+(m?'Current messages unavailable. <a href="https://www.weather.gov/lsx/">Read the NWS outlook ↗</a>':'Checking the latest discussion…')+'</p>';
    if(box.dataset.markup!==text){
      box.innerHTML=text; box.dataset.markup=text;
    }
    const issued=ok?"Issued "+alertEndText(m.issuedAt)+" CT":"";
    if(get("areaIssued").textContent!==issued) get("areaIssued").textContent=issued;
  }

  // Fixed samples across the CWA. Only the public station and its own LSX
  // grid may populate a row. A gap never borrows the selected town's data.
  const wide=[["KUIN","Quincy"],["KCOU","Columbia"],["KSTL","St. Louis"],["KSLO","Salem, IL"],["KFAM","Farmington"]]
    .map(([id,name])=>({...STN_LIST.find(s=>s.id===id),name}));
  const nearby=[wide[2],...[
    ["KSUS","Chesterfield"],["KSET","St. Charles"],["KCPS","Cahokia"],
    ["KALN","East Alton"],["KBLV","Belleville"]
  ].map(([id,name])=>({...STN_LIST.find(s=>s.id===id),name}))];
  // Map-only airports, all inside the LSX boundary. They never affect the metro table or headline.
  const regionStations=[["KUIN","Quincy"],["KCOU","Columbia"],["KFAM","Farmington"],["KSLO","Salem, IL"],["KSTL","St. Louis"],
    ["K3LF","Litchfield",39.16,-89.67],["KSAR","Sparta"],["KPPQ","Pittsfield"],["KJEF","Jefferson City"]]
    .map(([id,name,lat,lon])=>({...(STN_LIST.find(s=>s.id===id)||{id,lat,lon}),name}));
  // Warnings and radar must keep working if the outlook file fails to load.
  const ahead=typeof createAreaOutlook==="function"?
    createAreaOutlook(wide.map(site=>({name:site.name,grid:()=>grid(site)})),coverage,renderAlerts,renderMessages,()=>metro?"St. Louis":""):
    {refresh(){},context:()=>"",hours:()=>[],paint(){
      get("areaNext").innerHTML='<small>72-hour outlook unavailable. Reload the page to try again.</small>';
      get("areaAhead")?.remove();
    }};
  const readings=get("areaReadings");
  let manualReadings=false;
  readings.querySelector("summary").onclick=()=>{manualReadings=true;};
  get("sampleLink").addEventListener("click",()=>{manualReadings=true;readings.open=true;});
  let metro=true, sites=nearby, nextCheck=0, loading=false, pending=false;
  const switcher=get("areaSwitch");
  function geography(){
    manualReadings=false;
    sites=metro?nearby:wide;
    switcher.textContent=metro?"Wider region":"Metro view";
    get("areaTitle").textContent=metro?"St. Louis metro":"Wider region";
    get("areaCaption").textContent=metro?"St. Louis metro airports":"Across the region";
    get("sampleLink").firstElementChild.textContent=metro?"Around the metro":"Around the region";
    quietView=false;
    whole=!metro||priority.size>0;
    root.dataset.radarScope=whole?"area":"metro";
  }
  try{metro=localStorage.getItem("lsxDeskMap")!=="wide";}catch{}
  geography();
  switcher.onclick=()=>{
    metro=!metro;
    try{localStorage.setItem("lsxDeskMap",metro?"metro":"wide");}catch{}
    geography();
    ahead.paint();
    renderSites();
    mapScope();
    refresh(true,false);
  };
  // Share the airport lookup with the 72-hour outlook, independently of
  // the selected town and its cancellation signal.
  function grid(site){
    if(!site.lookup) site.lookup=getJSON(API+"/points/"+site.lat+","+site.lon,HEADERS).then(point=>{
      const p=point?.properties;
      if(p?.cwa!=="LSX"||!/^https:\/\/api\.weather\.gov\/gridpoints\/LSX\/\d+,\d+\/forecast$/.test(p.forecast))
        throw new Error("Unexpected forecast grid");
      return p.forecast.slice(0,-9);
    }).catch(error=>{site.lookup=null;throw error;});
    return site.lookup;
  }
  async function forecast(site){
    const url=await grid(site);
    const d=WeatherContracts.forecast(await getJSON(url+"/forecast",HEADERS),Date.now());
    site.forecast=d?.properties;
    site.checked=Date.now();
  }
  async function observation(site){
    const obs=await latestObservation(site.id);
    const p=obs?.properties, station=p?.station;
    const verified=typeof station==="string"&&station.split("/").pop()===site.id;
    // A response that cannot verify the station must not keep its row
    // looking current. Other stations and this station's forecast still stand.
    site.reading=verified?WeatherContracts.observation(obs,Date.now(),null,true):null;
    site.condition=site.reading&&typeof p.textDescription==="string"?p.textDescription.trim():"";
  }
  function outlook(periods,now){
    const box=get("areaDays"), today=weatherParts(now).key;
    const dates=pairForecastPeriods(periods).filter(d=>d.day&&forecastCalendarKey(d.day)>today).slice(0,5);
    const markup=dates.map(({day,night})=>{
      const validNight=night&&Date.parse(night.startTime)===Date.parse(day.endTime)?night:null;
      const chances=[precipChance(day.probabilityOfPrecipitation),precipChance(validNight?.probabilityOfPrecipitation)];
      const pop=chances.includes(null)?null:Math.max(...chances);
      const icon=validNight&&pop!=null&&chances[1]>=30&&chances[1]>chances[0]?validNight:day;
      const name=weatherTime(day.startTime,{weekday:"short"});
      return '<div><strong>'+name+'</strong>'+wxImg(icon.shortForecast,icon.isDaytime,34,true)+
        '<span><b>'+day.temperature+'°</b> / '+(validNight?validNight.temperature+'°':"—")+'</span>'+
        '<small>'+(pop==null?"—":pop<10?"&lt;10%":pop+"%")+'</small></div>';
    }).join("");
    const html=markup?'<div class="area-strip">'+markup+'</div><small>High / low · Higher chance of precipitation by day or night'+
      (dates.length<5||markup.includes("—")?" · Some data unavailable":"")+'</small>':(loading?"Checking forecast…":"Forecast unavailable");
    if(box.dataset.markup!==html){box.innerHTML=html;box.dataset.markup=html;}
  }
  function renderSites(){
    const now=Date.now(), observations=[], forecasts=[], gusts=[], plotted=[];
    const periodName=p=>p.isDaytime?"Today's high":weatherParts(now).hour<6?"Overnight low":"Tonight's low";
    const samples=sites.map(s=>{
      const obs=s.reading&&now-s.reading.time<=WeatherContracts.policy.observationAge?s.reading:null;
      const d=s.forecast;
      const fresh=d&&now-s.checked<hour&&WeatherContracts.sourceState(d.updateTime||d.generatedAt,now,WeatherContracts.policy.localForecastAge).state==="ready";
      const periods=fresh?d.periods:[];
      if(s.id==="KSTL") outlook(periods,now);
      const active=periods.find(p=>Date.parse(p.startTime)<=now&&Date.parse(p.endTime)>now);
      let next=active;
      const temp=obs?Math.round(obs.temperature):null;
      const peak=WeatherDesk.observedHigh(s.id,temp,obs?.time);
      if(next?.isDaytime&&(weatherParts(now).hour>=15||peak!=null&&peak>=next.temperature)){
        const end=Date.parse(next.endTime);
        next=periods.find(p=>!p.isDaytime&&Date.parse(p.startTime)===end);
      }
      const value=next?.temperature;
      if(obs){
        observations.push({site:s.name,temp,time:obs.time,condition:s.condition});
        if(obs.gust!=null) gusts.push(Math.round(obs.gust));
        plotted.push({id:s.id,lat:s.lat,lon:s.lon,tempF:temp,ts:new Date(obs.time).toISOString(),verified:true});
      }
      if(next) forecasts.push({site:s.name,temp:value,period:periodName(next)});
      const pop=precipChance(next?.probabilityOfPrecipitation);
      const dryPeriods=pop!=null&&pop<10&&(precipChance(active?.probabilityOfPrecipitation)??100)<10;
      return {s,obs,temp,active,next,value,pop,dryPeriods};
    });
    const dry=samples.every(x=>x.pop!=null&&x.pop<10);
    const rows=samples.map(({s,obs,temp,next,value,pop})=>{
      const chance=pop==null?"Chance unavailable":(pop<10?"&lt;10":pop)+"% precip.";
      return '<tr data-station="'+s.id+'"><th scope="row" title="'+s.id+'">'+s.name+(metro?'<small>'+esc(s.n)+'</small>':'')+'</th><td>'+
        (obs?'<b>'+temp+'°</b> '+esc(s.condition)+'<small>'+(observationTime(obs.time,now)||clock(obs.time))+'</small>':"No recent report")+'</td><td>'+
        (next?'<b>'+value+'°</b> '+(next.isDaytime?"high":periodName(next))+
          (dry?"<br>":'<small>'+chance+'</small>')+esc(next.shortForecast):"Unavailable")+'</td></tr>';
    }).join("");
    // Use reports as a proxy for dry conditions. Never infer dry weather from a missing radar frame.
    const described=observations.filter(x=>x.condition);
    const clearReports=described.length>=3&&described.every(x=>
      /^(fair|clear|mostly clear|sunny|mostly sunny|partly cloudy|cloudy|mostly cloudy|overcast)$/i.test(x.condition));
    const wetPattern=/rain|snow|drizzle|thunder|\bt-?storm|sleet|shower|freezing/i;
    // A table row may already show tonight while the afternoon is still wet.
    const wetPeriod=p=>precipChance(p?.probabilityOfPrecipitation)>=30||wetPattern.test(p?.shortForecast||"");
    const wetWeather=observations.some(x=>wetPattern.test(x.condition))||
      samples.some(x=>wetPeriod(x.active)||wetPeriod(x.next));
    // Wait for the first observation requests to settle. An offline station
    // supplies no sky evidence and must still have fresh, dry forecasts.
    const missingCovered=samples.every(x=>(x.obs&&x.s.condition)||x.dryPeriods);
    const alertsKnown=!overdue(now)&&!incomplete;
    const quiet=alertsKnown&&clearReports&&sites.every(s=>s.checkedObservation)&&
      samples.every(x=>x.dryPeriods)&&!wetWeather&&!priority.size;
    root.dataset.areaRadar=priority.size?"warning":wetWeather?"wet":quiet?"quiet":"normal";
    // Widen once on entry to quiet weather. Keep manual framing on routine
    // refreshes. A new warning or watch owns the camera independently. A missed alert
    // check says nothing about the weather, so it cannot move the map.
    if(alertsKnown&&quietView!==quiet){
      quietView=quiet;
      if(metro&&!priority.size&&!explored()) frame(quiet);
    }
    WeatherDesk.syncEchoNote();
    plotted.sort((a,b)=>a.tempF-b.tempF);
    const markers=clearReports&&missingCovered&&!priority.size&&!wetWeather?[plotted[0],plotted.at(-1),...plotted.slice(1,-1)]:[];
    if(JSON.stringify(markers)!==JSON.stringify(autoStations)){
      autoStations=markers;
      if(plot.value==="auto") drawStations();
    }
    const temps=observations.map(x=>x.temp), conditions=[...new Set(observations.map(x=>x.condition).filter(Boolean))];
    const span=values=>Math.min(...values)===Math.max(...values)?Math.min(...values):Math.min(...values)+"–"+Math.max(...values);
    const wet=conditions.find(c=>/rain|snow|drizzle|thunder|\bt-?storm|sleet|freezing|fog/i.test(c));
    const sky=conditions.length>2?(wet?wet+" in places":"Mixed skies"):conditions.join(" / ");
    const times=observations.map(x=>x.time);
    const asOf=times.length?observationTime(Math.max(...times),now):"";
    const currentText=temps.length?span(temps)+"° · "+(sky||"Conditions unavailable")+
      (asOf?" · "+asOf:""):loading?"Checking conditions…":"No recent reports";
    if(get("areaNow").textContent!==currentText) get("areaNow").textContent=currentText;
    get("areaGust").hidden=!gusts.some(g=>g>25);
    if(!get("areaGust").hidden) get("areaGust").textContent="Reported gusts "+span(gusts)+" mph";
    const target=get("areaTarget");
    const period=forecasts[0]?.period;
    const comparable=period&&forecasts.every(x=>x.period===period);
    const heading=!comparable?"Forecast":period;
    if(target.textContent!==heading) target.textContent=heading;
    // Show the span of *available samples*, never an area-wide extreme.
    function pair(list){
      list.sort((a,b)=>a.temp-b.temp);
      const label=x=>'<span>'+x.site+' <b>'+x.temp+'°</b></span>';
      if(!list.length) return loading?"Checking…":"Unavailable";
      if(list.length===1) return label(list[0]);
      if(list[0].temp===list.at(-1).temp) return '<span><b>'+list[0].temp+'°</b> at '+list.length+' sites</span>';
      return '<span>Coolest '+label(list[0])+'</span> <span>Warmest '+label(list.at(-1))+'</span>';
    }
    const range=get("areaRange");
    if(!loading&&!manualReadings){
      const similar=metro&&temps.length>=4&&Math.max(...temps)-Math.min(...temps)<=4&&conditions.length===1&&!wetWeather;
      readings.open=!similar;
    }
    const observed=times.length&&Math.max(...times)-Math.min(...times)<60000?" · "+clock(times[0]):"";
    const sampleSummary=list=>pair(list)+(list.length>0&&list.length<sites.length?
      '<small>'+list.length+' of '+sites.length+' stations</small>':"");
    const summary='<div><strong>Observed'+observed+'</strong><span>'+sampleSummary(observations)+'</span></div>'+
      '<div><strong>'+target.textContent+'</strong><span>'+(forecasts.length&&!comparable?"See station periods":sampleSummary(forecasts))+'</span></div>';
    if(range.dataset.summary!==summary){range.innerHTML=summary;range.dataset.summary=summary;}
    const table=get("areaSites");
    if(table.dataset.rows!==rows){table.innerHTML=rows;table.dataset.rows=rows;}
    get("areaDataNote").textContent=loading?"Checking station and forecast data…":
      (temps.length<sites.length?temps.length+" of "+sites.length+" stations reporting. ":"")+
      (dry?"Precipitation below 10% at all "+sites.length+" stations. ":"")+
      "Airport readings and local forecasts · Fahrenheit · Central time";
  }
  function refresh(force,includeOutlook=true){
    if(includeOutlook) ahead.refresh(force);
    const now=Date.now();
    if(loading){pending=pending||force;return;}
    if(!force&&now<nextCheck)return;
    nextCheck=now+10*60000;
    loading=true;
    renderSites();
    Promise.allSettled(regionStations.map(s=>observation(s).catch(()=>{s.reading=null;}))).then(()=>{
      if(plot.value==="auto") drawStations();
    });
    Promise.allSettled(sites.flatMap(s=>[
      observation(s).catch(()=>{s.reading=null;}).finally(()=>{s.checkedObservation=true;renderSites();}),
      forecast(s).catch(()=>{s.forecast=null;s.lookup=null;}).finally(renderSites)
    ])).then(()=>{loading=false;renderSites();if(pending){pending=false;refresh(true,false);}});
  }
  function tick(){
    queueMicrotask(updateTown);
    renderAlerts();
    renderMessages();
    renderSites();
    if(regional()&&plot.value&&(lastStations!==stnObs||Date.now()>nextExpiry)) drawStations();
  }
  scope(initialScope(),false);
  const listed=event=>regionalAlerts.some(f=>f.properties.event===event);
  return {locationSelected,regional,confirmed,listed,uncertain:()=>failed||incomplete,bulletinKey,focusAlert,warning:()=>warning,fitArea,attachMap,coverage,receiveAlerts,refresh,tick,renderAlerts,renderMessages};
})();
