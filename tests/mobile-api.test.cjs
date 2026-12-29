const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,resolve=require){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>name==='@/lib/operational-data'?load('src/lib/operational-data.ts'):resolve(name),m,m.exports);return m.exports;}
const validation=load('src/lib/mobile/validation.ts');
const context=load('src/lib/mobile/context.ts');
const fixture={requestKey:'sale-request-123456',items:[{medicamentId:'med-1',quantite:2}],methodePaiement:'especes'};
test('mobile validation rejects injected operators, prices, fractional stock and unbounded lists',()=>{
 for(const b of [{...fixture,operateurId:'other'},{...fixture,total:1},{...fixture,skipCertification:true},{...fixture,items:[{medicamentId:'med-1',quantite:0.5}]},{...fixture,items:[{medicamentId:'med-1',quantite:1,prixUnitaire:1}]},{...fixture,requestKey:'short'}])assert.throws(()=>validation.saleInput(b),e=>e.status===400);
 assert.deepEqual(validation.saleInput(fixture),fixture);
 assert.equal(validation.canonical({a:1,b:2}),validation.canonical({b:2,a:1}));
 assert.throws(()=>validation.pageParams(new URLSearchParams('limit=101')),e=>e.status===400);
 assert.throws(()=>validation.dateRange(new URLSearchParams('from=2026-10-26')),e=>e.status===400);
 assert.throws(()=>validation.dateRange(new URLSearchParams('from=2026-10-27T00:00:00Z&to=2026-10-26T00:00:00Z')),e=>e.status===400);
});
test('mobile opaque tokens are hashed, expiring, revocable and invalidated by password changes',async()=>{
 let stored;
 const user={id:'u1',motDePasse:'scrypt:test:hash',actif:true};
 const auth=load('src/lib/mobile/auth.ts',n=>n==='@/lib/prisma'?{prisma:{sessionMobile:{create:async({data})=>stored={...data,utilisateur:user},findUnique:async({where})=>where.tokenHash===stored.tokenHash?stored:null}}}:require(n));
 const token=await auth.createMobileSession(user,'Android QA');
 assert.equal(token.expiresIn,28800);assert.notEqual(stored.tokenHash,token.accessToken);assert.equal(stored.tokenHash,auth.digest(token.accessToken));
 const h=new Headers({authorization:'Bearer '+token.accessToken});assert.equal((await auth.authenticateMobile(h)).utilisateur.id,'u1');
 stored.revokedAt=new Date();await assert.rejects(auth.authenticateMobile(h),/SESSION_REQUIRED/);stored.revokedAt=null;
 stored.expiresAt=new Date(0);await assert.rejects(auth.authenticateMobile(h),/SESSION_REQUIRED/);stored.expiresAt=new Date(Date.now()+10000);
 user.actif=false;await assert.rejects(auth.authenticateMobile(h),/SESSION_REQUIRED/);user.actif=true;
 user.motDePasse='changed';await assert.rejects(auth.authenticateMobile(h),/SESSION_REQUIRED/);
 for(const value of ['',token.accessToken,'Bearer invalid','Basic '+token.accessToken])assert.throws(()=>auth.bearerToken(new Headers({authorization:value})),/SESSION_REQUIRED/);
});
test('request contexts isolate concurrent agents and preserve module permissions',async()=>{
 const session=load('src/lib/session.ts',n=>n==='@/lib/mobile/context'?context:n==='next/headers'?{cookies:async()=>({get:()=>undefined})}:n==='@/lib/prisma'?{prisma:{}}:require(n));
 const results=await Promise.all(['alice','bob'].map(id=>context.mobileContext.run({id,role:'vendeur'},async()=>{await new Promise(r=>setTimeout(r,5));assert.equal((await session.requireUser(false,'ventes')).id,id);await assert.rejects(session.requireUser(true),/ADMIN_REQUIRED/);return (await session.requireUser()).id;})));
 assert.deepEqual(results,['alice','bob']);await assert.rejects(session.requireUser(),/SESSION_REQUIRED/);
});
function router(db,overrides={}) {
 const user={id:'agent-a',role:'vendeur',nom:'Agent',prenom:'A'};
 const deps={
  '@/lib/discount':load('src/lib/discount.ts'),'@/lib/mobile/sync':{pricing:async()=>({mode:'TTC',stamp:{threshold:5001,amount:200}})},'@/utils/stampDuty':load('src/utils/stampDuty.ts'),
  '@/lib/prisma':{prisma:db},'@/lib/mobile/context':context,
  '@/lib/mobile/auth':{authenticateMobile:async()=>({id:'session',utilisateur:user}),digest:s=>require('node:crypto').createHash('sha256').update(s).digest('hex'),publicUser:u=>u},
  '@/lib/mobile/validation':validation,'@/lib/session':{requireUser:async()=>user},
  '@/lib/password':{},'@/lib/login-limiter':{},'@/lib/sales-access':{assertInvoiceAccess:()=>{}},
  '@/lib/cash-ledger':{cashSummary:()=>({})},'@/lib/stock-ledger':{},
  '@/lib/business/sales':{createSale:()=>{throw Error('Unexpected sale creation');}},
  '@/app/api/caisse/route':{POST:()=>{throw Error('Unexpected cash mutation');}},
  '@/app/api/invoice/document/route':{GET:()=>{throw Error('Unexpected document access');}},
  '@/lib/business/certification':{certifyVente:()=>{throw Error('Unexpected fiscal submission');}},...overrides};
 return load('src/app/api/mobile/v1/[...path]/route.ts',n=>deps[n]||require(n));
}
async function request(r,path,method='GET',body){return r[method](new NextRequest('http://localhost/api/mobile/v1/'+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),{params:Promise.resolve({path:path.split('/')})});}
test('another agent sale, document, certification and cash session return 404 even before mutations',async()=>{
 const db={vente:{findFirst:async({where})=>{assert.equal(where.operateurId,'agent-a');return null;}},sessionCaisse:{findFirst:async({where})=>{assert.equal(where.utilisateurId,'agent-a');return null;}}};
 const r=router(db);
 for(const [path,method,body] of [['ventes/other','GET'],['ventes/other/document','GET'],['ventes/other/certification','POST'],['caisse','POST',{action:'cloturer',id:'other',montant:0}]])assert.equal((await request(r,path,method,body)).status,404);
});
test('same mobile sale key replays stored outcome, rejects changed payload and never resubmits a pending invoice',async()=>{
 const fingerprint=require('node:crypto').createHash('sha256').update(validation.canonical(fixture)).digest('hex');
 const sale={id:'sale1',cle:'agent-a:mobile:'+fixture.requestKey,empreinte:fingerprint,factureESECeF:{statut:'a_rapprocher'}};
 const r=router({vente:{findUnique:async({where})=>{assert.equal(where.cle,sale.cle);return sale;}}});
 const replay=await request(r,'ventes','POST',fixture);assert.equal(replay.status,200);
 const body=await replay.json();assert.equal(body.replayed,true);assert.equal(body.vente.empreinte,undefined);assert.equal(body.vente.documentUrl,null);
 assert.equal((await request(r,'ventes','POST',{...fixture,methodePaiement:'carte'})).status,409);
 const pending=router({vente:{findFirst:async()=>sale}});
 assert.equal((await request(pending,'ventes/sale1/certification','POST')).status,409);
});
test('mobile sale uses server catalogue price, requires a cash session and returns fresh certified state',async()=>{
 let captured;
 const sale={id:'new',statut:'terminee',factureESECeF:{statut:'certifiee'}};
 const r=router({vente:{findUnique:async()=>null,findFirst:async()=>sale},medicament:{findMany:async()=>[{id:'med-1',prix:500,conditionnements:[]}]}},{'@/lib/business/sales':{createSale:async(req,opts)=>{captured={body:await req.json(),opts};return Response.json({id:'new',statut:'en_cours'});}}});
 const res=await request(r,'ventes','POST',fixture);assert.equal(res.status,201);
 assert.equal(captured.opts.requireCash,true);assert.equal(captured.body.items[0].prixUnitaire,500);assert.equal(captured.body.total,1000);assert.equal(captured.body.skipCertification,false);assert.equal(captured.body.operateurId,undefined);
 assert.equal((await res.json()).vente.statut,'terminee');
});
test('gestion requires an administrator before reading or writing',async()=>{
 const r=router({}, {'@/lib/session':{requireUser:async (admin,module)=>{assert.ok(admin || module==='supervision-mobile');throw Error('ADMIN_REQUIRED')}}});
 for(const path of ['gestion/ventes','gestion/situation','gestion/equipe','gestion/ventes/v/document'])
   assert.equal((await request(r,path)).status,403);
 assert.equal((await request(r,'gestion/equipe/u2','POST',{actif:false})).status,403);
});
test('offline checkout binds the fiscal snapshot, cash and each product to the replay key',()=>{
 const b={...fixture,cashId:'cash1',fiscalRevision:'a'.repeat(64),items:[{...fixture.items[0],revision:'b'.repeat(64)}]};
 assert.deepEqual(validation.saleInput(b),b);
 for(const change of [{cashId:''},{items:fixture.items},{fiscalRevision:'incorrect'}])
   assert.throws(()=>validation.saleInput({...b,...change}),e=>e.status===400);
});
test('management can read a team sale but cannot impersonate a cashier',async()=>{
 const r=router({vente:{findUnique:async()=>({operateurId:'other',id:'v'})}}, {'@/lib/session':{requireUser:async()=>({role:'admin'})}});
 assert.equal((await (await request(r,'gestion/ventes/v')).json()).vente.operateurId,'other');
 assert.equal((await request(r,'gestion/ventes','POST',fixture)).status,404);
 assert.equal((await request(r,'gestion/caisse','POST',{action:'ouvrir'})).status,404);
});
test('sync transmits the whole sellable catalogue with safe, stable pricing revisions',async()=>{
 const crypto=require('node:crypto');
 const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
 const pack={id:'box',nom:'Boîte',actif:true,facteur:10,prixVente:4800};
 const product={id:'med-1',nom:'Article',prix:500,groupeTaxation:'B',conditionnements:[pack],lots:[
  {dateExpiration:new Date('2099-02-01'),quantite:4,quantiteReservee:1,statut:'disponible'},
  {dateExpiration:new Date('2099-02-01'),quantite:5,quantiteReservee:0,statut:'bloque'},
  {dateExpiration:new Date('2000-02-01'),quantite:7,quantiteReservee:0,statut:'disponible'}]};
 const db={configurationESECeF:{findFirst:async({select})=>{
  assert.equal(select.token,undefined);return {id:'conf',nim:'device',modePrix:'TTC',catalogueFiscal:{taxes:{b:19},secret:'private'}};
 }},medicament:{findMany:async({where})=>{
 assert.deepEqual(where.id.not,{startsWith:'ex-v1-'});
 return [product];
 }}};
 const deps={'@/lib/prisma':{prisma:db},'@/lib/stampDutyConfig':{getStampDutyConfig:async()=>({threshold:5001,amount:200})},'@/utils/stampDuty':load('src/utils/stampDuty.ts'),
  '@/lib/stock-ledger':load('src/lib/stock-ledger.ts'),'./auth':{digest},'./validation':validation};
 const sync=load('src/lib/mobile/sync.ts',k=>deps[k]||require(k));
 const snapshot=await sync.snapshot();
 assert.equal(JSON.stringify(snapshot).includes('private'),false);
 assert.equal(snapshot.products[0].stock.disponible,4);
 assert.deepEqual(snapshot.products[0].batches,[{qty:4,until:'2099-02-01'}]);
 assert.notEqual(sync.version({...product,conditionnements:[{...pack,facteur:20}]}),snapshot.products[0].revision);
 assert.notEqual(sync.version({...product,prix:600}),snapshot.products[0].revision);
 const r=router({...db,vente:{findUnique:async()=>null}},{'@/lib/mobile/sync':sync});
 const res=await request(r,'ventes','POST',{...fixture,cashId:'c1',fiscalRevision:snapshot.fiscal.revision,items:[{...fixture.items[0],revision:'0'.repeat(64)}]});
 assert.equal(res.status,409);assert.equal((await res.json()).error.code,'CATALOG_CHANGED');
});
test('management nets credits per operator without attributing their cash to the administrator',async()=>{
 const db={$transaction:async fn=>fn(db),utilisateur:{findMany:async()=>[{id:'z',nom:'Z',prenom:''}]},vente:{groupBy:async({by,where})=>{
  assert.equal(where.operateurId,undefined);
  const data={operateurId:'b',vendeur:'B',_count:{_all:1}};
  return by.includes('typeFacture')?[{...data,typeFacture:'FV',_sum:{total:1300}},{...data,typeFacture:'FA',_sum:{total:200}}]:[];
 }},encaissement:{groupBy:async()=>[]}};
 const r=router(db,{'@/lib/session':{requireUser:async()=>({role:'admin'})}});
 const result=await (await request(r,'gestion/situation')).json();
 assert.equal(result.ventesCertifiees.total,1100);
 assert.deepEqual(result.parAgent[0],{id:'b',nom:'B',nombre:2,net:1100,ventes:1,avoirs:1,brut:1300,montantAvoirs:200,enAttente:0,annulees:0});
 assert.equal(result.parAgent[1].ventes,0);
 assert.equal(result.ventesCertifiees.ventes,1);
});
test('supervision grants only sales aggregates and keeps cash, account changes and invoices private', async()=>{
 const {requireUser}=load('src/lib/session.ts',n=>n==='@/lib/mobile/context'?context:n==='next/headers'?{}:n==='@/lib/prisma'?{prisma:{}}:require(n));
 const agent={role:'vendeur',id:'u',modulesSupplementaires:'["supervision-mobile"]'};
 const db={$transaction:fn=>fn(db),utilisateur:{findMany:async()=>[]},encaissement:{groupBy:async()=>[]},
 vente:{groupBy:async({by})=>by.length===3&&by.includes('statut')?[{operateurId:'v',vendeur:'V',statut:'en_cours',_count:{_all:2}}]:[]}};
 const auth={authenticateMobile:async()=>({utilisateur:agent})};
 const api=router(db,{'@/lib/session':{requireUser},'@/lib/mobile/auth':auth});
 const res=await request(api,'gestion/situation');
 assert.equal(res.status,200);
 assert.equal((await res.json()).parAgent[0].enAttente,2);
 for(const path of ['gestion/ventes','gestion/equipe','gestion/ventes/x/document'])assert.equal((await request(api,path)).status,403);
 assert.equal((await request(api,'gestion/equipe/other','POST',{actif:false})).status,403);
 agent.modulesSupplementaires='[]';
 assert.equal((await request(api,'gestion/situation')).status,403);
});

