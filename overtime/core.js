/* Pure overtime calculations and legacy workbook parser. No DOM / network. */
(function(root){
'use strict';
const BUILDINGS=['GD4','GD6','GD7'], SHIFTS=[1,2,3];
const CATEGORIES=['Manpower Replacement','Production Demand','Production Preparation','Production Closing','Stock Opname','Machine Breakdown','Trial & Project','Administration','Cleaning & Sanitation','Others'];
const clean=v=>v==null?'':String(v).replace(/\u00a0/g,' ').trim().replace(/\s+/g,' ');
const daystr=d=>d.toISOString().slice(0,10);
function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function date(y,m,d){if(!Number.isInteger(y)||y<1900||y>9999||m<1||m>12||d<1||d>31)return '';let s=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;let x=new Date(s+'T00:00:00Z');return !isNaN(x)&&daystr(x)===s?s:'';}
function addDays(s,n){let d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return daystr(d);}
function cutoff(t=today()){let [y,m,d]=t.split('-').map(Number);return date(y-1,m,d)||date(y-1,m,d-1);}
function daysBetween(a,b){return Math.round((Date.parse(b)-Date.parse(a))/86400000);}
function dates(a,b){let arr=[];for(let s=a;s<=b;s=addDays(s,1)){arr.push(s);if(arr.length>370)break;}return arr;}
function period(mode,anchor,t=today()){
 if(!date(...anchor.split('-').map(Number)))throw Error('Tanggal filter tidak valid');
 const [y,m]=anchor.split('-').map(Number);let from=anchor,to=anchor;
 if(mode==='weekly'){from=addDays(anchor,-new Date(anchor+'T00:00:00Z').getUTCDay());to=addDays(from,6);}
 if(mode==='monthly'){from=date(y,m,1);to=addDays(m===12?date(y+1,1,1):date(y,m+1,1),-1);}
 if(mode==='ytd'){from=date(y,1,1);to=date(y,12,31);}
 const requestedFrom=from,requestedTo=to;from=from<cutoff(t)?cutoff(t):from;to=to>t?t:to;
 return {from,to,requestedFrom,requestedTo,truncated:from!==requestedFrom,empty:from>to};
}
function parseDate(v, date1904=false){
 if(v instanceof Date)return {date:isNaN(v)?'':daystr(v),native:true};
 if(typeof v==='number'&&Number.isFinite(v)&&v>=1&&v<100000){let base=date1904?'1904-01-01':v<60?'1899-12-31':'1899-12-30';let s=addDays(base,Math.floor(v));return {date:s,native:true};}
 let s=clean(v);let a=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/);if(a)return {date:date(+a[1],+a[2],+a[3]),native:false};
 a=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);if(a)return {date:date(+a[3],+a[2],+a[1]),native:false};
 a=s.match(/^(\d{2})(\d{2})\/(\d{4})$/);return {date:'',native:false,suggestion:a?date(+a[3],+a[2],+a[1]):''};
}
function swapped(s){if(!s)return '';let [y,m,d]=s.split('-').map(Number);return m!==d?date(y,d,m):'';}
function spklDate(s){let m=clean(s).match(/^(\d{2})(\d{2})(\d{2})\d{3,}$/);return m?date(2000+ +m[1],+m[2],+m[3]):'';}
function num(v){if(typeof v==='number')return Number.isFinite(v)?v:null;let s=clean(v).replace(',','.');return /^\d+(?:\.\d+)?$/.test(s)&&Number.isFinite(+s)?+s:null;}
function nik(v){return clean(v).replace(/^['`]/,'').replace(/\s/g,'').replace(/\.0$/,'');}
function building(v){let s=clean(v).toUpperCase().replace(/[.\s_-]/g,'');let m=s.match(/^(?:GD|GEDUNG)?([467])$/);return m?'GD'+m[1]:'UNKNOWN';}
function shift(v){let s=clean(v);let m=s.match(/shift\s*([123])/i)||s.match(/^([123])$/);return m?+m[1]:0;}
function timePart(h,m){h=+h;m=+(m||0);return Number.isInteger(h)&&Number.isInteger(m)&&h>=0&&h<=24&&m>=0&&m<60&&(h!==24||m===0)?(h%24)*60+m:null;}
const hhmm=n=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
function timeRange(v){let s=clean(v).replace(/[–—−]/g,'-').replace(/\s+/g,'');let m=s.match(/^(\d{1,2})(?:[.:](\d{1,2}))?(?:-|s\/d|sd|sampai|to)(\d{1,2})(?:[.:](\d{1,2}))?$/i);if(!m)return null;let a=timePart(m[1],m[2]),b=timePart(m[3],m[4]);if(a===null||b===null||a===b)return null;return {key:hhmm(a)+'-'+hhmm(b),gross:((b-a+1440)%1440)/60};}
function category(reason){let s=clean(reason).toLowerCase();if(/back\s*up|backup|pengganti|tidak hadir|resign|person[ei]l|\bizin\b|\bsakit\b|manpower/.test(s))return CATEGORIES[0];if(/\bso\b|stock\s*opname|stok\s*opname/.test(s))return CATEGORIES[4];if(/breakdown|kerusakan|trouble|repair|perbaikan mesin/.test(s))return CATEGORIES[5];if(/trial|project|proyek/.test(s))return CATEGORIES[6];if(/cleaning|sanitasi|sanitation|pembersihan/.test(s))return CATEGORIES[8];if(/persiapan|start\s*up|setup|set up/.test(s))return CATEGORIES[2];if(/closing|penutupan|akhir shift|menyelesaikan produksi/.test(s))return CATEGORIES[3];if(/administrasi|report|monitoring|\bsap\b|input/.test(s))return CATEGORIES[7];if(/planning|ppic|running|produksi|output|target/.test(s))return CATEGORIES[1];return CATEGORIES[9];}
function sessionKey(r){return [r.ot_date,r.nik,r.time_key].join('|');}
function exactKey(r){return JSON.stringify([r.ot_date,r.nik,r.employee_name.toLowerCase(),r.building,r.shift,r.position.toLowerCase(),r.grade,r.work_schedule.toLowerCase(),r.time_key,r.hours,r.spkl,r.reason.toLowerCase()]);}
function validate(r,t=today()){
 let errors=[],warnings=[];if(!/^\d{4,20}$/.test(r.nik))errors.push('NIK tidak valid');if(!r.employee_name)errors.push('Nama kosong');
 if(!r.ot_date||!date(...String(r.ot_date).split('-').map(Number)))errors.push('Tanggal tidak valid');else if(r.ot_date>t)errors.push('Tanggal di masa depan');else if(r.ot_date<cutoff(t))errors.push('Di luar retensi 12 bulan');
 if(typeof r.hours!=='number'||!Number.isFinite(r.hours)||r.hours<0||r.hours>1000)errors.push('Kolom J tidak valid');
 let tr=timeRange(r.ot_time);if(!tr)errors.push('Rentang jam lembur tidak valid');else{r.time_key=tr.key;if(r.hours>tr.gross*3+0.01)warnings.push('Jam J jauh di atas durasi bruto; verifikasi admin (nilai J tidak diubah)');}
 if(!r.spkl)warnings.push('Nomor SPKL kosong');if(r.building==='UNKNOWN')warnings.push('Gedung belum diketahui');if(!r.shift)warnings.push('Shift belum diketahui');if(!r.reason)warnings.push('Alasan kosong');return {errors,warnings};
}
// Read explicit merges only; never forward-fill an ordinary blank SPKL.
function parseSheet(ws,XLSX,t=today(),date1904=false){
 const ref=XLSX.utils.decode_range(ws['!ref']||'A1:M1');if(ref.e.r>100000)throw Error('Dimensi baris terlalu besar; simpan file dengan area data yang wajar.');
 const cell=(r,c)=>ws[XLSX.utils.encode_cell({r,c})]?.v;
 const header=r=>/nik/i.test(clean(cell(r,2)))&&/jumlah\s*jam\s*lembur/i.test(clean(cell(r,9)))&&/tgl|tanggal/i.test(clean(cell(r,6)));
 let mergedK=new Map();for(const m of ws['!merges']||[]){if(m.s.c===10&&m.e.c===10&&m.e.r>m.s.r){const value=cell(m.s.r,10);for(let r=m.s.r+1;r<=m.e.r;r++)mergedK.set(r,value);}}
 let out=[],heads=0,skipped=0,group=0,seenHeader=false;
 for(let i=0;i<=ref.e.r;i++){if(header(i)){heads++;group++;seenHeader=true;continue;}if(!seenHeader)continue;let name=clean(cell(i,1)),id=nik(cell(i,2)),dept=clean(cell(i,3));if(!name&&!id&&!/^production$/i.test(dept)){skipped++;continue;}if(!/^production(?:\s+bojonegoro)?$/i.test(dept)){if(!/^\d{4,20}$/.test(id)||(!clean(cell(i,6))&&!clean(cell(i,9)))){skipped++;continue;}}
 const rawDate=cell(i,6),d=parseDate(rawDate,date1904),spkl=clean(cell(i,10)||mergedK.get(i)).replace(/\s/g,'');let r={source_row:i+1,ot_date:d.date,nik:id,employee_name:name,department:'Production',position:clean(cell(i,4)),grade:clean(cell(i,5)).replace(/^`/,''),building:building(cell(i,12)),shift:shift(cell(i,7)),work_schedule:clean(cell(i,7)),ot_time:clean(cell(i,8)),time_key:'',hours:num(cell(i,9)),spkl,reason:clean(cell(i,11)),category:category(cell(i,11)),status:'submitted',source:'excel'};
 let meta={r,rawDate:rawDate instanceof Date?daystr(rawDate):String(rawDate??''),native:d.native,suggested:d.suggestion||'',group,review:false,reviewNote:'',accepted:false,excluded:false,duplicate:false,conflict:false,errors:[],warnings:[]};
 if(!/^production(?:\s+bojonegoro)?$/i.test(dept)){meta.review=true;meta.reviewNote='Departemen tidak cocok dengan scope Production';}
 out.push(meta);
 }
 if(!heads)throw Error('Header NIK / Tgl Lembur / Jumlah Jam Lembur tidak ditemukan. Gunakan sheet rekap SPKL asli.');
 // Check native date against SPKL prefix (submission date is only a clue, not authoritative).
 const groupHints=new Map();for(const x of out){let sd=spklDate(x.r.spkl),d=x.r.ot_date,sw=swapped(d);if(sd&&d&&Math.abs(daysBetween(d,sd))<=7){if(!groupHints.has(x.group))groupHints.set(x.group,new Set());groupHints.get(x.group).add(d);}else if(sd&&sw&&Math.abs(daysBetween(d,sd))>14&&Math.abs(daysBetween(sw,sd))<=7){if(!groupHints.has(x.group))groupHints.set(x.group,new Set());groupHints.get(x.group).add(sw);}}
 for(const x of out){let d=x.r.ot_date,sw=swapped(d),sd=spklDate(x.r.spkl),hints=groupHints.get(x.group);if(d&&sw&&((sd&&Math.abs(daysBetween(d,sd))>14&&Math.abs(daysBetween(sw,sd))<=7)||(x.native&&hints?.size===1&&hints.has(sw)&&!hints.has(d)))){x.review=true;x.suggested=sw;x.reviewNote='Kemungkinan hari/bulan tertukar; cek tanggal asli (petunjuk SPKL/blok)';}else if(d&&sd&&Math.abs(daysBetween(d,sd))>45){x.review=true;x.reviewNote='Tanggal sangat berbeda dari petunjuk nomor SPKL; periksa manual';}if(d&&d>t&&sw&&sw<=t&&sw>=cutoff(t)&&!x.suggested){x.review=true;x.suggested=sw;x.reviewNote='Tanggal masa depan; kemungkinan hari/bulan tertukar';}}
 return {rows:out,heads,skipped,merged:mergedK.size};
}
function evaluate(rows,t=today()){
 let exact=new Map(),sessions=new Map();for(const x of rows){x.duplicate=false;x.conflict=false;let v=validate(x.r,t);x.errors=v.errors;x.warnings=v.warnings;if(x.excluded||x.errors.length||(x.review&&!x.accepted))continue;let e=exactKey(x.r);if(exact.has(e)){x.duplicate=true;continue;}exact.set(e,x);let k=sessionKey(x.r);if(!sessions.has(k))sessions.set(k,[]);sessions.get(k).push(x);}
 for(const group of sessions.values())if(group.length>1)for(const x of group)x.conflict=true;
 const ready=rows.filter(x=>!x.excluded&&!x.duplicate&&!x.conflict&&!x.errors.length&&(!x.review||x.accepted));return {ready,invalid:rows.filter(x=>!x.excluded&&x.errors.length&&!x.errors.every(e=>e==='Di luar retensi 12 bulan')),old:rows.filter(x=>!x.excluded&&x.errors.length===1&&x.errors[0]==='Di luar retensi 12 bulan'),review:rows.filter(x=>!x.excluded&&x.review&&!x.accepted),duplicates:rows.filter(x=>x.duplicate),conflicts:rows.filter(x=>x.conflict),excluded:rows.filter(x=>x.excluded),warnings:ready.filter(x=>x.warnings.length)};
}
function selected(r,bs,ss){return (bs.length===3||bs.includes(r.building))&&(ss.length===3||ss.includes(+r.shift));}
function aggregate(records,manpower,from,to,bs=BUILDINGS,ss=SHIFTS,targets=[]){
 if(from>to||!bs.length||!ss.length)return {hours:0,normal:0,ratio:null,coverage:0,expected:0,complete:false,target:null,employees:0,records:[],unknown:0,unknownShift:0,closed:0,days:0};
 const range=dates(from,to),rs=records.filter(r=>r.ot_date>=from&&r.ot_date<=to&&r.status!=='cancelled'&&selected(r,bs,ss));let expected=range.length*bs.length*ss.length;
 const map=new Map();for(const m of manpower)if(m.work_date>=from&&m.work_date<=to&&bs.includes(m.building)&&ss.includes(+m.shift))map.set([m.work_date,m.building,m.shift].join('|'),m);
 let normal=0,closed=0,coverage=0;for(const d of range)for(const b of bs)for(const s of ss){let m=map.get([d,b,s].join('|'));if(m&&m.normal_hours!==null&&Number.isFinite(+m.normal_hours)&&+m.normal_hours>=0){normal+=+m.normal_hours;coverage++;if(m.spkl_complete===true)closed++;}}
 const hours=rs.reduce((a,r)=>a+ +r.hours,0),complete=coverage===expected;
 function targetAt(b,d){let x=targets.filter(t=>t.building===b&&t.effective_from<=d).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];return x?+x.target_percent:null;}
 let wt=0,tw=0,hasTarget=true;if(complete&&normal>0&&ss.length===3){for(const d of range){if(bs.length===3){let n=[...map.values()].filter(m=>m.work_date===d).reduce((s,m)=>s+ +m.normal_hours,0);if(n){let t=targetAt('PLANT',d);if(t===null){hasTarget=false;break;}wt+=n*t;tw+=n;}}else for(const b of bs){let n=[...map.values()].filter(m=>m.work_date===d&&m.building===b).reduce((s,m)=>s+ +m.normal_hours,0);if(n){let t=targetAt(b,d);if(t===null){hasTarget=false;break;}wt+=n*t;tw+=n;}}}}else hasTarget=false;
 return {hours,normal,ratio:complete&&normal>0?hours/normal*100:null,coverage,expected,complete,target:hasTarget&&tw>0?wt/tw:null,employees:new Set(rs.map(r=>r.nik)).size,records:rs,unknown:rs.filter(r=>r.building==='UNKNOWN').reduce((a,r)=>a+ +r.hours,0),unknownShift:rs.filter(r=>!+r.shift).reduce((a,r)=>a+ +r.hours,0),closed,days:range.length};
}
const api={BUILDINGS,SHIFTS,CATEGORIES,clean,today,date,addDays,cutoff,daysBetween,dates,period,parseDate,swapped,spklDate,num,nik,building,shift,timeRange,category,sessionKey,exactKey,validate,parseSheet,evaluate,aggregate};root.OTCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
