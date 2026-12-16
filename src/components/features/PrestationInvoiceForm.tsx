'use client';

import { useInvoicePreview } from './InvoicePreview';
import { useRef, useState } from 'react';
import { Plus, Trash2, FileCheck2, ReceiptText, UserRound, Percent } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useFiscalConfiguration } from '@/hooks/useFiscalConfiguration';
import { fiscalRate } from '@/lib/catalogue/totals';
import { serviceTotals } from '@/lib/catalogue/prestations';
import Input from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { CertificationStatus, CertificationStatusType } from '@/components/ui/CertificationStatus';
import { usePharmacieData } from '@/hooks/usePharmacieData';

import type { Client } from '@/types';
import type { ISBGroup } from '@/types/esecef';

type TaxGroup = 'A' | 'B' | 'C' | 'D';
const groups = ['A', 'B', 'C', 'D'] as const;
const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm';
const heading = 'flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900';

interface PrestationItemDraft {
  id: string;
  libelle: string;
  code: string;
  quantite: number;
  prixUnitaire: number;
  montant: number;
  groupeTaxation: TaxGroup;
}

const moneyFormatter = new Intl.NumberFormat('fr-FR');

const formatMoney = (value: number) => moneyFormatter.format(value || 0);

const parseNumberInput = (value: string): number => {
  if (!value) return 0;
  let cleaned = value.replace(/\s/g, '').replace(/[^\d,.-]/g, '');
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    cleaned = cleaned.replace(new RegExp(`\\${thousandSep}`, 'g'), '');
    cleaned = cleaned.replace(decimalSep, '.');
  } else if (hasComma) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

const newItem = (): PrestationItemDraft => ({
  id: Math.random().toString(36).slice(2, 9),
  libelle: '',
  code: '',
  quantite: 1,
  prixUnitaire: 0,
  montant: 0,
  groupeTaxation: 'B',
});

