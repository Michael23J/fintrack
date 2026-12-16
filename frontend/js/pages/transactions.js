/* global bootstrap */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { formatMoney, formatDate, todayLocal } from '../format.js';
import {
  el, icon, toast, confirmDialog, rowActions, showLoading, showEmpty, showError, formValues, fillSelect,
  clearFormErrors, handleError, withBusy, showFormErrors, saveFile,
} from '../ui.js';

const filterForm = document.getElementById('filters');
const list = document.getElementById('transactions-list');
const summary = document.getElementById('result-summary');
const pagination = document.getElementById('pagination');
const pageSize = document.getElementById('page-size');
const exportButton = document.getElementById('export-csv');
const form = document.getElementById('transaction-form');
const modalEl = document.getElementById('transaction-modal');
const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

const FILTER_FIELDS = ['search', 'type', 'accountId', 'categoryId', 'from', 'to', 'minAmount', 'maxAmount'];
let accounts = [];
let categories = [];
let page = 1;
let baseCurrency = 'UZS';

// ----- Filters live in the URL, so a filtered view survives reload and can be bookmarked ---

function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  for (const field of FILTER_FIELDS) filterForm.elements[field].value = params.get(field) || '';
  const sort = params.get('sort') || 'date';
  const order = params.get('order') || 'desc';
  filterForm.elements.sortOrder.value = `${sort}:${order}`;
  if (!filterForm.elements.sortOrder.value) filterForm.elements.sortOrder.value = 'date:desc';
  page = Number(params.get('page')) || 1;
  const limit = params.get('limit');
  if (limit && [...pageSize.options].some((o) => o.value === limit)) pageSize.value = limit;
}

function currentQuery() {
  const values = formValues(filterForm);
  const [sort, order] = values.sortOrder.split(':');
  const query = { page, limit: pageSize.value, sort, order };
  for (const field of FILTER_FIELDS) if (values[field]) query[field] = values[field];
  return query;
}

function writeUrlState(query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const isDefault = (key === 'page' && value === 1) || (key === 'limit' && value === '20')
      || (key === 'sort' && value === 'date') || (key === 'order' && value === 'desc');
    if (!isDefault) params.set(key, value);
  }
  const qs = params.toString();
  window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
}

// ----- Rendering ---------------------------------------------------------------------------

function signedAmount(tx) {
  const sign = tx.type === 'income' ? '+' : '−';
  // Keep the sign glued to the currency code (  = no-break space) and allow the only line
  // break between the code and the number, which Intl joins with a no-break space. Wrapping only
  // happens on the smallest phones (app.css, max-width 359.98px): "− UZS" / "330,000.00".
  const money = formatMoney(tx.amount, tx.currency).replace(' ', ' ');
  return el('span', { className: `money fw-semibold ${tx.type === 'income' ? 'money-income' : 'money-expense'}` },
    `${sign} ${money}`);
}

function renderRows(items) {
  const rows = items.map((tx) => {
    const label = tx.description || tx.category.name;
    return el('tr', {},
      el('td', { className: 'text-nowrap d-none d-sm-table-cell', text: formatDate(tx.occurredOn) }),
      el('td', {},
        // No description? Use the category as the title (shorter rows, still meaningful).
        el('div', { className: 'text-break fw-semibold', text: label }),
        el('div', { className: 'small text-secondary d-md-none' },
          el('span', { className: 'd-sm-none', text: `${formatDate(tx.occurredOn)} · ` }),
          tx.description ? `${tx.category.name} · ${tx.account.name}` : tx.account.name)),
      el('td', { className: 'd-none d-md-table-cell' },
        el('span', { className: 'badge rounded-pill text-bg-light border', text: tx.category.name })),
      el('td', { className: 'd-none d-md-table-cell', text: tx.account.name }),
      el('td', { className: 'text-end' }, signedAmount(tx)),
      el('td', { className: 'actions' }, rowActions(label, [
        { label: 'Edit', iconName: 'bi-pencil', onClick: () => openForm(tx) },
        { label: 'Delete', iconName: 'bi-trash', onClick: () => remove(tx), danger: true },
      ])));
  });

  list.replaceChildren(el('div', { className: 'table-responsive' },
    el('table', { className: 'table table-hover align-middle mb-0' },
      el('caption', { className: 'visually-hidden', text: 'Transactions matching the current filters' }),
      el('thead', {}, el('tr', {},
        el('th', { className: 'd-none d-sm-table-cell', text: 'Date', attrs: { scope: 'col' } }),
        el('th', { text: 'Description', attrs: { scope: 'col' } }),
        el('th', { className: 'd-none d-md-table-cell', text: 'Category', attrs: { scope: 'col' } }),
        el('th', { className: 'd-none d-md-table-cell', text: 'Account', attrs: { scope: 'col' } }),
        el('th', { className: 'text-end', text: 'Amount', attrs: { scope: 'col' } }),
        el('th', { attrs: { scope: 'col' } }, el('span', { className: 'visually-hidden', text: 'Actions' })))),
      el('tbody', {}, rows))));
}

