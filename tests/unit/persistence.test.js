'use strict';
// Issue #33: persistence robustness — the stored dataset must be validated on read
// (a corrupt shape used to crash boot into a blank view on every reload), and a save
// must only be reported complete once its IndexedDB transaction has completed
// (fire-and-forget writes lost the dataset on an immediate reload).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, kpiSamples, readWb } = require('../helpers/app');
const K = ATS.kpi;

// ---------------------------------------------------------------- fake IndexedDB
// Controllable: with `auto` off, transactions complete only when flush() is called,
// so a test can prove persist() does not resolve early. failNext makes the next
// transaction error/abort instead of completing.
function makeFakeIdb() {
  const stores = new Map();
  const pending = [];
  const fake = {
    stores, auto: true, failNext: false,
    flush() { pending.splice(0).forEach((fn) => fn()); },
    open() {
      const req = {};
      const db = {
        objectStoreNames: { contains: (s) => stores.has(s) },
        createObjectStore: (s) => { if (!stores.has(s)) stores.set(s, new Map()); },
        transaction(storeName) {
          const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
          const ops = [];
          tx.objectStore = () => ({
            put: (v, k) => { const r = {}; ops.push({ r, apply: () => stores.get(storeName).set(k, v) }); return r; },
            get: (k) => { const r = {}; ops.push({ r, apply: () => { r.result = stores.get(storeName).get(k); } }); return r; },
            delete: (k) => { const r = {}; ops.push({ r, apply: () => stores.get(storeName).delete(k) }); return r; },
          });
          const settle = () => {
            if (fake.failNext) {
              fake.failNext = false;
              tx.error = new Error('fake transaction failure');
              ops.forEach(({ r }) => { if (r.onerror) r.onerror(); });
              if (tx.onerror) tx.onerror();
              if (tx.onabort) tx.onabort();
            } else {
              ops.forEach(({ r, apply }) => { apply(); if (r.onsuccess) r.onsuccess(); });
              if (tx.oncomplete) tx.oncomplete();
            }
          };
          if (fake.auto) queueMicrotask(settle); else pending.push(settle);
          return tx;
        },
      };
      queueMicrotask(() => { req.result = db; if (req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); });
      return req;
    },
  };
  return fake;
}
const tick = () => new Promise((r) => setImmediate(r));

// ---------------------------------------------------------------- validator matrix
let basePayload = null;
function validPayload() {
  if (!basePayload) {
    const s = kpiSamples()[0];
    const kpi = K.parse(readWb(s.file));
    basePayload = {
      ver: ATS.VER,
      order: ['Alpha'],
      portfolios: { Alpha: { kpi, poap: null, raid: null } },
      current: 'Alpha',
      meta: { source: 'folder', label: 'X', loadedAt: '2026-12-01T00:00:00.000Z', files: [] },
    };
  }
  return structuredClone(basePayload);
}

test('validPersisted accepts a real parse-shaped payload', () => {
  assert.equal(typeof ATS.validPersisted, 'function', 'ATS.validPersisted is exposed');
  assert.equal(ATS.validPersisted(validPayload()), true);
  const noKpi = validPayload();
  noKpi.portfolios.Alpha = { kpi: null, poap: { plan: [] }, raid: { risks: [], issues: [], assumptions: [], deps: [] } };
  assert.equal(ATS.validPersisted(noKpi), true, 'null kpi with parse-shaped poap/raid is fine');
  const noMeta = validPayload();
  delete noMeta.meta;
  assert.equal(ATS.validPersisted(noMeta), true, 'meta may be absent (defaults apply)');
});

