/** #1714. In-scene resident tags, and the #1711 nits. Refs #1714. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises'; import { fileURLToPath } from 'node:url'; import { build } from 'esbuild'; import * as THREE from 'three';
import { capitalProfiles } from '../lib/game-art.ts';
import { notableProfiles } from '../lib/notable-profiles.ts';
import { additionalNotableProfiles } from '../lib/notable-roster.ts';
import { landmarkBlock, landmarkPieces, poleBlock } from '../lib/place-kits.ts';
import { nearestResident, residentCard, residentSpots, stepWalk, walkHint, walkTagHidden, walkTagPositions, walkTagText, walkTagY, walkTalkPrompt } from '../lib/neighborhood-walk.ts';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), root = fileURLToPath(new URL('..', import.meta.url));
const mara = notableProfiles.kindle, aelis = additionalNotableProfiles.aurelle[0], corwen = additionalNotableProfiles.aurelle[1];
const person = (profile, kind, you) => ({ key: `${kind}:${profile.id}`, name: profile.name, nationId: 'kindle', kind, status: kind === 'ai' ? 'working' : 'idle', you });
const you = person(aelis, 'human', true), citizen = person(corwen, 'human', false), ai = person(mara, 'ai', false), residents = [you, citizen, ai];
const lum = chans => { const lin = chans.map(c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const hex = color => { const n = Number.parseInt(color.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const screen = (camera, spot, width, height) => {
  const view = new THREE.PerspectiveCamera(camera.fov, width / Math.max(height, 1), 0.1, 80);
  view.position.set(camera.x, camera.y, camera.z); view.lookAt(camera.lx, camera.ly, camera.lz); view.updateProjectionMatrix(); view.updateMatrixWorld();
  const v = new THREE.Vector3(spot.x, walkTagY, spot.z).project(view);
  return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height, inFrame: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
};
const bundle = walk => build({ stdin: { resolveDir: root, loader: 'tsx', contents: `import { createRoot } from 'react-dom/client'; import { NeighborhoodWalk } from './app/neighborhood-walk.tsx'; globalThis.__mount = props => { const el = document.getElementById('root'); (globalThis.__root ??= createRoot(el)).render(<NeighborhoodWalk {...props} />); };` }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', target: 'es2022', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK': walk, 'process.env.NEXT_PUBLIC_HARIMU_DESKTOP_GATE': '"true"' }, banner: { js: 'var process = globalThis.process || { env: {} };' }, alias: { '@': root.replace(/\/$/, '') }, loader: { '.css': 'empty' } });
test('walkTagPositions hides a spot behind the camera or off the layer, and positions one in front', () => {
  const width = 800, height = 600, y = walkTagY, camera = { x: 0, y, z: 5, lx: 0, ly: y, lz: 0, fov: 55 };
  const behind = [{ x: 0, z: 6 }], off = [{ x: 30, z: 0 }], on = [{ x: 0.4, z: 1 }];
  const hiddenBehind = walkTagPositions(camera, behind, behind, { width, height })[0], hiddenOff = walkTagPositions(camera, off, off, { width, height })[0], shown = walkTagPositions(camera, on, on, { width, height })[0];
  const back = screen(camera, behind[0], width, height), side = screen(camera, off[0], width, height), front = screen(camera, on[0], width, height);
  assert.equal(hiddenBehind.show, false); assert.equal(back.inFrame, true);
  assert.equal(hiddenOff.show, false); assert.equal(side.inFrame, false);
  assert.equal(shown.show, true); assert.ok(Math.abs(shown.x - front.x) < 0.05 && Math.abs(shown.y - front.y) < 0.05, `${shown.x} ${front.x}`);
  const spawn = { x: 0, y: 3.2, z: -8, lx: 0, ly: 1.2, lz: -2, fov: 55 }, spots = residentSpots(3), placed = walkTagPositions(spawn, spots, spots, { width: 818, height: 588 });
  placed.forEach((at, i) => { const want = screen(spawn, spots[i], 818, 588); assert.equal(at.show, want.inFrame); assert.ok(Math.abs(at.x - want.x) < 0.05 && Math.abs(at.y - want.y) < 0.05); });
});
test('tag text is the real name, the residentCard kind, and (you) on the viewer', () => {
  assert.equal(residentCard(ai).kind, 'AI citizen'); assert.equal(residentCard(citizen).kind, 'Citizen'); assert.equal(residentCard(you).you, true);
  assert.equal(walkTagText(ai), `${ai.name} · AI citizen`); assert.equal(walkTagText(citizen), `${citizen.name} · Citizen`); assert.equal(walkTagText(you), `${you.name} (you) · Citizen`);
  assert.equal(walkTagText(ai), `${residentCard(ai).name} · ${residentCard(ai).kind}`); assert.equal(walkTagText(you), `${residentCard(you).name} (you) · ${residentCard(you).kind}`);
});
test('citizen spawn skips the viewer, so the nearest check no longer names them', () => {
  const spots = residentSpots(3);
  assert.ok(Math.hypot(spots[0].x, spots[0].z + 2) <= 1.7); assert.equal(nearestResident(0, -2, spots), 0); assert.equal(nearestResident(0, -2, spots, undefined, 0), -1);
  assert.equal(walkTalkPrompt(nearestResident(0, -2, spots, undefined, 0), residents), walkHint);
});
test('stepWalk with no blockers matches [], and the source default stays empty', async () => {
  assert.match(await read('lib/neighborhood-walk.ts'), /blockers: readonly \{ x: number; z: number; reach: number \}\[\] = \[\]/);
  const houses = [{ x: 8, z: 0 }, { x: -6, z: 4 }]; let plain = { x: 0, z: -2 }, seen = { x: 0, z: -2 };
  for (let i = 0; i < 24; i++) { const yaw = i * 0.4, forward = i % 3 === 0 ? -1 : 1, strafe = i % 4 === 0 ? 1 : 0; plain = stepWalk(plain.x, plain.z, yaw, forward, strafe, houses); seen = stepWalk(seen.x, seen.z, yaw, forward, strafe, houses, 1.35, []); assert.deepEqual(plain, seen); }
});
test('nearestResident keeps range 1.7, at the boundary and just past it, and the walk calls use that default', async () => {
  assert.match(await read('lib/neighborhood-walk.ts'), /spots: readonly Spot\[\], range = 1\.7, skip = -1/);
  assert.equal(nearestResident(0, 0, [{ x: 1.7, z: 0 }]), 0); assert.equal(nearestResident(0, 0, [{ x: 1.7 + 1e-4, z: 0 }]), -1);
  const calls = [...(await read('app/neighborhood-walk.tsx')).matchAll(/nearestResident\(([^)]*)\)/g)].map(hit => hit[1]);
  assert.deepEqual(calls, ['pose.x, pose.z, spots, undefined, self', 'pose.x, pose.z, spots, undefined, self']);
});
test('the hint keeps both max-widths, and the tag backing is the hint pair', async t => {
  const css = await read('app/neighborhood-walk.css');
  assert.match(css, /\.neighborhood-walk-hint\{[^}]*max-width:calc\(100% - var\(--sidebar-width\) - 480px\)/);
  assert.match(css, /\.game-neighborhood-walk\.game-rail-on \.neighborhood-walk-hint\{[^}]*max-width:calc\(100% - var\(--sidebar-width\) - var\(--rail-width\) - 480px\)/);
  assert.doesNotMatch(css, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  const rule = css.match(/\.neighborhood-walk-tag\{[^}]+\}/)[0], ink = rule.match(/color:(#[0-9a-fA-F]{6})/)[1], plate = rule.match(/background:(#[0-9a-fA-F]{6})/)[1];
  assert.equal(ink.toLowerCase(), '#f6ead3'); assert.equal(plate.toLowerCase(), '#0b1c24');
  const contrast = ratio(hex(ink), hex(plate)); assert.ok(contrast >= 4.5, String(contrast)); t.diagnostic(`pill contrast ${ink} on ${plate} = ${contrast.toFixed(2)}`);
  assert.match(rule, /max-width:calc\(240px \* var\(--text-scale, 1\)\)/); assert.match(rule, /overflow-wrap:normal/); assert.match(rule, /word-break:normal/);
});
test('low graphics keeps the pole and every landmark part, the TSX passes kits.landmark, stone stays under trim, and the banner is kits.banner', async () => {
  const scene = await read('app/neighborhood-walk.tsx'), kits = await read('lib/place-kits.ts');
  assert.ok(scene.includes('scene.add(pole); if (!low) { const cloth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.46, 0.3, 0.05)), clothMat); cloth.position.set(1.18, 1.48, 0); scene.add(cloth); } for (const part of landmarkPieces(kits.landmark, profile.palette))'));
  assert.ok(scene.includes('new THREE.MeshStandardMaterial({ color: kits.banner })'));
  assert.ok(scene.includes('new THREE.Mesh(keep(new THREE.BoxGeometry(0.07, 1.7, 0.07)), clothMat)'));
  assert.ok(scene.includes('new THREE.Mesh(keep(new THREE.BoxGeometry(0.46, 0.3, 0.05)), clothMat)'));
  assert.equal((scene.match(/slice\(0, 15\)/g) ?? []).length, 2); assert.match(scene, /node\.style\.transform = `translate/); assert.match(scene, /aria-hidden="true"/); assert.doesNotMatch(scene, /setPlaced|setTags/);
  const fn = kits.slice(kits.indexOf('export function landmarkPieces'), kits.indexOf('return parts;') + 'return parts;'.length); assert.doesNotMatch(fn, /\blow\b/);
  const palette = capitalProfiles.kindle.palette;
  for (const kind of ['fountain', 'spire', 'forum', 'beacon']) {
    const parts = landmarkPieces(kind, palette), top = Math.max(...parts.map(part => part.y));
    assert.ok(parts.filter(part => part.y !== top).every(part => part.color === palette.stone), kind);
    assert.ok(parts.filter(part => part.y === top).every(part => part.color === palette.trim), kind);
  }
});
test('walking into the pole from the side records the z drift and stays outside both blockers', t => {
  const blockers = [landmarkBlock, poleBlock], outside = (pose, block) => Math.hypot(pose.x - block.x, pose.z - block.z) >= block.reach - 1e-9;
  const start = { x: poleBlock.x + 1.05, z: 0.05 }, yaw = Math.atan2(poleBlock.x - start.x, poleBlock.z - start.z); let pose = { ...start };
  for (let i = 0; i < 24; i++) { pose = stepWalk(pose.x, pose.z, yaw, 1, 0, [], 1.35, blockers); for (const block of blockers) assert.ok(outside(pose, block), `${i} ${pose.x},${pose.z}`); }
  const drift = pose.z - start.z; t.diagnostic(`pole side z drift ${drift.toFixed(4)} final ${pose.x.toFixed(4)},${pose.z.toFixed(4)}`);
  assert.ok(Math.abs(Math.hypot(pose.x - poleBlock.x, pose.z - poleBlock.z) - poleBlock.reach) < 1e-6); assert.ok(drift !== 0 && Math.abs(drift) < 0.05, String(drift));
});
test('walkTagHidden hides only the farther pill of an overlapping pair', () => {
  const at = (depth, show = true) => ({ x: 0, y: 0, show, depth });
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  const placed = [at(5), at(9), at(7), at(3, false)];
  const rects = [rect(0, 0, 100, 20), rect(50, 0, 150, 20), rect(300, 0, 400, 20), rect(0, 0, 100, 20)];
  assert.deepEqual([...walkTagHidden(placed, rects)], [1]);
  assert.deepEqual([...walkTagHidden([at(9), at(5)], [rect(0, 0, 100, 20), rect(90, 10, 200, 30)])], [0]);
  assert.deepEqual([...walkTagHidden([at(5), at(9)], [rect(0, 0, 100, 20), rect(100, 0, 200, 20)])], []);
});
const [onBuilt, offBuilt] = await Promise.all([bundle('"true"'), bundle('"false"')]);
test('tags and the hint stay clear of the World preview and the card, and flag off renders nothing', async t => {
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const [css, concept] = await Promise.all(['app/neighborhood-walk.css', 'app/concept-chrome.css'].map(read));
  const props = { nationId: 'kindle', cityName: 'Forgehaven', slots: 8, search: '?view=neighborhood&district=6' };
  const shell = `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{height:100%;margin:0}${css}${concept}</style></head><body><main class="harimu-game game-concept-chrome game-neighborhood-walk game-rail-on" style="position:relative;height:100%;--text-scale:1;--context-height:calc(148px * var(--text-scale));--sidebar-width:30%;--rail-width:calc(78px * var(--text-scale))"><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div><aside class="game-inspector" style="position:absolute;z-index:4;top:var(--hud-height);right:0;bottom:0;width:var(--sidebar-width);overflow:auto"><div id="root"></div></aside></main></body></html>`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(shell, { waitUntil: 'load' }); await page.addScriptTag({ content: onBuilt.outputFiles[0].text });
    await page.evaluate(next => window.__mount({ ...next, onCity() {} }), { ...props, residents });
    await page.waitForSelector('canvas.neighborhood-walk-canvas');
    await page.waitForFunction(() => [...document.querySelectorAll('.neighborhood-walk-tag')].some(node => getComputedStyle(node).visibility === 'visible'));
    assert.equal(await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent), walkHint);
    assert.equal(await page.locator('canvas.neighborhood-walk-canvas').getAttribute('aria-label'), 'Residential 2, Forgehaven');
    assert.equal(await page.locator('.neighborhood-walk-tags').getAttribute('aria-hidden'), 'true');
    assert.deepEqual(await page.locator('.neighborhood-walk-tag').evaluateAll(nodes => nodes.map(node => node.textContent)), residents.map(walkTagText));
    await page.locator('canvas.neighborhood-walk-canvas').focus(); await page.keyboard.press('KeyE');
    assert.equal(await page.locator('.neighborhood-walk-card').count(), 0);
    assert.equal(await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent), walkHint);
    await page.locator('button', { hasText: ai.name }).click(); await page.waitForSelector('.neighborhood-walk-card');
    const colors = await page.locator('.neighborhood-walk-tag').first().evaluate(node => { const style = getComputedStyle(node); return { color: style.color, background: style.backgroundColor }; });
    const channels = text => [...text.matchAll(/\d+/g)].slice(0, 3).map(hit => Number(hit[0]));
    const applied = ratio(channels(colors.color), channels(colors.background));
    assert.ok(applied >= 4.5, `${colors.color} on ${colors.background} = ${applied}`); t.diagnostic(`applied pill contrast ${applied.toFixed(2)} ${colors.color} on ${colors.background}`);
    const measure = () => {
      const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const meets = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      const hint = box(document.querySelector('.neighborhood-walk-hint')), world = box(document.querySelector('.concept-clock-trigger')), card = box(document.querySelector('.neighborhood-walk-card'));
      const tags = [...document.querySelectorAll('.neighborhood-walk-tag')].filter(node => getComputedStyle(node).visibility !== 'hidden').map(node => ({ text: node.textContent, ...box(node), fit: node.scrollWidth <= node.clientWidth + 1, overflow: getComputedStyle(node).overflowWrap, wordBreak: getComputedStyle(node).wordBreak }));
      const hit = other => tags.some(tag => meets(tag, other));
      let eachOther = false; for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (meets(tags[i], tags[j])) eachOther = true;
      return { hint, world, card, tags, hintWorld: meets(hint, world), hintCard: meets(hint, card), tagsWorld: hit(world), tagsCard: hit(card), tagsHint: hit(hint), eachOther };
    };
    for (const scale of [1, 1.5]) {
      await page.evaluate(value => document.querySelector('main').style.setProperty('--text-scale', String(value)), scale);
      await page.evaluate(() => new Promise(resolve => { let n = 0; const step = () => (++n > 6 ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
      const laid = await page.evaluate(measure); t.diagnostic(`${scale * 100}% ${JSON.stringify(laid)}`);
      assert.equal(laid.hintWorld, false); assert.equal(laid.hintCard, false); assert.equal(laid.tagsWorld, false); assert.equal(laid.tagsCard, false); assert.equal(laid.tagsHint, false);
      assert.equal(laid.eachOther, false); assert.ok(laid.tags.length >= 1); assert.ok(laid.tags.every(tag => tag.fit && tag.overflow !== 'anywhere' && tag.wordBreak !== 'break-all'));
    }
    const off = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await off.setContent('<!doctype html><html><body class="game-neighborhood-walk"><div id="root"></div></body></html>');
    await off.addScriptTag({ content: offBuilt.outputFiles[0].text });
    await off.evaluate(next => window.__mount({ ...next, onCity() {} }), { ...props, residents });
    assert.equal(await off.locator('.neighborhood-walk-tag').count(), 0); assert.equal(await off.locator('.neighborhood-walk-hint').count(), 0); assert.equal(await off.locator('.neighborhood-walk-layer').count(), 0);
    assert.equal(await off.evaluate(() => document.getElementById('root').innerHTML), '');
    await page.close(); await off.close();
  } finally { await browser.close(); }
});
test('with 12 residents the visible pills do not overlap each other at 100% and 150% text', async t => {
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const [css, concept] = await Promise.all(['app/neighborhood-walk.css', 'app/concept-chrome.css'].map(read));
  const notables = [...Object.values(notableProfiles), ...Object.values(additionalNotableProfiles).flat()];
  const many = notables.map((profile, i) => person(profile, i % 3 === 2 ? 'ai' : 'human', i === 0));
  const shell = `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{height:100%;margin:0}${css}${concept}</style></head><body><main class="harimu-game game-concept-chrome game-neighborhood-walk game-rail-on" style="position:relative;height:100%;--text-scale:1;--context-height:calc(148px * var(--text-scale));--sidebar-width:30%;--rail-width:calc(78px * var(--text-scale))"><div id="root"></div></main></body></html>`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(shell, { waitUntil: 'load' }); await page.addScriptTag({ content: onBuilt.outputFiles[0].text });
    await page.evaluate(next => window.__mount({ ...next, onCity() {} }), { nationId: 'kindle', cityName: 'Forgehaven', slots: 8, search: '?view=neighborhood&district=6', residents: many });
    await page.waitForFunction(() => [...document.querySelectorAll('.neighborhood-walk-tag')].some(node => getComputedStyle(node).visibility === 'visible'));
    for (const scale of [1, 1.5]) {
      await page.evaluate(value => document.querySelector('main').style.setProperty('--text-scale', String(value)), scale);
      await page.evaluate(() => new Promise(resolve => { let n = 0; const step = () => (++n > 6 ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
      const laid = await page.evaluate(() => {
        const meets = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
        const all = [...document.querySelectorAll('.neighborhood-walk-tag')], shown = all.filter(node => getComputedStyle(node).visibility !== 'hidden').map(node => node.getBoundingClientRect());
        let pairs = 0; for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) if (meets(shown[i], shown[j])) pairs++;
        const hint = document.querySelector('.neighborhood-walk-hint').getBoundingClientRect();
        return { total: all.length, visible: shown.length, pairs, hintOverlap: shown.some(tag => meets(tag, hint)) };
      });
      t.diagnostic(`${scale * 100}% 12 residents ${JSON.stringify(laid)}`);
      assert.equal(laid.total, 12); assert.ok(laid.visible >= 3, JSON.stringify(laid)); assert.equal(laid.pairs, 0, JSON.stringify(laid)); assert.equal(laid.hintOverlap, false, JSON.stringify(laid));
    }
    await page.close();
  } finally { await browser.close(); }
});
test('with the zoom crumb on, every pill bottom sits on the projected capsule top within 1px at 100% and 150% text', async t => {
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const css = (await Promise.all(['app/game-shell.css', 'app/concept-chrome.css', 'app/neighborhood-walk.css', 'app/zoom-path.css'].map(read))).join('\n');
  const shell = zoom => `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{height:100%;margin:0}${css}</style></head><body><main class="harimu-game game-concept-chrome game-neighborhood-walk game-rail-on${zoom ? ' game-zoom-on game-zoom-neighborhood' : ''}" style="position:relative;height:100%;--sidebar-width:30%;--rail-width:calc(78px * var(--text-scale, 1))"><div id="root"></div></main></body></html>`;
  const spots = residentSpots(residents.length);
  try {
    for (const zoom of [true, false]) for (const scale of [1, 1.5]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.setContent(shell(zoom), { waitUntil: 'load' }); await page.addScriptTag({ content: onBuilt.outputFiles[0].text });
      await page.evaluate(value => document.querySelector('main').style.setProperty('--text-scale', String(value)), scale);
      await page.evaluate(next => window.__mount({ ...next, onCity() {} }), { nationId: 'kindle', cityName: 'Forgehaven', slots: 8, search: '?view=neighborhood&district=6', residents });
      await page.waitForFunction(() => [...document.querySelectorAll('.neighborhood-walk-tag')].some(node => getComputedStyle(node).visibility === 'visible'));
      await page.evaluate(() => new Promise(resolve => { let n = 0; const step = () => (++n > 6 ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
      const laid = await page.evaluate(() => {
        const rect = s => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; };
        return { layer: rect('.neighborhood-walk-layer'), tags: rect('.neighborhood-walk-tags'), pills: [...document.querySelectorAll('.neighborhood-walk-tag')].map(node => { const r = node.getBoundingClientRect(); return { text: node.textContent, bottom: r.bottom, cx: (r.left + r.right) / 2 }; }) };
      });
      const view = new THREE.PerspectiveCamera(55, laid.layer.width / Math.max(laid.layer.height, 1), 0.1, 80);
      view.position.set(0, 3.2, -8); view.lookAt(0, 1.2, -2); view.updateMatrixWorld();
      const errors = spots.map((spot, i) => { const v = new THREE.Vector3(spot.x, walkTagY, spot.z).project(view); const top = laid.layer.top + (-v.y * 0.5 + 0.5) * laid.layer.height, cx = laid.layer.left + (v.x * 0.5 + 0.5) * laid.layer.width; return { text: laid.pills[i].text, dy: +(laid.pills[i].bottom - top).toFixed(2), dx: +(laid.pills[i].cx - cx).toFixed(2) }; });
      t.diagnostic(`zoom ${zoom ? 'on' : 'off'} ${scale * 100}% layer top ${laid.layer.top} tags top ${laid.tags.top} ${JSON.stringify(errors)}`);
      assert.equal(laid.pills.length, residents.length);
      for (const error of errors) { assert.ok(Math.abs(error.dy) <= 1, JSON.stringify(error)); assert.ok(Math.abs(error.dx) <= 1, JSON.stringify(error)); }
      await page.close();
    }
  } finally { await browser.close(); }
});
test('visitor mode at spawn names resident 0 in the hint, and E opens that resident card', async t => {
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const visitors = residents.map(person => ({ ...person, you: false }));
  const shell = `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{height:100%;margin:0}</style></head><body><main class="harimu-game game-neighborhood-walk" style="position:relative;height:100%"><div id="root"></div></main></body></html>`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(shell, { waitUntil: 'load' }); await page.addScriptTag({ content: onBuilt.outputFiles[0].text });
    await page.evaluate(next => window.__mount({ ...next, onCity() {} }), { nationId: 'kindle', cityName: 'Forgehaven', slots: 8, search: '?view=neighborhood&district=6', residents: visitors });
    await page.waitForSelector('canvas.neighborhood-walk-canvas');
    await page.waitForFunction(text => document.querySelector('.neighborhood-walk-hint')?.textContent === text, `E · Talk to ${visitors[0].name}`);
    assert.equal(await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent), walkTalkPrompt(0, visitors));
    await page.locator('canvas.neighborhood-walk-canvas').focus(); await page.keyboard.press('KeyE');
    await page.waitForSelector('.neighborhood-walk-card');
    assert.equal(await page.locator('.neighborhood-walk-card h3').evaluate(node => node.textContent), visitors[0].name);
    await page.close();
  } finally { await browser.close(); }
});
