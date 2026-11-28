const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../docs/majung');
const app = new URL('http://localhost:8828/');
const date = '2026-11-28';
const market = { id: 'next-market', place: 'market', date, time: '15:00', cost: 0 };
const coordinates = { latitude: 37.55462, longitude: 126.97064 };
const route = {
  timed: true, departure: date + 'T14:20:00+09:00', arrival: date + 'T14:41:00+09:00',
  minutes: 21, walkMinutes: 9, transfers: 0, origin: [37.5548, 126.9709], destination: [37.5701, 126.9996],
  rides: [{ vehicle: 'SUBWAY', line: '1', from: 'Seoul Station', to: 'Jongno 5-ga', stopCount: 4 }],
  steps: [{ mode: 'walk', minutes: 3 }, { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: 6 }],
};
const photos = {
  menu: { items: [{ original: '김밥', korean: '김밥', translated: 'Seaweed rice roll', price: 4000, priceBasis: 'item' }] },
  receipt: { status: 'readable', merchant: 'Seoul Kitchen', total: 4000, date,
    items: [{ name: '김밥', quantity: 1, unitPrice: 4000, amount: 4000 }], adjustments: [] },
  docent: { status: 'readable', language: 'en', sourceText: '고려 청자', sourceLanguage: 'ko',
    title: 'Celadon', explanation: 'The potter used a pale green glaze.' },
};
const picture = { name: 'camera.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=', 'base64') };
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function phone(t, { locale = 'en-US', width = 390, large = false, itinerary = [market], entry = '',
  gpsAllowed = true, photoKind = 'menu', photoAutoAvailable = true, status = 'ok' } = {}) {
  const context = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true,
    viewport: { width, height: 800 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date(date + 'T14:20:00+09:00'));
  await page.addInitScript(({ coordinates, itinerary, large, gpsAllowed }) => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary, large }));
    window.keyboardFocus = [];
    window.gpsCalls = 0;
    window.speech = [];
    document.addEventListener('focusin', event => {
      if (event.target.matches('textarea, input:not([type]), input[type=text]')) window.keyboardFocus.push(event.target.name);
    });
    navigator.geolocation.getCurrentPosition = (success, fail) => {
      window.gpsCalls++;
      if (!gpsAllowed) return fail({ code: 1 });
      success({ coords: { ...coordinates, accuracy: 8 }, timestamp: Date.now() });
    };
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {},
      speak: utterance => window.speech.push({ text: utterance.text, language: utterance.lang }) } });
  }, { coordinates, itinerary, large, gpsAllowed });
  await page.route('**/*', request => {
    const target = new URL(request.request().url());
    if (target.origin !== app.origin) return request.abort();
    if (!target.pathname.startsWith('/api/')) {
      if (target.pathname === '/') return request.fulfill({ path: path.join(root, 'index.html') });
      if (/^\/(scripts|styles|assets|locales)\//.test(target.pathname)) return request.fulfill({ path: path.join(root, target.pathname) });
      return request.fulfill({ status: 404 });
    }
    const body = request.request().method() === 'POST' ? request.request().postDataJSON() : Object.fromEntries(target.searchParams);
    requests.push({ path: target.pathname, body });
    const ok = json => request.fulfill({ json });
    switch (target.pathname) {
      case '/api/status': return ok({ imageProvider: 'openai', photoAutoAvailable });
      case '/api/transit': return ok({ status, routes: status === 'ok' ? [route] : [] });
      case '/api/weather': return ok({ status, source: 'kma', temperature: 14, condition: 'rain', rainChance: 80,
        rainMm: 1, at: date + 'T14:00', checkedAt: new Date(date + 'T14:20:00+09:00').toISOString(), hours: [] });
      case '/api/photo': return ok({ kind: photoKind, result: photos[photoKind] });
      case '/api/menu': case '/api/receipt': case '/api/docent': return ok(photos[target.pathname.slice(5)]);
      default: return request.fulfill({ status: 503, json: {} });
    }
  });
  await page.goto(new URL(entry, app).href);
  await page.locator('.ma-chat-first').waitFor();
  return { page, requests };
}

