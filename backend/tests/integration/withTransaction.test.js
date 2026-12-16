// Phase 7 — DB-10 "DB transaction integrity". Registration (user + default categories),
// password change and profile deletion all rely on withTransaction() in src/config/db.js.
// This checks the helper itself against the real test database.
//
// Why two failure tests? The first mutation-check run (M-01: ROLLBACK -> COMMIT) SURVIVED
// a version that only had DB-S27: after a DATABASE error PostgreSQL marks the transaction
// as aborted and turns the COMMIT into a rollback by itself. Only an error thrown by OUR
// code after a successful statement (DB-S28) shows whether the ROLLBACK is really there.
const { pool, withTransaction } = require('../../src/config/db');

const FOREIGN_KEY_VIOLATION = '23503';
const insertUser = (client, email) => client.query(
  `INSERT INTO users (email, full_name, password_hash) VALUES ($1, 'Tx Test', 'x')`, [email],
);
const userExists = async (email) => (await pool.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount === 1;
const uniqueEmail = (prefix) => `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@test.dev`;

afterAll(() => pool.end());

test('DB-S27 a database error inside the transaction undoes the earlier statements', async () => {
  const email = uniqueEmail('db-error');
  await expect(withTransaction(async (client) => {
    await insertUser(client, email);
    await client.query(`INSERT INTO categories (user_id, name, type) VALUES (-1, 'Ghost', 'expense')`); // no user -1
  })).rejects.toMatchObject({ code: FOREIGN_KEY_VIOLATION });
  expect(await userExists(email)).toBe(false);
});

test('DB-S28 an application error (thrown in JavaScript) after a successful INSERT also undoes it', async () => {
  const email = uniqueEmail('app-error');
  await expect(withTransaction(async (client) => {
    await insertUser(client, email); // succeeds: PostgreSQL alone would happily COMMIT this
    throw new Error('business rule failed'); // e.g. a service check after the first write
  })).rejects.toThrow('business rule failed');
  expect(await userExists(email)).toBe(false);
});

test('DB-S29 when nothing fails, every statement is committed', async () => {
  const email = uniqueEmail('commit');
  await withTransaction((client) => insertUser(client, email));
  expect(await userExists(email)).toBe(true);
});

// If the connection itself is broken, even ROLLBACK fails. The caller must still see the
// ORIGINAL error, and the broken client must be destroyed (release(err)), not reused.
test('DB-S30 a failed ROLLBACK does not hide the original error and the client is discarded', async () => {
  const release = jest.fn();
  const fakeClient = {
    query: jest.fn(async (sql) => {
      if (sql === 'ROLLBACK') throw new Error('connection terminated');
    }),
    release,
  };
  const spy = jest.spyOn(pool, 'connect').mockResolvedValueOnce(fakeClient);
  try {
    await expect(withTransaction(async () => {
      throw new Error('original failure');
    })).rejects.toThrow('original failure');
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.calls[0][0]).toBeInstanceOf(Error); // truthy argument = destroy the client
  } finally {
    spy.mockRestore();
  }
});
