'use client';

import { Component, type ReactNode } from 'react';

export default class SectionBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const missingModule = error.name === 'ChunkLoadError' ||
      /Loading (CSS )?chunk|Failed to fetch dynamically imported module/i.test(error.message);
    return (
      <section role="alert" className="mx-auto max-w-xl rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-xl font-semibold">
          {missingModule ? 'Chargement de la rubrique interrompu' : 'Rubrique indisponible'}
        </h2>
        <p className="my-4">
          {missingModule ? 'Vérifiez votre connexion, puis rechargez la page pour récupérer la dernière version.' :
            'Vous pouvez ouvrir une autre rubrique depuis le menu ou recharger la page.'}
        </p>
        <p className="mb-4">Après une vente, consultez les factures certifiées et les demandes en attente avant de recommencer.</p>
        <button type="button" className="cs-button" onClick={() => window.location.reload()}>
          Recharger la page
        </button>
      </section>
    );
  }
}
