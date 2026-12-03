/** #1584: break reminder and personal daily limit. NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS is pinned by indexOf in HARIMU_UI_PACK only. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises'; import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, expandFlagPacks } from '../lib/flag-pack.mjs';
// The copy module re-exports from './palace-coup-copy' (extensionless for tsc/Next): rewrite the specifier and transpile, as its own test does.
const copySource = readFileSync('lib/wellbeing-break-copy.ts', 'utf8').replace("from './palace-coup-copy'", `from ${JSON.stringify(pathToFileURL(resolve('lib/palace-coup-copy.ts')).href)}`);
const copyOut = join(mkdtempSync(join(tmpdir(), 'wellbeing-reminders-')), 'copy.mjs'); writeFileSync(copyOut, ts.transpileModule(copySource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const copy = await import(pathToFileURL(copyOut).href);
import * as rules from '../lib/wellbeing-reminders.ts';
const { WELLBEING_REMINDERS_FLAG: key, wellbeingRemindersEnabled, wellbeingState, wellbeingTick, withSettings, offState, localDay, fillCopy, minutesText, reminderBodyIndex } = rules;
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const day = ms => localDay(ms), noon = new Date(2026, 11, 2, 12, 0, 0).getTime();
const run = (state, startMs, seconds, visible = true, step = 15) => { const prompts = []; let s = state; for (let t = step; t <= seconds; t += step) { const r = wellbeingTick(s, startMs + t * 1000, step, visible); s = r.state; if (r.prompt !== 'none') prompts.push([t, r.prompt]); } return { state: s, prompts }; };

test('flag: only the exact string "true"; UI_PACK by indexOf; preview true, production false', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true']) assert.equal(wellbeingRemindersEnabled(value), false, String(value));
  assert.equal(wellbeingRemindersEnabled('true'), true); assert.equal(key, 'NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 80); // indexOf only, never the pack length. After #1583 (index 79).
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_CITY_VEHICLE'), 79); assert.ok(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key) > FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_CITY_VEHICLE'));
  const preview = strip(await read('wrangler.jsonc')), prod = strip(await read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined); assert.equal(prod.vars[key], undefined);
  assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true'); assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.equal(expandFlagPacks(preview.vars)[key], 'true'); assert.equal(expandFlagPacks(prod.vars)[key], 'false');
  assert.match(await read('lib/wellbeing-reminders.ts'), /try \{ return process\.env\.NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS/);
});

test('reminder fires once per interval of visible time; hidden-tab time never counts', () => {
  const on = withSettings(offState(), 30, null);
  assert.deepEqual(run(on, noon, 30 * 60).prompts, [[1800, 'reminder']]);
  assert.deepEqual(run(on, noon, 60 * 60).prompts, [[1800, 'reminder'], [3600, 'reminder']], 'Keep playing snoozes one interval');
  const hidden = run(on, noon, 3 * 3600, false); assert.deepEqual(hidden.prompts, []); assert.equal(hidden.state, on, 'hidden ticks leave the record untouched');
  assert.equal(wellbeingTick({ ...on, day: day(noon) }, noon, 3600, true).state.sinceReminderSeconds, rules.MAX_TICK_SECONDS, 'a long gap counts as one capped tick');
  const off = offState(); assert.deepEqual(run(off, noon, 5 * 3600).prompts, []); assert.equal(run(off, noon, 600).state, off, 'both Off: nothing counted');
});

test('the soft limit shows once per local day and rolls over at local midnight', () => {
  const on = withSettings(offState(), null, 60), first = run(on, noon, 3 * 3600);
  assert.deepEqual(first.prompts, [[3600, 'limit']]); assert.equal(first.state.limitShownDay, day(noon));
  const both = run(withSettings(offState(), 60, 60), noon, 2 * 3600).prompts; assert.deepEqual(both, [[3600, 'limit'], [7200, 'reminder']], 'the limit wins at the same moment, then reminders continue');
  const lateEvening = new Date(2026, 11, 2, 23, 0, 0).getTime(), evening = run(on, lateEvening, 59 * 60);
  assert.deepEqual(evening.prompts, []); const nextDay = wellbeingTick(evening.state, new Date(2026, 11, 3, 0, 1, 0).getTime(), 15, true);
  assert.equal(nextDay.prompt, 'none'); assert.equal(nextDay.state.todaySeconds, 15); assert.equal(nextDay.state.day, '2026-12-03');
  const again = run(first.state, new Date(2026, 11, 3, 9, 0, 0).getTime(), 3600); assert.deepEqual(again.prompts, [[3600, 'limit']], 'a new day shows the notice again');
});

test('a corrupt, missing or out-of-range record falls back to Off and never throws', () => {
  for (const raw of [null, undefined, '', '{', 'null', '[]', '42', JSON.stringify({ reminderMinutes: 45, limitMinutes: '60', todaySeconds: -5, sinceReminderSeconds: 'x', day: 'today', limitShownDay: 7 })]) assert.deepEqual(wellbeingState(raw), offState(), String(raw));
  const good = { reminderMinutes: 90, limitMinutes: 240, day: '2026-12-02', todaySeconds: 120, sinceReminderSeconds: 60, limitShownDay: null };
  assert.deepEqual(wellbeingState(JSON.stringify(good)), good); assert.deepEqual(wellbeingState({ ...good, limitMinutes: 999 }), { ...good, limitMinutes: null });
  assert.deepEqual(rules.reminderChoices, [30, 60, 90, 120]); assert.deepEqual(rules.limitChoices, [60, 120, 180, 240]);
  assert.equal(withSettings({ ...good }, 90, null).sinceReminderSeconds, 60); assert.equal(withSettings({ ...good }, 30, null).sinceReminderSeconds, 0);
});

test('copy is reused as is: placeholders filled, bodies rotate', () => {
  assert.equal(fillCopy(copy.breakSettings.intervalLabel, 90), 'Remind me every 1 hour 30 minutes'); assert.equal(fillCopy(copy.breakSettings.limitLabel, 120), 'Daily limit: 2 hours');
  assert.deepEqual([30, 60, 180].map(minutesText), ['30 minutes', '1 hour', '3 hours']);
  assert.deepEqual([0, 1, 4, 5].map(n => reminderBodyIndex(n, copy.breakReminder.bodies.length)), [0, 1, 0, 1]);
});

const require = createRequire(import.meta.url), { renderToStaticMarkup } = require('react-dom/server');
const component = async () => { const exports = {}; const mods = { '../lib/wellbeing-break-copy': copy, '../lib/wellbeing-reminders': rules };
  new Function('exports', 'require', ts.transpileModule(await read('app/wellbeing-reminder.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText)(exports, name => mods[name] ?? require(name)); return exports; };
const withFlag = (value, fn) => {
  const before = process.env[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value;
  const restore = () => { if (before === undefined) delete process.env[key]; else process.env[key] = before; };
  try { const result = fn(); return result && typeof result.then === 'function' ? Promise.resolve(result).finally(restore) : (restore(), result); }
  catch (err) { restore(); throw err; }
};

test('flag off renders nothing; flag on adds two optional selects defaulting to Off', async () => {
  const { WellbeingReminder, WellbeingSettings } = await component(), react = require('react');
  for (const value of [undefined, 'false', 'TRUE']) withFlag(value, () => { assert.equal(renderToStaticMarkup(react.createElement(WellbeingSettings)), ''); assert.equal(renderToStaticMarkup(react.createElement(WellbeingReminder)), ''); });
  const html = withFlag('true', () => renderToStaticMarkup(react.createElement(WellbeingSettings)));
  assert.match(html, /Session reminders/); assert.match(html, /Personal time limit/); assert.equal(html.match(/<select/g).length, 2);
  assert.equal(html.match(/<option value="off" selected="">Off<\/option>/g).length, 2);
  for (const m of [30, 60, 90, 120]) assert.match(html, new RegExp(`<option value="${m}">Remind me every ${minutesText(m)}</option>`));
  for (const m of [60, 120, 180, 240]) assert.match(html, new RegExp(`<option value="${m}">Daily limit: ${minutesText(m)}</option>`));
  assert.equal(withFlag('true', () => renderToStaticMarkup(react.createElement(WellbeingReminder))), '', 'no card before any time has passed');
});

test('wiring: one mount beside the settings control (outside the dialog), settings inside the dialog, localStorage only, no fetch', async () => {
  const shell = await read('app/game-shell.tsx'), settings = await read('app/game-settings.tsx'), card = await read('app/wellbeing-reminder.tsx');
  assert.equal(shell.match(/<GameSettings\/>/g)?.length, 1); assert.doesNotMatch(shell, /Wellbeing/);
  assert.equal(settings.match(/<WellbeingReminder\/>/g)?.length, 1); assert.ok(settings.indexOf('<WellbeingReminder/>') < settings.indexOf('function SettingsDialog'));
  assert.equal(settings.match(/<WellbeingSettings\/>/g)?.length, 1);
  assert.ok(settings.slice(settings.indexOf('<dialog')).includes('<WellbeingSettings/>'));
  assert.match(card, /document\.visibilityState==='visible'/); assert.match(card, /localStorage\.setItem\(WELLBEING_KEY/); assert.match(card, /role="status"/);
  assert.doesNotMatch(card + await read('lib/wellbeing-reminders.ts'), /fetch\(|sendBeacon|XMLHttpRequest|\/api\//);
  assert.doesNotMatch(card, /streak|don't miss|hurry|last chance/i);
});


test('Keep playing dismisses the card; Take a break shows the reassurance and then dismisses', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const { Window } = await import('happy-dom');
  const React = require('react'), { createRoot } = require('react-dom/client'), { act } = require('react');
  const noon = new Date(2026, 11, 2, 12, 0, 0).getTime();
  t.mock.timers.setTime(noon);
  const record = JSON.stringify({ reminderMinutes: 30, limitMinutes: null, day: day(noon), todaySeconds: 0, sinceReminderSeconds: 30 * 60 - 15, limitShownDay: null });
  const mount = async () => {
    const w = new Window(); globalThis.window = w; globalThis.document = w.document; globalThis.localStorage = w.localStorage; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    w.localStorage.setItem(rules.WELLBEING_KEY, record);
    const { WellbeingReminder } = await component();
    const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
    await act(async () => root.render(React.createElement(WellbeingReminder)));
    return { el, root };
  };
  const click = async (el, label) => { const btn = [...el.querySelectorAll('button')].find(b => b.textContent === label); assert.ok(btn, label); await act(async () => btn.click()); };
  await withFlag('true', async () => {
    const a = await mount(); t.mock.timers.tick(15000); await act(async () => {});
    assert.match(a.el.textContent, /Time for a break\?/); assert.match(a.el.textContent, /Keep playing/); assert.match(a.el.textContent, /Take a break/);
    await click(a.el, 'Keep playing'); assert.equal(a.el.querySelector('.wellbeing-reminder'), null, 'Keep playing dismisses');
    await act(async () => a.root.unmount());
    const b = await mount(); t.mock.timers.tick(15000); await act(async () => {});
    await click(b.el, 'Take a break');
    assert.match(b.el.textContent, /without losing your identity/); assert.match(b.el.textContent, /does not punish you for being away/); assert.match(b.el.textContent, /Offline players are protected/);
    await click(b.el, 'Keep playing'); assert.equal(b.el.querySelector('.wellbeing-reminder'), null, 'reassurance dismisses');
    await act(async () => b.root.unmount());
  });
});

test('throwing localStorage getItem and setItem falls back to Off and does not crash', async () => {
  const { Window } = await import('happy-dom');
  const React = require('react'), { createRoot } = require('react-dom/client'), { act } = require('react');
  const w = new Window(); globalThis.window = w; globalThis.document = w.document; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const bag = new Map(); let getBoom = true, setBoom = true;
  const storage = { getItem(name) { if (getBoom) throw new Error('get denied'); return bag.get(name) ?? null; }, setItem(name, value) { if (setBoom) throw new Error('set denied'); bag.set(name, String(value)); }, removeItem(name) { bag.delete(name); }, clear() { bag.clear(); } };
  globalThis.localStorage = storage; Object.defineProperty(w, 'localStorage', { configurable: true, value: storage });
  const { WellbeingSettings } = await component();
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await withFlag('true', async () => {
    await act(async () => root.render(React.createElement(WellbeingSettings)));
    const selects = el.querySelectorAll('select'); assert.equal(selects.length, 2); assert.equal(selects[0].value, 'off'); assert.equal(selects[1].value, 'off');
    getBoom = false;
    await act(async () => { selects[0].value = '30'; selects[0].dispatchEvent(new w.Event('change', { bubbles: true })); });
    assert.equal(el.querySelectorAll('select')[0].value, '30', 'the change applies in memory for this visit');
    assert.equal(bag.size, 0, 'a throwing setItem stores nothing');
  });
  await act(async () => root.unmount());
});
