import type { StockTx } from './stock-ledger';
export const cashLock = (tx: StockTx) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(742022)`;
export async function activeCash(tx: any, userId: string) {
  return tx.sessionCaisse.findFirst({
    where: { utilisateurId: userId, statut: 'ouverte' },
  });
}
export async function recordCash(tx: StockTx, venteId: string) {
  const v = await tx.vente.findUniqueOrThrow({
    where: { id: venteId },
    include: { prise: true },
  });
  if (v.statut !== 'terminee')
    throw Error('La vente doit être terminée pour son encaissement.');
  if (v.prise) {
    if (v.prise.total !== Math.round(Math.abs(v.total)))
      throw Error('Total de prise en charge incohérent.');
    const { recordCoverage } = await import('./insurance');
    await recordCoverage(tx, v.prise, v.numeroFacture, v.vendeur);
  }
  const montant =
    (Math.round(Math.abs(v.total)) - (v.prise?.part ?? 0)) *
    (v.typeFacture === 'FA' || v.typeFacture === 'EA' ? -1 : 1);
  await tx.encaissement.upsert({
    where: { venteId },
    create: { venteId, caisseId: v.caisseId, mode: v.methodePaiement, montant },
    update: {},
  });
}
export function cashSummary(session: any) {
  const byMode: Record<string, number> = {};
  for (const e of session.encaissements || [])
    byMode[e.mode] = (byMode[e.mode] || 0) + e.montant;
  const deposits = (session.mouvements || [])
    .filter((m: any) => m.type === 'entree')
    .reduce((s: number, m: any) => s + m.montant, 0);
  const withdrawals = (session.mouvements || [])
    .filter((m: any) => m.type === 'sortie')
    .reduce((s: number, m: any) => s + m.montant, 0);
  return {
    byMode,
    deposits,
    withdrawals,
    expected:
      session.fondOuverture + (byMode.especes || 0) + deposits - withdrawals,
  };
}
