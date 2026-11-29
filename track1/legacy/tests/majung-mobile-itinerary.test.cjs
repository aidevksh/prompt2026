const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;

async function openAssistant(page) {
  await page.goto(app + '#home');
  await page.locator('.ma-chat-first #askForm').waitFor();
}

test('공항에 언제 가야 하는지 물으면 항공권을 확인하고, 도착 목표를 주면 계산해요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  async function ask(question, locale) {
    const page = await browser.newPage({ locale, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    t.after(() => page.close());
    await openAssistant(page);
    await page.locator('#askForm textarea').fill(question);
    await page.locator('#askForm [type=submit]').tap();
    return page;
  }
  for (const [question, locale] of [
    ['공항에 몇 시에 가야 돼?', 'ko'], ['공항에 몇 시까지 도착해야 해?', 'ko'],
    ['마지막 날 공항에 몇 시에 출발하면 돼?', 'ko'],
    ['What time should I get to the airport?', 'en'],
  ]) {
    const page = await ask(question, locale);
    await page.waitForURL(url => url.hash.includes('journey=departure'));
    const panel = page.locator('#planner-journey');
    await panel.locator('[data-journey=airport]').first().waitFor();
    assert.equal(await panel.locator('[data-journey=airport][aria-pressed=true]').count(), 0);
    assert.doesNotMatch(await panel.innerText(), /06:45|08:30/);
  }
  const unknown = await ask('공항 도착 시각을 계산해 줘', 'ko');
  const guide = unknown.locator('.ma-answer').last();
  await guide.getByRole('link', { name: '귀국 · 공항으로' }).waitFor();
  assert.doesNotMatch(await guide.innerText(), /06:45|08:30/);
  for (const [question, locale] of [
    ['공항에 몇 시에 가야 돼? 공항 도착 목표 11:15, 이동 60분, 여유 15분으로 계산해 줘.', 'ko'],
    ['Calculate when to leave to get to the airport by 11:15. Travel time is 60 minutes, buffer 15 minutes.', 'en'],
  ]) {
    const page = await ask(question, locale);
    const calculation = page.locator('.ma-answer').last();
    await calculation.getByText(/10:00/).waitFor();
    assert.match(await calculation.innerText(), /11:15/);
  }
});

test('영어로 말한 공항 이동 시간과 계산기 여유를 구분하고 같은 값으로 다시 열어요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  async function calculate(question) {
    await openAssistant(page);
    await page.locator('#askForm textarea').fill(question);
    await page.locator('#askForm [type=submit]').tap();
    const answer = page.locator('.ma-answer').last();
    await answer.getByRole('button', { name: 'Airport departure' }).waitFor();
    return answer;
  }
  const question = 'It takes 60 minutes to get there. I need to be at the airport by 3pm. What time should I leave?';
  const answer = await calculate(question);
  assert.match(await answer.innerText(), /13:30[\s\S]*15:00[\s\S]*Travel 60 min[\s\S]*Buffer 30 min \(Calculator setting\)/);
  const settings = () => page.evaluate(() => [state.departTarget, state.travelMinutes, state.extraMinutes]);
  assert.deepEqual(await settings(), ['08:30', 75, 30]);
  await answer.getByRole('button', { name: 'Airport departure' }).tap();
  await page.waitForURL(url => url.hash.startsWith('#depart?'));
  await page.reload();
  const form = page.locator('.task-body form[data-form=depart]');
  assert.deepEqual(await form.evaluate(el => Object.fromEntries(new FormData(el))), { target: '15:00', minutes: '60', buffer: '30' });
  assert.equal(await page.locator('.task-body .number').innerText(), '13:30');
  assert.deepEqual(await settings(), ['08:30', 75, 30]);
  await form.locator('[name=buffer]').fill('10');
  await form.locator('[type=submit]').tap();
  await page.waitForURL(url => url.hash === '#depart');
  await page.locator('.task-body .number').filter({ hasText: /^13:50$/ }).waitFor();
  const savedBuffer = await calculate(question);
  assert.match(await savedBuffer.innerText(), /13:50[\s\S]*Buffer 10 min \(Calculator setting\)/);
  const noBuffer = await calculate('If it takes 60 minutes to get there, when should I leave to be at the airport by 3:15pm with a 0 minute buffer?');
  assert.match(await noBuffer.innerText(), /14:15[\s\S]*15:15[\s\S]*Travel 60 min[\s\S]*Buffer 0 min/);
  assert.doesNotMatch(await noBuffer.innerText(), /Calculator setting/);
  assert.deepEqual(await settings(), ['15:00', 60, 10]);
  const nextDay = await calculate('It takes 60 minutes to get there. When should I leave to be at the airport by 12:15am with no buffer?');
  assert.match(await nextDay.innerText(), /Previous day 23:15[\s\S]*00:15[\s\S]*Buffer 0 min/);
});

