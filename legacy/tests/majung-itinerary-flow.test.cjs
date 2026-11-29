// Run with Playwright installed: node --test tests/majung-itinerary-flow.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
// The itinerary flow from the chat-first mockups (6-1, 8-2), end to end on a phone:
// ask for three days in the home chat → read dates, times and places in the chat card → save →
// reload → a fixed 18:00 booking → "it's raining" on the day → the booking stays → apply → reload.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;
const words = {
  ko: { plan: '27일부터 사흘 서울 여행', rain: '오늘 비 와서 다시 짜줘', dinner: '성수 저녁 약속', save: /^여행 저장 · 11월 27일\s*~\s*29일$/, apply: '변경안 적용',
    keep: '원래대로 둘래', kept: '원래 일정을 유지했어요.', keptBadge: '그대로 둠', undo: '실행 취소', removed: '빠짐', added: '새 일정', unchanged: '그대로', fixed: '고정 약속',
    quick: ['부모님과', '아이와', '더 알차게'], view: '내 일정 보기', explore: '실내 장소 찾기',
    range: /^11월 27일 \(금\)\s*~\s*29일 \(일\) · 3일 · 서울$/, today: /^오늘 11월 28일 \(토\) · 서울$/,
    savedLine: n => new RegExp('^일정을 저장했어요 · 11월 27일 \\(금\\)\\s*~\\s*29일 \\(일\\) · 방문 ' + n + '곳$'),
    applied: '변경안을 적용했어요', gap: /^실내로 바꿀 곳이 남아 있지 않아요 · (\d\d:\d\d)–(\d\d:\d\d) 비어 있어요$/ },
  en: { plan: 'Seoul trip for three days from the 27th', rain: "It's raining today, replan it", dinner: 'Seongsu dinner',
    save: /^Save trip · Nov 27\s*[–-]\s*29$/, apply: 'Apply changes', keep: 'Keep my plan', kept: 'I kept your original plan.', keptBadge: 'Kept', undo: 'Undo',
    removed: 'Removed', added: 'New stop', unchanged: 'Unchanged', fixed: 'Fixed booking',
    quick: ['With parents', 'With kids', 'Fit more in'], view: 'View saved itinerary', explore: 'Find indoor places',
    range: /^Fri, Nov 27\s*[–-]\s*Sun, Nov 29 · 3 days · Seoul$/, today: /^Today · Sat, Nov 28 · Seoul$/,
    savedLine: n => new RegExp('^Itinerary saved · Fri, Nov 27\\s*[–-]\\s*Sun, Nov 29 · ' + n + ' visits$'),
    applied: 'Changes applied', gap: /^No indoor stop is left to swap in · (\d\d:\d\d)–(\d\d:\d\d) is free$/ },
  ja: { plan: '27日から3日間のソウル旅行', rain: '今日は雨なので組み直して', dinner: '聖水の夕食', save: /^旅行を保存 · 11月27日\s*～\s*29日$/, apply: '変更案を適用',
    keep: '元のままにする', kept: '元の予定のままにしました。', undo: '元に戻す', removed: '取りやめ', added: '新しい予定', unchanged: 'そのまま', fixed: '固定の約束',
    quick: ['両親と', '子どもと', 'もっと詰める'], view: '私の予定を見る', explore: '屋内の場所を探す',
    range: /^11月27日\(金\)～29日\(日\) · 3日間 · ソウル$/, today: /^今日 · 11月28日\(土\) · ソウル$/,
    savedLine: n => new RegExp('^旅程を保存しました · 11月27日\\(金\\)～29日\\(日\\) · 訪問' + n + 'か所$'),
    applied: '変更を適用しました', gap: /^入れ替えられる屋内の場所が残っていません · (\d\d:\d\d)–(\d\d:\d\d)が空いています$/ },
  zh: { plan: '从27号开始首尔三天行程', rain: '今天下雨，帮我重新安排', dinner: '圣水晚餐', save: /^保存旅行 · 11月27日\s*至\s*29日$/, apply: '应用更改',
    keep: '保持原计划', kept: '已保留原计划。', undo: '撤销', removed: '取消', added: '新行程', unchanged: '不变', fixed: '固定预约',
    quick: ['和父母', '带孩子', '多安排一些'], view: '查看我的行程', explore: '查找室内地点',
    range: /^11月27日周五至29日周日 · 3天 · 首尔$/, today: /^今天 · 11月28日周六 · 首尔$/,
    savedLine: n => new RegExp('^已保存行程 · 11月27日周五至29日周日 · ' + n + '个地点$'),
    applied: '已应用更改', gap: /^没有可替换的室内地点 · (\d\d:\d\d)–(\d\d:\d\d)空出$/ },
};

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function phone(t, { lang = 'ko', width = 375, height = 740, large = false } = {}) {
  const context = await browser.newContext({ locale: { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' }[lang], timezoneId: 'Asia/Seoul',
    viewport: { width, height }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  // No model or weather service: the itinerary must stand on its own rules, so every run plans the same days.
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date('2026-11-26T10:00:00+09:00'));
  await page.goto(app + '#home');
  await page.locator('#askForm textarea').waitFor();
  if (large) await page.evaluate(() => { state.large = true; persist(); render(); });
  return page;
}

async function ask(page, text) {
  await page.goto(app + '#home');
  await page.locator('#askForm textarea').fill(text);
  await page.locator('#askForm [type=submit]').tap();
}

const settled = page => page.waitForFunction(() => plannerSession?.pending === false && !plannerSession.awaitingConditions);
const flat = text => text.replace(/\s+/g, ' ').trim();
const savedDays = page => page.evaluate(() => state.itinerary
  .filter(row => row.date >= '2026-11-27' && row.date <= '2026-11-29')
  .map(row => [row.date.slice(8), row.time, !!row.locked, nameOf(row)]).sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])));

