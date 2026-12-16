import './register.css';

interface Movement {
  id: string;
  date: string;
  type: string;
  motif: string;
  utilisateur: string;
  quantite: number;
  avant: number;
  apres: number;
  lot: { numero: string | null; medicament: { nom: string } };
}

export default function StockJournal({ items }: { items: Movement[] }) {
  return (
    <div className="register reg-box">
      <div className="reg-bar">
        <b>Mouvements de stock</b>
        <span>Heure de Niamey</span>
      </div>
      <div
        className="reg-scroll"
        role="region"
        aria-label="Mouvements de stock"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {[
                'Date et heure',
                'Article et lot',
                'Mouvement',
                'Auteur',
                'Quantité',
                'Avant',
                'Après',
              ].map((name, i) => (
                <th
                  key={name}
                  scope="col"
                  className={i >= 4 ? 'text-right' : ''}
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={m.id}>
                <td>
                  {new Date(m.date).toLocaleString('fr-FR', {
                    timeZone: 'Africa/Niamey',
                  })}
                </td>
                <td>
                  <strong>{m.lot.medicament.nom}</strong>
                  <small>Lot {m.lot.numero || 'à qualifier'}</small>
                </td>
                <td className="capitalize">
                  {m.type.replaceAll('_', ' ')}
                  <small className="normal-case">{m.motif}</small>
                </td>
                <td>{m.utilisateur}</td>
                <td className="text-right">
                  <span
                    className={
                      'reg-pill ' +
                      (m.quantite > 0
                        ? 'create'
                        : m.quantite < 0
                          ? 'delete'
                          : '')
                    }
                  >
                    {m.quantite > 0 ? '+' : ''}
                    {m.quantite}
                  </span>
                </td>
                <td className="text-right">{m.avant}</td>
                <td className="text-right font-semibold">{m.apres}</td>
              </tr>
            ))}
            {!items.length && (
              <tr>
                <td colSpan={7} className="text-center">
                  Aucun mouvement de stock.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
