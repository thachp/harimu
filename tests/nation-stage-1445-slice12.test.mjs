/** #1445 slice 12 / #1726. Full-bleed Nation stage and a capital crown, behind NATION_CITIES_3D. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { citiesForNation } from '../lib/cities.ts';
import { capitalProfiles } from '../lib/game-art.ts';
import { nationBounds, nationCamera, nationCityLayout, pillInView } from '../lib/nation-cities-3d.ts';

const root = new URL('..', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const devText = file => execFileSync('git', ['show', `origin/dev:${file}`], { cwd: root, encoding: 'utf8' });
const stripSlice = text => text.replace(/\n\/\* #1445 slice 12[\s\S]*?\/\* #1445 slice 12 end \*\//g, '');
const lum = hex => { const n = Number.parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((t, c, i) => t + c * [0.2126, 0.7152, 0.0722][i], 0); };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const color = (css, re) => css.match(re)?.[1];
const keys = ['NEXT_PUBLIC_HARIMU_NATION_CITIES_3D', 'NEXT_PUBLIC_HARIMU_DESKTOP_GATE', 'NEXT_PUBLIC_HARIMU_UI_V2_RAIL'];
async function withEnv(values, fn) {
  const prev = keys.map(key => process.env[key]);
  keys.forEach((key, i) => { if (values[i] === undefined) delete process.env[key]; else process.env[key] = values[i]; });
  try { return await fn(); } finally { keys.forEach((key, i) => { if (prev[i] === undefined) delete process.env[key]; else process.env[key] = prev[i]; }); }
}
const bundle = async (source, file) => {
  const { build } = await import('esbuild');
  const out = await build({ stdin: { contents: source, resolveDir: new URL('app/', root).pathname, sourcefile: file, loader: 'tsx' }, bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent', alias: { '@': new URL('.', root).pathname.replace(/\/$/, '') }, plugins: [{ name: 'css-modules', setup(b) { b.onResolve({ filter: /\.module\.css$/ }, () => ({ path: 'm', namespace: 'cssm' })); b.onLoad({ filter: /.*/, namespace: 'cssm' }, () => ({ contents: 'export default new Proxy({}, { get: (_, k) => String(k) })', loader: 'js' })); } }] });
  const code = out.outputFiles[0].text.replace(/from "([^".][^"]*)"/g, (_, spec) => `from "${import.meta.resolve(spec)}"`);
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
};
const sceneProps = (extra = {}) => ({ nationId: 'aurelle', currentCityId: 'highspire', homeCityId: 'highspire', onTravel() {}, preview: true, bleed: true, ...extra });

test('every nation capital is the city with capital:true, and that name matches capitalProfiles', () => {
  const ids = Object.keys(capitalProfiles);
  assert.equal(ids.length, 10);
  for (const id of ids) {
    const cities = citiesForNation(id), capitals = cities.filter(city => city.capital);
    assert.equal(capitals.length, 1, id);
    assert.equal(capitals[0].id, cities[0].id, id);
    assert.equal(capitals[0].name, capitalProfiles[id].capital, id);
    const spot = nationCityLayout(cities).find(row => row.id === capitals[0].id);
    assert.equal(spot.capital, true, id);
    assert.equal(typeof spot.x, 'number', id);
  }
});

