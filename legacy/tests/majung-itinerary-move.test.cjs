// Run with Playwright installed: node --test tests/majung-itinerary-move.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
// Mockup 4-2 on a phone: saying "move the forest walk to tomorrow morning" moves that one stop
// at once, the card shows before / after / the 18:00 booking that stays, and Undo puts the stop
// back on its old date and time. Moves into a fixed booking or another stop are not applied,
// a fixed booking is never moved by voice, and a rain replan still waits for Apply.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;
const words = {
  ko: { move: '서울숲 산책 내일 아침으로 옮겨줘', intoBooking: '서울숲 산책 18:30으로 옮겨줘', intoStop: '서울숲 산책 내일 13:30으로 옮겨줘',
    booking: '성수 저녁 약속 내일로 옮겨줘', rain: '비 와서 서울숲 산책 오후에 실내로 바꿔줘',
    later: '서울숲 산책 30분 미뤄줘', undoWord: '취소', closing: '창덕궁 내일 16:30으로 옮겨줘', closingHead: '폐관 전에 끝나지 않아 옮기지 않았어요',
    label: '일정 변경 · 완료', moved: '일정을 옮겼어요', undo: '실행 취소', undone: '되돌렸어요', undoneLabel: '일정 변경 · 되돌림',
    beforeWord: '옮기기 전', afterWord: '옮긴 뒤', stays: '예약 그대로', earlier: '18:00 고정 약속 전',
    notMoved: '일정 변경 · 옮기지 않음', overlapsBooking: '고정 약속과 겹쳐서 옮기지 않았어요', overlapsStop: '다른 일정과 겹쳐서 옮기지 않았어요',
    retry: time => time + ' 시작으로 옮기기', fixed: '고정한 약속이라 그대로 뒀어요' },
  en: { move: 'Move the forest walk to tomorrow morning', intoBooking: 'Move the forest walk to 18:30', intoStop: 'Move the forest walk to tomorrow 13:30',
    booking: 'Move the dinner in Seongsu to tomorrow', rain: "It's pouring. My walk before dinner is ruined.",
    later: 'Push the forest walk back 30 minutes', undoWord: 'Undo', closing: 'Move Changdeokgung to tomorrow 16:30',
    closingHead: "It wouldn't end before closing, so I didn't move it",
    label: 'Itinerary updated · Done', moved: 'Stop moved', undo: 'Undo', undone: 'Undone', undoneLabel: 'Itinerary updated · Undone',
    beforeWord: 'Before', afterWord: 'After', stays: 'Booking unchanged', earlier: 'Before your 18:00 booking',
    notMoved: 'Itinerary · Not moved', overlapsBooking: "That overlaps a fixed booking, so I didn't move it",
    overlapsStop: "That overlaps another stop, so I didn't move it", retry: time => 'Move to ' + time, fixed: "That's a fixed booking, so it stays" },
  ja: { move: 'ソウルの森の散歩を明日の朝に移して', intoBooking: 'ソウルの森の散歩を18:30に移して', intoStop: 'ソウルの森の散歩を明日の13:30に移して',
    booking: '聖水での夕食の約束を明日に移して',
    later: 'ソウルの森の散歩を30分遅らせて', undoWord: '元に戻して', closing: '昌徳宮を明日の16:30に移して', closingHead: '閉館までに終わらないので移していません',
    label: '予定の変更 · 完了', moved: '予定を移しました', undo: '元に戻す', undone: '元に戻しました', undoneLabel: '予定の変更 · 元に戻しました',
    beforeWord: '移す前', afterWord: '移した後', stays: '予約はそのまま', earlier: '18:00の固定の約束の前',
    notMoved: '予定 · 移していません', overlapsBooking: '固定の約束と重なるので移していません', overlapsStop: 'ほかの予定と重なるので移していません',
    retry: time => time + '開始に移す', fixed: '固定の約束なのでそのままにしました' },
  zh: { move: '把首尔林散步改到明天上午', intoBooking: '把首尔林散步改到18:30', intoStop: '把首尔林散步改到明天13:30',
    booking: '把圣水晚餐约定改到明天',
    later: '把首尔林散步推迟30分钟', undoWord: '撤销', closing: '把昌德宫改到明天16:30', closingHead: '闭馆前无法结束，所以没有调整',
    label: '行程调整 · 完成', moved: '行程已调整', undo: '撤销', undone: '已撤销', undoneLabel: '行程调整 · 已撤销',
    beforeWord: '调整前', afterWord: '调整后', stays: '预约不变', earlier: '在18:00固定预约之前',
    notMoved: '行程 · 未调整', overlapsBooking: '与固定预约时间重叠，所以没有调整', overlapsStop: '与其他行程时间重叠，所以没有调整',
    retry: time => '改为' + time + '开始', fixed: '这是固定预约，保持不变' },
};

