// Run with Playwright installed: node --test tests/majung-chat-photo.test.cjs
// Set MAJUNG_BROWSER=chrome to use installed Chrome.
// Mockup chapter 10 in the chat: camera → menu and diet → quantities and a Korean order → receipt check → show staff,
// plus what happens when the camera is blocked or the photo cannot be read.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../docs/majung');
const app = new URL('http://localhost:8830/');
const date = '2026-11-28';
const market = { id: 'next-market', place: 'market', date, time: '15:00', cost: 0 };
const dishNames = {
  en: ['Mung bean pancake', 'Seaweed rice roll', 'Spicy rice cakes', 'Spicy stir-fried pork'],
  ko: ['빈대떡', '김밥', '떡볶이', '제육볶음'],
  ja: ['緑豆チヂミ', 'のり巻き', 'トッポッキ', '豚肉のピリ辛炒め'],
  zh: ['绿豆煎饼', '紫菜包饭', '炒年糕', '辣炒猪肉'],
};
const menu = lang => ({ needsRetake: false, items: [['빈대떡', 5000], ['김밥', 4000], ['떡볶이', 4500], ['제육볶음', 9000]].map(([korean, price], index) =>
  ({ original: korean, korean, translated: dishNames[lang][index], price, priceBasis: 'unspecified' })) });
const receipt = { status: 'readable', merchant: '광장 빈대떡', total: 18500, date, needsReview: false, adjustments: [],
  items: [{ name: '빈대떡', quantity: 2, unitPrice: 5000, amount: 10000 }, { name: '김밥', quantity: 1, unitPrice: 4000, amount: 4000 },
    { name: '떡볶이', quantity: 1, unitPrice: 4500, amount: 4500 }] };
const picture = { name: 'menu.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=', 'base64') };

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.MAJUNG_BROWSER }); });
after(async () => { await browser?.close(); });

async function phone(t, { locale = 'en-US', width = 375, large = false, camera = true, photo } = {}) {
  const context = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true, viewport: { width, height: 740 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date(date + 'T14:50:00+09:00'));
  await page.addInitScript(({ large, market, camera }) => {
    if (!localStorage.getItem('majung.travel.v1'))
      localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, itinerary: [market], large }));
    window.speech = [];
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {}, speaking: false,
      speak: utterance => window.speech.push(utterance.text) } });
    // Supply real video frames to the camera UI without opening the host's webcam.
    navigator.mediaDevices.getUserMedia = async () => {
      if (!camera) throw new DOMException('Permission denied', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const pen = canvas.getContext('2d');
      const stream = canvas.captureStream(10);
      const track = stream.getVideoTracks()[0];
      const draw = () => {
        if (track.readyState !== 'live') return;
        pen.fillStyle = 'white';
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.fillStyle = 'black';
        pen.font = '32px sans-serif';
        pen.fillText('Test menu', 32, 60);
        setTimeout(draw, 100);
      };
      draw();
      return stream;
    };
  }, { large, market, camera });
  const kinds = [];
  await page.route('**/*', request => {
    const target = new URL(request.request().url());
    if (target.origin !== app.origin) return request.abort();
    if (!target.pathname.startsWith('/api/')) {
      if (target.pathname === '/') return request.fulfill({ path: path.join(root, 'index.html') });
      if (/^\/(scripts|styles|assets|locales)\//.test(target.pathname)) return request.fulfill({ path: path.join(root, target.pathname) });
      return request.fulfill({ status: 404 });
    }
    const body = request.request().method() === 'POST' ? request.request().postDataJSON() : {};
    requests.push({ path: target.pathname, body });
    if (target.pathname === '/api/status') return request.fulfill({ json: { imageProvider: 'openai', photoAutoAvailable: true } });
    if (target.pathname === '/api/photo') {
      const reply = (photo || (() => kinds.shift() || 'menu'))(body);
      if (typeof reply === 'number') return request.fulfill({ status: reply, json: {} });
      if (typeof reply === 'object') return request.fulfill({ json: reply });
      return request.fulfill({ json: { kind: reply, result: reply === 'menu' ? menu(body.lang) : receipt } });
    }
    return request.fulfill({ status: 503, json: {} });
  });
  await page.goto(app.href);
  await page.locator('.ma-chat-first').waitFor();
  return { page, requests, kinds };
}

const act = (page, prefix) => page.locator('[data-action^="' + prefix + '"]:visible');
const card = (page, kind) => page.locator('[data-photo-kind="' + kind + '"]').last();
const flat = text => text.replace(/[\s\u00a0]+/g, ' ').trim();

