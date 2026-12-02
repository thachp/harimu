/** #1548: read-only newcomer-shield notice and endsAt on GET /api/army while the citizen is inside 14 real days of created_at. No flag, no migration. No change to runDraft. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY0 = Date.UTC(2026, 0, 15, 12); // same fixed clock as local-runtime
const T = 14 * 86400;
const label = 'Newcomer shield';
const banner = 'Newcomer shield: no conscription for 14 real days.';
const explainer = 'New citizens cannot be conscripted for 14 real days.';
const file = 'tests/newcomer-shield-read-1548.test.mjs';
const notFound = { error: 'Not found.', reason: 'not_found' };

const absent = army => {
  assert.equal('newcomerShield' in army, false);
  const json = JSON.stringify(army);
  assert.equal(json.includes('Newcomer shield'), false);
  assert.equal(json.includes(explainer), false);
};

const present = (army, endsAt) => {
  assert.deepEqual(army.newcomerShield, { label, banner, explainer, endsAt, proposal: true });
};

async function spy(r, fn) {
  const prepare = r.db.prepare.bind(r.db), seen = { sql: [] };
  r.db.prepare = q => { seen.sql.push(q); return prepare(q); };
  try { seen.result = await fn(); } finally { r.db.prepare = prepare; }
  return seen;
}

async function plant(t, backend, { createdAgo = 3 * 86400, flagsOn = true, user = 'alice', nation = 'kindle' } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  if (flagsOn) { r.setFixtureEnv('HARIMU_ARMIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true'); }
  r.setNow(DAY0);
  const createdAt = Math.floor(DAY0 / 1000) - createdAgo;
  const iso = new Date(createdAt * 1000).toISOString();
  if (user === 'alice' || user === 'bob') {
    await r.db.prepare('UPDATE citizens SET created_at=? WHERE clerk_user_id=?').bind(iso, user).run();
  } else {
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)")
      .bind(user, nation, user, iso, iso).run();
  }
  return { r, createdAt, endsAt: createdAt + T };
}

for (const backend of ['sqlite', 'postgres']) {
  test(`GET /api/army shows the shield for a new citizen in every MVP nation (${backend})`, async t => {
    for (const [user, nation] of [['alice', 'kindle'], ['kim', 'korund'], ['ava', 'aurelle']]) {
      const { r, endsAt } = await plant(t, backend, { user, nation, createdAgo: 3 * 86400 });
      const res = await r.call('army', user);
      assert.equal(res.status, 200);
      present(res.data.army, endsAt);
    }
  });

  test(`fields are omitted at created_at + 14 days exactly, and present 1 s before (${backend})`, async t => {
    const { r, createdAt, endsAt } = await plant(t, backend, { createdAgo: 0 });
    r.setNow((createdAt + T) * 1000);
    const off = await r.call('army', 'alice');
    assert.equal(off.status, 200);
    absent(off.data.army);
    r.setNow((createdAt + T - 1) * 1000);
    const on = await r.call('army', 'alice');
    assert.equal(on.status, 200);
    present(on.data.army, endsAt);
  });

  test(`GET /api/army with armies/war flags off still 404s with no new fields and no database access (${backend})`, async t => {
    const { r } = await plant(t, backend, { flagsOn: false, createdAgo: 3 * 86400 });
    for (const [armies, war] of [[undefined, undefined], ['true', 'false'], ['false', 'true']]) {
      r.setFixtureEnv('HARIMU_ARMIES_ENABLED', armies); r.setFixtureEnv('HARIMU_WAR_ENABLED', war);
      const off = await spy(r, () => r.call('army', 'alice'));
      assert.equal(off.result.status, 404, `${armies}/${war}`);
      assert.deepEqual(off.result.data, notFound);
      assert.equal('newcomerShield' in off.result.data, false);
      assert.equal(JSON.stringify(off.result.data).includes('Newcomer shield'), false);
      assert.deepEqual(off.sql, [], 'flag off must not read created_at');
    }
  });
}

test('helper: missing users omit; in-window copy is pinned to war-protections-copy and NEWCOMER_SHIELD_SECONDS', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const m = await r.importModule('lib/newcomer-shield.ts');
  const nowS = Math.floor(DAY0 / 1000);
  r.setNow(DAY0);
  assert.deepEqual(await m.newcomerShieldFields(r.db, null, nowS), {});
  assert.deepEqual(await m.newcomerShieldFields(r.db, 'missing', nowS), {});
  const iso = new Date((nowS - 3 * 86400) * 1000).toISOString();
  await r.db.prepare('UPDATE citizens SET created_at=? WHERE clerk_user_id=?').bind(iso, 'alice').run();
  assert.deepEqual(await m.newcomerShieldFields(r.db, 'alice', nowS), {
    newcomerShield: { label, banner, explainer, endsAt: nowS - 3 * 86400 + T, proposal: true },
  });
  assert.equal(m.inNewcomerShield(nowS - T, nowS), false);
  assert.equal(m.inNewcomerShield(nowS - T + 1, nowS), true);
  const copy = await r.importModule('lib/war-protections-copy.ts');
  assert.equal(copy.newcomerShield.proposal, true);
  assert.equal(copy.newcomerShield.label, label);
  assert.equal(copy.newcomerShield.banner.text, banner);
  assert.equal(copy.newcomerShield.explainer.text, explainer);
  const conscription = await r.importModule('lib/army-conscription.ts');
  assert.equal(conscription.NEWCOMER_SHIELD_SECONDS, T);
  const { newcomerShieldLine } = await import('../lib/newcomer-shield-line.ts');
  const endsAt = nowS - 3 * 86400 + T;
  assert.equal(newcomerShieldLine({ label, banner, endsAt }), `${label}. ${banner} ${new Date(endsAt * 1000).toISOString()}`);
});

test('ArmyCard and MilitaryPanel: no-shield markup unchanged; the notice and end time render when provided', async () => {
  const { readFile } = await import('node:fs/promises');
  const { newcomerShieldLine } = await import('../lib/newcomer-shield-line.ts');
  const endsAt = Math.floor(DAY0 / 1000) + T;
  const shield = { label, banner, explainer, endsAt, proposal: true };
  const line = newcomerShieldLine(shield);
  assert.equal(line, `${label}. ${banner} ${new Date(endsAt * 1000).toISOString()}`);
  const cardSrc = await readFile(new URL('../app/army-card.tsx', import.meta.url), 'utf8');
  const panelSrc = await readFile(new URL('../app/military-panel.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /from '@\/lib\/newcomer-shield-line'/);
  assert.match(panelSrc, /from '@\/lib\/newcomer-shield-line'/);
  assert.doesNotMatch(cardSrc, /from '@\/lib\/newcomer-shield'/);
  assert.doesNotMatch(panelSrc, /from '@\/lib\/newcomer-shield'/);
  assert.match(cardSrc, /newcomerShieldLine\(army\.newcomerShield\)/);
  assert.match(panelSrc, /newcomerShieldLine\(shown\.newcomerShield\)/);
  const { build } = await import('esbuild');
  const out = await build({
    stdin: { contents: "export { ArmyCard } from './app/army-card.tsx'; export { MilitaryPanel } from './app/military-panel.tsx';", resolveDir: new URL('..', import.meta.url).pathname, loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external',
    alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') },
    loader: { '.css': 'empty' }, logLevel: 'silent',
    plugins: [{ name: 'css-modules', setup: b => { b.onResolve({ filter: /\.module\.css$/ }, () => ({ path: 'm', namespace: 'cssm' })); b.onLoad({ filter: /.*/, namespace: 'cssm' }, () => ({ contents: 'export default new Proxy({}, { get: (_, k) => String(k) })' })); } }],
  });
  const code = out.outputFiles[0].text.replace(/from "([^".][^"]*)"/g, (_, m) => `from "${import.meta.resolve(m)}"`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const nation = { id: 'kindle', name: 'Kindle Republic' };
  const cardBase = renderToStaticMarkup(React.createElement(mod.ArmyCard));
  assert.equal(cardBase.includes('Newcomer shield'), false);
  const panelBase = renderToStaticMarkup(React.createElement(mod.MilitaryPanel, { nation, citizenNationId: 'kindle', enabled: true }));
  assert.equal(panelBase.includes('Newcomer shield'), false);
  assert.equal(panelBase.includes(explainer), false);

  const { Window } = await import('happy-dom');
  const w = new Window({ url: 'http://localhost/' });
  globalThis.window = w; globalThis.document = w.document; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const unit = { id: 'kindle-home-guard', name: 'Kindle Home Guard', officer: 'Captain Arden', memberCount: 0, openToVolunteers: true };
  const army = { unit, member: false, stance: null, newcomerShield: shield };
  globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/api/army') ? { army } : {}) });
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  const tick = () => new Promise(r => setTimeout(r, 0));
  await act(async () => { root.render(React.createElement(mod.ArmyCard)); await tick(); });
  assert.ok(el.textContent.includes(label), 'ArmyCard renders the shield label');
  assert.ok(el.textContent.includes(banner), 'ArmyCard renders the banner');
  assert.ok(el.textContent.includes(new Date(endsAt * 1000).toISOString()), 'ArmyCard renders endsAt');
  await act(async () => { root.render(React.createElement(mod.MilitaryPanel, { nation, citizenNationId: 'kindle', enabled: true })); await tick(); });
  assert.ok(el.textContent.includes(label), 'MilitaryPanel renders the shield label');
  assert.ok(el.textContent.includes(banner), 'MilitaryPanel renders the banner');
  assert.ok(el.textContent.includes(new Date(endsAt * 1000).toISOString()), 'MilitaryPanel renders endsAt');
  await act(async () => root.unmount()); el.remove();
});

test('mutants of the as-of bound and endsAt are caught', () => {
  const cases = [
    {
      file: 'lib/newcomer-shield.ts',
      find: 'Number.isFinite(at) && Math.floor(now) < at + NEWCOMER_SHIELD_SECONDS',
      replace: 'Number.isFinite(at) && Math.floor(now) <= at + NEWCOMER_SHIELD_SECONDS',
      pattern: 'fields are omitted at created_at \\+ 14 days exactly, and present 1 s before \\(sqlite\\)',
    },
    {
      file: 'lib/newcomer-shield.ts',
      find: 'endsAt: at + NEWCOMER_SHIELD_SECONDS',
      replace: 'endsAt: at',
      pattern: 'GET /api/army shows the shield for a new citizen in every MVP nation \\(sqlite\\)',
    },
    {
      file: 'lib/newcomer-shield.ts',
      find: 'if (!inNewcomerShield(createdAt, now)) return null;',
      replace: 'if (false && !inNewcomerShield(createdAt, now)) return null;',
      pattern: 'fields are omitted at created_at \\+ 14 days exactly, and present 1 s before \\(sqlite\\)',
    },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find} -> ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
