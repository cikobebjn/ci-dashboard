/* CIKOBE V5 - parser report WhatsApp + editable import preview.
   Parser never writes data; submission is a separate confirmed action. */
(function(root){
'use strict';
const clean=s=>String(s??'').replace(/^[^\p{L}\p{N}]+/u,'').replace(/[*_]/g,'').trim();
const norm=s=>String(s??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
const months={januari:1,january:1,jan:1,februari:2,february:2,feb:2,maret:3,march:3,mar:3,april:4,apr:4,mei:5,may:5,juni:6,june:6,jun:6,juli:7,july:7,jul:7,agustus:8,august:8,agu:8,aug:8,september:9,sep:9,oktober:10,october:10,okt:10,oct:10,november:11,nov:11,desember:12,december:12,des:12,dec:12};
const days=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const round3=n=>Math.round((n+Number.EPSILON)*1000)/1000;
function parseNum(raw,{count=false}={}){
 let s=String(raw??'').trim().replace(/\s/g,'');
 if(!s||!/^\d+(?:[.,]\d+)*$/.test(s))return null;
 if(count&&/^\d{1,3}(?:[.,]\d{3})+$/.test(s))s=s.replace(/[.,]/g,'');
 else if(s.includes(',')&&s.includes('.')){
  const sep=s.lastIndexOf(',')>s.lastIndexOf('.')?',':'.';s=s.split(sep==='.'?',':'.').join('').replace(sep,'.');
 }else if((s.match(/[.,]/g)||[]).length>1)s=s.replace(/[.,]/g,'');
 else s=s.replace(',','.');
 const n=Number(s);return Number.isFinite(n)&&n>=0?n:null;
}
function dateInfo(text){
 const d=text.match(/\b(?:(minggu|senin|selasa|rabu|kamis|jumat|jum['’]at|sabtu)\s*,?\s*)?(\d{1,2})\s+([a-z]+)\s+(20\d{2})\b/i);
 let iso='',written='',actual='';
 if(d&&months[d[3].toLowerCase()]){
  const day=+d[2],mo=months[d[3].toLowerCase()],yr=+d[4];const dt=new Date(Date.UTC(yr,mo-1,day));
  if(dt.getUTCDate()===day&&dt.getUTCMonth()===mo-1){iso=dt.toISOString().slice(0,10);actual=days[dt.getUTCDay()];}
  written=d[1]||'';
 }else{
  const n=text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if(n){const day=+n[1],mo=+n[2],yr=+n[3],dt=new Date(Date.UTC(yr,mo-1,day));
   if(dt.getUTCDate()===day&&dt.getUTCMonth()===mo-1){iso=dt.toISOString().slice(0,10);actual=days[dt.getUTCDay()];}}
 }
 return {iso,written,actual,mismatch:!!written&&!!actual&&norm(written)!==norm(actual)};
}
function packPcs(s){
 const candidates=[...String(s??'').matchAll(/\(([^()]*(?:PCS?|PC)\s*)\)/gi)];
 for(const m of candidates){
  const terms=m[1].replace(/\s/g,'').toUpperCase().split(/[X×]/);
  if(terms.length&&terms.every(t=>/^\d+(?:PCS?|PC|RCG|PAC|PACK|BOX|BAL|CTN)$/.test(t))){
   const ns=terms.map(t=>Number(t.match(/^\d+/)[0]));const p=ns.reduce((a,b)=>a*b,1);
   if(Number.isSafeInteger(p)&&p>0)return p;
  }
 }
 return null;
}
function skuPattern(s){
 const raw=String(s??'').toUpperCase();const level=raw.match(/\bLV\s*0*(\d+)/i),weight=raw.match(/@\s*(\d+(?:[.,]\d+)?)\s*G(?:R|RAM)?\b/i);
 let family=(raw.match(/MAKARONI|MACARONI|MI\s*KRISPI|UBI|CAKAR\s*NAGA|KULIT\s*PANGSIT|BIG\s*PUFF|NORI|NOODLES|MI\s*BONCABE/i)||[])[0]||'';
 family=norm(family).replace('macaroni','makaroni');
 return {family,level:level?Number(level[1]):null,grams:weight?parseNum(weight[1]):null,pcs:packPcs(raw)};
}
function suggestSku(source,materials){
 const eligible=materials.filter(m=>Number(m.stdRoll)>0&&Number(m.beratRoll)>0);
 const direct=eligible.find(m=>String(source).includes(m.kode));if(direct)return {code:direct.kode,reason:'Kode material ditemukan dalam laporan.',candidates:[direct.kode]};
 const p=skuPattern(source);
 const candidates=eligible.map(m=>{
  const q=skuPattern(m.sku);
  const sameFamily=p.family&&p.family===q.family;
  if(!sameFamily||p.level!=null&&p.level!==q.level||p.grams!=null&&p.grams!==q.grams||p.pcs!=null&&p.pcs!==q.pcs)return null;
  return {code:m.kode,score:4+(p.level!=null?3:0)+(p.grams!=null?3:0)+(p.pcs!=null?2:0)};
 }).filter(Boolean).sort((a,b)=>b.score-a.score);
 if(candidates.length===1&&candidates[0].score>=10)return {code:candidates[0].code,reason:'Kandidat cocok berdasarkan jenis produk, level, gramasi, dan isi kemasan. Konfirmasi kode material.',candidates:candidates.map(x=>x.code)};
 return {code:'',reason:candidates.length?'Ada beberapa SKU yang mungkin cocok. Pilih kode material yang benar.':'SKU tidak cocok otomatis. Pilih kode material yang benar.',candidates:candidates.map(x=>x.code)};
}
function machineLabel(source,machines){
 const x=clean(source).replace(/[.]/g,'').trim();
 const direct=machines.find(m=>norm(m.mesin)===norm(x));if(direct)return {machine:direct.mesin,source:x};
 let m=x.match(/^(cf|cing\s*fo+n+g?|cing\s*fong|sw|bostar|bp|baopack)\s*0*(\d+)$/i);
 if(m){const alias=norm(m[1]);const prefix=alias.startsWith('cing')?'CF':alias==='baopack'?'BP':alias.toUpperCase();
  const raw=prefix+' '+String(+m[2]).padStart(2,'0');
  const matched=machines.find(y=>norm(y.mesin)===norm(raw));
  return {machine:matched?.mesin||'',source:raw};
 }
 if(/^boato$/i.test(x))return {machine:machines.find(m=>norm(m.mesin)==='boato')?.mesin||'',source:x};
 return null;
}
function mapCategory(source,categories){
 const n=norm(source);
 const aliases={traping:'Trapping',trapping:'Trapping',doubletrap:'Double Trap',doubletrapping:'Double Trap',settingformer:'Setting Former',setingformer:'Setting Former',codingblurtidaknyetak:'Koding Blur',codingblur:'Koding Blur',kodingblurtidaknyetak:'Koding Blur',overlap:'Kemasan Overlap',melipat:'Melipat (Umum)'};
 const target=aliases[n]||source;
 return categories.find(c=>norm(c)===norm(target))||'';
}
function parseReport(text,{machines,materials,categories}){
 const lines=String(text??'').replace(/\r/g,'').split('\n').map(x=>x.trim()).filter(Boolean);
 const date=dateInfo(text);
 const sh=String(text).match(/\bshift\s*[:\-]?\s*([123])\b/i);
 const po=String(text).match(/\bNo\s*\.?\s*PO\s*[:\-]?\s*(\d+)/i)?.[1]||'';
 const product=lines.find(l=>/🍿/.test(l)&&/@|\bLV\s*\d/i.test(l))||
   lines.find(l=>/^\s*SKU\s*:/i.test(clean(l)))||
   lines.find(l=>/@\s*\d+\s*G(?:R)?\b/i.test(l)&&/\(/.test(l))||'';
 const skuSource=clean(product).replace(/^SKU\s*:\s*/i,'');
 const suggest=suggestSku(skuSource,materials);
 const real=lines.map(l=>clean(l).match(/^realisasi\s*:\s*([\d.,]+)\s*(?:ctn|karton|carton)\b/i)).find(Boolean);
 const target=lines.map(l=>clean(l).match(/^target\s*:\s*([\d.,]+)\s*(?:ctn|karton|carton)\b/i)).find(Boolean);
 const totalIdx=lines.findIndex(l=>/^waste\s+kemasan\s*:/i.test(clean(l)));
 const totalMatch=totalIdx>=0?clean(lines[totalIdx]).match(/^waste\s+kemasan\s*:\s*([\d.,]+)\s*kg\b/i):null;
 const reportedTotal=totalMatch?parseNum(totalMatch[1]):null;
 const groups=[],rows=[],issues=[];
 let group=null,nextId=1;
 const begin=totalIdx>=0?totalIdx+1:0;
 for(const raw of lines.slice(begin)){
  const l=clean(raw);
  if(/^(?:waste\s+(?:core|plastik|karton|sfg)|r[ei]ject\s+karton|pemakaian\s+sfg)/i.test(l))break;
  const pair=l.match(/^(.+?)\s*:\s*(.*?)\s*kg\s*$/i);
  if(!pair)continue;
  const source=pair[1].trim(),rawNum=pair[2].trim();
  const machine=machineLabel(source,machines);
  if(machine){
   const qty=parseNum(rawNum);
   group={id:groups.length+1,machine:machine.machine,source:machine.source,declared:qty};
   groups.push(group);continue;
  }
  if(!group)continue;
  const kg=parseNum(rawNum);
  if(kg==null||round3(kg)<=0){if(rawNum&&kg==null)issues.push('Angka tidak terbaca: '+group.source+' / '+source+' = '+rawNum);continue;}
  rows.push({id:nextId++,machine:group.machine,sourceMachine:group.source,groupId:group.id,sourceCategory:source,category:mapCategory(source,categories),kg:String(round3(kg)),note:po?'PO '+po:''});
 }
 if(!groups.length)issues.push('Bagian rincian mesin dengan format CF 04 : 2.23 kg belum ditemukan.');
 if(!rows.length)issues.push('Tidak ada rincian kategori waste positif yang terbaca.');
 if(totalIdx<0)issues.push('Total waste kemasan dari laporan tidak ditemukan; pemeriksaan total terbatas.');
 if(!date.iso)issues.push('Tanggal belum ditemukan atau tidak valid.');
 if(!sh)issues.push('Shift belum ditemukan.');
 if(!skuSource)issues.push('Nama SKU belum ditemukan.');
 if(date.mismatch)issues.push('Hari tertulis '+date.written.toUpperCase()+', tetapi tanggal '+date.iso+' jatuh pada '+date.actual+'. Pilih tanggal yang benar.');
 const output=real?parseNum(real[1],{count:true}):null,pcs=packPcs(skuSource)||null;
 return {date:date.iso,shift:sh?'Shift '+sh[1]:'',dateInfo:date,po,skuSource,suggest,output,pcs,target:target?parseNum(target[1],{count:true}):null,reportedTotal,groups,rows,issues};
}
function reconcile(model){
 const valid=[],invalid=[],duplicates=[],seen=new Set(),byMachine=new Map();
 for(const r of model.rows){
  const kg=parseNum(r.kg);
  if(!r.machine||!r.category||kg==null||round3(kg)<=0){invalid.push(r.id);continue;}
  const k=r.machine+'\u0000'+r.category;if(seen.has(k)){duplicates.push(k.replace('\u0000',' / '));continue;}seen.add(k);
  const q=round3(kg);valid.push({...r,kg:q});byMachine.set(r.machine,round3((byMachine.get(r.machine)||0)+q));
 }
 const total=round3(valid.reduce((a,r)=>a+r.kg,0));
 const machineDiffs=[];
 const totalsBySource=new Map();
 for(const g of model.groups){
  if(g.declared==null)continue;
  const name=g.machine||g.source;const item=totalsBySource.get(name)||{machine:name,declared:0};
  item.declared=round3(item.declared+g.declared);totalsBySource.set(name,item);
 }
 for(const g of totalsBySource.values()){
  const sourceGroups=model.groups.filter(x=>(x.machine||x.source)===g.machine);
  const sourceIds=new Set(sourceGroups.map(x=>x.id));
  const detail=sourceGroups.some(x=>!x.machine)?round3(valid.filter(r=>sourceIds.has(r.groupId)).reduce((a,r)=>a+r.kg,0)):(byMachine.get(g.machine)||0);
  const diff=round3(detail-g.declared);
  if(Math.abs(diff)>0.001)machineDiffs.push({...g,detail,diff});
 }
 const declaredSum=round3([...totalsBySource.values()].reduce((a,g)=>a+g.declared,0));
 const reportedDiff=model.reportedTotal==null?null:round3(total-model.reportedTotal);
 const mismatch=machineDiffs.length>0||(reportedDiff!=null&&Math.abs(reportedDiff)>0.001);
 return {valid,invalid,duplicates,byMachine,total,declaredSum,machineDiffs,reportedDiff,mismatch};
}
root.PackagingReportParser={parseReport,reconcile,parseNum,packPcs,suggestSku,dateInfo};
})(window);

(function(){
'use strict';
const P=window.PackagingReportParser;
if(!document.getElementById('impCard'))return;
let model=null,parsedSource='',nextId=1,ctx=null,ctxKey='',serial=0,loading=false,saving=false,saved=false,request=null;
const id=s=>document.getElementById(s);
const toggle=(s,show)=>id(s).classList.toggle('hidden',!show);
const val=(s,v)=>{id(s).value=v==null?'':String(v);};
const text=(s,v)=>{id(s).textContent=v;};
const options=(items,current,empty)=>opt('',empty)+items.map(([v,l])=>`<option value="${h(v)}"${v===current?' selected':''}>${h(l)}</option>`).join('');
const fmtKg=n=>fmt(n,3)+' kg';
const signed=n=>(n>0?'+':'')+fmt(n,3)+' kg';
function status(msg,type='info'){const n=id('impStatus');n.textContent=msg;n.className=msg?'status show '+type:'status';}
function contextStatus(msg,type=''){const n=id('impContext');n.textContent=msg;n.className='context-note '+type;}
function selectedMat(){const m=materialMap.get(id('impSku').value);return eligible(m)?m:null;}
function currentRows(){return model?P.reconcile(model):null;}
function scope(){
 if(!model||!model.rows.length)return null;
 const machines=model.rows.map(r=>machineMap.get(r.machine));
 if(machines.some(m=>!m))return null;
 const m=machines[0];
 if(machines.some(x=>x.line!==m.line||x.gedung!==m.gedung))return {mixed:true};
 const date=id('impDate').value,shift=id('impShift').value,mat=selectedMat();
 return {mixed:false,gedung:m.gedung,line:m.line,date,shift,mat,key:dateValid(date)&&MASTER.shifts.includes(shift)&&mat?JSON.stringify([date,m.gedung,m.line,shift,mat.kode]):''};
}
function argsFor(s){return {p_tanggal:s.date,p_gedung:s.gedung,p_line:s.line,p_shift:s.shift,p_kode:s.mat.kode};}
function outputDraft(){
 const carton=P.parseNum(id('impOutput').value,{count:true}),pcs=P.parseNum(id('impPcs').value,{count:true});
 return carton!=null&&carton>0&&Number.isInteger(carton)&&pcs!=null&&pcs>0&&Number.isInteger(pcs)?{carton,pcs}:null;
}
function renderRows(){
 if(!model)return;
 const machineItems=MASTER.machines.map(x=>[x.mesin,x.mesin]);
 const categoryItems=MASTER.categories.map(x=>[x,x]);
 let prev='';
 id('impRows').innerHTML=model.rows.length?model.rows.map(r=>{
  const start=prev!==r.machine;prev=r.machine;
  return `<tr class="${start?'group-start':''}">
  <td><select class="imp-machine" aria-label="Mesin baris ${r.id}" data-imp-id="${r.id}" data-imp-field="machine">${options(machineItems,r.machine,'Pilih mesin')}</select>${!r.machine&&r.sourceMachine?'<small class="source-category">Asli: '+h(r.sourceMachine)+'</small>':''}</td>
  <td><select class="imp-category" aria-label="Kategori baris ${r.id}" data-imp-id="${r.id}" data-imp-field="category">${options(categoryItems,r.category,'Pilih kategori')}</select>${r.sourceCategory&&r.sourceCategory.toLowerCase()!==r.category.toLowerCase()?'<small class="source-category">Asli: '+h(r.sourceCategory)+'</small>':''}</td>
  <td><input aria-label="Waste kg baris ${r.id}" type="text" inputmode="decimal" data-imp-id="${r.id}" data-imp-field="kg" value="${h(r.kg)}"></td>
  <td class="num" id="impRoll-${r.id}">—</td>
  <td><input class="imp-note" aria-label="Keterangan baris ${r.id}" type="text" maxlength="300" data-imp-id="${r.id}" data-imp-field="note" value="${h(r.note)}"></td>
  <td><button type="button" class="row-action" data-imp-remove="${r.id}" aria-label="Hapus baris ${r.id}">Hapus</button></td></tr>`;
 }).join(''):'<tr><td colspan="6">Tidak ada rincian. Tambah baris atau baca ulang laporan.</td></tr>';
}
function clearChecks({mismatch=true,existing=true}={}){
 id('impConfirm').checked=false;
 if(mismatch)id('impMismatch').checked=false;
 if(existing)id('impExisting').checked=false;
}
function canSave(){
 const s=scope(),r=currentRows();
 return !!model&&id('impText').value.trim()===parsedSource&&!saved&&!saving&&!loading&&!!ctx&&!!s&&!s.mixed&&!!s.key&&ctxKey===s.key&&r.valid.length>0&&r.valid.length<=500
  &&!r.invalid.length&&!r.duplicates.length&&(!r.mismatch||id('impMismatch').checked)
  &&(Number(ctx.waste_count||0)===0||id('impExisting').checked)&&id('impConfirm').checked
  &&(!id('impRecordOutput').checked||(!Number(ctx.output_count)&&!!outputDraft()));
}
function syncControls(){
 const readOnly=saving||saved;
 for(const field of ['impDate','impShift','impSku','impOutput','impPcs','impAdd','impConfirm','impMismatch','impExisting'])id(field).disabled=readOnly;
 for(const n of id('impRows').querySelectorAll('[data-imp-field],[data-imp-remove]'))n.disabled=readOnly;
 id('impRecordOutput').disabled=readOnly||!ctx||loading||Number(ctx.output_count)>0;
 id('impParse').disabled=saving;id('impClear').disabled=saving;id('impText').disabled=saving;
 id('impReload').disabled=saving||saved||loading;
 id('impSave').disabled=!canSave();
 id('impSave').textContent=saving?'Menyimpan seluruh rincian ...':saved?'Sudah Disimpan':id('impRecordOutput').checked?'Simpan Output Final & Waste':'Simpan Import Waste';
}
function syncSummary(){
 if(!model)return;
 const r=currentRows(),s=scope(),mat=selectedMat(),draft=outputDraft();
 text('impScope',s?.mixed?'Mesin berasal dari beberapa line — pisahkan laporan':s?s.gedung+' · '+s.line:'Line menunggu pilihan mesin');
 text('impMachineCount',new Set(model.rows.map(x=>x.machine).filter(Boolean)).size+' / '+r.valid.length);
 text('impReported',model.reportedTotal==null?'—':fmtKg(model.reportedTotal));
 text('impTotal',fmtKg(r.total));
 text('impRollTotal',mat?fmt(r.total/mat.beratRoll,6):'—');
 val('impStd',mat?String(mat.stdRoll)+' roll/pcs · '+fmt(mat.beratRoll,2)+' kg/roll':'');
 for(const row of model.rows){
  const n=id('impRoll-'+row.id),kg=P.parseNum(row.kg);
  if(n)n.textContent=mat&&kg!=null?fmt(kg/mat.beratRoll,6):'—';
 }
 // Preview uses existing denominator first, else the reported realization.
 const denom=Number(ctx?.output_count)>0?Number(ctx.std_roll):mat&&draft?draft.carton*draft.pcs*mat.stdRoll:0;
 text('impPct',mat&&denom>0?fmt(100*(r.total/mat.beratRoll)/denom,3)+'%':'—');
 const issues=[...model.issues];
 if(s?.mixed)issues.push('Semua mesin dalam satu import harus berada di line dan gedung yang sama.');
 if(r.invalid.length)issues.push(r.invalid.length+' baris belum lengkap (mesin, kategori atau waste positif).');
 if(r.duplicates.length)issues.push('Mesin/kategori ganda: '+r.duplicates.join(', ')+'. Gabungkan kg.');
 if(r.valid.length>500)issues.push('Maksimal 500 rincian; pisahkan laporan.');
 if(!mat)issues.push('Pilih SKU dengan standar lengkap.');
 const masterPcs=mat?P.packPcs(mat.sku):null;
 if(masterPcs&&draft&&draft.pcs!==masterPcs)issues.push('Isi per karton di preview berbeda dari nama master ('+masterPcs+' pcs). Periksa kembali.');
 toggle('impIssues',issues.length>0);
 id('impIssues').innerHTML=issues.map(t=>'<div class="note-line">'+h(t)+'</div>').join('');
 const recon=[];
 if(model.reportedTotal!=null)recon.push('Total laporan '+fmtKg(model.reportedTotal)+' · rincian '+fmtKg(r.total)+' · selisih '+signed(r.reportedDiff));
 for(const d of r.machineDiffs)recon.push(d.machine+': tertulis '+fmtKg(d.declared)+', rincian '+fmtKg(d.detail)+' (selisih '+signed(d.diff)+')');
 if(!r.mismatch&&model.reportedTotal!=null)recon.push('Total dan rincian mesin yang tercantum sesuai.');
 if(model.reportedTotal==null)recon.push('Total laporan tidak tersedia untuk pencocokan. Periksa rincian secara manual.');
 id('impRecon').className='import-alert '+(!r.mismatch&&model.reportedTotal!=null?'ok':'');
 id('impRecon').innerHTML=recon.map(t=>'<div class="note-line">'+h(t)+'</div>').join('');
 toggle('impMismatchWrap',r.mismatch);
 if(!r.mismatch)id('impMismatch').checked=false;
 const hasPrior=Number(ctx?.waste_count||0)>0;
 toggle('impExistingWrap',hasPrior);
 if(!hasPrior)id('impExisting').checked=false;
 syncControls();
}
async function loadImportContext(force=false){
 const s=scope(),key=s?.key||'';
 if(!force&&key&&ctxKey===key&&ctx){syncSummary();return;}
 const call=++serial;ctx=null;ctxKey=key;loading=false;
 id('impRecordOutput').checked=false;id('impExisting').checked=false;
 if(!s||!key||s.mixed){contextStatus(s?.mixed?'Pisahkan mesin antar-line terlebih dahulu.':'Lengkapi tanggal, shift, SKU dan mesin yang valid.','warn');syncSummary();return;}
 if(!db){contextStatus('Supabase belum tersambung. Preview tersedia, simpan tidak aktif.','error');syncSummary();return;}
 loading=true;contextStatus('Memeriksa output dan waste yang sudah tersimpan ...');syncSummary();
 try{
  const {data,error}=await db.rpc('packaging_reject_context_v3',argsFor(s));
  if(call!==serial)return;if(error)throw error;
  loading=false;ctx=data||{};
  const hasOutput=Number(ctx.output_count)>0,hasPrior=Number(ctx.waste_count||0)>0;
  let msg=hasOutput?'Output sudah tersimpan: '+fmt(ctx.output_carton,3)+' karton / '+fmt(ctx.std_roll,6)+' roll standar. Pembagi memakai data tersebut.':'Belum ada output final. Preview % memakai realisasi laporan; dashboard menunggu output jika tidak dicatat.';
  if(hasPrior)msg+=' Sudah ada '+ctx.waste_count+' catatan waste ('+fmtKg(ctx.waste_kg)+'). Pastikan import bukan laporan kumulatif.';
  if(Number(ctx.legacy_unassigned)>0)msg+=' Ada data legacy tanpa SKU pada line/shift ini; tidak dapat dialokasikan.';
  contextStatus(msg,hasPrior||!hasOutput?'warn':'ok');syncSummary();
 }catch(e){
  if(call!==serial)return;loading=false;contextStatus('Gagal membaca database: '+e.message,'error');syncSummary();
 }
}
function parseNow(){
 if(saving)return;
 const source=id('impText').value.trim();
 if(!source){status('Paste laporan terlebih dahulu.','error');return;}
 if(source.length>100000){status('Laporan terlalu panjang. Pisahkan per SKU/shift.','error');return;}
 model=P.parseReport(source,{machines:MASTER.machines,materials:MASTER.materials,categories:MASTER.categories});parsedSource=source;
 nextId=Math.max(0,...model.rows.map(r=>r.id))+1;ctx=null;ctxKey='';saved=false;request=null;serial++;
 val('impDate',model.date);val('impShift',model.shift);val('impPO',model.po);
 val('impSku',model.suggest.code);val('impOutput',model.output);val('impPcs',model.pcs);
 text('impSkuHint',model.suggest.reason);
 id('impSourceInfo').innerHTML='<strong>SKU laporan:</strong> '+h(model.skuSource||'Tidak terbaca')+
   (model.output==null?'':' · <strong>Realisasi:</strong> '+fmt(model.output,0)+' karton')+
   (model.pcs==null?'':' · <strong>Isi kemasan:</strong> '+fmt(model.pcs,0)+' pcs/karton')+
   (model.target==null?'':' · <strong>Target:</strong> '+fmt(model.target,0)+' karton');
 id('impRecordOutput').checked=false;clearChecks();status('');
 toggle('impPreview',true);renderRows();syncSummary();loadImportContext(true);
}
function clearImport(){
 if(saving)return;serial++;model=null;parsedSource='';ctx=null;ctxKey='';loading=false;saved=false;request=null;
 val('impText','');toggle('impPreview',false);status('');id('impText').focus();
}
function changeRow(target){
 if(saving||saved||!model)return;
 const r=model.rows.find(x=>x.id===Number(target.dataset.impId)),field=target.dataset.impField;
 if(!r||!['machine','category','kg','note'].includes(field))return;
 const old=r[field];r[field]=target.value;
 if(old!==r[field]){clearChecks();status('');}
 syncSummary();
 if(field==='machine')loadImportContext();
}
async function submitImport(){
 if(!canSave())return;
 const s=scope(),r=currentRows(),out=id('impRecordOutput').checked?outputDraft():null;
 const payload={...argsFor(s),p_sku:s.mat.sku,p_std_roll:s.mat.stdRoll,p_berat_roll:s.mat.beratRoll,
  p_waste_rows:r.valid.map(x=>({machine:x.machine,category:x.category,kg:x.kg,note:x.note.trim()||null})),
  p_output_carton:out?.carton??null,p_pcs_per_carton:out?.pcs??null,
  p_report_total:model.reportedTotal,p_accept_mismatch:r.mismatch&&id('impMismatch').checked,
  p_confirm_existing:id('impExisting').checked};
 const signature=JSON.stringify(payload);
 try{
  if(request?.signature!==signature)request={signature,id:uuid()};
  saving=true;syncControls();status('Menyimpan rincian semua mesin dalam satu transaksi ...');
  const {data,error}=await db.rpc('packaging_reject_import_report_v5',{p_request_id:request.id,...payload});
  if(error)throw error;
  saved=true;saving=false;request=null;ctx=data||ctx;
  status('Berhasil menyimpan '+Number(data.saved_waste_count||0)+' rincian dari '+new Set(r.valid.map(x=>x.machine)).size+' mesin'+(data.saved_output?' beserta output final.':'.')+(Number(data.std_roll)>0?' % dashboard telah terhubung.':' % menunggu output final.'),'ok');
  contextStatus('Import selesai. Untuk laporan berikutnya, paste teks baru dan klik Baca Laporan.','ok');
  syncControls();loadHistory();if(selection())loadContext(true);
 }catch(e){
  saving=false;syncControls();status('Gagal menyimpan: '+e.message+' Jika koneksi putus, ulangi tanpa mengubah isian. Jika konteks sudah berubah, muat ulang.','error');
 }
}
id('impShift').innerHTML=opt('','Pilih shift')+MASTER.shifts.map(x=>opt(x)).join('');
id('impSku').innerHTML=opt('','Konfirmasi SKU yang benar')+MASTER.materials.filter(eligible).sort((a,b)=>a.sku.localeCompare(b.sku)).map(x=>opt(x.kode,x.sku+' · '+x.kode)).join('');
id('impDate').min=earliest();id('impDate').max=isoToday();
id('impParse').addEventListener('click',parseNow);id('impClear').addEventListener('click',clearImport);
id('impText').addEventListener('input',()=>{if(model&&id('impText').value.trim()!==parsedSource){clearChecks();status('Teks laporan berubah. Klik Baca Laporan untuk memperbarui preview.','info');syncControls();}});
id('impAdd').addEventListener('click',()=>{if(!model||saved||saving||model.rows.length>=500)return;const first=model.rows[0];model.rows.push({id:nextId++,machine:first?.machine||'',sourceMachine:'',groupId:null,sourceCategory:'',category:'',kg:'',note:model.po?'PO '+model.po:''});clearChecks();renderRows();syncSummary();loadImportContext();});
id('impRows').addEventListener('input',e=>{if(['kg','note'].includes(e.target.dataset.impField))changeRow(e.target);});
id('impRows').addEventListener('change',e=>{if(['machine','category'].includes(e.target.dataset.impField))changeRow(e.target);});
id('impRows').addEventListener('click',e=>{const b=e.target.closest('[data-imp-remove]');if(!b||!model||saving||saved)return;model.rows=model.rows.filter(x=>x.id!==Number(b.dataset.impRemove));clearChecks();renderRows();syncSummary();loadImportContext();});
for(const f of ['impDate','impShift','impSku'])id(f).addEventListener('change',()=>{
 clearChecks();status('');
 if(f==='impSku'){const m=selectedMat();const pcs=m?P.packPcs(m.sku):null;if(pcs)val('impPcs',pcs);text('impSkuHint',m?'SKU pilihan: '+m.kode+' · konfirmasi sesuai laporan.':'Pilih SKU yang benar.');}
 syncSummary();loadImportContext();
});
for(const f of ['impOutput','impPcs'])id(f).addEventListener('input',()=>{clearChecks();syncSummary();});
id('impRecordOutput').addEventListener('change',()=>{id('impConfirm').checked=false;syncSummary();});
for(const f of ['impMismatch','impExisting','impConfirm'])id(f).addEventListener('change',syncControls);
id('impReload').addEventListener('click',()=>{clearChecks();loadImportContext(true);});
id('impSave').addEventListener('click',submitImport);
})();
