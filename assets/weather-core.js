/* Pure weather decisions and date/geometry helpers. Loaded before feeds and UI. */
/* ============ HELPERS ============ */
var WEATHER_TZ="America/Chicago";

var WEATHER_PARTS=new Intl.DateTimeFormat("en-US",{timeZone:WEATHER_TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"});

/* ===== One severity ramp =====
   NWS hands us two orthogonal signals and the card used to colour itself by BOTH at once: CAP's
   `severity` field and the word in the event name. They disagree often — a Flood Advisory can carry
   severity "Severe" — so the same alert would arrive tinted one way and tagged another. Worse, the
   NWS's own watch/warning colour table runs to ~60 hues, which is the thing Hazard Simplification
   exists to collapse; every serious public warning system (Met Office, ECCC) has settled on a short
   ramp instead.

   So: rank by the WORD, because that is what the reader is being asked to act on, and let CAP
   severity escalate — never demote — a step above it. The event FAMILY (eventFamily) stays a
   separate axis on purpose: it answers "what kind of weather", not "how bad". */
var LEVELS={
  emergency:{k:"emergency", label:"Emergency", rank:0},
  warning:  {k:"warning",   label:"Warning",   rank:1},
  watch:    {k:"watch",     label:"Watch",     rank:2},
  advisory: {k:"advisory",  label:"Advisory",  rank:3},
  statement:{k:"statement", label:"Statement", rank:4}
};

/* ============ ALERTS (Fix 2) ============ */
/* CAP's own severity field, ranked. It is the LAST tiebreaker in the card order below and the only
   thing that decides which segment of a group speaks for it — never the primary sort, because it
   disagrees with the event name often enough that alertLevel() exists to arbitrate. */
var ALERT_SEV_RANK={Extreme:0,Severe:1,Moderate:2,Minor:3,Unknown:4};

var HIT_RANK={polygon:0, county:1, zone:2, fire:3};

/* Per-family presentation: icon, and — where present — `merge`, which marks the family's products
   as foldable into one banner (its value names the hazard, for the reader of this table). A family
   carries `merge` only if its products are graduated TIERS of one hazard: an Extreme Heat Warning
   and a Heat Advisory are the same air at different strengths, and NWS even writes them as one
   text ("For the Extreme Heat Warning... For the Heat Advisory..."). It is deliberately absent
   from convective and flood — a Tornado Warning and a Severe Thunderstorm Watch share a family
   without being the same hazard, and a Flash Flood Warning is not a tier of a river Flood
   Warning. */
var FAMILY_CFG={
  convective:{ico:"storm"},
  winter:    {ico:"snow",    merge:"Winter weather"},
  flood:     {ico:"flood"},
  heat:      {ico:"heat",    merge:"Heat"},
  wind:      {ico:"wind",    merge:"Wind"},
  fire:      {ico:"fire",    merge:"Fire weather"}
};

/* Which cold thing to say about the hours ahead, if any — the decision on its own, so it can be
   tested without a DOM. `nowT` is the current temperature, `mMin` the 6–9am low (null if the
   window holds no morning), `cMin` the lowest hour ahead (null if unknown).

   One trough, one verdict. These used to be two independent blocks and both fired: a 70° evening
   falling to 40° by dawn printed "Falling 30° to 40° by 7am — dress in layers" AND "40° near 7am
   — dress for cold", one fact twice, in a card that only shows four.

   The order is what the reader has to do about it. Freezing outranks everything because ice is a
   different problem from a chilly evening, and "layers" is the wrong advice for 28°.

   `cMin<=LAYERS` is the fix for the bug that started this: "dress in layers" is advice about
   where the temperature LANDS, not how far it fell. Gated on the fall alone, a 99° afternoon
   easing to 80° overnight — the ordinary summer diurnal cycle, still shorts-and-a-fan weather —
   advised layers. Every hot day does that, and none of them need a jacket. */
var LAYERS_MAX=58;   // about where an evening starts to want a jacket

/* Which outlook candidate a hazard family earns, if any — the decision on its own, so it can be
   tested without a DOM. `l0`/`l1` are today's and tomorrow's category LEVELS (spcRisk/eroRisk/
   fireRisk .lvl, not raw dn), so "no risk" (-1) and SPC's "General Storms" (0) both fall out
   of the same `<1` gate.

   One candidate per hazard family: the card holds four slots, and two flood messages would say less
   than one. The stronger day speaks; a tie reads "today and tomorrow" — dropping the weaker
   day is fine because the outlook matrix below still shows every cell.

   Priorities sit ON PURPOSE around the hourly candidates: an SPC Moderate (97) outranks the wet
   block's own thunderstorm call (95) because "widespread severe storms" is the why behind it,
   but a Marginal (59) must not push "Rain likely" (60) off a quiet card. */
var OUTLOOK_CFG={
  spc:{ico:"storm", topic:"storm", label:"Severe outlook", action:"Review your severe-weather plan and keep alerts enabled.", den:5, pri:[0,59,80,90,97,99],
       cat:["","Marginal Risk","Slight Risk","Enhanced Risk","Moderate Risk","High Risk"],
       txt:["","Isolated severe storms possible","Severe storms possible","Severe storms likely",
            "Widespread severe storms expected","Severe weather outbreak expected"]},
  ero:{ico:"flood", topic:"flood", label:"Flood outlook", action:"Avoid flood-prone roads if heavy rain develops.", den:4, pri:[0,44,79,91,98],
       cat:["","Marginal Risk","Slight Risk","Moderate Risk","High Risk"],
       txt:["","Isolated flash flooding possible","Flash flooding possible","Flash flooding likely",
            "Widespread flash flooding expected"]},
  fire:{ico:"fire", topic:"fire", label:"Fire outlook", action:"Avoid outdoor burning and anything that could spark.", den:3, pri:[0,51,82,94],
       cat:["","","",""],   // "Critical fire weather (Critical 2/3)" would say it twice
       txt:["","Elevated fire weather","Critical fire weather","Extreme fire weather"]},
  /* WPC's Winter Storm Severity Index (wssiQuery ranks its `impact` field 1–4). Major (96)
     outranks the wet block's own wintry call (93) for the same reason Moderate severe outranks
     thunder: the hourly rules can say "snow tonight", only the desk can say how bad. */
  wssi:{ico:"snow", topic:"winter", label:"Winter outlook", action:"Build extra time into travel plans.", den:4, pri:[0,61,89,96,99],
       cat:["","","","",""],   // "Minor winter impacts (Minor 1/4)" would say it twice
       txt:["","Minor winter impacts","Moderate winter impacts","Major winter storm impacts",
            "Extreme winter storm impacts"]}
};

function weatherParts(value){
  var d=value==null?new Date():new Date(value), p={};
  WEATHER_PARTS.formatToParts(d).forEach(function(v){ if(v.type!=="literal") p[v.type]=Number(v.value); });
  p.month--; p.key=p.year+"-"+("0"+(p.month+1)).slice(-2)+"-"+("0"+p.day).slice(-2);
  return p;
}

function weatherTime(value,options){
  return new Date(value).toLocaleString("en-US",Object.assign({timeZone:WEATHER_TZ},options));
}

/* Calendar-only ACIS dates are carried at UTC noon and advanced in UTC. They are not instants
   to convert into the viewer's timezone, and a calendar day must stay 24 hours across DST. */
function calendarDate(key){
  var p=String(key).split("-");
  return new Date(Date.UTC(+p[0],+p[1]-1,+p[2],12));
}

function weatherDay(value){ return calendarDate(weatherParts(value).key); }

/* Where the "now" mark sits on the range bar, as a 0-1 fraction of the track, or null when there
   is nothing to mark. Split out of the paint so it can be exercised without a browser — see
   tools/logic-tests.js. The ends are deliberately NOT sorted, so the fraction has to survive a
   descending pair; it does, because both differences flip sign together.
   An identical pair has no position to mark but is still a true thing to draw, so it returns null
   rather than suppressing the row — and never NaN, which would emit `left:NaN%`. */
function rangeMark(lo,hi,now){
  if(lo==null||hi==null||now==null||hi===lo) return null;
  return Math.max(0,Math.min(1,(now-lo)/(hi-lo)));
}

/* Everything the range row decides, in one place with no DOM in reach: which two readings are the
   ends, whether there is a row at all, and where the mark goes. The paint below only formats what
   this returns — which is the point, because the bug this shape exists to prevent lived in a guard,
   not in the arithmetic, and a guard buried in a paint function cannot be tested.

   Both ends is the ONLY requirement. It used to also demand hi>lo, which quietly drew nothing on
   the one evening the row matters most: after the last daytime period the ends are tonight's low
   and TOMORROW's high, so an Arctic front puts tomorrow below tonight — the reading most worth
   seeing, and the only one that vanished. Nothing else needed changing: rangeMark()'s fraction
   already handles a descending pair, because both differences flip sign together.

   The gradient is not what tells you the direction — tCol() maps each end by its ABSOLUTE value on
   the scale the rest of the page shares, so 62°→48° is green-to-green and reads as two mild
   readings, which is what they are. Direction comes from the numbers and the mark's position. That
   is the deliberate trade made when this bar joined the shared scale: a gradient tuned to dramatise
   each row's own delta would make identical colours mean different things in different cards. */
function rangeRow(d0,d1,now){
  var lo=d0&&d0.night?d0.night.temperature:null;
  var hi=d0&&d0.day?d0.day.temperature:null;
  /* After the last daytime period has passed, the NWS feed's first entry is night-only, so there is
     no "today's high" left to show — which silently emptied this whole row every evening. Fall
     back to tonight's low against TOMORROW's high, and say so, rather than showing nothing. */
  var nextDay=false;
  if(hi==null&&d1&&d1.day&&d1.day.temperature!=null){ hi=d1.day.temperature; nextDay=true; }
  if(hi==null||lo==null) return null;
  /* How much colder tomorrow's high is than tonight's low — the cue that says out loud what the
     bar can only imply, since the gradient reports absolute temperature rather than direction.

     Gated on nextDay, and that gate is the whole subtlety of this row. Only in that branch do the
     ends run in time order: tonight's low on the left, tomorrow's high on the right. In the daytime
     branch they are today's OWN low and high — a range, not a sequence, and stored with the later
     reading (tonight's low) on the left. A warm front can put today's high under tonight's low
     there, which is the same arithmetic meaning the exact opposite thing, so "colder" would be
     backwards. It also only speaks when it has something to say: a daytime high that outruns the
     preceding night's low is every ordinary day, and needs no remarking. */
  var drop=(nextDay&&hi<lo)?(lo-hi):null;
  return {lo:lo, hi:hi, nextDay:nextDay, mark:rangeMark(lo,hi,now), drop:drop};
}

// Keep the NWS endpoints fixed. Extend the scale only where the station is outside them.
// A little headroom keeps the current marker visually distinct from a forecast endpoint.
function observationScale(row,temp){
  var min=Math.min(row.lo,row.hi), max=Math.max(row.lo,row.hi);
  if(temp==null||temp>=min&&temp<=max) return {left:0,right:0,mark:row.mark,delta:0};
  var delta=temp<min?temp-min:temp-max, padding=Math.max(1,(max-min)*0.05);
  var low=Math.min(min,temp-padding), high=Math.max(max,temp+padding);
  var a=row.lo>row.hi?high:low, b=row.lo>row.hi?low:high;
  return {left:rangeMark(a,b,row.lo),right:1-rangeMark(a,b,row.hi),
    mark:rangeMark(a,b,temp),delta:delta};
}

function alertParas(txt){
  return String(txt||"").split(/\n\s*\n/).map(function(p){ return p.replace(/\s*\n\s*/g," ").trim(); }).filter(Boolean);
}

function alertLevel(p){
  p=p||{};
  var ev=(p.event||"").toLowerCase(), sev=(p.severity||"").toLowerCase();
  // A tornado warning is the one event where the word and the stakes are not the same size.
  if(ev.indexOf("tornado")>=0&&ev.indexOf("warning")>=0) return LEVELS.emergency;
  /* A WATCH is never the top tier, whatever CAP says about it — the one place the escalate-never-
     demote rule above has to be told to sit down. NWS ships Tornado Watch with severity "Extreme",
     alone among watches: a sweep of every active watch in the country found Severe or below on all
     the rest (Flash Flood, Flood, High Wind, Fire Weather, Gale). So this branch is not a general
     rule doing its job on an unusual product — it fires on exactly one product, and it fires wrong.
     A watch says conditions are becoming favorable, which is the tier the word already names, and
     an emergency card is red, PULSES, and never folds — so a Tornado Watch was arriving in the
     exact chrome of the Tornado Warning it most needs to be distinguishable from. Above the
     `warning` test too, because no NWS event name carries both words and the ordering shouldn't
     depend on that staying true. */
  if(ev.indexOf("watch")>=0)    return LEVELS.watch;
  if(sev==="extreme") return LEVELS.emergency;
  if(ev.indexOf("warning")>=0)  return LEVELS.warning;
  if(ev.indexOf("advisory")>=0) return LEVELS.advisory;
  return LEVELS.statement;
}

/* Is this the tier where the answer is ACT NOW? Three places need to know, and they were each
   spelling it `lv.k==="emergency"` inline: the sort (it leads its list), the family fold (it is
   never a line item inside another card), and the local all-clear row (it drops the calm voice
   while one is running nearby). Three copies of one question, which is fine right up until the
   answer moves — and it just did, when Tornado Watch stopped being an emergency. That change
   silently rewrote all three call sites at once and happened to be correct at all three. Naming
   the question makes the coupling something you can see instead of something you rediscover. */
function isTakeCover(lv){ return !!lv&&lv.k==="emergency"; }

/* ===== The card order: what is over YOU leads =====
   Level used to be the primary key, which sounds right and reads wrong. alertLevel() promotes every
   Tornado Warning to `emergency`, so a tornado two counties away sorted above a Severe Thunderstorm
   Warning genuinely over the reader's roof. The reader is standing in one place; the first thing
   they see should be about that place.

   So coverage outranks level. The emergency term above it is still here but it no longer decides
   which SECTION a card lands in — loadAlerts files cards by coverage alone, so this comparator runs
   twice over, once inside "for this place" and once inside "elsewhere", and "an emergency leads"
   now means it leads its own list. That is the honest version of the rule: a tornado warning two
   counties over should be the first thing in the elsewhere list, and it should not be able to climb
   into a section that promises the reader it's about them. The coverage term still does real work
   in the degraded flat mode, where zones never resolved and one list holds everything.

   Hoisted out of loadAlerts() so tools/logic-tests.js can lift it: this is the rule the whole
   section exists to express, and it should be asserted rather than eyeballed. */
function cardCmp(a,b){
  var ae=isTakeCover(a.lv)?0:1, be=isTakeCover(b.lv)?0:1;
  if(ae!==be) return ae-be;                  // a take-cover product leads its list
  if(!!a.hit!==!!b.hit) return a.hit?-1:1;   // then everything over YOU, whatever its level
  if(a.lv.rank!==b.lv.rank) return a.lv.rank-b.lv.rank;
  var ra=ALERT_SEV_RANK[a.sev], rb=ALERT_SEV_RANK[b.sev];
  return (ra==null?5:ra)-(rb==null?5:rb);    // then by CAP severity within the level
}

/* The strongest evidence in a set of matches: polygon beats county beats zone beats fire. A group
   renders ONE card making ONE coverage claim, so its segments have to reduce to a single kind, and
   the claim has to be the one the best evidence supports. Falsy entries are misses. */
function strongestHit(kinds){
  var best=false;
  (kinds||[]).forEach(function(h){ if(h&&(!best||HIT_RANK[h]<HIT_RANK[best])) best=h; });
  return best;
}

/* ===== Which LIST a card belongs to =====
   Hoisted out of loadAlerts() for the reason cardCmp() is: this is the rule the alerts section
   exists to express — is this about the reader, or about somewhere else — and it should be
   asserted in tools/logic-tests.js rather than eyeballed against whatever the sky is doing today.
   It used to be a line inside a promise chain, testable only during an actual outbreak.

   Coverage decides it, and the signature is the reason it can't drift: there is nowhere to pass a
   severity. Severity sets how loud a card is; it never sets whether the card is about you.

   THREE answers, not two. "flat" is the degraded mode — zones never resolved, so coverage is
   unknowable and the page owes the reader one undivided list instead of a confident split it can't
   support. It is deliberately not "away": an alert we cannot place is not an alert we have placed
   somewhere else, and collapsing those two would file a warning that might be overhead under a
   heading that says it isn't. */
function alertScope(hit,localMode){
  if(!localMode) return "flat";
  return hit?"here":"away";
}

/* The DOM half of the same answer — which of the two cards an event can now own this one is. The
   flat mode writes no attribute rather than "flat": three readers normalise a missing data-scope
   to "" (the open-drawer set, the focus restore, the radar's polygon→card link), and the mode
   where coverage is unknowable should not hand them a third value to agree about. */
function scopeAttr(hit,localMode){ var s=alertScope(hit,localMode); return s==="flat"?"":s; }

// Classify an NWS event into a "family" so the alert banners can pick an icon and fold tiers.
function eventFamily(ev){
  ev=(ev||"").toLowerCase();
  if(/tornado|thunderstorm|special marine|dust storm|squall/.test(ev)) return "convective";
  if(/winter|snow|blizzard|ice storm|ice |sleet|freezing|frost|freeze|wind chill|cold/.test(ev)) return "winter";
  if(/flood|flash flood|hydrologic|seiche/.test(ev)) return "flood";
  if(/heat|hot/.test(ev)) return "heat";
  if(/fire|red flag|smoke/.test(ev)) return "fire";
  if(/wind|gale|storm warning|hurricane|tropical/.test(ev)) return "wind";
  return "convective"; // default treatment (red)
}

function coldVerdict(nowT,mMin,cMin,high,unusual){
  if(mMin!=null&&mMin<=32) return "freezing";
  if(nowT!=null&&nowT>=55&&cMin!=null&&cMin<=LAYERS_MAX&&nowT-cMin>=18) return "falling";
  if(nowT!=null&&high!=null&&high-nowT>=18) return "warming";
  if(mMin!=null&&(unusual==null?mMin<=35:unusual)) return "cold";
  return null;
}

/* Season-to-date low from observed daily minimums (ACIS), July 1 through yesterday. Today is
   left out so this morning's first freeze can't count itself as already old news. Patchy
   history returns null. Winter screening does not depend on that history. */
function freezeSeason(hist,todayKey){
  if(!hist||!/^\d{4}-\d{2}-\d{2}$/.test(String(hist.start))||!Array.isArray(hist.mint)
     ||!/^\d{4}-\d{2}-\d{2}$/.test(String(todayKey))) return null;
  function day(k){ return Date.UTC(+k.slice(0,4),+k.slice(5,7)-1,+k.slice(8,10))/864e5; }
  var y=+todayKey.slice(0,4), m=+todayKey.slice(5,7), from=(m>=7?y:y-1)+"-07-01";
  var s=Math.round(day(from)-day(hist.start)), e=Math.round(day(todayKey)-day(hist.start));
  if(s<0||e<s) return null;
  var low=null, seen=0;
  for(var i=s;i<e&&i<hist.mint.length;i++){
    var v=hist.mint[i];
    if(v==null||!isFinite(v)) continue;
    seen++; if(low==null||v<low) low=v;
  }
  if(e>s&&seen<(e-s)*0.8) return null;
  return {low:low, from:from, spring:m>=3&&m<=5};
}
/* Screen the forecast hour in Central Time, even while station history is loading.
   In meteorological winter, save the callout for pipe-threatening cold. */
function freezeIsNews(t,season,at){
  if(t==null||t>32||t<=15) return true;
  if(at!=null){
    var month=weatherParts(at).month;
    if(month===11||month<=1) return false;
    if(month>=2&&month<=4) return true;
  }
  if(!season||season.spring) return true;
  if(season.low==null) return true;
  return t<=24?season.low>24:season.low>32;
}

/* Feels-like: NOAA's own formulas. Heat index (Rothfusz) when >=80°F; wind chill when <=50°F & wind >3 mph. */
function parseMph(s){ var m=String(s||"").match(/\d+/g); return m?Math.max.apply(null,m.map(Number)):null; }

/* Slim temperature sparkline that sits under the scrollable hour cards */
function precipChance(p){
  var v=p&&p.value;
  if(v==null||v==="") return null;
  v=Number(v);
  return isFinite(v)?Math.max(0,Math.min(100,Math.round(v))):null;
}

/* ── Next 24 Hours: full-width integrated hourly chart ──
   Smooth temp curve (per-hour color gradient) + day/night bands + precip bars
   + hour icons + now marker + hover readout. Re-renders on resize. */
/* NWS grid intervals carry totals for precipitation, but a constant speed for gusts.
   Never multiply a six-hour precipitation total by six or prorate it into an hourly forecast. */
function gridInterval(validTime){
  var parts=String(validTime||"").split("/"), start=Date.parse(parts[0]);
  var m=/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(parts[1]||"");
  if(parts.length!==2||!isFinite(start)||!m) return null;
  var duration=((+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0))*1000;
  return duration>0?{start:start,end:start+duration}:null;
}

function gridSeries(layer,kind){
  if(!layer||!Array.isArray(layer.values)) return [];
  var u=String(layer.uom||"").replace(/^wmoUnit:/,""), factor=null;
  if(kind==="amount") factor={mm:1/25.4,cm:1/2.54,m:1/0.0254,in:1}[u];
  if(kind==="wind") factor={"km_h-1":0.621371,"m_s-1":2.236936,"mi_h-1":1,kt:1.150779}[u];
  if(factor==null) return [];
  var out=[];
  layer.values.forEach(function(p){
    var t=gridInterval(p.validTime); if(!t) return;
    t.value=typeof p.value==="number"&&isFinite(p.value)&&p.value>=0?p.value*factor:null;
    out.push(t);
  });
  out.sort(function(a,b){return a.start-b.start;});
  // Overlapping intervals cannot safely be added or sampled; reject the ambiguous series.
  for(var i=1;i<out.length;i++) if(out[i].start<out[i-1].end) return [];
  return out;
}

function gridAmount(series,start,end){
  var cursor=start, amount=0;
  for(var i=0;i<series.length&&cursor<end;i++){
    var p=series[i]; if(p.end<=start||p.start>=end) continue;
    if(p.start>cursor||p.value==null) return null;
    // Zero can span a boundary. A nonzero total cannot be split without inventing its timing.
    if(p.value>0&&(p.start<start||p.end>end)) return null;
    amount+=p.value; cursor=Math.min(end,p.end);
  }
  return cursor>=end?amount:null;
}

function gridGustAt(series,at){
  for(var i=0;i<series.length;i++) if(series[i].start<=at&&at<series[i].end) return series[i].value;
  return null;
}

function precipEventSummary(grid,nowMs,horizonHours){
  var q=gridSeries(grid&&grid.quantitativePrecipitation,"amount");
  var snow=gridSeries(grid&&grid.snowfallAmount,"amount"), ice=gridSeries(grid&&grid.iceAccumulation,"amount");
  var limit=nowMs+horizonHours*3600000, events=[], currentEvent=null, cursor=nowMs, complete=true, unknown=false, unknownEnd=nowMs;
  q.forEach(function(p){
    if(p.end<=nowMs) return;
    var gap=p.start>cursor;
    if((gap||p.value==null)&&cursor<limit){ complete=false; unknown=true; unknownEnd=p.value==null?p.end:p.start; }
    if(gap||p.value==null){
      if(currentEvent) currentEvent.partial=true;
      currentEvent=null;
    }
    cursor=Math.max(cursor,p.end);
    if(p.value==null) return;
    if(p.value===0){
      // More than six known dry hours closes an event, including its missing-data boundary.
      // A later outage must not turn a completed earlier event into a subtotal.
      if(currentEvent&&p.end-currentEvent.end>6*3600000) currentEvent=null;
      if(unknown&&p.end-unknownEnd>6*3600000) unknown=false;
      return;
    }
    if(!currentEvent||p.start-currentEvent.end>6*3600000){
      if(p.start>=limit) { currentEvent=null; return; }
      currentEvent={start:p.start,end:p.end,amount:p.value,partial:unknown,ongoing:p.start<nowMs};
      events.push(currentEvent);
    }else{
      currentEvent.end=p.end; currentEvent.amount+=p.value;
    }
    unknown=false;
  });
  if(cursor<limit) complete=false;
  var edge=q.length?q[q.length-1].end:nowMs;
  events.forEach(function(e){
    e.snow=gridAmount(snow,e.start,e.end); e.ice=gridAmount(ice,e.start,e.end);
    e.continues=e.end===edge; e.beyondView=e.end>limit;
    // Only call liquid-equivalent QPF "rain" when both frozen-precipitation layers verify zero.
    e.rain=e.snow===0&&e.ice===0;
  });
  var frozenReported=snow.concat(ice).some(function(p){return p.start<limit&&p.end>nowMs&&p.value>0;});
  if(!events.length&&frozenReported) complete=false;
  return {events:events,complete:complete,dry:complete&&events.length===0};
}

function forecastWindowHours(hrs,hours,nowMs){
  var start=Math.floor(nowMs/3600000)*3600000, end=start+hours*3600000;
  return (hrs||[]).filter(function(p){
    var t=Date.parse(p.startTime);
    return isFinite(t)&&t>=start&&t<end&&typeof p.temperature==="number"&&isFinite(p.temperature);
  }).sort(function(a,b){return Date.parse(a.startTime)-Date.parse(b.startTime);});
}

function spcUtcTime(value){
  var m=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(value||""));
  if(!m) return null;
  var t=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
  // Date.UTC rolls invalid fields forward; reject those instead of legitimizing a bad timestamp.
  var d=new Date(t);
  return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]
    &&d.getUTCHours()===+m[4]&&d.getUTCMinutes()===+m[5]?t:null;
}

