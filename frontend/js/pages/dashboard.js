/* global Chart */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import {
  formatMoney, formatAmount, formatMonth, formatShortMonth, formatDate, currentMonthLocal, shiftMonth, isNegative,
} from '../format.js';
import { el, icon, showLoading, showEmpty, showError, clear } from '../ui.js';

// Categorical colours in a FIXED order (checked for colour-blind separation).
// A category keeps its colour position by rank in this month's data; anything past
// the 7th category is folded into "Other" instead of inventing new colours.
const CATEGORY_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6'];
const OTHER_COLOR = '#94a3b8';
const INCOME_COLOR = '#2a78d6'; // blue/orange instead of green/red: readable with red-green colour blindness
const EXPENSE_COLOR = '#eb6834';
const MAX_SLICES = 7;

const monthInput = document.getElementById('month');
const state = document.getElementById('dashboard-state');
const content = document.getElementById('dashboard-content');
let charts = [];
let user;

Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
Chart.defaults.color = '#64748b';

// Chart.js needs plain numbers to draw. This conversion is for DRAWING ONLY;
// every amount shown as text uses the exact string from the API.
const toNumber = (amount) => Number(amount);

function month() {
  return monthInput.value || currentMonthLocal();
}

function forCurrency(list, currency) {
  return list.find((row) => row.currency === currency);
}

function otherCurrencies(list, currency, field) {
  return list.filter((row) => row.currency !== currency && toNumber(row[field]) !== 0)
    .map((row) => formatMoney(row[field], row.currency)).join(' · ');
}

function renderKpis(summary) {
  const base = summary.baseCurrency;
  const zero = '0.00';
  const balance = forCurrency(summary.balances, base);
  const totals = forCurrency(summary.monthTotals, base) || { income: zero, expenses: zero, net: zero, transactionCount: 0 };

  document.getElementById('kpi-balance').textContent = formatMoney(balance ? balance.total : zero, base);
  document.getElementById('kpi-balance').classList.toggle('money-negative', Boolean(balance && isNegative(balance.total)));
  document.getElementById('kpi-balance-sub').textContent = otherCurrencies(summary.balances, base, 'total')
    || `${balance ? balance.accountCount : 0} account(s)`;

  document.getElementById('kpi-income').textContent = formatMoney(totals.income, base);
  document.getElementById('kpi-income-sub').textContent = otherCurrencies(summary.monthTotals, base, 'income') || formatMonth(summary.month);
  document.getElementById('kpi-expenses').textContent = formatMoney(totals.expenses, base);
  document.getElementById('kpi-expenses-sub').textContent = otherCurrencies(summary.monthTotals, base, 'expenses') || formatMonth(summary.month);

  const net = document.getElementById('kpi-net');
  net.textContent = formatMoney(totals.net, base);
  net.classList.toggle('money-negative', isNegative(totals.net));
  net.classList.toggle('money-income', !isNegative(totals.net) && toNumber(totals.net) > 0);
  document.getElementById('kpi-net-sub').textContent = `${totals.transactionCount} transaction(s)`;
}

