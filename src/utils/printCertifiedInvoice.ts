import QRCode from 'qrcode';
import { invoiceAmountInCfaWords } from './amountInWords';

interface CertifiedInvoiceItem {
  nom: string;
  code?: string;
  quantite: number;
  prixUnitaire: number;
  montant: number;
  groupeTaxation: string; // A-P (voir section 2.13 des specs)
  taxeSpecifique?: number;
  taxeSpecifiqueDesc?: string;
  isbGroupe?: string; // A, B, C, D (section 2.14 des specs)
  isbMontant?: number;
  prixOriginal?: number;
  descriptionModification?: string;
}

interface CertifiedInvoiceClient {
  nif?: string;
  nom?: string;
  adresse?: string;
  contact?: string;
}

interface CertifiedInvoicePayment {
  type: string; // ESPECES, VIREMENT, CARTEBANCAIRE, MOBILEMONEY, CHEQUES, CREDIT, AUTRE
  montant: number;
}

interface CertifiedInvoiceTotals {
  [key: string]: {
    totalHT: number;
    totalTVA: number;
    tauxTVA: number;
    totalTS?: number;
  };
}

interface ESECeFSecurityElements {
  codeSECeFDGI: string;
  nim: string;
  compteurs: string; // Format: FC/TC FT
  dateHeure: string; // Format: DD/MM/YYYY HH:MM:SS
  qrCodeData: string;
}

interface CertifiedInvoiceData {
  // SECTION 3.1 (i-iv) - Informations contribuable (obligatoires)
  pharmacieName: string;
  raisonSociale?: string;
  environnement?: 'test' | 'production';
  nif: string;
  rccm?: string;
  adresse: string;
  telephone: string;
  email: string;
  boitePostale?: string;
  
  // SECTION 3.1 (vi-x, xii) - Type et numéro de facture
  modePrix?: 'ttc' | 'ht';
  typeFacture: string; // FV, FA, FT, EV, EA, ET (section 2.7)
  numeroFacture: string; // Numéro ascendant ininterrompu par année
  isCopie?: boolean; // Mention COPIE si true
  isAnnulee?: boolean; // Mention ANNULÉE si true
  referenceFactureOriginale?: string; // Pour FA, EA (obligatoire pour factures d'avoir)
  
  // SECTION 3.1 (xxii-xxiii) - Date et heure
  dateEtablissement: string; // Date d'établissement de la facture
  heureEtablissement?: string; // Heure d'établissement (si applicable)
  
  // SECTION 3.1 (xxv) - Opérateur
  operateur: string; // Nom de l'opérateur (si possible)
  caissier?: string; // Nom enregistré à la vente
  operateurId?: string; // ID de l'opérateur
  
  // SECTION 3.1 (xxiv) - ISF
  isf: string; // Numéro de série unique de SFE
  
  // SECTION 3.1 (v) - Client
  client?: CertifiedInvoiceClient;
  
  // SECTION 3.1 (xiii-xiv) - Articles
  items: CertifiedInvoiceItem[];
  
  // SECTION 3.1 (xv-xvii) - Totaux par groupe de taxation
  totauxParGroupe: CertifiedInvoiceTotals;
  
  // SECTION 3.1 (xviii, xx, xxi) - Totaux globaux
  totalTVA: number;
  isbTotal?: number;
  isbTaux?: string; // A (2%), B (5%), C, D
  taxeSpecifiqueTotal?: number;
  totalTTC: number;
  
  // SECTION 3.1 (xix) - Modes de paiement
  paiements: CertifiedInvoicePayment[];
  
  // SECTION 3.1 (xxvi) - Éléments de sécurité e-SECeF
  securityElements: ESECeFSecurityElements;
  
  // SECTION 2.20 - Commentaires (optionnels, max 8 lignes)
  commentaires?: string[];
  motifAvoir?: string | null;

  // Largeur papier (mm) pour imprimante thermique (ex: 58 ou 80)
  paperWidthMm?: number;
}

