import { expect, test } from '@playwright/test';

// This article contains a short Python example followed by two long C++ blocks.
test.beforeEach(async ({ page }) => {
  await page.goto('/posts/ccpc-2026-fujian-g/');
});

test('短代码不折叠，长代码独立展开和收起', async ({ page }) => {
  const blocks = page.locator('.code-block');
  await expect(blocks.first().getByRole('button', { name: '复制' })).toBeAttached();
  await expect(blocks.first().locator('.code-toggle')).toHaveCount(0);
  const block = blocks.nth(1);
  const pre = block.locator('pre');
  const toggle = block.locator('.code-toggle');
  const clipped = () => pre.evaluate(el => el.scrollHeight > el.clientHeight);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveText(/展开全部 \d+ 行/);
  await expect.poll(clipped).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toContainText('收起代码');
  await expect.poll(clipped).toBe(false);
  await expect(blocks.nth(2).locator('.code-toggle')).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(clipped).toBe(true);
});

test('折叠时复制完整源码，剪贴板拒绝写入时提示手动复制', async ({ page }) => {
  // Keep the user's clipboard untouched while checking the exact text sent to it.
  await page.evaluate(() => {
    let copied = '';
    navigator.clipboard.writeText = async text => { copied = text; };
    navigator.clipboard.readText = async () => copied;
  });
  const block = page.locator('.code-block').nth(1);
  await expect(block.locator('.code-toggle')).toHaveAttribute('aria-expanded', 'false');
  const code = await block.locator('code').textContent() ?? '';
  expect(code.split('\n').length).toBeGreaterThan(30);
  const copy = block.locator('.code-copy');
  await copy.click();
  await expect(copy).toHaveText('已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await copy.click();
  await expect(copy).toHaveText('复制失败，请手动复制');
});
