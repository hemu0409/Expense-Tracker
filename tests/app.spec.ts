import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const errors: string[] = [];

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

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;

async function go(page: Page, label: string) {
  if (label === 'Trips' && isPhone(page)) { await go(page, 'Today'); await page.getByRole('button', { name: /^Trips/ }).first().click(); }
  else if (label === 'Settings' && isPhone(page)) { await go(page, 'Today'); await page.getByRole('button', { name: 'Settings' }).first().click(); }
  else await page.locator('nav').getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(450);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, 'page scrolls sideways').toBeLessThanOrEqual(1);
}

test('every screen opens without errors or sideways scroll', async ({ page }) => {
  await start(page);
  await noSideScroll(page);
  for (const [tab, heading] of [['Accounts', 'Accounts'], ['Bills', 'Bills'], ['Trips', 'Trips'], ['Advisor', 'Advisor'], ['Insights', 'Insights'], ['Settings', 'Settings']] as const) {
    await go(page, tab);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
    await noSideScroll(page);
  }
  await go(page, 'Today');
  expect(errors).toEqual([]);
});

test('switches keep their knob inside the track', async ({ page }) => {
  await start(page);
  await go(page, 'Settings');
  const sw = page.getByRole('switch', { name: 'Haptics' });
  await sw.scrollIntoViewIfNeeded();
  for (let i = 0; i < 2; i++) {
    const before = await sw.getAttribute('aria-checked');
    await sw.click();
    await page.waitForTimeout(600);
    expect(await sw.getAttribute('aria-checked')).not.toBe(before);
    const track = (await sw.boundingBox())!;
    const knob = (await sw.locator('span').first().boundingBox())!;
    expect(knob.x).toBeGreaterThanOrEqual(track.x - 0.5);
    expect(knob.x + knob.width).toBeLessThanOrEqual(track.x + track.width + 0.5);
  }
});

