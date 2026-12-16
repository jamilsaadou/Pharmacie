const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const { NextRequest } = require('next/server');
function load(file, deps = {}) {
  const out = {};
  new Function(
    'exports',
    'require',
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(out, (k) => deps[k] ?? require(k));
  return out;
}
const activity = load('src/lib/activity.ts');
test('journal: Niamey day boundaries and allowed detail fields', () => {
  assert.equal(
    activity.boundary('2026-12-16').toISOString(),
    '2026-12-15T23:00:00.000Z',
  );
  assert.equal(
    activity.boundary('2026-12-16', true).toISOString(),
    '2026-12-16T22:59:59.999Z',
  );
  assert.deepEqual(
    activity.activityNotes(
      JSON.stringify({
        delta: 0,
        secret: 'private',
        donnees: { password: 'x' },
      }),
    ),
    ['Écart · 0 FCFA'],
  );
  assert.deepEqual(activity.activityNotes('old'), []);
});
test('journal filters all rows before paging, resolves author and protects raw details', async () => {
  const empty = { findMany: async () => [] };
  const tx = {
    utilisateur: empty,
    client: empty,
    vente: empty,
    auditLog: {
      count: async ({ where }) => {
        assert.equal(where.module, 'caisse');
        return 1051;
      },
      groupBy: async () => [],
      findMany: async ({ skip, take, where }) => {
        assert.equal(skip, 1050);
        assert.equal(take, 25);
        assert.equal(where.module, 'caisse');
        return [
          {
            message: 'Ouverture',
            utilisateur: { prenom: 'Ada', nom: 'Ali' },
            details: '{"secret":"private"}',
          },
        ];
      },
    },
  };
  const { GET } = load('src/app/api/logs/route.ts', {
    '@/lib/activity': activity,
    '@/lib/session': {
      requireUser: async (admin, module) => assert.equal(module, 'logs'),
    },
    '@/lib/prisma': { prisma: { $transaction: (fn) => fn(tx) } },
    '@/lib/api-error': {
      apiError: (e) => {
        throw e;
      },
    },
  });
  const result = await (
    await GET(
      new NextRequest('http://localhost/api/logs?page=100&module=caisse'),
    )
  ).json();
  assert.equal(result.page, 43);
  assert.equal(result.rows[0].author, 'Ada Ali');
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.equal(
    (
      await GET(
        new NextRequest(
          'http://localhost/api/logs?page=1&dateDebut=2026-12-16&dateFin=2026-12-15',
        ),
      )
    ).status,
    400,
  );
});
