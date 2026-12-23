/* KOBE SHO - penyimpanan online satu sumber: public.sho_issues / public.sho_reviews.
 * SW37 fix: machine_stopped diteruskan ke Supabase dan diverifikasi saat simpan.
 * Tidak menggunakan tabel sho_live_issues maupun import localStorage.
 * Egress optimization v2: scoped reads, outstanding tetap tersedia, auto-sync 30 menit.
 */
(function(){
  'use strict';
  const TABLE={issues:'sho_issues',reviews:'sho_reviews'};
  const FIELDS={
    issues:['id','tanggal','shift','gedung','line','mesin','sku','tl','category','problem','action','pic','priority','status','time_start','time_end','duration_minutes','machine_stopped','downtime_minutes','occurred_at','updated_at'],
    reviews:['id','tanggal','shift','gedung','line','mesin','tl_serah','tl_terima','issues_count','open_count','downtime_total','oee_actual','oee_target','review_notes','reviewed_at']
  };
  const order={issues:'occurred_at.desc,id.asc',reviews:'reviewed_at.desc,id.asc'};
  const READ_FIELDS={issues:[...FIELDS.issues,'dt_category'],reviews:[...FIELDS.reviews,'line']};
  const legacyColumns=new Set();
  const readCache=new Map();
  const AUTO_SYNC_MS=30*60*1000;
  let busySync=null,busyKey=null,lastKey=null,lastSyncStartedAt=null,lastSyncSucceededAt=0,autoTimer=null,historyContext=null;
  const page=location.pathname.split('/').pop().toLowerCase();
  const isInput=/^sho[-_]input\.html$/.test(page),isSor=page==='sor.html';
  const status=document.getElementById('sho-connection');
  function politeStatus(message,ok){
    state.online=ok;
    if(status){
      status.className='pill '+(ok?'online':'warn');
      status.textContent=message;
      status.title=ok?'Semua data disimpan di database Supabase.':'Tidak ada penyimpanan lokal otomatis. Periksa koneksi / izin database.';
    }
    const last=document.getElementById('last-sync');
    if(last && ok)last.textContent='Sinkron terakhir: '+new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }
  async function errorText(res){
    let msg='';
    try{const body=await res.json();msg=body.message||body.hint||body.error||JSON.stringify(body)}catch{msg=res.statusText}
    if(res.status===404 || /PGRST205|Could not find the table|schema cache/i.test(msg))return 'Tabel SHO belum tersedia. Periksa public.sho_issues di Supabase.';
    if(/machine_stopped|PGRST204/i.test(msg))return 'Kolom machine_stopped belum tersedia di sho_issues. Jalankan SQL pada paket revisi. '+String(msg).slice(0,130);
    if(res.status===401 || res.status===403)return 'Akses Supabase ditolak ('+res.status+'). Periksa publishable key dan izin RLS tabel SHO. '+String(msg).slice(0,140);
    return 'Supabase HTTP '+res.status+': '+String(msg).slice(0,230);
  }
  async function request(path,{method='GET',body,extraHeaders={}}={}){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{
      const res=await fetch(BASE+'/rest/v1/'+path,{
        method,signal:controller.signal,
        headers:{apikey:KEY,Accept:'application/json','Content-Type':'application/json',...extraHeaders},
        ...(body===undefined?{}:{body:JSON.stringify(body)})
      });
      if(!res.ok)throw new Error(await errorText(res));
      if(res.status===204)return [];
      return await res.json();
    }catch(err){
      if(err.name==='AbortError')throw new Error('Koneksi Supabase melewati 15 detik. Coba lagi.');
      throw err;
    }finally{clearTimeout(timeout)}
  }
  const value=id=>document.getElementById(id)?.value||'';
  const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d);
  function previousDate(d){
    const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()-1);
    return x.toISOString().slice(0,10);
  }
  function scope(){
    const date=value('tanggal'),building=value('gedung');
    const historyOpen=isSor&&document.getElementById('history-view')?.hidden===false;
    // Edit link can point to a closed issue from another date. Read exactly its ID.
    const edit=isInput&&typeof initialEdit!=='undefined'&&/^[a-zA-Z0-9_-]{1,100}$/.test(initialEdit)?initialEdit:'';
    return {date,building,edit,historyOpen,historyDate:historyOpen?value('history-date'):'',historyBuilding:historyOpen?value('history-building'):'',detail:historyContext};
  }
  function keyOf(c){return JSON.stringify(c)}
  async function readAll(kind,filters){
    const table=TABLE[kind],items=[],perPage=1000;
    for(let offset=0;offset<50000;offset+=perPage){
      const get=()=>request(table+'?'+new URLSearchParams({select:legacyColumns.has(kind)?'*':READ_FIELDS[kind].join(','),...filters,order:order[kind],limit:String(perPage),offset:String(offset)}));
      let batch;
      try{batch=await get()}catch(err){
        // Older deployments may lack optional columns. Only retry a scoped read on a column error.
        if(legacyColumns.has(kind)||!/column|PGRST204|42703/i.test(err.message))throw err;
        legacyColumns.add(kind);batch=await get();
      }
      if(!Array.isArray(batch))throw Error('Respons data '+table+' bukan daftar.');
      items.push(...batch);
      if(batch.length<perPage)return items;
    }
    throw Error('Data SHO dalam filter melebihi 50.000 catatan. Persempit periode.');
  }
  async function scopedRead(kind,filters){
    const key=JSON.stringify([kind,filters]),cached=readCache.get(key);
    if(cached&&Date.now()-cached.at<5*60*1000)return cached.rows;
    const rows=await readAll(kind,filters);
    readCache.delete(key);readCache.set(key,{at:Date.now(),rows});
    while(readCache.size>16)readCache.delete(readCache.keys().next().value);
    return rows;
  }
  const dedup=groups=>[...new Map(groups.flat().map(r=>[String(r.id),r])).values()];
  const buildingFilter=b=>b?{gedung:'eq.'+b}:{};
  async function readScope(c){
    const issues=[],reviews=[];
    const active=validDate(c.date)&&(!isInput||c.building);
    if(active){
      // Date selected: all shifts/machines in the building. Earlier date: only outstanding.
      // Include NULL status as the existing client considers it open.
      issues.push(scopedRead('issues',{...buildingFilter(c.building),or:'(tanggal.eq.'+c.date+',and(tanggal.lt.'+c.date+',or(status.is.null,status.neq.Closed)))'}));
      if(!isInput)reviews.push(scopedRead('reviews',{...buildingFilter(c.building),tanggal:isSor?'in.('+previousDate(c.date)+','+c.date+')':'eq.'+c.date}));
    }
    if(c.edit)issues.push(scopedRead('issues',{id:'eq.'+c.edit}));
    // Riwayat SOR: full archive only when user opens "Riwayat SOR" without a date.
    if(c.historyOpen){
      const historyFilter={...buildingFilter(c.historyBuilding),...(validDate(c.historyDate)?{tanggal:'eq.'+c.historyDate}:{})};
      reviews.push(scopedRead('reviews',historyFilter));
    }
    // Historical detail's SHO-downtime fallback must include all shifts of the selected date.
    if(c.detail&&validDate(c.detail.date)&&(!active||c.detail.date!==c.date||(c.building&&c.building!==c.detail.building))){
      issues.push(scopedRead('issues',{...buildingFilter(c.detail.building),tanggal:'eq.'+c.detail.date}));
    }
    const [i,r]=await Promise.all([Promise.all(issues),Promise.all(reviews)]);
    return {issues:dedup(i),reviews:dedup(r)};
  }
  async function sync(force=false){
    let c=scope(),key=keyOf(c);
    // Never show zeros from an older filter as confirmed current data.
    if(key!==lastKey)state.online=false;
    while(busySync){
      if(!force&&busyKey===key)return busySync;
      try{await busySync}catch{}
      c=scope();key=keyOf(c);
    }
    if(!force&&key===lastKey&&state.online&&Date.now()-lastSyncSucceededAt<AUTO_SYNC_MS)return {issues:state.issues.length,reviews:state.reviews.length};
    if(force)readCache.clear();
    lastSyncStartedAt=Date.now();
    busyKey=key;
    const task=(async()=>{
      try{
        const result=await readScope(c);
        if(key!==keyOf(scope()))return {stale:true};
        state.issues=result.issues;
        state.reviews=result.reviews;
        state.issueCategoryAvailable=!legacyColumns.has('issues')||result.issues.some(r=>Object.prototype.hasOwnProperty.call(r,'dt_category'));
        state.checkins=[];
        lastKey=key;lastSyncSucceededAt=Date.now();
        politeStatus('Supabase Online',true);
        document.dispatchEvent(new Event('sho-data-updated'));
        return {issues:state.issues.length,reviews:state.reviews.length};
      }catch(e){
        if(key===keyOf(scope()))politeStatus('Supabase tidak terhubung',false);
        throw e;
      }
    })();
    busySync=task;
    try{return await task}finally{if(busySync===task){busySync=null;busyKey=null;scheduleAutoSync()}}
  }
  function scopeChanged(){return sync(false).catch(e=>{console.warn('SHO scope:',e.message);document.dispatchEvent(new Event('sho-data-updated'))})}
  function setHistoryContext(c){
    historyContext=c?{date:c.tanggal,building:String(c.gedung||'')}:null;
    return scopeChanged();
  }
  function cleanPayload(kind,row){
    const out={};
    for(const key of FIELDS[kind])if(row[key]!==undefined)out[key]=row[key];
    if(kind==='issues' && typeof out.machine_stopped!=='boolean'){
      // Catatan historis boleh NULL di DB, tetapi TL harus memilih pada input baru/edit.
      throw Error('Pilih Mesin Berhenti: Ya atau Tidak sebelum menyimpan.');
    }
    return out;
  }
  async function save(kind,row,update=false,skipSync=false){
    if(!TABLE[kind])throw Error('Tabel penyimpanan tidak dikenal: '+kind);
    if(!state.online)await sync(true);
    const path=TABLE[kind]+'?on_conflict='+encodeURIComponent(kind==='issues'?'id':'tanggal,shift,gedung,mesin');
    const body=cleanPayload(kind,row);
    let result;
    try{
      result=await request(path,{method:'POST',body,extraHeaders:{Prefer:'resolution=merge-duplicates,return=representation'}});
      if(!Array.isArray(result)||result.length!==1)throw Error('Server tidak mengonfirmasi data yang tersimpan.');
      if(kind==='issues' && result[0].machine_stopped!==body.machine_stopped){
        throw Error('Pilihan Mesin Berhenti belum terkonfirmasi di Supabase. Periksa kolom machine_stopped dan koneksi.');
      }
      if(kind==='issues' && (result[0].id!==body.id || Number(result[0].downtime_minutes)!==Number(body.downtime_minutes))){
        throw Error('Data downtime yang dikembalikan Supabase tidak sesuai input. Periksa constraint dan SQL.');
      }
    }catch(err){politeStatus('Simpan belum terkonfirmasi',false);throw err}
    readCache.clear();
    lastSyncSucceededAt=0;
    if(!skipSync){
      try{await sync(true)}catch(e){console.warn('Data tersimpan, tetapi sinkronisasi ulang gagal:',e)}
    }
    return result[0];
  }
  // Auto-refresh only for the currently selected scope.
  function scheduleAutoSync(){
    clearTimeout(autoTimer);
    const elapsed=lastSyncStartedAt===null?AUTO_SYNC_MS:Date.now()-lastSyncStartedAt;
    const delay=Math.max(1000,AUTO_SYNC_MS-elapsed);
    autoTimer=setTimeout(()=>{
      if(document.hidden){autoTimer=null;return}
      syncIfDue();
    },delay);
  }
  function syncIfDue(){
    if(document.hidden||busySync)return;
    if(lastKey===keyOf(scope())&&lastSyncStartedAt!==null&&Date.now()-lastSyncStartedAt<AUTO_SYNC_MS){
      scheduleAutoSync();return;
    }
    sync().catch(e=>console.warn('SHO background sync:',e.message));
  }
  window.SHO_API={sync,save,scopeChanged,setHistoryContext};
  sync(true).catch(e=>{
    console.warn('SHO Supabase connection:',e.message);
    if(typeof notify==='function')notify('SHO belum dapat mengambil data online: '+e.message,true)
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)syncIfDue()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncIfDue()});
  // Reconnect is an exception to the timer only when offline or sync is due.
  window.addEventListener('online',()=>{
    if(document.hidden||busySync)return;
    if(!state.online)sync().catch(()=>{});
    else syncIfDue();
  });
})();
