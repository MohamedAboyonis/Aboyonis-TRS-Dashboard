// Industry packs: the packs themselves, the word layer, applying a pack, demo data, the server columns and the SQL.
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { loadCore } from './load-core.mjs';
import { handleSync, handleAdmin } from '../../supabase/functions/_shared/handler.js';
import { memoryAdapter } from './memory-adapter.mjs';

const C = loadCore();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIELD = JSON.parse(readFileSync(path.join(root, 'ops/src/field-i18n.json'), 'utf8'));
const PACKS = readdirSync(path.join(root, 'ops/src/industries')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(path.join(root, 'ops/src/industries', f), 'utf8')));
const OTHERS = ['construction', 'facility', 'generic'];
const raw = (lang, key) => C.I18N[lang][key] ?? C.I18N.en[key] ?? key;
const with_ = (co, fn) => { C.useIndustry(co); try { return fn(); } finally { C.useIndustry(null); } };

describe('Industry packs: files', () => {
  test('every pack file is inlined, well formed and bilingual', () => {
    assert.deepEqual(C.INDUSTRIES.map((p) => p.id).sort(), PACKS.map((p) => p.id).sort());
    assert.deepEqual(C.INDUSTRIES.map((p) => p.id).slice(0, 4), ['oil-gas', 'construction', 'facility', 'generic']);
    const pages = new Set(['dashboard', 'smart', 'notif', 'wbs', 'pob', 'timesheet', 'approvals', 'summary', 'analytics', 'people', 'crew', 'clients', 'finance', 'payroll', 'whatsapp', 'io', 'equipment', 'workshop', 'hse', 'settings']);
    for (const p of C.INDUSTRIES) {
      assert.match(p.id, /^[a-z][a-z0-9-]{1,39}$/);
      for (const k of ['name', 'desc', 'tagline']) assert.ok(p[k]?.en && p[k]?.ar, `${p.id}.${k} in en and ar`);
      for (const m of p.modules) assert.ok(pages.has(m), `${p.id}: unknown page ${m}`);
      for (const key of Object.keys(p.terms || {})) assert.ok(['rig', 'wbs', 'pob', 'job', 'crew', 'client'].includes(key), `${p.id}: term ${key}`);
      for (const [g, list] of Object.entries(p.strings || {})) for (const [k, v] of Object.entries(list)) {
        assert.ok(g === 'ui' ? k in C.I18N.en : k in FIELD.en, `${p.id}: ${g} string ${k} exists in the app`);
        assert.ok(v.en && v.ar, `${p.id}: ${k} in en and ar`);
        const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
        const orig = g === 'ui' ? C.I18N.en[k] : FIELD.en[k];
        assert.equal(vars(v.en), vars(orig), `${p.id}: ${k} keeps its {placeholders}`); assert.equal(vars(v.ar), vars(orig), `${p.id}: ${k} keeps its {placeholders} (ar)`);
      }
    }
    const og = C.industryById('oil-gas');
    assert.deepEqual(og.terms, {}); assert.deepEqual(og.strings, { ui: {}, field: {} }, 'the reference pack changes no word');
    assert.deepEqual(og.subIndustries.map((x) => x.id), ['trs', 'drilling', 'wireline', 'workshop', 'cementing', 'coiled-tubing', 'directional', 'well-testing', 'rental-tools']);
  });
  test('packs hold no real company or person names', () => {
    const blob = JSON.stringify(PACKS);
    assert.doesNotMatch(blob, /NESR|SAPESCO|\bGID\b|ARAMCO|KHAFJI|JBFS|JPFS|Schlumberger|Halliburton|Baker Hughes|Weatherford/i);
  });
});

