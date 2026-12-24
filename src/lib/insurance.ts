import { computeStampDuty, mobileStampItem } from '../utils/stampDuty';
import type {
  Prisma,
  Assurance,
  Assure,
  CouvertureVente,
} from '@prisma/client';
import { mobileShares, prorateAmount, splitDiscountedLine } from './discount';
import type { PaymentDto } from '../types/esecef';
type DB = Prisma.TransactionClient;
type Contract = Assure & { assurance: Assurance };
type Line = {
  medicamentId: string;
  groupeTaxation: string;
  quantite: number;
  sousTotal: number;
  id?: string;
};
type Fiscal = {
  taxes: Record<string, number>;
  paymentTypes: { type: string }[];
};
export function validContract(c: Contract, now = new Date()) {
  const day = (d: Date) => new Date(+d + 3600000).toISOString().slice(0, 10);
  return (
    c.actif &&
    day(c.dateDebut) <= day(now) &&
    (!c.dateFin || day(c.dateFin) >= day(now))
  );
}
export function estimate(
  c: Contract,
  lines: Line[],
  discount: number,
  ht: boolean,
  fiscal: Fiscal,
  mobile: boolean,
) {
  const a = c.assurance,
    taux = c.tauxCouverture ?? a.tauxCouverture;
  if (
    !Number.isFinite(taux) ||
    taux < 0 ||
    taux > 100 ||
    !Number.isFinite(discount) ||
    discount < 0
  )
    throw Error('Taux ou remise invalide.');
  const shares =
    mobile && discount
      ? mobileShares(
          lines.map((l) => ({
            taxGroup: l.groupeTaxation,
            lineSubtotal: l.sousTotal,
          })),
          discount,
        )
      : prorateAmount(
          lines.map((l) => l.sousTotal),
          discount,
        );
  const amounts = lines.flatMap((l, i) => {
    const net = Math.max(0, l.sousTotal - shares[i]),
      g = l.groupeTaxation;
    if (
      !l.medicamentId ||
      !Number.isSafeInteger(l.quantite) ||
      l.quantite <= 0 ||
      !Number.isFinite(net) ||
      !['A', 'B', 'C', 'D'].includes(g)
    )
      throw Error('Article non pris en charge.');
    const rate = ht ? Number(fiscal.taxes[g.toLowerCase()]) : 0;
    if (!Number.isFinite(rate)) throw Error('Taux fiscal manquant.');
    const unit = { quantity: l.quantite, price: Math.round(net / l.quantite) };
    return (mobile && discount ? splitDiscountedLine(unit, net) : [unit]).map(
      (u) => ({
        id: l.id,
        quantity: u.quantity,
        price: u.price,
        g,
        raw: u.price * u.quantity * (1 + rate / 100),
        eligible: !a.exclusions.includes(l.medicamentId),
      }),
    );
  });
  const bases: Record<string, number> = {};
  let covered = 0,
    base = 0,
    ttc = 0;
  const details = amounts.map((l) => {
    const before = bases[l.g] || 0;
    bases[l.g] = before + l.raw;
    const amount = Math.round(bases[l.g]) - Math.round(before);
    ttc += amount;
    if (l.eligible) base += amount;
    const next = Math.min(
      a.plafond ?? Infinity,
      Math.round((base * taux) / 100),
    );
    const part = next - covered;
    covered = next;
    return { ...l, amount, part };
  });
  return { taux, part: covered, base, ttc, details };
}
// SFE v2 §2.18 et API e-SECeF §2.4. Le choix parmi les modes
// génériques est une convention PharmaCare, sans affectation DGI à l'assurance.
const settlementCodes = ['CREDIT', 'AUTRE1', 'AUTRE2', 'AUTRE'] as const;
export function insurancePayment(catalogue: unknown, original?: string) {
  const types = (catalogue as Fiscal | null)?.paymentTypes;
  if (!Array.isArray(types)) return undefined;
  return settlementCodes.find(
    (code) =>
      (original === undefined || original === code) &&
      types.some((p) => p?.type === code),
  );
}
export function splitPayment(
  patient: PaymentDto,
  part: number,
  catalogue: unknown,
  original?: string,
): PaymentDto[] {
  if (!Number.isSafeInteger(part) || part < 0 || part > patient.amount)
    throw Error('Part assurance invalide.');
  if (!part) return [patient];
  const name = insurancePayment(catalogue, original);
  if (!name)
    throw Error(
      'Mode de règlement assurance indisponible sur ce compteur. Vérifiez les moyens de paiement synchronisés.',
    );
  const rest = patient.amount - part;
  return [
    ...(rest ? [{ ...patient, amount: rest }] : []),
    { name, amount: part },
  ];
}

