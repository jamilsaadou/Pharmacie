'use client';
import React, { useState, useEffect, useMemo } from 'react';
import { Printer, Lock, History, RefreshCw } from 'lucide-react';
import { boundary } from '@/lib/activity';
import Modal from '@/components/ui/Modal';
import {
  dateTime,
  title,
  presentation,
  printReport,
  type Paper,
  type Report,
  type Section,
} from '@/utils/printReport';
import './register.css';

const tabs = { X: 'X · Ventes', Z: 'Z · Clôtures', A: 'A · Articles' };
type Kind = keyof typeof tabs;
type Entry = {
  id: string;
  numero?: number;
  periodique?: boolean;
  genereePar: string;
  debut: string;
  fin: string;
  dateCreation: string;
};
async function fetchJson<T>(url: string, method = 'GET'): Promise<T> {
  const response = await fetch('/api/rapports/' + url, {
    method,
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Rapport indisponible.');
  return result;
}
function DataTable({ section: s }: { section: Section }) {
  const [query, search] = useState(''),
    [page, go] = useState(0);
  const rows = query
    ? s.rows.filter((row) =>
        row.join(' ').toLowerCase().includes(query.toLowerCase()),
      )
    : s.rows;
  return (
    <section className="reg-box">
      <div className="reg-bar">
        <b>{s.title}</b>
        {s.rows.length > 10 && (
          <input
            placeholder="Rechercher…"
            aria-label={'Filtrer ' + s.title}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              go(0);
            }}
          />
        )}
      </div>
      <div className="reg-scroll">
        <table>
          <thead>
            <tr>
              {s.headers.map((h, i) => (
                <th key={h} className={i ? 'text-right' : ''}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * 25, page * 25 + 25).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td className={j ? 'text-right' : 'font-medium'} key={j}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={s.headers.length}>
                  {query ? 'Aucun résultat' : 'Aucune opération sur la période'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {s.note && <p className="px-4 py-3 text-sm text-slate-600">{s.note}</p>}
      {rows.length > 25 && (
        <div className="reg-bar">
          <button disabled={!page} onClick={() => go(page - 1)}>
            Précédent
          </button>
          {page + 1} / {Math.ceil(rows.length / 25)}
          <button
            disabled={(page + 1) * 25 >= rows.length}
            onClick={() => go(page + 1)}
          >
            Suivant
          </button>
        </div>
      )}
    </section>
  );
}
function Preview({ report: r, preview }: { report: Report; preview: boolean }) {
  const [paper, setPaper] = useState<Paper>('A4');
  const { sections, kpis } = useMemo(() => presentation(r), [r]);
  return (
    <>
      <section className="reg-box">
        <div className="reg-bar">
          <div>
            <b>
              {preview ? 'Aperçu · ' : ''}
              {title(r)}
            </b>
            <p className="mt-1">
              {dateTime(r.debut)} → {dateTime(r.fin)}
            </p>
          </div>
          {!preview && (
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Papier"
                value={paper}
                onChange={(e) => setPaper(e.target.value as Paper)}
              >
                <option>A4</option>
                <option value="58">Ticket 58 mm</option>
                <option value="80">Ticket 80 mm</option>
              </select>
              <button onClick={() => printReport(r, paper)}>
                <Printer size={16} />
                Imprimer
              </button>
            </div>
          )}
        </div>
        <div className="border-t border-emerald-100 px-4 py-3 text-sm text-slate-600">
          {r.meta.nomCommercial} · NIF {r.meta.nif} · ISF {r.meta.isf} · Généré
          le {dateTime(r.meta.dateGeneration)}
        </div>
      </section>
      <div className="reg-net grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map(([k, v]) => (
          <div key={k} className="reg-kpi">
            <p className="text-sm text-slate-600">{k}</p>
            <p className="mt-2 text-xl font-bold">{v}</p>
          </div>
        ))}
      </div>
      {sections.map((s) => (
        <DataTable section={s} key={s.title} />
      ))}
    </>
  );
}
export default function ReportsManagement() {
  const [kind, setKind] = useState<Kind>('X'),
    [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [report, setReport] = useState<Report | null>(null),
    [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [confirm, setConfirm] = useState(false);
  const [history, setHistory] = useState(false),
    [entries, setEntries] = useState<Entry[]>([]),
    [page, setPage] = useState(0);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opération impossible.');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  function reset() {
    setReport(null);
    setError('');
    setPreview(false);
  }
  useEffect(() => {
    if (!history && kind !== 'Z') return;
    let live = true;
    setBusy(true);
    const load = history
      ? fetchJson<Entry[]>('historique?type=' + kind + '&page=' + page)
      : fetchJson<Report>('z');
    load
      .then((value) => {
        if (!live) return;
        if (Array.isArray(value)) setEntries(value);
        else {
          setReport(value);
          setPreview(true);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [kind, history, page]);
  function generate(close = false) {
    void run(async () => {
      const params = new URLSearchParams();
      if (kind === 'Z') {
        if (close && report?.type === 'Z')
          params.set('numero', String(report.numeroZ));
      } else if (custom) {
        params.set('mode', 'periode');
        params.set('debut', boundary(from).toISOString());
        params.set('fin', boundary(to, true).toISOString());
      }
      const result = await fetchJson<Report>(
        kind.toLowerCase() + '?' + params,
        kind === 'Z' && !close ? 'GET' : 'POST',
      );
      setReport(result);
      setPreview(kind === 'Z' && !close);
    });
  }
  return (
    <div className="register space-y-5">
      <header className="reg-title">
        <div>
          <small>Pilotage</small>
          <h1>Rapports fiscaux</h1>
        </div>
        <span className="text-sm">FCFA · Heure de Niamey</span>
      </header>
      <div className="reg-tabs">
        {(Object.keys(tabs) as Kind[]).map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            disabled={busy}
            onClick={() => {
              if (k === kind) return;
              reset();
              setCustom(false);
              setPage(0);
              setEntries([]);
              setKind(k);
            }}
          >
            {tabs[k]}
          </button>
        ))}
        <button
          className="ml-auto"
          disabled={busy}
          aria-pressed={history}
          onClick={() => {
            reset();
            setPage(0);
            setEntries([]);
            setHistory(!history);
          }}
        >
          <History size={16} />
          {history ? 'Retour aux rapports' : 'Historique'}
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">
          {error}
        </p>
      )}
      {history ? (
        <section className="reg-box">
          <div className="reg-bar">
            <b>Historique · {tabs[kind]}</b>
            <span>Page {page + 1}</span>
          </div>
          <div className="reg-scroll">
            <table>
              <thead>
                <tr>
                  <th>Rapport</th>
                  <th>Généré le</th>
                  <th>Période</th>
                  <th>Opérateur</th>
                  <th>Document</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <span className="reg-pill">
                        {kind}{' '}
                        {e.numero
                          ? 'n° ' + e.numero
                          : e.periodique
                            ? 'périodique'
                            : ''}
                      </span>
                    </td>
                    <td>{dateTime(e.dateCreation)}</td>
                    <td>
                      {dateTime(e.debut)}
                      <small>au {dateTime(e.fin)}</small>
                    </td>
                    <td>{e.genereePar}</td>
                    <td>
                      <button
                        className="font-semibold text-emerald-800"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            setReport(
                              await fetchJson<Report>(
                                'historique?type=' +
                                  kind +
                                  '&id=' +
                                  encodeURIComponent(e.id),
                              ),
                            );
                            setPreview(false);
                          })
                        }
                      >
                        Consulter
                      </button>
                    </td>
                  </tr>
                ))}
                {!busy && !entries.length && (
                  <tr>
                    <td colSpan={5}>Aucun rapport archivé sur cette page.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="reg-bar">
            <button
              disabled={busy || !page}
              onClick={() => {
                reset();
                setPage(page - 1);
              }}
            >
              Précédent
            </button>
            <button
              disabled={busy || entries.length < 25}
              onClick={() => {
                reset();
                setPage(page + 1);
              }}
            >
              Suivant
            </button>
          </div>
        </section>
      ) : (
        <section className="reg-box">
          <div className="reg-tools">
            {kind === 'Z' ? (
              <>
                <button disabled={busy} onClick={() => generate()}>
                  <RefreshCw size={16} />
                  Actualiser l’aperçu
                </button>
                {preview && (
                  <button
                    aria-pressed="true"
                    disabled={busy}
                    onClick={() => setConfirm(true)}
                  >
                    <Lock size={16} />
                    Clôturer la période
                  </button>
                )}
                {!preview && report && <strong>Clôture enregistrée</strong>}
              </>
            ) : (
              <>
                <label>
                  Période
                  <select
                    disabled={busy}
                    value={custom ? 'dates' : 'auto'}
                    onChange={(e) => {
                      reset();
                      setCustom(e.target.value === 'dates');
                    }}
                  >
                    <option value="auto">
                      {kind === 'A'
                        ? 'Depuis le dernier A'
                        : 'Quotidien depuis le dernier Z'}
                    </option>
                    <option value="dates">Dates personnalisées</option>
                  </select>
                </label>
                {custom && (
                  <>
                    <label>
                      Du
                      <input
                        type="date"
                        disabled={busy}
                        value={from}
                        onChange={(e) => {
                          reset();
                          setFrom(e.target.value);
                        }}
                      />
                    </label>
                    <label>
                      Au
                      <input
                        type="date"
                        disabled={busy}
                        value={to}
                        onChange={(e) => {
                          reset();
                          setTo(e.target.value);
                        }}
                      />
                    </label>
                  </>
                )}
                <button
                  aria-pressed="true"
                  disabled={busy || (custom && (!from || !to || from > to))}
                  onClick={() => generate()}
                >
                  Générer le rapport {kind}
                </button>
              </>
            )}
          </div>
          {kind === 'A' && (
            <p className="px-5 pb-4 text-sm text-slate-600">
              {custom
                ? 'Cette extraction ne change pas le début du prochain rapport A.'
                : 'Chaque génération fixe le début du prochain rapport A. Utilisez l’historique pour réimprimer.'}
            </p>
          )}
        </section>
      )}
      {busy && <p role="status">Chargement du rapport…</p>}
      {report && (
        <Preview
          key={report.meta.dateGeneration}
          report={report}
          preview={preview}
        />
      )}
      <Modal
        isOpen={confirm}
        onClose={() => {
          if (!busy) setConfirm(false);
        }}
        title="Clôturer le rapport Z ?"
      >
        {report?.type === 'Z' && (
          <p>
            La clôture n° {report.numeroZ} est définitive. L’aperçu contient{' '}
            {report.nombreFactures} facture(s). Les opérations certifiées entre
            cet aperçu et la clôture seront aussi prises en compte.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-5">
          <button disabled={busy} onClick={() => setConfirm(false)}>
            Annuler
          </button>
          <button
            className="rounded-lg bg-emerald-800 px-4 py-3 text-white"
            disabled={busy}
            onClick={() => generate(true)}
          >
            Confirmer la clôture
          </button>
        </div>
      </Modal>
    </div>
  );
}
