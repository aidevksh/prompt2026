// Run with Playwright installed: node --test tests/majung-chat-itinerary.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
// The itinerary card in the home conversation (docs/majung-chat-first-mockups.html 6-1, 6-2, 8-1, 8-2):
// one sentence opens a card, chips or words update the same card, saving or applying can be undone,
// and the separate planner page still opens on its own. No model or weather service.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;
const date = '2026-11-28';
const dinner = { id: 'dinner', name: '성수 저녁 예약', date, time: '18:00', cost: 0, locked: true };

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

// A forecast for the day: -1° at 09:00 warming to 5° by 15:00, and an 80–90% chance of rain from 09:00 until 18:00.
// Open-Meteo stamps the chance and the amount at the end of their hour.
function forecast(day) {
  const time = [], temperature = [], precipitation = [], chance = [];
  for (let hour = 0; hour < 48; hour++) {
    const at = new Date(day + 'T00:00:00Z');
    at.setUTCHours(hour);
    time.push(at.toISOString().slice(0, 16));
    temperature.push(hour < 24 ? -2 + Math.min(Math.max(hour - 8, 0), 7) : 0);
    const wet = hour >= 10 && hour <= 18;
    precipitation.push(wet ? 1.2 : 0);
    chance.push(wet ? (hour === 12 ? 90 : 80) : 10);
  }
  const hourly = { time, temperature_2m: temperature, precipitation, precipitation_probability: chance, weather_code: time.map(() => 61) };
  for (const model of ['best_match', 'ecmwf_ifs025']) Object.assign(hourly, { ['temperature_2m_' + model]: temperature,
    ['precipitation_' + model]: precipitation, ['precipitation_probability_' + model]: chance, ['weather_code_' + model]: time.map(() => 61) });
  return { hourly };
}

async function phone(t, { locale = 'ko-KR', width = 375, height = 812, time = date + 'T20:14:00+09:00', itinerary, large = false, weather = null } = {}) {
  const context = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', viewport: { width, height }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => weather ? route.fulfill({ json: weather }) : route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date(time));
  if (itinerary) await page.addInitScript(rows => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary: rows }));
  }, itinerary);
  await page.goto(app + '#home');
  await page.locator('#askForm textarea').waitFor();
  if (large) await page.evaluate(() => { state.large = true; persist(); render(); });
  return page;
}

async function ask(page, text) {
  await page.locator('#askForm textarea').fill(text);
  await page.locator('#askForm [type=submit]').tap();
}

const settled = page => page.waitForFunction(() => plannerSession?.pending === false && !plannerSession.awaitingConditions);
const flat = text => text.replace(/\s+/g, ' ').trim();
const planRows = page => page.evaluate(() => state.conversation.filter(row => row.kind === 'chat-plan').map(row => row.id));
const records = page => page.evaluate(() => JSON.stringify([state.itinerary, state.trip]));

test('6-1, 6-2 a spoken companion or pace change updates the open draft, and a save can be undone', async t => {
  const page = await phone(t);
  await ask(page, '4일부터 4일간 서울, 짜 줘');
  await settled(page);
  const result = page.locator('#planner-result');
  assert.equal(new URL(page.url()).hash, '#assistant');
  const [card] = await planRows(page);

  // "부모님이랑 가" is the same as the chip: the traveler's words, then the same card below them.
  await ask(page, '부모님이랑 가');
  await settled(page);
  assert.equal(await page.evaluate(() => plannerPreferences.companion), 'parents');
  assert.deepEqual(await planRows(page), [card]);
  assert.deepEqual(await page.evaluate(() => state.conversation.slice(-2).map(row => [row.role, row.text || row.id])),
    [['user', '부모님이랑 가'], ['assistant', card]]);
  assert.equal(await result.locator('[data-planner=quick][data-value=parents]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#askForm textarea').inputValue(), '');
  await ask(page, '더 알차게 짜 줘');
  await settled(page);
  assert.equal(await page.evaluate(() => plannerPreferences.pace), 'full');
  assert.deepEqual(await planRows(page), [card]);
  // Words about the parents that do not change the trip are left to the other answers.
  assert.equal(await page.evaluate(() => chatPlanSpoken('부모님 선물은 뭐가 좋을까')), false);

  const original = await records(page);
  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  assert.notEqual(await records(page), original);
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '저장함');
  assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['실행 취소']);
  // Undo puts back exactly what the save replaced, and the same draft can be saved again.
  await result.locator('[data-planner=undo-save]').tap();
  await result.locator('[role=status]').filter({ hasText: '저장을 되돌렸어요' }).waitFor();
  assert.equal(await records(page), original);
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '바뀜');
  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  assert.notEqual(await records(page), original);
});

