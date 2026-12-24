const { test }=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');
function load(file,resolve=require){const module={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(resolve,module,module.exports);return module.exports;}
const search=load('src/lib/catalogue/search.ts');const words=load('src/utils/amountInWords.ts');const print=load('src/utils/printCertifiedInvoice.ts',name=>name==='./amountInWords'?words:require(name));
const records=Array.from({length:200},(_,i)=>({id:String(i),nom:i===0?'Sérum physiologique':`Référence ${i}`,prix:100,quantiteStock:i===1?0:20,categorie:i%2?'Hygiène':'Médicaments',codeBarres:`123456${String(i).padStart(4,'0')}`,dateExpiration:'2099-01-01'}));
test('200 articles: page rendering bounded to 12, last page and out-of-range page clamped',()=>{assert.equal(search.paginate(records,1,12).items.length,12);const last=search.paginate(records,999,12);assert.equal(last.page,17);assert.equal(last.items.length,8);assert.equal(last.end,200);assert.equal(search.paginate([],99,12).page,1);});
test('search matches accents, category, dosage and exact barcode; expired stock excluded',()=>{assert.equal(search.filterProducts(records,'serum','','',Date.now())[0].id,'0');assert.equal(search.filterProducts(records,records[12].codeBarres,'',true).length,1);assert.equal(search.filterProducts([{...records[0],dosage:'500 mg'}],'500 serum','',true).length,1);assert.equal(search.sellable({...records[0],dateExpiration:'2020-01-01'}),false);assert.equal(search.filterProducts(records,'','',true).length,199);});
test('French amount words respect hundreds and thousands',()=>{assert.equal(words.amountInWords(230860),'deux cent trente mille huit cent soixante');assert.equal(words.amountInWords(-750000),'sept cent cinquante mille');assert.equal(words.amountInWords(71),'soixante et onze');assert.equal(words.amountInWords(80),'quatre-vingts');assert.equal(words.amountInWords(200000),'deux cent mille');});
const invoice={pharmacieName:'Point',raisonSociale:'Entreprise',nif:'TEST',adresse:'Niamey',telephone:'',email:'',typeFacture:'FV',numeroFacture:'TEST',operateur:'Opérateur',isf:'TEST',items:[{nom:'Article <script>alert(1)</script>',quantite:1,prixUnitaire:750000,montant:750000,groupeTaxation:'B'}],totauxParGroupe:{B:{totalHT:630252,totalTVA:119748,tauxTVA:19}},totalTVA:119748,totalTTC:750000,paiements:[{type:'ESPECES',montant:750000}],securityElements:{codeSECeFDGI:'TEST-NON-CERTIFIE',nim:'TEST',compteurs:'TEST',dateHeure:'14/10/2026 11:08:23',qrCodeData:'TEST NON CERTIFIE'}};
test('sale document preserves section order, escapes user text and generates QR locally',async()=>{const html=await print.buildCertifiedInvoiceHtml(invoice);assert.ok(html.indexOf('class="top"')<html.indexOf('class="title"'));assert.ok(html.indexOf('<table>')<html.indexOf('class="summary"'));assert.ok(html.indexOf('class="words"')<html.indexOf('class="security"'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('<svg'));assert.ok(!html.includes('api.qrserver.com'));});
test('credit note is negative, references original, and duplicate keeps explicit label',async()=>{const html=await print.buildCertifiedInvoiceHtml({...invoice,typeFacture:'FA',isCopie:true,referenceFactureOriginale:'ORIGINAL-TEST'});assert.ok(html.includes('DUPLICATA FACTURE D’AVOIR'));assert.ok(html.includes('ORIGINAL-TEST'));assert.ok(html.includes('-750.000'));assert.ok(html.includes('>1<'));assert.ok(html.includes('>-750.000<'));assert.ok(!html.includes('--750.000')); });
test('printing refuses absent security and credit without an original reference',async()=>{await assert.rejects(()=>print.buildCertifiedInvoiceHtml({...invoice,securityElements:{}}));await assert.rejects(()=>print.buildCertifiedInvoiceHtml({...invoice,typeFacture:'FA'}));});
const discount=load('src/lib/discount.ts');const stamp=load('src/utils/stampDuty.ts');const totals=load('src/lib/catalogue/totals.ts',name=>name==='@/lib/discount'?discount:name==='@/utils/stampDuty'?stamp:require(name));
test('same catalog price: TTC includes tax, HT adds synchronized rate; no factor 100',()=>{const cart=[{medicament:{prix:1190,groupeTaxation:'B'},quantite:2,remise:0,remiseType:'PERCENT'}];const ttc=totals.computeCartTotals(cart,0,'PERCENT','TTC',{b:19},1e9,0);assert.equal(ttc.total,2380);assert.equal(ttc.tva,380);const ht=totals.computeCartTotals(cart,0,'PERCENT','HT',{b:19},1e9,0);assert.equal(ht.total,2832);});
test('documented 50 percent discount and supplementary decimal discounts follow integer unit prices',()=>{
 const calc=(quantity,value,type='PERCENT')=>totals.computeCartTotals([{medicament:{prix:1000,groupeTaxation:'B'},quantite:quantity,remise:0,remiseType:'PERCENT'}],value,type,'TTC',{b:19},1e9,0);
 assert.equal(calc(4,50).total,2000);
 assert.equal(calc(3,12.5).total,2625);
 assert.equal(calc(3,12.35).total,2631);
 assert.ok(Math.abs(calc(3,12.35).roundingAdjustment-1.5)<1e-9);
 assert.equal(calc(3,150,'AMOUNT').total,2850);
 assert.equal(calc(3,150.75,'AMOUNT').total,2850);
 assert.ok(Math.abs(calc(3,150.75,'AMOUNT').roundingAdjustment-.75)<1e-9);
 assert.equal(calc(3,200,'AMOUNT').total,2799);
 assert.equal(calc(3,200,'AMOUNT').roundingAdjustment,-1);
});

test('fiscal print preserves fractional quantities and HT unit prices',async()=>{const html=await print.buildCertifiedInvoiceHtml({...invoice,modePrix:'ht',items:[{...invoice.items[0],quantite:3.25,prixUnitaire:800,montant:2600}],totauxParGroupe:{B:{totalHT:2600,totalTVA:494,tauxTVA:19}},totalTVA:494,totalTTC:3094});assert.ok(html.includes('>3,25<'));assert.ok(html.includes('P.U. HT'));assert.ok(html.includes('>800<'));});

const scope=load('src/lib/invoice-scope.ts');
test('new certifications restricted to FV FA and A B C D plus stamp; specific taxes rejected',()=>{for(const type of ['FV','FA'])scope.assertSupportedInvoice(type,[{taxGroup:'A'},{taxGroup:'B'},{taxGroup:'C'},{taxGroup:'D'}]);const stamp={taxGroup:'L',code:'TIMBRE',quantity:1};scope.assertSupportedInvoice('FV',[stamp]);assert.throws(()=>scope.assertSupportedInvoice('FA',[stamp]),/timbre/);for(const type of ['FT','EV','EA','ET'])assert.throws(()=>scope.assertSupportedInvoice(type,[]));for(const taxGroup of ['E','F','G','L'])assert.throws(()=>scope.assertSupportedInvoice('FV',[{taxGroup}]));assert.throws(()=>scope.assertSupportedInvoice('FV',[{taxGroup:'B',taxSpecificAmount:100}]));});
test('printing rejects inconsistent VAT, HT or line totals and identifies the price mode',async()=>{await assert.rejects(()=>print.buildCertifiedInvoiceHtml({...invoice,totalTVA:119749}));await assert.rejects(()=>print.buildCertifiedInvoiceHtml({...invoice,items:[{...invoice.items[0],montant:749999}]}));const html=await print.buildCertifiedInvoiceHtml(invoice);assert.ok(html.includes('Montant TTC'));assert.ok(html.includes('Total H.T. [B] 19%'));});
test('cashier is escaped in the footer after security elements on originals and copies',async()=>{
 for(const paperWidthMm of [58,80,undefined]){
  for(const isCopie of [true,false]){
   const html=await print.buildCertifiedInvoiceHtml({...invoice,paperWidthMm,isCopie,caissier:'Aïcha <Test>'});
   assert.ok(html.includes('Caissier : Aïcha &lt;Test&gt;</strong></footer>'));
   assert.ok(html.indexOf('class="cashier"')>html.indexOf('class="security"'));
  }
 }
 assert.ok(!(await print.buildCertifiedInvoiceHtml(invoice)).includes('class="cashier"'));
});
test('SFE 5, 26, 7, 25, 10: layout, fiscal labels and signed amounts',async()=>{
 const samples=require('./fixtures/sfe-print.json');
 for(const paperWidthMm of [undefined,58,80]){
 const [ht,stamp,credit,discount,isb]=await Promise.all(samples.map(d=>print.buildCertifiedInvoiceHtml({...d,paperWidthMm})));
 for(const html of [ht,stamp,credit,discount,isb]){
 for(const label of ['SECeF Heure : 11:08:23','Date : 16/12/2026 11:08:23','SECeF NIM : DEMO-1','SECeF Compteurs :','Code SECeF/DGI','(A-EX)','EXONERES','Montants en FCFA','Moyen de paiement : ESPECES'])assert.ok(html.includes(label),label);
 assert.ok(!html.includes('SECeF date et heure'));
 }
 for(const value of ['2,5','3,25','P.U. HT','Montant HT','Total H.T. [C] 10%','5.625'])assert.ok(ht.includes(value));
 for(const value of ['(L)','TIMBRE[L]','Nombre d’articles : 3','2.190','P.U. TTC'])assert.ok(stamp.includes(value));
 for(const value of ['Référence de facture SECeF : DEMO-1-25','Motif de l’avoir : Annulation totale','-1.050','-4.500','moins quatre mille cinq cents francs CFA'])assert.ok(credit.includes(value));
 assert.ok(discount.includes('Remise 10% · Prix initial : 1.190 FCFA'));
 assert.ok(isb.includes('PRECOMPTE ISB [A] 2%'));
 }
});
test('security time comes from the fiscal record, credit reason is escaped and printed once',async()=>{
 const data=require('./fixtures/sfe-print.json')[2];
 await assert.rejects(()=>print.buildCertifiedInvoiceHtml({...data,securityElements:{...data.securityElements,dateHeure:'16/12/2026'}}),/Heure SECeF/);
 const motifAvoir='Retour <A>';
 const html=await print.buildCertifiedInvoiceHtml({...data,motifAvoir,commentaires:[motifAvoir,'Autre note']});
 assert.equal(html.split('Retour &lt;A&gt;').length,2);
 assert.ok(html.includes('Autre note'));
});

function invoiceRoute(endpoint, record, authenticate = async () => {}, settings = {}) {
  const deps = {
    '@/lib/client-receipt':load('src/lib/client-receipt.ts'),
    '@/lib/insurance': load('src/lib/insurance.ts', name=>name==='./discount'?load('src/lib/discount.ts'):name==='../utils/stampDuty'?load('src/utils/stampDuty.ts'):require(name)),
    '@/lib/session': { requireUser: authenticate },
    '@/lib/prisma': { prisma: { parametres: settings, factureESECeF: {
      findFirst: async ({where}) => where.id === 'f1' || where.venteId === 'v1' ? record : null,
      findMany: async () => [record], count: async () => 1,
    } } },
    '@/lib/api-error': load('src/lib/api-error.ts'),
    '@/utils/printCertifiedInvoice': print,
    '@/utils/amountInWords': words,
  };
  const route = load('src/app/api/invoice/' + endpoint + '/route.ts', name => deps[name] || require(name));
  return query => route.GET(new (require('next/server').NextRequest)('http://localhost/api/invoice/' + endpoint + '?' + query));
}

function storedSale() {
  const record = {
    mode: 'ttc', type: 'FV', operator: { name: 'Opérateur' },
    _issuer: { nomEtablissement: 'Pharmacie' },
    _security: { codeSECeFDGI: 'DEMO', nim: 'DEMO-1', counters: '1/1 FV', dateTime: '16/12/2026 11:08:23', qrCode: 'DEMO-QR' },
    items: [
      { name: 'Article', taxGroup: 'A', price: 6000, quantity: 1 },
      { name: 'Timbre', taxGroup: 'L', price: 200, quantity: 1 },
    ],
    _totals: { total: 6200, vtotal: 0, haa: 6000, vaa: 0, ta: 0, hal: 200, val: 0, tl: 0 },
    payment: [{ name: 'ESPECES', amount: 6200 }],
  };
  return { id: 'f1', numeroFacture: 'FC-1', statut: 'certifiee', requestData: JSON.stringify(record),
    vente: { id: 'v1', vendeur: 'Aïcha', items: [{ id: 'a1', libelle: 'Article' }] } };
}

test('Original and duplicate use the same certified A4 snapshot without changing the mobile JSON', async () => {
  const get = invoiceRoute('document', storedSale());
  const original = await get('venteId=v1&format=preview');
  assert.equal(original.status, 200);
  assert.match(original.headers.get('cache-control'), /no-store/);
  const { html } = await original.json();
  assert.doesNotMatch(html, /onclick=|DUPLICATA/);
  const copy = await (await get('factureId=f1&copie=1&format=html')).text();
  assert.match(copy, /DUPLICATA FACTURE DE VENTE/);
  assert.match(copy, /window.print\(\)/);
  for (const body of [html, copy]) {
    for (const label of ['SECeF Heure : 11:08:23', 'Article (A-EX)', 'TIMBRE[L]', 'ESPECES', '6.200', 'Caissier : Aïcha', '<svg']) {
      assert.ok(body.includes(label), label);
    }
  }
  const json = await (await get('venteId=v1')).json();
  assert.deepEqual(json.paiements, [{ name: 'ESPECES', amount: 6200 }]);
});

test('Preview still requires a session and a complete certified snapshot', async () => {
  const query = 'venteId=v1&format=preview';
  const unauthenticated = invoiceRoute('document', storedSale(), async () => { throw Error('SESSION_REQUIRED'); });
  assert.equal((await unauthenticated(query)).status, 401);
  const incomplete = invoiceRoute('document', { ...storedSale(), requestData: '{}' });
  const response = await incomplete(query);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Instantané fiscal incomplet/);
});

test('History includes stamp from certification and falls back to stored sale lines for older invoices', async () => {
  const sale = storedSale();
  const get = invoiceRoute('certified', sale);
  const lines = async () => (await (await get('')).json()).factures[0].vente;
  assert.equal((await lines()).itemsCount, 2);
  assert.equal((await lines()).items[1].groupeTaxation, 'L');
  sale.requestData = '{}';
  assert.equal((await lines()).items[0].id, 'a1');
});

test('Catalogue B: interpreting 1000 as HT or TTC works in either pharmacy mode', () => {
  for (const mode of ['HT','TTC']) {
    for (const [input, ht, vat, ttc] of [['HT',1000,190,1190],['TTC',840,160,1000]]) {
      const p = totals.priceBreakdown(1000, input, mode, 19);
      assert.deepEqual(p, {ht,vat,ttc,stored:mode==='HT'?ht:ttc,adjusted:false});
      const sale = totals.computeCartTotals([{medicament:{prix:p.stored,groupeTaxation:'B'},quantite:1,remise:0,remiseType:'PERCENT'}],0,'PERCENT',mode,{b:19},5001,0);
      assert.equal(sale.total,ttc);
    }
  }
  assert.equal(totals.priceBreakdown(1000,'TTC','HT',0).stored,1000);
  assert.equal(totals.priceBreakdown(3,'TTC','HT',19).adjusted,true);
  assert.equal(totals.fiscalRate({},'b'),null);
});

const services = load('src/lib/catalogue/prestations.ts');
test('SFE 9 and 10 in HT and TTC reproduce group totals, ISB and A4 order',async()=>{
  const base=require('./fixtures/sfe-print.json')[4];
  for(const [mode,group,rate,vat,isb,payable] of [
    ['HT','B',5,452,262,5494],['HT','A',2,452,105,5337],
    ['TTC','B',5,380,239,5019],['TTC','A',2,380,96,4876],
  ]){
    const lines = [{groupeTaxation:'B',quantite:2,prixUnitaire:mode==='HT'?1190:1000},{groupeTaxation:'A',quantite:3,prixUnitaire:800}];
    const summary=services.serviceTotals(lines,mode,{a:0,b:19},rate);
    assert.deepEqual([summary.tva,summary.isb,summary.payable],[vat,isb,payable]);
    const html=await print.buildCertifiedInvoiceHtml({...base,modePrix:mode.toLowerCase(),isbTaux:group,isbTotal:isb,
      totalTVA:vat,totalTTC:payable,paiements:[{type:'ESPECES',montant:payable}],
      client:group==='A'?base.client:{nom:'Clinique de la Concorde'},
      totauxParGroupe:{B:{totalHT:summary.baseTotal-2400,totalTVA:vat,tauxTVA:19},A:base.totauxParGroupe.A}});
    const label='PRECOMPTE ISB ['+group+'] '+rate+'%';
    assert.ok(html.indexOf('TOTAL TVA')<html.indexOf(label) && html.indexOf(label)<html.indexOf('TOTAL TTC'));
    assert.ok(html.includes('P.U. '+mode));
    assert.ok(html.includes('Montant '+mode));
    assert.ok(html.includes(payable.toLocaleString('de-DE')));
    assert.equal(html.includes('NIF : 1111'),group==='A');
  }
});
test('Services C and D use their own synchronized rates',()=>{
  assert.equal(services.serviceUnitPrice(1000,'TTC',10),1100);
  assert.equal(services.serviceUnitPrice(1000,'TTC',5),1050);
});

test('RCCM on A4 and Android respects the original issuer and preserves signed records', async () => {
  const sale = storedSale();
  sale.configuration = { actif: true, nif: '123' };
  const record = {...JSON.parse(sale.requestData), nif:'123'};
  sale.requestData = JSON.stringify(record);
  const get = invoiceRoute('document', sale, undefined, {findUnique: async ({where}) => {
    assert.equal(where.cle, 'entreprise.rccm');
    return {valeur: ' NE-DEMO/001 '};
  }});
  assert.equal((await (await get('venteId=v1')).json()).rccm, 'NE-DEMO/001');
  const html = await (await get('factureId=f1&copie=1&format=html')).text();
  assert.ok(html.includes('NIF : 123</div><div>RCCM : NE-DEMO/001'));
  assert.equal(sale.requestData, JSON.stringify(record));
  sale.configuration.nif = '999';
  assert.equal((await (await get('venteId=v1')).json()).rccm, undefined);
  sale.configuration = {actif:false,nif:'123'};
  assert.equal((await (await get('venteId=v1')).json()).rccm, undefined);
  sale.configuration.actif = true;
  record._issuer.rccm = 'ORIGINAL';
  sale.requestData = JSON.stringify(record);
  assert.equal((await (await get('venteId=v1')).json()).rccm, 'ORIGINAL');
});

test('A4 et ticket mobile identifient uniquement la ligne assurance sans réécrire la facture', async () => {
  const sale=storedSale();
  sale.vente.prise={mode:'tiers',part:4800};
  const payment=[{name:'ESPECES',amount:1400},{name:'AUTRE1',amount:4800}];
  sale.requestData=JSON.stringify({...JSON.parse(sale.requestData),payment});
  const get=invoiceRoute('document',sale);
  const {paiements}=await (await get('venteId=v1')).json();
  assert.deepEqual(paiements,[payment[0],{...payment[1],type:'AUTRE1 (ASSURANCE)'}]);
  const {html}=await (await get('venteId=v1&format=preview')).json();
  for(const text of ['AUTRE1 (ASSURANCE)','4.800','1.400','6.200']) assert.ok(html.includes(text),text);
  const client=await (await get('venteId=v1&format=preview&client=1')).json();
  assert.equal(client.clientReceipt,true);
  assert.match(client.html,/1.400 FCFA/);
  assert.doesNotMatch(client.html,/ASSURANCE|AUTRE1|4.800|6.200|DEMO-QR/i);
  assert.deepEqual(JSON.parse(sale.requestData).payment,payment);
});
