import { test, expect, type Page } from '@playwright/test';

const laptop = '/deals/11111111-1111-1111-1111-111111111111';

async function usePersona(page: Page, name: RegExp) {
  await page.goto('/auth');
  await page.getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name: 'Escrow Dashboard' })).toBeVisible();
}

test('seller tracking reaches the buyer and receipt opens both claim windows', async ({ page }) => {
  await page.goto(laptop);
  await expect(page).toHaveURL(/\/auth$/);
  await usePersona(page, /Seller Maria/);
  await page.goto('/staff');
  await expect(page).toHaveURL(/\/$/);
  await page.goto(laptop);
  await expect(page.getByText('Awaiting receipt')).toHaveCount(2);
  await page.getByRole('button', { name: 'Record shipment' }).click();
  await page.getByLabel('Carrier / Courier').fill('Demo Courier');
  await page.getByLabel('Tracking / Waybill Number').fill('DEMO-31901');
  await page.getByRole('button', { name: 'Submit Delivery Proof' }).click();
  await expect(page.getByText('Demo Courier / DEMO-31901')).toBeVisible();
  await expect(page.getByText('Awaiting receipt')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Confirm Receipt', exact: true })).toHaveCount(0);

  await usePersona(page, /Buyer Alex/);
  await page.goto(laptop);
  await expect(page.getByText('Demo Courier / DEMO-31901')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record shipment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve Seller Payout' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm Receipt', exact: true }).click();
  await expect(page.getByText('24-hour unboxing', { exact: true })).toBeVisible();
  await expect(page.getByText('7-day hardware warranty', { exact: true })).toBeVisible();
  await expect(page.locator('time[datetime]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Approve Seller Payout' }).click();
  await expect(page.getByRole('dialog').getByText('₱180,250.00')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('₱175,000.00')).toHaveCount(2);
  await page.getByRole('button', { name: 'Approve payout', exact: true }).click();
  await page.getByRole('button', { name: 'Report unboxing issue' }).click();
  await page.getByLabel('Describe the problem').fill('There is a crack in the shipped laptop lid.');
  await page.getByRole('button', { name: 'Submit claim' }).click();
  await expect(page.getByText('Claim submitted', { exact: true }).first()).toBeVisible();

  await usePersona(page, /Staff Escrow Specialist/);
  await page.goto('/staff');
  await page.getByRole('button', { name: /Payouts Due/ }).click();
  await expect(page.getByText('Inspection claim open')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Process Payout' })).toHaveCount(0);
  await page.getByRole('button', { name: /Inspection Claims/ }).click();
  await page.getByRole('button', { name: 'Record resolution' }).click();
  await page.getByLabel('Resolution', { exact: true }).fill('Buyer and seller agreed on a replacement lid.');
  await page.getByRole('button', { name: 'Save resolution' }).click();
  await page.getByRole('button', { name: /Payouts Due/ }).click();
  await page.getByRole('button', { name: 'Process Payout' }).click();
  await page.getByRole('button', { name: 'Reveal', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Payout Disbursed' }).click();
  await expect(page.getByText('Payout Disbursed', { exact: true })).toBeVisible();

  await usePersona(page, /Buyer Alex/);
  await page.goto(laptop);
  await page.getByRole('button', { name: 'Report hardware fault' }).click();
  await page.getByLabel('Relevant diagnostic').selectOption('battery_report');
  await page.getByLabel('Describe the problem').fill('The Windows Battery Report shows a failing battery.');
  await page.getByRole('button', { name: 'Submit claim' }).click();
  await expect(page.getByText('Claim submitted', { exact: true }).first()).toBeVisible();
});

test('the quote and payment instructions use the same fee on a new deal', async ({ page }) => {
  await usePersona(page, /Buyer Alex/);
  await expect(page.getByRole('link', { name: 'Staff Console' })).toHaveCount(0);
  await page.goto('/deals/new');
  await page.getByLabel('Item or Service Title').fill('Browser demo laptop');
  await page.getByLabel('Counterparty Email').fill('seller@safeswap.dev');
  await page.getByLabel('Agreed Price').fill('50000');
  await page.getByLabel('Terms of Acceptance').fill('Verify the serial number and battery health.');
  await expect(page.getByText('₱51,500.00')).toBeVisible();
  await page.getByRole('button', { name: 'Create Escrow Deal' }).click();
  await page.getByRole('button', { name: 'Deposit Escrow Funds' }).click();
  await expect(page.getByText('₱51,500.00', { exact: true }).first()).toBeVisible();
});
