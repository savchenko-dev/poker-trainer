import { formatCard, parseCard } from '../../engine/cards';
import { evaluate, HandCategory } from '../../engine/handEval';

const hands = [
  ['Старшая карта', 'As Jd 8h 5c 2d'],
  ['Пара', 'Ks Kd 9c 6s 3h'],
  ['Две пары', 'Ah Ac 8s 8h 4c'],
  ['Тройка', 'Qs Qd Qc 9s 4h'],
  ['Стрит', '9c 8d 7s 6h 5d'],
  ['Флеш', 'Ad Jd 8d 6d 2d'],
  ['Фулл-хаус', 'Jh Js Jd 5c 5s'],
  ['Каре', '7s 7d 7c 7h Kd'],
  ['Стрит-флеш', '9h 8h 7h 6h 5h'],
  ['Роял-флеш', 'As Ks Qs Js Ts'],
] as const;
const ranks = ['', '', 'двойки', 'тройки', 'четвёрки', 'пятёрки', 'шестёрки', 'семёрки',
  'восьмёрки', 'девятки', 'десятки', 'валеты', 'дамы', 'короли', 'тузы'];
const glyphs: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export function cardLabel(code: string) {
  return code.slice(0, 1).replace('T', '10') + glyphs[code.slice(1)];
}

export function currentHand(hole: string[], board: string[]) {
  if (!hole.length) return { index: -1, title: '', best: [] };
  let cards = [...hole, ...board].map(parseCard).filter(card => card !== null);
  const score = evaluate(cards);
  const [high, low] = score.tiebreak;
  const index = score.category === HandCategory.StraightFlush && high === 14 ? 9 : score.category;
  const name = hands[index]?.[0] ?? '';
  let detail = '';
  if (high && (index === 1 || index === 3 || index === 7)) detail = ranks[high] ?? '';
  if (high && low && index === 2) detail = ranks[high] + ' и ' + ranks[low];
  if (index === 0 || index === 4 || index === 5 || index === 8) detail = high === 10 ? '10' : '23456789TJQKA'.charAt((high ?? 2) - 2);
  for (let i = cards.length - 1; cards.length > 5 && i >= 0; i--) {
    const rest = cards.filter((_, n) => n !== i);
    const value = evaluate(rest);
    if (value.category === score.category && value.tiebreak.join() === score.tiebreak.join()) cards = rest;
  }
  return { index, title: detail ? name + ' · ' + detail : name, best: cards.length === 5 ? cards.map(formatCard) : [] };
}

export function HandGuide({ index }: { index: number }) {
  return <details className="guide" open={matchMedia('(min-width: 1140px)').matches}>
    <summary>Комбинации</summary>
    <ol>{hands.map(([name, example], i) => <li key={name} aria-current={index === i}>
      {name}
      <div>{example.split(' ').map(code => <span key={code} data-red={/[hd]$/.test(code)}>{cardLabel(code)}</span>)}</div>
    </li>).reverse()}</ol>
  </details>;
}
