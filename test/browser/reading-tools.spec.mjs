import { test, expect } from '@playwright/test';
import { openHeaderSearch } from './header-helpers.mjs';

test('a wide fallback font leaves the phone menu on screen after search and resize', async ({ page }, info) => {
  test.skip(!info.project.use.isMobile, 'Touch header only');
  await page.route(/\.(woff2?|ttf)(?:\?.*)?$/, route => route.abort());
  await page.goto('/2030/liepa/');
  await page.addStyleTag({ content: '.site-header .brand-wordmark { font-family: Verdana, Monaco, monospace !important; }' });
  const input = await openHeaderSearch(page);
  await input.fill('2029 gegužė');
  await expect(page.locator('#site-search-results [role=option]').first()).toBeVisible();
  await input.press('Escape');
  for (const width of [320, 359, 360, 361, 390, 421]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => {
      const toggle = document.querySelector('#nav-toggle').getBoundingClientRect();
      const name = document.querySelector('.brand-wordmark').getBoundingClientRect();
      const personal = document.querySelector('.masthead-personal').getBoundingClientRect();
      return toggle.right <= innerWidth && name.right <= personal.left + 1 && name.height < 30 &&
        document.documentElement.scrollWidth <= innerWidth + 1;
    })).toBe(true);
  }
  await page.locator('#nav-toggle').click();
  await expect(page.locator('#primary-nav')).toBeVisible();
});

test('the month example opens its exact layout and date rather than a generic template', async ({ page }) => {
  await page.goto('/2029/gruodis/');
  const example = page.locator('[data-print-guide="2029-12-31"]');
  await expect(example).toContainText('pirmoji 2030 m. ISO savaitė');
  const recommendation = example.locator('[data-stem]');
  const stem = await recommendation.getAttribute('data-stem');
  const card = page.locator('[data-design="08"]');
  await expect(card).toHaveAttribute('id', 'dizainas-' + stem);
  await recommendation.click();
  await expect(page.locator('#design-picker')).toHaveValue(stem);
  await expect(page.locator('#selected-pdf')).toHaveJSProperty('href', await card.locator('a[download$=".pdf"]').evaluate(link => link.href));
  await example.locator('a[href*="/mano-diena/"]').click();
  await expect(page.locator('#personal-date')).toHaveValue('2029-12-31');
});

test('noon comparison follows the selected discs, including equal rounded illumination and reset', async ({ page }) => {
  await page.goto('/menulio-kalendorius/2027/geguze/');
  const panel = page.locator('.lunar-pair-tool');
  const select = panel.locator('select');
  const output = panel.locator('output');
  await expect(select.first()).toHaveValue('2027-05-13');
  await expect(select.last()).toHaveValue('2027-05-28');
  await expect(output).toContainText('sutampa');
  await select.first().selectOption('2027-05-20');
  await expect(panel.locator('img').first()).toHaveAttribute('src', /2027-05-20\.webp/);
  await expect(output).toContainText('47,7');
  await select.last().selectOption('2027-05-20');
  await expect(output).toContainText('tą pačią datą');
  await panel.locator('[data-pair-reset]').click();
  await expect(select.first()).toHaveValue('2027-05-13');
  await expect(select.last()).toHaveValue('2027-05-28');
  await expect(output).toContainText('sutampa');
  await expect(panel.locator('[data-pair-reset]')).toBeDisabled();
});
