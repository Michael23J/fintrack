// Small UI toolkit shared by all pages.
//
// SECURITY: user data is only ever inserted with textContent / text nodes (see el()).
// innerHTML is never used with user-supplied values, so a description like
// "<script>alert(1)</script>" is shown as text, not executed (XSS protection,
// together with the server's Content-Security-Policy).

/* global bootstrap */

// el('a', { className: 'btn', attrs: { href: '/x' }, on: { click: fn } }, 'text', childNode)
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { className, text, attrs, dataset, on } = props;
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      if (value === false || value === null || value === undefined) continue;
      node.setAttribute(name, value === true ? '' : String(value));
    }
  }
  if (dataset) Object.assign(node.dataset, dataset);
  if (on) for (const [event, handler] of Object.entries(on)) node.addEventListener(event, handler);
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function icon(name, label) {
  const i = el('i', { className: `bi ${name}`, attrs: { 'aria-hidden': 'true' } });
  return label ? [i, el('span', { className: 'visually-hidden', text: label })] : i;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

// ----- Loading / empty / error states -----------------------------------------------

export function showLoading(container, message = 'Loading…') {
  clear(container).append(el('div', { className: 'state', attrs: { role: 'status' } },
    el('div', { className: 'spinner-border text-secondary mb-2', attrs: { 'aria-hidden': 'true' } }),
    el('div', { text: message })));
}

export function showEmpty(container, { iconName = 'bi-inbox', message, action } = {}) {
  clear(container).append(el('div', { className: 'state' },
    icon(iconName),
    el('p', { className: 'mb-3', text: message }),
    action || null));
}

export function showError(container, error, onRetry) {
  clear(container).append(el('div', { className: 'state state-error', attrs: { role: 'alert' } },
    icon('bi-exclamation-triangle'),
    el('p', { className: 'mb-3', text: error.message || 'Something went wrong.' }),
    onRetry ? el('button', { className: 'btn btn-outline-secondary btn-sm', text: 'Try again', attrs: { type: 'button' }, on: { click: onRetry } }) : null));
}

// ----- Toasts --------------------------------------------------------------------------

export function toast(message, variant = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = el('div', {
      className: 'toast-container position-fixed bottom-0 end-0 p-3',
      attrs: { id: 'toast-container', 'aria-live': 'polite', 'aria-atomic': 'true' },
    });
    document.body.append(container);
  }
  const iconName = { success: 'bi-check-circle', danger: 'bi-x-octagon', warning: 'bi-exclamation-triangle' }[variant] || 'bi-info-circle';
  const node = el('div', {
    className: `toast align-items-center text-bg-${variant} border-0`,
    attrs: { role: variant === 'danger' ? 'alert' : 'status' },
  }, el('div', { className: 'd-flex' },
    el('div', { className: 'toast-body' }, icon(iconName), ' ', message),
    el('button', { className: 'btn-close btn-close-white me-2 m-auto', attrs: { type: 'button', 'data-bs-dismiss': 'toast', 'aria-label': 'Close' } })));
  container.append(node);
  node.addEventListener('hidden.bs.toast', () => node.remove());
  bootstrap.Toast.getOrCreateInstance(node, { delay: variant === 'danger' ? 6000 : 3500 }).show();
}

// ----- Confirmation dialog -------------------------------------------------------------

// Resolves true if the user confirms. Used before every delete.
export function confirmDialog({ title, message, confirmText = 'Delete', confirmClass = 'btn-danger' }) {
  return new Promise((resolve) => {
    let confirmed = false;
    const titleId = `confirm-title-${Date.now()}`;
    const confirmButton = el('button', { className: `btn ${confirmClass}`, text: confirmText, attrs: { type: 'button' } });
    const modal = el('div', { className: 'modal fade', attrs: { tabindex: '-1', 'aria-labelledby': titleId, 'aria-modal': 'true', role: 'dialog' } },
      el('div', { className: 'modal-dialog modal-dialog-centered' },
        el('div', { className: 'modal-content' },
          el('div', { className: 'modal-header' },
            el('h2', { className: 'modal-title fs-5', text: title, attrs: { id: titleId } }),
            el('button', { className: 'btn-close', attrs: { type: 'button', 'data-bs-dismiss': 'modal', 'aria-label': 'Close' } })),
          el('div', { className: 'modal-body' }, el('p', { className: 'mb-0', text: message })),
          el('div', { className: 'modal-footer' },
            el('button', { className: 'btn btn-outline-secondary', text: 'Cancel', attrs: { type: 'button', 'data-bs-dismiss': 'modal' } }),
            confirmButton))));
    document.body.append(modal);
    const instance = bootstrap.Modal.getOrCreateInstance(modal);
    confirmButton.addEventListener('click', () => { confirmed = true; instance.hide(); });
    modal.addEventListener('hidden.bs.modal', () => { modal.remove(); resolve(confirmed); });
    instance.show();
  });
}

