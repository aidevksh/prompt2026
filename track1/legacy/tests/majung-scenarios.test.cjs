// Run with Playwright installed: node --test tests/majung-scenarios.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome. MAJUNG_URL can point at a running app.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');
const { chromium } = require('playwright');

const trip = '나 27일부터 3일간 한국가는데 여행일정 짜줘';
const rain = '나 오늘 비와서 여행 계획다 무너졌어 다시 세워줘';
const hanbok = '경복궁 앞까지 왔는데 오늘 문을 닫았대. 한복 반납까지 90분 남았어. 여기서 걸어가서 사진 찍고 돌아올 만한 데 있어?';
let browser, server, url = process.env.MAJUNG_URL;

before(async () => {
  if (!url) {
    server = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], {
      cwd: path.resolve(__dirname, '../docs/majung'), stdio: ['ignore', 'pipe', 'ignore'],
    });
    url = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.once('exit', code => reject(new Error('Static server exited: ' + code)));
      const lines = createInterface({ input: server.stdout });
      lines.on('line', line => {
        const port = line.match(/port (\d+)/);
        if (port) resolve('http://127.0.0.1:' + port[1]);
      });
    });
  }
  browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER });
});
after(async () => {
  server?.kill();
  await browser?.close();
});

async function openApp(t, { locale = 'ko-KR', mobile = false, entry = '/', mobileViewport = { width: 390, height: 844 } } = {}) {
  const ctx = await browser.newContext({
    locale, timezoneId: 'Asia/Seoul', isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? mobileViewport : { width: 1280, height: 900 },
  });
  t.after(() => ctx.close());
  // Exercise the app's offline rules without sending test utterances to a model.
  await ctx.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin !== new URL(url).origin || target.pathname.startsWith('/api/'))
      return route.fulfill({ status: 503, body: '{}' });
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date('2026-11-24T13:30:00+09:00'));
  await page.goto(new URL(entry, url).href);
  return page;
}

async function openAssistant(page, mobile = true) {
  const target = new URL(page.url());
  if (!target.searchParams.has('demo')) {
    if (!['', '#home', '#assistant'].includes(target.hash)) {
      target.hash = 'home';
      await page.goto(target.href);
    }
    await page.locator('.ma-chat-first #askForm').waitFor();
    return;
  }
  const assistant = page.locator('.ma-assistant-open');
  if (mobile) await assistant.tap();
  else await assistant.click();
  await page.waitForURL(target => target.hash === '#assistant');
}

async function ask(page, text, mobile = false) {
  if (['', '#home'].includes(new URL(page.url()).hash)) await openAssistant(page, mobile);
  const form = page.locator('#askForm');
  await form.locator('textarea').fill(text);
  const send = form.locator('[type=submit]');
  if (mobile) await send.tap();
  else await send.click();
}

const days = ['2026-11-27', '2026-11-28', '2026-11-29'];
async function expectTrip(page) {
  await page.locator('.planner-day').first().waitFor();
  // One localized date range with weekdays, then the stops (11월 27일 (금)~29일 (일), Fri, Nov 27 – Sun, Nov 29).
  assert.match(await page.locator('.planner-range').innerText(), /27\D[^]*29/);
  assert.equal(await page.locator('.planner-day').count(), 3);
  for (const day of await page.locator('.planner-day').all())
    assert.ok(await day.locator('li time').count(), await day.innerText());
}

test('a stale itinerary preview preserves the airport calculation from another tab', async t => {
  const page = await openApp(t, { mobile: true });
  await ask(page, trip, true);
  await expectTrip(page);
  const save = page.locator('[data-planner=save]:enabled');
  await save.waitFor();
  const other = await page.context().newPage();
  await other.clock.setFixedTime(new Date('2026-11-24T13:30:00+09:00'));
  await other.goto(new URL('/#depart', url).href);
  const form = other.locator('[data-form=depart]');
  await form.locator('[name=target]').fill('22:35');
  await form.locator('[name=minutes]').fill('85');
  await form.locator('[name=buffer]').fill('20');
  await form.locator('[type=submit]').tap();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('majung.travel.v1')));
  const before = await stored();
  const calculation = state => [state.departTarget, state.travelMinutes, state.extraMinutes];
  assert.deepEqual(calculation(before), ['22:35', 85, 20]);
  await save.tap();
  const status = page.locator('#planner-result [role=status]');
  await status.waitFor();
  assert.match(await status.innerText(), /다른 탭/);
  assert.deepEqual(await stored(), before);
  assert.ok(await status.evaluate(node => document.activeElement === node));
  assert.equal(await status.locator('a[href="#plan"]').count(), 0);
  await page.locator('[data-planner=reload]').tap();
  // Refresh reloads the page, so wait for the new document's planner before reading it.
  await page.waitForFunction(() => typeof plannerSession !== 'undefined' && plannerSession && !plannerSession.pending);
  await save.waitFor();
  await page.clock.setFixedTime(new Date(days[0] + 'T00:05:00+09:00'));
  await save.tap();
  await page.waitForFunction(() => !plannerSession.pending && plannerSession.input.now.time === '00:05');
  assert.match(await status.innerText(), /시간이 지나/);
  assert.ok(await status.evaluate(node => document.activeElement === node));
  assert.equal(await status.locator('a[href="#plan"]').count(), 0);
  assert.deepEqual((await stored()).itinerary, before.itinerary);
  await save.tap();
  await status.locator('a[href="#plan"]').tap();
  await page.reload();
  const after = await stored();
  assert.ok(after.itinerary.length > before.itinerary.length);
  assert.deepEqual(calculation(after), calculation(before));
  assert.deepEqual(after.itinerary.filter(row => row.locked), before.itinerary.filter(row => row.locked));
});

test('오래된 홈과 출발 계산기에서 다른 탭의 새 귀국편을 지켜요', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 375, height: 667 } });
  const edit = await page.context().newPage();
  await edit.goto(new URL('/#trip', url).href);
  const tripForm = edit.locator('.task-body [data-form=trip]');
  for (const [key, value] of Object.entries({ arrival: '2026-11-25', departure: '2026-11-30', departureTime: '07:20', hotel: '홍대 호텔' }))
    await tripForm.locator('[name=' + key + ']').fill(value);
  await tripForm.locator('[type=submit]').tap();
  const raw = () => edit.evaluate(() => localStorage.getItem('majung.travel.v1'));
  const latest = await raw();
  assert.equal(JSON.parse(latest).trip.departureTime, '07:20');
  const conflict = page.locator('dialog[open][data-kind=journey-conflict]');
  const calculation = '공항에는 내일 00:20에 도착하고 싶어. 숙소에서 공항까지는 50분 걸려.';
  for (const words of [calculation, '서울에서 오늘 뭐 할까?', '오늘 서울에 비가 와. 일정을 다시 짜줘']) {
    await ask(page, words, true);
    await conflict.getByText(/다른 탭에서 여행이 변경/).waitFor();
    assert.equal(await raw(), latest);
    await conflict.locator('[data-action=close]').tap();
  }
  await page.goto(new URL('/#depart', url).href);
  const calculator = page.locator('.task-body [data-form=depart]');
  await calculator.locator('[name=buffer]').fill('0');
  await calculator.locator('[type=submit]').tap();
  await conflict.waitFor();
  assert.equal(await raw(), latest);
  await conflict.locator('[data-journey-reload]').tap();
  await calculator.locator('[name=buffer]').waitFor();
  assert.equal(await calculator.locator('[name=buffer]').inputValue(), '30');
  await page.goto(new URL('/#home', url).href);
  await ask(page, calculation, true);
  await page.locator('.ma-answer').last().getByText(/전날 23:00/).waitFor();
  assert.deepEqual(JSON.parse(await raw()).trip, JSON.parse(latest).trip);
});

test('모델 답을 기다리는 동안 다른 탭에서 고친 여행을 지켜요', async t => {
  const page = await openApp(t, { mobile: true });
  await page.route('**/api/status', r => r.fulfill({ json: { ready: true } }));
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route('**/api/intent', async r => {
    await delayed;
    await r.fulfill({ json: { message: '늦게 도착한 모델 답변' } });
  });
  await page.reload();
  await page.waitForFunction(() => modelReady);
  const pending = page.waitForRequest('**/api/intent');
  await ask(page, 'Which shade would suit my pencil case?', true);
  await pending;
  const second = await page.context().newPage();
  let latest;
  try {
    await second.goto(new URL('/#trip', url).href);
    const form = second.locator('.task-body [data-form=trip]');
    await form.locator('[name=departureTime]').fill('07:20');
    await form.locator('[type=submit]').tap();
    latest = await second.evaluate(() => localStorage.getItem('majung.travel.v1'));
    assert.equal(JSON.parse(latest).trip.departureTime, '07:20');
  } finally {
    release();
  }
  await page.locator('dialog[open]').getByText(/다른 탭에서 여행이 변경/).waitFor();
  assert.equal(await second.evaluate(() => localStorage.getItem('majung.travel.v1')), latest);
});

