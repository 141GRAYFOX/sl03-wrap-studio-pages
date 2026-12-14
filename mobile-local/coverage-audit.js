// Blue in the coverage mask records the artwork's own region. Red remains
// final film opacity. Side bleed cannot satisfy an independent bumper check.
export const COVERAGE_VERSION=1;
export function requireRegionCoverage(expected,pixels,onCheck){
  if(!Array.isArray(expected)||expected.length>13||!(pixels instanceof Uint8Array||pixels instanceof Uint8ClampedArray)||pixels.length%4)
    throw Error('车衣分区校验数据无效，请回工作室重新生成。');
  const seen=new Set();
  for(const row of expected){
    if(!Number.isInteger(row?.id)||row.id<0||row.id>12||seen.has(row.id)||
       typeof row.label!=='string'||!row.label||row.label.length>40||
       typeof row.artwork!=='boolean'||typeof row.color!=='boolean'||!(row.artwork||row.color))
      throw Error('车衣分区校验数据无效，请回工作室重新生成。');
    seen.add(row.id);
  }
  if(!expected.length)return;
  const ink=new Uint8Array(13), tint=new Uint8Array(13);
  for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+3]!==255||!pixels[i])continue;
    const mark=pixels[i+2], id=(mark&15)-1;
    if(id>=0&&id<13){
      if(mark&16)ink[id]=1;
      if(mark&32)tint[id]=1;
    }
    if(mark&64)ink[5]=1;
    if(mark&128)tint[5]=1;
  }
  const missing=[];
  let done=0;
  for(const r of expected){
    if((r.artwork&&!ink[r.id])||(r.color&&!tint[r.id]))missing.push(r.label);
    else onCheck?.(++done,expected.length,r.label);
  }
  if(missing.length)throw Error('未写入手机：「'+missing.join('、')+'」没有有效贴图覆盖。请回工作室检查图层位置、缩放或透明区域。');
}
