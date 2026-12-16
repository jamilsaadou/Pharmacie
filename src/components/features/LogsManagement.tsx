'use client';
import { useState, useEffect } from 'react';
import { RefreshCw, RotateCcw, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  actions,
  domains,
  label,
  dayInNiamey,
  type ActivityPage,
} from '@/lib/activity';
import './register.css';

const initial = {
  q: '',
  userId: '',
  module: '',
  action: '',
  dateDebut: '',
  dateFin: '',
};
const date = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeZone: 'Africa/Niamey',
});
const time = new Intl.DateTimeFormat('fr-FR', {
  timeStyle: 'medium',
  timeZone: 'Africa/Niamey',
});

export default function LogsManagement() {
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<ActivityPage>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);
  const invalid = !!filters.dateFin && filters.dateFin < filters.dateDebut;
  function apply(values: Partial<typeof initial>) {
    setFilters({ ...filters, ...values });
    setPage(1);
  }
  useEffect(() => {
    if (invalid) return;
    const abort = new AbortController();
    setPending(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          ...filters,
          page: String(page),
          size: String(size),
        });
        const res = await fetch('/api/logs?' + params, {
          signal: abort.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!abort.signal.aborted) setData(result);
      } catch {
        if (!abort.signal.aborted)
          setError(
            'Chargement du journal impossible. Réessayez en actualisant.',
          );
      } finally {
        if (!abort.signal.aborted) setPending(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [filters, page, size, refresh, invalid]);
  const visible = !invalid && !pending && !error && data;
  return (
    <div className="register space-y-5">
      <header className="reg-title">
        <div>
          <small>Traçabilité</small>
          <h1>Journal d’activité</h1>
        </div>
        <button onClick={() => setRefresh((v) => v + 1)}>
          <RefreshCw size={15} />
          Actualiser
        </button>
      </header>
      <div className="reg-box">
        <div className="reg-filters">
          <label>
            Recherche
            <input
              type="search"
              placeholder="Opération, auteur, référence"
              value={filters.q}
              onChange={(e) => apply({ q: e.target.value })}
            />
          </label>
          <label>
            Domaine
            <select
              value={filters.module}
              onChange={(e) => apply({ module: e.target.value, action: '' })}
            >
              <option value="">Tous les domaines</option>
              {data?.modules.map((v) => (
                <option key={v} value={v}>
                  {label(domains, v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Action
            <select
              value={filters.action}
              onChange={(e) => apply({ action: e.target.value })}
            >
              <option value="">Toutes les actions</option>
              {data?.actions.map((v) => (
                <option key={v} value={v}>
                  {label(actions, v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Auteur
            <select
              value={filters.userId}
              onChange={(e) => apply({ userId: e.target.value })}
            >
              <option value="">Tous les auteurs</option>
              {data?.authors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="reg-tools">
          <label>
            Du
            <input
              type="date"
              value={filters.dateDebut}
              onChange={(e) => apply({ dateDebut: e.target.value })}
            />
          </label>
          <label>
            Au
            <input
              type="date"
              value={filters.dateFin}
              onChange={(e) => apply({ dateFin: e.target.value })}
            />
          </label>
          {[1, 7, 30].map((n) => (
            <button
              key={n}
              aria-pressed={
                filters.dateDebut === dayInNiamey(n - 1) &&
                filters.dateFin === dayInNiamey()
              }
              onClick={() =>
                apply({ dateDebut: dayInNiamey(n - 1), dateFin: dayInNiamey() })
              }
            >
              {n === 1 ? 'Aujourd’hui' : n + ' jours'}
            </button>
          ))}
          <button onClick={() => apply(initial)}>
            <RotateCcw size={14} />
            Réinitialiser
          </button>
        </div>
      </div>
      {invalid || error ? (
        <p role="alert" className="text-rose-700">
          {invalid ? 'La date de fin précède la date de début.' : error}
        </p>
      ) : (
        <section className="reg-box" aria-busy={pending}>
          <div className="reg-bar">
            <b aria-live="polite">
              {visible
                ? data.total.toLocaleString('fr-FR') +
                  ' opération' +
                  (data.total > 1 ? 's' : '')
                : 'Chargement…'}
            </b>
            <span>Heure de Niamey</span>
          </div>
          <div
            className="reg-scroll"
            tabIndex={0}
            role="region"
            aria-label="Opérations"
          >
            <table>
              <thead>
                <tr>
                  {[
                    'Date et heure',
                    'Auteur',
                    'Action',
                    'Domaine',
                    'Opération et référence',
                  ].map((t) => (
                    <th key={t} scope="col">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible &&
                  data.rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {date.format(new Date(row.date))}
                        <small>{time.format(new Date(row.date))}</small>
                      </td>
                      <td>
                        <strong>{row.author}</strong>
                      </td>
                      <td>
                        <span className={'reg-pill ' + row.action}>
                          {label(actions, row.action)}
                        </span>
                      </td>
                      <td>{label(domains, row.module)}</td>
                      <td className="reg-message">
                        {row.message}
                        {row.reference &&
                          !row.message.includes(row.reference) && (
                            <small>{row.reference}</small>
                          )}
                        {(row.notes.length > 0 || row.targetId) && (
                          <details>
                            <summary>Détails</summary>
                            {row.notes.map((n) => (
                              <div key={n}>{n}</div>
                            ))}
                            {row.targetId && (
                              <small>Identifiant · {row.targetId}</small>
                            )}
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                {visible && !data.total && (
                  <tr>
                    <td colSpan={5} className="text-center">
                      Aucune opération pour ces critères.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="reg-bar">
            <label>
              Lignes{' '}
              <select
                value={size}
                onChange={(e) => {
                  setSize(+e.target.value);
                  setPage(1);
                }}
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {data && (
              <div className="flex items-center gap-3">
                <button
                  aria-label="Page précédente"
                  disabled={pending || data.page <= 1}
                  onClick={() => setPage(data.page - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                {data.page} / {Math.max(1, Math.ceil(data.total / size))}
                <button
                  aria-label="Page suivante"
                  disabled={pending || data.page * size >= data.total}
                  onClick={() => setPage(data.page + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
