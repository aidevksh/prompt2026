const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;

test('날짜 없는 비 링크는 오늘 비가 온다고 누른 뒤에만 변경안을 열어요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  const hash = '#planner?scope=today&report=rain&replan=1&city=seoul';
  const confirm = page.getByRole('button', { name: '서울 · 오늘 비가 와요' });
  await page.clock.setFixedTime(new Date('2026-11-29T09:00:00+09:00'));
  await page.goto(app + hash);
  await confirm.waitFor();
  assert.equal(new URL(page.url()).hash, hash);
  assert.equal(await page.locator('.planner-save').count(), 0);
  assert.notEqual(await page.evaluate(() => plannerSession.conditions.rainSource), 'reported');
  const before = await page.evaluate(() => state.itinerary);
  await page.reload();
  await confirm.tap();
  await page.waitForURL(url => url.hash.includes('reportDate=2026-11-29'));
  await page.waitForFunction(() => plannerSession?.conditions.rainSource === 'reported');
  assert.deepEqual(await page.evaluate(() => state.itinerary), before);
  await page.clock.setFixedTime(new Date('2026-11-30T09:00:00+09:00'));
  await page.reload();
  await page.locator('#planner-result').waitFor();
  assert.equal(await page.locator('.planner-save').count(), 0);
  assert.notEqual(await page.evaluate(() => plannerSession.conditions.rainSource), 'reported');
  await page.goto(app + '?demo=itinerary' + hash);
  await page.waitForFunction(() => plannerSession?.conditions.rainSource === 'reported');
  assert.equal(await page.evaluate(() => plannerSession.reportDate), '2026-11-28');
});

test('짧은 화면에서도 공항 버튼 아래쪽을 바로 눌러요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [width, height] of [[360, 640], [375, 667]]) {
    const page = await browser.newPage({ locale: 'ko-KR', viewport: { width, height }, isMobile: true, hasTouch: true });
    await page.goto(app + '?demo=itinerary#planner?scope=trip&journey=arrival');
    const airport = page.locator('#planner-journey [data-choice=icn]');
    const box = await airport.boundingBox();
    assert.ok(box.height >= 44);
    const x = box.x + box.width / 2, y = box.y + box.height - 2;
    assert.ok(await airport.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [x, y]));
    await page.touchscreen.tap(x, y);
    assert.equal(await airport.getAttribute('aria-pressed'), 'true');
    await page.close();
  }
});

test('내 여행에서 내 일정 글자와 화살표로 같은 목록을 열어요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [width, height, query] of [[360, 640, ''], [375, 667, '?demo=itinerary']]) {
    const page = await browser.newPage({ locale: 'ko-KR', viewport: { width, height }, isMobile: true, hasTouch: true });
    await page.goto(app + query + '#mytrip');
    for (const part of ['span', 'svg']) {
      const heading = page.getByRole('button', { name: '내 일정 · 자세히 보기', exact: true });
      assert.ok((await heading.boundingBox()).height >= 44);
      await heading.locator(part).tap();
      await page.waitForURL(url => url.hash === '#plan');
      await page.goBack();
    }
    await page.close();
  }
});

