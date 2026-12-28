/* Weather desk, the default layout. ?desk=0 opens the classic one. Keep the original feed loaders, saved layout, warnings,
   radar and forecast controls as the only owners of their respective data. */
var WeatherDesk=(function(){
  "use strict";
  if(new URLSearchParams(location.search).get("desk")==="0") return null;
  const get=id=>document.getElementById(id), root=document.documentElement;
  const template=get("deskTemplate").content;
  const take=id=>template.querySelector("#"+id);
  const card=get("currentCard"), band=document.querySelector(".top-band");
  const station=take("deskStation"), changed=take("deskChanges");
  const date=document.createElement("span");
  root.classList.add("desk");
  document.querySelector(".logo").replaceWith(template.querySelector(".desk-mark"));
  document.querySelector(".brand-word").textContent="Weather";
  get("stickyLocation").querySelector("use").setAttribute("href","#i-pin");
  const heading=card.querySelector("h2");
  heading.firstChild.textContent="";
  heading.prepend(date);
  card.prepend(take("deskScene"));
  card.append(station);
  station.textContent="Details";
  station.setAttribute("aria-label","Station details");
  station.onclick=()=>station.setAttribute("aria-expanded",String(card.classList.toggle("desk-expanded")));

  // The headline reads first, then the temperature. Your day follows the radar on every screen: the
  // 72-hour chart under it already has the hours. The card keeps its ID, so saved links work.
  const day=get("glanceCard"), when=get("dayAhead");
  heading.after(when);
  when.querySelector("a").remove();
  const messages=document.createElement("a");
  messages.id="dayMessages";messages.href="#callCard";
  when.append(messages);
  get("glance").before(changed);
  const more=document.createElement("div");
  more.className="desk-more";
  more.append(get("weatherTimeline"),get("glanceWhy"));
  day.append(more);
  band.after(day);

  // The warning control updates the text of its link on transitions.
  const icons=["alert","sun","target","stats","record","info"];
  const nav=document.querySelectorAll("#jumpNav > a,#jumpMore");
  function addIcon(link,i){
    if(!link.querySelector("svg")) link.insertAdjacentHTML("afterbegin",
      '<svg class="ic" aria-hidden="true"><use href="#i-'+icons[i]+'"/></svg>');
  }
  nav.forEach(addIcon);
  new MutationObserver(()=>addIcon(nav[0],0)).observe(nav[0],{childList:true});

  const options=document.querySelector("#radarCard .radar-options");
  const layers=document.createElement("details"), toggle=document.createElement("summary");
  layers.id="deskLayers";
  toggle.textContent="Layers";
  layers.append(toggle);
  const right=document.querySelector("#radarCard .rs-right");
  right.prepend(layers);
  layers.append(options);
  /* The menu lists every product, one at a time, then what can sit on top of it. Outside the menu
     (fullscreen) the same choice is the compact #radarProduct select; CSS shows one of the two. */
  const pick=document.createElement("fieldset"), over=document.createElement("fieldset");
  pick.id="layerPick";over.id="layerOver";
  pick.innerHTML="<legend>Show one</legend>"+Object.entries(RADAR_PRODUCTS).map(([id,p])=>
    '<label><input type="radio" name="radarLayer" value="'+id+'">'+p.name+"</label>").join("");
  over.innerHTML="<legend>On top</legend>";
  pick.querySelector("label").after(options.querySelector(".radar-sources"));
  over.append(get("rsTabs"));
  const always=document.createElement("p");
  always.textContent="Warnings, watches and storm reports always show.";
  options.append(pick,over,always);
  pick.addEventListener("change",e=>chooseRadarProduct(e.target.value));
  // A tap closes the menu so the new layer is visible. Arrow keys, which also send a click, do not.
  pick.addEventListener("click",e=>{
    if(!e.detail||!e.target.closest("label")) return;
    setTimeout(()=>{layers.open=false;toggle.focus({preventScroll:true});});
  });
  // Fullscreen has a separate height budget and its own focus trap.
  document.addEventListener("radarfullscreenchange",()=>{
    layers.open=false;
    layers.hidden=radarFull;
    if(radarFull) get("radarProductNote").before(options);
    else layers.append(options);
  });
  document.addEventListener("click",e=>{if(!layers.contains(e.target)) layers.open=false;});
  layers.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&layers.open){ layers.open=false;toggle.focus(); }
  });
  function syncEchoNote(){
    const note=get("echoNote");
    if(note) note.hidden=root.dataset.areaRadar!=="quiet"||!skyOn.radar||radarView.source!=="klsx"||radarView.product!=="reflectivity"||radarDown();
  }
  function radarTitle(){
    syncEchoNote();
    const local=radarView.source==="klsx"&&radarView.product==="reflectivity"&&root.classList.contains("area-mode");
    get("skyTitle").textContent=skyOn.radar?(local?(root.dataset.radarScope==="metro"?"Metro radar":"St. Louis area radar"):
      radarProduct().title)+(skyOn.sat?" + satellite":""):skyOn.sat?"Satellite":"Map";
  }

  let source, stamp, slots=[];
  const hour=3600000;
  // During the Central fall-back hour, the same clock label denotes two instants.
  function repeated(d){
    const wall=weatherParts(d);
    return [-hour,hour].some(offset=>{
      const other=weatherParts(+d+offset);
      return wall.key===other.key&&wall.hour===other.hour;
    });
  }
  function hourWord(d,base){
    if(!repeated(d)) return whenWord(d,base);
    return weatherTime(d,{hour:"numeric",timeZoneName:"short"})+
      (weatherParts(d).key===weatherParts(base).key?"":" tomorrow");
  }
  function briefing(H,now){
    if(!dayAheadText(H,now)) return "";
    // The change starts from the station's reading while it is fresh, or else from the forecast for this hour.
    const seen=heroNow.observation?.raw, fresh=!!seen&&currentObservationFresh(seen,now);
    const next=H.slice(0,6), start=fresh&&Number.isFinite(heroNow.observation.t)?heroNow.observation.t:H[0].t;
    // Name the high and the low ahead, in the order they come, each at the hour it is first reached.
    // Each must be 2° or more from now, and the forecast must be heading that way itself: an hour it
    // had too warm is not a town warming up.
    const real=next.filter(h=>Math.abs(h.t-start)>=2&&(h.t-start)*(h.t-H[0].t)>0);
    const turns=[1,-1].flatMap(way=>{
      const side=real.filter(h=>(h.t-start)*way>0);
      return side.length?side.reduce((best,h)=>(h.t-best.t)*way>0?h:best):[];
    }).sort((a,b)=>a.d-b.d);
    const turn=turns.at(-1)||next[5];
    const lead=turns.map((h,i)=>{
      const change=h.t-(i?turns[0].t:start), drop=change<=-10;
      return (i?drop?"then dropping to ":"then ":change>0?"Warming to ":drop?"Dropping to ":"Cooling to ")+
        h.t+"° by "+hourWord(h.d,new Date(now));
    }).join(", ")||"Around "+turn.t+"° at "+hourWord(turn.d,new Date(now));
    let high="";
    if(feedState(feedChecks.daily,now,FEEDS.daily.age)==="ready"){
      const tomorrow=weatherParts(weatherDay(now).getTime()+86400000).key;
      const day=smart.days?.find(d=>d.day&&forecastCalendarKey(d.day)===tomorrow)?.day;
      if(day) high="Tomorrow’s high "+day.temperature+"°";
    }
    // One plain sentence leads when all 24 hours support it. The change in temperature follows it.
    // Rain, snow or thunder at the station right now overrules a dry first sentence.
    const wet=fresh&&/rain|drizzle|shower|snow|flurr|sleet|ice pellets|hail|thunder/i.test(seen.textDescription||"");
    const plain=plainHeadline(H,now);
    if(plain&&!(wet&&/^Dry/.test(plain.title))){
      const windy=next.find(h=>h.mph>=25), foggy=next.find(h=>h.fog);
      return [plain.title,
        plain.peak&&(plain.kind?plain.kind.charAt(0).toUpperCase()+plain.kind.slice(1)+" chance peaks at ":"Chance peaks at ")+plain.peak.pop+"% around "+hourWord(plain.peak.d,new Date(now)),
        windy?"Strong winds around "+hourWord(windy.d,new Date(now)):foggy&&foggy.condition+" around "+hourWord(foggy.d,new Date(now)),
        lead,!plain.peak&&high].filter(Boolean).join(" · ");
    }
    const details=[];
    const concern=next.find(h=>h.thund||h.wint)||next.find(h=>h.fog||h.mph>=25);
    if(concern) details.push((concern.thund||concern.wint||concern.fog?concern.condition:"Strong winds")+" around "+hourWord(concern.d,new Date(now)));
    else if(turn.condition) details.push(turn.condition);
    if(high) details.push(high);
    return [lead,...details].join(" · ");
  }
  // Remember just one public NWS grid. Never store device coordinates or a town history.
  const historyKey="lsxDeskHourly_v1";
  let previous=null, viewed=null;
  function compare(){
    const panel=changed;
    panel.hidden=true;
    const feed=globalThis.nwsLocalForecast, now=Date.now();
    if(root.classList.contains("area-mode")||!slots.some(Boolean)||!feed?.grid||feed.generation!==locSeq||
       feed.hourly?.properties.periods!==source||feedState(feedChecks.hourly,now,FEEDS.hourly.age)!=="ready") return;
    const issued=feedChecks.hourly.issuedAt;
    if(!issued) return;
    if(viewed?.issued!==issued||viewed.grid!==feed.grid){
      let prior=viewed;
      try{prior=JSON.parse(localStorage.getItem(historyKey))||prior;}catch{}
      if(prior?.grid===feed.grid&&prior.issued>issued&&prior.issued<=now) return;
      previous=prior;
      viewed={grid:feed.grid,issued,checked:now,rows:slots.filter(Boolean).map(h=>[+h.d,h.t,h.pop])};
      try{localStorage.setItem(historyKey,JSON.stringify(viewed));}catch{}
    }
    if(!previous||previous.grid!==feed.grid||!Number.isFinite(previous.checked)||previous.checked>=now||
       now-previous.checked>24*hour||!Number.isFinite(previous.issued)||previous.issued>=issued||
       !Array.isArray(previous.rows)) return;
    const changes=[];
    for(const [key,col,threshold,label,unit] of [["pop",2,20,"Precipitation","%"],["t",1,5,"Temperature","°"]]){
      let best=0, text="";
      for(const h of slots){
        if(!h||!Number.isFinite(h[key])) continue;
        const before=previous.rows.find(row=>Array.isArray(row)&&row[0]===+h.d)?.[col];
        if(!Number.isFinite(before)) continue;
        const diff=Math.abs(h[key]-before);
        if(diff>=threshold&&diff>best){
          best=diff;
          text=label+" at "+hourWord(h.d,new Date(now))+" · "+before+unit+" → "+h[key]+unit;
        }
      }
      if(text) changes.push(text);
    }
    if(!changes.length) return;
    const stamp=weatherTime(previous.checked,{weekday:"short",hour:"numeric",minute:"2-digit"});
    panel.querySelector("strong").textContent="Since you checked "+stamp+" CT";
    panel.querySelector("span").textContent=changes.join("\n");
    panel.hidden=false;
  }
  function reset(){
    root.dataset.townRadar="normal";
    stamp=source=null;
    slots=[];
    changed.hidden=true;
    card.classList.remove("desk-expanded");
    station.setAttribute("aria-expanded","false");
  }
  function sync(){
    const now=Date.now(), start=Math.floor(now/hour)*hour;
    const ready=feedState(feedChecks.hourly,now,FEEDS.hourly.age)==="ready";
    const alertsClear=feedState(feedChecks.alerts,now,FEEDS.alerts.age)==="ready"&&!callLocalAlert;
    const key=[locSeq,start,ready,alertsClear].join("|");
    const label=get("dayAheadText");
    if(!get("dayAhead").hidden&&!label.firstElementChild){
      const [lead,...detail]=label.textContent.split(" · ");
      const title=document.createElement("strong");
      title.textContent=lead;
      const separator=document.createElement("span");
      separator.className="sr";
      separator.textContent=detail.length?" · ":"";
      label.replaceChildren(title,separator,detail.join(" · "));
    }
    date.textContent=weatherTime(now,{weekday:"long",month:"long",day:"numeric"});
    station.hidden=!get("current").querySelector(".cc-grid");
    if(key===stamp&&source===smart.hourlyAll) return;
    stamp=key;source=smart.hourlyAll;
    const periods=ready?forecastWindowHours(source,24,now):[];
    const valid=bottomLineHours(periods).map((h,i)=>({...h,wind:hourlyWindLabel(periods[i])})).filter(h=>
      (+h.d-start)%hour===0&&+h.end===+h.d+hour);
    const soon=valid.filter(h=>+h.d<start+6*hour);
    root.dataset.townRadar=soon.some(h=>h.thund)?"warning":
      soon.some(h=>h.pop>=30||h.wint||/snow|rain|shower|drizzle/i.test(h.condition))?"wet":
      alertsClear&&soon.length===6&&soon.every((h,i)=>+h.d===start+i*hour&&h.pop!=null&&h.pop<20)?"quiet":"normal";
    const byTime=new Map(valid.map(h=>[+h.d,h]));
    slots=Array.from({length:24},(_,i)=>byTime.get(start+i*hour));
    compare();
  }
  // Only readings actually seen this Central day, scoped to the reporting station.
  const highs=new Map();
  function observedHigh(id,temp,time){
    const date=weatherParts().key, prior=highs.get(id);
    let high=prior?.date===date?prior.high:null;
    if(id&&Number.isFinite(temp)&&time&&weatherParts(time).key===date){
      high=Math.max(high??temp,temp);
      highs.set(id,{date,high});
    }
    return high;
  }
  return {messages,compare,briefing,sync,reset,radarTitle,syncEchoNote,observedHigh};
})();