test('mobile stamp applies once above 5000',()=>{
 const duty=load('src/utils/stampDuty.ts');
 const {mobileStamp:s}=duty;
 assert.deepEqual([0,4999,5000,5001,100000].map(n=>duty.computeStampDuty(n,s.threshold,s.amount)),[0,0,0,200,200]);
});
test('mobile client creation validates names and filters fields',async()=>{
 const r=router({client:{create:async({data})=>({id:'c',...data})}});
 assert.equal((await request(r,'clients','POST',{nom:'  '})).status,400);
 const res=await request(r,'clients','POST',{nom:' Ali ',prenom:'Aïcha',role:'admin'});
 assert.equal(res.status,201);
 assert.deepEqual(await res.json(),{id:'c',nom:'Ali',prenom:'Aïcha',telephone:null,nif:null,adresse:null});
});
test('mobile discount preserves exact francs over several quantities and rejects invalid amounts',async()=>{
 const d=load('src/lib/discount.ts');
 const shares=d.mobileShares([{taxGroup:'B',lineSubtotal:3000},{taxGroup:'A',lineSubtotal:3000}],1001);
 assert.deepEqual(shares,[500,501]);
 const split=d.splitDiscountedLine({quantity:3,price:833,originalPrice:1000},3000-shares[0]);
 assert.equal(split.reduce((sum,i)=>sum+i.quantity*i.price,0),2500);
 for(const remiseMontant of [-1,0,0.5,'100']) assert.throws(()=>validation.saleInput({...fixture,remiseMontant}));
 const r=router({vente:{findUnique:async()=>null},medicament:{findMany:async()=>[{id:'med-1',prix:500,conditionnements:[]}]}});
 assert.equal((await request(r,'ventes','POST',{...fixture,remiseMontant:1000})).status,400);
});
test('mobile account creation is admin only and restricts roles and input fields',async()=>{
 const body={nom:'Ali',prenom:'Awa',email:'awa@example.org',motDePasse:'example-123',role:'vendeur',modulesSupplementaires:['supervision-mobile']};
 const denied=router({}, {'@/lib/session':{requireUser:async admin=>{assert.equal(admin,true);throw Error('ADMIN_REQUIRED')}}});
 assert.equal((await request(denied,'gestion/equipe','POST',body)).status,403);
 const admin=router({}, {'@/app/api/utilisateurs/route':{POST:async req=>{
 const data=await req.json();assert.equal(data.modulesSupplementaires,undefined);
 return Response.json({...data,id:'id'});}}});
 assert.equal((await request(admin,'gestion/equipe','POST',{...body,role:'admin'})).status,400);
 const res=await request(admin,'gestion/equipe','POST',body);
 assert.equal(res.status,201);assert.equal((await res.json()).motDePasse,undefined);
});
test('SFE 26 — 2 products + 1 tax group L stamp, without stock movement for the stamp',async()=>{
 const duty=load('src/utils/stampDuty.ts');
 const items=[{medicamentId:'a',quantite:1},{medicamentId:'b',quantite:1}];
 const timbre={code:'TIMBRE',taxGroup:'L',quantity:1,price:200};
 const products=[{id:'a',prix:3000,groupeTaxation:'A'},{id:'b',prix:4000,groupeTaxation:'B'}];
 let calls=0;
 const r=router({vente:{findUnique:async()=>null,findFirst:async()=>({id:'v',statut:'en_cours'})},medicament:{findMany:async()=>products}},
 {'@/lib/business/sales':{createSale:async req=>{
 const b=await req.json();calls++;assert.equal(b.total,7200);assert.equal(b.items.length,2);
 assert.deepEqual(duty.mobileStampItem(b.sousTotal),{...timbre,name:'Droit de timbre fiscal'});return Response.json({id:'v'});}}});
 assert.equal((await request(r,'ventes','POST',{...fixture,items,timbre})).status,202);
 for(const bad of [{price:100},{quantity:2},{taxGroup:'A'}])
 assert.ok((await request(r,'ventes','POST',{...fixture,items,timbre:{...timbre,...bad}})).status>=400);
 assert.equal(calls,1);
 assert.equal(duty.mobileStampItem(5000),null);
 assert.equal(duty.matchesStampTotals({hal:200,val:0},200),true);
 assert.equal(duty.matchesStampTotals({hal:0,val:0},200),false);
});

