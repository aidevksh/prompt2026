const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const app = process.env.MAJUNG_URL || pathToFileURL(path.resolve(__dirname, '../docs/majung/index.html')).href;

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
