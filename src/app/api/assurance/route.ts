import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/session';
import { apiError } from '@/lib/api-error';
import { quotes } from '@/lib/insurance';
import { settlement, transitions } from '@/lib/claims';
import { actorName } from '@/lib/stock-ledger';
import { assertInvoiceAccess } from '@/lib/sales-access';
import { cashLock } from '@/lib/cash-ledger';
import { operational } from '@/lib/operational-data';
const json = (data: unknown) =>
  NextResponse.json(data, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
async function manager() {
  const user = await requireUser(false, 'remboursements');
  if (!['admin', 'pharmacien'].includes(user.role))
    throw Error('ADMIN_REQUIRED');
  return user;
}
export async function GET(req: NextRequest) {
  try {
    const user = await manager(),
      p = req.nextUrl.searchParams;
    if (p.has('piece')) {
      const file = await prisma.pieceAssurance.findUniqueOrThrow({
        where: { id: p.get('piece')! },
      });
      await prisma.auditLog.create({
        data: {
          module: 'assurances',
          userId: user.id,
          userName: actorName(user),
          targetId: file.dossierId,
          message: 'Consultation du justificatif',
          action: 'view',
        },
      });
      return new Response(new Uint8Array(file.contenu), {
        headers: {
          'Content-Type': file.mime,
          'Content-Disposition':
            'attachment; filename="justificatif.' +
            (file.mime === 'application/pdf'
              ? 'pdf'
              : file.mime === 'image/png'
                ? 'png'
                : 'jpg') +
            '"',
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (p.has('conventions'))
      return json({
        assurances: await prisma.assurance.findMany({
          where: operational,
          orderBy: { nom: 'asc' },
        }),
        articles: await prisma.medicament.findMany({
          where: operational,
          select: { id: true, nom: true },
          orderBy: { nom: 'asc' },
        }),
      });
    const dossiers = await prisma.dossierRemboursement.findMany({
      where: operational,
      orderBy: { periodeDebut: 'desc' },
      include: {
        assurance: { select: { nom: true } },
        assure: {
          select: {
            numeroPolice: true,
            matricule: true,
            titulaire: true,
            client: { select: { nom: true, prenom: true } },
          },
        },
        vente: {
          select: {
            numeroFacture: true,
            prise: { select: { bon: true, ordonnance: true, taux: true } },
          },
        },
        mouvements: { orderBy: { date: 'desc' } },
        pieces: { select: { id: true, nature: true } },
      },
    });
    return json({ dossiers, transitions });
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.nextUrl.searchParams.has('devis')) {
      assertInvoiceAccess(await requireUser(false, 'ventes'), 'FV');
      return json(await quotes(prisma, await req.json(), false));
    }
    const user = await manager(),
      auteur = actorName(user);
    if (req.nextUrl.searchParams.has('piece')) {
      const fd = await req.formData(),
        file = fd.get('file'),
        dossierId = String(fd.get('id')),
        nature = String(fd.get('nature'));
      if (
        !(file instanceof File) ||
        file.size > 3000000 ||
        !['Carte', 'Ordonnance', 'Bon'].includes(nature)
      )
        throw Error('Justificatif requis, maximum 3 Mo.');
      const contenu = Buffer.from(await file.arrayBuffer()),
        sig = contenu.subarray(0, 8).toString('hex');
      const mime = sig.startsWith('255044462d')
        ? 'application/pdf'
        : sig.startsWith('ffd8ff')
          ? 'image/jpeg'
          : sig === '89504e470d0a1a0a'
            ? 'image/png'
            : null;
      if (!mime) throw Error('Envoyez un PDF, un JPEG ou un PNG.');
      await prisma.$transaction([
        prisma.pieceAssurance.create({
          data: { dossierId, nature, mime, contenu },
          select: { id: true },
        }),
        prisma.auditLog.create({
          data: {
            module: 'assurances',
            userId: user.id,
            userName: auteur,
            action: 'create',
            targetId: dossierId,
            message: 'Ajout de justificatif',
          },
        }),
      ]);
      return json({ ok: true });
    }
    const b = await req.json();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(742021)`;
      await cashLock(tx);
      if (b.action === 'convention') {
        if (
          (b.jourArrete != null && (!Number.isInteger(b.jourArrete) || b.jourArrete < 1 || b.jourArrete > 31)) ||
          !Number.isSafeInteger(b.delai) ||
          b.delai < 0 ||
          b.delai > 3650 ||
          (b.plafond !== null &&
            (!Number.isSafeInteger(b.plafond) || b.plafond <= 0)) ||
          !Array.isArray(b.exclusions) ||
          typeof b.convention !== 'string' ||
          (b.tiersPayant && !b.convention.trim()) ||
          !Number.isFinite(b.tauxCouverture) ||
          b.tauxCouverture < 0 ||
          b.tauxCouverture > 100
        )
          throw Error(
            'Vérifiez la convention, le taux, le plafond et le délai.',
          );
        await tx.assurance.update({
          where: { id: b.id },
          data: {
            jourArrete: b.jourArrete,
            convention: b.convention.trim(),
            tiersPayant: b.tiersPayant,
            tauxCouverture: b.tauxCouverture,
            delai: b.delai,
            plafond: b.plafond,
            exclusions: b.exclusions,
            bonObligatoire: b.bonObligatoire,
            ordonnanceObligatoire: b.ordonnanceObligatoire,
          },
        });
      } else {
        const d = await tx.dossierRemboursement.findUniqueOrThrow({
          where: { id: b.id },
          include: {
            vente: { select: { prise: { select: { delai: true } } } },
            assurance: { select: { delai: true } },
          },
        });
        const ref = String(b.reference ?? '').trim();
        if (!ref || ref.length > 120)
          throw Error(
            'Référence ou motif obligatoire (120 caractères maximum).',
          );
        const { montant, statut, montantRembourse } = settlement(
          d,
          b.action,
          b.montant,
        );
        const reference = b.action + '-' + ref;
        if (
          await tx.mouvementAssurance.findFirst({
            where: { dossierId: d.id, reference },
          })
        )
          throw Error('Référence déjà utilisée.');
        const now = new Date();
        await tx.dossierRemboursement.update({
          where: { id: d.id },
          data: {
            statut,
            montantRembourse,
            ...(statut === 'transmis'
              ? {
                  transmisLe: now,
                  dateSoumission: now,
                  echeance: new Date(
                    +now +
                      (d.vente?.prise?.delai ?? d.assurance.delai) * 86400000,
                  ),
                }
              : {}),
            mouvements: {
              create: { nature: b.action, auteur, reference, montant },
            },
          },
        });
      }
      await tx.auditLog.create({
        data: {
          module: 'assurances',
          userId: user.id,
          userName: auteur,
          action: 'update',
          targetId: b.id,
          message: 'Assurances · ' + b.action,
        },
      });
    });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
