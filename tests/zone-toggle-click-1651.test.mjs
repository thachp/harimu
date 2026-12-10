/** #1651. The Nation map bleed is position:relative and its clock padding covers the Zone overlay toggle. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** @param {string} file */
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('the Zone overlay label centre hit-tests the toggle, not the nation map bleed', async (t) => {
  const countryCss = await read('app/country-scene.module.css');
  const slice = countryCss.slice(countryCss.indexOf('#1445 slice 7'));
  const desktop = slice.slice(slice.indexOf('@media(min-width:761px)'), slice.indexOf('\n}') + 2);
  assert.match(countryCss, /:global\(\.nation-map-bleed\)\+\*\{z-index:1\}/);
  assert.doesNotMatch(countryCss, /:global\(\.nation-map-bleed\)\+\*\{[^}]*position:\s*relative/);
  assert.doesNotMatch(desktop, /z-index:1/, 'the 761px block stays a layout block');
  assert.doesNotMatch(countryCss, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { return t.skip('playwright is not installed'); }
  let browser;
  try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); }
  catch { return t.skip('headless chromium is not installed'); }
  /** @param {string} css */
  const unwrap = css => css.replace(/:global\(([^)]+)\)/g, '$1');
  const [shell, concept, zoom, cities, zones] = await Promise.all(
    ['app/game-shell.css', 'app/concept-chrome.css', 'app/zoom-path.css', 'app/nation-cities.css', 'app/world-zones.module.css'].map(read),
  );
  const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font-family:Inter,ui-sans-serif,system-ui,sans-serif}${shell}${concept}${zoom}${cities}${unwrap(countryCss)}${zones}`;
  const html = `<!doctype html><html style="--text-scale:1"><head><style>${style}</style></head><body><main class="harimu-game game-mode-city has-inspector game-rail-on game-zoom-on game-zoom-country game-concept-chrome game-place-nav" style="--text-scale:1"><div class="game-stage game-country-stage"><div class="game-country-header"><nav class="game-zoom-path" aria-label="Zoom path"><a href="?view=world">World</a><span class="game-zoom-path-sep">&gt;</span><span aria-current="page">Kindle Republic</span></nav></div><section class="country bleed nation-map-bleed"><h2>Nation map</h2><p>Sample visit · no citizen changes. Free, instant travel within this nation · home city unchanged.</p><p>Current city: <strong>Forgehaven</strong> · Home city: <strong>Forgehaven</strong></p><div class="map nation-cities-map"><svg viewBox="0 0 100 100"></svg></div><small class="presence">Presence shows in your own nation</small><small class="lore">Static lore and illustrative geography · jobs and markets are shared. Presence is opt-in (90-second expiry, refreshed every 15 seconds, may include you).</small></section><section class="zones" aria-label="World map zones"><label id="zone-overlay-toggle" class="toggle"><input id="zone-overlay" type="checkbox" /> Zone overlay</label></section></div><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div></main></body></html>`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(html, { waitUntil: 'load' });
    const hit = await page.evaluate(() => {
      const label = document.getElementById('zone-overlay-toggle');
      if (!label) return { id: '', tag: '', onToggle: false, inView: false };
      const box = label.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const target = document.elementFromPoint(x, y);
      const id = target?.id || '';
      return {
        id,
        tag: target?.tagName || '',
        onToggle: id === 'zone-overlay-toggle' || id === 'zone-overlay',
        inView: x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight,
      };
    });
    assert.equal(hit.inView, true);
    assert.equal(hit.onToggle, true, JSON.stringify(hit));
    assert.equal(hit.tag === 'LABEL' || hit.tag === 'INPUT', true, hit.tag);
    const point = await page.evaluate(() => {
      const label = document.getElementById('zone-overlay-toggle');
      if (!label) return { x: 0, y: 0 };
      const box = label.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    const checked = await page.evaluate(() => {
      const input = document.getElementById('zone-overlay');
      return input instanceof HTMLInputElement && input.checked;
    });
    assert.equal(checked, true);
    await page.close();
  } finally { await browser.close(); }
});
