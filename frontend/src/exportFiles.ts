/** 浏览器本地文件编码与下载，无服务器请求。全部报表只包含数值与静态文本。 */
import type { Cell } from './types'
export type Grid = {name: string, heads: string[], rows: Cell[][]}

function field(value: Cell) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw Error('结果包含无效数值。');
  let s = String(value ?? '');
  // 保护外部文件名等文本。负数类型保留数值，方便 Excel 继续计算。
  if (typeof value === 'string' &&
      (/^[\s\u0000-\u001f]*[=+@＝＋＠\-－]/u.test(s) || /^[\t\r\n]/.test(s))) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
}

export function csv(rows: Cell[][]) {
  return '\ufeff' + rows.map(row => row.map(field).join(',') + '\r\n').join('');
}

const encoder = new TextEncoder();
const table = new Uint32Array(256);
for (let i = 0; i < table.length; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  table[i] = c;
}
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function zip(files: Record<string, string>) {
  const parts: BlobPart[] = [], directory: BlobPart[] = [];
  let offset = 0, directorySize = 0;
  const now = new Date();
  const time = (now.getHours()<<11) | (now.getMinutes()<<5) | (now.getSeconds()>>1);
  const date = ((now.getFullYear()-1980)<<9) | ((now.getMonth()+1)<<5) | now.getDate();
  const entries = Object.entries(files);
  const tooLarge = () => { throw new Error('导出内容太大，请分批下载。'); };
  if (entries.length >= 65535) tooLarge();
  for (const [path,content] of entries) {
    if (/[\0\\]|^[A-Za-z]:/.test(path) || path.split('/').some(p => !p || p==='.' || p==='..'))
      throw new Error('导出文件的相对路径不合法，请检查地区名称。');
    const name = encoder.encode(path), data = encoder.encode(content);
    const checksum = crc32(data);
    if (name.length > 65535 || offset + data.length >= 0xffffffff) tooLarge();
    // 本地文件头与中央目录共享版本、编码、校验和、大小及名称长度。
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true);
    header.setUint16(4,20,true);
    header.setUint16(6,0x0800,true); // UTF-8 文件名
    header.setUint16(10,time,true);
    header.setUint16(12,date,true);
    header.setUint32(14,checksum,true);
    header.setUint32(18,data.length,true);
    header.setUint32(22,data.length,true);
    header.setUint16(26,name.length,true);
    parts.push(header.buffer,name,data);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);
    central.setUint16(4,20,true);
    new Uint8Array(central.buffer,6,26).set(new Uint8Array(header.buffer,4,26));
    central.setUint32(42,offset,true);
    directory.push(central.buffer,name);
    directorySize += central.byteLength + name.length;
    offset += header.byteLength + name.length + data.length;
  }
  if (offset + directorySize + 22 >= 0xffffffff) tooLarge();
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,entries.length,true);
  end.setUint16(10,entries.length,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end.buffer],{type:'application/zip'});
}

export function save(filename: string, blobOrString: Blob | string, mime='text/plain') {
  const blob = blobOrString instanceof Blob ? blobOrString : new Blob([blobOrString],{type:mime});
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = filename;
    link.hidden = true;
    (document.querySelector?.('dialog[open]') || document.body).appendChild(link);
    link.click();
  } finally {
    link.remove();
    // 某些浏览器在下一轮事件循环才读取 Blob。
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

// 只在浏览器生成 OpenXML 快照，文本字段以 inlineStr 输出，不执行公式。
const xns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const xml = (value: string) => String(value)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'\ufffd')
  .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]!);
const letter = (i: number)=>String.fromCharCode(65+i); // 当前最宽的汇总表为 18 列。
const textWidth = (s: string)=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0);

