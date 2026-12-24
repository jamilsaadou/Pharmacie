const{test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');
function load(file,resolve=require){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(resolve,m,m.exports);return m.exports;}
const refs=load('src/utils/esecefReference.ts');const{creditSource,selectCreditLines}=load('src/lib/credit-notes.ts',n=>n==='./invoice-scope'?load('src/lib/invoice-scope.ts'):n==='./prisma'?{prisma:{}}:n==='@/utils/esecefReference'?refs:require(n));
const original={id:'original',statut:'certifiee',numeroFacture:'vente',vente:{items:[{medicamentId:'med'}]},requestData:JSON.stringify({type:'FV',mode:'ttc',client:{name:'Entreprise fictive',nif:'1111'},_security:{nim:'ET-TEST-1',counters:'3/9 FV',dateTime:'test'},_issuer:{taxRates:{b:19}},_totals:{total:2631},items:[{name:'Prix historique',quantity:3,price:877,originalPrice:1000,priceModification:'Remise 12.35%',taxGroup:'B'}]})};
test('credit source preserves certified client, unit prices, discounts and fiscal reference',()=>{const s=creditSource(original,[]);assert.equal(s.reference,'ET-TEST-1-9');assert.equal(s.client.nif,'1111');assert.equal(s.items[0].price,877);assert.equal(s.items[0].priceModification,'Remise 12.35%');assert.equal(s.items[0].remaining,3);});
test('pending and certified credits reserve quantities; cancelled credits release their quantities',()=>{const make=(quantity,statut)=>({statut,vente:{statut:statut==='annulee'?'annulee':'en_cours'},requestData:JSON.stringify({_creditOrigin:{originalId:'original',lines:[{index:0,quantity}]}})});assert.equal(creditSource(original,[make(1,'certifiee'),make(1,'en_attente'),make(1,'annulee')]).items[0].remaining,1);});
test('historical credits are included and non-certified source documents are rejected',()=>{const legacy={statut:'certifiee',vente:{statut:'terminee',factureReference:'ET-TEST-1-9',items:[{medicamentId:'med',quantite:2}]},requestData:'{}'};assert.equal(creditSource(original,[legacy]).items[0].remaining,1);assert.throws(()=>creditSource({...original,statut:'en_attente'},[]),/certifiée/);});
test('credit source retains ISB and rejects unsupported fiscal groups',()=>{const record=JSON.parse(original.requestData);record.isb='A';assert.equal(creditSource({...original,requestData:JSON.stringify(record)},[]).isb,'A');record.items[0].taxGroup='G';assert.throws(()=>creditSource({...original,requestData:JSON.stringify(record)},[]),/groupes A, B, C et D/);});

for(const mode of ['ht','ttc']) test('cas 26 '+mode+' : avoir complet et partiel sans remboursement du timbre',async()=>{
  const record=JSON.parse(original.requestData);
  record.mode=mode;
  record._issuer.taxRates.a=0;
  record._totals={total:2190,hal:200};
  record.items=[
    {name:'Paracétamol',taxGroup:'A',price:800,quantity:1},
    {name:'Gel',taxGroup:'B',price:mode==='ht'?1000:1190,quantity:1},
    {name:'Timbre',code:'TIMBRE',taxGroup:'L',price:200,quantity:1}
  ];
  const invoice={...original,requestData:JSON.stringify(record)};
  const source=creditSource(invoice,[]);
  assert.equal(source.hasStamp,true);
  assert.deepEqual(source.items.map(i=>i.taxGroup),['A','B']);
  const created=[],stock=[],saved=[];
  invoice.vente.items=[{id:'a'},{id:'b'}];
  const tx={
    $executeRaw:async()=>{},configurationESECeF:{findUnique:async()=>({nim:'ET-TEST-1'})},
    factureESECeF:{findUnique:async()=>invoice,findMany:async()=>[],create:async({data})=>saved.push(JSON.parse(data.requestData))},
    vente:{create:async({data})=>({...data,id:'credit'})},
    itemVente:{create:async({data})=>{created.push(data);return {id:data.code};}}
  };
  const modules={
    '@/lib/prisma':{prisma:{$transaction:fn=>fn(tx)}},
    '@/lib/sales-access':{assertSalesAccess:()=>{}},
    '@/lib/session':{requireUser:async()=>({id:'u'})},
    '@/lib/stock-ledger':{returnStock:async(_,id)=>stock.push(id)},
    '@/lib/cash-ledger':{cashLock:async()=>{},activeCash:async()=>null},
    '@/lib/api-error':load('src/lib/api-error.ts'),
    '@/lib/credit-notes':{creditSource,selectCreditLines,findCredits:async()=>[]},
    '@/lib/invoice-number':{nextInvoiceNumber:async()=>'FA-1'},
    '@/utils/esecefReference':refs
  };
  const {POST}=load('src/app/api/invoice/credit/route.ts',n=>modules[n]||require(n));
  const post=indices=>POST({json:async()=>({originalId:invoice.id,requestKey:'credit-test-000026',returnToStock:true,
    lines:indices.map(index=>({index,quantity:1}))})});
  assert.equal((await post([0,2])).status,400);
  assert.equal(created.length,0);
  const full=await post([0,1]);
  assert.equal(full.status,201);
  assert.equal((await full.json()).total,1990);
  assert.deepEqual(created.map(i=>i.groupeTaxation),['A','B']);
  assert.deepEqual(stock,['a','b']);
  assert.deepEqual(saved[0]._creditOrigin.lines.map(l=>l.index),[0,1]);
  assert.equal((await (await post([1])).json()).total,1190);
  const partial={statut:'certifiee',requestData:JSON.stringify({_creditOrigin:{originalId:original.id,lines:[{index:1,quantity:1}]}})};
  assert.deepEqual(creditSource(invoice,[partial]).items.map(i=>i.remaining),[1,0]);
  assert.equal(JSON.parse(invoice.requestData)._totals.total,2190);
});
test('timbre intercalé : les indices certifiés restent stables',()=>{
  const record=JSON.parse(original.requestData);
  record.items.unshift({taxGroup:'L',price:200,quantity:1});
  const source=creditSource({...original,requestData:JSON.stringify(record)},[]);
  assert.throws(()=>selectCreditLines(source,[{index:0,quantity:1}]),/non remboursable/);
  assert.equal(selectCreditLines(source,[{index:1,quantity:2}])[0].price,877);
});
