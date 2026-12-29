const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  ts = require('typescript'),
  fs = require('fs');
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
  )(out, (n) => deps[n] || require(n));
  return out;
}
const insurance = load('src/lib/insurance.ts', {
  './discount': load('src/lib/discount.ts'),
  '../utils/stampDuty': load('src/utils/stampDuty.ts'),
});
const claims = load('src/lib/claims.ts');
const c = {
  id: 'contract',
  assuranceId: 'a',
  actif: true,
  dateDebut: new Date('2020-01-01'),
  assurance: {
    id: 'a',
    tauxCouverture: 80,
    exclusions: ['b'],
    tiersPayant: true,
    delai: 30,
  },
};
const items = [
  { medicamentId: 'a', groupeTaxation: 'A', quantite: 1, sousTotal: 10000 },
  { medicamentId: 'b', groupeTaxation: 'B', quantite: 1, sousTotal: 2000 },
];
const f = { taxes: { a: 0, b: 19 }, paymentTypes: [{ type: 'CREDIT' }] };
test('tiers payant web et mobile : le client règle le complément et le timbre', () => {
  for (const mobile of [false, true]) {
    for (const [taux, due] of [
      [80, 2200],
      [75, 2700],
      [100, 200],
    ]) {
      const q = insurance.estimate(
        { ...c, tauxCouverture: taux },
        items.slice(0, 1),
        0,
        false,
        f,
        mobile,
      );
      assert.equal(q.ttc + 200 - q.part, due);
    }
  }
});
test('couverture des seules lignes éligibles, plafond et remise', () => {
  const a = insurance.estimate(c, items, 0, false, f, true);
  assert.equal(a.part, 8000);
  assert.equal(a.ttc + 200 - a.part, 4200);
  assert.equal(
    insurance.estimate(
      { ...c, assurance: { ...c.assurance, plafond: 7000 } },
      items,
      0,
      false,
      f,
      false,
    ).part,
    7000,
  );
  assert.equal(insurance.estimate(c, items, 1200, false, f, true).part, 7200);
  assert.equal(insurance.estimate(c, items, 0, true, f, false).ttc, 12380);
  assert.equal(
    insurance.estimate({ ...c, tauxCouverture: 100 }, items, 0, false, f, false)
      .part,
    10000,
  );
});
test('contrat expiré, désactivé ou montants falsifiés', async () => {
  assert.equal(
    insurance.validContract({ ...c, dateFin: new Date('2022-12-01') }),
    false,
  );
  assert.equal(insurance.validContract({ ...c, actif: false }), false);
  const db = {
    parametres: { findMany: async () => [{cle:'facturation.timbre.montant',valeur:'200'}] },
    assure: { findFirst: async () => c },
    couvertureVente: { create: async () => {} },
  };
  const create = (mode, part, total) =>
    insurance.reserveCoverage(
      db,
      'v',
      'c',
      { mode, assureId: 'contract', part, total },
      items,
      0,
      { modePrix: 'TTC', catalogueFiscal: f },
      true,
    );
  await assert.rejects(create('tiers', 9000, 12200), /actualisés/);
  await assert.rejects(create('tiers', 8000, 12000), /actualisés/);
  await create('tiers', 8000, 12200);
  await create('direct', 0, 12200);
});
test('trois retours partiels restituent exactement la part initiale', () => {
  const p = { mode: 'tiers', details: { lines: [{ quantity: 3, part: 100 }] } };
  assert.equal(
    [3, 2, 1].reduce(
      (n, remaining) =>
        n +
        insurance.creditAmount(p, [{ index: 0, quantity: 1, remaining }], 50),
      0,
    ),
    100,
  );
});
test('paiements partiels, soldes et trop-perçus', () => {
  const d = { statut: 'transmis', montantCouvert: 8000, montantRembourse: 0 };
  const p = claims.settlement(d, 'paiement', 3000);
  assert.equal(p.statut, 'partiel');
  assert.throws(() => claims.settlement({ ...d, ...p }, 'paiement', 5001));
  assert.equal(
    claims.settlement({ ...d, ...p }, 'paiement', 5000).statut,
    'rembourse',
  );
  assert.equal(
    claims.settlement(
      { ...d, statut: 'trop_percu', montantRembourse: 9000 },
      'restitution',
      1000,
    ).statut,
    'rembourse',
  );
  assert.throws(() =>
    claims.settlement({ ...d, statut: 'rejete' }, 'paiement', 1000),
  );
});
test('caisse : une seule créance, patient seul encaissé et retour après paiement', async () => {
  const { recordCash } = load('src/lib/cash-ledger.ts', {
    './insurance': insurance,
  });
  let v, d;
  const cash = [],
    created = new Set();
  const db = {
    vente: { findUniqueOrThrow: async () => v },
    encaissement: { upsert: async (q) => cash.push(q.create.montant) },
    couvertureVente: {
      updateMany: async () => {
        if (created.has(v.id)) return { count: 0 };
        created.add(v.id);
        return { count: 1 };
      },
    },
    dossierRemboursement: {
      create: async ({ data }) => {
        assert.ok(!d);
        d = data;
      },
      findFirstOrThrow: async () => d,
      update: async ({ data }) => Object.assign(d, data),
    },
  };
  const sale = (id, total, part, mode, origine) => ({
    id,
    statut: 'terminee',
    typeFacture: origine ? 'FA' : 'FV',
    total,
    prise: {
      mode,
      total,
      part,
      origine,
      venteId: id,
      details: { assuranceId: 'a' },
    },
  });
  v = sale('v', 12200, 8000, 'tiers');
  await recordCash(db, 'v');
  await recordCash(db, 'v');
  assert.equal(d.montantPayeClient, 4200);
  d.montantRembourse = 8000;
  v = sale('fa', 12000, 8000, 'tiers', 'v');
  await recordCash(db, 'fa');
  assert.equal(d.statut, 'trop_percu');
  v = sale('direct', 12200, 0, 'direct');
  await recordCash(db, 'direct');
  assert.deepEqual(cash, [4200, 4200, -4000, 12200]);
});
const catalogue = {
  taxes: f.taxes,
  paymentTypes: [
    'ESPECES',
    'MOBILEMONEY',
    'VIREMENT',
    'CARTEBANCAIRE',
    'CHEQUES',
    'AUTRE1',
    'AUTRE2',
  ].map((type) => ({ type })),
};
test('devis tiers payant sur le web et Android avec motifs d’indisponibilité', async () => {
  const db = {
    configurationESECeF: {
      findFirstOrThrow: async () => ({
        catalogueFiscal: catalogue,
        modePrix: 'TTC',
      }),
    },
    medicament: {
      findMany: async () => [{ id: 'a', prix: 10000, groupeTaxation: 'A' }],
    },
    assure: {
      findMany: async () =>
        [true, false].map((tiersPayant) => ({
          ...c,
          numeroPolice: '0005',
          assurance: { ...c.assurance, tiersPayant },
        })),
    },
  };
  for (const mobile of [false, true]) {
    const { contrats } = await insurance.quotes(
      db,
      { clientId: 'client', items: [items[0]] },
      mobile,
    );
    assert.equal(contrats[0].tiers, true);
    assert.equal(contrats[0].paymentCode, 'AUTRE1');
    assert.equal(contrats[0].part, 8000);
    assert.equal(contrats[1].tiers, false);
    assert.match(contrats[1].motif, /désactivé/);
  }
});

