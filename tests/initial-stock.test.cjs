const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => deps[name] ?? require(name));
  return exports;
}

async function createProduct(fields) {
  let product;
  const lots = [], events = [];
  const tx = {
    $executeRaw: async () => {},
    medicament: {
      create: ({data}) => product = {id:'product', ...data},
      update: ({data}) => product = {...product, ...data},
      findUniqueOrThrow: () => product,
    },
    lotStock: {
      create: ({data}) => { lots.push(data); return data; },
      findMany: ({where}) => lots.filter(l => l.statut === where.statut && l.dateExpiration >= where.dateExpiration.gte),
    },
    mouvementStock: {create: ({data}) => events.push(data)},
    medicamentRayon: {updateMany: () => {}},
  };
  const {POST} = load('src/app/api/medicaments/route.ts', {
    '@/lib/prisma': {prisma: {$transaction: run => run(tx)}},
    '@/lib/session': {requireUser: () => ({id:'user'})},
    '@/lib/stock-ledger': load('src/lib/stock-ledger.ts'),
    '@/lib/catalogue/server': {}, '@/lib/api-error': {},
    '@/lib/invoice-scope': {assertSupportedInvoice: () => {}},
  });
  const response = await POST({json: () => ({
    nom:'Test', prix:100, seuilAlerte:2, dateExpiration:'2099-01-01', quantiteStock:12, ...fields,
  })});
  return {status:response.status, body:await response.json(), lots, events, product};
}

test('initial stock is sellable immediately and booked once', async () => {
  const {status, body, lots, events} = await createProduct({numeroLot:' LOT-123 '});
  assert.equal(status, 201);
  assert.equal(body.quantiteStock, 12);
  assert.equal(lots.length, 1);
  assert.equal(lots[0].numero, 'LOT-123');
  assert.equal(lots[0].statut, 'disponible');
  assert.deepEqual(events.map(e => [e.type,e.quantite]), [['entree',12]]);
});
test('zero stock needs no lot', async () => {
  const {status, body, lots} = await createProduct({quantiteStock:0});
  assert.equal(status, 201);
  assert.equal(body.quantiteStock, 0);
  assert.equal(lots.length, 0);
});
test('missing, blank or expired lot cannot silently create unavailable stock', async () => {
  for (const fields of [{}, {numeroLot:'   '}, {numeroLot:'A', dateExpiration:'2000-01-01'}]) {
    const {status, product} = await createProduct(fields);
    assert.equal(status, 400);
    assert.equal(product, undefined);
  }
});
