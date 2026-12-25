/* Weather desk, the default layout. ?desk=0 opens the classic one. Keep the original feed loaders, saved layout, warnings,
   radar and forecast controls as the only owners of their respective data. */
var WeatherDesk=(function(){
  "use strict";
  if(new URLSearchParams(location.search).get("desk")==="0") return null;
  const get=id=>document.getElementById(id), root=document.documentElement;
  const template=get("deskTemplate").content;
  const take=id=>template.querySelector("#"+id);
  const card=get("currentCard"), band=document.querySelector(".top-band");
  const station=take("deskStation"), hours=take("deskHours"), rail=hours.querySelector("#deskRail");
  const date=document.createElement("span"), mobile=matchMedia("(max-width: 900px)");
  const hourlyLink=document.querySelector('#jumpNav a[href="#h24Card"]');
  root.classList.add("desk");
  document.querySelector(".logo").replaceWith(template.querySelector(".desk-mark"));
  document.querySelector(".brand-word").textContent="Weather";
  get("stickyLocation").querySelector("use").setAttribute("href","#i-pin");
  const heading=card.querySelector("h2");
  heading.firstChild.textContent="";
  heading.prepend(date);
  card.prepend(take("deskScene"));
  card.append(get("dayAhead"),station);
  station.textContent="Details";
  station.setAttribute("aria-label","Station details");
  station.onclick=()=>station.setAttribute("aria-expanded",String(card.classList.toggle("desk-expanded")));

  // One "Next 24 hours" section: the hourly strip, then the rows. The card and the strip keep
  // their IDs, so saved links work. It sits before the map on a phone and under the stage on desktop.
  const day=get("glanceCard"), tools=take("deskTools");
  get("glanceTitle").textContent=get("dayAhead").querySelector("a").textContent="Next 24 hours";
  get("glanceScope").replaceWith(tools);
  get("glance").before(hours);
  const more=document.createElement("div");
  more.className="desk-more";
  more.append(get("weatherTimeline"),get("glanceWhy"));
  day.append(more);
  function placeDay(){
    const focused=document.activeElement;
    if(mobile.matches) card.after(day);
    else band.after(day);
    if(day.contains(focused)) focused.focus({preventScroll:true});
  }
  placeDay();
  mobile.addEventListener("change",placeDay);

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

  let source, stamp, selected, slots=[];
  const hour=3600000;
  const clock=h=>weatherTime(h.d,{hour:"numeric"});
  const precip=h=>h.pop==null?"—":h.pop+"%";
  function edges(){
    get("deskPrev").disabled=rail.scrollLeft<=1;
    get("deskNext").disabled=rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-1;
  }
  rail.addEventListener("scroll",edges,{passive:true});
  new ResizeObserver(edges).observe(rail);
  function read(h){
    selected=+h.d;
    for(const b of rail.querySelectorAll("button")){
      const active=Number(b.dataset.time)===selected;
      b.setAttribute("aria-pressed",String(active));
      b.tabIndex=active?0:-1;
    }
    const name=weatherTime(h.d,{weekday:"short",hour:"numeric",timeZoneName:"short"});
    get("deskReading").textContent=[name,h.t+"°",h.condition||"Conditions unavailable",
      h.pop==null?"Precip. unavailable":precip(h)+" precip.",h.wind?"Wind "+h.wind:"Wind unavailable"].join("  ·  ");
  }
  function choose(button,focus){
    if(!button) return;
    const h=slots.find(item=>item&&+item.d===Number(button.dataset.time));
    if(!h) return;
    read(h);
    if(focus) button.focus({preventScroll:true});
    const left=button.offsetLeft, right=left+button.offsetWidth;
    if(left<rail.scrollLeft||right>rail.scrollLeft+rail.clientWidth)
      rail.scrollLeft=left-(rail.clientWidth-button.offsetWidth)/2;
    // Forward the exact timestamp to the full forecast, including after a gap.
    const cursor=get("hourlyCursor");
    if(cursor){
      const i=forecastWindowHours(renderHourly24._hrs,hourlyHours,Date.now()).findIndex(p=>Date.parse(p.startTime)===selected);
      if(i>=0){cursor.value=i;cursor.dispatchEvent(new Event("input"));}
    }
  }
  rail.addEventListener("click",e=>choose(e.target.closest("button"),false));
  rail.addEventListener("keydown",e=>{
    const buttons=Array.from(rail.querySelectorAll("button")), i=buttons.indexOf(e.target);
    const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:buttons.length-1}[e.key];
    if(i<0||next==null||e.altKey||e.metaKey||e.ctrlKey) return;
    e.preventDefault();
    choose(buttons[next],true);
  });
  for(const [id,direction] of [["deskPrev",-1],["deskNext",1]]){
    get(id).onclick=()=>rail.scrollBy({left:direction*rail.clientWidth*.85});
  }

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
    const next=H.slice(0,6), away=h=>Math.abs(h.t-H[0].t);
    // Name the reading farthest from now at the hour it is first reached. A peak or low can fall
    // before the sixth hour. When a rise and a fall match, the later one is the bigger swing.
    const far=Math.max(...next.map(away)), extreme=[...next].reverse().find(h=>away(h)===far).t;
    const turn=far<4?next[5]:next.find(h=>h.t===extreme), change=turn.t-H[0].t;
    const trend=far<4?"Around ":change>0?"Warming to ":change<=-10?"Dropping to ":"Cooling to ";
    const lead=trend+turn.t+"° by "+hourWord(turn.d,new Date(now));
    const details=[];
    const concern=next.find(h=>h.thund||h.wint)||next.find(h=>h.fog||h.mph>=25);
    if(concern) details.push((concern.thund||concern.wint||concern.fog?concern.condition:"Strong winds")+" around "+hourWord(concern.d,new Date(now)));
    else if(turn.condition) details.push(turn.condition);
    if(feedState(feedChecks.daily,now,FEEDS.daily.age)==="ready"){
      const tomorrow=weatherParts(weatherDay(now).getTime()+86400000).key;
      const day=smart.days?.find(d=>d.day&&forecastCalendarKey(d.day)===tomorrow)?.day;
      if(day) details.push("Tomorrow’s high "+day.temperature+"°");
    }
    return [lead,...details].join(" · ");
  }
  // Report the first continuous stretch of elevated hourly probabilities.
  // Gaps, wintry precipitation and thunder must never turn into a dry forecast.
  function timing(list){
    const first=list.findIndex(h=>h&&h.pop>=30);
    if(first<0){
      if(list.some(h=>!h||h.pop==null)) return "Some hourly precipitation chances are unavailable";
      if(list.some(h=>h.thund||h.wint||/rain|drizzle|shower/i.test(h.condition))) return "Precipitation possible · Hourly chances below 30%";
      return "Precipitation chances below 30% for the next 24 hours";
    }
    let end=first;
    while(list[end+1]?.pop>=30) end++;
    const group=list.slice(first,end+1);
    const rain=group.every(h=>!h.wint&&/rain|shower|drizzle/i.test(h.condition));
    const type=rain?"Rain":"Precipitation";
    const peak=Math.max(...group.map(h=>h.pop));
    const a=group[0].d, b=group.at(-1).end, base=new Date();
    const span=repeated(a)||repeated(b)?hourWord(a,base)+"–"+hourWord(b,base):windowSpan(a,b,base);
    return type+" possible · "+span+
      " · Up to "+peak+"%"+(group.some(h=>h.thund)?" · Thunderstorms possible":"");
  }
  function paint(start,valid){
    const focused=rail.contains(document.activeElement);
    const scroll=rail.scrollLeft;
    const byTime=new Map(valid.map(h=>[+h.d,h]));
    slots=Array.from({length:24},(_,i)=>byTime.get(start+i*hour));
    get("deskTiming").textContent=timing(slots);
    const temps=valid.map(h=>h.t),hi=Math.max(...temps),lo=Math.min(...temps);
    // Give each column its own half-segments. Missing hours break the line.
    const y=h=>24-(h.t-(lo+hi)/2)*34/Math.max(8,hi-lo);
    const half=(a,b)=>b?(y(a)+y(b))/2:y(a);
    rail.innerHTML=slots.map((h,i)=>{
      if(!h) return '<span class="desk-gap">'+esc(clock({d:start+i*hour}))+'<br>—</span>';
      const label=repeated(h.d)
        ?weatherTime(h.d,{hour:"numeric",timeZoneName:"short"}):clock(h);
      const line=(slots[i-1]?'M0 '+half(h,slots[i-1])+' L':'M')+'50 '+y(h)+(slots[i+1]?' L100 '+half(h,slots[i+1]):'');
      return '<button type="button" data-time="'+(+h.d)+'" aria-description="'+esc(h.condition+' · '+(h.pop==null?"Precipitation unavailable":"Chance of precipitation"))+'">'+
        '<span>'+esc(label)+'</span>'+(h.condition?wxImg(h.condition,h.day,32):'<span>—</span>')+'<b>'+h.t+'°</b>'+
        '<svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true"><path d="'+line+'"/></svg>'+
        '<i style="top:'+y(h)+'px"></i><span>'+precip(h)+'</span></button>';
    }).join("");
    read(byTime.get(selected)||valid[0]);
    rail.scrollLeft=scroll;
    edges();
    if(focused) rail.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  }
  // Remember just one public NWS grid. Never store device coordinates or a town history.
  const historyKey="lsxDeskHourly_v1";
  let previous=null, viewed=null;
  function compare(){
    const panel=get("deskChanges");
    panel.hidden=true;
    const feed=globalThis.nwsLocalForecast, now=Date.now();
    if(root.classList.contains("area-mode")||hours.hidden||!feed?.grid||feed.generation!==locSeq||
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
    stamp=source=selected=null;
    slots=[];
    hours.hidden=tools.hidden=true;
    rail.replaceChildren();
    get("deskReading").textContent="";
    hourlyLink.setAttribute("href","#h24Card");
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
    hours.hidden=tools.hidden=!valid.length;
    hourlyLink.setAttribute("href",hours.hidden?"#h24Card":"#deskHours");
    if(valid.length){paint(start,valid);compare();}
    else{
      rail.replaceChildren();
      get("deskReading").textContent=get("deskTiming").textContent="";
      get("deskChanges").hidden=true;
    }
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
  return {compare,briefing,sync,reset,radarTitle,syncEchoNote,observedHigh};
})();
