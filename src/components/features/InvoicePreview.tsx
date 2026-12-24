'use client';

import { useEffect, useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';

type Target = { id: string; copy?: boolean; byFactureId?: boolean };

export function useInvoicePreview() {
  const [target, showInvoice] = useState<Target | null>(null);
  const preview = target && (
    <InvoicePreview key={target.id} target={target} onClose={() => showInvoice(null)} />
  );
  return { showInvoice, preview };
}

function InvoicePreview({ target, onClose }: { target: Target; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [hasReceipt, setHasReceipt] = useState(false);
  const [full, setFull] = useState(false);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [attempt, retry] = useState(0);
  const params = new URLSearchParams({
    [target.byFactureId ? 'factureId' : 'venteId']: target.id,
    client: full?'0':'1',
    copie: target.copy ? '1' : '0',
  });
  const url = '/api/invoice/document?' + params;

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let active = true;
    async function load() {
      setReady(false);
      setHtml('');
      setError('');
      try {
        const result = await fetch(url + '&format=preview', { signal: controller.signal, cache: 'no-store' });
        const data = await result.json().catch(() => null);
        if (!active) return;
        if (!result.ok || !data?.html) {
          setError(data?.error || 'Aperçu indisponible. Vérifiez votre connexion et votre session.');
          return;
        }
        if(data.clientReceipt)setHasReceipt(true);
        setHtml(data.html);
      } catch {
        if (active) setError('Le serveur ne répond pas. Vérifiez votre connexion.');
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [url, attempt]);

  function print() {
    try {
      const win = frame.current?.contentWindow;
      if (!win) throw new Error();
      win.print();
    } catch {
      setError('Impression indisponible ici. Ouvrez la facture dans un onglet pour l’imprimer.');
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={hasReceipt&&!full?'Reçu client':target.copy ? 'Duplicata de facture' : 'Facture certifiée'} size="xl">
      <div className="flex flex-wrap items-center gap-3 pb-4">
        {hasReceipt&&<Button variant="outline" disabled={!ready} onClick={()=>{setReady(false);setHtml('');setFull(!full)}}>{full?'Reçu client':'Facture certifiée complète'}</Button>}
        <Button onClick={print} disabled={!ready}>Imprimer / Enregistrer en PDF</Button>
        <a className="text-sm font-semibold text-teal-800 underline" href={url + '&format=html'} target="_blank" rel="noopener noreferrer">Ouvrir dans un onglet</a>
      </div>
      {error && (
        <div role="alert" className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-950">
          <p>{error}</p>
          <p>La facture est déjà enregistrée. Vous pouvez réessayer sans refaire la vente.</p>
          <Button onClick={() => retry(n => n + 1)}>Réessayer l’aperçu</Button>
        </div>
      )}
      {html ? (
        <iframe ref={frame} title="Aperçu de la facture A4" sandbox="allow-same-origin allow-modals"
          srcDoc={html} onLoad={() => setReady(true)} className="h-[60dvh] w-full rounded-lg border" />
      ) : !error && <p role="status">Préparation de la facture…</p>}
    </Modal>
  );
}