test('큰 글씨로 저장한 일정에서 입국과 귀국을 바로 열어요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());

  for (const locale of ['en-US', 'ja-JP', 'zh-CN']) {
    await t.test(locale, async t => {
      const page = await browser.newPage({ locale, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
      t.after(() => page.close());
      await page.clock.setFixedTime(new Date('2026-11-25T00:30:00+09:00'));
      await page.goto(app + '#settings');
      await page.locator('[data-action="toggle/large"]').tap();
      await page.goto(app + '#home');
      await page.locator('.planner-home a[href*="scope=trip"]').tap();
      const results = page.locator('#planner-result');
      await results.waitFor();
      const scroll = await page.locator('.ma-scroll[data-page="planner"]').boundingBox();
      const composer = await page.locator('.ma-compose-wrap').boundingBox();
      assert.ok(scroll.y + scroll.height <= composer.y + 1);

      await results.locator('.planner-save').tap();
      await results.locator('[role=status] a[href="#plan"]').tap();
      for (const leg of ['arrival', 'departure']) {
        const link = page.locator('.planner-transfers a[href*="journey=' + leg + '"]');
        await link.waitFor();
        const reachable = await link.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.height >= 44 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
        assert.ok(reachable, leg);
        await link.tap();
        await page.locator('.planner > #planner-journey:first-child [data-choice="' + leg + '"][aria-pressed="true"]').waitFor();
        await page.goBack();
      }
    });
  }
});

test('비 변경안은 제보한 도시의 그날 오후만 바꾸고, 자정 뒤에는 다시 확인해요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(5000);
  const failed = route => route.fulfill({ status: 503, body: '{}' });
  await page.route('**/api/**', failed);
  await page.route('https://api.open-meteo.com/**', failed);
  const at = date => page.clock.setFixedTime(new Date(date + '+09:00'));
  const saved = () => page.evaluate(() => state.itinerary);
  const save = page.locator('.planner-save');
  const settled = () => page.waitForFunction(() => plannerSession?.pending === false);
  async function ask(text) {
    await page.goto(app + '#home');
    await page.locator('#askForm textarea').fill(text);
    await page.locator('#askForm [type=submit]').tap();
    await settled();
  }
  await at('2026-11-24T15:00:00');
  await ask('25일부터 3일간 서울 여행 일정 짜줘');
  await save.tap();
  await page.locator('#planner-result [role=status]').waitFor();
  for (const [name, time, place] of [['아침 관람', '09:00', 'palace'], ['서울역 열차', '18:00', ''], ['저녁 예약', '19:30', '']]) {
    await page.goto(app + '#entry?place=' + place);
    const form = page.locator('form[data-form=item]');
    for (const [key, value] of Object.entries({ name, time, date: '2026-11-25' })) {
      await form.locator('[name=' + key + ']').fill(value);
    }
    await form.locator('[name=locked]').selectOption(place ? 'no' : 'yes');
    await form.locator('[type=submit]').tap();
  }
  await at('2026-11-25T13:00:00');
  const original = await saved();
  const protectedRow = row => row.date !== '2026-11-25' || row.time < '12:00' || row.time >= '18:00' || row.locked;
  const unaffected = original.filter(protectedRow);
  await ask('서울에 비 와. 오후만 다시 짜줘');
  const rainLink = page.url();
  await page.locator('.planner-settings > summary').tap();
  await page.locator('[data-planner=scope][data-value=trip]').tap();
  await page.locator('[data-planner=city][data-value=busan]').tap();
  await settled();
  assert.equal(await save.count(), 0);
  assert.doesNotMatch(await page.locator('.planner-source').innerText(), /여행자가 알려준 비/);
  await page.locator('[data-planner=city][data-value=seoul]').tap();
  await settled();
  await save.scrollIntoViewIfNeeded();
  const rect = await save.boundingBox();
  const tapAgain = () => page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await tapAgain();
  await page.locator('#planner-result [role=status]').waitFor();
  await tapAgain();
  assert.ok(await save.isDisabled());
  await page.reload();
  const changed = await saved();
  assert.deepEqual(changed.filter(protectedRow), unaffected);
  assert.notDeepEqual(changed, original);
  const laterPlaces = new Set(original.filter(row => row.date > '2026-11-25' && row.date <= '2026-11-27')
    .map(row => row.place).filter(Boolean));
  assert.ok(laterPlaces.size > 0);
  const newAfternoon = changed.filter(row => !protectedRow(row));
  assert.ok(newAfternoon.length > 0);
  for (const row of newAfternoon) assert.ok(!laterPlaces.has(row.place), row.place);
  await page.goto(rainLink);
  await settled();
  await at('2026-11-26T00:01:00');
  await save.tap();
  assert.match(await page.locator('#planner-result [role=status]').innerText(), /시간이 지나/);
  assert.equal(await save.count(), 0);
  await page.reload();
  assert.deepEqual(await saved(), changed);
  assert.equal(await save.count(), 0);
  await page.goto(app + '#home');
  await page.locator('.ma-assistant-msg a[href*="report=rain"]').last().tap();
  await settled();
  assert.equal(await save.count(), 0);
  assert.deepEqual(await saved(), changed);
});

test('일반 프로필에서 지난 날짜의 낮 시연을 눌러도 내 일정은 그대로예요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(5000);
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.clock.setFixedTime(new Date('2026-11-29T18:30:00+09:00'));
  await page.goto(app + '#home');
  const saved = () => page.evaluate(() => state.itinerary);
  const original = await saved();
  await page.locator('#askForm textarea').fill('오늘 뭐 할까?');
  await page.locator('#askForm [type=submit]').tap();
  await page.locator('.planner-settings > summary').tap();
  await page.locator('.planner-details > summary').tap();
  await page.locator('.planner-details [data-planner=demo]').tap();
  await page.waitForFunction(() => plannerSession?.demo && plannerSession.pending === false);
  assert.match(await page.locator('.planner-range').innerText(), /2026-11-28/);
  await page.locator('.planner-save').tap();
  assert.match(await page.locator('#planner-result [role=status]').innerText(), /이미 지난 날짜/);
  await page.reload();
  assert.deepEqual(await saved(), original);
});
