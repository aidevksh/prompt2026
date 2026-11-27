// Run with Playwright installed: node --test tests/majung-storyboard-walk.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const entry = new URL('http://localhost:8826/majung-round-one-demo.html');
const docs = path.resolve(__dirname, '../docs');
const files = new Set([
  '/majung-round-one-demo.html', '/majung-demo/storyboard.css', '/majung-demo/storyboard.js',
  '/majung-demo/walk-map.js', '/majung-demo/audio/gimbap.wav', '/majung/assets/photos/market.webp',
]);
const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=', 'base64');
let browser;

before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function openStoryboard(t, { width = 320, reducedMotion = 'no-preference', tileStatus = 200 } = {}) {
  const page = await browser.newPage({
    locale: 'en-US', isMobile: true, hasTouch: true, reducedMotion,
    viewport: { width, height: width === 320 ? 800 : 844 },
  });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(() => {
    window.locationLookups = 0;
    navigator.geolocation.getCurrentPosition = () => window.locationLookups++;
    navigator.geolocation.watchPosition = () => window.locationLookups++;
  });
  await page.route('**/*', route => {
    const request = new URL(route.request().url());
    if (request.origin === entry.origin && files.has(request.pathname)) {
      return route.fulfill({ path: path.join(docs, request.pathname) });
    }
    if (request.hostname === 'tile.openstreetmap.org') {
      return route.fulfill({ status: tileStatus, contentType: 'image/png', body: tileStatus === 200 ? tile : '' });
    }
    if (request.origin === 'https://www.google.com' && request.pathname === '/maps/embed') {
      return route.fulfill({ contentType: 'text/html', body: '<title>Sample starting point</title>' });
    }
    return route.abort();
  });
  const startTime = Date.now();
  await page.clock.install({ time: startTime });
  await page.clock.pauseAt(startTime + 1000);
  await page.goto(entry.href);
  await page.getByTestId('demo-start').tap();
  await page.getByTestId('demo-location').tap();
  return page;
}

async function startGuide(page, useRainRoute = false) {
  if (useRainRoute) {
    await page.getByTestId('show-rain').tap();
    await page.getByText('Less walking', { exact: true }).tap();
    await page.getByTestId('use-route').tap();
    return;
  }
  await page.getByTestId('start-directions').tap();
}

async function progressOf(map) {
  return Number(await map.getAttribute('data-progress'));
}

test('the moving map prompts boarding at the station or bus stop on phone screens', async t => {
  for (const [width, useRainRoute, walkTitle, boardTitle] of [
    [320, false, 'Walk to Seoul Station', 'Board Subway Line 1'],
    [390, true, 'Walk to the bus transfer center', 'Board at the transfer center'],
  ]) {
    await t.test(`${width}px: ${walkTitle}`, async t => {
      const page = await openStoryboard(t, { width });
      const map = page.locator('#demo-motion-map');
      const simulator = page.locator('#demo-walk-simulation');
      const next = page.getByTestId('next-direction');
      const playback = page.getByTestId('walk-playback');
      await startGuide(page, useRainRoute);
      const walking = page.getByRole('heading', { name: walkTitle, exact: true });
      await walking.waitFor();
      await page.waitForFunction(() => document.querySelector('#demo-motion-map').dataset.basemap === 'map');
      const mapBox = await map.boundingBox();
      assert.ok(mapBox.width >= 200 && mapBox.height >= 140 && mapBox.x + mapBox.width <= width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.clock.runFor(100);
      const firstFrame = await map.screenshot();
      const firstProgress = await progressOf(map);
      await page.clock.runFor(1700);
      const progress = await progressOf(map);
      assert.ok(progress > firstProgress && progress < 1);
      assert.notDeepEqual(await map.screenshot(), firstFrame);
      if (!useRainRoute) {
        await playback.tap();
        const paused = await progressOf(map);
        await page.clock.runFor(10000);
        assert.equal(await progressOf(map), paused);
        assert.equal(await walking.isVisible(), true);
        await playback.tap();
      }
      await next.focus();
      await page.clock.runFor(12000);
      await page.getByRole('heading', { name: boardTitle, exact: true }).waitFor();
      assert.equal(await progressOf(map), 1);
      assert.equal(await simulator.isVisible(), true);
      assert.equal(await next.innerText(), 'I boarded');
      assert.equal(await next.evaluate(node => document.activeElement === node), true);
      assert.match(await page.locator('#demo-walk-announcement').innerText(), /arriv/i);
      await next.tap();
      assert.equal(await next.innerText(), 'I got off');
      await next.tap();
      assert.equal(await next.innerText(), 'I’ve arrived');
      await next.tap();
      await page.getByTestId('demo-photo').tap();
      await page.getByText('Seaweed rice roll', { exact: true }).tap();
      assert.equal(await page.getByTestId('order-phrase').innerText(), '김밥 한 줄 주세요.');
      await page.clock.resume();
      await page.getByTestId('play-order').tap();
      await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.08);
      assert.equal(await page.evaluate(() => window.locationLookups), 0);
    });
  }
});

test('back and reset cancel a simulated walk before it can change the next direction', async t => {
  const page = await openStoryboard(t, { tileStatus: 503 });
  const map = page.locator('#demo-motion-map');
  const title = page.locator('#demo-guide-title');
  await startGuide(page);
  await page.waitForFunction(() => document.querySelector('#demo-motion-map').dataset.basemap === 'fallback');
  await page.clock.runFor(1200);
  assert.ok(await progressOf(map) > 0);
  await page.locator('#demo-back').tap();
  await page.clock.runFor(12000);
  assert.equal(await page.locator('#demo-step-label').innerText(), '2 / 4');
  assert.equal(await map.isVisible(), false);
  await startGuide(page);
  assert.equal(await title.innerText(), 'Walk to Seoul Station');
  assert.ok(await progressOf(map) < 0.1);
  await page.getByTestId('reset-demo').tap();
  await page.clock.runFor(12000);
  assert.equal(await page.locator('#demo-step-label').innerText(), '1 / 4');
  assert.equal(await map.isVisible(), false);
});

test('reduced motion jumps to arrival and the replay still supports manual progress', async t => {
  const page = await openStoryboard(t, { reducedMotion: 'reduce' });
  await startGuide(page);
  const map = page.locator('#demo-motion-map');
  const next = page.getByTestId('next-direction');
  await page.clock.runFor(1800);
  assert.equal(await progressOf(map), 0);
  assert.equal(await page.locator('#demo-guide-title').innerText(), 'Walk to Seoul Station');
  await page.clock.runFor(12000);
  assert.equal(await progressOf(map), 1);
  assert.equal(await next.innerText(), 'I boarded');
  await page.getByTestId('walk-playback').tap();
  assert.equal(await page.locator('#demo-guide-title').innerText(), 'Walk to Seoul Station');
  await next.tap();
  assert.equal(await next.innerText(), 'I boarded');
  assert.equal(await page.locator('#demo-guide-title').innerText(), 'Board Subway Line 1');
});
