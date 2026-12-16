import { apiError } from '@/lib/api-error';
import { requireUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { actions, domains, boundary, activityNotes } from '@/lib/activity';

export async function GET(request: NextRequest) {
  try {
    await requireUser(false, 'logs');
    const p = request.nextUrl.searchParams;
    const module = p.get('module') || undefined,
      action = p.get('action') || undefined,
      user = p.get('userId');
    const start = p.get('dateDebut'),
      end = p.get('dateFin');
    const parse = (s: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(s) ? boundary(s) : new Date(s);
    const gte = start ? parse(start) : undefined,
      lte = end
        ? end.length === 10
          ? boundary(end, true)
          : new Date(end)
        : undefined;
    if (
      (gte && isNaN(+gte)) ||
      (lte && isNaN(+lte)) ||
      (gte && lte && gte > lte)
    )
      return NextResponse.json({ error: 'Période invalide.' }, { status: 400 });
    const where: Prisma.AuditLogWhereInput = {
      module,
      action,
      userId: user === 'system' ? null : user || undefined,
      date: { gte, lte },
    };
    const q = p.get('q')?.trim().slice(0, 120);
    if (q) {
      const match = { contains: q, mode: 'insensitive' as const };
      const codes = (dict: Record<string, string>) =>
        Object.keys(dict).filter((k) =>
          dict[k].toLowerCase().includes(q.toLowerCase()),
        );
      where.OR = [
        { message: match },
        { userName: match },
        { targetType: match },
        { targetId: match },
        { module: match },
        { action: match },
        { module: { in: codes(domains) } },
        { action: { in: codes(actions) } },
        { utilisateur: { is: { OR: [{ prenom: match }, { nom: match }] } } },
      ];
    }
    const orderBy = [{ date: 'desc' as const }, { id: 'desc' as const }];
    if (!p.has('page'))
      return NextResponse.json(
        await prisma.auditLog.findMany({ where, orderBy, take: 1000 }),
      );
    const size = [10, 25, 50, 100].includes(Number(p.get('size')))
      ? Number(p.get('size'))
      : 25;
    const asked = Math.max(1, Math.floor(Number(p.get('page')) || 1));
    const result = await prisma.$transaction(
      async (tx) => {
        const total = await tx.auditLog.count({ where });
        const page = Math.min(asked, Math.max(1, Math.ceil(total / size)));
        const identity = { select: { nom: true, prenom: true } };
        const logs = await tx.auditLog.findMany({
          where,
          orderBy,
          skip: (page - 1) * size,
          take: size,
          include: { utilisateur: identity },
        });
        const modules = await tx.auditLog.groupBy({
          by: ['module'],
          orderBy: { module: 'asc' },
        });
        const available = await tx.auditLog.groupBy({
          by: ['action'],
          where: { module },
          orderBy: { action: 'asc' },
        });
        const people = await tx.auditLog.groupBy({
          by: ['userId'],
          _max: { userName: true },
        });
        const users = await tx.utilisateur.findMany({
          where: {
            id: { in: people.flatMap((a) => (a.userId ? [a.userId] : [])) },
          },
          select: { id: true, nom: true, prenom: true },
        });
        const names = new Map(users.map((u) => [u.id, u.prenom + ' ' + u.nom]));
        const authors = people
          .map((a) => ({
            id: a.userId || 'system',
            name: a.userId
              ? names.get(a.userId) || a._max.userName || 'Ancien compte'
              : 'Système',
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        const ids = (domain: string) =>
          logs.flatMap((l) =>
            l.module === domain && l.targetId ? [l.targetId] : [],
          );
        const clients = await tx.client.findMany({
          where: { id: { in: ids('clients') } },
          select: { id: true, nom: true, prenom: true },
        });
        const sales = await tx.vente.findMany({
          where: { id: { in: ids('ventes') } },
          select: { id: true, numeroFacture: true },
        });
        const refs = new Map([
          ...clients.map(
            (c) => [c.id, [c.prenom, c.nom].filter(Boolean).join(' ')] as const,
          ),
          ...sales.map((s) => [s.id, s.numeroFacture] as const),
        ]);
        const rows = logs.map((l) => ({
          id: l.id,
          date: l.date,
          module: l.module,
          action: l.action,
          author:
            l.userName ||
            (l.utilisateur
              ? l.utilisateur.prenom + ' ' + l.utilisateur.nom
              : l.userId
                ? 'Ancien compte'
                : 'Système'),
          message: l.message
            .replace(/^Interface : /, '')
            .replace(/ #[a-f0-9-]{36}$/i, ''),
          reference: l.targetId ? refs.get(l.targetId) || l.targetType : null,
          targetId: l.targetId,
          notes: activityNotes(l.details),
        }));
        return {
          total,
          page,
          rows,
          authors,
          modules: modules.map((m) => m.module),
          actions: available.map((a) => a.action),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return apiError(error);
  }
}
// POST - Créer un nouveau log
export async function POST(request: NextRequest) {
  try {
    const actor = await requireUser();
    const body = await request.json();

    const {
      module,
      action,
      userId,
      userName,
      targetType,
      targetId,
      message,
      details,
    } = body;

    // Validation des champs requis
    if (!module || !action || !message) {
      return NextResponse.json(
        { error: 'Les champs module, action et message sont requis' },
        { status: 400 },
      );
    }

    const log = await prisma.auditLog.create({
      data: {
        module,
        action,
        userId: actor.id,
        userName: `${actor.prenom} ${actor.nom}`,
        targetType,
        targetId,
        message: 'Interface : ' + String(message).slice(0, 2000),
        details: JSON.stringify({
          source: 'interface',
          donnees: details || null,
        }),
      },
    });

    return NextResponse.json(log, { status: 201 });
  } catch (error) {
    if (
      error instanceof Error &&
      ['SESSION_REQUIRED', 'ADMIN_REQUIRED'].includes(error.message)
    )
      return apiError(error);
    console.error('Erreur lors de la création du log:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la création du log' },
      { status: 500 },
    );
  }
}

// DELETE - Supprimer tous les logs (vider le journal)
export async function DELETE() {
  try {
    await requireUser(true);
    return NextResponse.json(
      {
        error:
          'Le journal est conservé pour la traçabilité et ne peut pas être effacé.',
      },
      { status: 409 },
    );
  } catch (error) {
    return apiError(error);
  }
}