function action(page, id) { return page.locator('[data-action="' + id + '"]:visible').first(); }
function actionPrefix(page, prefix) { return page.locator('[data-action^="' + prefix + '"]:visible').last(); }
async function checkNoKeyboard(page) { assert.deepEqual(await page.evaluate(() => window.keyboardFocus), []); }

test('home and the shared assistant link open the same usable mobile conversation', async t => {
  for (const [locale, entry, width] of [['en-US', '', 390], ['ko-KR', '#assistant', 320]]) {
    const { page } = await phone(t, { locale, entry, width, large: width === 320 });
    assert.equal(await page.locator('html').getAttribute('lang'), locale.slice(0, 2));
    for (const id of ['chat-route', 'chat-weather', 'chat-photo', 'chat-trip']) {
      const target = action(page, id);
      await target.waitFor();
      const rect = await target.boundingBox();
      assert.ok(rect.width >= 44 && rect.height >= 44, id + ' touch area ' + JSON.stringify(rect));
      assert.ok(await target.getAttribute('aria-label') || (await target.innerText()).trim(), id + ' accessible label');
    }
    const trip = action(page, 'chat-trip');
    await trip.tap();
    const sheet = page.locator('dialog[data-kind="chat-trip"][open]');
    await sheet.waitFor();
    await sheet.press('Escape');
    assert.ok(await trip.evaluate(el => el === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.evaluate(() => window.gpsCalls), 0);
    await checkNoKeyboard(page);
  }
});

test('the next destination and nearby forecast use a GPS fix and give inline results without typing', async t => {
  const { page, requests } = await phone(t);
  await action(page, 'chat-route').tap();
  const detail = actionPrefix(page, 'chat-mobility-route-detail/');
  await detail.waitFor();
  const routeCard = page.locator('[data-chat-mobility="route"]').last();
  assert.match(await routeCard.innerText(), /Seoul Station/);
  const transit = requests.find(req => req.path === '/api/transit').body;
  assert.equal(transit.from, '37.55462,126.97064');
  assert.match(transit.to, /광장시장|Gwangjang Market/);
  await action(page, 'chat-weather').tap();
  const weather = page.locator('[data-chat-mobility="weather"]').last();
  await weather.getByText(/14\s*°/).first().waitFor();
  const forecast = requests.filter(req => req.path === '/api/weather').at(-1).body;
  assert.equal(Number(forecast.lat), 37.55);
  assert.equal(Number(forecast.lon), 126.97);
  assert.ok(await routeCard.isVisible());
  assert.ok(await page.locator('.ma-chat-first').isVisible());
  await detail.tap();
  await page.waitForURL(target => target.hash.startsWith('#transit'));
  await page.locator('.ma-transit-route-glance').waitFor();
  await checkNoKeyboard(page);
});

test('without an itinerary or GPS a traveler can choose destination and origin from chat', async t => {
  const { page, requests } = await phone(t, { itinerary: [], gpsAllowed: false });
  await action(page, 'chat-route').tap();
  const destination = actionPrefix(page, 'chat-mobility-destination/');
  await destination.tap();
  assert.ok(!requests.some(req => req.path === '/api/transit'));
  await actionPrefix(page, 'chat-mobility-origin/').tap();
  await actionPrefix(page, 'chat-mobility-route-detail/').waitFor();
  const sent = requests.find(req => req.path === '/api/transit').body;
  assert.ok(sent.from && sent.to && sent.from !== sent.to);
  await action(page, 'chat-weather').tap();
  await actionPrefix(page, 'chat-mobility-seoul/').tap();
  await page.locator('[data-chat-mobility="weather"]').last().getByText(/14\s*°/).first().waitFor();
  await checkNoKeyboard(page);
});

test('after changing language the settings trigger regains focus and a spoken request shows nearby weather', async t => {
  const { page, requests } = await phone(t, { entry: '#home' });
  const settings = action(page, 'chat-settings');
  await settings.tap();
  const language = page.locator('dialog[open] #language-choice');
  await language.selectOption('ko');
  await page.waitForFunction(() => document.documentElement.lang === 'ko' && document.activeElement.id === 'language-choice');
  await language.press('Escape');
  assert.ok(await settings.evaluate(el => el === document.activeElement));

  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() { window.mockRecognizer = this; this.onstart(); }
      abort() {}
    };
  });
  await action(page, 'voice-session').tap();
  await page.waitForFunction(() => window.mockRecognizer?.lang === 'ko-KR');
  await page.evaluate(() => {
    const result = Object.assign([{ transcript: '내 주변 날씨 알려줘' }], { isFinal: true });
    window.mockRecognizer.onresult({ results: [result], resultIndex: 0 });
  });
  await page.locator('[data-chat-mobility="weather"]').getByText(/14\s*°/).first().waitFor();
  const nearby = requests.filter(req => req.path === '/api/weather' && Number(req.body.lat) === 37.55);
  assert.equal(nearby.length, 1);
  assert.equal(Number(nearby[0].body.lon), 126.97);
  assert.equal(await page.evaluate(() => window.gpsCalls), 1);
  await checkNoKeyboard(page);
});

