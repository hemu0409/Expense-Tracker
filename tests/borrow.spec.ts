import { test, expect, type Page } from '@playwright/test';

/* Borrow and lend, as a person would use it. The rule under test: borrowing never changes
   Safe to spend or net worth; paying back the borrowed amount does not lower Safe to spend;
   only interest does. Lending lowers what you can spend but not what you are worth. */

const errors: string[] = [];
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;
const ist = (plusDays = 0) => {
  const d = new Date(Date.now() + plusDays * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
};
const rupees = (s: string) => { const n = Number(s.replace(/[^\d]/g, '')); return /[−-]/.test(s) ? -n : n; };

async function start(page: Page) {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|firebase|googleapis|Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Look around with sample data' }).click();
  await expect(page.getByText('Safe to spend today').first()).toBeVisible();
}

async function go(page: Page, label: 'Today' | 'Borrow' | 'Accounts' | 'Bills' | 'Advisor') {
  if (label === 'Borrow' && isPhone(page)) {
    await go(page, 'Today');
    await page.getByRole('button', { name: /^Borrow/ }).first().click();
  } else await page.locator('nav').getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(450);
}

/** "Free until payday" from the How sheet on Today: Safe to spend before it is split into days. */
async function free(page: Page) {
  await go(page, 'Today');
  await page.getByRole('button', { name: 'How?' }).click();
  const sheet = page.getByRole('dialog');
  const v = rupees(await sheet.getByText('Free until payday').locator('xpath=following-sibling::span').innerText());
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  return v;
}

async function netWorth(page: Page) {
  await go(page, 'Accounts');
  const el = page.getByText(/^Net worth/).first();
  let last = '', now = await el.innerText();
  for (let i = 0; i < 20 && now !== last; i++) { await page.waitForTimeout(250); last = now; now = await el.innerText(); }
  return rupees(now);
}

async function addBorrow(page: Page, o: { dir?: 'borrowed' | 'lent'; who: string; amount: string; due?: string; emi?: { amount: string; count: string; first: string }; app?: boolean }) {
  await go(page, 'Borrow');
  await page.getByRole('button', { name: o.dir === 'lent' ? 'I lent' : 'I borrowed', exact: true }).click();
  const sheet = page.getByRole('dialog');
  if (o.app) { await sheet.getByRole('tab', { name: 'App or lender' }).click(); await sheet.getByRole('button', { name: o.who, exact: true }).click(); }
  else await sheet.getByLabel(o.dir === 'lent' ? 'Lent to' : 'Borrowed from').fill(o.who);
  await sheet.getByLabel('Amount', { exact: true }).fill(o.amount);
  if (o.emi) {
    await sheet.getByRole('tab', { name: 'EMIs' }).click();
    await sheet.getByLabel('EMI amount').fill(o.emi.amount);
    await sheet.getByLabel('Number of EMIs').fill(o.emi.count);
    await sheet.getByLabel('First EMI date').fill(o.emi.first);
  } else if (o.due) await sheet.getByLabel('Due date').fill(o.due);
  await sheet.getByRole('button', { name: o.dir === 'lent' ? 'Save lending' : 'Save borrowing' }).click();
  await expect(sheet).toBeHidden();
}

test('Borrow opens on both layouts without errors or sideways scroll', async ({ page }) => {
  await start(page);
  await go(page, 'Borrow');
  await expect(page.getByRole('heading', { name: 'Borrow', exact: true })).toBeVisible();
  // Sample data: Slice EMI loan and Rahul (borrowed), Priya (lent).
  await expect(page.getByRole('button', { name: /^Slice,/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Rahul,/ })).toBeVisible();
  await page.getByRole('tab', { name: /Owed to me/ }).click();
  await expect(page.getByRole('button', { name: /^Priya,/ })).toBeVisible();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: /^Priya,/ }).click();
  await expect(page.getByRole('dialog').getByText('Owes you')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Remind' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('borrowing from a friend leaves Safe to spend and net worth alone, and so does paying it back', async ({ page }) => {
  await start(page);
  const f0 = await free(page);
  const n0 = await netWorth(page);
  expect(f0).toBeGreaterThan(5000);

  await addBorrow(page, { who: 'Arjun', amount: '5,000', due: ist(20) });
  await expect(page.getByRole('button', { name: 'Arjun, ₹5,000' })).toBeVisible();
  // The money really landed in the bank...
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.find((t: { merchant: string }) => t.merchant === 'Borrowed from Arjun'));
  expect(stored).toMatchObject({ kind: 'debtIn', amount: 500000, accountId: 'hdfc', category: 'debt' });
  // ...but it is not yours.
  expect(await free(page)).toBe(f0);
  expect(await netWorth(page)).toBe(n0);
  await go(page, 'Today');
  await page.getByRole('button', { name: 'How?' }).click();
  await expect(page.getByRole('dialog').getByText('Borrowed money, not yours')).toBeVisible();
  await page.keyboard.press('Escape');

  // Pay back 2,000 from the bank: Safe to spend does not drop.
  await go(page, 'Borrow');
  await page.getByRole('button', { name: 'Arjun, ₹5,000' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record repayment' }).click();
  const pay = page.getByRole('dialog', { name: 'Pay back Arjun' });
  await pay.getByLabel('Payment amount').fill('2,000');
  await pay.getByRole('button', { name: 'Record repayment' }).click();
  await expect(pay).toBeHidden();
  await expect(page.getByRole('button', { name: 'Arjun, ₹3,000' })).toBeVisible();
  expect(await free(page)).toBe(f0);
  expect(await netWorth(page)).toBe(n0);

  // The entry shows in the account history and opens the record in Borrow.
  await go(page, 'Accounts');
  await page.getByPlaceholder(/Search every entry/).fill('Arjun');
  await page.getByRole('button', { name: /Paid back Arjun/ }).first().click();
  await expect(page.getByRole('dialog').getByText('Repayment')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Open in Borrow' }).click();
  await expect(page.getByRole('heading', { name: 'Borrow', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Arjun' }).getByText('You owe')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a Slice EMI loan: dues on Today and the calendar, only the interest counts as spending', async ({ page }) => {
  await start(page);
  const f0 = await free(page);
  // ₹10,000 from Slice, 2 EMIs of ₹5,300: ₹600 interest. First EMI tomorrow.
  await addBorrow(page, { who: 'Slice', app: true, amount: '10,000', emi: { amount: '5,300', count: '2', first: ist(1) } });
  // Sample data already has a Slice loan, so there are now two.
  await expect(page.getByRole('button', { name: /^Slice, ₹10,600/ })).toBeVisible();
  expect(await free(page)).toBe(f0);

  // Today: a reminder and the "Before payday" strip.
  await go(page, 'Today');
  const nudge = page.locator('.card', { hasText: 'Slice EMI 1/2 due tomorrow' });
  await expect(nudge).toBeVisible();
  await expect(page.getByText('Slice EMI 1/2', { exact: true }).first()).toBeVisible();

  // Bills: on the calendar list too.
  await go(page, 'Bills');
  await expect(page.getByText('Slice EMI 1/2').first()).toBeVisible();

  // Pay the EMI from Today: Safe to spend goes down by the ₹300 interest only.
  await go(page, 'Today');
  await nudge.getByRole('button', { name: 'Pay' }).click();
  const pay = page.getByRole('dialog', { name: 'Pay back Slice' });
  await expect(pay.getByLabel('Payment amount')).toHaveValue('5,300');
  await expect(pay.getByText(/₹300 is interest/)).toBeVisible();
  await pay.getByRole('button', { name: 'Record repayment' }).click();
  await expect(pay).toBeHidden();
  await expect(page.locator('.card', { hasText: 'Slice EMI 1/2 due tomorrow' })).toHaveCount(0);
  expect(await free(page)).toBe(f0 - 300);
  expect(errors).toEqual([]);
});

test('lending lowers Safe to spend but not net worth, and getting it back restores it', async ({ page }) => {
  await start(page);
  const f0 = await free(page);
  const n0 = await netWorth(page);
  expect(f0).toBeGreaterThan(3000);
  await addBorrow(page, { dir: 'lent', who: 'Meera', amount: '3,000', due: ist(5) });
  await expect(page.getByRole('button', { name: 'Meera, ₹3,000' })).toBeVisible();
  expect(await free(page)).toBe(f0 - 3000);
  expect(await netWorth(page)).toBe(n0);

  await go(page, 'Borrow');
  await page.getByRole('tab', { name: /Owed to me/ }).click();
  await page.getByRole('button', { name: 'Meera, ₹3,000' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record money back' }).click();
  const back = page.getByRole('dialog', { name: 'Meera paid you back' });
  await expect(back.getByLabel('Payment amount')).toHaveValue('3,000');
  await back.getByRole('button', { name: 'Record money back' }).click();
  await expect(back).toBeHidden();
  expect(await free(page)).toBe(f0);
  expect(await netWorth(page)).toBe(n0);
  expect(errors).toEqual([]);
});

test('money a friend forgives becomes yours; deleting a record removes its entries', async ({ page }) => {
  await start(page);
  const f0 = await free(page);
  await addBorrow(page, { who: 'Dad', amount: '1,000', due: ist(10) });
  expect(await free(page)).toBe(f0);
  await go(page, 'Borrow');
  await page.getByRole('button', { name: 'Dad, ₹1,000' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark settled' }).click();
  await page.keyboard.press('Escape');
  expect(await free(page)).toBe(f0 + 1000);

  await go(page, 'Borrow');
  await page.getByRole('button', { name: /Settled \(1\)/ }).click();
  await page.getByRole('button', { name: /^Dad,/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Dad' });
  await sheet.getByRole('button', { name: 'Delete', exact: true }).click();
  await sheet.getByRole('button', { name: 'Delete it and its entries' }).click();
  await expect(sheet).toBeHidden();
  const left = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.filter((t: { merchant: string }) => /Dad/.test(t.merchant)).length);
  expect(left).toBe(0);
  expect(await free(page)).toBe(f0);
  expect(errors).toEqual([]);
});

test('advisor nudges about an overdue app EMI', async ({ page }) => {
  await start(page);
  await addBorrow(page, { who: 'LazyPay', app: true, amount: '4,000', emi: { amount: '2,000', count: '2', first: ist(-3) } });
  await go(page, 'Advisor');
  await expect(page.getByText(/LazyPay EMI 1\/2: ₹2,000 3 days overdue/)).toBeVisible();
  await go(page, 'Today');
  await expect(page.locator('.card', { hasText: 'LazyPay EMI 1/2 3 days overdue' })).toBeVisible();
  expect(errors).toEqual([]);
});
