// Rasterize the three-node mark without third-party packages.
import {deflateSync,crc32} from 'node:zlib';
import {writeFileSync} from 'node:fs';
function u32(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;}
function chunk(name,data){
  const b=Buffer.concat([Buffer.from(name),data]);
  return Buffer.concat([u32(data.length),b,u32(crc32(b))]);
}
function pixel(x,y){
  const d=Math.hypot;
  if(d(Math.max(0,Math.abs(x-32)-17),Math.max(0,Math.abs(y-32)-17))>15)return null;
  const white=[250,253,251],green=[113,239,183];
  const right=d(x-46,y-17),left=d(x-18,y-22),bottom=d(x-32,y-47);
  if(right<=7)return green;
  if(left<=6||bottom<=6.5)return white;
  const arc=d(Math.abs(x-32)-14,y-20);
  if(Math.abs(x-32)<=14&&y>=20&&Math.abs(arc-14)<2.5)return white;
  if((Math.abs(x-32)<2.5&&y>=33&&y<47)||(Math.abs(x-46)<2.5&&y>=17&&y<=22))return white;
  return [18,38,36];
}
for(const n of [16,32,48,128]){
  const raw=Buffer.alloc(n*(1+n*4));let i=0;
  for(let y=0;y<n;y++){
    i++;
    for(let x=0;x<n;x++){
      let count=0;const rgb=[0,0,0];
      for(let j=0;j<8;j++)for(let k=0;k<8;k++){
        const p=pixel((x+(j+.5)/8)*64/n,(y+(k+.5)/8)*64/n);
        if(p){count++;for(let c=0;c<3;c++)rgb[c]+=p[c];}
      }
      for(const v of rgb)raw[i++]=Math.round(v/(count||1));
      raw[i++]=Math.round(255*count/64);
    }
  }
  writeFileSync(new URL('../extension/icon'+n+'.png',import.meta.url),Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(n),u32(n),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
}
