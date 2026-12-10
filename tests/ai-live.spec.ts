import { test, expect } from '@playwright/test';

// Real Gemini call through Firebase AI Logic. Runs only when AI_LIVE=1 (uses a little free quota).
test('AI entry reads a Telugu-English note', async ({ page }) => {
  test.skip(!process.env.AI_LIVE, 'set AI_LIVE=1 to call Gemini');
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('expense-tracker-v2', JSON.stringify({
    state: {
      user: { name: 'Tester', mode: 'google' },
      accounts: [
        { id: 'b1', name: 'HDFC Salary', kind: 'bank', opening: 5000000, openingDate: '2026-11-01', includeInNetWorth: true, includeInAllowance: true, art: 'theme', paymentMethods: ['GPay'] },
        { id: 'c1', name: 'SBI Card', kind: 'credit', opening: 0, openingDate: '2026-11-01', creditLimit: 10000000, statementDay: 5, dueDay: 25, includeInNetWorth: true, includeInAllowance: true, art: 'graphite' },
      ],
      rules: [{ id: 'salary', name: 'Salary', kind: 'income', amount: 8500000, accountId: 'b1', category: 'salary', merchant: 'Salary', cadence: { type: 'lastWorkingDay' }, startDate: '2026-11-01', autoConfirm: true, remindDaysBefore: 0, done: [] }],
    },
    version: 0,
  })));
  await page.reload();
  await page.getByRole('button', { name: 'AI entry' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder("Type it how you'd text it, or paste a bank SMS.").fill('monna dinner with friends at barbeque nation 1890 sbi card');
  await dialog.getByRole('button', { name: 'Read entry' }).click();
  await expect(dialog.getByRole('button', { name: /^Add ₹1,890/ })).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText(/not switched on|did not answer|busy/i)).toHaveCount(0);
});