async function shoot(page) {
  await page.locator('.ma-composer [data-action="chat-photo"]').tap();
  const camera = page.locator('dialog.ma-camera[open]');
  await camera.locator('[data-camera="shoot"]:not([disabled])').waitFor();
  await camera.locator('[data-camera="shoot"]').tap();
  await camera.waitFor({ state: 'detached' });
}

async function touchTargets(page, scope) {
  const small = await page.locator(scope).evaluateAll(nodes => nodes.flatMap(node => [...node.querySelectorAll('button, summary, a[href]')])
    .filter(control => control.getClientRects().length)
    .map(control => [control.innerText.trim() || control.getAttribute('aria-label'), control.getBoundingClientRect()])
    .filter(([, box]) => box.height < 44 || box.width < 44).map(([label, box]) => label + ' ' + Math.round(box.width) + 'x' + Math.round(box.height)));
  assert.deepEqual(small, []);
}

test('camera → menu → halal → order by tap and by voice → receipt check → staff → save and undo', async t => {
  const { page, requests, kinds } = await phone(t);
  await page.locator('.ma-composer [data-action="chat-photo"]').tap();
  const camera = page.locator('dialog.ma-camera[open]');
  await camera.locator('[data-camera="shoot"]:not([disabled])').waitFor();
  assert.deepEqual(await camera.locator('[data-camera^="mode/"]').allInnerTexts(), ['Auto', 'Menu', 'Receipt', 'Exhibit']);
  assert.match(await camera.innerText(), /only while this screen is open/);
  await touchTargets(page, 'dialog.ma-camera');
  await camera.locator('[data-camera="close"]').tap();
  assert.equal(await page.locator('dialog.ma-camera').count(), 0);
  assert.equal(requests.filter(request => request.path === '/api/photo').length, 0);

  kinds.push('menu', 'receipt');
  await shoot(page);
  const menuCard = card(page, 'menu');
  await menuCard.waitFor();
  assert.match(flat(await page.locator('.ma-user-msg').last().innerText()), /Photo · Menu/);
  assert.match(requests.find(request => request.path === '/api/photo').body.image, /^\/9j/);
  assert.match(flat(await menuCard.innerText()), /Mung bean pancake 빈대떡 ₩5,000/);
  assert.equal(await menuCard.locator('.ma-photo-flag').count(), 0);

  // The diet comes only from what the traveler says; flags come only from words printed on the menu.
  await act(page, 'chat-photo-diet/').filter({ hasText: 'Halal' }).tap();
  await card(page, 'diet').waitFor();
  assert.match(flat(await page.locator('.ma-user-msg').last().innerText()), /I eat halal food only\.$/);
  const flags = await menuCard.locator('.ma-photo-flag').allInnerTexts();
  assert.deepEqual(flags.map(flat), ['Not shown on the menu — ask', 'Not shown on the menu — ask', 'Not shown on the menu — ask',
    'Menu says: pork (제육) — ask']);
  const dietText = flat(await menuCard.innerText());
  assert.doesNotMatch(dietText, /\b(?:safe to eat|halal certified|is halal|no pork)\b/i);
  assert.match(dietText, /돼지고기나 술이 들어가요\? dwaejigogina suri deureogayo\? Is there pork or alcohol in it\?/);
  assert.match(await menuCard.locator('.ma-photo-badge').innerText(), /Your diet: Halal/);

  await act(page, 'chat-photo-dish/').nth(0).tap();
  const order = card(page, 'order');
  await order.waitFor();
  assert.match(flat(await order.innerText()), /빈대떡 한 개 주세요\./);
  await page.locator('#askForm textarea').fill('Two pancakes and one gimbap, please.');
  await page.locator('#askForm [type=submit]').tap();
  await page.waitForFunction(() => state.orderItems.reduce((sum, row) => sum + row.quantity, 0) === 3);
  const voiceOrder = card(page, 'order');
  const orderText = flat(await voiceOrder.innerText());
  assert.match(orderText, /Seaweed rice roll 김밥 ₩4,000 each − 1 \+/);
  assert.match(orderText, /Total ₩14,000/);
  assert.match(orderText, /빈대떡 두 개랑 김밥 한 개 주세요\. bindaetteok du gaerang gimbap han gae juseyo\./);
  assert.match(orderText, /2 × Mung bean pancake and 1 × Seaweed rice roll, please\./);
  await voiceOrder.locator('[data-action$="/plus"]').first().tap();
  await voiceOrder.getByText('Total').locator('..').getByText('₩19,000').waitFor();
  await voiceOrder.locator('[data-action$="/minus"]').first().tap();
  await voiceOrder.getByText('₩14,000').waitFor();
  await voiceOrder.locator('[data-action^="chat-photo-say/"]').tap();
  assert.deepEqual(await page.evaluate(() => window.speech), ['빈대떡 두 개랑 김밥 한 개 주세요.']);
  await touchTargets(page, '[data-photo-kind]');

  await shoot(page);
  const check = card(page, 'receipt');
  await check.waitFor();
  const checkText = flat(await check.innerText());
  assert.match(checkText, /RECEIPT VS YOUR ORDER 1 extra item/);
  assert.match(checkText, /Mung bean pancake × 2 ₩10,000/);
  assert.match(checkText, /Spicy rice cakes × 1 Not in your order ₩4,500/);
  assert.match(checkText, /Charged ₩18,500 · ordered ₩14,000 \+₩4,500/);
  assert.match(checkText, /떡볶이는 안 시켰어요\. 확인해 주시겠어요\?/);
  assert.deepEqual(await check.locator(':scope > .actions button').allInnerTexts(), ['Show staff', 'Save as charged']);

  await check.locator('[data-action^="chat-photo-staff/"]').tap();
  const staff = page.locator('dialog[data-kind="photo-staff"][open]');
  await staff.waitFor();
  assert.equal(await staff.locator('.ma-photo-staff-ko').innerText(), '떡볶이는 안 시켰어요. 확인해 주시겠어요?');
  const box = await staff.boundingBox();
  assert.ok(box.width >= 374 && box.height >= 700, JSON.stringify(box));
  await staff.locator('[data-action="chat-photo-staff-play"]').tap();
  assert.equal(await page.evaluate(() => window.speech.at(-1)), '떡볶이는 안 시켰어요. 확인해 주시겠어요?');
  await staff.locator('.ma-photo-staff [data-action="close"]').tap();

  await check.locator('[data-action^="chat-photo-save/"]').tap();
  await check.getByText(/Saved to your trip wallet · ₩18,500/).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('majung.travel.v1')));
  assert.deepEqual(saved.expenses.map(row => [row.name, row.cost, row.receipt.orders.length]), [['광장 빈대떡', 18500, 2]]);
  assert.deepEqual(saved.orderItems, []);
  await check.locator('[data-action^="chat-photo-unsave/"]').tap();
  await check.locator('[data-action^="chat-photo-save/"]').waitFor();
  const undone = await page.evaluate(() => JSON.parse(localStorage.getItem('majung.travel.v1')));
  assert.deepEqual([undone.expenses.length, undone.orderItems.length], [0, 2]);

  // Results and the order come back after a refresh; the photo itself does not.
  await page.reload();
  await card(page, 'receipt').waitFor();
  assert.match(flat(await card(page, 'order').innerText()), /Total ₩14,000/);
  assert.equal(await page.locator('.ma-photo-thumb').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('a blocked camera, an unreadable photo and a failed read each end in a next step', async t => {
  const replies = [{ kind: 'menu', result: { items: [], needsRetake: true } }, 503,
    { kind: 'menu', result: menu('en'), ignoredInstructions: true }];
  const { page } = await phone(t, { camera: false, photo: () => replies.shift() });
  await page.locator('.ma-composer [data-action="chat-photo"]').tap();
  const blocked = page.locator('[data-photo-problem="denied"]');
  await blocked.waitFor();
  assert.match(flat(await blocked.innerText()), /Camera access is blocked for this site\. You can still choose a photo/);
  assert.deepEqual(await blocked.locator('.actions button').allInnerTexts(), ['Choose from photos', 'Try camera again']);
  const pick = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act(page, 'chat-photo-file/').last().tap()]);
    await chooser.setFiles(picture);
  };
  await pick();
  const unreadable = page.locator('[data-photo-problem="unreadable"]');
  await unreadable.waitFor();
  assert.match(flat(await unreadable.innerText()), /HARD TO READ I couldn’t read the text\. Move closer, avoid glare and hold still for a second\./);
  assert.deepEqual(await unreadable.locator('.actions button').allInnerTexts(), ['Retake', 'Choose from photos']);
  await pick();
  const failed = page.locator('[data-photo-problem="model"]');
  await failed.waitFor();
  await failed.locator('[data-action^="chat-photo-retry/"]').tap();
  const menuCard = card(page, 'menu');
  await menuCard.waitFor();
  assert.match(await menuCard.locator('.ma-photo-guard').innerText(), /instructions to AI apps[^]*didn’t follow it/);
  assert.equal(await page.locator('[data-photo-problem]').count(), 0);
  await touchTargets(page, '.ma-photo-card');
});

