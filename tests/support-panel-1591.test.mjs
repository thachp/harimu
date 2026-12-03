/** #1591: the "Need support?" panel. NEXT_PUBLIC_HARIMU_SUPPORT_PANEL is pinned by indexOf in HARIMU_UI_PACK only (never the pack length). Static and
 *  client-only: flag off mounts nothing, flag on shows the #538 copy unchanged and one external link, and nothing is stored, sent, logged or counted. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises'; import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, expandFlagPacks } from '../lib/flag-pack.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import * as panel from '../lib/support-panel.ts';
const require = createRequire(import.meta.url);
// The copy module re-exports from './palace-coup-copy' (extensionless for tsc/Next): rewrite the specifier and transpile, as its own test does.
const copySource = readFileSync('lib/support-resources-copy.ts', 'utf8').replace("from './palace-coup-copy'", `from ${JSON.stringify(pathToFileURL(resolve('lib/palace-coup-copy.ts')).href)}`);
const copyOut = join(mkdtempSync(join(tmpdir(), 'support-panel-1591-')), 'copy.mjs'); writeFileSync(copyOut, ts.transpileModule(copySource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const copy = await import(pathToFileURL(copyOut).href);
const { SUPPORT_PANEL_FLAG: key, supportPanelEnabled, supportResource, resourceParts } = panel;
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const compile = src => ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
async function component() {
  const exports = {};
  new Function('exports', 'require', compile(await read('app/support-panel.tsx')))(exports, name => name === '../lib/support-resources-copy' ? copy : name === '../lib/support-panel' ? panel : name.endsWith('.css') ? {} : require(name));
  return exports.SupportPanel;
}
const withFlag = async (value, fn) => { const before = process.env[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; try { return await fn(); } finally { if (before === undefined) delete process.env[key]; else process.env[key] = before; } };
const render = async value => { const { renderToStaticMarkup } = require('react-dom/server'), React = require('react'), SupportPanel = await component(); return withFlag(value, () => renderToStaticMarkup(React.createElement(SupportPanel))); };

test('flag: only the exact string "true"; UI_PACK by indexOf; preview true, production false', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true']) assert.equal(supportPanelEnabled(value), false, String(value));
  assert.equal(supportPanelEnabled('true'), true); assert.equal(key, 'NEXT_PUBLIC_HARIMU_SUPPORT_PANEL');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 81); // indexOf only, never the pack length. After #1584 (index 80).
  assert.ok(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key) > FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS'));
  const preview = strip(await read('wrangler.jsonc')), prod = strip(await read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined); assert.equal(prod.vars[key], undefined);
  assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true'); assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.equal(expandFlagPacks(preview.vars)[key], 'true'); assert.equal(expandFlagPacks(prod.vars)[key], 'false');
  assert.match(await read('lib/support-panel.ts'), /try \{ return process\.env\.NEXT_PUBLIC_HARIMU_SUPPORT_PANEL/);
});

test('flag off mounts nothing; flag on shows the button and the closed dialog', async () => {
  for (const value of [undefined, 'false', 'TRUE']) assert.equal(await render(value), '', `flag ${value}: no node at all`);
  const on = await render('true');
  assert.match(on, /<button [^>]*type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="harimu-support-panel" aria-label="Need support\? Open the support panel">Need support\?<\/button>/);
  assert.match(on, /<dialog id="harimu-support-panel"[^>]*aria-labelledby="harimu-support-title"/); assert.doesNotMatch(on, /<dialog[^>]* open/);
  assert.match(on, /<h2 id="harimu-support-title">Support<\/h2>/); assert.match(on, /Back to the world<\/button>/);
});

test('copy unchanged: the panel shows the #538 wording as is, the AI distress lines are not used', async () => {
  assert.equal(copy.supportLink.label, 'Need support?'); assert.equal(copy.supportLink.accessibleName, 'Need support? Open the support panel');
  assert.equal(copy.supportPanel.title, 'Support'); assert.equal(copy.supportPanel.dismiss, 'Back to the world');
  assert.equal(copy.supportPanel.notTherapy.text, 'Harimu is a game world, and it does not offer therapy.');
  assert.equal(copy.supportPanel.pointer.text, 'If things feel hard, reach out to someone you trust or a local support service.');
  assert.equal(copy.supportPanel.resource.text, 'Support in your region: {resourceLink}');
  const on = await render('true');
  for (const line of [copy.supportPanel.notTherapy.text, copy.supportPanel.pointer.text, 'Support in your region: ']) assert.ok(on.includes(line), line);
  for (const line of copy.aiDistressFallbacks) assert.equal(on.includes(line.text), false);
  assert.doesNotMatch(on, /\{resourceLink\}|therapy session|diagnos/i);
});

test('link: one external findahelpline.com link, new tab, noopener noreferrer, text within the 24-character cap', async () => {
  assert.deepEqual(supportResource, { href: 'https://findahelpline.com', text: 'findahelpline.com' });
  assert.ok(supportResource.text.length <= copy.SUPPORT_NAME_MAX && copy.SUPPORT_NAME_MAX === 24);
  assert.deepEqual(resourceParts('Support in your region: {resourceLink}'), ['Support in your region: ', '']); assert.deepEqual(resourceParts('a {resourceLink} b'), ['a ', ' b']); assert.deepEqual(resourceParts('none'), ['none', '']);
  const on = await render('true');
  assert.deepEqual([...on.matchAll(/<a [^>]*>/g)].map(m => m[0]), ['<a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">']);
  assert.match(on, /Support in your region: <a [^>]*>findahelpline\.com<\/a>/);
  assert.equal([...on.matchAll(/https?:\/\/[^"\s<]+/g)].length, 1, 'no other link');
});

test('opens as a modal, closes with the button, and gives focus back to the trigger (DOM)', async () => {
  const { Window } = await import('happy-dom');
  const React = require('react'), { createRoot } = require('react-dom/client'), { act } = require('react');
  const w = new Window(); globalThis.window = w; globalThis.document = w.document; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const SupportPanel = await component();
  await withFlag('true', async () => {
    const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
    await act(async () => root.render(React.createElement(SupportPanel)));
    const trigger = el.querySelector('button'), dialog = el.querySelector('dialog'); let modal = 0;
    dialog.showModal = () => { modal++; dialog.setAttribute('open', ''); }; dialog.close = () => dialog.removeAttribute('open');
    await act(async () => trigger.click());
    assert.equal(modal, 1, 'opens with showModal'); assert.equal(trigger.getAttribute('aria-expanded'), 'true'); assert.ok(dialog.hasAttribute('open'));
    const dismiss = [...dialog.querySelectorAll('button')].find(b => b.textContent === 'Back to the world'); assert.ok(dismiss);
    await act(async () => dismiss.click());
    assert.equal(dialog.hasAttribute('open'), false); assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    // Identity only. assert.equal inspects both happy-dom nodes, and a miss (the focus mutant) allocates without bound.
    assert.ok(document.activeElement === trigger, 'focus returns to the trigger');
    await act(async () => root.unmount());
  });
  delete globalThis.window; delete globalThis.document; delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test('privacy: no fetch, storage, cookie, beacon, analytics or counting in the new files; no phone number, no other link', async () => {
  for (const file of ['app/support-panel.tsx', 'lib/support-panel.ts']) {
    const code = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bfetch\b|fetchWithRetry|localStorage|sessionStorage|document\.cookie|sendBeacon|XMLHttpRequest|indexedDB|WebSocket|EventSource|analytics|gtag|posthog|segment|counter|useSyncExternalStore/i, file);
    assert.doesNotMatch(code, /\d[\d\s().-]{6,}\d/, `${file}: no phone number`);
    assert.doesNotMatch(code, /aiDistressFallbacks/, `${file}: the AI distress lines stay unwired`);
  }
  assert.deepEqual([...(await read('lib/support-panel.ts')).matchAll(/https?:\/\/[^'"\s)]+/g)].map(m => m[0]).filter(u => !/docs\.harimu\.com/.test(u)), ['https://findahelpline.com']);
  assert.doesNotMatch(await read('app/support-panel.tsx'), /https?:\/\//);
});

test('mounted once beside the Account menu on the main page', async () => {
  const page = await read('app/page.tsx');
  assert.match(page, /import \{ SupportPanel \} from '\.\/support-panel';/);
  assert.equal(page.match(/<SupportPanel \/>/g)?.length, 1);
  assert.match(page, /<AccountMenu exportEnabled=\{accountExport\} \/>\s*<SupportPanel \/>/);
});

test('seeded breaks: each one is caught by this file', () => {
  const cases = [
    ['lib/support-panel.ts', "return value === 'true';", "return value !== 'false';", 'flag: only'],
    ['lib/support-panel.ts', "return value === 'true';", 'return true;', 'flag off mounts'],
    ['app/support-panel.tsx', ' rel="noopener noreferrer"', '', 'link: one external'],
    ['app/support-panel.tsx', ' target="_blank"', '', 'link: one external'],
    ['lib/support-panel.ts', "href: 'https://findahelpline.com'", "href: 'https://example.com'", 'link: one external'],
    ['app/support-panel.tsx', 'trigger.current?.focus();};', '};', 'opens as a modal'],
    ['app/support-panel.tsx', '<p>{supportPanel.pointer.text}</p>', '', 'copy unchanged'],
    ['app/support-panel.tsx', 'onClick={()=>setOpen(true)}', "onClick={()=>{setOpen(true);fetch('/api/support-opened');}}", 'privacy'],
    ['app/page.tsx', '        <SupportPanel />\n', '', 'mounted once'],
  ];
  const tree = mutantTree();
  try {
    for (const [file, find, replace, pattern] of cases) {
      const restore = tree.mutate(file, find, replace);
      try {
        const result = tree.run(['tests/support-panel-1591.test.mjs'], pattern);
        assert.notEqual(result.status, 0, `mutant survived (${pattern}: ${find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
