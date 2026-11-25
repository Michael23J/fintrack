const { pool } = require('../../src/config/db');
const { app, request, PASSWORD, uniqueEmail, registerAgent } = require('../helpers');

afterAll(() => pool.end());

describe('POST /api/auth/register', () => {
  test('AUTH-01 creates user, logs them in, returns no password data', async () => {
    const agent = request.agent(app);
    const email = uniqueEmail();
    const res = await agent.post('/api/auth/register')
      .send({ fullName: '  Aziza Karimova ', email: email.toUpperCase(), password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ email, fullName: 'Aziza Karimova', baseCurrency: 'UZS' });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    expect(res.headers['set-cookie'][0]).toMatch(/fintrack\.sid=.*HttpOnly.*SameSite=Lax/);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(email);
  });

  test('AUTH-02 stores a bcrypt hash, never the plain password', async () => {
    const { user } = await registerAgent();
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
  });

  test('AUTH-03 creates the default categories for the new user', async () => {
    const { agent } = await registerAgent();
    const res = await agent.get('/api/categories');
    const names = res.body.data.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Salary', 'Food & groceries', 'Transport']));
    expect(res.body.data.length).toBe(13);
  });

  test('AUTH-04 duplicate email (different case) -> 409 EMAIL_TAKEN', async () => {
    const { email } = await registerAgent();
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'X', email: email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  test('AUTH-05 missing fields -> 400 with one detail per problem', async () => {
    const res = await request(app).post('/api/auth/register').send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['fullName', 'email', 'password']));
  });

  test.each([
    ['short1', 'at least 8'],
    ['onlyletters', 'letter and one number'],
    ['12345678', 'letter and one number'],
  ])('AUTH-06 weak password "%s" is rejected', async (password, message) => {
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'X', email: uniqueEmail(), password });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.message).join(' ')).toContain(message);
  });

  test('AUTH-07 invalid email format and unsupported currency are rejected', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'X', email: 'not-an-email', password: PASSWORD, baseCurrency: 'XYZ' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toEqual(expect.arrayContaining(['email', 'baseCurrency']));
  });

  test('AUTH-08 malformed JSON -> 400 INVALID_JSON', async () => {
    const res = await request(app).post('/api/auth/register')
      .set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  test('AUTH-09 body over 10 KB -> 413', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'x'.repeat(11 * 1024), email: uniqueEmail(), password: PASSWORD });
    expect(res.status).toBe(413);
  });
});

describe('POST /api/auth/login', () => {
  test('AUTH-10 correct credentials -> 200 and a working session', async () => {
    const { email } = await registerAgent();
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  test('AUTH-11 wrong password and unknown email give the SAME 401 response', async () => {
    const { email } = await registerAgent();
    const wrongPassword = await request(app).post('/api/auth/login').send({ email, password: 'Wrong1234' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: uniqueEmail(), password: PASSWORD });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body.error.message).toBe('Invalid email or password.');
  });

  test('AUTH-12 login issues a NEW session id (prevents session fixation)', async () => {
    const { agent, email } = await registerAgent();
    const before = (await agent.get('/api/auth/me')).request.cookies;
    const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
    const newCookie = res.headers['set-cookie'][0].split(';')[0];
    expect(before).not.toContain(newCookie);
  });

  test('AUTH-13 failed and successful logins are written to audit_logs', async () => {
    const { email, user } = await registerAgent();
    await request(app).post('/api/auth/login').send({ email, password: 'Wrong1234' });
    await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
    const { rows } = await pool.query(
      `SELECT action, details FROM audit_logs WHERE user_id = $1 OR details->>'emailDomain' = 'test.dev' ORDER BY id DESC LIMIT 5`,
      [user.id],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login_success', 'auth.login_failure']));
    expect(JSON.stringify(rows)).not.toContain(email); // only the domain is stored
  });
});

describe('logout and protected routes', () => {
  test('AUTH-14 no cookie -> 401 on protected routes', async () => {
    for (const path of ['/api/auth/me', '/api/accounts', '/api/transactions', '/api/budgets', '/api/dashboard/summary']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  test('AUTH-15 after logout the OLD cookie no longer works (server-side session destroyed)', async () => {
    const { agent } = await registerAgent();
    const cookie = (await agent.get('/api/auth/me')).request.cookies;

    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);

    // Replay the stolen/old cookie manually, as an attacker would.
    const replay = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(replay.status).toBe(401);
  });

  test('AUTH-16 tampered cookie signature is rejected', async () => {
    const { agent } = await registerAgent();
    const cookie = (await agent.get('/api/auth/me')).request.cookies;
    const tampered = cookie.replace(/\.[^.;]+$/, '.AAAAinvalidsignature');
    const res = await request(app).get('/api/auth/me').set('Cookie', tampered);
    expect(res.status).toBe(401);
  });

  // Defect D-03 (Phase 7): found in the browser after `npm run seed` deleted and re-created the
  // demo user while a browser was still logged in. The page router saw "logged in" and sent
  // /login -> /dashboard, the dashboard's /api/auth/me answered 401, api.js went back to /login...
  // an endless loop (~15 requests per second). On Render the same happens to every logged-in
  // demo visitor when the live demo account is re-seeded in Phase 8.
  test('AUTH-17 session of a user that no longer exists: 401 AND the session is destroyed, so /login is shown (no redirect loop)', async () => {
    const { agent, user } = await registerAgent();
    await pool.query('DELETE FROM users WHERE id = $1', [user.id]); // deleted outside the app's own delete flow

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);

    const login = await agent.get('/login');
    expect(login.status).toBe(200); // the login page itself, not "302 -> /dashboard" again
    expect(login.headers['content-type']).toMatch(/text\/html/);
    expect((await agent.get('/dashboard')).headers.location).toBe('/login?next=%2Fdashboard');
  });
});

describe('misc', () => {
  test('MISC-01 health endpoint reports database ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'ok' });
  });

  test('MISC-02 unknown API route -> JSON 404; no X-Powered-By header', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
