/* When a warned storm reaches the selected place and the towns ahead of it.
   Tornado and severe thunderstorm warnings carry the storm's position, direction and speed, for example
   "2026-05-15T18:12:00-05:00...storm...260DEG...35KT...38.75,-90.98". The direction is where the storm comes
   FROM. NWS can give one point or several, and several form a line of storms.
   Everything here is a straight-line estimate, so the words say "about". Anything missing, unreadable,
   old, slow or off to one side gives no time at all. No time never means no danger. */
var STORM_REACH_MI=5, STORM_MOTION_AGE=30*60000, STORM_MIN_MPH=10;
function stormMotion(properties,now){
  var raw=[].concat(properties&&properties.parameters&&properties.parameters.eventMotionDescription||[])[0];
  var m=/^(\d{4}-\d\d-\d\dT[^.]+)\.\.\.[^.]*\.\.\.(\d{1,3})DEG\.\.\.(\d{1,3})KT\.\.\.([-\d.,\s]+)$/i.exec(String(raw||"").trim());
  if(!m) return null;
  var time=Date.parse(m[1]), from=Number(m[2]), mph=Number(m[3])*1.15078;
  var points=(m[4].match(/-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?/g)||[]).map(function(s){return s.split(",").map(Number);});
  if(!isFinite(time)||time>now+5*60000||now-time>STORM_MOTION_AGE||from>360||mph<STORM_MIN_MPH||!points.length) return null;
  if(points.some(function(p){return p[0]<34||p[0]>43||p[1]<-96.5||p[1]>-85;})) return null;
  return {time:time,toward:(from+180)%360,mph:mph,points:points};
}
/* Miles east and north of the first storm point. Flat is close enough over one warning. */
function stormPlane(motion){
  var lat0=motion.points[0][0], lon0=motion.points[0][1], k=69.17*Math.cos(lat0*Math.PI/180);
  return {to:function(lat,lon){return [(lon-lon0)*k,(lat-lat0)*69];},from:function(p){return [lat0+p[1]/69,lon0+p[0]/k];}};
}
/* Epoch ms when the storm, or any part of its line, reaches the point; null when its path misses. */
function stormReaches(motion,lat,lon){
  var plane=stormPlane(motion), a=motion.toward*Math.PI/180, ux=Math.sin(a), uy=Math.cos(a), t=plane.to(lat,lon), best=null;
  var pts=motion.points.map(function(p){return plane.to(p[0],p[1]);});
  function hit(d){ if(best==null||d<best) best=d; }
  pts.forEach(function(p,i){
    var dx=t[0]-p[0], dy=t[1]-p[1];
    if(Math.abs(dx*uy-dy*ux)<=STORM_REACH_MI) hit(dx*ux+dy*uy);
    var q=pts[i+1]; if(!q) return;
    // Where the line between two points crosses the track that runs back from the town.
    var sx=q[0]-p[0], sy=q[1]-p[1], det=ux*sy-uy*sx;
    if(Math.abs(det)<1e-6) return;
    var s=(ux*dy-uy*dx)/det;
    if(s>=0&&s<=1) hit((dx-s*sx)*ux+(dy-s*sy)*uy);
  });
  return best==null?null:motion.time+best/motion.mph*3600000;
}
function stormHeading(deg){
  return ["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(deg/45)%8];
}
/* The place first, then up to four of the largest towns still ahead inside the warned area, in order.
   Suburbs beside each other share a time, so towns within three miles of a larger one are left out. */
function stormArrivals(motion,geometry,ends,here,towns,now){
  var at=stormReaches(motion,here.lat,here.lon), picked=[], plane=stormPlane(motion), home=plane.to(here.lat,here.lon);
  function near(a,b){ return Math.hypot(a[0]-b[0],a[1]-b[1])<3; }
  towns.forEach(function(t){
    if(picked.length>=4||!ptInGeometry(t[3],t[2],geometry)) return;
    var when=stormReaches(motion,t[2],t[3]), xy=plane.to(t[2],t[3]);
    if(when==null||when<=now||when>ends||near(xy,home)||picked.some(function(p){return near(p.xy,xy);})) return;
    picked.push({name:t[0],lat:t[2],lon:t[3],at:when,xy:xy});
  });
  picked.sort(function(a,b){return a.at-b.at;});
  return {here:at!=null&&at<=ends?at:null,towns:picked};
}

// Intersect the whole projected segment with every boundary, including holes.
// Sampling once a minute can skip a narrow gap or cross into a second polygon.
function stormTrack(start,end,geometry){
  if(!geometry?.coordinates||!["Polygon","MultiPolygon"].includes(geometry.type)) return [];
  var dx=end[1]-start[1], dy=end[0]-start[0], stop=1;
  var polygons=geometry.type==="Polygon"?[geometry.coordinates]:geometry.coordinates;
  polygons.forEach(function(polygon){
    polygon.forEach(function(ring){
      for(var i=0,j=ring.length-1;i<ring.length;j=i++){
        var a=ring[j], b=ring[i], sx=b[0]-a[0], sy=b[1]-a[1], det=dx*sy-dy*sx;
        if(!det) continue;
        var x=a[0]-start[1], y=a[1]-start[0];
        var t=(x*sy-y*sx)/det, u=(x*dy-y*dx)/det;
        if(t>0&&t<stop&&u>=0&&u<=1) stop=t;
      }
    });
  });
  // The first open segment lies entirely on one side of the boundary. Its
  // midpoint distinguishes entering from leaving even when the start is on an edge.
  if(!ptInGeometry(start[1]+dx*stop/2,start[0]+dy*stop/2,geometry)) return [];
  return [start,[start[0]+dy*stop,start[1]+dx*stop]];
}

var StormArrival=globalThis.WeatherDesk&&(function(){
  "use strict";
  var get=function(id){return document.getElementById(id);};
  var eta=document.createElement("div"), card=document.createElement("section"), layer=null, drawn="";
  eta.id="stormEta"; eta.hidden=true;
  eta.innerHTML='<strong aria-hidden="true"></strong><p><b></b><span></span></p>';
  get("activeBarText").after(eta);
  card.id="arrivalsCard"; card.className="card"; card.hidden=true;
  card.setAttribute("aria-labelledby","arrivalsTitle");
  card.innerHTML='<h2 id="arrivalsTitle">When it arrives</h2><ol></ol>'
    +'<p class="arrivals-note">Estimated from the storm’s speed and direction in the NWS warning. Wind and hail can arrive first, and storms can speed up or turn, so take shelter now.</p>';
  // After Now in the DOM, so placeRadar() still finds radar beside Now. CSS puts it next to the map.
  document.querySelector(".top-band").append(card);
  function clock(t){ return weatherTime(t,{hour:"numeric",minute:"2-digit"}); }
  function put(el,text){ if(el.textContent!==text) el.textContent=text; }
  function clear(){
    eta.hidden=card.hidden=true;
    if(layer){ layer.remove(); layer=null; }
    drawn="";
  }
  function draw(m,geometry,list,now,ends){
    if(!globalThis.rvMap||!globalThis.L) return;
    var key=[m.time,m.toward,m.mph,ends,JSON.stringify(geometry),m.points.join(";"),Math.floor(now/60000),rvMap.getZoom(),list.map(function(t){return t.name+t.at;}).join()].join("|");
    if(layer&&key===drawn) return;
    if(layer) layer.remove();
    layer=L.layerGroup().addTo(rvMap); drawn=key;
    var plane=stormPlane(m), a=m.toward*Math.PI/180;
    function ahead(p,ms){
      var xy=plane.to(p[0],p[1]), d=ms/3600000*m.mph;
      return plane.from([xy[0]+Math.sin(a)*d,xy[1]+Math.cos(a)*d]);
    }
    var at=m.points.map(function(p){return ahead(p,now-m.time);}), middle=at[Math.floor(at.length/2)];
    var path=stormTrack(middle,ahead(middle,Math.min(3600000,ends-now)),geometry);
    var line={interactive:false,color:"#fff",weight:6,opacity:.95};
    if(path.length){
      L.polyline(path,line).addTo(layer);
      L.polyline(path,Object.assign({},line,{color:"#0c2743",weight:3,dashArray:"7 6"})).addTo(layer);
    }
    if(at.length>1) L.polyline(at,Object.assign({},line,{color:"#a81d2c",weight:4})).addTo(layer);
    else L.circleMarker(middle,{interactive:false,radius:8,color:"#fff",weight:3,fillColor:"#a81d2c",fillOpacity:1}).addTo(layer);
    var used=[];
    list.forEach(function(t){
      var p=rvMap.latLngToContainerPoint([t.lat,t.lon]), text=t.name+" "+clock(t.at).replace(/ [AP]M$/,""), half=text.length*3.6+8;
      var dir=[["top",-22],["bottom",22]].find(function(d){
        return !used.some(function(u){return Math.abs(u.x-p.x)<u.half+half&&Math.abs(u.y-p.y-d[1])<26;});
      });
      if(!dir||p.x-half<0||p.x+half>rvMap.getSize().x) return;
      used.push({x:p.x,y:p.y+dir[1],half:half});
      L.circleMarker([t.lat,t.lon],{interactive:false,radius:t.here?0:4,weight:2,color:"#fff",fillColor:"#0c2743",fillOpacity:1}).addTo(layer)
        .bindTooltip(esc(text),{permanent:true,direction:dir[0],offset:[0,dir[0]==="top"?(t.here?-10:-4):(t.here?10:4)],className:"storm-town"+(t.here?" is-here":"")});
    });
  }
  /* `w` is the verified covering warning from stormPriority(), or null. It fails closed. */
  function sync(w){
    var now=Date.now(), f=w&&w.product, p=f&&f.properties;
    var m=w&&w.scope==="here"&&f.geometry&&/tornado|thunderstorm|squall/i.test(w.event)?stormMotion(p,now):null;
    if(!m) return clear();
    var ends=Math.min(w.ends,w.eventEnds||Infinity);
    if(!(ends>now)) return clear();
    var place=current.name.replace(" (home)","").replace(/, [A-Z]{2}$/,"");
    var a=stormArrivals(m,f.geometry,ends,current,LSX_TOWNS,now), left=a.here==null?null:Math.ceil((a.here-now)/60000);
    var moving="Moving "+stormHeading(m.toward)+" at "+Math.round(m.mph/5)*5+" mph";
    eta.hidden=false;
    eta.classList.toggle("no-time",left==null||left<=0);
    put(eta.querySelector("strong"),left>0?left+" min":"");
    // A passed estimate is not an all-clear. The warning decides when it is over.
    put(eta.querySelector("b"),left==null?"Take shelter now":left>0?"Reaches "+place+" about "+clock(a.here):"The storm may be at "+place+" now");
    put(eta.querySelector("span"),moving);
    var rows=(left>0?[{name:place,at:a.here,lat:current.lat,lon:current.lon,here:true}]:[]).concat(a.towns);
    card.hidden=!rows.length;
    var html=rows.map(function(t){return '<li'+(t.here?' class="is-here"':'')+'><span>'+esc(t.name)+'</span><time>'+esc(clock(t.at))+'</time></li>';}).join("");
    var ol=card.querySelector("ol"); if(ol._html!==html){ ol.innerHTML=html; ol._html=html; }
    draw(m,f.geometry,rows,now,ends);
  }
  return {sync:sync};
})();
