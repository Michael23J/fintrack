// Display formatting only. Money arrives from the API as exact strings ("45000.00");
// these functions turn them into readable text. They are NEVER used for calculations —
// all money arithmetic happens in PostgreSQL.

const moneyFormatters = new Map();

function moneyFormatter(currency) {
  if (!moneyFormatters.has(currency)) {
    moneyFormatters.set(currency, new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }));
  }
  return moneyFormatters.get(currency);
}

// "1500000.50", "UZS" -> "UZS 1,500,000.50". Modern browsers format the string
// exactly (Intl.NumberFormat v3), without converting it to a float first.
export function formatMoney(amount, currency) {
  return moneyFormatter(currency).format(amount);
}

// Same, without the currency code (for tables whose caption already names the currency).
const amountFormatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function formatAmount(amount) {
  return amountFormatter.format(amount);
}

export function isNegative(amount) {
  return String(amount).trim().startsWith('-');
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthFormatter = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthFormatter = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

// '2026-11-10' -> '10 Nov 2026' (dates are calendar days, so format them in UTC to avoid shifts)
export function formatDate(isoDate) {
  return dateFormatter.format(new Date(`${isoDate}T00:00:00Z`));
}

// '2026-11' -> 'November 2026'
export function formatMonth(yearMonth) {
  return monthFormatter.format(new Date(`${yearMonth}-01T00:00:00Z`));
}

// '2026-11' -> 'Nov 26' (chart labels)
export function formatShortMonth(yearMonth) {
  return shortMonthFormatter.format(new Date(`${yearMonth}-01T00:00:00Z`));
}

function pad(n) {
  return String(n).padStart(2, '0');
}

// The user's LOCAL date, e.g. in Tashkent just after midnight it is already the next day.
// Pages send this explicitly, so the server's UTC default for "this month" is not used.
export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function currentMonthLocal() {
  return todayLocal().slice(0, 7);
}

export function shiftMonth(yearMonth, offset) {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export const ACCOUNT_TYPE_LABELS = {
  cash: 'Cash', bank: 'Bank account', card: 'Card', savings: 'Savings', other: 'Other',
};

export const ACCOUNT_TYPE_ICONS = {
  cash: 'bi-cash-coin', bank: 'bi-bank', card: 'bi-credit-card', savings: 'bi-piggy-bank', other: 'bi-wallet2',
};

export const CURRENCIES = ['UZS', 'USD', 'EUR', 'RUB', 'GBP', 'KZT', 'KGS', 'TJS', 'TRY', 'CNY', 'KRW', 'JPY', 'AED'];
