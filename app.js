(function(){
"use strict";
var MISSING={"":1,"na":1,"n/a":1,"nan":1,"null":1,"none":1,"-":1,"?":1,"#n/a":1,"nil":1};
var $=function(s){return document.querySelector(s)};
var D=null,sel=0,pair=null;

/* ---------- parsing ---------- */
function detectDelim(text){
  var head=text.slice(0,20000),best=",",bc=-1;
  [",",";","\t","|"].forEach(function(d){
    var lines=[],cur=0,q=false;
    for(var i=0;i<head.length&&lines.length<6;i++){var c=head[i];if(c==='"')q=!q;else if(!q&&c==="\n"){lines.push(cur);cur=0}else if(!q&&c===d)cur++}
    lines=lines.filter(function(x,i){return i<5});
    if(lines.length&&lines[0]>0&&lines.every(function(x){return x===lines[0]})&&lines[0]>bc){bc=lines[0];best=d}
  });
  return best;
}
function parseCSV(text,delim){
  if(text.charCodeAt(0)===0xFEFF)text=text.slice(1);
  var rows=[],row=[],f="",q=false,i=0,n=text.length;
  while(i<n){var c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i+=2;continue}q=false;i++;continue}f+=c;i++;continue}
    if(c==='"'&&f===""){q=true;i++;continue}
    if(c===delim){row.push(f);f="";i++;continue}
    if(c==="\r"){i++;continue}
    if(c==="\n"){row.push(f);rows.push(row);row=[];f="";i++;continue}
    f+=c;i++}
  if(f!==""||row.length){row.push(f);rows.push(row)}
  return rows.filter(function(r){return !(r.length===1&&r[0]==="")});
}
function isMissing(v){return MISSING[v.trim().toLowerCase()]===1}
function toNum(v,delim){
  var s=v.trim().replace(/\s/g,"");if(delim===";"&&/^[+-]?\d+,\d+$/.test(s))s=s.replace(",",".");
  if(!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s))return NaN;return parseFloat(s)}
function toDate(v,mode){
  var s=v.trim(),m;
  if(m=s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/))return mk(+m[1],+m[2],+m[3]);
  if(m=s.match(/^(\d{1,2})([.\/-])(\d{1,2})\2(\d{4})$/)){var a=+m[1],b=+m[3];return m[2]==="."||mode==="dmy"?mk(+m[4],b,a):mk(+m[4],a,b)}
  return NaN}
function mk(y,m,d){if(m<1||m>12||d<1||d>31||y<1000||y>2999)return NaN;var t=new Date(Date.UTC(y,m-1,d));return t.getUTCMonth()===m-1?t.getTime():NaN}

