// Run with Playwright installed: node --test tests/majung-chat-flow.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome.
// Covers the chat-first travel flow from the mockups: the “now” card, a spoken route question,
// the in-chat step guide with its live bar, the rain swap and the departure card.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../docs/majung');
const app = new URL('http://localhost:8829/');
const date = '2026-11-28';
const day = [
  { id: 'palace', place: 'palace', date, time: '10:00', cost: 0 },
  { id: 'next-market', place: 'market', date, time: '15:00', cost: 0 },
  { id: 'forest', place: 'seoulForestWalk', date, time: '16:00', cost: 0 },
  { id: 'dinner', name: 'Dinner in Seongsu', date, time: '18:00', cost: 0, locked: true },
];
const subway = {
  timed: true, departure: date + 'T14:20:00+09:00', arrival: date + 'T14:41:00+09:00',
  minutes: 21, walkMinutes: 9, transfers: 0, origin: [37.5548, 126.9709], destination: [37.5701, 126.9996],
  rides: [{ vehicle: 'SUBWAY', line: '1', from: 'Seoul Station', to: 'Jongno 5-ga', stopCount: 4, headsign: 'Cheongnyangni' }],
  steps: [{ mode: 'walk', minutes: 3 }, { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: 6 }],
};
const bus = { ...subway, arrival: date + 'T14:46:00+09:00', minutes: 26, walkMinutes: 4,
  rides: [{ vehicle: 'BUS', line: '101', from: 'Seoul Station Transfer Center', to: 'Gwangjang Market', stopCount: 7 }],
  steps: [{ mode: 'walk', minutes: 1 }, { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: 3 }] };
// Central Seoul is cloudy now with rain from 15:00; at the market it is already wet when the route arrives.
const forecast = ({ at = date + 'T14:00', lon }) => {
  const hour = Number(at.slice(11, 13));
  const chance = lon === '127.00' ? 60 : { 14: 20, 15: 60, 16: 80, 17: 40 }[hour] ?? 10;
  return { status: 'ok', source: 'kma', temperature: 7, condition: chance >= 50 ? 'rain' : 'cloudy', rainChance: chance,
    rainMm: chance >= 50 ? 0.6 : 0, at: at.slice(0, 13) + ':00', checkedAt: new Date(date + 'T14:00:00+09:00').toISOString(),
    hours: hour === 14 ? [15, 16, 17].map(h => ({ at: date + 'T' + h + ':00', temperature: 6, rainChance: [60, 80, 40][h - 15],
      condition: h < 17 ? 'rain' : 'cloudy', rainMm: h < 17 ? 0.6 : 0 })) : [] };
};

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function phone(t, { locale = 'en-US', width = 390, height = 800, large = false, itinerary = day, trip, depart,
  gps = true, transit = 'ok', time = date + 'T14:05:00+09:00' } = {}) {
  const context = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true, viewport: { width, height } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date(time));
  await page.addInitScript(({ itinerary, large, gps, trip, depart }) => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary, large, ...(trip ? { trip } : {}), ...depart }));
    window.gpsCalls = 0;
    window.speech = [];
    navigator.geolocation.getCurrentPosition = (success, fail) => {
      window.gpsCalls++;
      if (!gps) return fail({ code: 1 });
      success({ coords: { latitude: 37.55462, longitude: 126.97064, accuracy: 8 }, timestamp: Date.now() });
    };
    navigator.geolocation.watchPosition = () => 1;
    navigator.geolocation.clearWatch = () => {};
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {},
      speak: utterance => window.speech.push(utterance.text) } });
  }, { itinerary, large, gps, trip, depart });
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
    switch (target.pathname) {
      case '/api/status': return request.fulfill({ json: { imageProvider: 'openai', photoAutoAvailable: true } });
      case '/api/transit': return request.fulfill({ json: transit === 'ok' ? { status: 'ok', routes: [subway, bus] } : { status: transit, routes: [] } });
      case '/api/weather': return request.fulfill({ json: forecast(body) });
      default: return request.fulfill({ status: 503, json: {} });
    }
  });
  await page.goto(app.href);
  await page.locator('.ma-chat-first').waitFor();
  return { page, requests };
}

