import type { PaymentDto } from '../types/esecef';

type Document = {
  pharmacieName?: string;
  raisonSociale?: string;
  numeroFacture: string;
  caissier?: string;
  dateEtablissement: string;
  client?: { nom?: string };
  typeFacture: string;
  environnement?: string;
};

export function clientSettlement(
  payments: PaymentDto[],
  total: number,
  part: number,
) {
  const paid = total - part;
  if (
    !Number.isSafeInteger(paid) ||
    paid < 0 ||
    part < 0 ||
    payments.reduce((n, p) => n + p.amount, 0) !== total ||
    (part > 0 && payments.at(-1)?.amount !== part) ||
    (paid > 0 && payments[0]?.amount !== paid)
  )
    throw Error('Règlement du client à vérifier avant impression.');
  return { amount: paid, method: paid ? payments[0].name : null };
}

export function clientReceiptHtml(
  d: Document,
  payment: ReturnType<typeof clientSettlement>,
) {
  const esc = (s: string = '') =>
    String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const line = (k: string, v?: string | null) =>
    v ? '<div><span>' + k + '</span><b>' + esc(v) + '</b></div>' : '';
  const credit = d.typeFacture === 'FA';
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Reçu client · ${esc(d.numeroFacture)}</title>
  <style>@page{size:A4;margin:18mm}body{font:15px Arial;color:#183a31;margin:0;background:#f4f7f6}main{max-width:520px;margin:24px auto;background:white;padding:32px;border-top:5px solid #15714e}h1{font-size:24px;margin:24px 0}div{display:flex;gap:18px;justify-content:space-between;padding:12px 0;border-bottom:1px solid #dce9e2}b{text-align:right;overflow-wrap:anywhere}section{padding:20px 0;font-size:18px}strong{font-size:30px;display:block;margin-top:8px}small{display:block;margin:18px 0;color:#49645d}@media print{body{background:white}main{margin:0 auto;padding:0}}</style>
  <main>${esc(d.pharmacieName || d.raisonSociale)}${d.environnement === 'test' ? ' · TEST' : ''}
  <h1>${credit ? 'Reçu de remboursement' : 'Reçu de règlement'}</h1>
  ${line(credit ? 'Avoir' : 'Facture', d.numeroFacture)}${line('Date', d.dateEtablissement)}${line('Client', d.client?.nom)}
  <section>${credit ? 'Montant remboursé au client' : 'Montant payé par le client'}<strong>${payment.amount.toLocaleString('fr-FR')} FCFA</strong></section>
  ${line('Mode de règlement', payment.method)}${line('Caissier', d.caissier)}
  <small>Ce reçu ne remplace pas la facture certifiée.</small></main></html>`;
}
