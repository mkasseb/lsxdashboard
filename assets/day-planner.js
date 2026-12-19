/* The short strip and comparison share the NWS hourly periods. Nothing here is
   persisted or allowed to outlive the hourly feed, location or storm transition. */
var DayPlanner=(function(){
  "use strict";
  const get=id=>document.getElementById(id);
  const strip=get("briefHours"), chart=get("briefChart"), modal=get("hourCompare");
  const station=get("stationToggle"), rows=get("compareRows");
  const hour=3600000, units={t:"°",pop:"%",mph:" mph"};
  let metric="pop", periods=[], hours=[], pairs=[], selected=null, compared=null, block=0, stamp="", source;
  const narrow=matchMedia("(max-width:1000px)");
  function placeGlance(){
    const card=get("glanceCard"), parent=document.querySelector(brief()&&narrow.matches?".top-band":".now-stack");
    if(card.parentNode===parent) return;
    const focused=document.activeElement;
    parent.appendChild(card);
    if(card.contains(focused)) focused.focus({preventScroll:true});
  }
  narrow.addEventListener("change",placeGlance);
  const clock=date=>weatherTime(date,{hour:"numeric"});
  const stampTime=date=>weatherTime(date,{hour:"numeric",timeZoneName:"short"});
  const dateText=date=>weatherTime(date,{weekday:"short",month:"short",day:"numeric"});
  const value=(h,key)=>h&&Number.isFinite(h[key])?h[key]+units[key]:"—";
  const brief=()=>document.documentElement.classList.contains("daily-brief");
  function press(nodes,name,choice){
    for(const node of nodes) node.setAttribute("aria-pressed",String(node.dataset[name]===String(choice)));
  }
  // Keep keyboard order aligned with the map-first layout. Move only the
  // controls, leaving the Leaflet and playback nodes intact.
  function placeRadarOptions(){
    const options=get("radarCard").querySelector(".radar-options");
    const first=!radarFull&&(brief()||document.documentElement.classList.contains("lsx-active"));
    const next=get(first?"rsCap":"radarProductNote");
    if(options.nextElementSibling===next) return;
    const focused=document.activeElement;
    next.before(options);
    if(options.contains(focused)) focused.focus({preventScroll:true});
  }
  document.addEventListener("radarfullscreenchange",placeRadarOptions);

  function stationState(open){
    station.setAttribute("aria-expanded",String(open));
    get("currentCard").classList.toggle("station-open",open);
  }
  station.onclick=()=>stationState(station.getAttribute("aria-expanded")!=="true");

  function paintStrip(){
    const hours=periods.slice(block*6,block*6+6);
    if(!hours.some(h=>+h.d===selected)) selected=+hours[0].d;
    const temps=hours.map(h=>h.t), lo=Math.min(...temps), hi=Math.max(...temps);
    const points=hours.map((h,i)=>[50+i*100,34-(h.t-(hi+lo)/2)*38/Math.max(8,hi-lo)]);
    const focus=chart.contains(document.activeElement);
    const label=h=>periods.some(other=>other!==h&&other.hr===h.hr)?stampTime(h.d):clock(h.d);
    chart.innerHTML=hours.map(h=>
      '<button type="button" data-at="'+(+h.d)+'" aria-description="'+esc(h.condition+' · '+(h.pop==null?'Precipitation unavailable':'Chance of precipitation'))+'"><span>'+esc(label(h))+'</span>'+
        (h.condition?wxImg(h.condition,h.day,36):'<span class="missing-sky">—</span>')+
        '<b>'+h.t+'°</b><span class="brief-pop">'+value(h,"pop")+'</span></button>'
    ).join("")+'<svg aria-hidden="true" viewBox="0 0 600 68" preserveAspectRatio="none">'+
      '<defs><linearGradient id="briefGradient"><stop stop-color="#138889"/><stop offset="1" stop-color="#ec9910"/></linearGradient></defs>'+
      '<polyline fill="none" stroke="url(#briefGradient)" stroke-width="4" points="'+points.join(" ")+'"/>'+
      points.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="5"/>').join("")+'</svg>';
    press(strip.querySelectorAll("[data-block]"),"block",block);
    readHour();
    if(focus) chart.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  }
  function readHour(){
    const h=periods.find(h=>+h.d===selected);
    press(chart.querySelectorAll("button"),"at",selected);
    get("briefReading").textContent=[dateText(h.d),stampTime(h.d),h.condition,
      h.pop==null?"Precipitation unavailable":h.pop+"% precip.",h.mph==null?"":"Wind "+value(h,"mph")].filter(Boolean).join(" · ");
  }
  strip.addEventListener("click",e=>{
    const b=e.target.closest("button");
    if(!b) return;
    if(b.dataset.block){block=Number(b.dataset.block);paintStrip();}
    if(b.dataset.at){selected=Number(b.dataset.at);readHour();}
  });

  function navigate(group,previous,next){
    group.addEventListener("keydown",e=>{
      if(e.altKey||e.ctrlKey||e.metaKey) return;
      const buttons=Array.from(group.querySelectorAll("button")), i=buttons.indexOf(e.target);
      if(i<0) return;
      const index=e.key===previous?i-1:e.key===next?i+1:e.key==="Home"?0:e.key==="End"?buttons.length-1:null;
      if(index===null) return;
      e.preventDefault();
      if(buttons[index]){buttons[index].focus();buttons[index].click();}
    });
  }
  navigate(chart,"ArrowLeft","ArrowRight");
  navigate(rows,"ArrowUp","ArrowDown");
  for(const tabs of document.querySelectorAll(".plan-tabs")) navigate(tabs,"ArrowLeft","ArrowRight");

  // Match calendar hours in Central time, not instants 24 hours apart. Skip
  // ambiguous pairs on the fall-back night and never invent a missing spring hour.
  function calendarPairs(now){
    const today=weatherParts(now).key;
    const tomorrow=weatherParts(+weatherDay(now)+24*hour).key;
    const columns=[new Map(),new Map()];
    for(const h of hours){
      const p=weatherParts(h.d), day=p.key===today?0:p.key===tomorrow?1:-1;
      if(day<0) continue;
      const col=columns[day];
      col.set(p.hour,col.has(p.hour)?null:h);
    }
    return Array.from(columns[0],([hr,h])=>[h,columns[1].get(hr)]).filter(pair=>pair.every(Boolean));
  }
  function compareSelection(){
    const pair=pairs.find(p=>+p[0].d===compared);
    press(rows.querySelectorAll("button"),"at",compared);
    get("compareDetail").innerHTML=pair.map(h=>'<div><strong>'+esc(weatherTime(h.d,{weekday:"short",hour:"numeric",timeZoneName:"short"}))+
      '</strong><div>'+esc(h.condition||"Conditions unavailable")+'</div><b>'+value(h,"t")+
      '</b> · '+value(h,"pop")+' precip.<div>Wind '+value(h,"mph")+'</div></div>').join("");
  }
  function paintCompare(){
    pairs=calendarPairs(compared);
    const matched=pairs.some(p=>+p[0].d===compared);
    const focus=rows.contains(document.activeElement);
    const top=rows.scrollTop;
    get("comparePlace").textContent=current.name+" · NWS hourly forecast";
    const left=dateText(compared), right=dateText(+weatherDay(compared)+24*hour);
    get("compareDates").innerHTML='<span>'+esc(left)+'</span><span>CT</span><span>'+esc(right)+'</span>';
    const numbers=pairs.flat().map(h=>h[metric]).filter(Number.isFinite);
    const min=metric==="t"&&numbers.length?Math.min(0,Math.min(...numbers)-1):0;
    const max=metric==="pop"?100:Math.max(1,...numbers);
    function bar(h){
      const fraction=Number.isFinite(h[metric])?(h[metric]-min)/(max-min):0;
      return '<span class="comparison-value"><i style="width:'+fraction*100+'%"></i>'+value(h,metric)+'</span>';
    }
    press(modal.querySelectorAll("[data-metric]"),"metric",metric);
    rows.dataset.measure=metric;
    rows.innerHTML=pairs.map(([a,b])=>'<button type="button" class="compare-line" data-at="'+(+a.d)+
      '" aria-description="'+esc(left+' on the left, '+right+' on the right')+'">'+
      bar(a)+'<strong>'+esc(clock(a.d))+'</strong>'+bar(b)+'</button>').join("");
    get("compareNote").textContent="Matching hours in Central time. — means unavailable. "+
      (metric==="pop"?"Each chance covers one hour.":metric==="mph"?"Wind shows the upper speed when a range is forecast.":"Temperature scale starts at "+min+"°F.");
    if(matched) compareSelection();
    else get("compareDetail").textContent="No matching forecast for "+stampTime(compared)+" on these dates.";
    rows.scrollTop=top;
    if(focus&&!matched) get("compareClose").focus();
    if(focus&&matched) rows.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  }
  modal.addEventListener("click",e=>{
    const b=e.target.closest("button");
    if(!b) return;
    if(b.dataset.metric){metric=b.dataset.metric;paintCompare();}
    if(b.dataset.at){compared=Number(b.dataset.at);compareSelection();}
  });
  get("compareClose").onclick=()=>modal.close();
  for(const button of document.querySelectorAll(".compare-open")) button.onclick=()=>{
    update();
    if(button.disabled) return;
    compared=get("currentCard").contains(button)?selected:renderHourly24._selectedTime;
    if(compared==null) compared=+hours[0].d;
    paintCompare(); modal.showModal();
    rows.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
  };

  function reset(){
    modal.close();stationState(false);
    selected=compared=null;block=0;stamp="";source=null;periods=[];hours=[];pairs=[];
    strip.hidden=station.hidden=get("briefLead").hidden=true;
    chart.replaceChildren();rows.replaceChildren();get("compareDetail").replaceChildren();
    for(const button of document.querySelectorAll(".compare-open")) button.disabled=true;
  }
  function update(){
    const now=Date.now(), start=Math.floor(now/hour)*hour;
    const ready=feedState(feedChecks.hourly,now,FEEDS.hourly.age)==="ready";
    const key=[locSeq,start,ready,brief(),activeState.active,activeState.optOut].join("|");
    placeGlance();
    placeRadarOptions();
    station.hidden=!brief()||!get("current").querySelector(".cc-grid");
    const lead=get("briefLead"), summary=get("dayAheadText").textContent;
    lead.hidden=!brief()||!ready||!summary||get("dayAhead").hidden||!!get("ccTake")?.textContent;
    if(!lead.hidden){
      const [headline,detail]=summary.split(" · ");
      lead.innerHTML='<strong>'+esc(headline)+'</strong>'+esc(detail||"");
    }
    if(key===stamp&&source===smart.hourlyAll) return;
    stamp=key;source=smart.hourlyAll;
    // The last selectable hour in a 72-hour plot can fall on day four.
    // Keep its entire following Central day, including a fall-back hour.
    const all=ready?forecastWindowHours(source,122,now):[];
    hours=all.flatMap(p=>bottomLineHours([p]));
    periods=hours.slice(0,12);
    const complete=n=>periods.length>=n&&periods.slice(0,n).every((h,i)=>+h.d===start+i*hour&&+h.end===+h.d+hour);
    const second=complete(12);
    strip.hidden=!brief()||!complete(6);
    if(!strip.hidden){
      strip.querySelector("h2").textContent=second?"Next 12 hours":"Next 6 hours";
      strip.querySelector(".plan-tabs").hidden=!second;
      if(!second) block=0;
      if(selected!=null) block=periods.findIndex(h=>+h.d===selected)>=6&&second?1:0;
      strip.querySelectorAll("[data-block]").forEach((b,i)=>{
        if(i===0||second) b.textContent=clock(periods[6*i].d)+"–"+clock(periods[6*i+5].d);
      });
      paintStrip();
    }
    for(const button of document.querySelectorAll(".compare-open")) button.disabled=!hours.length;
    if(modal.open){
      if(document.documentElement.classList.contains("lsx-active")){
        modal.close();
        const alerts=get("alertsCard");alerts.tabIndex=-1;alerts.focus();alerts.scrollIntoView({block:"start"});
      }else if(!hours.length) modal.close();
      else paintCompare();
    }
  }
  return {update,reset};
})();