// label: visible text, or { iconName } for an icon-only button (the icon is aria-hidden,
// so the accessible name comes only from aria-label — no visible/spoken mismatch).
function pageButton(label, targetPage, { disabled = false, active = false, ariaLabel } = {}) {
  const content = typeof label === 'string' ? label : icon(label.iconName);
  return el('li', { className: `page-item${disabled ? ' disabled' : ''}${active ? ' active' : ''}` },
    el('button', {
      className: 'page-link',
      attrs: { type: 'button', 'aria-label': ariaLabel || `Page ${targetPage}`, 'aria-current': active ? 'page' : false, disabled },
      on: { click: () => { page = targetPage; load(); } },
    }, content));
}

function renderPagination({ page: current, totalPages }) {
  pagination.replaceChildren();
  if (totalPages <= 1) return;
  pagination.append(pageButton({ iconName: 'bi-chevron-left' }, current - 1, { disabled: current === 1, ariaLabel: 'Previous page' }));
  const start = Math.max(1, Math.min(current - 2, totalPages - 4));
  const end = Math.min(totalPages, start + 4);
  for (let p = start; p <= end; p += 1) pagination.append(pageButton(String(p), p, { active: p === current }));
  pagination.append(pageButton({ iconName: 'bi-chevron-right' }, current + 1, { disabled: current === totalPages, ariaLabel: 'Next page' }));
}

async function load() {
  const query = currentQuery();
  writeUrlState(query);
  showLoading(list, 'Loading transactions…');
  summary.textContent = '';
  exportButton.disabled = true;
  clearFormErrors(filterForm);
  try {
    const { data, meta } = await api.get('/transactions', query);
    if (meta.total > 0 && data.length === 0 && page > 1) { // e.g. last item on the last page was deleted
      page = meta.totalPages;
      await load();
      return;
    }
    exportButton.disabled = meta.total === 0; // nothing to export
    const first = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
    summary.textContent = `Showing ${first}–${first + data.length - (data.length ? 1 : 0)} of ${meta.total}`;
    if (data.length === 0) {
      const filtered = FILTER_FIELDS.some((f) => query[f]);
      showEmpty(list, {
        iconName: filtered ? 'bi-funnel' : 'bi-receipt',
        message: filtered ? 'No transactions match these filters.' : 'No transactions yet. Record your first income or expense.',
        action: filtered
          ? el('button', { className: 'btn btn-outline-secondary', text: 'Clear filters', attrs: { type: 'button' }, on: { click: resetFilters } })
          : el('button', { className: 'btn btn-primary', text: 'Add transaction', attrs: { type: 'button' }, on: { click: () => openForm(null) } }),
      });
    } else {
      renderRows(data);
    }
    renderPagination(meta);
  } catch (error) {
    if (error.redirecting) return;
    if (error.status === 400) {
      showFormErrors(filterForm, error); // invalid filter, e.g. "from" after "to"
      showEmpty(list, { iconName: 'bi-funnel', message: 'Please fix the filters above.' });
      return;
    }
    showError(list, error, load);
  }
}

function resetFilters() {
  filterForm.reset();
  page = 1;
  load();
}

// Same filters and order as the list on screen, but every page (no page/limit).
async function exportCsv() {
  const query = currentQuery();
  delete query.page;
  delete query.limit;
  try {
    const { blob, fileName } = await withBusy(exportButton, () => api.download('/transactions/export', query));
    saveFile(blob, fileName);
    toast('CSV file downloaded.');
  } catch (error) {
    handleError(error);
  }
}