test('6-2 a changed draft shows what changed or the whole plan in the same card, and names the taste it kept', async t => {
  const page = await phone(t, { time: '2026-11-26T10:00:00+09:00' });
  // The night view the traveler asked for is their own choice.
  await ask(page, '27일부터 3일간 야경 위주로 여행 일정 짜줘');
  await page.locator('#planner-result .planner-day li').first().waitFor();
  await settled(page);
  assert.deepEqual(await page.evaluate(() => plannerPreferences.interests), ['view']);
  const result = page.locator('#planner-result');
  const draft = (await result.locator('.planner-day li').allInnerTexts()).map(flat);
  assert.ok(draft.some(row => /^19:30 덕수궁$/.test(row)), draft.join(' | '));
  assert.equal(await result.locator('[data-planner=view]').count(), 0);
  assert.equal(await result.locator('.ma-plan-kept').count(), 0);

  await result.locator('[data-planner=quick][data-value=parents]').tap();
  await settled(page);
  // What changed: only the rows that moved, and one line for the taste that stayed.
  const changes = (await result.locator('.planner-day li').allInnerTexts()).map(flat);
  assert.ok(changes.length > 0 && changes.every(row => /^(빠짐|새 일정|당김|미룸) /.test(row)), changes.join(' | '));
  assert.equal(await result.locator('.ma-plan-kept').innerText(), '고른 취향 그대로 · 전망·야경 · 27일 (금) 19:30 덕수궁');
  const view = result.locator('[data-planner=view]');
  assert.equal(await view.innerText(), '전체 일정 보기');
  await view.tap();
  // The whole plan in the same card, with every row marked.
  const all = (await result.locator('.planner-day li').allInnerTexts()).map(flat);
  assert.equal(await result.locator('.planner-day').count(), 3);
  assert.ok(all.length > changes.length && all.some(row => row.startsWith('그대로 19:30')), all.join(' | '));
  assert.equal(await view.innerText(), '바뀐 점만 보기');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.planner), 'view');
  assert.equal(await page.evaluate(() => state.conversation.filter(row => row.role === 'user').length), 2);
  await view.tap();
  assert.deepEqual((await result.locator('.planner-day li').allInnerTexts()).map(flat), changes);
  // Saving the changed draft keeps the taste line on the saved card.
  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  assert.equal(await result.locator('[data-planner=view]').count(), 0);
  await page.reload();
  assert.equal(await page.locator('.ma-plan-frozen .ma-plan-kept').innerText(), '고른 취향 그대로 · 전망·야경 · 27일 (금) 19:30 덕수궁');
});

test('8-1, 8-2 show the temperature and the chance of rain only when the forecast gives them', async t => {
  const palace = { id: 'palace', place: 'chang', name: '창덕궁', date, time: '10:00', end: '11:05', cost: 0, source: 'majung-planner',
    plannerOriginal: JSON.stringify(['chang', date, '10:00', '11:05', '창덕궁', 0]) };
  const page = await phone(t, { time: date + 'T09:00:00+09:00', itinerary: [palace, dinner], weather: forecast(date) });
  await ask(page, '오늘 뭐 할까?');
  await page.locator('#planner-result .planner-day li').first().waitFor();
  await settled(page);
  assert.equal(await page.locator('#planner-result .ma-plan-badge').innerText(), '비 · -1° → 5°');
  // With a forecast the weather source is a link too, as large to tap as every other control on the card.
  assert.equal(await page.locator('#planner-result .ma-plan-src a').count(), 0);
  assert.equal(await page.locator('#planner-result a[href^="https://open-meteo.com"]').innerText(), '날씨 출처 · Open-Meteo');
  const small = await page.locator('#planner-result').evaluate(card => [...card.querySelectorAll('button, a[href], summary')]
    .filter(node => node.getClientRects().length && node.getBoundingClientRect().height < 44).map(node => node.textContent.trim()));
  assert.deepEqual(small, []);
  await ask(page, '오늘 비 와서 다시 짜줘');
  await page.locator('#planner-result .planner-tag').first().waitFor();
  await settled(page);
  assert.equal(await page.locator('#planner-result .ma-day-why').innerText(),
    '이유: 09:00에 알려준 비 · Open-Meteo 예보 강수확률 90% · 18:00까지 · 오늘 일정만 바뀌어요');

  // The single-stop swap uses the chance the home weather card already has; four known hours give no end time.
  const walk = { id: 'forest', place: 'seoulForestWalk', date, time: '16:00', cost: 0 };
  const later = await phone(t, { time: date + 'T15:40:00+09:00', itinerary: [walk, dinner], weather: forecast(date) });
  await later.waitForFunction(() => chatWeatherSample()?.status === 'ok');
  await ask(later, '비 와서 망했어. 저녁 전 산책 못 하겠어');
  const card = later.locator('.ma-day-card').last();
  await card.waitFor();
  assert.equal(await card.locator('.ma-day-why').innerText(), '이유: 15:40에 알려준 비 · ECMWF 예보 강수확률 80% · 오늘 일정만 바뀌어요');
});

