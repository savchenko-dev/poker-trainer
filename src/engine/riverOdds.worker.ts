import { formatCard, fullDeck } from './cards';

function straight(mask: number) {
  const runs = mask & (mask >> 1) & (mask >> 2) & (mask >> 3) & (mask >> 4);
  return runs || (mask & 0x100f) === 0x100f;
}

function category(a: number, b: number, c: number, d: number) {
  const ab = a & b, cd = c & d;
  if (ab & cd) return 7;
  const left = a | b, right = c | d;
  const pairs = ab | cd | (left & right);
  const twoPairs = pairs & (pairs - 1);
  const trips = (ab & right) | (cd & left);
  if (trips && twoPairs) return 6;
  const distinct = left | right;
  const flush = flushCategory(a) || flushCategory(b) || flushCategory(c) || flushCategory(d);
  return flush || (straight(distinct) ? 4 : trips ? 3 : twoPairs ? 2 : pairs ? 1 : 0);
}

function flushCategory(mask: number) {
  let bits = mask;
  for (let i = 0; i < 4; i++) {
    bits &= bits - 1;
    if (!bits) return 0;
  }
  return (mask & 0x1f00) === 0x1f00 ? 9 : straight(mask) ? 8 : 5;
}

self.onmessage = ({ data }: MessageEvent<string>) => {
  const [known = '', exposed = ''] = data.split('/');
  const suits = { s: 0, h: 0, d: 0, c: 0 };
  const deck = fullDeck().filter(card => {
    const code = formatCard(card);
    if (known.includes(code)) suits[card.suit] |= 1 << (card.rank - 2);
    return !known.includes(code) && !exposed.includes(code);
  });
  const counts = new Uint32Array(10);
  let total = 0;
  function deal(start: number, remaining: number) {
    if (!remaining) {
      const rank = category(suits.s, suits.h, suits.d, suits.c);
      counts[rank] = (counts[rank] ?? 0) + 1;
      total++;
      return;
    }
    for (let i = start; i <= deck.length - remaining; i++) {
      const card = deck[i];
      if (!card) continue;
      const bit = 1 << (card.rank - 2);
      suits[card.suit] |= bit;
      deal(i + 1, remaining - 1);
      suits[card.suit] ^= bit;
    }
  }
  deal(0, 7 - known.length / 2);
  self.postMessage(Array.from(counts, n => 100 * n / total));
};
