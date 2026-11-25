// Shared page shell for logged-in pages: checks the session, draws the navbar
// and the footer. Each protected page starts with:
//
//   const user = await initPage('dashboard');

import { api } from './api.js';
import { el, icon, toast } from './ui.js';

const NAV_ITEMS = [
  { page: 'dashboard', label: 'Dashboard', iconName: 'bi-speedometer2' },
  { page: 'transactions', label: 'Transactions', iconName: 'bi-arrow-left-right' },
  { page: 'accounts', label: 'Accounts', iconName: 'bi-wallet2' },
  { page: 'budgets', label: 'Budgets', iconName: 'bi-pie-chart' },
];

async function logout() {
  try {
    await api.post('/auth/logout', undefined, { redirectOn401: false });
  } finally {
    window.location.assign('/login');
  }
}

function navbar(user, activePage) {
  const links = NAV_ITEMS.map(({ page, label, iconName }) => el('li', { className: 'nav-item' },
    el('a', {
      className: `nav-link${page === activePage ? ' active' : ''}`,
      attrs: { href: `/${page}`, 'aria-current': page === activePage ? 'page' : false },
    }, icon(iconName), ` ${label}`)));

  const userMenu = el('li', { className: 'nav-item dropdown' },
    el('button', {
      className: `nav-link dropdown-toggle btn btn-link${activePage === 'profile' ? ' active' : ''}`,
      attrs: { type: 'button', 'data-bs-toggle': 'dropdown', 'aria-expanded': 'false' },
    }, icon('bi-person-circle'), ` ${user.fullName}`),
    el('ul', { className: 'dropdown-menu dropdown-menu-end' },
      el('li', {}, el('a', { className: 'dropdown-item', attrs: { href: '/profile' } }, icon('bi-gear'), ' Profile & settings')),
      el('li', {}, el('hr', { className: 'dropdown-divider' })),
      el('li', {}, el('button', { className: 'dropdown-item', attrs: { type: 'button' }, on: { click: logout } }, icon('bi-box-arrow-right'), ' Log out'))));

  return el('nav', { className: 'navbar navbar-expand-lg navbar-dark ft-navbar', attrs: { 'aria-label': 'Main navigation' } },
    el('div', { className: 'container-xxl' },
      el('a', { className: 'navbar-brand', attrs: { href: '/dashboard' } }, icon('bi-graph-up-arrow'), ' FinTrack'),
      el('button', {
        className: 'navbar-toggler',
        attrs: { type: 'button', 'data-bs-toggle': 'collapse', 'data-bs-target': '#main-nav', 'aria-controls': 'main-nav', 'aria-expanded': 'false', 'aria-label': 'Toggle navigation' },
      }, el('span', { className: 'navbar-toggler-icon' })),
      el('div', { className: 'collapse navbar-collapse', attrs: { id: 'main-nav' } },
        el('ul', { className: 'navbar-nav me-auto mb-2 mb-lg-0' }, links),
        el('ul', { className: 'navbar-nav' }, userMenu))));
}

function footer() {
  return el('footer', { className: 'ft-footer' },
    el('div', { className: 'container-xxl', text: 'FinTrack is a personal finance tracker for coursework. It records what you enter — it does not connect to banks or move money.' }));
}

export async function initPage(activePage) {
  const { data: user } = await api.get('/auth/me'); // 401 -> api.js redirects to /login
  const header = document.getElementById('app-header');
  header.replaceChildren(navbar(user, activePage));
  document.body.append(footer());

  // Show a message passed from another page (e.g. after deleting the profile)
  const flash = sessionStorage.getItem('flash');
  if (flash) {
    sessionStorage.removeItem('flash');
    toast(flash, 'success');
  }
  return user;
}
