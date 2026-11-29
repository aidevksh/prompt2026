// Annotated screenshots of the frozen Majung version for the screen design spec.
// Serves the app from the snapshot with the same mocked APIs the browser tests use (deterministic, no keys).
// Usage: node shot-spec.cjs <outDir> [ID ...]   (NOMARK=1 skips the red markers, for README images)
const path = require('path');
const { chromium } = require(process.env.PW_DIR + '/node_modules/playwright');
const root = path.join(process.env.SNAP, 'docs/majung');
const app = new URL('http://localhost:8831/');
const date = '2026-11-28';
const day = [
  { id: 'palace', place: 'palace', date, time: '10:00', cost: 0 },
  { id: 'next-market', place: 'market', date, time: '15:00', cost: 0 },
  { id: 'forest', place: 'seoulForestWalk', date, time: '16:00', cost: 0 },
  { id: 'dinner', name: 'Dinner in Seongsu', date, time: '18:00', cost: 0, locked: true },
];
const subway = { timed: true, departure: date + 'T14:20:00+09:00', arrival: date + 'T14:41:00+09:00', minutes: 21, walkMinutes: 9, transfers: 0,
  origin: [37.5548, 126.9709], destination: [37.5701, 126.9996],
  rides: [{ vehicle: 'SUBWAY', line: '1', from: 'Seoul Station', to: 'Jongno 5-ga', stopCount: 4, headsign: 'Cheongnyangni' }],
  steps: [{ mode: 'walk', minutes: 3 }, { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: 6 }] };
const bus = { ...subway, arrival: date + 'T14:46:00+09:00', minutes: 26, walkMinutes: 4,
  rides: [{ vehicle: 'BUS', line: '101', from: 'Seoul Station Transfer Center', to: 'Gwangjang Market', stopCount: 7 }],
  steps: [{ mode: 'walk', minutes: 1 }, { mode: 'ride', rideIndex: 0 }, { mode: 'walk', minutes: 3 }] };
const forecast = ({ at = date + 'T14:00', lon }) => {
  const hour = Number(at.slice(11, 13));
  const chance = lon === '127.00' ? 60 : { 14: 20, 15: 60, 16: 80, 17: 40 }[hour] ?? 10;
  return { status: 'ok', source: 'kma', temperature: 7, condition: chance >= 50 ? 'rain' : 'cloudy', rainChance: chance,
    rainMm: chance >= 50 ? 0.6 : 0, at: at.slice(0, 13) + ':00', checkedAt: new Date(date + 'T14:00:00+09:00').toISOString(),
    hours: hour === 14 ? [15, 16, 17].map(h => ({ at: date + 'T' + h + ':00', temperature: 6, rainChance: [60, 80, 40][h - 15],
      condition: h < 17 ? 'rain' : 'cloudy', rainMm: h < 17 ? 0.6 : 0 })) : [] };
};
const dishes = ['Mung bean pancake', 'Seaweed rice roll', 'Spicy rice cakes', 'Spicy stir-fried pork'];
const menu = { needsRetake: false, items: [['빈대떡', 5000], ['김밥', 4000], ['떡볶이', 4500], ['제육볶음', 9000]].map(([korean, price], i) =>
  ({ original: korean, korean, translated: dishes[i], price, priceBasis: 'unspecified' })) };
const receipt = { status: 'readable', merchant: '광장 빈대떡', total: 18500, date, needsReview: false, adjustments: [],
  items: [{ name: '빈대떡', quantity: 2, unitPrice: 5000, amount: 10000 }, { name: '김밥', quantity: 1, unitPrice: 4000, amount: 4000 },
    { name: '떡볶이', quantity: 1, unitPrice: 4500, amount: 4500 }] };
const docent = { status: 'readable', language: 'en', sourceText: '백자 달항아리. 조선 18세기.', sourceLanguage: 'ko', title: 'Moon jar',
  explanation: 'Potters joined two bowl-shaped halves, so the jar is not perfectly round. The plain white glaze was meant to feel calm.' };

