const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, mocks = {}) {
  const m = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function('exports', 'require', js)(
    m.exports,
    (n) => mocks[n] ?? require(n),
  );
  return m.exports;
}
const { buildReportHtml, presentation } = load('src/utils/printReport.ts');
function reports(prisma) {
  return load('src/lib/reports.ts', {
    '@/lib/prisma': { prisma },
    './cash-ledger': load('src/lib/cash-ledger.ts'),
    '@/lib/operational-data': load('src/lib/operational-data.ts'),
  });
}
function snapshot(type = 'FV') {
  const sale = type === 'FV';
  return {
    type,
    mode: 'ttc',
    items: [
      {
        name: 'Produit <A>',
        quantity: 1,
        price: 800,
        taxGroup: 'A',
        originalPrice: 950,
      },
      { name: 'Gel', quantity: 1, price: 1190, taxGroup: 'B' },
      ...(sale
        ? [{ name: 'Timbre', price: 200, quantity: 1, taxGroup: 'L' }]
        : []),
    ],
    _totals: {
      total: sale ? 2190 : 1990,
      haa: 800,
      hab: 1000,
      vab: 190,
      ...(sale ? { hal: 200 } : {}),
    },
  };
}
function fixture() {
  const docs = ['FV', 'FA'].map((type) => ({
    numeroFacture: type,
    requestData: JSON.stringify(snapshot(type)),
    vente: {
      remiseMontant: type === 'FV' ? 50 : 0,
      methodePaiement: 'especes',
      items: [
        {
          remiseMontant: 100,
          libelle: 'Produit <A>',
          medicament: { categorie: 'Soins', id: 'a', quantiteStock: 12 },
        },
      ],
    },
  }));
  const last = new Date('2026-01-01T00:00:00Z');
  const db = {
    $transaction: (fn) => fn(db),
    $executeRaw: async () => {},
    configurationESECeF: {
      findFirst: async () => ({
        id: '1',
        nomEtablissement: 'Centre',
        nif: 'N',
        isf: 'S',
      }),
    },
    parametres: { findMany: async () => [] },
    rapportZ: { findFirst: async () => ({ numero: 3, fin: last }) },
    rapportLecture: { findFirst: async () => ({ fin: last }) },
    factureESECeF: { findMany: async () => docs },
    vente: {
      aggregate: async () => ({ _count: 1, _sum: { total: 100 } }),
      count: async () => 2,
    },
  };
  return { api: reports(db), docs, last };
}
test('X et Z : cas 26, remises et avoir sans remboursement du timbre', async () => {
  const { api, last } = fixture();
  for (const r of [
    await api.generateXReport({ mode: 'quotidien' }),
    await api.previewZReport(),
  ]) {
    assert.equal(Date.parse(r.debut), +last + 1);
    assert.deepEqual(
      r.parType.map((t) => [t.type, t.nombre]),
      [
        ['FA', 1],
        ['FV', 1],
      ],
    );
    assert.equal(r.nombreFactures, 2);
    assert.equal(r.reductionsCommerciales, 150);
    assert.deepEqual(
      r.controles.map((c) => c.nombre),
      [1, 1, 1, 1, 1, 1],
    );
    assert.equal(r.nombreVentesIncompletes, 2);
    assert.equal(r.totaux.montantTotalNet, 200);
    assert.equal(r.parPaiement[0].montant, 200);
    assert.equal(r.parTypeEtGroupe.find((g) => g.groupe === 'L').taux, 0);
    for (const p of ['A4', '58', '80'])
      assert.match(buildReportHtml(r, p), /Remises sur article/);
  }
});
test('une facture incomplète interdit une clôture incohérente', async () => {
  const { api, docs } = fixture();
  docs[0].requestData = '{}';
  await assert.rejects(api.closeZReport('agent', 'id'), /incohérentes pour FV/);
});
test('A : prix distincts, catégories, stock et impression sans injection HTML', async () => {
  const { api, docs, last } = fixture();
  const r = snapshot();
  r.items[0].price = 900;
  r._totals.haa = 900;
  r._totals.total = 2290;
  docs.push({ ...docs[0], requestData: JSON.stringify(r) });
  const a = await api.generateAReport({});
  assert.equal(+new Date(a.debut), +last + 1);
  assert.equal(a.categories.find((c) => c.categorie === 'Soins').montant, 900);
  assert.equal(a.articles.filter((i) => i.categorie === 'Soins').length, 2);
  assert.equal(
    a.articles.find((i) => i.categorie === 'Soins').quantiteStock,
    12,
  );
  assert.equal(a.montantNet, 2490);
  assert.match(buildReportHtml(a, '58'), /Produit &lt;A&gt;/);
  assert.equal(presentation(a).sections.length, 2);
});
test('A HT : arrondis au niveau du groupe et ISB séparé', async () => {
  const { api, docs } = fixture();
  docs.splice(1);
  docs[0].requestData = JSON.stringify({
    type: 'FV',
    mode: 'ht',
    items: ['a', 'b'].map((name) => ({
      name,
      price: 103,
      quantity: 1,
      taxGroup: 'B',
    })),
    _totals: { hab: 206, vab: 39, tab: 245, isb: 5, total: 250 },
  });
  const a = await api.generateAReport({});
  assert.equal(a.montantNet, 245);
  assert.equal(a.isbNet, 5);
  assert.equal(
    a.articles.reduce((s, i) => s + i.montant, 0),
    245,
  );
});