function spcOutlookPeriod(attrs,day,nowMs){
  if(!attrs) return null;
  var start=spcUtcTime(attrs.valid), end=spcUtcTime(attrs.expire), issue=spcUtcTime(attrs.issue);
  var d=new Date(nowMs), base=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12);
  if(base>nowMs) base-=86400000;
  var expectedEnd=base+day*86400000;
  if(start==null||end==null||issue==null||issue>nowMs+10*60000) return null;
  // SPC publishes the next cycle from about 06 UTC, hours before it starts at 12 UTC. Accept it
  // as soon as it is out, so the coming day's risk stays readable overnight.
  var early=end===expectedEnd+86400000&&start===end-86400000&&issue>=base+43200000;
  if(early) return {start:start,end:end,issue:issue,valid:attrs.valid,expire:attrs.expire};
  if(end!==expectedEnd) return null;
  // SPC also posts each daytime update up to an hour or so before it takes effect.
  if(day===1&&(start<base||start>nowMs+90*60000)) return null;
  if(day===2&&start!==base+86400000) return null;
  return {start:start,end:end,issue:issue,valid:attrs.valid,expire:attrs.expire};
}

function spcThreatProductCurrent(data,period){
  if(!period||!data||data.error||data.exceededTransferLimit||!Array.isArray(data.features)||!data.features.length) return false;
  return data.features.every(function(f){
    var a=f&&f.attributes;
    return !!a&&a.valid===period.valid&&a.expire===period.expire&&spcUtcTime(a.issue)===period.issue;
  });
}

function spcThreatProbability(data,period,product){
  if(!period||!data||data.error||data.exceededTransferLimit||!Array.isArray(data.features)) return null;
  // An empty point query has no product timestamps. Only the same layer can verify its issuance.
  if(!data.features.length) return spcThreatProductCurrent(product,period)?0:null;
  if(!spcThreatProductCurrent(data,period)) return null;
  var max=0;
  for(var i=0;i<data.features.length;i++){
    var a=data.features[i].attributes;
    if(typeof a.dn!=="number"||!isFinite(a.dn)||a.dn<=0||a.dn>100) return null;
    max=Math.max(max,a.dn);
  }
  return max;
}

function spcThreatText(prob,kind){
  return prob==null?"Unavailable":prob===0?(kind==="tornado"?"<2%":"<5%"):prob+"%";
}

function heatIndexF(t,rh){
  if(t==null||rh==null||t<80) return null;
  var HI=-42.379+2.04901523*t+10.14333127*rh-0.22475541*t*rh-0.00683783*t*t-0.05481717*rh*rh
        +0.00122874*t*t*rh+0.00085282*t*rh*rh-0.00000199*t*t*rh*rh;
  if(rh<13&&t<=112) HI-=((13-rh)/4)*Math.sqrt((17-Math.abs(t-95))/17);
  else if(rh>85&&t<=87) HI+=((rh-85)/10)*((87-t)/5);
  return Math.round(Math.max(HI,t));   // HI is only meaningful when it exceeds the air temp
}

function windChillF(t,mph){
  if(t==null||mph==null||t>50||mph<=3) return null;
  return Math.round(35.74+0.6215*t-35.75*Math.pow(mph,0.16)+0.4275*t*Math.pow(mph,0.16));
}

function feelsLikeF(t,rh,mph){
  if(t==null) return null;
  var hi=heatIndexF(t,rh); if(hi!=null) return hi;
  var wc=windChillF(t,mph); if(wc!=null) return wc;
  return t;
}

/* For station readings. At 50°F or colder a missing wind means an unknown wind chill, so there is
   no feels-like to show. A calm wind is known, and feels like the air. */
function observedFeelsLikeF(t,rh,mph){
  return t!=null&&t<=50&&mph==null?null:feelsLikeF(t,rh,mph);
}

/* ============ FORECAST ============ */
/* Compact display decisions used by the collapsed 7-day rows. These stay pure because every pixel
   is scarce in the one-third-width desktop card AND the phone card, and a subtle threshold change
   otherwise becomes something that can only be checked against whichever forecast happens to be
   live. The expanded row always preserves the exact NWS wording and precipitation value. */
function compactDayName(name){
  var days={Monday:"Mon",Tuesday:"Tue",Wednesday:"Wed",Thursday:"Thu",Friday:"Fri",Saturday:"Sat",Sunday:"Sun"};
  return days[name]||name;
}

/* A bare "Rain" beside 20% reads as a wet day. At a displayed chance of 30% or less the label
   carries a qualifier: NWS's own word when its wording has one (Slight chance, Chance, Isolated,
   Scattered), otherwise "Slight chance". The band is the same nearest-ten value the row prints, so
   "~30%" never sits beside a bare "Rain". An unknown chance keeps the plain label: it claims no
   likelihood either way. Storms have their own coverage words and never come through here. */
var PRECIP_CHANCE_BASES={"Rain":"rain","Showers":"showers","Snow":"snow","Rain and snow":"rain and snow","Wintry mix":"wintry mix"};
function precipChanceLabel(base,text,pop){
  var noun=PRECIP_CHANCE_BASES[base]; if(!noun) return base;
  var chance=(pop==null||pop==="")?null:Number(pop);
  if(chance==null||!isFinite(chance)||chance<0) return base;
  if(Math.round(Math.min(100,chance)/10)*10>30) return base;
  var t=String(text||"").toLowerCase();
  var word=t.indexOf("slight chance")>=0?"Slight chance":t.indexOf("chance")>=0?"Chance"
    :t.indexOf("isolated")>=0?"Isolated":t.indexOf("scattered")>=0?"Scattered":"Slight chance";
  return word+" "+noun;
}
function compactCondition(text,pop){
  var t=String(text||"").toLowerCase();
  if(t.indexOf("tornado")>=0) return "Tornado";
  if(t.indexOf("thunder")>=0||t.indexOf("storm")>=0){
    /* Match the coverage word to the same nearest-ten band the collapsed row presents. NWS
       point probabilities can arrive between those display steps (17%, 29%, etc.), so using the
       raw cutoff would let "~30%" sit beside "Isolated storms". Unknown or out-of-band values
       stay generic rather than claiming more spatial precision than the feed supports. */
    var chance=(pop==null||pop==="")?null:Number(pop);
    var band=(chance!=null&&isFinite(chance))?Math.max(0,Math.min(100,Math.round(chance/10)*10)):null;
    if(band>=10&&band<=20) return "Isolated storms";
    if(band>=30&&band<=50) return "Scattered storms";
    return "Storms";
  }
  if(t.indexOf("freezing")>=0||t.indexOf("sleet")>=0||t.indexOf("ice")>=0) return precipChanceLabel("Wintry mix",text,pop);
  var snowy=t.indexOf("snow")>=0||t.indexOf("flurr")>=0;
  // "Rain And Snow" is a mix, not snow: the hourly answer and QPF for the same day may both say rain.
  if(snowy&&(t.indexOf("rain")>=0||t.indexOf("drizzle")>=0)) return precipChanceLabel("Rain and snow",text,pop);
  if(snowy) return precipChanceLabel("Snow",text,pop);
  if(t.indexOf("shower")>=0) return precipChanceLabel("Showers",text,pop);
  if(t.indexOf("rain")>=0||t.indexOf("drizzle")>=0) return precipChanceLabel("Rain",text,pop);
  if(t.indexOf("fog")>=0) return "Fog";
  if(t.indexOf("haze")>=0||t.indexOf("smoke")>=0) return "Hazy";
  if(t.indexOf("wind")>=0||t.indexOf("breezy")>=0||t.indexOf("blustery")>=0) return "Windy";
  if(t.indexOf("mostly sunny")>=0) return "Mostly sunny";
  if(t.indexOf("partly sunny")>=0) return "Partly sunny";
  if(t.indexOf("mostly clear")>=0) return "Mostly clear";
  if(t.indexOf("partly cloudy")>=0) return "Partly cloudy";
  if(t.indexOf("mostly cloudy")>=0) return "Mostly cloudy";
  if(t.indexOf("overcast")>=0||t.indexOf("cloudy")>=0) return "Cloudy";
  if(t.indexOf("sunny")>=0||t.indexOf("hot")>=0) return "Sunny";
  if(t.indexOf("clear")>=0||t.indexOf("fair")>=0) return "Clear";
  return text||"Forecast";
}

function summaryPop(pop){
  if(pop==null||pop<15) return null;
  return Math.min(100,Math.round(pop/10)*10);
}

function forecastImpact(feels,air){
  if(feels!=null&&feels>=100&&(air==null||feels-air>=5)) return {kind:"hot",label:"Feels "+Math.round(feels)+"°"};
  if(feels!=null&&feels<=0&&(air==null||air-feels>=5)) return {kind:"cold",label:"Feels "+Math.round(feels)+"°"};
  return null;
}

function summaryPopText(pop){
  var rounded=summaryPop(pop);
  if(rounded==null) return "";
  return (Math.round(pop)===rounded?"":"~")+rounded+"%";
}

/* Keep every NWS day/night period for the Bottom Line. The visible forecast card intentionally
   shows only seven rows, but after an evening load the feed can end with an eighth, day-only row. */
function pairForecastPeriods(periods){
  var days=[],i=0,ps=periods||[];
  while(i<ps.length){
    var p=ps[i];
    if(p.isDaytime){
      var n=(i+1<ps.length&&!ps[i+1].isDaytime)?ps[i+1]:null;
      days.push({name:p.name.replace("This ","").replace("Afternoon","Aft."),day:p,night:n});
      i+=n?2:1;
    }else{
      days.push({name:p.name,day:null,night:p});
      i++;
    }
  }
  return days;
}

/* One walk over the hourly forecast, two recoveries per local date:
   — rh: the humidity nearest midday (1pm). NWS removed relativeHumidity from the twice-daily
     /forecast periods (API discussion #752), so the day's headline humidity comes from here.
     rhH remembers WHICH hour won, because the cell's label says so: on a full day that's 1pm,
     but a "Tonight" row's nearest-to-midday hour is this evening, and a label that just said
     "midday" would be claiming an hour the feed never supplied.
   — fl/flMin: the date's hottest and coldest feels-like. The daily high and the 1pm humidity don't co-occur — the
     high lands mid-afternoon, after the morning moisture has mixed out — and running the heat
     index on that pair overstated summer days by ~5° (a forecast of 85°/77% afternoon showed
     "Feels Like 99°"). Each hour is scored with its OWN temp/RH/wind. Keeping both ends matters:
     the maximum is the heat story, while the minimum is the wind-chill story a max would erase.
   — lastH: the latest local hour the feed covers for that date. The hourly feed runs ~6½ days,
     so its final date arrives with only its morning hours; a "peak" taken from half a day would
     understate with the same confidence the old pairing overstated. Both extrema are only trusted when
     coverage reaches evening (see the Feels Like cell), and lastH is what says whether it does.
   NWS timestamps include the forecast location's UTC offset. Pulling the wall-clock fields out of
   that timestamp before Date converts it keeps date grouping and source-hour labels tied to the
   forecast location instead of whichever timezone the browser or CI runner happens to use. */
function nwsWallTime(value){
  var m=String(value||"").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):/);
  if(!m) return null;
  var month=Number(m[2]), day=Number(m[3]), hour=Number(m[4]);
  if(month<1||month>12||day<1||day>31||hour<0||hour>23) return null;
  return {key:m[1]+"-"+m[2]+"-"+m[3],month:month-1,day:day,hour:hour};
}

/* The hours that carry each day's high and low, for the chart's labels. A labeled hour is where the
   forecast really turns: the edge of the window, or an hour beside a missing one, may only be on the
   way to something higher or lower. When a cold evening falls below the morning low, the morning low
   is still the one to label. Only a complete day with no turn (a front) is labeled at its own ends.
   Equal hours count once, at the hour the temperature is first reached. */
function hourlyExtremes(hrs){
  var n=hrs.length, marked=[];
  var t=hrs.map(function(h){return h.temperature;}), wall=hrs.map(function(h){return nwsWallTime(h.startTime);});
  function joined(i){ return i>0&&i<n&&Date.parse(hrs[i].startTime)-Date.parse(hrs[i-1].startTime)===3600000; }
  // sign 1 looks for a high, -1 for a low.
  function turns(i,sign){
    if(!joined(i)||(t[i]-t[i-1])*sign<=0) return false;
    while(joined(i+1)&&t[i+1]===t[i]) i++;
    return joined(i+1)&&(t[i]-t[i+1])*sign>0;
  }
  // How far the temperature moves away on both sides before it passes this point. A wiggle moves 1 or 2°.
  function swing(i,sign){
    function side(step){
      var most=0;
      for(var j=i;joined(step>0?j+1:j);){ j+=step; var away=(t[i]-t[j])*sign; if(away<0) break; most=Math.max(most,away); }
      return most;
    }
    return Math.min(side(-1),side(1));
  }
  for(var a=0,b;a<n;a=b+1){
    b=a;
    if(!wall[a]) continue;
    var whole=wall[a].hour===0;
    while(b+1<n&&wall[b+1]&&wall[b+1].key===wall[a].key){ b++; if(!joined(b)) whole=false; }
    whole=whole&&wall[b].hour===23;
    [1,-1].forEach(function(sign){
      var most=a, turn=-1;
      for(var i=a;i<=b;i++){
        if((t[i]-t[most])*sign>0) most=i;
        if(turns(i,sign)&&(turn<0||(t[i]-t[turn])*sign>0)) turn=i;
      }
      var at=turn>=0&&(t[turn]===t[most]||swing(turn,sign)>=3)?turn:whole?most:-1;
      if(at>=0&&marked.indexOf(at)<0) marked.push(at);
    });
  }
  return marked.sort(function(x,y){return x-y;});
}

function hourlyByDate(hrs){
  var map={};
  (hrs||[]).forEach(function(pp){
    if(!pp.startTime) return;
    var wall=nwsWallTime(pp.startTime);
    if(!wall) return;
    var rec=map[wall.key]||(map[wall.key]={rh:null, rhH:null, diff:99, fl:null, flH:null, flMin:null, flMinH:null, lastH:-1});
    var hr=wall.hour;
    if(hr>rec.lastH) rec.lastH=hr;
    var rh=(pp.relativeHumidity && pp.relativeHumidity.value!=null)?Math.round(pp.relativeHumidity.value):null;
    if(rh!=null){
      var diff=Math.abs(hr-13); // closeness to 1pm local
      if(diff<rec.diff){ rec.rh=rh; rec.rhH=hr; rec.diff=diff; }
    }
    var fl=feelsLikeF(pp.temperature,rh,parseMph(pp.windSpeed));
    if(fl!=null&&(rec.fl==null||fl>rec.fl)){ rec.fl=fl; rec.flH=hr; }
    if(fl!=null&&(rec.flMin==null||fl<rec.flMin)){ rec.flMin=fl; rec.flMinH=hr; }
  });
  return map;
}

function hrWord(d){
  if(typeof d==="number") return ((d%12)||12)+(d<12?"am":"pm");
  return hrWord(weatherParts(d).hour);
}

/* The same clock word, plus the day when it isn't today. The Bottom Line reasons over a 24-hour
   window, so a bare "near 1pm" read at 8pm was describing TOMORROW afternoon in a voice that
   sounds like this afternoon. Twenty-four hours can only reach tomorrow, never further. */
function whenWord(d,base){
  base=base||new Date();
  var w=hrWord(d);
  var days=Math.round((weatherDay(d)-weatherDay(base))/86400000);
  return days===0?w:w+(days===1?" tomorrow":" "+weatherTime(d,{weekday:"long"}));
}

