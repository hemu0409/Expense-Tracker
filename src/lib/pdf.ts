import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Account, Paise, Txn } from './types';
import { categoryOf } from './types';
import { balance, debtAdjust, isLiability } from './ledger';
import { FUND, balances, byCategory, fundCollected, fundLeft, fundSpent, fundTarget, putIn, settleUp, shareOf, tripCategory, tripTotal, type Trip } from './trips';

/* PDF reports. The built-in PDF fonts have no ₹ glyph, so amounts read "Rs 1,23,456". */

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const rs = (p: Paise) => `${p < 0 ? '-' : ''}Rs ${inr.format(Math.abs(p) / 100)}`;
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const INK: [number, number, number] = [20, 24, 33];
const MUTED: [number, number, number] = [110, 116, 128];
const ACCENT: [number, number, number] = [16, 120, 110];

function header(doc: jsPDF, title: string, sub: string) {
  doc.setFillColor(...ACCENT);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 6, 'F');
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(title, 14, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(sub, 14, 29);
}

function section(doc: jsPDF, y: number, title: string) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text(title, 14, y);
  return y + 3;
}

function footer(doc: jsPDF, note: string) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const h = doc.internal.pageSize.getHeight();
    doc.text(note, 14, h - 8);
    doc.text(`Page ${i} of ${n}`, doc.internal.pageSize.getWidth() - 14, h - 8, { align: 'right' });
  }
}

const table = (doc: jsPDF, y: number, head: string[], body: (string | number)[][], right: number[] = []) => {
  autoTable(doc, {
    startY: y,
    head: [head],
    body: body.map((r) => r.map(String)),
    theme: 'striped',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.2, textColor: INK, overflow: 'linebreak' },
    headStyles: { fillColor: ACCENT, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [244, 247, 247] },
    columnStyles: Object.fromEntries(right.map((i) => [i, { halign: 'right' as const }])),
    margin: { left: 14, right: 14, bottom: 16 },
  });
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
};

