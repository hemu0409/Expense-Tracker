import type { Account, Draft, Settings } from './types';
import { CATEGORIES } from './types';
import { todayIST } from './dates';
import { rupees } from './money';

import { getAI, getGenerativeModel, GoogleAIBackend, ThinkingLevel } from 'firebase/ai';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { app } from './firebase';

/* Gemini through Firebase AI Logic: one shared Gemini key for every user, held by Firebase on
   its servers and never shipped to a browser. Only the fields needed are sent: the text or
   image, account names and categories. */

export class AiUnavailable extends Error {}

/** AI is shared, so it is on whenever the person has not switched it off. */
export const aiOn = (s: Settings, kind: 'text' | 'receipt' = 'text') => (kind === 'text' ? s.aiText : s.aiReceipts);

function canUse(s: Settings, kind: 'text' | 'receipt'): void {
  if (kind === 'text' && !s.aiText) throw new AiUnavailable('AI text entry is off in Settings.');
  if (kind === 'receipt' && !s.aiReceipts) throw new AiUnavailable('AI receipt reading is off in Settings.');
  const used = s.aiUsedToday.date === todayIST() ? s.aiUsedToday.count : 0;
  if (used >= s.aiDailyCap) throw new AiUnavailable(`Today's AI limit (${s.aiDailyCap}) is used up. Manual entry still works.`);
}

/** Uppercase OpenAPI-style schema types → JSON Schema. */
function jsonSchema(x: any): any {
  if (Array.isArray(x)) return x.map(jsonSchema);
  if (!x || typeof x !== 'object') return x;
  const out: any = {};
  for (const [k, v] of Object.entries(x)) out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : jsonSchema(v);
  return out;
}

const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];
let ai: ReturnType<typeof getAI> | null = null;

async function gemini(_s: Settings, parts: any[], schema: object, models = MODELS): Promise<any> {
  if (!ai) {
    // App Check proves calls come from this app. Started only when AI is first used,
    // so reCAPTCHA loads (and counts toward its free quota) only for people who use AI.
    if (import.meta.env.DEV) (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG ?? true;
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider('6Ldlg0MuAAAAAHpecI0k3KsrVjh_FLGdeVYmP9YJ'), isTokenAutoRefreshEnabled: true });
    ai = getAI(app, { backend: new GoogleAIBackend() });
  }
  let lastErr: unknown;
  for (const model of models) {
    try {
      const m = getGenerativeModel(ai, { model, generationConfig: { responseMimeType: 'application/json', responseJsonSchema: jsonSchema(schema), temperature: 0.1, thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } } });
      const r = await m.generateContent(parts);
      return JSON.parse(r.response.text());
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (/not.?found|404|not supported|503|overloaded/i.test(msg)) continue; // try the next model
      if (/api-not-enabled|PERMISSION_DENIED|has not been used|is disabled|SERVICE_DISABLED/i.test(msg)) throw new AiUnavailable('AI is not switched on for this app yet. Manual entry still works.');
      if (/app.?check|appCheck|401|UNAUTHENTICATED/i.test(msg)) throw new AiUnavailable('Could not verify this app with Google. Reload and try again; manual entry still works.');
      if (/quota|429|RESOURCE_EXHAUSTED/i.test(msg)) throw new AiUnavailable('AI is busy (shared free limit reached). Try again in a minute; manual entry still works.');
      if (/Failed to fetch|NetworkError|network error/i.test(msg)) throw new AiUnavailable('No connection to AI right now. Manual entry still works.');
      throw e;
    }
  }
  throw lastErr;
}

const DRAFT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['expense', 'income', 'transfer', 'refund'] },
    amountRupees: { type: 'NUMBER' },
    merchant: { type: 'STRING' },
    category: { type: 'STRING', enum: CATEGORIES.filter((c) => c.id !== 'debt').map((c) => c.id) },
    accountId: { type: 'STRING' },
    date: { type: 'STRING', description: 'YYYY-MM-DD' },
    uncertain: { type: 'ARRAY', items: { type: 'STRING' } },
    question: { type: 'STRING' },
  },
  required: ['kind', 'category', 'uncertain'],
};

function context(accounts: Account[]) {
  return accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name, kind: a.kind, last4: a.last4, methods: a.paymentMethods }));
}

const RULES = (today: string) => `Today is ${today} (Asia/Kolkata). Amounts are Indian rupees.
Input may be English, Telugu-English or Hindi-English (ninna = yesterday, monna = day before yesterday, ivala = today).
Pick accountId only from the accounts list. If GPay/PhonePe/UPI could be paid from more than one account, leave accountId empty and ask in "question".
List every field you are not sure of in "uncertain" (amount, account, category, date, merchant). Never invent an amount.`;

export async function aiDraftFromText(raw: string, accounts: Account[], s: Settings): Promise<Partial<Draft>> {
  canUse(s, 'text');
  const today = todayIST();
  const out = await gemini(s, [{ text: `${RULES(today)}\nAccounts: ${JSON.stringify(context(accounts))}\nEntry: ${raw}` }], DRAFT_SCHEMA);
  return {
    kind: out.kind, amount: out.amountRupees ? rupees(out.amountRupees) : undefined, merchant: out.merchant,
    category: out.category, accountId: accounts.some((a) => a.id === out.accountId) ? out.accountId : undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(out.date ?? '') ? out.date : today, uncertain: out.uncertain ?? [], question: out.question || undefined,
  };
}

export async function aiDraftFromReceipt(base64: string, mime: string, accounts: Account[], s: Settings): Promise<Partial<Draft>> {
  canUse(s, 'receipt');
  const today = todayIST();
  const out = await gemini(s, [
    { text: `${RULES(today)}\nRead this receipt. Use the grand total.\nAccounts: ${JSON.stringify(context(accounts))}` },
    { inlineData: { mimeType: mime, data: base64 } },
  ], DRAFT_SCHEMA);
  return {
    kind: out.kind ?? 'expense', amount: out.amountRupees ? rupees(out.amountRupees) : undefined, merchant: out.merchant,
    category: out.category, accountId: accounts.some((a) => a.id === out.accountId) ? out.accountId : undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(out.date ?? '') ? out.date : today, uncertain: out.uncertain ?? [], question: out.question || undefined,
  };
}

/** Gemini only interprets the question. Ledger code computes the number. */
export interface QueryPlan { type: 'spend' | 'afford' | 'unknown'; category?: string; accountKind?: 'credit' | 'bank' | 'cash' | 'any'; accountId?: string; month?: string; from?: string; to?: string; amountRupees?: number; label?: string }

export async function aiPlanQuestion(q: string, accounts: Account[], s: Settings): Promise<QueryPlan> {
  canUse(s, 'text');
  const today = todayIST();
  return gemini(s, [{ text: `Today is ${today}. Turn the question about personal spending into a query plan. Months as YYYY-MM. "afford" = can I buy X (amountRupees).\nAccounts: ${JSON.stringify(context(accounts))}\nQuestion: ${q}` }], {
    type: 'OBJECT',
    properties: {
      type: { type: 'STRING', enum: ['spend', 'afford', 'unknown'] },
      category: { type: 'STRING', enum: CATEGORIES.filter((c) => c.id !== 'debt').map((c) => c.id) },
      accountKind: { type: 'STRING', enum: ['credit', 'bank', 'cash', 'any'] },
      accountId: { type: 'STRING' }, month: { type: 'STRING' }, from: { type: 'STRING' }, to: { type: 'STRING' },
      amountRupees: { type: 'NUMBER' }, label: { type: 'STRING' },
    },
    required: ['type'],
  });
}