test('내일 자정 뒤 공항에 도착하고 싶다고 하면 전날 숙소 출발 시각을 계산해요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const cases = [
    ['ko', 360, '공항에는 내일 00:20에 도착하고 싶어. 숙소에서 공항까지는 50분 걸려.', '전날 23:00'],
    ['en-US', 375, 'I want to get to the airport tomorrow at 00:20. It takes 50 minutes from my hotel.', 'Previous day 23:00'],
    ['en-US', 375, 'I want to reach the airport tomorrow at 00:20. It takes 50 minutes from my hotel to the airport.', 'Previous day 23:00'],
    ['ja-JP', 360, '明日00:20に空港に着きたい。ホテルから空港まで50分', '前日 23:00'],
    ['ja-JP', 375, '明日の0時20分に空港に着きたいです。ホテルからは50分かかります。', '前日 23:00'],
    ['zh-CN', 360, '我想明天00:20到机场，从酒店到机场要50分钟', '前一天 23:00'],
    ['zh-CN', 375, '我想明天00:20到机场，从酒店过去要50分钟。', '前一天 23:00'],
    ['ja-JP', 375, '明日００：２０に空港に着きたい。ホテルから空港まで５０分、余裕は０分。', '前日 23:30', '0'],
    ['zh-CN', 375, '我想明天00:20到机场，从酒店过去要50分钟。不用预留时间。', '前一天 23:30', '0'],
  ];
  for (const [locale, width, question, departure, buffer = '30'] of cases) {
    const page = await browser.newPage({ locale, viewport: { width, height: 667 }, isMobile: true, hasTouch: true });
    await page.route('**/api/**', r => r.fulfill({ status: 503, body: '{}' }));
    if (width === 375) {
      await page.goto(app + '#trip');
      const trip = page.locator('form[data-form=trip]');
      await trip.locator('[name=hotel]').fill('Myeongdong Station Hotel');
      await trip.locator('[name=departureTime]').fill('19:50');
      await trip.locator('[type=submit]').tap();
      await page.waitForFunction(() => state.trip.departureTime === '19:50');
    }
    await openAssistant(page);
    const before = await page.evaluate(() => state.trip);
    await page.locator('#askForm textarea').fill(question);
    await page.locator('#askForm [type=submit]').tap();
    const reply = page.locator('.ma-answer').last();
    await reply.getByText(departure, { exact: false }).waitFor();
    assert.equal(new URL(page.url()).hash, '#assistant');
    assert.deepEqual(await page.evaluate(() => state.trip), before);
    await reply.getByRole('button').tap();
    await page.waitForURL(url => url.hash.startsWith('#depart?'));
    const form = page.locator('.task-body form[data-form=depart]');
    assert.deepEqual(await form.evaluate(el => Object.fromEntries(new FormData(el))), { target: '00:20', minutes: '50', buffer });
    await page.close();
  }
});

