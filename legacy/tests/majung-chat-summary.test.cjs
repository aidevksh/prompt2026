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

test('“27일부터 사흘 서울 여행”은 대화 안에 사흘 초안을 열고, 0일은 열지 않아요', async t => {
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
  await page.locator('.ma-plan .planner-day').first().waitFor();
  // The draft is a card in the conversation, not a separate planner screen (mockup 6-1).
  assert.equal(new URL(page.url()).hash, '#assistant');
  assert.equal(await page.locator('.ma-plan .planner-day').count(), 3);
});

test('처음 열린 초안은 하루 한 줄의 짧은 표와 저장 버튼 하나, 출처 한 줄과 칩으로 보여요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [width, height, large] of [[360, 740, false], [375, 812, false], [360, 740, true]]) {
    const page = await phone(t, browser, { width, height });
    if (large) await page.evaluate(() => { state.large = true; persist(); render(); });
    await ask(page, '나 27일부터 3일간 서울 여행 일정 짜줘');
    await page.locator('.planner-day li time').first().waitFor();
    await settled(page);
    const result = page.locator('#planner-result');
    const card = result.locator('.ma-plan-card');
    assert.match(await result.locator('.planner-range').innerText(), /^11월 27일 \(금\)\s*~\s*29일 \(일\) · 3일 · 서울$/);
    assert.equal(await card.locator('.ma-plan-badge').innerText(), '저장 안 함');
    // One line per day with start times, as in the mockup's short table.
    assert.equal(await result.locator('.ma-plan-card.ma-plan-compact').count(), 1);
    const firstStop = await result.locator('.planner-day li').first().innerText();
    assert.match(firstStop, /^13:40\s+경복궁$/);
    // One primary action that names the dates, then the source line, then three tweaks under the card (mockup 6-1).
    assert.deepEqual(await result.locator('.planner-primary button:visible').allInnerTexts(), ['여행 저장 · 11월 27일~29일']);
    assert.deepEqual(await result.locator('.planner-quick button').allInnerTexts(), ['부모님과', '아이와', '더 알차게']);
    const sources = await card.locator('.ma-plan-src').innerText();
    for (const shown of ['규칙 기반 초안', '정규시간 기준', '이동 시간은 추정치'])
      assert.ok(sources.includes(shown), shown);
    // The planner page stays one tap away, with a full-size target.
    const more = card.locator('.ma-plan-more');
    assert.equal(await more.innerText(), '플래너에서 자세히');
    assert.ok((await more.boundingBox()).height >= 44);
    assert.match(await card.innerText(), /11월 27일 \(금\) · 도착 시각 미정 · 오후 가정/);
    // Saving stays on the first screen, above the composer, even with large text.
    const { save, floor } = await page.evaluate(() => ({
      save: document.querySelector('#planner-result .planner-save').getBoundingClientRect().bottom,
      floor: Math.min(document.querySelector('.ma-scroll').getBoundingClientRect().bottom,
        document.querySelector('.ma-compose-wrap').getBoundingClientRect().top) }));
    assert.ok(save <= floor, width + (large ? ' large' : '') + ': save ends at ' + save + ', screen at ' + floor);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await result.locator('[data-planner=save]').tap();
    await result.locator('[role=status] a[href="#plan"]').waitFor();
    assert.equal(await card.locator('.ma-plan-badge').innerText(), '저장함');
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
  await page.locator('#planner-result .planner-tag').first().waitFor();
  await settled(page);
  const result = page.locator('#planner-result');
  assert.match(await result.locator('.planner-range').innerText(), /^오늘 11월 28일 \(토\) · 서울$/);
  // The rain is named once, in the card's reason line.
  assert.equal(await result.locator('.planner-source').innerText(), '');
  assert.equal(await result.locator('.ma-day-why').innerText(), '이유: 09:00에 알려준 비 · 오늘 일정만 바뀌어요');
  assert.equal(await result.locator('.planner-day :is(h3, h4)').count(), 0);
  const rows = (await result.locator('.planner-day li').allInnerTexts()).map(row => row.replace(/\s+/g, ' ').trim());
  const tags = rows.map(row => row.split(' ')[0]);
  for (const tag of tags) assert.ok(['새', '빠짐', '당김', '미룸', '그대로'].includes(tag), rows.join(' | '));
  // The outdoor palace leaves, the booking stays, and the list is in the new time order.
  const palace = before.find(([, name]) => name === '창덕궁');
  assert.ok(palace, JSON.stringify(before));
  assert.ok(rows.includes('빠짐 ' + palace[0] + ' 창덕궁'), rows.join(' | '));
  // The booking also says when to leave the stop before it.
  assert.ok(rows.some(row => /^그대로 18:00 성수 저녁 예약 고정 약속 · .+에서 \d\d:\d\d까지 출발$/.test(row)), rows.join(' | '));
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

test('영어·일본어·중국어도 같은 짧은 일정표와 번역된 출처 줄을 보여줘요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [locale, words, summary, save] of [
    ['en-US', 'Plan my trip from the 27th for 3 days.', 'Rule-based draft', /^Save trip · Nov 27\s*[–-]\s*29$/],
    ['ja-JP', '27日から3日間の旅行プランを作って', '移動時間は目安', /^旅行を保存 · 11月27日～29日$/],
    ['zh-CN', '27号开始玩三天，帮我安排行程', '交通时间为估算', /^保存旅行 · 11月27日至29日$/],
  ]) {
    const page = await phone(t, browser, { locale, width: 360, height: 740 });
    await ask(page, words);
    await page.locator('.planner-day li time').first().waitFor();
    await settled(page);
    const result = page.locator('#planner-result');
    assert.equal(await page.locator('.planner-day').count(), 3, locale);
    assert.match(await result.locator('.planner-range').innerText(), /27\D[^]*29/, locale);
    assert.ok((await result.locator('.ma-plan-src').innerText()).includes(summary), locale);
    const buttons = await result.locator('.planner-primary button:visible').allInnerTexts();
    assert.equal(buttons.length, 1, locale);
    assert.match(buttons[0], save);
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
