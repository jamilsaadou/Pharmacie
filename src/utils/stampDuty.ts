export const DEFAULT_STAMP_THRESHOLD = 5000;
export const DEFAULT_STAMP_AMOUNT = 0;

export function parseStampNumber(value: string | number | null | undefined, fallback: number): number {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = String(value).replace(',', '.').trim();
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function computeStampDuty(baseTotal: number, threshold: number, amount: number): number {
  if (!Number.isFinite(baseTotal) || baseTotal <= 0) return 0;
  if (!Number.isFinite(threshold) || threshold < 0) threshold = 0;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return baseTotal >= threshold ? amount : 0;
}

// Prices are integer FCFA. The threshold for computeStampDuty is inclusive.
export const STAMP_LABEL = 'Droit de timbre fiscal';
export const mobileStamp = { threshold: 5001, amount: 200, code:'TIMBRE', taxGroup:'L', quantity:1 } as const;

export function mobileStampItem(net: number, config: {threshold:number;amount:number}=mobileStamp) {
  const {threshold,amount}=config;
  const {code,taxGroup,quantity}=mobileStamp;
  const price=computeStampDuty(net,threshold,amount);
  return price ? {code,taxGroup,quantity,price,name:STAMP_LABEL} : null;
}

export function matchesStampTotals(totals: {hal?:number;val?:number;tal?:number;tl?:number}, price:number) {
  return totals.hal===price && totals.val===0
    && (totals.tal===undefined || totals.tal===price)
    && (totals.tl===undefined || totals.tl===0);
}
