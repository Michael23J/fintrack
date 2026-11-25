/* global bootstrap */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { formatMoney, isNegative, ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ICONS, CURRENCIES } from '../format.js';
import {
  el, icon, toast, confirmDialog, rowActions, showLoading, showEmpty, showError, formValues, fillSelect,
  clearFormErrors, handleError, withBusy,
} from '../ui.js';

const list = document.getElementById('accounts-list');
const showArchived = document.getElementById('show-archived');
const form = document.getElementById('account-form');
const modalEl = document.getElementById('account-modal');
const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
const currencyHelp = document.getElementById('currency-lock-help');

let accounts = [];
let baseCurrency = 'UZS';

fillSelect(form.elements.type, Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => ({ value, label })));

function openForm(account) {
  clearFormErrors(form);
  form.reset();
  document.getElementById('account-modal-title').textContent = account ? 'Edit account' : 'Add account';
  fillSelect(form.elements.currency, CURRENCIES.map((c) => ({ value: c, label: c, selected: c === (account ? account.currency : baseCurrency) })));
  form.elements.id.value = account ? account.id : '';
  form.elements.name.value = account ? account.name : '';
  form.elements.type.value = account ? account.type : 'card';
  form.elements.openingBalance.value = account ? account.openingBalance : '0';
  const locked = Boolean(account && account.transactionCount > 0);
  form.elements.currency.disabled = locked;
  currencyHelp.classList.toggle('d-none', !locked);
  modal.show();
}

modalEl.addEventListener('shown.bs.modal', () => form.elements.name.focus());

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const values = formValues(form);
  const body = { name: values.name, type: values.type, openingBalance: values.openingBalance || '0' };
  if (!form.elements.currency.disabled) body.currency = values.currency;

  try {
    await withBusy(form.querySelector('button[type="submit"]'), () => (
      values.id ? api.patch(`/accounts/${values.id}`, body) : api.post('/accounts', body)));
    modal.hide();
    toast(values.id ? 'Account updated.' : 'Account added.');
    await load();
  } catch (error) {
    handleError(error, { form });
  }
});

async function setArchived(account, archived) {
  try {
    await api.patch(`/accounts/${account.id}`, { archived });
    toast(archived ? `"${account.name}" archived. Its history is kept.` : `"${account.name}" restored.`);
    await load();
  } catch (error) {
    handleError(error);
  }
}

async function remove(account) {
  const ok = await confirmDialog({
    title: 'Delete account?',
    message: `"${account.name}" will be permanently deleted. This cannot be undone.`,
  });
  if (!ok) return;
  try {
    await api.delete(`/accounts/${account.id}`);
    toast('Account deleted.');
    await load();
  } catch (error) {
    if (error.code === 'ACCOUNT_HAS_TRANSACTIONS') {
      toast('This account has transactions, so it cannot be deleted. Archive it instead.', 'warning');
      return;
    }
    handleError(error);
  }
}

function render() {
  if (accounts.length === 0) {
    showEmpty(list, {
      iconName: 'bi-wallet2',
      message: showArchived.checked ? 'You have no accounts yet.' : 'No active accounts. Add your first account to start tracking.',
      action: el('button', { className: 'btn btn-primary', text: 'Add account', attrs: { type: 'button' }, on: { click: () => openForm(null) } }),
    });
    return;
  }

  const rows = accounts.map((a) => el('tr', { className: a.archived ? 'text-secondary' : '' },
    el('td', {},
      el('span', { className: 'fw-semibold' }, icon(ACCOUNT_TYPE_ICONS[a.type] || 'bi-wallet2'), ' ', a.name),
      a.archived ? el('span', { className: 'badge text-bg-secondary ms-2', text: 'Archived' }) : null),
    el('td', { className: 'd-none d-md-table-cell', text: ACCOUNT_TYPE_LABELS[a.type] || a.type }),
    el('td', { className: 'd-none d-sm-table-cell', text: a.transactionCount }),
    el('td', { className: `text-end money fw-semibold${isNegative(a.balance) ? ' money-negative' : ''}`, text: formatMoney(a.balance, a.currency) }),
    el('td', { className: 'actions' }, rowActions(a.name, [
      { label: 'Edit', iconName: 'bi-pencil', onClick: () => openForm(a) },
      a.archived
        ? { label: 'Restore', iconName: 'bi-arrow-counterclockwise', onClick: () => setArchived(a, false) }
        : { label: 'Archive', iconName: 'bi-archive', onClick: () => setArchived(a, true) },
      { label: 'Delete', iconName: 'bi-trash', onClick: () => remove(a), danger: true },
    ]))));

  list.replaceChildren(el('div', { className: 'table-responsive' },
    el('table', { className: 'table table-hover align-middle mb-0' },
      el('caption', { className: 'visually-hidden', text: 'Your accounts and balances' }),
      el('thead', {}, el('tr', {},
        el('th', { text: 'Account', attrs: { scope: 'col' } }),
        el('th', { className: 'd-none d-md-table-cell', text: 'Type', attrs: { scope: 'col' } }),
        el('th', { className: 'd-none d-sm-table-cell', text: 'Transactions', attrs: { scope: 'col' } }),
        el('th', { className: 'text-end', text: 'Balance', attrs: { scope: 'col' } }),
        el('th', { className: 'text-end', attrs: { scope: 'col' } }, el('span', { className: 'visually-hidden', text: 'Actions' })))),
      el('tbody', {}, rows))));
}

async function load() {
  showLoading(list, 'Loading accounts…');
  try {
    ({ data: accounts } = await api.get('/accounts', { includeArchived: showArchived.checked ? 'true' : undefined }));
    render();
  } catch (error) {
    if (!error.redirecting) showError(list, error, load);
  }
}

document.getElementById('add-account').addEventListener('click', () => openForm(null));
showArchived.addEventListener('change', load);

const user = await initPage('accounts');
baseCurrency = user.baseCurrency;
await load();
