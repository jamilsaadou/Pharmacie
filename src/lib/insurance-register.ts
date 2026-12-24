import type { Assurance, Assure } from '@/types';
import type { Policy } from '@/components/features/Insurance';
import { excelDay, type Sheet } from '../utils/excel';
export type Company = Assurance & Policy;
export type Member = Assure & {
  client: { nom: string; prenom: string; telephone: string | null };
};
export function closing(today: Date, day: number | null) {
  if (!day) return null;
  const y = today.getUTCFullYear(),
    m = today.getUTCMonth();
  const date = (month: number) =>
    new Date(
      Date.UTC(
        y,
        month,
        Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()),
      ),
    );
  return date(m) < today ? date(m + 1) : date(m);
}
export function status(s: Member, today: Date) {
  if (!s.actif) return 'Suspendu';
  if (excelDay(s.dateDebut)! > today) return 'À venir';
  const end = excelDay(s.dateFin);
  if (!end) return 'Actif';
  const days = (+end - +today) / 86400000;
  return days < 0 ? 'Expiré' : days <= 30 ? 'Fin sous 30 j' : 'Actif';
}
export const active = (s: string) => s === 'Actif' || s === 'Fin sous 30 j';
export function register(companies: Company[], members: Member[], today: Date) {
  const groups = new Map<string, Member[]>();
  for (const s of members) {
    const group = groups.get(s.assuranceId) ?? [];
    group.push(s);
    groups.set(s.assuranceId, group);
  }
  return companies
    .map((a) => {
      const contracts = (groups.get(a.id) || []).map((s) => ({
        ...s,
        name: [s.client.prenom, s.client.nom].join(' '),
        company: a.nom,
        rate: s.tauxCouverture ?? a.tauxCouverture,
        state: status(s, today),
      }));
      const live = contracts.filter((s) => active(s.state));
      return {
        ...a,
        contracts,
        people: new Set(contracts.map((s) => s.clientId)).size,
        covered: new Set(live.map((s) => s.clientId)).size,
        soon: live.filter((s) => s.state === 'Fin sous 30 j').length,
        next: closing(today, a.jourArrete),
      };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}
type RecordCompany = ReturnType<typeof register>[number];
export type Entry = RecordCompany['contracts'][number];
export function registrySheets(
  companies: RecordCompany[],
  entries: Entry[],
): Sheet[] {
  const yes = (b: boolean) => (b ? 'Oui' : 'Non');
  const subtitle = companies.length === 1 ? companies[0].nom : undefined;
  return [
    {
      name: 'Assurances',
      headers: [
        'Compagnie',
        'Code',
        'Convention',
        'Tiers payant',
        'Taux par défaut',
        'Assurés',
        'Assurés actifs',
        'Contrats',
        'Fins sous 30 j',
        'Jour d’arrêté',
        'Prochain arrêté',
        'Délai (jours)',
        'Plafond par vente',
        'Bon requis',
        'Ordonnance requise',
        'Téléphone',
        'E-mail',
        'Adresse',
        'Création',
      ],
      rows: companies.map((a) => [
        a.nom,
        a.code,
        a.convention,
        yes(a.tiersPayant),
        a.tauxCouverture / 100,
        a.people,
        a.covered,
        a.contracts.length,
        a.soon,
        a.jourArrete === 31 ? 'Fin de mois' : a.jourArrete,
        a.next,
        a.delai,
        a.plafond,
        yes(a.bonObligatoire),
        yes(a.ordonnanceObligatoire),
        a.telephone,
        a.email,
        a.adresse,
        excelDay(a.dateCreation),
      ]),
      money: [12],
      rates: [4],
    },
    {
      name: 'Assurés',
      subtitle,
      headers: [
        'Bénéficiaire',
        'Compagnie',
        'Police',
        'Matricule',
        'Titulaire',
        'Téléphone',
        'Taux',
        'Début',
        'Fin',
        'Statut',
      ],
      rows: entries.map((s) => [
        s.name,
        s.company,
        s.numeroPolice,
        s.matricule,
        s.titulaire,
        s.client.telephone,
        s.rate / 100,
        excelDay(s.dateDebut),
        excelDay(s.dateFin),
        s.state,
      ]),
      rates: [6],
    },
  ];
}
