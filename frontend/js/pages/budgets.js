/* global bootstrap */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { formatMoney, formatMonth, currentMonthLocal, shiftMonth, isNegative } from '../format.js';
import {
  el, icon, toast, confirmDialog, showLoading, showEmpty, showError, formValues, fillSelect,
  clearFormErrors, handleError, withBusy,
} from '../ui.js';

const monthInput = document.getElementById('month');
const list = document.getElementById('budgets-list');
const form = document.getElementById('budget-form');
const modalEl = document.getElementById('budget-modal');
const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

const STATUS = {
  ok: { label: 'On track', bar: 'bg-success', badge: 'text-bg-success', iconName: 'bi-check-circle' },
  warning: { label: 'Almost used', bar: 'bg-warning', badge: 'text-bg-warning', iconName: 'bi-exclamation-circle' },
  exceeded: { label: 'Over budget', bar: 'bg-danger', badge: 'text-bg-danger', iconName: 'bi-x-circle' },
};

let budgets = [];
let expenseCategories = [];
let user;

function month() {
  return monthInput.value || currentMonthLocal();
}

function setMonth(value) {
  monthInput.value = value;
  const url = new URL(window.location.href);
  if (value === currentMonthLocal()) url.searchParams.delete('month'); else url.searchParams.set('month', value);
  window.history.replaceState(null, '', url.pathname + url.search);
  load();
}