function windowSpan(a,b,base){
  base=base||new Date();
  var span=hrWord(a)+"–"+hrWord(b);
  if(weatherParts(a).key!==weatherParts(b).key) return whenWord(a,base)+"–"+whenWord(b,base);
  var days=Math.round((weatherDay(a)-weatherDay(base))/86400000);
  return days===0?span:span+(days===1?" tomorrow":" "+weatherTime(a,{weekday:"long"}));
}

function bottomLineHorizon(d){
  var wall=typeof d==="string"?nwsWallTime(d):null;
  if(wall){
    var day=calendarDate(wall.key);
    var hour=hrWord(wall.hour).replace(/(am|pm)$/i,function(m){ return " "+m.toUpperCase(); });
    return "Through "+day.toLocaleDateString("en-US", {timeZone:"UTC",weekday:"short"})+" "+hour;
  }
  if(!d||typeof d==="string"||isNaN(d.getTime())) return "Next 24 hours";
  var clock=hrWord(d).replace(/(am|pm)$/i,function(m){ return " "+m.toUpperCase(); });
  return "Through "+d.toLocaleDateString("en-US", {timeZone:WEATHER_TZ,weekday:"short"})+" "+clock;
}

function bottomLineWeekHorizon(days){
  var last=null,lastText="";
  (days||[]).forEach(function(d){
    [d&&d.day,d&&d.night].forEach(function(p){
      if(!p) return;
      var end=new Date(p.endTime||p.startTime);
      if(!isNaN(end.getTime())&&(!last||end>last)){
        last=end; lastText=p.endTime||p.startTime;
      }
    });
  });
  if(!last) return "Next 7 days";
  var wall=nwsWallTime(lastText);
  var date=wall?calendarDate(wall.key):weatherDay(last);
  return "Through "+date.toLocaleDateString("en-US", {timeZone:"UTC",weekday:"short",month:"short",day:"numeric"});
}

function bottomLineBriefingHorizon(days,H,weekEnabled,hasRisk){
  if(weekEnabled&&days&&days.length) return bottomLineWeekHorizon(days);
  if(H&&H.length>=6) return bottomLineHorizon(H[H.length-1].endText||H[H.length-1].end);
  return hasRisk?"Today and tomorrow":"Forecast outlook";
}

function dewF(tF,rh){ // Magnus approximation, good to ~±1° in this range
  if(tF==null||rh==null||rh<=0) return null;
  var tC=(tF-32)/1.8, g=Math.log(rh/100)+17.625*tC/(243.04+tC);
  return Math.round((243.04*g/(17.625-g))*1.8+32);
}

function outlookVerdict(cfg,l0,l1){
  var lv=Math.max(l0||0,l1||0);
  if(lv<1) return null;
  var day=(l0===lv&&l1===lv)?"today and tomorrow":(l0===lv?"today":"tomorrow");
  var tag=(cfg.cat[lv]?cfg.cat[lv]+" ":"")+lv+"/"+cfg.den;
  return {priority:cfg.pri[lv], icon:cfg.ico, topic:cfg.topic, label:cfg.label,
          headline:cfg.txt[lv]+" "+day, detail:tag, action:cfg.action,
          tone:lv>=3?"danger":"warning", context:false, notable:lv>=2};
}

function bottomCandidate(pri,ico,topic,label,headline,detail,action,tone,context,opts){
  opts=opts||{};
  return {priority:pri,icon:ico,topic:topic,label:label,headline:headline,
          detail:detail||"",action:action||"",tone:tone||"neutral",context:!!context,
          supportRank:opts.supportRank,notable:opts.notable,mergeAction:opts.mergeAction||"",
          windowLabel:opts.windowLabel||"",windowEnd:opts.windowEnd||"",
          alertFamilies:opts.alertFamilies||[],horizon:opts.horizon||"hourly"};
}

/* Normalize the NWS hourly shape once. Invalid timestamps are ignored rather than becoming an
   "Invalid Date" timing claim, and missing optional values stay missing so the decisions below
   can fail quiet instead of inventing precision. */
function bottomLineHours(hrs){
  var H=[];
  (hrs||[]).slice(0,24).forEach(function(p){
    p=p||{};
    var d=new Date(p.startTime);
    if(isNaN(d.getTime())) return;
    var end=new Date(p.endTime);
    if(isNaN(end.getTime())||end<=d) end=new Date(d.getTime()+3600000);
    var rh=(p.relativeHumidity&&p.relativeHumidity.value!=null)?Number(p.relativeHumidity.value):null;
    if(rh!=null&&!isFinite(rh)) rh=null;
    var pop=precipChance(p.probabilityOfPrecipitation);
    var mph=parseMph(p.windSpeed), sf=p.shortForecast||"", t=p.temperature;
    H.push({t:t,d:d,end:end,endText:p.endTime||"",condition:sf,hr:weatherParts(d).hour,pop:pop,rh:rh,mph:mph,
            dew:dewF(t,rh),fl:feelsLikeF(t,rh,mph),
            thund:/thunder|t-?storm/i.test(sf),wint:/snow|sleet|wintry|freezing|blizzard/i.test(sf),
            fog:/fog/i.test(sf),clear:clearFrostSky(sf),day:!!p.isDaytime});
  });
  return H;
}

/* A short, time-bounded forecast under the alerts. A missing hour cannot lower the peak
   or shift the last temperature into a different time slot. */
function dayAheadText(H,now){
  var hour=3600000, start=Math.floor(now/hour)*hour;
  if(H.length<6) return "";
  var peak=null;
  for(var i=0;i<6;i++){
    var h=H[i];
    if(+h.d!==start+i*hour||+h.end!==+h.d+hour||!Number.isFinite(h.t)||h.pop==null) return "";
    if(!peak||h.pop>peak.pop) peak=h;
  }
  var last=H[5], base=new Date(now);
  var sky=typeof last.condition==="string"&&last.condition.length<=40?last.condition.trim():"";
  var temp=last.t+"° at "+whenWord(last.d,base)+(sky?" ("+sky.toLowerCase()+")":"");
  var chance=peak.pop<20?"Under 20% chance of precipitation through "+whenWord(last.end,base)
    :peak.pop+"% chance of precipitation "+(peak===H[0]?"this hour":"at "+whenWord(peak.d,base));
  return temp+" · "+chance+".";
}

/* The town page's one plain sentence about the next 24 hours: "Dry today. Light rain possible tonight."
   It reads only complete hourly evidence. A missing hour, chance or temperature returns null, because
   "dry" must never cover a gap. An hour is dry only under a 20% chance with no precipitation in its
   wording. The chance words follow NWS practice: likely from 55%, no qualifier from 75%. */
// The hourly percentage covers any precipitation. Only explicit NWS wording can
// upgrade thunder from possible to likely, including in mixed shower forecasts.
function thunderLikely(h){
  return /\b(?:thunderstorms?|t-?storms?) likely\b/i.test(h.condition||"");
}
function plainWeather(h){
  var s=h.condition||"", light=/\blight\b/i.test(s)?"light ":"";
  if(h.thund) return {name:"storms",rank:4};
  if(/freezing (?:rain|drizzle)|ice pellets/i.test(s)) return {name:"freezing rain",rank:6};
  if(/sleet|wintry/i.test(s)) return {name:"a wintry mix",rank:5};
  if(/snow|flurr|blizzard/i.test(s)) return /rain|drizzle/i.test(s)?{name:"rain or snow",rank:3}:{name:light+"snow",rank:3};
  if(/drizzle/i.test(s)&&!/rain/i.test(s)) return {name:"drizzle",rank:1};
  if(/showers?/i.test(s)) return {name:"showers",rank:2};
  if(/rain/i.test(s)) return {name:light+"rain",rank:2};
  return h.pop>=20||/precip|hail/i.test(s)?{name:"precipitation",rank:2}:null;
}
function plainHeadline(H,now){
  var hour=3600000, start=Math.floor(now/hour)*hour, today=weatherParts(now);
  if(H.length<24) return null;
  var parts=[], peak=null;
  function dayOf(ms){ return weatherParts(ms).key; }
  var tomorrow=dayOf(weatherDay(now).getTime()+26*hour);
  for(var i=0;i<24;i++){
    var h=H[i];
    if(+h.d!==start+i*hour||!Number.isFinite(h.t)||h.pop==null) return null;
    var day=h.hr>=6&&h.hr<18, key=dayOf(+h.d-6*hour)+(day?"d":"n"), wx=plainWeather(h);
    var part=parts[parts.length-1];
    if(!part||part.key!==key) parts.push(part={key:key,day:day,date:dayOf(h.d),first:h.hr,hours:0,wet:[]});
    part.hours++;
    if(wx) part.wet.push({h:h,wx:wx});
    if(wx&&(!peak||h.pop>peak.pop)) peak=h;
  }
  parts.forEach(function(p){
    p.label=p.day?(p.date===today.key?"today":"tomorrow")
      :p.first<6&&p.date===today.key?"overnight":p.date===today.key?"tonight":"tomorrow night";
  });
  function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
  /* "Overnight" is implied by the day after it, and a few hours at the end of the window prove little. */
  function list(ps){
    var use=ps.filter(function(p,i){return ps.length===1||p.label!=="overnight"&&(!i||p!==parts[parts.length-1]||p.hours>3);});
    var names=use.map(function(p){return p.label==="tomorrow"&&p.hours<12?"tomorrow morning":p.label;});
    return names.length>2?"through "+names[names.length-1]:names.join(" and ");
  }
  /* Narrow a day to its morning or afternoon, and a night to its evening, when every wet hour is there. */
  function when(p){
    var hrs=p.wet.map(function(x){return x.h.hr;}), all=function(f){return hrs.every(f);};
    if(p.day){
      var half=all(function(x){return x>=12;})?"afternoon":all(function(x){return x<12;})?"morning":"";
      return !half?p.label:(p.label==="today"?"this ":"tomorrow ")+half;
    }
    return p.label==="tonight"&&all(function(x){return x<6;})?"after midnight":p.label;
  }
  // The more serious kind names the period, even when plain rain is likelier.
  function worst(p){
    return p.wet.reduce(function(a,b){return b.wx.rank>a.wx.rank||b.wx.rank===a.wx.rank&&b.h.pop>a.h.pop?b:a;});
  }
  function say(p,q){
    var best=worst(p);
    var what=cap(best.wx.name)+(best.h.pop>=75?" ":best.h.pop>=55?" likely ":" possible ");
    if(best.h.thund) what=thunderLikely(best.h)?"Storms likely ":"Storms possible ";
    return q&&say(q).indexOf(what)===0?what+when(p)+" and "+when(q)+".":what+when(p)+".";
  }
  // What the peak hour brings, when the sentence named something else. The odds must not attach to that.
  function unsaid(s){
    if(peak.thund) return "precipitation";
    var name=plainWeather(peak).name;
    return s.toLowerCase().indexOf(name)<0?name:"";
  }
  var title, at=parts.findIndex(function(p){return p.wet.length;});
  if(at<0) return {title:"Dry "+list(parts)+".",peak:null};
  // A more serious hazard later in the window takes the second sentence. It is never left out.
  var graver=parts.slice(at+1).filter(function(p){return p.wet.length&&worst(p).wx.rank>Math.max(2,worst(parts[at]).wx.rank);})
    .sort(function(a,b){return worst(b).wx.rank-worst(a).wx.rank;})[0];
  if(graver){ title=say(parts[at])+" "+say(graver); return {title:title,peak:peak,kind:unsaid(title)}; }
  var next=parts[at+1], both=next&&next.wet.length?next:null;
  title=(at?"Dry "+list(parts.slice(0,at))+". ":"")+say(parts[at],both);
  // Two sentences at most: what comes first, then what follows it.
  // A dry night never stands in for the wet day after it.
  if(!at&&next&&title.indexOf(" and ")<0){
    var later=both||parts.slice(2).find(function(p){return p.wet.length;});
    title+=later?" "+say(later):" Dry "+next.label+".";
  }
  return {title:title,peak:peak,kind:unsaid(title)};
}

/* Each item describes an actual forecast hour or solar event. Gaps do not imply
   an onset, a freeze crossing or an end. Never assign a storm probability from PoP. */
function timelineEvents(hours,gusts,now,suns){
  var rows=[], step=3600000, start=Math.floor(now/step)*step, end=start+24*step;
  function add(at,text){
    if(at<start||at>=end||!Number.isFinite(at)) return;
    var row=rows.find(function(r){return r.at===at;});
    if(row) row.text+=" · "+text;
    else rows.push({at:at,text:text});
  }
  var lo=null,hi=null,wind=null,wet=false,storm=false,winter=false,freeze=false;
  var incomplete=hours.length!==24, windGap=false;
  hours.forEach(function(h,i){
    var at=+h.d, previous=hours[i-1], gust=gridGustAt(gusts,at);
    if(at!==start+i*step||+h.end!==at+step||h.pop==null) incomplete=true;
    if(!lo||h.t<lo.t) lo=h;
    if(!hi||h.t>hi.t) hi=h;
    if(!wet&&h.pop>=20){
      add(at,h.pop+"% chance of precipitation"); wet=true;
    }
    if(!storm&&h.thund){add(at,"Thunderstorms in the forecast");storm=true;}
    if(!winter&&h.wint){add(at,"Wintry weather in the forecast");winter=true;}
    if(!freeze&&previous&&at-previous.d===step&&previous.t>32&&h.t<=32){
      add(at,"At or below freezing"); freeze=true;
    }
    if(gust==null) windGap=true;
    else if(gust>=30&&(!wind||gust>wind.value)) wind={value:gust,at:at};
  });
  if(wind) add(wind.at,"Gusts to "+Math.round(wind.value)+" mph");
  if(lo&&hi&&lo.t!==hi.t){
    add(+lo.d,(incomplete?"Forecast ":"Low ")+lo.t+"°");
    add(+hi.d,(incomplete?"Forecast ":"High ")+hi.t+"°");
  }
  suns.forEach(function(s){
    if(s.rise&&+s.rise>now) add(+s.rise,"Sunrise");
    if(s.set&&+s.set>now) add(+s.set,"Sunset");
  });
  return {events:rows.sort(function(a,b){return a.at-b.at;}),incomplete:incomplete,windGap:windGap};
}

/* Spread is descriptive, not a calibrated score for whether the NWS will be right. */
function temperatureSpread(p){
  var width=Math.round(p.p75)-Math.round(p.p25);
  var span=width?"The middle half of model outcomes spans "+width+"°F."
    :"The middle half of model outcomes rounds to one temperature.";
  return span
    +(p.p25<32&&p.p75>32?" This range includes temperatures on both sides of freezing.":"");
}

function clearFrostSky(text){
  return /^(?:mostly )?(?:clear|sunny)$/i.test(String(text||"").trim());
}

function briefingHour(h,now,obs){
  if(!obs||!(h.d<=now&&h.end>now)) return h;
  var out=Object.assign({},h,{t:obs.t});
  ["dew","clear"].forEach(function(key){
    // A plain temperature reading need not carry the extra fields used by frost.
    if(Object.prototype.hasOwnProperty.call(obs,key)) out[key]=obs[key];
  });
  // A reading with no wind leaves this hour's forecast wind in place.
  if(obs.mph!=null) out.mph=obs.mph;
  out.fl=obs.fl!=null?obs.fl:feelsLikeF(obs.t,h.rh,out.mph);
  return out;
}

/* One Iowa Environmental Mesonet METAR row in the NWS observation shape, so every consumer keeps its
   validation, units and wording. A weather code this table does not know leaves the description empty:
   it must never read as a dry sky. */
var METAR_WEATHER={DZ:"Drizzle",RA:"Rain",SN:"Snow",SG:"Snow Grains",PL:"Ice Pellets",GR:"Hail",GS:"Small Hail",UP:"Unknown Precipitation",
  BR:"Fog/Mist",FG:"Fog",FU:"Smoke",HZ:"Haze",DU:"Dust",SQ:"Squalls",FC:"Funnel Cloud"};
var METAR_SKY={CLR:"Clear",SKC:"Clear",NSC:"Clear",FEW:"Mostly Clear",SCT:"Partly Cloudy",BKN:"Mostly Cloudy",OVC:"Cloudy",VV:"Cloudy"};
function metarDescription(row){
  var codes=String(row.wxcodes||"").split(/[^A-Z0-9+-]+/).filter(Boolean), out=[];
  for(var i=0;i<codes.length;i++){
    var m=/^([+-]?)(VC)?(TS|FZ|SH|BL|DR|MI|BC|PR)?((?:[A-Z]{2})*)$/.exec(codes[i]);
    if(!m||!m[3]&&!m[4]) return "";
    var parts=(m[4].match(/../g)||[]).map(function(c){return METAR_WEATHER[c];});
    if(parts.some(function(p){return !p;})) return "";
    var name=parts.join(" and ");
    if(m[3]==="TS") name="Thunderstorms"+(name?" and "+(m[1]==="-"?"Light ":m[1]==="+"?"Heavy ":"")+name:"");
    else name=(m[1]==="-"?"Light ":m[1]==="+"?"Heavy ":"")+({FZ:"Freezing ",BL:"Blowing ",DR:"Drifting ",MI:"Shallow ",BC:"Patches of ",PR:"Partial "}[m[3]]||"")
      +name+(m[3]==="SH"?(name?" Showers":"Showers"):"");
    out.push(name+(m[2]?" in Vicinity":""));
  }
  if(out.length) return out.join(" and ");
  var order=["CLR","SKC","NSC","FEW","SCT","BKN","OVC","VV"], top=-1;
  ["skyc1","skyc2","skyc3","skyc4"].forEach(function(k){ top=Math.max(top,order.indexOf(String(row[k]||"").trim())); });
  return top<0?"":METAR_SKY[order[top]];
}
/* NWS sometimes sends a report with its wind fields empty although the report's own text has a wind
   (KSUS 17:54Z on Dec 24 2026: "24017G25KT"). Read it from that text, only when the text is for the same
   station and minute. The group sits right after the time, so a peak wind in the remarks cannot match. */