test('one mobile trip from the home request through a rainy day and departure', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 360, height: 740 } });
  await ask(page, trip, true);
  await expectTrip(page);
  const expected = [];
  for (const [i, day] of (await page.locator('.planner-day').all()).entries()) {
    for (const stop of await day.locator('li').all())
      expected.push([days[i], (await stop.locator('time').innerText()).split('–')[0], await stop.locator('span').innerText()]);
  }
  await page.locator('[data-planner=save]').tap();
  await page.locator('#planner-result a[href="#plan"]').tap();
  await page.reload();
  const actual = await page.locator('.timeline .stop').evaluateAll(stops =>
    stops.map(stop => [stop.querySelector('small').textContent.slice(0, 10),
      stop.querySelector('time').textContent, stop.querySelector('b').textContent]));
  assert.deepEqual(actual.filter(([date]) => days.includes(date)), expected);

  // Continue on the same profile, with the upcoming trip already saved.
  await page.locator('.task-body [data-action="go/trip"]').tap();
  assert.equal(await page.locator('[name=arrival]').inputValue(), days[0]);
  assert.equal(await page.locator('[name=departure]').inputValue(), days[2]);
  await page.locator('.ma-nav [data-action="go/mytrip"]').tap();
  await page.locator('.task-body [data-action="go/plan"]').first().tap();
  await page.locator('[data-action="new/entry"]').tap();
  const form = page.locator('[data-form=item]');
  await form.locator('[name=name]').fill('성수 저녁 예약');
  await form.locator('[name=date]').fill(days[1]);
  await form.locator('[name=time]').fill('18:00');
  await form.locator('[name=locked]').selectOption('yes');
  await form.locator('[type=submit]').tap();
  const booking = page.locator('.timeline .stop').filter({ hasText: '성수 저녁 예약' });
  const original = await booking.innerText();
  const originalBooking = await booking.getAttribute('data-action');
  const today = page.locator('.timeline .stop').filter({ hasText: days[1] }).locator('b');
  const beforeRain = await today.allInnerTexts();
  const unaffected = page.locator('.timeline .stop').filter({ hasText: /2026-11-27|2026-11-29/ });
  const otherDays = await unaffected.allInnerTexts();

  await page.clock.setFixedTime(new Date(days[1] + 'T09:00:00+09:00'));
  await page.reload();
  await page.locator('.ma-mobile-brand [data-action="go/home"]').tap();
  await ask(page, rain, true);
  // Today's saved visits are all in Seoul, so the rain report opens Seoul without asking for the city.
  await page.locator('#planner-result .planner-tag').first().waitFor();
  assert.equal(await page.locator('.planner-city-links').count(), 0);
  assert.match(await page.locator('.planner-day').innerText(), /그대로\s+18:00\s+성수 저녁 예약/);
  await page.locator('[data-planner=save]').tap();
  await page.locator('#planner-result a[href="#plan"]').tap();
  await page.reload();
  assert.equal(await booking.innerText(), original);
  assert.equal(await booking.getAttribute('data-action'), originalBooking);
  assert.notDeepEqual(await today.allInnerTexts(), beforeRain);
  assert.deepEqual(await unaffected.allInnerTexts(), otherDays);

  await page.clock.setFixedTime(new Date(days[2] + 'T09:00:00+09:00'));
  await page.reload();
  await page.locator('.ma-mobile-brand [data-action="go/home"]').tap();
  await ask(page, '오늘 서울역에서 공항으로 가야 해', true);
  const panel = page.locator('#planner-journey');
  await panel.waitFor();
  const map = panel.locator('a[href*="maps/dir"]');
  assert.equal(await map.count(), 0);
  await panel.locator('[data-journey=airport][data-choice=gmp]').tap();
  await page.reload();
  assert.match(await panel.locator('[aria-live]').innerText(), /2026-11-29/);
  const route = new URL(await map.getAttribute('href'));
  assert.equal(route.searchParams.get('origin'), '서울역');
  assert.match(route.searchParams.get('destination'), /김포/);
});

for (const [locale, words] of [
  ['en-US', 'Plan my trip to Korea from the 27th for 3 days.'],
  ['ja-JP', '27日から3日間韓国に行くので、旅行プランを作って'],
  ['zh-CN', '27号开始去韩国玩三天，帮我安排行程'],
]) {
  test(locale + ' phone request and consecutive route choices', async t => {
    const page = await openApp(t, { locale, mobile: true });
    await ask(page, words, true);
    await expectTrip(page);
    // The draft's companion chips under the card in the chat.
    const choice = value => page.locator('#planner-result [data-planner=quick][data-value=' + value + ']');
    await choice('kids').tap();
    await choice('parents').tap();
    assert.equal(await choice('parents').getAttribute('aria-pressed'), 'true');
    assert.equal(await choice('kids').getAttribute('aria-pressed'), 'false');
    // A changed draft shows what changed first; the same card opens the whole plan.
    const whole = page.locator('#planner-result [data-planner=view]');
    if (await whole.count()) await whole.tap();
    await expectTrip(page);
  });
}

test('reported rain preserves a manually entered stop and the 18:00 booking after applying', async t => {
  // The public demo supplies an editable outdoor stop plus a locked dinner at 18:00.
  const page = await openApp(t, { entry: '/?demo=itinerary#plan' });
  await page.locator('[data-action="new/entry"]').click();
  const form = page.locator('[data-form=item]');
  await form.locator('[name=name]').fill('수동 약속');
  await form.locator('[name=date]').fill('2026-11-28');
  await form.locator('[name=time]').fill('17:10');
  await form.locator('[type=submit]').click();
  const manual = page.locator('.timeline .stop', { hasText: '수동 약속' });
  const dinner = page.locator('.timeline [data-action="edit/dinner"]');
  await manual.waitFor();
  const originalManual = await manual.innerText(), originalDinner = await dinner.innerText();
  assert.match(originalManual, /17:10/);
  assert.match(originalDinner, /18:00/);
  await ask(page, rain);
  await page.locator('.planner-day').waitFor();
  assert.match(await page.locator('#planner-result .ma-day-why').innerText(), /알려준 비/);
  const day = await page.locator('.planner-day').innerText();
  assert.match(day, /17:10\s+수동 약속/);
  assert.match(day, /18:00\s+성수 저녁 약속/);
  await page.locator('[data-planner=save]').click();
  await page.locator('#planner-result a[href="#plan"]').click();
  await page.reload();
  assert.equal(await manual.innerText(), originalManual);
  assert.equal(await dinner.innerText(), originalDinner);
  assert.equal(await page.locator('[data-action="edit/forest-walk"]').count(), 0);
  assert.ok((await page.locator('.timeline .stop').count()) > 2);
});

for (const [lang, apply, view, forest, art, museum, [added, removed, unchanged]] of [
  ['ja', '変更案を適用', '私の予定を見る', 'ソウルの森の散歩', 'ソウル市立美術館 西小門本館', 'ソウル歴史博物館', ['新しい予定', '取りやめ', 'そのまま']],
  ['zh', '应用更改', '查看我的行程', '首尔林散步', '首尔市立美术馆西小门本馆', '首尔历史博物馆', ['新行程', '取消', '不变']],
]) {
  test(lang + ' rain preview replaces the forest walk and keeps the evening booking after reload', async t => {
    const page = await openApp(t, { locale: lang, mobile: true, mobileViewport: { width: 360, height: 640 },
      entry: '/?demo=itinerary#home' });
    await openAssistant(page);
    await page.locator('.ma-mobile-settings').tap();
    await page.locator('#language-choice').selectOption(lang);
    await page.locator('html[lang="' + lang + '"]').waitFor();

    const scene = new URL(page.url());
    scene.hash = 'plan';
    await page.goto(scene.href);
    const dinner = page.locator('.timeline [data-action="edit/dinner"]');
    const before = await dinner.innerText();
    const dinnerName = await dinner.locator('b').innerText();
    assert.match(before, /18:00/);
    scene.hash = 'planner?scope=today&report=rain&replan=1';
    await page.goto(scene.href);
    const day = page.locator('#planner-result .planner-day');
    // Every row says in words whether it is new, removed or kept.
    const rows = (await day.locator('li').allInnerTexts()).map(row => row.replace(/\s+/g, ' ').trim());
    assert.deepEqual(rows.slice(0, 3), [added + ' 13:55–14:55 ' + art, removed + ' 14:00 ' + forest,
      added + ' 15:35–16:30 ' + museum]);
    assert.ok(rows[3].startsWith(unchanged + ' 18:00 ' + dinnerName), rows[3]);
    assert.equal(await day.locator('.planner-change').count(), 0);
    const booking = day.locator('li').filter({ hasText: dinnerName });
    assert.equal(await booking.locator('time').innerText(), '18:00');

    await page.getByRole('button', { name: apply, exact: true }).tap();
    await page.getByRole('link', { name: view, exact: true }).tap();
    await page.reload();
    assert.equal(await dinner.innerText(), before);
    assert.deepEqual(await page.locator('.timeline .stop b').allInnerTexts(), [art, museum, dinnerName]);
    assert.equal(await page.locator('.timeline [data-action="edit/forest-walk"]').count(), 0);
  });
}

