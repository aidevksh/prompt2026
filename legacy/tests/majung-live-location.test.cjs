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
const subwayIntermediate = ['시청', '종각', '종로3가'];
const busIntermediate = ['남대문시장', '을지로입구역', '종로3가'];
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
      fromKorean: bus ? '서울역버스환승센터' : '서울역',
      to: 'Jongno 5-ga', toKorean: '종로5가', toLocation: [37.57013, 126.99961], stopCount: 4,
      stopSource: bus ? 'seoul_bus' : 'seoul_subway',
      intermediateStops: (bus ? busIntermediate : subwayIntermediate).map(name => ({ name })),
    }],
    steps: [{ mode: 'walk', minutes: beforeBoarding, polylines: ['_p~iF~ps|U_ulLnnqC'] },
      { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: walking - beforeBoarding }],
  };
}

function installMapSdk() {
  const instances = [];
  const probe = window.mapProbe = {
    positions: [], constructions: 0, cameras: [],
    emit(event) { instances.at(-1).listeners.get(event)?.(); },
  };
  const libraries = {
    maps: {
      Map: class {
        constructor(_host, { center, zoom }) {
          this.camera = { center, zoom, moves: 0, fits: 0 };
          this.listeners = new globalThis.Map();
          instances.push(this);
          probe.cameras.push(this.camera);
          probe.constructions++;
        }
        fitBounds() {
          this.camera.fits++;
          this.camera.zoom = 12;
        }
        getBounds() { return { contains: () => true }; }
        getZoom() { return this.camera.zoom; }
        setZoom(zoom) { this.camera.zoom = zoom; }
        setCenter(center) {
          this.camera.center = center;
          this.camera.moves++;
        }
        panTo(center) { this.setCenter(center); }
        moveCamera({ center, zoom }) {
          if (center) this.setCenter(center);
          if (zoom !== undefined) this.setZoom(zoom);
        }
        addListener(event, callback) {
          this.listeners.set(event, callback);
          return { remove: () => this.listeners.delete(event) };
        }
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

async function openGuide(t, { width = 320, rain = false, coordinates = true, browserKey = 'test-browser-key',
  overview = false, large = false } = {}) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true,
    viewport: { width, height: width === 320 ? 800 : 844 } });
  t.after(() => page.close());
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(({ origin, large }) => {
    localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, large,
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
  }, { origin, large });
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
  // A shared, saved-stop link opens the same full route view reached from chat.
  await page.goto(new URL('/#transit?compare=1&stop=market-trip', app).href);
  const action = (name) => page.locator(`[data-action="${name}"]:visible`);
  if (overview) {
    await page.locator('[data-transit-place-choice="from"][value="서울역"]').tap();
    await action('transit-follow/start').waitFor();
    return page;
  }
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

async function expectIntermediateStops(stops, expected) {
  assert.ok(await stops.isVisible());
  assert.deepEqual(await stops.locator('li [lang="ko"]').allTextContents(), expected);
}

async function expectStopCountOnly(scope, count) {
  const summary = scope.locator('[data-transit-stop-count]:visible');
  assert.equal(await summary.count(), 1);
  assert.equal(await summary.innerText(), 'Stops in between ' + count);
  assert.equal(await scope.locator('.ma-transit-stop-list').count(), 0);
}

test('live GPS prompts boarding, then shows the relevant stops and map on phone screens', async t => {
  for (const [width, rain, stop, approach] of [
    [320, false, station, 'Walk to Seoul Station'],
    [390, true, busStop, 'Walk to Seoul Station Bus Center'],
  ]) {
    await t.test(`${width}px: ${approach}`, async t => {
      const page = await openGuide(t, { width, rain, large: width === 320 });
      const heading = page.locator('#transit-follow-heading');
      const guide = page.locator('.ma-transit-follow');
      const map = guide.locator('details[data-transit-live-map]');
      const stopMap = guide.locator('details[data-transit-map]');
      const frame = map.locator('.ma-transit-map-frame');
      const primaryStop = guide.locator('.ma-transit-primary-stop .ma-transit-stop-row');
      const stops = guide.locator('.ma-transit-follow-stops .ma-transit-stop-list');
      const expectedStops = rain ? busIntermediate : subwayIntermediate;
      assert.equal(await heading.innerText(), approach);
      assert.equal(await page.locator('html.large').count(), width === 320 ? 1 : 0);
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
      assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0]);
      assert.equal(await primaryStop.getByText('Board at', { exact: true }).count(), 0);
      assert.match(await primaryStop.innerText(), rain ? /Seoul Station Bus Center/ : /Seoul Station/);
      assert.match(await guide.locator('.ma-transit-next-stop').innerText(), /Get off at[\s\S]*Jongno 5-ga/);
      if (rain) {
        assert.ok(await stopMap.getByText('Show bus stops on map', { exact: true }).isVisible());
        assert.equal(await stopMap.evaluate(element => element.open), false);
      } else {
        assert.equal(await stopMap.count(), 0);
        assert.equal(await guide.locator('a[href*="/maps/search/"]').count(), 0);
      }
      const boarded = page.getByRole('button', { name: 'I boarded', exact: true });
      const boardButton = await boarded.boundingBox();
      assert.ok(boardButton.height >= 44 && boardButton.x >= -1 && boardButton.x + boardButton.width <= width + 1);
      await expectStopCountOnly(guide, 3);
      await boarded.tap();
      assert.equal(await heading.innerText(), 'Where to get off');
      assert.equal(await primaryStop.getByText('Get off at', { exact: true }).count(), 0);
      assert.match(await primaryStop.innerText(), /Jongno 5-ga/);
      await expectIntermediateStops(stops, expectedStops);
      assert.equal(await guide.locator('.ma-transit-stop-credit').count(), 0);
      assert.doesNotMatch(await guide.innerText(), /Stop data|Seoul Metro timetable|Seoul Open Data Plaza/);
      assert.ok(await stops.evaluate(list => {
        const action = list.closest('.ma-transit-follow').querySelector('[data-action="transit-follow/next"]');
        return Boolean(action.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
      }));
      assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
      if (rain) {
        assert.equal(await stopMap.evaluate(element => element.open), false);
        await stopMap.locator('summary').tap();
        await stopMap.locator('.ma-transit-map-frame').waitFor();
        assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
      } else {
        assert.equal(await stopMap.count(), 0);
        assert.equal(await guide.locator('a[href*="/maps/search/"]').count(), 0);
      }
    });
  }
});

test('the suggested and chosen route show one stop count before entering the guide', async t => {
  const page = await openGuide(t, { width: 390, overview: true });
  const stops = page.locator('.ma-transit-key-stops');
  const main = page.locator('main');
  const useRoute = page.getByRole('button', { name: 'Use this route', exact: true });
  const guide = page.getByRole('button', { name: 'Step-by-step directions', exact: true });

  await expectStopCountOnly(main, 3);
  assert.match(await stops.innerText(), /Board at[\s\S]*Seoul Station[\s\S]*Get off at[\s\S]*Jongno 5-ga/);
  await useRoute.tap();
  await guide.waitFor();
  await expectStopCountOnly(main, 3);
  assert.match(await stops.innerText(), /Board at[\s\S]*Seoul Station[\s\S]*Get off at[\s\S]*Jongno 5-ga/);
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

test('the guide keeps the GPS pin centered until the user pans and can resume at the latest position', async t => {
  const page = await openGuide(t, { width: 390 });
  const map = page.locator('.ma-transit-follow details[data-transit-live-map]');
  const recenter = map.locator('[data-transit-map-recenter]');
  const fit = map.locator('[data-transit-map-fit]');
  const camera = () => page.evaluate(() => window.mapProbe.cameras.at(-1));
  await map.locator('.ma-transit-map-frame').waitFor();

  await sendFix(page, origin);
  assert.deepEqual((await camera()).center, { lat: origin[0], lng: origin[1] });
  assert.equal((await camera()).zoom, 18);
  const middle = [37.5549, 126.9710];
  await sendFix(page, middle);
  const following = await camera();
  assert.deepEqual(following.center, { lat: middle[0], lng: middle[1] });
  assert.equal(following.zoom, 18);

  await page.evaluate(() => window.mapProbe.emit('dragstart'));
  const afterDrag = [37.5550, 126.9709];
  await sendFix(page, afterDrag);
  assert.deepEqual(await camera(), following);
  assert.deepEqual(await page.evaluate(() => window.mapProbe.positions.filter(pin => pin.title === 'Your location').at(-1).position),
    { lat: afterDrag[0], lng: afterDrag[1] });

  await fit.tap();
  assert.equal((await camera()).fits, following.fits + 1);
  await recenter.tap();
  assert.deepEqual((await camera()).center, { lat: afterDrag[0], lng: afterDrag[1] });
  assert.equal((await camera()).zoom, 18);
  const resumed = [37.5551, 126.9711];
  await sendFix(page, resumed);
  assert.deepEqual((await camera()).center, { lat: resumed[0], lng: resumed[1] });
  assert.equal((await camera()).zoom, 18);

  const beforeSecondDrag = await camera();
  await page.evaluate(() => window.mapProbe.emit('dragstart'));
  await sendFix(page, [37.5552, 126.9709]);
  assert.deepEqual(await camera(), beforeSecondDrag);
});

test('the overview map gets GPS only on request and stops when closed or left', async t => {
  const page = await openGuide(t, { width: 390, overview: true });
  const map = page.locator('.ma-transit-route-glance details[data-transit-map]');
  const summary = map.locator('summary');
  const recenter = map.locator('[data-transit-map-recenter]');
  await summary.tap();
  await map.locator('.ma-transit-map-frame').waitFor();
  assert.deepEqual(await page.evaluate(() => [window.gpsProbe.starts, window.gpsProbe.oneShots]), [0, 0]);

  await recenter.tap();
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
  await sendFix(page, origin);
  assert.ok(await map.locator('[data-transit-map-live-pin]').isVisible());
  assert.deepEqual(await page.evaluate(() => window.mapProbe.cameras.at(-1).center), { lat: origin[0], lng: origin[1] });

  await Promise.all([
    map.evaluate(element => new Promise(resolve => {
      if (!element.open) resolve();
      else element.addEventListener('toggle', () => resolve(), { once: true });
    })),
    summary.tap(),
  ]);
  assert.equal(await map.evaluate(element => element.open), false);
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0]);
  await summary.tap();
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 1);
  await recenter.tap();
  assert.equal(await page.evaluate(() => window.gpsProbe.starts), 2);
  await page.evaluate(() => { location.hash = '#home'; });
  await page.locator('.ma-chat-first').waitFor();
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0, 1]);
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
  await page.locator('.ma-chat-first').waitFor();
  assert.deepEqual(await page.evaluate(() => window.gpsProbe.cleared), [0, 1, 2]);
});
