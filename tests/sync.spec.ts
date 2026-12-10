import { test, expect, type Browser, type Page } from '@playwright/test';

// Runs with: npx playwright test -c playwright.sync.config.ts
const KEY = 'expense-tracker-v2';
type S = { accounts: { id: string; name: string }[]; txns: { id: string; note?: string; amount: number }[]; trips: unknown[]; settings: { setupDone?: boolean; userName?: string } };
const state = (p: Page): Promise<S> => p.evaluate(() => (window as any).__store.getState());
const ready = (p: Page) => p.waitForFunction(() => (window as any).__store);

async function device(browser: Browser, uid: string, seedSample = false) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  if (seedSample) {
    await page.getByRole('button', { name: 'Look around with sample data' }).click();
    await page.waitForTimeout(300);
  }
  await page.evaluate(([k, u]) => {
    const raw = JSON.parse(localStorage.getItem(k) ?? '{"state":{},"version":0}');
    raw.state.user = { name: 'Hemanth', email: 'h@example.com', mode: 'google' };
    localStorage.setItem(k, JSON.stringify(raw));
    localStorage.fakeUid = u;
  }, [KEY, uid]);
  await page.reload();
  await ready(page);
  return { ctx, page, errors };
}

test.beforeEach(async ({ request }) => { await request.get('/__fake/reset'); });

test('phone data shows on desktop, edits and deletes flow both ways', async ({ browser }) => {
  const phone = await device(browser, 'u1', true);
  const before = await state(phone.page);
  expect(before.accounts.length).toBeGreaterThan(0);
  await expect(phone.page.getByText('Synced to your account').first()).toBeVisible({ timeout: 10_000 });

  // Desktop signs in to the same account with nothing on it: it gets everything.
  const desk = await device(browser, 'u1');
  await expect.poll(async () => (await state(desk.page)).accounts.length, { timeout: 10_000 }).toBe(before.accounts.length);
  expect((await state(desk.page)).txns.length).toBe(before.txns.length);
  await expect(desk.page.getByText('HDFC Salary').first()).toBeVisible();

  // Desktop adds an entry, phone sees it.
  await desk.page.evaluate(() => {
    const s = (window as any).__store.getState();
    s.addTxn({ ...s.txns[0], id: 'from-desktop', amount: 12345, note: 'Added on desktop', createdAt: Date.now() });
  });
  await expect.poll(async () => (await state(phone.page)).txns.some((t) => t.id === 'from-desktop'), { timeout: 10_000 }).toBe(true);

  // Phone edits it, desktop sees the edit.
  await phone.page.evaluate(() => (window as any).__store.getState().updateTxn('from-desktop', { amount: 999 }));
  await expect.poll(async () => (await state(desk.page)).txns.find((t) => t.id === 'from-desktop')?.amount, { timeout: 10_000 }).toBe(999);

  // Desktop deletes it: gone on the phone too, and stays gone after a reload.
  await desk.page.evaluate(() => (window as any).__store.getState().deleteTxn('from-desktop'));
  await expect.poll(async () => (await state(phone.page)).txns.some((t) => t.id === 'from-desktop'), { timeout: 10_000 }).toBe(false);
  await phone.page.reload();
  await ready(phone.page);
  await phone.page.waitForTimeout(1500);
  expect((await state(phone.page)).txns.some((t) => t.id === 'from-desktop')).toBe(false);
  expect((await state(phone.page)).txns.length).toBe(before.txns.length);

  // Trips sync too.
  await phone.page.evaluate(() => (window as any).__store.getState().saveTrip({ id: 'trip1', name: 'Goa', start: '2026-12-10', members: [{ id: 'a', name: 'Hemanth', me: true }], expenses: [], settlements: [], status: 'active', createdAt: 1 }));
  await expect.poll(async () => (await state(desk.page)).trips.length, { timeout: 10_000 }).toBe(1);

  expect(phone.errors).toEqual([]);
  expect(desk.errors).toEqual([]);
});

