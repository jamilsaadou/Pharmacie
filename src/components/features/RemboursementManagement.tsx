'use client';
import React, { useState, useEffect } from 'react';
import Modal from '@/components/ui/Modal';
import { AddRemboursementModal } from './AddRemboursementModal';
import { insurance, fcfa } from './Insurance';
import { subscribeDataRefresh } from '@/lib/data-refresh';
import type { DossierRemboursement } from '@prisma/client';
import { summary } from '@/lib/claims';
type Claim = DossierRemboursement & {
  assurance: { nom: string };
  assure?: {
    numeroPolice: string;
    matricule: string;
    titulaire: string;
    client: { nom: string; prenom: string };
  };
  vente?: {
    numeroFacture: string;
    prise?: { bon: string; ordonnance: string; taux: number };
  };
  pieces: { id: string; nature: string }[];
  mouvements: {
    id: string;
    date: Date;
    auteur: string;
    nature: string;
    reference: string;
    montant: number;
  }[];
};
const labels: Record<string, string> = {
  a_transmettre: 'À transmettre',
  transmis: 'Transmis',
  en_attente: 'En attente',
  accepte: 'Accepté',
  partiel: 'Partiel',
  rembourse: 'Remboursé',
  annule: 'Annulé',
  litige: 'En litige',
  rejete: 'Rejeté',
  trop_percu: 'Trop-perçu',
  paiement: 'Encaisser un règlement',
  restitution: 'Restituer le trop-perçu',
  avoir: 'Avoir',
};
const day = (d: Date) =>
  new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Niamey' });
const patient = (d: Claim) =>
  d.assure ? d.assure.client.prenom + ' ' + d.assure.client.nom : '—';
