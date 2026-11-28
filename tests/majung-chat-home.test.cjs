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
  gpsAllowed = true, cameraError = 'NotAllowedError', photoKind = 'menu', photoAutoAvailable = true,
  photoService = 'on', status = 'ok' } = {}) {
  const context = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true,
    viewport: { width, height: 800 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date(date + 'T14:20:00+09:00'));
  await page.addInitScript(({ coordinates, itinerary, large, gpsAllowed, cameraError }) => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary, large }));
    window.keyboardFocus = [];
    window.gpsCalls = 0;
    window.speech = [];
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException(cameraError, cameraError); };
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
  }, { coordinates, itinerary, large, gpsAllowed, cameraError });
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
      case '/api/status':
        if (photoService === 'offline' && requests.filter(req => req.path === '/api/status').length === 1) return request.abort();
        if (photoService.startsWith('bridge')) return ok({ menuViaLocalCodex: true, imageProvider: '', photoAutoAvailable: false,
          menuProvider: photoService === 'bridge-off' ? '' : 'codex', receiptProvider: '', docentProvider: '' });
        return ok(photoService === 'off' ? { imageProvider: '', photoAutoAvailable: false } : { imageProvider: 'openai', photoAutoAvailable });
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

test('photo availability is visible before capture and an offline staff card plays Korean without an upload', async t => {
  const { page, requests } = await phone(t, { width: 320, large: true, photoService: 'off' });
  await page.getByText('Photo reading is unavailable.').waitFor();
  assert.equal(await action(page, 'chat-photo').count(), 0);
  await action(page, 'chat-photo-quick-order').tap();
  const card = page.locator('dialog[open]');
  assert.equal(await card.locator('[lang="ko"]').innerText(), '이거 하나 주세요.');
  await action(page, 'chat-photo-quick-speak').tap();
  await page.waitForFunction(() => document.querySelector('dialog audio')?.currentTime > 0);
  assert.ok(!requests.some(req => ['/api/menu', '/api/photo'].includes(req.path)));
  assert.equal(await card.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await checkNoKeyboard(page);
});

test('the traveler can retry an unavailable photo connection without refreshing the trip', async t => {
  const { page } = await phone(t, { photoService: 'offline' });
  await page.getByText('The photo service is unreachable.').waitFor();
  await action(page, 'chat-photo-quick-order').tap();
  await action(page, 'chat-photo-reconnect').tap();
  await action(page, 'chat-photo').tap();
  // No camera permission in this browser: the card offers the camera again and the photo library.
  await actionPrefix(page, 'chat-photo-camera/').waitFor();
  await actionPrefix(page, 'chat-photo-file/').waitFor();
  await checkNoKeyboard(page);
});

test('a menu read in the app language can be re-read in another language and a failed reading still leads to the staff card', async t => {
  const { page, requests } = await phone(t);
  await action(page, 'chat-photo').tap();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actionPrefix(page, 'chat-photo-file/').tap()]);
  await chooser.setFiles(picture);
  await actionPrefix(page, 'chat-photo-dish/').waitFor();
  assert.equal(requests.find(req => req.path === '/api/photo').body.lang, 'en');
  let submitted;
  await page.route('**/api/photo', req => {
    submitted = req.request().postDataJSON();
    return req.fulfill({ status: 503, json: { error: 'image_provider_unavailable' } });
  });
  await page.locator('.ma-photo-language summary').tap();
  await page.locator('#chat-photo-language').selectOption('ja');
  const failed = page.locator('[data-photo-problem="model"]');
  await failed.waitFor();
  assert.equal(submitted.lang, 'ja');
  await failed.locator('[data-action=chat-photo-quick-order]').tap();
  assert.equal(await page.locator('dialog[open] strong').innerText(), '이거 하나 주세요.');
});

