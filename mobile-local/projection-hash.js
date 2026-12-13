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
  cc:'bfb7cb81fdc1e6f13f615bae72812725ec9438f2b099f644c366e61b8ff8474d',
  pp:'dc700e85395407645f8f61b789cda1f4b218a2e0427b2abf2c59794353f51b06',
  pc:'1e4744cd4a826258ffed956555636b82f77b96cf757829459f5718426c4db09e',
  cp:'87c02394c40cae2eea74b9a3e62eda5a2c279e7a6a4a357325c23e1c7b8eb3d8',
};

export function projectionHash(plan,layout){
  if(typeof plan?.layout!=='string'||typeof layout!=='string')return null;
  if(plan.layout===layout)return plan.skeletonSha256;
  const prefix='l06-opaque-v1:';
  const glass=plan.cornerCount===279234&&plan.skeletonSha256===glassHashes.cc;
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
