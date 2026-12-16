export const domains: Record<string, string> = {
  system: 'Système',
  stock: 'Stock',
  ventes: 'Ventes',
  clients: 'Clients',
  caisse: 'Caisse',
  utilisateurs: 'Équipe',
  rayons: 'Rayons',
  assurances: 'Assurances',
  esecef: 'Certification',
  sauvegardes: 'Sauvegardes',
  commandes: 'Commandes',
  rapports: 'Rapports',
  fournisseurs: 'Fournisseurs',
  parametres: 'Paramètres',
  medicaments: 'Articles',
  dashboard: 'Tableau de bord',
  facturation: 'Facturation',
};
export const actions: Record<string, string> = {
  create: 'Création',
  update: 'Modification',
  delete: 'Suppression',
  view: 'Consultation',
  export: 'Export',
  login: 'Connexion',
  logout: 'Déconnexion',
  transfer: 'Transfert',
  sale: 'Vente',
  other: 'Autre',
  confirm: 'Confirmation',
  cancel: 'Annulation',
  print: 'Impression',
};
export function label(dict: Record<string, string>, key: string) {
  return Object.hasOwn(dict, key) ? dict[key] : key.replaceAll('_', ' ');
}
export function dayInNiamey(offset = 0) {
  return new Date(Date.now() + 3600000 - offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function boundary(day: string, end = false) {
  return new Date(day + (end ? 'T23:59:59.999+01:00' : 'T00:00:00+01:00'));
}
export type ActivityPage = {
  total: number;
  page: number;
  modules: string[];
  actions: string[];
  authors: { id: string; name: string }[];
  rows: {
    id: string;
    date: string;
    module: string;
    action: string;
    author: string;
    message: string;
    reference: string | null;
    targetId: string | null;
    notes: string[];
  }[];
};
export function activityNotes(raw: string | null) {
  const notes: string[] = [];
  try {
    const data = JSON.parse(raw || '{}');
    if (data?.source === 'interface') notes.push('Signalé par l’interface');
    for (const [key, name] of Object.entries({
      expected: 'Attendu',
      counted: 'Compté',
      delta: 'Écart',
    })) {
      if (typeof data?.[key] === 'number')
        notes.push(name + ' · ' + data[key].toLocaleString('fr-FR') + ' FCFA');
    }
    if (typeof data?.motif === 'string' && data.motif.trim())
      notes.push('Motif · ' + data.motif);
  } catch {
    /* Older entries may contain plain text. */
  }
  return notes;
}