test('a missing camera offers the photo library and reads the selected menu', async t => {
  const { page, requests } = await phone(t, { cameraError: 'NotFoundError' });
  await action(page, 'chat-photo').tap();
  const problem = page.locator('[data-photo-problem="camera"]');
  await problem.getByText('Camera unavailable', { exact: true }).waitFor();
  assert.equal(await page.locator('dialog.ma-camera').count(), 0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'),
    problem.getByRole('button', { name: 'Choose from photos' }).tap()]);
  assert.equal(await chooser.element().getAttribute('capture'), null);
  assert.equal(requests.filter(req => req.path === '/api/photo').length, 0);
  await chooser.setFiles(picture);
  await actionPrefix(page, 'chat-photo-dish/').waitFor();
  assert.equal(requests.filter(req => req.path === '/api/photo').length, 1);
  await checkNoKeyboard(page);
});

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

test('judge walk on a small phone resumes a rainy route and rehearses an order without GPS or a photo provider', async t => {
  const { page, requests } = await phone(t, { entry: '?judge=market#home', locale: 'ko-KR', width: 320, gpsAllowed: false });
  await page.route('**/api/status', req => req.fulfill({ json: { imageProvider: null } }));
  const personal = await page.evaluate(() => localStorage.getItem('majung.travel.v1'));
  await action(page, 'judge-directions').tap();
  const choices = page.locator('[data-judge-step="rain"]');
  assert.match(await choices.innerText(), /5분 덜/);
  assert.ok(await choices.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
  assert.ok((await action(page, 'judge-route/dry').boundingBox()).height >= 44);
  assert.match(await action(page, 'judge-route/dry').innerText(), /4분/);
  await action(page, 'judge-route/fast').tap();
  assert.match(await page.locator('#judge-step-title').innerText(), /1호선/);
  assert.match(await page.locator('[data-judge-step="ride"]').innerText(), /타는 곳까지 도보 3분/);
  await action(page, 'judge-directions').tap();
  await action(page, 'judge-route/dry').tap();
  await page.reload();
  await page.locator('[data-judge-step="ride"]').waitFor();
  assert.match(await page.locator('#judge-step-title').innerText(), /150/);
  assert.match(await page.locator('[data-judge-step="ride"]').innerText(), /타는 곳까지 도보 1분/);
  assert.match(await page.locator('.ma-judge-stops').innerText(), /서울역버스환승센터/);
  await action(page, 'judge-arrive').tap();
  await action(page, 'judge-sample').tap();
  assert.equal(await page.locator('[data-photo-kind="menu"] .ma-photo-eyebrow').innerText(), '예시 메뉴');
  assert.doesNotMatch(await page.locator('[data-photo-kind="menu"] .ma-photo-src').innerText(), /사진에서 읽음/);
  const dishes = page.locator('[data-action^="chat-photo-dish/"]');
  assert.match(await dishes.first().innerText(), /빈대떡/);
  await page.evaluate(() => {
    window.practiceRecordings = [];
    HTMLMediaElement.prototype.play = function () {
      window.practiceRecordings.push(new URL(this.src).pathname);
      return this.src.endsWith('/tteokbokki.wav') ? Promise.reject(new Error('offline')) : Promise.resolve();
    };
  });
  // One dish in the order plays its recorded clip; the order card keeps one row at a time here.
  for (let index = 0; index < 3; index++) {
    await dishes.nth(index).tap();
    await actionPrefix(page, 'chat-photo-say/').tap();
    await page.locator('[data-photo-kind="order"] [data-action$="/minus"]').first().tap();
  }
  assert.deepEqual(await page.evaluate(() => window.practiceRecordings),
    ['bindaetteok', 'gimbap', 'tteokbokki'].map(name => '/majung-demo/audio/' + name + '.wav'));
  assert.deepEqual(await page.evaluate(() => window.speech), [{ text: '떡볶이 일 인분 주세요.', language: 'ko-KR' }]);
  await dishes.nth(0).tap();
  await actionPrefix(page, 'chat-photo-staff/').tap();
  assert.equal(await page.locator('dialog[data-kind="photo-staff"][open] .ma-photo-staff-ko').innerText(), '빈대떡 한 장 주세요.');
  await page.locator('dialog[data-kind="photo-staff"] [data-action="close"]').first().tap();
  await action(page, 'judge-finish').tap();
  await page.locator('[data-judge-step="done"]').waitFor();
  assert.equal(await page.evaluate(() => window.gpsCalls), 0);
  assert.ok(!requests.some(req => ['/api/transit', '/api/weather', '/api/menu', '/api/photo'].includes(req.path)));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await action(page, 'judge-restart').tap();
  await page.locator('[data-judge-step="next"]').waitFor();
  assert.equal(await page.locator('.ma-thread').count(), 0);
  for (const id of ['judge-directions', 'judge-route/dry', 'judge-arrive', 'chat-photo-quick-order']) await action(page, id).tap();
  assert.match(await page.locator('dialog[open]').innerText(), /이거 하나 주세요/);
  await action(page, 'judge-finish-card').tap();
  await page.locator('[data-judge-step="done"]').waitFor();
  await checkNoKeyboard(page);
  await page.getByRole('link', { name: '체험 나가기' }).tap();
  await action(page, 'chat-trip').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('majung.travel.v1')), personal);
  await checkNoKeyboard(page);
});