async function ask(page, words) {
  await page.locator('#askForm textarea').fill(words);
  await page.locator('#askForm [type=submit]').tap();
}

const visibleButtons = locator => locator.locator(':scope > .actions > :is(button, a):visible').allInnerTexts();
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('the now card shows the next stop, today and the forecast without asking for GPS', async t => {
  const { page } = await phone(t);
  const now = page.locator('.ma-chat-now');
  await page.locator('.ma-chat-weather').waitFor();
  assert.match(await now.innerText(), /Next · 15:00\s*Rain likely[^]*Gwangjang Market/);
  assert.deepEqual(await now.locator('button:visible').allInnerTexts(), ['Get directions']);
  const rows = (await page.locator('.ma-chat-today li').allInnerTexts()).map(row => row.replace(/\s+/g, ' ').trim());
  assert.deepEqual(rows, ['10:00 Gyeongbokgung Palace', '15:00 Gwangjang Market Next',
    '16:00 Seoul Forest walk Outdoor · rain likely', '18:00 Dinner in Seongsu Your booking']);
  const weather = page.locator('.ma-chat-weather');
  assert.match(await weather.innerText(), /rain from 15:00/);
  assert.deepEqual((await weather.locator('.ma-chat-hours li').allInnerTexts()).map(hour => hour.replace(/\s+/g, ' ')),
    ['14 20%', '15 60%', '16 80%', '17 40%']);
  assert.match(await weather.innerText(), /Your 16:00 Seoul Forest walk is outdoors\. Want an indoor swap\?/);
  assert.deepEqual(await page.locator('.ma-chat-asks button').allInnerTexts(),
    ['How do I get to Gwangjang Market?', 'Swap Seoul Forest walk for something indoors', "What's on today?"]);
  assert.equal(await page.evaluate(() => window.gpsCalls), 0);
  assert.ok(await noSideScroll(page));
});

test('“How do I get to the market?” answers in the chat and guides step by step to the door', async t => {
  const { page, requests } = await phone(t);
  await ask(page, 'How do I get to the market?');
  const card = page.locator('[data-chat-mobility="route"]').last();
  await card.locator('[data-action^="chat-mobility-start/"]').waitFor();
  assert.equal(await page.locator('.ma-user-msg, [data-role="user"]').last().innerText().then(text => text.includes('How do I get to the market?')), true);
  assert.equal(requests.find(request => request.path === '/api/transit').body.from, '37.55462,126.97064');
  await card.getByText(/Rain likely when you arrive/).waitFor();
  const text = await card.innerText();
  assert.match(text, /To Gwangjang Market/);
  assert.match(text, /21 min\s*Arrive 2:41\s*PM · 19 min before 15:00/);
  assert.deepEqual((await card.locator('.ma-route-legs li').allInnerTexts()).map(leg => leg.replace(/\s+/g, ' ')),
    ['Walk to Seoul Station · 3 min', 'Line 1 · toward Cheongnyangni · 4 stops Get off at Jongno 5-ga', 'Walk to the destination · 6 min']);
  assert.match(text, /Rain likely when you arrive \(60%\)\. The less-walking route saves 5 min on foot\./);
  assert.match(text, /isn't saved/);
  assert.deepEqual(await visibleButtons(card), ['Start', 'Walk less · Walk 4 min']);

  await card.locator('[data-action^="chat-mobility-option/"]').tap();
  await card.getByText('Walk 5 min less, arrive 5 min later — still before 15:00.').waitFor();
  assert.match(await card.innerText(), /Bus 101 · 7 stops/);
  await card.locator('[data-action^="chat-mobility-option/"]').tap();
  await card.getByText('Line 1 · toward Cheongnyangni · 4 stops').waitFor();

  await card.locator('[data-action^="chat-mobility-start/"]').tap();
  const bar = page.locator('.ma-live-bar');
  await bar.waitFor();
  assert.match(await bar.innerText(), /Walk to Seoul Station[^]*Then · Board Line 1 toward Cheongnyangni[^]*1\/4/);
  assert.match(await card.innerText(), /Step 1 of 4/);
  assert.deepEqual(await visibleButtons(card), ['I’m at the stop', 'End guide']);
  await card.locator('[data-action^="chat-mobility-next/"]').tap();
  await card.getByRole('heading', { name: 'Board Line 1 toward Cheongnyangni' }).waitFor();
  // Spoken or typed, “I boarded” moves the same guide without adding a new card.
  const cards = await page.locator('[data-chat-mobility="route"]').count();
  await ask(page, 'I boarded');
  await card.getByRole('heading', { name: 'Get off at Jongno 5-ga' }).waitFor();
  assert.equal(await page.locator('[data-chat-mobility="route"]').count(), cards);
  assert.match(await bar.innerText(), /3\/4/);
  await card.locator('[data-action^="chat-mobility-next/"]').tap();
  await card.getByRole('heading', { name: 'Walk to the destination' }).waitFor();
  assert.deepEqual(await visibleButtons(card), ['I’ve arrived', 'Previous step']);
  await card.locator('[data-action^="chat-mobility-next/"]').tap();

  await card.getByText('Visit logged.').waitFor();
  assert.equal(await bar.count(), 0);
  assert.match(await card.innerText(), /Next · 16:00 Seoul Forest walk/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('majung.travel.v1')).itinerary.find(stop => stop.id === 'next-market'));
  assert.ok(saved.transitArrived?.at);
  const now = page.locator('.ma-chat-now');
  assert.match(await now.innerText(), /Arrived[^]*Gwangjang Market/);
  assert.equal(await now.locator('[data-photo-shortcut="menu"] button').count(), 1);
  assert.ok(await noSideScroll(page));
});