test('8-1 “오늘 뭐 할까?” suggests the rest of the day around the fixed booking, with one other choice', async t => {
  const page = await phone(t, { time: date + 'T09:40:00+09:00', itinerary: [dinner] });
  await ask(page, '오늘 뭐 할까?');
  await page.locator('#planner-result .planner-day li').first().waitFor();
  await settled(page);
  const result = page.locator('#planner-result');
  assert.equal(flat(await result.locator('.ma-day-label').innerText()), '추천 · 오늘 11월 28일 (토) · 서울');
  assert.equal(await result.locator('.ma-plan-lead').innerText(), '18:00 성수 저녁 예약까지 여유 있게 마치는 하루예요.');
  const booking = flat(await result.locator('.planner-day li').last().innerText());
  // The booking keeps its time and says when to leave the stop before it.
  assert.match(booking, /^18:00 성수 저녁 예약 고정 약속 · .+에서 1[67]:\d\d까지 출발$/);
  assert.deepEqual(await result.locator('button:visible').allInnerTexts(), ['오늘 일정에 추가', '다른 추천']);
  const first = await page.evaluate(() => plannerSession.preview.days[0].stops.map(stop => stop.id));
  assert.ok(first.length > 0);

  await result.locator('[data-planner=other]').tap();
  await settled(page);
  const other = await page.evaluate(() => plannerSession.preview.days[0].stops.map(stop => stop.id));
  assert.ok(other.length > 0 && other.every(id => !first.includes(id)), JSON.stringify({ first, other }));
  assert.match(flat(await result.locator('.planner-day li').last().innerText()), /^18:00 성수 저녁 예약 고정 약속/);

  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  const saved = await page.evaluate(() => state.itinerary.map(row => [row.time, row.place || row.name, !!row.locked]));
  assert.deepEqual(saved.find(([time]) => time === '18:00'), ['18:00', '성수 저녁 예약', true]);
  assert.deepEqual(saved.filter(([, place]) => other.includes(place)).map(([, place]) => place).sort(), [...other].sort());

  // "오늘 일정 보여줘" is a lookup, not a new suggestion.
  await ask(page, '오늘 일정 보여줘');
  await page.waitForFunction(() => state.conversation.at(-1)?.kind === 'itinerary-day');
  assert.equal((await planRows(page)).length, 1);
});