// 样式 0、1 分别为普通和表头。正文的两套样式用于交替行底色。
const types=['text','integer','quantity','percent','precision','warning'];
function styles() {
  const formats=[0,1,4,10,164,0];
  const body=[0,3].flatMap(fill=>types.map((type,j)=>{
    const text=type==='text'||type==='warning';
    return '<xf numFmtId="'+formats[j]+'" fontId="'+(type==='warning'?2:0)+'" fillId="'+fill+
      '" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1" applyNumberFormat="1">'+
      '<alignment vertical="center" horizontal="'+(text?'left':'right')+'" wrapText="'+(text?1:0)+'"/></xf>';
  }));
  return prefix+'<styleSheet xmlns="'+xns+'">'+
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.000000"/></numFmts>'+
    '<fonts count="3">'+['173934','FFFFFF','A24313'].map((rgb,i)=>
      '<font>'+(i?'<b/>':'')+'<sz val="11"/><color rgb="FF'+rgb+'"/><name val="Calibri"/></font>').join('')+
    '</fonts><fills count="4"><fill><patternFill patternType="none"/></fill>'+
    '<fill><patternFill patternType="gray125"/></fill>'+
    ['104E49','F1F7F6'].map(rgb=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+rgb+
      '"/><bgColor indexed="64"/></patternFill></fill>').join('')+
    '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="'+(body.length+2)+'"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">'+
    '<alignment vertical="center" horizontal="center" wrapText="1"/></xf>'+body.join('')+
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function typeFor(field: string, value: Cell) {
  if (value==='需复核' || (field==='超差项数' && typeof value==='number' && value>0)) return 'warning';
  if (typeof value!=='number') return 'text';
  if (field==='年份' || field==='超差项数') return 'integer';
  if (/效率|占比|比例|氧化率/.test(field)) return 'percent';
  if (/差额|差值|系数|因子|含碳量/.test(field)) return 'precision';
  return 'quantity';
}
function cell(ref: string, value: Cell, style: number) {
  const tag='<c r="'+ref+'" s="'+style+'"';
  if (value==null || value==='') return tag+'/>';
  if (typeof value==='number') {
    if (!Number.isFinite(value)) throw Error('结果存在无效数字，请复核原表及核算参数。');
    return tag+'><v>'+value+'</v></c>';
  }
  return tag+' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
}

function worksheet({heads:head, rows}: Grid) {
  const range='A1:'+letter(head.length-1)+(rows.length+1);
  const widths=head.map(h=>h==='年份'?11:Math.max(16,Math.min(27,textWidth(h)+5)));
  for (const row of rows) row.forEach((v,j)=>{
    if (typeof v==='string') widths[j]=Math.max(widths[j],Math.min(54,textWidth(v)+4));
  });
  const cols=widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>');
  const lines=['<row r="1" ht="44" customHeight="1">'+head.map((h,j)=>cell(letter(j)+'1',h,1)).join('')+'</row>'];
  rows.forEach((row,i)=>{
    const n=i+2;
    let height=21;
    const cells=row.map((v,j)=>{

      if (typeof v==='string') {
        const count=v.split(/\r\n?|\n/).reduce((total,line)=>total+Math.max(1,Math.ceil(textWidth(line)/(widths[j]-3))),0);
        height=Math.max(height,Math.min(400,count*17+4));
      }
      const style=2+(i%2)*types.length+types.indexOf(typeFor(head[j],v));
      return cell(letter(j)+n,v,style);
    });
    lines.push('<row r="'+n+'" ht="'+height+'" customHeight="1">'+cells.join('')+'</row>');
  });
  return prefix+'<worksheet xmlns="'+xns+'"><dimension ref="'+range+'"/>'+
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0">'+
    '<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/>'+
    '<selection pane="bottomRight" activeCell="C2" sqref="C2"/></sheetView></sheetViews>'+
    '<sheetFormatPr defaultRowHeight="21"/><cols>'+cols.join('')+'</cols>'+
    '<sheetData>'+lines.join('')+'</sheetData><autoFilter ref="'+range+'"/></worksheet>';
}

export function workbook(sheets: Grid[]) {
  const files: Record<string, string> = {}, refs: string[] = [], tabs: string[] = [], parts: string[] = [];
  function relation(type: string, target: string) {
    const id='rId'+(refs.length+1);
    refs.push('<Relationship Id="'+id+'" Type="'+office+'/'+type+'" Target="'+target+'"/>');
    return id;
  }
  function add(path: string, type: string, body: string) {
    parts.push('<Override PartName="/xl/'+path+'" ContentType="'+mime+type+'+xml"/>');
    files['xl/'+path]=body;
  }
  sheets.forEach((s,i)=>{
    const target='worksheets/sheet'+(i+1)+'.xml';
    const id=relation('worksheet',target);
    tabs.push('<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="'+id+'"/>');
    add(target,'worksheet',worksheet(s));
  });
  relation('styles','styles.xml');
  add('styles.xml','styles',styles());
  add('workbook.xml','sheet.main',prefix+'<workbook xmlns="'+xns+'" xmlns:r="'+office+'">'+
    '<bookViews><workbookView activeTab="0"/></bookViews><sheets>'+tabs.join('')+'</sheets></workbook>');
  const relationships=(body: string)=>prefix+'<Relationships xmlns="'+pkg+'/2006/relationships">'+body+'</Relationships>';
  files['_rels/.rels']=relationships('<Relationship Id="rId1" Type="'+office+'/officeDocument" Target="xl/workbook.xml"/>');
  files['xl/_rels/workbook.xml.rels']=relationships(refs.join(''));
  files['[Content_Types].xml']=prefix+'<Types xmlns="'+pkg+'/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+parts.join('')+'</Types>';
  const archive=zip(files);
  return archive.slice(0,archive.size,mime+'sheet');
}
