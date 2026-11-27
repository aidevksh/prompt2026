// Run with Playwright installed: node --test tests/majung-live-location.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const app = new URL('http://localhost:8827/');
const appRoot = path.resolve(__dirname, '../docs/majung');
const origin = [37.55462, 126.97064];
const station = [37.5556, 126.9724];
const busStop = [37.55502, 126.97261];
let browser;

before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

function makeRoute(bus, boarding) {
  const beforeBoarding = bus ? 1 : 3;
  const walking = bus ? 4 : 9;
  return {
    minutes: bus ? 26 : 21, walkMinutes: walking, transfers: 0, timed: true, origin,
    destination: [37.57013, 126.99961], departure: '2026-11-24T14:20:00+09:00',
    arrival: bus ? '2026-11-24T14:46:00+09:00' : '2026-11-24T14:41:00+09:00',
    rides: [{ vehicle: bus ? 'BUS' : 'SUBWAY', line: bus ? '173' : '1',
      from: bus ? 'Seoul Station Bus Center' : 'Seoul Station', fromLocation: boarding,
      to: 'Jongno 5-ga', toKorean: '종로5가', stopCount: 4 }],
    steps: [{ mode: 'walk', minutes: beforeBoarding, polylines: ['_p~iF~ps|U_ulLnnqC'] },
      { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: walking - beforeBoarding }],
  };
}

function installMapSdk() {
  const probe = window.mapProbe = { positions: [], constructions: 0 };
  const libraries = {
    maps: {
      Map: class {
        constructor() { probe.constructions++; }
        fitBounds() {}
        getBounds() { return { contains: () => true }; }
        addListener() { return { remove() {} }; }
      },
      Polyline: class {},
    },
    core: { LatLngBounds: class { extend() {} } },
    marker: {
      AdvancedMarkerElement: class {
        constructor({ title, position }) {
          this.title = title;
          this.position = position;
        }
        set position(position) {
          if (position) probe.positions.push({ title: this.title, position });
        }
        append() {}
      },
      PinElement: class {},
    },
    geometry: { encoding: { decodePath: () => [{ lat: 37.55462, lng: 126.97064 }, { lat: 37.5556, lng: 126.9724 }] } },
  };
  window.google = { maps: { importLibrary: name => Promise.resolve(libraries[name]) } };
  window.majungTransitMapsReady();
}

async function openGuide(t, { width = 320, rain = false, coordinates = true, browserKey = 'test-browser-key' } = {}) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true,
    viewport: { width, height: width === 320 ? 800 : 844 } });
  t.after(() => page.close());
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(origin => {
    localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1,
      itinerary: [{ id: 'market-trip', place: 'market', name: '', date: '2026-11-24', time: '15:00', cost: 0 }],
    }));
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = descriptor => descriptor.name === 'geolocation'
      ? Promise.resolve({ state: 'prompt' }) : query(descriptor);
    const watchers = [];
    const probe = window.gpsProbe = {
      starts: 0, cleared: [], oneShots: 0, confirmation: null,
      fix({ point, accuracy = 7, age = 0, watcher = watchers.length - 1 }) {
        const [latitude, longitude] = point;
        watchers[watcher].success({ coords: { latitude, longitude, accuracy }, timestamp: Date.now() - age });
      },
      fail(code) { watchers.at(-1).error({ code }); },
    };
    navigator.geolocation.getCurrentPosition = success => {
      const point = probe.oneShots++ === 0 ? origin : probe.confirmation;
      if (!point) return;
      const [latitude, longitude] = point;
      success({ coords: { latitude, longitude, accuracy: 8 }, timestamp: Date.now() });
    };
    navigator.geolocation.watchPosition = (success, error) => {
      const id = probe.starts++;
      watchers[id] = { success, error };
      return id;
    };
    navigator.geolocation.clearWatch = id => probe.cleared.push(id);
  }, origin);
  await page.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.hostname === 'maps.googleapis.com' && target.pathname === '/maps/api/js') {
      return route.fulfill({ contentType: 'text/javascript', body: `(${installMapSdk})()` });
    }
    if (target.origin !== app.origin) return route.abort();
    if (target.pathname === '/api/maps-config') return route.fulfill({ json: { browserKey } });
    if (target.pathname === '/api/status') return route.fulfill({ json: {} });
    if (target.pathname === '/api/transit') return route.fulfill({ json: { status: 'ok', routes: [
      makeRoute(false, coordinates ? station : undefined), makeRoute(true, coordinates ? busStop : undefined),
    ] } });
    if (target.pathname === '/api/weather') {
      const at = target.searchParams.get('at') || route.request().postDataJSON().at;
      return route.fulfill({ json: { status: 'ok', source: 'kma', at: at.slice(0, 13) + ':00', temperature: 14,
        condition: rain ? 'rain' : 'clear', rainChance: rain ? 80 : 0, rainMm: rain ? 1 : 0 } });
    }
    if (target.pathname === '/') return route.fulfill({ path: path.join(appRoot, 'index.html') });
    if (/^\/(scripts|styles|assets|locales)\//.test(target.pathname))
      return route.fulfill({ path: path.join(appRoot, target.pathname) });
    return route.fulfill({ status: 404 });
  });
  const time = new Date('2026-11-24T14:20:00+09:00');
  await page.clock.install({ time });
  await page.clock.pauseAt(time.getTime() + 1000);
  await page.goto(new URL('/#home', app).href);
  const action = (name) => page.locator(`[data-action="${name}"]:visible`);
  await action('journeystop/market-trip').tap();
  await action('transit-location').tap();
  if (rain) {
    await page.locator('[data-transit-compare]').tap();
    const comparison = page.locator('#transit-route-options');
    await comparison.getByText('Least walking', { exact: true }).tap();
    await comparison.locator('button[type="submit"]').tap();
  } else {
    await action('transit-follow/start').tap();
  }
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 0);
  await action('transit-follow/steps').tap();
  return page;
}