export function receiptPayments(
  payments: PaymentDto[],
  coverage?: { mode: string; part: number } | null,
) {
  return payments.map((p, i) =>
    coverage?.mode === 'tiers' &&
    coverage.part > 0 &&
    i === payments.length - 1 &&
    p.amount === coverage.part &&
    settlementCodes.some((code) => p.name === code)
      ? { ...p, type: p.name + ' (ASSURANCE)' }
      : p,
  );
}
export async function quotes(db: DB, b: any, mobile: boolean) {
  if (
    typeof b.clientId !== 'string' ||
    !b.clientId ||
    !Array.isArray(b.items) ||
    !b.items.length ||
    b.items.length > 500
  )
    throw Error('Choisissez un client et des articles.');
  const config = await db.configurationESECeF.findFirstOrThrow({
    where: { actif: true },
  });
  const fiscal = config.catalogueFiscal as unknown as Fiscal;
  const paymentCode = insurancePayment(fiscal);
  const products = await db.medicament.findMany({
    where: {
      id: { in: b.items.map((i: any) => i.medicamentId.split('::')[0]) },
    },
    include: { conditionnements: true },
  });
  const lines = b.items.map((i: any) => {
    const [id, pack] = i.medicamentId.split('::'),
      m = products.find((p) => p.id === id);
    if (!m) throw Error('Article introuvable.');
    const price =
      pack || i.conditionnementId
        ? m.conditionnements.find(
            (p) => p.id === (pack || i.conditionnementId) && p.actif,
          )?.prixVente
        : m.prix;
    if (price == null) throw Error('Conditionnement indisponible.');
    return {
      medicamentId: id,
      quantite: i.quantite,
      groupeTaxation: m.groupeTaxation,
      sousTotal: mobile ? price * i.quantite : i.sousTotal,
    };
  });
  const policies = await db.assure.findMany({
    where: {
      clientId: b.clientId,
      id: { not: { startsWith: 'ex-v1-' } },
      assurance: { id: { not: { startsWith: 'ex-v1-' } } },
    },
    include: { assurance: true },
  });
  return {
    contrats: policies
      .filter((c) => validContract(c))
      .map((c) => {
        const a = c.assurance,
          { taux, part, base } = estimate(
            c,
            lines,
            b.discount ?? 0,
            config.modePrix === 'HT',
            fiscal,
            mobile,
          );
        return {
          id: c.id,
          nom: a.nom,
          numero: c.numeroPolice.slice(-4),
          taux,
          part,
          base,
          tiers: a.tiersPayant && !!paymentCode && part > 0,
          paymentCode: a.tiersPayant && part > 0 ? paymentCode : undefined,
          motif: !a.tiersPayant
            ? 'Tiers payant désactivé pour cette compagnie. Vérifiez sa convention dans Assurances.'
            : !part
              ? 'Aucune prise en charge sur ce panier. Vérifiez le taux et les exclusions.'
              : !paymentCode
                ? 'Aucun mode de règlement assurance disponible. Vérifiez les moyens de paiement du compteur.'
                : null,
          bon: a.bonObligatoire,
          ordonnance: a.ordonnanceObligatoire,
        };
      }),
  };
}
export async function reserveCoverage(
  db: DB,
  venteId: string,
  clientId: string,
  input: any,
  lines: Line[],
  discount: number,
  config: { modePrix: string; catalogueFiscal: unknown },
  mobile: boolean,
) {
  if (
    !clientId ||
    typeof input.assureId !== 'string' ||
    !['direct', 'tiers'].includes(input.mode)
  )
    throw Error('Sélection de couverture invalide.');
  const c = await db.assure.findFirst({
    where: { id: input.assureId, clientId },
    include: { assurance: true },
  });
  if (
    !c ||
    !validContract(c) ||
    c.id.startsWith('ex-v1-') ||
    c.assuranceId.startsWith('ex-v1-')
  )
    throw Error('Contrat expiré ou bénéficiaire invalide.');
  const a = c.assurance,
    f = config.catalogueFiscal as Fiscal,
    tiers = input.mode === 'tiers';
  const q = estimate(c, lines, discount, config.modePrix === 'HT', f, mobile);
  const paymentCode = tiers ? insurancePayment(f) : undefined;
  if (tiers && (!a.tiersPayant || !paymentCode || !q.part))
    throw Error('Tiers payant indisponible pour ce contrat ou ce compteur.');
  const base = lines.reduce((s, l) => s + l.sousTotal, 0) - discount;
  const params = mobile
    ? []
    : await db.parametres.findMany({
        where: {
          cle: {
            in: ['facturation.timbre.seuil', 'facturation.timbre.montant'],
          },
        },
      });
  const setting = (key: string, fallback: number) =>
    Number(
      params.find((p) => p.cle.endsWith(key))?.valeur?.replace(',', '.') ||
        fallback,
    );
  const timbre = mobile
    ? mobileStampItem(base)?.price || 0
    : Math.round(
        computeStampDuty(base, setting('seuil', 5000), setting('montant', 0)),
      );
  if (
    input.part !== (tiers ? q.part : 0) ||
    !Number.isSafeInteger(input.total) ||
    input.total !== q.ttc + timbre
  )
    throw Error('Montants actualisés. Vérifiez la prise en charge.');
  function ref(s: unknown, required: boolean) {
    if (s != null && (typeof s !== 'string' || s.length > 100))
      throw Error('Référence invalide.');
    const text = String(s ?? '').trim();
    if (required && !text)
      throw Error('Référence de bon ou d’ordonnance requise.');
    return text || null;
  }
  await db.couvertureVente.create({
    data: {
      venteId,
      assureId: c.id,
      mode: input.mode,
      total: input.total,
      part: input.part,
      taux: q.taux,
      delai: a.delai,
      bon: ref(input.bon, tiers && a.bonObligatoire),
      ordonnance: ref(input.ordonnance, tiers && a.ordonnanceObligatoire),
      details: {
        ...(paymentCode ? { paymentCode } : {}),
        lines: q.details,
        estimation: q.part,
        convention: a.convention,
        assuranceId: a.id,
        police: c.numeroPolice,
      },
    },
  });
}
export function creditAmount(
  prise: CouvertureVente,
  selected: { index: number; quantity: number; remaining: number }[],
  total: number,
) {
  if (prise.mode !== 'tiers') return 0;
  const lines = (prise.details as any).lines;
  const amount = selected.reduce((sum, l) => {
    const row = lines[l.index];
    if (!row || l.remaining > row.quantity)
      throw Error('Ventilation de l’avoir indisponible.');
    const share = (n: number) => Math.round((n * row.part) / row.quantity);
    return sum + share(l.remaining) - share(l.remaining - l.quantity);
  }, 0);
  if (amount > total || !Number.isSafeInteger(amount))
    throw Error('Vérifiez la répartition de l’avoir.');
  return amount;
}
export async function recordCoverage(
  db: DB,
  p: CouvertureVente,
  number: string,
  operator: string,
) {
  if (
    !(
      await db.couvertureVente.updateMany({
        where: { venteId: p.venteId, finalisee: false },
        data: { finalisee: true },
      })
    ).count ||
    p.mode !== 'tiers'
  )
    return;
  const now = new Date();
  if (!p.origine) {
    await db.dossierRemboursement.create({
      data: {
        reference: 'TP-' + number,
        assuranceId: (p.details as any).assuranceId,
        assureId: p.assureId,
        venteId: p.venteId,
        periodeDebut: now,
        periodeFin: now,
        montantTotal: p.total,
        montantCouvert: p.part,
        montantPayeClient: p.total - p.part,
        montantRembourse: 0,
        statut: 'a_transmettre',
      },
    });
    return;
  }
  const d = await db.dossierRemboursement.findFirstOrThrow({
    where: { venteId: p.origine, reference: { startsWith: 'TP-' } },
  });
  const net = d.montantCouvert - p.part;
  if (net < 0) throw Error('Avoir supérieur à la part assurée.');
  await db.dossierRemboursement.update({
    where: { id: d.id },
    data: {
      montantTotal: { decrement: p.total },
      montantPayeClient: { decrement: p.total - p.part },
      montantCouvert: net,
      statut:
        d.montantRembourse > net
          ? 'trop_percu'
          : net === 0
            ? 'annule'
            : net === d.montantRembourse
              ? 'rembourse'
              : d.statut,
      mouvements: {
        create: {
          auteur: operator,
          nature: 'avoir',
          montant: -p.part,
          reference: 'AV-' + number,
        },
      },
    },
  });
}
