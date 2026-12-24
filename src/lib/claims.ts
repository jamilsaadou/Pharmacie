import type { Prisma, DossierRemboursement } from '@prisma/client';
type DB = Prisma.TransactionClient;
export function summary(
  rows: (DossierRemboursement & { assurance: { nom: string } })[],
) {
  const companies = new Map<
    string,
    {
      nom: string;
      facture: number;
      patient: number;
      couvert: number;
      recu: number;
      reste: number;
      retard: number;
      rejets: number;
      trop: number;
      prochaine: string | null;
    }
  >();
  for (const d of rows) {
    const c = companies.get(d.assuranceId) ?? {
      nom: d.assurance.nom,
      facture: 0,
      patient: 0,
      couvert: 0,
      recu: 0,
      reste: 0,
      retard: 0,
      rejets: 0,
      trop: 0,
      prochaine: null,
    };
    const net = d.montantCouvert - d.montantRembourse;
    c.facture += d.montantTotal;
    c.patient += d.montantPayeClient;
    c.couvert += d.montantCouvert;
    c.recu += d.montantRembourse;
    c.reste += Math.max(0, net);
    c.trop += Math.max(0, -net);
    if (net > 0 && d.echeance) {
      if (+d.echeance < Date.now()) c.retard += net;
      if (!c.prochaine || d.echeance.toISOString() < c.prochaine)
        c.prochaine = d.echeance.toISOString();
    }
    if (d.statut === 'rejete') c.rejets++;
    companies.set(d.assuranceId, c);
  }
  return { compagnies: [...companies.values()] };
}
export async function balances(db: DB) {
  return summary(
    await db.dossierRemboursement.findMany({
      where: { id: { not: { startsWith: 'ex-v1-' } } },
      include: { assurance: { select: { nom: true } } },
    }),
  );
}
export const transitions: Record<string, string[]> = {
  a_transmettre: ['transmis'],
  transmis: ['accepte', 'rejete', 'litige', 'paiement'],
  en_attente: ['transmis', 'paiement', 'rejete', 'litige', 'accepte'],
  accepte: ['paiement', 'litige', 'rejete'],
  partiel: ['paiement', 'litige', 'rejete'],
  rejete: ['litige', 'transmis'],
  litige: ['transmis', 'accepte', 'rejete', 'paiement'],
  trop_percu: ['restitution'],
};
export function settlement(
  d: DossierRemboursement,
  action: string,
  amount: number,
) {
  if (!transitions[d.statut]?.includes(action))
    throw Error('Transition impossible. Actualisez le dossier.');
  const movement = action === 'paiement' || action === 'restitution';
  const balance = d.montantCouvert - d.montantRembourse;
  if (
    movement &&
    (!Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > (action === 'paiement' ? balance : -balance))
  )
    throw Error('Montant supérieur au solde ou invalide.');
  const montant = movement ? (action === 'paiement' ? amount : -amount) : 0;
  const montantRembourse = d.montantRembourse + montant;
  const statut = !movement
    ? action
    : montantRembourse > d.montantCouvert
      ? 'trop_percu'
      : montantRembourse === d.montantCouvert
        ? d.montantCouvert
          ? 'rembourse'
          : 'annule'
        : 'partiel';
  return { montant, montantRembourse, statut };
}