// The mockup's Saturday: a 16:30 walk, the traveler's 18:00 booking, and a palace visit on Sunday afternoon.
const walk = { id: 'forest-walk', place: 'seoulForestWalk', date: '2026-11-28', time: '16:30', name: '', cost: 0, locked: false };
const dinner = { id: 'dinner', place: 'seongsuDinner', date: '2026-11-28', time: '18:00', name: '', cost: 0, locked: true };
const palace = { id: 'palace-1129', place: 'chang', date: '2026-11-29', time: '13:00', end: '14:05', name: '', cost: 3000, locked: false };

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function phone(t, { lang, width, large }) {
  const context = await browser.newContext({ locale: { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' }[lang], timezoneId: 'Asia/Seoul',
    viewport: { width, height: 740 }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  // No model: the move must stand on the app's own rules.
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date('2026-11-28T16:02:00+09:00'));
  await page.goto(app + '#home');
  await page.locator('#askForm textarea').waitFor();
  await page.evaluate(({ rows, large }) => {
    Object.assign(state.trip, { arrival: '2026-11-27', departure: '2026-11-29' });
    delete state.trip.sampleDates;
    state.itinerary = rows;
    state.conversation = [];
    state.large = large;
    persist();
    render();
  }, { rows: [walk, dinner, palace], large });
  return page;
}

async function say(page, text) {
  await page.locator('#askForm textarea').fill(text);
  await page.locator('#askForm [type=submit]').tap();
}

const flat = text => text.replace(/\s+/g, ' ').trim();
const stop = (page, id) => page.evaluate(id => state.itinerary.find(row => row.id === id), id);
const when = (page, lang, date, time) => page.evaluate(({ lang, date, time }) => new Intl.DateTimeFormat(lang,
  { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(date + 'T12:00:00Z')) + ' ' + time, { lang, date, time });
const card = page => page.locator('.ma-assistant-msg .ma-move-card').last();
const lastAnswer = async page => flat(await page.locator('.ma-assistant-msg .ma-answer').last().innerText());

// Row text by what it says about the change, read as the traveler sees it.
const rows = target => target.locator('.ma-move-row, .ma-day-anchor').evaluateAll(list => list.map(row =>
  [row.dataset.change || 'kept-booking', row.innerText.replace(/\s+/g, ' ').trim()]));

async function fits(page, target, lang) {
  const report = await target.evaluate(node => {
    const box = node.getBoundingClientRect();
    const small = [...node.querySelectorAll('button, a[href]')].filter(el => el.getClientRects().length)
      .map(el => el.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).map(r => [r.width, r.height]);
    const clipped = [...node.querySelectorAll('*')].filter(el => el.scrollWidth > el.clientWidth + 1 &&
      getComputedStyle(el).overflowX !== 'visible').length;
    return { side: document.documentElement.scrollWidth > innerWidth, left: box.left, right: box.right - innerWidth, small, clipped,
      text: node.innerText };
  });
  assert.equal(report.side, false, 'page scrolls sideways');
  assert.ok(report.left >= 0 && report.right <= 0, JSON.stringify(report));
  assert.deepEqual(report.small, [], 'controls under 44px');
  assert.equal(report.clipped, 0, 'clipped text');
  if (lang !== 'ko') assert.doesNotMatch(report.text, /[가-힣]/, report.text);
  if (lang === 'ja' || lang === 'zh') assert.doesNotMatch(report.text, /[A-Za-z]/, report.text);
}

for (const [lang, width, large] of [['ko', 360, true], ['ko', 375, false], ['en', 360, true], ['en', 375, false],
  ['ja', 360, true], ['ja', 375, false], ['zh', 360, true], ['zh', 375, false]]) {
  const w = words[lang];
  test(`${lang} ${width}px${large ? ' large text' : ''}: one spoken move applies at once, Undo puts it back`, async t => {
    const page = await phone(t, { lang, width, large });
    const was = await when(page, lang, '2026-11-28', '16:30');
    const now = await when(page, lang, '2026-11-29', '10:00');
    const booking = await when(page, lang, '2026-11-28', '18:00');
    const dinnerName = await page.evaluate(row => nameOf(row), dinner);
    const walkName = await page.evaluate(row => nameOf(row), walk);

    // 4-2: moved without a confirmation step; the card says what changed and what stays.
    await say(page, w.move);
    const moved = card(page);
    await moved.locator('[data-action^="chat/undo-move/"]').waitFor();
    assert.equal(await moved.getAttribute('data-move'), 'moved');
    assert.equal(flat(await moved.locator('.ma-day-label').innerText()), w.label);
    assert.equal(flat(await moved.locator('h3').innerText()), w.moved);
    assert.deepEqual(await rows(moved), [
      ['before', `${w.beforeWord} ${was} ${walkName}`],
      ['after', `${w.afterWord} ${now} ${walkName}`],
      ['kept-booking', `${booking} · ${dinnerName} ${w.stays}`],
    ]);
    assert.deepEqual(await stop(page, 'forest-walk'), { ...walk, date: '2026-11-29', time: '10:00' });
    assert.deepEqual(await stop(page, 'dinner'), dinner);
    assert.ok(flat(await page.locator('#chat-status').innerText()).startsWith(w.moved + ' · '));
    await fits(page, moved, lang);

    // The move and its Undo survive a reload.
    await page.reload();
    await card(page).locator('[data-action^="chat/undo-move/"]').waitFor();
    assert.deepEqual(await stop(page, 'forest-walk'), { ...walk, date: '2026-11-29', time: '10:00' });

    await card(page).locator('[data-action^="chat/undo-move/"]').tap();
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="undone"]').waitFor();
    assert.equal(flat(await page.locator('.ma-user-msg').last().innerText()).replace(/^\S+\s/, ''), w.undo);
    assert.equal(await lastAnswer(page), `${w.undone} · ${walkName} ${was}`);
    assert.deepEqual(await stop(page, 'forest-walk'), walk);
    assert.deepEqual(await stop(page, 'dinner'), dinner);
    const undone = page.locator('.ma-assistant-msg .ma-move-card[data-move="undone"]');
    assert.equal(flat(await undone.locator('.ma-day-label').innerText()), w.undoneLabel);
    assert.equal(await undone.locator('[data-action^="chat/undo-move/"]').count(), 0);
    await page.reload();
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="undone"]').waitFor();
    assert.deepEqual(await stop(page, 'forest-walk'), walk);

    // "30 minutes later" keeps the day; the card notes it still ends before the 18:00 booking.
    // Undo said in words works like the button.
    await say(page, w.later);
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="moved"]').last().waitFor();
    assert.deepEqual(await stop(page, 'forest-walk'), { ...walk, time: '17:00' });
    assert.deepEqual((await rows(card(page)))[1], ['after', `${w.afterWord} ${await when(page, lang, '2026-11-28', '17:00')} ${walkName} ${w.earlier}`]);
    await say(page, w.undoWord);
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="undone"]').nth(1).waitFor();
    assert.equal(await lastAnswer(page), `${w.undone} · ${walkName} ${was}`);
    assert.deepEqual(await stop(page, 'forest-walk'), walk);

    // Into the 18:00 booking: nothing moves, the booking is named, and the latest start that
    // still ends before it is offered.
    await say(page, w.intoBooking);
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="blocked"]').last().waitFor();
    const blocked = card(page);
    assert.equal(flat(await blocked.locator('.ma-day-label').innerText()), w.notMoved);
    assert.equal(flat(await blocked.locator('h3').innerText()), w.overlapsBooking);
    assert.deepEqual((await rows(blocked)).map(([kind]) => kind), ['kept', 'fixed']);
    assert.ok((await rows(blocked))[1][1].endsWith(`${booking} ${dinnerName}`), JSON.stringify(await rows(blocked)));
    assert.equal(flat(await blocked.locator('[data-action^="chat/move/"]').innerText()), w.retry('17:00'));
    assert.deepEqual(await stop(page, 'forest-walk'), walk);
    await fits(page, blocked, lang);

    // Into another stop: nothing moves, and the first free start that day is offered.
    await say(page, w.intoStop);
    await page.locator(`.ma-assistant-msg .ma-move-card[data-move="blocked"] [data-action^="chat/move/"]`).last().waitFor();
    const busy = card(page);
    assert.equal(flat(await busy.locator('h3').innerText()), w.overlapsStop);
    assert.deepEqual(await stop(page, 'forest-walk'), walk);
    const retry = busy.locator('[data-action^="chat/move/"]');
    assert.equal(flat(await retry.innerText()), w.retry('14:05'));
    await fits(page, busy, lang);
    await retry.tap();
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="moved"]').last().waitFor();
    assert.deepEqual(await stop(page, 'forest-walk'), { ...walk, date: '2026-11-29', time: '14:05' });
    assert.deepEqual(await stop(page, 'palace-1129'), palace);

    // A start inside entry hours still has to finish before closing (17:30 in November):
    // the latest start that does is offered.
    await say(page, w.closing);
    await page.locator('.ma-assistant-msg .ma-move-card[data-move="blocked"] [data-action^="chat/move/"]').last().waitFor();
    const closing = card(page);
    assert.equal(flat(await closing.locator('h3').innerText()), w.closingHead);
    assert.deepEqual(await stop(page, 'palace-1129'), palace);
    await fits(page, closing, lang);
    assert.equal(flat(await closing.locator('[data-action^="chat/move/"]').innerText()), w.retry('16:25'));
    await closing.locator('[data-action^="chat/move/"]').tap();
    await page.waitForFunction(() => state.itinerary.find(row => row.id === 'palace-1129').time === '16:25');
    assert.deepEqual(await stop(page, 'palace-1129'), { ...palace, time: '16:25', end: '17:30' });

    // The fixed booking itself is not moved by voice.
    await say(page, w.booking);
    await page.waitForFunction(text => [...document.querySelectorAll('.ma-assistant-msg .ma-answer')].at(-1)?.innerText.includes(text), w.fixed);
    assert.deepEqual(await stop(page, 'dinner'), dinner);
  });
}

// 8-2 still previews: a rain sentence that names the stop changes nothing until Apply.
for (const lang of ['ko', 'en']) {
  test(`${lang}: a rain replan for the walk is a preview, not a move`, async t => {
    const page = await phone(t, { lang, width: 375, large: false });
    await say(page, words[lang].rain);
    // The replan opens as a preview in the chat or on the planner; either way nothing is saved yet.
    await page.waitForFunction(() => location.hash.startsWith('#planner') || document.querySelector('.ma-assistant-msg .ma-answer'));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.ma-move-card').count(), 0);
    assert.deepEqual(await stop(page, 'forest-walk'), walk);
    assert.deepEqual(await stop(page, 'dinner'), dinner);
  });
}
