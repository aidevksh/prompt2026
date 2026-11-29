// Render deliverable HTML files to A4 PDFs with Chrome. Mermaid is served from a local copy.
// Usage: node render-pdf.cjs <file.html> [more.html ...]
const path = require('path');
const { chromium } = require(process.env.PW_DIR + '/node_modules/playwright');
const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.min.js';
const MERMAID_LOCAL = process.env.MM_DIR + '/node_modules/mermaid/dist/mermaid.min.js';

(async () => {
  const files = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ locale: 'ko-KR', colorScheme: 'light' });
  await ctx.route(MERMAID_URL, r => r.fulfill({ path: MERMAID_LOCAL, contentType: 'application/javascript' }));
  for (const file of files) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('file://' + path.resolve(file), { waitUntil: 'load' });
    const hasMermaid = await page.$('pre.mermaid');
    if (hasMermaid) {
      await page.waitForSelector('html[data-mermaid="done"]', { timeout: 60000 });
      const bad = await page.$$eval('pre.mermaid', els => els.filter(e => !e.querySelector('svg') || /Syntax error/i.test(e.textContent)).length);
      if (bad) errors.push(bad + ' mermaid block(s) failed to render');
    }
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(300);
    const title = (await page.title()).replace(/[<>&]/g, '');
    const track = (await page.evaluate(() => document.querySelector('meta[name="doc-track"]')?.content || 'Track 1')).replace(/[<>&]/g, '');
    const brand = (await page.evaluate(() => document.querySelector('meta[name="doc-brand"]')?.content || '')).replace(/[<>&]/g, '') || (track === 'Track 2' ? '서울관광 리빙 위키' : '마중 Majung');
    const out = file.replace(/\.html$/, '.pdf');
    const style = 'font-family:Apple SD Gothic Neo,Malgun Gothic,sans-serif;font-size:7.5px;color:#5a536a;width:100%;padding:0 12mm;display:flex;justify-content:space-between;';
    await page.pdf({
      path: out, format: 'A4', printBackground: true,
      margin: { top: '15mm', bottom: '14mm', left: '12mm', right: '12mm' },
      displayHeaderFooter: true,
      headerTemplate: `<div style="${style}"><span>${brand}</span><span>${title}</span></div>`,
      footerTemplate: `<div style="${style}"><span>2026 서울관광 프롬프톤 · ${track}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
    console.log((errors.length ? 'WARN ' : 'OK   ') + out + (errors.length ? '  ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
