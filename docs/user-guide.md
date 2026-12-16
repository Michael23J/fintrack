# FinTrack — User Guide

FinTrack helps you keep track of your own money: where it is, where it goes, and whether you are staying within your limits.
It only records what you enter. **It does not connect to banks or move any money.**

## 1. Getting started

1. Open FinTrack and choose **Create an account**.
2. Enter your name, email and a password (at least 8 characters, with a letter and a number), and pick your **main currency**. Budgets and dashboard totals use it.
3. You are logged in straight away and taken to **Accounts**. You also get a ready-made set of categories, such as Salary, Food & groceries and Transport.

![Login page](testing/phase5-screenshots/desktop-login.jpg)

## 2. Accounts: where your money is

An account is anywhere you keep money: cash, a card, a bank account, savings.

- **Add account:** give it a name, a type, a currency and an **opening balance** (what it held when you started tracking; it can be negative, e.g. for a credit card).
- The **balance** is always worked out as *opening balance + income − expenses*.
- **Archive** an account you no longer use. Its history stays and it disappears from forms. Use **Show archived** to see it again.
  An archived account's money is **not** included in the dashboard's *Total balance* (only active accounts are), so
  archive an account once it is empty — or restore it to count it again.
- An account with transactions **cannot be deleted**, only archived, so your history is never lost by accident.
- An account's currency cannot be changed after it has transactions.

![Accounts](testing/phase5-screenshots/desktop-accounts.jpg)

## 3. Transactions: income and expenses

- **Add transaction:** choose *Expense* or *Income*, the amount, the date, the account and a category. The description is optional.
- The list shows the newest first. Use **Search & filters** to search descriptions, filter by type, account, category, dates or amount, and sort by date or amount. Your filters stay in the page address, so you can bookmark them.
- Use the pencil to edit and the bin to delete (you are asked to confirm). On a phone these are under the **⋯** button.
- **Export CSV** (above the list) downloads every transaction that matches the current filters — all pages, not only the one on screen — as a `.csv` file for Excel or Google Sheets. One file holds at most 10,000 transactions; for more, filter by date and export in parts. If Excel shows everything in one column, open the file with *Data → From Text/CSV*.

![Transactions](testing/phase5-screenshots/desktop-transactions.jpg)

## 4. Budgets: monthly limits

- Choose a month, then **Add budget**: pick an expense category and a monthly limit in your main currency.
- Each budget shows how much you have spent, how much is left and a status:
  **On track** (below 80%), **Almost used** (80–99%), **Over budget** (100% or more).
- **Copy last month's budgets** sets up a new month in one click.
- Only expenses in your main currency count towards a budget. FinTrack does not convert currencies.

![Budgets](testing/phase5-screenshots/desktop-budgets.jpg)

## 5. Dashboard: the overview

For the selected month you see:
- **Total balance**, plus balances in other currencies listed separately (they are never added together);
- income, expenses and net for the month;
- a **spending by category** chart with exact amounts listed beside it;
- **income vs expenses** for the last 6 months (open *Show as table* for exact numbers);
- budget progress and your most recent transactions.

![Dashboard](testing/phase5-screenshots/desktop-dashboard.jpg)

## 6. Profile & settings

- Change your name or main currency. Existing budgets keep the currency they were created in.
- **Change password:** you stay logged in on this device, and other devices are logged out.
- **Categories:** add, rename or delete your own categories. A category used by transactions cannot be deleted.
- **Delete profile:** permanently deletes everything after you confirm with your password.

## 7. Using FinTrack on a phone

Every page works on a phone screen. The menu folds into the ☰ button, filters fold behind **Search & filters**, and row actions are under **⋯**.

<img src="testing/phase5-screenshots/mobile-dashboard.jpg" alt="Dashboard on a phone" width="260">

## 8. Good to know

- You are logged out automatically after **2 hours without activity**.
- After **10 wrong passwords** in 15 minutes, login is paused for a while to protect your account.
- "This month" follows your device's date and time.
- Amounts are stored exactly, to two decimal places.
