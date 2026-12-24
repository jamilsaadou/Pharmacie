import { cashLock } from './cash-ledger';
import type { ItemDto } from '@/types/esecef';
import { operational } from '@/lib/operational-data';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';

// ==========================================================================
// Rapports fiscaux SFE (X / Z / A) — exigences 2.8–2.10, 4.1–4.2, 5.1 du
// tableau de conformité. Les montants s'appuient sur les totaux officiels
// e-MCF conservés dans requestData._totals de chaque facture certifiée.
// ==========================================================================

const TAX_GROUPS = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'O',
  'P',
] as const;

// Types de factures effectivement émis par le SFE (hors copies, usage local).
export const INVOICE_TYPE_LABELS: Record<string, string> = {
  FV: 'Facture de vente',
  FT: "Facture d'acompte ou d'avance",
  FA: "Facture d'avoir",
  EV: "Facture de vente à l'exportation",
  ET: "Facture d'acompte à l'exportation",
  EA: "Facture d'avoir à l'exportation",
};
// Les avoirs réduisent le chiffre d'affaires net de la période.
const CREDIT_TYPES = new Set(['FA', 'EA']);

const PAYMENT_LABELS: Record<string, string> = {
  ESPECES: 'Espèces',
  VIREMENT: 'Virement',
  CARTEBANCAIRE: 'Carte bancaire',
  MOBILEMONEY: 'Mobile money',
  CHEQUES: 'Chèques',
  CREDIT: 'Crédit',
  AUTRE: 'Autre',
  AUTRE1: 'Autre 1',
  AUTRE2: 'Autre 2',
};
const PAYMENT_FROM_VENTE: Record<string, string> = {
  especes: 'ESPECES',
  carte: 'CARTEBANCAIRE',
  cheque: 'CHEQUES',
  virement: 'VIREMENT',
  mobilemoney: 'MOBILEMONEY',
};

export interface ReportMeta {
  nomCommercial: string;
  raisonSociale?: string;
  nif: string;
  isf: string;
  nim: string;
  environnement: 'test' | 'production';
  dateGeneration: string; // ISO
}

export interface ReportCell {
  montantTotal: number; // TTC (taa)
  montantTaxable: number; // HT  (haa)
  montantTaxe: number; // TVA (vaa)
}

export interface SalesReport {
  meta: ReportMeta;
  type: 'X' | 'Z';
  mode: 'quotidien' | 'periode';
  debut: string; // ISO
  fin: string; // ISO
  numeroZ?: number; // Numéro de clôture Z (type Z uniquement)
  dernierZ?: { numero: number; fin: string } | null;
  nombreFactures: number;
  // Matrice imposée : par TYPE de facture ET par GROUPE de taxation
  parTypeEtGroupe: Array<
    {
      type: string;
      typeLabel: string;
      groupe: string;
      taux: number;
    } & ReportCell
  >;
  parType: Array<
    {
      type: string;
      typeLabel: string;
      nombre: number;
      estAvoir: boolean;
    } & ReportCell
  >;
  parGroupe: Array<{ groupe: string; taux: number } & ReportCell>;
  parPaiement: Array<{ mode: string; libelle: string; montant: number }>;
  reductionsCommerciales: number;
  controles?: { libelle: string; nombre: number; montant: number }[];
  isbNet?: number;
  nombreVentesIncompletes: number;
  totaux: {
    montantTotalNet: number; // ventes - avoirs
    montantTaxableNet: number;
    montantTaxeNet: number;
  };
}

export interface ArticleReportRow {
  categorie: string;
  mode: string;
  montant: number;
  groupe: string;
  code: string;
  nom: string;
  prixUnitaire: number;
  tauxImpot: number;
  quantiteVendue: number;
  quantiteRetournee: number;
  quantiteStock: number | null; // null = article hors catalogue (prestation / libre)
}

export interface ArticleReport {
  type: 'A';
  periodique: boolean;
  categories: {
    categorie: string;
    vendue: number;
    retournee: number;
    montant: number;
  }[];
  montantNet: number;
  isbNet: number;
  meta: ReportMeta;
  debut: string;
  fin: string;
  nombreArticles: number;
  articles: ArticleReportRow[];
}

function round(n: number): number {
  return Math.round(n);
}