test('a spoken route question gets a short spoken answer and “start” begins the guide', async t => {
  const { page } = await phone(t, { locale: 'ko-KR', width: 360, large: true });
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() { window.mockRecognizer = this; this.onstart(); }
      abort() {}
    };
  });
  await page.locator('[data-action="voice-session"]').tap();
  await page.waitForFunction(() => window.mockRecognizer?.lang === 'ko-KR');
  await page.evaluate(() => {
    const result = Object.assign([{ transcript: '시장 어떻게 가' }], { isFinal: true });
    window.mockRecognizer.onresult({ results: [result], resultIndex: 0 });
  });
  const card = page.locator('[data-chat-mobility="route"]').last();
  await card.locator('[data-action^="chat-mobility-start/"]').waitFor();
  await page.waitForFunction(() => window.speech.some(text => /도착해요/.test(text)));
  const spoken = await page.evaluate(() => window.speech.find(text => /도착해요/.test(text)));
  assert.match(spoken, /^21분 걸리고 오후 2:41에 도착해요\. 1호선, Cheongnyangni 방면, 4개 정거장\. 준비되면 시작이라고 말하세요\.$/);
  await page.locator('[data-action="voice-session"]').tap();
  await ask(page, '시작');
  await page.locator('.ma-live-bar').waitFor();
  assert.match(await card.innerText(), /1\/4단계/);
  assert.ok(await noSideScroll(page));
});

test('without GPS or a route the card still ends in a next step', async t => {
  const { page } = await phone(t, { gps: false, transit: 'unavailable' });
  await page.locator('.ma-chat-now [data-action="chat-route"]').tap();
  const card = page.locator('[data-chat-mobility="route"]').last();
  await card.locator('[data-action^="chat-mobility-origin/"]').first().waitFor();
  await card.locator('[data-action^="chat-mobility-origin/"]').first().tap();
  await card.getByText('Could not load a route right now.').waitFor();
  const links = await card.locator('a').evaluateAll(anchors => anchors.map(anchor => new URL(anchor.href).hostname));
  assert.deepEqual(links, ['www.google.com', 'map.naver.com']);
  assert.equal(await card.locator('[data-action^="chat-mobility-retry/"]').count(), 1);
});