test('add a bank account with debit card and UPI', async ({ page }) => {
  await start(page);
  await go(page, 'Accounts');
  await page.getByRole('button', { name: 'Bank', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('New bank account')).toBeVisible();
  await sheet.getByLabel('Name').fill('ICICI Savings');
  await sheet.getByLabel('Bank', { exact: true }).fill('ICICI Bank');
  await sheet.getByLabel('Opening amount').fill('25,000');
  await sheet.getByLabel('Debit card last 4').fill('1234');
  await sheet.getByLabel('Card network').selectOption('Visa');
  await sheet.getByRole('button', { name: 'PhonePe' }).click();
  await sheet.getByLabel('UPI ID').fill('me@icici');
  await sheet.getByRole('button', { name: 'Add bank account' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('ICICI Savings').first()).toBeVisible();
  await expect(page.getByText('Debit ••1234')).toBeVisible();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.accounts.find((a: { name: string }) => a.name === 'ICICI Savings'));
  expect(stored.debit).toMatchObject({ on: true, last4: '1234', network: 'Visa' });
  expect(stored.upi.apps).toEqual(expect.arrayContaining(['GPay', 'PhonePe']));
  expect(stored.paymentMethods).toEqual(expect.arrayContaining(['Visa Debit ••1234', 'PhonePe', 'me@icici']));
  expect(stored.opening).toBe(2500000);
  expect(errors).toEqual([]);
});

test('add a credit card with a monthly reminder', async ({ page }) => {
  await start(page);
  await go(page, 'Accounts');
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name').fill('Axis Ace');
  const add = sheet.getByRole('button', { name: 'Add credit card' });
  await expect(add).toBeDisabled();
  await sheet.getByLabel('Credit limit').fill('1L');
  await sheet.getByLabel('Statement day').selectOption('12');
  await sheet.getByLabel('Due day').selectOption('2');
  await sheet.getByRole('button', { name: '5 days before' }).click();
  await add.click();
  await expect(sheet).toBeHidden();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.accounts.find((a: { name: string }) => a.name === 'Axis Ace'));
  expect(stored).toMatchObject({ kind: 'credit', creditLimit: 10000000, statementDay: 12, dueDay: 2, reminder: { on: true, daysBefore: 5 } });
  await page.getByRole('button', { name: 'Reminder for Axis Ace' }).click();
  await expect(page.getByRole('dialog').getByText('Axis Ace reminder')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add monthly alert to Calendar' }).click();
  const ics = await (await download).path();
  const text = readFileSync(ics, 'utf8');
  expect(text).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=2');
  expect(text).toContain('TRIGGER:-P5D');
  expect(errors).toEqual([]);
});

test('advisor shows a score and acts on suggestions', async ({ page }) => {
  await start(page);
  await go(page, 'Advisor');
  await expect(page.getByText('Credit habit score')).toBeVisible();
  await expect(page.getByText(/Excellent|Good|Fair|Needs work/).first()).toBeVisible();
  const reminderBtn = page.getByRole('button', { name: 'Set reminder' }).first();
  await expect(reminderBtn).toBeVisible();
  await reminderBtn.click();
  await expect(page.getByRole('dialog').getByText(/reminder$/)).toBeVisible();
  await page.getByRole('switch', { name: 'Remind me in the app' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Set reminder' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('add an expense from Today', async ({ page }) => {
  await start(page);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.length);
  await page.getByRole('button', { name: 'Add expense' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Amount in rupees').fill('250');
  await sheet.getByRole('button', { name: /^(Add|Save)/ }).last().click();
  await expect(sheet).toBeHidden();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.length);
  expect(after).toBe(before + 1);
  expect(errors).toEqual([]);
});

test('new account: set up bank and salary, then see the day', async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('expense-tracker-v2', JSON.stringify({ state: { user: { name: 'New Person', mode: 'demo' } }, version: 0 })));
  await page.reload();
  await expect(page.getByText("Let's set up")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add salary' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add bank' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name').fill('Kotak Salary');
  await sheet.getByLabel('Opening amount').fill('40000');
  await sheet.getByRole('button', { name: 'Add bank account' }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole('button', { name: 'Add salary' }).click();
  await page.getByRole('dialog').getByLabel('Salary amount').fill('90000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save salary' }).click();
  await expect(page.getByText('Safe to spend today').first()).toBeVisible();
  await expect(page.getByText(/Short by/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('live build has no sample data button', async ({ page }) => {
  test.skip(!process.env.BASE_URL, 'only checked against the deployed site');
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByText(/sample data/i)).toHaveCount(0);
});

test('sign out asks first', async ({ page }) => {
  await start(page);
  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('no Gemini key is kept on the device', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('expense-tracker-v2', JSON.stringify({ state: { user: { name: 'X', mode: 'google' }, settings: { geminiKey: 'AIza-old-device-key' } }, version: 0 })));
  await page.reload();
  await page.waitForTimeout(800);
  const stored = await page.evaluate(() => localStorage.getItem('expense-tracker-v2') ?? '');
  expect(stored).not.toContain('AIza-old-device-key');
});

test('amount fields put in commas while typing', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  const amt = page.getByRole('dialog').getByLabel('Amount in rupees');
  await amt.pressSequentially('1234567.509');
  await expect(amt).toHaveValue('12,34,567.50');
  await amt.press('Backspace');
  await amt.press('Backspace');
  await amt.press('Backspace');
  await expect(amt).toHaveValue('12,34,567');
  await page.getByRole('dialog').getByRole('button', { name: /^(Add|Save)/ }).last().click();
  const last = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.at(-1).amount);
  expect(last).toBe(123456700);
});

test('advisor cash cushion is sensible for a brand-new ledger', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('expense-tracker-v2', JSON.stringify({
    state: {
      user: { name: 'New', mode: 'demo' }, settings: { setupDone: true },
      accounts: [{ id: 'b1', name: 'HDFC', kind: 'bank', opening: 5000000, openingDate: '2026-12-01', includeInNetWorth: true, includeInAllowance: true, art: 'theme' }],
    }, version: 0,
  })));
  await page.reload();
  await go(page, 'Advisor');
  const tile = page.getByText('Cash cushion').locator('..');
  await expect(tile).toContainText('₹50k');
  await expect(page.getByText('₹50,000 in bank and cash')).toBeVisible();
  const body = await page.locator('main').innerText();
  expect(body).not.toMatch(/\d\.\d{3,}|NaN|Infinity|\d{5,} mo/);
});


test('trip: Goa with five friends, split, settle, end', async ({ page }) => {
  await start(page);
  await go(page, 'Trips');
  await page.getByRole('button', { name: 'Start a trip' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Trip name').fill('Goa with the gang');
  await d.getByLabel("Friend's name").fill('Ravi, Priya, Arjun, Sneha');
  await d.getByRole('button', { name: 'Add', exact: true }).click();
  await d.getByLabel('UPI ID of Ravi').fill('ravi@okaxis');
  await d.getByRole('switch', { name: 'Trip fund' }).click(); // this trip settles the classic way
  await d.getByRole('button', { name: 'Start trip' }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Goa with the gang' })).toBeVisible();

  // Villa 25,000 paid by Ravi, split equally among 5.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await d.getByLabel('Trip expense amount').fill('25000');
  await d.getByLabel('What was it for').fill('Villa in Anjuna');
  await d.getByRole('button', { name: /Stay/ }).click();
  await d.getByRole('button', { name: 'Ravi', exact: true }).first().click();
  await d.getByRole('button', { name: /^Add ₹25,000/ }).click();
  await expect(d).toBeHidden();

  // Drinks 3,000 paid by you, Priya skipped.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await d.getByLabel('Trip expense amount').fill('3000');
  await d.getByLabel('What was it for').fill('Drinks at the shack');
  await d.getByRole('button', { name: 'Priya', exact: true }).last().click();
  await d.getByRole('button', { name: /^Add ₹3,000/ }).click();
  await expect(d).toBeHidden();

  await expect(page.getByText('₹28,000').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Balances' }).click();
  // Ravi paid 25,000, share 5,000 + 750 = 5,750, so he gets 19,250 back.
  await expect(page.getByText('gets ₹19,250')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pay by UPI' })).toHaveAttribute('href', /upi:\/\/pay\?pa=ravi%40okaxis/);
  const plan = await page.getByRole('button', { name: 'Mark as paid' }).count();
  expect(plan).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Mark as paid' }).first().click();
  await d.getByRole('button', { name: / paid / }).click();
  await expect(page.getByRole('button', { name: 'Mark as paid' })).toHaveCount(plan - 1);
  await noSideScroll(page);

  await page.getByRole('tab', { name: 'Summary' }).click();
  await expect(page.getByText('Where the money went')).toBeVisible();
  await page.getByRole('button', { name: 'End trip' }).click();
  await d.getByRole('button', { name: 'End trip' }).click();
  await expect(page.getByText('Safe to spend today').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('an active trip opens first and is not mixed into personal money', async ({ page }) => {
  await start(page);
  const txnsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.length);
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('expense-tracker-v2')!);
    raw.state.trips = [{ id: 't1', name: 'Hampi', start: '2026-12-08', members: [{ id: 'a', name: 'Me', me: true }, { id: 'b', name: 'Kiran' }], expenses: [{ id: 'e1', title: 'Bus', amount: 120000, paidBy: 'b', split: { type: 'equal', members: ['a', 'b'] }, category: 'travel', date: '2026-12-08', createdAt: 1 }], settlements: [], status: 'active', createdAt: 1 }];
    localStorage.setItem('expense-tracker-v2', JSON.stringify(raw));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hampi' })).toBeVisible();
  await expect(page.getByText('You owe ₹600')).toBeVisible();
  const txnsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.txns.length);
  expect(txnsAfter).toBe(txnsBefore);
});

test('start fresh needs ERASE typed before it deletes', async ({ page }) => {
  await start(page);
  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Clear' }).click();
  const d = page.getByRole('dialog');
  const erase = d.getByRole('button', { name: 'Erase everything' });
  await expect(erase).toBeDisabled();
  await d.getByLabel('Type ERASE to confirm').fill('eras');
  await expect(erase).toBeDisabled();
  await d.getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.accounts.length)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Clear' }).click();
  await d.getByLabel('Type ERASE to confirm').fill('erase');
  await d.getByRole('button', { name: 'Erase everything' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.accounts.length)).toBe(0);
});

test('statement downloads as a PDF', async ({ page }) => {
  await start(page);
  await go(page, 'Settings');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).click();
  const f = await dl;
  expect(f.suggestedFilename()).toMatch(/^expense-tracker-statement-\d{4}-\d{2}-\d{2}\.pdf$/);
  const head = readFileSync(await f.path()).subarray(0, 5).toString();
  expect(head).toBe('%PDF-');
});

test('unknown address shows the 404 screen', async ({ page }) => {
  await page.goto('/this/does/not/exist');
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
  await page.getByRole('link', { name: /Go to Expense Tracker/ }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('no voice or inbox left anywhere', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('button', { name: /voice|Inbox/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'AI entry' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /Speak|listening|Review later/i })).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Receipt photo' })).toBeVisible();
});

test('trip fund: 7 friends put in 5k each, costs come out of it', async ({ page }) => {
  await start(page);
  await go(page, 'Trips');
  await page.getByRole('button', { name: 'Start a trip' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Trip name').fill('Pondicherry');
  await d.getByLabel("Friend's name").fill('Giri, Ravi, Priya, Arjun, Sneha, Kiran');
  await d.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(d.getByRole('switch', { name: 'Trip fund' })).toHaveAttribute('aria-checked', 'true');
  await d.getByLabel('Fund per person').fill('5000');
  await expect(d.getByText('₹35,000')).toBeVisible();
  await d.getByRole('button', { name: 'Giri', exact: true }).click();
  await d.getByRole('button', { name: 'Start trip' }).click();
  await expect(d).toBeHidden();

  // Opens on the Fund tab with 7 people still to pay.
  await expect(page.getByText('Left in trip fund')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Fund', selected: true })).toBeVisible();
  await page.getByRole('button', { name: 'Giri paid ₹5,000' }).click();
  await page.getByRole('button', { name: 'Ravi paid ₹5,000' }).click();
  await expect(page.getByText('₹10,000 collected of ₹35,000')).toBeVisible();

  // A ₹3,500 dinner paid from the fund lowers what is left.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await d.getByLabel('Trip expense amount').fill('3500');
  await d.getByLabel('What was it for').fill('Dinner at Le Café');
  await expect(d.getByRole('button', { name: 'Trip fund' })).toHaveAttribute('data-on', 'true');
  await d.getByRole('button', { name: /^Add ₹3,500/ }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText('₹6,500', { exact: true })).toBeVisible();
  await expect(page.getByText('₹10,000 collected of ₹35,000 · ₹3,500 spent')).toBeVisible();

  // Undo one payment, then collect more for everyone.
  await page.getByRole('tab', { name: 'Fund' }).click();
  await page.getByRole('button', { name: "Undo Ravi's payment" }).click();
  await expect(page.getByText('₹5,000 collected of ₹35,000')).toBeVisible();
  await page.getByRole('button', { name: 'Collect more' }).click();
  await d.getByLabel('Extra per person').fill('2000');
  await d.getByRole('button', { name: /Ask everyone/ }).click();
  await expect(page.getByText('Everyone puts in ₹7,000')).toBeVisible();

  // Balances still add up: the money in the fund is owed back by Giri.
  const t = await page.evaluate(() => JSON.parse(localStorage.getItem('expense-tracker-v2')!).state.trips[0]);
  expect(t.fund.perHead).toBe(700000);
  expect(t.fund.contributions.length).toBe(1);
  await page.getByRole('tab', { name: 'Balances' }).click();
  await expect(page.getByText('owes ₹500').first()).toBeVisible();
  await noSideScroll(page);
  expect(errors).toEqual([]);
});
