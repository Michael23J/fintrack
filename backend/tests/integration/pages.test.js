// Phase 5: the server delivers the frontend from the same origin as the API.
const { pool } = require('../../src/config/db');
const { app, request, registerAgent } = require('../helpers');
const { PROTECTED_PAGES } = require('../../src/routes/pageRoutes');

afterAll(() => pool.end());

describe('page routing', () => {
  test('PAGE-01 "/" sends anonymous visitors to /login and logged-in users to /dashboard', async () => {
    expect((await request(app).get('/')).headers.location).toBe('/login');
    const { agent } = await registerAgent();
    expect((await agent.get('/')).headers.location).toBe('/dashboard');
  });

  test.each(PROTECTED_PAGES)('PAGE-02 /%s without a session -> 302 to /login?next=...', async (page) => {
    const res = await request(app).get(`/${page}`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/login?next=%2F${page}`);
  });

  test.each(PROTECTED_PAGES)('PAGE-03 /%s with a session -> 200 HTML with the strict CSP', async (page) => {
    const { agent } = await registerAgent();
    const res = await agent.get(`/${page}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toContain(`/js/pages/${page}.js`);
  });

  test('PAGE-04 logged-in users visiting /login or /register go to the dashboard', async () => {
    const { agent } = await registerAgent();
    expect((await agent.get('/login')).headers.location).toBe('/dashboard');
    expect((await agent.get('/register')).headers.location).toBe('/dashboard');
  });

  test('PAGE-05 no page contains inline scripts, inline event handlers or style attributes (CSP-compatible)', async () => {
    const { agent } = await registerAgent();
    for (const page of ['login', 'register']) {
      const html = (await request(app).get(`/${page}`)).text;
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
      expect(html).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html).not.toMatch(/\sstyle\s*=/i);
    }
    for (const page of PROTECTED_PAGES) {
      const html = (await agent.get(`/${page}`)).text;
      expect([page, /<script(?![^>]*\bsrc=)[^>]*>/i.test(html)]).toEqual([page, false]);
      expect([page, /\son[a-z]+\s*=/i.test(html)]).toEqual([page, false]);
      expect([page, /\sstyle\s*=/i.test(html)]).toEqual([page, false]);
    }
  });
});

describe('static assets', () => {
  test.each([
    ['/vendor/bootstrap/css/bootstrap.min.css', /text\/css/],
    ['/vendor/bootstrap/js/bootstrap.bundle.min.js', /javascript/],
    ['/vendor/chart.js/chart.umd.min.js', /javascript/],
    ['/vendor/bootstrap-icons/bootstrap-icons.min.css', /text\/css/],
    ['/css/app.css', /text\/css/],
    ['/js/api.js', /javascript/],
    ['/assets/favicon.svg', /image\/svg\+xml/],
  ])('PAGE-06 %s is served from our own origin', async (url, type) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(type);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('PAGE-07 no directory listing and no access outside the frontend folder', async () => {
    expect((await request(app).get('/js/')).status).toBe(404);
    expect((await request(app).get('/css/..%2F..%2Fbackend%2Fpackage.json')).status).toBe(404);
    expect((await request(app).get('/vendor/bootstrap/package.json')).status).toBe(404);
  });

  // Re-check after Phase 7: a mistyped address showed Express's bare "Cannot GET /foo" page,
  // with no FinTrack layout and no way back.
  test('PAGE-08 an unknown page gets FinTrack\'s own 404 page (status 404, strict CSP, link home); /api keeps JSON', async () => {
    const res = await request(app).get('/no-such-page');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('Page not found');
    expect(res.text).toContain('href="/"');
    expect(res.text).not.toContain('Cannot GET');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    const api = await request(app).get('/api/no-such-route');
    expect(api.status).toBe(404);
    expect(api.headers['content-type']).toMatch(/application\/json/);
  });
});
