// The worker and editor must agree on where a paint tile becomes glass.
const modelsWithSpoilerTile=id=>id==='s05'||id==='l07';
export const mobileSideGlassTile=(id,side)=>modelsWithSpoilerTile(id)&&side===0?15:10+side;
export const mobileRoofGlassTile=id=>id==='g318'?15:7;
export const mobileRearGlassTile=12;
export const mobileGlassTiles=id=>[mobileSideGlassTile(id,0),mobileSideGlassTile(id,1),mobileRearGlassTile,mobileRoofGlassTile(id)];