export function PrestationInvoiceForm({onProcessing}: {onProcessing: (state: boolean) => void}) {
  const {configuration, loading} = useFiscalConfiguration();
  const taxes = configuration?.catalogueFiscal?.taxes;
  const mode = configuration?.modePrix;
  const rates = Object.fromEntries(groups.map(g => [g.toLowerCase(), fiscalRate(taxes,g.toLowerCase()) ?? 0]));
  const { clients, refreshData } = usePharmacieData();

  const [items, setItems] = useState<PrestationItemDraft[]>([newItem()]);
  const [selectedClient, setSelectedClient] = useState<Client | undefined>();
  const [paymentMethod, setPaymentMethod] = useState<'especes' | 'carte' | 'cheque' | 'virement'>('especes');

  const pendingVente = useRef<any>(null);
  const [certificationStatus, setCertificationStatus] = useState<CertificationStatusType>('idle');
  const [certificationMessage, setCertificationMessage] = useState('');
  const [certificationCode, setCertificationCode] = useState('');
  const [isbEnabled, setIsbEnabled] = useState(false);
  const [isbGroup, setIsbGroup] = useState<ISBGroup>('A');
  const isbRate = isbEnabled ? fiscalRate(taxes, 'isb' + isbGroup) : 0;
  const totals = serviceTotals(items, mode, rates, isbRate ?? 0);
  const busy = certificationStatus === 'processing';
  const missingTax = !['HT','TTC'].includes(mode) ||
    items.some(i => fiscalRate(taxes,i.groupeTaxation.toLowerCase()) === null);
  const missingNif = isbEnabled && isbGroup === 'A' && !selectedClient?.nif?.trim();
  const warning = loading ? 'Chargement des taux…' : missingTax || isbRate === null
    ? 'Synchronisez les taux dans Certification e‑MCF avant de facturer.'
    : missingNif ? 'Choisissez un client avec NIF pour le groupe ISB A.'
    : isbEnabled && !selectedClient ? 'Choisissez un client pour le précompte ISB.' : '';

  const updateItem = (id: string, patch: Partial<PrestationItemDraft>) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const updateItemQuantity = (id: string, value: string) => {
    const qty = Math.max(0, parseNumberInput(value));
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const montant = qty * item.prixUnitaire;
        return { ...item, quantite: qty, montant };
      })
    );
  };

  const updateItemUnitPrice = (id: string, value: string) => {
    const unitPrice = Math.max(0, parseNumberInput(value));
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const montant = unitPrice * item.quantite;
        return { ...item, prixUnitaire: unitPrice, montant };
      })
    );
  };

  const updateItemAmount = (id: string, value: string) => {
    const montant = Math.max(0, parseNumberInput(value));
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const prixUnitaire = item.quantite > 0 ? montant / item.quantite : 0;
        return { ...item, montant, prixUnitaire };
      })
    );
  };

  const addItem = () => setItems((prev) => [...prev, newItem()]);
  const removeItem = (id: string) => setItems((prev) => prev.filter((item) => item.id !== id));

  const resetForm = () => {
    setItems([newItem()]);
    setSelectedClient(undefined);
    setPaymentMethod('especes');

    setCertificationStatus('idle');
    setCertificationMessage('');
    setCertificationCode('');
    setIsbEnabled(false);
    setIsbGroup('A');

  };

  const { showInvoice, preview } = useInvoicePreview();
  const handleCheckout = async () => {
    if (items.length === 0 || busy || warning || preview) return;

    const invalidItem = items.find(item => !item.libelle.trim() || !Number.isSafeInteger(item.quantite) ||
      item.quantite <= 0 || !Number.isSafeInteger(item.prixUnitaire) || item.prixUnitaire <= 0);
    if (invalidItem) {
      setCertificationStatus('error');
      setCertificationMessage('Vérifiez les désignations et quantités. Le prix unitaire doit être un nombre entier de francs supérieur à zéro.');
      return;
    }

    try {
      onProcessing(true);
      if (pendingVente.current) throw new Error(`La vente ${pendingVente.current.numeroFacture} est déjà enregistrée. Reprenez sa certification dans Demandes en attente avant de commencer une autre vente.`);
      setCertificationStatus('processing');
      setCertificationMessage('Enregistrement de la facture...');

      const saleItems = items.map((item) => ({
        medicamentId: null,
        libelle: item.libelle,
        code: item.code || undefined,
        quantite: item.quantite,
        prixUnitaire: item.prixUnitaire,
        remise: 0,
        sousTotal: item.montant,
        groupeTaxation: item.groupeTaxation,
      }));

      const venteResponse = await fetch('/api/ventes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClient?.id,
          items: saleItems,
          sousTotal: totals.baseTotal,
          tva: totals.tva,
          remise: 0,
          total: totals.payable,
          methodePaiement: paymentMethod,

          statut: 'terminee',
          typeFacture: 'FV',
          isb: isbEnabled ? isbGroup : undefined,
          skipCertification: true,
        }),
      });

      if (!venteResponse.ok) {
        const data = await venteResponse.json().catch(() => null);
        throw new Error(data?.error || 'Erreur lors de la création de la facture');
      }

      const vente = await venteResponse.json();
      pendingVente.current = vente;

      setCertificationMessage('Certification e-SECeF en cours...');
      const certifyResponse = await fetch('/api/esecef/certify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          venteId: vente.id,
          typeFacture: 'FV',

          isb: isbEnabled ? isbGroup : undefined,
        }),
      });

      if (!certifyResponse.ok) {
        let errorMessage = 'Erreur lors de la certification.';
        try {
          const errorData = await certifyResponse.json();
          if (typeof errorData.error === 'object' && errorData.error !== null) {
            errorMessage = errorData.error.description || JSON.stringify(errorData.error);
          } else if (errorData.error) {
            errorMessage = String(errorData.error);
          } else if (errorData.message) {
            errorMessage = String(errorData.message);
          }
        } catch {
          // ignore parse errors
        }
        throw new Error(errorMessage);
      }

      const certifyData = await certifyResponse.json();
      const securityElements = certifyData.securityElements;


      pendingVente.current = null;
        setCertificationStatus('success');
      setCertificationMessage('Facture certifiée avec succès!');
      setCertificationCode(securityElements?.codeSECeFDGI || '');

      resetForm();
      showInvoice({ id: vente.id });
      void refreshData().catch(error => console.error('Actualisation des ventes impossible', error));
    } catch (error: any) {
      console.error('Erreur lors de la création de la facture:', error);
      setCertificationStatus('error');
      setCertificationMessage(error instanceof Error ? error.message : 'Erreur lors de la certification');
    } finally {
      onProcessing(false);
    }
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_350px]">
      {preview}
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <section className={card}>
          <h2 className={heading}><UserRound size={20} className="text-emerald-700"/>Client et règlement</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Select label="Client" value={selectedClient?.id || ''}
              onChange={e => setSelectedClient(clients.find(c => c.id === e.target.value))}>
              <option value="">Client anonyme</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.nom} {c.prenom}{c.nif ? ' · NIF ' + c.nif : ''}</option>)}
            </Select>
            <Select label="Moyen de paiement" value={paymentMethod}
              onChange={e => setPaymentMethod(e.target.value as typeof paymentMethod)}>
              <option value="especes">Espèces</option><option value="carte">Carte</option>
              <option value="cheque">Chèque</option><option value="virement">Virement</option>
            </Select>
          </div>
        </section>

        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={heading}><ReceiptText size={20} className="text-emerald-700"/>Prestations</h2>
            <span className="text-sm text-slate-500">Montants en FCFA</span>
          </div>
          {items.map((item, index) => (
            <fieldset key={item.id} className="mt-4 min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-widest text-emerald-800">Prestation {index + 1}</span>
                <button type="button" aria-label={'Supprimer la prestation ' + (index+1)}
                  disabled={items.length === 1} onClick={() => removeItem(item.id)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:invisible">
                  <Trash2 size={17}/>
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-6">
                <div className="sm:col-span-4"><Input label="Désignation" placeholder="Ex. Consultation" value={item.libelle}
                  onChange={e => updateItem(item.id, {libelle:e.target.value})}/></div>
                <div className="sm:col-span-2"><Input label="Code" placeholder="Facultatif" value={item.code}
                  onChange={e => updateItem(item.id, {code:e.target.value})}/></div>
                <div className="sm:col-span-2"><Input label="Quantité" inputMode="numeric" type="number" min="1"
                  value={item.quantite || ''} onChange={e => updateItemQuantity(item.id,e.target.value)}/></div>
                <div className="sm:col-span-2"><Input label="Prix unitaire HT" inputMode="decimal" type="number" min="0" step="any"
                  value={item.prixUnitaire || ''} onChange={e => updateItemUnitPrice(item.id,e.target.value)}/></div>
                <div className="sm:col-span-2"><Input label="Montant HT" inputMode="decimal" type="number" min="0" step="any"
                  value={item.montant || ''} onChange={e => updateItemAmount(item.id,e.target.value)}/></div>
                <div className="sm:col-span-3"><Select label="Groupe de TVA" value={item.groupeTaxation}
                  onChange={e => updateItem(item.id,{groupeTaxation:e.target.value as TaxGroup})}>
                  {groups.map(g => <option key={g} value={g}>{g} · {g === 'A' ? 'Exonéré' : (fiscalRate(taxes,g.toLowerCase()) ?? '—') + ' %'}</option>)}
                </Select></div>
                <div className="self-end py-2 sm:col-span-3 sm:text-right">
                  <p className="text-xs text-slate-500">Montant TTC estimé</p>
                  <strong className="tabular-nums text-emerald-900">{missingTax ? '—' : formatMoney(serviceTotals([item], mode, rates, 0).total) + ' FCFA'}</strong>
                </div>
              </div>
            </fieldset>
          ))}
          <Button onClick={addItem} variant="outline" className="mt-4 w-full gap-2 border-dashed"><Plus size={18}/>Ajouter une prestation</Button>
        </section>
      </fieldset>

      <aside className="min-w-0 space-y-4 xl:sticky xl:top-24">
        <fieldset className={card} disabled={busy}>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className={heading}><Percent size={18} className="text-emerald-700"/>Précompte ISB</span>
            <input type="checkbox" role="switch" style={{width:44,height:24}} className="h-6 w-11 cursor-pointer appearance-none rounded-full bg-slate-300 p-1 transition-colors before:block before:h-4 before:w-4 before:rounded-full before:bg-white before:shadow-sm before:transition-transform checked:bg-emerald-700 checked:before:translate-x-5"
              checked={isbEnabled} onChange={e => setIsbEnabled(e.target.checked)}/>
          </label>
          {isbEnabled ? <div className="mt-4">
            <Select label="Groupe ISB" value={isbGroup} onChange={e => setIsbGroup(e.target.value as ISBGroup)}>
              {groups.map(g => {
                const rate = fiscalRate(taxes, 'isb' + g);
                return <option key={g} value={g} disabled={rate === null}>Groupe {g} · {rate === null ? 'Non synchronisé' : rate + ' %'}</option>;
              })}
            </Select>
          </div> : <p className="mt-2 text-sm text-slate-500">Activez le précompte si la prestation y est soumise.</p>}
        </fieldset>
        <section className={card}>
          <h2 className={heading}>Récapitulatif</h2>
          <p className="mt-1 text-sm text-slate-500">{items.length} prestation{items.length > 1 ? 's' : ''} · FCFA</p>
          <dl className="my-5 space-y-3 text-sm tabular-nums" aria-live="polite">
            <div className="flex justify-between"><dt>Total HT</dt><dd>{missingTax ? '—' : formatMoney(totals.baseTotal)}</dd></div>
            <div className="flex justify-between"><dt>TVA</dt><dd>{missingTax ? '—' : formatMoney(totals.tva)}</dd></div>
            {isbEnabled && <>
              <div className="flex justify-between border-t pt-3"><dt>TTC avant précompte</dt><dd>{missingTax ? '—' : formatMoney(totals.total)}</dd></div>
              <div className="flex justify-between gap-2 font-semibold text-emerald-800"><dt>Précompte ISB [{isbGroup}] {isbRate ?? '—'} %</dt><dd>{missingTax || isbRate === null ? '—' : '+ ' + formatMoney(totals.isb)}</dd></div>
            </>}
          </dl>
          <div className="rounded-xl bg-[#153748] p-4 text-white">
            <div className="text-sm text-slate-200">Total TTC à payer</div>
            <div className="mt-1 break-words text-2xl font-bold tabular-nums">{missingTax || isbRate === null ? '—' : formatMoney(totals.payable)} <span className="text-sm">FCFA</span></div>
          </div>
          {warning && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{warning}</p>}
          <CertificationStatus status={certificationStatus} message={certificationMessage} codeSECeF={certificationCode}/>
          <Button onClick={handleCheckout} disabled={busy || !!warning} loading={busy} className="mt-4 w-full gap-2"><FileCheck2 size={18}/>Certifier et imprimer</Button>
          <Button variant="ghost" onClick={resetForm} disabled={busy} className="mt-1 w-full">Réinitialiser</Button>
        </section>
      </aside>
    </div>
  );
}
