// Run with Playwright installed: node --test tests/majung-itinerary-flow.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
// The itinerary flow from the chat-first mockups (6-1, 8-2), end to end on a phone:
// ask for three days in the home chat → read dates, times and places → save → reload →
// a fixed 18:00 booking → "it's raining" on the day → the booking stays → apply → reload.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;
const words = {
  ko: { plan: '27일부터 사흘 서울 여행', rain: '오늘 비 와서 다시 짜줘', dinner: '성수 저녁 약속', save: '여행 날짜와 일정 저장', apply: '변경안 적용',
    removed: '빠짐', earlier: '당김', unchanged: '그대로', fixed: '고정 약속', range: /^11월 27일 \(금\)\s*~\s*29일 \(일\) · 3일 · 서울$/ },
  en: { plan: 'Seoul trip for three days from the 27th', rain: "It's raining today, replan it", dinner: 'Seongsu dinner',
    save: 'Save trip dates and itinerary', apply: 'Apply changes', removed: 'Removed', earlier: 'Moved earlier', unchanged: 'Unchanged',
    fixed: 'Fixed booking', range: /^Fri, Nov 27\s*[–-]\s*Sun, Nov 29 · 3 days · Seoul$/ },
  ja: { plan: '27日から3日間のソウル旅行', rain: '今日は雨なので組み直して', dinner: '聖水の夕食', save: '旅行期間と予定を保存', apply: '変更案を適用',
    removed: '取りやめ', earlier: '前倒し', unchanged: 'そのまま', fixed: '固定の約束', range: /11.27.*29.*3日間 · ソウル$/ },
  zh: { plan: '从27号开始首尔三天行程', rain: '今天下雨，帮我重新安排', dinner: '圣水晚餐', save: '保存旅行日期和行程', apply: '应用更改',
    removed: '取消', earlier: '提前', unchanged: '不变', fixed: '固定预约', range: /11.27.*29.*3天 · 首尔$/ },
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
    await page.waitForURL(url => url.hash.includes('start=2026-11-27') && url.hash.includes('end=2026-11-29'));
    await page.locator('#planner-result .planner-day li').first().waitFor();
    await settled(page);
    assert.match(flat(await page.locator('#planner-result .planner-range').innerText()), say.range);
    const days = await plannedRows(page);
    assert.equal(days.length, 3);
    for (const day of days) {
      assert.ok(day.rows.length >= 1, JSON.stringify(day));
      for (const row of day.rows) {
        assert.match(row, /^\d\d:\d\d–\d\d:\d\d \S/, row);
        if (lang !== 'ko') assert.doesNotMatch(row, /[가-힣]/, row);
        if (lang === 'ja' || lang === 'zh') assert.doesNotMatch(row, /[A-Za-z]{3,}/, row);
      }
    }
    const shown = days.flatMap(day => day.rows);
    let checked = await layout(page);
    assert.deepEqual([checked.sideScroll, checked.small, checked.covered], [false, [], 0]);

    // 2. One save keeps the trip dates and every visit, also after a reload.
    const save = page.locator('#planner-result [data-planner=save]');
    assert.equal(flat(await save.innerText()), say.save);
    await save.tap();
    await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
    await page.reload();
    await page.waitForFunction(() => typeof state !== 'undefined');
    const saved = await savedDays(page);
    assert.equal(saved.length, shown.length);
    assert.deepEqual(saved.map(([, time, , name]) => time + ' ' + name), shown.map(row => row.replace(/^(\d\d:\d\d)–\d\d:\d\d (.+)$/, '$1 $2')));
    assert.deepEqual(await page.evaluate(() => [state.trip.arrival, state.trip.departure]), ['2026-11-27', '2026-11-29']);

    // 3. A booking the traveler fixed at 18:00 on the rainy day.
    await page.evaluate(name => {
      state.itinerary.push({ id: 'dinner-1128', date: '2026-11-28', time: '18:00', name, place: '', cost: 0, locked: true });
      persist();
    }, say.dinner);
    await page.clock.setFixedTime(new Date('2026-11-28T09:00:00+09:00'));

    // 4. "It's raining" on the day: outdoor visits leave, the booking is shown unchanged.
    await ask(page, say.rain);
    await page.waitForURL(url => url.hash.includes('report=rain'));
    await page.locator('#planner-result .planner-tag').first().waitFor();
    await settled(page);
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
    await page.reload();
    await page.waitForFunction(() => typeof state !== 'undefined');
    const rainyDay = (await savedDays(page)).filter(([date]) => date === '28');
    assert.deepEqual(rainyDay.filter(([, , locked]) => locked), [['28', '18:00', true, say.dinner]]);
    for (const name of removed) assert.ok(!rainyDay.some(row => row[3] === name), name + ' ' + JSON.stringify(rainyDay));
    assert.ok(rainyDay.length >= 2, JSON.stringify(rainyDay));
  });
}
