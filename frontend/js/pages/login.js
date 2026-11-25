import { api } from '../api.js';
import { formValues, handleError, clearFormErrors, showFormErrors, withBusy } from '../ui.js';

const PAGES = ['/dashboard', '/transactions', '/accounts', '/budgets', '/profile'];

// Only follow ?next= to one of OUR pages. Accepting any URL would create an
// "open redirect": a phishing link could send users to an attacker's site after login.
function safeNextUrl() {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  const path = next.split('?')[0];
  return PAGES.includes(path) && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

const form = document.getElementById('login-form');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const { email } = formValues(form);
  const password = form.elements.password.value; // passwords are never trimmed
  if (!email || !password) {
    showFormErrors(form, { message: 'Enter your email and password.', details: [] });
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  try {
    await withBusy(button, () => api.post('/auth/login', { email, password }, { redirectOn401: false }));
    window.location.assign(safeNextUrl());
  } catch (error) {
    if (error.status === 401) {
      showFormErrors(form, { message: error.message, details: [] });
      form.elements.password.value = '';
      form.elements.password.focus();
      return;
    }
    handleError(error, { form });
  }
});