describe('Industry packs: the word layer', () => {
  test('Oil & Gas and companies saved without an industry show exactly the app\'s own words (ui + technician app)', () => {
    for (const co of [null, {}, { industry: 'oil-gas' }, { industry: 'unknown-field' }, { industry: 'oil-gas', subIndustry: 'drilling' }]) {
      with_(co, () => {
        for (const lang of ['en', 'ar']) {
          for (const k of Object.keys(C.I18N.en)) assert.equal(C.t(lang, k), raw(lang, k), `${JSON.stringify(co)} ${lang} ${k}`);
          for (const k of Object.keys(FIELD.en)) assert.equal(C.termText(lang, k, FIELD[lang][k] ?? FIELD.en[k], 'field'), FIELD[lang][k] ?? FIELD.en[k]);
        }
      });
    }
    assert.equal(C.industryOf({}), 'oil-gas'); assert.equal(C.industryOf(undefined), 'oil-gas'); assert.equal(C.industryOf({ industry: 'x' }), 'oil-gas');
  });
  for (const id of OTHERS) {
    test(`${id}: no rig / WBS / POB words left, placeholders intact, no doubled words`, () => {
      with_({ industry: id }, () => {
        for (const lang of ['en', 'ar']) {
          for (const k of Object.keys(C.I18N.en).filter((x) => !x.startsWith('ind.'))) { // ind.* name the app's own words on purpose
            const s = C.t(lang, k), vars = (x) => (x.match(/\{\w+\}/g) || []).sort().join();
            assert.equal(vars(s), vars(raw(lang, k)), `${lang} ${k} keeps its placeholders: ${s}`);
            const text = s.replace(/\{\w+\}/g, '');
            if (lang === 'en') assert.doesNotMatch(text, /\b(rigs?|WBS|POB)\b/i, `${k}: ${s}`);
            else assert.doesNotMatch(text, /حفار|هيكل العمل|هيكل عمل|\bWBS\b|\bPOB\b/, `${k}: ${s}`);
            assert.doesNotMatch(text, /(^|\s)(\S+) \2(\s|$)/u, `${lang} ${k} doubled word: ${s}`);
            assert.doesNotMatch(text, /(^|\s)([^\s/]+) \/ \2(\s|$)/iu, `${lang} ${k} "X / X": ${s}`);
          }
          for (const k of Object.keys(FIELD.en)) {
            const s = C.termText(lang, k, FIELD[lang][k] ?? FIELD.en[k], 'field');
            if (lang === 'en') assert.doesNotMatch(s, /\bRigs?\b|Cementing|Picking up/, `${k}: ${s}`); else assert.doesNotMatch(s, /حفار|التسميت|الأنابيب/, `${k}: ${s}`);
          }
        }
      });
    });
  }
  test('admin renames win over the pack; Arabic articles and plurals follow', () => {
    const co = { industry: 'construction', custom: { terms: { rig: { en: { one: 'Yard', many: 'Yards' }, ar: { one: 'ساحة', many: 'ساحات' } } } } };
    with_(co, () => {
      assert.equal(C.t('en', 'rig.save'), 'Save yards');
      assert.equal(C.t('en', 'fu.dr.rig'), 'Yard not ready');
      assert.equal(C.t('ar', 'fu.dr.rig'), 'الساحة غير جاهز'); // a known limit: the adjective keeps its gender (review note in the guide)
      assert.equal(C.t('ar', 'rig.save'), 'حفظ الساحات');
      assert.equal(C.t('en', 'al.overdue', { rig: 'Yard 7', n: 2, date: 'x' }), 'Yard 7: target date passed 2 days ago (x)');
    });
    with_({ custom: { terms: { wbs: { en: { one: 'Cost code' } } } } }, () => assert.equal(C.t('en', 'jm.wbs'), 'Cost code'));
  });
});

