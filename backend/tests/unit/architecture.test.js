// Phase 7 — the layering rule (API-01, docs/architecture/03-system-architecture.md) checked
// automatically: routes -> controllers (HTTP only) -> services (business rules)
// -> repositories (SQL only). The test reads every require() in src/ and fails if a
// layer reaches past the one below it. Defect D-02 was found by this test.
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', '..', 'src');

function requiresOf(folder) {
  const dir = path.join(SRC, folder);
  return fs.readdirSync(dir)
    .filter((file) => file.endsWith('.js'))
    .flatMap((file) => {
      const code = fs.readFileSync(path.join(dir, file), 'utf8');
      return [...code.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => ({ file: `${folder}/${file}`, target: m[1] }));
    });
}

function offending(folder, forbidden) {
  return requiresOf(folder)
    .filter(({ target }) => forbidden.some((rule) => rule.test(target)))
    .map(({ file, target }) => `${file} -> ${target}`);
}

describe('layering rule', () => {
  test('ARCH-01 controllers never touch the database (no config/db, repositories or pg)', () => {
    expect(offending('controllers', [/config\/db$/, /repositories\//, /^pg$/])).toEqual([]);
  });

  test('ARCH-02 services contain no HTTP code (no express, controllers or routes)', () => {
    expect(offending('services', [/^express$/, /controllers\//, /routes\//])).toEqual([]);
  });

  test('ARCH-03 repositories only run SQL (no express, services or controllers)', () => {
    expect(offending('repositories', [/^express$/, /services\//, /controllers\//])).toEqual([]);
  });
});