test('validPersisted validates POAP/RAID below the envelope (issue #47)', () => {
  const raidFull = () => ({ info: {}, risks: [], issues: [], assumptions: [], deps: [], decisions: [] });
  const poapFull = () => ({ config: {}, plan: [], milestones: [], p2p: [] });
  const bad = {
    'raid is an empty object': (p) => { p.portfolios.Alpha.raid = {}; },
    'raid.risks missing': (p) => { p.portfolios.Alpha.raid = raidFull(); delete p.portfolios.Alpha.raid.risks; },
    'raid.issues missing': (p) => { p.portfolios.Alpha.raid = raidFull(); delete p.portfolios.Alpha.raid.issues; },
    'raid.assumptions is a string': (p) => { p.portfolios.Alpha.raid = Object.assign(raidFull(), { assumptions: 'x' }); },
    'raid.deps is an object': (p) => { p.portfolios.Alpha.raid = Object.assign(raidFull(), { deps: {} }); },
    'raid.decisions is a string': (p) => { p.portfolios.Alpha.raid = Object.assign(raidFull(), { decisions: 'x' }); },
    'raid.info is a string': (p) => { p.portfolios.Alpha.raid = Object.assign(raidFull(), { info: 'x' }); },
    'poap is an empty object': (p) => { p.portfolios.Alpha.poap = {}; },
    'poap.plan missing': (p) => { p.portfolios.Alpha.poap = poapFull(); delete p.portfolios.Alpha.poap.plan; },
    'poap.plan is a string': (p) => { p.portfolios.Alpha.poap = Object.assign(poapFull(), { plan: 'x' }); },
    'poap.milestones is a string': (p) => { p.portfolios.Alpha.poap = Object.assign(poapFull(), { milestones: 'x' }); },
    'poap.p2p is a string': (p) => { p.portfolios.Alpha.poap = Object.assign(poapFull(), { p2p: 'x' }); },
    'poap.config is a string': (p) => { p.portfolios.Alpha.poap = Object.assign(poapFull(), { config: 'x' }); },
  };
  for (const [name, mutate] of Object.entries(bad)) {
    const p = validPayload();
    mutate(p);
    assert.equal(ATS.validPersisted(p), false, name);
  }
  // no false rejections: fields older logs may legitimately lack are fine absent —
  // only a present field of the wrong type is damage no genuine save can produce
  const ok = {
    'full parse shapes': (p) => { p.portfolios.Alpha.raid = raidFull(); p.portfolios.Alpha.poap = poapFull(); },
    'raid without decisions (pre-Decisions-sheet log)': (p) => { p.portfolios.Alpha.raid = raidFull(); delete p.portfolios.Alpha.raid.decisions; },
    'raid without info': (p) => { p.portfolios.Alpha.raid = raidFull(); delete p.portfolios.Alpha.raid.info; },
    'poap without milestones/p2p (older log)': (p) => { p.portfolios.Alpha.poap = { config: {}, plan: [] }; },
    'poap without config': (p) => { p.portfolios.Alpha.poap = { plan: [], milestones: [], p2p: [] }; },
  };
  for (const [name, mutate] of Object.entries(ok)) {
    const p = validPayload();
    mutate(p);
    assert.equal(ATS.validPersisted(p), true, name);
  }
});

test('validPersisted rejects the corrupt shapes that used to crash boot', () => {
  const cases = {
    'not an object': 'x',
    'order is a string': (p) => { p.order = 'x'; },
    'order is empty': (p) => { p.order = []; },
    'order has duplicates': (p) => { p.order = ['Alpha', 'Alpha']; },
    'order has a non-string': (p) => { p.order = ['Alpha', 7]; },
    'portfolios is null': (p) => { p.portfolios = null; },
    'portfolios is a string': (p) => { p.portfolios = 'x'; },
    'order names a missing portfolio': (p) => { p.order = ['Alpha', 'Ghost']; },
    'portfolio entry is null': (p) => { p.portfolios.Alpha = null; },
    'kpi is a string': (p) => { p.portfolios.Alpha.kpi = 'x'; },
    'poap is a string': (p) => { p.portfolios.Alpha.poap = 'x'; },
    'kpi.config missing': (p) => { p.portfolios.Alpha.kpi = Object.assign({}, p.portfolios.Alpha.kpi, { config: null }); },
    'kpi.th missing': (p) => { p.portfolios.Alpha.kpi = Object.assign({}, p.portfolios.Alpha.kpi, { th: null }); },
    'kpi.snapshots is a string': (p) => { p.portfolios.Alpha.kpi.snapshots = 'x'; },
    'kpi.defects is an object': (p) => { p.portfolios.Alpha.kpi.defects = {}; },
    'kpi.holidays missing': (p) => { delete p.portfolios.Alpha.kpi.holidays; },
    'meta is a string': (p) => { p.meta = 'x'; },
    'meta.files is a string': (p) => { p.meta = { source: 'folder', files: 'x' }; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const p = validPayload();
    if (typeof mutate === 'function') mutate(p); else { assert.equal(ATS.validPersisted(mutate), false, name); continue; }
    assert.equal(ATS.validPersisted(p), false, name);
  }
});

// ---------------------------------------------------------------- persist ordering (M10)
test('persist resolves only when the transaction completes, and rejects when it fails', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    assert.equal(typeof ATS.persist, 'function', 'ATS.persist is exposed and returns the save promise');
    fake.auto = false;
    let resolved = false;
    const save = ATS.persist().then(() => { resolved = true; });
    await tick(); await tick();
    assert.equal(resolved, false, 'save must not be reported complete before the transaction lands');
    assert.equal(ATS.savePending(), true, 'a save is pending while the transaction is open');
    fake.flush();
    await save;
    assert.equal(resolved, true);
    assert.equal(ATS.savePending(), false);
    const stored = fake.stores.get('data').get('program');
    assert.equal(stored.ver, ATS.VER, 'the payload reached the store');

    fake.auto = true;
    fake.failNext = true;
    await assert.rejects(ATS.persist(), /fake transaction failure/, 'a failed transaction rejects so the caller can warn');
    assert.equal(ATS.savePending(), false, 'pending flag clears after a failure too');
  } finally {
    delete global.indexedDB;
  }
});