test('Android active le tiers payant pour un compteur AUTRE1 sans CREDIT',async()=>{
  const insurance=load('src/lib/insurance.ts',name=>name==='./discount'?load('src/lib/discount.ts'):name==='../utils/stampDuty'?load('src/utils/stampDuty.ts'):require(name));
  const db={
    configurationESECeF:{findFirstOrThrow:async()=>({modePrix:'TTC',catalogueFiscal:{paymentTypes:[{type:'ESPECES'},{type:'AUTRE1'},{type:'AUTRE2'}]}})},
    medicament:{findMany:async()=>[{id:'med-1',prix:5000,groupeTaxation:'A'}]},
    assure:{findMany:async()=>[{id:'contrat',numeroPolice:'1234',actif:true,dateDebut:new Date('2020-01-01'),assurance:{tiersPayant:true,tauxCouverture:80,exclusions:[]}}]}
  };
  const response=await request(router(db,{'@/lib/insurance':insurance}),'assurance','POST',{clientId:'patient',items:fixture.items});
  assert.equal(response.status,200);
  const {contrats:[quote]}=await response.json();
  assert.equal(quote.tiers,true);
  assert.equal(quote.part,8000);
  assert.equal(quote.paymentCode,'AUTRE1');
});

test('cas 1, 3 et 26 en HT et TTC, seuil sur TTC net et montant configurable',async()=>{
 for(const mode of ['HT','TTC']){
  const products=[{id:'a',prix:800,groupeTaxation:'A'},{id:'b',prix:1190,groupeTaxation:'B'}];
  const base=mode==="HT"?2216:1990;
  const stamp={threshold:6000,amount:200};
  let total;
  const r=router({vente:{findUnique:async()=>null,findFirst:async()=>({id:'v',statut:'en_cours'})},medicament:{findMany:async()=>products}},{
   '@/lib/mobile/sync':{pricing:async()=>({mode,rates:{a:0,b:19},stamp})},
   '@/lib/business/sales':{createSale:async req=>{total=(await req.json()).total;return Response.json({id:'v'})}}
  });
  for(const [a,b,threshold,amount,expected] of [[1,0,5001,200,800],[3,2,6000,200,mode==="HT"?5232:4780],[1,1,base,200,base+200],[1,1,base+1,200,base],[1,1,base,150,base+150],[1,1,base,0,base]]){
   Object.assign(stamp,{threshold,amount});
   const items=[{medicamentId:'a',quantite:a},{medicamentId:'b',quantite:b}].filter(i=>i.quantite);
   const timbre=amount && threshold<=base?{code:'TIMBRE',taxGroup:'L',quantity:1,price:amount}:undefined;
   assert.equal((await request(r,'ventes','POST',{...fixture,items,timbre})).status,202);
   assert.equal(total,expected);
  }
 }
});