/* ---------- profiling ---------- */
function quantile(s,p){var h=(s.length-1)*p,lo=Math.floor(h),hi=Math.ceil(h);return s[lo]+(s[hi]-s[lo])*(h-lo)}
function profile(rows,name){
  var delim=rows.delim,header=rows[0].map(function(h,i){h=h.trim();return h||"column_"+(i+1)}),data=rows.slice(1),nc=header.length,nr=data.length;
  var seen={};header=header.map(function(h){var b=h,k=2;while(seen[h])h=b+"_"+k++;seen[h]=1;return h});
  var ragged=data.filter(function(r){return r.length!==nc}).length;
  data=data.map(function(r){r=r.slice(0,nc);while(r.length<nc)r.push("");return r});
  // duplicates
  var keys={},dup=0,dupIdx=[];data.forEach(function(r,i){var k=r.join("\u0001");if(keys[k]){dup++;dupIdx.push(i)}else keys[k]=1});
  var cols=header.map(function(h,j){return colProfile(h,j,data,delim)});
  var D={name:name,delim:delim,header:header,data:data,nr:nr,nc:nc,ragged:ragged,dup:dup,dupIdx:dupIdx,cols:cols};
  D.missingCells=cols.reduce(function(t,c){return t+c.missing},0);
  D.issues=findIssues(D);D.corr=correlations(D);return D;
}
function colProfile(name,j,data,delim){
  var vals=data.map(function(r){return r[j]}),nr=vals.length,present=[],pad=0,missing=0;
  vals.forEach(function(v){if(isMissing(v))missing++;else{present.push(v);if(v!==v.trim())pad++}});
  var np=present.length,c={name:name,j:j,missing:missing,present:np,pad:pad,nr:nr,notes:[]};
  var nums=[],nn=0;present.forEach(function(v){var x=toNum(v,delim);if(!isNaN(x)){nums.push(x);nn++}});
  var ds=[],dd=0,mode="mdy",p1=0,p2=0;
  present.forEach(function(v){var m=v.trim().match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/);if(m){p1=Math.max(p1,+m[1]);p2=Math.max(p2,+m[2])}});
  if(p1>12)mode="dmy";c.ambiguousDate=!(p1>12||p2>12)&&present.some(function(v){return /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v.trim())});
  present.forEach(function(v){var x=toDate(v,mode);if(!isNaN(x)){ds.push(x);dd++}});
  var uniq={};present.forEach(function(v){uniq[v.trim()]=(uniq[v.trim()]||0)+1});c.counts=uniq;c.unique=Object.keys(uniq).length;
  c.constant=np>0&&c.unique===1;
  if(np===0){c.type="empty";return c}
  if(nn>=np*0.95&&nn>=1&&!(nn<np&&c.unique<=2)){
    c.type="num";c.vals=nums;c.badText=np-nn;if(c.badText)c.notes.push(c.badText);
    c.int=nums.every(function(x){return Math.abs(x-Math.round(x))<1e-9});
    if(c.int&&c.unique>=np*0.98&&np>20&&/(^|_|\b)(id|code|no|number|num)$|^id|_id\b/i.test(name))c.type="id";
    else if(c.int&&c.unique<=2&&nums.every(function(x){return x===0||x===1}))c.type="bool";
    numStats(c);return c}
  if(dd>=np*0.95){c.type="date";c.dates=ds;c.badText=np-dd;ds.sort(function(a,b){return a-b});c.min=ds[0];c.max=ds[ds.length-1];return c}
  var low={};Object.keys(uniq).forEach(function(k){low[k.toLowerCase()]=1});
  var bset={true:1,false:1,yes:1,no:1,y:1,n:1,t:1,f:1};
  if(c.unique<=2&&Object.keys(low).every(function(k){return bset[k]})){c.type="bool";return c}
  if(c.unique>=np*0.98&&np>20&&c.unique>0&&/id|code|uuid|key|no$/i.test(name)){c.type="id";return c}
  if(c.unique<=Math.max(20,np*0.05)){c.type="cat";variants(c);return c}
  c.type="text";c.avgLen=present.reduce(function(t,v){return t+v.length},0)/np;return c;
}
function variants(c){
  var g={};Object.keys(c.counts).forEach(function(k){var key=k.toLowerCase().replace(/\s+/g," ");(g[key]=g[key]||[]).push(k)});
  c.variants=Object.keys(g).filter(function(k){return g[k].length>1}).map(function(k){return g[k]})}