test('touch shortcuts preserve newer trip data saved in another tab', async t => {
  const { page } = await phone(t);
  const other = await page.context().newPage();
  await other.route(app.href, request => request.fulfill({ contentType: 'text/html', body: '<title>Another tab</title>' }));
  await other.goto(app.href);
  const latest = await other.evaluate(() => {
    const key = 'majung.travel.v1';
    const saved = JSON.parse(localStorage.getItem(key));
    saved.expenses = [{ id: 'new-expense', name: 'Airport train', cost: 10000 }];
    const serialized = JSON.stringify(saved);
    localStorage.setItem(key, serialized);
    return serialized;
  });
  for (const id of ['chat-route', 'chat-weather', 'chat-photo']) {
    await action(page, id).tap();
    const dialog = page.locator('dialog[data-kind="journey-conflict"][open]');
    await dialog.waitFor();
    assert.equal(await other.evaluate(() => localStorage.getItem('majung.travel.v1')), latest);
    await dialog.locator('[data-action=close]').tap();
  }
});

for (const [kind, automatic] of [['menu', true], ['receipt', true], ['docent', true], ['menu', false]]) {
  const mode = automatic ? 'automatic detection' : 'tap to choose photo type';
  test(mode + ' → ' + kind + ' result and action without typing', async t => {
    const { page, requests } = await phone(t, { photoKind: kind, photoAutoAvailable: automatic });
    await action(page, 'chat-photo').tap();
    const picker = kind === 'receipt' ? 'chat-photo-file' : 'chat-photo-camera';
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action(page, picker).tap()]);
    assert.equal(await chooser.element().getAttribute('capture'), kind === 'receipt' ? null : 'environment');
    await chooser.setFiles(picture);
    if (!automatic) await action(page, 'chat-photo-type/' + kind).tap();
    const uploads = () => requests.filter(req => ['/api/photo', '/api/menu', '/api/receipt', '/api/docent'].includes(req.path));
    const send = action(page, 'chat-photo-analyze');
    await send.waitFor();
    assert.equal(uploads().length, 0);
    await send.tap();
    if (kind === 'menu') {
      const dish = actionPrefix(page, 'chat-photo-dish/');
      assert.match(await dish.innerText(), /Seaweed rice roll/);
      await dish.tap();
      await actionPrefix(page, 'chat-photo-speak/').tap();
      assert.deepEqual(await page.evaluate(() => window.speech), [{ language: 'ko-KR', text: '김밥 한 개 주세요.' }]);
    } else if (kind === 'receipt') {
      await actionPrefix(page, 'chat-photo-receipt/').tap();
      const form = page.locator('form[data-form="expense"]');
      assert.equal(await form.locator('[name="name"]').inputValue(), photos.receipt.merchant);
      await form.locator('[type="submit"]').tap();
      await page.waitForURL(target => target.hash.startsWith('#wallet'));
      assert.match(await page.locator('main').innerText(), /Seoul Kitchen/);
    } else {
      await actionPrefix(page, 'chat-photo-listen/').tap();
      assert.match(await page.evaluate(() => window.speech.at(-1).text), /green glaze/);
    }
    assert.equal(uploads().length, 1);
    assert.equal(uploads()[0].path, automatic ? '/api/photo' : '/api/' + kind);
    assert.match(uploads()[0].body.image, /^\/9j/);
    await checkNoKeyboard(page);
  });
}