type DB = Prisma.TransactionClient;
async function buildMeta(
  db: DB,
  config: {
    nif: string;
    isf: string;
    nim: string;
    environnement: string;
    nomEtablissement: string;
  },
): Promise<ReportMeta> {
  const issuerRows = await db.parametres.findMany({
    where: { cle: { startsWith: 'entreprise.' } },
  });
  const issuer = Object.fromEntries(
    issuerRows.map((row) => [row.cle.replace('entreprise.', ''), row.valeur]),
  );
  return {
    nomCommercial:
      issuer.nomEtablissement || config.nomEtablissement || 'Établissement',
    raisonSociale: issuer.raisonSociale || undefined,
    nif: config.nif,
    isf: config.isf,
    nim: config.nim,
    environnement:
      config.environnement === 'production' ? 'production' : 'test',
    dateGeneration: new Date().toISOString(),
  };
}

interface ConfigRow {
  id: string;
  nif: string;
  isf: string;
  nim: string;
  environnement: string;
  nomEtablissement: string;
  catalogueFiscal: Prisma.JsonValue;
}

async function activeConfig(db: DB = prisma): Promise<ConfigRow> {
  const config = await db.configurationESECeF.findFirst({
    where: { actif: true },
  });
  if (!config)
    throw new Error(
      'Configurez le NIF, le NIM, l’ISF et le jeton dans Paramètres → Facturation certifiée.',
    );
  return config as ConfigRow;
}

