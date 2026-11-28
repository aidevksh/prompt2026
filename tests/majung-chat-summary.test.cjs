// Run with Playwright installed: node --test tests/majung-chat-summary.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;

async function phone(t, browser, { locale = 'ko-KR', width = 375, height = 812, time = '2026-11-25T15:00:00+09:00', entry = '#home' } = {}) {
  const page = await browser.newPage({ locale, viewport: { width, height }, isMobile: true, hasTouch: true });
  t.after(() => page.close());
  page.setDefaultTimeout(8000);
  // No model or weather service: the screen must stand on its own rules.
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date(time));
  await page.goto(app + entry);
  return page;
}

async function ask(page, text) {
  await page.locator('#askForm textarea').fill(text);
  await page.locator('#askForm [type=submit]').tap();
}

const settled = page => page.waitForFunction(() => plannerSession?.pending === false && !plannerSession.awaitingConditions);

test('“27일부터 사흘 서울 여행”은 플래너를 바로 열고, 0일은 열지 않아요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser);
  for (const words of ['27일부터 사흘 서울 여행', '27일부터 3일 서울 여행', '27일부터 2박 3일 서울 여행']) {
    const params = await page.evaluate(q => plannerChatRequest(q), words);
    assert.deepEqual(params, { scope: 'request', start: '2026-11-27', end: '2026-11-29', basis: '2026-11-25', city: 'seoul' }, words);
  }
  for (const words of ['27일부터 0일 서울 여행', '27일부터 0일간 서울 여행 일정 짜줘', '27일부터 사흘 서울 여행 가는데 날씨 어때'])
    assert.equal(await page.evaluate(q => plannerChatRequest(q), words), null, words);

  await ask(page, '27일부터 사흘 서울 여행');
  await page.waitForURL(url => url.hash.includes('start=2026-11-27') && url.hash.includes('end=2026-11-29'));
  await page.locator('.planner-day').first().waitFor();
  assert.equal(await page.locator('.planner-day').count(), 3);
});

test('처음 열린 일정은 날짜·시간·장소와 저장 버튼 하나만 보이고 나머지는 펼쳐 봐요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [width, height] of [[360, 740], [375, 812]]) {
    const page = await phone(t, browser, { width, height });
    await ask(page, '나 27일부터 3일간 서울 여행 일정 짜줘');
    await page.locator('.planner-day li time').first().waitFor();
    await settled(page);
    const result = page.locator('#planner-result');
    const first = await result.locator('.planner-day li time').first().boundingBox();
    // Before this change the first visit started 388px down and the result read 239 characters.
    assert.ok(first.y < 260, 'first visit at ' + first.y);
    const text = await result.innerText();
    assert.ok(text.replace(/\s/g, '').length < 180, text);
    assert.match(await result.locator('.planner-range').innerText(), /^11월 27일 \(금\)\s*~\s*29일 \(일\) · 3일 · 서울$/);
    for (const hidden of ['한국 시각 기준', '규칙 기반 초안', '정규시간', '도착 시각 미정', '시연', '계획 다시 짜기'])
      assert.doesNotMatch(text, new RegExp(hidden), hidden);
    // One primary action; the draft is tuned with three choices under the stops (mockup 6-1).
    assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['여행 날짜와 일정 저장']);
    assert.deepEqual(await result.locator('.planner-quick button').allInnerTexts(), ['부모님과', '아이와', '더 알차게']);
    assert.equal(await page.locator('.planner-journey-fold[open]').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await result.locator('.planner-sources > summary').tap();
    const details = await result.locator('.planner-sources').innerText();
    for (const shown of ['한국 시각 기준 · 2026-11-25', '규칙 기반 초안', '도착 시각 미정 · 오후 가정', '계획 다시 짜기'])
      assert.ok(details.includes(shown), shown);
    const firstStop = await result.locator('.planner-day li').first().innerText();
    await result.locator('[data-planner=save]').tap();
    await result.locator('[role=status] a[href="#plan"]').waitFor();
    assert.match(firstStop, /13:40–14:45\s+경복궁/);
  }
});