async function phone(browser, o = {}) {
  const { locale = 'en-US', scheme = 'light', seed = { itinerary: day }, gps = true, camera = true, transit = 'ok',
    time = date + 'T14:05:00+09:00', block = false, photos = [] } = o;
  const ctx = await browser.newContext({ locale, timezoneId: 'Asia/Seoul', isMobile: true, hasTouch: true, colorScheme: scheme,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(time));
  await page.addInitScript(({ seed, gps, camera }) => {
    if (!localStorage.getItem('majung.travel.v1')) localStorage.setItem('majung.travel.v1', JSON.stringify({ version: 1, ...seed }));
    navigator.geolocation.getCurrentPosition = (ok, fail) => gps ? ok({ coords: { latitude: 37.55462, longitude: 126.97064, accuracy: 8 }, timestamp: Date.now() }) : fail({ code: 1 });
    navigator.geolocation.watchPosition = () => 1;
    navigator.geolocation.clearWatch = () => {};
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {}, speaking: false, speak() {} } });
    navigator.mediaDevices.getUserMedia = async () => {
      if (!camera) throw new DOMException('Permission denied', 'NotAllowedError');
      const c = document.createElement('canvas'); c.width = 640; c.height = 360;
      const g = c.getContext('2d'); const s = c.captureStream(10); const tr = s.getVideoTracks()[0];
      const draw = () => { if (tr.readyState !== 'live') return; g.fillStyle = '#3a2f33'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#f7eddb';
        g.save(); g.translate(320, 180); g.rotate(-0.1); g.fillRect(-150, -110, 300, 220); g.fillStyle = '#543f33'; g.font = 'bold 30px sans-serif';
        g.fillText('시장 메뉴', -120, -60); g.font = '26px sans-serif'; g.fillText('빈대떡  5,000', -120, -10); g.fillText('김밥  4,000', -120, 30); g.fillText('떡볶이  4,500', -120, 70); g.restore(); setTimeout(draw, 100); };
      draw(); return s;
    };
  }, { seed, gps, camera });
  const queue = [...photos];
  await page.route('**/*', r => {
    const t = new URL(r.request().url());
    if (t.origin !== app.origin) return r.abort();
    if (!t.pathname.startsWith('/api/')) {
      if (t.pathname === '/') return r.fulfill({ path: path.join(root, 'index.html') });
      if (/^\/(scripts|styles|assets|locales)\//.test(t.pathname)) return r.fulfill({ path: path.join(root, decodeURIComponent(t.pathname)) });
      return r.fulfill({ status: 404 });
    }
    if (block) return r.fulfill({ status: 503, json: {} });
    const body = r.request().method() === 'POST' ? r.request().postDataJSON() : Object.fromEntries(t.searchParams);
    if (t.pathname === '/api/status') return r.fulfill({ json: { imageProvider: 'openai', photoAutoAvailable: true } });
    if (t.pathname === '/api/transit') return r.fulfill({ json: transit === 'ok' ? { status: 'ok', routes: [subway, bus] } : { status: transit, routes: [] } });
    if (t.pathname === '/api/weather') return r.fulfill({ json: forecast(body) });
    if (t.pathname === '/api/photo') {
      const kind = queue.shift() || 'menu';
      return r.fulfill({ json: { kind, result: { menu, receipt, docent }[kind] } });
    }
    return r.fulfill({ status: 503, json: {} });
  });
  await page.goto(app.href + (o.query || '') + (o.hash || ''));
  await page.locator(o.waitFor || '.ma-chat-first').first().waitFor();
  await page.waitForTimeout(700);
  return { ctx, page, errors };
}
const act = (page, prefix) => page.locator('[data-action^="' + prefix + '"]:visible');
async function ask(page, words) { await page.locator('#askForm textarea').fill(words); await page.locator('#askForm [type=submit]').tap(); await page.waitForTimeout(900); }
async function shoot(page) {
  await page.locator('.ma-composer [data-action="chat-photo"]').tap();
  const cam = page.locator('dialog.ma-camera[open]');
  await cam.locator('[data-camera="shoot"]:not([disabled])').waitFor();
  await cam.locator('[data-camera="shoot"]').tap();
  await cam.waitFor({ state: 'detached' });
  await page.waitForTimeout(900);
}
async function view(page, sel, block = 'center', pick = 'last') {
  await page.evaluate(([sel, block, pick]) => {
    const all = [...document.querySelectorAll(sel)]; const el = pick === 'first' ? all[0] : all[all.length - 1];
    if (!el) return; el.scrollIntoView({ block, behavior: 'instant' });
    if (block === 'start') { let n = el.parentElement; while (n && n.scrollHeight <= n.clientHeight) n = n.parentElement; (n || document.scrollingElement).scrollBy(0, -96); }
  }, [sel, block, pick]);
  await page.waitForTimeout(350);
}
async function tag(page, scope, re, name) {
  await page.evaluate(([scope, src, name]) => {
    const rx = new RegExp(src);
    const el = [...document.querySelectorAll(scope + ' *')].filter(e => rx.test(e.textContent) && e.childElementCount < 4).pop();
    if (el) el.setAttribute('data-mark', name);
  }, [scope, re.source, name]);
}
const HEAD = [['button.ma-trip-pill', 'A'], ['[data-action="chat-settings"]', 'B']];
const COMPOSER = [['.ma-composer [data-action="chat-photo"], .ma-composer [data-action="chat-photo-quick-order"]', 'C'], ['#askForm textarea', 'D'], ['.ma-voice-control button', 'E']];