type Snapshot = {
  type: string;
  mode: string;
  items: ItemDto[];
  _issuer?: { taxRates?: Record<string, number> };
  _totals: Record<string, number>;
  payment?: { name: string; amount: number }[];
};
function snapshot(f: { requestData: string; numeroFacture: string }) {
  const bad = () =>
    new Error(
      'Données fiscales incomplètes ou incohérentes pour ' +
        f.numeroFacture +
        '. Vérifiez cette facture avant de générer le rapport.',
    );
  let r: Snapshot;
  try {
    r = JSON.parse(f.requestData);
  } catch {
    throw bad();
  }
  const t = r?._totals;
  if (
    !t ||
    !Object.hasOwn(INVOICE_TYPE_LABELS, r.type) ||
    !Number.isFinite(t.total) ||
    !Array.isArray(r.items) ||
    !r.items.length ||
    !['ttc', 'ht'].includes(String(r.mode).toLowerCase())
  )
    throw bad();
  const groups = TAX_GROUPS.flatMap((groupe) => {
    const k = groupe.toLowerCase(),
      h = t['ha' + k],
      v = t['va' + k] ?? 0,
      b = t['ta' + k] ?? h + v;
    if (!h && !v && !b && !r.items.some((i) => i.taxGroup === groupe))
      return [];
    const taux =
      t['t' + k] ??
      r._issuer?.taxRates?.[k] ??
      ({ A: 0, B: 19, C: 10, D: 5, L: 0 } as Record<string, number>)[groupe];
    if (![h, v, b, taux].every(Number.isFinite) || h + v !== b) throw bad();
    return [
      { groupe, taux, montantTotal: b, montantTaxable: h, montantTaxe: v },
    ];
  });
  const isb = t.isb ?? 0;
  if (
    groups.reduce((n, g) => n + g.montantTotal, 0) + isb !== t.total ||
    (r.payment?.length &&
      r.payment.reduce((s, p) => s + p.amount, 0) !== t.total) ||
    r.items.some(
      (i) =>
        !groups.some((g) => g.groupe === i.taxGroup) ||
        !Number.isFinite(i.price) ||
        !(i.quantity > 0),
    )
  )
    throw bad();
  return { r, groups, isb, sign: CREDIT_TYPES.has(r.type) ? -1 : 1 };
}
function period(debut: Date, fin: Date) {
  if (!Number.isFinite(+debut) || !Number.isFinite(+fin) || debut > fin)
    throw Error('Vérifiez les dates du rapport.');
  return { gte: debut, lte: fin };
}
function certified(configurationId: string, debut: Date, fin: Date) {
  return {
    configurationId,
    statut: 'certifiee',
    vente: operational,
    dateTimeCertification: period(debut, fin),
  };
}
async function computeSalesReport(
  db: DB,
  config: ConfigRow,
  debut: Date,
  fin: Date,
  type: 'X' | 'Z',
  mode: SalesReport['mode'],
): Promise<Omit<SalesReport, 'meta'>> {
  const factures = await db.factureESECeF.findMany({
    where: certified(config.id, debut, fin),
    select: {
      numeroFacture: true,
      requestData: true,
      vente: {
        select: {
          methodePaiement: true,
          remiseMontant: true,
          remise: true,
          sousTotal: true,
          items: {
            select: {
              remiseMontant: true,
              prixUnitaire: true,
              quantite: true,
              remise: true,
            },
          },
        },
      },
    },
  });
  const matrix = new Map<
    string,
    { type: string; groupe: string; taux: number } & ReportCell
  >();
  const perType = new Map<
    string,
    { type: string; nombre: number } & ReportCell
  >();
  const perGroup = new Map<
    string,
    { groupe: string; taux: number } & ReportCell
  >();
  const perPayment = new Map<string, number>();
  const counter = (libelle: string) => ({ libelle, nombre: 0, montant: 0 });
  const lines = counter('Remises sur article'),
    basket = counter('Remises sur panier'),
    changes = counter('Lignes de vente à prix modifié'),
    credits = counter('Avoirs'),
    stamps = counter('Timbres'),
    cancelled = counter('Ventes annulées avant certification');
  const add = (c: ReturnType<typeof counter>, amount: number) => {
    c.nombre++;
    c.montant += amount;
  };
  let isbNet = 0;
  for (const facture of factures) {
    const { r, groups, isb, sign } = snapshot(facture);
    const factureType = r.type,
      totals = r._totals;
    const typeAgg = perType.get(factureType) || {
      type: factureType,
      nombre: 0,
      montantTotal: 0,
      montantTaxable: 0,
      montantTaxe: 0,
    };
    typeAgg.nombre++;
    isbNet += sign * isb;
    if (sign < 0) add(credits, totals.total);
    else {
      const sale = facture.vente;
      const global = sale.remiseMontant ?? (sale.sousTotal * sale.remise) / 100;
      if (global > 0) add(basket, global);
      const beforeLines = lines.nombre;
      for (const line of sale.items) {
        const d =
          line.remiseMontant ??
          (line.prixUnitaire * line.quantite * line.remise) / 100;
        if (d > 0) add(lines, d);
      }
      // Anciennes ventes sans détail local de la remise.
      const fallback = beforeLines === lines.nombre && !global;
      for (const item of r.items) {
        if (
          fallback &&
          item.taxGroup !== 'L' &&
          item.originalPrice != null &&
          item.originalPrice > item.price
        )
          add(lines, (item.originalPrice - item.price) * item.quantity);
        if (item.taxGroup === 'L') add(stamps, item.price * item.quantity);
        else if (
          item.originalPrice != null &&
          item.originalPrice !== item.price
        )
          add(
            changes,
            Math.abs(item.originalPrice - item.price) * item.quantity,
          );
      }
    }
    for (const {
      groupe,
      taux,
      montantTotal,
      montantTaxable,
      montantTaxe,
    } of groups) {
      typeAgg.montantTotal += montantTotal;
      typeAgg.montantTaxable += montantTaxable;
      typeAgg.montantTaxe += montantTaxe;

      const mkey = factureType + '|' + groupe + '|' + taux;
      const cell = matrix.get(mkey) || {
        type: factureType,
        groupe,
        taux,
        montantTotal: 0,
        montantTaxable: 0,
        montantTaxe: 0,
      };
      cell.montantTotal += montantTotal;
      cell.montantTaxable += montantTaxable;
      cell.montantTaxe += montantTaxe;
      matrix.set(mkey, cell);

      // La ventilation par groupe applique le sens (avoirs négatifs) pour refléter le net.

      const gcell = perGroup.get(groupe + taux) || {
        groupe,
        taux,
        montantTotal: 0,
        montantTaxable: 0,
        montantTaxe: 0,
      };
      gcell.montantTotal += sign * montantTotal;
      gcell.montantTaxable += sign * montantTaxable;
      gcell.montantTaxe += sign * montantTaxe;
      perGroup.set(groupe + taux, gcell);
    }
    perType.set(factureType, typeAgg);

    // Modes de paiement : montants officiels de la requête, sinon mode de la vente.
    const payments = r.payment as
      | Array<{ name?: string; amount?: number }>
      | undefined;

    if (payments?.length) {
      for (const p of payments) {
        const name = String(p.name || 'AUTRE');
        perPayment.set(
          name,
          (perPayment.get(name) || 0) + sign * (Number(p.amount) || 0),
        );
      }
    } else {
      const name =
        PAYMENT_FROM_VENTE[facture.vente?.methodePaiement || 'especes'] ||
        'ESPECES';
      perPayment.set(
        name,
        (perPayment.get(name) || 0) + sign * (Number(totals.total) || 0),
      );
    }
  }
  const saleFilter = {
    ...operational,
    date: period(debut, fin),
    typeFacture: { in: ['FV', 'FT', 'EV', 'ET'] },
    OR: [
      { factureESECeF: null },
      {
        factureESECeF: {
          is: { configurationId: config.id, statut: { not: 'certifiee' } },
        },
      },
    ],
  };
  const nombreVentesIncompletes = await db.vente.count({
    where: { ...saleFilter, statut: 'en_cours' },
  });
  const ann = await db.vente.aggregate({
    where: { ...saleFilter, statut: 'annulee' },
    _count: true,
    _sum: { total: true },
  });
  cancelled.nombre = ann._count;
  cancelled.montant = ann._sum.total ?? 0;
  const reductionsCommerciales = lines.montant + basket.montant;
  const parTypeEtGroupe = Array.from(matrix.values())
    .map((c) => ({
      type: c.type,
      typeLabel: INVOICE_TYPE_LABELS[c.type] || c.type,
      groupe: c.groupe,
      taux: c.taux,
      montantTotal: round(c.montantTotal),
      montantTaxable: round(c.montantTaxable),
      montantTaxe: round(c.montantTaxe),
    }))
    .sort(
      (a, b) =>
        a.type.localeCompare(b.type) || a.groupe.localeCompare(b.groupe),
    );

  const parType = Array.from(perType.values())
    .map((t) => ({
      type: t.type,
      typeLabel: INVOICE_TYPE_LABELS[t.type] || t.type,
      nombre: t.nombre,
      estAvoir: CREDIT_TYPES.has(t.type),
      montantTotal: round(t.montantTotal),
      montantTaxable: round(t.montantTaxable),
      montantTaxe: round(t.montantTaxe),
    }))
    .sort((a, b) => a.type.localeCompare(b.type));

  const parGroupe = Array.from(perGroup.values())
    .map((g) => ({
      groupe: g.groupe,
      taux: g.taux,
      montantTotal: round(g.montantTotal),
      montantTaxable: round(g.montantTaxable),
      montantTaxe: round(g.montantTaxe),
    }))
    .sort((a, b) => a.groupe.localeCompare(b.groupe));

  const parPaiement = Array.from(perPayment.entries())
    .map(([modeName, montant]) => ({
      mode: modeName,
      libelle: PAYMENT_LABELS[modeName] || modeName,
      montant: round(montant),
    }))
    .sort((a, b) => b.montant - a.montant);

  const totaux = parType.reduce(
    (acc, t) => {
      const sign = t.estAvoir ? -1 : 1;
      acc.montantTotalNet += sign * t.montantTotal;
      acc.montantTaxableNet += sign * t.montantTaxable;
      acc.montantTaxeNet += sign * t.montantTaxe;
      return acc;
    },
    { montantTotalNet: 0, montantTaxableNet: 0, montantTaxeNet: 0 },
  );

  return {
    type,
    mode,
    debut: debut.toISOString(),
    fin: fin.toISOString(),
    nombreFactures: factures.length,
    parTypeEtGroupe,
    parType,
    parGroupe,
    parPaiement,
    controles: [lines, basket, changes, credits, stamps, cancelled].map(
      (c) => ({ ...c, montant: round(c.montant) }),
    ),
    isbNet,
    reductionsCommerciales: round(reductionsCommerciales),
    nombreVentesIncompletes,
    totaux: {
      montantTotalNet: round(totaux.montantTotalNet),
      montantTaxableNet: round(totaux.montantTaxableNet),
      montantTaxeNet: round(totaux.montantTaxeNet),
    },
  };
}

