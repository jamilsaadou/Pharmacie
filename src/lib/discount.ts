export type DiscountType = 'PERCENT' | 'AMOUNT';

type ResolveDiscountInput = {
  baseAmount: number;
  type?: string | null;
  value?: number | null;
  percent?: number | null;
  amount?: number | null;
};

type ResolvedDiscount = {
  baseAmount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  discountPercent: number;
  netAmount: number;
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const toPositiveNumber = (value: unknown): number =>
  isFiniteNumber(value) ? Math.max(0, value) : 0;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const normalizeDiscountType = (value?: string | null): DiscountType =>
  typeof value === 'string' && value.toUpperCase() === 'AMOUNT'
    ? 'AMOUNT'
    : 'PERCENT';

export const resolveDiscount = ({
  baseAmount,
  type,
  value,
  percent,
  amount,
}: ResolveDiscountInput): ResolvedDiscount => {
  const safeBase = toPositiveNumber(baseAmount);
  const discountType = normalizeDiscountType(type);

  let rawValue = 0;

  if (discountType === 'AMOUNT') {
    if (isFiniteNumber(amount)) {
      rawValue = amount;
    } else if (isFiniteNumber(value)) {
      rawValue = value;
    } else if (isFiniteNumber(percent)) {
      rawValue = (safeBase * percent) / 100;
    }
  } else if (isFiniteNumber(percent)) {
    rawValue = percent;
  } else if (isFiniteNumber(value)) {
    rawValue = value;
  } else if (isFiniteNumber(amount) && safeBase > 0) {
    rawValue = (amount / safeBase) * 100;
  }

  const safeRawValue = toPositiveNumber(rawValue);
  const discountAmount = clamp(
    discountType === 'AMOUNT' ? safeRawValue : (safeBase * safeRawValue) / 100,
    0,
    safeBase
  );
  const discountPercent = safeBase > 0 ? (discountAmount / safeBase) * 100 : 0;
  const discountValue =
    discountType === 'AMOUNT' ? discountAmount : discountPercent;
  const netAmount = safeBase - discountAmount;

  return {
    baseAmount: safeBase,
    discountType,
    discountValue,
    discountAmount,
    discountPercent,
    netAmount,
  };
};

export const prorateAmount = (
  baseAmounts: number[],
  totalAmount: number
): number[] => {
  const safeBases = baseAmounts.map(toPositiveNumber);
  const totalBase = safeBases.reduce((sum, amount) => sum + amount, 0);
  if (totalBase <= 0) {
    return safeBases.map(() => 0);
  }

  const cappedTotal = clamp(toPositiveNumber(totalAmount), 0, totalBase);
  let runningTotal = 0;

  const shares = safeBases.map((base, index) => {
    if (index === safeBases.length - 1) {
      return clamp(cappedTotal - runningTotal, 0, base);
    }

    const share = clamp((base / totalBase) * cappedTotal, 0, base);
    runningTotal += share;
    return share;
  });

  return shares;
};

// Round cumulative shares in tax-group order. The last line in each group
// settles the group's exact integer balance, independent of database order.
export function mobileShares(lines:{taxGroup:string;lineSubtotal:number}[],amount:number) {
  const total=lines.reduce((sum,l)=>sum+l.lineSubtotal,0);
  const shares=lines.map(()=>0);
  let cumulative=0, assigned=0;
  for (const {line,index} of lines.map((line,index)=>({line,index})).sort((a,b)=>a.line.taxGroup<b.line.taxGroup?-1:a.line.taxGroup>b.line.taxGroup?1:0)) {
    cumulative+=line.lineSubtotal;
    const target=Math.round(cumulative/total*amount);
    shares[index]=target-assigned;
    assigned=target;
  }
  return shares;
}

// A single integer unit price cannot always represent the discounted line.
export function splitDiscountedLine<T extends {quantity:number;price:number;originalPrice?:number;priceModification?:string}>(item:T,net:number) {
  const low=Math.floor(net/item.quantity), remainder=net%item.quantity;
  const {originalPrice,priceModification,...base}=item;
  const row=(price:number,quantity:number)=>({...base,price,quantity,
    ...(originalPrice!==undefined && originalPrice>price?{originalPrice,priceModification:'Remise '+((originalPrice-price)*quantity)+' FCFA'}:{})});
  return [row(low,item.quantity-remainder),...(remainder?[row(low+1,remainder)]:[])];
}
