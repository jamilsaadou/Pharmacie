import { assertSupportedInvoice } from './invoice-scope';
import { buildReferenceFromCounters } from '@/utils/esecefReference';
export function creditSource(facture: any, credits: any[]) {
  const record=JSON.parse(facture.requestData);
  // Garder les indices de la pièce certifiée pour les retours partiels et le stock.
  const refundable = record.items.map((item:any,index:number)=>({...item,index}))
    .filter((item:any)=>(item.taxGroup || item.groupeTaxation) !== 'L');
  assertSupportedInvoice(record.type,refundable);
  if(facture.statut!=='certifiee'||!['FV','EV'].includes(record.type)||!record._security||!record._issuer||!record._totals) throw new Error('Choisissez une facture de vente certifiée avec son instantané complet.');
  if (record.items.some((item:any)=>item.taxSpecificAmount || item.taxSpecificValue)) throw new Error('Les avoirs avec taxe spécifique nécessitent un traitement fiscal dédié.');
  const reference=buildReferenceFromCounters(record._security.nim,record._security.counters);
  if(!reference) throw new Error('Référence fiscale d’origine incomplète.');
  const used:Record<number,number>={};
  for(const credit of credits){
    const snapshot=JSON.parse(credit.requestData);if(credit.vente?.statut==='annulee'||credit.statut==='annulee')continue;
    if(snapshot._creditOrigin?.originalId===facture.id){for(const line of snapshot._creditOrigin.lines)used[line.index]=(used[line.index]||0)+line.quantity;}
    else if(credit.vente?.factureReference===reference){
      for(const line of credit.vente.items||[]){const index=facture.vente.items.findIndex((item:any)=>item.medicamentId?item.medicamentId===line.medicamentId:item.libelle===line.libelle);if(index>=0)used[index]=(used[index]||0)+line.quantite;}
    }
  }
  return {id:facture.id,numeroFacture:facture.numeroFacture,reference,type:record.type,mode:record.mode,isb:record.isb||null,client:record.client||null,date:record._security.dateTime,taxRates:record._issuer.taxRates,
    hasStamp:refundable.length !== record.items.length,
    items:refundable.map((item:any)=>{
      const index=item.index;
      const covered=facture.vente.prise?.details?.lines?.[index];
      const sold=covered?facture.vente.items.find((v:any)=>v.id===covered.id):facture.vente.items[index];
      return {...item,partAssurance:facture.vente.prise?.mode==="tiers"?covered?.part:undefined,remaining:Math.max(0,item.quantity-(used[index]||0)),medicamentId:sold?.medicamentId||null,originalItemId:sold?.id||null,facteurStock:sold?.facteurStock||1};
    })};
}

export function selectCreditLines(source:ReturnType<typeof creditSource>,lines:{index:number;quantity:number}[]) {
  const seen=new Set<number>();
  return lines.map(({index,quantity})=>{
    if(!Number.isInteger(index)||seen.has(index)||!Number.isInteger(quantity)||quantity<=0)
      throw new Error('Articles ou quantités d’avoir invalides.');
    seen.add(index);
    const item=source.items.find((candidate:{index:number})=>candidate.index===index);
    if(!item) throw new Error('Ligne non remboursable ou absente de la facture d’origine.');
    if(quantity>item.remaining) throw new Error('Quantité supérieure au solde de la facture d’origine.');
    return {...item,quantity};
  });
}
export async function findCredits(tx:any,reference:string){return tx.factureESECeF.findMany({where:{vente:{typeFacture:{in:['FA','EA']},factureReference:reference}},include:{vente:{include:{items:true}}}});}
