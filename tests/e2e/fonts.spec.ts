import { expect, test } from '@playwright/test';

// 鱻 is available in Fontsource's numbered slices but not its simplified Chinese subset.
const rare = '鱻';

test('搜索只为子集外的输入加载一次常规字重回退', async ({ page }) => {
  const stylesheets: string[] = [];
  page.on('request', request => {
    if (request.resourceType() === 'stylesheet') stylesheets.push(new URL(request.url()).pathname);
  });
  await page.goto('/search/');
  const input = page.getByRole('textbox', { name: '搜索文章' });
  await input.fill('Redis 集群');
  await expect(page.locator('#result-count')).toContainText('找到 ');
  const fallbackUrls = await page.locator('template[data-cjk-weight]').evaluateAll(templates =>
    templates.map(el => (el as HTMLTemplateElement).content.querySelector('link')!.getAttribute('href')));
  const requests = () => stylesheets.filter(url => fallbackUrls.includes(url));
  expect(fallbackUrls).toHaveLength(2);
  expect(requests()).toHaveLength(0);
  await expect(input).toHaveCSS('font-family', /Microsoft YaHei.*Noto Serif SC Site.*Noto Serif SC/);

  const regular = page.locator('head > link[data-cjk-fallback="400"]');
  await input.fill(rare);
  await expect.poll(() => regular.evaluate(link => !!(link as HTMLLinkElement).sheet)).toBe(true);
  await input.fill(rare + '𠮷');
  await expect(input).toHaveValue(rare + '𠮷');
  await expect(page.locator('head > link[data-cjk-fallback]')).toHaveCount(1);
  expect(requests()).toEqual([await regular.getAttribute('href')]);
  // Request the web font explicitly so this also tests the slice on machines with a CJK font.
  const loaded = await page.evaluate(async char =>
    (await document.fonts.load('400 18px "Noto Serif SC"', char)).length, rare);
  expect(loaded).toBeGreaterThan(0);
});

test('分享链接中的搜索结果标题可独立加载 600 字重', async ({ page }) => {
  await page.route('**/search.json', async route => {
    const response = await route.fetch();
    const posts = await response.json();
    posts[0].title = 'FontProbe ' + rare;
    await route.fulfill({ response, json: posts });
  });
  await page.goto('/search/?q=FontProbe');
  await expect(page.locator('#archive-list [data-post-title]').first()).toHaveText('FontProbe ' + rare);
  const bold = page.locator('head > link[data-cjk-fallback="600"]');
  await expect.poll(() => bold.evaluate(link => !!(link as HTMLLinkElement).sheet)).toBe(true);
  await expect(page.locator('head > link[data-cjk-fallback="400"]')).toHaveCount(0);
  const loaded = await page.evaluate(async char =>
    (await document.fonts.load('600 18px "Noto Serif SC"', char)).length, rare);
  expect(loaded).toBeGreaterThan(0);
});
