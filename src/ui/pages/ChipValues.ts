import type { CSSProperties } from 'react';

const denominations = [1, 5, 10, 25, 100, 500, 1000, 5000, 25000, 100000, 500000, 1000000];
const palette = new Map([
  [1, ['#f5f0d7', '#467481', '#10272b']],
  [5, ['#eb493b', '#ffefd7', '#fff']],
  [10, ['#358de8', '#d8f6ff', '#fff']],
  [25, ['#12a16c', '#f0ffda', '#fff']],
  [100, ['#292d37', '#f6f1dc', '#fff']],
  [500, ['#9c65e5', '#fff1ee', '#fff']],
  [1000, ['#ffcf33', '#674016', '#10272b']],
  [5000, ['#ff852f', '#fff2c2', '#fff']],
  [25000, ['#39ddd1', '#075866', '#10272b']],
  [100000, ['#dc3374', '#ffddda', '#fff']],
  [500000, ['#4e4cc7', '#cfcaff', '#fff']],
  [1000000, ['#d6a049', '#36240c', '#10272b']],
]);
const samples = [
  { amount: 0, counts: [] },
  { amount: 100, counts: [5, 0, 2, 3] },
  { amount: 500, counts: [0, 5, 0, 7, 3] },
  { amount: 1000, counts: [0, 10, 0, 6, 3, 1] },
  { amount: 5000, counts: [0, 0, 0, 12, 7, 4, 2] },
  { amount: 10000, counts: [0, 0, 0, 8, 8, 10, 4] },
  { amount: 50000, counts: [0, 0, 0, 0, 10, 8, 10, 7] },
  { amount: 100000, counts: [0, 0, 0, 0, 0, 16, 12, 11, 1] },
  { amount: 1000000, counts: [0, 0, 0, 0, 0, 0, 15, 17, 12, 6] },
  { amount: 5000000, counts: [0, 0, 0, 0, 0, 0, 0, 0, 36, 21, 2, 1] },
];

function compact(amount: number, ceiling = Infinity) {
  const chips: number[] = [];
  for (const value of denominations.filter(value => value < ceiling).reverse()) {
    const count = Math.floor(amount / value);
    chips.push(...Array<number>(count).fill(value));
    amount %= value;
  }
  return chips;
}

export function splitChips(amount: number, bet = false): number[] {
  if (!Number.isSafeInteger(amount) || amount <= 0) return [];
  if (bet) return compact(amount).sort((a, b) => a - b);
  const low = samples.findLast(sample => sample.amount <= amount);
  const high = samples.find(sample => sample.amount >= amount);
  if (!low) return [];
  const progress = high && high.amount > low.amount ? (amount - low.amount) / (high.amount - low.amount) : 0;
  const chips = denominations.flatMap((value, i) => {
    const from = low.counts[i] ?? 0;
    const to = high?.counts[i] ?? from;
    const count = Math.round(from + (to - from) * progress);
    return Array<number>(count).fill(value);
  });
  const total = (counts: number[]) => counts.reduce((sum, count) => sum + count, 0);
  const fromCount = total(low.counts);
  const toCount = high ? total(high.counts) : fromCount + Math.floor((amount - low.amount) / 1000000);
  const target = Math.min(73, Math.round(fromCount + (toCount - fromCount) * (high ? progress : 1)));
  let remainder = amount - chips.reduce((sum, value) => sum + value, 0);
  let best: number[] | undefined;
  for (let removed = 0; removed <= chips.length; removed++) {
    if (remainder >= 0) {
      const candidate = chips.slice(removed).concat(compact(remainder));
      if (candidate.length <= target + 1) {
        best = candidate;
        break;
      }
      if (!best || candidate.length < best.length) best = candidate;
    }
    remainder += chips[removed] ?? 0;
  }
  const result = best ?? [];
  while (result.length < target - 1) {
    const value = result.findLast(value => value > 1 && compact(value, value).length <= target + 2 - result.length);
    if (!value) break;
    result.splice(result.lastIndexOf(value), 1, ...compact(value, value));
  }
  return result.sort((a, b) => a - b);
}

export function chipStyle(value: number): CSSProperties {
  const [color = '#f5f0d7', stripe = '#467481', ink = '#10272b'] = palette.get(value) ?? [];
  const style: CSSProperties & Record<'--chip' | '--edge' | '--ink' | '--stripe', string> = {
    '--chip': color,
    '--edge': `color-mix(in srgb, ${color}, #111 30%)`,
    '--ink': ink,
    '--stripe': stripe,
  };
  return style;
}

export function chipLabel(value: number): string {
  if (value >= 1000000) return value / 1000000 + 'M';
  if (value >= 1000) return value / 1000 + 'K';
  return String(value);
}
