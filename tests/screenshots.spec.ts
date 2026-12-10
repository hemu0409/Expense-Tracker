import { test, type Page } from '@playwright/test';

/* README screenshots for iPhone, Android and desktop, taken from the sample data.
   Run with:  SHOTS=1 npx playwright test tests/screenshots.spec.ts --project=desktop
   Images land in docs/screenshots/. */

test.skip(!process.env.SHOTS, 'Set SHOTS=1 to refresh the README screenshots');
test.setTimeout(240_000);

const DIR = 'docs/screenshots';
const IPHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
const ANDROID = { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' };
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

const settle = (p: Page, ms = 900) => p.waitForTimeout(ms);
// The sample-data button exists only in development; the live sign-in screen doesn't have it.
const liveSignIn = (p: Page) => p.getByRole('button', { name: 'Look around with sample data' }).evaluate((b) => { (b as HTMLElement).style.display = 'none'; });

async function open(p: Page) {
  await p.goto('/');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.getByTestId('splash').waitFor({ state: 'detached', timeout: 5000 });
}

async function withSample(p: Page) {
  await open(p);
  await p.getByRole('button', { name: 'Look around with sample data' }).click();
  // A trip with a shared fund, so the Trips screen has something real to show.
  await p.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('expense-tracker-v2')!);
    const names = ['Hemanth', 'Giri', 'Ravi', 'Priya', 'Arjun', 'Sneha', 'Kiran'];
    const m = names.map((n, i) => ({ id: 'm' + i, name: n, me: i === 0, upi: i === 1 ? 'giri@okaxis' : undefined }));
    const all = m.map((x) => x.id);
    const today = new Date().toISOString().slice(0, 10);
    const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    raw.state.trips = [{
      id: 't1', name: 'Pondicherry', start: day(-1), end: day(2), members: m, settlements: [], status: 'active', createdAt: 1,
      fund: { perHead: 500000, holder: 'm1', contributions: ['m0', 'm1', 'm2', 'm3', 'm4'].map((id, i) => ({ id: 'c' + i, member: id, amount: 500000, date: day(-1), createdAt: i })) },
      expenses: [
        { id: 'e1', title: 'Beach house, 2 nights', amount: 1400000, paidBy: 'fund', split: { type: 'equal', members: all }, category: 'stay', date: day(-1), createdAt: 1 },
        { id: 'e2', title: 'Dinner at the promenade', amount: 350000, paidBy: 'fund', split: { type: 'equal', members: all }, category: 'food', date: today, createdAt: 2 },
        { id: 'e3', title: 'Scooty fuel', amount: 60000, paidBy: 'm2', split: { type: 'equal', members: all }, category: 'fuel', date: today, createdAt: 3 },
        { id: 'e4', title: 'Scuba diving', amount: 600000, paidBy: 'fund', split: { type: 'shares', shares: { m0: 1, m1: 1, m2: 1, m3: 1, m4: 0, m5: 0, m6: 0 } }, category: 'activities', date: today, createdAt: 4 },
      ],
    }];
    raw.state.tab = 'today';
    localStorage.setItem('expense-tracker-v2', JSON.stringify(raw));
  });
  await p.reload();
  await p.getByTestId('splash').waitFor({ state: 'detached', timeout: 5000 });
  await p.evaluate(() => (window as any).__store.getState().setTab('today'));
  await settle(p);
}

const goPhone = async (p: Page, tab: string) => {
  if (tab === 'Trips') await p.evaluate(() => (window as any).__store.getState().setTab('trips'));
  else if (tab === 'Settings') await p.evaluate(() => (window as any).__store.getState().setTab('settings'));
  else await p.getByRole('button', { name: tab, exact: true }).last().click();
  await p.evaluate(() => scrollTo(0, 0));
  await settle(p);
};

test('iPhone', async ({ browser }) => {
  const ctx = await browser.newContext(IPHONE);
  const p = await ctx.newPage();
  await open(p);
  await settle(p, 1500);
  await liveSignIn(p);
  await p.screenshot({ path: `${DIR}/iphone-sign-in.png` });
  await withSample(p);
  await p.screenshot({ path: `${DIR}/iphone-today.png` });
  for (const [tab, file] of [['Accounts', 'accounts'], ['Trips', 'trips'], ['Advisor', 'advisor'], ['Insights', 'insights']] as const) {
    await goPhone(p, tab);
    await p.screenshot({ path: `${DIR}/iphone-${file}.png` });
  }
  await goPhone(p, 'Today');
  await p.getByRole('button', { name: 'AI entry' }).first().click();
  await settle(p);
  await p.screenshot({ path: `${DIR}/iphone-ai-entry.png` });
  await ctx.close();
});

test('Android', async ({ browser }) => {
  const ctx = await browser.newContext(ANDROID);
  const p = await ctx.newPage();
  await withSample(p);
  await p.screenshot({ path: `${DIR}/android-today.png` });
  for (const [tab, file] of [['Bills', 'bills'], ['Trips', 'trips'], ['Settings', 'settings']] as const) {
    await goPhone(p, tab);
    await p.screenshot({ path: `${DIR}/android-${file}.png` });
  }
  await goPhone(p, 'Trips');
  await p.getByRole('tab', { name: 'Balances' }).click();
  await settle(p);
  await p.screenshot({ path: `${DIR}/android-trip-balances.png` });
  await ctx.close();
});

test('Desktop', async ({ browser }) => {
  const ctx = await browser.newContext(DESKTOP);
  const p = await ctx.newPage();
  await open(p);
  await settle(p, 1500);
  await liveSignIn(p);
  await p.screenshot({ path: `${DIR}/desktop-sign-in.png` });
  await withSample(p);
  await p.screenshot({ path: `${DIR}/desktop-today.png` });
  for (const [tab, file] of [['Accounts', 'accounts'], ['Bills', 'bills'], ['Trips', 'trips'], ['Advisor', 'advisor'], ['Insights', 'insights']] as const) {
    await p.getByRole('button', { name: new RegExp(`^${tab}`) }).first().click();
    await settle(p);
    await p.screenshot({ path: `${DIR}/desktop-${file}.png` });
  }
  // Launch animation mid-flight, as the cards settle into the icon.
  await p.reload();
  await p.waitForTimeout(820);
  await p.screenshot({ path: `${DIR}/launch.png`, clip: { x: 520, y: 250, width: 400, height: 400 } });
  await ctx.close();
});
