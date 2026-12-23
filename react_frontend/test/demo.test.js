import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, guestMode } from '../src/services/demo.js';

const person = { first_name:'Demo', last_name:'Tester', email:'tester@example.com' };
const workshop = {title:'Guest meeting', status:'published', start_date:'2030-05-04T10:00', end_date:'2030-05-04T11:00', max_participants:'1'};

test('guest routing is opt-in and does not change application auth', async () => {
  assert.equal(guestMode, false);
  globalThis.location = {pathname:'/demo/events/1'};
  try {
    assert.equal((await import('../src/services/demo.js?guest')).guestMode, true);
    globalThis.location.pathname='/demographic';
    assert.equal((await import('../src/services/demo.js?other')).guestMode, false);
  } finally { delete globalThis.location; }
});

test('sample changes survive reload, stay isolated, and reset without touching credentials', async () => {
  const values = new Map([['user','existing account']]);
  const storage = {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const guest = createDemo(storage);
  await guest.eventsService.create(workshop);
  assert.equal((await createDemo(storage).eventsService.getAll()).data.length,6);
  assert.equal((await createDemo().eventsService.getAll()).data.length,5);
  guest.reset();
  assert.equal((await createDemo(storage).eventsService.getAll()).data.length,5);
  assert.deepEqual([...values],[['user','existing account']]);
});

test('storage restrictions do not block the demo', async () => {
  const fail=()=>{throw new Error('Storage disabled')};
  const demo=createDemo({getItem:fail,setItem:fail,removeItem:fail});
  await demo.participantsService.create(person);
  assert.equal((await demo.participantsService.getAll()).data.length,9);
  demo.reset();
  assert.equal((await demo.participantsService.getAll()).data.length,8);
});

test('event creation, inclusive date filters, editing and removal',async()=>{
  const {eventsService:events}=createDemo();
  const {data:item}=await events.create(workshop);
  assert.equal((await events.getAll({start_date_after:'2030-05-04',start_date_before:'2030-05-04'})).data[0].id,item.id);
  await events.update(item.id,{...workshop,status:'draft'});
  assert.ok(!(await events.getAll({status:'published'})).data.some(e=>e.id===item.id));
  await events.delete(item.id);
  await assert.rejects(events.getById(item.id),/no longer/);
});

test('reject invalid dates, capacity and duplicate emails',async()=>{
  const {eventsService:events,participantsService:people}=createDemo();
  await assert.rejects(events.create({...workshop,end_date:workshop.start_date}),/End/);
  await assert.rejects(events.create({...workshop,max_participants:'-2'}),/Capacity/);
  const {data:p}=await people.create(person);
  await assert.rejects(people.create({...person,email:person.email.toUpperCase()}),/already/);
  await people.update(p.id,{...person,last_name:'Taylor'});
  assert.equal((await people.getById(p.id)).data.full_name,'Demo Taylor');
});

test('full events waitlist in order and promote on cancellation or more capacity',async()=>{
  const {eventsService:events,registrationsService:regs}=createDemo();
  const {data:e}=await events.create(workshop);
  const register=participant=>regs.create({event:String(e.id),participant});
  const first=(await register('1')).data;
  assert.equal(first.status,'registered');
  await assert.rejects(register(1),/Already/);
  assert.equal((await register(2)).data.status,'waitlisted');
  await register(3);
  assert.equal((await events.getById(e.id)).data.waitlist_count,2);
  await regs.delete(first.id);
  assert.deepEqual((await events.getParticipants(e.id)).data.map(p=>[p.id,p.registration_status]),[[2,'registered'],[3,'waitlisted']]);
  await events.update(e.id,{...workshop,max_participants:2});
  assert.equal((await events.getById(e.id)).data.waitlist_count,0);
});

test('deleting records removes dependent registrations and keeps counts consistent',async()=>{
  const {eventsService:events,participantsService:people,registrationsService:regs}=createDemo();
  await assert.rejects(regs.create({event:4,participant:2}),/published/);
  await people.delete(2);
  assert.equal((await events.getById(2)).data.waitlist_count,0);
  await events.delete(1);
  assert.ok((await regs.getAll()).data.every(r=>r.participant!==2 && r.event!==1));
});