async function sendFix(page, point, extras = {}) {
  await page.clock.runFor(2500);
  await page.evaluate(fix => window.gpsProbe.fix(fix), { point, ...extras });
}

test('live GPS moves the map pin and prompts boarding on phone screens', async t => {
  for (const [width, rain, stop, approach] of [
    [320, false, station, 'Walk to Seoul Station'],
    [390, true, busStop, 'Walk to Seoul Station Bus Center'],
  ]) {
    await t.test(`${width}px: ${approach}`, async t => {
      const page = await openGuide(t, { width, rain });
      const heading = page.locator('#transit-follow-heading');
      const map = page.locator('.ma-transit-follow details[data-transit-live-map]');
      const frame = map.locator('.ma-transit-map-frame');
      assert.equal(await heading.innerText(), approach);
      assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
      assert.equal(await map.evaluate(element => element.open), true);
      await frame.waitFor();
      const bounds = await frame.boundingBox();
      assert.ok(bounds.width >= 200 && bounds.x >= -1 && bounds.x + bounds.width <= width + 1);
      const getMarkers = () => page.evaluate(() => ({ constructions: window.mapProbe.constructions,
        moves: window.mapProbe.positions.filter(marker => marker.title === 'Your location').map(marker => marker.position) }));
      const { constructions } = await getMarkers();
      const middle = [37.5549, 126.9714];
      await sendFix(page, origin);
      await sendFix(page, middle);
      const markerLog = await getMarkers();
      assert.deepEqual(markerLog.moves.slice(-2), [
        { lat: origin[0], lng: origin[1] }, { lat: middle[0], lng: middle[1] },
      ]);
      assert.equal(markerLog.constructions, constructions);
      await sendFix(page, stop, { accuracy: 90 });
      await sendFix(page, stop, { age: 120000 });
      await sendFix(page, stop);
      assert.equal(await heading.innerText(), approach);
      await sendFix(page, stop);
      await page.getByRole('heading', { name: 'Board here', exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), []);
      const boarded = page.getByRole('button', { name: 'I boarded', exact: true });
      assert.equal(await boarded.isVisible(), true);
      await boarded.tap();
      assert.equal(await heading.innerText(), 'Get off here');
      assert.ok((await page.evaluate(() => window.gpsProbe.cleared)).includes(0));
    });
  }
});

test('a fresh second read confirms arrival when the phone remains still', async t => {
  const page = await openGuide(t);
  await page.evaluate(point => window.gpsProbe.confirmation = point, station);
  await sendFix(page, station);
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Walk to Seoul Station');
  await page.clock.runFor(2500);
  await page.getByRole('heading', { name: 'Board here', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.gpsProbe.oneShots), 2);
});

test('a denied live location request and missing map key leave manual boarding available', async t => {
  const page = await openGuide(t, { browserKey: '' });
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
  await page.getByText(/The map did not load here/).waitFor();
  await page.evaluate(() => window.gpsProbe.fail(1));
  await sendFix(page, station);
  await sendFix(page, station);
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Walk to Seoul Station');
  await page.getByRole('button', { name: 'I’m at the stop', exact: true }).tap();
  assert.equal(await page.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), true);
});

test('a named boarding stop without coordinates leaves arrival confirmation to the traveler', async t => {
  const page = await openGuide(t, { coordinates: false });
  await sendFix(page, station);
  await sendFix(page, station);
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Walk to Seoul Station');
  await page.getByRole('button', { name: 'I’m at the stop', exact: true }).tap();
  assert.equal(await page.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), true);
});

test('ending or stopping live directions clears location updates and ignores late callbacks', async t => {
  const page = await openGuide(t);
  const status = page.locator('[data-transit-live-status]');
  await status.waitFor();
  const location = page.locator('[data-action="transit-follow/location"]');
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
  await location.tap();
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0]);
  await sendFix(page, station);
  await sendFix(page, station);
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Walk to Seoul Station');
  await location.tap();
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 2);
  await sendFix(page, station, { watcher: 0 });
  await sendFix(page, station, { watcher: 0 });
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Walk to Seoul Station');
  await page.getByRole('button', { name: 'Route summary', exact: true }).tap();
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0, 1]);
  await sendFix(page, station);
  await sendFix(page, station);
  assert.equal(await page.locator('#transit-follow-heading').innerText(), 'Route chosen');
  assert.equal(await page.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), false);
  await page.getByRole('button', { name: 'Step-by-step directions', exact: true }).tap();
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 3);
  await page.evaluate(() => { location.hash = '#home'; });
  await page.locator('.ma-home-flow').waitFor();
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0, 1, 2]);
});