test('비 변경안은 빠지는 방문, 새 방문, 그대로인 예약을 글자로 구분해요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await phone(t, browser, { width: 360, height: 740, entry: '#home' });
  await ask(page, '27일부터 사흘 서울 여행');
  await settled(page);
  await page.locator('[data-planner=save]').tap();
  await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
  const before = await page.evaluate(() => state.itinerary.filter(row => row.date === '2026-11-28')
    .map(row => [row.time, nameOf(row)]));
  await page.goto(app + '#entry');
  const form = page.locator('form[data-form=item]');
  await form.locator('[name=name]').fill('성수 저녁 예약');
  await form.locator('[name=date]').fill('2026-11-28');
  await form.locator('[name=time]').fill('18:00');
  await form.locator('[name=locked]').selectOption('yes');
  await form.locator('[type=submit]').tap();

  await page.clock.setFixedTime(new Date('2026-11-28T09:00:00+09:00'));
  await page.goto(app + '#home');
  await page.reload();
  await ask(page, '오늘 비 와서 다시 짜줘');
  await page.waitForURL(url => url.hash.includes('report=rain') && url.hash.includes('city=seoul'));
  await settled(page);
  const result = page.locator('#planner-result');
  assert.match(await result.locator('.planner-range').innerText(), /^오늘 11월 28일 \(토\) · 서울$/);
  assert.equal(await result.locator('.planner-source').innerText(), '여행자가 알려준 비 · 실내 우선');
  assert.equal(await result.locator('.planner-day h3').count(), 0);
  const rows = (await result.locator('.planner-day li').allInnerTexts()).map(row => row.replace(/\s+/g, ' ').trim());
  const tags = rows.map(row => row.split(' ')[0]);
  for (const tag of tags) assert.ok(['새', '빠짐', '당김', '미룸', '그대로'].includes(tag), rows.join(' | '));
  // The outdoor palace leaves, the booking stays, and the list is in the new time order.
  const palace = before.find(([, name]) => name === '창덕궁');
  assert.ok(palace, JSON.stringify(before));
  assert.ok(rows.includes('빠짐 ' + palace[0] + ' 창덕궁'), rows.join(' | '));
  assert.ok(rows.includes('그대로 18:00 성수 저녁 예약 고정 약속'), rows.join(' | '));
  const starts = rows.map(row => (row.includes('→') ? row.split('→')[1] : row).match(/\d\d:\d\d/)[0]);
  assert.deepEqual(starts, [...starts].sort());
  assert.equal(await result.locator('.planner-change').count(), 0);
  assert.deepEqual(await result.locator('button:visible').allInnerTexts(), ['변경안 적용', '원래대로 둘래']);

  await result.locator('[data-planner=save]').tap();
  await result.locator('[role=status] a[href="#plan"]').tap();
  await page.reload();
  const saved = await page.evaluate(() => state.itinerary.filter(row => row.date === '2026-11-28')
    .map(row => [row.time, nameOf(row), !!row.locked]).sort());
  assert.ok(saved.some(([time, name, locked]) => time === '18:00' && name === '성수 저녁 예약' && locked));
  assert.ok(!saved.some(([, name]) => name === '창덕궁'));
});

test('영어·일본어·중국어도 같은 짧은 일정표와 번역된 펼치기를 보여줘요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [locale, words, summary, save] of [
    ['en-US', 'Plan my trip from the 27th for 3 days.', 'Reasons & sources', 'Save trip dates and itinerary'],
    ['ja-JP', '27日から3日間の旅行プランを作って', '理由・出典', '旅行期間と予定を保存'],
    ['zh-CN', '27号开始玩三天，帮我安排行程', '原因与来源', '保存旅行日期和行程'],
  ]) {
    const page = await phone(t, browser, { locale, width: 360, height: 740 });
    await ask(page, words);
    await page.locator('.planner-day li time').first().waitFor();
    await settled(page);
    const result = page.locator('#planner-result');
    assert.equal(await page.locator('.planner-day').count(), 3, locale);
    assert.match(await result.locator('.planner-range').innerText(), /27\D[^]*29/, locale);
    assert.equal(await result.locator('.planner-sources > summary').innerText(), summary);
    assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), [save]);
    assert.doesNotMatch(await result.innerText(), /[가-힣]/, locale);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale);
  }
});

test('큰 글씨 360px에서도 적용 버튼이 18:00 고정 예약 행을 가리지 않아요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [lang, width, height, large] of [['ja', 360, 740, true], ['ko', 375, 812, false]]) {
    const page = await phone(t, browser, { locale: lang, width, height, entry: '?demo=itinerary#settings' });
    if (large) await page.locator('[data-action="toggle/large"]').tap();
    if (lang !== 'ko') await page.locator('#language-choice').selectOption(lang);
    await page.goto(app + '?demo=itinerary#planner?scope=today&report=rain&replan=1&city=seoul');
    await settled(page);
    const covered = () => page.evaluate(() => {
      const floor = Math.min(document.querySelector('.ma-scroll').getBoundingClientRect().bottom,
        document.querySelector('.ma-compose-wrap').getBoundingClientRect().top);
      // Rows scrolled under the top bar are out of view, not covered by the button.
      const ceiling = Math.max(0, ...[...document.querySelectorAll('.ma-top, .ma-scroll')]
        .map(el => el.classList.contains('ma-scroll') ? el.getBoundingClientRect().top : el.getBoundingClientRect().bottom));
      const rows = [...document.querySelectorAll('#planner-result .planner-day li')];
      const save = document.querySelector('#planner-result .planner-save').getBoundingClientRect();
      return {
        follows: save.top >= rows.at(-1).getBoundingClientRect().bottom,
        // Every row on screen answers a tap on its own time, not the button's.
        hidden: rows.filter(row => {
          const time = row.querySelector('time').getBoundingClientRect();
          const y = time.top + time.height / 2;
          return y > ceiling && y < floor && !row.contains(document.elementFromPoint(time.left + 4, y));
        }).map(row => row.innerText.replace(/\s+/g, ' ')),
      };
    });
    const first = await covered();
    assert.ok(first.follows, lang);
    assert.deepEqual(first.hidden, [], lang);
    const save = page.locator('#planner-result .planner-save');
    await save.scrollIntoViewIfNeeded();
    const booking = page.locator('#planner-result .planner-day li').last();
    assert.match(await booking.innerText(), /18:00/);
    assert.deepEqual((await covered()).hidden, [], lang);
    assert.ok(await booking.evaluate(row => {
      const r = row.querySelector('time').getBoundingClientRect();
      return row.contains(document.elementFromPoint(r.left + 4, r.top + r.height / 2));
    }), lang + ' booking row in view with the button');
    await save.tap();
    await page.locator('#planner-result [role=status] a[href="#plan"]').waitFor();
  }
});