function renderCategoryChart(summary, analytics) {
  const area = document.getElementById('category-chart-area');
  const items = analytics.spendingByCategory.items;
  document.getElementById('category-chart-title').textContent = `Spending by category · ${formatMonth(summary.month)}`;
  if (items.length === 0) {
    showEmpty(area, { iconName: 'bi-pie-chart', message: `No ${summary.baseCurrency} expenses in ${formatMonth(summary.month)}.` });
    return;
  }

  const slices = items.slice(0, MAX_SLICES).map((item, i) => ({ label: item.name, total: item.total, color: CATEGORY_COLORS[i] }));
  const rest = items.slice(MAX_SLICES);
  if (rest.length > 0) {
    // Sum of the folded categories is for drawing the slice only; its text label says how many were folded.
    slices.push({ label: `Other (${rest.length})`, total: String(rest.reduce((s, r) => s + toNumber(r.total), 0)), color: OTHER_COLOR, approximate: true });
  }
  const grand = slices.reduce((s, x) => s + toNumber(x.total), 0);

  const canvas = el('canvas', { attrs: { role: 'img', 'aria-label': `Doughnut chart of spending by category; the list next to it gives the exact values.` } });
  // The list is the legend AND the accessible data table: name, exact amount, share.
  const legend = el('ul', { className: 'list-unstyled small mb-0' }, slices.map((s) => {
    const swatch = el('span', { className: 'd-inline-block rounded-circle me-2 flex-shrink-0', attrs: { 'aria-hidden': 'true' } });
    swatch.style.width = '0.7rem';
    swatch.style.height = '0.7rem';
    swatch.style.backgroundColor = s.color;
    return el('li', { className: 'd-flex align-items-center justify-content-between py-1 border-bottom' },
      el('span', { className: 'd-flex align-items-center text-truncate me-2' }, swatch, el('span', { className: 'text-truncate', text: s.label })),
      el('span', { className: 'text-nowrap' },
        el('span', { className: 'money fw-semibold', text: s.approximate ? `≈ ${formatMoney(Number(s.total).toFixed(2), summary.baseCurrency)}` : formatMoney(s.total, summary.baseCurrency) }),
        el('span', { className: 'text-secondary ms-2', text: `${Math.round((toNumber(s.total) / grand) * 100)}%` })));
  }));

  const box = el('div', { className: 'chart-box' }, canvas);
  box.classList.add('mb-3');
  clear(area).append(box, legend);

  charts.push(new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: slices.map((s) => s.label),
      datasets: [{ data: slices.map((s) => toNumber(s.total)), backgroundColor: slices.map((s) => s.color), borderColor: '#ffffff', borderWidth: 2 }],
    },
    options: {
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: { display: false }, // the list above is the legend
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatMoney(String(ctx.raw), summary.baseCurrency)}` } },
      },
    },
  }));
}

function renderTrendChart(analytics) {
  const { monthlyTrend, currency } = analytics;
  document.getElementById('trend-chart-title').textContent = `Income vs expenses (${currency}), last ${monthlyTrend.length} months`;

  charts.push(new Chart(document.getElementById('trend-chart'), {
    type: 'bar',
    data: {
      labels: monthlyTrend.map((m) => formatShortMonth(m.month)),
      datasets: [
        { label: 'Income', data: monthlyTrend.map((m) => toNumber(m.income)), backgroundColor: INCOME_COLOR, borderRadius: 4, maxBarThickness: 28 },
        { label: 'Expenses', data: monthlyTrend.map((m) => toNumber(m.expenses)), backgroundColor: EXPENSE_COLOR, borderRadius: 4, maxBarThickness: 28 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, grid: { color: '#e2e8f0' }, ticks: { callback: (v) => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(v) } },
      },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { boxWidth: 12, boxHeight: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${formatMoney(String(ctx.raw), currency)}` } },
      },
    },
  }));

  // Same data as an accessible table (for screen readers and for exact values).
  const table = el('table', { className: 'table table-sm mb-0' },
    el('caption', { text: `Monthly income and expenses in ${currency}`, attrs: { id: 'trend-table-caption' } }),
    el('thead', {}, el('tr', {},
      el('th', { text: 'Month', attrs: { scope: 'col' } }),
      el('th', { className: 'text-end', text: 'Income', attrs: { scope: 'col' } }),
      el('th', { className: 'text-end', text: 'Expenses', attrs: { scope: 'col' } }))),
    el('tbody', {}, monthlyTrend.map((m) => el('tr', {},
      el('th', { className: 'text-nowrap', text: formatShortMonth(m.month), attrs: { scope: 'row' } }),
      el('td', { className: 'text-end money', text: formatAmount(m.income) }),
      el('td', { className: 'text-end money', text: formatAmount(m.expenses) })))));
  clear(document.getElementById('trend-table')).append(table);
}

