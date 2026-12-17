/* 离线实物量表读取器。只读取数据及 Excel 公式缓存，不运行公式，不打开外部链接。 */
(() => {
  'use strict';
  const fail = message => { throw new Error(message); };
  const text = v => String(v ?? '').normalize('NFKC').trim().replace(/其它/g, '其他');
  const label = v => text(v).replace(/[^一-鿿]/g, '').replace(/^[一二三四五六](?=可供|加工|损失|终端|平衡|消费量)/, '');
  const present = v => v != null && v !== '';
  const LIMIT = 8 * 1024 * 1024, maxRows = 4096, maxCols = 256;
  const items = {
    available: ["可供本地区消费的能源量", "可供本地消费的能源量"],
    production: ["一次能源生产量"],
    inbound: ["外省调入量", "外省区市调入量", "调入量"],
    imports: ["进口量"],
    bunker_in: ["境内飞机和轮船在境外加油", "境内飞机和轮船在境外的加油量"],
    outbound: ["本省调出量", "本省区市调出量", "调出量"],
    exports: ["出口量"],
    bunker_out: ["境外飞机和轮船在境内加油", "境外飞机和轮船在境内的加油量"],
    stock: ["库存变动", "库存增减量", "库存变化量"],
    conversion: ["加工转换投入产出量", "加工转换投入产出", "加工转化投入产出量"],
    power: ["火力发电"],
    heating: ["供热"],
    washing: ["煤炭洗选"],
    coking: ["炼焦"],
    refining: ["炼油及煤制油", "炼油"],
    oil_reuse: ["油品再投入", "油品再投入量"],
    gasmaking: ["制气"],
    gas_reuse: ["制气再投入", "再投入量", "制气再投入量"],
    liquefaction: ["天然气液化", "液化天然气"],
    products: ["煤制品加工"],
    recovery: ["回收能", "回收能源"],
    loss: ["损失量", "能源损失量"],
    final: ["终端消费量", "终端能源消费量"],
    agriculture: ["农林牧渔业"],
    industry: ["工业"],
    feedstock: ["其中工业原材料", "用作原料材料", "其中用作原料材料", "用作原材料"],
    construction: ["建筑业"],
    transport: ["交通运输、仓储和邮政业", "交通运输仓储邮政业"],
    commerce: ["批发零售、住宿餐饮业", "批发和零售业住宿和餐饮业", "批发零售业住宿餐饮业"],
    other: ["其他"],
    household: ["居民生活"],
    urban: ["城镇", "城镇居民"],
    rural: ["乡村", "农村", "农村居民"],
    difference: ["平衡差额"],
    consumption: ["消费量合计"],
  };
  const itemMap = new Map();
  for (const [key, aliases] of Object.entries(items)) {
    for (const alias of aliases) itemMap.set(label(alias), key);
  }
  const optional = new Set('available conversion final urban rural difference consumption'.split(' '));
  const required = Object.keys(items).filter(id => !optional.has(id));
  const places = {
    内蒙古:'内蒙古自治区', 广西:'广西壮族自治区', 西藏:'西藏自治区',
    宁夏:'宁夏回族自治区', 新疆:'新疆维吾尔自治区', 全国:'全国',
    香港:'香港特别行政区', 澳门:'澳门特别行政区'
  };
  for (const p of '河北 山西 辽宁 吉林 黑龙江 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 海南 四川 贵州 云南 陕西 甘肃 青海 台湾 海岚 云川 北原'.split(' ')) places[p] = p+'省';
  for (const p of ['北京','上海','天津','重庆']) places[p] = p+'市';

  function metadata(sheets, filename) {
    const regions = new Set(), years = new Set();
    function collect(s, file) {
      for (const [short, full] of Object.entries(places)) {
        if (file ? s.includes(short) : [short,full].some(name =>
          s.split('能源平衡表')[0].replace(/[()年0-9_-]+$/, '').endsWith(name))) regions.add(full);
      }
      for (const m of s.matchAll(/(?:^|[^\d])((?:19|20)\d{2})(?!\d)/g)) years.add(m[1]);
    }
    for (const rows of Object.values(sheets)) {
      for (const row of rows.slice(0,10)) {
        const s = text((row || []).join('')).replace(/\s/g,'');
        if (s.includes('能源平衡表')) collect(s,false);
      }
    }
    const region = [...regions][0], year = [...years][0];
    if (regions.size > 1 || years.size > 1) fail('表中有多个地区或年份，请按一个地区一年一个文件拆分。');
    regions.clear(); years.clear();
    collect(text(filename),true);
    return {region:region || (regions.size===1 ? [...regions][0] : ''),
            year:year || (years.size===1 ? [...years][0] : '')};
  }

  function number(v, where) {
    let s = text(v).replace(/−/g,'-');
    if (!s) return 0;
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s=s.replace(/,/g,'');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) || !Number.isFinite(+s))
      fail(where+' 不是有效数字，请核对数值并重算公式。');
    return +s;
  }

  function parse(sheets, filename, config) {
    const spec = config?.品种;
    if (!spec || !Object.keys(spec).length) fail('请提供能源品种和单位参数。');
    const raw = {}, seen = new Set();
    for (const [sheet, rows] of Object.entries(sheets)) {
      const headers = [];
      rows.forEach((row, i) => {
        const names = Array.from(row || [], v => text(v).replace(/\s/g,'').replace('万百万千焦','百亿千焦'));
        // “液化天然气”也可指加工转换项目，只有带单位的品种才标识新表头。
        if (names.some(v=>v.includes('(') && Object.hasOwn(spec,v.split('(')[0])) ||
            (names.includes('项目') && names.some(v=>v.includes('(')))) headers.push({names,i});
      });
      headers.forEach(({names,i}, index) => {
        const body = rows.slice(i+1, headers[index+1]?.i ?? rows.length);
        const ref = sheet+' 第 '+(i+1)+' 行，', cols = [];
        names.forEach((name,j) => {
          const fuel = name.split('(')[0];
          if (!Object.hasOwn(spec,fuel)) {
            if (fuel && name.includes('(') && !/(合计|总计|小计)$/.test(fuel) &&
                !['项目','指标','总量','能源消费总量','备注','说明'].includes(fuel) &&
                body.some(row=>present(row?.[j]))) fail(ref+'发现未配置的列 '+name+'。');
            return;
          }
          if (seen.has(fuel)) fail(ref+fuel+'重复出现，请检查续表和工作表。');
          const expected = fuel+'('+spec[fuel].单位+')';
          if (!name.startsWith(expected)) fail(ref+fuel+'的单位有误，应为 '+expected+'。');
          cols.push([j,fuel]); seen.add(fuel);
        });
        if (!cols.length) return;
        let best = 0, col = -1;
        for (let j=0; j<cols[0][0]; j++) {
          const score = body.filter(r => itemMap.has(label(r?.[j]))).length;
          if (score>best) { best=score; col=j; }
        }
        if (col<0) fail(ref+'请在品种之前保留中文项目列。');
        const block = {};
        body.forEach((row,k) => {
          const key = itemMap.get(label(row?.[col])), where=sheet+' 第 '+(i+k+2)+' 行';
          if (!key) {
            if (cols.some(([j])=>present(row?.[j]))) fail(where+'的项目名无法识别。');
            return;
          }
          if (block[key]) fail(where+'的项目重复（'+items[key][0]+'）。');
          if (row.length<=cols[cols.length-1][0]) fail(where+'列数不足，请补齐空列。');
          block[key] = {};
          for (const [j,f] of cols) block[key][f] = number(row[j],where+'的'+f);
        });
        const lost = required.filter(id=>!block[id]);
        if (lost.length) fail(ref+'缺少必要项目 '+lost.map(id=>items[id][0]).join('、')+'。');
        if (Object.keys(raw).length && Object.keys(items).some(id=>!!raw[id]!==!!block[id]))
          fail(ref+'各续表的项目不一致。');
        for (const [id, values] of Object.entries(block)) Object.assign(raw[id] ??= {}, values);
      });
    }
    if (!seen.size) fail('未找到实物量表头，请在表头标明品种和单位，例如原煤(万吨)。');
    const missing = Object.keys(spec).filter(f=>!seen.has(f));
    if (missing.length) fail('缺少能源列或表头格式不符，请核对'+missing.join('、')+'。');
    return {raw, ...metadata(sheets,filename)};
  }

  function csv(buffer) {
    let s;
    try { s = new TextDecoder('utf-8',{fatal:true}).decode(buffer); }
    catch { s = new TextDecoder('gb18030',{fatal:true}).decode(buffer); }
    const rows = [];
    let row=[], v='', quoted=false, closed=false;
    for (let i=0;i<=s.length;i++) {
      const c = s[i] ?? '\n';
      if (quoted) {
        if (c!=='"') v+=c;
        else if (s[i+1]==='"') { v+='"'; i++; }
        else { quoted=false; closed=true; }
      } else if (c===',' || c==='\n' || c==='\r') {
        if (row.length>=maxCols || rows.length>=maxRows) fail('CSV 过大，请只保留单年实物量表。');
        row.push(v); v=''; closed=false;
        if (c!==',') { rows.push(row); row=[]; if(c==='\r' && s[i+1]==='\n') i++; }
      } else if (c==='"' && !v && !closed) quoted=true;
      else if (closed || c==='"') fail('CSV 引号或分隔符不正确。');
      else v+=c;
    }
    if (quoted) fail('CSV 存在未闭合的引号。');
    return rows;
  }

  // 只在内存里读取 ZIP 中被工作簿引用的 XML。限制实际解压量，防止异常压缩包耗尽内存。
  function zip(buffer) {
    const view = new DataView(buffer), bytes = new Uint8Array(buffer);
    const u16 = i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
    const bad = ()=>fail('无法解析 XLSX，请确认文件完整、未加密，或另存为 CSV。');
    const decoder = new TextDecoder('utf-8', {fatal:true});
    let end=bytes.length-22;
    while (end>=0 && end>=bytes.length-65557 && u32(end)!==0x06054b50) end--;
    if (end<0 || end<bytes.length-65557 || u16(end+8)!==u16(end+10) || u16(end+10)>2048) bad();
    let offset=u32(end+16), total=0;
    const entries = new Map();
    for (let i=0;i<u16(end+10);i++) {
      if (offset+46>end || u32(offset)!==0x02014b50 || u16(offset+8)&1) bad();
      const nameLen=u16(offset+28);
      const path=decoder.decode(bytes.subarray(offset+46,offset+46+nameLen));
      if (entries.has(path)) bad();
      entries.set(path,{method:u16(offset+10),size:u32(offset+24),packed:u32(offset+20),start:u32(offset+42)});
      offset+=46+nameLen+u16(offset+30)+u16(offset+32);
    }
    return async path => {
      if (!entries.has(path)) bad();
      const {method,size,packed,start} = entries.get(path);
      total+=size;
      if (size>LIMIT || total>4*LIMIT) fail('解压后表格过大，请只保留单年实物量表。');
      if (start+30>end || u32(start)!==0x04034b50 || ![0,8].includes(method)) bad();
      const p = start+30+u16(start+26)+u16(start+28);
      if (p+packed>end || (method===0 && size!==packed)) bad();
      let data=bytes.subarray(p,p+packed);
      if (method===8) {
        let ds;
        try { ds=new DecompressionStream('deflate-raw'); }
        catch { fail('浏览器不支持 XLSX 解压，请使用新版浏览器或将数据另存为 CSV。'); }
        const reader=new Blob([data]).stream().pipeThrough(ds).getReader();
        data=new Uint8Array(size);
        let written=0;
        for (;;) {
          const {value,done}=await reader.read();
          if (done) break;
          if (written+value.length>size) { await reader.cancel(); bad(); }
          data.set(value,written); written+=value.length;
        }
        if (written!==size) bad();
      }
      const xml=decoder.decode(data);
      if (/<!DOCTYPE|<!ENTITY/i.test(xml)) bad();
      return xml.replace(/<!--[\s\S]*?-->/g,'');
    };
  }

  // OOXML 的各数据标签不会自身嵌套。只识别这些标签，不构造活动 HTML 或解析外部实体。
  function decode(s) {
    return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_,e)=>
      e[0]!=='#' ? ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[e] :
      String.fromCodePoint(e[1]==='x'?parseInt(e.slice(2),16):Number(e.slice(1))));
  }
  function* tags(xml, name) {
    const re = new RegExp('<((?:[\\w.-]+:)?'+name+')(?=[\\s/>])([^<>]*)>', 'g');
    let m;
    while ((m=re.exec(xml))) {
      const a=Object.create(null);
      for (const pair of m[2].matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        a[pair[1]]=decode(pair[2]??pair[3]);
      }
      if (m[2].endsWith('/')) { yield [a,'']; continue; }
      const close='</'+m[1]+'>', end=xml.indexOf(close,re.lastIndex);
      if (end<0) fail('Excel 内部 XML 标签不完整。');
      yield [a,xml.slice(re.lastIndex,end)];
      re.lastIndex=end+close.length;
    }
  }
  function richText(xml) {
    let s='';
    for (const [,value] of tags(xml,'t')) s+=decode(value);
    return s.replace(/_x([a-f\d]{4})_/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
  }

  async function xlsx(buffer) {
    const load=zip(buffer), files=new Map(), shared=[], sheets=Object.create(null);
    const relations=await load('xl/_rels/workbook.xml.rels');
    for (const [a] of tags(relations,'Relationship')) {
      if (a.TargetMode==='External' || !a.Target) continue;
      const path=a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/'+a.Target.replace(/^\.\//,'');
      if (a.Type?.endsWith('/worksheet')) files.set(a.Id,path);
      if (a.Type?.endsWith('/sharedStrings')) {
        for (const [,si] of tags(await load(path),'si')) {
          if (shared.length>=100000) fail('Excel 字符串数量过多。');
          shared.push(richText(si));
        }
      }
    }
    let count=0, chars=0;
    for (const [a] of tags(await load('xl/workbook.xml'),'sheet')) {
      const path=files.get(a['r:id'] || a[Object.keys(a).find(k=>k.endsWith(':id'))]);
      if (!path) continue;
      if (sheets[a.name] || Object.keys(sheets).length>=32) fail('工作表过多或同名。');
      const xml=await load(path), rows=[];
      let width=0;
      for (const [cell,content] of tags(xml,'c')) {
        const m=/^([A-Z]{1,3})(\d+)$/.exec(cell.r || '');
        if (!m) fail('工作表缺少单元格地址，请另存为标准 XLSX。');
        let j=0;
        for (const letter of m[1]) j=j*26+letter.charCodeAt(0)-64;
        const r=+m[2];
        if (!content.trim()) continue;
        if (!r || r>maxRows || j>maxCols || ++count>150000) fail('工作表范围过大，请只保留单年实物量表。');
        const row=rows[r-1]??=[];
        if (Object.hasOwn(row,j-1)) fail('单元格地址重复 '+cell.r+'。');
        const val=tags(content,'v').next().value;
        let v=val ? decode(val[1]) : '';
        if (cell.t==='inlineStr') v=richText(content);
        else if (cell.t==='s') {
          if (!/^\d+$/.test(v) || shared[+v]===undefined) fail('共享文本索引无效 '+cell.r+'。');
          v=shared[+v];
        } else if (cell.t==='e' || cell.t==='b') v='#单元格类型错误';
        if (v==='' && !tags(content,'f').next().done) fail(a.name+' '+cell.r+' 的公式缺少结果，请在 Excel 中重算后保存。');
        chars+=v.length;
        if (chars>2*LIMIT) fail('工作表文本过多，请只保留单年实物量表。');
        row[j-1]=v;
        width=Math.max(width,j);
      }
      // 未存储的 Excel 尾部空格也应按零处理。CSV 则须保留对应的分隔符。
      rows.forEach(row=>{ row.length=width; });
      sheets[a.name]=rows;
    }
    return sheets;
  }
  async function read(file,config) {
    const ext=file.name.split('.').pop().toLowerCase();
    if (ext==='xls') fail('旧版 .xls 请另存为未加密的 .xlsx 或 CSV，也可以用配套 Python 程序读取未加密的 .xls。');
    if (!['csv','xlsx'].includes(ext)) fail('请选择 .xlsx 或 .csv 格式的实物量表。');
    if (file.size>LIMIT) fail('文件超过 8 MB，请只保留单年实物量表。');
    let sheets;
    try {
      const data=await file.arrayBuffer();
      sheets=ext==='csv' ? {[file.name]:csv(data)} : await xlsx(data);
    } catch (e) {
      if (/[一-鿿]/.test(e.message)) throw e;
      fail('无法读取文件，请核对格式、编码及是否加密。');
    }
    return parse(sheets,file.name,config);
  }
  globalThis.BalanceReader = {read, parse};
})();
