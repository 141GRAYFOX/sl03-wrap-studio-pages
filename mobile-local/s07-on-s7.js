// Optional S07 visual model in explicitly verified S7 cache revisions.
// The browser calls this only after the existing stock/recipe/coverage checks.
export const S07_DONOR_SHA='80589eacc7911a1cc684d9c54e76d48b4817821a2f682751fa996060bf1eea61';
// Split body: handset tested. Original body: exact input, controller contract and mock restore checked.
const s7Targets=new Set([
  'ab81b95cd6ad6272144983113baddabe8a575f74d8e6688b8be69fd3e5eceba9',
  '1ee3c35f96b3154d48792d99f68e31771dbdcaad195252239cb5664a40b6ffd8',
]);
export const isS7CrossTargetSha=value=>s7Targets.has(value);
const serialized='CAB-ea1542da9391601a16f83b984b978dc6';
const assetPrefix='060000007330372e616200000d0200000100000067f0';
const rootPrefix='0400000000000000851a2ce2cfb6651300000000a226';
const encoder=new TextEncoder();
const hex=s=>Uint8Array.from(s.match(/../g).map(x=>parseInt(x,16)));
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const path=m=>'packages/com.ziz.controller/assetbundles/cars/'+m+'.prefab';
const stop=()=>{throw Error('S07 模型入口或版本不匹配，未写入手机。');};

async function record(file,prefix,size,expected){
  const needle=hex(prefix);
  let match;
  for(let at=file.indexOf(needle[0]);at>=0&&at+size<=file.length;at=file.indexOf(needle[0],at+1)){
    if(!needle.every((b,i)=>file[at+i]===b))continue;
    const candidate=file.subarray(at,at+size);
    if(await sha(candidate)!==expected)continue;
    if(match)stop();
    match=candidate;
  }
  if(!match)stop();
  return match;
}

function swapField(record,offset,from,to){
  const prior=encoder.encode(from),next=encoder.encode(to);
  const padded=Math.ceil(prior.length/4)*4;
  if(Math.ceil(next.length/4)*4!==padded||offset+4+padded>record.length)stop();
  const view=new DataView(record.buffer,record.byteOffset,record.byteLength);
  if(view.getUint32(offset,true)!==prior.length||!prior.every((b,i)=>record[offset+4+i]===b))stop();
  view.setUint32(offset,next.length,true);
  record.fill(0,offset+4,offset+4+padded);
  record.set(next,offset+4);
}

export async function retargetS07ToS7(output,donorHash,targetHash){
  if(donorHash!==S07_DONOR_SHA||!isS7CrossTargetSha(targetHash))stop();
  const node=output?.nodes?.find(v=>v.name===serialized);
  const {data}=output??{};
  if(!node||!(data instanceof Uint8Array)||node.offset<0||node.length<6464||node.offset+node.length>data.length)stop();
  const file=data.subarray(node.offset,node.offset+node.length);
  const a=await record(file,assetPrefix,6464,'89aac786e47345c3aab47d8a170be7f94f44a48793d33c46b0ed776505da0b7d');
  const r=await record(file,rootPrefix,67,'e1198847ce63a094b6b0dfffaf16b37c2af3a7ef1eb6eb758b7f12bfd090fed1');
  swapField(a,0,'s07.ab','s7.ab');
  swapField(a,6320,path('s07'),path('s7'));
  swapField(a,6424,'s07','s7');
  swapField(r,56,'S07','S7');
  if(await sha(a)!=='88a0c4bdd89e68023b999ef19e826ebc88134d7b16e08e4b0409eaf636fec9fe'||
     await sha(r)!=='b339a96516bb4037b7aa1a1e6806c77cfcd4cd1362d53b1418dab9df24b44978')stop();
}