test('vente web et Android sans CREDIT : code conservé et ventilation de la facture', async () => {
  for (const mobile of [false, true]) {
    let saved;
    const db = {
      parametres: { findMany: async () => [{cle:'facturation.timbre.montant',valeur:'200'}] },
    assure: { findFirst: async () => c },
      parametres: {
        findMany: async () => [
          { cle: 'facturation.timbre.montant', valeur: '200' },
        ],
      },
      couvertureVente: {
        create: async ({ data }) => {
          saved = data;
        },
      },
    };
    await insurance.reserveCoverage(
      db,
      'vente',
      'patient',
      {
        mode: 'tiers',
        assureId: c.id,
        part: 8000,
        total: 10200,
        paymentCode: 'ESPECES',
      },
      [items[0]],
      0,
      { modePrix: 'TTC', catalogueFiscal: catalogue },
      mobile,
    );
    assert.equal(saved.details.paymentCode, 'AUTRE1');
    const payment = insurance.splitPayment(
      { name: 'ESPECES', amount: 10200 },
      saved.part,
      catalogue,
      saved.details.paymentCode,
    );
    assert.deepEqual(payment, [
      { name: 'ESPECES', amount: 2200 },
      { name: 'AUTRE1', amount: 8000 },
    ]);
    const displayed = insurance.receiptPayments(payment, saved);
    assert.equal(displayed[1].type, 'AUTRE1 (ASSURANCE)');
    assert.equal(payment[1].type, undefined);
    assert.deepEqual(insurance.receiptPayments(payment, null), payment);
  }
});
test('couverture totale, règlement ordinaire et avoir conservant le mode original', () => {
  const patient = { name: 'MOBILEMONEY', amount: 5000 };
  assert.deepEqual(insurance.splitPayment(patient, 5000, catalogue), [
    { name: 'AUTRE1', amount: 5000 },
  ]);
  assert.deepEqual(insurance.splitPayment(patient, 0, null), [patient]);
  const both = { paymentTypes: [...catalogue.paymentTypes, ...f.paymentTypes] };
  assert.equal(insurance.insurancePayment(both), 'CREDIT');
  assert.equal(
    insurance.splitPayment(patient, 4000, both, 'AUTRE1')[1].name,
    'AUTRE1',
  );
  assert.throws(
    () => insurance.splitPayment(patient, 4000, f, 'AUTRE1'),
    /indisponible/,
  );
  assert.throws(
    () =>
      insurance.splitPayment(patient, 4000, {
        paymentTypes: [{ type: 'ESPECES' }],
      }),
    /indisponible/,
  );
  assert.throws(
    () => insurance.splitPayment(patient, 6000, catalogue),
    /invalide/,
  );
});