test('unknown airport and origin require explicit choices before showing a route', async t => {
  const page = await openApp(t, { mobile: true });
  await ask(page, '나 이제 공항 가야 돼?', true);
  const panel = page.locator('#planner-journey');
  await panel.waitFor();
  const map = panel.locator('a[href*="maps/dir"]');
  assert.equal(await map.count(), 0);
  assert.equal(await panel.locator('[data-journey=airport][aria-pressed=true]').count(), 0);
  await panel.locator('[data-journey=airport][data-choice=gmp]').tap();
  assert.equal(await map.count(), 0);
  await panel.locator('[data-journey=place][data-choice=hongdae]').tap();
  const route = new URL(await map.getAttribute('href'));
  assert.match(route.searchParams.get('origin'), /홍대/);
  assert.match(route.searchParams.get('destination'), /김포/);
});

test('an airport traveler can check step-free access with staff and return to the chosen route', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 360, height: 640 } });
  await ask(page, '서울역에서 김포공항으로 가는 길 알려줘', true);
  const panel = page.locator('#planner-journey');
  const map = panel.locator('[data-external=journey-map]');
  const original = new URL(await map.getAttribute('href'));
  assert.equal(original.searchParams.get('origin'), '서울역');
  assert.equal(original.searchParams.get('destination'), '김포국제공항');

  const adjust = panel.getByText('이동 계획 조정', { exact: true });
  await adjust.tap();
  await panel.getByRole('button', { name: '계단 없이', exact: true }).tap();
  await panel.getByText('무단차 경로 확인 필요', { exact: true }).waitFor();
  assert.equal(await map.count(), 0);
  const accessLink = panel.getByRole('link', { name: '계단 없는 동선 확인' });
  await accessLink.tap();
  const access = page.locator('.ma-scroll[data-page=access]');
  await access.waitFor();
  const stages = access.locator('.line');
  assert.deepEqual(await stages.locator('b').allTextContents(), ['출발역 승강기', '환승 통로', '도착역 출구', '건물 입구']);
  assert.equal(await stages.getByText('현장 확인 필요', { exact: true }).count(), 4);
  await access.getByRole('button', { name: '직원에게 물어보기' }).tap();
  assert.equal(await page.locator('.showcard h2[lang=ko]').innerText(), '엘리베이터가 어디예요?');

  await page.goBack();
  await access.waitFor();
  await page.goBack();
  await accessLink.waitFor();
  const any = panel.locator('[data-journey=access][data-choice=any]');
  if (!await any.isVisible()) await adjust.tap();
  await any.tap();
  assert.equal(await map.getAttribute('href'), original.href);
});

test('the map opens with the edited hotel and returns to the same arrival plan', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 360, height: 640 } });
  await ask(page, '인천공항 도착 후 명동역 호텔까지 어떻게 가?', true);
  const panel = page.locator('#planner-journey');
  await panel.getByText('이동 계획 조정', { exact: true }).tap();
  const hotel = '명동 테스트 호텔 A&B';
  await panel.getByRole('textbox', { name: '숙소 이름·주소' }).fill(hotel);
  await panel.getByRole('button', { name: '확인', exact: true }).tap();

  const map = panel.getByRole('link', { name: '구글 지도에서 경로 확인' });
  assert.equal(await panel.locator('details').getAttribute('open'), null);
  assert.ok(await map.evaluate(link => link === document.activeElement));
  const arrivalURL = page.url();
  const [mapTab] = await Promise.all([page.waitForEvent('popup'), map.tap()]);
  const route = new URL(mapTab.url());
  assert.equal(route.origin, 'https://www.google.com');
  assert.equal(route.searchParams.get('origin'), '인천국제공항');
  assert.equal(route.searchParams.get('destination'), hotel);
  await mapTab.close();
  assert.equal(page.url(), arrivalURL);
  await page.reload();
  assert.equal(new URL(await map.getAttribute('href')).searchParams.get('destination'), hotel);
  assert.ok((await panel.locator('h3').innerText()).endsWith(hotel));
});

test('reported palace closure with a hanbok deadline does not offer the closed palace', async t => {
  const page = await openApp(t);
  await ask(page, hanbok);
  const response = await page.locator('.ma-assistant-msg').last().innerText();
  assert.match(response, /반납/);
  assert.match(response, /왕복/);
  assert.equal(await page.getByRole('button', { name: '일정에 추가', exact: true }).count(), 0);
});

test('restaurant phrases ask about the ingredients the traveler named', async t => {
  const page = await openApp(t);
  await ask(page, '난 고기를 안 먹고 멸치 육수도 못 먹어. 내일 광장시장에 가는데 뭘 먹어볼 수 있을까? 주문할 때 가게 분께 보여드릴 한국어 문장도 알려줘.');
  const reply = page.locator('.ma-assistant-msg').last();
  assert.match(await reply.innerText(), /멸치.*[?？]/);
  assert.match(await reply.innerText(), /고기/);
  await ask(page, '아내랑 전주에서 비빔밥을 꼭 먹어보고 싶어. 우리는 채식을 하고 달걀은 먹지만 고기랑 고기 육수는 먹지 않아. 한옥마을 근처에서 우리 둘이 먹을 만한 곳이 있을까? 주문 전에 육수랑 고명을 확인할 한국어 문장도 써줄래?');
  await page.locator('.ma-assistant-msg').nth(1).waitFor();
  assert.match(await reply.innerText(), /달걀은 먹/);
  assert.match(await reply.innerText(), /고기 육수.*[?？]/);
  assert.doesNotMatch(await reply.innerText(), /멸치/);
});

test('rain without a location asks for the city, then uses the spoken answer', async t => {
  const page = await openApp(t, { mobile: true });
  await ask(page, rain, true);
  const cityChoices = page.locator('.planner-city-links');
  await cityChoices.waitFor();
  assert.equal(await page.locator('.planner-day').count(), 0);
  await ask(page, '제주야', true);
  const stops = page.locator('.planner-day li');
  await stops.first().waitFor();
  assert.match((await stops.allInnerTexts()).join(' '), /제주/);
  assert.match(await page.locator('#planner-result .ma-day-why').innerText(), /알려준 비/);
});

test('Gwangalli rain on a phone shows Busan stops that fit the afternoon', async t => {
  const page = await openApp(t, { mobile: true });
  await ask(page, '지금 광안리인데 비가 와서 해변에서 놀 계획이 다 틀어졌어. 나는 한국 오락실에 가보고 싶고, 여동생은 여덟 살이라 같이 놀 수 있는 곳이면 좋겠어. 저녁에 비가 그치면 다시 바다를 볼 수 있게, 오후 일정만 바꿔줄래?', true);
  const stops = page.locator('.planner-day li');
  await stops.first().waitFor();
  for (const stop of await stops.all()) {
    assert.match(await stop.innerText(), /부산박물관|부산근현대역사관/);
    const [start, end] = (await stop.locator('time').innerText()).split('–');
    assert.ok(start >= '12:00' && end <= '18:00');
  }
});

test('step-free questions keep unverified walking directions out of the map', async t => {
  const page = await openApp(t, { locale: 'en-US', mobile: true });
  await ask(page, '아내랑 해운대에서 바다를 보며 회를 먹고 싶어. 아내는 휠체어에서 식당 의자로 옮겨 앉기 어려워. 해운대역 엘리베이터에서 출발해서 식당 입구와 테이블까지 턱 없이 갈 수 있는 곳이 있을까? 예약 전에 가게에 직접 확인할 말도 알려줘.', true);
  const reply = page.locator('.ma-assistant-msg').last();
  await reply.waitFor();
  assert.match(await reply.innerText(), /step-free route/);
  assert.match(await reply.locator('.ma-answer [lang=ko]').innerText(), /휠체어.*테이블.*나요\?/);
  assert.match(await page.locator('#chat-status [lang=ko]').textContent(), /테이블/);
  await ask(page, '아이가 유모차에서 이제 막 잠들었어. 지금 동대문디자인플라자에 있고 광장시장에서 점심을 먹으려고 했는데, 지하철을 타는 게 편할까, 그냥 걷는 게 편할까? 계단에서 유모차를 들어야 하는 구간이 있는지랑 가는 길에 기저귀 갈 곳도 궁금해.', true);
  await page.locator('.ma-assistant-msg').nth(1).waitFor();
  await page.reload();
  const answer = await reply.locator('.ma-answer [lang=ko]').innerText();
  assert.match(answer, /유모차.*들지 않고/);
  assert.match(answer, /기저귀 교환대/);
  assert.equal(await page.locator('a[href*="maps/dir"]').count(), 0);
});

