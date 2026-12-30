// Run with node --test tests/schedule.test.mjs (Node 22.12+). No live API calls.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validate, at, change, now, past, suggestions, plus, weekday} from '../schedule.js';
import {save,load} from '../storage.js';

const empty = () => ({reservations:[], courses:[]});
const date = '2080-01-01', time = '19:00';
const entry = {id:'1',date,time,name:'İpek'};
const once = change(empty(),entry);
const course = change(empty(),{...entry,weekly:true});
const row = course.courses[0];
const next = plus(date,7);
const third = plus(date,14);
const edit = {source:row, on:next, scope:'once', name:'Ömer', date:next, time:'20:00', id:'2'};
const move = {...entry,source:once.reservations[0],on:date,date:next};
const occupied = {code:'occupied'};

test('Istanbul day boundary, clock and weekly arithmetic',()=>{
  assert.deepEqual(now(new Date('2026-12-31T21:02:00Z')),{date:'2027-01-01',time:'00:02'});
  assert.equal(weekday(date),weekday(next));
  assert.equal(past(date,time,{date,time:'19:01'}),true);
  assert.throws(()=>change(empty(),entry,{date,time:'19:01'}),{code:'elapsed'});
});
test('old format still loads, malformed records and duplicate IDs fail',()=>{
  assert.deepEqual(validate({reservations:[]}), empty());
  for(const val of [null,{}, {reservations:[null]}, {reservations:[],courses:null},
    {reservations:[...once.reservations,...once.reservations]},
    {...course,courses:[{...row,dayOfWeek:12}]}, {...course,courses:[{...row,startDate:'2080-02-30'}]}])
    assert.throws(()=>validate(val),{code:'invalid'});
});
test('multiple historical entries remain detectable without automatic deletion',()=>{
  const old = {...once,reservations:[...once.reservations,{...once.reservations[0],id:'other'}]};
  assert.equal(at(validate(old),date,time).length,2);
  assert.throws(()=>change(old,entry),occupied);
  assert.equal(change(old,{...entry,id:'new',date:next}).reservations.length,3);
});
test('reschedule and rename in one update, source retained if occupied',()=>{
  const revised = change(once,{...move,name:'Çağla'});
  assert.equal(at(revised,date,time).length,0);
  assert.equal(at(revised,next,time)[0].customerName,'Çağla');
  const full = change(once,{...entry,date:next,id:'2'});
  assert.throws(()=>change(full,move),occupied);
  assert.equal(at(full,date,time).length,1);
  assert.throws(()=>change(revised,move),{code:'changed'});
});
test('turn a booking into an inclusive finite course',()=>{
  const d = change(once,{...move,date,weekly:true,end:next});
  assert.equal(d.reservations.length,0);
  assert.deepEqual([date,next,third].map(x=>at(d,x,time).length),[1,1,0]);
  assert.throws(()=>change(once,{...move,weekly:true,end:date}),{code:'badEnd'});
});
test('detect clashes with future one-offs and courses in either order',()=>{
  const far = plus(date,7*165);
  for (const weekly of [true,false]) {
    const other = change(empty(),{...entry,id:'far',date:far,weekly});
    assert.throws(()=>change(other,{...entry,weekly:true}),{...occupied,date:far});
    assert.doesNotThrow(()=>change(other,{...entry,weekly:true,end:next}));
    assert.throws(()=>change(course,{...entry,id:'far',date:far,weekly}),occupied);
  }
});
test('skip a conflicting one-off only after explicit confirmation',()=>{
  const existing = change(empty(),{...entry,id:'other',date:next});
  const add = {...entry,weekly:true,exceptions:[next]};
  const confirmed = change(existing,add);
  assert.equal(at(confirmed,next,time).length,1);
  assert.equal(at(confirmed,next,time)[0].id,'other');
  assert.equal(at(confirmed,third,time)[0].id,'1');
  assert.throws(()=>change(empty(),add),{code:'changed'});
});
test('skip just one lesson and allow the vacancy to be filled',()=>{
  const skipped = change(course,{...edit,remove:true});
  assert.deepEqual([date,next,third].map(x=>at(skipped,x,time).length),[1,0,1]);
  assert.doesNotThrow(()=>change(skipped,{...entry,id:'3',date:next}));
  assert.throws(()=>change(skipped,{...edit,remove:true}),{code:'changed'});
});
test('move one occurrence or split future ones without moving history',()=>{
  const one = change(course,edit);
  assert.equal(at(one,next,time).length,0);
  assert.equal(at(one,next,'20:00')[0].customerName,'Ömer');
  assert.equal(at(one,third,time).length,1);
  const many = change(course,{...edit,scope:'future',weekly:true});
  assert.equal(at(many,date,time).length,1);
  assert.equal(at(many,third,'20:00')[0].courseName,'Ömer');
  assert.equal(at(many,third,time).length,0);
});
test('end versus remove entire series',()=>{
  const ended = change(course,{...edit,scope:'future',remove:true});
  assert.deepEqual([date,next,third].map(x=>at(ended,x,time).length),[1,0,0]);
  assert.deepEqual(change(course,{...edit,scope:'all',remove:true}),empty());
});
test('autocomplete matches Turkish letters and merges duplicate names',()=>{
  const d = change(once,{...entry,id:'2',date:next,name:'İPEK'});
  assert.equal(suggestions(d,'ip').length,1);
  assert.equal(suggestions(d,'').length,0);
});