function reportedWind(o){
  var p=o&&o.properties;
  if(!p||p.windSpeed&&p.windSpeed.value!=null) return o;
  var m=/^(?:(?:METAR|SPECI) )?([A-Z][A-Z0-9]{3}) (\d{6})Z (?:(?:AUTO|COR) )?(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT(?= |$)/.exec(p.rawMessage||"");
  var at=Date.parse(p.timestamp);
  if(!m||!isFinite(at)||m[1]!==String(p.station||"").split("/").pop()
    ||m[2]!==new Date(at).toISOString().replace(/^\d{4}-\d\d-(\d\d)T(\d\d):(\d\d).*$/,"$1$2$3")||+m[3]>360) return o;
  function q(v,unit){ return {value:v,unitCode:"wmoUnit:"+unit}; }
  var wind={windSpeed:q(+m[4],"kn"),windDirection:q(m[3]==="VRB"?null:+m[3],"degree_(angle)"),windGust:q(m[5]?+m[5]:null,"kn")};
  return Object.assign({},o,{properties:Object.assign({},p,wind)});
}
function metarObservation(row,id){
  if(!row||!/^[A-Z]{2}_ASOS$/.test(row.network||"")||"K"+row.station!==id) return null;
  // The feed's times are UTC and say so; anything else is not safe to read as one.
  if(typeof row.utc_valid!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/.test(row.utc_valid)) return null;
  function q(v,unit){ return {value:typeof v==="number"&&isFinite(v)?v:null,unitCode:"wmoUnit:"+unit}; }
  return {properties:{station:"https://api.weather.gov/stations/"+id,timestamp:row.utc_valid,relay:"Iowa State",
    textDescription:metarDescription(row),temperature:q(row.tmpf,"degF"),dewpoint:q(row.dwpf,"degF"),relativeHumidity:q(row.relh,"percent"),
    windSpeed:q(row.sknt,"kn"),windGust:q(row.gust,"kn"),windDirection:q(row.drct,"degree_(angle)"),
    barometricPressure:q(row.alti,"inHg"),visibility:q(row.vsby,"mi")}};
}

/* The NWS /observations/latest endpoint can return an hours-old report with HTTP 200. A
   timestamp and a temperature are both required before the hero may call it "Now". */
function currentObservationFresh(o,nowMs){
  return !!WeatherContracts.observation(o,nowMs,WeatherContracts.policy.observationAge,true);
}

function stationMiles(lat1,lon1,lat2,lon2){
  var r=Math.PI/180, dLat=(lat2-lat1)*r, dLon=(lon2-lon1)*r;
  var a=Math.sin(dLat/2)*Math.sin(dLat/2)
    +Math.cos(lat1*r)*Math.cos(lat2*r)*Math.sin(dLon/2)*Math.sin(dLon/2);
  return 3959*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

/* Every hourly-data decision in one pure function. The renderer supplies normalized hours and
   slower-feed facts; tests supply controlled scenarios. `now` is explicit so "today/tomorrow",
   expired UV peaks and the after-5pm behavior do not depend on the test runner's clock. */
function aqiInfo(v){
  if(v==null)return {c:"var(--muted)",t:"—",s:""};
  // Guidance wording follows the EPA's own AQI category advice rather than paraphrasing it — this is
  // health information, and the agency that sets the scale has already chosen the words for it.
  if(v<=50)return {c:"#3ecf8e",t:"Good",s:"Little or no health risk."};
  if(v<=100)return {c:"#ffd23f",t:"Moderate",s:"Unusually sensitive people should limit prolonged exertion."};
  if(v<=150)return {c:"#ff9f2f",t:"Unhealthy (Sensitive)",s:"Sensitive groups should reduce prolonged exertion."};
  if(v<=200)return {c:"#ff6a2f",t:"Unhealthy",s:"Everyone should reduce prolonged outdoor exertion."};
  if(v<=300)return {c:"#c13bff",t:"Very Unhealthy",s:"Avoid prolonged exertion; move activities indoors."};
  return {c:"#ff3b3b",t:"Hazardous",s:"Avoid all outdoor physical activity."};
}
/* Look for specific impacts across the full day. A shower at noon must not supply
   the time for evening ice. Probability alone says nothing about intensity. */
function notableHourlyEvents(hours,now,gusts){
  var events={}, rain=0, snow=0, peak=0, windy=null;
  function add(priority,icon,topic,label,title,h,action,lasting){
    if(events[topic]&&events[topic].priority>=priority) return;
    var at=h.d<=now?"this hour":"near "+whenWord(h.d,now);
    if(lasting) at="starting "+at;
    events[topic]=bottomCandidate(priority,icon,topic,label,title+" "+at,"",action,
      priority>=90?"danger":"warning",false,{notable:true});
  }
  hours.forEach(function(h,i){
    var text=h.condition||"", pop=h.pop, gust=gridGustAt(gusts||[],+h.d);
    if(gust>peak){ peak=gust; windy=h; }
    if(/dense fog|freezing fog/i.test(text))
      add(79,"fog","fog","Visibility",/freezing fog/i.test(text)?"Freezing fog possible":"Dense fog possible",h,
        "Slow down and use low beams.");
    if(/blowing dust|dust storm|dense smoke/i.test(text))
      add(89,"fog","fog","Visibility",/smoke/i.test(text)?"Dense smoke possible":"Blowing dust possible",h,
        "Avoid driving in low visibility.");
    if(i&&h.d-hours[i-1].d!==3600000) rain=snow=0;
    var light=/\blight\b|drizzle|flurries|slight chance/i.test(text);
    rain=pop>=80&&!light&&!h.thund&&!h.wint&&/rain|showers/i.test(text)?rain+1:0;
    snow=pop>=70&&!light&&/snow/i.test(text)?snow+1:0;
    if(rain===6) add(60,"rain","precip","Rain","Several hours of rain likely",hours[i-5],
      "Plan outdoor work around the rain.",true);
    if(snow===3) add(88,"snow","precip","Travel","Several hours of snow likely",hours[i-2],
      "Allow extra travel time.",true);
    if(/blizzard|snow squall|blowing snow/i.test(text))
      add(97,"snow","precip","Travel","Poor visibility in snow possible",h,"Consider delaying travel.");
    if(pop==null||pop<30) return;
    if(/freezing rain|freezing drizzle|ice pellets|ice storm|sleet/i.test(text))
      add(96,"snow","precip","Travel","Icy roads possible",h,"Watch for slick bridges and ramps.");
    if(/heavy snow/i.test(text))
      add(94,"snow","precip","Travel","Heavy snow possible",h,"Consider delaying travel.");
    if(/heavy rain|heavy showers/i.test(text))
      add(87,"rain","precip","Rain","Heavy rain possible",h,"Avoid flooded roads.");
    if(h.thund&&(/severe|strong thunderstorms/i.test(text)||pop>=60&&!/slight chance/i.test(text)))
      add(95,"storm","precip","Lightning","Thunderstorms possible",h,"Move indoors if you hear thunder.");
  });
  if(peak>=45) add(82,"wind","wind","Wind","Gusts to "+Math.round(peak)+" mph",windy,"Secure loose outdoor items.");
  return Object.values(events);
}

/* Even a trace chance can name a precipitation type in the NWS text. */
function possiblePrecip(hours){
  var rain=false, snow=false, ice=false;
  // Prefer the more substantial chances when present. If all are slight,
  // use the named weather instead of declaring the whole period dry.
  var substantial=hours.some(function(h){return h.pop>=20;});
  hours.forEach(function(h){
    if(substantial&&h.pop!=null&&h.pop<20) return;
    var text=h.condition||"", icy=/freezing (rain|drizzle)|sleet|ice pellets|wintry|ice storm/i.test(text);
    var snowy=/snow|flurr|blizzard/i.test(text)||h.wint&&!icy&&!/freezing/i.test(text);
    if(icy) ice=true;
    if(snowy) snow=true;
    if(/rain|drizzle/i.test(text.replace(/freezing (rain|drizzle)/ig,""))||/shower/i.test(text)&&!snowy&&!icy) rain=true;
  });
  return ice?"Wintry mix":snow?(rain?"Rain or snow":"Snow"):"Rain";
}

function bottomLineHourlyCandidates(H,opts){
  opts=opts||{};
  var now=opts.now||new Date(), i, candidates=[];
  H=(H||[]).map(function(h){ return briefingHour(h,now,opts.obs); });
  var n=H.length;
  // Keep the overlapping hour for rain coverage. Temperature and dawn timing use a
  // shorter look-back so an hour that's nearly over can't become a forecast milestone.
  var timingCutoff=now-30*60000;
  var timed=H.filter(function(h){ return h.d>=timingCutoff; });
  var currentHour=H[0]&&H[0].d<=now&&H[0].end>now?H[0]:null;
  var nowT=opts.obs?opts.obs.t:(currentHour&&currentHour.t);
  var timedExtremes=opts.obs&&currentHour&&timed[0]!==currentHour?[currentHour].concat(timed):timed;
  var gaps=!!(n&&H[0].d>now)||H.some(function(h,j){return j>0&&h.d-H[j-1].d!==3600000;});
  var notable={notable:true};
  var comfortOK=opts.allowComfort!==false&&!(opts.aqi>100);
  function push(pri,ico,topic,label,headline,detail,action,tone,context,extra){
    candidates.push(bottomCandidate(pri,ico,topic,label,headline,detail,action,tone,context,extra));
  }
  function when(d){ return whenWord(d,now); }
  function near(d){ return d<=now?"now":"near "+when(d); }

  // Rain/storm window. One wet block owns its weather type; a later storm cannot relabel it.
  var wet0=-1, wetEnd=-1, hasThunder=false, hasWintry=false, maxPop=0, popMissing=gaps, popKnown=false;
  for(i=0;i<n;i++){
    if(H[i].pop==null) popMissing=true;
    else popKnown=true;
    if(H[i].pop>maxPop) maxPop=H[i].pop;
    if(wet0<0&&H[i].pop>=40) wet0=i;
    if(wet0>=0&&wetEnd<0&&i>wet0&&H[i].pop!=null&&H[i].pop<30) wetEnd=i;
  }
  for(i=(wet0<0?n:wet0);i<(wetEnd>wet0?wetEnd:n);i++){
    if(H[i].pop>=30&&H[i].thund) hasThunder=true;
    if(H[i].pop>=30&&H[i].wint) hasWintry=true;
  }
  if(n){
    // NWS wording: 30-50% is a chance, 60-70% is likely. Hourly values fall between, so round.
    var wetPeak=0, likelyThunder=false;
    for(i=(wet0<0?n:wet0);i<(wetEnd>wet0?wetEnd:n);i++){
      wetPeak=Math.max(wetPeak,H[i].pop||0);
      if(H[i].thund&&thunderLikely(H[i])) likelyThunder=true;
    }
    if(wet0<0){
      var through=when(H[n-1].end||new Date(+H[n-1].d+3600000));
      var kind=possiblePrecip(H), onlyRain=kind==="Rain", kindIcon=onlyRain?"rain":"snow";
      var kindLabel=onlyRain||kind==="Snow"?kind:"Precipitation", chanceOf=onlyRain?"rain":"precipitation";
      if(popMissing) push(40,kindIcon,"precip",kindLabel,(onlyRain?"Rain":"Precipitation")+" chance incomplete",
        popKnown?"Some hours have no "+chanceOf+"-chance data; known peak chance "+maxPop+"%.":"No hourly "+chanceOf+" chances were reported.",
        "Check the updated forecast before weather-sensitive plans.","neutral");
      else if(maxPop>=20||H.some(plainWeather)) push(40,kindIcon,"precip",kindLabel,kind+" possible",
        "Peak chance "+maxPop+"% through "+through+".","","neutral");
      else push(40,"sun","precip","Rain","Dry today",
        "Chance under "+(maxPop<10?10:20)+"% through "+through+".","","neutral");
    }else{
      var span=(wetEnd>wet0)
        ?(wet0===0&&H[wet0].d<=now?"now":"~"+when(H[wet0].d))+"–"+when(H[wetEnd].d)
        :(wet0===0&&H[wet0].d<=now?"now":"from ~"+when(H[wet0].d));
      /* "Another round" promises the same weather as the first. A round that opens as thunder or
         wintry weather gets its own row from the laterSeen loop below. Plain rain after a storm
         or snow round has no row of its own, so it is named here. */
      var wet2=-1, rainLater=-1, opened=null;
      if(wetEnd>0) for(i=wetEnd;i<n&&wet2<0;i++){
        if(H[i].pop!=null&&H[i].pop<30){ opened=null; continue; }
        if(!opened) opened={thund:false,wint:false,judged:false};
        opened.thund=opened.thund||!!H[i].thund; opened.wint=opened.wint||!!H[i].wint;
        if(opened.judged||!(H[i].pop>=40)) continue;
        opened.judged=true;
        if(opened.thund===hasThunder&&opened.wint===hasWintry) wet2=i;
        else if(rainLater<0&&!opened.thund&&!opened.wint) rainLater=i;
      }
      var more=wet2>0?" · another round ~"+when(H[wet2].d):"";
      if(rainLater>0) more+=" · rain ~"+when(H[rainLater].d);
      if(popMissing) more+=" · some "+(hasWintry?"precipitation":"rain")+" chances unavailable";
      if(hasThunder&&hasWintry) push(96,"storm","precip","Storm & travel weather",
        "Thunderstorms with wintry precipitation",span+more,
        "Be ready to move inside and watch for slick roads.","danger",false,
        {supportRank:0,alertFamilies:["convective","winter"]});
      else if(hasThunder) push(95,"storm","precip","Storm timing",likelyThunder?"Thunderstorms likely":"Chance of thunderstorms",span+more,
        "Keep outdoor plans flexible and be ready to move inside.","danger",false,{supportRank:0});
      else if(hasWintry) push(93,"snow","precip","Travel weather","Snow or wintry mix",span+more,
        "Allow extra travel time and watch for slick roads.","danger",false,{supportRank:0});
      else push(60,"rain","precip","Rain timing",wetPeak>=55?"Rain likely":"Chance of rain",span+more,
        "Plan around the wet window.","warning",false,{supportRank:0,notable:false});
    }
  }

  // Later hazardous rounds keep their own timing instead of inheriting the first rain block.
  var laterSeen={};
  for(i=wetEnd>wet0?wetEnd:n;i<n;i++){
    if(H[i].pop==null||H[i].pop<30||!H[i].thund&&!H[i].wint) continue;
    var laterStorm=H[i].thund, laterTopic=laterStorm?"storm":"winter";
    if(laterSeen[laterTopic]) continue;
    laterSeen[laterTopic]=true;
    push(laterStorm?95:93,laterStorm?"storm":"snow",laterStorm?"storm":"winter",
      laterStorm?"Later storm timing":"Later travel weather",
      laterStorm?"Thunderstorms later":"Wintry precipitation later","From ~"+when(H[i].d)+".",
      laterStorm?"Be ready to move indoors before storms arrive.":"Watch for slick roads and allow extra travel time.","danger",false,{supportRank:0});
  }

  /* Wet surfaces that freeze. A dry freeze is routine in a St. Louis winter, so freezeIsNews
     screens it by season; a freeze that follows rain is not routine in any month. Liquid
     precipitation at 40%+ above freezing, then a forecast hour at or below 32° within 12 hours.
     Frozen precipitation in any round, first or later, already carries its own slick-roads action. */
  if(!H.some(function(h){ return h.pop>=30&&h.wint; })){
    var wetHour=null, refreeze=null;
    for(i=0;i<n&&!refreeze;i++){
      var wh=H[i];
      if(wh.t==null) continue;
      if(wh.pop>=40&&!wh.wint&&wh.t>32&&/rain|drizzle|shower/i.test(wh.condition||"")) wetHour=wh;
      else if(wetHour&&wh.t<=32&&wh.d>=timingCutoff&&wh.d-wetHour.d<=12*3600000) refreeze=wh;
    }
    if(refreeze) push(87,"cold","ice","Icy spots","Wet roads may freeze "+(refreeze.d<=now?"now":"by "+when(refreeze.d)),
      "Rain, then "+refreeze.t+"°.","Watch for slick bridges, ramps and sidewalks.","warning",false,
      {notable:true,alertFamilies:["winter"]});
  }

  var hottest=null,coldest=null,windiest=null;
  timedExtremes.forEach(function(h){
    if(h.fl!=null&&(!hottest||h.fl>hottest.fl)) hottest=h;
    if(h.fl!=null&&(!coldest||h.fl<coldest.fl)) coldest=h;
    if(h.mph!=null&&(!windiest||h.mph>windiest.mph)) windiest=h;
  });
  var maxFl=hottest?hottest.fl:null, wMax=windiest?windiest.mph:null;
  if(maxFl>=105) push(100,"heat","heat","Heat","Dangerous heat "+near(hottest.d),
    "Heat index around "+maxFl+"°.","Limit outdoor exertion near peak heat.","danger",false,notable);
  else if(maxFl>=99) push(72,"heat","heat","Heat","High heat "+near(hottest.d),
    "Feels like "+maxFl+"°.","Take frequent breaks during outdoor work.","warning");

  if(coldest&&coldest.fl<=-20) push(102,"cold","cold","Cold","Dangerous cold "+near(coldest.d),
    "Feels like "+coldest.fl+"°.","Limit time outside and cover exposed skin.","danger",false,notable);

  var localNow=weatherParts(now), today=localNow.key;
  var morning=null,trough=null,firstFreeze=null,coldestFreeze=null,frost=null,high=null;
  timed.forEach(function(h){
    if(h.t==null) return;
    if(h.hr>=6&&h.hr<=9&&(!morning||h.t<morning.t)) morning=h;
    if(H[3]&&h.d>=H[3].d&&(!trough||h.t<trough.t)) trough=h;
    if(h.t<=32){
      if(!firstFreeze) firstFreeze=h;
      if(!coldestFreeze||h.t<coldestFreeze.t) coldestFreeze=h;
    }
    if(!frost&&h.hr>=3&&h.hr<=9&&h.clear&&h.mph!=null&&h.mph<=5&&h.dew!=null&&h.dew<=32&&h.t<=36) frost=h;
    if(h.d>now&&h.day&&weatherParts(h.d).key===today&&(!high||h.t>high.t)) high=h;
  });
  var mMin=morning?morning.t:null, cMin=trough?trough.t:null;
  var morningDate=morning&&weatherParts(morning.d).key;
  var climate=morning&&opts.climateFor?opts.climateFor(morningDate):null;
  var belowNormal=climate&&climate.lo!=null?climate.lo-mMin:null;
  var unusual=null, coldDetail="";
  if(belowNormal!=null||(climate&&climate.lows&&climate.lows.length)){
    // Require the low to beat the cutoff so a pile of ties never looks unusually cold.
    var lows=climate.lows||[];
    unusual=belowNormal>=8||(lows.length>0&&mMin<lows[Math.floor(lows.length*0.15)]);
    if(unusual) coldDetail=belowNormal>=8?" · "+Math.round(belowNormal)+"° colder than normal":" · Among the coldest 15% for the date";
  }
  function news(h){ return h&&freezeIsNews(h.t,opts.freezeSeason,h.d); }
  var morningCue=news(morning)?mMin:null;
  var cold=coldVerdict(nowT,morningCue,cMin,null,unusual);
  // A routine 30° hour must not hide a newsworthy 22° one later in the same window.
  var firstNews=null;
  timed.forEach(function(h){ if(!firstNews&&h.t!=null&&h.t<=32&&news(h)) firstNews=h; });
  /* A 31° November morning is routine here; red is kept for a hard freeze (24° or colder) so
     the colour still means something on the night it matters. */
  function freezeTone(t){ return t!=null&&t<=24?"danger":"warning"; }
  function freezeHeadline(h){
    var level=h.t<=24?"Hard freeze":h.t<32?"Below freezing":"At freezing";
    return level+(h.d<=now?" now":" by "+when(h.d));
  }
  var observedFreeze=opts.obs&&opts.obs.t<=32&&currentHour;
  var hardFreezeAction="Protect plants, pipes and pets; cover exposed skin.";
  var freezeAction="Protect sensitive plants.";
  // The observed freeze describes now. Keep the colder forecast and its precautions if
  // temperatures are still falling, and carry the observed reading in that same cue.
  var upcoming=!!(observedFreeze&&coldestFreeze&&coldestFreeze.t<currentHour.t);
  var freeze=observedFreeze?(upcoming?coldestFreeze:currentHour):null;
  // Use the coldest reading, even when the first freezing hour is routine or the
  // lowest temperature falls outside the morning window.
  var lowest=freeze||coldestFreeze;
  if(lowest&&lowest.t<=15){
    push(86,"cold","cold","Hard freeze",lowest.t+"° "+near(lowest.d),
      "","Protect exposed pipes and bring pets inside.","danger",false,notable);
  }else if(freeze&&news(freeze)){
    push(upcoming&&freeze===morning?85:86,"cold","cold","Cold",
      freezeHeadline(freeze),
      upcoming?currentHour.t+"° now · low "+freeze.t+"°.":currentHour.t+"°.",
      freeze.t<=24?hardFreezeAction:freezeAction,freezeTone(freeze.t),false,notable);
  }else if(firstNews&&(!morning||mMin>32||!news(morning))) push(86,"cold","cold","Cold",
    freezeHeadline(firstNews),
    firstNews.t+"°.",firstNews.t<=24?hardFreezeAction:freezeAction,freezeTone(firstNews.t),false,notable);
  else if(cold==="freezing") push(85,"cold","cold","Cold",
    freezeHeadline(morning),
    "Low "+mMin+"°.",mMin<=24?hardFreezeAction:freezeAction,freezeTone(mMin),false,notable);
  else if(cold==="falling"){
    // A daytime high compared with tomorrow's low is not itself a rapid drop.
    // Look for a fall of 18°F within four hours of consecutive forecast readings.
    var falling=timedExtremes.filter(function(h){return h.d<=trough.d;}), rapid=null;
    for(var j=1;j<falling.length&&!rapid;j++){
      for(var k=j-1;k>=0&&falling[j].d-falling[k].d<=4*3600000;k--){
        if(falling[k+1].d-falling[k].d!==3600000) break;
        if(falling[k].t!=null&&falling[j].t!=null&&falling[k].t-falling[j].t>=18){
          rapid={from:falling[k],to:falling[j]}; break;
        }
      }
    }
    push(66,"trend-down","cold","Temperature trend",rapid?"Sharp temperature drop":"Temperatures falling",
      rapid?"From "+rapid.from.t+"° "+near(rapid.from.d)+" to "+rapid.to.t+"° by "+when(rapid.to.d)+"."
           :"Falling "+(nowT-cMin)+"° to "+cMin+"° by "+when(trough.d)+".",
      "","warning",false,{notable:!!rapid});
  }
  else if(cold==="cold"&&!frost&&!firstFreeze) push(unusual?56:48,"cold","cold","Temperature","Cold morning",
    mMin+"° "+near(morning.d)+coldDetail+".","","neutral");
  if(frost&&!firstFreeze&&!observedFreeze&&freezeIsNews(32,opts.freezeSeason,frost.d)) push(80,"cold","frost","Frost","Frost possible",
    "On windshields and roofs "+near(frost.d)+".","Cover sensitive plants.","warning",false,notable);

  for(i=0;i<timed.length;i++){ if(timed[i].fog){
    var fogHour=timed[i], morningFog=fogHour.hr>=4&&fogHour.hr<=9;
    push(68,"fog","fog","Visibility",morningFog?"Fog early":"Fog "+near(fogHour.d),
      morningFog?"Reduced visibility during the morning drive.":"Reduced visibility is possible.",
      "Slow down and leave extra following distance.","warning"); break;
  } }

  if(wMax>=35) push(78,"wind","wind","Wind","Very windy "+near(windiest.d),
    "Sustained wind around "+wMax+" mph.","Secure loose outdoor objects.","danger",false,notable);
  else if(wMax>=25) push(65,"wind","wind","Wind","Windy "+near(windiest.d),
    "Sustained wind around "+wMax+" mph.","Use extra care with outdoor plans.","warning");

  var peak=opts.uvPeak;
  if(peak&&peak.t>now.getTime()){
    var uvR=Math.round(peak.v),uvAt=when(new Date(peak.t));
    if(uvR>=11) push(76,"uv","uv","Sun exposure","Extreme UV near "+uvAt,
      "UV index "+uvR+".",
      "Use shade, protective clothing, and sunscreen.","danger",false,notable);
    else if(uvR>=8) push(62,"uv","uv","Sun exposure","Very high UV near "+uvAt,
      "UV index around "+uvR+".","Use sun protection for outdoor plans.","warning",false,{notable:false});
  }
  if(opts.aqi!=null&&opts.aqi>100){
    var air=aqiInfo(opts.aqi);
    push(opts.aqi>300?110:opts.aqi>200?101:opts.aqi>150?90:75,"air","air","Air quality",
      air.t+" air quality","Modeled AQI "+opts.aqi+".",air.s,opts.aqi>150?"danger":"warning",false,{notable:opts.aqi>150});
  }

  var n0=-1;
  for(i=0;i<n;i++){ if(H[i].hr>=21||H[i].hr<=6){ n0=i; break; } }
  var night=[];
  for(i=n0;i>=0&&i<n&&(H[i].hr>=21||H[i].hr<=6);i++){
    if(night.length&&H[i].d.getTime()-night[night.length-1].d.getTime()!==3600000) break;
    night.push(H[i]);
  }
  if(night.length>=4){
    var ok=true,muggy=false,lo=999;
    night.forEach(function(h){
      if(h.t<lo) lo=h.t;
      if(h.t<50||h.t>72||h.pop==null||h.pop>=25||(h.mph==null||h.mph>14)||h.dew==null||h.dew>64||h.thund||h.wint||h.fog) ok=false;
      if(h.dew!=null&&h.dew>=67&&h.t>=70) muggy=true;
    });
    if(ok&&!muggy&&comfortOK&&!gaps) push(50,"moon","overnight","Tonight","Comfortable overnight",
      "Low near "+lo+"° with dry air.","Good window-opening weather.","good");
    else if(muggy) push(30,"moon","overnight","Tonight","Warm and humid overnight",
      "Low near "+lo+"°.","Open windows may offer little relief.","neutral");
  }

  if(high&&(opts.obs||currentHour&&currentHour.d>=timingCutoff)&&!opts.hasHazard&&!candidates.some(function(c){ return c.priority>=60; })
     &&coldVerdict(nowT,morningCue,cMin,high.t,unusual)==="warming"){
    var highClimate=opts.climateFor?opts.climateFor(today):null;
    var departure=highClimate&&highClimate.hi!=null?Math.round(high.t-highClimate.hi):null;
    var normalText=departure?" · "+Math.abs(departure)+"° "+(departure>0?"warmer":"colder")+" than normal":
      departure===0?" · near normal":"";
    push(58,"stats","warming","Temperature trend",
      localNow.hour<12&&nowT<50&&high.t>=58&&high.t<=80&&high.hr>=12?"Chilly start, mild afternoon":"Warming up today",
      nowT+"° now → "+high.t+"° by "+when(high.d)+normalText+".","","neutral");
  }

  // A chilly morning needn't rule out a good day outdoors. Judge the core daylight hours.
  var dayH=timed.filter(function(h){ return h.day&&h.hr>=11&&h.hr<18&&weatherParts(h.d).key===today; });
  if(comfortOK&&!gaps&&dayH.length>=4&&localNow.hour<17){
    var dhi=-999,nice=true;
    dayH.forEach(function(h){
      if(h.t!=null&&h.t>dhi) dhi=h.t;
      if(h.t==null||h.pop==null||h.pop>=20||h.t<58||h.t>88||(h.fl!=null&&h.fl>=95)||(h.mph==null||h.mph>15)||(h.dew==null||h.dew>66)||h.thund||h.wint||h.fog) nice=false;
    });
    if(nice) push(55,"check","outdoors","Outdoor plans","Excellent outdoor conditions",
      dhi+"° and dry through "+when(dayH[dayH.length-1].end||new Date(+dayH[dayH.length-1].d+3600000))+".",
      "","good");
  }

  if(comfortOK&&(maxFl>=99||wet0>=0||wMax>=25)){
    var windowHours=[];
    for(i=0;i<n;i++){
      var hb=H[i];
      if(!hb.day||hb.hr<7||hb.hr>20||hb.pop==null||hb.pop>=40||hb.thund||hb.wint||hb.fog||hb.mph==null||hb.mph>=25) continue;
      var fl2=(hb.fl!=null)?hb.fl:hb.t;
      if(fl2==null) continue;
      var sc=Math.abs(fl2-70)*1.3;
      sc+=hb.pop>=50?60:(hb.pop>=30?30:(hb.pop>=20?12:0));
      if(hb.thund&&hb.pop>=30) sc+=70;
      if(hb.mph!=null) sc+=hb.mph>=20?14:(hb.mph>=15?6:0);
      windowHours.push({idx:i,h:hb,sc:sc});
    }
    var bw=null;
    for(i=0;i+1<windowHours.length;i++){
      if(windowHours[i+1].idx!==windowHours[i].idx+1) continue;
      if(windowHours[i+1].h.d.getTime()-windowHours[i].h.d.getTime()!==3600000) continue;
      var s2=(windowHours[i].sc+windowHours[i+1].sc)/2;
      if(!bw||s2<bw.sc) bw={sc:s2,a:windowHours[i].h,b:windowHours[i+1].h};
    }
    if(bw&&bw.sc<=30){
      var bFl=Math.round(((bw.a.fl!=null?bw.a.fl:bw.a.t)+(bw.b.fl!=null?bw.b.fl:bw.b.t))/2);
      var bWet=Math.max(bw.a.pop,bw.b.pop)>=20?"":", dry";
      var end=new Date(bw.b.d.getTime()+3600000),bSpan=windowSpan(bw.a.d,end,now);
      push(58,"walk","outdoors","Outdoor window","Best window: "+bSpan,
        "Feels like "+bFl+"°"+bWet+".","Use this window for strenuous or weather-sensitive plans.","good",false,
        {mergeAction:"Use "+bSpan+" for strenuous or weather-sensitive plans.",
         windowLabel:bSpan,windowEnd:when(end)});
    }
  }
  return candidates;
}

/* The NWS seven-day day/night periods extend the briefing beyond the hourly edge. When one spans
   that edge, only its uncovered tail is evaluated, using the additional hourly records already
   supplied by NWS. A gap in those records leaves the crossing period out: whole-period daily
   values cannot honestly be attributed to its tail. Later periods keep day-level wording.
   From evening on, the last period falls on today's weekday a week out: `now` makes that "next Sunday". */
function bottomLineWeekCandidates(days,cutoff,hourly,season,now){
  var cut=cutoff instanceof Date?cutoff.getTime():Number(cutoff);
  if(!isFinite(cut)) cut=Date.now();
  var today=now==null?"":weatherTime(now,{weekday:"long"}), todayKey=now==null?"":weatherParts(now).key;
  var P=[];
  (days||[]).forEach(function(d){
    [d&&d.day,d&&d.night].forEach(function(p){
      if(!p) return;
      var start=new Date(p.startTime).getTime(), end=new Date(p.endTime).getTime();
      if(!isFinite(start)||!isFinite(end)||end<=start||end<=cut) return;
      var partial=start<cut, tail=[];
      if(partial){
        tail=bottomLineHours((hourly||[]).filter(function(h){
          var t=new Date(h&&h.startTime).getTime();
          return isFinite(t)&&t>=cut&&t<end;
        }));
        var needed=Math.ceil((end-cut)/3600000);
        if(!needed||needed>24||tail.length!==needed||tail[0].d.getTime()!==cut||
           tail[tail.length-1].end.getTime()<end) return;
        for(var k=1;k<tail.length;k++){
          if(tail[k].d.getTime()!==tail[k-1].end.getTime()) return;
        }
      }
      var pop=partial?(tail.every(function(h){return h.pop!=null;})?
        Math.max.apply(null,tail.map(function(h){return h.pop;})):null):
        precipChance(p.probabilityOfPrecipitation);
      var temp=partial?(tail.every(function(h){return h.t!=null&&isFinite(h.t);})?
        Math[!!p.isDaytime?"max":"min"].apply(null,tail.map(function(h){return h.t;})):null):
        (p.temperature==null?null:Number(p.temperature));
      if(temp!=null&&!isFinite(temp)) temp=null;
      var name=String(p.name||d.name||"later this week").replace(/ Night$/, " night");
      // Only a plain day name: "New Year's Day" and "Tonight" already say which day they mean.
      if(today&&name.replace(/ night$/,"")===today&&weatherParts(start).key>todayKey) name="next "+name;
      P.push({start:start,name:name,day:!!p.isDaytime,pop:pop,temp:temp,
              mph:partial?(tail.every(function(h){return h.mph!=null;})?
                Math.max.apply(null,tail.map(function(h){return h.mph;})):null):parseMph(p.windSpeed),
              forecast:partial?tail.map(function(h){return (h.thund?" thunderstorms":"")+
                (h.wint?" snow":"")+(h.fog?" fog":"");}).join(" "):String(p.shortForecast||""),partial:partial});
    });
  });
  if(!P.length) return [];
  function strongest(list,value){
    return list.sort(function(a,b){ return value(b)-value(a)||a.start-b.start; })[0]||null;
  }
  var out=[], opts={horizon:"week"};
  var wet=P.filter(function(p){return p.pop>=40;});
  var wintry=strongest(wet.filter(function(p){return /freezing|sleet|ice|wintry|snow|flurr|blizzard/i.test(p.forecast);}),
    function(p){return p.pop;});
  var stormy=strongest(wet.filter(function(p){return /thunder|storm|tornado/i.test(p.forecast)&&
    !/freezing|sleet|ice|wintry|snow|flurr|blizzard/i.test(p.forecast);}),
    function(p){return p.pop;});
  var rainy=!wintry&&!stormy?strongest(wet,function(p){return p.pop;}):null;
  if(wintry) out.push(bottomCandidate(58,"snow","winter","Later",
    "Wintry weather possible "+wintry.name,
    (wintry.partial?"Peak remaining hourly chance ":"NWS precipitation chance ")+wintry.pop+"%.",
    "Allow flexibility for travel and check updates closer to the day.","warning",false,opts));
  if(stormy) out.push(bottomCandidate(57,"storm","storm","Later",
    "Storms possible "+stormy.name,
    (stormy.partial?"Peak remaining hourly chance ":"NWS precipitation chance ")+stormy.pop+"%.",
    "Keep plans flexible and check updates closer to the day.","warning",false,opts));
  if(rainy) out.push(bottomCandidate(51,"rain","precip","Later",
    "Rain possible "+rainy.name,
    (rainy.partial?"Peak remaining hourly chance ":"NWS precipitation chance ")+rainy.pop+"%.",
    "Keep plans flexible and check updates closer to the day.","warning",false,opts));
  var hot=strongest(P.filter(function(p){return p.day&&p.temp!=null&&p.temp>=95;}),function(p){return p.temp;});
  if(hot) out.push(bottomCandidate(hot.temp>=100?57:53,"heat","heat","Later",
    "Hot weather "+hot.name,"Forecast high near "+Math.round(hot.temp)+"°.",
    "Plan strenuous outdoor work for cooler hours.","warning",false,opts));
  var cold=strongest(P.filter(function(p){return !p.day&&p.temp!=null&&p.temp<=32&&freezeIsNews(p.temp,season,p.start);}),function(p){return -p.temp;});
  if(cold) out.push(bottomCandidate(55,"cold","cold","Later",
    "Freezing "+cold.name,"Forecast low near "+Math.round(cold.temp)+"°.",
    "Plan for freezing temperatures.","warning",false,opts));
  var wind=strongest(P.filter(function(p){return p.mph!=null&&p.mph>=25;}),function(p){return p.mph;});
  if(wind) out.push(bottomCandidate(49,"wind","wind","Later",
    "Windy "+wind.name,"Forecast sustained wind around "+wind.mph+" mph.",
    "Secure loose outdoor objects before it arrives.","warning",false,opts));
  var highs=P.filter(function(p){return p.day&&p.temp!=null;}).sort(function(a,b){return a.start-b.start;});
  var change=null;
  for(var i=1;i<highs.length;i++){
    var delta=Math.round(highs[i].temp-highs[i-1].temp);
    if(Math.abs(delta)>=15&&(!change||Math.abs(delta)>Math.abs(change.delta)))
      change={from:highs[i-1],to:highs[i],delta:delta};
  }
  if(change&&!hot&&!cold) out.push(bottomCandidate(46,"stats","trend","Later",
    (change.delta<0?"Cooler":"Warmer")+" by "+change.to.name,
    "Forecast high "+Math.round(change.from.temp)+"° to "+Math.round(change.to.temp)+"°.",
    "Plan for the temperature change.","neutral",false,opts));
  if(!out.length){
    var known=P.filter(function(p){return p.pop!=null;});
    var peak=strongest(known,function(p){return p.pop;});
    // A second dry answer adds little to a card that already gives today's rain chance.
    if(known.length===P.length&&peak.pop>=20) out.push(bottomCandidate(38,"rain","week","Later",
      "Some rain possible later this week","Highest NWS rain chance "+peak.pop+"% "+peak.name+".","","neutral",false,opts));
  }
  return out;
}

function bottomLineLocalAlert(groups,nowMs){
  if(nowMs==null) nowMs=Date.now();
  var local=null,bestKey=null,ranks={emergency:0,warning:1,watch:2,advisory:3,statement:4};
  (groups||[]).forEach(function(g){
    if(!g||g.scope==="away") return;
    // A folded card's union end must not keep its expired higher tier active.
    var phases=g.phases&&g.phases.length?g.phases:[g];
    phases.forEach(function(p){
      if(p.latest>0&&p.latest<=nowMs) return;
      var level=p.lv&&p.lv.k||"statement",rank=ranks[level]==null?5:ranks[level];
      var severity=p.best&&p.best.properties?p.best.properties.severity:p.sev||g.sev;
      var sev=ALERT_SEV_RANK[severity],key=[rank,sev==null?5:sev,String(p.ev||"Alert")].join("|");
      if(bestKey!=null&&key>=bestKey) return;
      bestKey=key;
      local={event:p.ev||"Alert",family:eventFamily(p.ev),level:level,ends:p.latest||0};
    });
  });
  return local;
}

/* The Bottom Line is selected independently of the DOM so its hierarchy can be tested. Candidate
   order is deliberately irrelevant: feeds resolve in a different order on every load, and a
   slower climate or outlook response must not reshuffle equal-priority facts arbitrarily. */
function bottomLineCmp(a,b){
  if(a.priority!==b.priority) return b.priority-a.priority;
  var at=a.topic||"", bt=b.topic||"";
  if(at!==bt) return at<bt?-1:1;
  var ah=a.headline||"", bh=b.headline||"";
  return ah<bh?-1:(ah>bh?1:0);
}

function bottomLineAlertMatch(alert,candidate){
  if(!alert||!candidate) return false;
  if(candidate.horizon==="week") return false;
  var ev=(alert.event||"").toLowerCase();
  // The alert banner owns official cold products and their effective times. A broad
  // winter family match cannot establish that a forecast low overlaps an advisory.
  if(candidate.topic==="cold"||candidate.topic==="frost"||/freeze|frost|wind chill|cold/.test(ev)) return false;
  /* These products fall into a presentation family by default, but semantically they are
     exclusive: a Dense Smoke Advisory must not rewrite a fire-weather outlook, and a Dense Fog
     Advisory must not rewrite a severe-storm candidate merely because both use fallback chrome. */
  if(/air quality|smoke/.test(ev)) return candidate.topic==="air";
  if(/fog/.test(ev)) return candidate.topic==="fog";
  var fam=alert.family;
  if(candidate.alertFamilies&&candidate.alertFamilies.indexOf(fam)>=0) return true;
  if(fam==="convective") return candidate.topic==="storm"||(candidate.topic==="precip"&&candidate.icon==="storm");
  if(fam==="winter") return candidate.topic==="winter"||(candidate.topic==="precip"&&candidate.icon==="snow");
  return fam===candidate.topic;
}

/* Short-fuse convective warnings need an action for NOW. A forecast's best later outdoor window
   cannot qualify that action: in the failure that prompted this guard, a Severe Thunderstorm
   Warning over the selected location was rewritten as "finish outdoor tasks by 9am tomorrow"
   merely because 7–9am was the coolest dry pair of hours after the overnight storms. */
function bottomLineUrgentStormAlert(alert,candidate){
  if(!alert||!candidate||alert.family!=="convective"||
     (alert.level!=="warning"&&alert.level!=="emergency")) return false;
  return candidate.topic==="storm"||(candidate.topic==="precip"&&candidate.icon==="storm");
}

function bottomLineAlertHeadline(candidate,outdoor,alert){
  if(bottomLineUrgentStormAlert(alert,candidate))
    return /tornado/i.test(alert.event||"")?"Take tornado shelter now":"Take shelter indoors now";
  if(outdoor&&outdoor.windowEnd){
    if(candidate.topic==="heat") return "Finish strenuous outdoor work by "+outdoor.windowEnd;
    if(candidate.topic==="wind") return "Handle outdoor setup by "+outdoor.windowEnd;
  }
  if(candidate.topic==="precip"&&candidate.alertFamilies&&
     candidate.alertFamilies.indexOf("convective")>=0&&candidate.alertFamilies.indexOf("winter")>=0)
    return "Prepare for storms and slick travel";
  if(candidate.topic==="precip"&&candidate.icon==="snow") return "Allow extra time for winter travel";
  var plans={heat:"Avoid strenuous outdoor work near peak heat",
             storm:"Be ready to move plans indoors",
             precip:"Be ready to move plans indoors",
             flood:"Avoid flood-prone travel during heavy rain",
             winter:"Allow extra time for winter travel",
             wind:"Secure loose outdoor objects",
             fire:"Avoid outdoor burning",
             air:"Limit prolonged outdoor exertion",
             fog:"Slow down for reduced visibility"};
  return plans[candidate.topic]||candidate.headline;
}

function bottomLineWindowAction(candidate,outdoor){
  if(!outdoor) return "";
  if(outdoor.windowEnd){
    if(candidate.topic==="heat") return "If outdoor work is necessary, finish by "+outdoor.windowEnd+".";
    if(candidate.topic==="wind") return "Handle weather-sensitive outdoor tasks by "+outdoor.windowEnd+".";
  }
  return outdoor.mergeAction||"";
}

// This gate is for the Now slot, not the briefing's useful routine rows.
function bottomLineTakeawayEligible(candidate){
  return !!candidate&&candidate.horizon!=="week"&&!candidate.context
    &&candidate.notable===true;
}

function buildBottomLine(candidates,localAlert,preferTakeaway){
  var shelterWarning=localAlert&&(localAlert.level==="warning"||localAlert.level==="emergency")
    &&/tornado|thunderstorm|flash flood|winter|ice storm|blizzard|dust/i.test(localAlert.event||"");
  var exposureAlert=localAlert&&/smoke|fog|air quality|dust/i.test(localAlert.event||"");
  var unsupportedWindHeat=localAlert&&/wind|heat/i.test(localAlert.event||"")
    &&!(candidates||[]).some(function(c){return bottomLineAlertMatch(localAlert,c);});
  var sorted=(candidates||[]).filter(function(c){
    if(!c||(shelterWarning||exposureAlert||unsupportedWindHeat)&&c.tone==="good"&&(c.topic==="overnight"||c.topic==="outdoors")) return false;
    return typeof c.priority==="number"&&c.topic&&c.headline;
  }).slice().sort(function(a,b){
    // A routine earlier round must not hide a later impact of the same type.
    if(preferTakeaway&&bottomLineTakeawayEligible(a)!==bottomLineTakeawayEligible(b))
      return bottomLineTakeawayEligible(a)?-1:1;
    return bottomLineCmp(a,b);
  });
  var seen={}, unique=[];
  sorted.forEach(function(c){
    var key=(c.horizon||"hourly")+":"+c.topic;
    if(seen[key]) return;
    seen[key]=true; unique.push(c);
  });
  var later=unique.filter(function(c){ return c.horizon==="week"; })[0];
  var today=unique.filter(function(c){ return c.horizon!=="week"; });
  var actionable=today.filter(function(c){ return !c.context; });
  var sourceLead=actionable[0]||null;
  if(preferTakeaway&&localAlert&&localAlert.level==="emergency"&&
     !actionable.some(function(c){return c.urgent;})) return {lead:null,supports:[]};
  /* A local warning or emergency is more consequential than the generic priority table. When
     hourly/outlook evidence contains the same hazard, translate THAT candidate as the lead even
     if an unrelated condition has a numerically higher score. Watches and advisories stay in the
     normal ranking; the alert banner above already gives them authoritative placement. */
  if(!preferTakeaway&&localAlert&&(localAlert.level==="emergency"||localAlert.level==="warning")){
    var alertLead=actionable.filter(function(c){ return bottomLineAlertMatch(localAlert,c); })[0];
    if(alertLead) sourceLead=alertLead;
    else if(localAlert.level==="emergency") return {lead:null,supports:[]};
  }
  var lead=sourceLead?Object.assign({},sourceLead):null;
  if(!lead) return {lead:null,supports:later?[later]:[]};
  var outdoor=today.filter(function(c){ return c.topic==="outdoors"&&c.mergeAction; })[0]||null;
  /* A scored comfort window can be a useful cutoff for heat or wind. It is not storm timing:
     rain may already be in progress or may end hours before that window, so its endpoint must not
     become "finish by" guidance for a storm/rain lead. */
  var mergeOutdoor=!preferTakeaway&&!!(outdoor&&{heat:1,wind:1}[lead.topic]);
  var alertAware=!preferTakeaway&&bottomLineAlertMatch(localAlert,lead);
  var urgentStorm=bottomLineUrgentStormAlert(localAlert,lead);
  if(alertAware){
    lead.headline=bottomLineAlertHeadline(lead,mergeOutdoor?outdoor:null,localAlert);
    lead.detail="Alert active locally"+(lead.detail?" · "+lead.detail:"");
    lead.alertAware=true;
    if(urgentStorm){
      lead.action=/tornado/i.test(localAlert.event||"")
        ?"Go to a basement or small interior room away from windows."
        :"Stay indoors and away from windows until the warning passes.";
    }
  }else if(mergeOutdoor){
    lead.action=bottomLineWindowAction(lead,outdoor)+(lead.action?" "+lead.action:"");
  }
  /* During any matching storm alert, the alert and forecast timing own the scarce briefing slots.
     Do not reintroduce the unrelated comfort window as a supporting cue after declining to turn it
     into a deadline. Outside an alert it remains useful, explicitly labelled supporting evidence. */
  var suppressOutdoor=!!(outdoor&&alertAware&&(lead.topic==="storm"||lead.topic==="precip"));
  var rest=today.filter(function(c){
    return c.topic!==lead.topic&&!c.context&&((!mergeOutdoor&&!suppressOutdoor)||c.topic!=="outdoors");
  });
  rest.sort(function(a,b){
    var ar=typeof a.supportRank==="number"?a.supportRank:1;
    var br=typeof b.supportRank==="number"?b.supportRank:1;
    return ar!==br?ar-br:bottomLineCmp(a,b);
  });
  var supports=rest.slice(0,3);
  /* Context is garnish for a genuinely quiet briefing, never a fourth fact competing with a
     warning. A neutral dry lead or a good outdoor lead can use it; hazard leads cannot. */
  if(supports.length<3&&(lead.tone==="neutral"||lead.tone==="good")){
    today.filter(function(c){ return c.context; }).sort(bottomLineCmp).some(function(c){
      supports.push(c); return supports.length>=3;
    });
  }
  if(later) supports.push(later);
  return {lead:lead,supports:supports};
}

/* "Do I need a coat?" for the Your Day card. Reads only the normalized hourly records that
   bottomLineHours() produced, over the hours someone is plausibly outside (7am–10pm local) in
   the next 15. Feels-like is preferred over air temperature because that is what a person
   dresses for. Fails quiet (null) without at least three usable waking hours rather than
   guessing from one. Rain and winter cues come from the same NWS chances and wording the
   briefing uses, so the two never disagree about whether it is wet. */
function glanceWear(H,opts){
  opts=opts||{};
  var now=opts.now||new Date();
  var out=(H||[]).slice(0,15).map(function(h){
    return h&&briefingHour(h,now,opts.obs);
  }).filter(function(h){
    return h&&h.hr>=7&&h.hr<=22&&(h.fl!=null||h.t!=null)&&isFinite(h.fl!=null?h.fl:h.t);
  });
  if(out.length<3) return null;
  var fl=out.map(function(h){ return Math.round(h.fl!=null?h.fl:h.t); });
  var lo=Math.min.apply(null,fl), hi=Math.max.apply(null,fl), swing=hi-lo;
  var wet=out.some(function(h){ return h.pop!=null&&h.pop>=40&&!h.wint; });
  var wintry=out.some(function(h){ return h.pop!=null&&h.pop>=30&&h.wint; });
  function limits(h){
    var normal=opts.climateFor&&opts.climateFor(weatherParts(h.d).key);
    return [20,35,50,normal&&normal.hi!=null&&normal.hi<60?69:62,87];
  }
  var edges=out.map(limits);
  function tier(i){
    var next=0;
    while(next<edges[i].length&&fl[i]>edges[i][next]) next++;
    return next;
  }
  var clothes=["Heavy coat, hat and gloves","Winter coat","Warm jacket","Light jacket or sweater","Short sleeves","Light, breathable clothes"];
  var start=0, cutoff=+now+3600000;
  while(opts.now&&start+1<out.length&&out[start+1].d<=cutoff) start++;
  var first=tier(start), wear=clothes[first], change=null, sunset=opts.sunset;
  for(var i=start+1;i<out.length;i++){
    // Missing hours can't establish a crossing or show that a new tier will hold.
    if(out[i].d-out[i-1].d!==3600000) break;
    var next=tier(i), diff=Math.abs(next-first);
    if(!diff) continue;
    var holds=i+1<out.length&&out[i+1].d-out[i].d===3600000&&tier(i+1)===next;
    var clears=next>first?fl[i]-edges[i][next-1]>=2:edges[i][next]-fl[i]>=2;
    if((holds||clears)&&(!change||diff>change.diff||diff===change.diff&&next<change.tier))
      change={at:out[i].d,tier:next,diff:diff};
  }
  if(change){
    var label=clothes[change.tier].toLowerCase();
    // Only once sunset is still ahead: after dark, "after sunset" is noise and reads as a sunset time.
    if(change.tier<first&&sunset&&+now<+sunset&&change.at>=sunset&&weatherParts(change.at).key===weatherParts(sunset).key){
      var sunsetText=change.at-sunset<3600000?"after sunset ("+weatherTime(sunset,{hour:"numeric",minute:"2-digit"})+")":
        "around "+whenWord(change.at,now)+" after sunset";
      wear+=", then "+label+" "+sunsetText;
    }else wear+=" until ~"+whenWord(change.at,now)+", then "+label;
  }
  var extras=[];
  if(!change&&swing>=18&&lo<=62) extras.push("dress in layers");
  if(wintry) extras.push("waterproof boots");
  if(wet) extras.push("bring an umbrella");
  return {icon:"walk",topic:"wear",label:"Wear",headline:wear,
          detail:"Feels like "+(lo===hi?lo+"°":lo+"–"+hi+"°")+" while you're out"
            +(extras.length?" · "+extras.join(", "):"")+".",
          advice:wear+"." +
            (wintry?" Wear waterproof boots.":"")+(wet?" Bring an umbrella.":""),
          lo:lo,hi:hi,umbrella:wet,boots:wintry,layers:swing>=18&&lo<=62};
}

function extractAFD(text){
  var wants=[["KEY MESSAGES","Key Messages","key"],["SYNOPSIS","Synopsis","para"],["SHORT TERM","Short-Term Outlook","para"]];
  for(var i=0;i<wants.length;i++){
    var pat=wants[i][0].replace(" ","\\s+");
    // LSX commonly qualifies this heading as `.SHORT TERM /THROUGH THURSDAY/...`.
    if(wants[i][0]==="SHORT TERM") pat+="(?:\\s*\\/[^\\n]*\\/)?";
    var re=new RegExp("\\."+pat+"\\.\\.\\.([\\s\\S]*?)(?=\\n\\.[A-Z]|\\n&&|\\$\\$)","i");
    var m=text.match(re);
    if(m){
      var body=m[1];
      body=body.replace(/^\s*\([^)]*\)\s*/,"");          // drop "(Through Tonight)" style tag
      body=body.replace(/Issued at[^\n]*\d{4}\s*/i,"");   // drop "Issued at ... 2026" stamp
      body=body.trim();
      if(body.length>15) return {kind:wants[i][2], label:wants[i][1], text:body};
    }
  }
  return null;
}

/* AFD Key Messages are official text, never a synopsis or a generated substitute. Keep the
   product clock separate: aviation-only issuances often carry the same messages forward. */
var NWS_MESSAGES_MAX_AGE=WeatherContracts.policy.messagesAge;
function nwsTextTime(line){
  var m=/^(?:Issued at\s+)?(\d{1,4})\s+(AM|PM)\s+(CST|CDT|EST|EDT|MST|MDT|PST|PDT|AKST|AKDT|HST|UTC|GMT)\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})$/i.exec(line.trim());
  if(!m) return 0;
  var clock=+m[1], h=clock<13?clock:Math.floor(clock/100), min=clock<13?0:clock%100;
  var month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[4].toLowerCase());
  if(h<1||h>12||min>59||month<0) return 0;
  var day=+m[5], year=+m[6], date=new Date(Date.UTC(year,month,day));
  if(date.getUTCMonth()!==month||date.getUTCDate()!==day) return 0;
  var offset={CST:6,CDT:5,EST:5,EDT:4,MST:7,MDT:6,PST:8,PDT:7,AKST:9,AKDT:8,HST:10,UTC:0,GMT:0}[m[3].toUpperCase()];
  return Date.UTC(year,month,day,h%12+(m[2].toUpperCase()==='PM'?12:0)+offset,min);
}
function afdKeyMessages(prod,office,now){
  var bad=function(status){return {status:status,messages:[]};};
  if(!prod||typeof prod.productText!=='string'||prod.productText.length>150000||! /^[A-Z]{3}$/.test(office||'')) return bad('malformed');
  var text=prod.productText.replace(/\r/g,''), issued=Date.parse(prod.issuanceTime||'');
  var header=new RegExp('^AFD'+office+'[ \\t]*$','m');
  if(prod.productCode!=='AFD'||prod.issuingOffice!=='K'+office||!header.test(text)||!isFinite(issued)||issued<=0||issued>now+10*60000) return bad('malformed');
  var name=/^National Weather Service[ \t]+([^\n]+)$/im.exec(text);
  if(!name) return bad('malformed');
  if(now-issued>NWS_MESSAGES_MAX_AGE) return bad('stale');
  var headings=Array.from(text.matchAll(/^[ \t]*\.KEY[ \t]+MESSAGES(?:\.{3}|…)[ \t]*$/gim));
  if(!headings.length) return bad('missing');
  if(headings.length!==1) return bad('malformed');
  var rest=text.slice(headings[0].index+headings[0][0].length);
  var end=/^[ \t]*(?:&&|\$\$|\.[A-Z][^\n]*(?:\.{3}|…))[^\n]*$/m.exec(rest);
  if(!end) return bad('malformed'); // A truncated section must not silently lose a qualifier.
  var lines=rest.slice(0,end.index).trim().split('\n'), sectionIssued=0;
  if(/^(?:Issued at\b|\d.*\b(?:AM|PM)\b)/i.test(lines[0]||'')){
    sectionIssued=nwsTextTime(lines.shift());
    if(!sectionIssued||sectionIssued>issued+10*60000) return bad('malformed');
    if(now-sectionIssued>NWS_MESSAGES_MAX_AGE) return bad('stale');
  }
  var messages=[], item='';
  for(var i=0;i<lines.length;i++){
    var line=lines[i].trim(); if(!line) continue;
    if(/^(?:[-*•]|\d{1,2}[.)])\s*$/.test(line)) return bad('malformed');
    // A wrapped decimal or negative temperature is prose, not another bullet. NWS also uses
    // "-Dry" without a space, while numbered lists require a space after their marker.
    var bullet=/^(?:[-*•][ \t]+|[-*•](?=[A-Za-z"“(])|\d{1,2}[.)][ \t]+)(\S.*)$/.exec(line);
    if(bullet){if(item) messages.push(item);item=bullet[1];}
    else if(item) item+=' '+line;
    else return bad('malformed');
  }
  if(item) messages.push(item);
  messages=messages.map(function(s){return s.replace(/\s+/g,' ').trim();});
  if(!messages.length) return bad('missing');
  if(messages.length>10||messages.some(function(s){return s.length<8||s.length>2500||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s);})) return bad('malformed');
  return {status:'ready',messages:messages,issuedAt:issued,sectionIssuedAt:sectionIssued,office:office,officeName:name[1].trim()};
}
/* When a Key Message's own stated window is over. Forecasters carry bullets forward unchanged, so
   the bulletin's age cannot say this. Anything unclear returns null, which keeps the message on
   top: hiding a live hazard is worse than showing an old one. Every choice below that could go two
   ways takes the later end. */
function centralTime(year,month,day,minutes){
  // Wall-clock time to an instant. The repeated autumn hour uses its second pass, and a spring
  // time that does not exist moves an hour later.
  var wall=Date.UTC(year,month,day,0,minutes);
  function matches(t){var p=weatherParts(t);return Date.UTC(p.year,p.month,p.day,p.hour,new Date(t).getUTCMinutes())===wall;}
  var standard=wall+6*3600000, daylight=wall+5*3600000;
  return !matches(standard)&&matches(daylight)?daylight:standard;
}
var NWS_DAY=/\b(?:(today|tonight)|this (morning|afternoon|evening)|(tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?: (morning|afternoon|evening|night))?)\b/g;
var NWS_CLOCK='(noon|midnight|(\\d{1,2})(?::([0-5]\\d))?(?:\\s*([ap])\\.?m\\b\\.?)?)(?:\\s*c[sd]?t\\b)?';
var NWS_RANGE=new RegExp('(^|[^\\w.:/-])((?:between|from)\\s+)?'+NWS_CLOCK+'\\s*(-|\\bto\\b|\\buntil\\b|\\btill\\b|\\band\\b)\\s*'+NWS_CLOCK,'g');
// What is left once the ranges and clear day words are taken out. Any of these leaves the end open.
var NWS_OPEN=new RegExp('\\d\\s*[ap]\\.?m\\b|\\d{3,4}z\\b|\\b(?:[ekmp][sd]t|utc|gmt)\\b'
  +'|\\b(?:into|through|thru|throughout|beyond|until|till|after|afterwards?|thereafter|before|past|later|then|again|once|next|following|onwards?|ongoing|daily|each|every)\\b'
  +'|\\b(?:start|begin|began|onset|commenc|continu|linger|persist|refreez|subsequent|week|holiday|christmas|new year)\\w*'
  +'|\\b(?:mornings?|afternoons?|evenings?|nights?|overnight|days?|hours?|noon|midday|midnight|dawn|daybreak|dusk|sunrise|sunset|commutes?|rush)\\b'
  +'|\\b(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\\b|\\b\\d{1,2}\\/\\d{1,2}\\b'
  +'|\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.? \\d');
// "Snow develops between 6-9PM" says when a hazard starts, not when it ends.
var NWS_ONSET=/\b(?:develop|arriv|form|initiat|reach|mov|spread|enter|approach|chang|transition|turn|switch|becom)\w*[^.;]{0,60}$/;
function nwsMessageTimes(text){
  var s=String(text||"").toLowerCase().replace(/[–—]/g,"-"), rest=s, ranges=[], days=[], m;
  function take(at,end){rest=rest.slice(0,at)+" ".repeat(end-at)+rest.slice(end);}
  function sentence(at){return s.slice(0,at).split(/[.;!?]\s/).length;}
  function twelve(word,hour,min){return word==="noon"||word==="midnight"?0:+hour%12*60+(+min||0);}
  NWS_RANGE.lastIndex=NWS_DAY.lastIndex=0;
  while(m=NWS_RANGE.exec(s)){
    var a=m[3], b=m[8], endHalf=b==="noon"?"p":b==="midnight"?"a":m[11];
    // "1-2 inches" has no AM or PM. "And" joins two times only after "between".
    if(!endHalf||m[7]==="and"&&!/^between/.test(m[2]||"")){NWS_RANGE.lastIndex=m.index+m[1].length+1;continue;}
    if([m[4],m[9]].some(function(h){return h&&(+h<1||+h>12);})) return null;
    var start=twelve(a,m[4],m[5]), end=twelve(b,m[9],m[10]);
    // "12-4PM" shares PM, "11-2PM" and "9-3AM" cannot.
    var startHalf=a==="noon"?"p":a==="midnight"?"a":m[6]||(start<end?endHalf:endHalf==="p"?"a":"p");
    if(startHalf==="p") start+=720;
    if(endHalf==="p") end+=720;
    if(start===end||NWS_ONSET.test(s.slice(0,m.index+m[1].length))) return null;
    var at=m.index+m[1].length, stop=NWS_RANGE.lastIndex;
    ranges.push({at:at,stop:stop,sentence:sentence(at),start:start,end:end<start?end+1440:end});
    take(at,stop);
  }
  if(!ranges.length) return null;
  while(m=NWS_DAY.exec(s)){
    var word=m[1]||(m[2]?"today":m[3]);
    days.push({at:m.index,stop:NWS_DAY.lastIndex,sentence:sentence(m.index),word:word==="tonight"?"today":word,
      part:word==="tonight"?"night":m[2]||m[4]||""});
    take(m.index,NWS_DAY.lastIndex);
  }
  return NWS_OPEN.test(rest)?null:{ranges:ranges,days:days,text:s};
}
function nwsTimesEnd(times,anchor){
  if(!times||!isFinite(anchor)||anchor<=0) return null;
  var from=weatherParts(anchor), today=new Date(Date.UTC(from.year,from.month,from.day)).getUTCDay();
  var names=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
  function on(offset,minutes){return centralTime(from.year,from.month,from.day+offset,minutes);}
  function dayOffset(day){return day.word==="today"?0:day.word==="tomorrow"?1:(names.indexOf(day.word)-today+7)%7;}
  // A weekday whose window ended before the words appeared may mean next week, so it is unclear.
  function checked(day,end){return names.indexOf(day.word)>=0&&end<=anchor?null:end;}
  function rangeOn(range,day){
    // "2-5AM tonight" is after midnight.
    var next=/evening|night/.test(day.part)&&range.start<720?1:0;
    return checked(day,on(dayOffset(day)+next,range.end));
  }
  function wholeDay(day){return checked(day,on(dayOffset(day),{morning:720,afternoon:1080,night:1800}[day.part]||1440));}
  function touches(a,b){
    var first=a.at<b.at?a:b, second=first===a?b:a;
    return /^[\s,]*(?:(?:on|from|early|late|mainly|mostly|largely)\s+)*$/.test(times.text.slice(first.stop,second.at));
  }
  var ends=[], covered=[];
  times.ranges.forEach(function(range){
    var days=times.days.filter(function(d){return touches(range,d);});
    if(days.length) covered=covered.concat(days);
    else{
      days=times.days.filter(function(d){return d.sentence===range.sentence;});
      if(days.length===1) covered.push(days[0]);
      if(!days.length) days=times.days;
    }
    if(days.length) days.forEach(function(d){ends.push(rangeOn(range,d));});
    else{var end=on(0,range.end);ends.push(end>anchor?end:on(1,range.end));}
  });
  times.days.forEach(function(d){if(covered.indexOf(d)<0) ends.push(wholeDay(d));});
  return ends.indexOf(null)>=0?null:Math.max.apply(null,ends);
}
function nwsMessageEnd(text,anchor){return nwsTimesEnd(nwsMessageTimes(text),anchor);}

/* "Today" belongs to the bulletin that first used the words, so a reissue after midnight cannot
   bring yesterday's window back. `older` is the earlier LSX bulletins, newest first, as
   {issuedAt, product}: undefined is not fetched yet and null could not be read. The anchor is
   certain only when an earlier bulletin without the message is found. Until then it is the latest
   possible date, which can prove only that a window ended before the current bulletin came out.
   `need` is the next bulletin to fetch, or -1. */
var NWS_HISTORY_PRODUCTS=6, NWS_HISTORY_AGE=24*3600000;
function nwsMessageEnds(current,older){
  var need=-1;
  var ends=current.messages.map(function(text){
    var times=nwsMessageTimes(text), anchor=Math.min(current.issuedAt,current.sectionIssuedAt||Infinity), known=false;
    if(!times) return null;
    function ended(){var end=nwsTimesEnd(times,anchor);return end!=null&&(known||end<=current.issuedAt)?end:null;}
    for(var i=0;ended()==null&&i<Math.min(older.length,NWS_HISTORY_PRODUCTS);i++){
      var row=older[i];
      if(current.issuedAt-row.issuedAt>NWS_HISTORY_AGE) break;
      if(row.product===undefined){if(need<0||i<need) need=i;break;}
      var past=afdKeyMessages(row.product,current.office,row.issuedAt);
      if(past.status==='missing'||past.status==='ready'&&past.messages.indexOf(text)<0){known=true;break;}
      if(past.status!=='ready') break;
      anchor=Math.min(anchor,past.issuedAt,past.sectionIssuedAt||Infinity);
    }
    return ended();
  });
  return {ends:ends,need:need};
}
// Both lists keep NWS order. A message moves only once its stated end is behind us.
function nwsSplitMessages(m,now){
  var out={current:[],earlier:[]};
  m.messages.forEach(function(text,i){
    var end=m.ends&&m.ends[i];
    out[end!=null&&now>end?"earlier":"current"].push(text);
  });
  return out;
}
// Words that make a Key Message a weather impact, and the all-clear phrasing that undoes them.
var NWS_IMPACT=/\b(?:rain|snow|ice|storms?|thunderstorms?|severe|hazardous|flooding|gusts?|drop|plunge|cold front|freezing|heat)\b/i;
// "Very little chance for hazardous weather" is good news. Only that phrase is ignored, so
// "Heavy snow tonight, with little chance of sleet" still counts for its snow.
var NWS_PLAYED_DOWN=/\b(?:little|no)(?: (?:to|or) no)? (?:(?:chances?|risks?|threats?|potential|probability|concerns?)\b|hazardous weather\b).*?(?=$|[.,;]|\b(?:but|before|until|then|though|although|while|with)\b)/gi;
function nwsStated(t){return t.replace(NWS_PLAYED_DOWN," ");}
var NWS_DENIED=/^no |\bno (?:rain|snow|storms)\b/i;
var NWS_LOW=/\b(?:low|lower|limited|minimal|decreasing|diminishing) (?:threat|risk|chances?|potential|probability)\b|\b(?:threat|risk|chances?|potential|probability)\b[^.]{0,60}\b(?:has|have|is|are|been) (?:\w+ )?(?:decreas(?:ed|ing)|diminish(?:ed|ing)|lessen(?:ed|ing)|lowered|low|lower|limited|minimal)\b|\bnot expected\b/i;
/* The regional message shown above one town's reading. It only chooses which official sentence to
   quote first; the wording is never changed or combined with the forecast. NWS bullet order alone
   can lead with a storm risk three counties away while snow is forecast here, so a message whose
   hazard is also in this town's hourly forecast goes first. `hours` are bottomLineHours() of the
   next 24 hours, or [] when that feed cannot be verified, which leaves the plain NWS-order rule. */
function townLeadMessage(messages,hours,today){return leadMessage(messages,[hours||[]],today);}
/* On a day with no headline hazard in the numbers, NWS may still flag one, such as fire danger this
   afternoon. Hazards for today come first, then serious ones on a later day. Plain rain is left to
   the forecast, which has the hour and the chance. Returns [] when nothing qualifies. */
var NWS_FLAG=/\b(?:fire (?:danger|weather)|red flag|fog|gusty|gusts?|strong winds?|thunderstorms?|cold front)\b/i;
var NWS_SERIOUS=/\b(?:tornado\w*|severe|hail|snow\w*|blizzards?|wintry|ice|icy|icing|sleet|freezing (?:rain|drizzle)|flood\w*|heat|wind chills?)\b/i;
function areaFlaggedMessages(messages,issuedAt,now){
  var current=nwsTodayHazards(messages,issuedAt,now);
  return current.length?current:nwsHazards(messages).filter(function(t){return NWS_SERIOUS.test(nwsStated(t));});
}
function nwsHazards(messages){
  return (messages||[]).filter(function(t){
    var said=nwsStated(t);
    return (NWS_FLAG.test(said)||NWS_SERIOUS.test(said))&&!NWS_DENIED.test(t)&&!NWS_LOW.test(t);
  });
}
function nwsTodayHazards(messages,issuedAt,now){
  var here=weatherParts(now), from=weatherParts(issuedAt);
  var first=Date.UTC(from.year,from.month,from.day), age=(Date.UTC(here.year,here.month,here.day)-first)/86400000;
  var names=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
  function today(t){
    var end=nwsMessageEnd(t,issuedAt), s=t.toLowerCase(), m;
    if(end!=null) return end>=now&&end-now<=24*3600000;
    // Day words count from the bulletin, so a Thursday evening "tomorrow" is today on Friday.
    // "This afternoon" is over at 6 PM. Only a new bulletin can renew the words.
    NWS_DAY.lastIndex=0;
    while(m=NWS_DAY.exec(s)){
      var name=names.indexOf(m[3]), days=name>=0?(name-new Date(first).getUTCDay()+7)%7:m[3]==="tomorrow"?1:0;
      if(days===age&&here.hour<({morning:12,afternoon:18}[m[2]||m[4]]||24)&&!/\bnext $/.test(s.slice(0,m.index))) return true;
    }
    return false;
  }
  return nwsHazards(messages).filter(today);
}
/* The region uses the same rules with the hours at each fixed airport. Without any usable hours it
   keeps its NWS-order rule. */
function areaLeadMessage(messages,sites){
  sites=(sites||[]).filter(function(hours){return hours.length;});
  if(sites.length) return leadMessage(messages,sites);
  return messages.find(function(t){return /\btornado(?:es|s)?\b/i.test(t);})||
    messages.find(function(t){return NWS_IMPACT.test(nwsStated(t))&&!NWS_DENIED.test(t);})||messages[0]||"";
}
function leadMessage(messages,places,today){
  messages=messages||[]; today=today||[];
  var tornado=messages.find(function(t){return /\btornado(?:es|s)?\b/i.test(t);});
  if(tornado||!messages.length) return tornado||"";
  function forecast(re){return places.some(function(hours){return hours.some(function(h){return re.test(h.condition||"");});});}
  // The same 18°F in four consecutive hours that Your day calls a sharp drop.
  // Each place is read alone: two airports with different readings are not a drop.
  var drop=places.some(function(hours){return hours.some(function(h,i){
    for(var k=i+1;k<hours.length&&hours[k].d-h.d<=4*3600000;k++){
      if(hours[k].d-hours[k-1].d!==3600000) return false;
      if(h.t!=null&&hours[k].t!=null&&h.t-hours[k].t>=18) return true;
    }
    return false;
  });});
  // Weather that falls from the sky outranks a temperature change. Otherwise NWS order stands.
  var here=[
    [/\b(?:snow\w*|flurr\w+|blizzards?|wintry|winter)\b/i,forecast(/snow|flurr|blizzard|wintry/i)],
    [/\b(?:ice|icy|icing|sleet|freezing (?:rain|drizzle)|wintry)\b/i,forecast(/sleet|ice|freezing (?:rain|drizzle)|wintry/i)],
    [/\bthunder\w*|\bstorms?\b/i,forecast(/thunder|t-?storm/i)]
  ].filter(function(x){return x[1];}).map(function(x){return x[0];});
  var colder=/\b(?:cold front|colder|plung\w+|plummet\w*|subfreezing|wind chills?|sharp(?:ly)? (?:drop|fall)\w*|temperatures? (?:will )?(?:drop|fall)\w*|(?:dropping|falling) temperatures?)\b/i;
  function falls(t){
    // "Winter storm" and "ice storm" name snow and ice, not thunder.
    var plain=t.replace(/\b(winter|ice|snow) storms?\b/gi,"$1");
    return !NWS_DENIED.test(t)&&here.some(function(re){return re.test(plain);});
  }
  function cools(t){return !NWS_DENIED.test(t)&&drop&&colder.test(t);}
  function notable(t){return NWS_IMPACT.test(nwsStated(t))&&!NWS_DENIED.test(t);}
  var strong=messages.filter(function(t){return !NWS_LOW.test(t);});
  return strong.find(falls)||strong.find(cools)||messages.find(falls)||today.find(notable)||today[0]||strong.find(notable)||messages.find(notable)||messages[0];
}
function nwsLocalPeriod(data,check,now,maxCheckAge){
  if(feedState(check,now,maxCheckAge)!=='ready'||check.saved) return null;
  var issued=Date.parse(data&&data.properties&&(data.properties.updateTime||data.properties.updated||data.properties.generatedAt)||'');
  if(WeatherContracts.sourceState(issued,now,WeatherContracts.policy.localForecastAge).state!=='ready') return null;
  var periods=data&&data.properties&&data.properties.periods;
  if(!Array.isArray(periods)) return null;
  var period=periods.find(function(p){return p&&Date.parse(p.startTime)<=now&&Date.parse(p.endTime)>now
    &&typeof (p.detailedForecast||p.shortForecast)==='string'&&(p.detailedForecast||p.shortForecast).trim();});
  return period?{period:period,issuedAt:issued}:null;
}

/* ============ SPC MESOSCALE DISCUSSIONS ============ */
/* The gap the outlook matrix can't see: a Mesoscale Discussion is SPC's short-fused note that
   severe weather — usually a watch — is expected in the next 1–3 hours, issued hours after the
   day's categorical outlook and expired again by evening. Two feeds, both on origins the page
   already talks to. The polygon service says which MDs are ACTIVE right now (and where); the
   SWOMCD text product carries everything the strip actually says — the concerning line, the
   watch probability, the summary, and the ATTN list of offices, which is the same relevance
   test the alert list applies with isLSX(). */
function parseMcd(text){
  var t=String(text||"").replace(/\r/g,"");
  var num=/Mesoscale Discussion (\d+)/i.exec(t);
  if(!num) return null;   // not recognisably an MD → drop it, never paint half a strip
  function para(re){ var m=re.exec(t); return m?m[1].replace(/\s*\n\s*/g," ").trim():""; }
  var valid=/Valid\s+\d{6}Z?\s*-\s*(\d{6})Z/.exec(t);
  var prob=/Probability of Watch Issuance\s*\.\.\.\s*(\d+)\s*percent/i.exec(t);
  // Blank-line terminated so the LAT...LON block can't leak in; length===3 keeps only WFO ids.
  var am=/ATTN\.\.\.WFO\.\.\.([\s\S]*?)(?:\n\s*\n|\s*$)/.exec(t);
  return {
    num:+num[1],
    areas:para(/Areas affected\s*\.\.\.([\s\S]*?)\n\s*\n/),
    concerning:para(/Concerning\s*\.\.\.([^\n]*)/),
    validEnd:valid?valid[1]:null,
    prob:prob?+prob[1]:null,   // watch-issued MDs have no probability line: null, never 0
    summary:para(/SUMMARY\s*\.\.\.([\s\S]*?)\n\s*\n/),
    attn:am?am[1].split(/[^A-Z]+/).filter(function(s){ return s.length===3; }):[]
  };
}

/* "Valid 311913Z - 312115Z" carries no month or year. Anchor the end stamp to the product's
   issuance time and pick the month that lands it nearest — an MD lives at most six hours, so a
   stamp that computes ~15+ days away is the day field wrapping a month boundary, not a two-week
   discussion. Pure and testable, because month/year rollover is exactly the edge a July 31st or
   December 31st product would exercise silently. */
function mcdValidEnd(v,refMs){
  var m=/^(\d\d)(\d\d)(\d\d)$/.exec(String(v||""));
  if(!m||!refMs) return null;
  var ref=new Date(refMs);
  var d=Date.UTC(ref.getUTCFullYear(),ref.getUTCMonth(),+m[1],+m[2],+m[3]);
  if(d-refMs>15*86400000)      d=Date.UTC(ref.getUTCFullYear(),ref.getUTCMonth()-1,+m[1],+m[2],+m[3]);
  else if(refMs-d>15*86400000) d=Date.UTC(ref.getUTCFullYear(),ref.getUTCMonth()+1,+m[1],+m[2],+m[3]);
  return d;
}

/* Bounding-box overlap, deliberately generous: a geometry whose bbox clips the envelope counts
   even if its actual shape misses, because this test only ever DROPS things — a false keep costs
   one wasted text fetch, a false drop is a severe-weather product silently gone. */
function geomTouchesEnv(geom,env){
  var bb=[Infinity,Infinity,-Infinity,-Infinity];
  (function walk(c){
    if(typeof c[0]==="number"){
      if(c[0]<bb[0])bb[0]=c[0]; if(c[0]>bb[2])bb[2]=c[0];
      if(c[1]<bb[1])bb[1]=c[1]; if(c[1]>bb[3])bb[3]=c[1];
    } else c.forEach(walk);
  })(geom&&geom.coordinates||[]);
  return bb[0]<=env.xmax&&bb[2]>=env.xmin&&bb[1]<=env.ymax&&bb[3]>=env.ymin;
}

/* Dissolve a watch's county polygons into their outer perimeter. No geometry math: every edge two
   counties share appears in the set exactly twice (once per county), so the perimeter is precisely
   the edges that appear ONCE, stitched end-to-end into rings. Vertex equality can stand in for
   intersection because the WWA service returns topologically shared borders and the query rounds
   them to geometryPrecision=3 — neighbouring counties hand back bit-identical coordinates. Where
   that assumption ever slips (a T-junction the rounding didn't heal), the walk just ends early and
   ships an open polyline: a short gap in the outline, never a wrong shape. Returns rings as
   [lat,lng] pairs, Leaflet-ready. */
function watchBoundary(feats){
  var cnt={}, seg={};
  function k(p){ return p[0]+","+p[1]; }
  function ring(r){
    for(var i=0;i<r.length-1;i++){
      var a=k(r[i]), b=k(r[i+1]);
      if(a===b) continue;
      var e=a<b?a+"|"+b:b+"|"+a;
      cnt[e]=(cnt[e]||0)+1;
      seg[e]=[r[i],r[i+1]];
    }
  }
  feats.forEach(function(f){
    var g=(f&&f.geometry)||{};
    var polys=g.type==="Polygon"?[g.coordinates]:(g.type==="MultiPolygon"?g.coordinates:[]);
    polys.forEach(function(p){ (p||[]).forEach(ring); });
  });
  var edges=[], adj={};
  Object.keys(cnt).forEach(function(e){
    if(cnt[e]!==1) return;   // shared border — interior, not perimeter
    var s=seg[e], ed={a:k(s[0]),b:k(s[1]),pa:s[0],pb:s[1],used:false};
    edges.push(ed);
    (adj[ed.a]=adj[ed.a]||[]).push(ed);
    (adj[ed.b]=adj[ed.b]||[]).push(ed);
  });
  var rings=[];
  edges.forEach(function(start){
    if(start.used) return;
    start.used=true;
    var pts=[start.pa,start.pb], cur=start.b, guard=edges.length+1;
    while(cur!==start.a && guard-->0){
      var nxt=(adj[cur]||[]).filter(function(ed){ return !ed.used; })[0];
      if(!nxt) break;
      nxt.used=true;
      pts.push(nxt.a===cur?nxt.pb:nxt.pa);
      cur=nxt.a===cur?nxt.b:nxt.a;
    }
    if(pts.length>2) rings.push(pts.map(function(p){ return [p[1],p[0]]; }));  // GeoJSON x,y → Leaflet lat,lng
  });
  return rings;
}

/* Chaikin corner-cutting: each pass replaces every vertex with two points a quarter and three
   quarters of the way along its edges. Two passes turn the dissolve's county stair-steps into
   gentle curves — the perimeter stops tracing bureaucracy and starts reading as weather. The
   smoothed line no longer matches the county fill EDGE for edge, and that is fine on purpose:
   at a .22 fill the mismatch is invisible, and the alternative (smoothing the fill too) would
   redraw the actual counties under alert, which the fill is the honest record of. Closed rings
   (first point repeated last) come back closed; a chain the boundary walk left open keeps its
   endpoints so a gap stays a gap instead of growing a false bridge. */
function chaikinRing(ring,iters){
  if(!ring||ring.length<3) return ring||[];
  var closed=ring[0][0]===ring[ring.length-1][0]&&ring[0][1]===ring[ring.length-1][1];
  var pts=closed?ring.slice(0,-1):ring.slice();
  for(var n=0;n<iters;n++){
    var out=[], len=pts.length, edges=closed?len:len-1;
    if(!closed) out.push(pts[0]);
    for(var i=0;i<edges;i++){
      var a=pts[i], b=pts[(i+1)%len];
      out.push([a[0]*.75+b[0]*.25, a[1]*.75+b[1]*.25]);
      out.push([a[0]*.25+b[0]*.75, a[1]*.25+b[1]*.75]);
    }
    if(!closed) out.push(pts[len-1]);
    pts=out;
  }
  return closed?pts.concat([pts[0]]):pts;
}

/* NWPS timestamps describe measurements, not the time the HTTP request succeeded. */
function riverObservationState(ob,now,maxAge){
  return WeatherContracts.sourceState(ob&&ob.validTime,now,maxAge);
}

function feedState(check,now,maxAge){
  if(!check) return "loading";
  if(check.saved) return "saved";
  if(check.status==="ready"||check.status==="partial"){
    if(!check.successAt||now<check.successAt||now-check.successAt>maxAge) return "stale";
    if(check.sourceMaxAge&&WeatherContracts.sourceState(check.issuedAt,now,check.sourceMaxAge).state!=="ready") return "stale";
  }
  return check.status;
}

function climPeriods(date){
  var p=weatherParts(date), n=calendarDate(p.key), y=p.year;
  var jul1=calendarDate((p.month<6?y-1:y)+"-07-01");
  return {mtd:p.day,
          ytd:Math.round((n-calendarDate(y+"-01-01"))/86400000)+1,
          std:Math.round((n-jul1)/86400000)+1};
}

/* ============ SUN TIMES ============
   Outlived the card they were written for. Two callers: the hero's sun line (renderHeroToday) and
   the day/night variant of the current-conditions icon. fmtT/fmtDur serve the same line. */
function sunTimes(lat,lon,date){
  var rad=Math.PI/180, wall=weatherParts(date);
  var start=Date.UTC(wall.year,0,0);
  var doy=Math.floor((Date.UTC(wall.year,wall.month,wall.day)-start)/86400000);
  var lngHour=lon/15;
  function calc(rising){
    var t=doy+((rising?6:18)-lngHour)/24;
    var M=(0.9856*t)-3.289;
    var Lsun=M+(1.916*Math.sin(M*rad))+(0.020*Math.sin(2*M*rad))+282.634; Lsun=(Lsun%360+360)%360;
    var RA=Math.atan(0.91764*Math.tan(Lsun*rad))/rad; RA=(RA%360+360)%360;
    RA+= (Math.floor(Lsun/90)*90)-(Math.floor(RA/90)*90); RA/=15;
    var sinDec=0.39782*Math.sin(Lsun*rad), cosDec=Math.cos(Math.asin(sinDec));
    var cosH=(Math.cos(90.833*rad)-(sinDec*Math.sin(lat*rad)))/(cosDec*Math.cos(lat*rad));
    if(cosH>1||cosH<-1) return null;
    var H=(rising?360-Math.acos(cosH)/rad:Math.acos(cosH)/rad)/15;
    var T=H+RA-(0.06571*t)-6.622;
    var UT=(T-lngHour)%24; if(UT<0)UT+=24;
    var d=new Date(Date.UTC(wall.year,wall.month,wall.day));
    return new Date(d.getTime()+UT*3600000);
  }
  var r=calc(true), s=calc(false);
  if(r&&s&&s.getTime()<r.getTime()) s=new Date(s.getTime()+86400000);
  return {rise:r, set:s};
}

function cpcParse(d){
  if(!d||d.error||!Array.isArray(d.features)) return null;
  if(!d.features.length) return {cat:"Equal chances",prob:null};
  var best=null;
  (d.features||[]).forEach(function(f){
    var at=f.attributes||{}, cat=null, prob=null;
    for(var k in at){
      var kl=k.toLowerCase();
      if(kl==="cat"||kl==="category") cat=String(at[k]);
      if((kl==="prob"||kl==="probability")&&at[k]!=null) prob=+at[k];
    }
    if(cat&&/above|below|normal|equal|^EC$|^[ABN]$/i.test(cat)&&(best==null||(prob||0)>(best.prob||0))) best={cat:cat,prob:prob};
  });
  return best;
}

function cpcPill(kind,r){
  // kind: "t" temp, "p" precip
  if(!r||!r.cat) return '<span class="cpc-pill" data-gap="cpc" style="background:var(--inset);color:var(--muted)">Unavailable</span>';
  if(!/above|below|^[AB]$/i.test(r.cat)&&/normal|equal|^EC$|^N$/i.test(r.cat)){
    return '<span class="cpc-pill" style="background:var(--inset);color:var(--muted)">'+(/equal|^EC$/i.test(r.cat)?"Equal chances":"Near normal")+'</span>';
  }
  var above=/above|^A$/i.test(r.cat);
  var label, bg;
  if(kind==="t"){ label=above?"Leaning warm":"Leaning cool"; bg=above?"#ff7a2f":"#4aa3ff"; }
  else{ label=above?"Leaning wet":"Leaning dry"; bg=above?"#37b06f":"#c9a15a"; }
  var pct=(r.prob!=null&&!isNaN(r.prob))?" \u00b7 "+Math.round(r.prob)+"%":"";
  return '<span class="cpc-pill" style="background:'+bg+';color:'+textOn(bg)+'">'+label+pct+'</span>';
}

function textOn(bg){
  if(!bg||bg.charAt(0)!=="#") return "var(--text)";
  var r=parseInt(bg.substr(1,2),16),g=parseInt(bg.substr(3,2),16),b=parseInt(bg.substr(5,2),16);
  return (0.299*r+0.587*g+0.114*b)>150?"#141414":"#ffffff";
}

/* Evidence is derived from the same candidates and weather values as the advice. This disclosure
   explains the rule and the inputs; it does not run a second recommendation algorithm. */
function briefingEvidence(c,H){
  var values=c.detail?[c.detail]:[], sources=[], limits=[], reason="The dashboard ranks the available weather impacts by consequence.";
  if(c.horizon==="week"){
    sources=["daily"];
    if(/remaining hourly/.test(c.detail)) sources.push("hourly");
    reason="Later-week planning uses NWS day/night forecast periods after the near-term window.";
    limits.push("Day/night periods do not establish an exact arrival hour. Confidence and timing can change as the day approaches.");
  }else if(/outlook/i.test(c.label)){
    sources=["risk"];
    reason="The strongest available NOAA storm, flood, fire or winter outlook supplies this planning cue.";
    limits.push("An outlook describes potential over an area and period; it does not confirm an event at this point.");
  }else if(c.context){ sources=["context","daily"]; }
  else if(c.topic==="air"){ sources=["aqi"]; reason="The current AQI category determines the exposure guidance."; }
  else if(c.topic==="uv"){ sources=["uv"]; reason="The forecast UV peak determines the sun-exposure guidance."; limits.push("Burn estimates vary with skin type, shade and protection."); }
  else{
    sources=["hourly"];
    var temps=H.map(function(h){return h.t;}).filter(function(v){return typeof v==="number"&&isFinite(v);});
    var pops=H.map(function(h){return h.pop;}).filter(function(v){return v!=null;});
    var winds=H.map(function(h){return h.mph;}).filter(function(v){return v!=null;});
    if(temps.length) values.push("Hourly temperatures "+Math.min.apply(null,temps)+"–"+Math.max.apply(null,temps)+"°F in the near-term window.");
    if(pops.length) values.push("Highest reported hourly precipitation chance "+Math.max.apply(null,pops)+"%.");
    if(winds.length) values.push("Highest forecast sustained wind "+Math.max.apply(null,winds)+" mph.");
    if(pops.length<H.length) limits.push("Some hourly precipitation chances are missing; missing values remain unknown.");
    if(c.topic==="precip"||c.topic==="storm"){
      reason="Rain windows begin at a reported hourly chance of at least 40% and end below 30%; lower chances produce broader planning guidance.";
      limits.push("Precipitation chance is a probability. The forecast does not guarantee a dry gap or exact storm arrival.");
    }else if(c.topic==="outdoors"){
      reason="The outdoor window compares consecutive daylight hours using temperature, humidity, rain chance and wind.";
      limits.push("A comfortable window is not a guarantee of safety or the end of a storm.");
    }else if(c.topic==="heat"||c.topic==="cold"){
      reason="Hourly temperatures and calculated feels-like values determine the temperature guidance.";
      limits.push("Feels-like estimates depend on reported humidity and wind; individual exposure varies.");
    }
    limits.push("Hourly conditions and timing can change between forecast updates.");
  }
  if(c.alertAware){ sources.push("alerts"); reason="An active local NWS alert takes priority over the forecast ranking. Follow the official alert instructions."; }
  return {values:values,sources:sources,limits:limits,reason:reason};
}

function validLocation(l){
  if(!l||typeof l.name!=="string"||!l.name.trim()||l.name.length>120||typeof l.lat!=="number"||typeof l.lon!=="number"||!isFinite(l.lat)||!isFinite(l.lon)||l.lat<-90||l.lat>90||l.lon<-180||l.lon>180) return null;
  return {name:l.name.trim(),lat:l.lat,lon:l.lon,station:/^[A-Z0-9]{3,6}$/.test(l.station||"")?l.station:null,
    precision:/^(representative|device|point)$/.test(l.precision)?l.precision:"point"};
}

function locationKey(l){ return l.lat.toFixed(5)+","+l.lon.toFixed(5); }

function sharedLocation(search){
  var p=new URLSearchParams(search), lat=p.get("lat"), lon=p.get("lon");
  if(lat==null||lon==null||!lat.trim()||!lon.trim()) return null;
  return validLocation({name:p.get("place")||"Shared location",lat:Number(lat),lon:Number(lon),precision:p.get("kind")==="city"?"representative":"point"});
}

/* Validate each forecast independently before any renderer can consume malformed periods. */
function validatedForecast(data,now){
  return WeatherContracts.forecast(data,now);
}

/* CAP ends is the event's scheduled end; expires is the lifetime of this bulletin.
   NWS leaves ends empty for an event that runs "until further notice" (most river Flood
   Warnings) and codes that as an all-zero end in its VTEC string. That event has no end time:
   its bulletin expiry is only when the next update is due, so it is returned as Infinity, which
   also keeps a union of segments open-ended. Products without VTEC (Special Weather
   Statements) fall back to their expiry, which is their real end. */
var VTEC_OPEN_END=/^\/O\.(NEW|CON|EXT|EXA|EXB|UPG|COR|ROU)\.[A-Z]{4}\.[A-Z]{2}\.[A-Z]\.\d{4}\.\d{6}T\d{4}Z-000000T0000Z\/$/;
function alertOpenEnded(properties){
  var v=properties&&properties.parameters&&properties.parameters.VTEC;
  return (Array.isArray(v)?v:[v]).some(function(code){ return VTEC_OPEN_END.test(String(code||"").trim()); });
}
function alertEventEnd(properties){
  var ends=Date.parse(properties.ends||""), expires=Date.parse(properties.expires||"");
  if(isFinite(ends)&&ends>0) return ends;
  if(alertOpenEnded(properties)) return Infinity;
  return isFinite(expires)&&expires>0?expires:0;
}
/* The one place an alert end becomes words. Never hand Infinity to a Date. */
function alertEndText(ms){
  if(ms===Infinity) return "further notice";
  return ms>0&&isFinite(ms)?weatherTime(ms,{weekday:"short",hour:"numeric",minute:"2-digit"}):"";
}

/* Retained evidence cannot outlive either the event end or the message expiration. */
function alertEvidenceEnd(properties){
  var times=[properties.ends,properties.expires].map(function(t){return Date.parse(t||"");})
    .filter(function(t){return isFinite(t)&&t>0;});
  return times.length?Math.min.apply(null,times):0;
}

/* Calendar-date records are observed daily maxt/mint, never normals or forecast extrema.
   ACIS annual stepping substitutes Feb 28 in non-leap years: retain literal dates only. */
function recordDateKey(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  var date=calendarDate(value);
  return isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:null;
}
function forecastRecordDates(days,today){
  var dates=[];
  function add(date){if(recordDateKey(date)&&dates.indexOf(date)<0) dates.push(date);}
  // Use the row's start date, including Tonight/holiday rows and a missing night tail.
  (days||[]).slice(0,7).forEach(function(d){add(forecastCalendarKey(d.day||d.night));});
  if(!dates.length) for(var i=0;i<7;i++) add(new Date(calendarDate(today).getTime()+i*86400000).toISOString().slice(0,10));
  // The climate card also needs today/tomorrow; at most nine distinct one-date queries.
  add(today); add(new Date(calendarDate(today).getTime()+86400000).toISOString().slice(0,10));
  return dates.sort();
}
function forecastCalendarKey(period){
  if(!period) return null;
  var wall=nwsWallTime(period.startTime);
  if(wall&&recordDateKey(wall.key)) return wall.key;
  // validatedForecast also accepts parseable timestamps without the usual uppercase T.
  // A missing optional date must never throw into, or reorder, the primary weather rows.
  var time=Date.parse(period.startTime);
  return isFinite(time)?weatherParts(time).key:null;
}
function calendarRecordRequest(sid,date,today){
  if(!recordDateKey(date)||!recordDateKey(today)) return null;
  var md=date.slice(5), year=Number(today.slice(0,4)), end=year+"-"+md;
  // Only completed local dates; today's daily extrema can still change. Jan rows at a
  // December rollover include the completed January of this year, not a future January.
  while(!recordDateKey(end)||end>=today){year--;end=year+"-"+md;}
  return {sid:sid,sdate:(md==="02-29"?"1852-":"1850-")+md,edate:end,
    meta:["name","sids","ll","valid_daterange"],
    elems:[{name:"maxt",interval:[1,0,0],duration:1,reduce:"max"},
           {name:"mint",interval:[1,0,0],duration:1,reduce:"min"},
           {name:"pcpn",interval:[1,0,0],duration:1,reduce:"sum"}]};
}
function recordStationMatches(sid,meta){
  if(!meta||!Array.isArray(meta.sids)) return false;
  var parts=String(sid).split(" "), id=parts[0], type=parts[1];
  // A typed ID must match its type; an untyped ACIS alias must appear verbatim.
  return meta.sids.some(function(value){var p=String(value).split(" ");return p[0]===id&&(!type||p[1]===type);});
}
/* NCEI daily normals are a separate ACIS product. Pin the 1991–2020 baseline;
   ask only for needed dates, with no archive extraction or inferred averages. */
function calendarNormalRequests(sid,dates){
  var keys=(dates||[]).filter(function(date,index,all){return recordDateKey(date)&&all.indexOf(date)===index;}).sort().slice(0,9),groups=[];
  keys.forEach(function(date){
    var group=groups[groups.length-1],previous=group&&group[group.length-1];
    if(!previous||calendarDate(date)-calendarDate(previous)!==86400000){group=[];groups.push(group);}
    group.push(date);
  });
  return groups.map(function(group){return {sid:sid,sdate:group[0],edate:group[group.length-1],
    // valid_daterange describes observations and is not requested for normal elements.
    meta:["name","sids","ll"],elems:[{name:"maxt",normal:"91",prec:1},{name:"mint",normal:"91",prec:1}]};});
}
function calendarNormalFacts(payload,dates,sid){
  if(!payload||payload.error||!Array.isArray(payload.data)||!recordStationMatches(sid,payload.meta)) return {};
  var rows={},facts={};
  payload.data.forEach(function(row){
    if(!Array.isArray(row)||!recordDateKey(row[0])||dates.indexOf(row[0])<0) return;
    if(Object.prototype.hasOwnProperty.call(rows,row[0])){
      if(JSON.stringify(rows[row[0]])!==JSON.stringify(row)) rows[row[0]]=null;
    }else rows[row[0]]=row;
  });
  function temperature(raw){
    if(typeof raw==="number"&&isFinite(raw)) return raw;
    var n=typeof raw==="string"&&/^[+-]?\d+(?:\.\d+)?$/.test(raw.trim())?Number(raw):null;
    return n!=null&&isFinite(n)?n:null;
  }
  Object.keys(rows).forEach(function(date){
    var row=rows[date];if(!row) return;
    var hi=temperature(row[1]),lo=temperature(row[2]);
    if(hi!=null||lo!=null) facts[date]={date:date,hi:hi,lo:lo,normalPeriod:"1991-2020"};
  });
  return facts;
}
function calendarRecordFacts(rows,date,today){
  var byDate={}, md=date.slice(5);
  (rows||[]).forEach(function(row){
    if(!Array.isArray(row)||!recordDateKey(row[0])||row[0].slice(5)!==md||row[0]>=today||row[0]<"1850-01-01") return;
    // Conflicting duplicate observations cannot manufacture an extreme or a second sample.
    if(Object.prototype.hasOwnProperty.call(byDate,row[0])){
      if(JSON.stringify(byDate[row[0]])!==JSON.stringify(row)) byDate[row[0]]=null;
    }else byDate[row[0]]=row;
  });
  function column(col,max,temperature){
    var best=null, sorted=[], first=null, last=null;
    Object.keys(byDate).sort().forEach(function(key){
      var row=byDate[key]; if(!row) return;
      var raw=row[col], v=null;
      if(typeof raw==="number"&&isFinite(raw)) v=raw;
      else if(typeof raw==="string"&&/^[+-]?\d+(?:\.\d+)?$/.test(raw.trim())) v=Number(raw);
      else if(!temperature&&raw==="T") v=0;
      if(v==null||!isFinite(v)) return; // M, blank, trace temperatures and malformed values
      var year=key.slice(0,4); sorted.push(v); first=first||key; last=key;
      if(!best||(max?v>best.v:v<best.v)) best={v:v,y:year,years:[year]};
      else if(v===best.v) best.years.push(year);
    });
    sorted.sort(function(a,b){return a-b;});
    return {best:best,sorted:sorted,count:sorted.length,first:first,last:last};
  }
  var hi=column(1,true,true),lo=column(2,false,true),pc=column(3,true,false);
  return {recordDate:date,recHi:hi.best,recLo:lo.best,recPcp:pc.best,doyHi:hi.sorted,doyLo:lo.sorted,
    years:hi.count,hiCount:hi.count,loCount:lo.count,hiPeriod:[hi.first,hi.last],loPeriod:[lo.first,lo.last]};
}
function calendarRecordMinimum(date){ return date.slice(5)==="02-29"?10:30; }

/* ---- Storm layout (active day) ----
   The page reorders itself only for the hazards radar answers: a warning-level convective or
   flash-flood product that covers this location. A river Flood Warning, a Heat Warning or a Winter
   Storm Warning keeps the usual layout; radar is not what those readers need first. The layout
   holds for 30 minutes after the last covering warning so a reissue does not flap the page, and it
   never drops on an alert outage: a failure must not look like the storm has passed. */
var ACTIVE_HOLD_MS=30*60000;
function activeModeTrigger(local,nowMs){
  if(!local||(local.level!=="warning"&&local.level!=="emergency")) return "";
  if(local.ends>0&&local.ends<=nowMs) return "";
  // eventFamily also assigns its convective colour to unrecognised products.
  return /tornado|thunderstorm|special marine|dust storm|squall|flash flood/i.test(local.event||"")?local.event:"";
}
// Rank radar-relevant warnings independently. A separate heat or river warning may
// lead the briefing, but cannot mask a simultaneous storm. Use each phase's own end.
function stormPriority(groups,now){
  var choices=[];
  (groups||[]).forEach(function(g){
    if(g.scope==="away") return;
    (g.phases&&g.phases.length?g.phases:[g]).forEach(function(p){
      if(p.earliest>now||!activeModeTrigger({event:p.ev,level:p.lv.k,ends:p.latest},now)) return;
      var phase=Object.assign({},p,{scope:g.scope});
      // A later segment of the same event cannot extend a current countdown or
      // supply its instructions or point coverage. Segments arrive severity-first.
      if(p.segs&&p.segs.length>1){
        var hits=[], latest=0, eventLatest=0, best;
        p.segs.forEach(function(f,i){
          var a=f.properties, end=alertEvidenceEnd(a);
          if(Date.parse(a.onset||a.effective||a.sent)>now||end<=now) return;
          if(!best) best=f;
          hits.push(p.hits[i]); latest=Math.max(latest,end);
          eventLatest=Math.max(eventLatest,alertEventEnd(a));
        });
        if(!best) return;
        phase.best=best; phase.lv=alertLevel(best.properties);
        phase.hit=strongestHit(hits); phase.latest=latest; phase.eventLatest=eventLatest;
      }
      choices.push(phase);
    });
  });
  var best=bottomLineLocalAlert(choices,now);
  if(!best) return null;
  var selected=choices.find(function(p){return p.ev===best.event;});
  return Object.assign(best,{hit:selected.hit,scope:selected.scope,product:selected.best,eventEnds:selected.eventLatest||best.ends});
}
function activeModeNext(prev,local,nowMs,alertsHealthy){
  prev=prev||{};
  var event=activeModeTrigger(local,nowMs);
  // An outage is checked first: a retained warning is old evidence, not a new observation, so it
  // neither renews the hold nor lets the bar claim the warning is current.
  if(alertsHealthy===false) return prev.active
    ?{active:true,lastHit:prev.lastHit||nowMs,event:prev.event||event,holding:false,unverified:true}
    :{active:false,lastHit:0,event:"",holding:false};
  if(event) return {active:true,lastHit:nowMs,event:event,holding:false};
  var held=prev.lastHit>0&&nowMs-prev.lastHit<ACTIVE_HOLD_MS;
  return {active:!!held,lastHit:held?prev.lastHit:0,event:held?prev.event||"":"",holding:!!held,until:held?prev.lastHit+ACTIVE_HOLD_MS:0};
}

/* Local Storm Reports (IEM). Only the St. Louis office's reports, newest first, with distance and
   bearing from the selected point so "how close" is answered without opening the map. */
var LSR_KINDS=[
  {re:/tornado/i,           k:"T",label:"Tornado",     tone:"danger"},
  {re:/funnel|wall cloud/i, k:"F",label:"Funnel cloud",tone:"danger"},
  {re:/hail/i,              k:"H",label:"Hail",        tone:"hail"},
  {re:/flash flood|flood/i, k:"R",label:"Flooding",    tone:"flood"},
  {re:/wnd|wind|downburst|tstm|damage/i,k:"W",label:"Wind damage",tone:"wind"}
];
function lsrKind(typetext){
  for(var i=0;i<LSR_KINDS.length;i++) if(LSR_KINDS[i].re.test(typetext||"")) return LSR_KINDS[i];
  return {k:"•",label:"Report",tone:"other"};
}
function lsrDistance(lat1,lon1,lat2,lon2){
  var R=3958.8,rad=Math.PI/180,dLat=(lat2-lat1)*rad,dLon=(lon2-lon1)*rad;
  var a=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)*Math.sin(dLon/2);
  var mi=2*R*Math.asin(Math.min(1,Math.sqrt(a)));
  var y=Math.sin(dLon)*Math.cos(lat2*rad), x=Math.cos(lat1*rad)*Math.sin(lat2*rad)-Math.sin(lat1*rad)*Math.cos(lat2*rad)*Math.cos(dLon);
  var brg=(Math.atan2(y,x)/rad+360)%360;
  return {mi:mi,deg:brg};
}
function stormReportRows(fc,nowMs,point,maxAgeMs){
  if(!fc||!Array.isArray(fc.features)) return null;
  maxAgeMs=maxAgeMs||3*3600000;
  var rows=[], invalid=0;
  fc.features.forEach(function(f){
    var p=f&&f.properties;
    if(!p||typeof p.wfo!=="string"||!p.wfo){ invalid++; return; }   // unattributable: could be LSX
    if(p.wfo!=="LSX") return;
    var t=Date.parse(p.valid||"");
    var lat=p.lat==null||p.lat===""?NaN:+p.lat, lon=p.lon==null||p.lon===""?NaN:+p.lon;
    // An LSX record that cannot be read is a gap, never a "no reports" answer.
    if(!isFinite(t)||!isFinite(lat)||!isFinite(lon)||lat<34||lat>43||lon<-96.5||lon>-85){ invalid++; return; }
    if(t>nowMs+10*60000||nowMs-t>maxAgeMs) return;
    var kind=lsrKind(p.typetext), d=point?lsrDistance(point.lat,point.lon,lat,lon):null;
    var mag=p.magnitude!=null&&p.magnitude!==""?String(p.magnitude)+(p.unit?" "+p.unit:""):"";
    rows.push({kind:kind,type:p.typetext||kind.label,mag:mag,city:p.city||"",county:p.county||"",st:p.st||p.state||"",
      source:p.source||"",remark:p.remark||"",time:t,lat:lat,lon:lon,mi:d?d.mi:null,deg:d?d.deg:null});
  });
  rows.sort(function(a,b){ return b.time-a.time; });
  var shown=rows.slice(0,12);
  shown.total=rows.length; shown.invalid=invalid;
  return shown;
}