function numStats(c){
  var s=c.vals.slice().sort(function(a,b){return a-b}),n=s.length,sum=0;s.forEach(function(x){sum+=x});
  var mean=sum/n,ss=0,m3=0;s.forEach(function(x){ss+=(x-mean)*(x-mean)});var sd=n>1?Math.sqrt(ss/(n-1)):0;
  if(sd>0){var sp=Math.sqrt(ss/n);s.forEach(function(x){m3+=Math.pow((x-mean)/sp,3)})}
  var q1=quantile(s,.25),q3=quantile(s,.75),iqr=q3-q1,lo=q1-1.5*iqr,hi=q3+1.5*iqr,lo3=q1-3*iqr,hi3=q3+3*iqr;
  c.sorted=s;c.min=s[0];c.max=s[n-1];c.mean=mean;c.sd=sd;c.q1=q1;c.med=quantile(s,.5);c.q3=q3;c.skew=sd>0?m3/n:0;
  c.out=iqr>0?s.filter(function(x){return x<lo||x>hi}).length:0;c.far=iqr>0?s.filter(function(x){return x<lo3||x>hi3}).length:0;c.lo=lo;c.hi=hi;
  c.zeros=s.filter(function(x){return x===0}).length;
}
function findIssues(D){
  var out=[],add=function(sev,text,sub,col){out.push({sev:sev,text:text,sub:sub||"",col:col==null?-1:col})},pc=function(a,b){return b?Math.round(a/b*100):0};
  if(D.ragged)add("w",D.ragged+" rows have a different number of fields than the header","Short rows were padded with empty values and long rows cut, so a stray delimiter may be shifting data.");
  if(D.dup)add("w",D.dup+" exact duplicate "+(D.dup===1?"row":"rows")+" ("+pc(D.dup,D.nr)+"%)","Every field is identical to an earlier row. Check whether they are repeats of the same record before counting them twice.");
  D.cols.forEach(function(c){
    var nm="Column "+c.name;
    if(c.type==="empty"){add("w",c.name+" is empty","Every value is blank or a missing marker.",c.j);return}
    if(c.constant&&D.nr>1)add("n",c.name+" has one value only ("+firstKey(c)+")","It carries no information for comparing rows.",c.j);
    var mp=pc(c.missing,c.nr);if(c.missing>0&&mp>=5)add(mp>=30?"w":"n",c.name+": "+c.missing+" missing ("+mp+"%)",mp>=30?"A third or more is blank. Decide whether to drop the column, fill it or analyse only the rows that have it.":"Some values are blank or marked NA, null, N/A, -, ?.",c.j);
    else if(c.missing>0)add("n",c.name+": "+c.missing+" missing ("+pc(c.missing,c.nr)+"%)","",c.j);
    if(c.type==="num"&&c.badText)add("w",c.name+": "+c.badText+" non-numeric "+(c.badText===1?"value":"values")+" among numbers","Examples: "+examples(c,function(v){return isNaN(toNum(v,D.delim))}),c.j);
    if(c.type==="date"&&c.badText)add("w",c.name+": "+c.badText+" values do not look like dates","Examples: "+examples(c,function(v){return isNaN(toDate(v,"mdy"))}),c.j);
    if(c.type==="date"&&c.ambiguousDate)add("n",c.name+": day and month order is ambiguous","All dates like 03/04/2026 are read as month first. If yours are day first, the months are wrong.",c.j);
    if(c.type==="date"&&c.max>Date.now()+864e5)add("n",c.name+": dates after today","Latest is "+fmtDate(c.max)+".",c.j);
    if(c.pad>0)add("n",c.name+": "+c.pad+" values with spaces at the start or end","Padded values split one category in two and fail to match in joins.",c.j);
    if(c.variants&&c.variants.length)add("w",c.name+": same label written different ways","e.g. "+c.variants.slice(0,3).map(function(g){return g.map(function(x){return '"'+x+'"'}).join(" / ")}).join(", "),c.j);
    if(c.type==="num"&&c.far>0)add("w",c.name+": "+c.far+" far "+(c.far===1?"outlier":"outliers"),"More than three IQRs outside the middle half of the data. Largest "+fmt(c.max)+", median "+fmt(c.med)+".",c.j);
    else if(c.type==="num"&&c.out>0&&c.out/c.present>0.02)add("n",c.name+": "+c.out+" values outside 1.5 IQR ("+pc(c.out,c.present)+"%)","",c.j);
    if(c.type==="num"&&c.min<0&&/price|amount|qty|quantity|count|total|cost|salary|age|weight|height|distance/i.test(c.name))add("w",c.name+": negative values (lowest "+fmt(c.min)+")","A column with this name is usually not negative. Returns and refunds can be legitimate, so check.",c.j);
    if(c.type==="id"&&c.unique<c.present)add("w",c.name+" looks like an ID but repeats","",c.j);
    if(c.type==="text"&&c.unique>c.present*0.9)add("n",c.name+" is free text ("+c.unique+" different values)","Not summarised by counts.",c.j);
  });
  var rank={b:0,w:1,n:2};out.sort(function(a,b){return rank[a.sev]-rank[b.sev]});return out;
}
function firstKey(c){return Object.keys(c.counts)[0]}
function examples(c,test){var r=[];for(var k in c.counts){if(test(k)){r.push('"'+k+'"');if(r.length>=3)break}}return r.join(", ")}
function correlations(D){
  var nums=D.cols.filter(function(c){return c.type==="num"&&c.sd>0}),res=[];
  var vec=nums.map(function(c){return D.data.map(function(r){var v=r[c.j];return isMissing(v)?NaN:toNum(v,D.delim)})});
  for(var a=0;a<nums.length;a++)for(var b=a+1;b<nums.length;b++){
    var x=[],y=[];for(var i=0;i<D.nr;i++){var p=vec[a][i],q=vec[b][i];if(!isNaN(p)&&!isNaN(q)){x.push(p);y.push(q)}}
    if(x.length<10)continue;var r=pearson(x,y);if(!isNaN(r))res.push({a:nums[a],b:nums[b],r:r,n:x.length,x:x,y:y})}
  res.sort(function(p,q){return Math.abs(q.r)-Math.abs(p.r)});return res.slice(0,6);
}
function pearson(x,y){var n=x.length,mx=0,my=0,i;for(i=0;i<n;i++){mx+=x[i];my+=y[i]}mx/=n;my/=n;var sxy=0,sxx=0,syy=0;for(i=0;i<n;i++){sxy+=(x[i]-mx)*(y[i]-my);sxx+=(x[i]-mx)*(x[i]-mx);syy+=(y[i]-my)*(y[i]-my)}return sxy/Math.sqrt(sxx*syy)}