async function manualStops(t) {
  const page = await openApp(t, { mobile: true, entry: '/#plan' });
  await page.clock.setFixedTime(new Date('2026-11-24T09:00:00+09:00'));
  for (const [name, time, locked] of [
    ['서울숲 산책', '14:00', 'no'], ['성수 저녁 약속', '18:00', 'yes'],
  ]) {
    await page.locator('[data-action="new/entry"]').tap();
    const form = page.locator('[data-form=item]');
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=date]').fill('2026-11-24');
    await form.locator('[name=time]').fill(time);
    await form.locator('[name=locked]').selectOption(locked);
    await form.locator('[type=submit]').tap();
  }
  const manual = page.locator('.timeline .stop').filter({ hasText: '서울숲 산책' });
  const action = await manual.getAttribute('data-action');
  const booking = page.locator('.timeline .stop').filter({ hasText: '성수 저녁 약속' });
  const before = await booking.innerText();
  return { page, action, booking, before };
}

test('choose a manual afternoon stop, edit it, and keep the original times', async t => {
  const { page, action, booking, before } = await manualStops(t);
  await ask(page, '비 와. 오후만 바꿔줘', true);
  const reply = page.locator('.ma-assistant-msg').last();
  assert.match(await reply.innerText(), /18:00.*성수 저녁 약속/);
  const edit = reply.locator('[data-action^="edit/"]');
  await edit.first().waitFor();
  assert.equal(await edit.count(), 1);
  assert.equal(await edit.getAttribute('data-action'), action);
  await edit.tap();
  const form = page.locator('[data-form=item]');
  assert.equal(await form.locator('[name=name]').inputValue(), '서울숲 산책');
  assert.equal(await form.locator('[name=time]').inputValue(), '14:00');
  await form.locator('[name=name]').fill('내가 고른 실내 전시');
  await form.locator('[type=submit]').tap();
  await page.waitForURL('**/#plan');
  await page.reload();
  const saved = page.locator('.timeline .stop').filter({ hasText: '내가 고른 실내 전시' });
  assert.equal(await saved.getAttribute('data-action'), action);
  assert.equal(await saved.locator('time').innerText(), '14:00');
  assert.equal(await booking.innerText(), before);
});

test('preview and cancel before applying an indoor alternative to the chosen row', async t => {
  const { page, action, booking, before } = await manualStops(t);
  const reply = page.locator('.ma-assistant-msg').last();
  const selected = page.locator('.timeline [data-action="' + action + '"]');
  async function preview() {
    await ask(page, '비 와. 오후만 바꿔줘', true);
    await reply.getByRole('button', { name: /14:00.*실내 대안 보기/ }).tap();
    await reply.getByRole('button', { name: '이 일정으로 변경' }).waitFor();
  }

  await preview();
  await reply.getByRole('button', { name: '원래대로 둘래' }).tap();
  await reply.getByText(/원래 일정을 유지했어요/).first().waitFor();
  await page.goto(new URL('/#plan', url).href);
  assert.match(await selected.innerText(), /서울숲 산책/);
  assert.equal(await booking.innerText(), before);

  await preview();
  const alternative = await reply.locator('.ma-day-diff strong').innerText();
  assert.ok(alternative.trim() && alternative !== '서울숲 산책');
  await reply.getByRole('button', { name: '이 일정으로 변경' }).tap();
  await reply.getByText(/오후 일정을 바꿨어요/).first().waitFor();
  await page.goto(new URL('/#plan', url).href);
  await page.reload();
  assert.equal(await selected.locator('b').innerText(), alternative);
  assert.equal(await selected.locator('time').innerText(), '14:00');
  assert.equal(await booking.innerText(), before);
});

test('a saved trip keeps its return date and separate inbound and outbound airports', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 360, height: 640 } });
  await openAssistant(page);
  const myTrip = page.locator('.ma-nav [data-action="go/mytrip"]');
  await page.locator('[data-action="chat-trip"]').tap();
  await page.locator('dialog [data-action="go/trip"]').tap();
  const tripForm = page.locator('[data-form=trip]');
  await tripForm.locator('[name=name]').fill('서울 사흘');
  await tripForm.locator('[name=arrival]').fill(days[0]);
  await tripForm.locator('[name=departure]').fill(days[2]);
  await tripForm.locator('[name=hotel]').fill('명동역 호텔');
  await tripForm.locator('[type=submit]').tap();
  await page.locator('.ma-scroll[data-page=home]').waitFor();
  await ask(page, '11월 29일부터 3일간 일정 짜줘', true);
  const save = page.locator('[data-planner=save]');
  assert.equal(await save.innerText(), '일정 저장 · 11월 29일~12월 1일');
  await save.tap();
  await page.locator('#planner-result a[href="#plan"]').tap();
  await page.reload();

  const returnDayStops = page.locator('.timeline .stop').filter({
    has: page.locator('small', { hasText: days[2] }),
  });
  const origin = await returnDayStops.last().locator('b').innerText();
  const panel = page.locator('#planner-journey');
  async function checkReturnDates() {
    await panel.getByText(/^귀국일.*2026-11-29$/).waitFor();
    await panel.getByText(/^요청한 관광 기간.*2026-11-29.*2026-12-01$/).waitFor();
  }
  const legs = page.getByRole('navigation', { name: '공항 이동 계획' });
  await legs.getByRole('link', { name: '귀국 · 공항으로' }).tap();
  await checkReturnDates();
  await panel.locator('[data-choice=gmp]').tap();
  const adjust = panel.locator('details > summary');
  await adjust.tap();
  const lastStop = panel.locator('[data-journey=place][data-choice=stop]');
  const label = await lastStop.innerText();
  assert.ok(label.includes(days[2]) && label.includes(origin), label);
  await lastStop.tap();

  async function reopenLeg(name) {
    await myTrip.tap();
    await page.locator('.task-body [data-action="go/plan"]').first().tap();
    await legs.getByRole('link', { name }).tap();
  }
  await reopenLeg('입국 · 숙소로');
  assert.equal(await panel.locator('[data-journey=airport][aria-pressed=true]').count(), 0);
  await panel.locator('[data-choice=icn]').tap();
  assert.match(await panel.locator('h3').innerText(), /^인천국제공항.*명동역 호텔$/);
  await reopenLeg('귀국 · 공항으로');
  await page.reload();
  const map = new URL(await panel.locator('a[href*="maps/dir"]').getAttribute('href'));
  assert.equal(map.searchParams.get('origin'), origin);
  assert.match(map.searchParams.get('destination'), /김포/);
  await checkReturnDates();
});

test('두 날짜와 두 공항을 말하면 고른 날의 이동에만 반영해요', async t => {
  const requests = {
    'ko-KR': '오늘이나 내일 인천공항 또는 김포공항에서 명동 숙소로 가려고 해. 오후 3시 열차로 계단 없이 갈 수 있어?',
    'en-US': 'Today or tomorrow I will arrive at either Incheon Airport or Gimpo Airport. Take me to my hotel in Myeongdong. Can I take a step-free train at 3 pm?',
    'ja-JP': '今日か明日、仁川空港か金浦空港に着いて、明洞のホテルに行きたいです。午後3時の電車で階段を使わずに行けますか？',
    'zh-CN': '今天或明天从仁川机场或金浦机场到明洞的酒店。下午3点的列车能无障碍到吗？',
  };
  for (const [locale, question] of Object.entries(requests)) {
    await t.test(locale, async t => {
      const page = await openApp(t, { locale, mobile: true, mobileViewport: { width: 375, height: 667 } });
      const original = await page.evaluate(() => state.trip);
      await ask(page, question, true);
      const panel = page.locator('#planner-journey');
      await panel.locator('[data-journey=date]').first().waitFor();
      const datePrompt = { 'ko-KR': '항공권에 적힌 날짜를 선택하세요.', 'en-US': 'Choose the date on your ticket.',
        'ja-JP': '航空券に記載された日付を選んでください。', 'zh-CN': '请选择机票上的日期。' };
      assert.equal(await panel.locator('legend').innerText(), datePrompt[locale]);
      assert.deepEqual(await panel.locator('[data-journey=date]').allTextContents(), ['2026-11-24', '2026-11-25']);
      assert.deepEqual(await page.evaluate(() => state.trip), original);
      await page.clock.setFixedTime(new Date('2026-11-25T13:30:00+09:00'));
      await page.reload();
      await panel.locator('[data-choice="2026-11-25"]').tap();
      await panel.locator('[data-choice=gmp]').waitFor();
      assert.equal(await panel.locator('[data-journey=airport][aria-pressed=true]').count(), 0);
      await panel.locator('[data-choice=gmp]').tap();
      await panel.locator('p[lang=ko]').waitFor();
      assert.equal(await panel.locator('[data-external=journey-map]').count(), 0);
      const current = await page.evaluate(() => state.trip);
      const arrival = current.datedJourneyChoices['2026-11-25'].seoul.arrival;
      assert.equal(arrival.airport, 'gmp');
      assert.equal(arrival.clock, undefined);
      assert.equal(arrival.access, 'stepfree');
      assert.deepEqual(current.journeyChoices, original.journeyChoices);
    });
  }
});