async function articles(
  db: DB,
  config: ConfigRow,
  debut: Date,
  fin: Date,
  periodique: boolean,
  meta: ReportMeta,
): Promise<ArticleReport> {
  const docs = await db.factureESECeF.findMany({
    where: certified(config.id, debut, fin),
    select: {
      requestData: true,
      numeroFacture: true,
      vente: {
        select: {
          items: {
            select: {
              code: true,
              libelle: true,
              medicament: {
                select: {
                  id: true,
                  nom: true,
                  codeBarres: true,
                  categorie: true,
                  quantiteStock: true,
                },
              },
            },
          },
        },
      },
    },
  });
  const rows = new Map<string, ArticleReportRow>();
  let isbNet = 0;
  for (const f of docs) {
    const { groups, r, sign, isb } = snapshot(f);
    isbNet += sign * isb;
    for (const g of groups) {
      const items = r.items.filter((i) => i.taxGroup === g.groupe);
      const base = items.reduce((s, i) => s + i.quantity * i.price, 0);
      if (!base && g.montantTotal)
        throw Error('Ventilation impossible pour ' + f.numeroFacture);
      // Répartition cumulative du TTC certifié, y compris les arrondis en mode HT.
      let weight = 0,
        allocated = 0;
      for (const i of items) {
        const matches = f.vente.items.filter((l) =>
          i.code
            ? (l.code || l.medicament?.codeBarres) === i.code
            : (l.libelle || l.medicament?.nom) === i.name,
        );
        const med =
          matches.length &&
          matches.every((l) => l.medicament?.id === matches[0].medicament?.id)
            ? matches[0].medicament
            : null;
        const code = i.code || med?.id || '—';
        const categorie =
          g.groupe === 'L'
            ? 'Droits de timbre'
            : med?.categorie || 'Hors catalogue';
        const mode = r.mode.toUpperCase();
        const key = JSON.stringify([
          med?.id,
          code,
          i.name,
          g.groupe,
          g.taux,
          i.price,
          mode,
          categorie,
        ]);
        const row = rows.get(key) ?? {
          code,
          nom: i.name,
          categorie,
          groupe: g.groupe,
          mode,
          prixUnitaire: i.price,
          tauxImpot: g.taux,
          quantiteVendue: 0,
          quantiteRetournee: 0,
          quantiteStock: med?.quantiteStock ?? null,
          montant: 0,
        };
        weight += i.quantity * i.price;
        const target = base ? Math.round((weight * g.montantTotal) / base) : 0;
        row.montant += sign * (target - allocated);
        allocated = target;
        if (sign < 0) row.quantiteRetournee += i.quantity;
        else row.quantiteVendue += i.quantity;
        rows.set(key, row);
      }
    }
  }
  const articles = [...rows.values()].sort(
    (a, b) =>
      a.categorie.localeCompare(b.categorie) || a.nom.localeCompare(b.nom),
  );
  const sums = new Map<string, ArticleReport['categories'][number]>();
  for (const row of articles) {
    const c = sums.get(row.categorie) ?? {
      categorie: row.categorie,
      vendue: 0,
      retournee: 0,
      montant: 0,
    };
    c.vendue += row.quantiteVendue;
    c.retournee += row.quantiteRetournee;
    c.montant += row.montant;
    sums.set(c.categorie, c);
  }
  return {
    type: 'A',
    meta,
    periodique,
    articles,
    categories: [...sums.values()],
    isbNet,
    montantNet: articles.reduce((n, a) => n + a.montant, 0),
    nombreArticles: new Set(
      [...rows.values()].map((a) => JSON.stringify([a.code, a.nom])),
    ).size,
    debut: debut.toISOString(),
    fin: fin.toISOString(),
  };
}