const SCREENS = [
  { id: 'SCR-HOME-01', o: { seed: { itinerary: [] } }, marks: [...HEAD, ['.ma-chat-cover h1', 1], ['.ma-chat-weather', 2], ['.ma-chat-hello', 3], ['[data-action="chat-route"]', 4], ['[data-action="chat-weather"]', 5], ['.ma-chat-choices [data-action="chat-photo"]', 6], ...COMPOSER],
    run: async p => { await p.locator('.ma-chat-weather').waitFor(); } },
  { id: 'SCR-HOME-02', marks: [...HEAD, ['section.ma-chat-now', 1], ['.ma-chat-flag', 2], ['section.ma-chat-now [data-action="chat-route"]', 3], ['.ma-chat-today', 4], ['[data-action="go/plan"]', 5]],
    run: async p => { await p.locator('.ma-chat-weather').waitFor(); } },
  { id: 'SCR-HOME-02B', marks: [['.ma-chat-weather', 6], ['.ma-chat-hours', 7], ['[data-action^="chat-ask/swap/"]', 8], ['.ma-chat-asks', 9], ...COMPOSER],
    run: async p => { await p.locator('.ma-chat-weather').waitFor(); await view(p, '.ma-chat-weather', 'start'); } },
  { id: 'SCR-HOME-03', o: { seed: { itinerary: [], trip: { arrival: '2026-11-25', departure: date, hotel: '명동', sampleDates: false }, departTarget: '17:10', travelMinutes: 80, extraMinutes: 20 }, time: date + 'T09:30:00+09:00' },
    marks: [...HEAD, ['.ma-chat-depart h2', 1], ['p.ma-chat-glance', 2], ['.ma-stage-strip', 3], ['a[href^="#planner?scope=trip"]', 4], ['[data-action="go/depart"]', 5]] },
  { id: 'SCR-SHEET-01', marks: [['dialog[data-kind="chat-trip"] [data-action="go/plan"]', 1], ['dialog[data-kind="chat-trip"] [data-action="go/wallet"]', 2], ['dialog[data-kind="chat-trip"] [data-action="go/saved"]', 3], ['dialog[data-kind="chat-trip"] a.planner-entry[href="#planner?scope=today"]', 4], ['dialog[data-kind="chat-trip"] a.planner-entry[href="#planner?scope=trip"]', 5], ['dialog[data-kind="chat-trip"] [data-action="travel-context/open"]', 6], ['dialog[data-kind="chat-trip"] [data-action="all"]', 7]],
    run: async p => { await p.locator('button.ma-trip-pill').tap(); await p.locator('dialog[data-kind="chat-trip"][open]').waitFor(); await p.waitForTimeout(500); } },
  { id: 'SCR-SHEET-02', marks: [['dialog[data-kind="chat-settings"] select#language-choice', 1], ['dialog[data-kind="chat-settings"] fieldset.ma-appearance', 2], ['dialog[data-kind="chat-settings"] [data-action="accessibility"]', 3], ['dialog[data-kind="chat-settings"] [data-action="go/settings"]', 4]],
    run: async p => { await p.locator('[data-action="chat-settings"]').tap(); await p.locator('dialog[data-kind="chat-settings"][open]').waitFor(); await p.waitForTimeout(500); } },
  { id: 'SCR-ROUTE-01', o: { seed: { itinerary: [] } }, marks: [['.ma-user-msg', 1], ['[data-chat-mobility="route"]', 2], ['[data-action^="chat-mobility-destination/"]', 3, 'first'], ['[data-action^="chat-mobility-map/"]', 4]],
    run: async p => { await p.locator('[data-action="chat-route"]').first().tap(); await p.locator('[data-action^="chat-mobility-destination/"]').first().waitFor(); } },
  { id: 'SCR-ROUTE-02', o: { gps: false }, marks: [['[data-chat-mobility="route"]', 1], ['[data-action^="chat-mobility-origin/"]', 2, 'first'], ['[data-action^="chat-mobility-map/"]', 3], ['[data-action^="chat-mobility-retry/"]', 4]],
    run: async p => { await p.locator('section.ma-chat-now [data-action="chat-route"]').tap(); await p.locator('[data-action^="chat-mobility-origin/"]').first().waitFor(); } },
  { id: 'SCR-ROUTE-03', o: { gps: false, transit: 'unconfigured' }, marks: [['[data-chat-mobility="route"]', 1], ['[data-action^="chat-mobility-retry/"]', 2], ['[data-action^="chat-mobility-choose-origin/"]', 3], ['a[data-external="directions"]', 4], ['[data-chat-mobility="route"] a.chip', 5]],
    run: async p => { await p.locator('section.ma-chat-now [data-action="chat-route"]').tap(); await p.locator('[data-action^="chat-mobility-origin/"]').first().tap(); await p.locator('a[data-external="directions"]').last().waitFor(); await view(p, 'a[data-external="directions"]', 'center'); } },
  { id: 'SCR-ROUTE-04', marks: [['.ma-route-from', 1], ['.ma-route-eta', 2], ['ol.ma-route-legs', 3], ['.ma-route-rain', 4], ['[data-action^="chat-mobility-start/"]', 5], ['[data-action^="chat-mobility-option/"]', 6], ['[data-action^="chat-mobility-route-detail/"]', 7]],
    run: async p => { await ask(p, 'How do I get to the market?'); await p.locator('.ma-route-eta').last().waitFor(); await view(p, '.ma-route-from', 'start'); } },
  { id: 'SCR-ROUTE-05', marks: [['.ma-live-bar', 1], ['.ma-route-progress', 2], ['[data-action^="chat-mobility-next/"]', 3], ['[data-action^="chat-mobility-end/"]', 4]],
    run: async p => { await ask(p, 'How do I get to the market?'); await act(p, 'chat-mobility-start/').last().tap(); await p.locator('.ma-live-bar').waitFor(); await p.waitForTimeout(600); } },
  { id: 'SCR-WX-01', marks: [['[data-chat-mobility="weather"]', 1], ['[data-chat-mobility="weather"] h3', 2], ['[data-action^="chat-mobility-weather-detail/"]', 3]],
    run: async p => { await p.locator('[data-action="chat-weather"]').first().tap().catch(async () => { await ask(p, 'Weather near me'); }); await p.locator('[data-chat-mobility="weather"]').last().waitFor(); await p.waitForTimeout(500); } },
  { id: 'SCR-DAY-01', marks: [['.ma-day-card .ma-day-label', 1], ['.ma-day-card h3', 2], ['.ma-day-card .ma-agenda', 3], ['[data-action="chat/rain-plan"]', 4], ['.ma-day-card [data-action="go/mytrip"]', 5]],
    run: async p => { await p.locator('[data-action="chat-ask/today"]').tap(); await p.locator('.ma-day-card').last().waitFor(); await view(p, '.ma-day-card', 'start'); } },
  { id: 'SCR-DAY-02', o: { seed: { itinerary: [{ id: 'forest', place: 'seoulForestWalk', date, time: '16:00', cost: 0 }, { id: 'dinner', name: '성수 저녁 예약', date, time: '18:00', cost: 0, locked: true }] }, time: date + 'T15:40:00+09:00' },
    marks: [['.ma-day-card .ma-day-label', 1], ['.ma-day-diff', 2], ['.ma-day-anchor', 3], ['.ma-day-why', 4], ['[data-action^="chat/save-plan/"]', 5], ['[data-action^="chat/keep-plan/"]', 6]],
    run: async p => { await ask(p, "It's pouring. My walk before dinner is ruined."); await p.locator('.ma-day-diff').last().waitFor(); await view(p, '.ma-day-card', 'start'); } },
  { id: 'SCR-PLAN-01', o: { seed: { itinerary: [] }, time: '2026-11-26T10:00:00+09:00', block: true }, marks: [['#planner-result .planner-range', 1], ['.planner-day', 2, 'first'], ['[data-planner="save"]', 3], ['[data-planner="quick"][data-group="companion"]', 4, 'first'], ['[data-group="pace"]', 5, 'first']],
    run: async p => { await ask(p, 'Seoul trip for three days from the 27th'); await p.locator('#planner-result .planner-range').waitFor({ timeout: 12000 }); await p.waitForTimeout(600); } },
  { id: 'SCR-PHOTO-01', marks: [['[data-camera="close"]', 1], ['dialog.ma-camera h2', 2], ['dialog.ma-camera video', 3], ['[data-camera^="mode/"]', 4, 'first'], ['[data-camera="file"]', 5], ['[data-camera="shoot"]', 6], ['.ma-camera-note', 7]],
    run: async p => { await p.locator('.ma-composer [data-action="chat-photo"]').tap(); await p.locator('dialog.ma-camera[open] [data-camera="shoot"]:not([disabled])').waitFor(); await p.waitForTimeout(600); } },
  { id: 'SCR-PHOTO-02', o: { photos: ['menu'] }, marks: [['.ma-user-msg', 1], ['[data-photo-kind="menu"] .ma-photo-dish', 2, 'first'], ['[data-action^="chat-photo-diet/"]', 3, 'first'], ['[data-action^="chat-photo-allergy"]', 4]],
    run: async p => { await shoot(p); await p.locator('[data-photo-kind="menu"]').waitFor(); await view(p, '.ma-user-msg', 'start'); } },
  { id: 'SCR-PHOTO-03', o: { photos: ['menu'] }, marks: [['[data-photo-kind="menu"] .ma-photo-flag', 1], ['[data-mark="q"]', 2], ['[data-photo-kind="diet"], [data-action^="chat-photo-diet-undo/"]', 3]],
    run: async p => { await shoot(p); await p.locator('[data-photo-kind="menu"]').waitFor(); await act(p, 'chat-photo-diet/').filter({ hasText: 'Halal' }).tap(); await p.locator('[data-photo-kind="diet"]').waitFor(); await tag(p, '[data-photo-kind="menu"]', /돼지고기나 술이/, 'q'); await view(p, '[data-photo-kind="menu"] .ma-photo-flag', 'start'); } },
  { id: 'SCR-PHOTO-04', o: { photos: ['menu'] }, marks: [['[data-photo-kind="order"] [data-action$="/minus"]', 1, 'first'], ['[data-photo-kind="order"] [data-action$="/plus"]', 2, 'first'], ['[data-photo-kind="order"] .ma-photo-total', 3], ['[data-photo-kind="order"] .ma-photo-phrase', 4], ['[data-photo-kind="order"] [data-action^="chat-photo-say/"]', 5], ['[data-photo-kind="order"] [data-action^="chat-photo-staff/"]', 6]],
    run: async p => { await shoot(p); await act(p, 'chat-photo-dish/').nth(0).tap(); await p.locator('[data-photo-kind="order"]').waitFor(); await ask(p, 'Two pancakes and one gimbap, please.'); await view(p, '[data-photo-kind="order"]', 'end'); } },
  { id: 'SCR-PHOTO-05', o: { photos: ['menu', 'receipt'] }, marks: [['[data-photo-kind="receipt"] .ma-photo-badge', 1], ['[data-photo-kind="receipt"] .ma-photo-lines', 2], ['[data-photo-kind="receipt"] .ma-photo-phrase', 3], ['[data-photo-kind="receipt"] [data-action^="chat-photo-staff/"]', 4], ['[data-photo-kind="receipt"] [data-action^="chat-photo-save/"]', 5]],
    run: async p => { await shoot(p); await act(p, 'chat-photo-dish/').nth(0).tap(); await ask(p, 'Two pancakes and one gimbap, please.'); await shoot(p); await p.locator('[data-photo-kind="receipt"]').waitFor(); await view(p, '[data-photo-kind="receipt"]', 'end'); } },
  { id: 'SCR-PHOTO-06', o: { photos: ['menu', 'receipt'] }, marks: [['dialog[data-kind="photo-staff"] .ma-photo-staff-ko', 1], ['dialog[data-kind="photo-staff"] [data-action="chat-photo-staff-play"]', 2], ['dialog[data-kind="photo-staff"] [data-action="close"]', 3]],
    run: async p => { await shoot(p); await act(p, 'chat-photo-dish/').nth(0).tap(); await ask(p, 'Two pancakes and one gimbap, please.'); await shoot(p); await p.locator('[data-photo-kind="receipt"] [data-action^="chat-photo-staff/"]').last().tap(); await p.locator('dialog[data-kind="photo-staff"][open]').waitFor(); await p.waitForTimeout(500); } },
  { id: 'SCR-PHOTO-07', o: { camera: false }, marks: [['[data-photo-problem]', 1], ['[data-action^="chat-photo-file/"]', 2], ['[data-action^="chat-photo-camera/"]', 3]],
    run: async p => { await p.locator('.ma-composer [data-action="chat-photo"]').tap(); await p.locator('[data-photo-problem]').last().waitFor(); await p.waitForTimeout(400); } },
  { id: 'SCR-PHOTO-08', o: { photos: ['docent'] }, marks: [['[data-photo-kind="docent"]', 1], ['[data-photo-kind="docent"] h3', 2], ['[data-action^="chat-photo-listen/"]', 3]],
    run: async p => { await shoot(p); await p.locator('[data-photo-kind="docent"]').waitFor(); await view(p, '[data-photo-kind="docent"]', 'center'); } },
  { id: 'SCR-JUDGE-01', o: { query: '?judge=market', hash: '#home', waitFor: '.ma-judge-card' }, marks: [['.ma-judge-toolbar [data-action="judge-restart"]', 1], ['.ma-judge-toolbar a', 2], ['.ma-judge-meta', 3], ['#judge-step-title', 4], ['img.ma-judge-place', 5], ['[data-action="judge-directions"]', 6], ['.ma-judge-source', 7]] },
  { id: 'SCR-JUDGE-02', o: { query: '?judge=market', hash: '#home', waitFor: '.ma-judge-card' }, marks: [['#judge-step-title', 1], ['[data-action="judge-route/dry"]', 2], ['[data-action="judge-route/fast"]', 3]],
    run: async p => { await p.locator('[data-action="judge-directions"]').tap(); await p.locator('[data-action="judge-route/dry"]').waitFor(); } },
  { id: 'SCR-JUDGE-03', o: { query: '?judge=market', hash: '#home', waitFor: '.ma-judge-card' }, marks: [['#judge-step-title', 1], ['dl.ma-judge-stops', 2], ['[data-action="judge-arrive"]', 3], ['[data-action="judge-directions"]', 4]],
    run: async p => { await p.locator('[data-action="judge-directions"]').tap(); await p.locator('[data-action="judge-route/dry"]').tap(); await p.locator('[data-action="judge-arrive"]').waitFor(); } },
  { id: 'SCR-JUDGE-04', o: { query: '?judge=market', hash: '#home', waitFor: '.ma-judge-card' }, marks: [['#judge-step-title', 1], ['[data-action="chat-photo-menu"], [data-action="chat-photo-quick-order"], [data-action="chat-photo"]', 2], ['[data-action="judge-sample"]', 3]],
    run: async p => { await p.locator('[data-action="judge-directions"]').tap(); await p.locator('[data-action="judge-route/dry"]').tap(); await p.locator('[data-action="judge-arrive"]').tap(); await p.locator('[data-action="judge-sample"]').waitFor(); await p.waitForTimeout(400); } },
  { id: 'SCR-JUDGE-05', o: { query: '?judge=market', hash: '#home', waitFor: '.ma-judge-card' }, marks: [['[data-photo-kind="order"]', 1], ['[data-photo-kind="order"] [data-action^="chat-photo-say/"]', 2], ['[data-action="judge-finish"]', 3]],
    run: async p => { await p.locator('[data-action="judge-directions"]').tap(); await p.locator('[data-action="judge-route/dry"]').tap(); await p.locator('[data-action="judge-arrive"]').tap(); await p.locator('[data-action="judge-sample"]').tap(); await p.locator('[data-photo-kind="menu"]').waitFor(); await act(p, 'chat-photo-dish/').nth(0).tap(); await p.locator('[data-action="judge-finish"]').waitFor(); await view(p, '[data-action="judge-finish"]', 'end'); } },
  { id: 'SCR-I18N-01', o: { locale: 'ja-JP' }, marks: [['section.ma-chat-now', 1], ['.ma-chat-today', 2], ['#askForm textarea', 3]], run: async p => { await p.locator('.ma-chat-weather').waitFor().catch(() => {}); } },
  { id: 'SCR-THEME-01', o: { scheme: 'dark' }, marks: [['section.ma-chat-now', 1], ['[data-action="chat-settings"]', 2]], run: async p => { await p.locator('.ma-chat-weather').waitFor().catch(() => {}); } },
];

