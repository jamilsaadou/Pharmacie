'use client';
import { useState, useMemo, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Plus,
  Trash2,
  Search,
  ArrowLeft,
  ShieldCheck,
  CalendarDays,
  Users,
  Clock3,
} from 'lucide-react';
import { Conventions, fcfa } from './Insurance';
import { AddAssuranceModal } from './AddAssuranceModal';
import { AddAssureModal } from './AddAssureModal';
import { useServerCollection } from '@/hooks/useServerCollection';
import { downloadExcel, excelDay } from '@/utils/excel';
import {
  register,
  registrySheets,
  active,
  type Company,
  type Member,
} from '@/lib/insurance-register';
const fmt = (d?: Date | null) =>
  d ? d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Niamey' }) : '—';
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const todayKey = () => excelDay(new Date())!.toISOString().slice(0, 10);
const pageSize = 20;
export default function AssuranceManagement() {
  const companies = useServerCollection<Company>('/api/collections/assurances');
  const members = useServerCollection<Member>(
    '/api/collections/assures?registre=1',
  );
  const [day, setDay] = useState(todayKey);
  useEffect(() => {
    const t = setInterval(() => setDay(todayKey()), 60000);
    return () => clearInterval(t);
  }, []);
  const [tab, setTab] = useState('Assurances'),
    [selected, choose] = useState(''),
    [query, search] = useState(''),
    [filter, setFilter] = useState(''),
    [sort, order] = useState('Nom'),
    [page, go] = useState(0),
    [modal, open] = useState(''),
    [busy, setBusy] = useState(false);
  const rows = useMemo(
    () => register(companies.items, members.items, new Date(day)),
    [companies.items, members.items, day],
  );
  const current = rows.find((a) => a.id === selected);
  const detail = tab === 'Assurés';
  const all = useMemo(() => rows.flatMap((a) => a.contracts), [rows]);
  const source = current?.contracts ?? all;
  const q = normalize(query);
  const match = (...parts: unknown[]) =>
    !q || normalize(parts.join(' ')).includes(q);
  const list = rows.filter(
    (a) =>
      match(a.nom, a.email, a.telephone, a.code, a.convention, a.adresse) &&
      (!filter ||
        (filter === 'Tiers payant'
          ? a.tiersPayant
          : filter === 'Sans tiers payant'
            ? !a.tiersPayant
            : filter === 'Arrêté à définir'
              ? !a.next
              : a.soon > 0)),
  );
  if (sort === 'Arrêté')
    list.sort(
      (a, b) =>
        (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity),
    );
  if (sort === 'Effectif') list.sort((a, b) => b.people - a.people);
  const entries = detail
    ? source
        .filter(
          (s) =>
            match(
              s.name,
              s.numeroPolice,
              s.matricule,
              s.titulaire,
              s.client.telephone,
              s.company,
            ) &&
            (!filter ||
              (filter === 'En cours' ? active(s.state) : s.state === filter)),
        )
        .sort((a, b) =>
          sort === 'Fin de contrat'
            ? (a.dateFin?.getTime() ?? Infinity) -
              (b.dateFin?.getTime() ?? Infinity)
            : a.name.localeCompare(b.name, 'fr'),
        )
    : [];
  const total = detail ? entries.length : list.length;
  const count = Math.max(1, Math.ceil(total / pageSize)),
    index = Math.min(page, count - 1),
    offset = index * pageSize;
  function reset(next: string, id = '', state = '') {
    setTab(next);
    choose(id);
    search('');
    setFilter(state);
    order('Nom');
    go(0);
  }
  const error = companies.error || members.error;
  const loading = companies.loading || members.loading;
  async function exportData(full = false) {
    setBusy(true);
    try {
      const group = current
        ? [current]
        : detail
          ? rows.filter((a) => entries.some((s) => s.assuranceId === a.id))
          : list;
      const data =
        full && current
          ? current.contracts
          : detail
            ? entries
            : list.flatMap((a) => a.contracts);
      const sheets = registrySheets(group, data);
      await downloadExcel(
        [current?.nom || tab, full ? 'fiche' : tab, day].join('-'),
        detail && !full ? [sheets[1]] : sheets,
      );
    } finally {
      setBusy(false);
    }
  }
  const people = new Set(source.map((s) => s.clientId)).size;
  const covered = new Set(
    source.filter((s) => active(s.state)).map((s) => s.clientId),
  ).size;
  const soon = source.filter((s) => s.state === 'Fin sous 30 j').length;
  const options = detail
    ? ['En cours', 'Fin sous 30 j', 'Expiré', 'À venir', 'Suspendu']
    : [
        'Tiers payant',
        'Sans tiers payant',
        'Arrêté à définir',
        'Fin sous 30 j',
      ];
  const empty = 'Aucun résultat pour cette sélection.';
  return (
    <section className="register space-y-5">
      {current && (
        <button
          className="flex items-center gap-1 text-sm font-medium text-emerald-800"
          onClick={() => reset('Assurances')}
        >
          <ArrowLeft size={16} />
          Toutes les assurances
        </button>
      )}
      <div className="reg-title">
        <div>
          <small>{current ? 'Fiche assurance' : 'Couverture santé'}</small>
          <h1>{current?.nom || 'Gestion des assurances'}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Conventions companyId={current?.id} />
          {!current && (
            <button onClick={() => open('company')}>
              <Plus size={16} />
              Nouvelle assurance
            </button>
          )}
          <button
            disabled={!rows.length}
            style={{ background: '#176946', color: 'white' }}
            onClick={() => open('member')}
          >
            <Plus size={16} />
            Nouvel assuré
          </button>
        </div>
      </div>
      {error ? (
        <div role="alert" className="reg-box p-5 text-red-700">
          {error}{' '}
          <button
            onClick={() => {
              void companies.refresh();
              void members.refresh();
            }}
          >
            Réessayer
          </button>
        </div>
      ) : loading ? (
        <p>Chargement des assurances…</p>
      ) : (
        <>
          {current && (
            <div className="reg-box">
              <div className="reg-bar">
                <b>
                  {current.code || 'Compagnie'} ·{' '}
                  {current.tiersPayant ? 'Tiers payant' : 'Paiement direct'}
                </b>
                <button disabled={busy} onClick={() => exportData(true)}>
                  <FileSpreadsheet size={16} />
                  Fiche complète Excel
                </button>
              </div>
              <div className="grid gap-4 border-t border-slate-100 p-5 text-sm sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <strong>Coordonnées</strong>
                  <p className="break-all">
                    {current.telephone || '—'}
                    <br />
                    {current.email}
                  </p>
                  {current.adresse}
                </div>
                <div>
                  <strong>Convention</strong>
                  <p>{current.convention || 'Non renseignée'}</p>Création le{' '}
                  {fmt(current.dateCreation)}
                </div>
                <div>
                  <strong>Prise en charge</strong>
                  <p>
                    {current.tauxCouverture} % ·{' '}
                    {current.plafond
                      ? fcfa(current.plafond) + ' par vente'
                      : 'Sans plafond'}
                  </p>
                  {[
                    current.bonObligatoire ? 'Bon requis' : '',
                    current.ordonnanceObligatoire ? 'Ordonnance requise' : '',
                    current.exclusions.length
                      ? current.exclusions.length + ' exclusions'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <div>
                  <strong>Arrêté mensuel</strong>
                  <p>
                    {current.jourArrete === 31
                      ? 'Fin de mois'
                      : current.jourArrete
                        ? 'Le ' + current.jourArrete
                        : 'Non défini'}
                  </p>
                  Délai de règlement · {current.delai} j
                </div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              {
                label: current ? 'Prochain arrêté' : 'Compagnies',
                value: current ? fmt(current.next) : rows.length,
                icon: current ? CalendarDays : ShieldCheck,
              },
              { label: 'Assurés', value: people, icon: Users },
              { label: 'Assurés actifs', value: covered, icon: ShieldCheck },
              {
                label: 'Contrats à échéance sous 30 j',
                value: soon,
                icon: Clock3,
              },
            ].map(({ label, value, icon: Icon }, i) => (
              <button
                key={label}
                disabled={!!current && !i}
                onClick={() =>
                  reset(
                    i ? 'Assurés' : 'Assurances',
                    selected,
                    i === 3 ? 'Fin sous 30 j' : i === 2 ? 'En cours' : '',
                  )
                }
                className="reg-kpi text-left enabled:hover:border-emerald-500"
                style={{ opacity: 1 }}
              >
                <div className="flex justify-between gap-2 text-xs font-medium text-slate-600">
                  {label}
                  <Icon
                    size={18}
                    className={i === 3 ? 'text-amber-600' : 'text-emerald-700'}
                  />
                </div>
                <div className="mt-2 text-xl font-semibold">{value}</div>
              </button>
            ))}
          </div>
          <div className="reg-box">
            <div className="reg-bar">
              {current ? (
                <b>Contrats des assurés</b>
              ) : (
                <div className="reg-tabs">
                  {['Assurances', 'Assurés'].map((t) => (
                    <button
                      key={t}
                      aria-pressed={tab === t}
                      onClick={() => reset(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
              <button disabled={busy || !total} onClick={() => exportData()}>
                <FileSpreadsheet size={16} />
                {busy ? 'Préparation…' : 'Exporter Excel'} ({total})
              </button>
            </div>
            <div className="reg-tools">
              <div className="relative min-w-0 flex-1 basis-56">
                <Search
                  size={16}
                  className="absolute left-3 top-3 text-slate-400"
                />
                <input
                  className="w-full"
                  style={{ paddingLeft: 36 }}
                  type="search"
                  aria-label="Rechercher"
                  placeholder={
                    detail
                      ? 'Nom, police, matricule, téléphone…'
                      : 'Compagnie, code, convention…'
                  }
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    go(0);
                  }}
                />
              </div>
              {detail && !current && (
                <select
                  aria-label="Filtrer par compagnie"
                  value=""
                  onChange={(e) => reset('Assurés', e.target.value)}
                >
                  <option value="">Toutes les compagnies</option>
                  {rows.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nom}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filtre"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  go(0);
                }}
              >
                <option value="">Tous les statuts</option>
                {options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                aria-label="Trier par"
                value={sort}
                onChange={(e) => {
                  order(e.target.value);
                  go(0);
                }}
              >
                {(detail
                  ? ['Nom', 'Fin de contrat']
                  : ['Nom', 'Effectif', 'Arrêté']
                ).map((x) => (
                  <option key={x} value={x}>
                    Tri · {x}
                  </option>
                ))}
              </select>
              {(query || filter) && (
                <button onClick={() => reset(tab, selected)}>
                  Réinitialiser
                </button>
              )}
            </div>
            <div
              className="reg-scroll"
              key={[index, filter, q, tab, sort, selected].join('|')}
            >
              <table>
                <thead>
                  <tr>
                    {(detail
                      ? [
                          'Bénéficiaire',
                          'Police · Matricule',
                          'Titulaire',
                          'Taux',
                          'Début',
                          'Fin',
                          'Statut',
                          'Actions',
                        ]
                      : [
                          'Compagnie',
                          'Couverture',
                          'Assurés',
                          'Fin sous 30 j',
                          'Prochain arrêté',
                          'Délai',
                          'Actions',
                        ]
                    ).map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail
                    ? entries.slice(offset, offset + pageSize).map((s) => (
                        <tr key={s.id}>
                          <td>
                            <strong>{s.name}</strong>
                            <small>{s.client.telephone}</small>
                            {!current && (
                              <button
                                className="text-xs text-emerald-700 underline"
                                onClick={() => reset('Assurés', s.assuranceId)}
                              >
                                {s.company}
                              </button>
                            )}
                          </td>
                          <td>
                            {s.numeroPolice}
                            <small>{s.matricule || '—'}</small>
                          </td>
                          <td>{s.titulaire || '—'}</td>
                          <td>{s.rate} %</td>
                          <td>{fmt(s.dateDebut)}</td>
                          <td>{fmt(s.dateFin)}</td>
                          <td>
                            <span
                              className={
                                'reg-pill ' +
                                (s.state === 'Actif'
                                  ? 'create'
                                  : s.state === 'Expiré'
                                    ? 'delete'
                                    : s.state === 'Suspendu'
                                      ? 'logout'
                                      : '')
                              }
                              style={
                                s.state === 'Fin sous 30 j'
                                  ? { background: '#fff0cb', color: '#955600' }
                                  : {}
                              }
                            >
                              {s.state}
                            </span>
                          </td>
                          <td>
                            <div className="flex items-center gap-3">
                              <button
                                className="text-xs font-semibold text-emerald-800"
                                onClick={() => {
                                  if (
                                    confirm(
                                      (s.actif ? 'Suspendre' : 'Réactiver') +
                                        ' le contrat de ' +
                                        s.name +
                                        ' ?',
                                    )
                                  )
                                    void members
                                      .update(s.id, { actif: !s.actif })
                                      .catch(() => {});
                                }}
                              >
                                {s.actif ? 'Suspendre' : 'Réactiver'}
                              </button>
                              <button
                                aria-label={'Supprimer le contrat de ' + s.name}
                                className="text-slate-400 hover:text-red-700"
                                onClick={() => {
                                  if (
                                    confirm(
                                      'Supprimer le contrat de ' +
                                        s.name +
                                        ' ?',
                                    )
                                  )
                                    void members.remove(s.id).catch(() => {});
                                }}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    : list.slice(offset, offset + pageSize).map((a) => (
                        <tr key={a.id}>
                          <td>
                            <button
                              onClick={() => reset('Assurés', a.id)}
                              className="text-left font-semibold text-emerald-900 hover:underline"
                            >
                              {a.nom}
                            </button>
                            <small>
                              {[a.code, a.telephone]
                                .filter(Boolean)
                                .join(' · ')}
                            </small>
                          </td>
                          <td>
                            <b>{a.tauxCouverture} %</b>
                            <small>
                              {a.tiersPayant
                                ? 'Tiers payant'
                                : 'Paiement direct'}
                            </small>
                          </td>
                          <td>
                            {a.people}
                            <small>{a.covered} actifs</small>
                          </td>
                          <td>
                            {a.soon ? (
                              <button
                                className="rounded-lg bg-amber-50 px-3 py-1 text-amber-900"
                                onClick={() =>
                                  reset('Assurés', a.id, 'Fin sous 30 j')
                                }
                              >
                                {a.soon}
                              </button>
                            ) : (
                              '0'
                            )}
                          </td>
                          <td>{a.next ? fmt(a.next) : 'Non défini'}</td>
                          <td className="whitespace-nowrap">{a.delai} j</td>
                          <td>
                            <div className="flex items-center gap-3">
                              <button
                                className="flex items-center font-semibold text-emerald-800 hover:underline"
                                onClick={() => reset('Assurés', a.id)}
                              >
                                Détails
                                <ChevronRight size={16} />
                              </button>
                              {!a.contracts.length && (
                                <button
                                  aria-label={'Supprimer ' + a.nom}
                                  className="text-slate-400 hover:text-red-700"
                                  onClick={() => {
                                    if (confirm('Supprimer ' + a.nom + ' ?'))
                                      void companies
                                        .remove(a.id)
                                        .catch(() => {});
                                  }}
                                >
                                  <Trash2 size={16} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                  {!total && (
                    <tr>
                      <td
                        colSpan={detail ? 8 : 7}
                        className="text-center text-slate-500"
                      >
                        {q || filter
                          ? empty
                          : detail
                            ? 'Aucun contrat enregistré.'
                            : 'Aucune assurance enregistrée.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="reg-bar">
              <span>
                {total ? offset + 1 : 0} – {Math.min(total, offset + pageSize)}{' '}
                sur {total}
              </span>
              <div className="flex items-center gap-3">
                <button
                  aria-label="Page précédente"
                  disabled={!index}
                  onClick={() => go(index - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                {index + 1} / {count}
                <button
                  aria-label="Page suivante"
                  disabled={index + 1 === count}
                  onClick={() => go(index + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {modal === 'company' && (
        <AddAssuranceModal isOpen onClose={() => open('')} />
      )}
      {modal === 'member' && (
        <AddAssureModal
          isOpen
          companyId={current?.id}
          onClose={() => open('')}
        />
      )}
    </section>
  );
}
