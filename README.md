# Expense Tracker 2.0

**Know what you can spend before payday.** Every card, every rupee, one calm screen.

A personal money app for India, built as an installable web app for iPhone, Android and desktop. It tells you how much is safe to spend *today*, keeps every bank account and credit card in one wallet, reminds you of bills, splits group trips with friends, and syncs across all your devices through your Google account.

[![Live](https://img.shields.io/badge/Open_the_app-expense--tracker--e4051.web.app-1747e6?style=for-the-badge)](https://expense-tracker-e4051.web.app)
![React](https://img.shields.io/badge/React_19-20232a?style=for-the-badge&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=for-the-badge&logo=typescript&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-dd2c00?style=for-the-badge&logo=firebase&logoColor=white)
![PWA](https://img.shields.io/badge/Installable_PWA-5a0fc8?style=for-the-badge&logo=pwa&logoColor=white)

<p align="center">
  <img src="docs/screenshots/desktop-sign-in.webp" alt="Expense Tracker sign-in screen on desktop" width="100%"/>
</p>

---

## What's new in 2.0

The original vanilla-JavaScript tracker (kept in [`legacy/`](legacy)) has been rebuilt from scratch.

- **Safe to spend today.** One number that tells you what you can spend now and still reach payday, after bills, EMIs and card dues.
- **Wallet of real cards.** Bank accounts, credit cards, cash and UPI apps as cards you can flick through, with live balances and card limits.
- **AI entry.** Type an expense the way you'd text it, paste a bank SMS, or snap a receipt. Gemini fills in the amount, account and category for you to check.
- **Group trips.** Start a trip like "Goa with the gang", add friends, keep a shared trip fund, split costs equally, by shares or exactly, and settle up in the fewest payments with UPI links.
- **Sync across devices.** Sign in with Google on your phone and your laptop and both show the same data. Edits merge item by item and work offline.
- **Bills and repeating entries.** Salary, rent, EMIs, SIPs and subscriptions add themselves on the right day, including Indian holidays and last-working-day salaries.
- **Advisor.** A credit-habit score, cash cushion in months, and plain-language suggestions drawn from your own entries.
- **Insights and PDF statements.** Salary-cycle or monthly views, budgets, a spending breakdown, and a full PDF statement to keep or share.
- **Feels like a native app.** Launch animation, haptics, a calm motion system, light and dark themes, custom card colours, no scrollbars, and it installs to the home screen.

---

## Screenshots

### iPhone

<p align="center">
  <img src="docs/screenshots/iphone-sign-in.webp" alt="Sign in on iPhone" width="24%"/>
  <img src="docs/screenshots/iphone-today.webp" alt="Today: safe to spend on iPhone" width="24%"/>
  <img src="docs/screenshots/iphone-accounts.webp" alt="Accounts wallet on iPhone" width="24%"/>
  <img src="docs/screenshots/iphone-ai-entry.webp" alt="AI entry on iPhone" width="24%"/>
</p>
<p align="center">
  <img src="docs/screenshots/iphone-trips.webp" alt="Group trip with a shared fund on iPhone" width="24%"/>
  <img src="docs/screenshots/iphone-advisor.webp" alt="Advisor on iPhone" width="24%"/>
  <img src="docs/screenshots/iphone-insights.webp" alt="Insights on iPhone" width="24%"/>
</p>

### Android

<p align="center">
  <img src="docs/screenshots/android-today.webp" alt="Today on Android" width="19%"/>
  <img src="docs/screenshots/android-bills.webp" alt="Bills calendar on Android" width="19%"/>
  <img src="docs/screenshots/android-trips.webp" alt="Trip fund on Android" width="19%"/>
  <img src="docs/screenshots/android-trip-balances.webp" alt="Trip settle-up on Android" width="19%"/>
  <img src="docs/screenshots/android-settings.webp" alt="Settings and card colours on Android" width="19%"/>
</p>

### Desktop

<p align="center">
  <img src="docs/screenshots/desktop-today.webp" alt="Today on desktop" width="49%"/>
  <img src="docs/screenshots/desktop-accounts.webp" alt="Accounts on desktop" width="49%"/>
</p>
<p align="center">
  <img src="docs/screenshots/desktop-trips.webp" alt="Group trip on desktop" width="49%"/>
  <img src="docs/screenshots/desktop-insights.webp" alt="Insights on desktop" width="49%"/>
</p>
<p align="center">
  <img src="docs/screenshots/desktop-bills.webp" alt="Bills on desktop" width="49%"/>
  <img src="docs/screenshots/desktop-advisor.webp" alt="Advisor on desktop" width="49%"/>
</p>

### Launch animation

<p align="center">
  <img src="docs/screenshots/launch.webp" alt="The two logo cards settling into place as the app opens" width="260"/>
</p>

Every time the app opens, the two cards from the app icon swipe out, come back, and settle into the icon's pose before the app appears.

---

## Install it

The app runs in any modern browser and installs like a native app.

| Device | How |
| --- | --- |
| **iPhone / iPad** | Open the link in **Safari**, tap **Share**, then **Add to Home Screen**. |
| **Android** | Open the link in **Chrome**, tap **⋮**, then **Install app** (or **Add to Home screen**). |
| **Desktop** | Open the link in Chrome or Edge and click the **install** icon in the address bar. |

Sign in with the same Google account everywhere and your data follows you.

---

## Features in detail

**Today**
- Safe-to-spend number for the day, what's already spent, and how the number is worked out.
- One-tap shortcuts for frequent spends (lunch, fuel, metro).
- This week's spending, runway to payday, upcoming bills, and recent entries.

**Accounts**
- Bank accounts, credit cards (limit, statement day, due day, reminders), cash and wallets.
- Search every entry by merchant, category or note.

**Bills**
- A month calendar of everything that repeats: salary, rent, EMIs, SIPs, subscriptions, card dues.
- Auto-confirm or ask first; reminders a few days before.

**Trips**
- Members with optional UPI IDs and a per-person trip fund held by one friend.
- Each expense is paid by the fund or by a person, then split equally, by shares or with exact amounts.
- Balances, fewest-payments settle-up, Pay-by-UPI links, a summary by category and day, and a shareable PDF.
- While a trip is on, the app opens on it. Trip money never mixes with your personal accounts.

**Advisor and Insights**
- Credit-habit score, on-time bills, card use, cash cushion and EMI load.
- Salary-cycle and monthly views, budgets, a category donut, and "ask about your money" in plain words.
- PDF statements for any period.

**Settings**
- Dark, light or automatic theme; nine card colours plus your own gradient; calm motion; haptics.
- Download a PDF statement, or **Start fresh** (type ERASE to confirm; erases on every device).

---

## Privacy and security

- Sign-in is Google only. Each person's data lives under their own account in Firestore, and [security rules](firestore.rules) allow only that person to read or write it.
- AI requests go through Firebase AI Logic, protected by App Check (reCAPTCHA Enterprise). No API keys are stored in the app.
- Data is also cached on the device, so the app works offline and syncs when the connection returns.

---

## Tech stack

| Area | Built with |
| --- | --- |
| App | React 19, TypeScript, Vite, Tailwind CSS v4 |
| State | Zustand, with on-device persistence |
| Motion | Motion (springs), CSS transitions, a WebGL "silk" background |
| Sign-in and sync | Firebase Authentication (Google), Cloud Firestore with offline cache |
| AI | Firebase AI Logic (Gemini) with App Check |
| PDFs | jsPDF and jsPDF-AutoTable |
| Install and offline | vite-plugin-pwa (service worker and manifest) |
| Tests | Playwright on iPhone and desktop viewports, plus two-device sync tests |
| Hosting | Firebase Hosting |

---

## Project structure

```
src/
  App.tsx              App shell, tabs, sidebar
  main.tsx             Entry point, 404 routing, starts sync
  store.ts             All app state and actions (Zustand)
  components/          UI kit, entry sheets, wallet deck, charts, launch animation
  screens/             Today, Accounts, Bills, Trips, Advisor, Insights, Settings, Login, 404
  lib/
    ledger.ts          Repeating entries, payday and safe-to-spend maths
    trips.ts           Trip splits, trip fund, balances, settle-up
    advisor.ts         Credit-habit score and suggestions
    sync.ts            Three-way merge sync with Firestore
    ai.ts              Gemini through Firebase AI Logic
    pdf.ts             Statement and trip PDFs
tests/                 Playwright tests and screenshot script
docs/screenshots/      Images used in this README
legacy/                The original 1.0 app
firestore.rules        Database security rules
```

---

## Run it locally

```bash
git clone https://github.com/hemu0409/Expense-Tracker.git
cd Expense-Tracker
npm install
npm run dev          # http://localhost:5190
```

In development the sign-in screen also offers **Look around with sample data**.

```bash
npm run build                                       # type-check and production build
npx playwright test                                 # app tests (iPhone + desktop)
npx playwright test -c playwright.sync.config.ts    # two-device sync tests
SHOTS=1 npx playwright test tests/screenshots.spec.ts --project=desktop   # refresh screenshots
firebase deploy --only hosting,firestore:rules      # deploy
```

The screenshot script saves PNGs to `docs/screenshots/`; the README uses WebP copies of them.

---

## License

© 2026 Hemanth. MIT License.