/** Hand the file over: the share sheet on phones (Save to Files, WhatsApp), a download elsewhere. */
async function deliver(doc: jsPDF, name: string) {
  const blob = doc.output('blob');
  const file = new File([blob], name, { type: 'application/pdf' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function exportLedgerPdf(o: { accounts: Account[]; txns: Txn[]; name?: string; today: string; from?: string; to?: string }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const confirmed = o.txns.filter((t) => t.status === 'confirmed' && (!o.from || t.date >= o.from) && (!o.to || t.date <= o.to)).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  const first = o.from ?? confirmed[0]?.date ?? o.today;
  const last = o.to && o.to < o.today ? o.to : o.today;
  header(doc, 'Expense Tracker statement', `${o.name ? o.name + ' · ' : ''}${day(first)} to ${day(last)} · generated ${day(o.today)}`);

  const live = o.accounts.filter((a) => !a.archived);
  const bals = live.map((a) => ({ a, b: balance(a, o.txns) }));
  const assets = bals.filter((x) => !isLiability(x.a)).reduce((n, x) => n + x.b, 0);
  const debts = bals.filter((x) => isLiability(x.a)).reduce((n, x) => n + Math.max(0, -x.b), 0);
  const adj = debtAdjust(live, o.txns);
  let y = section(doc, 42, 'Accounts');
  y = table(doc, y, ['Account', 'Type', 'Balance'], [
    ...bals.map(({ a, b }) => [a.name, a.kind === 'credit' ? 'Credit card' : a.kind[0].toUpperCase() + a.kind.slice(1), isLiability(a) ? `${rs(Math.max(0, -b))} owed` : rs(b)]),
    ...(adj.borrowed ? [['Less borrowed money', 'Not yours', `-${rs(adj.borrowed)}`]] : []),
    ...(adj.lent ? [['Plus money lent out', 'Still yours', rs(adj.lent)]] : []),
    ['Net worth', '', rs(assets - debts - adj.borrowed + adj.lent)],
  ], [2]);

  const months = new Map<string, { inc: Paise; out: Paise }>();
  for (const t of confirmed) {
    const m = t.date.slice(0, 7);
    const v = months.get(m) ?? { inc: 0, out: 0 };
    if (t.kind === 'income') v.inc += t.amount;
    if (t.kind === 'expense') v.out += t.amount;
    if (t.kind === 'refund') v.out -= t.amount;
    if (t.kind === 'debtOut' && t.debt?.dir === 'borrowed' && t.interest) v.out += t.interest; // only interest is spending
    months.set(m, v);
  }
  if (months.size) {
    y = section(doc, y, 'Month by month');
    y = table(doc, y, ['Month', 'Income', 'Spending', 'Kept'], [...months.entries()].map(([m, v]) => [
      new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), rs(v.inc), rs(v.out), rs(v.inc - v.out),
    ]), [1, 2, 3]);
  }

  const name = (id?: string) => o.accounts.find((a) => a.id === id)?.name ?? '';
  y = section(doc, y, `All entries (${confirmed.length})`);
  table(doc, y, ['Date', 'Details', 'Category', 'Account', 'Amount'], confirmed.map((t) => [
    day(t.date),
    t.note ? `${t.merchant}\n${t.note}` : t.merchant,
    t.kind === 'transfer' ? 'Transfer' : categoryOf(t.category).label,
    t.kind === 'transfer' ? `${name(t.accountId)} to ${name(t.toAccountId)}` : name(t.accountId),
    t.kind === 'income' || t.kind === 'refund' || t.kind === 'debtIn' ? `+${rs(t.amount)}` : t.kind === 'transfer' ? rs(t.amount) : `-${rs(t.amount)}`,
  ]), [4]);
  if (!confirmed.length) { doc.setFontSize(10); doc.setTextColor(...MUTED); doc.text('No entries yet.', 14, y + 8); }

  footer(doc, 'Expense Tracker · amounts in Indian rupees');
  await deliver(doc, o.from ? `expense-tracker-${first}-to-${last}.pdf` : `expense-tracker-statement-${o.today}.pdf`);
}

export async function exportTripPdf(t: Trip, today: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const who = (id: string) => (id === FUND ? 'Trip fund' : t.members.find((m) => m.id === id)?.name ?? 'Someone');
  const total = tripTotal(t);
  header(doc, t.name, `${day(t.start)}${t.end ? ` to ${day(t.end)}` : ''} · ${t.members.length} people · total ${rs(total)} · ${rs(Math.round(total / Math.max(1, t.members.length)))} a head`);

  let y = 42;
  if (t.fund) {
    y = section(doc, y, `Trip fund: ${rs(t.fund.perHead)} each, kept by ${who(t.fund.holder)}`);
    y = table(doc, y, ['Person', 'Put in', 'Still to put in'], t.members.map((m) => [m.name, rs(putIn(t, m.id)), rs(Math.max(0, t.fund!.perHead - putIn(t, m.id)))]).concat([['Fund', `${rs(fundCollected(t))} of ${rs(fundTarget(t))}`, `${rs(fundSpent(t))} spent, ${rs(fundLeft(t))} left`]]), [1, 2]);
  }
  y = section(doc, y, 'Who paid and who owes');
  y = table(doc, y, ['Person', t.fund ? 'Put in + paid' : 'Paid', 'Their share', 'Settled', 'Balance'], balances(t).map((b) => [
    who(b.id), rs(b.paid + b.put), rs(b.share), rs(b.sent - b.received), b.net === 0 ? 'Settled' : b.net > 0 ? `Gets back ${rs(b.net)}` : `Owes ${rs(-b.net)}`,
  ]), [1, 2, 3, 4]);

  const plan = settleUp(t);
  y = section(doc, y, plan.length ? 'To settle up' : 'Everyone is settled');
  if (plan.length) y = table(doc, y, ['From', 'To', 'Amount', 'Pay to'], plan.map((p) => [who(p.from), who(p.to), rs(p.amount), t.members.find((m) => m.id === p.to)?.upi ?? '']), [2]);
  else y += 6;

  y = section(doc, y, 'By category');
  y = table(doc, y, ['Category', 'Spent', 'Share of trip'], byCategory(t).map((c) => [tripCategory(c.id).label, rs(c.v), `${Math.round((c.v / Math.max(1, total)) * 100)}%`]), [1, 2]);

  y = section(doc, y, `All expenses (${t.expenses.length})`);
  table(doc, y, ['Date', 'What', 'Paid by', 'Split', 'Amount'], [...t.expenses].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((e) => {
    const sh = shareOf(e);
    const ids = Object.keys(sh).filter((k) => sh[k] > 0);
    return [day(e.date), e.note ? `${e.title}\n${e.note}` : e.title, who(e.paidBy), ids.length === t.members.length ? 'Everyone' : ids.map(who).join(', '), rs(e.amount)];
  }), [4]);

  if (t.settlements.length) {
    const y2 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
    table(doc, section(doc, y2, 'Payments between friends'), ['Date', 'From', 'To', 'Amount'], t.settlements.map((s) => [day(s.date), who(s.from), who(s.to), rs(s.amount)]), [3]);
  }
  footer(doc, `${t.name} · made with Expense Tracker on ${day(today)}`);
  await deliver(doc, `${t.name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'trip'}-${today}.pdf`);
}
