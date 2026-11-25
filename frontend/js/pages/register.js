import { api } from '../api.js';
import { CURRENCIES } from '../format.js';
import { formValues, fillSelect, handleError, clearFormErrors, showFormErrors, withBusy } from '../ui.js';

const form = document.getElementById('register-form');
fillSelect(form.elements.baseCurrency, CURRENCIES.map((c) => ({ value: c, label: c, selected: c === 'UZS' })));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const values = formValues(form);

  // Quick checks in the browser for instant feedback. The server validates everything
  // again — client-side checks are a convenience, never the security boundary.
  if (values.password !== values.confirmPassword) {
    showFormErrors(form, {
      message: 'Please fix the highlighted field.',
      details: [{ field: 'confirmPassword', message: 'Passwords do not match.' }],
    });
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  try {
    await withBusy(button, () => api.post('/auth/register', {
      fullName: values.fullName,
      email: values.email,
      password: form.elements.password.value, // not trimmed: spaces may be part of a password
      baseCurrency: values.baseCurrency,
    }, { redirectOn401: false }));
    sessionStorage.setItem('flash', 'Welcome to FinTrack! Start by adding your first account.');
    window.location.assign('/accounts');
  } catch (error) {
    handleError(error, { form });
  }
});