test('queued persists land in call order: the last save wins, promises resolve in order', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    fake.auto = false;
    const seen = [];
    ATS.store.current = null;
    const first = ATS.persist().then(() => seen.push('first'));
    // change the store before the second save: its payload is captured at call time
    ATS.store.meta = { source: 'folder', label: 'second', loadedAt: null, files: [] };
    const second = ATS.persist().then(() => seen.push('second'));
    await tick(); await tick();
    fake.flush();                       // completes whichever transaction is open
    await tick(); await tick();
    fake.flush();                       // the queued second transaction
    await Promise.all([first, second]);
    assert.deepEqual(seen, ['first', 'second'], 'saves resolve in call order');
    assert.equal(fake.stores.get('data').get('program').meta.label, 'second', 'the later save is what survives');
    fake.auto = true;
  } finally {
    ATS.store.meta = { source: 'none', loadedAt: null, files: [] };
    delete global.indexedDB;
  }
});

test('test-data saves expose a pending flag and reject to awaiters on transaction failure', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    const T = ATS.tests;
    assert.equal(typeof T.savePending, 'function', 'ATS.tests.savePending is exposed');
    assert.equal(T.savePending(), false, 'no test-data save in flight initially');
    const snap = { boards: [{ id: 'all', name: 'All', cases: [], history: [], pulledAt: null, jql: '' }], total: 0 };

    // pending while the transaction is open; adoptSnapshot resolves once it lands
    fake.auto = false;
    const adopted = T.adoptSnapshot(snap);
    await tick(); await tick();
    assert.equal(T.savePending(), true, 'a test-data save is pending while its transaction is open');
    fake.flush();
    assert.equal(await adopted, 0, 'adoptSnapshot resolves to the case total once the save lands');
    assert.equal(T.savePending(), false, 'pending flag clears when the transaction completes');

    // a failed transaction rejects through adoptSnapshot instead of being swallowed,
    // so the folder-load path can warn that the boards will not be there next visit
    fake.auto = true;
    fake.failNext = true;
    await assert.rejects(T.adoptSnapshot(snap), /fake transaction failure/, 'a failed test-data save rejects to its awaiter');
    assert.equal(T.savePending(), false, 'pending flag clears after a failure too');
  } finally {
    delete global.indexedDB;
  }
});

test('loadPersisted discards a current-version record whose order is empty, missing or not an array', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    fake.auto = true;
    const shapes = {
      'order is empty': { ver: ATS.VER, order: [], portfolios: {}, current: null, meta: { source: 'folder', files: [] } },
      'order is missing': { ver: ATS.VER, portfolios: {}, current: null, meta: { source: 'folder', files: [] } },
      'order is a number': { ver: ATS.VER, order: 123, portfolios: {}, current: null, meta: { source: 'folder', files: [] } },
    };
    for (const [name, record] of Object.entries(shapes)) {
      ATS.damagedSaveCleared = false;
      fake.stores.set('data', new Map([['program', record]]));
      const ok = await ATS.loadPersisted();
      assert.equal(ok, false, name + ': the record is not restored');
      assert.equal(ATS.damagedSaveCleared, true, name + ': the recovery is flagged so the shell can show its message');
      assert.equal(fake.stores.get('data').has('program'), false, name + ': the record is cleared, not left in the store');
    }
  } finally {
    ATS.damagedSaveCleared = false;
    delete global.indexedDB;
  }
});

test('adoptSnapshot with no boards resolves instead of inheriting an earlier failed save', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    const T = ATS.tests;
    fake.auto = true;
    fake.failNext = true;
    const snap = { boards: [{ id: 'all', name: 'All', cases: [], history: [], pulledAt: null, jql: '' }], total: 0 };
    await assert.rejects(T.adoptSnapshot(snap), /fake transaction failure/, 'the earlier save really did fail');
    // an empty snapshot starts no save of its own, so it must not report that stale failure
    assert.equal(await T.adoptSnapshot({ boards: [], total: 0 }), 0, 'an empty snapshot resolves to its own total');
    assert.equal(T.savePending(), false, 'no save is pending after an empty snapshot');
  } finally {
    delete global.indexedDB;
  }
});