test('비행기 시각과 도착 목표를 함께 말해도 기기에서 귀국 출발 시각을 계산해요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  for (const [locale, question, target, minutes, expected] of [
    ['ko-KR', '내일 새벽 2시 비행기야. 전날 밤 11시까지 공항에 가고 싶고 숙소에서 50분 걸려.', '23:00', '50', '21:40'],
    ['ja-JP', '明日の00:35の便で、22:30に空港に着きたいです。空港まで50分です。何時に出ればいいですか？', '22:30', '50', '21:10'],
    ['zh-CN', '我想明天00:20到机场，去机场要一个半小时。', '00:20', '90', '22:20'],
  ]) {
    const page = await browser.newPage({ locale, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    await page.route('**/api/**', r => r.fulfill({ status: 503, body: '{}' }));
    await openAssistant(page);
    const before = await page.evaluate(() => state.trip);
    await page.locator('#askForm textarea').fill(question);
    await page.locator('#askForm [type=submit]').tap();
    const reply = page.locator('.ma-answer').last();
    await reply.getByText(expected, { exact: false }).waitFor();
    await reply.getByRole('button').tap();
    const form = page.locator('.task-body form[data-form=depart]');
    assert.deepEqual(await form.evaluate(el => Object.fromEntries(new FormData(el))), { target, minutes, buffer: '30' });
    assert.deepEqual(await page.evaluate(() => state.trip), before);
    await page.close();
  }
});

test('공항 도착 목표가 두 개면 하나를 고른 뒤에 출발 시각을 보여줘요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const cases = [
    ['ko-KR', '공항에는 내일 00:20에 도착하고 싶어. 00:50으로 할지도 아직 못 정했어. 숙소에서 공항까지는 50분 걸려.',
      '공항에는 내일 00:20 또는 00:50에 도착하고 싶어. 숙소에서 공항까지는 50분 걸려.',
      '공항에는 내일 00:20에 도착하고 싶어. 열차는 00:50 또는 01:00이야. 숙소에서 공항까지는 50분 걸려.'],
    ['en-US', 'I want to reach the airport tomorrow at 00:20, but I am also considering 00:50. I haven’t decided yet. It takes 50 minutes from my hotel.',
      'I want to reach the airport tomorrow at 00:20 or 00:50. It takes 50 minutes from my hotel.',
      'I want to reach the airport tomorrow at 00:20. The train leaves at 00:50 or 01:00. It takes 50 minutes from my hotel.'],
    ['ja-JP', '明日の00:20に空港に着きたいですが、00:50にするかまだ決めていません。ホテルからは50分かかります。',
      '明日の00:20か00:50に空港に着きたいです。ホテルからは50分かかります。',
      '明日の00:20に空港に着きたいです。電車は00:50か01:00でまだ決めていません。ホテルからは50分かかります。'],
    ['zh-CN', '我想明天00:20到机场，但也在考虑00:50，还没决定。从酒店过去要50分钟。',
      '我想明天00:20或00:50到机场。从酒店过去要50分钟。',
      '我想明天00:20到机场。火车是00:50或01:00，还没决定。从酒店过去要50分钟。'],
  ];
  for (const [locale, separate, adjacent, train] of cases) {
    const page = await browser.newPage({ locale, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    await page.route('**/api/**', r => r.fulfill({ status: 503, body: '{}' }));
    await page.clock.setFixedTime(new Date('2026-11-25T09:00:00+09:00'));
    await page.goto(app + '#trip');
    const trip = page.locator('form[data-form=trip]');
    for (const [name, value] of Object.entries({ departure: '2026-12-07', departureTime: '19:50', hotel: 'Seoul Station Hotel' }))
      await trip.locator('[name=' + name + ']').fill(value);
    await trip.locator('[type=submit]').tap();
    await openAssistant(page);
    const ask = async question => {
      await page.locator('#askForm textarea').fill(question);
      await page.locator('#askForm [type=submit]').tap();
      await page.waitForFunction(q => state.conversation.some(row => row.text === q) &&
        state.conversation.at(-1)?.role === 'assistant', question);
      return page.locator('.ma-answer').last();
    };
    await ask('My flight leaves tomorrow at 4:15 am from Gimpo Airport. What time should I leave my hotel for the airport?');
    await page.locator('#planner-journey').getByText(/2026-11-26.*04:15/).waitFor();
    await openAssistant(page);
    const saved = () => page.evaluate(() => [state.trip, state.itinerary, state.expenses, state.departTarget]);
    const before = await saved();
    for (const [question, choice, expected] of [[separate, '00:50', '23:30'], [adjacent, '00:20', '23:00']]) {
      const reply = await ask(question);
      assert.doesNotMatch(await reply.innerText(), /23:00|23:30/);
      assert.deepEqual(await reply.getByRole('link').allTextContents(), ['00:20', '00:50']);
      const link = reply.getByRole('link', { name: choice, exact: true });
      assert.ok((await link.boundingBox()).height >= 44);
      await link.tap();
      await page.locator('.task-body .number').filter({ hasText: expected }).waitFor();
      await page.reload();
      const form = page.locator('.task-body form[data-form=depart]');
      assert.deepEqual(await form.evaluate(el => Object.fromEntries(new FormData(el))),
        { target: choice, minutes: '50', buffer: '30' });
      assert.deepEqual(await saved(), before);
      await openAssistant(page);
    }
    const confirmed = await ask(train);
    assert.match(await confirmed.innerText(), /23:00/);
    assert.equal(await confirmed.getByRole('link', { name: '00:50' }).count(), 0);
    await page.close();
  }
});

