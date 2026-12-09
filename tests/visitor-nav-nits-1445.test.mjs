/** #1445 slice 4c. Visitor nav nits behind the existing flags. No new UI_PACK entry. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { levelDockTitle, noteDistrictSlots, placeCrumbTargets, PLACE_NAV_FLAG, placeNavTrail } from '../lib/place-nav.ts';
import { citySquareEvent, openCitySquare } from '../lib/city-drive.ts';
import { pushPlaceNav } from '../lib/scene-navigation.ts';
import { zoomPathCrumbs } from '../lib/zoom-path.ts';

const require = createRequire(import.meta.url);
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const names = ['NEXT_PUBLIC_HARIMU_PLACE_NAV', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK', 'NEXT_PUBLIC_HARIMU_DESKTOP_GATE', 'NEXT_PUBLIC_HARIMU_ZOOM_PATH'];
const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
const restore = () => { for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; } noteDistrictSlots(null, null); };
const on = () => { for (const name of names) process.env[name] = 'true'; };
const historyWindow = search => { const entries = [{ href: `https://harimu.com/${search}`, state: null }]; return { entries, location: { pathname: '/', get href() { return entries.at(-1).href; } }, history: { get state() { return entries.at(-1).state; }, pushState(state, _t, href) { entries.push({ href: String(href), state }); } } }; };
const viewOf = href => new URL(href).searchParams.get('view');

test('rail, dock title, square row, crumbs, presence and #924 stay on the existing flags', async () => {
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 83);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.at(75), PLACE_NAV_FLAG);
  assert.equal(levelDockTitle('neighborhood'), 'Neighborhood');
  assert.equal(levelDockTitle('household'), null);
  assert.equal(levelDockTitle('square'), null);
  const page = await read('app/page.tsx'), panels = await read('app/scene-panels-v2.tsx');
  const rail = await read('app/game-shell.css'), zoom = await read('app/zoom-path.css'), countryCss = await read('app/country-scene.module.css');
  assert.match(page, /viewMode === 'household' \? 'Belongings'/);
  assert.match(page, /levelDockTitle\(viewMode\) \?\? 'Household'/);
  assert.match(page, /id="city-noticeboard"/);
  assert.match(panels, /visitor && place\.view === 'square'/);
  assert.match(panels, /openCitySquare\(\)/);
  assert.match(panels, /getElementById\('city-noticeboard'\)/);
  assert.doesNotMatch(panels, /aria-disabled/);
  assert.match(rail, /\.game-zoom-rail button\{[^}]*min-width:44px/);
  assert.match(rail, /\.game-zoom-rail button\{[^}]*min-height:56px/);
  assert.match(rail, /\.game-place-nav\.game-rail-on\{--rail-width:calc\(112px \* var\(--text-scale, 1\)\)\}/);
  assert.match(rail, /\.game-place-nav \.game-zoom-rail button span\{[^}]*font-size:calc\(10px \* var\(--text-scale, 1\)\)/);
  assert.match(zoom, /\.game-zoom-on:is\(\.game-zoom-world,\.game-zoom-square,\.game-zoom-neighborhood\) \.game-stage\{top:calc\(var\(--hud-height\) \+ var\(--zoom-crumb\)\)\}/);
  assert.match(zoom, /\.game-zoom-on\.game-city-drive \.city-drive-layer,\.game-zoom-on\.game-neighborhood-walk \.neighborhood-walk-layer\{top:calc\(var\(--hud-height\) \+ var\(--zoom-crumb\)\)\}/);
  assert.match(await read('app/city-drive.css'), /\.city-drive-map\{[^}]*bottom:/);
  assert.doesNotMatch(await read('app/city-drive.css'), /\.city-drive-map\{[^}]*\btop:/);
  assert.match(countryCss, /--pin-edge:calc\(56px \* var\(--text-scale, 1\)\)/);
  assert.match(countryCss, /\.game-place-nav\) \.bleed \.pin\{max-width:min\(var\(--pin-max\), 34%\)\}/);
  const added = [
    rail.match(/\.game-place-nav\.game-rail-on\{[^}]*\}/)[0],
    rail.match(/\.game-place-nav \.game-zoom-rail button span\{[^}]*\}/)[0],
    zoom.slice(zoom.indexOf('#1445 slice 4c')),
    countryCss.slice(countryCss.indexOf('#1445 slice 4c')),
  ].join('\n');
  assert.doesNotMatch(added, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  const heard = [];
  const win = { dispatchEvent(event) { heard.push(event.type); } };
  const prior = globalThis.window; globalThis.window = win;
  try { openCitySquare(); } finally { globalThis.window = prior; }
  assert.deepEqual(heard, [citySquareEvent]);
});

test('World and Neighborhood crumbs render, and the visitor presence line is once', async () => {
  try {
    on();
    noteDistrictSlots('forgehaven', 4);
    const world = zoomPathCrumbs({ view: 'world', nationLabel: 'Kindle Republic', cityLabel: 'Forgehaven', nationId: 'kindle', visitor: true, neighborhood: true });
    assert.deepEqual(world.map(crumb => [crumb.label, crumb.view, crumb.current]), [['World', 'world', true]]);
    assert.match(world[0].href, /(?:^|[?&])view=world(?:&|$)/);
    const targets = placeCrumbTargets('?view=neighborhood&nation=kindle&district=0', 'kindle', 'Forgehaven', false);
    assert.equal(targets.cityId, 'forgehaven');
    assert.equal(targets.district, '0');
    const crumbs = zoomPathCrumbs({ view: 'neighborhood', nationLabel: 'Kindle Republic', cityLabel: 'Forgehaven', nationId: 'kindle', visitor: true, neighborhood: true, cityId: targets.cityId, district: targets.district });
    assert.deepEqual(crumbs.map(crumb => crumb.label), ['World', 'Kindle Republic', 'Forgehaven', 'Neighborhood']);
    assert.equal(crumbs.at(-1).current, true);
    for (const view of ['square', 'neighborhood']) {
      const href = crumbs.find(crumb => crumb.view === view).href;
      assert.match(href, /(?:^|[?&])city=forgehaven(?:&|$)/);
      if (view === 'neighborhood') assert.match(href, /(?:^|[?&])district=0(?:&|$)/);
      else assert.doesNotMatch(href, /district=/);
    }
    assert.equal(zoomPathCrumbs({ view: 'neighborhood', nationLabel: 'Kindle Republic', cityLabel: 'Forgehaven' }), null);
  } finally { restore(); }
  const source = await read('app/country-scene.tsx');
  const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  let selected = null; const exports = {};
  new Function('exports', 'require', compiled)(exports, name => name === 'react' ? { useState: () => [selected, value => { selected = value; }], useEffect() {} } : name === '../lib/cities' ? require('../lib/cities.ts') : name === '../lib/ui-v2-rail' ? require('../lib/ui-v2-rail.ts') : name === '../lib/desktop-gate' ? require('../lib/desktop-gate.ts') : name === '../lib/nation-cities-3d' ? require('../lib/nation-cities-3d.ts') : name === './nation-cities-scene' ? { NationCitiesScene: () => null } : name.endsWith('.css') ? { country: 'country' } : require(name));
  const props = { nationId: 'kindle', currentCityId: 'forgehaven', homeCityId: 'forgehaven', onTravel() {}, preview: true };
  const all = node => [node, ...[node?.props?.children].flat(Infinity).filter(Boolean).flatMap(child => typeof child === 'object' ? all(child) : [child])];
  const tree = () => all(exports.CountryScene(props));
  const pins = () => tree().filter(node => node?.type === 'button' && /Forgehaven|Tarrek Foundry|Kolt Savanna/.test(node.props?.['aria-label'] ?? ''));
  assert.equal(tree().filter(node => node === 'Presence shows in your own nation').length, 1);
  for (const pin of pins()) {
    assert.equal(all(pin).includes('Presence shows in your own nation'), false);
    assert.match(pin.props['aria-label'], /Forgehaven|Tarrek Foundry|Kolt Savanna/);
    assert.match(pin.props.style.top, /var\(--pin-edge, 0px\)/);
  }
  props.preview = false;
  assert.equal(tree().filter(node => node === 'Presence shows in your own nation').length, 0);
  assert.ok(tree().includes('Online count unavailable'));
});

test('clicking World from City pushes World; browser Back from a zoom-in is the Nation step', () => {
  assert.deepEqual(placeNavTrail('square', 'world'), ['world']);
  assert.deepEqual(placeNavTrail('neighborhood', 'world'), ['world']);
  assert.deepEqual(placeNavTrail('world', 'square'), ['country', 'square'], 'zooming in still inserts Nation, so browser Back from City lands on Nation');
  try {
    on();
    const fromCity = historyWindow('?view=square&nation=kindle&city=forgehaven');
    pushPlaceNav(fromCity, 'square', 'world', 'kindle', 'forgehaven', false, true);
    assert.equal(viewOf(fromCity.entries.at(-1).href), 'world');
    assert.notEqual(viewOf(fromCity.entries.at(-1).href), 'country');
    const zoomed = historyWindow('?view=world&nation=kindle');
    pushPlaceNav(zoomed, 'world', 'square', 'kindle', 'forgehaven', false, true);
    assert.deepEqual(zoomed.entries.slice(1).map(entry => viewOf(entry.href)), ['country', 'square']);
    const crumb = zoomPathCrumbs({ view: 'square', nationLabel: 'Kindle Republic', cityLabel: 'Forgehaven', nationId: 'kindle', visitor: true });
    assert.equal(crumb[0].view, 'world');
    assert.match(crumb[0].href, /(?:^|[?&])view=world(?:&|$)/);
    assert.doesNotMatch(crumb[0].href, /view=country/);
  } finally { restore(); }
});

/** #1445 slice 7. The nation stage fits 1280×800 at 100% and 150% text. No new flag. */
test('nation pins and both footnotes fit the first paint, and World preview clears the lore line', async (t) => {
  const countryCss = await read('app/country-scene.module.css'), scene = await read('app/country-scene.tsx');
  assert.match(scene, /const pins = \[\{x:50,y:32\},\{x:26,y:76\},\{x:76,y:76\}\]/);
  assert.match(scene, /Presence shows in your own nation/);
  assert.match(scene, /Static lore and illustrative geography · jobs and markets are shared\. Presence is opt-in \(90-second expiry, refreshed every 15 seconds, may include you\)\./);
  const slice = countryCss.slice(countryCss.indexOf('#1445 slice 7'));
  assert.match(slice, /@media\(min-width:761px\)/);
  assert.match(slice, /--pin-edge:min\(calc\(56px \* var\(--text-scale, 1\)\), 15%\)/);
  assert.match(slice, /min-height:calc\(120px \* var\(--text-scale, 1\)\)/);
  assert.doesNotMatch(slice, /min-height:0/);
  assert.match(slice, /--nation-clock-clear:calc\(14px \+ 8px \+ max\(32px, 14px \+ 1\.2 \* 12px \* var\(--text-scale, 1\)\)\)/);
  assert.doesNotMatch(countryCss, /@media\(min-width:1001px\)/);
  const desktop = slice.slice(slice.indexOf('@media(min-width:761px)'), slice.lastIndexOf('}'));
  assert.match(desktop, /padding-bottom:var\(--nation-clock-clear\)/);
  assert.match(desktop, /\.nation-map-bleed\)\+\*\{margin-top:calc\(8px - var\(--nation-clock-clear\)\)\}/);
  assert.match(desktop, /:global\(\.harimu-game\.game-concept-chrome\.game-place-nav\) \.bleed\{min-height:min-content\}/);
  assert.doesNotMatch(countryCss, /:has\(\.destination\)::after/, 'a destination ::after spacer must not exist');
  assert.doesNotMatch(countryCss, /:has\(\.destination\)::after\{[^}]*height:\s*(?!0px\b|0\b)[^};]+/, 'a destination spacer must not have a nonzero height');
  assert.doesNotMatch(slice, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  assert.match(countryCss, /min-height:calc\(320px \* var\(--text-scale, 1\)\)/, 'phones keep the slice 4c floor');
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { return t.skip('playwright is not installed'); }
  let browser;
  try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); }
  catch { return t.skip('headless chromium is not installed'); }
  const unwrap = css => css.replace(/:global\(([^)]+)\)/g, '$1');
  const css = ['app/game-shell.css', 'app/concept-chrome.css', 'app/zoom-path.css', 'app/nation-cities.css'].map(file => read(file));
  const [shell, concept, zoom, cities] = await Promise.all(css);
  const zones = await read('app/world-zones.module.css');
  const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font-family:Inter,ui-sans-serif,system-ui,sans-serif}${shell}${concept}${zoom}${cities}${unwrap(countryCss)}${zones}`;
  const pins = [{ x: 50, y: 32, name: 'Forgehaven', status: 'Capital · Current · Home', capital: true }, { x: 26, y: 76, name: 'Tarrek Foundry', status: '' }, { x: 76, y: 76, name: 'Kolt Savanna', status: '' }];
  const pinHtml = pins.map(pin => `<button type="button" class="pin" style="left:clamp(calc(var(--pin-max) / 2), ${pin.x}%, calc(100% - var(--pin-max) / 2));top:clamp(var(--pin-edge, 0px), ${pin.y}%, calc(100% - var(--pin-edge, 0px)))">${pin.capital ? '<span class="capitalMarker"></span>' : ''}<span>${pin.name}</span><small>${pin.status}</small></button>`).join('');
  const pillHtml = `<div class="nation-cities-live"><div class="nation-cities-view"><canvas class="nation-cities-canvas"></canvas></div><div class="nation-cities-pills">${pins.map(pin => `<button type="button" class="nation-city-pill" style="left:${pin.x}%;top:${pin.y}%"><span>${pin.name}</span></button>`).join('')}</div></div>`;
  const destination = `<section class="destination" aria-label="Travel destination"><h3>Tarrek Foundry</h3><p>An industrial city of brick foundries near the eastern lava fields.</p><p>Travel confirmation: 0 cost · instant arrival · home city unchanged.</p><button type="button">Travel to Tarrek Foundry</button><button type="button">Cancel</button></section>`;
  const pageHtml = (scale, { place = true, zonesOn = true, pills = false, open = false } = {}) => `<!doctype html><html style="--text-scale:${scale}"><head><style>${style}</style></head><body><main class="harimu-game game-mode-city has-inspector game-rail-on game-zoom-on game-zoom-country game-concept-chrome${place ? ' game-place-nav' : ''}${pills ? ' game-nation-cities-3d' : ''}" style="--text-scale:${scale}"><div class="game-stage game-country-stage"><div class="game-country-header"><nav class="game-zoom-path" aria-label="Zoom path"><a href="?view=world">World</a><span class="game-zoom-path-sep">&gt;</span><span aria-current="page">Kindle Republic</span></nav></div><section class="country bleed nation-map-bleed"><h2>Nation map</h2><p>Sample visit · no citizen changes. Free, instant travel within this nation · home city unchanged.</p><p>Current city: <strong>Forgehaven</strong> · Home city: <strong>Forgehaven</strong></p><div class="map nation-cities-map">${pills ? pillHtml : ''}<svg viewBox="0 0 100 100"></svg>${pinHtml}</div><small class="presence">Presence shows in your own nation</small><small class="lore">Static lore and illustrative geography · jobs and markets are shared. Presence is opt-in (90-second expiry, refreshed every 15 seconds, may include you).</small>${open ? destination : ''}</section>${zonesOn ? '<section class="zones" aria-label="World map zones"><label class="toggle"><input type="checkbox" /> Zone overlay</label></section>' : ''}</div><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div></main></body></html>`;
  const measure = () => {
    const box = el => { const b = el.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right, h: b.height, w: b.width }; };
    const stage = document.querySelector('.game-country-stage'), map = document.querySelector('.map'), stageBox = box(stage), mapBox = box(map);
    const inside = (node, frame) => node.t >= frame.t - 1 && node.b <= frame.b + 1 && node.l >= frame.l - 1 && node.r <= frame.r + 1;
    const lore = box(document.querySelector('.lore')), clock = box(document.querySelector('.concept-clock-trigger'));
    const travel = document.querySelector('.destination button');
    const travelBox = travel ? box(travel) : null;
    const travelPoint = travelBox ? document.elementFromPoint((travelBox.l + travelBox.r) / 2, (travelBox.t + travelBox.b) / 2) : null;
    const onTravel = Boolean(travel && (travelPoint === travel || travel.contains(travelPoint)));
    const travelHit = !travel ? null : onTravel ? 'travel' : travelPoint?.closest('.concept-clock') ? 'badge' : 'other';
    const travelVisible = Boolean(travelBox && travelBox.b > stageBox.t + 1 && travelBox.t < stageBox.b - 1);
    const after = getComputedStyle(stage, '::after');
    const afterH = after.content === 'none' || after.content === 'normal' ? 0 : (parseFloat(after.height) || 0);
    return {
      stage: stageBox, map: { ...mapBox, minH: getComputedStyle(map).minHeight, edge: getComputedStyle(map).getPropertyValue('--pin-edge').trim() },
      scrollTop: stage.scrollTop, scrollH: stage.scrollHeight, clientH: stage.clientHeight,
      canvas: document.querySelector('canvas')?.getBoundingClientRect().height ?? 0,
      presence: box(document.querySelector('.presence')), lore, clock,
      gap: clock.t - lore.b,
      travelGap: travelBox ? clock.t - travelBox.b : null, travelHit, travelVisible, afterH,
      overlap: !(lore.r <= clock.l || clock.r <= lore.l || lore.b <= clock.t || clock.b <= lore.t),
      pins: [...document.querySelectorAll('.map > button.pin')].map(el => { const b = box(el); const mark = el.querySelector('.capitalMarker'); return { name: el.querySelector('span:not(.capitalMarker)').textContent, x: ((b.l + b.r) / 2 - mapBox.l) / mapBox.w, y: ((b.t + b.b) / 2 - mapBox.t) / mapBox.h, inStage: inside(b, stageBox), inMap: inside(b, mapBox), markerInMap: mark ? inside(box(mark), mapBox) : null }; }),
      pills: [...document.querySelectorAll('.nation-city-pill')].map(el => ({ name: el.textContent.trim(), inStage: inside(box(el), stageBox) })),
    };
  };
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const floorOf = scale => 120 * scale;
    const reachable = () => page.evaluate(() => [...document.querySelectorAll('.map > button.pin')].every(pin => {
      const stage = document.querySelector('.game-country-stage'), s0 = stage.getBoundingClientRect(), before = pin.getBoundingClientRect();
      stage.scrollTop += before.top - s0.top - 4;
      const s = stage.getBoundingClientRect(), p = pin.getBoundingClientRect();
      return p.height > 20 && p.top >= s.top - 1 && p.bottom <= s.bottom + 1;
    }));
    for (const scale of [1, 1.25, 1.5]) {
      for (const zonesOn of [true, false]) {
        await page.setContent(pageHtml(scale, { zonesOn }), { waitUntil: 'load' });
        const fit = await page.evaluate(measure);
        assert.equal(fit.scrollTop, 0, `${scale} zones ${zonesOn}`);
        assert.ok(fit.scrollH <= fit.clientH, JSON.stringify({ scale, zonesOn, scrollH: fit.scrollH, clientH: fit.clientH, map: fit.map.h, gap: fit.gap }));
        assert.equal(fit.overlap, false, JSON.stringify({ scale, zonesOn, gap: fit.gap }));
        assert.ok(fit.gap >= 8, JSON.stringify({ scale, zonesOn, gap: fit.gap, lore: fit.lore, clock: fit.clock }));
        for (const node of [fit.presence, fit.lore]) assert.ok(node.t >= fit.stage.t - 1 && node.b <= fit.stage.b + 1, JSON.stringify({ scale, zonesOn, node, stage: fit.stage }));
        assert.deepEqual(fit.pins.map(pin => pin.name), ['Forgehaven', 'Tarrek Foundry', 'Kolt Savanna']);
        const want = [[0.5, 0.32], [0.26, 0.76], [0.76, 0.76]];
        fit.pins.forEach((pin, index) => {
          assert.ok(Math.abs(pin.x - want[index][0]) < 0.04 && Math.abs(pin.y - want[index][1]) < 0.04, JSON.stringify({ scale, zonesOn, pin, want: want[index] }));
          assert.equal(pin.inStage, true, pin.name);
          assert.equal(pin.inMap, true, pin.name);
          if (pin.markerInMap !== null) assert.equal(pin.markerInMap, true, 'capital marker');
        });
      }
      await page.setContent(pageHtml(scale, { pills: true }), { waitUntil: 'load' });
      const pills = await page.evaluate(measure);
      assert.deepEqual(pills.pills.map(pill => [pill.name, pill.inStage]), [['Forgehaven', true], ['Tarrek Foundry', true], ['Kolt Savanna', true]], JSON.stringify({ scale, pills: pills.pills }));
      for (const node of [pills.presence, pills.lore]) assert.ok(node.b <= pills.stage.b + 1 && node.t >= pills.stage.t - 1, JSON.stringify({ scale, node, stage: pills.stage }));
    }
    for (const scale of [1, 1.5]) {
      await page.setContent(pageHtml(scale, { open: true }), { waitUntil: 'load' });
      const opened = await page.evaluate(measure);
      assert.ok(opened.afterH === 0, JSON.stringify({ scale, afterH: opened.afterH }));
      assert.ok(opened.map.h + 0.5 >= floorOf(scale), JSON.stringify({ scale, map: opened.map.h, floor: floorOf(scale) }));
      assert.ok(opened.pins.length === 3 && opened.pins.every(pin => pin.inMap && pin.name), JSON.stringify(opened.pins));
      if (scale === 1) assert.ok(opened.scrollH <= opened.clientH, JSON.stringify({ scrollH: opened.scrollH, clientH: opened.clientH, map: opened.map.h }));
      if (scale === 1.5) assert.ok(opened.scrollH > opened.clientH, JSON.stringify({ scrollH: opened.scrollH, clientH: opened.clientH }));
      await page.setContent(pageHtml(scale, { open: true, pills: true }), { waitUntil: 'load' });
      const canvas = await page.evaluate(measure);
      assert.ok(canvas.canvas > 0 && canvas.map.h + 0.5 >= floorOf(scale), JSON.stringify({ scale, canvas: canvas.canvas, map: canvas.map.h }));
    }
    for (const viewport of [{ width: 1366, height: 650 }, { width: 1024, height: 700 }]) {
      await page.setViewportSize(viewport);
      await page.setContent(pageHtml(1.5), { waitUntil: 'load' });
      const short = await page.evaluate(measure);
      assert.ok(short.map.h + 0.5 >= floorOf(1.5), JSON.stringify({ viewport, map: short.map.h }));
      assert.ok(short.scrollH > short.clientH, JSON.stringify({ viewport, scrollH: short.scrollH, clientH: short.clientH }));
      assert.ok(await reachable(), JSON.stringify({ viewport, pins: short.pins }));
    }
    const toBottom = async () => {
      await page.evaluate(() => { const stage = document.querySelector('.game-country-stage'); stage.scrollTop = stage.scrollHeight; });
      return page.evaluate(measure);
    };
    for (const viewport of [{ width: 1366, height: 768 }, { width: 1366, height: 650 }]) {
      await page.setViewportSize(viewport);
      await page.setContent(pageHtml(1.5), { waitUntil: 'load' });
      const bottom = await toBottom();
      assert.ok(bottom.gap >= 8, JSON.stringify({ viewport, loreGap: bottom.gap, overflow: bottom.scrollH - bottom.clientH }));
    }
    for (const viewport of [{ width: 1280, height: 800, scale: 1 }, { width: 1280, height: 800, scale: 1.5 }, { width: 1366, height: 768, scale: 1.5 }, { width: 1024, height: 700, scale: 1.5 }]) {
      await page.setViewportSize(viewport);
      await page.setContent(pageHtml(viewport.scale, { open: true }), { waitUntil: 'load' });
      const top = await page.evaluate(measure);
      const bottom = await toBottom();
      if (viewport.width === 1280) {
        assert.ok(top.gap >= 8 && bottom.gap >= 8, JSON.stringify({ viewport, top: top.gap, bottom: bottom.gap }));
      }
      for (const [place, edge] of [['top', top], ['bottom', bottom]]) {
        if (place === 'top' && !edge.travelVisible) continue;
        assert.ok(edge.travelGap >= 8, JSON.stringify({ viewport, place, travelGap: edge.travelGap, loreGap: edge.gap }));
        assert.ok(edge.travelHit === 'travel', JSON.stringify({ viewport, place, travelHit: edge.travelHit }));
      }
    }
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.setContent(pageHtml(1.5), { waitUntil: 'load' });
    const midClosed = await toBottom();
    assert.ok(midClosed.gap >= 8, JSON.stringify({ loreGap: midClosed.gap, overflow: midClosed.scrollH - midClosed.clientH }));
    await page.setContent(pageHtml(1.5, { open: true }), { waitUntil: 'load' });
    const midOpen = await toBottom();
    assert.ok(midOpen.gap >= 8 && midOpen.travelHit === 'travel', JSON.stringify({ loreGap: midOpen.gap, travelGap: midOpen.travelGap, travelHit: midOpen.travelHit }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(pageHtml(1.5, { place: false, zonesOn: false }), { waitUntil: 'load' });
    const off = await page.evaluate(measure);
    assert.equal(off.map.minH, '240px', 'place nav off keeps the bleed map floor');
    assert.equal(off.map.edge, '', 'place nav off leaves --pin-edge unset');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.setContent(pageHtml(1.5), { waitUntil: 'load' });
    const phone = await page.evaluate(measure);
    assert.equal(phone.map.minH, '480px', 'the phone keeps the slice 4c floor at 150% text');
    assert.match(phone.map.edge, /^calc\(56px \* 1\.5\)$/);
    await page.close();
  } finally { await browser.close(); }
});
