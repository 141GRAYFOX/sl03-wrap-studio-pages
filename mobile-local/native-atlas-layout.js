// Sample in the editor projection, but always write into the native recipe's UV chart.
// SL03 and S07 keep their original curved bumper UVs even for a planar editor layer.
export const fixedBumper=(modelId,id)=>id===2&&(modelId==='sl03-app'||modelId==='s07');
export const mirrorTile=id=>id===8||id===9;
export function mobileAtlasLayout(uniforms,modelId,surfaces,fixedSides){
  const round=n=>Math.round(n*1e6)/1e6;
  return modelId+'-opaque-v1:'+JSON.stringify(uniforms.wrapBounds.value.map((v,i)=>{
    const curved=mirrorTile(i)?modelId==="sl03-app":fixedBumper(modelId,i)||(fixedSides&&i<2)||uniforms.wrapOptions.value[i].x>.5;
    const side=i<2&&curved&&surfaces?.regions[i].curved;
    const box=mirrorTile(i)||fixedBumper(modelId,i)||(i>=3&&uniforms.wrapOptions.value[i].x<0)?surfaces?.regions[i]?.[curved?"curved":"planar"]:side&&(side.atlasBounds||(fixedSides&&side));
    const values=box?[box.min.x,box.min.y,box.size.x,box.size.y]:[v.x,v.y,v.z,v.w];
    return [curved,...values.map(round)];
  }));
}
