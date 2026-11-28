# FinTrack — Product Specification (Phase 1)

**Version:** 0.1 · **Date:** 2026-11-23

## 1. Problem definition

People who hold money in several places (cash, a debit card, a savings account, sometimes in more than one currency) find it hard to answer three simple questions:

1. *How much do I have right now?*
2. *Where did my money go this month?*
3. *Am I staying within the limits I set for myself?*

Banking apps answer these only for one bank at a time, and spreadsheets require manual formulas and discipline.
**FinTrack** is a web application where a registered user records their own accounts and transactions, groups spending into categories, sets monthly budgets, and sees the results on a dashboard.

## 2. What FinTrack is NOT

- It is **not** a bank, wallet, or payment system. It never moves real money.
- It does **not** connect to real bank accounts or banking APIs.
- It does **not** convert currencies or fetch exchange rates.
- It does **not** give financial advice.

Every balance in FinTrack is simply the result of what the user typed in.

## 3. Users and roles

| Role | Description |
|---|---|
| Visitor | Not logged in. Can only see login and registration pages. |
| Registered user | Can manage **only their own** data. |

There is no admin role. This is a deliberate scope decision: an admin role would add a second authorisation model that the requirements do not ask for. (Discuss as a limitation/future work.)

## 4. Core concepts (domain glossary)

| Term | Meaning |
|---|---|
| **Account** | A place where the user keeps money, e.g. "Cash", "Uzcard", "Savings". Has a type, a currency and an opening balance. |
| **Transaction** | One income or expense entry on one account, on one date, with a positive amount and a category. |
| **Category** | A label such as "Food" or "Salary". Each category is either an income or an expense category. |
| **Budget** | A spending limit for one expense category for one calendar month, in the user's base currency. |
| **Balance** | Opening balance + all income − all expenses for that account (calculated, not stored). |
| **Base currency** | The user's main currency (profile setting). Budgets and the dashboard headline use it. |

## 5. User stories with acceptance criteria

### Authentication
- **US-01 Register.** As a visitor I can create an account with name, email and password.
  - Email must be unique (case-insensitive) → otherwise `409 Conflict`.
  - Password: minimum 8 characters, at least one letter and one number.
  - On success I am logged in and taken to the dashboard; default categories are created for me.
- **US-02 Log in.** As a visitor I can log in with email + password.
  - Wrong email *or* wrong password gives the same message: "Invalid email or password".
  - Repeated failures are rate-limited (`429`).
- **US-03 Log out.** As a user I can log out; afterwards my old cookie no longer works.

### Accounts
- **US-04** I can create an account with name, type (`cash`, `bank`, `card`, `savings`, `other`), currency (ISO code, e.g. `UZS`, `USD`) and opening balance.
- **US-05** I can see all my accounts with their **current balance**.
- **US-06** I can rename an account or archive it. Currency cannot be changed once transactions exist (it would silently change the meaning of past amounts).
- **US-07** I can delete an account only if it has no transactions; otherwise I am told to archive it instead. *(Final deletion rule confirmed in Phase 2.)*

### Transactions
- **US-08** I can record an income or expense: account, category, amount (> 0), date, optional description.
  - The category's type must match the transaction type (no "Salary" expense).
  - Date cannot be invalid; future dates are allowed only up to a set limit (decision in Phase 2).
- **US-09** I can edit and delete my transactions (delete asks for confirmation).
- **US-10** I can search by description, filter by account / category / type / date range / amount range, sort by date or amount, and page through results (default 20 per page).

### Categories
- **US-11** I get a default set of categories when I register (e.g. Salary, Food, Transport, Rent, Utilities, Entertainment, Health, Education, Other).
- **US-12** I can add, rename and delete my own categories. A category in use cannot be deleted.

### Budgets
- **US-13** I can set a monthly limit for an expense category (e.g. Food, Dec 2026, 1 500 000 UZS).
- **US-14** I see, for each budget: limit, spent so far, remaining, % used, and a warning colour at ≥ 80 % and ≥ 100 %.
- **US-15** Only one budget per category per month.

### Dashboard & analytics
- **US-16** Dashboard shows: total balance per currency, this month's income, expenses and net, top spending categories, budget status, and recent transactions.
- **US-17** Charts: spending by category (this month), income vs expenses for the last 6 months, budget usage.

### Profile & settings
- **US-18** I can change my name and base currency.
- **US-19** I can change my password (must enter the current one).
- **US-20** *(Should)* I can delete my own FinTrack account and all my data, after confirmation.

## 6. MoSCoW scope

| Must | Should | Could | Won't (this version) |
|---|---|---|---|
| US-01 … US-19 | US-20 account deletion, audit log of security events, health endpoint | CSV export, dark mode | Transfers between accounts, recurring transactions, currency conversion, bank integration, admin role, email verification, password reset by email |

The "Won't" column is not weakness — it is scope control. Each item becomes a *Future work* point in the report.

## 7. Non-functional requirements

| Area | Target |
|---|---|
| Security | OWASP-style basics: hashed passwords, parameterised SQL, secure cookies, security headers, rate limiting, no cross-user access |
| Correctness of money | Exact decimal arithmetic (`NUMERIC` in DB; amounts handled as strings in JSON) |
| Usability | Works on a 375px phone and a desktop; every form has labels and clear error messages |
| Maintainability | Layered structure; no file over ~250 lines where avoidable; consistent naming |
| Performance | Measured, not claimed. Pagination prevents unbounded responses. Indexes for the main queries. |
| Availability | Limited by Render free tier (spin-down after 15 min idle) — documented honestly |

## 8. Restrictions and constraints identified

**From the instruction document:**
1. **Fixed stack:** Node.js, Express, PostgreSQL with `pg`, HTML/CSS/JS, Bootstrap 5, Fetch API, Chart.js. No React, no ORM-based replacement for `pg`, no MongoDB.
2. **Not a real banking system** — must never claim to move money.
3. **Integrity rules:** no fabricated test results, screenshots, network captures, deployment status, Git history, references, user feedback or performance figures.
4. **Report:** 2,000–2,500 words, 8 sections, real references, AI-use acknowledgement per university rules.
5. **Process:** phases in order; no uncontrolled "build everything" step; confirm before destructive operations.
6. **Networking evidence** must come from the *deployed* app.

**From the hosting platform (Render, checked 2026-11-23):**
- Free web services spin down after 15 minutes without traffic; the first request afterwards is slow (cold start).
- Free Render Postgres databases expire 30 days after creation, with a 14-day grace period before deletion.
  → **Plan:** create the production database close to the submission/demo date, or budget for a paid instance; keep the migration + seed scripts so the DB can be recreated in minutes.
  → **Resolved 2026-11-28 (ADR-011):** the live database moved to Neon's free plan, which does not expire.
- The filesystem of a web service is ephemeral → nothing important may be stored on disk (sessions go in PostgreSQL).

**Open items (cannot be decided without the official brief):**
- Exact submission format (zip, GitHub link, video demo?).
- Whether a live deployment must stay online until marking finishes (affects the 30-day DB expiry risk).
- Referencing style (Coventry normally uses Harvard — confirm).