for (const [lang, width, height, large] of [['ko', 375, 812, false], ['ko', 360, 740, true]]) {
  test('8-2 ' + width + 'px' + (large ? ' large text' : '') +
      ': the rain preview in the chat applies or undoes, and after a reload the 18:00 booking stays', async t => {
    // A visit the planner saved earlier, so a replan may replace it.
    const palace = { id: 'palace', place: 'chang', name: '창덕궁', date, time: '10:00', end: '11:05', cost: 0, source: 'majung-planner',
      plannerOriginal: JSON.stringify(['chang', date, '10:00', '11:05', '창덕궁', 0]) };
    const page = await phone(t, { width, height, large, time: date + 'T09:00:00+09:00', itinerary: [palace, dinner] });
    await ask(page, '오늘 비 와서 다시 짜줘');
    await page.locator('#planner-result .planner-tag').first().waitFor();
    await settled(page);
    const result = page.locator('#planner-result');
    assert.equal(flat(await result.locator('.ma-day-label').innerText()), '다시 짜기 · 오늘 11월 28일 (토) · 서울 · 09:00부터');
    assert.equal(await result.locator('.ma-plan-badge').innerText(), '비');
    assert.equal(await result.locator('.ma-plan-title').innerText(), '18:00 예약은 그대로, 실내로 바꿔요');
    assert.equal(await result.locator('.ma-day-why').innerText(), '이유: 09:00에 알려준 비 · 오늘 일정만 바뀌어요');
    const rows = (await result.locator('.planner-day li').allInnerTexts()).map(flat);
    assert.ok(rows.includes('빠짐 10:00 창덕궁'), rows.join(' | '));
    assert.ok(rows.some(row => row.startsWith('그대로 18:00 성수 저녁 예약 고정 약속')), rows.join(' | '));
    assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['변경안 적용', '원래대로 둘래']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    const original = await records(page);
    await result.locator('[data-planner=save]').tap();
    await result.locator('[role=status] a[href="#plan"]').waitFor();
    assert.match(flat(await result.locator('[role=status]').innerText()), /^변경안을 적용했어요 · 창덕궁 빠짐 · [^]*18:00 성수 저녁 예약 그대로 내 일정 보기$/);
    await result.locator('[data-planner=undo-save]').tap();
    await result.locator('[role=status]').filter({ hasText: '변경을 되돌렸어요' }).waitFor();
    assert.equal(await records(page), original);
    await result.locator('[data-planner=save]').tap();
    await result.locator('[role=status] a[href="#plan"]').waitFor();

    await page.reload();
    const card = page.locator('.ma-plan-frozen').last();
    await card.waitFor();
    // After a reload the applied card reads the same, without buttons, and nothing plans again.
    assert.equal(await card.locator('.ma-plan-badge').innerText(), '적용함');
    assert.match(flat(await card.locator('.ma-plan-done').innerText()), /^변경안을 적용했어요 · [^]*18:00 성수 저녁 예약 그대로 내 일정 보기$/);
    assert.equal(await card.locator('button').count(), 0);
    assert.equal(await page.locator('#planner-result').count(), 0);
    const saved = await page.evaluate(() => state.itinerary.map(row => [row.time, row.place || row.name, !!row.locked]));
    assert.deepEqual(saved.find(([time]) => time === '18:00'), ['18:00', '성수 저녁 예약', true]);
    assert.ok(!saved.some(([, place]) => place === 'chang'));
  });
}

test('a rain report without a city asks once, and the tapped city opens the preview in the chat', async t => {
  const page = await phone(t, { time: '2026-11-24T13:30:00+09:00' });
  await ask(page, '나 오늘 비와서 여행 계획다 무너졌어 다시 세워줘');
  const cities = page.locator('.planner-city-links button');
  await cities.first().waitFor();
  assert.deepEqual(await cities.allInnerTexts(), ['서울', '부산', '제주']);
  await cities.filter({ hasText: '제주' }).tap();
  await page.locator('#planner-result .planner-day li').first().waitFor();
  await settled(page);
  assert.equal(new URL(page.url()).hash, '#assistant');
  assert.equal(await page.evaluate(() => state.conversation.filter(row => row.role === 'user').at(-1).text), '제주');
  assert.match((await page.locator('#planner-result .planner-day li').allInnerTexts()).join(' '), /제주/);
  assert.match(await page.locator('#planner-result .ma-day-why').innerText(), /알려준 비/);
});

test('the planner page still opens directly, and its own “keep my plan” returns to the chat', async t => {
  const page = await phone(t, { time: date + 'T09:00:00+09:00', itinerary: [{ id: 'palace', place: 'chang', date, time: '10:00', cost: 0 }, dinner] });
  await page.goto(app + '#planner?scope=today&report=rain&replan=1&city=seoul&reportDate=' + date);
  await page.locator('#planner-result .planner-tag').first().waitFor();
  await settled(page);
  assert.equal(await page.locator('.planner-controls').count(), 1);
  assert.equal(await page.locator('.ma-plan').count(), 0);
  await page.locator('#planner-result [data-planner=keep]').tap();
  await page.waitForURL(url => url.hash === '#home');
  assert.equal(await page.evaluate(() => state.conversation.at(-1).text), '원래 일정을 유지했어요.');
  assert.deepEqual(await page.evaluate(() => state.itinerary.map(stop => stop.place || stop.name)), ['chang', '성수 저녁 예약']);
});
