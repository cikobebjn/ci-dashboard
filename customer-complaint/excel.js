/* Native XLSX read/write for the fixed QC workbook. No external CDN. */
'use strict';
const CC_HEADERS=['Month','Week','Week KPI','No SKU','No CC','Tgl Terima email CC','Tgl share complaint','Finding','Nama Customer','Sumber Complaint','Asal','Factory','Produk Kategori','Item / SKU','QTY QR','Kode Material','Batch Number ','Production date','Kode Mesin','Time','Kode Mesin Aktual','QTY COMPLAINT','Satuan','Harga/pcs','Value','Value Akhir','Category Complaint','Gambar','Status Pengiriman Sampel','Hasil Pengecekan','Status Complaint','Tanggal Closed','KESIMPULAN','PIC AKHIR','Subject Email','TRAPPING','ENDSEAL','LONGSEAL','TSEAL','BODY','OVERLAP','MELIPAT/GUSSET','KEKEMBUNGAN UNDER','Refer to CAPA/PSA','Due Date PSA'];
const enc=new TextEncoder(),dec=new TextDecoder();
const normHeader=x=>String(x??'').trim().replace(/\s+/g,' ').toUpperCase();
function xmlDoc(s){const x=new DOMParser().parseFromString(s,'application/xml');if(x.getElementsByTagName('parsererror').length)throw Error('XML Excel tidak valid.');return x;}
const tags=(el,n)=>Array.from(el.getElementsByTagNameNS('*',n));
function zipRead(buffer){const v=new DataView(buffer),b=new Uint8Array(buffer);let end=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--){if(v.getUint32(i,true)===0x06054b50){end=i;break;}}if(end<0)throw Error('File bukan XLSX yang valid.');const files=new Map();let at=v.getUint32(end+16,true);const total=v.getUint16(end+10,true);for(let i=0;i<total;i++){if(v.getUint32(at,true)!==0x02014b50)throw Error('ZIP Excel rusak.');const method=v.getUint16(at+10,true),size=v.getUint32(at+20,true),usize=v.getUint32(at+24,true),nameLen=v.getUint16(at+28,true),extra=v.getUint16(at+30,true),comment=v.getUint16(at+32,true),loc=v.getUint32(at+42,true);const name=dec.decode(b.subarray(at+46,at+46+nameLen));if(v.getUint32(loc,true)!==0x04034b50)throw Error('ZIP Excel rusak.');const start=loc+30+v.getUint16(loc+26,true)+v.getUint16(loc+28,true);files.set(name,{method,usize,data:b.subarray(start,start+size)});at+=46+nameLen+extra+comment;}return async name=>{const f=files.get(name);if(!f)return null;if(f.usize>100_000_000)throw Error('Sheet terlalu besar.');if(f.method===0)return dec.decode(f.data);if(f.method!==8)throw Error('Kompresi Excel tidak didukung.');return await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();};}
function colNum(ref){let n=0;for(const ch of ref.match(/^[A-Z]+/i)?.[0]||'')n=n*26+ch.toUpperCase().charCodeAt(0)-64;return n-1;}
function richText(n){return tags(n,'t').map(x=>x.textContent).join('');}
// Normalize only the numeric fields validated by dashboard.js, after header mapping.
// Do not strip arbitrary characters: invalid/negative/ambiguous values must still fail validation.
const QC_UPLOAD_NUMERIC_FIELDS = new Set([
  'QTY QR', 'QTY COMPLAINT', 'VALUE AKHIR', 'TRAPPING', 'ENDSEAL',
  'LONGSEAL', 'TSEAL', 'BODY', 'OVERLAP', 'MELIPAT/GUSSET', 'KEKEMBUNGAN UNDER'
]);
const QC_UPLOAD_NUMERIC_COLUMNS = CC_HEADERS.map((header, i) => ({
  i, name: normHeader(header)
})).filter(({name}) => QC_UPLOAD_NUMERIC_FIELDS.has(name));

function normalizeQCNumber(value, allowRupiah = false) {
  if (typeof value !== 'string') return value;
  let s = value.trim();
  if (!s) return value; // Keep blank cells blank; do not convert missing QR to zero.
  const rupiah = allowRupiah && /^rp\.?\s*/i.test(s);
  if (rupiah) s = s.replace(/^rp\.?\s*/i, '');
  if (!/^\d[\d.,]*$/.test(s)) return value;

  let canonical;
  // With an Rp prefix, one separator followed by exactly three digits is a thousands separator.
  if (rupiah && /^[1-9]\d{0,2}(?:[.,]\d{3})$/.test(s)) {
    canonical = s.replace(/[.,]/g, '');
  } else if (/^\d+(?:\.\d+)?$/.test(s)) {
    // Preserve the existing convention: a plain dot is a decimal point.
    canonical = s;
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(s) &&
             (rupiah || s.includes('.') || (s.match(/,/g) || []).length > 1)) {
    // US-style: 3,132.00 or 1,234,567.
    canonical = s.replace(/,/g, '');
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(s)) {
    // Indonesian-style: 3.132,00 or 1.234.567.
    canonical = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d+$/.test(s) && !/^[1-9]\d{0,2},\d{3}$/.test(s)) {
    // A clear decimal comma; reject ambiguous bare 1,234 instead of guessing.
    canonical = s.replace(',', '.');
  } else {
    return value;
  }
  const n = Number(canonical);
  return Number.isFinite(n) && n >= 0 ? n : value;
}

function normalizeQCUploadRows(rows) {
  for (const row of rows) {
    for (const {i, name} of QC_UPLOAD_NUMERIC_COLUMNS) {
      row[i] = normalizeQCNumber(row[i], name === 'VALUE AKHIR');
    }
  }
  return rows;
}