test('공항철도 매표소 영업을 물으면 현장에서 확인할 질문을 보여줘요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const examples = [
    ['ko', '공항철도 매표소가 지금 영업 중이야?', '미확인'],
    ['en', 'Is the airport railway ticket office open now?', 'Unverified'],
    ['ja', '空港鉄道の切符売り場は今営業していますか？', '未確認'],
    ['zh', '机场铁路的售票处现在营业吗？', '未确认'],
  ];
  for (const [locale, question, status] of examples) {
    const page = await browser.newPage({ locale, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    await openAssistant(page);
    await page.locator('#askForm textarea').fill(question);
    await page.locator('#askForm [type=submit]').tap();
    const answer = page.locator('.ma-answer').last();
    await answer.getByText('매표소가 지금 열려 있나요?', { exact: false }).waitFor();
    assert.ok((await answer.innerText()).includes(status));
    assert.doesNotMatch(await answer.innerText(), /\d{1,2}:\d{2}/);
    assert.equal(new URL(page.url()).hash, '#assistant');
    await page.close();
  }
});

test('귀국 단계에서는 저장한 귀국일을 보고 출발 시각 계산을 따로 열어요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  await page.goto(app + '#trip');
  const form = page.locator('form[data-form=trip]');
  for (const [key, value] of Object.entries({ arrival: '2026-12-11', departure: '2026-12-16', departureTime: '20:10', hotel: '명동역 호텔' })) {
    await form.locator('[name=' + key + ']').fill(value);
  }
  await form.locator('[type=submit]').tap();
  await page.goto(app + '#mytrip');
  await page.locator('.ma-phase').first().tap();
  await page.locator('[data-action="stage/3"]').tap();
  await page.waitForURL(url => url.hash === '#home');
  const summary = page.locator('.ma-chat-first .ma-home-flow');
  assert.match(await summary.innerText(), /Dec 16/);
  assert.doesNotMatch(await summary.innerText(), /06:45|08:30/);
  await summary.getByRole('link', { name: 'Departure · to airport' }).tap();
  const card = page.locator('#planner-journey [aria-live]');
  assert.match(await card.innerText(), /2026-12-16.*20:10/s);
  await page.goBack();
  await page.locator('[data-action="chat-trip"]').tap();
  await page.locator('dialog [data-action="travel-context/open"]').tap();
  await page.locator('[data-action="travel-context/ask/airport"]').first().tap();
  const answer = page.locator('.ma-answer').last();
  await answer.getByRole('link', { name: 'Departure · to airport' }).waitFor();
  assert.doesNotMatch(await answer.innerText(), /06:45|08:30/);
  await answer.getByRole('button', { name: 'Calculate departure' }).tap();
  const calculator = page.locator('form[data-form=depart]');
  await calculator.locator('[name=target]').fill('11:15');
  await calculator.locator('[name=minutes]').fill('60');
  await calculator.locator('[name=buffer]').fill('15');
  await calculator.locator('[type=submit]').tap();
  await page.goto(app + '#depart');
  assert.equal(await page.locator('.number').innerText(), '10:00');
});