const fields = [
  'Facture',
  'Bénéficiaire',
  'Police',
  'Bon',
  'Date',
  'Total',
  'Patient',
  'Assureur',
  'Reçu',
  'Solde',
  'Échéance',
  'État',
];
function line(d: Claim) {
  return [
    d.vente?.numeroFacture || d.reference,
    patient(d),
    d.assure?.numeroPolice || '—',
    d.vente?.prise?.bon || '—',
    day(d.periodeDebut),
    d.montantTotal,
    d.montantPayeClient,
    d.montantCouvert,
    d.montantRembourse,
    d.montantCouvert - d.montantRembourse,
    d.echeance ? day(d.echeance) : '—',
    labels[d.statut],
  ];
}
function exportRows(rows: Claim[], csv: boolean, month: string) {
  const table = [
    ['Compagnie', ...fields],
    ...rows.map((d) => [d.assurance.nom, ...line(d)]),
    [
      'Total',
      '',
      '',
      '',
      '',
      '',
      ...[5, 6, 7, 8, 9].map((i) =>
        rows.reduce((s, d) => s + Number(line(d)[i]), 0),
      ),
      '',
      '',
    ],
  ];
  if (csv) {
    const url = URL.createObjectURL(
      new Blob(
        [
          '\ufeff' +
            table
              .map((row) =>
                row
                  .map(
                    (v) =>
                      '"' +
                      String(v)
                        .replace(/"/g, '""')
                        .replace(/^\s*[=+@-]/, "'$&") +
                      '"',
                  )
                  .join(';'),
              )
              .join('\r\n'),
        ],
        { type: 'text/csv;charset=utf-8' },
      ),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'assurances-' + month + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  const w = window.open('', '_blank');
  if (!w) return;
  const doc = w.document;
  doc.title = 'Bordereau de remboursement';
  const style = doc.createElement('style');
  style.textContent =
    '@page{size:A4 landscape;margin:12mm}body{font:12px Arial;color:#173a34}table{width:100%;border-collapse:collapse}td,th{padding:6px;border-bottom:1px solid #cdd}th,tfoot{background:#e4f4eb}tr{break-inside:avoid}';
  doc.head.append(style);
  const h = doc.createElement('h1');
  h.textContent = 'Bordereau · ' + rows[0].assurance.nom + ' · ' + month;
  doc.body.append(h);
  const p = doc.createElement('p');
  p.textContent =
    rows.length +
    ' dossier(s) · Montants en FCFA · Édité le ' +
    day(new Date());
  doc.body.append(p);
  const t = doc.createElement('table');
  doc.body.append(t);
  const head = t.createTHead(),
    body = t.createTBody();
  table.forEach((r, i) => {
    const tr = (i ? body : head).insertRow();
    for (const v of r.slice(1)) {
      const cell = doc.createElement(i ? 'td' : 'th');
      cell.textContent = String(v);
      tr.append(cell);
    }
  });
  w.print();
}
export default function RemboursementManagement() {
  const [data, set] = useState<{
      dossiers: Claim[];
      transitions: Record<string, string[]>;
    }>(),
    [id, select] = useState(''),
    [company, filter] = useState(''),
    [month, date] = useState(''),
    [query, search] = useState(''),
    [status, choose] = useState(''),
    [action, act] = useState(''),
    [error, msg] = useState(''),
    [busy, wait] = useState(false),
    [add, create] = useState(false);
  async function refresh() {
    try {
      set(await insurance());
    } catch (e) {
      msg((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
    return subscribeDataRefresh(refresh);
  }, []);
  const all = data?.dossiers || [],
    companies = new Map(all.map((d) => [d.assuranceId, d.assurance.nom]));
  const rows = all.filter(
    (d) =>
      (!company || d.assuranceId === company) &&
      (!status || status === d.statut) &&
      (!month ||
        new Date(+new Date(d.periodeDebut) + 3600000)
          .toISOString()
          .startsWith(month)) &&
      (!query || line(d).join(' ').toLowerCase().includes(query.toLowerCase())),
  );
  const { compagnies } = summary(
    rows.map((d) => ({
      ...d,
      echeance: d.echeance ? new Date(d.echeance) : null,
    })),
  );
  const current = all.find((d) => d.id === id);
  async function save(e: React.FormEvent<HTMLFormElement>, upload = false) {
    e.preventDefault();
    if (busy) return;
    msg('');
    wait(true);
    const form = e.currentTarget,
      fd = new FormData(form);
    fd.set('id', id);
    try {
      if (upload) await insurance('?piece', fd);
      else
        await insurance('', {
          id,
          action,
          reference: fd.get('reference'),
          montant: Number(fd.get('montant')),
        });
      form.reset();
      act('');
      await refresh();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="register space-y-5">
      <header className="reg-title">
        <div>
          <small>Assurances · FCFA</small>
          <h1>Remboursements</h1>
        </div>
        <button onClick={() => create(true)}>
          Reprendre un ancien dossier
        </button>
      </header>
      {error && !id && <p role="alert">{error}</p>}
      <div className="reg-tools reg-box">
        <label>
          Compagnie
          <select value={company} onChange={(e) => filter(e.target.value)}>
            <option value="">Toutes</option>
            {[...companies].map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Mois de la vente
          <input
            type="month"
            value={month}
            onChange={(e) => date(e.target.value)}
          />
        </label>
        <label>
          Statut
          <select value={status} onChange={(e) => choose(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(labels)
              .slice(0, 10)
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <label>
          Recherche
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Police, patient, facture…"
          />
        </label>
        <button
          disabled={!rows.length}
          onClick={() => exportRows(rows, true, month)}
        >
          CSV
        </button>
        <button
          aria-pressed="true"
          disabled={!rows.length || !company || !month}
          onClick={() => exportRows(rows, false, month)}
        >
          Bordereau PDF
        </button>
      </div>
      <p className="text-sm">
        Choisissez une compagnie et un mois pour imprimer le bordereau des
        dossiers filtrés.
      </p>
      <div className="reg-net grid grid-cols-2 xl:grid-cols-4 gap-3">
        {(
          [
            ['couvert', 'Part assurance'],
            ['recu', 'Règlements nets'],
            ['retard', 'En retard'],
            ['reste', 'À recouvrer'],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="reg-kpi">
            <p>{v}</p>
            <p className="text-xl font-bold">
              {fcfa(compagnies.reduce((s, c) => s + c[k], 0))}
            </p>
          </div>
        ))}
      </div>
      <section className="reg-box">
        <div className="reg-bar">
          <b>Situation par compagnie</b>
        </div>
        <div className="reg-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Compagnie',
                  'Ventes nettes',
                  'Patients',
                  'Assurance',
                  'Reçu',
                  'À recouvrer',
                  'Retard',
                  'Trop-perçu',
                  'Rejets',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compagnies.map((c) => (
                <tr key={c.nom}>
                  <td>{c.nom}</td>
                  {[
                    c.facture,
                    c.patient,
                    c.couvert,
                    c.recu,
                    c.reste,
                    c.retard,
                    c.trop,
                  ].map((n, i) => (
                    <td key={i} className="text-right">
                      {fcfa(n)}
                    </td>
                  ))}
                  <td>{c.rejets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="reg-box">
        <div className="reg-bar">
          <b>Dossiers · {rows.length}</b>
          <button onClick={() => void refresh()}>Actualiser</button>
        </div>
        <div className="reg-scroll">
          <table>
            <thead>
              <tr>
                <th>Compagnie</th>
                {fields.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>
                    <button
                      className="font-bold text-emerald-800 underline"
                      onClick={() => {
                        select(d.id);
                        act('');
                        msg('');
                      }}
                    >
                      {d.assurance.nom} · Ouvrir
                    </button>
                  </td>
                  {line(d).map((v, i) => (
                    <td
                      key={i}
                      className={typeof v === 'number' ? 'text-right' : ''}
                    >
                      {typeof v === 'number' ? fcfa(v) : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="p-5">
            {data ? 'Aucun dossier pour ces critères.' : 'Chargement…'}
          </p>
        )}
      </section>
      <AddRemboursementModal
        isOpen={add}
        onClose={() => {
          create(false);
          void refresh();
        }}
      />
      {current && (
        <Modal
          isOpen
          title={current.reference}
          onClose={() => {
            select('');
            msg('');
          }}
        >
          <div className="register space-y-4">
            <div className="reg-kpi">
              <b>
                {current.assurance.nom} · {labels[current.statut]}
              </b>
              <p>
                {patient(current)} · {current.assure?.matricule} ·{' '}
                {current.assure?.numeroPolice}
              </p>
              <p>Titulaire · {current.assure?.titulaire || patient(current)}</p>
              <p>
                Bon · {current.vente?.prise?.bon || '—'} / Ordonnance ·{' '}
                {current.vente?.prise?.ordonnance || '—'}
              </p>
              <p>
                Solde ·{' '}
                {fcfa(current.montantCouvert - current.montantRembourse)}
              </p>
              {current.venteId && (
                <a
                  className="underline"
                  target="_blank"
                  rel="noopener"
                  href={
                    '/api/invoice/document?format=html&venteId=' +
                    encodeURIComponent(current.venteId)
                  }
                >
                  Voir la facture certifiée
                </a>
              )}
            </div>
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            {!!data?.transitions[current.statut]?.length && (
              <form className="grid gap-2" onSubmit={save}>
                <select
                  required
                  value={action}
                  aria-label="Opération"
                  onChange={(e) => act(e.target.value)}
                >
                  <option value="">Mettre à jour le dossier</option>
                  {data.transitions[current.statut].map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
                </select>
                {['paiement', 'restitution'].includes(action) && (
                  <input
                    type="number"
                    name="montant"
                    min="1"
                    max={Math.abs(
                      current.montantCouvert - current.montantRembourse,
                    )}
                    required
                    placeholder="Montant en FCFA"
                  />
                )}
                <input
                  name="reference"
                  required
                  maxLength={120}
                  placeholder="Référence du règlement, du dépôt ou motif"
                />
                <button
                  disabled={busy}
                  className="rounded-lg bg-emerald-800 text-white p-3"
                >
                  Valider l’opération
                </button>
              </form>
            )}
            <h3 className="font-bold">Pièces justificatives</h3>
            {current.pieces.map((p) => (
              <a
                className="block underline"
                key={p.id}
                href={'/api/assurance?piece=' + p.id}
              >
                {p.nature}
              </a>
            ))}
            <form className="grid gap-2" onSubmit={(e) => save(e, true)}>
              <select name="nature" aria-label="Type de justificatif">
                <option>Carte</option>
                <option>Ordonnance</option>
                <option>Bon</option>
              </select>
              <input
                name="file"
                type="file"
                accept="image/png,image/jpeg,application/pdf"
                required
              />
              <button disabled={busy} className="border rounded-lg p-2">
                Joindre le fichier · 3 Mo maximum
              </button>
            </form>
            <h3 className="font-bold">Historique</h3>
            {current.mouvements.map((m) => (
              <p key={m.id}>
                {day(m.date)} · {m.auteur} · {labels[m.nature]} · {m.reference}{' '}
                · {fcfa(m.montant)}
              </p>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
