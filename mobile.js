import {models,modelFor} from './models/catalog.js';
import {readMobile} from './mobile-storage.js';
const get=id=>document.getElementById(id);
const params=new URL(location.href).searchParams;
const model=modelFor(params.get('model'));
if(model)get('recovery').href='./mobile-usb.html?model='+encodeURIComponent(model.id);

function link(entry,text,preset){
  const a=document.createElement('a'),query=new URLSearchParams({model:entry.id});
  if(preset)query.set('preset',preset);
  a.href='./?'+query;
  a.textContent=text;
  return a;
}
const profiles=await fetch('./models/mobile-profiles.json').then(r=>{
  if(!r.ok)throw Error('无法加载手机替换车型。');
  return r.json();
}).catch(error=>{get('status').textContent=error.message;return {};});
for(const entry of models)if(Object.prototype.hasOwnProperty.call(profiles,entry.id))get('editors').append(link(entry,entry.name));
try{
  const list=await readMobile('vehicles')??[];
  for(const {modelId,name,id} of list){
    const entry=modelFor(modelId);
    if(!entry)continue;
    const li=document.createElement('li');
    li.append(link(entry,name+' · '+entry.label,id));get('vehicles').append(li);
  }
  if(model&&params.get('draft')==='1'&&await readMobile('draft:'+model.id)){
    const li=document.createElement('li');
    li.append(link(model,'打开以前从工作室带入的设计','legacy-draft'));get('vehicles').append(li);
  }
  if(!get('vehicles').children.length&&!get('status').textContent)get('status').textContent='此浏览器没有已保存的车辆配置。';
}catch{get('status').textContent='无法读取此浏览器的车辆配置。';}
