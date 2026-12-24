const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('fs');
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
  )(out, (k) => deps[k] || require(k));
  return out;
}
const excel = load('src/utils/excel.ts');
const { register, registrySheets, status, closing } = load(
  'src/lib/insurance-register.ts',
  { '../utils/excel': excel },
);
const today = new Date('2026-02-28');
const company = {
  id: '1',
  nom: 'Mutuelle',
  tauxCouverture: 80,
  jourArrete: 31,
  delai: 30,
};
const member = {
  clientId: '001',
  client: { prenom: 'A', nom: 'B' },
  assuranceId: '1',
  numeroPolice: '001234',
  actif: true,
  dateDebut: new Date('2026-01-01'),
  dateFin: today,
};
test('Arrêté mensuel inclusif, mois court, année bissextile et changement d’année', () => {
  assert.equal(closing(today, null), null);
  assert.deepEqual(closing(today, 31), today);
  assert.deepEqual(closing(new Date('2028-02-01'), 30), new Date('2028-02-29'));
  assert.deepEqual(closing(new Date('2026-12-30'), 25), new Date('2027-01-25'));
});
test('Fin incluse à Niamey, contrats expirés, suspendus et futurs', () => {
  assert.equal(status(member, today), 'Fin sous 30 j');
  assert.equal(
    status(member, excel.excelDay('2026-02-28T23:01:00Z')),
    'Expiré',
  );
  assert.equal(status({ ...member, actif: false }, today), 'Suspendu');
  assert.equal(status(member, new Date('2025-12-31')), 'À venir');
});
async function reopen(sheets) {
  const book = await excel.workbook(sheets);
  const copy = new (require('exceljs').Workbook)();
  await copy.xlsx.load(await book.xlsx.writeBuffer());
  return copy;
}
test('Classeur complet, pagination, police texte, taux et dates Excel', async () => {
  const [a] = register(
    [company],
    Array.from({ length: 43 }, (_, i) => ({
      ...member,
      numeroPolice: i ? 'P' + i : member.numeroPolice,
    })),
    today,
  );
  assert.equal(a.people, 1);
  assert.equal(a.covered, 1);
  const wb = await reopen(registrySheets([a], a.contracts));
  const sheet = wb.getWorksheet('Assurés');
  assert.equal(sheet.getTable('Registre2').table.tableRef, 'A4:J47');
  assert.equal(sheet.getCell('C5').value, '001234');
  assert.equal(sheet.getCell('G5').value, 0.8);
  assert.deepEqual(sheet.getCell('I5').value, today);
  assert.equal(sheet.views[0].ySplit, 4);
  assert.equal(sheet.getCell('C47').value, 'P42');
});
test('Totaux filtrables, texte littéral et feuille sans données', async () => {
  const wb = await reopen([
    {
      name: 'Test',
      headers: ['Nom', 'Total'],
      rows: [
        ['=1+1', 7000],
        ['B', 200],
      ],
      money: [1],
      sums: [1],
    },
    { name: 'Vide', headers: ['Nom', 'Date'], rows: [] },
  ]);
  const s = wb.getWorksheet('Test');
  assert.equal(s.getCell('A5').value, '=1+1');
  assert.equal(s.getCell('B7').value.result, 7200);
  assert.match(s.getCell('B7').value.formula, /SUBTOTAL/);
  assert.match(s.getCell('B5').numFmt, /FCFA/);
  assert.equal(wb.getWorksheet('Vide').getCell('A4').value, 'Nom');
});
