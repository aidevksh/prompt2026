// Run with Playwright installed: node --test tests/majung-itinerary-mockup.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
// The itinerary scenes of docs/majung-chat-first-mockups.html (6-1, 6-2, 8-2, 4-2) without a model or weather service.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;
const date = '2026-11-28';

async function phone(t, browser, { locale = 'ko-KR', width = 375, height = 812, time = date + 'T20:14:00+09:00', itinerary } = {}) {
  const page = await browser.newPage({ locale, viewport: { width, height }, isMobile: true, hasTouch: true });
  t.after(() => page.close());
  page.setDefaultTimeout(8000);
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date(time));
  if (itinerary) await page.addInitScript(rows => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary: rows }));
  }, itinerary);
  await page.goto(app + '#home');
  return page;
}

async function ask(page, text) {
  await page.locator('#askForm textarea').fill(text);
  await page.locator('#askForm [type=submit]').tap();
}

const settled = page => page.waitForFunction(() => plannerSession?.pending === false && !plannerSession.awaitingConditions);
const lastTurn = page => page.evaluate(() => state.conversation.at(-1)?.text || '');
// The itinerary card keeps its result line on its own row in the conversation.
const cardLine = page => page.evaluate(() => state.conversation.findLast(row => row.kind === 'chat-plan')?.statusText || '');
const afternoon = [
  { id: 'forest', place: 'seoulForestWalk', date, time: '16:00', cost: 0 },
  { id: 'dinner', name: '성수 저녁 예약', date, time: '18:00', cost: 0, locked: true },
];

test('6-1 “4일부터 4일간 서울, 짜 줘” opens a four-day draft with absolute dates', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser);
  const expected = { scope: 'request', start: '2026-12-04', end: '2026-12-07', basis: date, city: 'seoul' };
  assert.deepEqual(await page.evaluate(q => plannerChatRequest(q), '4일부터 4일간 서울, 짜 줘'), expected);
  assert.deepEqual(await page.evaluate(q => plannerChatRequest(q), "I'm in Seoul from the 4th for 4 days. Plan it for me."), expected);
  assert.equal(await page.evaluate(q => plannerChatRequest(q), '4일부터 4일간 서울 날씨 어때'), null);
  await ask(page, '4일부터 4일간 서울, 짜 줘');
  await settled(page);
  assert.match(await page.locator('#planner-result .planner-range').innerText(), /^12월 4일 \(금\)\s*~\s*7일 \(월\) · 4일 · 서울$/);
  assert.match((await page.locator('#planner-result .ma-day-label').innerText()).replace(/\s+/g, ' '), /^초안 · /);
});

test('6-2 a companion tap is said in the chat, updates the same card, marks what changed and can be undone', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser, { width: 360, height: 740 });
  await ask(page, '4일부터 4일간 서울, 짜 줘');
  await settled(page);
  const result = page.locator('#planner-result');
  // The save button comes before the tweaks, so the tweaks never push it down.
  assert.ok(await result.evaluate(node => node.querySelector('.planner-primary').compareDocumentPosition(node.querySelector('.planner-quick')) & Node.DOCUMENT_POSITION_FOLLOWING));
  const before = await result.locator('.planner-day li').allInnerTexts();
  const card = await page.evaluate(() => plannerSession.chat);
  await result.locator('[data-planner=quick][data-group=companion][data-value=parents]').tap();
  await settled(page);
  assert.equal(await page.evaluate(() => plannerPreferences.companion), 'parents');
  // The chip joins the conversation as the traveler's words, and the same card follows them.
  assert.deepEqual(await page.evaluate(() => state.conversation.slice(-2).map(row => [row.role, row.kind, row.text || row.id])),
    [['user', 'text', '부모님과'], ['assistant', 'chat-plan', card]]);
  assert.equal(await page.locator('.ma-plan').count(), 1);
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '바뀜');
  assert.equal(await result.locator('[data-planner=quick][data-value=parents]').getAttribute('aria-pressed'), 'true');
  // Either rows carry words for what moved, or one sentence says nothing did.
  const tags = await result.locator('.planner-tag').allInnerTexts();
  const sentence = await result.locator('.planner-change, .ma-plan-title').allInnerTexts();
  assert.ok(tags.length > 0 || /같아요/.test(sentence.join(' ')), JSON.stringify({ tags, sentence }));
  for (const tag of tags) assert.ok(['새 일정', '빠짐', '당김', '미룸', '그대로'].includes(tag), tag);
  assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['여행 저장 · 12월 4일~7일', '바꾸기 전으로']);
  await result.locator('[data-planner=undo]').tap();
  await settled(page);
  assert.equal(await page.evaluate(() => plannerPreferences.companion), 'any');
  assert.equal(await result.locator('.planner-tag').count(), 0);
  assert.equal(await result.locator('[data-planner=undo]').count(), 0);
  assert.deepEqual(await result.locator('.planner-day li').allInnerTexts(), before);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // Saving turns the card into its result line.
  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  assert.doesNotMatch(await result.locator('[role=status]').innerText(), /·\s*내 일정 보기/);
  assert.match(await cardLine(page), /^일정을 저장했어요 · 12월 4일 \(금\)\s*~\s*7일 \(월\) · 방문 \d+곳$/);
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '저장함');
});

