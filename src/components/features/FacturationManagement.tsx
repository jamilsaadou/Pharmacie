'use client';

import { useState } from 'react';
import { Receipt, RefreshCw } from 'lucide-react';
import { InvoiceCreation } from './InvoiceCreation';
import CreditNoteCreation from './CreditNoteCreation';

export const FacturationManagement = () => {
  const [activeTab, setActiveTab] = useState<'FV' | 'FA'>('FV');
  return (
    <div className="h-full flex flex-col">
      {/* Header with Tabs */}
      <div className="bg-white border-b border-gray-200 p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-4">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Facturation e-SECeF</h1>
        </div>

        {/* Tabs */}
        <div className="flex space-x-4 border-b border-gray-200">
          <button
            className={`pb-3 px-4 font-medium transition-colors ${
              activeTab === 'FV'
                ? 'border-b-2 border-emerald-500 text-emerald-600'
                : 'text-gray-500 hover:text-gray-700'
            }`}
            onClick={() => setActiveTab('FV')}
          >
            <Receipt size={18} className="inline mr-2" />
            Facture de Vente (FV)
          </button>
          <button
            className={`pb-3 px-4 font-medium transition-colors ${
              activeTab === 'FA'
                ? 'border-b-2 border-orange-500 text-orange-600'
                : 'text-gray-500 hover:text-gray-700'
            }`}
            onClick={() => setActiveTab('FA')}
          >
            <RefreshCw size={18} className="inline mr-2" />
            Facture d’avoir (FA)
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" hidden={activeTab !== 'FV'}>
        <InvoiceCreation invoiceType="FV" />
      </div>
      {activeTab === 'FA' && <div className="min-h-0 flex-1 overflow-auto"><CreditNoteCreation /></div>}
    </div>
  );
};
