/* 浏览器端导出核算结果快照。只写静态文本和数值，不嵌入源码、公式或链接。 */
(() => {
  'use strict';
  const xns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package';
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const xml = value => String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'\ufffd')
    .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
  const letter = i=>String.fromCharCode(65+i); // 当前最宽的汇总表为 18 列。
  const textWidth = s=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0);

  // 大类或环节表的量纲原来显示在网页表注中，导出时随字段保留。
  function header(name) {
    if (/^(能源消费|煤炭|油品|天然气|热力|电力|其他能源|合计|投入|产出|净额|净标准量)$/.test(name))
      return name+'（万吨标准煤）';
    if (/^(大类法排放|分品种排放|用电间接排放)$/.test(name)) return name+'（万吨 CO₂）';
    return name;
  }

  function tables(list) {
    const sheets=[{name:'地区年度汇总',head:summaryHead,rows:list.map(summaryLine)}];
    for (const {region,year,d} of list) {
      detailTables(d).forEach(([name,fields,rows],i)=>{
        const s=sheets[i+1] ??= {name,head:['地区','年份',...fields.map(header)],rows:[]};
        rows.forEach((row,j)=>{
          const values=[...row];
          // 网页中这两列为已格式化的百分比文字，取回未舍入的比率。
          if (name==='部门用能') values[2]=row[1]/d.total.final;
          if (name==='加工转换') values[4]=d.efficiency[['power','heating'][j]]?.[2] ?? null;
          s.rows.push([region,year,...values]);
        });
      });
    }
    return sheets;
  }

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

  function typeFor(field, value) {
    if (value==='需复核' || (field==='超差项数' && value>0)) return 'warning';
    if (typeof value!=='number') return 'text';
    if (field==='年份' || field==='超差项数') return 'integer';
    if (/效率|占比|比例|氧化率/.test(field)) return 'percent';
    if (/差额|差值|系数|因子|含碳量/.test(field)) return 'precision';
    return 'quantity';
  }
  function cell(ref, value, style) {
    const tag='<c r="'+ref+'" s="'+style+'"';
    if (value==null || value==='') return tag+'/>';
    if (typeof value==='number') {
      if (!Number.isFinite(value)) throw Error('结果存在无效数字，请复核原表及核算参数。');
      return tag+'><v>'+value+'</v></c>';
    }
    return tag+' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  }

  function worksheet({head,rows}) {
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
        if (j===1) v=Number(v);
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

  function workbook(sheets) {
    const files={}, refs=[], tabs=[], parts=[];
    function relation(type,target) {
      const id='rId'+(refs.length+1);
      refs.push('<Relationship Id="'+id+'" Type="'+office+'/'+type+'" Target="'+target+'"/>');
      return id;
    }
    function add(path,type,body) {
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
    const relationships=body=>prefix+'<Relationships xmlns="'+pkg+'/2006/relationships">'+body+'</Relationships>';
    files['_rels/.rels']=relationships('<Relationship Id="rId1" Type="'+office+'/officeDocument" Target="xl/workbook.xml"/>');
    files['xl/_rels/workbook.xml.rels']=relationships(refs.join(''));
    files['[Content_Types].xml']=prefix+'<Types xmlns="'+pkg+'/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="xml" ContentType="application/xml"/>'+parts.join('')+'</Types>';
    const zip=Downloads.zip(files);
    return zip.slice(0,zip.size,mime+'sheet');
  }

  globalThis.exportExcel = function exportExcel(list) {
    if (!Array.isArray(list)||!list.length) throw Error('请先选择需要导出的地区年度数据。');
    if (list.length>100) throw Error('单个 Excel 工作簿最多导出 100 份地区年度数据，请分批导出或下载全部 ZIP。');
    const stem=list.length===1 ? list[0].region+'_'+list[0].year : '多地区年度';
    Downloads.save(stem+'_核算结果.xlsx',workbook(tables(list)));
  };
})();
