/** #1721: read-only Honors row. Flag off matches today and does no extra reads. Own nation only. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { householdHonorsEnabled, HOUSEHOLD_HONORS_FLAG } from '../lib/household-honors.ts';
import { korundMedalCopy, korundWeeklyQuotaFood } from '../lib/korund-coupons.ts';
import { planMedals } from '../lib/korund-medals-rules.ts';
import { korundPlanStanding } from '../lib/korund-standing-rules.ts';
import { iVotedBadgeName } from '../lib/i-voted.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const others = ['confluence', 'meridian', 'ilmar', 'hoarvale', 'varkand', 'veldwood', 'fulmara'];
const sources = {
  HARIMU_KORUND_MEDALS_ENABLED: 'true', HARIMU_KORUND_STANDING_ENABLED: 'true', HARIMU_AURELLE_RANKS_ENABLED: 'true',
  HARIMU_CIVIC_RANK_ENABLED: 'true', HARIMU_I_VOTED_BADGE_ENABLED: 'true', HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED: 'true',
};
const tally = seen => seen.map(sql => sql.replace(/\s+/g, ' ').trim()).sort().join('\n');
const ivoted = seen => seen.filter(sql => sql.includes("UNION ALL SELECT 'poc'")).length;
const civicSql = seen => seen.filter(sql => sql.includes('AS civic_acts')).length;
const gameplay = data => JSON.stringify({
  wallet: data.economy?.walletMinor, inventory: data.economy?.inventory, standing: data.profile?.standing,
  korundWallet: data.korundPlan?.walletMinor, medals: data.korundPlan?.medals, planStanding: data.korundPlan?.planStanding,
  aurelleWallet: data.aurellePlan?.walletMinor,
});

async function spy(r, fn) {
  const prepare = r.db.prepare.bind(r.db), seen = [], writes = [];
  r.db.prepare = sql => {
    const text = String(sql);
    seen.push(text);
    if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(text)) writes.push(text.slice(0, 48));
    return prepare(sql);
  };
  try { return { value: await fn(), seen, writes }; }
  finally { r.db.prepare = prepare; }
}

test('flag is UI_PACK index 85 by indexOf, preview on, production off, exact "true" only', () => {
  assert.equal(HOUSEHOLD_HONORS_FLAG, 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_SEA_LANES'), 84);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(HOUSEHOLD_HONORS_FLAG), 85);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 87);
  assert.equal(householdHonorsEnabled('true'), true);
  for (const value of [undefined, '', 'false', 'TRUE', '1']) assert.equal(householdHonorsEnabled(value), false);
  assert.match(read('wrangler.jsonc'), /"NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS": "true"/);
  assert.match(read('wrangler.prod.jsonc'), /"NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS": "false"/);
  const src = read('lib/read-household-honors.ts');
  for (const name of ['readMedals(', 'korundPlanStanding(', 'readAurelleRank(', 'readCivicRank(', 'readIVoted(']) assert.match(src, new RegExp(name.replace('(', '\\(')));
  assert.doesNotMatch(src, /from ['"].*hoarvale|hoarvaleNextHonorsListDay|INSERT |UPDATE |DELETE |Community service|Royal commendation|none yet|Arrange your home/);
  assert.doesNotMatch(src, /korundStandingGoodAt|CITIZEN_MIN_SHIFTS|aurelleRankThresholds|earnsMedal/);
  assert.match(read('app/api/citizen/route.ts'), /flagOn\(env, HOUSEHOLD_HONORS_FLAG\) && profile\?\.nation_id \? readHouseholdHonors/);
});

test('source flags off, or any other nation: no reads and no rows, including Hoarvale', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const { readHouseholdHonors } = await r.importModule('lib/read-household-honors.ts');
  const boom = { prepare() { throw new Error('extra read'); } };
  const env = { HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED: 'true', HARIMU_KORUND_STANDING_ENABLED: 'true', HARIMU_CIVIC_RANK_ENABLED: 'TRUE', HARIMU_I_VOTED_BADGE_ENABLED: '1' };
  for (const nationId of ['kindle', 'korund', 'aurelle', ...others]) assert.deepEqual(await readHouseholdHonors(boom, 'alice', nationId, env, 0), [], nationId);
  for (const nationId of others) assert.deepEqual(await readHouseholdHonors(boom, 'alice', nationId, sources, 0), [], nationId);
});

test('each nation lists only its own source, and only while that source flag is on', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const { readHouseholdHonors } = await r.importModule('lib/read-household-honors.ts');
  const { readCivicRank } = await r.importModule('lib/civic-rank.ts');
  const { readIVoted } = await r.importModule('lib/i-voted.ts');
  const { readAurelleRank } = await r.importModule('lib/aurelle-rank.ts');
  const { korundMedalWeek, gameWeekSeconds, readMedals } = await r.importModule('lib/korund.ts');
  const now = 1_800_000_000;
  const kindleOff = await readHouseholdHonors(r.db, 'alice', 'kindle', {}, now);
  assert.deepEqual(kindleOff, []);
  const civic = await readHouseholdHonors(r.db, 'alice', 'kindle', { HARIMU_CIVIC_RANK_ENABLED: 'true' }, now);
  assert.deepEqual(civic, [{ source: 'civicRank', nationId: 'kindle', label: (await readCivicRank(r.db, 'alice', 'kindle')).rank }]);
  assert.deepEqual(await readHouseholdHonors(r.db, 'alice', 'kindle', { HARIMU_I_VOTED_BADGE_ENABLED: 'true' }, now), [], 'no badge yet');
  await r.db.prepare("INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at) VALUES (?,'kindle',?,0,259200)").bind('e-1721', JSON.stringify(['a', 'b', 'c'])).run();
  await r.db.prepare("INSERT INTO civic_voter_receipts (election_id,clerk_user_id,request_id,checked_at,ballot_written,policy) VALUES (?,?,?,?,?,'tier1-human-v1')").bind('e-1721', 'alice', 'rq-1721', 10, 1).run();
  const voted = await readHouseholdHonors(r.db, 'alice', 'kindle', { HARIMU_I_VOTED_BADGE_ENABLED: 'true', HARIMU_KORUND_MEDALS_ENABLED: 'true', HARIMU_AURELLE_RANKS_ENABLED: 'true' }, now);
  assert.equal((await readIVoted(r.db, 'alice'))[0].electionId, 'e-1721');
  assert.deepEqual(voted, [{ source: 'iVoted', nationId: 'kindle', label: iVotedBadgeName }]);
  const both = await readHouseholdHonors(r.db, 'alice', 'kindle', { HARIMU_CIVIC_RANK_ENABLED: 'true', HARIMU_I_VOTED_BADGE_ENABLED: 'true' }, now);
  assert.deepEqual(both.map(row => row.source), ['civicRank', 'iVoted']);
  assert.equal(both.every(row => row.nationId === 'kindle'), true);

  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  const aurelleSeen = await spy(r, () => readHouseholdHonors(r.db, 'alice', 'aurelle', sources, now));
  const aurelle = await readAurelleRank(r.db, 'alice', 'aurelle');
  assert.deepEqual(aurelleSeen.value, [{ source: 'aurelleRank', nationId: 'aurelle', label: aurelle.rank }]);
  assert.equal(aurelleSeen.seen.some(sql => /civic_acts|korund_settlements|UNION ALL SELECT 'poc'/.test(sql)), false);
  assert.deepEqual(aurelleSeen.writes, []);

  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  await r.call('world', null);
  const epoch = Number((await r.db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first()).epoch_seconds);
  const later = epoch + gameWeekSeconds + 50;
  const week = await korundMedalWeek(r.db, later);
  assert.ok(week.number >= 2);
  const at = week.start - gameWeekSeconds + 20;
  const settle = async (user, shifts) => {
    for (let i = 0; i < shifts; i++) {
      const id = randomUUID(), iso = new Date((at + i) * 1000).toISOString();
      await r.db.prepare('INSERT INTO work_shifts VALUES (?,?,?,?,?,?,?,?,?)').bind(id, user, 'aurelle-food-estate', 'Korund fixture', '4 state food', 4, iso, iso, iso).run();
      await r.db.prepare('INSERT INTO korund_settlements(shift_id,clerk_user_id,wage_minor,food_output,settled_at) VALUES (?,?,800,4,?)').bind(id, user, at + i).run();
    }
  };
  await settle('alice', 2); await settle('bob', 8);
  const medals = await readMedals(r.db, 'alice', week.start, week.number);
  assert.deepEqual(medals, planMedals([{ week: week.number - 1, unitFood: 40, ownFood: 8 }], week.number, korundWeeklyQuotaFood));
  const medalOnly = await readHouseholdHonors(r.db, 'alice', 'korund', { HARIMU_KORUND_MEDALS_ENABLED: 'true' }, later);
  assert.deepEqual(medalOnly, [{ source: 'planMedals', nationId: 'korund', label: korundMedalCopy.count(medals.total) }]);
  const withStanding = await readHouseholdHonors(r.db, 'alice', 'korund', { HARIMU_KORUND_MEDALS_ENABLED: 'true', HARIMU_KORUND_STANDING_ENABLED: 'true', HARIMU_CIVIC_RANK_ENABLED: 'true', HARIMU_I_VOTED_BADGE_ENABLED: 'true' }, later);
  assert.deepEqual(withStanding, [
    { source: 'planMedals', nationId: 'korund', label: korundMedalCopy.count(medals.total) },
    { source: 'korundPlanStanding', nationId: 'korund', label: korundPlanStanding(medals).label },
  ]);
  assert.equal(withStanding.some(row => row.label === 'Resident' || row.label === iVotedBadgeName), false);
});

test('flag off: GET /api/citizen is byte-identical, with no extra reads and no writes', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const { readCivicRank } = await r.importModule('lib/civic-rank.ts');
  for (const [name, value] of Object.entries(sources)) r.setFixtureEnv(name, value);
  const unset = await spy(r, () => r.call('citizen', 'alice'));
  assert.equal(unset.value.status, 200);
  assert.equal(ivoted(unset.seen), 0, 'the citizen GET does not read I Voted today');
  for (const value of ['false', 'TRUE', '1', '']) {
    r.setFixtureEnv(HOUSEHOLD_HONORS_FLAG, value);
    const off = await spy(r, () => r.call('citizen', 'alice'));
    assert.equal(JSON.stringify(off.value.data), JSON.stringify(unset.value.data), value);
    assert.equal(tally(off.seen), tally(unset.seen), value);
    assert.equal(off.seen.length, unset.seen.length, value);
    assert.deepEqual(off.writes, [], value);
    assert.equal(off.value.data.householdHonors, undefined, value);
  }
  r.setFixtureEnv(HOUSEHOLD_HONORS_FLAG, 'true');
  const on = await spy(r, () => r.call('citizen', 'alice'));
  assert.equal(ivoted(on.seen), 1);
  assert.equal(civicSql(on.seen), civicSql(unset.seen) + 1);
  assert.deepEqual(on.writes, []);
  const { householdHonors, ...rest } = on.value.data;
  assert.equal(JSON.stringify(rest), JSON.stringify(unset.value.data));
  assert.equal(gameplay(on.value.data), gameplay(unset.value.data));
  assert.deepEqual(householdHonors, [{ source: 'civicRank', nationId: 'kindle', label: (await readCivicRank(r.db, 'alice', 'kindle')).rank }]);
  await r.db.prepare("UPDATE citizens SET nation_id='hoarvale' WHERE clerk_user_id='alice'").run();
  r.setFixtureEnv(HOUSEHOLD_HONORS_FLAG, 'false');
  const hoarOff = await spy(r, () => r.call('citizen', 'alice'));
  r.setFixtureEnv(HOUSEHOLD_HONORS_FLAG, 'true');
  const hoarOn = await spy(r, () => r.call('citizen', 'alice'));
  assert.equal(tally(hoarOn.seen), tally(hoarOff.seen));
  assert.equal(hoarOn.seen.length, hoarOff.seen.length);
  assert.equal(JSON.stringify(hoarOn.value.data), JSON.stringify(hoarOff.value.data));
  assert.equal(hoarOn.value.data.householdHonors, undefined);
  assert.equal(gameplay(hoarOn.value.data), gameplay(hoarOff.value.data));
});

const bundles = new Map();
async function householdHtml(defines, props = {}) {
  const key = JSON.stringify(defines);
  let mod = bundles.get(key);
  if (!mod) {
    const { build } = await import('esbuild');
    const define = { 'process.env.NEXT_PUBLIC_HARIMU_UI_V2_PANEL': '"true"', 'process.env.NEXT_PUBLIC_HARIMU_UI_V2_HOUSEHOLD': JSON.stringify(defines.household ?? 'true') };
    if ('honors' in defines) define['process.env.NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS'] = JSON.stringify(defines.honors);
    const out = await build({ entryPoints: [new URL('../app/scene-panels-v2.tsx', import.meta.url).pathname], bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent', alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') }, define });
    const code = out.outputFiles[0].text.replace(/from "([^".][^"]*)"/g, (_, spec) => `from "${import.meta.resolve(spec)}"`);
    mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    bundles.set(key, mod);
  }
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  return renderToStaticMarkup(React.createElement(mod.HouseholdSummary, {
    nation: { id: 'kindle', name: 'Kindle Republic', currency: 'Spark' }, walletMinor: 4000,
    inventory: [{ item: 'food', quantity: 6 }, { item: 'materials', quantity: 2 }], residence: 'Forgehaven', ...props,
  }));
}

test('Honors is a display-only list under the facts; empty and flag off render today', async () => {
  const sample = [{ source: 'civicRank', nationId: 'kindle', label: 'Resident' }, { source: 'iVoted', nationId: 'kindle', label: iVotedBadgeName }];
  const today = await householdHtml({ honors: 'false' });
  const missing = await householdHtml({});
  const withDataOff = await householdHtml({ honors: 'false' }, { honors: sample });
  const empty = await householdHtml({ honors: 'true' }, { honors: [] });
  const absent = await householdHtml({ honors: 'true' }, { honors: null });
  assert.equal(withDataOff, today);
  assert.equal(missing, today);
  assert.equal(empty, today);
  assert.equal(absent, today);
  assert.doesNotMatch(today, /Honors|none yet|Community service|Royal commendation|Arrange your home/);
  assert.equal(await householdHtml({ household: 'false', honors: 'true' }, { honors: sample }), '');
  const shown = await householdHtml({ honors: 'true' }, { honors: sample });
  assert.match(shown, /<h3>Honors<\/h3>/);
  assert.match(shown, /<li>Resident<\/li><li>I Voted<\/li>/);
  assert.doesNotMatch(shown, /<button|<a |<input|<select|<textarea|<details|<summary|onclick|tabindex|Arrange your home|Community service|Royal commendation/);
  const { Window } = await import('happy-dom');
  const window = new Window({ url: 'http://localhost/' });
  window.document.body.innerHTML = shown;
  const row = window.document.querySelector('.household-v2-honors');
  const heading = row.querySelector('h3');
  assert.ok(heading === row.firstElementChild);
  assert.ok(heading === window.document.querySelector('.household-v2-honors h3'));
  assert.equal(heading.textContent, 'Honors');
  assert.equal(row.getAttribute('aria-label'), 'Honors');
  assert.ok(row.querySelector('button, a, input, select, textarea, details, summary, [onclick], [tabindex]') === null);
  assert.equal(window.document.querySelector('.household-v2-family').querySelectorAll('li').length, 1);
  window.close();
});