describe('Industry packs: applying a pack', () => {
  test('a fresh company takes the pack lists; an existing one only gains lists (nothing removed)', () => {
    const fresh = C.applyIndustry(C.defaultCompany(), 'facility', { fresh: true });
    assert.equal(fresh.industry, 'facility');
    assert.deepEqual(fresh.lists.sizes, C.industryById('facility').defaults.sizes);
    assert.ok(fresh.lists.tbmTemplates.every((x) => x.id.startsWith('tbm_f_')));
    assert.deepEqual(fresh.tagline, C.industryById('facility').tagline);
    const old = C.seed().companies.co_demo, before = JSON.stringify(old);
    const moved = C.applyIndustry(old, 'construction', { fresh: false });
    assert.equal(JSON.stringify(old), before, 'the input is not changed');
    for (const k of ['sizes', 'skills', 'crewCertKinds']) for (const x of old.lists[k]) assert.ok(moved.lists[k].includes(x), `${k}: ${x} kept`);
    for (const t of old.lists.tbmTemplates) assert.ok(moved.lists.tbmTemplates.some((x) => x.id === t.id));
    assert.deepEqual(moved.lists.sites, old.lists.sites); assert.deepEqual(moved.lists.clients, old.lists.clients); assert.deepEqual(moved.users, old.users);
    const back = C.applyIndustry(moved, 'oil-gas');
    assert.equal(back.industry, 'oil-gas'); assert.ok(back.lists.skills.includes('Foreman'), 'switching back keeps what was added');
    assert.equal(C.applyIndustry(C.defaultCompany(), 'oil-gas', { sub: 'wireline', fresh: true }).subIndustry, 'wireline');
    assert.equal(C.applyIndustry(C.defaultCompany(), 'oil-gas', { sub: 'nope' }).subIndustry, '');
  });
  test('menu pages: pack modules, admin show / hide, the three pages always kept', () => {
    assert.ok(C.pageInIndustry({}, 'pob') && C.pageInIndustry({}, 'workshop'));
    assert.ok(!C.pageInIndustry({ industry: 'facility' }, 'pob'));
    assert.ok(C.pageInIndustry({ industry: 'facility', custom: { modules: { pob: true } } }, 'pob'));
    assert.ok(!C.pageInIndustry({ custom: { modules: { finance: false } } }, 'finance'));
    for (const pg of ['dashboard', 'notif', 'settings']) assert.ok(C.pageInIndustry({ industry: 'generic', custom: { modules: { [pg]: false } } }, pg));
  });
  test('saving a company through the store keeps industry fields; an old profile is never rewritten by migrate', () => {
    const st = C.seed(); const before = JSON.stringify(st.companies.co_demo);
    C.migrate(st);
    assert.equal(st.companies.co_demo.industry, undefined);
    assert.ok(JSON.stringify(st.companies.co_demo).length >= before.length - 10);
  });
  for (const id of OTHERS) {
    test(`${id} demo data: fictional, no oil & gas words, links between records kept`, () => {
      const st = C.seedIndustry(id, new Date('2026-12-10T09:00:00Z')), co = st.companies.co_demo, d = st.data.co_demo;
      assert.equal(co.industry, id);
      assert.doesNotMatch(JSON.stringify(st), /Rig \d|RIG\d|حفار|Power tong|Casing|casing|tubing|H2S|Workover|drilling/);
      for (const j of d.jobs) assert.ok(co.lists.sites.some((s) => s.id === j.site), `job ${j.id} site`);
      for (const p of d.preps) assert.ok(d.jobs.some((j) => j.id === p.jobId), 'prep → job');
      for (const inv of d.invoices) for (const jid of inv.jobs || []) assert.ok(d.jobs.some((j) => j.id === jid), 'invoice → job');
      assert.equal(d.employees.length, C.seed().data.co_demo.employees.length);
    });
  }
});

