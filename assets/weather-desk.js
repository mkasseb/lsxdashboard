/* Opt-in weather desk. Keep the original feed loaders, saved layout, warnings,
   radar and forecast controls as the only owners of their respective data. */
var WeatherDesk=(function(){
  "use strict";
  if(new URLSearchParams(location.search).get("desk")!=="1") return null;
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

  // Keep the original anchor targets. The shorter forecast sits before the
  // map on a phone, then spans both desktop columns below the forecast stage.
  band.after(get("glanceCard"));
  function placeHours(){
    const focused=document.activeElement;
    if(mobile.matches) card.after(hours);
    else band.after(hours);
    if(hours.contains(focused)) focused.focus({preventScroll:true});
  }
  placeHours();
  mobile.addEventListener("change",placeHours);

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
  function radarTitle(){
    get("skyTitle").textContent=skyOn.radar?(radarView.source==="regional"?"Regional radar":
      radarView.product==="velocity"?"KLSX velocity":root.classList.contains("area-mode")?"Area radar":"Local radar")+(skyOn.sat?" + satellite":""):skyOn.sat?"Satellite":"Map";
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

  function paint(start,valid){
    const focused=rail.contains(document.activeElement);
    const scroll=rail.scrollLeft;
    const byTime=new Map(valid.map(h=>[+h.d,h]));
    slots=Array.from({length:24},(_,i)=>byTime.get(start+i*hour));
    const temps=valid.map(h=>h.t),hi=Math.max(...temps),lo=Math.min(...temps);
    // Give each column its own half-segments. Missing hours break the line.
    const y=h=>24-(h.t-(lo+hi)/2)*34/Math.max(8,hi-lo);
    const half=(a,b)=>b?(y(a)+y(b))/2:y(a);
    rail.innerHTML=slots.map((h,i)=>{
      if(!h) return '<span class="desk-gap">'+esc(clock({d:start+i*hour}))+'<br>—</span>';
      const label=valid.some(other=>other!==h&&other.hr===h.hr&&weatherParts(other.d).key===weatherParts(h.d).key)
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
  function reset(){
    stamp=source=selected=null;
    slots=[];
    hours.hidden=true;
    rail.replaceChildren();
    get("deskReading").textContent="";
    hourlyLink.setAttribute("href","#h24Card");
    card.classList.remove("desk-expanded");
    station.setAttribute("aria-expanded","false");
  }
  function sync(){
    const now=Date.now(), start=Math.floor(now/hour)*hour;
    const ready=feedState(feedChecks.hourly,now,FEEDS.hourly.age)==="ready";
    const key=[locSeq,start,ready].join("|");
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
    hours.hidden=!valid.length;
    hourlyLink.setAttribute("href",hours.hidden?"#h24Card":"#deskHours");
    if(valid.length) paint(start,valid);
    else{rail.replaceChildren();get("deskReading").textContent="";}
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
  return {sync,reset,radarTitle,observedHigh};
})();