// ----- Forms ---------------------------------------------------------------------------

export function formValues(form) {
  const values = {};
  for (const [key, value] of new FormData(form).entries()) values[key] = typeof value === 'string' ? value.trim() : value;
  return values;
}

export function clearFormErrors(form) {
  for (const input of form.querySelectorAll('.is-invalid')) {
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
  }
  for (const feedback of form.querySelectorAll('.invalid-feedback[data-generated]')) feedback.remove();
  const summary = form.querySelector('[data-form-error]');
  if (summary) {
    summary.textContent = '';
    summary.classList.add('d-none');
  }
}

// Shows API validation errors next to the matching inputs (by name) and a summary at the top.
export function showFormErrors(form, error) {
  clearFormErrors(form);
  let firstInvalid = null;
  const unmatched = [];
  for (const detail of error.details || []) {
    const input = form.elements.namedItem(detail.field);
    if (!input || !(input instanceof HTMLElement)) {
      unmatched.push(detail.message);
      continue;
    }
    input.classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
    const feedbackId = `${input.id || detail.field}-error`;
    const feedback = el('div', { className: 'invalid-feedback', text: detail.message, attrs: { id: feedbackId }, dataset: { generated: 'true' } });
    (input.closest('.input-group') || input).after(feedback);
    input.setAttribute('aria-describedby', feedbackId);
    firstInvalid = firstInvalid || input;
  }
  const summary = form.querySelector('[data-form-error]');
  if (summary) {
    summary.textContent = [error.message, ...unmatched].filter(Boolean).join(' ');
    summary.classList.remove('d-none');
  }
  if (firstInvalid) firstInvalid.focus();
}

// One place to react to an API error: field errors for forms, a toast otherwise.
export function handleError(error, { form } = {}) {
  if (error.redirecting) return; // already going to the login page
  if (form && error.status === 400) {
    showFormErrors(form, error);
    return;
  }
  if (form) {
    showFormErrors(form, { message: error.message, details: [] });
    return;
  }
  toast(error.message, 'danger');
}

// Disables a button and shows a spinner while a request is running (prevents double submits).
// Hands a downloaded file (Blob) to the browser's normal "save file" flow.
export function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = el('a', { className: 'd-none', attrs: { href: url, download: fileName } });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // after the browser has started the download
}

export async function withBusy(button, work) {
  const original = Array.from(button.childNodes);
  button.disabled = true;
  button.replaceChildren(
    el('span', { className: 'spinner-border spinner-border-sm me-2', attrs: { 'aria-hidden': 'true' } }),
    el('span', { text: 'Please wait…' }),
  );
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.replaceChildren(...original);
  }
}

export function fillSelect(select, options, { placeholder } = {}) {
  clear(select);
  if (placeholder) select.append(el('option', { text: placeholder, attrs: { value: '' } }));
  for (const option of options) {
    select.append(el('option', { text: option.label, attrs: { value: option.value, selected: option.selected || false } }));
  }
}

// Row actions: separate buttons on wider screens, one "⋯" menu on phones so the
// important columns (like the amount) always fit.
// actions = [{ label, iconName, onClick, danger }]
export function rowActions(itemLabel, actions) {
  const buttons = actions.map((a) => el('button', {
    className: `btn btn-sm ${a.danger ? 'btn-outline-danger' : 'btn-outline-secondary'} ms-1 d-none d-sm-inline-block`,
    attrs: { type: 'button', title: a.label, 'aria-label': `${a.label} ${itemLabel}` },
    on: { click: a.onClick },
  }, icon(a.iconName)));
  const menu = el('div', { className: 'dropdown d-inline-block d-sm-none' },
    el('button', {
      className: 'btn btn-sm btn-outline-secondary',
      attrs: { type: 'button', 'data-bs-toggle': 'dropdown', 'aria-expanded': 'false', 'aria-label': `Actions for ${itemLabel}` },
    }, icon('bi-three-dots')),
    el('ul', { className: 'dropdown-menu dropdown-menu-end' }, actions.map((a) => el('li', {},
      el('button', {
        className: `dropdown-item${a.danger ? ' text-danger' : ''}`,
        attrs: { type: 'button' },
        on: { click: a.onClick },
      }, icon(a.iconName), ` ${a.label}`)))));
  return [...buttons, menu];
}
