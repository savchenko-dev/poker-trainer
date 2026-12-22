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
const hints = [
  'Нет пары. Сравниваем карты от старшей к младшей.',
  'Две одного ранга. Затем сравниваем три оставшиеся карты.',
  'Две разные пары. Сначала сравниваем старшую, потом младшую.',
  'Три одного ранга и две другие карты.',
  'Пять подряд. Туз играет и перед двойкой, и после короля.',
  'Пять одной масти. Выше тот, у кого старше карты.',
  'Тройка и пара. Сначала сравниваем тройки.',
  'Четыре одного ранга. При равенстве решает пятая карта.',
  'Пять подряд одной масти. Выигрывает более высокий ряд.',
  'От десятки до туза одной масти. Сильнее руки нет.',
];
const ranks = ['', '', 'двойки', 'тройки', 'четвёрки', 'пятёрки', 'шестёрки', 'семёрки',
  'восьмёрки', 'девятки', 'десятки', 'валеты', 'дамы', 'короли', 'тузы'];
const glyphs: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export function cardLabel(code: string) {
  return code.slice(0, 1).replace('T', '10') + glyphs[code.slice(1)];
}

export function currentHand(hole: string[], board: string[]) {
  if (!hole.length) return { index: -1, title: '', best: [] };
  let cards = [...board, ...hole].map(parseCard).filter(card => card !== null);
  const score = evaluate(cards);
  const [high, low] = score.tiebreak;
  const index = score.category === HandCategory.StraightFlush && high === 14 ? 9 : score.category;
  const name = hands[index]?.[0] ?? '';
  let detail = '';
  if (high && (index === 1 || index === 3 || index === 7)) detail = ranks[high] ?? '';
  if (high && low && index === 2) detail = ranks[high] + ' и ' + ranks[low];
  if (high && low && index === 6) detail = ranks[high] + ' + ' + ranks[low];
  if (index === 0 || index === 4 || index === 5 || index === 8) detail = high === 10 ? '10' : '23456789TJQKA'.charAt((high ?? 2) - 2);
  for (let i = cards.length - 1; cards.length > 5 && i >= 0; i--) {
    const rest = cards.filter((_, n) => n !== i);
    const value = evaluate(rest);
    if (value.category === score.category && value.tiebreak.join() === score.tiebreak.join()) cards = rest;
  }
  return { index, title: detail ? name + ' · ' + detail : name, best: cards.length === 5 ? cards.map(formatCard) : [] };
}

function chance(n?: number) {
  if (n === undefined) return '…';
  if (n > 0 && n < 0.01) return '<0,01%';
  if (n > 99.99 && n < 100) return '>99,99%';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
}

export function HandGuide({ combo, hole, odds }: { combo: ReturnType<typeof currentHand>; hole: string[]; odds: number[] }) {
  const count = combo.best.filter(card => hole.includes(card)).length;
  return <div className="guide">
    <strong>Комбинации</strong>
    <p>От сильной к слабой ↓</p>
    {combo.title && <div className="yourFive">
      <b>{combo.best.length ? 'Твоя пятёрка' : 'На руках'} · {combo.title}</b>
      <div>{(combo.best.length ? combo.best : hole).map(cardLabel).join(' ')}</div>
      {combo.best.length ? ['Играет стол', 'Одна твоя карта', 'Обе твои карты'][count] : 'После флопа выберем лучшие пять'}
    </div>}
    {hole.length > 0 && <p>Шанс собрать каждую руку к риверу. Считаем только лучшую пятёрку, без оценки победы.</p>}
    <ol>{hands.map(([name, example], i) => <li key={name} aria-current={combo.index === i}>
      <details>
        <summary>
          {hole.length > 0 && <b className="chance">{chance(odds[i])}</b>}
          {hands.length - i}. {name}
          <div>{example.split(' ').map(code => <span key={code} data-red={/[hd]$/.test(code)}>{cardLabel(code)}</span>)}</div>
        </summary>
        <p>{hints[i]}</p>
      </details>
    </li>).reverse()}</ol>
    <p>Нажми на пример, чтобы увидеть правило. Играют лучшие пять из семи. Если они равны, банк делится. Масти равны.</p>
  </div>;
}