test('judge walk uses the real menu upload and Korean order flow when photo analysis is configured', async t => {
  const { page, requests } = await phone(t, { entry: '?judge=market#home', gpsAllowed: false });
  for (const id of ['judge-directions', 'judge-route/dry']) await action(page, id).tap();
  assert.match(await page.locator('[data-judge-step="ride"]').innerText(), /1 min walk to the boarding point/);
  const board = page.locator('.ma-judge-stops dd').first();
  assert.match(await board.locator('[lang="en"]').innerText(), /Seoul Station Bus Center/);
  assert.match(await board.locator('[lang="ko"]').innerText(), /서울역버스환승센터/);
  for (const id of ['judge-arrive', 'chat-photo-menu']) await action(page, id).tap();
  assert.equal(requests.filter(req => req.path === '/api/menu').length, 0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actionPrefix(page, 'chat-photo-file/').tap()]);
  await chooser.setFiles(picture);
  await actionPrefix(page, 'chat-photo-dish/').tap();
  assert.match(await page.locator('[data-photo-kind="menu"] .ma-photo-src').innerText(), /Read from your photo/);
  assert.equal(await page.locator('[data-action^="chat-photo-dish/"]').count(), 1);
  await actionPrefix(page, 'chat-photo-say/').tap();
  assert.deepEqual(await page.evaluate(() => window.speech), [{ language: 'ko-KR', text: '김밥 한 개 주세요.' }]);
  assert.equal(requests.filter(req => req.path === '/api/menu').length, 1);
  await action(page, 'judge-finish').tap();
  await page.locator('[data-judge-step="done"]').waitFor();
  await checkNoKeyboard(page);
});

for (const judge of [false, true]) {
  test('connected PC menu requires approval on ' + (judge ? 'the judge walk' : 'the home screen'), async t => {
    const { page, requests } = await phone(t, { photoService: 'bridge', entry: judge ? '?judge=market#home' : '' });
    if (judge) for (const id of ['judge-directions', 'judge-route/dry', 'judge-arrive']) await action(page, id).tap();
    await action(page, judge ? 'chat-photo-menu' : 'chat-photo').tap();
    const pick = async () => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actionPrefix(page, 'chat-photo-file/').tap()]);
      await chooser.setFiles(picture);
      await page.locator('[data-menu-bridge-approval] img').waitFor();
    };
    const uploads = () => requests.filter(req => ['/api/photo', '/api/menu', '/api/docent', '/api/receipt'].includes(req.path));
    await pick();
    assert.match(await page.locator('[data-menu-bridge-approval]').innerText(), /connected PC and OpenAI Codex/);
    assert.equal(uploads().length, 0);
    await actionPrefix(page, 'chat-photo-discard/').tap();
    await page.locator('[data-photo-problem="unsent"]').waitFor();
    assert.equal(uploads().length, 0);
    await pick();
    await actionPrefix(page, 'chat-photo-send/').tap();
    await actionPrefix(page, 'chat-photo-dish/').tap();
    await actionPrefix(page, 'chat-photo-say/').tap();
    assert.deepEqual(await page.evaluate(() => window.speech), [{ language: 'ko-KR', text: '김밥 한 개 주세요.' }]);
    assert.deepEqual(uploads().map(req => [req.path, req.body.provider, req.body.menuBridgeApproved]), [['/api/menu', 'codex', true]]);
    assert.equal(await page.locator('.ma-photo-correct').count(), 0);
    await checkNoKeyboard(page);
  });
}

