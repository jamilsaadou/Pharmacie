/** Supported scope for NEW certifications. Historical signed records remain readable. */
export function assertSupportedInvoice(type: string, items: Array<{taxGroup?:string;groupeTaxation?:string;code?:string;quantity?:number;taxSpecificAmount?:unknown;taxSpecificValue?:unknown}> = []) {
  if (!['FV','FA'].includes(type)) throw new Error('Cette installation prend en charge uniquement les factures de vente et les factures d’avoir.');
  if (items.filter(i => (i.taxGroup || i.groupeTaxation) === 'L').length > 1) throw new Error('Un seul droit de timbre par facture.');
  for (const item of items) {
    const group=item.taxGroup || item.groupeTaxation || 'B';
    if(type==='FA' && group==='L') throw new Error('Le droit de timbre ne peut pas être remboursé sur un avoir.');
    const stamp=group==='L'&&item.code==='TIMBRE'&&item.quantity===1;
    if (!['A', 'B'].includes(group)&&!stamp) throw new Error('Seuls les articles des groupes A et B et le timbre sont pris en charge.');
    if (item.taxSpecificAmount || item.taxSpecificValue) throw new Error('Les taxes spécifiques ne sont pas prises en charge par cette installation.');
  }
}