function mock(t,handler) {
  const calls = [];
  t.mock.method(globalThis,'fetch',async (_,request)=>{
    calls.push(request.method);
    return handler(request,calls);
  });
  return calls;
}
const file = d => Response.json({sha:'s',content:Buffer.from(JSON.stringify(d)).toString('base64')});
test('refuse writes on missing, malformed or inaccessible schedules',async t=>{
  let reply;
  const calls = mock(t,()=>reply);
  for (reply of [new Response('',{status:404}),file({}),Response.json({sha:'s',content:'ew=='}),
    new Response('',{status:403}),new Response('',{status:429})]) {
    await assert.rejects(save('demo',entry,()=>{}));
  }
  await assert.rejects(save('',entry,()=>{}),{code:'denied'});
  assert.deepEqual(calls,Array(5).fill('GET'));
});
test('a failed PUT never publishes the draft into the confirmed state',async t=>{
  mock(t,r=>r.method==='GET'?file(empty()):new Response('',{status:403}));
  let confirmed;
  await assert.rejects(save('demo',entry,d=>confirmed=d),{code:'denied'});
  assert.deepEqual(confirmed,empty());
});
test('retry a stale version while preserving an unrelated edit and UTF-8',async t=>{
  const other = change(empty(),{...entry,id:'other',date:third});
  const calls = mock(t,(r,list)=>{
    if (list.length===1) return file(empty());
    if (list.length===2) return new Response('',{status:409});
    if (list.length===3) return file(other);
    const payload = JSON.parse(r.body);
    assert.equal(payload.sha,'s');
    assert.equal(JSON.parse(Buffer.from(payload.content,'base64').toString()).reservations[1].customerName,'İpek');
    return Response.json({content:{sha:'new'}});
  });
  assert.equal((await save('demo',entry,()=>{})).reservations.length,2);
  assert.deepEqual(calls,['GET','PUT','GET','PUT']);
});
test('another tab took the requested slot',async t=>{
  const calls = mock(t,(r,list)=>list.length===1?file(empty()):list.length===2?new Response('',{status:409}):file(once));
  await assert.rejects(save('demo',entry,()=>{}),occupied);
  assert.deepEqual(calls,['GET','PUT','GET']);
});
test('lost acknowledgement verified by reading back without a second write',async t=>{
  const calls = mock(t,(r,list)=>{
    if (r.method==='PUT') throw Error('timeout');
    return file(list.length===1 ? empty() : once);
  });
  assert.deepEqual(await save('demo',entry,()=>{}),once);
  assert.deepEqual(calls,['GET','PUT','GET']);
});
test('unverified write is reported as uncertain',async t=>{
  mock(t,r=>r.method==='GET'?file(empty()):new Response('',{status:503}));
  await assert.rejects(save('demo',entry,()=>{}),{code:'uncertain'});
});
