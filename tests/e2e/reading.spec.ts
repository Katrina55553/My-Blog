import { expect, test } from '@playwright/test';

const article = '/posts/service-rate-limiting-details/';
const section = /滑动窗口计数器算法/;

test('默认深色，切换主题后跨标签页同步并在刷新后保留', async ({ page, context }) => {
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/tags/');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await page.getByRole('button', { name: '切换到浅色模式' }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(other.locator('html')).toHaveCSS('color-scheme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await other.getByRole('button', { name: '切换到深色模式' }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
});

test('桌面目录跳转并跟随滚动高亮，刷新后保留收起状态', async ({ page }) => {
  await page.goto(article);
  const nav = page.getByRole('navigation', { name: '文章目录', exact: true });
  const link = nav.getByRole('link', { name: section });
  const heading = page.getByRole('heading', { name: section });
  // Exercise the cached positions after the article has finished moving.
  await expect(page.getByRole('article')).toHaveCSS('transform', 'none');
  const id = await heading.getAttribute('id');
  await link.click();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page).toHaveURL(url => decodeURIComponent(url.hash) === '#' + id);
  await expect(link).toHaveAttribute('aria-current', 'location');
  await page.keyboard.press('Home');
  await expect(nav.getByRole('link').first()).toHaveAttribute('aria-current', 'location');

  await page.getByRole('button', { name: '收起目录' }).click();
  await expect(nav).toBeHidden();
  await page.reload();
  const expand = page.getByRole('button', { name: '展开目录' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(nav).toBeHidden();
  await expand.click();
  await expect(nav).toBeVisible();
});

test.describe('移动端', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('浮动目录支持 Esc 关闭，点击条目后收起并聚焦正文', async ({ page }) => {
    await page.goto(article);
    const summary = page.locator('#toc-mobile summary');
    const nav = page.getByRole('navigation', { name: '移动端文章目录' });
    await summary.tap();
    await expect(nav).toBeVisible();
    await summary.press('Escape');
    await expect(nav).toBeHidden();
    await expect(summary).toBeFocused();
    await summary.tap();
    await nav.getByRole('link', { name: section }).tap();
    await expect(summary).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).toBeHidden();
    const heading = page.getByRole('heading', { name: section });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
  });
});
