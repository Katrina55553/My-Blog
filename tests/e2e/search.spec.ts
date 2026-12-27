import { expect, test } from '@playwright/test';
import { POSTS_PER_PAGE } from '../../src/lib/pagination';

test('正文按需加载并高亮命中，清空关键词时保留标签', async ({ page }) => {
  let bodyRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/search-body.json') bodyRequests++;
  });
  await page.goto('/search/');
  const input = page.getByRole('textbox', { name: '搜索文章' });
  const tag = page.getByRole('combobox', { name: '按标签筛选' });
  await expect(input).toBeEnabled();
  expect(bodyRequests).toBe(0);

  await input.fill('REPLCONF');
  const hit = page.locator('article[data-slug="redis-cluster-baguwen"]');
  await expect(hit.locator('[data-excerpt] mark').first()).toHaveText('REPLCONF');
  await expect(hit.getByRole('link', { name: /Redis 八股文/ })).toHaveAttribute('href', '/posts/redis-cluster-baguwen/');
  await tag.selectOption('ACM');
  await expect(page.locator('#search-empty')).toBeVisible();
  await expect(hit).toHaveCount(0);

  await input.press('Escape');
  await expect(input).toHaveValue('');
  await expect(tag).toHaveValue('ACM');
  await expect(page).toHaveURL('/search/?tag=ACM');
  await expect(page.locator('#archive-list article').first()).toContainText('ACM');
  expect(bodyRequests).toBe(1);
});

test('排序和分页可以通过链接恢复，后退返回上一页', async ({ page }) => {
  await page.goto('/search/?q=Redis');
  const sort = page.getByRole('combobox', { name: '搜索结果排序' });
  await sort.selectOption('date');
  const next = page.getByRole('link', { name: '下一页' });
  await expect(next).toBeVisible();
  const dates = await page.locator('#archive-list time').allTextContents();
  expect(dates).toEqual([...dates].sort().reverse());
  const first = page.locator('#archive-list [data-post-title]').first();
  const firstPageTitle = await first.innerText();
  await next.click();
  await expect(page).toHaveURL('/search/?q=Redis&sort=date&page=2');
  await expect(first).not.toHaveText(firstPageTitle);
  const secondPageTitle = await first.innerText();
  await page.reload();
  await expect(page.getByRole('link', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page');
  await expect(first).toHaveText(secondPageTitle);
  await expect(sort).toHaveValue('date');
  await page.goBack();
  await expect(page).toHaveURL('/search/?q=Redis&sort=date');
  await expect(first).toHaveText(firstPageTitle);
});

test('正文请求失败时仍可搜标题，重试后恢复正文结果', async ({ page }) => {
  await page.route('**/search-body.json', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/search/?q=Redis');
  const retry = page.getByRole('button', { name: '重试' });
  await expect(retry).toBeVisible();
  await expect(page.locator('#archive-list [data-post-title]').first()).toContainText('Redis');
  await page.getByRole('textbox', { name: '搜索文章' }).fill('REPLCONF');
  await expect(page.locator('#search-empty')).toBeVisible();
  await retry.click();
  await expect(page.locator('[data-excerpt] mark').first()).toHaveText('REPLCONF');
  await expect(retry).toBeHidden();
});

test('正文加载失败时保留分享链接页码，重试成功后恢复该页', async ({ page }) => {
  const posts = Array.from({ length: POSTS_PER_PAGE + 1 }, (_, i) => ({
    slug: `post-${i}`, title: i === 0 ? 'Redis' : `笔记 ${i}`,
    date: '2026-01-01', description: '', tags: [],
  }));
  const bodies = Object.fromEntries(posts.map(post => [post.slug, 'Redis']));
  await page.route('**/search.json', route => route.fulfill({ json: posts }));
  await page.route('**/search-body.json', route => route.fulfill({ json: bodies }));
  await page.route('**/search-body.json', route => route.fulfill({ status: 503 }), { times: 1 });

  const url = '/search/?q=Redis&page=2';
  await page.goto(url);
  const retry = page.getByRole('button', { name: '重试' });
  const titles = page.locator('#archive-list [data-post-title]');
  await expect(retry).toBeVisible();
  await expect(titles).toHaveText(['Redis']);
  await expect(page).toHaveURL(url);

  await retry.click();
  await expect(page.getByRole('link', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page');
  await expect(titles).toHaveText([`笔记 ${POSTS_PER_PAGE}`]);
  await expect(page).toHaveURL(url);
});