for (const [locale, words, header, title, why, apply] of [
  ['ko-KR', '비 와서 망했어. 저녁 전 산책 못 하겠어', /^다시 짜기 · 11월 28일 토요일 · 15:40부터$/, '18:00 예약은 그대로, 실내로 바꿔요',
    '이유: 15:40에 알려준 비 · 오늘 일정만 바뀌어요', '이 일정으로 변경'],
  ['en-US', "It's pouring. My walk before dinner is ruined.", /^Replan · Saturday, November 28 · from 15:40$/, 'Keep your 18:00 booking, go indoors',
    'Why: rain you reported at 15:40 · only today changes', 'Apply change'],
]) {
  test('8-2 ' + locale + ' a rain complaint shows the swap in chat and keeps the booking', async t => {
    const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
    t.after(() => browser.close());
    const page = await phone(t, browser, { locale, time: date + 'T15:40:00+09:00', itinerary: afternoon });
    await ask(page, words);
    const card = page.locator('.ma-day-card').last();
    await card.waitFor();
    assert.match(await card.locator('.ma-day-label').innerText(), header);
    assert.equal(await card.locator('h3').innerText(), title);
    assert.equal(await card.locator('.ma-day-why').innerText(), why);
    assert.equal(await card.locator('.ma-day-anchor b').count(), 1);
    await card.getByRole('button', { name: apply }).tap();
    await page.waitForFunction(() => state.itinerary.some(stop => stop.place === 'seongsuExhibit'));
    const saved = await page.evaluate(() => state.itinerary.map(stop => [stop.time, stop.place || stop.name, !!stop.locked]));
    assert.deepEqual(saved.find(([time]) => time === '18:00'), ['18:00', '성수 저녁 예약', true]);
  });
}

test('8-2 the rain preview in the chat offers “Keep my plan”, and each card keeps its choice', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const rows = [
    { id: 'palace', place: 'chang', date, time: '10:00', cost: 0 },
    { id: 'dinner', name: '성수 저녁 예약', date, time: '18:00', cost: 0, locked: true },
  ];
  const page = await phone(t, browser, { time: date + 'T09:00:00+09:00', itinerary: rows });
  await ask(page, '오늘 비 와서 다시 짜줘');
  await settled(page);
  const result = page.locator('#planner-result');
  assert.equal(new URL(page.url()).hash, '#assistant');
  assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['변경안 적용', '원래대로 둘래']);
  await result.locator('[data-planner=keep]').tap();
  await result.locator('[role=status]').filter({ hasText: '원래 일정을 유지했어요.' }).waitFor();
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '그대로 둠');
  assert.equal(await result.locator('.planner-primary button').count(), 0);
  assert.equal(await cardLine(page), '원래 일정을 유지했어요.');
  assert.deepEqual(await page.evaluate(() => state.itinerary.map(stop => stop.place || stop.name)), ['chang', '성수 저녁 예약']);

  await ask(page, '오늘 비 와서 다시 짜줘');
  await settled(page);
  // The kept card stays in the conversation as it was; the new preview is the live one.
  assert.equal(await page.locator('.ma-plan-frozen .ma-plan-badge').innerText(), '그대로 둠');
  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').waitFor();
  assert.match(await cardLine(page), /^변경안을 적용했어요 · [^]*18:00 성수 저녁 예약 그대로$/);
  assert.equal(await result.locator('.ma-plan-badge').innerText(), '적용함');
});

