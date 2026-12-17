/* 结果只在本机生成。ZIP 采用不压缩的 STORE 格式，无需网络或第三方库。 */
(() => {
  'use strict';

  function field(value) {
    let s = String(value ?? '');
    // 保护外部文件名等文本。负数类型保留数值，方便 Excel 继续计算。
    if (typeof value === 'string' &&
        (/^[\s\u0000-\u001f]*[=+@＝＋＠\-－]/u.test(s) || /^[\t\r\n]/.test(s))) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
  }

  function csv(rows) {
    return '\ufeff' + rows.map(row => row.map(field).join(',') + '\r\n').join('');
  }

  const encoder = new TextEncoder();
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
    table[i] = c;
  }
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zip(files) {
    const parts = [], directory = [];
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

  function save(filename,blobOrString,mime='text/plain') {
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

  globalThis.Downloads = {csv, zip, save};
})();