test('홈에서 말한 내일 00:35 귀국편을 오늘 공항 이동 안내에 써요', async t => {
  const page = await openApp(t, { locale: 'ja-JP', mobile: true, mobileViewport: { width: 375, height: 667 } });
  await openAssistant(page);
  await page.locator('[data-action="chat-trip"]').tap();
  await page.locator('[data-action="go/trip"]:visible').first().tap();
  const trip = page.locator('[data-form=trip]');
  await trip.locator('[name=arrival]').fill('2026-11-23');
  await trip.locator('[name=departure]').fill('2026-12-02');
  await trip.locator('[name=departureTime]').fill('19:50');
  await trip.locator('[name=hotel]').fill('Seoul Station Hotel');
  await trip.locator('[type=submit]').tap();

  const home = page.locator('[data-action="go/home"]:visible').first();
  await home.tap();
  await ask(page, 'ホテルを20:05に出ます。明日、金浦空港から帰国します。飛行機は00:35に出発します。', true);
  const panel = page.locator('#planner-journey');
  await panel.getByText(/2026-11-25.*00:35/).waitFor();
  await page.reload();
  await panel.getByText(/2026-11-25.*00:35/).waitFor();
  await home.tap();
  await ask(page, '今日何しよう？', true);
  await page.locator('.planner-day').first().getByText(/00:35.*20:35/).waitFor();

  // The answer stays in the chat, so the trip opens from the chat's own trip button.
  await page.locator('[data-action="chat-trip"]').tap();
  await page.locator('[data-action="go/trip"]:visible').first().tap();
  assert.equal(await trip.locator('[name=departure]').inputValue(), '2026-12-02');
  assert.equal(await trip.locator('[name=departureTime]').inputValue(), '19:50');
});

for (const [locale, flight, target, previousDay] of [
  ['ja-JP', '明日、金浦空港から帰国します。飛行機は午前2時に出発します。ホテルを何時に出ればいいですか？',
    '明日の0時20分に空港に着きたいです。ホテルからは50分かかります。', '前日 23:00'],
  ['zh-CN', '明天从酒店去金浦机场回国。航班在上午2点起飞。我应该几点从酒店出发？',
    '我想明天00:20到机场，从酒店过去要50分钟。', '前一天 23:00'],
]) {
  test(locale + ' keeps the return flight and the airport arrival target separate', async t => {
    const page = await openApp(t, { locale, mobile: true, mobileViewport: { width: 375, height: 667 } });
    await page.clock.setFixedTime(new Date('2026-11-25T13:30:00+09:00'));
    await openAssistant(page);
    await page.locator('[data-action="chat-trip"]').tap();
    await page.locator('[data-action="go/trip"]:visible').first().tap();
    const tripForm = page.locator('[data-form=trip]');
    await tripForm.locator('[name=arrival]').fill('2026-11-25');
    await tripForm.locator('[name=departure]').fill('2026-12-02');
    await tripForm.locator('[name=departureTime]').fill('19:50');
    await tripForm.locator('[name=hotel]').fill('Seoul Station Hotel');
    await tripForm.locator('[type=submit]').tap();
    await page.locator('.ma-scroll[data-page=home]').waitFor();
    await ask(page, flight, true);
    const panel = page.locator('#planner-journey');
    await panel.getByText(/2026-11-26.*02:00/).waitFor();
    assert.match(page.url(), /[?&]journey=departure(?:&|$)/);
    assert.match(page.url(), /[?&]leaveTime=1(?:&|$)/);
    assert.match(await panel.locator('h3').innerText(), /^Seoul Station Hotel → 金浦/);
    const ticket = page.url();

    await page.locator('.ma-mobile-brand [data-action="go/home"]').tap();
    await ask(page, target, true);
    const answer = page.locator('.ma-answer').last();
    await answer.getByText(new RegExp(previousDay)).first().waitFor();
    assert.match(await answer.innerText(), /00:20/);
    await page.goto(ticket);
    await panel.getByText(/2026-11-26.*02:00/).waitFor();
    assert.match(await panel.locator('h3').innerText(), /^Seoul Station Hotel → 金浦/);
    await page.locator('.ma-nav [data-action="go/mytrip"]').tap();
    await page.locator('.ma-trip-cover [data-action="go/trip"]').tap();
    assert.equal(await tripForm.locator('[name=departure]').inputValue(), '2026-12-02');
    assert.equal(await tripForm.locator('[name=departureTime]').inputValue(), '19:50');
  });
}

test('숙소에서 언제 나설지 물으면 항공권 시각을 쓰고 말하지 않은 공항은 직접 골라요', async t => {
  for (const [locale, named] of [
    ['ja-JP', '明日の午前2時の飛行機に乗ります。金浦空港に行くには何時にホテルを出ればいいですか？'],
    ['zh-CN', '我的航班明天凌晨2点起飞。我应该几点从酒店出发去金浦机场？'],
    ['zh-CN', '我明天凌晨两点的飞机。需要几点从酒店出发去金浦机场？'],
    ['zh-CN', '我明天凌晨2点的飞机。需要几点从酒店出发去金浦机场？'],
  ]) {
    for (const hasAirport of [false, true]) {
      const words = hasAirport ? named : named.replace('金浦', '');
      await t.test(words, async t => {
        const page = await openApp(t, { locale, mobile: true, mobileViewport: { width: 375, height: 667 } });
        await ask(page, words, true);
        const panel = page.locator('#planner-journey');
        await panel.getByText(/2026-11-25.*02:00/).waitFor();
        assert.match(page.url(), /[?&]journey=departure(?:&|$)/);
        const advice = locale === 'ja-JP' ? /何時までに着きたいか.*何分/ : /想几点到机场.*需要多少分钟/;
        await panel.getByText(advice).waitFor();
        const selected = panel.locator('[data-journey=airport][aria-pressed=true]');
        if (!hasAirport) {
          assert.equal(await selected.count(), 0);
          assert.equal(await panel.locator('[data-external=journey-map]').count(), 0);
          await panel.locator('[data-journey=airport][data-choice=icn]').tap();
        }
        assert.equal(await selected.getAttribute('data-choice'), hasAirport ? 'gmp' : 'icn');
        await panel.getByText(/2026-11-25.*02:00/).waitFor();
      });
    }
  }
});

test('후보로 말한 항공편 시각은 비워 두고 이미 정해 둔 같은 날 시각도 지켜요', async t => {
  for (const [locale, route, unknown, setTime, confirmed] of [
    ['ja-JP', '明日、金浦空港から帰国します。', '飛行機は午前2時か午前3時に出発します。まだ分かりません。',
      '飛行機は04:15に出発します。', '飛行機は午前2時に出発します。電車は午後2時か午後3時です。'],
    ['zh-CN', '明天从酒店去金浦机场回国。', '航班在凌晨2点或凌晨3点起飞，还不确定。',
      '航班在04:15起飞。', '航班在凌晨2点起飞。火车是下午2点或下午3点。'],
  ]) {
    await t.test(locale, async t => {
      const page = await openApp(t, { locale, mobile: true, mobileViewport: { width: 375, height: 667 } });
      await openAssistant(page);
      await page.locator('[data-action="chat-trip"]').tap();
      await page.locator('[data-action="go/trip"]:visible').first().tap();
      const form = page.locator('[data-form=trip]');
      const original = { arrival: '2026-11-24', departure: '2026-12-02', departureTime: '19:50', hotel: 'Seoul Station Hotel' };
      for (const [key, value] of Object.entries(original)) await form.locator('[name=' + key + ']').fill(value);
      await form.locator('[type=submit]').tap();
      await page.locator('.ma-scroll[data-page=home]').waitFor();
      const home = page.locator('.ma-mobile-brand [data-action="go/home"]');
      for (const [words, expected] of [[unknown, null], [setTime, '04:15'], [unknown, '04:15'], [confirmed, '02:00']]) {
        await home.tap();
        await page.locator('.ma-scroll[data-page=home]').waitFor();
        await ask(page, route + words, true);
        const panel = page.locator('#planner-journey');
        await panel.getByText(/2026-11-25/).first().waitFor();
        await page.reload();
        const date = await panel.getByText(/2026-11-25/).first().innerText();
        if (expected) assert.ok(date.includes(expected), date);
        else assert.doesNotMatch(date, /02:00|03:00/);
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('majung.travel.v1')).trip);
        assert.equal(saved.datedJourneyChoices['2026-11-25'].seoul.departure.clock ?? null, expected);
        for (const [key, value] of Object.entries(original)) assert.equal(saved[key], value, key);
      }
    });
  }
});

