/* Personal layout is independent of feeds and snapshots. Only these secondary sections
   can move. Weather decisions retain ownership of hidden, promotion and the storm layout. */
var DashboardView=(function(){
  "use strict";
  var KEY="lsxDashboardView.v1";
  var SECTIONS={
    forecastSection:"Hourly and 7-day forecasts",
    outlookCard:"Outlook",
    nwsSection:"NWS messages and discussion",
    contextPack:"Around your area",
    moreWeatherResources:"More weather resources"
  };
  // Default packing order on phones. Detailed keeps the dashboard's existing desktop tiers.
  var CARDS={
    riskCard:"Risk outlook",riversCard:"River and flood gauges",aqiCard:"Air quality",
    hazardsCard:"Hazards outlook",obsCard:"Station plot",droughtCard:"Drought outlook",
    climateCard:"Climate vs normal",cpcCard:"Week ahead",storyCard:"Weather Story",
    rainCard:"Observed rainfall",winterCard:"Winter guidance"
  };
  var MODES={
    essential:"Start with a daily brief and 12-hour preview. Keep radar, full forecasts and NWS messages.",
    detailed:"Show all sections in the standard order.",
    custom:"Your own selection and order, saved in this browser."
  };
  var saved, draft, shown, temporary=new Set();
  var get=function(id){return document.getElementById(id);};
  var button=get("viewButton"), dialog=get("viewDialog"), form=get("viewForm");
  function preset(mode){
    return {mode:mode,sections:Object.keys(SECTIONS),cards:Object.keys(CARDS),
      hidden:mode==="essential"?["outlookCard","contextPack","moreWeatherResources"]:[]};
  }
  function effective(data){return data.mode==="custom"?data:preset(data.mode);}
  function read(){
    // Accept only known IDs, never stored labels, markup, CSS or selector strings.
    function unique(values,allowed){
      return Array.isArray(values)?allowed.filter(function(id){return values.indexOf(id)>=0;}):[];
    }
    function order(values,options){
      var ids=Object.keys(options);
      if(!Array.isArray(values)||values.length!==ids.length||unique(values,ids).length!==ids.length) return ids;
      return values;
    }
    try{
      var data=JSON.parse(localStorage.getItem(KEY));
      if(data&&Object.keys(MODES).indexOf(data.mode)>=0){
        return {mode:data.mode,sections:order(data.sections,SECTIONS),cards:order(data.cards,CARDS),
          hidden:unique(data.hidden,Object.keys(SECTIONS).concat(Object.keys(CARDS)))};
      }
    }catch(e){} // Storage can be unavailable even when the browser exposes the API.
    // A direct link can open Essential without changing an existing preference.
    return preset(new URLSearchParams(location.search).get("view")==="essential"?"essential":"detailed");
  }

  function apply(){
    var storm=document.documentElement.classList.contains("lsx-active");
    var view=storm?preset("detailed"):effective(saved);
    if(typeof DayPlanner!=="undefined"){
      document.documentElement.classList.toggle("daily-brief",view.mode==="essential");
      DayPlanner.update();
    }
    var off=function(id){return view.hidden.indexOf(id)>=0&&!temporary.has(id);};
    var pack=get("contextPack"), head=document.querySelector(".railhead");
    var cursor=get("attention"), grid=cursor.parentNode, focused=document.activeElement;
    var customOrder=view.cards.join()!==Object.keys(CARDS).join();
    var packOff=off("contextPack");
    var localShortcut=view.cards.some(function(id){return temporary.has(id);});
    view.cards.forEach(function(id,i){
      var el=get(id);
      // An explicit shortcut into a hidden pack brings back only its destination.
      el.classList.toggle("view-off",packOff?!temporary.has(id):off(id));
      if(customOrder) el.dataset.viewRank=i;
      else delete el.dataset.viewRank;
    });
    view.sections.forEach(function(id){
      var el=get(id);
      var hide=el===pack?packOff&&!localShortcut:off(id);
      el.classList.toggle("view-off",hide);
      // Move existing nodes, including the context heading. Never rebuild loaded maps,
      // focused controls, open details or their event listeners.
      var nodes=el===pack?[get("activeFold"),head,pack]:[el];
      if(el===pack) head.classList.toggle("view-off",hide);
      nodes.forEach(function(node){
        if(cursor.nextElementSibling!==node) grid.insertBefore(node,cursor.nextElementSibling);
        cursor=node;
      });
    });
    button.title="Dashboard view — "+saved.mode;
    button.setAttribute("aria-label","View settings, "+saved.mode+" view");
    button.classList.toggle("personal",saved.mode!=="detailed");
    get("viewStorm").hidden=!storm;
    // A forecast loaded while hidden has no measured width. Revealing it does not fire
    // window.resize. Refit live data now, leaving saved snapshots and unavailable states alone.
    var hourly=get("hourly24"), chart=hourly.querySelector(".h24-svg");
    if(chart&&renderHourly24._hrs&&hourly.clientWidth&&chart.viewBox.baseVal.width!==hourly.clientWidth)
      renderHourly24();
    renderOutlook();
    scheduleMasonry();
    if(focused&&focused!==document.body&&focused!==document.activeElement&&focused.getClientRects().length)
      focused.focus({preventScroll:true});
  }
  function reveal(target){
    if(!target||!saved||document.documentElement.classList.contains("lsx-active")) return;
    var node=target.closest(".view-off");
    if(!node||node.classList.contains("promoted")) return;
    temporary.add(node.id);
    apply();layoutMasonry();
  }
  function stormChanged(){
    if(!saved) return;
    apply();
    if(dialog.open&&document.documentElement.classList.contains("lsx-active")){
      dialog.close();
      var alerts=get("alertsCard");
      alerts.tabIndex=-1; alerts.focus({preventScroll:true}); alerts.scrollIntoView({block:"start"});
    }
  }

  function renderList(list,ids,labels){
    list.replaceChildren();
    ids.forEach(function(id,i){
      var li=document.createElement("li"), label=document.createElement("label"), box=document.createElement("input");
      li.dataset.section=id;
      box.type="checkbox"; box.checked=shown.hidden.indexOf(id)<0;
      label.append(box,document.createTextNode(labels[id]));
      li.appendChild(label);
      [-1,1].forEach(function(dir){
        var move=document.createElement("button"), way=dir<0?"up":"down";
        move.type="button"; move.dataset.move=dir;
        move.setAttribute("aria-label","Move "+labels[id]+" "+way);
        move.title="Move "+way; move.textContent=dir<0?"↑":"↓";
        move.disabled=i+dir<0||i+dir>=ids.length;
        li.appendChild(move);
      });
      list.appendChild(li);
    });
  }
  function paint(){
    shown=effective(draft);
    form.elements.view.value=shown.mode;
    get("viewDescription").textContent=MODES[shown.mode];
    renderList(get("viewSections"),shown.sections,SECTIONS);
    renderList(get("viewCards"),shown.cards,CARDS);
    get("viewLocal").hidden=shown.hidden.indexOf("contextPack")>=0;
  }
  function edit(row,dir){
    var id=row.dataset.section, local=row.parentNode.id==="viewCards";
    var labels=local?CARDS:SECTIONS, ids=local?shown.cards:shown.sections;
    var to=ids.indexOf(id)+dir, index=shown.hidden.indexOf(id);
    if(dir){
      ids.splice(ids.indexOf(id),1); ids.splice(to,0,id);
      get("viewUpdate").textContent=labels[id]+" moved to "+(to+1)+" of "+ids.length+".";
    }else if(index<0) shown.hidden.push(id);
    else shown.hidden.splice(index,1);
    // Editing a preset starts a new custom view. Switching presets alone retains the last one.
    draft=shown; draft.mode="custom";
    paint();
    var item=form.querySelector('[data-section="'+id+'"]');
    var next=dir?item.querySelector('[data-move="'+dir+'"]'):item.querySelector("input");
    if(next.disabled) next=item.querySelector("button:enabled");
    next.focus({preventScroll:true}); next.scrollIntoView({block:"nearest"});
  }
  function init(){
    if(typeof dialog.showModal!=="function") return;
    saved=read(); apply(); button.hidden=false;
    button.addEventListener("click",function(){
      draft=JSON.parse(JSON.stringify(saved));
      get("viewUpdate").textContent="";
      get("viewLocal").open=false;
      paint(); dialog.showModal();
      form.querySelector("input:checked").focus({preventScroll:true});
      dialog.querySelector(".view-body").scrollTop=0;
    });
    form.addEventListener("change",function(e){
      if(e.target.name==="view"){draft.mode=e.target.value; paint();}
      else if(e.target.type==="checkbox") edit(e.target.closest("li"),0);
    });
    form.addEventListener("click",function(e){
      var move=e.target.closest("[data-move]");
      if(move) edit(move.closest("li"),Number(move.dataset.move));
    });
    get("viewReset").addEventListener("click",function(){
      draft=preset("detailed"); paint(); get("viewLocal").open=false;
      get("viewUpdate").textContent="Default view restored. Save to apply.";
      dialog.querySelector(".view-body").scrollTop=0;
    });
    [get("viewClose"),get("viewCancel")].forEach(function(b){
      b.addEventListener("click",function(){dialog.close();});
    });
    form.addEventListener("submit",function(e){
      e.preventDefault();
      saved=draft; temporary.clear();
      var message="";
      try{localStorage.setItem(KEY,JSON.stringify(saved));}
      catch(err){message="Browser storage is unavailable. This view applies until you reload.";}
      get("viewNotice").textContent=message;
      dialog.close(); apply(); layoutMasonry();
    });
    dialog.addEventListener("close",function(){
      if(!dialog.open&&!get("alertsCard").contains(document.activeElement)) button.focus({preventScroll:true});
    });
    document.addEventListener("click",function(e){
      var a=e.target.closest('a[href^="#"]');
      if(a) reveal(get(a.hash.slice(1)));
    },true);
    function fragment(){reveal(get(location.hash.slice(1)));}
    window.addEventListener("hashchange",fragment);
    fragment();
  }
  return {init:init,stormChanged:stormChanged,reveal:reveal};
})();
