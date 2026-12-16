type Line = { groupeTaxation: string; quantite: number; prixUnitaire: number };

export function serviceUnitPrice(ht: number, mode: string, rate: number) {
  return Math.round(mode === 'TTC' ? ht * (1 + rate / 100) : ht);
}

// e-MCF receives whole unit prices and rounds VAT by group in HT mode.
export function serviceTotals(lines: Line[], mode: string, rates: Record<string, number>, isbRate: number) {
  const groups = new Map<string, number>();
  for (const line of lines) {
    const key = line.groupeTaxation.toLowerCase();
    const unit = serviceUnitPrice(line.prixUnitaire, mode, rates[key]);
    groups.set(key, (groups.get(key) || 0) + unit * line.quantite);
  }
  let baseTotal = 0;
  let total = 0;
  for (const [key, amount] of groups) {
    const factor = 1 + rates[key] / 100;
    baseTotal += mode === 'HT' ? amount : Math.round(amount / factor);
    total += mode === 'HT' ? Math.round(amount * factor) : amount;
  }
  const isb = Math.round(total * isbRate / 100);
  return { baseTotal, tva: total - baseTotal, total, isb, payable: total + isb };
}