// ---------- server: industry columns through ops-admin / ops-sync ----------
const TODAY = '2026-12-01';
const act = (type, payload) => ({ id: `a_${Math.random().toString(36).slice(2)}`, type, payload, at: `${TODAY}T08:00:00.000Z`, by: 'x', deviceId: 'dev' });
async function setup() {
  const db = memoryAdapter();
  await db.addInvite('TEST-0000-0000-0001', { maxUses: 1000 });
  const call = async (fn, token, body) => {
    const req = new Request(`http://edge.test/functions/v1/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Origin: 'null' }, body: JSON.stringify(body) });
    const res = await (fn === 'ops-sync' ? handleSync : handleAdmin)(db, req, { now: () => new Date(`${TODAY}T09:00:00Z`) });
    return { status: res.status, body: await res.json() };
  };
  const a = db.addUser('a@example.test', 'pw1'), b = db.addUser('b@example.test', 'pw2');
  assert.equal((await call('ops-admin', a.token, { action: 'bootstrap', company: { id: 'co_a', name: { en: 'A' }, industry: 'construction' }, invite: 'TEST-0000-0000-0001' })).status, 200);
  assert.equal((await call('ops-admin', b.token, { action: 'bootstrap', company: { id: 'co_b', name: { en: 'B' } }, invite: 'TEST-0000-0000-0001' })).status, 200);
  return { db, call, a, b };
}
describe('Industry packs: server', () => {
  test('bootstrap stores a given industry; none given leaves the database default (oil-gas)', async () => {
    const { db } = await setup();
    assert.equal(db.company('co_a').industry, 'construction');
    assert.equal(db.company('co_b').industry, undefined, 'not written: the column default applies');
  });
  test('an admin company save stores the field; an older app without it never clears it; bad values are ignored', async () => {
    const { db, call, a } = await setup();
    const save = (payload) => call('ops-sync', a.token, { companyId: 'co_a', deviceId: 'd', since: 0, actions: [act('company/save', { id: 'co_a', name: { en: 'A' }, ...payload })] });
    assert.equal((await save({ industry: 'facility', subIndustry: 'hard-fm' })).status, 200);
    assert.deepEqual([db.company('co_a').industry, db.company('co_a').sub_industry], ['facility', 'hard-fm']);
    await save({});
    assert.equal(db.company('co_a').industry, 'facility', 'an app without industry keeps the saved one');
    await save({ industry: 'DROP TABLE x' });
    assert.equal(db.company('co_a').industry, 'facility');
  });
  test('a company cannot change another company\'s field, and non-admins cannot change their own', async () => {
    const { db, call, a, b } = await setup();
    const r = await call('ops-sync', b.token, { companyId: 'co_a', deviceId: 'd', since: 0, actions: [act('company/save', { id: 'co_a', industry: 'generic' })] });
    assert.notEqual(r.status, 200);
    assert.equal(db.company('co_a').industry, 'construction');
    const inv = await call('ops-admin', a.token, { action: 'invite', companyId: 'co_a', email: 's@example.test', password: 'pw123456', role: 'supervisor' });
    assert.equal(inv.status, 200, JSON.stringify(inv.body));
    const sup = db.signIn('s@example.test', 'pw123456');
    const s = await call('ops-sync', sup.token, { companyId: 'co_a', deviceId: 'd', since: 0, actions: [act('company/save', { id: 'co_a', industry: 'generic' })] });
    assert.equal(s.body.accepted?.length || 0, 0);
    assert.equal(db.company('co_a').industry, 'construction');
    assert.equal(db.company('co_b').industry, undefined);
  });
});

describe('Industry packs: SQL migration', () => {
  test('existing companies become oil-gas, values are checked, RLS and other tables untouched, re-runnable', async () => {
    const db = new PGlite();
    await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth; create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
    const files = readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
    const mine = files.find((f) => f.includes('ops_industry'));
    assert.ok(mine, 'industry migration present');
    for (const f of files.slice(0, files.indexOf(mine))) await db.exec(readFileSync(path.join(root, 'supabase/migrations', f), 'utf8'));
    await db.exec(`insert into ops_companies (id, name) values ('co_old', '{"en":"Old"}')`);
    const policies = async () => (await db.query(`select tablename, policyname, cmd from pg_policies order by 1, 2`)).rows;
    const before = await policies();
    const sql = readFileSync(path.join(root, 'supabase/migrations', mine), 'utf8');
    await db.exec(sql); await db.exec(sql);
    assert.deepEqual((await db.query(`select id, industry, sub_industry from ops_companies`)).rows, [{ id: 'co_old', industry: 'oil-gas', sub_industry: null }]);
    await db.exec(`insert into ops_companies (id, name, industry, sub_industry) values ('co_new', '{}', 'construction', 'mep')`);
    await assert.rejects(db.exec(`insert into ops_companies (id, name, industry) values ('co_bad', '{}', 'Bad Value!')`));
    await assert.rejects(db.exec(`update ops_companies set industry = null where id = 'co_old'`));
    assert.deepEqual(await policies(), before, 'no policy changed');
    assert.equal(/\b(drop|delete|truncate)\b/i.test(sql.replace(/--.*$/gm, '')), false, 'additive only');
  });
});
