const { pool } = require('../../src/config/db');
const { app, request, PASSWORD, registerAgent, createAccount } = require('../helpers');

afterAll(() => pool.end());

describe('profile', () => {
  test('USR-01 update name and base currency', async () => {
    const { agent } = await registerAgent();
    const res = await agent.patch('/api/users/me').send({ fullName: 'New Name', baseCurrency: 'usd' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ fullName: 'New Name', baseCurrency: 'USD' });
  });

  test('USR-02 email cannot be changed through profile update', async () => {
    const { agent, email } = await registerAgent();
    const res = await agent.patch('/api/users/me').send({ email: 'hacker@evil.dev', fullName: 'Same' });
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe(email);
  });
});

describe('password change', () => {
  test('USR-03 wrong current password -> 400 WRONG_PASSWORD', async () => {
    const { agent } = await registerAgent();
    const res = await agent.put('/api/users/me/password').send({ currentPassword: 'Nope12345', newPassword: 'Another123' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('WRONG_PASSWORD');
  });

  test('USR-04 success: old password stops working, new one works, OTHER sessions are logged out', async () => {
    const { agent, email } = await registerAgent();
    const otherDevice = request.agent(app);
    await otherDevice.post('/api/auth/login').send({ email, password: PASSWORD });
    expect((await otherDevice.get('/api/auth/me')).status).toBe(200);

    const res = await agent.put('/api/users/me/password').send({ currentPassword: PASSWORD, newPassword: 'Changed123' });
    expect(res.status).toBe(204);

    expect((await agent.get('/api/auth/me')).status).toBe(200); // this device stays logged in
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401); // other device is signed out
    expect((await request(app).post('/api/auth/login').send({ email, password: PASSWORD })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email, password: 'Changed123' })).status).toBe(200);
  });
});

describe('profile deletion', () => {
  test('USR-05 requires the correct password', async () => {
    const { agent } = await registerAgent();
    const res = await agent.delete('/api/users/me').send({ password: 'Wrong1234' });
    expect(res.status).toBe(400);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  test('USR-06 deletes all user data and all of their sessions', async () => {
    const { agent, user, email } = await registerAgent();
    await createAccount(agent);
    const otherDevice = request.agent(app);
    await otherDevice.post('/api/auth/login').send({ email, password: PASSWORD });

    const res = await agent.delete('/api/users/me').send({ password: PASSWORD });
    expect(res.status).toBe(204);

    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401);
    const counts = await pool.query(
      `SELECT (SELECT COUNT(*) FROM users WHERE id = $1) AS users,
              (SELECT COUNT(*) FROM accounts WHERE user_id = $1) AS accounts,
              (SELECT COUNT(*) FROM categories WHERE user_id = $1) AS categories,
              (SELECT COUNT(*) FROM "session" WHERE sess->>'userId' = $1::text) AS sessions`,
      [user.id],
    );
    expect(counts.rows[0]).toEqual({ users: 0, accounts: 0, categories: 0, sessions: 0 });
  });
});