/* ---------- formatting ---------- */
function fmt(v){if(v==null||isNaN(v))return "–";var a=Math.abs(v);if(a>=1e6)return v.toLocaleString("en-US",{maximumFractionDigits:0});return v.toLocaleString("en-US",{maximumSignificantDigits:a<1?3:6})}
function fmtDate(t){return new Date(t).toISOString().slice(0,10)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
var TAG={num:"num",id:"id",date:"date",cat:"cat",text:"text",bool:"bool",empty:"–"};

/* ---------- render ---------- */
function show(){
  $("#start").hidden=true;$("#app").hidden=false;scrollTo(0,0);
  $("#fname").textContent=D.name;$("#fmeta").textContent=D.nr.toLocaleString("en-US")+" rows · "+D.nc+" columns";
  $("#title").textContent=D.name.replace(/\.(csv|tsv|txt)$/i,"");
  var mp=D.nr*D.nc?D.missingCells/(D.nr*D.nc)*100:0,w=D.issues.filter(function(i){return i.sev!=="n"}).length;
  $("#stats").innerHTML=stat("Rows",D.nr.toLocaleString("en-US"),D.ragged?D.ragged+" with a different field count":"all with the same field count")+stat("Columns",D.nc,D.cols.filter(function(c){return c.type==="num"}).length+" numeric, "+D.cols.filter(function(c){return c.type==="cat"||c.type==="bool"}).length+" categorical, "+D.cols.filter(function(c){return c.type==="date"}).length+" date")+stat("Missing cells",mp.toFixed(1)+"%",D.missingCells.toLocaleString("en-US")+" of "+(D.nr*D.nc).toLocaleString("en-US"))+stat("Duplicate rows",D.dup.toLocaleString("en-US"),D.dup?(D.dup/D.nr*100).toFixed(1)+"% of rows":"none found");
  $("#collist").innerHTML=D.cols.map(function(c){var bad=D.issues.some(function(i){return i.col===c.j&&i.sev!=="n"});return '<button class="col" type="button" data-j="'+c.j+'"><span class="tg">'+TAG[c.type]+'</span><span class="nm">'+esc(c.name)+'</span>'+(bad?'<span class="dot" title="Has something to check"></span>':"")+(c.missing?'<span class="ms num">'+Math.round(c.missing/c.nr*100)+'%</span>':"")+'</button>'}).join("");
  $("#chkn").textContent=D.issues.length?w+" to look at, "+(D.issues.length-w)+" notes":"";
  $("#issues").innerHTML=D.issues.length?D.issues.map(function(i){return '<li><span class="sev '+i.sev+'"></span><div class="tx">'+esc(i.text)+(i.sub?'<small>'+esc(i.sub)+'</small>':"")+'</div>'+(i.col>=0?'<button class="go" type="button" data-j="'+i.col+'">View</button>':"")+'</li>'}).join(""):'<li class="none">Nothing unusual found. Types are consistent, no duplicates, no gaps.</li>';
  pair=D.corr[0]||null;
  var firstBad=D.issues.find(function(i){return i.col>=0&&{num:1,cat:1,date:1,bool:1}[D.cols[i.col].type]});sel=firstBad?firstBad.col:0;
  renderCol();renderCorr();renderPreview();
  $("#cleanNote").textContent="Cleaned CSV: trims spaces, turns NA, null, N/A, - and ? into empty cells and removes exact duplicate rows ("+D.dup+" here). It changes nothing else, so outliers, labels and types are left for you to decide.";
}
function stat(l,v,d){return '<div class="stat"><span class="l">'+l+'</span><span class="v">'+v+'</span><span class="d">'+esc(d)+'</span></div>'}
function renderCol(){
  var c=D.cols[sel];document.querySelectorAll(".col").forEach(function(b){b.setAttribute("aria-current",+b.dataset.j===sel)});
  var rows=[["Values",c.present.toLocaleString("en-US")],["Missing",c.missing+(c.nr?" ("+(c.missing/c.nr*100).toFixed(1)+"%)":"")],["Distinct",c.unique.toLocaleString("en-US")]];
  if(c.type==="num"||c.type==="id"&&c.vals)rows=rows.concat([["Minimum",fmt(c.min)],["25th percentile",fmt(c.q1)],["Median",fmt(c.med)],["Mean",fmt(c.mean)],["75th percentile",fmt(c.q3)],["Maximum",fmt(c.max)],["Std. deviation",fmt(c.sd)],["Skew",c.skew.toFixed(2)],["Outside 1.5 IQR",c.out+""]]);
  if(c.type==="date")rows=rows.concat([["Earliest",fmtDate(c.min)],["Latest",fmtDate(c.max)],["Span",Math.round((c.max-c.min)/864e5).toLocaleString("en-US")+" days"]]);
  if(c.type==="text")rows.push(["Average length",c.avgLen.toFixed(0)+" characters"]);
  $("#colcard").innerHTML='<div class="ct-h"><h2 id="coltitle">'+esc(c.name)+'</h2><span class="tag">'+({num:"number",id:"identifier",date:"date",cat:"category",text:"free text",bool:"yes / no",empty:"empty"}[c.type])+'</span></div><div class="cbody"><div><div class="plot" id="cplot"></div><p class="readout mono" id="cread"></p></div><dl>'+rows.map(function(r){return"<dt>"+r[0]+"</dt><dd>"+r[1]+"</dd>"}).join("")+"</dl></div>";
  var el=$("#cplot");
  if(c.type==="num")hist(el,c);else if(c.type==="date")timeline(el,c);else if(c.type==="cat"||c.type==="bool")bars(el,c);else el.innerHTML='<p class="muted" style="padding-top:8px">'+(c.type==="empty"?"No values to show.":"Nothing to plot for this kind of column.")+"</p>";
}
function svgOpen(W,H){return '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Distribution chart">'}
function hist(el,c){
  var W=el.clientWidth||600,H=240,m={l:36,r:4,t:8,b:24},s=c.sorted,n=s.length,range=c.max-c.min;
  var bins;if(range===0)bins=1;else{var iqr=c.q3-c.q1,h=iqr>0?2*iqr*Math.pow(n,-1/3):range/10;bins=Math.min(40,Math.max(8,Math.ceil(range/h)));if(c.int&&range<=40)bins=range+1}
  var bw=range===0?1:(c.int&&range<=40?1:range/bins),cnt=new Array(bins).fill(0);
  s.forEach(function(x){var i=range===0?0:Math.min(bins-1,Math.floor((x-c.min)/bw));cnt[i]++});
  var mx=Math.max.apply(null,cnt),step=niceStep(mx),top=Math.ceil(mx/step)*step,iw=W-m.l-m.r,ih=H-m.t-m.b,bwp=iw/bins;
  var sx=function(v){return m.l+(range===0?.5*iw:(v-c.min)/(range+(c.int&&range<=40?1:0))*iw)},sy=function(v){return m.t+ih-v/top*ih};
  var o=svgOpen(W,H);for(var v=0;v<=top;v+=step)o+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+sy(v)+'" y2="'+sy(v)+'" stroke="var(--line)"/><text x="'+(m.l-6)+'" y="'+(sy(v)+4)+'" text-anchor="end">'+v+'</text>';
  cnt.forEach(function(k,i){if(k)o+='<rect x="'+(m.l+i*bwp+1)+'" y="'+sy(k)+'" width="'+Math.max(bwp-2,1)+'" height="'+(ih*k/top)+'" rx="2" fill="'+(c.out&&(c.min+i*bw>c.hi||c.min+(i+1)*bw<c.lo)?"var(--warn)":"var(--bar)")+'"/>'});
  var mp=sx(c.med+(c.int&&range<=40?.5:0));o+='<line x1="'+mp+'" x2="'+mp+'" y1="'+m.t+'" y2="'+(H-m.b)+'" stroke="var(--acc)" stroke-width="2"/><text x="'+(mp+6)+'" y="'+(m.t+10)+'" style="fill:var(--acc)">median '+fmt(c.med)+'</text>';
  o+='<text x="'+m.l+'" y="'+(H-6)+'">'+fmt(c.min)+'</text><text x="'+(W-m.r)+'" y="'+(H-6)+'" text-anchor="end">'+fmt(c.max)+'</text><rect id="hit" x="'+m.l+'" y="0" width="'+iw+'" height="'+H+'" fill="transparent"/></svg>';
  el.innerHTML=o;hover(el,function(px){var i=Math.floor((px-m.l)/bwp);if(i<0||i>=bins)return"";var a=c.min+i*bw,b=a+bw;return(c.int&&range<=40?fmt(a):fmt(a)+" to "+fmt(b))+": "+cnt[i]+(cnt[i]===1?" value":" values")},W);
  $("#cread").textContent=c.out?c.out+" values outside the usual range are tinted":"";
}
function niceStep(mx){var s=[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000,100000,200000,500000,1e6];return s.find(function(x){return mx/x<=4})||1e7}
function bars(el,c){
  var it=Object.keys(c.counts).map(function(k){return[k,c.counts[k]]}).sort(function(a,b){return b[1]-a[1]}),top=it.slice(0,10),rest=it.slice(10).reduce(function(t,x){return t+x[1]},0);
  if(rest)top.push(["Other ("+(it.length-10)+")",rest]);
  var W=el.clientWidth||600,rh=24,H=Math.max(top.length*rh+4,60),mx=top[0][1],lw=Math.min(160,W*.32),o=svgOpen(W,H);
  top.forEach(function(x,i){var y=i*rh+2,w=(W-lw-60)*x[1]/mx;o+='<text x="'+(lw-8)+'" y="'+(y+14)+'" text-anchor="end" style="fill:var(--t2);font-family:system-ui,sans-serif;font-size:12px">'+esc(x[0].length>22?x[0].slice(0,21)+"…":x[0])+'</text><rect x="'+lw+'" y="'+(y+4)+'" width="'+Math.max(w,2)+'" height="12" rx="2" fill="'+(i===0?"var(--acc)":"var(--bar)")+'"/><text x="'+(lw+Math.max(w,2)+6)+'" y="'+(y+14)+'">'+x[1].toLocaleString("en-US")+" · "+Math.round(x[1]/c.present*100)+'%</text>'});
  el.style.height=H+"px";el.innerHTML=o+"</svg>";
}
function timeline(el,c){
  var span=(c.max-c.min)/864e5,unit=span>900?"year":span>120?"month":"day",key=function(t){var d=new Date(t).toISOString();return unit==="year"?d.slice(0,4):unit==="month"?d.slice(0,7):d.slice(0,10)},cnt={},order=[];
  c.dates.forEach(function(t){var k=key(t);if(!cnt[k]){cnt[k]=0;order.push(k)}cnt[k]++});
  var W=el.clientWidth||600,H=240,m={l:36,r:4,t:8,b:24},mx=Math.max.apply(null,order.map(function(k){return cnt[k]})),step=niceStep(mx),top=Math.ceil(mx/step)*step,ih=H-m.t-m.b,iw=W-m.l-m.r,bw=iw/order.length,o=svgOpen(W,H);
  for(var v=0;v<=top;v+=step)o+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+(m.t+ih-v/top*ih)+'" y2="'+(m.t+ih-v/top*ih)+'" stroke="var(--line)"/><text x="'+(m.l-6)+'" y="'+(m.t+ih-v/top*ih+4)+'" text-anchor="end">'+v+'</text>';
  order.forEach(function(k,i){var h=ih*cnt[k]/top;o+='<rect x="'+(m.l+i*bw+Math.min(1,bw*.2))+'" y="'+(m.t+ih-h)+'" width="'+Math.max(bw-Math.min(2,bw*.4),1)+'" height="'+h+'" rx="'+Math.min(2,bw/2)+'" fill="var(--bar)"/>'});
  o+='<text x="'+m.l+'" y="'+(H-6)+'">'+order[0]+'</text><text x="'+(W-m.r)+'" y="'+(H-6)+'" text-anchor="end">'+order[order.length-1]+'</text><rect id="hit" x="'+m.l+'" y="0" width="'+iw+'" height="'+H+'" fill="transparent"/></svg>';
  el.innerHTML=o;hover(el,function(px){var i=Math.floor((px-m.l)/bw);return i<0||i>=order.length?"":order[i]+": "+cnt[order[i]]+" rows"},W);
  $("#cread").textContent="Rows per "+unit;
}
function hover(el,f,W){var h=el.querySelector("#hit"),r=$("#cread");if(!h)return;h.addEventListener("mousemove",function(e){var b=el.getBoundingClientRect();r.textContent=f((e.clientX-b.left)*W/b.width)});h.addEventListener("mouseleave",function(){r.textContent=""})}
function renderCorr(){
  var el=$("#corr");
  if(!D.corr.length){el.innerHTML='<p class="muted" style="padding-top:8px">Needs two numeric columns with at least ten rows in common.</p>';$("#scatter").innerHTML="";return}
  el.innerHTML=D.corr.map(function(p,i){return '<button class="pair" type="button" data-i="'+i+'" aria-current="'+(D.corr[i]===pair)+'"><span>'+esc(p.a.name)+" and "+esc(p.b.name)+'</span><span class="num">'+(p.r>0?"+":"−")+Math.abs(p.r).toFixed(2)+'</span></button>'}).join("")+'<p class="muted" style="font-size:12px;line-height:16px;margin-top:12px">Pearson r on rows where both have a value. A strong pair is a lead to check, not an explanation.</p>';
  scatter();
}
function scatter(){
  var el=$("#scatter");if(!pair)return;var W=el.clientWidth||520,H=240,m={l:44,r:8,t:24,b:28},x=pair.x,y=pair.y,n=x.length,st=Math.max(1,Math.ceil(n/1500));
  var xa=Math.min.apply(null,x),xb=Math.max.apply(null,x),ya=Math.min.apply(null,y),yb=Math.max.apply(null,y),dx=xb-xa||1,dy=yb-ya||1;
  var sx=function(v){return m.l+(v-xa)/dx*(W-m.l-m.r)},sy=function(v){return H-m.b-(v-ya)/dy*(H-m.t-m.b)};
  var o=svgOpen(W,H)+'<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+(H-m.b)+'" y2="'+(H-m.b)+'" stroke="var(--line)"/><line x1="'+m.l+'" x2="'+m.l+'" y1="'+m.t+'" y2="'+(H-m.b)+'" stroke="var(--line)"/>';
  for(var i=0;i<n;i+=st)o+='<circle cx="'+sx(x[i]).toFixed(1)+'" cy="'+sy(y[i]).toFixed(1)+'" r="2.5" fill="var(--acc)" fill-opacity=".45"/>';
  o+='<text x="'+m.l+'" y="'+(H-10)+'">'+fmt(xa)+'</text><text x="'+(W-m.r)+'" y="'+(H-10)+'" text-anchor="end">'+fmt(xb)+'</text><text x="'+(W/2)+'" y="'+(H-2)+'" text-anchor="middle" style="fill:var(--t2)">'+esc(pair.a.name)+'</text><text x="'+(m.l-6)+'" y="'+(H-m.b)+'" text-anchor="end">'+fmt(ya)+'</text><text x="'+(m.l-6)+'" y="'+(m.t+4)+'" text-anchor="end">'+fmt(yb)+'</text><text x="'+m.l+'" y="10" style="fill:var(--t2)">'+esc(pair.b.name)+'</text></svg>';
  el.innerHTML=o;
}
function renderPreview(){
  var rows=D.data.slice(0,12);
  $("#preview").innerHTML="<table><thead><tr>"+D.header.map(function(h){return"<th>"+esc(h)+"</th>"}).join("")+"</tr></thead><tbody>"+rows.map(function(r){return"<tr>"+r.map(function(v,j){var na=isMissing(v);return'<td class="'+(na?"na ":"")+(D.cols[j].type==="num"?"n":"")+'">'+(na?"–":esc(v))+"</td>"}).join("")+"</tr>"}).join("")+"</tbody></table>";
}

/* ---------- actions ---------- */
function summary(){
  var L=["# "+D.name,"","- "+D.nr+" rows, "+D.nc+" columns, "+(D.missingCells/(D.nr*D.nc)*100).toFixed(1)+"% missing cells, "+D.dup+" duplicate rows","","## Columns",""];
  D.cols.forEach(function(c){L.push("- "+c.name+" ("+TAG[c.type]+")"+", "+c.missing+" missing"+(c.type==="num"?", median "+fmt(c.med)+", range "+fmt(c.min)+" to "+fmt(c.max):"")+(c.type==="cat"?", "+c.unique+" distinct":""))});
  L.push("","## Things to check","");D.issues.forEach(function(i){L.push("- "+i.text)});if(!D.issues.length)L.push("- Nothing unusual found");return L.join("\n")}
function cleaned(){
  var seen={},out=[D.header];
  D.data.forEach(function(r){var row=r.map(function(v){return isMissing(v)?"":v.trim()}),k=row.join("\u0001");if(seen[k])return;seen[k]=1;out.push(row)});
  return out.map(function(r){return r.map(function(c){return /[",\n;\t]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(",")}).join("\n")}
function download(name,text,type){var a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:type}));a.download=name;document.body.appendChild(a);a.click();a.remove()}
function toast(t){var e=document.createElement("div");e.className="toast";e.textContent=t;document.body.appendChild(e);setTimeout(function(){e.remove()},2500)}
function load(text,name){
  var err=$("#startErr");err.textContent="";
  try{var d=detectDelim(text),rows=parseCSV(text,d);if(rows.length<2||rows[0].length<1)throw new Error("There are fewer than two rows, so there is nothing to profile.");rows.delim=d;D=profile(rows,name);window.Loupe.D=D;show()}
  catch(e){err.textContent="Could not read this file. "+e.message}
}
function readFile(f){if(f.size>30e6){$("#startErr").textContent="This file is over 30 MB. Try a sample of its rows.";return}var r=new FileReader();r.onload=function(){load(String(r.result),f.name)};r.readAsText(f)}

/* sample data with planted problems, made up */
function sample(){
  var s=11,rnd=function(){s=(s*16807)%2147483647;return s/2147483647},pick=function(a){return a[Math.floor(rnd()*a.length)]};
  var cities=["Hangzhou","Shanghai","Beijing","Shenzhen","Chengdu"],cats={Books:[18,90],Snacks:[4,30],Electronics:[60,420],Clothing:[30,260],Stationery:[3,40]},ck=Object.keys(cats),L=["order_id,order_date,city,category,quantity,unit_price,discount_pct,paid,note"],rows=[];
  for(var i=0;i<380;i++){var d=new Date(Date.UTC(2026,8,1)+Math.floor(rnd()*92)*864e5),cat=pick(ck),r=cats[cat],city=pick(cities);
    if(rnd()<.04)city=city.toLowerCase();else if(rnd()<.03)city=" "+city;
    var price=(r[0]+rnd()*rnd()*(r[1]-r[0])).toFixed(2),q=1+Math.floor(rnd()*rnd()*5);
    var disc=rnd()<.25?"":String(Math.floor(rnd()*4)*5);
    rows.push([1001+i,d.toISOString().slice(0,10),city,cat,q,price,disc,rnd()<.9?"yes":"no",rnd()<.07?"gift wrap please":""])}
  rows[40][4]=-1;rows[77][5]="9999.00";rows[150][1]="2027-03-14";rows[200][6]="n/a";rows[260][5]="abc";
  for(var k=0;k<6;k++)rows.push(rows[30+k*20].slice());
  return L.concat(rows.map(function(r){return r.join(",")})).join("\n");
}

/* ---------- wiring ---------- */
var drop=$("#drop");
$("#file").addEventListener("change",function(e){if(e.target.files[0])readFile(e.target.files[0])});
drop.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();$("#file").click()}});
["dragenter","dragover"].forEach(function(ev){document.addEventListener(ev,function(e){e.preventDefault();drop.classList.add("over")})});
["dragleave","drop"].forEach(function(ev){document.addEventListener(ev,function(e){e.preventDefault();drop.classList.remove("over")})});
document.addEventListener("drop",function(e){var f=e.dataTransfer&&e.dataTransfer.files[0];if(f)readFile(f)});
document.addEventListener("paste",function(e){var t=e.clipboardData&&e.clipboardData.getData("text");if(t&&t.indexOf("\n")>0&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName))load(t,"pasted.csv")});
$("#sample").onclick=function(){load(sample(),"sample-orders.csv")};
$("#again").onclick=function(){$("#app").hidden=true;$("#start").hidden=false;$("#file").value=""};
$("#collist").addEventListener("click",function(e){var b=e.target.closest(".col");if(b){sel=+b.dataset.j;renderCol()}});
$("#issues").addEventListener("click",function(e){var b=e.target.closest(".go");if(b){sel=+b.dataset.j;renderCol();$("#colcard").scrollIntoView({behavior:"smooth",block:"start"})}});
$("#corr").addEventListener("click",function(e){var b=e.target.closest(".pair");if(b){pair=D.corr[+b.dataset.i];renderCorr()}});
$("#copy").onclick=function(){var t=summary();(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){toast("Summary copied")},function(){download("summary.md",t,"text/markdown")})};
$("#clean").onclick=function(){download(D.name.replace(/\.[^.]+$/,"")+"-cleaned.csv",cleaned(),"text/csv")};
var rz;addEventListener("resize",function(){clearTimeout(rz);rz=setTimeout(function(){if(D&&!$("#app").hidden){renderCol();renderCorr()}},120)});
window.Loupe={parseCSV:parseCSV,detectDelim:detectDelim,profile:profile,cleaned:cleaned,D:null};
})();