function renderBudgets(summary) {
  const area = document.getElementById('budget-summary');
  const { items } = summary.budgets;
  if (items.length === 0) {
    showEmpty(area, {
      iconName: 'bi-pie-chart',
      message: `No budgets for ${formatMonth(summary.month)}.`,
      action: el('a', { className: 'btn btn-sm btn-outline-primary', text: 'Set a budget', attrs: { href: `/budgets?month=${summary.month}` } }),
    });
    return;
  }
  const colors = { ok: 'bg-success', warning: 'bg-warning', exceeded: 'bg-danger' };
  const labels = { ok: 'On track', warning: 'Almost used', exceeded: 'Over budget' };
  const headline = el('p', { className: 'small text-secondary mb-3' },
    `${summary.budgets.ok} on track · ${summary.budgets.warning} almost used · ${summary.budgets.exceeded} over budget`);
  const rows = items.map((b) => {
    const bar = el('div', {
      className: `progress-bar ${colors[b.status]}`,
      attrs: { role: 'progressbar', 'aria-valuenow': b.percentUsed, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': `${b.category.name} ${b.percentUsed}% used` },
    });
    bar.style.width = `${Math.min(b.percentUsed, 100)}%`;
    return el('div', { className: 'mb-3' },
      el('div', { className: 'd-flex justify-content-between small mb-1' },
        el('span', { className: 'fw-semibold', text: b.category.name }),
        el('span', { className: b.status === 'exceeded' ? 'money-negative fw-semibold' : 'text-secondary', text: `${b.percentUsed}% · ${labels[b.status]}` })),
      el('div', { className: 'progress' }, bar),
      el('div', { className: 'small text-secondary mt-1', text: `${formatMoney(b.spent, b.currency)} of ${formatMoney(b.amountLimit, b.currency)}` }));
  });
  clear(area).append(headline, ...rows);
}

function renderRecent(summary) {
  const area = document.getElementById('recent-transactions');
  if (summary.recentTransactions.length === 0) {
    showEmpty(area, {
      iconName: 'bi-receipt',
      message: 'No transactions yet.',
      action: el('a', { className: 'btn btn-sm btn-outline-primary', text: 'Add a transaction', attrs: { href: '/transactions' } }),
    });
    return;
  }
  clear(area).append(el('ul', { className: 'list-group list-group-flush' }, summary.recentTransactions.map((tx) => el('li', { className: 'list-group-item d-flex justify-content-between align-items-center' },
    el('div', { className: 'me-2 text-truncate' },
      el('div', { className: 'fw-semibold text-truncate', text: tx.description || tx.category.name }),
      el('div', { className: 'small text-secondary', text: `${formatDate(tx.occurredOn)} · ${tx.category.name} · ${tx.account.name}` })),
    el('span', {
      className: `money fw-semibold ${tx.type === 'income' ? 'money-income' : 'money-expense'}`,
      text: `${tx.type === 'income' ? '+' : '−'} ${formatMoney(tx.amount, tx.currency)}`,
    })))));
}

async function load() {
  for (const chart of charts) chart.destroy();
  charts = [];
  content.classList.add('d-none');
  showLoading(state, 'Loading your dashboard…');
  try {
    const [{ data: summary }, { data: analytics }] = await Promise.all([
      api.get('/dashboard/summary', { month: month() }),
      api.get('/dashboard/analytics', { month: month(), months: 6 }),
    ]);

    if (summary.balances.length === 0 && summary.recentTransactions.length === 0) {
      showEmpty(state, {
        iconName: 'bi-wallet2',
        message: 'Welcome! Add your first account, then record income and expenses to see your dashboard.',
        action: el('a', { className: 'btn btn-primary', attrs: { href: '/accounts' } }, icon('bi-plus-lg'), ' Add an account'),
      });
      return;
    }

    clear(state);
    content.classList.remove('d-none');
    renderKpis(summary);
    renderCategoryChart(summary, analytics);
    renderTrendChart(analytics);
    renderBudgets(summary);
    renderRecent(summary);
  } catch (error) {
    if (!error.redirecting) showError(state, error, load);
  }
}

function setMonth(value) {
  monthInput.value = value;
  load();
}

document.getElementById('prev-month').addEventListener('click', () => setMonth(shiftMonth(month(), -1)));
document.getElementById('next-month').addEventListener('click', () => setMonth(shiftMonth(month(), 1)));
monthInput.addEventListener('change', () => { if (/^\d{4}-\d{2}$/.test(monthInput.value)) load(); });

user = await initPage('dashboard');
document.getElementById('greeting').textContent = `Hello, ${user.fullName}. All totals are in your main currency (${user.baseCurrency}) unless shown separately.`;
monthInput.value = currentMonthLocal();
await load();