test('내일 새벽 두 시 비행기면 숙소에서 출발하고 귀국일 아침 관광을 비워요', async t => {
  const page = await openApp(t, { locale: 'en-US', mobile: true, mobileViewport: { width: 375, height: 667 } });
  await ask(page, 'My flight leaves tomorrow at 2 am. What time should I leave my hotel for the airport?', true);
  const panel = page.locator('#planner-journey');
  await panel.getByText(/2026-11-25.*02:00/).waitFor();
  assert.equal(await panel.locator('h3').innerText(), 'Hotel → Select airport');
  await panel.getByText('Tell me when you want to reach the airport and how many minutes the trip takes so I can calculate when to leave.', { exact: true }).waitFor();
  await page.locator('.planner-day').first().waitFor();
  assert.equal(await page.locator('.planner-day li time').count(), 0);
  await panel.locator('[data-choice=gmp]').tap();
  assert.equal(await panel.locator('[data-external=journey-map]').count(), 0);
  const hotel = panel.locator('[data-journey-hotel]');
  await hotel.locator('input').fill('Seoul Station Hotel');
  await hotel.locator('[type=submit]').tap();
  await page.reload();
  const map = new URL(await panel.locator('[data-external=journey-map]').getAttribute('href'));
  assert.equal(map.searchParams.get('origin'), 'Seoul Station Hotel');
  assert.equal(map.searchParams.get('destination'), 'Gimpo International Airport');
});

test('예전 공항 카드와 대화가 다른 탭에서 고친 귀국편을 덮어쓰지 않아요', async t => {
  const page = await openApp(t, { mobile: true, mobileViewport: { width: 375, height: 667 } });
  async function editTrip(tab, departure, clock, hotel) {
    await openAssistant(tab);
    await tab.locator('[data-action="chat-trip"]').tap();
    await tab.locator('dialog [data-action="go/trip"]').tap();
    const form = tab.locator('[data-form=trip]');
    for (const [field, value] of Object.entries({ arrival: '2026-11-25', departure, departureTime: clock, hotel })) {
      await form.locator('[name=' + field + ']').fill(value);
    }
    await form.locator('[type=submit]').tap();
    await tab.waitForFunction(expected => JSON.parse(localStorage.getItem('majung.travel.v1')).trip.departureTime === expected, clock);
  }
  const home = page.locator('[data-action="go/home"]:visible').first();
  const panel = page.locator('#planner-journey');
  const stored = () => page.evaluate(() => localStorage.getItem('majung.travel.v1'));
  await editTrip(page, '2026-11-29', '19:50', '서울역 호텔');
  await home.tap();
  await ask(page, '숙소에서 공항으로 귀국하러 가', true);
  await panel.locator('[data-choice=gmp]').waitFor();

  const second = await page.context().newPage();
  await second.goto(url);
  await editTrip(second, '2026-11-30', '07:20', '홍대 호텔');
  const latest = await stored();
  await panel.locator('[data-choice=gmp]').tap();
  const conflict = page.locator('dialog[data-kind="journey-conflict"]');
  await conflict.getByText(/다른 탭에서 여행이 변경/).waitFor();
  assert.equal(await stored(), latest);
  await conflict.locator('[data-action=close]').tap();
  await home.tap();
  await ask(page, 'I landed at Incheon Airport. Take me to my hotel, Toyoko Inn Seoul Dongdaemun 2. Then I want to explore Seoul today.', true);
  await conflict.waitFor();
  assert.equal(await stored(), latest);
  await conflict.locator('[data-journey-reload]').tap();
  await ask(page, '숙소에서 공항으로 귀국하러 가', true);
  await panel.locator('[data-choice=gmp]').tap();
  await panel.getByText(/2026-11-30.*07:20/).waitFor();
  assert.equal(await panel.locator('h3').innerText(), '홍대 호텔 → 김포국제공항');
  const saved = JSON.parse(await stored()).trip;
  assert.deepEqual([saved.departure, saved.departureTime, saved.hotel, saved.journeyChoices.seoul.departure.airport],
    ['2026-11-30', '07:20', '홍대 호텔', 'gmp']);
});