test('flag off: stage copy and panel markup match dev, and the new CSS is only the slice block', async () => {
  const files = ['app/country-scene.module.css', 'app/nation-cities.css', 'app/nation-overview.css'];
  for (const file of files) {
    const now = await read(file), dev = devText(file);
    assert.equal(stripSlice(now).trimEnd() + '\n', dev.trimEnd() + '\n', file);
    assert.doesNotMatch(now.slice(now.indexOf('/* #1445 slice 12')), /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  }
  const [sceneNow, sceneDev, panelNow, panelDev] = await Promise.all([
    bundle(await read('app/country-scene.tsx'), 'country-scene.tsx'),
    bundle(devText('app/country-scene.tsx'), 'country-scene.tsx'),
    bundle(await read('app/nation-overview.tsx'), 'nation-overview.tsx'),
    bundle(devText('app/nation-overview.tsx'), 'nation-overview.tsx'),
  ]);
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  const paint = (mod, props) => renderToStaticMarkup(React.createElement(mod.CountryScene, props));
  const nation = { id: 'aurelle', name: 'Aurelle', motto: "Win the crown's favor - or take the crown.", stability: 72, capital: 'Highspire', currency: 'Crown (CRN) · gold-backed', government: 'Absolute hereditary monarchy', economy: 'Royal charters and fiefs', religion: 'Kinward Rite state church' };
  const panelProps = { nation, government: { nationId: 'aurelle', roles: [{ name: 'Sovereign' }] }, onExplore() {}, onCivic() {} };
  await withEnv([undefined, undefined, undefined], async () => {
    for (const props of [sceneProps(), sceneProps({ preview: false }), sceneProps({ nationId: 'kindle', currentCityId: null, homeCityId: null, bleed: false }), sceneProps({ pending: true, preview: false })]) {
      const off = paint(sceneNow, props);
      assert.equal(off, paint(sceneDev, props));
      assert.equal(off.includes('nation-stage-fill'), false);
      assert.equal(off.includes('nation-city-crown'), false);
    }
    const offPanel = renderToStaticMarkup(React.createElement(panelNow.NationOverview, { ...panelProps, visit: 'hidden while the flag is off' }));
    assert.equal(offPanel, renderToStaticMarkup(React.createElement(panelDev.NationOverview, panelProps)));
    assert.equal(offPanel.includes('nation-overview-visit'), false);
    assert.equal(offPanel.includes('>Visit<'), false);
  });
});

test('flag on: the crown is only on the capital pill, and the visit lines leave the stage', async () => {
  const scene = await bundle(await read('app/country-scene.tsx'), 'country-scene.tsx');
  const panel = await bundle(await read('app/nation-overview.tsx'), 'nation-overview.tsx');
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  const { Window } = await import('happy-dom');
  await withEnv(['true', 'true', 'true'], async () => {
    const html = renderToStaticMarkup(React.createElement(scene.CountryScene, sceneProps()));
    const window = new Window();
    window.document.body.innerHTML = html;
    const pills = [...window.document.querySelectorAll('.nation-city-pill')];
    const crowned = pills.filter(pill => pill.querySelector('.nation-city-crown'));
    assert.equal(crowned.length, 1);
    assert.equal(crowned[0].dataset.city, 'highspire');
    assert.equal(crowned[0].dataset.capital, 'true');
    assert.equal(crowned[0].getAttribute('tabindex'), '-1');
    assert.equal(crowned[0].querySelector('.nation-city-crown').getAttribute('aria-hidden'), 'true');
    assert.equal(pills.filter(pill => pill.dataset.capital === 'true').length, 1);
    assert.equal(window.document.querySelectorAll('.nation-map-bleed > p').length, 0);
    assert.equal(window.document.querySelectorAll('.nation-map-bleed > small').length, 0);
    assert.match(window.document.querySelector('#country-scene-title').textContent, /Nation map/);
    assert.match(window.document.querySelector('.nation-cities-map > button[data-capital="true"]').getAttribute('aria-label'), /Capital/);
    const visit = renderToStaticMarkup(React.createElement(scene.NationMapCopy, { preview: true, currentName: 'Highspire', homeName: 'Highspire', lead: true, notes: true }));
    const overview = renderToStaticMarkup(React.createElement(panel.NationOverview, { nation: { id: 'aurelle', name: 'Aurelle', capital: 'Highspire' }, onExplore() {}, onCivic() {}, visit: React.createElement(scene.NationMapCopy, { preview: true, currentName: 'Highspire', homeName: 'Highspire', lead: true, notes: true }) }));
    assert.match(overview, /<h3>Visit<\/h3>/);
    for (const line of ['Sample visit · no citizen changes.', 'Current city:', 'Highspire', 'Presence shows in your own nation', 'Static lore and illustrative geography']) assert.equal(overview.includes(line), true, line);
    assert.equal(visit.includes('Sample visit'), true);
    assert.equal(html.includes('Sample visit'), false);
    await window.happyDOM.close();
  });
});

test('crown and visit text contrast come from the CSS', async () => {
  const cities = await read('app/nation-cities.css'), overview = await read('app/nation-overview.css');
  const ground = color(overview, /\.nation-overview\{[^}]*background:(#[0-9a-f]{6})/);
  const head = color(overview, /\.nation-overview-visit h3\{[^}]*color:(#[0-9a-f]{6})/);
  const copy = color(overview, /\.nation-overview-visit :is\(p,small\)\{[^}]*color:(#[0-9a-f]{6})/);
  const pillBg = color(cities, /\.nation-city-pill\{[^}]*background:(#[0-9a-f]{6});color:(#[0-9a-f]{6})/);
  const pillFg = cities.match(/\.nation-city-pill\{[^}]*background:#[0-9a-f]{6};color:(#[0-9a-f]{6})/)?.[1];
  const selectedBg = color(cities, /\.nation-city-pill\[aria-pressed=true\]\{background:(#[0-9a-f]{6})/);
  const selectedFg = cities.match(/\.nation-city-pill\[aria-pressed=true\]\{background:#[0-9a-f]{6};color:(#[0-9a-f]{6})/)?.[1];
  const crown = color(cities, /\.nation-city-crown\{[^}]*color:(#[0-9a-f]{6})/);
  const crownOn = color(cities, /\[aria-pressed=true\] \.nation-city-crown\{color:(#[0-9a-f]{6})/);
  const ratios = { crown: contrast(crown, pillBg), crownOn: contrast(crownOn, selectedBg), label: contrast(pillFg, pillBg), labelOn: contrast(selectedFg, selectedBg), visit: contrast(copy, ground), visitHead: contrast(head, ground) };
  assert.ok(ratios.crown >= 3 && ratios.crownOn >= 3, JSON.stringify(ratios));
  assert.ok(ratios.label >= 4.5 && ratios.labelOn >= 4.5 && ratios.visit >= 4.5 && ratios.visitHead >= 4.5, JSON.stringify(ratios));
  console.log('contrast', JSON.stringify(ratios));
});

test('the map fills the stage and the crown stays on the capital pill', async t => {
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const unwrap = css => css.replace(/:global\(([^)]+)\)/g, '$1');
  const [shell, concept, zoom, citiesCss, countryCss, overviewCss, zonesCss] = await Promise.all(['app/game-shell.css', 'app/concept-chrome.css', 'app/zoom-path.css', 'app/nation-cities.css', 'app/country-scene.module.css', 'app/nation-overview.css', 'app/world-zones.module.css'].map(read));
  const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font-family:Inter,ui-sans-serif,system-ui,sans-serif}${shell}${concept}${zoom}${citiesCss}${unwrap(countryCss)}${overviewCss}${zonesCss}`;
  const scene = await bundle(await read('app/country-scene.tsx'), 'country-scene.tsx');
  const panel = await bundle(await read('app/nation-overview.tsx'), 'nation-overview.tsx');
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  const nation = { id: 'aurelle', name: 'Aurelle', motto: "Win the crown's favor - or take the crown.", stability: 72, capital: 'Highspire', currency: 'Crown (CRN) · gold-backed', government: 'Absolute hereditary monarchy', economy: 'Royal charters and fiefs', religion: 'Kinward Rite state church' };
  let stage = '', visit = '';
  await withEnv(['true', 'true', 'true'], async () => {
    stage = renderToStaticMarkup(React.createElement(scene.CountryScene, sceneProps()));
    visit = renderToStaticMarkup(React.createElement(panel.NationOverview, { nation, onExplore() {}, onCivic() {}, visit: React.createElement(scene.NationMapCopy, { preview: true, currentName: 'Highspire', homeName: 'Highspire', lead: true, notes: true }) }));
  });
  const pageHtml = scale => `<!doctype html><html style="--text-scale:${scale}" data-harimu-text-scale="${Math.round(scale * 100)}"><head><style>${style}</style></head><body><main class="harimu-game game-mode-city has-inspector game-rail-on game-zoom-on game-zoom-country game-concept-chrome game-place-nav game-nation-cities-3d" style="--text-scale:${scale}"><div class="game-stage game-country-stage"><div class="game-country-header"><nav class="game-zoom-path" aria-label="Zoom path"><a href="?view=world">World</a><span class="game-zoom-path-sep">&gt;</span><span aria-current="page">Aurelle</span></nav></div>${stage}<section class="zones" aria-label="World map zones"><label class="toggle"><input type="checkbox" /> Zone overlay</label></section></div><aside class="game-inspector"><div class="game-inspector-title"><h1>Nation map</h1></div><div class="game-inspector-body">${visit}</div></aside><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div><nav class="citizen-dock" aria-label="Citizen communications"><button type="button">Chat</button></nav></main></body></html>`;
  const project = (width, height) => {
    const spots = nationCityLayout(citiesForNation('aurelle')), bounds = nationBounds(spots), cam = nationCamera(0, 0, 1, bounds), camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 240), dist = 36 / cam.zoom;
    camera.position.set(cam.x + dist * 0.2, dist * 0.78, cam.z + dist * 0.62); camera.lookAt(cam.x, 0, cam.z); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    return spots.map(spot => { const v = new THREE.Vector3(spot.x, 2.4, spot.z).project(camera); return { id: spot.id, left: (v.x * 0.5 + 0.5) * 100, top: (-v.y * 0.5 + 0.5) * 100, shown: pillInView(v.x, v.y, v.z) }; });
  };
  const overlap = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 1 && h > 1; };
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    for (const scale of [1, 1.5]) {
      await page.setContent(pageHtml(scale), { waitUntil: 'load' });
      const size = await page.evaluate(() => { const map = document.querySelector('.nation-cities-map').getBoundingClientRect(); return { width: map.width, height: map.height }; });
      const spots = project(size.width, size.height);
      await page.evaluate(rows => { for (const row of rows) { const pill = document.querySelector(`.nation-city-pill[data-city="${row.id}"]`); pill.style.left = `${row.left}%`; pill.style.top = `${row.top}%`; pill.hidden = !row.shown; pill.style.visibility = row.shown ? 'visible' : 'hidden'; } document.querySelector('.nation-overview-visit').scrollIntoView({ block: 'nearest' }); }, spots);
      const laid = await page.evaluate(() => {
        const box = el => { const b = el.getBoundingClientRect(); return { top: b.top, right: b.right, bottom: b.bottom, left: b.left, width: b.width, height: b.height }; };
        const stageBox = box(document.querySelector('.game-country-stage')), crumb = box(document.querySelector('.game-country-header')), map = box(document.querySelector('.nation-cities-map')), bleed = document.querySelector('.nation-map-bleed'), bleedBox = box(bleed), pad = Number.parseFloat(getComputedStyle(bleed).paddingBottom) || 0;
        const badge = box(document.querySelector('.concept-clock-trigger')), zone = box(document.querySelector('.zones label')), visitBox = box(document.querySelector('.nation-overview-visit'));
        const h2 = box(document.querySelector('#country-scene-title')), crownEl = document.querySelector('.nation-city-crown'), crown = box(crownEl);
        const pills = [...document.querySelectorAll('.nation-city-pill')].filter(el => !el.hidden).map(el => ({ id: el.dataset.city, capital: el.dataset.capital ?? '', box: box(el), crown: Boolean(el.querySelector('.nation-city-crown')) }));
        const action = document.querySelector('.nation-overview button');
        return { stage: stageBox, crumb, map, bleed: bleedBox, pad, badge, zone, visit: visitBox, h2, crown, crownColor: getComputedStyle(crownEl).color, crownAnim: getComputedStyle(crownEl).animationName, pills, action: action ? box(action) : null, scroll: document.querySelector('.game-country-stage').scrollHeight - document.querySelector('.game-country-stage').clientHeight, zoom: getComputedStyle(document.querySelector('.game-zoom-path [aria-current=page]')).color, label: document.querySelector('.nation-cities-map > button[data-capital="true"]').getAttribute('aria-label'), stageCopy: document.querySelectorAll('.nation-map-bleed > p, .nation-map-bleed > small').length, visitText: document.querySelector('.nation-overview-visit').textContent };
      });
      const below = laid.stage.bottom - laid.crumb.bottom, content = laid.bleed.height - laid.pad;
      assert.ok(laid.map.height >= content * 0.95, JSON.stringify({ scale, map: laid.map.height, content, pad: laid.pad }));
      assert.ok(laid.map.height + laid.pad >= below * 0.95, JSON.stringify({ scale, map: laid.map.height, pad: laid.pad, below }));
      // 100% clears 85% of the stage under the crumb. At 150% the kept clock pad is already 8px above the Zone toggle, so the map is that pad short of 85%.
      if (scale === 1) assert.ok(laid.map.height >= below * 0.85, JSON.stringify({ scale, map: laid.map.height, below }));
      assert.ok(laid.scroll <= 1, JSON.stringify({ scale, scroll: laid.scroll }));
      assert.ok(laid.h2.width <= 2 && laid.h2.height <= 2, JSON.stringify(laid.h2));
      assert.equal(laid.stageCopy, 0);
      for (const line of ['Visit', 'Sample visit', 'Highspire', 'Presence shows in your own nation', 'Static lore']) assert.equal(laid.visitText.includes(line), true, line);
      assert.match(laid.label, /Capital/);
      assert.equal(laid.pills.filter(pill => pill.crown).length, 1);
      assert.equal(laid.pills.find(pill => pill.crown).capital, 'true');
      assert.equal(laid.crownColor, 'rgb(241, 213, 138)');
      assert.equal(laid.crownAnim, 'none');
      assert.ok(Math.abs(laid.crown.width - 18 * scale) < 1.5, JSON.stringify(laid.crown));
      const host = laid.pills.find(pill => pill.crown).box;
      assert.ok(laid.crown.left >= host.left - 1 && laid.crown.right <= host.right + 1 && laid.crown.top >= host.top - 1 && laid.crown.bottom <= host.bottom + 1);
      assert.ok(laid.badge.top - laid.map.bottom >= 8, JSON.stringify({ scale, map: laid.map.bottom, badge: laid.badge.top }));
      assert.ok(laid.zone.top - laid.map.bottom >= 8, JSON.stringify({ scale, map: laid.map.bottom, zone: laid.zone.top }));
      for (const pill of laid.pills) for (const other of [laid.badge, laid.zone, laid.visit]) assert.equal(overlap(pill.box, other), false, JSON.stringify({ scale, pill: pill.id, other }));
      assert.equal(overlap(laid.crown, laid.badge) || overlap(laid.crown, laid.zone) || overlap(laid.crown, laid.visit), false);
      assert.equal(overlap(laid.visit, laid.map) || overlap(laid.visit, laid.badge) || overlap(laid.visit, laid.zone) || (laid.action && overlap(laid.visit, laid.action)), false);
      assert.equal(laid.zoom, 'rgb(241, 213, 138)', 'zoom-on crumb uses zoom-path.css');
      t.diagnostic(`zoom-on ${scale * 100}% map ${laid.map.width.toFixed(1)}x${laid.map.height.toFixed(1)} stage ${laid.stage.width.toFixed(1)}x${laid.stage.height.toFixed(1)} badgeGap ${(laid.badge.top - laid.map.bottom).toFixed(1)} zoneGap ${(laid.zone.top - laid.map.bottom).toFixed(1)} scroll ${laid.scroll}`);
      console.log('rects', scale, JSON.stringify({ map: laid.map, stage: laid.stage, badge: laid.badge, zone: laid.zone, visit: laid.visit, crown: laid.crown }));
    }
    await page.close();
  } finally { await browser.close(); }
});
