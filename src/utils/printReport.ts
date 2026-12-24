import type { ArticleReport, SalesReport } from '@/lib/reports';
export type Report = ArticleReport | SalesReport;
export type Paper = 'A4' | '58' | '80';
export const money = (n: number) =>
  Math.round(n).toLocaleString('fr-FR').replace(/[   ]/g, '.');
const qty = (n: number) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: 6 });
export const dateTime = (iso: string) =>
  +new Date(iso) === 0
    ? 'Début de l’activité'
    : new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Niamey' });
export const title = (r: Report) =>
  r.type === 'A'
    ? 'A · Articles' +
      (r.periodique ? ' sur période' : ' depuis le précédent A')
    : r.type === 'Z'
      ? 'Z · Clôture n° ' + r.numeroZ
      : r.mode === 'quotidien'
        ? 'X quotidien · Ventes'
        : 'X périodique · Ventes';
export interface Section {
  title: string;
  headers: string[];
  rows: string[][];
  note?: string;
}
export function presentation(r: Report) {
  const sections: Section[] = [];
  const kpis: [string, string][] = [];
  const section = (
    title: string,
    headers: string[],
    rows: string[][],
    note?: string,
  ) => sections.push({ title, headers, rows, note });
  const isb = r.isbNet ?? 0;
  if (r.type === 'A') {
    kpis.push(
      ['Articles', String(r.nombreArticles)],
      ['Lignes de prix', String(r.articles.length)],
      ['ISB net', money(isb)],
      ['Net avec ISB', money(r.montantNet + isb)],
    );
    section(
      'Par catégorie',
      ['Catégorie', 'Vendus', 'Retournés', 'Net TTC'],
      r.categories.map((c) => [
        c.categorie,
        qty(c.vendue),
        qty(c.retournee),
        money(c.montant),
      ]),
    );
    section(
      'Détail des articles',
      [
        'Article',
        'Code',
        'Catégorie',
        'Prix unitaire',
        'Groupe',
        'Vendus',
        'Retournés',
        'Stock',
        'Net TTC',
      ],
      r.articles.map((a) => [
        a.nom,
        a.code,
        a.categorie,
        money(a.prixUnitaire) + ' ' + a.mode,
        a.groupe + ' · ' + a.tauxImpot + ' %',
        qty(a.quantiteVendue),
        qty(a.quantiteRetournee),
        String(a.quantiteStock ?? '—'),
        money(a.montant),
      ]),
      'Stock à la génération, répété si le prix change. Les montants TTC par catégorie et article excluent le précompte ISB.',
    );
  } else {
    kpis.push(
      ['Factures certifiées', String(r.nombreFactures)],
      ['Remises', money(r.reductionsCommerciales)],
      ['Ventes incomplètes', String(r.nombreVentesIncompletes)],
      [
        r.isbNet === undefined ? 'Net TTC' : 'Net avec ISB',
        money(r.totaux.montantTotalNet + isb),
      ],
    );
    const cols = ['Total TTC', 'Base HT', 'Taxe'];
    const amounts = (
      t:
        | SalesReport['parType'][number]
        | SalesReport['parTypeEtGroupe'][number],
    ) => [money(t.montantTotal), money(t.montantTaxable), money(t.montantTaxe)];
    section(
      'Factures par type',
      ['Type de facture', 'Nombre', ...cols],
      r.parType.map((t) => [
        t.type + ' · ' + t.typeLabel,
        String(t.nombre),
        ...amounts(t),
      ]),
      'Les avoirs figurent en valeur positive et sont soustraits du net.',
    );
    section(
      'Ventilation fiscale',
      ['Type', 'Groupe', 'Taux', ...cols],
      r.parTypeEtGroupe.map((g) => [
        g.type,
        g.groupe,
        g.taux + ' %',
        ...amounts(g),
      ]),
    );
    if (r.controles)
      section(
        'Contrôle des opérations',
        ['Opération', 'Nombre', 'Montant'],
        r.controles.map((c) => [c.libelle, String(c.nombre), money(c.montant)]),
        'Les lignes modifiées incluent les effets des remises. Ces indicateurs se recoupent et ne s’additionnent pas. Les annulations sont classées par date de vente.',
      );
    section(
      'Paiements nets',
      ['Mode de paiement', 'Montant'],
      r.parPaiement.map((p) => [p.libelle, money(p.montant)]),
    );
    section(
      'Solde de la période',
      ['Base HT', 'TVA', 'Net TTC', 'ISB', 'Net avec ISB'],
      [
        [
          money(r.totaux.montantTaxableNet),
          money(r.totaux.montantTaxeNet),
          money(r.totaux.montantTotalNet),
          r.isbNet === undefined ? '—' : money(isb),
          r.isbNet === undefined ? '—' : money(r.totaux.montantTotalNet + isb),
        ],
      ],
    );
  }
  return { sections, kpis };
}
const esc = (s: string) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
export function buildReportHtml(r: Report, paper: Paper = 'A4') {
  const { meta: m } = r;
  const { sections, kpis } = presentation(r);
  const roll = paper !== 'A4';
  const table = (s: Section) =>
    roll
      ? s.rows
          .map(
            (row) =>
              '<div class="record">' +
              row
                .map(
                  (v, i) =>
                    '<div><span>' +
                    esc(s.headers[i]) +
                    '</span><b>' +
                    esc(v) +
                    '</b></div>',
                )
                .join('') +
              '</div>',
          )
          .join('')
      : '<table><thead><tr>' +
        s.headers.map((h) => '<th>' + esc(h) + '</th>').join('') +
        '</tr></thead><tbody>' +
        s.rows
          .map(
            (row) =>
              '<tr>' +
              row.map((v) => '<td>' + esc(v) + '</td>').join('') +
              '</tr>',
          )
          .join('') +
        '</tbody></table>';
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${esc(title(r))}</title><style>
 @page{size:${roll ? 'auto' : 'A4'};margin:${roll ? '0' : '12mm'}}
 *{box-sizing:border-box}body{margin:0 auto;font:10pt/1.4 Arial;color:#153b34;background:#eef4f1}
 main{margin:16px auto;background:white;width:210mm;padding:12mm;overflow-wrap:anywhere}
 h1,h2,p{margin:5px 0}h1{font-size:17pt}h2{font-size:12pt;margin-top:18px;break-after:avoid}
 header{border-bottom:2px solid;padding-bottom:10px}table{width:100%;border-collapse:collapse;font-size:9pt}
 td,th{text-align:right;padding:6px 4px;border-bottom:1px solid #bdceca}td:first-child,th:first-child{text-align:left}
 th{background:#e4f2ed;overflow-wrap:normal}td{overflow-wrap:anywhere}tr,.record{break-inside:avoid}small{display:block;margin-top:4px}
 .record{padding:6px 0;border-bottom:1px dashed}.record div{display:flex;justify-content:space-between;gap:5px}.record b{text-align:right}
 nav{text-align:center;padding:10px}button{background:#09694d;color:white;padding:10px;border:0;border-radius:5px}
 ${roll ? 'main{width:' + (paper === '58' ? '47' : '71') + 'mm;padding:1mm;color:black;font-size:9pt}h1{font-size:12pt}h2{font-size:10pt}.record div{flex-wrap:wrap}.record b{max-width:100%}' : 'header{display:grid;grid-template-columns:1fr 1fr;gap:16px}header h2{margin:5px 0}h2{margin-top:10px}td,th{padding:4px}main>.record{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:10px 0}main>.record div{display:grid;gap:3px}main>.record b{text-align:left;font-size:13pt}main>.record span{font-size:9pt}'}
 @media print{body{background:white}main{margin:0;${roll ? '' : 'width:auto;padding:0'}}nav{display:none}}
 </style><nav><button onclick="window.print()">Imprimer / Enregistrer en PDF</button> <button onclick="window.close()">Fermer</button></nav><main>
 <header><div>${m.environnement === 'test' ? '<b>ENVIRONNEMENT DE TEST DGI</b>' : ''}<h1>${esc(m.raisonSociale || m.nomCommercial)}</h1>
 Point de vente • ${esc(m.nomCommercial)}<br>NIF • ${esc(m.nif)}<br>ISF • ${esc(m.isf)}<br>NIM • ${esc(m.nim || '—')}
 </div><div><h2>Rapport ${esc(title(r))}</h2>${+new Date(r.debut) === 0 ? 'Depuis le début de l’activité' : 'Du ' + dateTime(r.debut)} au ${dateTime(r.fin)}<br>Généré le ${dateTime(m.dateGeneration)}<br>Heure de Niamey · FCFA</div></header>
 <div class="record">${kpis.map(([k, v]) => '<div><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('')}</div>
 ${sections.map((s) => '<h2>' + s.title + '</h2>' + (s.rows.length ? table(s) : 'Aucune opération') + '<small>' + esc(s.note || '') + '</small>').join('')}</main></html>`;
}
export function printReport(r: Report, paper: Paper) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('Autorisez les fenêtres d’impression dans votre navigateur.');
    return;
  }
  w.document.open();
  w.document.write(buildReportHtml(r, paper));
  w.document.close();
}