// Planner rows are read as the traveler sees them: one time range and one place per row.
async function plannedRows(page) {
  return page.locator('#planner-result .planner-day').evaluateAll(days => days.map(day => ({
    title: day.querySelector('h3, h4, .planner-when, strong')?.textContent.trim() || '',
    rows: [...day.querySelectorAll('li')].map(row => row.innerText.replace(/\s+/g, ' ').trim()),
  })));
}

// What the open card's save or apply left in the conversation: its result line, then the link to the trip.
const planStatus = page => page.evaluate(() => state.conversation.filter(row => row.kind === 'chat-plan').at(-1)?.statusText || '');
// After a reload the finished card is frozen and keeps the same line.
async function frozenLine(page) {
  const done = page.locator('.ma-plan-frozen .ma-plan-done').last();
  await done.waitFor();
  return flat(await done.innerText());
}
// The plan opens as a card in the chat, not on the separate planner page.
const inChat = page => assert.ok(!new URL(page.url()).hash.startsWith('#planner'), page.url());

// Plan, save and add the traveler's fixed 18:00 booking, then report rain on the 28th at 09:00.
async function planSaveAndRain(page, say, { fuller = false } = {}) {
  await ask(page, say.plan);
  await page.locator('#planner-result .planner-day li').first().waitFor();
  await settled(page);
  if (fuller) {
    await page.locator('#planner-result [data-planner=quick][data-group=pace]').tap();
    await settled(page);
  }
  await page.locator('#planner-result [data-planner=save]').tap();
  await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
  await page.evaluate(name => {
    state.itinerary.push({ id: 'dinner-1128', date: '2026-11-28', time: '18:00', name, place: '', cost: 0, locked: true });
    persist();
  }, say.dinner);
  await page.clock.setFixedTime(new Date('2026-11-28T09:00:00+09:00'));
  const before = await savedDays(page);
  await ask(page, say.rain);
  await page.locator('#planner-result .planner-tag').first().waitFor();
  await settled(page);
  inChat(page);
  return before;
}

// Freed hours named on the card must not overlap a visit that is still on the day.
async function checkFreeHours(page, say) {
  const rows = (await plannedRows(page)).flatMap(day => day.rows);
  const removedOnly = rows.some(row => row.startsWith(say.removed)) && !rows.some(row => row.startsWith(say.added));
  const gap = page.locator('#planner-result .planner-gap');
  assert.equal(await gap.count(), removedOnly ? 1 : 0, JSON.stringify(rows));
  if (!removedOnly) return null;
  const [, from, to] = flat(await gap.innerText()).match(say.gap) || [];
  assert.ok(from && to && from < to, await gap.innerText());
  const visits = await page.evaluate(() => plannerSession.preview.days.find(day => day.date === '2026-11-28').stops.map(stop => [stop.time, stop.end]));
  for (const [start, end] of visits) assert.ok(!(start < to && from < end), from + '–' + to + ' overlaps a visit at ' + start + '–' + end);
  const explore = page.locator('#planner-result [data-action="go/explore"]');
  assert.equal(flat(await explore.innerText()), say.explore);
  const box = await explore.boundingBox();
  assert.ok(box.height >= 44 && box.width >= 44, JSON.stringify(box));
  return [from, to];
}