type Actor = { id: string; name: string };
type Dates = { debut?: Date; fin?: Date };
type Kind = 'X' | 'A' | 'Z';
async function generate(
  type: Kind,
  params: Dates,
  actor?: Actor,
  expectedZ?: number,
) {
  return prisma.$transaction(
    async (db) => {
      // Même verrou que la finalisation des certifications et les encaissements.
      await cashLock(db);
      const config = await activeConfig(db);
      const configurationId = config.id;
      const meta = await buildMeta(db, config);
      const lastZ =
        type === 'A'
          ? null
          : await db.rapportZ.findFirst({
              where: { configurationId },
              orderBy: { numero: 'desc' },
            });
      const periodique = !!(params.debut || params.fin);
      const previous =
        type === 'A' && !periodique
          ? await db.rapportLecture.findFirst({
              where: { configurationId, type, periodique: false },
              orderBy: { fin: 'desc' },
              select: { fin: true },
            })
          : lastZ;
      // Les bornes archivées sont inclusives à la milliseconde.
      const debut =
        params.debut ??
        new Date(!periodique && previous ? previous.fin.getTime() + 1 : 0);
      const fin = params.fin ?? new Date(Date.now() - 1);
      period(debut, fin);
      const numero = (lastZ?.numero ?? 0) + 1;
      if (type === 'Z' && expectedZ !== undefined && numero !== expectedZ)
        throw Error('Une autre clôture a eu lieu. Actualisez le rapport.');
      const report =
        type === 'A'
          ? await articles(db, config, debut, fin, periodique, meta)
          : {
              ...(await computeSalesReport(
                db,
                config,
                debut,
                fin,
                type,
                periodique ? 'periode' : 'quotidien',
              )),
              meta,
              numeroZ: type === 'Z' ? numero : undefined,
              dernierZ: lastZ
                ? { numero: lastZ.numero, fin: lastZ.fin.toISOString() }
                : null,
            };
      if (actor) {
        const data = {
          configurationId,
          debut,
          fin,
          genereePar: actor.name,
          donnees: JSON.parse(JSON.stringify(report)),
        };
        const saved =
          type === 'Z'
            ? await db.rapportZ.create({ data: { ...data, numero } })
            : await db.rapportLecture.create({
                data: { ...data, type, periodique },
              });
        await db.auditLog.create({
          data: {
            module: 'rapports',
            action: 'create',
            userId: actor.id,
            userName: actor.name,
            targetId: saved.id,
            message:
              type === 'Z'
                ? 'Clôture du rapport Z n° ' + numero
                : 'Génération du rapport ' + type,
          },
        });
      }
      return report;
    },
    { timeout: 30000 },
  );
}
export function generateXReport(
  p: Dates & { mode: SalesReport['mode'] },
  actor?: Actor,
) {
  if (p.mode === 'periode' && (!p.debut || !p.fin))
    throw Error('Indiquez les deux dates.');
  return generate('X', p.mode === 'periode' ? p : {}, actor);
}
export function generateAReport(p: Dates, actor?: Actor) {
  return generate('A', p, actor);
}
export function previewZReport() {
  return generate('Z', {});
}
export function closeZReport(name: string, id: string, numero?: number) {
  return generate('Z', {}, { name, id }, numero);
}
const columns = {
  id: true,
  debut: true,
  fin: true,
  genereePar: true,
  dateCreation: true,
} as const;
export async function listZReports(limit = 50, before?: number) {
  const config = await activeConfig();
  return prisma.rapportZ.findMany({
    where: {
      configurationId: config.id,
      numero: before ? { lt: before } : undefined,
    },
    orderBy: { numero: 'desc' },
    take: limit,
    select: { ...columns, numero: true },
  });
}
export async function archive(type: Kind, id: string | null, page: number) {
  const configurationId = (await activeConfig()).id;
  const query = {
    skip: page * 25,
    take: 25,
    orderBy: [{ dateCreation: 'desc' as const }, { id: 'desc' as const }],
  };
  if (id) {
    const where = { id, configurationId };
    const row =
      type === 'Z'
        ? await prisma.rapportZ.findFirst({ where, select: { donnees: true } })
        : await prisma.rapportLecture.findFirst({
            where: { ...where, type },
            select: { donnees: true },
          });
    if (!row) throw Error('Rapport introuvable.');
    return row.donnees;
  }
  return type === 'Z'
    ? prisma.rapportZ.findMany({
        ...query,
        where: { configurationId },
        select: { ...columns, numero: true },
      })
    : prisma.rapportLecture.findMany({
        ...query,
        where: { configurationId, type },
        select: { ...columns, periodique: true },
      });
}