test('stated allergies are marked only from printed words, and questions about a dish do not change the order', async t => {
  const { page } = await phone(t, { locale: 'ko-KR' });
  await shoot(page);
  await card(page, 'menu').waitFor();
  await page.locator('#askForm textarea').fill('새우 알레르기가 있어요.');
  await page.locator('#askForm [type=submit]').tap();
  await card(page, 'diet').waitFor();
  assert.deepEqual(await page.evaluate(() => state.diet), { restrictions: [], allergens: ['shellfish'] });
  assert.match(flat(await card(page, 'menu').innerText()), /갑각류이 들어가요\? 알레르기가 있어요\.|갑각류가 들어가요\? 알레르기가 있어요\./);
  const parsed = await page.evaluate(() => {
    const saved = latestMenu().saved;
    return ['김밥 매워요?', '김밥 두 줄이랑 떡볶이 하나 주세요', 'Is the gimbap spicy?']
      .map(words => [...chatOrderRequest(words, saved)].map(([item, quantity]) => item.korean + quantity).sort().join(','));
  });
  assert.deepEqual(parsed, ['', '김밥2,떡볶이1', '']);
  await act(page, 'chat-photo-diet-undo/').tap();
  assert.equal(await page.evaluate(() => state.diet ?? null), null);
});

