'use client';

import { useState } from 'react';
import { FilePlus2, FileMinus2, History } from 'lucide-react';
import { useUserData } from '@/hooks/useUserData';
import { CertifiedInvoicesManagement } from './CertifiedInvoicesManagement';
import CreditNoteCreation from './CreditNoteCreation';
import { PrestationInvoiceForm } from './PrestationInvoiceForm';

const tabs = [
  { id: 'fv', label: 'Nouvelle facture', icon: FilePlus2 },
  { id: 'fa', label: 'Avoir', icon: FileMinus2 },
  { id: 'certified', label: 'Historique ISB', icon: History },
] as const;

export function PrestationInvoicesManagement() {
  const [active, setActive] = useState<typeof tabs[number]['id']>('fv');
  const [processing, setProcessing] = useState(false);
  const { hasVentesAccess } = useUserData();
  const canCredit = hasVentesAccess('facture-avoir');
  return (
    <div className="mx-auto max-w-7xl space-y-5 text-slate-900">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Facturation</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Prestations &amp; ISB</h1>
        </div>
        <nav aria-label="Factures de prestation" className="flex max-w-full flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1">
          {tabs.map(({id, label, icon: Icon}) => (id !== 'fa' || canCredit) &&
            <button key={id} type="button" aria-pressed={active === id} disabled={processing}
              onClick={() => setActive(id)}
              className={'flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold ' +
                (active === id ? 'bg-emerald-800 text-white' : 'text-slate-600 hover:bg-slate-50')}>
              <Icon size={17} aria-hidden />{label}
            </button>)}
        </nav>
      </header>
      <div hidden={active !== 'fv'}><PrestationInvoiceForm onProcessing={setProcessing} /></div>
      {active === 'fa' && canCredit && <CreditNoteCreation />}
      {active === 'certified' && <CertifiedInvoicesManagement filterIsb showIsbColumn
        titleOverride="Factures avec précompte ISB"
        descriptionOverride="Ventes et avoirs certifiés avec précompte." />}
    </div>
  );
}
