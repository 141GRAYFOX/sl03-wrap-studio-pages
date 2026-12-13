const databaseName='sl03-wrap-studio-design';
function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('design');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function transaction(mode,action){
  const db=await database();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('design',mode);
      const request=action(tx.objectStore('design'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
      tx.onerror=()=>reject(tx.error);
    });
  }finally{db.close();}
}
const modelKey=id=>`model:${id}`;
export async function loadLocalDesign(modelId){
  const saved=await transaction('readonly',store=>store.get(modelKey(modelId)));
  if(saved!==undefined||modelId!=='sl03')return saved;
  // The original studio used one unscoped key for SL03.
  return transaction('readonly',store=>store.get('current'));
}
export const saveLocalDesign=(modelId,data)=>transaction('readwrite',store=>store.put(data,modelKey(modelId)));