(async () => {
  const [outDir, ...only] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome' });
  const lines = [];
  for (const s of SCREENS.filter(x => !only.length || only.includes(x.id))) {
    let h;
    try {
      h = await phone(browser, s.o || {});
      if (s.run) await s.run(h.page);
      const missing = await h.page.evaluate(marks => {
        const miss = [];
        for (const [sel, n, pick] of marks) {
          const list = [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight - 30; });
          const el = pick === 'first' ? list[0] : list[list.length - 1];
          if (!el) { miss.push(n + ':' + sel); continue; }
          const r = el.getBoundingClientRect();
          const host = el.closest('dialog[open]') || document.body;
          const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
          const ox = host === document.body ? 0 : host.clientLeft - host.scrollLeft, oy = host === document.body ? 0 : host.clientTop - host.scrollTop;
          const pos = host === document.body ? 'fixed' : 'absolute';
          const L = r.left - hr.left - ox, T = r.top - hr.top - oy;
          const box = document.createElement('div');
          box.style.cssText = `position:${pos};left:${L - 2}px;top:${T - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border:2px solid #e5484d;border-radius:7px;z-index:2147483646;pointer-events:none;`;
          const b = document.createElement('div');
          b.textContent = n;
          const x = Math.max(2, Math.min(innerWidth - 26, r.left - 10)) - hr.left - ox, y = Math.max(2, Math.min(innerHeight - 22, r.top - 10)) - hr.top - oy;
          b.style.cssText = `position:${pos};left:${x}px;top:${y}px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#e5484d;color:#fff;font:800 12px/20px -apple-system,sans-serif;text-align:center;z-index:2147483647;box-shadow:0 0 0 2px #fff;pointer-events:none;`;
          if (host !== document.body && getComputedStyle(host).position === 'static') host.style.position = 'relative';
          host.append(box, b);
        }
        return miss;
      }, process.env.NOMARK ? [] : (s.marks || []));
      await h.page.screenshot({ path: path.join(outDir, s.id + '.png') });
      lines.push((missing.length || h.errors.length ? 'WARN ' : 'OK   ') + s.id + (missing.length ? ' missing=' + missing.join(' | ') : '') + (h.errors.length ? ' errors=' + h.errors.slice(0, 2).join(' | ') : ''));
    } catch (e) {
      lines.push('FAIL ' + s.id + ' ' + String(e.message).split('\n')[0]);
      if (h) await h.page.screenshot({ path: path.join(outDir, s.id + '-fail.png') }).catch(() => {});
    }
    if (h) await h.ctx.close();
  }
  console.log(lines.join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