const labels: Record<string,string> = { FV:'FACTURE DE VENTE', FA:"FACTURE D’AVOIR", FT:"FACTURE D’ACOMPTE OU D’AVANCE", EV:"FACTURE DE VENTE À L’EXPORTATION", EA:"FACTURE D’AVOIR À L’EXPORTATION", ET:"FACTURE D’ACOMPTE À L’EXPORTATION", CV:'FACTURE DE VENTE', CA:"FACTURE D’AVOIR", CT:"FACTURE D’ACOMPTE OU D’AVANCE", EC:"FACTURE DE VENTE À L’EXPORTATION", ER:"FACTURE D’AVOIR À L’EXPORTATION", EK:"FACTURE D’ACOMPTE À L’EXPORTATION" };
const escapeHtml=(v: unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const quantity=(v:number)=>(v<0?'- ':'')+Math.abs(v).toLocaleString('fr-FR',{maximumFractionDigits:3}).replace(/[\u00a0\u202f]/g,' ');
const amount=(v:number)=>{ const n=Math.round(v); return (n<0?'-':'')+Math.abs(n).toLocaleString('fr-FR').replace(/[\u00a0\u202f ]/g,'.'); };
export function assertCertifiedAmounts(data: CertifiedInvoiceData) {
  // Historical documents with specific taxes keep their original fiscal treatment.
  if (data.taxeSpecifiqueTotal || data.items.some(i=>i.taxeSpecifique)) return;
  const groups=Object.entries(data.totauxParGroupe);
  const sumHT=groups.reduce((s,[,g])=>s+Math.abs(g.totalHT),0);
  const sumVAT=groups.reduce((s,[,g])=>s+Math.abs(g.totalTVA),0);
  if (![sumHT,sumVAT,data.totalTVA,data.totalTTC,data.isbTotal||0].every(Number.isFinite) || sumVAT!==Math.abs(data.totalTVA) || sumHT+sumVAT+Math.abs(data.isbTotal||0)!==Math.abs(data.totalTTC)) throw new Error('Impression bloquée : les bases HT, la TVA et le total confirmé DGI ne concordent pas.');
  for(const [group,g] of groups) {
    const lines=data.items.filter(i=>i.groupeTaxation===group);
    const sum=lines.reduce((s,i)=>s+Math.abs(i.montant),0);
    const expected=data.modePrix?.toLowerCase()==='ht'?Math.abs(g.totalHT):Math.abs(g.totalHT)+Math.abs(g.totalTVA);
    if(sum!==expected || lines.some(i=>!Number.isFinite(i.quantite)||!Number.isFinite(i.prixUnitaire)||Math.abs(Math.round(Math.abs(i.prixUnitaire*i.quantite))-Math.abs(i.montant))>0)) throw new Error('Impression bloquée : les montants des lignes ne correspondent pas au récapitulatif fiscal DGI.');
  }
}
export async function buildCertifiedInvoiceHtml(data: CertifiedInvoiceData): Promise<string> {
  assertCertifiedAmounts(data);
  const security=data.securityElements;
  if(!security?.codeSECeFDGI||!security.qrCodeData||!security.nim||!security.compteurs||!security.dateHeure) throw new Error('Impossible d’imprimer : les éléments de sécurité e‑MCF sont incomplets.');
  const avoir=['FA','EA','CA','ER'].includes(data.typeFacture);
  const signed=(v:number)=>avoir?-Math.abs(v):v;
  const reference=data.referenceFactureOriginale || (data as any).referenceFacture;
  if(avoir&&!reference) throw new Error('La référence de la facture d’origine est obligatoire pour imprimer un avoir.');
  const qr=await QRCode.toString(security.qrCodeData,{type:'svg',errorCorrectionLevel:'M',margin:4});
  const thermal=!!data.paperWidthMm&&data.paperWidthMm<=80;
  const duplicate=data.isCopie||['CV','CA','CT','EC','ER','EK'].includes(data.typeFacture);
  const mode=data.modePrix?.toUpperCase()==='HT'?'HT':'TTC';
  const e=escapeHtml;
  const date=security.dateHeure;
  const time=date.match(/\d{2}:\d{2}:\d{2}/)?.[0];
  if (!time) throw new Error('Heure SECeF absente du document certifié.');
  const notes=(data.commentaires||[]).filter(Boolean).slice(0,8);
  const reason=avoir ? (data.motifAvoir===undefined ? notes[0] : data.motifAvoir) : undefined;
  const row=(label:string,value:number,style='')=>`<div class="${style}"><span>${e(label)}</span><b>${amount(signed(value))}</b></div>`;
  const totals=Object.entries(data.totauxParGroupe).map(([group,g])=>{
    if(group==='A'&&!g.totalTVA&&!g.totalTS)return row('EXONERES',g.totalHT);
    if(group==='L'&&!g.totalTVA&&!g.totalTS)return row('TIMBRE[L]',g.totalHT);
    return row(`Total H.T. [${group}] ${g.tauxTVA}%`,g.totalHT)+
      (g.totalTS?row(`Total T.S. [${group}]`,g.totalTS):'')+
      row(`Total TVA [${group}] ${g.tauxTVA}%`,g.totalTVA);
  }).join('');
  const items=data.items.map(i=>`<tr><td>${e(i.nom)} (${e(i.groupeTaxation==='A'?'A-EX':i.groupeTaxation)})
  ${i.descriptionModification||i.prixOriginal!=null?`<small>${e(i.descriptionModification)}${i.prixOriginal!=null?' · Prix initial : '+amount(i.prixOriginal)+' FCFA':''}</small>`:''}
  ${i.taxeSpecifique?`<small>T.S. : ${amount(signed(i.taxeSpecifique))} FCFA ${e(i.taxeSpecifiqueDesc)}</small>`:''}
  ${i.isbMontant?`<small>ISB ${e(i.isbGroupe)} : ${amount(signed(i.isbMontant))}</small>`:''}</td>
  <td>${quantity(Math.abs(i.quantite))}</td><td>${amount(signed(i.prixUnitaire))}</td><td>${amount(signed(i.montant))}</td></tr>`).join('');
  const detail=(key:string,value?:string|null)=>value?`<div>${key}${e(value)}</div>`:'';
  const client=data.client;
  const isbLabel=data.isbTaux==='A'?' 2%':data.isbTaux==='B'?' 5%':'';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${e(labels[data.typeFacture]||data.typeFacture)} — ${e(data.numeroFacture)}</title><style>
  *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  body{margin:0;background:#eef2f5;font:14px/1.44 Arial,sans-serif;color:#17273b;overflow-wrap:anywhere}
  article{margin:18px auto;padding:16mm;width:210mm;max-width:100%;background:white}
  .top,.summary,.meta,.security,.totals>div,.payments>div,.end{display:flex;justify-content:space-between;gap:12px}
  .top{padding-bottom:14px;border-bottom:1px solid #d5dfe8}
  h1,h2,p{margin:0}h1{font-size:23px;line-height:1.18}h2{font-size:26px;color:#183949}
  .shop{font-size:16px;margin:3px 0}.top aside{width:39%;text-align:right}
  .client,.security{border:1px solid #ccd9e2;border-radius:7px;background:#f4f8fa;padding:15px}
  .client{text-align:left;margin-top:16px;min-height:90px}.client h3{font-size:11px;margin:0 0 8px;color:#163b4b}
  .title{padding:12px 0 16px;break-after:avoid}.meta{margin:3px 0}.meta span{white-space:nowrap}
  table{border-collapse:collapse;width:100%;font-size:14px}
  th,td{text-align:right;padding:8px 12px}th{background:#163747;color:white;font-size:13px}
  th:first-child,td:first-child{text-align:left;width:48%}td{border-bottom:1px solid #cedae4}
  td:last-child{font-weight:bold}td:not(:first-child){white-space:nowrap}
  tr:nth-child(even){background:#f2f6f9}small{display:block;font-size:11px}
  .summary{margin:12px 0 16px}.left{width:44%;display:flex;flex-direction:column;justify-content:space-between;gap:12px}
  .totals{width:50%}.totals>div{padding:0 10px}.totals b,.payments b{font-weight:400;white-space:nowrap}
  .totals .strong,.payments span,.totals .strong b{font-weight:bold}
  .totals .grand{margin-top:7px;background:#153748;color:white;padding:8px 10px;border-radius:5px;align-items:center;font-weight:bold}
  .grand b{font-size:21px;font-weight:bold}.payments{padding-bottom:10px}.words{margin:10px 0 16px}
  .security{align-items:center;justify-content:start;gap:20px;padding:11px 14px;font-size:13px}
  .security svg{width:113px;height:113px;display:block}.sec{flex:1;min-width:0}
  .sec h3{font-size:13px;margin:0 0 6px}.sec strong{display:block;font-size:16px;margin:1px 0 5px}
  .security,.summary,tr,.client,.words,footer{break-inside:avoid}
  footer{font-size:11px;margin-top:6px}.cashier{display:block;text-align:center;font-size:13px}
  .actions{text-align:center;padding:10px}.actions button{padding:12px;margin:5px}
  @page{size:A4;margin:16mm}
  @media print{body{background:white}article{margin:0;padding:0;width:auto}.actions{display:none}}
  ${thermal?`@page{size:auto;margin:2mm}article{width:${data.paperWidthMm!<=58?48:72}mm;padding:0;margin:0 auto}body,table,th,.shop,.sec strong,.security,.sec h3,small,.client h3,.cashier{font-size:10px}
  .top,.summary,.meta,.security,.end{display:block}.top aside,.totals,.left{width:auto;text-align:left}
  .client,.security{margin:4px 0;padding:3px;min-height:0}.security svg{margin:auto}h1,h2,.grand b{font-size:13px}
  th,td{padding:2px 0}th:first-child,td:first-child{width:100%;display:block}tr{display:grid;grid-template-columns:1fr 1fr 1fr}td:first-child,th:first-child{grid-column:1/-1}thead,tbody,table{display:block}
  .meta span{white-space:normal;display:block}.totals>div,.totals .grand{padding:2px}.title,.top,.payments{padding:4px 0}.left{gap:3px}`:''}
  </style></head><body><article>
  ${data.environnement==='test'?'<div>DOCUMENT DE TEST</div>':''}
  <div class="top"><section><h1>${e(data.raisonSociale||data.pharmacieName)}</h1>
  <p class="shop"><b>Point de vente : ${e(data.pharmacieName)}</b></p>
  ${detail('NIF : ',data.nif)}${detail('RCCM : ',data.rccm)}${detail('',data.boitePostale)}${detail('',data.adresse)}${detail('',data.telephone)}${detail('',data.email)}${detail('Opérateur : ',data.operateur)}</section>
  <aside><b>ISF : ${e(data.isf)}</b><div class="client"><h3>CLIENT</h3><b>${e(client?.nom||'Client anonyme')}</b>
  ${detail('NIF : ',client?.nif)}${detail('Adresse : ',client?.adresse)}${detail('Contact : ',client?.contact)}</div></aside></div>
  <div class="title"><h2>${data.isAnnulee?'ANNULÉE ':''}${duplicate?'DUPLICATA ':''}${e(labels[data.typeFacture]||data.typeFacture)}</h2>
  <div class="meta"><b>N° ${e(data.numeroFacture)}</b><span>Date : ${e(date)}</span></div>
  ${reference?`<b>Référence de facture SECeF : ${e(reference)}</b>`:''}${detail('Motif de l’avoir : ',reason)}</div>
  <table><thead><tr><th>Désignation</th><th>Quantité</th><th>P.U. ${mode}</th><th>Montant ${mode}</th></tr></thead><tbody>${items}</tbody></table>
  <div class="summary"><div class="left"><span>Nombre d’articles : ${data.items.length}</span><div class="payments">${data.paiements.map(p=>row('Moyen de paiement : '+p.type.toUpperCase(),p.montant)).join('')}</div></div>
  <div class="totals">${totals}${data.taxeSpecifiqueTotal?row('TAXE SPÉCIFIQUE',data.taxeSpecifiqueTotal):''}${row('TOTAL TVA',data.totalTVA,'strong')}${data.isbTotal?row('PRECOMPTE ISB ['+data.isbTaux+']'+isbLabel,data.isbTotal,'strong'):''}${row('TOTAL TTC',data.totalTTC,'grand')}</div></div>
  <div class="words">Arrêtée la présente facture à la somme de ${e(invoiceAmountInCfaWords(data.totalTTC,data.typeFacture))} TTC.</div>
  <section class="security"><div>${qr}</div><div class="sec"><h3>ÉLÉMENTS DE SÉCURITÉ</h3>Code SECeF/DGI<strong>${e(security.codeSECeFDGI)}</strong>
  SECeF NIM : ${e(security.nim)}<div class="end"><span>SECeF Compteurs : ${e(security.compteurs)}</span><span>SECeF Heure : ${e(time)}</span></div></div></section>
  ${notes.filter((v,i)=>i!==0||v!==reason).map(note=>detail('',note)).join('')}
  <footer>Montants en FCFA${data.caissier?.trim()?`<strong class="cashier">Caissier : ${e(data.caissier.trim())}</strong>`:''}</footer></article>
  <div class="actions"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><button onclick="window.close()">Fermer</button></div></body></html>`;
}
export async function printCertifiedInvoice(data: CertifiedInvoiceData) {
  const printWindow=window.open('','_blank');
  if(!printWindow) { alert('Autorisez l’ouverture de la fenêtre d’impression pour consulter votre facture.'); return; }
  try { const html=await buildCertifiedInvoiceHtml(data); printWindow.document.open();printWindow.document.write(html);printWindow.document.close(); } catch(error) { printWindow.close(); alert(error instanceof Error?error.message:'Impression impossible.'); }
}
export type { CertifiedInvoiceData, CertifiedInvoiceItem, CertifiedInvoiceClient, CertifiedInvoicePayment, ESECeFSecurityElements };
export async function printStoredCertifiedInvoice(id: string, copie = false, byFactureId = false) {
  const printWindow = window.open('', '_blank'); if (!printWindow) { alert('Autorisez l’ouverture de la fenêtre d’impression.'); return; }
  try {
    const response = await fetch(`/api/invoice/document?${byFactureId ? 'factureId' : 'venteId'}=${encodeURIComponent(id)}&copie=${copie ? '1' : '0'}`);
    const data = await response.json(); if (!response.ok) throw new Error(data.error);
    if (data.paiements) data.paiements = data.paiements.map((p: any) => ({ type: p.type || p.name, montant: p.montant ?? p.amount }));
    const html = await buildCertifiedInvoiceHtml(data); printWindow.document.open(); printWindow.document.write(html); printWindow.document.close();
  } catch (error) { printWindow.close(); alert(error instanceof Error ? error.message : 'Impression impossible.'); }
}