async function layout(page) {
  return page.evaluate(() => {
    const visible = node => node.getClientRects().length && !node.closest('details:not([open]) > :not(summary)');
    const controls = [...document.querySelectorAll('#planner-result button, #planner-result a[href], #planner-result summary')].filter(visible);
    const save = document.querySelector('#planner-result [data-planner=save]')?.getBoundingClientRect();
    const rows = [...document.querySelectorAll('#planner-result .planner-day li')].filter(visible).map(row => row.getBoundingClientRect());
    return {
      sideScroll: document.documentElement.scrollWidth > innerWidth,
      small: controls.map(control => [control.innerText.trim(), control.getBoundingClientRect()])
        .filter(([, box]) => box.height < 44 || box.width < 44).map(([label, box]) => label + ' ' + Math.round(box.width) + 'x' + Math.round(box.height)),
      covered: save ? rows.filter(row => row.top < save.bottom - 1 && save.top < row.bottom - 1).length : 0,
      saveBottom: Math.round(save?.bottom ?? Infinity),
      composerTop: Math.round(document.querySelector('#askForm')?.getBoundingClientRect().top ?? innerHeight),
    };
  });
}

for (const [lang, width, large] of [['ko', 360, true], ['ko', 375, false], ['en', 360, true], ['en', 375, false],
  ['ja', 360, true], ['ja', 375, false], ['zh', 360, true], ['zh', 375, false]]) {
  test(lang + ' ' + width + 'px' + (large ? ' large text' : '') +
    ': three days from the chat are saved, a rain replan keeps the 18:00 booking and survives a reload', async t => {
    const say = words[lang];
    const page = await phone(t, { lang, width, large });

    // 1. One sentence in the home chat opens three dated days of visits.
    await ask(page, say.plan);
    await page.locator('#planner-result .planner-day li').first().waitFor();
    await settled(page);
    inChat(page);
    assert.match(flat(await page.locator('#planner-result .planner-range').innerText()), say.range);
    const days = await plannedRows(page);
    assert.equal(days.length, 3);
    for (const day of days) {
      assert.ok(day.rows.length >= 1, JSON.stringify(day));
      // The first draft is a short table: one start time and one place per row.
      for (const row of day.rows) {
        assert.match(row, /^\d\d:\d\d [^–\s]/, row);
        if (lang !== 'ko') assert.doesNotMatch(row, /[가-힣]/, row);
        if (lang === 'ja' || lang === 'zh') assert.doesNotMatch(row, /[A-Za-z]{3,}/, row);
      }
    }
    const shown = days.flatMap(day => day.rows);
    // The draft is tuned with one tap; the save stays the only button in the card's main area.
    assert.deepEqual((await page.locator('#planner-result [data-planner=quick]').allInnerTexts()).map(flat), say.quick);
    const primary = (await page.locator('#planner-result .planner-primary button:visible').allInnerTexts()).map(flat);
    assert.equal(primary.length, 1, JSON.stringify(primary));
    assert.match(primary[0], say.save);
    let checked = await layout(page);
    assert.deepEqual([checked.sideScroll, checked.small, checked.covered], [false, [], 0]);
    // The save sits on the first screen, above the message box (mockup 6-1: save, then the chips).
    assert.ok(checked.saveBottom <= checked.composerTop, 'save at ' + checked.saveBottom + ', message box at ' + checked.composerTop);

    // 2. One save keeps the trip dates and every visit, also after a reload.
    const save = page.locator('#planner-result [data-planner=save]');
    assert.match(flat(await save.innerText()), say.save);
    await save.tap();
    await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
    // The card keeps what was saved, a link to the trip, and Undo in place of the save.
    const savedLine = await planStatus(page);
    assert.match(savedLine, say.savedLine(shown.length));
    assert.equal(flat(await page.locator('#planner-result [role=status]').innerText()), savedLine + ' ' + say.view);
    assert.deepEqual((await page.locator('#planner-result .planner-primary button:visible').allInnerTexts()).map(flat), [say.undo]);
    await page.reload();
    await page.waitForFunction(() => typeof state !== 'undefined');
    assert.equal(await frozenLine(page), savedLine + ' ' + say.view);
    const saved = await savedDays(page);
    assert.equal(saved.length, shown.length);
    assert.deepEqual(saved.map(([, time, , name]) => time + ' ' + name), shown);
    assert.deepEqual(await page.evaluate(() => [state.trip.arrival, state.trip.departure]), ['2026-11-27', '2026-11-29']);

    // 3. A booking the traveler fixed at 18:00 on the rainy day.
    await page.evaluate(name => {
      state.itinerary.push({ id: 'dinner-1128', date: '2026-11-28', time: '18:00', name, place: '', cost: 0, locked: true });
      persist();
    }, say.dinner);
    await page.clock.setFixedTime(new Date('2026-11-28T09:00:00+09:00'));

    // 4. "It's raining" on the day: outdoor visits leave, the booking is shown unchanged.
    await ask(page, say.rain);
    await page.locator('#planner-result .planner-tag').first().waitFor();
    await settled(page);
    inChat(page);
    assert.match(flat(await page.locator('#planner-result .planner-range').innerText()), say.today);
    assert.deepEqual((await page.locator('#planner-result .planner-primary button:visible').allInnerTexts()).map(flat), [say.apply, say.keep]);
    await checkFreeHours(page, say);
    const rainRows = (await plannedRows(page)).flatMap(day => day.rows);
    const booking = rainRows.find(row => row.includes('18:00') && row.includes(say.dinner));
    assert.ok(booking, JSON.stringify(rainRows));
    assert.ok(booking.startsWith(say.unchanged) && booking.includes(say.fixed), booking);
    assert.ok(rainRows.some(row => row.startsWith(say.removed)), JSON.stringify(rainRows));
    assert.ok(!rainRows.some(row => row.startsWith(say.removed) && row.includes(say.dinner)));
    checked = await layout(page);
    assert.deepEqual([checked.sideScroll, checked.small, checked.covered], [false, [], 0]);

    // 5. Apply, reload: the removed visit is gone and the 18:00 booking is still fixed.
    const apply = page.locator('#planner-result [data-planner=save]');
    assert.equal(flat(await apply.innerText()), say.apply);
    const removed = rainRows.filter(row => row.startsWith(say.removed)).map(row => row.slice(say.removed.length).replace(/^\s*\d\d:\d\d\s*/, ''));
    assert.ok(removed.every(Boolean), JSON.stringify(removed));
    await apply.tap();
    await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
    const record = await planStatus(page);
    assert.ok(record.startsWith(say.applied + ' · ') && record.includes('18:00 ' + say.dinner + ' ' + say.unchanged), record);
    assert.deepEqual((await page.locator('#planner-result .planner-primary button:visible').allInnerTexts()).map(flat), [say.undo]);
    await page.reload();
    await page.waitForFunction(() => typeof state !== 'undefined');
    assert.equal(await frozenLine(page), record + ' ' + say.view);
    const rainyDay = (await savedDays(page)).filter(([date]) => date === '28');
    assert.deepEqual(rainyDay.filter(([, , locked]) => locked), [['28', '18:00', true, say.dinner]]);
    for (const name of removed) assert.ok(!rainyDay.some(row => row[3] === name), name + ' ' + JSON.stringify(rainyDay));
    assert.ok(rainyDay.length >= 2, JSON.stringify(rainyDay));
  });
}