test('both devices had their own data: they merge', async ({ browser }) => {
  const phone = await device(browser, 'u2', true);
  await expect(phone.page.getByText('Synced to your account').first()).toBeVisible({ timeout: 10_000 });
  const n = (await state(phone.page)).txns.length;

  // Desktop already had an entry of its own before it ever synced (seeded before the page first loads).
  const ctx = await browser.newContext();
  await ctx.addInitScript((k) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.fakeUid = 'u2';
    localStorage.setItem(k, JSON.stringify({ state: {
      user: { name: 'H', mode: 'google' },
      accounts: [{ id: 'desk-acct', name: 'Desk Cash', kind: 'cash', balance: 50000, createdAt: 1 }],
      txns: [{ id: 'desk-only', kind: 'expense', amount: 7700, accountId: 'desk-acct', category: 'food', date: '2026-12-10', status: 'confirmed', source: 'manual', createdAt: 1 }],
    }, version: 0 }));
  }, KEY);
  const page = await ctx.newPage();
  await page.goto('/');
  await ready(page);

  await expect.poll(async () => (await state(page)).txns.length, { timeout: 10_000 }).toBe(n + 1);
  await expect.poll(async () => (await state(phone.page)).txns.some((t) => t.id === 'desk-only'), { timeout: 10_000 }).toBe(true);
  expect((await state(phone.page)).accounts.some((a) => a.id === 'desk-acct')).toBe(true);
  // The phone's settings (setup done, name) win over the desktop's blank ones.
  expect((await state(page)).settings.setupDone).toBe((await state(phone.page)).settings.setupDone);
});

test('a second account on the same computer never sees the first account data', async ({ browser }) => {
  const a = await device(browser, 'u3', true);
  await expect(a.page.getByText('Synced to your account').first()).toBeVisible({ timeout: 10_000 });
  await a.page.evaluate(() => { localStorage.fakeUid = 'u4'; });
  await a.page.reload();
  await ready(a.page);
  await expect.poll(async () => (await state(a.page)).accounts.length, { timeout: 10_000 }).toBe(0);
  // The first account's cloud copy is untouched.
  await a.page.evaluate(() => { localStorage.fakeUid = 'u3'; });
  await a.page.reload();
  await ready(a.page);
  await expect.poll(async () => (await state(a.page)).accounts.length, { timeout: 10_000 }).toBeGreaterThan(0);
});

test('start fresh erases the account on every device', async ({ browser }) => {
  const phone = await device(browser, 'u5', true);
  await expect(phone.page.getByText('Synced to your account').first()).toBeVisible({ timeout: 10_000 });
  const desk = await device(browser, 'u5');
  await expect.poll(async () => (await state(desk.page)).accounts.length, { timeout: 10_000 }).toBeGreaterThan(0);
  await phone.page.evaluate(() => (window as any).__store.getState().clearAll());
  await expect.poll(async () => { const d = await state(desk.page); return d.accounts.length + d.txns.length; }, { timeout: 10_000 }).toBe(0);
});

test('borrow records and repayments sync between phone and desktop', async ({ browser }) => {
  const phone = await device(browser, 'u3', true);
  await expect(phone.page.getByText('Synced to your account').first()).toBeVisible({ timeout: 10_000 });
  const desk = await device(browser, 'u3');
  type D = { id: string; who: string; payments: { id: string; amount: number }[] };
  const debts = (p: Page) => p.evaluate(() => (window as any).__store.getState().debts as D[]);
  await expect.poll(async () => (await debts(desk.page)).map((d) => d.who).sort().join(), { timeout: 10_000 }).toBe('Priya,Rahul,Slice');

  // Phone records a repayment to Rahul; desktop gets the payment and its ledger entry.
  await phone.page.evaluate(() => (window as any).__store.getState().addDebtPayment('rahul', { id: 'pay-r1', amount: 100000, date: new Date().toISOString().slice(0, 10), accountId: 'hdfc', createdAt: Date.now() }));
  await expect.poll(async () => (await debts(desk.page)).find((d) => d.id === 'rahul')?.payments.length, { timeout: 10_000 }).toBe(1);
  await expect.poll(async () => desk.page.evaluate(() => (window as any).__store.getState().txns.some((t: { id: string }) => t.id === 'debtpay:pay-r1')), { timeout: 10_000 }).toBe(true);

  // Desktop deletes the Priya record; phone loses it and its entry.
  await desk.page.evaluate(() => (window as any).__store.getState().deleteDebt('priya'));
  await expect.poll(async () => (await debts(phone.page)).some((d) => d.id === 'priya'), { timeout: 10_000 }).toBe(false);
  await expect.poll(async () => phone.page.evaluate(() => (window as any).__store.getState().txns.some((t: { id: string }) => t.id === 'debt:priya')), { timeout: 10_000 }).toBe(false);
  expect([...phone.errors, ...desk.errors]).toEqual([]);
  await phone.ctx.close(); await desk.ctx.close();
});