async function readQC(file){if(!/\.xlsx$/i.test(file.name))throw Error('Gunakan file .xlsx.');if(file.size>40*1024*1024)throw Error('File melebihi 40 MB.');const get=zipRead(await file.arrayBuffer());const wb=xmlDoc(await get('xl/workbook.xml'));if(tags(wb,'workbookPr')[0]?.getAttribute('date1904')==='1')throw Error('Workbook menggunakan sistem tanggal 1904; simpan dengan sistem tanggal 1900.');const rel=xmlDoc(await get('xl/_rels/workbook.xml.rels'));const sheet=tags(wb,'sheet').find(x=>normHeader(x.getAttribute('name'))==='DATABASE KEMPES PPM');if(!sheet)throw Error('Sheet DATABASE KEMPES PPM tidak ditemukan.');const rid=sheet.getAttribute('r:id')||sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');let path=tags(rel,'Relationship').find(x=>x.getAttribute('Id')===rid)?.getAttribute('Target');if(!path)throw Error('Lokasi sheet tidak ditemukan.');path=path.startsWith('/')?path.slice(1):new URL(path,'https://local.invalid/xl/').pathname.slice(1);const sharedXml=await get('xl/sharedStrings.xml');const shared=sharedXml?tags(xmlDoc(sharedXml),'si').map(richText):[];const sheetText=await get(path);if(!sheetText)throw Error('Sheet tidak dapat dibaca.');const x=xmlDoc(sheetText);let map=null,rows=[],badCached=0;for(const row of tags(x,'row')){const a=[];for(const c of tags(row,'c')){const j=colNum(c.getAttribute('r')||'');if(j<0||j>255)continue;const t=c.getAttribute('t'),v=tags(c,'v')[0]?.textContent;let value=null;if(t==='inlineStr')value=richText(c);else if(t==='s')value=shared[Number(v)]??null;else if(t==='str'||t==='e'||t==='d')value=v??null;else if(t==='b')value=v==='1';else if(v!==undefined&&v!=='')value=Number.isFinite(Number(v))?Number(v):v;else if(tags(c,'f').length)badCached++;a[j]=value;}if(!map){const h=a.map(normHeader);if(!h.includes('WEEK KPI')||!h.includes('QTY QR'))continue;map=CC_HEADERS.map(n=>h.indexOf(normHeader(n)));const missing=CC_HEADERS.filter((_,i)=>map[i]<0);if(missing.length)throw Error('Kolom tidak lengkap: '+missing.join(', '));continue;}const r=map.map(i=>a[i]??null);if(r.some(x=>x!==null&&x!==''))rows.push(r);}
 if(!map||!rows.length)throw Error('Tidak ada data pada sheet DATABASE KEMPES PPM.');if(badCached)throw Error('Ada formula tanpa hasil tersimpan. Buka Excel, hitung ulang dan Save, lalu upload kembali.');return normalizeQCUploadRows(rows);}
// Store-only ZIP writer (valid OOXML, no third-party dependencies).
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(a){let c=0xffffffff;for(const b of a)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function makeZip(files){let offset=0,cdSize=0;const parts=[],central=[];for(const [name,text] of Object.entries(files)){const n=enc.encode(name),a=enc.encode(text),crc=crc32(a);const l=new Uint8Array(30+n.length),lv=new DataView(l.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint32(14,crc,true);lv.setUint32(18,a.length,true);lv.setUint32(22,a.length,true);lv.setUint16(26,n.length,true);l.set(n,30);parts.push(l,a);const c=new Uint8Array(46+n.length),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,a.length,true);cv.setUint32(24,a.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);c.set(n,46);central.push(c);cdSize+=c.length;offset+=l.length+a.length;}const e=new Uint8Array(22),ev=new DataView(e.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);return new Blob([...parts,...central,e],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});}
function xesc(x){return String(x??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function colName(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function downloadBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
function exportWorkbook(sheets,name){const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rels='http://schemas.openxmlformats.org/package/2006/relationships',office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';const f={};f['[Content_Types].xml']=head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((s,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>';f['_rels/.rels']=head+`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;f['xl/workbook.xml']=head+`<workbook xmlns="${NS}" xmlns:r="${office}"><sheets>`+sheets.map((s,i)=>`<sheet name="${xesc(s.name.slice(0,31))}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')+'</sheets></workbook>';f['xl/_rels/workbook.xml.rels']=head+`<Relationships xmlns="${rels}">`+sheets.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${office}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')+`<Relationship Id="rId${sheets.length+1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`;f['xl/styles.xml']=head+`<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;sheets.forEach((s,i)=>{const cols=s.rows.reduce((max,row)=>Math.max(max,row.length),1);const last=colName(cols-1)+s.rows.length;f[`xl/worksheets/sheet${i+1}.xml`]=head+`<worksheet xmlns="${NS}"><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${Array.from({length:cols},(_,j)=>`<col min="${j+1}" max="${j+1}" width="${Math.min(38,Math.max(13,String(s.rows[0][j]??'').length+2))}" customWidth="1"/>`).join('')}</cols><sheetData>`+s.rows.map((r,ri)=>`<row r="${ri+1}">`+r.map((v,j)=>{if(v==null||v==='')return '';const ref=colName(j)+(ri+1),style=ri===0?' s="1"':s.dateCols?.includes(j)&&typeof v==='number'?' s="2"':'';return typeof v==='number'&&Number.isFinite(v)?`<c r="${ref}"${style}><v>${v}</v></c>`:`<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;}).join('')+'</row>').join('')+`</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;});downloadBlob(makeZip(f),name);}
window.CCExcel={readQC,exportWorkbook,headers:CC_HEADERS,downloadBlob};