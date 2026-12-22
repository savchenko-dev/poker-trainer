import { clubText } from '../../i18n/club';
import { useLang, type Lang } from '../../i18n/LanguageContext';
import { formatCard, parseCard } from '../../engine/cards';
import { evaluate, HandCategory } from '../../engine/handEval';

const hands = [
  ['Старшая карта', 'As Jd Tc 6h 3d', 1],
  ['Одна пара', 'Ah Ac 2d 6s 8s', 2],
  ['Две пары', '6s 6c Tc Td Kd', 4],
  ['Тройка', 'Jd Jc Jh 5c 8d', 3],
  ['Стрит', '2d 3c 4s 5d 6c', 5],
  ['Флеш', 'Qs 8s 6s 4s 3s', 5],
  ['Фулл-хаус', 'Kc Kh Ks Tc Td', 5],
  ['Каре', 'Ad Ac Ah As 8c', 4],
  ['Стрит-флеш', '5c 6c 7c 8c 9c', 5],
  ['Флеш-рояль', 'Ts Js Qs Ks As', 5],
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
] as const;
const ranks = ['', '', 'двойки', 'тройки', 'четвёрки', 'пятёрки', 'шестёрки', 'семёрки',
  'восьмёрки', 'девятки', 'десятки', 'валеты', 'дамы', 'короли', 'тузы'] as const;
const glyphs: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export function cardLabel(code: string) {
  return code.slice(0, 1).replace('T', '10') + glyphs[code.slice(1)];
}

export function currentHand(hole: string[], board: string[], lang: Lang) {
  const t = clubText(lang);
  const localizedRanks = ranks.map(rank => rank ? t(rank) : '');
  if (!hole.length) return { index: -1, name: '', title: '', best: [] };
  let cards = [...board, ...hole].map(parseCard).filter(card => card !== null);
  const score = evaluate(cards);
  const [high, low] = score.tiebreak;
  const index = score.category === HandCategory.StraightFlush && high === 14 ? 9 : score.category;
  const name = hands[index] ? t(hands[index][0]) : '';
  let detail = '';
  if (high && (index === 1 || index === 3 || index === 7)) detail = localizedRanks[high] ?? '';
  if (high && low && index === 2) detail = localizedRanks[high] + t(' и ') + localizedRanks[low];
  if (high && low && index === 6) detail = localizedRanks[high] + ' + ' + localizedRanks[low];
  if (index === 0 || index === 4 || index === 5 || index === 8) detail = high === 10 ? '10' : '23456789TJQKA'.charAt((high ?? 2) - 2);
  for (let i = cards.length - 1; cards.length > 5 && i >= 0; i--) {
    const rest = cards.filter((_, n) => n !== i);
    const value = evaluate(rest);
    if (value.category === score.category && value.tiebreak.join() === score.tiebreak.join()) cards = rest;
  }
  if (score.category === HandCategory.Straight || score.category === HandCategory.StraightFlush) {
    const order = (rank: number) => high === 5 && rank === 14 ? 1 : rank;
    cards.sort((a, b) => order(a.rank) - order(b.rank));
  } else {
    cards.sort((a, b) => score.tiebreak.indexOf(a.rank) - score.tiebreak.indexOf(b.rank));
  }
  return { index, name, title: detail ? name + ' · ' + detail : name, best: cards.length === 5 ? cards.map(formatCard) : [] };
}

function chance(lang: Lang, n?: number) {
  if (n === undefined) return '…';
  if (n > 0 && n < 0.01) return lang === 'ru' ? '<0,01%' : '<0.01%';
  if (n > 99.99 && n < 100) return lang === 'ru' ? '>99,99%' : '>99.99%';
  return n.toLocaleString(lang, { maximumFractionDigits: 2 }) + '%';
}

export function HandGuide({ combo, hole, odds }: { combo: ReturnType<typeof currentHand>; hole: string[]; odds: number[] }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const localizedHints = hints.map(t);
  const count = combo.best.filter(card => hole.includes(card)).length;
  return <div className="guide">
    <strong>{t('Комбинации')}</strong>
    {combo.title && <div className="yourFive">
      <b>{t('У тебя · ')}{combo.title}</b>
      <div>{(combo.best.length ? combo.best : hole).map(cardLabel).join(' ')}</div>
      <span>{combo.best.length ? [t('Играет стол'), t('Одна твоя карта'), t('Обе твои карты')][count] : t('После флопа выберем лучшие пять')}</span>
    </div>}
    <div className="rankKey"><span>{t('↑ Сильнее')}</span>{hole.length > 0 && <span>{t('Шанс к риверу')}</span>}</div>
    <ol>{hands.map(([name, example, primary], i) => <li key={name} aria-current={combo.index === i}>
      <details>
        <summary>
          <span className="rankNumber">{hands.length - i}</span>
          <span className="sample">{example.split(' ').map((code, n) =>
            <span className="mini" key={code} data-red={/[hd]$/.test(code)} data-muted={n >= primary}>
              <b>{code[0] === 'T' ? '10' : code[0]}</b><i>{glyphs[code.slice(1)]}︎</i>
            </span>)}</span>
          <span className="rankName">{t(name)}
            {hole.length > 0 && <span className="chance">{chance(lang, odds[i])}</span>}
          </span>
        </summary>
        <p>{localizedHints[i]} {primary < 5 && t('При равенстве сравнивают оставшиеся карты.')}</p>
      </details>
    </li>).reverse()}</ol>
    <div className="rankKey"><span>{t('↓ Слабее')}</span><span>{t('Нажми на ряд для подсказки')}</span></div>
  </div>;
}
