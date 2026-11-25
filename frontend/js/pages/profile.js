/* global bootstrap */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { CURRENCIES } from '../format.js';
import {
  el, icon, toast, confirmDialog, showLoading, showEmpty, showError, formValues, fillSelect,
  clearFormErrors, showFormErrors, handleError, withBusy,
} from '../ui.js';

const profileForm = document.getElementById('profile-form');
const passwordForm = document.getElementById('password-form');
const deleteForm = document.getElementById('delete-form');
const categoryForm = document.getElementById('category-form');
const categoryList = document.getElementById('category-list');
const renameForm = document.getElementById('rename-form');
const renameModalEl = document.getElementById('rename-modal');
const renameModal = bootstrap.Modal.getOrCreateInstance(renameModalEl);

function submitButton(form) {
  return form.querySelector('button[type="submit"]');
}

// ----- Profile -----------------------------------------------------------------------------

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(profileForm);
  const { fullName, baseCurrency } = formValues(profileForm);
  try {
    const { data: user } = await withBusy(submitButton(profileForm), () => api.patch('/users/me', { fullName, baseCurrency }));
    toast('Profile saved.');
    // Update the name in the navbar without reloading the page.
    const toggle = document.querySelector('.ft-navbar .dropdown-toggle');
    if (toggle) toggle.replaceChildren(icon('bi-person-circle'), ` ${user.fullName}`);
  } catch (error) {
    handleError(error, { form: profileForm });
  }
});

// ----- Password ----------------------------------------------------------------------------

passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(passwordForm);
  const currentPassword = passwordForm.elements.currentPassword.value;
  const newPassword = passwordForm.elements.newPassword.value;
  if (newPassword !== passwordForm.elements.confirmPassword.value) {
    showFormErrors(passwordForm, {
      message: 'Please fix the highlighted field.',
      details: [{ field: 'confirmPassword', message: 'Passwords do not match.' }],
    });
    return;
  }
  try {
    await withBusy(submitButton(passwordForm), () => api.put('/users/me/password', { currentPassword, newPassword }));
    passwordForm.reset();
    toast('Password changed. Other devices have been logged out.');
  } catch (error) {
    if (error.code === 'WRONG_PASSWORD') {
      showFormErrors(passwordForm, {
        message: error.message,
        details: [{ field: 'currentPassword', message: 'Incorrect password.' }],
      });
      return;
    }
    handleError(error, { form: passwordForm });
  }
});

// ----- Delete profile ------------------------------------------------------------------------

deleteForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(deleteForm);
  const password = deleteForm.elements.password.value;
  if (!password) {
    showFormErrors(deleteForm, { message: 'Enter your password to confirm.', details: [] });
    return;
  }
  const ok = await confirmDialog({
    title: 'Delete your FinTrack profile?',
    message: 'All your accounts, transactions, categories and budgets will be permanently deleted. This cannot be undone.',
    confirmText: 'Delete everything',
  });
  if (!ok) return;
  try {
    await withBusy(submitButton(deleteForm), () => api.delete('/users/me', { password }));
    window.location.assign('/register');
  } catch (error) {
    if (error.code === 'WRONG_PASSWORD') {
      showFormErrors(deleteForm, { message: error.message, details: [{ field: 'password', message: 'Incorrect password.' }] });
      return;
    }
    handleError(error, { form: deleteForm });
  }
});

// ----- Categories --------------------------------------------------------------------------

function categoryGroup(title, items) {
  return el('div', { className: 'mb-3' },
    el('h3', { className: 'small text-uppercase text-secondary fw-semibold mb-2', text: `${title} (${items.length})` }),
    el('ul', { className: 'list-group' }, items.map((c) => el('li', { className: 'list-group-item d-flex justify-content-between align-items-center' },
      el('span', {},
        el('span', { text: c.name }),
        el('span', { className: 'small text-secondary ms-2', text: c.transactionCount === 1 ? '1 transaction' : `${c.transactionCount} transactions` })),
      el('span', { className: 'text-nowrap' },
        el('button', {
          className: 'btn btn-sm btn-outline-secondary', attrs: { type: 'button', 'aria-label': `Rename ${c.name}`, title: 'Rename' }, on: { click: () => openRename(c) },
        }, icon('bi-pencil')),
        el('button', {
          className: 'btn btn-sm btn-outline-danger ms-1',
          attrs: { type: 'button', 'aria-label': `Delete ${c.name}`, title: c.transactionCount > 0 ? 'In use — cannot delete' : 'Delete', disabled: c.transactionCount > 0 },
          on: { click: () => removeCategory(c) },
        }, icon('bi-trash')))))));
}

async function loadCategories() {
  showLoading(categoryList, 'Loading categories…');
  try {
    const { data } = await api.get('/categories');
    if (data.length === 0) {
      showEmpty(categoryList, { iconName: 'bi-tags', message: 'No categories yet.' });
      return;
    }
    categoryList.replaceChildren(
      categoryGroup('Expense', data.filter((c) => c.type === 'expense')),
      categoryGroup('Income', data.filter((c) => c.type === 'income')),
    );
  } catch (error) {
    if (!error.redirecting) showError(categoryList, error, loadCategories);
  }
}

categoryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(categoryForm);
  const { name, type } = formValues(categoryForm);
  try {
    await withBusy(submitButton(categoryForm), () => api.post('/categories', { name, type }));
    categoryForm.elements.name.value = '';
    toast(`Category "${name}" added.`);
    await loadCategories();
  } catch (error) {
    handleError(error, { form: categoryForm });
  }
});

function openRename(category) {
  clearFormErrors(renameForm);
  renameForm.elements.id.value = category.id;
  renameForm.elements.name.value = category.name;
  renameModal.show();
}

renameModalEl.addEventListener('shown.bs.modal', () => renameForm.elements.name.select());

renameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(renameForm);
  const { id, name } = formValues(renameForm);
  try {
    await withBusy(submitButton(renameForm), () => api.patch(`/categories/${id}`, { name }));
    renameModal.hide();
    toast('Category renamed.');
    await loadCategories();
  } catch (error) {
    handleError(error, { form: renameForm });
  }
});

async function removeCategory(category) {
  const ok = await confirmDialog({
    title: 'Delete category?',
    message: `"${category.name}" will be deleted, together with any budgets set for it.`,
  });
  if (!ok) return;
  try {
    await api.delete(`/categories/${category.id}`);
    toast('Category deleted.');
  } catch (error) {
    handleError(error); // e.g. CATEGORY_IN_USE if a transaction was added meanwhile
  }
  await loadCategories();
}

// ----- Start -------------------------------------------------------------------------------

const user = await initPage('profile');
document.getElementById('p-email').value = user.email;
profileForm.elements.fullName.value = user.fullName;
fillSelect(profileForm.elements.baseCurrency, CURRENCIES.map((c) => ({ value: c, label: c, selected: c === user.baseCurrency })));
await loadCategories();
