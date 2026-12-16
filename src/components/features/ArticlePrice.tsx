'use client';

import { useState } from 'react';
import { useFiscalConfiguration } from '@/hooks/useFiscalConfiguration';
import { fiscalRate, priceBreakdown, type PriceMode } from '@/lib/catalogue/totals';
import Input from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';

const money = (n: number) => n.toLocaleString('fr-FR') + ' FCFA';

export function useArticlePrice(raw: string, group = 'B') {
  const { configuration, loading } = useFiscalConfiguration();
  const [choice, choose] = useState<PriceMode | null>(null);
  const taxes = configuration?.catalogueFiscal?.taxes;
  const mode: PriceMode | null = ['HT', 'TTC'].includes(configuration?.modePrix) ? configuration.modePrix : null;
  const rate = group === 'A' ? 0 : fiscalRate(taxes, group.toLowerCase());
  const input = choice ?? mode;
  const value = Number(raw);
  const result = mode && input && rate !== null && Number.isSafeInteger(value) && value > 0
    ? priceBreakdown(value, input, mode, rate) : null;
  const unavailable = !mode || rate === null;
  const blocked = loading || (unavailable && !!choice && choice !== mode);
  return { mode, input, choose, result, taxes, rate, unavailable, loading, blocked, stored: result?.stored ?? value };
}

export function ArticlePrice({ price, raw, group, onPrice, onGroup, error }: {
  price: ReturnType<typeof useArticlePrice>; raw: string; group: string;
  onPrice: (value: string) => void; onGroup: (value: string) => void; error?: string;
}) {
  const { mode, input, result, choose, taxes } = price;
  return (
    <fieldset className="col-span-full space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5">
      <legend className="px-2 font-semibold text-emerald-950">Prix de vente unitaire</legend>
      <div className="grid items-end gap-4 sm:grid-cols-2">
        <Select label="Groupe de taxation" value={group} onChange={e => onGroup(e.target.value)}>
          {['A','B','C','D'].map(g => {
            const rate = fiscalRate(taxes, g.toLowerCase());
            return <option key={g} value={g}>Groupe {g} · {g === 'A' ? 'Exonéré' : rate === null ? 'Taux indisponible' : 'TVA ' + rate + ' %'}</option>;
          })}
        </Select>
        <Input label="Montant en FCFA" type="number" inputMode="numeric" min="1" step="1" required
          placeholder="0" value={raw === '0' ? '' : raw} onChange={e => onPrice(e.target.value)} error={error}/>
      </div>
      {mode && <div role="group" aria-label="Le montant saisi est" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {(['HT','TTC'] as const).map(m => <button key={m} type="button" aria-pressed={input === m}
          disabled={price.loading || (price.unavailable && m !== mode)} onClick={() => choose(m)}
          className={'min-h-11 rounded-lg px-2 text-sm font-semibold disabled:opacity-50 ' + (input === m ? 'bg-emerald-800 text-white' : 'text-slate-700 hover:bg-slate-100')}>
          {m === 'HT' ? 'HT · Hors taxes' : 'TTC · Taxes comprises'}
        </button>)}
      </div>}
      {price.loading ? <p role="status">Chargement des taux…</p> : price.unavailable ?
        <p className="text-sm text-amber-900">Conversion indisponible. Synchronisez la configuration e‑MCF. Le montant sera enregistré sans conversion{mode ? ' en ' + mode : ''}.</p> :
        <div aria-live="polite">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            {[['Prix HT', result?.ht], ['TVA · ' + price.rate + ' %', result?.vat], ['Prix TTC', result?.ttc]].map(([title, amount]) =>
              <div key={title} className="flex justify-between sm:block"><dt className="text-slate-600">{title}</dt><dd className="font-bold tabular-nums text-emerald-950">{typeof amount === 'number' ? money(amount) : '—'}</dd></div>)}
          </dl>
          {result && <p className="mt-3 text-sm text-slate-700">Prix enregistré dans le catalogue · {money(result.stored)} {mode}</p>}
          {result?.adjusted && <p role="alert" className="mt-2 text-sm font-medium text-amber-900">L’arrondi au franc modifie le prix. Vérifiez les montants avant d’enregistrer.</p>}
        </div>}
    </fieldset>
  );
}
