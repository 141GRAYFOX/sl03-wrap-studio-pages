const database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('deepal-mobile-wrap',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('records');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});

async function transaction(mode,run){
  const db=await database;
  return new Promise((resolve,reject)=>{
    const txn=db.transaction('records',mode);
    const request=run(txn.objectStore('records'));
    txn.oncomplete=()=>resolve(request.result);
    txn.onabort=()=>reject(txn.error??new Error('浏览器保存失败'));
  });
}

export const readMobile=(key)=>transaction('readonly',store=>store.get(key));
export const saveMobile=(key,value)=>transaction('readwrite',store=>store.put(value,key));

export const saveVehicle=vehicle=>editVehicles(cars=>cars.some(car=>car.id===vehicle.id)
  ?cars.map(car=>car.id===vehicle.id?vehicle:car):[...cars,vehicle]);
export const deleteVehicle=id=>editVehicles(cars=>cars.filter(car=>car.id!==id));

async function editVehicles(edit){
  const db=await database;
  return new Promise((resolve,reject)=>{
    const txn=db.transaction('records','readwrite');
    const store=txn.objectStore('records');
    const request=store.get('vehicles');
    let updated;
    request.onsuccess=()=>{
      const cars=request.result??[];
      updated=edit(cars);
      store.put(updated,'vehicles');
    };
    txn.oncomplete=()=>resolve(updated);
    txn.onabort=()=>reject(txn.error??new Error('车辆配置保存失败'));
  });
}