function budgetCard(b) {
  const status = STATUS[b.status];
  const width = Math.min(b.percentUsed, 100); // display only
  const bar = el('div', {
    className: `progress-bar ${status.bar}`,
    attrs: { role: 'progressbar', 'aria-valuenow': b.percentUsed, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': `${b.category.name}: ${b.percentUsed}% used` },
  });
  bar.style.width = `${width}%`; // set from JS (CSSOM) — allowed by our CSP, unlike style="" in HTML

  const over = isNegative(b.remaining);
  const remainingText = over
    ? `Over by ${formatMoney(b.remaining.replace('-', ''), b.currency)}`
    : `${formatMoney(b.remaining, b.currency)} left`;

  return el('div', { className: 'col-12 col-md-6 col-xl-4' },
    el('div', { className: 'card h-100' },
      el('div', { className: 'card-body' },
        el('div', { className: 'd-flex justify-content-between align-items-start mb-2' },
          el('h2', { className: 'h6 mb-0 fw-semibold', text: b.category.name }),
          el('span', { className: `badge budget-status ${status.badge}` }, icon(status.iconName), ` ${status.label}`)),
        el('div', { className: 'progress mb-2' }, bar),
        el('div', { className: 'd-flex justify-content-between small' },
          el('span', {}, el('span', { className: 'money fw-semibold', text: formatMoney(b.spent, b.currency) }),
            el('span', { className: 'text-secondary', text: ` of ${formatMoney(b.amountLimit, b.currency)}` })),
          el('span', { className: 'fw-semibold', text: `${b.percentUsed}%` })),
        el('div', { className: `small mt-1 ${over ? 'money-negative fw-semibold' : 'text-secondary'}`, text: remainingText })),
      el('div', { className: 'card-footer bg-white text-end' },
        el('button', { className: 'btn btn-sm btn-outline-secondary', attrs: { type: 'button', 'aria-label': `Edit ${b.category.name} budget` }, on: { click: () => openForm(b) } }, icon('bi-pencil'), ' Edit'),
        el('button', { className: 'btn btn-sm btn-outline-danger ms-1', attrs: { type: 'button', 'aria-label': `Delete ${b.category.name} budget` }, on: { click: () => remove(b) } }, icon('bi-trash'), ' Delete'))));
}

async function copyPreviousMonth() {
  const previous = shiftMonth(month(), -1);
  try {
    const { data: old } = await api.get('/budgets', { month: previous });
    if (old.length === 0) {
      toast(`There are no budgets in ${formatMonth(previous)} to copy.`, 'warning');
      return;
    }
    // The server gives every NEW budget the user's current main currency (ADR-007). A limit
    // set in another currency (the main currency was changed since) must not be copied:
    // "UZS 1,500,000" would silently become "USD 1,500,000" (defect D-05).
    const copyable = old.filter((b) => b.currency === user.baseCurrency);
    const skipped = old.length - copyable.length;
    if (copyable.length === 0) {
      toast(`Nothing copied: the ${formatMonth(previous)} budgets are not in ${user.baseCurrency}, your main currency.`, 'warning');
      return;
    }
    for (const b of copyable) {
      await api.post('/budgets', { categoryId: b.category.id, month: month(), amountLimit: b.amountLimit });
    }
    const note = skipped > 0 ? ` ${skipped} in another currency ${skipped === 1 ? 'was' : 'were'} not copied.` : '';
    toast(`${copyable.length} budget(s) copied from ${formatMonth(previous)}.${note}`);
    await load();
  } catch (error) {
    handleError(error);
    await load();
  }
}

function render() {
  if (budgets.length === 0) {
    showEmpty(list, {
      iconName: 'bi-pie-chart',
      message: `No budgets for ${formatMonth(month())} yet.`,
      action: el('div', { className: 'd-flex gap-2 justify-content-center flex-wrap' },
        el('button', { className: 'btn btn-primary', text: 'Add budget', attrs: { type: 'button' }, on: { click: () => openForm(null) } }),
        el('button', { className: 'btn btn-outline-secondary', text: 'Copy last month\'s budgets', attrs: { type: 'button' }, on: { click: copyPreviousMonth } })),
    });
    list.firstElementChild.classList.add('col-12');
    return;
  }
  list.replaceChildren(...budgets.map(budgetCard));
}

async function load() {
  // Each budget keeps the currency it was created in, even after the main currency changes,
  // so the rule is stated per budget (defect D-04: the text used to claim only the current
  // main currency counted, which was wrong for older budgets).
  document.getElementById('budget-intro').textContent = `Spending limits for ${formatMonth(month())}. `
    + `Each budget counts only expenses in its own currency; new budgets use your main currency (${user.baseCurrency}).`;
  showLoading(list, 'Loading budgets…');
  list.firstElementChild.classList.add('col-12');
  try {
    ({ data: budgets } = await api.get('/budgets', { month: month() }));
    render();
  } catch (error) {
    if (error.redirecting) return;
    showError(list, error, load);
    list.firstElementChild.classList.add('col-12');
  }
}

function openForm(budget) {
  clearFormErrors(form);
  form.reset();
  document.getElementById('budget-modal-title').textContent = budget ? `Edit budget: ${budget.category.name}` : 'Add budget';
  document.getElementById('budget-form-month').textContent = `Month: ${formatMonth(month())}`;
  document.getElementById('b-currency').textContent = budget ? budget.currency : user.baseCurrency;
  const used = new Set(budgets.map((b) => b.category.id));
  const options = budget
    ? [{ value: budget.category.id, label: budget.category.name, selected: true }]
    : expenseCategories.filter((c) => !used.has(c.id)).map((c) => ({ value: c.id, label: c.name }));
  fillSelect(form.elements.categoryId, options);
  form.elements.categoryId.disabled = Boolean(budget);
  form.elements.id.value = budget ? budget.id : '';
  form.elements.amountLimit.value = budget ? budget.amountLimit : '';
  if (!budget && options.length === 0) {
    toast('Every expense category already has a budget this month.', 'warning');
    return;
  }
  modal.show();
}

modalEl.addEventListener('shown.bs.modal', () => form.elements.amountLimit.focus());

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const values = formValues(form);
  try {
    await withBusy(form.querySelector('button[type="submit"]'), () => (values.id
      ? api.patch(`/budgets/${values.id}`, { amountLimit: values.amountLimit })
      : api.post('/budgets', { categoryId: form.elements.categoryId.value, month: month(), amountLimit: values.amountLimit })));
    modal.hide();
    toast(values.id ? 'Budget updated.' : 'Budget added.');
    await load();
  } catch (error) {
    handleError(error, { form });
  }
});

async function remove(budget) {
  const ok = await confirmDialog({
    title: 'Delete budget?',
    message: `The ${budget.category.name} budget for ${formatMonth(month())} will be deleted. Your transactions are not affected.`,
  });
  if (!ok) return;
  try {
    await api.delete(`/budgets/${budget.id}`);
    toast('Budget deleted.');
    await load();
  } catch (error) {
    handleError(error);
  }
}

document.getElementById('prev-month').addEventListener('click', () => setMonth(shiftMonth(month(), -1)));
document.getElementById('next-month').addEventListener('click', () => setMonth(shiftMonth(month(), 1)));
monthInput.addEventListener('change', () => { if (/^\d{4}-\d{2}$/.test(monthInput.value)) setMonth(monthInput.value); });
document.getElementById('add-budget').addEventListener('click', () => openForm(null));

user = await initPage('budgets');
const requested = new URLSearchParams(window.location.search).get('month');
monthInput.value = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested || '') ? requested : currentMonthLocal();
try {
  ({ data: expenseCategories } = await api.get('/categories', { type: 'expense' }));
} catch (error) {
  handleError(error);
}
await load();