test('connected PC offline and busy screens keep the Korean fallback and consent on retry', async t => {
  const offline = await phone(t, { photoService: 'bridge-off' });
  await offline.page.getByText('The PC that reads menus is offline.').waitFor();
  await action(offline.page, 'chat-photo-quick-order').tap();
  await action(offline.page, 'chat-photo-reconnect').waitFor();
  assert.equal(offline.requests.some(req => req.path === '/api/menu'), false);

  const { page } = await phone(t, { photoService: 'bridge' });
  let uploads = 0;
  await page.route('**/api/menu', request => {
    uploads++;
    return request.fulfill({ status: uploads === 1 ? 429 : 503, json: {} });
  });
  await action(page, 'chat-photo').tap();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actionPrefix(page, 'chat-photo-file/').tap()]);
  await chooser.setFiles(picture);
  await actionPrefix(page, 'chat-photo-send/').tap();
  await page.locator('[data-photo-problem="busy"]').waitFor();
  await actionPrefix(page, 'chat-photo-retry/').tap();
  await page.locator('[data-menu-bridge-approval]').waitFor();
  assert.equal(uploads, 1);
  await actionPrefix(page, 'chat-photo-send/').tap();
  await page.locator('[data-photo-problem="offline"] [data-action="chat-photo-quick-order"]').waitFor();
  assert.equal(uploads, 2);
});

test('connected PC approval on the standalone menu scanner precedes upload and Korean playback', async t => {
  const { page, requests } = await phone(t, { photoService: 'bridge' });
  await page.goto(new URL('#scan?mode=menu', app).href);
  const capture = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action(page, 'menu-camera').tap()]);
    assert.equal(await chooser.element().getAttribute('capture'), 'environment');
    await chooser.setFiles(picture);
    await page.locator('[data-menu-bridge-approval]').waitFor();
  };
  const uploads = () => requests.filter(req => req.path === '/api/menu');
  await capture();
  assert.equal(uploads().length, 0);
  await action(page, 'menu-bridge-discard').tap();
  await capture();
  assert.equal(uploads().length, 0);
  await action(page, 'menu-bridge-send').tap();
  await action(page, 'menu-item/0').tap();
  await action(page, 'speak').tap();
  assert.deepEqual(uploads().map(req => [req.body.provider, req.body.menuBridgeApproved]), [['codex', true]]);
  assert.deepEqual(await page.evaluate(() => window.speech), [{ language: 'ko-KR', text: '김밥 한 개 주세요.' }]);
});