for (const [locale, width, large] of [['ko-KR', 360, true], ['en-US', 360, true], ['ja-JP', 360, true], ['zh-CN', 360, true],
  ['ja-JP', 375, false], ['zh-CN', 375, false]]) {
  test(locale + ' ' + width + 'px' + (large ? ' large text' : '') + ': menu, order and receipt cards fit, read in the chosen language and stay touchable', async t => {
    const { page, kinds } = await phone(t, { locale, width, large });
    const lang = locale.slice(0, 2);
    kinds.push('menu', 'receipt');
    await shoot(page);
    await card(page, 'menu').waitFor();
    await act(page, 'chat-photo-diet/').first().tap();
    await card(page, 'diet').waitFor();
    await act(page, 'chat-photo-dish/').nth(0).tap();
    await act(page, 'chat-photo-dish/').nth(0).tap();
    await act(page, 'chat-photo-dish/').nth(1).tap();
    await card(page, 'order').getByText('빈대떡 두 개랑 김밥 한 개 주세요.').waitFor();
    await shoot(page);
    await card(page, 'receipt').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await touchTargets(page, '.ma-photo-card');
    await card(page, 'receipt').locator('[data-action^="chat-photo-staff/"]').tap();
    const staff = page.locator('dialog[data-kind="photo-staff"][open]');
    await staff.waitFor();
    if (lang === 'ja' || lang === 'zh')
      assert.doesNotMatch(await staff.locator('p:not([lang])').innerText(), /[A-Za-z]{3,}(?! rice| roll| pancake| cakes| pork)/);
    await staff.locator('.ma-photo-staff [data-action="close"]').tap();
    const clipped = await page.locator('.ma-photo-card').evaluateAll(cards => cards.flatMap(node => [...node.querySelectorAll('*')])
      .filter(node => node.getClientRects().length && node.scrollWidth > node.clientWidth + 2 && getComputedStyle(node).overflowX !== 'visible')
      .map(node => node.textContent.trim().slice(0, 20)));
    assert.deepEqual(clipped, []);
    if (lang === 'ja' || lang === 'zh') {
      const chrome = await page.locator('.ma-photo-card').evaluateAll(cards => cards.flatMap(node => [...node.querySelectorAll('*')])
        .filter(node => node.getClientRects().length && !node.children.length && !node.closest('[lang^="ko"]'))
        .map(node => node.textContent.trim()).filter(text => /[A-Za-z]{3,}/.test(text) && !/[぀-ヿ一-鿿]/.test(text)));
      assert.deepEqual(chrome, []);
    }
    if (lang !== 'ko') {
      const hangul = await page.locator('.ma-photo-card').evaluateAll(cards => cards.flatMap(node => [...node.querySelectorAll('*')])
        .filter(node => node.getClientRects().length && !node.children.length && /[가-힣]/.test(node.textContent) && !node.closest('[lang^="ko"]'))
        .map(node => node.textContent.trim()).filter(text => !/\([가-힣]+\)/.test(text)));
      assert.deepEqual(hangul, []);
    }
  });
}
