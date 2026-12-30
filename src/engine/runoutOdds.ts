import { formatCard, fullDeck, parseCard } from './cards';
import { evaluate } from './handEval';
import type { Card } from './types';

export type RunoutOddsInput = { board: string[]; hands: { id: number; cards: string[] }[]; contenders: number[][] };
export type RunoutOdds = { id: number; win: number; split: number };

function parseCards(cards: string[]) {
  return cards.map(parseCard).filter(card => card !== null);
}

function score(cards: Card[]) {
  const { category, tiebreak } = evaluate(cards);
  let value: number = category;
  for (let i = 0; i < 5; i++) value = value * 15 + (tiebreak[i] ?? 0);
  return value;
}

export function calculateRunoutOdds({ board, hands, contenders }: RunoutOddsInput): RunoutOdds[] {
  const table = parseCards(board);
  const players = hands.map(({ id, cards }) => ({ id, hole: parseCards(cards), wins: 0, splits: 0 }));
  if (players.length < 2 || players.some(p => p.hole.length !== 2) || ![0, 3, 4, 5].includes(table.length)) return [];

  const known = [...table, ...players.flatMap(p => p.hole)];
  const codes = new Set(known.map(formatCard));
  if (codes.size !== known.length) return [];
  const deck = fullDeck().filter(card => !codes.has(formatCard(card)));
  const missing = 5 - table.length;
  let total = 0;

  function record(runout: Card[]) {
    const finalBoard = [...table, ...runout];
    const scores = new Map(players.map(p => [p.id, score([...p.hole, ...finalBoard])]));
    const won = new Set<number>(), shared = new Set<number>();
    for (const pot of contenders) {
      const high = Math.max(...pot.map(id => scores.get(id) ?? -1));
      const leaders = pot.filter(id => scores.get(id) === high);
      for (const id of leaders) (leaders.length === 1 ? won : shared).add(id);
    }
    for (const p of players) {
      if (won.has(p.id)) p.wins++;
      else if (shared.has(p.id)) p.splits++;
    }
    total++;
  }

  if (missing === 5) {
    let seed = 549_875;
    for (let attempt = 0; attempt < 12_000; attempt++) {
      const sample: Card[] = [];
      while (sample.length < missing) {
        seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
        const card = deck[Math.floor(seed / 2 ** 32 * deck.length)];
        if (card && !sample.includes(card)) sample.push(card);
      }
      record(sample);
    }
  } else {
    function deal(start: number, runout: Card[]) {
      if (runout.length === missing) return record(runout);
      for (let i = start; i <= deck.length - missing + runout.length; i++) {
        const card = deck[i];
        if (card) deal(i + 1, [...runout, card]);
      }
    }
    deal(0, []);
  }

  return players.map(({ id, wins, splits }) => ({ id, win: wins / total, split: splits / total }));
}