test('모바일 홈에서 위치와 우천 경로를 고르고 메뉴를 촬영해 한국어로 주문해요', async t => {
  const context = await browser.newContext({
    locale: 'en-US', timezoneId: 'Asia/Seoul',
    isMobile: true, hasTouch: true, viewport: { width: 320, height: 844 },
    permissions: ['geolocation'], geolocation: { latitude: 37.55462, longitude: 126.97064 },
  });
  t.after(() => context.close());
  await context.addInitScript(() => {
    if (!localStorage.getItem('majung.travel.v1')) {
      localStorage.setItem('majung.travel.v1', JSON.stringify({
        version: 1,
        large: true,
        itinerary: [{ id: 'market-trip', place: 'market', name: '', date: '2026-11-24', time: '15:00', cost: 0 }],
      }));
    }
    const originalQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = descriptor => descriptor.name === 'geolocation'
      ? Promise.resolve({ state: 'prompt' }) : originalQuery(descriptor);
    window.orderSpeech = [];
    window.formFocus = [];
    document.addEventListener('focusin', event => {
      if (event.target.matches('textarea, input[type="text"], input[type="number"]'))
        window.formFocus.push(event.target.name);
    });
    Object.defineProperty(window, 'speechSynthesis', { value: {
      speak: utterance => window.orderSpeech.push([utterance.text, utterance.lang]),
      cancel() {}, getVoices: () => [],
    } });
  });

  const requests = [];
  const walkingPolyline = '_p~iF~ps|U_ulLnnqC';
  let mapConfigRequests = 0;
  let browserMapConfigured = false;
  const makeRoute = (minutes, walkMinutes, arrival, vehicle) => {
    const isBus = vehicle === 'BUS';
    const walkToBoard = isBus ? 1 : 3;
    return {
      minutes, walkMinutes, transfers: 0, timed: true, origin: [37.5548, 126.9709],
      destination: [37.57013, 126.99961], departure: '2026-11-24T14:20:00+09:00',
      arrival: '2026-11-24T' + arrival + ':00+09:00',
      rides: [{ vehicle, line: isBus ? '173' : '1', from: isBus ? 'Seoul Station Bus Center' : 'Seoul Station',
        fromKorean: isBus ? '서울역 버스환승센터' : '서울역', fromLocation: [37.5556, 126.9724],
        to: 'Jongno 5-ga', toKorean: '종로5가', stopCount: 4 }],
      steps: [
        { mode: 'walk', minutes: walkToBoard, ...(!isBus ? { instructions: ['Cross the station plaza.', 'Follow the signs for Line 1.'],
          polylines: [walkingPolyline] } : {}) },
        { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: walkMinutes - walkToBoard },
      ],
    };
  };
  let rainExpected = true;
  await context.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin !== new URL(url).origin) return route.abort();
    if (target.pathname === '/api/maps-config') {
      mapConfigRequests++;
      return route.fulfill({ json: { browserKey: browserMapConfigured ? 'browser-map-test-key' : '' } });
    }
    if (target.pathname === '/api/status') return route.fulfill({ json: { menuProvider: 'openai' } });
    if (target.pathname === '/api/transit') {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json: { status: 'ok', routes: [
        makeRoute(21, 9, '14:41', 'SUBWAY'), makeRoute(26, 4, '14:46', 'BUS'),
      ] } });
    }
    if (target.pathname === '/api/weather') {
      const at = target.searchParams.get('at') || route.request().postDataJSON().at;
      return route.fulfill({ json: { status: 'ok', source: 'kma', at: at.slice(0, 13) + ':00',
        temperature: 14, condition: rainExpected ? 'rain' : 'clear', rainChance: rainExpected ? 80 : 0,
        rainMm: rainExpected ? 1 : 0 } });
    }
    if (target.pathname === '/api/menu') return route.fulfill({ json: { items: [
      { original: '김밥', korean: '김밥', translated: 'Seaweed rice roll', price: 4000, priceBasis: 'item' },
    ] } });
    if (target.pathname.startsWith('/api/')) return route.fulfill({ status: 503, json: {} });
    return route.continue();
  });

  const page = await context.newPage();
  let sdkRequests = 0;
  await page.route('https://maps.googleapis.com/maps/api/js?*', request => {
    sdkRequests++;
    assert.equal(new URL(request.request().url()).searchParams.get('key'), 'browser-map-test-key');
    return request.fulfill({ contentType: 'text/javascript', body: `(${function installMapSdk() {
      const probe = window.mapProbe = { markers: [], paths: [] };
      const libraries = {
        maps: {
          Map: class {
            fitBounds() {}
            addListener() { return { remove() {} }; }
          },
          Polyline: class { constructor({ path }) { probe.paths.push(path); } },
        },
        core: { LatLngBounds: class { extend() {} } },
        marker: {
          AdvancedMarkerElement: class {
            constructor({ position, title }) { probe.markers.push({ position, title }); }
            append() {}
          },
          PinElement: class {},
        },
        geometry: { encoding: { decodePath: () => [{ lat: 37.5548, lng: 126.9709 }, { lat: 37.5556, lng: 126.9724 }] } },
      };
      window.google = { maps: { importLibrary: name => Promise.resolve(libraries[name]) } };
      window.majungTransitMapsReady();
    }})()` });
  });
  page.setDefaultTimeout(7000);
  await page.clock.setFixedTime(new Date('2026-11-24T14:20:00+09:00'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/#home', url).href);
  const tap = selector => page.locator(selector).tap();
  async function expectPrimary(button) {
    await button.waitFor();
    assert.equal(await page.locator('main .primary:visible').count(), 1, await button.innerText());
    assert.ok(await button.evaluate(element => element.classList.contains('primary')));
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, await button.innerText());
    assert.ok(box.x >= -1 && box.x + box.width <= page.viewportSize().width + 1, await button.innerText());
  }
  const home = page.locator('.ma-home-flow');
  const homeDirections = home.locator('[data-action="chat-route"]');
  await expectPrimary(homeDirections);
  assert.ok((await homeDirections.boundingBox()).y < 600);
  assert.equal(await page.locator('#askForm:visible').count(), 1);
  await homeDirections.tap();
  await tap('[data-action^="chat-mobility-route-detail/"]');
  const rainCompare = page.locator('[data-transit-compare]');
  await expectPrimary(rainCompare);
  const rainNote = await page.locator('.ma-weather-inline-label').boundingBox();
  const compareButton = await rainCompare.boundingBox();
  assert.ok(compareButton.y >= rainNote.y + rainNote.height + 8);
  const routeSummary = page.locator('.ma-transit-route-glance');
  assert.match(await routeSummary.innerText(), /First: walk to Seoul Station · 3 min[\s\S]*Cross the station plaza\.[\s\S]*Subway · Line 1/);
  const keyStops = routeSummary.locator('.ma-transit-key-stops > li');
  assert.equal(await keyStops.count(), 2);
  assert.match(await keyStops.nth(0).innerText(), /Board at[\s\S]*Seoul Station/);
  assert.match(await keyStops.nth(1).innerText(), /Get off at[\s\S]*Jongno 5-ga/);
  assert.match(await routeSummary.innerText(), /Estimated travel time 21 min · Walk 9 min/);
  const map = routeSummary.locator('.ma-transit-map');
  const mapToggle = map.locator('summary');
  assert.ok((await mapToggle.boundingBox()).height >= 44);
  assert.equal(mapConfigRequests, 0);
  assert.equal(sdkRequests, 0);
  await mapToggle.tap();
  await map.getByText(/The map did not load here/).waitFor();
  assert.equal(await map.locator('.ma-transit-map-frame').isVisible(), false);
  assert.match(await map.locator('a').getAttribute('href'), /travelmode=walking/);
  assert.equal(sdkRequests, 0);
  await mapToggle.tap();
  browserMapConfigured = true;
  await mapToggle.tap();
  await map.locator('.ma-transit-map-frame').waitFor();
  const mapProbe = await page.evaluate(() => window.mapProbe);
  assert.deepEqual(mapProbe.markers, [
    { position: { lat: 37.55462, lng: 126.97064 }, title: 'Starting location from GPS' },
    { position: { lat: 37.5556, lng: 126.9724 }, title: 'Seoul Station' },
  ]);
  assert.deepEqual(mapProbe.paths, [[{ lat: 37.5548, lng: 126.9709 }, { lat: 37.5556, lng: 126.9724 }]]);
  assert.equal(sdkRequests, 1);
  await mapToggle.tap();
  await rainCompare.tap();
  const comparison = page.locator('#transit-route-options');
  assert.equal(await page.locator('.ma-transit-recommendation:visible, .ma-transit-settings:visible, [data-transit-weather-result]:visible').count(), 0);
  const shorterWalk = comparison.locator('label').filter({ has: page.locator('input[value="1"]') });
  assert.match(await shorterWalk.innerText(), /Least walking[\s\S]*Walk 4 min/);
  await shorterWalk.tap();
  const displaySettings = page.getByRole('button', { name: 'Text & contrast' });
  await displaySettings.tap();
  const highContrast = page.getByRole('checkbox', { name: 'High contrast' });
  assert.equal(await page.getByRole('checkbox', { name: 'Larger text' }).isChecked(), true);
  await highContrast.press('Space');
  assert.equal(await highContrast.isChecked(), true);
  await highContrast.press('Escape');
  assert.equal(await displaySettings.evaluate(button => button === document.activeElement), true);
  assert.equal(await shorterWalk.locator('input').isChecked(), true);
  const useRoute = comparison.locator('button[type="submit"]');
  await expectPrimary(useRoute);
  await useRoute.tap();
  const confirmed = page.locator('.ma-transit-confirmed');
  const arrived = page.locator('[data-action="transit-follow/arrive"]:visible');
  const stepGuide = confirmed.locator('[data-action="transit-follow/steps"]');
  await expectPrimary(stepGuide);
  assert.match(await confirmed.innerText(), /26 min/);
  assert.equal(await comparison.isVisible(), false);
  assert.equal(await page.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), false);
  await stepGuide.tap();
  await page.getByRole('heading', { name: 'Walk to Seoul Station Bus Center', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), false);
  const walkMap = page.getByRole('link', { name: /Open walking directions/ });
  await walkMap.waitFor();
  const walkingRoute = new URL(await walkMap.getAttribute('href'));
  assert.equal(walkingRoute.searchParams.get('travelmode'), 'walking');
  assert.equal(walkingRoute.searchParams.get('destination'), '37.5556,126.9724');
  assert.equal(walkingRoute.searchParams.get('origin'), '37.55462,126.97064');
  const followMap = page.locator('.ma-transit-follow .ma-transit-map');
  if (!(await followMap.evaluate(element => element.open))) await followMap.locator('summary').tap();
  await followMap.locator('.ma-transit-map-frame').waitFor();
  assert.equal(await page.evaluate(() => window.mapProbe.paths.length), 1);
  const finishedFirstWalk = page.getByRole('button', { name: 'I’m at the stop', exact: true });
  await expectPrimary(finishedFirstWalk);
  await finishedFirstWalk.tap();
  for (const name of ['I boarded', 'I got off', 'Finished walking']) {
    const stepButton = page.getByRole('button', { name, exact: true });
    await expectPrimary(stepButton);
    await stepButton.tap();
  }
  await expectPrimary(arrived);
  await arrived.tap();
  await page.waitForURL('**/#home');
  const homeMenu = home.locator('[data-action="chat-photo-menu"]');
  await expectPrimary(homeMenu);
  assert.equal(await homeDirections.count(), 0);
  assert.match(await home.innerText(), /Gwangjang Market/);
  // The standalone menu also remains available through its original shared link.
  // The chat camera, photo confirmation and inline order are exercised in majung-chat-home.
  await page.goto(new URL('/#scan?mode=menu&from=home', url).href);
  assert.equal(requests.at(-1).from, '37.55462,126.97064');
  assert.equal(requests.at(-1).arrival, '');
  assert.equal(await page.locator('.ma-task-flow textarea:visible').count(), 0);

  const camera = page.locator('.ma-menu-flow[data-menu-stage="photo"] [data-action="menu-camera"]');
  await expectPrimary(camera);
  assert.equal(await page.locator('[data-action="menu-file"]').isVisible(), false);
  const chooser = page.waitForEvent('filechooser');
  await camera.tap();
  await (await chooser).setFiles({
    name: 'camera.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=', 'base64'),
  });
  const dishes = page.locator('.ma-menu-flow[data-menu-stage="dishes"]');
  await dishes.waitFor();
  assert.equal(await camera.isVisible(), false);
  await dishes.locator('[data-action="menu-item/0"]').tap();
  await page.locator('#menu-order-phrase').waitFor();
  assert.match(await page.locator('#menu-order-phrase').innerText(), /김밥 한\s*개 주세요/);
  const speak = page.locator('[data-action="speak"]');
  await expectPrimary(speak);
  assert.equal(await page.locator('#menu-order-options').getAttribute('open'), null);
  await speak.tap();
  assert.deepEqual(await page.evaluate(() => window.orderSpeech), [['김밥 한 개 주세요.', 'ko-KR']]);
  await tap('.ma-task-title [data-action="scan/menu"]');
  await tap('.ma-task-title a[href="#home"]');
  await page.waitForURL('**/#home');
  await tap('.ma-home-flow [data-action^="home-arrival-dismiss/"]');
  // Dismissing is a locked write; reload only after the home card has changed.
  await page.locator('.ma-home-flow [data-action^="home-arrival-dismiss/"]').waitFor({ state: 'detached' });
  rainExpected = false;
  await page.reload();
  const chooseDestination = page.locator('.ma-chat-choices [data-action="chat-route"]');
  await chooseDestination.waitFor();
  assert.equal(await homeMenu.count(), 0);
  // Exercise manual origin/destination picking and dry-weather walking in the full route view.
  await page.goto(new URL('/#transit?compare=1&manual=1', url).href);
  await tap('[data-transit-place-choice="to"][value="광장시장"]');
  const pickedRoute = page.waitForResponse(response => new URL(response.url()).pathname === '/api/transit');
  await tap('[data-transit-place-choice="from"][value="서울역"]');
  await pickedRoute;
  assert.equal(requests.at(-1).from, '서울역');
  const dryStart = page.locator('[data-action="transit-follow/start"]:visible');
  await expectPrimary(dryStart);
  assert.equal(await rainCompare.isVisible(), false);
  await dryStart.tap();
  await page.locator('[data-action="transit-follow/steps"]').tap();
  const subwayWalk = page.locator('.ma-transit-follow');
  await subwayWalk.getByRole('heading', { name: 'Walk to Seoul Station', exact: true }).waitFor();
  assert.deepEqual(await subwayWalk.locator('ol li').allInnerTexts(), ['Cross the station plaza.', 'Follow the signs for Line 1.']);
  assert.deepEqual(await page.evaluate(() => window.formFocus), []);

  await page.goto(new URL('/#images', url).href);
  await tap('.ma-image-tools [data-action="scan/menu"]');
  await tap('.ma-task-title a[href="#images"]');
  await page.waitForURL('**/#images');
  assert.deepEqual(errors, []);
});

