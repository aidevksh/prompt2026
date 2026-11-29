// Annotated screenshots of the admin design mockup (track1/docs/si/mock/admin-mock.html) for the screen design spec.
// The mockup is static design (no app code). Elements with data-m="n" get the red number n.
// Usage: PW_DIR=<playwright dir> node shot-admin.cjs <outDir> [SCR-ADM-01 ...]   (NOMARK=1 skips the markers)
const path = require('path');
const { chromium } = require(process.env.PW_DIR + '/node_modules/playwright');
const MOCK = path.resolve(__dirname, '../docs/si/mock/admin-mock.html');
const SCREENS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => {
  const nn = String(n).padStart(2, '0');
  return { id: 'SCR-ADM-' + nn, hash: '#adm-' + nn, phone: n === 10 };
});

(async () => {
  const [outDir, ...only] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome' });
  const lines = [];
  for (const s of SCREENS.filter(x => !only.length || only.includes(x.id))) {
    const ctx = await browser.newContext({ locale: 'ko-KR', colorScheme: 'light', deviceScaleFactor: 2,
      viewport: s.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + MOCK + s.hash, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const report = await page.evaluate(([hash, noMark]) => {
      const root = document.querySelector(hash);
      const marks = noMark ? [] : [...root.querySelectorAll('[data-m]')];
      const seen = new Set(), dupes = [];
      for (const el of marks) {
        const n = el.dataset.m;
        if (seen.has(n)) dupes.push(n); seen.add(n);
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const box = document.createElement('div');
        box.style.cssText = `position:fixed;left:${r.left - 2}px;top:${r.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border:2px solid #e5484d;border-radius:7px;z-index:2147483646;pointer-events:none;`;
        const b = document.createElement('div');
        b.textContent = n;
        const x = Math.max(2, Math.min(innerWidth - 26, r.left - 10)), y = Math.max(2, Math.min(innerHeight - 22, r.top - 10));
        b.style.cssText = `position:fixed;left:${x}px;top:${y}px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#e5484d;color:#fff;font:800 12px/20px -apple-system,sans-serif;text-align:center;z-index:2147483647;box-shadow:0 0 0 2px #fff;pointer-events:none;`;
        document.body.append(box, b);
      }
      const nums = [...seen].map(Number).sort((a, b) => a - b);
      const gaps = nums.length ? nums.filter((v, i) => v !== i + 1) : [];
      // Overflow check: content that spills past the screen edge.
      const over = [...root.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1); }).length;
      return { count: nums.length, dupes, gaps, over };
    }, [s.hash, !!process.env.NOMARK]);
    await page.screenshot({ path: path.join(outDir, s.id + '.png') });
    const bad = report.dupes.length || report.gaps.length || errors.length;
    lines.push((bad ? 'WARN ' : 'OK   ') + s.id + ` marks=${report.count}` + (report.over ? ` overflow=${report.over}` : '')
      + (report.dupes.length ? ' dupes=' + report.dupes.join(',') : '') + (report.gaps.length ? ' numbering-gap' : '') + (errors.length ? ' errors=' + errors.join(' | ') : ''));
    await ctx.close();
  }
  console.log(lines.join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
