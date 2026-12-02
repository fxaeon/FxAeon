import { expect, test, type Page } from '@playwright/test';
import { metric, openHarness } from '../harness/action-review-measurement-support';

const triggerLabel = 'Bridge 2,500.00 fxUSD to Base';

async function setTrigger(page: Page, blocker?: string) {
  await page.evaluate(({ triggerLabel, blocker }) => {
    const harness = (globalThis as typeof globalThis & {
      __actionReviewHarness: { triggerLabel?: string; blocker?: string; rerender: () => void };
    }).__actionReviewHarness;
    harness.triggerLabel = triggerLabel;
    harness.blocker = blocker;
    harness.rerender();
  }, { triggerLabel, blocker });
}

test('an amount-led trigger announces review and requires confirmation before opening the wallet', async ({ page }) => {
  await openHarness(page);
  await setTrigger(page);
  await page.getByRole('button', { name: 'Start on Base', exact: true }).click();
  const trigger = page.getByRole('button', { name: triggerLabel, exact: true });
  await expect(trigger).toHaveAccessibleDescription('Opens transaction review.');
  await trigger.click();
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true });
  await expect(confirm).toBeEnabled();
  expect(await metric(page, 'runner')).toBe(0);
  expect(await metric(page, 'send')).toBe(0);

  await confirm.click();
  await expect.poll(() => metric(page, 'send')).toBe(1);
});

test('an amount-led trigger defers to blockers, missing plans and wallet connection', async ({ page }) => {
  await openHarness(page);
  await setTrigger(page, 'Enter a valid amount');
  const trigger = page.locator('[data-review-trigger]');
  await expect(trigger).toHaveAccessibleName('Enter a valid amount');
  await expect(trigger).toBeDisabled();

  await page.getByRole('button', { name: 'Remove planner', exact: true }).click();
  await setTrigger(page);
  await expect(trigger).toHaveAccessibleName('Review position');
  await expect(trigger).toBeDisabled();

  await page.getByRole('button', { name: 'Restore planner', exact: true }).click();
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  const connect = page.getByRole('button', { name: 'Connect wallet', exact: true });
  await expect(connect).toBeEnabled();
  await expect(page.getByRole('button', { name: triggerLabel, exact: true })).toHaveCount(0);
  await connect.click();
  const connectedTrigger = page.getByRole('button', { name: triggerLabel, exact: true });
  await expect(connectedTrigger).toBeEnabled();
  expect(await metric(page, 'send')).toBe(0);
  await connectedTrigger.click();
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeEnabled();
  expect(await metric(page, 'send')).toBe(0);
});