for (const [kind, automatic] of [['menu', true], ['receipt', true], ['docent', true], ['menu', false]]) {
  const mode = automatic ? 'automatic detection' : 'no automatic detection';
  test(mode + ' → ' + kind + ' result and action without typing, even with the camera blocked', async t => {
    const { page, requests } = await phone(t, { photoKind: kind, photoAutoAvailable: automatic });
    const uploads = () => requests.filter(req => ['/api/photo', '/api/menu', '/api/receipt', '/api/docent'].includes(req.path));
    await action(page, 'chat-photo').tap();
    // Without camera permission the card offers the photo library instead of an empty screen.
    const blocked = page.locator('[data-photo-problem="denied"]');
    await blocked.waitFor();
    assert.equal(await page.locator('dialog.ma-camera').count(), 0);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actionPrefix(page, 'chat-photo-file/').tap()]);
    assert.equal(await chooser.element().getAttribute('capture'), null);
    await chooser.setFiles(picture);
    if (kind === 'menu') {
      const dish = actionPrefix(page, 'chat-photo-dish/');
      assert.match(await dish.innerText(), /Seaweed rice roll[^]*김밥/);
      await dish.tap();
      await actionPrefix(page, 'chat-photo-say/').tap();
      assert.deepEqual(await page.evaluate(() => window.speech), [{ language: 'ko-KR', text: '김밥 한 개 주세요.' }]);
    } else if (kind === 'receipt') {
      await actionPrefix(page, 'chat-photo-review/').tap();
      const form = page.locator('form[data-form="expense"]');
      assert.equal(await form.locator('[name="name"]').inputValue(), photos.receipt.merchant);
      await form.locator('[type="submit"]').tap();
      await page.waitForURL(target => target.hash.startsWith('#wallet'));
      await page.locator('main').getByText('Seoul Kitchen').first().waitFor();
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

test('map pins set both endpoints after confirmation and stay out of saved chat', async t => {
  const { page, requests } = await phone(t, { itinerary: [], gpsAllowed: false });
  await page.route('**/api/maps-config', r => r.fulfill({ json: { browserKey: 'fixture' } }));
  // The Maps SDK is stubbed, but all taps, modal changes and route requests run through the app.
  await page.evaluate(() => {
    const coords = (lat, lng) => ({ lat: () => lat, lng: () => lng });
    const sdk = {
      Map: class {
        constructor(host) { this.host = host; }
        getCenter() { return coords(37.56453, 126.97001); }
        addListener(name, fn) {
          if (name === 'click') this.host.onclick = () => fn({ latLng: coords(37.57081, 126.99877) });
          if (name === 'tilesloaded') queueMicrotask(fn);
        }
      },
      AdvancedMarkerElement: class {},
    };
    window.google = { maps: { importLibrary: async () => sdk } };
  });
  await action(page, 'chat-route').tap();
  await actionPrefix(page, 'chat-mobility-map/').tap();
  const dialog = page.locator('dialog[open]');
  const confirm = dialog.locator('[data-pick-confirm]');
  await dialog.locator('[data-pick-map]').waitFor();
  assert.equal(await confirm.isDisabled(), true);
  for (const button of [confirm, dialog.locator('[data-pick-center]')]) {
    const area = await button.boundingBox();
    assert.ok(area.height >= 44 && area.width >= 44, 'map button ' + JSON.stringify(area));
  }
  await dialog.locator('[data-pick-map]').tap();
  await confirm.tap();
  assert.equal(await page.evaluate(() => window.gpsCalls), 1);
  assert.ok(!requests.some(req => req.path === '/api/transit'));
  await actionPrefix(page, 'chat-mobility-map/').tap();
  await dialog.locator('[data-pick-center]').tap();
  await confirm.tap();
  const detail = actionPrefix(page, 'chat-mobility-route-detail/');
  await detail.waitFor();
  const sent = requests.find(req => req.path === '/api/transit').body;
  assert.deepEqual([sent.from, sent.to], ['37.56453,126.97001', '37.57081,126.99877']);
  assert.doesNotMatch(await page.evaluate(() => localStorage.getItem('majung.travel.v1')), /37\.56453|37\.57081/);
  const card = page.locator('[data-chat-mobility="route"]').last();
  await card.getByText('Destination on the map').waitFor();
  assert.match(await card.innerText(), /Starting pin/);
  await detail.tap();
  await page.waitForURL(target => target.hash.startsWith('#transit'));
  assert.equal(await page.evaluate(() => ui.transitQuery.useCurrentLocation), false);
  assert.equal(await page.locator('#ma-transit-destination').innerText(), 'Destination on the map');
  assert.match(await page.locator('.ma-transit-heading').innerText(), /Starting pin/);
  assert.equal(requests.filter(req => req.path === '/api/transit').length, 1);
  await checkNoKeyboard(page);
});

test('a missing map key leaves a usable, touch-only place list in the dialog', async t => {
  const { page, requests } = await phone(t, { gpsAllowed: false });
  await action(page, 'chat-route').tap();
  await actionPrefix(page, 'chat-mobility-map/').tap();
  const dialog = page.locator('dialog[open]');
  await dialog.getByText(/map is unavailable/i).waitFor();
  assert.equal(await dialog.locator('[data-pick-confirm]').isVisible(), false);
  assert.ok(!requests.some(req => req.path === '/api/transit'));
  const station = dialog.getByRole('button', { name: 'Seoul Station', exact: true });
  const area = await station.boundingBox();
  assert.ok(area.height >= 44 && area.width >= 44, 'place button ' + JSON.stringify(area));
  await station.tap();
  await actionPrefix(page, 'chat-mobility-route-detail/').waitFor();
  assert.equal(requests.find(req => req.path === '/api/transit').body.from, '서울역');
  assert.equal(await dialog.count(), 0);
  await checkNoKeyboard(page);
});