for (const [lang, width, large] of [['ko', 375, false], ['en', 360, true]]) {
  test(lang + ' ' + width + 'px: “keep my plan” leaves the rainy day as it was and says so in the card', async t => {
    const say = words[lang];
    const page = await phone(t, { lang, width, large });
    const before = await planSaveAndRain(page, say);
    await page.locator('#planner-result [data-planner=keep]').tap();
    const status = page.locator('#planner-result [role=status]');
    await page.waitForFunction(text => document.querySelector('#planner-result [role=status]')?.innerText.trim() === text, say.kept);
    inChat(page);
    assert.equal(flat(await page.locator('#planner-result .ma-plan-badge').innerText()), say.keptBadge);
    assert.equal(await page.locator('#planner-result .planner-primary button:visible').count(), 0);
    assert.equal(flat(await status.innerText()), say.kept);
    assert.deepEqual(await savedDays(page), before);
    await page.reload();
    await page.waitForFunction(() => typeof state !== 'undefined');
    assert.equal(await frozenLine(page), say.kept);
    assert.deepEqual(await savedDays(page), before);
  });
}

for (const [lang, width, large] of [['ko', 360, true], ['en', 375, false], ['ja', 360, true], ['zh', 375, false]]) {
  test(lang + ' ' + width + 'px' + (large ? ' large text' : '') +
    ': when no indoor stop is left the card names truly free hours and offers one next step', async t => {
    const say = words[lang];
    const page = await phone(t, { lang, width, large });
    // A fuller draft uses every verified indoor place across the trip, so the rainy day has none left to swap in.
    await planSaveAndRain(page, say, { fuller: true });
    const free = await checkFreeHours(page, say);
    assert.ok(free, 'a removed visit without a replacement names the freed hours');
    const checked = await layout(page);
    assert.deepEqual([checked.sideScroll, checked.small], [false, []]);
    await page.locator('#planner-result [data-action="go/explore"]').tap();
    await page.waitForURL(url => url.hash.startsWith('#explore'));
  });
}