test('8-2 a stop removed with nothing in its place names the free hours and one next step', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser);
  const free = rows => page.evaluate(rows => plannerFreeGap({ input: { now: { date: '2026-11-28', time: '09:00' } } }, { date: '2026-11-28' }, rows), rows);
  assert.equal(await free([{ at: '10:55', removed: true, tag: '빠짐' }, { at: '18:00', end: '18:00', tag: '그대로' }]),
    '실내로 바꿀 곳이 남아 있지 않아요 · 10:55–18:00 비어 있어요');
  // t1b9's model-run case: a museum moved to 10:00, so the 20-minute gap before it is travel, not free time.
  assert.equal(await free([{ at: '09:40', removed: true }, { at: '10:00', end: '11:00', tag: '당김' }, { at: '18:00', end: '18:00' }]),
    '실내로 바꿀 곳이 남아 있지 않아요 · 11:00–18:00 비어 있어요');
  // t1b9's case: museums moved into the freed morning, so the free hours start after the last one.
  assert.equal(await free([
    { at: '09:40', removed: true, tag: '빠짐' },
    { at: '09:40', end: '10:35', tag: '당김' },
    { at: '11:25', end: '12:45', tag: '당김' },
    { at: '18:00', end: '18:00', tag: '그대로' },
  ]), '실내로 바꿀 곳이 남아 있지 않아요 · 12:45–18:00 비어 있어요');
  assert.equal(await free([{ at: '16:00', removed: true }, { at: '10:00', end: '11:00' }]), '실내로 바꿀 곳이 남아 있지 않아요 · 16:00부터 비어 있어요');
  assert.equal(await page.evaluate(() => plannerFreeGap({ input: { now: { date: '2026-11-28', time: '09:00' } } }, { date: '2026-11-28' },
    [{ at: '10:55', removed: true }, { at: '10:55', tag: '새 일정' }])), '');
});

test('4-2 “서울숲 산책 내일 10시로 옮겨줘” moves the day and time at once, and Undo puts it back', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const slot = (page, id) => page.evaluate(id => {
    const row = state.itinerary.find(stop => stop.id === id);
    return [row.date, row.time, !!row.locked];
  }, id);
  for (const [locale, words, time] of [['ko-KR', '서울숲 산책 내일 10시로 옮겨줘', '10:00'], ['en-US', 'Move the forest walk to tomorrow', '16:00']]) {
    const page = await phone(t, browser, { locale, time: date + 'T15:40:00+09:00', itinerary: afternoon });
    await ask(page, words);
    // A single move is reversible, so it applies without a confirmation form.
    const moved = page.locator('.ma-move-card[data-move=moved]').last();
    await moved.waitFor();
    assert.equal(await page.locator('form[data-form=item]').count(), 0, locale);
    assert.deepEqual(await slot(page, 'forest'), ['2026-11-29', time, false], locale);
    assert.deepEqual(await slot(page, 'dinner'), [date, '18:00', true], locale);
    await moved.locator('[data-action^="chat/undo-move/"]').tap();
    await page.locator('.ma-move-card[data-move=undone]').waitFor();
    assert.deepEqual(await slot(page, 'forest'), [date, '16:00', false], locale);
  }
});

test('dates read the same in titles and headings', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser);
  const label = (lang, dates) => page.evaluate(([lang, dates]) => { state.lang = lang; return plannerDatesLabel(dates); }, [lang, dates]);
  assert.equal(await label('ja', ['2026-11-27', '2026-11-29']), '11月27日(金)～29日(日)');
  assert.equal(await label('ja', ['2026-11-27']), '11月27日(金)');
  assert.equal(await label('zh', ['2026-11-27', '2026-11-29']), '11月27日周五至29日周日');
  assert.equal(await label('ja', ['2026-11-30', '2026-12-01']), '11月30日(月)～12月1日(火)');
});