test('공유 시연 링크를 열면 일정 입력 없이 우천 경로와 한국어 주문을 체험해요', async t => {
  const savedTravel = JSON.stringify({ version: 1, itinerary: [], trip: { name: 'My separate trip' } });
  for (const width of [320, 390]) {
    await t.test(`${width}px`, async t => {
      const page = await browser.newPage({
        locale: 'en-US', timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true,
        viewport: { width, height: 844 },
      });
      t.after(() => page.close());
      page.setDefaultTimeout(7000);
      const externalCalls = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', request => {
        const target = new URL(request.request().url());
        if (target.origin === 'https://www.google.com' && target.pathname === '/maps/embed') {
          return request.fulfill({ contentType: 'text/html', body: '<p>Sample map</p>' });
        }
        if (target.origin !== new URL(url).origin) return request.abort();
        if (/^\/api\/(transit|weather|menu|maps-config)$/.test(target.pathname)) externalCalls.push(target.pathname);
        return request.continue();
      });
      await page.addInitScript(stored => {
        localStorage.setItem('majung.travel.v1', stored);
        window.previewInputs = [];
        document.addEventListener('focusin', event => {
          if (event.target.matches('textarea, input[type="text"], input[type="number"]'))
            window.previewInputs.push(event.target.name);
        });
        navigator.geolocation.getCurrentPosition = () => window.previewInputs.push('GPS');
        window.previewSpeech = [];
        Object.defineProperty(window, 'speechSynthesis', { value: {
          speak: utterance => window.previewSpeech.push([utterance.text, utterance.lang]),
          cancel() {}, getVoices: () => [],
        } });
        HTMLMediaElement.prototype.play = function () {
          window.previewSpeech.push(this.currentSrc || this.src);
          return Promise.resolve();
        };
      }, savedTravel);
      await page.goto(new URL('/?demo=guided-travel#home', url).href);
      const tap = selector => page.locator(selector).tap();
      const home = page.locator('.ma-home-flow');
      await home.getByText('Gwangjang Market', { exact: true }).waitFor();
      await tap('[data-action="journeystop/market-trip"]');
      await tap('[data-action="transit-location"]');
      const routeSummary = page.locator('.ma-transit-route-glance');
      await routeSummary.waitFor();
      assert.match(await routeSummary.innerText(), /First: walk to Seoul Station · 3 min[\s\S]*Cross the plaza toward the Seoul Station building\.[\s\S]*Subway · Line 1/);
      const keyStops = routeSummary.locator('.ma-transit-key-stops > li');
      assert.equal(await keyStops.count(), 2);
      assert.match(await keyStops.nth(0).innerText(), /Board at[\s\S]*Seoul Station/);
      assert.match(await keyStops.nth(1).innerText(), /Get off at[\s\S]*Jongno 5-ga/);
      assert.match(await routeSummary.innerText(), /Estimated travel time 21 min · Walk 9 min/);
      const stopCount = page.locator('[data-transit-stop-count]:visible');
      const intermediate = page.locator('.ma-transit-stop-list');
      assert.equal(await stopCount.count(), 1);
      assert.equal(await stopCount.innerText(), 'Stops in between 3');
      assert.equal(await intermediate.count(), 0);
      const sampleMap = routeSummary.locator('.ma-transit-map');
      assert.equal(await sampleMap.locator('iframe').count(), 0);
      await sampleMap.locator('summary').tap();
      const frame = sampleMap.locator('iframe');
      await frame.waitFor();
      assert.match(await frame.getAttribute('src'), /^https:\/\/www\.google\.com\/maps\/embed\?pb=/);
      assert.match(await sampleMap.innerText(), /Seoul Station Plaza · Sample starting point/);
      assert.ok((await frame.boundingBox()).height >= 200);
      await sampleMap.locator('summary').tap();
      await tap('[data-transit-compare]');
      const routeOptions = page.locator('#transit-route-options');
      const shorterWalk = routeOptions.locator('label:has(input[value="1"])');
      assert.match(await shorterWalk.innerText(), /Least walking[\s\S]*Walk 4 min/);
      await shorterWalk.tap();
      await routeOptions.locator('button[type="submit"]').tap();
      const confirmed = page.locator('.ma-transit-confirmed');
      assert.match(await confirmed.innerText(), /First: walk to Seoul Station Bus Center · 1 min[\s\S]*Estimated travel time 26 min · Walk 4 min/);
      assert.match(await confirmed.locator('.ma-transit-key-stops > li').first().innerText(),
        /Board at[\s\S]*Seoul Station Bus Center/);
      const busStops = ['북창동.소공동주민센터건너', '청계광장.광화문역5번출구', '종로1가.종각역',
        '종로2가', '종로3가역.탑골공원', '종로4가.종묘'];
      assert.equal(await stopCount.count(), 1);
      assert.equal(await stopCount.innerText(), 'Stops in between 6');
      assert.equal(await intermediate.count(), 0);
      await confirmed.locator('[data-action="transit-follow/steps"]').tap();
      const firstWalk = page.locator('.ma-transit-follow');
      await firstWalk.getByRole('heading', { name: 'Walk to Seoul Station Bus Center', exact: true }).waitFor();
      assert.deepEqual(await firstWalk.locator('ol li').allInnerTexts(), [
        'Follow the bus transfer center signs from Seoul Station Plaza.',
        'Find the boarding stop inside the transfer center.',
      ]);
      assert.equal(await firstWalk.getByRole('link', { name: /Open walking directions/ }).count(), 0);
      assert.equal(await firstWalk.getByRole('button', { name: 'I boarded', exact: true }).isVisible(), false);
      for (const name of ['I’m at the stop', 'I boarded', 'I got off', 'Finished walking']) {
        const step = page.getByRole('button', { name, exact: true });
        assert.equal(await page.locator('main .primary:visible').count(), 1);
        if (name === 'I boarded') {
          assert.equal(await stopCount.count(), 1);
          assert.equal(await stopCount.innerText(), 'Stops in between 6');
          assert.equal(await intermediate.count(), 0);
        } else if (name === 'I got off') {
          const ride = page.locator('.ma-transit-follow');
          assert.ok(await ride.getByRole('heading', { name: 'Where to get off', exact: true }).isVisible());
          assert.ok(await intermediate.isVisible());
          assert.deepEqual(await intermediate.locator('li [lang="ko"]').allTextContents(), busStops);
          assert.equal(await ride.locator('.ma-transit-stop-credit').count(), 0);
          assert.doesNotMatch(await ride.innerText(), /Stop data|Seoul Open Data Plaza/);
        }
        await step.tap();
      }
      await tap('[data-action="transit-follow/arrive"]');
      await home.locator('[data-action="scan/menu"]').tap();
      await tap('[data-action="menu-preview-photo"]');
      await tap('[data-action="menu-item/1"]');
      assert.match(await page.locator('#menu-order-phrase').innerText(), /김밥 한\s*줄 주세요/);
      await tap('[data-action="speak"]');
      await page.waitForFunction(() => window.previewSpeech.length > 0);
      const playback = await page.evaluate(() => window.previewSpeech[0]);
      if (Array.isArray(playback)) assert.deepEqual(playback, ['김밥 한 줄 주세요.', 'ko-KR']);
      else assert.match(playback, /\/gimbap\.wav$/);
      assert.deepEqual(await page.evaluate(() => window.previewInputs), []);
      assert.equal(await page.evaluate(() => localStorage.getItem('majung.travel.v1')), savedTravel);
      assert.deepEqual(externalCalls, []);
      assert.deepEqual(errors, []);
    });
  }
});
