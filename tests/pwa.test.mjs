import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {keepSnapshot, readSnapshot, forgetSnapshot, setupPwa} from '../pwa.js';

const read = path => fs.readFileSync(new URL('../'+path,import.meta.url));
const scope = 'https://example.github.io/tennis-court-reservation/';
const db = {reservations:[{id:'a',court:'Ana Kort',date:'2030-01-01',startTime:'16:00',
  customerName:'Gül',notes:'omit',phone:'omit'}],
  courses:[{id:'b',court:'Ana Kort',startDate:'2030-01-01',dayOfWeek:1,startTime:'18:00',
    courseName:'Örnek',skipDates:['2030-01-08'],endDate:'2030-02-01'}]};
function store() {
  const values = new Map();
  return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values};
}

test('manifest installs at the project root and declares valid launcher icons',()=>{
  const m=JSON.parse(read('manifest.webmanifest'));
  for(const field of [m.id,m.start_url,m.scope]) assert.equal(new URL(field,scope).href,scope);
  assert.equal(m.display,'standalone');
  assert.ok(m.icons.some(i=>i.purpose==='maskable'));
  assert.deepEqual(m.icons.filter(i=>i.purpose==='any').map(i=>i.sizes),['192x192','512x512']);
  for (const icon of m.icons) {
    const png=read(icon.src);
    assert.equal(png.readUInt32BE(0),0x89504e47);
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),icon.sizes);
  }
});

test('confirmed offline copy is minimal, validated, and cleared on sign-out',()=>{
  globalThis.localStorage=store();
  globalThis.sessionStorage=store();
  keepSnapshot(db,10,true,false);
  assert.equal(readSnapshot(true).data.reservations[0].customerName,'Gül');
  assert.equal(readSnapshot(false).data.reservations[0].customerName,'—');
  assert.doesNotMatch([...localStorage.values.values()].join(''),/Gül|Örnek|omit/);
  assert.doesNotMatch([...sessionStorage.values.values()].join(''),/omit/);
  keepSnapshot(db,20,true,true);
  assert.equal(readSnapshot(true).data.courses[0].courseName,'Örnek');
  assert.equal(readSnapshot(true).data.courses[0].skipDates[0],'2030-01-08');
  assert.equal(readSnapshot(false),undefined);
  localStorage.setItem('tcr_confirmed_v1','{"named":true,"stamp":1,"data":{}}');
  assert.equal(readSnapshot(true),undefined);
  keepSnapshot(db,30,false,false);
  assert.equal(readSnapshot(false).stamp,30);
  forgetSnapshot();
  assert.equal(readSnapshot(true),undefined);
});

test('precache is complete and serves offline navigation without intercepting reservations',async()=>{
  const handlers={}, files=new Set(), deleted=[];
  const self={registration:{scope},addEventListener:(type,fn)=>handlers[type]=fn,clients:{claim:async()=>{}}};
  const cache={addAll: async requests=>{
    for(const req of requests){
      assert.equal(req.cache,'reload');
      assert.ok(req.url.startsWith(scope));
      const file=req.url.slice(scope.length).split('?')[0];
      assert.ok(read(file).length);
      files.add(req.url);
    }
  },match:async url=>files.has(url)?url:undefined};
  const caches={open:async()=>cache,keys:async()=>['other-project','tennis-court-reservation:shell:old'],
    delete:async k=>deleted.push(k)};
  vm.runInNewContext(read('service-worker.js').toString(),{self,caches,URL,Request});
  for(const step of ['install','activate']) {
    let p;
    handlers[step]({waitUntil:task=>p=task});
    await p;
  }
  assert.deepEqual(deleted,['tennis-court-reservation:shell:old']);
  for(const path of ['index.html','app.js','pwa.js','storage.js']) {
    for (const [,asset] of read(path).toString().matchAll(/(?:src="|href="|from ')([^"'#]+)["']/g))
      assert.ok(files.has(new URL(asset,scope).href),asset);
  }
  function handle(url,mode='navigate',method='GET',headers=new Headers()) {
    let result;
    handlers.fetch({request:{url,mode,method,headers},respondWith:r=>result=r});
    return result;
  }
  assert.equal(await handle(scope+'?v=old'),scope+'index.html');
  const app = new URL(read('index.html').toString().match(/src="(app\.js[^"]*)"/)[1],scope).href;
  assert.equal(await handle(app,'cors'),app);
  for(const path of [scope+'data/reservations.json','https://api.github.com/repos/test',scope+'other'])
    assert.equal(handle(path),undefined);
  assert.equal(handle(scope,'navigate','PUT'),undefined);
  assert.equal(handle(scope,'navigate','GET',new Headers({Authorization:'demo'})),undefined);
});

test('Android has manual instructions, native install prompt and standalone detection',async()=>{
  const handlers={};
  globalThis.window={addEventListener:(event,fn)=>handlers[event]=fn};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,userAgent:'Android'}});
  globalThis.matchMedia=()=>({matches:false});
  const install={};
  let prompted=0,guide;
  const controls={install,help:key=>guide=key};
  setupPwa(controls);
  await install.onclick();
  assert.equal(guide,'androidSteps');
  handlers.beforeinstallprompt({preventDefault(){},prompt:async()=>prompted++,userChoice:Promise.resolve({outcome:'accepted'})});
  await install.onclick();
  assert.equal(prompted,1);
  assert.equal(install.hidden,true);
  globalThis.matchMedia=()=>({matches:true});
  setupPwa(controls);
  assert.equal(install.hidden,true);
});