test('the indoor swap from the forecast says what leaves, what comes and that the booking stays', async t => {
  const { page } = await phone(t, { width: 360, large: true });
  const swap = page.locator('[data-action="chat-ask/swap/forest"]').first();
  await swap.waitFor();
  await swap.tap();
  const card = page.locator('.ma-day-card').last();
  await card.waitFor();
  const text = (await card.innerText()).replace(/\s+/g, ' ');
  assert.match(text, /16:00 Removed Seoul Forest walk New stop Seongsu indoor exhibition/);
  assert.match(text, /18:00 · Dinner in Seongsu Booking unchanged/);
  await card.getByRole('button', { name: 'Apply change' }).tap();
  await page.waitForFunction(() => state.itinerary.some(stop => stop.place === 'seongsuExhibit'));
  const saved = await page.evaluate(() => state.itinerary.map(stop => [stop.time, stop.place || stop.name, !!stop.locked]));
  assert.deepEqual(saved.find(([time]) => time === '18:00'), ['18:00', 'Dinner in Seongsu', true]);
  assert.ok(!saved.some(([, place]) => place === 'seoulForestWalk'));
  assert.ok(await noSideScroll(page));
});

test('on departure day the now card says when to leave and shows the formula', async t => {
  const trip = { name: '', arrival: '2026-11-25', departure: date, hotel: '명동', sampleDates: false };
  const { page } = await phone(t, { itinerary: [], trip, depart: { departTarget: '17:10', travelMinutes: 80, extraMinutes: 20 },
    time: date + 'T09:30:00+09:00' });
  const now = page.locator('.ma-chat-depart');
  await now.waitFor();
  const text = (await now.innerText()).replace(/\s+/g, ' ');
  assert.match(text, /Leave for the airport by 15:30/);
  assert.match(text, /17:10 − 80 min − 20 min = 15:30/);
  assert.equal(await page.locator('.ma-stage-strip [aria-current]').innerText(), 'Departure');
});

test('the “What’s on today?” chip answers by rule in Japanese too', async t => {
  const { page } = await phone(t, { locale: 'ja-JP' });
  await page.locator('[data-action="chat-ask/today"]').first().tap();
  const card = page.locator('.ma-day-card').last();
  await card.waitFor();
  assert.match((await card.innerText()).replace(/\s+/g, ' '), /15:00 広蔵市場/);
});

for (const [locale, words, line, rain, minutes] of [
  ['ja-JP', '広蔵市場への行き方', '1号線', '到着時は雨の可能性が高いです（60%）。', '19分前'],
  ['zh-CN', '怎么去广藏市场', '1号线', '到达时可能下雨（60%）。', '19分钟']]) {
  test(locale + ' 360px large text keeps the flow on screen in the chosen language', async t => {
    const { page } = await phone(t, { locale, width: 360, height: 740, large: true });
    await page.locator('.ma-chat-weather').waitFor();
    const latin = /[A-Za-z]{3,}/;
    for (const tag of await page.locator('.ma-chat-today small, .ma-chat-now button, .ma-chat-asks button').allInnerTexts())
      assert.doesNotMatch(tag, latin, tag);
    await ask(page, words);
    const card = page.locator('[data-chat-mobility="route"]').last();
    await card.locator('[data-action^="chat-mobility-start/"]').waitFor();
    for (const label of await card.locator('button:visible').allInnerTexts()) assert.doesNotMatch(label, latin, label);
    await card.locator('.ma-route-rain').waitFor();
    const text = await card.innerText();
    assert.ok(text.includes(line) && text.includes(rain) && text.includes(minutes), text);
    await card.locator('[data-action^="chat-mobility-start/"]').tap();
    await page.locator('.ma-live-bar').waitFor();
    for (const label of await card.locator('button:visible, .ma-route-progress, h3').allInnerTexts()) assert.doesNotMatch(label, /Walk|Line|Board|Then/, label);
    for (let step = 0; step < 3; step++) {
      await card.locator('[data-action^="chat-mobility-next/"]').tap();
      const heading = await card.locator('h3').innerText();
      assert.doesNotMatch(heading + (await page.locator('.ma-live-bar').innerText()), /Walk|Line|Board|Then/, heading);
    }
    // The current step wraps instead of being cut; only the “then” line may be shortened.
    const title = page.locator('.ma-live-bar b');
    assert.ok(await title.evaluate(node => node.scrollHeight <= node.clientHeight + 1), await title.innerText());
    for (const target of await page.locator('.ma-live-bar button, .ma-route-card .actions button').all()) {
      const box = await target.boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, JSON.stringify(box));
    }
    assert.ok(await noSideScroll(page));
  });
}