test('loadPersisted clears and flags a present record that is not a shaped object, and stays silent on a genuine version change', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    fake.auto = true;
    const damaged = {
      'a stored string': 'x',
      'a stored number': 123,
      'ver as a string': { ver: String(ATS.VER), order: 'x', portfolios: {}, current: null, meta: { source: 'folder', files: [] } },
    };
    for (const [name, record] of Object.entries(damaged)) {
      ATS.damagedSaveCleared = false;
      fake.stores.set('data', new Map([['program', record]]));
      const ok = await ATS.loadPersisted();
      assert.equal(ok, false, name + ': the record is not restored');
      assert.equal(ATS.damagedSaveCleared, true, name + ': the recovery is flagged so the shell can show its message');
      assert.equal(fake.stores.get('data').has('program'), false, name + ': the record is cleared, not left in the store');
    }
    // a genuine version change is not damage: start empty and silent, record left alone
    ATS.damagedSaveCleared = false;
    fake.stores.set('data', new Map([['program', { ver: ATS.VER + 1, order: ['Alpha'], portfolios: {}, current: null, meta: { source: 'folder', files: [] } }]]));
    assert.equal(await ATS.loadPersisted(), false, 'a newer-version record is not restored');
    assert.equal(ATS.damagedSaveCleared, false, 'a version change raises no recovery flag');
    assert.equal(fake.stores.get('data').has('program'), true, 'a version-change record is left in place');
  } finally {
    ATS.damagedSaveCleared = false;
    delete global.indexedDB;
  }
});

test('loadPersisted discards a record damaged below the POAP/RAID envelope, and restores an older-log shape (issue #47)', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    fake.auto = true;
    const damaged = {
      'raid is an empty object': { kpi: null, poap: null, raid: {} },
      'raid.decisions is a string': { kpi: null, poap: null, raid: { info: {}, risks: [], issues: [], assumptions: [], deps: [], decisions: 'x' } },
      'poap.plan is a string': { kpi: null, poap: { config: {}, plan: 'x', milestones: [], p2p: [] }, raid: null },
    };
    for (const [name, entry] of Object.entries(damaged)) {
      ATS.damagedSaveCleared = false;
      fake.stores.set('data', new Map([['program', { ver: ATS.VER, order: ['Alpha'], portfolios: { Alpha: entry }, current: 'Alpha', meta: { source: 'folder', files: [] } }]]));
      const ok = await ATS.loadPersisted();
      assert.equal(ok, false, name + ': the record is not restored');
      assert.equal(ATS.damagedSaveCleared, true, name + ': the recovery is flagged so the shell can show its message');
      assert.equal(fake.stores.get('data').has('program'), false, name + ': the record is cleared, not left to crash the next boot');
    }
    // an older log — no Decisions sheet yet, no POAP milestones/p2p — is not damage and restores
    ATS.damagedSaveCleared = false;
    const older = { ver: ATS.VER, order: ['Alpha'], portfolios: { Alpha: { kpi: null, poap: { config: {}, plan: [] }, raid: { info: {}, risks: [], issues: [], assumptions: [], deps: [] } } }, current: 'Alpha', meta: { source: 'folder', files: [] } };
    fake.stores.set('data', new Map([['program', older]]));
    assert.equal(await ATS.loadPersisted(), true, 'an older-log shape restores cleanly');
    assert.equal(ATS.damagedSaveCleared, false, 'no recovery is flagged for a healthy older record');
  } finally {
    ATS.damagedSaveCleared = false;
    ATS.store.portfolios = {}; ATS.store.order = [];   // leave the store empty for the next test
    delete global.indexedDB;
  }
});

test('loadPersisted discards a corrupt record, flags the recovery and starts empty', async () => {
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    fake.auto = true;
    fake.stores.set('data', new Map([['program', { ver: ATS.VER, order: 'x', portfolios: {}, current: null, meta: { source: 'folder', files: [] } }]]));
    const ok = await ATS.loadPersisted();
    assert.equal(ok, false, 'a corrupt record is not restored');
    assert.equal(ATS.hasData(), false, 'the app starts empty');
    assert.equal(ATS.damagedSaveCleared, true, 'the recovery is flagged so the shell can show its message');
    assert.equal(fake.stores.get('data').has('program'), false, 'the corrupt record is cleared, not left to crash the next boot');
  } finally {
    ATS.damagedSaveCleared = false;
    delete global.indexedDB;
  }
});
