// Binary output is generated offline. ZIP store mode is shared by DOCX and paged images.
const encoder=new TextEncoder();
const bytes=s=>typeof s==='string'?encoder.encode(s):s;
function pack(...fields){
  const data=new Uint8Array(fields.reduce((n,[w])=>n+w,0));
  let at=0;
  for(const [width,value] of fields)for(let i=0;i<width;i++)data[at++]=value>>>(8*i);
  return data;
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
  return n;
});
function crc(data){
  let c=-1;
  for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);
  return ~c;
}
export function zip(files,type='application/zip'){
  const local=[],central=[];
  let offset=0,size=0;
  for(const [path,value] of files){
    const name=bytes(path),data=bytes(value);
    const common=pack([2,20],[2,2048],[2,0],[2,0],[2,33],[4,crc(data)],[4,data.length],[4,data.length],[2,name.length],[2,0]);
    local.push(pack([4,0x04034b50]),common,name,data);
    central.push(pack([4,0x02014b50],[2,20]),common,pack([2,0],[2,0],[2,0],[4,0],[4,offset]),name);
    offset+=30+name.length+data.length;
    size+=46+name.length;
  }
  return new Blob([...local,...central,pack([4,0x06054b50],[4,0],[2,files.length],[2,files.length],[4,size],[4,offset],[2,0])],{type});
}
export const xml=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function docx(lines){
  const para=lines.map(({text,heading})=>'<w:p><w:r><w:rPr>'+(heading?'<w:b/><w:sz w:val="30"/>':'<w:sz w:val="22"/>')+'</w:rPr><w:t xml:space="preserve">'+xml(text)+'</w:t></w:r></w:p>').join('');
  return zip([
    ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+para+'<w:sectPr/></w:body></w:document>']
  ],'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
const W=1240,H=1754;
export function paginate(lines,ctx){
  const pages=[[]];
  let y=88;
  for(const {text,heading} of lines){
    const size=heading?34:25,step=heading?60:42;
    ctx.font=(heading?'bold ':'')+size+'px system-ui';
    const chars=Array.from(text);
    let start=0;
    do{
      if(y>H-78){pages.push([]);y=88;}
      let lo=start+1,hi=Math.min(start+160,chars.length);
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        if(ctx.measureText(chars.slice(start,mid).join('')).width>W-152)hi=mid-1;
        else lo=mid;
      }
      pages.at(-1).push({text:chars.slice(start,lo).join(''),y,size,heading});
      start=lo;y+=step;
    }while(start<chars.length);
    y+=heading?10:2;
  }
  return pages;
}
export function svg(page){
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'"><rect width="100%" height="100%" fill="white"/><g font-family="system-ui,sans-serif" fill="#222">'+
    page.map(l=>'<text x="76" y="'+l.y+'" font-size="'+l.size+'" font-weight="'+(l.heading?700:400)+'" xml:space="preserve">'+xml(l.text)+'</text>').join('')+'</g></svg>';
}
// Each A4 page embeds a JPEG, so CJK text needs no external fonts.
export function pdf(images){
  const blocks=[],positions=[0];
  let count=0;
  function write(data){const b=bytes(data);blocks.push(b);count+=b.length;}
  function object(...parts){
    positions.push(count);write((positions.length-1)+' 0 obj\n');
    parts.forEach(write);write('\nendobj\n');
  }
  write('%PDF-1.4\n%Twigo\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  images.forEach((data,i)=>{
    const id=3+i*3;
    object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Pic '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>');
    const draw='q 595 0 0 842 0 0 cm /Pic Do Q';
    object('<< /Length '+draw.length+' >>\nstream\n',draw,'\nendstream');
    object('<< /Type /XObject /Subtype /Image /Width '+W+' /Height '+H+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>\nstream\n',data,'\nendstream');
  });
  const start=count;
  write('xref\n0 '+positions.length+'\n0000000000 65535 f \n');
  for(const pos of positions.slice(1))write(String(pos).padStart(10,'0')+' 00000 n \n');
  write('trailer\n<< /Size '+positions.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(blocks,{type:'application/pdf'});
}
export async function pagesFile(lines,kind,check){
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d');
  const pages=paginate(lines,ctx),output=[];
  if(pages.length>250)throw Error('超过 250 页，请缩小范围或导出 Markdown。');
  for(const page of pages){
    check();
    if(kind==='svg'){output.push(bytes(svg(page)));continue;}
    ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#222';
    for(const l of page){ctx.font=(l.heading?'bold ':'')+l.size+'px system-ui';ctx.fillText(l.text,76,l.y);}
    const blob=await new Promise(resolve=>c.toBlob(resolve,kind==='pdf'?'image/jpeg':'image/png',.94));
    output.push(new Uint8Array(await blob.arrayBuffer()));
  }
  if(kind==='pdf')return {ext:kind,blob:pdf(output)};
  if(output.length===1)return {ext:kind,blob:new Blob(output,{type:kind==='svg'?'image/svg+xml':'image/png'})};
  return {ext:'zip',blob:zip(output.map((data,i)=>[String(i+1).padStart(3,'0')+'.'+kind,data]))};
}