// ----- Add / edit / delete -------------------------------------------------------------

function selectedType() {
  return form.elements.txType.value;
}

function refreshCategoryOptions(selectedId) {
  const type = selectedType();
  fillSelect(form.elements.categoryId, categories
    .filter((c) => c.type === type)
    .map((c) => ({ value: c.id, label: c.name, selected: String(c.id) === String(selectedId) })));
}

function openForm(tx) {
  clearFormErrors(form);
  form.reset();
  document.getElementById('transaction-modal-title').textContent = tx ? 'Edit transaction' : 'Add transaction';
  const activeAccounts = accounts.filter((a) => !a.archived || (tx && a.id === tx.account.id));
  document.getElementById('no-accounts-hint').classList.toggle('d-none', activeAccounts.length > 0);
  // Without an account nothing can be saved, so don't offer a Save button that can only fail (D-06).
  form.querySelector('button[type=submit]').disabled = activeAccounts.length === 0;
  // New transaction: preselect an account in the user's main currency, so amounts typed
  // in UZS don't silently land in a USD account just because it comes first alphabetically.
  const defaultAccount = activeAccounts.find((a) => a.currency === baseCurrency) || activeAccounts[0];
  fillSelect(form.elements.accountId, activeAccounts.map((a) => ({
    value: a.id, label: `${a.name} (${a.currency})`, selected: tx ? a.id === tx.account.id : a === defaultAccount,
  })));
  form.elements.txType.value = tx ? tx.type : 'expense';
  refreshCategoryOptions(tx ? tx.category.id : null);
  form.elements.id.value = tx ? tx.id : '';
  form.elements.amount.value = tx ? tx.amount : '';
  form.elements.occurredOn.value = tx ? tx.occurredOn : todayLocal();
  form.elements.description.value = tx && tx.description ? tx.description : '';
  modal.show();
}

modalEl.addEventListener('shown.bs.modal', () => form.elements.amount.focus());
for (const radio of form.querySelectorAll('input[name="txType"]')) radio.addEventListener('change', () => refreshCategoryOptions(null));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const values = formValues(form);
  const body = {
    accountId: values.accountId,
    categoryId: values.categoryId,
    amount: values.amount,
    occurredOn: values.occurredOn,
    description: values.description || null,
  };
  try {
    await withBusy(form.querySelector('button[type="submit"]'), () => (
      values.id ? api.patch(`/transactions/${values.id}`, body) : api.post('/transactions', body)));
    modal.hide();
    toast(values.id ? 'Transaction updated.' : 'Transaction added.');
    await load();
  } catch (error) {
    handleError(error, { form });
  }
});

async function remove(tx) {
  const ok = await confirmDialog({
    title: 'Delete transaction?',
    message: `${tx.type === 'income' ? 'Income' : 'Expense'} of ${formatMoney(tx.amount, tx.currency)} on ${formatDate(tx.occurredOn)} will be deleted. This cannot be undone.`,
  });
  if (!ok) return;
  try {
    await api.delete(`/transactions/${tx.id}`);
    toast('Transaction deleted.');
    await load();
  } catch (error) {
    handleError(error);
  }
}

// ----- Start -----------------------------------------------------------------------------

filterForm.addEventListener('submit', (event) => { event.preventDefault(); page = 1; load(); });
document.getElementById('reset-filters').addEventListener('click', resetFilters);
pageSize.addEventListener('change', () => { page = 1; load(); });
exportButton.addEventListener('click', exportCsv);
document.getElementById('add-transaction').addEventListener('click', () => openForm(null));

({ baseCurrency } = await initPage('transactions'));
try {
  [{ data: accounts }, { data: categories }] = await Promise.all([
    api.get('/accounts', { includeArchived: 'true' }),
    api.get('/categories'),
  ]);
} catch (error) {
  handleError(error);
}
fillSelect(filterForm.elements.accountId, accounts.map((a) => ({ value: a.id, label: a.name })), { placeholder: 'All accounts' });
fillSelect(filterForm.elements.categoryId, categories.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` })), { placeholder: 'All categories' });
readUrlState();
await load();