test('방향이 모호한 공항 질문은 날짜와 입국·귀국을 직접 골라요', async t => {
  const browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
  t.after(() => browser.close());
  const questions = {
    ko: '오늘이나 내일 공항 이동은 어떻게 해? 공항은 아직 몰라.',
    en: 'How do airport transfers work today or tomorrow? I don’t know my airport yet.',
    ja: '今日か明日、空港の移動はどうすればいいですか？空港はまだ決まっていません。',
    zh: '今天还是明天，机场接送怎么走？机场还没定。',
  };
  for (const [locale, question] of Object.entries(questions)) {
    await t.test(locale, async t => {
      const page = await browser.newPage({ locale, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
      t.after(() => page.close());
      await page.clock.setFixedTime(new Date('2026-11-25T13:00:00+09:00'));
      await page.goto(app + '#settings');
      await page.locator('[data-action="toggle/large"]').tap();
      await openAssistant(page);
      const trip = await page.evaluate(() => state.trip);
      await page.locator('#askForm textarea').fill(question);
      await page.locator('#askForm [type=submit]').tap();
      const choices = page.locator('.ma-answer .planner-transfers');
      await choices.first().waitFor();
      assert.equal(await choices.count(), 2);
      assert.doesNotMatch(await page.locator('.ma-answer').last().innerText(), /06:45|08:30/);
      for (const [index, leg] of ['arrival', 'departure'].entries()) {
        const day = '2026-11-' + (25 + index);
        const link = choices.nth(index).locator('a[href*="journey=' + leg + '"]');
        assert.ok((await link.boundingBox()).height >= 44);
        await link.tap();
        const panel = page.locator('#planner-journey');
        await panel.locator('[data-choice=' + leg + '][aria-pressed=true]').waitFor();
        assert.ok((await panel.locator('[aria-live]').innerText()).includes(day));
        assert.equal(await panel.locator('[data-journey=airport][aria-pressed=true]').count(), 0);
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00+09:00'));
        await page.goBack();
        await page.reload();
      }
      assert.deepEqual(await page.evaluate(() => state.trip), trip);
    });
  }
});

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
      await openAssistant(page);
      await page.locator('[data-action="chat-trip"]').tap();
      await page.locator('dialog a[href*="scope=trip"]').tap();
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
    await openAssistant(page);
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
  // The preview opens in the chat; its planner link keeps every route option.
  await page.locator('#planner-result .ma-plan-more').tap();
  await settled();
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
  await openAssistant(page);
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
  await openAssistant(page);
  const saved = () => page.evaluate(() => state.itinerary);
  const original = await saved();
  await page.locator('#askForm textarea').fill('오늘 뭐 할까?');
  await page.locator('#askForm [type=submit]').tap();
  // The daytime demo is a planner setting: the chat card's planner link opens it with the same request.
  await page.locator('#planner-result .ma-plan-more').tap();
  await page.locator('.planner-settings > summary').tap();
  await page.locator('.planner-details > summary').tap();
  await page.locator('.planner-details [data-planner=demo]').tap();
  await page.waitForFunction(() => plannerSession?.demo && plannerSession.pending === false);
  assert.match(await page.locator('.planner-range').innerText(), /11월 28일/);
  await page.locator('.planner-save').tap();
  assert.match(await page.locator('#planner-result [role=status]').innerText(), /이미 지난 날짜/);
  await page.reload();
  assert.deepEqual(await saved(), original);
});
