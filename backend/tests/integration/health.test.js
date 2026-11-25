// Phase 7 — WS-06 health check, failure path. Render uses /api/health to decide whether
// an instance is healthy, so "database down" must produce 503 — without leaking the
// driver's error text to the client. The outage is simulated by mocking ONLY the
// one-line repository that runs "SELECT 1"; everything else is the real app.
jest.mock('../../src/repositories/healthRepository', () => ({ pingDatabase: jest.fn() }));

const healthRepository = require('../../src/repositories/healthRepository');
const { app, request } = require('../helpers');
const { pool } = require('../../src/config/db');

afterAll(() => pool.end());

test('MISC-03 database unreachable -> 503 {status:"error"}; the driver error is logged, not sent', async () => {
  healthRepository.pingDatabase.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:5432'));
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

  const res = await request(app).get('/api/health');

  expect(res.status).toBe(503);
  expect(res.body).toEqual({ status: 'error', database: 'unreachable' });
  expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('Health check'), expect.stringContaining('ECONNREFUSED'));
  consoleError.mockRestore();
});

test('MISC-04 when the database answers again -> 200 {status:"ok", database:"ok"}', async () => {
  healthRepository.pingDatabase.mockResolvedValueOnce();
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ status: 'ok', database: 'ok' });
});
