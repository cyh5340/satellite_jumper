import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const js = readFileSync(new URL('../passport.js', import.meta.url), 'utf8');
const createPassport = new Function(js + '\nreturn createPassport;')();
function memory(raw = null) {
  return {getItem: () => raw, setItem: (_, value) => { raw = value; }, data: () => JSON.parse(raw)};
}
const visit = {id:900, name:'CALSPHERE 1', group:'other', altitude:1033.2, country:'Peru'};

test('passport remembers real catalog IDs, repeat landings and new places without player data', () => {
  const store = memory(), book = createPassport(store);
  assert.equal(book.count, 0);
  assert.deepEqual(book.record({...visit, callsign:'pilot',lat:9,lon:9}), {fresh:true,stamp:'First stop',country:'Peru'});
  assert.deepEqual(book.record({...visit, night:true, country:'Chile'}), {fresh:false,stamp:'Night shift',country:'Chile'});
  const next = createPassport(store);
  assert.equal(next.count, 1);
  assert.ok(next.has(900));
  assert.equal(next.has(901), false);
  assert.deepEqual(next.record({...visit, daily:true}), {fresh:false,stamp:'Daily pilot',country:''});
  assert.deepEqual(next.record({...visit, country:null}), {fresh:false,stamp:'',country:''});
  const {objects,places} = store.data();
  assert.equal(objects.length, 1);
  assert.equal(objects[0].visits, 4);
  assert.equal(objects[0].altitude, 1033);
  assert.equal(objects[0].night, true);
  assert.equal(objects[0].daily, true);
  assert.deepEqual(places, ['Peru','Chile']);
  assert.doesNotMatch(store.getItem(), /callsign|"lat"|"lon"|pilot/);
});

test('stamps unlock once, including a close pass without docking', () => {
  const store = memory(), book = createPassport(store);
  assert.deepEqual(book.encounter(), {fresh:true,stamp:'Close pass'});
  assert.equal(book.count, 0);
  assert.deepEqual(createPassport(store).encounter(), {fresh:false,stamp:''});
  book.record(visit);
  const add = (id, group, country, altitude) => book.record({...visit,id,group,country,altitude}).stamp;
  assert.equal(add(2,'comms','Canada',35786),'High orbit');
  assert.equal(add(3,'earth','Italy'), 'Variety');
  assert.equal(add(4,'junk','Japan'), '');
  assert.equal(add(5,'starlink','Kenya'),'Voyager');
  for (let id = 6; id <= 9; id++) assert.equal(add(id,'junk',null), '');
  assert.equal(add(10,'junk',null), 'Collector');
  assert.equal(add(11,'junk',null), '');
  assert.equal(book.count, 11);
});

test('malformed storage and invalid records cannot spoil the next valid discovery', () => {
  for (const raw of ['{', 'null', '{"objects":"bad"}', '{"objects":[null,{"id":-1}]}']) {
    const store = memory(raw), book = createPassport(store);
    assert.equal(book.count, 0);
    for (const bad of [null, {}, {...visit,id:'fake'}, {...visit, name:' '}]) assert.equal(book.record(bad).fresh, false);
    assert.equal(book.count, 0);
    assert.equal(book.record({...visit, group:'__proto__', altitude:NaN}).fresh, true);
    assert.equal(store.data().objects[0].group, 'other');
    assert.equal(store.data().objects[0].altitude, null);
  }
});

test('private browsing and quota errors retain discoveries for the current session', () => {
  const blocked = () => { throw new Error('denied'); };
  for (const storage of [null, {getItem:blocked}, {getItem:()=>null,setItem:blocked}]) {
    const book = createPassport(storage);
    assert.equal(book.record(visit).fresh, true);
    assert.equal(book.record(visit).fresh, false);
    assert.equal(book.count, 1);
  }
});

test('sequential writes from separate tabs retain both pilots’ discoveries', () => {
  const store = memory(), a = createPassport(store), b = createPassport(store);
  a.record(visit);
  b.record({...visit,id:902});
  a.record({...visit,id:903});
  assert.equal(createPassport(store).count, 3);
  store.setItem('jumper.passport.v1', null);
  b.record({...visit,id:904});
  assert.equal(createPassport(store).count, 1);
});
