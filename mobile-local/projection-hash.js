const planar=[
  [false,-2.399419,0.258832,4.773627,1.208866],
  [false,-2.374208,0.258832,4.773627,1.208869],
];
// Keys indicate left/right planar (p) or curved (c). UVs change the skeleton digest.
const hashes={
  pp:'78ba5e74019418398a1a32f43ddac0e0b01cde48ed84362b616c5f80c62eddae',
  pc:'85b493c9c2d67d1b0679e664dc2bd77436fa6f2bd5f573ec9ae83fde35b4000c',
  cp:'ba76be61ade487558a005e513deddc289de310811a07f5638ce70b09b79ff234',
};

const glassHashes={
  cc:'bc90004a5e256833e8379be534d4b702723c2c469869cd8e4f87fc3401b218da',
  pp:'0bd2d4db6ca55d182b945580eee8efb1723fda43da4d3129d10fc52da4d5a0fa',
  pc:'3b8fd015b1c72238465a735c1fae2b1f00b24144b623dc4e58e1881b32814d94',
  cp:'62e35e0d1e3cef4c157addba44aed091e9c3671f2186c16ea77681d5f302134b',
};

export function projectionHash(plan,layout){
  if(typeof plan?.layout!=='string'||typeof layout!=='string')return null;
  if(plan.layout===layout)return plan.skeletonSha256;
  const prefix='l06-opaque-v1:';
  const glass=plan.cornerCount===281022&&plan.skeletonSha256===glassHashes.cc;
  if(plan.manifest?.modelId!=='l06'||(!glass&&(plan.cornerCount!==268212||
     plan.skeletonSha256!=='9e785ffe4bb11d3687b2d4818a3c5b43a1894eaeb99dbd7eb41e76fd2f55ccb3'))||
     !plan.layout.startsWith(prefix))return null;
  const bounds=JSON.parse(plan.layout.slice(prefix.length));
  for(const [mode,hash] of Object.entries(glass?glassHashes:hashes)){
    const variant=bounds.map((box,i)=>mode[i]==='p'?planar[i]:box);
    if(prefix+JSON.stringify(variant)===layout)return hash;
  }
  return null;
}
