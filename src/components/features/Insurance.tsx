'use client';
import React, { useEffect, useState } from 'react';
import { notifyDataChanged } from '@/lib/data-refresh';
import Modal from '@/components/ui/Modal';
import './register.css';
export const fcfa = (n: number) => Math.round(n).toLocaleString('fr-FR') + ' F';
export async function insurance(path = '', body?: unknown) {
  const r = await fetch('/api/assurance' + path, {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          ...(body instanceof FormData
            ? { body }
            : {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
              }),
        }
      : {}),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error || 'Opération impossible.');
  if (body && !path.includes('devis')) notifyDataChanged();
  return d;
}
type Quote = {
  id: string;
  nom: string;
  numero: string;
  part: number;
  taux: number;
  tiers: boolean;
  motif?: string;
  bon: boolean;
  ordonnance: boolean;
  base: number;
};
export type Choice = {
  mode: string;
  assureId: string;
  part: number;
  bon: string;
  ordonnance: string;
  total: number;
  signature: string;
  ready: boolean;
};
export function CoveragePicker({
  signature,
  value,
  choose,
  total,
}: {
  signature: string;
  value: Choice | null;
  choose: (v: Choice | null) => void;
  total: number;
}) {
  const [options, set] = useState<Quote[]>([]),
    [message, msg] = useState(''),
    [loaded, mark] = useState('');
  const enabled = !!value;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    mark('');
    msg('Vérification des contrats…');
    const timer = setTimeout(
      () =>
        insurance('?devis', JSON.parse(signature))
          .then((r) => {
            if (live) {
              set(r.contrats);
              mark(signature);
              msg(
                r.contrats.length
                  ? ''
                  : 'Aucun contrat actif. Vérifiez la fiche du bénéficiaire.',
              );
            }
          })
          .catch((e) => {
            if (live) msg(e.message);
          }),
      240,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, signature]);
  const policy =
    loaded === signature
      ? options.find((c) => c.id === value?.assureId)
      : undefined;
  function change(patch: Partial<Choice>) {
    const v = {
      assureId: '',
      mode: 'direct',
      ordonnance: '',
      bon: '',
      ...value,
      ...patch,
    };
    const c = loaded === signature && options.find((x) => x.id === v.assureId);
    const tiers = v.mode === 'tiers';
    choose({
      ...v,
      signature,
      total,
      part: c && tiers ? c.part : 0,
      ready:
        !!c &&
        !!v.mode &&
        (!tiers ||
          (c.tiers &&
            (!c.bon || !!v.bon.trim()) &&
            (!c.ordonnance || !!v.ordonnance.trim()))),
    });
  }
  return (
    <section className="register reg-box bg-emerald-50 p-4 space-y-3">
      <label className="flex items-center gap-3 font-semibold">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => (e.target.checked ? change({}) : choose(null))}
        />
        Vente avec assurance
      </label>
      {value && (
        <>
          {message && <p role="status">{message}</p>}
          {loaded === signature && options.length > 0 && (
            <select
              className="w-full"
              aria-label="Contrat"
              value={value.signature === signature ? value.assureId : ''}
              onChange={(e) =>
                change({
                  assureId: e.target.value,
                  mode: options.find((c) => c.id === e.target.value)?.tiers
                    ? 'tiers'
                    : '',
                  bon: '',
                  ordonnance: '',
                })
              }
            >
              <option value="">Choisir un contrat</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nom} · …{c.numero} · {c.taux} %
                </option>
              ))}
            </select>
          )}
          {policy && value.signature === signature && (
            <>
              <select
                className="w-full"
                aria-label="Prise en charge"
                value={value.mode}
                onChange={(e) => change({ mode: e.target.value })}
              >
                <option disabled value="">
                  Choisir le règlement
                </option>
                <option value="direct">Le patient avance la totalité</option>
                {policy.tiers && (
                  <option value="tiers">
                    Tiers payant · le client paie sa part
                  </option>
                )}
              </select>
              {value.mode === 'tiers' ? (
                <>
                  <p>
                    Base couverte après remises · {fcfa(policy.base)} à{' '}
                    {policy.taux} %
                  </p>
                  <input
                    className="w-full"
                    placeholder={'N° du bon' + (policy.bon ? ' *' : '')}
                    value={value.bon}
                    maxLength={100}
                    onChange={(e) => change({ bon: e.target.value })}
                  />
                  <input
                    className="w-full"
                    placeholder={
                      'Référence ordonnance' + (policy.ordonnance ? ' *' : '')
                    }
                    value={value.ordonnance}
                    maxLength={100}
                    onChange={(e) => change({ ordonnance: e.target.value })}
                  />
                  {!value.ready && (
                    <p>Renseignez les références obligatoires (*).</p>
                  )}
                  <div className="rounded-xl bg-emerald-50 p-3 text-sm space-y-2">
                    <p className="flex justify-between gap-3">
                      <span>Assurance · {policy.taux} %</span>
                      <b>{fcfa(value.part)}</b>
                    </p>
                    <p className="flex justify-between gap-3">
                      <span>
                        Client · {Number((100 - policy.taux).toFixed(4))} %
                      </span>
                      <b>
                        {fcfa(
                          policy.base -
                            Math.round((policy.base * policy.taux) / 100),
                        )}
                      </b>
                    </p>
                    {Math.round((policy.base * policy.taux) / 100) >
                      value.part && (
                      <p className="flex justify-between gap-3">
                        <span>Dépassement du plafond</span>
                        <b>
                          {fcfa(
                            Math.round((policy.base * policy.taux) / 100) -
                              value.part,
                          )}
                        </b>
                      </p>
                    )}
                    {total > policy.base && (
                      <p className="flex justify-between gap-3">
                        <span>
                          Hors couverture, timbre inclus si applicable
                        </span>
                        <b>{fcfa(total - policy.base)}</b>
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <p>
                  {!policy.tiers && (
                    <strong className="block text-amber-800">
                      {policy.motif ||
                        'Tiers payant indisponible pour cette vente.'}
                    </strong>
                  )}
                  {value.mode === 'direct' &&
                    'Le patient avance la totalité et demande son remboursement à l’assureur.'}
                </p>
              )}
              {value.mode && (
                <p className="rounded-xl bg-emerald-900 p-3 text-lg font-bold text-white">
                  À encaisser du client · {fcfa(total - value.part)}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
export type Policy = {
  jourArrete: number | null;
  id: string;
  nom: string;
  convention: string;
  tiersPayant: boolean;
  delai: number;
  plafond: number | null;
  exclusions: string[];
  tauxCouverture: number;
  bonObligatoire: boolean;
  ordonnanceObligatoire: boolean;
};
export function Conventions({ companyId }: { companyId?: string }) {
  const [data, set] = useState<{
      assurances: Policy[];
      articles: { id: string; nom: string }[];
    }>(),
    [policy, edit] = useState<Policy>(),
    [q, search] = useState(''),
    [err, msg] = useState(''),
    [open, toggle] = useState(false);
  return (
    <>
      <button
        className="rounded-xl bg-emerald-800 px-4 py-2 font-semibold text-white"
        onClick={() => {
          toggle(true);
          edit(undefined);
          msg('');
          insurance('?conventions')
            .then((d) => {
              set(d);
              edit(d.assurances.find((a: Policy) => a.id === companyId));
              search('');
            })
            .catch((e) => msg(e.message));
        }}
      >
        Conventions
      </button>
      <Modal
        isOpen={open}
        title="Conventions de tiers payant"
        onClose={() => toggle(false)}
      >
        <div className="register space-y-4">
          <select
            className="w-full"
            aria-label="Compagnie"
            value={policy?.id || ''}
            onChange={(e) => {
              edit(data?.assurances.find((a) => a.id === e.target.value));
              search('');
              msg('');
            }}
          >
            <option value="">Choisir la compagnie</option>
            {data?.assurances.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nom}
              </option>
            ))}
          </select>
          {policy && (
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await insurance('', {
                    ...policy,
                    convention: policy.convention || '',
                    action: 'convention',
                  });
                  toggle(false);
                } catch (error) {
                  msg((error as Error).message);
                }
              }}
            >
              <label className="grid">
                Convention et conditions
                <input
                  value={policy.convention || ''}
                  onChange={(e) =>
                    edit({ ...policy, convention: e.target.value })
                  }
                  required={policy.tiersPayant}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid">
                  Couverture (%)
                  <input
                    type="number"
                    required
                    min="0"
                    max="100"
                    step="0.01"
                    value={policy.tauxCouverture}
                    onChange={(e) =>
                      edit({ ...policy, tauxCouverture: +e.target.value })
                    }
                  />
                </label>
                <label className="grid">
                  Délai (jours)
                  <input
                    type="number"
                    required
                    min="0"
                    value={policy.delai}
                    onChange={(e) =>
                      edit({ ...policy, delai: +e.target.value })
                    }
                  />
                </label>
              </div>
              <label className="grid">
                Jour d’arrêté mensuel
                <select
                  value={policy.jourArrete ?? ''}
                  onChange={(e) =>
                    edit({
                      ...policy,
                      jourArrete: Number(e.target.value) || null,
                    })
                  }
                >
                  <option value="">Non défini</option>
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i === 30 ? 'Fin du mois' : i + 1}
                    </option>
                  ))}
                </select>
                <small>
                  Si ce jour n’existe pas, l’arrêté tombe le dernier jour du
                  mois.
                </small>
              </label>
              <label className="grid">
                Plafond par vente (FCFA)
                <input
                  placeholder="Sans plafond"
                  type="number"
                  min="1"
                  value={policy.plafond ?? ''}
                  onChange={(e) =>
                    edit({
                      ...policy,
                      plafond: e.target.value ? +e.target.value : null,
                    })
                  }
                />
              </label>
              {(
                [
                  [
                    'tiersPayant',
                    'Activer le tiers payant avec règlement différé par l’assurance',
                  ],
                  ['bonObligatoire', 'Référence du bon obligatoire'],
                  [
                    'ordonnanceObligatoire',
                    'Référence de l’ordonnance obligatoire',
                  ],
                ] as const
              ).map(([k, label]) => (
                <label className="flex gap-2 items-center" key={k}>
                  <input
                    type="checkbox"
                    checked={policy[k]}
                    onChange={(e) => edit({ ...policy, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
              <label className="grid">
                Exclusions ({policy.exclusions.length})
                <input
                  value={q}
                  placeholder="Rechercher un article"
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <div className="max-h-40 overflow-auto">
                {data?.articles
                  .filter((a) => a.nom.toLowerCase().includes(q.toLowerCase()))
                  .map((a) => (
                    <label key={a.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={policy.exclusions.includes(a.id)}
                        onChange={(e) =>
                          edit({
                            ...policy,
                            exclusions: e.target.checked
                              ? [...policy.exclusions, a.id]
                              : policy.exclusions.filter((id) => id !== a.id),
                          })
                        }
                      />
                      {a.nom}
                    </label>
                  ))}
              </div>
              <button className="rounded-lg bg-emerald-800 p-3 text-white">
                Enregistrer la convention
              </button>
            </form>
          )}
          {err && <p role="alert">{err}</p>}
        </div>
      </Modal>
    </>
  );
}
