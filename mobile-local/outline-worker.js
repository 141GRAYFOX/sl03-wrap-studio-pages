import {outlineFromPhoneCache} from './read-cache-outline.js';
self.onmessage=async ({data})=>{
  try{
    const path=outlineFromPhoneCache(new Uint8Array(await data.blob.arrayBuffer()));
    self.postMessage({path});
  }catch{
    self.postMessage({path:null});
  }
};
