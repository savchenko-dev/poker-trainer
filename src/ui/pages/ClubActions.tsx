import { clubText } from '../../i18n/club';
import { useLang, type Lang } from '../../i18n/LanguageContext';
import { useLayoutEffect, useRef } from 'react';
import { chipLabel, chipStyle, splitChips } from './ChipValues';
import { z } from 'zod';
import { currentHand } from './ClubHands';

export const actionSchema = z.object({
  id: z.number(), from: z.number(), name: z.string(), hand: z.number(), street: z.number(),
  kind: z.enum(['sb', 'bb', 'check', 'call', 'bet', 'raise', 'fold', 'allin', 'credit', 'win']),
  cards: z.string().array().optional(),
  amount: z.number(), total: z.number(),
});
type Action = z.infer<typeof actionSchema>;
export const actionLabels = {
  ru: { sb: 'SB', bb: 'BB', check: 'Чек', call: 'Колл', bet: 'Ставка', raise: 'Рейз',
    fold: 'Пас', allin: 'Олл-ин', credit: 'Пополнение', win: 'Выигрыш' },
  en: { sb: 'SB', bb: 'BB', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise',
    fold: 'Fold', allin: 'All-in', credit: 'Credit', win: 'Win' },
};

export function describe(event: Action, lang: Lang) {
  const t = clubText(lang);
  const { kind, amount, total } = event;
  if (kind === 'win') return '♛ +' + amount;
  if (kind === 'raise') return t('Рейз до ') + total;
  if (kind === 'allin') return t('Олл-ин ') + total;
  return actionLabels[lang][kind] + (amount ? ' ' + amount : '');
}

export function Chips({ stack, bets }: { stack: number; bets?: Action[] }) {
  if (!stack) return null;
  const fullHistory = bets && bets.reduce((sum, e) => sum + e.amount, 0) === stack;
  const chips = fullHistory
    ? bets.flatMap(e => splitChips(e.amount, true).map(value => ({ value, action: e.id })))
    : splitChips(stack, Boolean(bets)).map(value => ({ value, action: undefined }));
  const piles: { value: number; action: number | undefined }[][] = [];
  const counts = new Map<number, number>();
  chips.forEach((chip, i) => {
    const column = bets && i >= 21 ? i % 3 : Math.floor(i / (bets ? 7 : 15));
    (piles[column] ??= []).push(chip);
    counts.set(chip.value, (counts.get(chip.value) ?? 0) + 1);
  });
  const breakdown = Array.from(counts, ([value, n]) => n + ' × ' + value).join(' · ');
  return <span className={bets ? 'betChips' : 'towers'} title={breakdown} data-total={stack}
    data-wide={piles.length > 3} aria-hidden="true">
    {piles.map((pile, column) => <span key={column} style={bets && pile.length > 7 ? { '--depth': pile.length } as React.CSSProperties : undefined}>
      {pile.map(({ value, action }, i) => <i key={i} style={chipStyle(value)} data-value={value}
        data-action={action} data-face={chipLabel(value)} />)}
    </span>)}
  </span>;
}

export function ActionHistory({ events }: { events: Action[] }) {
  const { lang } = useLang();
  const t = clubText(lang);
  return <div className="history actions" role="log">
    {!events.length && <p>{t('Здесь появятся ставки и ходы игроков.')}</p>}
    {events.toReversed().map(e => <div key={e.id}>
      <small>{lang === 'ru' ? '№' : '#'}{e.hand} · {[t('Префлоп'), '', '', t('Флоп'), t('Тёрн'), t('Ривер')][e.street]}</small>
      <b>{e.name}</b> · {describe(e, lang)}
      {e.kind === 'win' && <small>{e.cards?.length ? currentHand(e.cards.slice(0, 2), e.cards.slice(2), lang).title : t('Без вскрытия')}</small>}
      {e.amount > 0 && e.total !== e.amount && !['win', 'credit'].includes(e.kind) &&
        <span> (+{e.amount}{t(', всего ')}{e.total})</span>}
    </div>)}
  </div>;
}

function visibleRect(element: Element | null) {
  const rect = element?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0 ? rect : undefined;
}

type Point = { x: number; y: number };

function pushPile(felt: HTMLElement, from: Point, to: Point, values: number[], delay: number, payout: boolean) {
  const packet = document.createElement('span');
  packet.className = 'chipPacket';
  packet.setAttribute('aria-hidden', 'true');
  const shadow = document.createElement('span');
  const pile = document.createElement('span');
  shadow.className = 'chipShadow';
  pile.className = 'chipLift';
  packet.append(shadow, pile);
  for (const value of values) {
    const chip = document.createElement('i');
    chip.dataset.face = chipLabel(value);
    for (const [key, color] of Object.entries(chipStyle(value))) chip.style.setProperty(key, String(color));
    pile.append(chip);
  }
  felt.append(packet);
  const dx = to.x - from.x, dy = to.y - from.y;
  const direction = Math.sign(dx || dy);
  const length = Math.hypot(dx, dy);
  const lift = Math.min(24, Math.max(11, length * .16));
  const duration = (payout ? 740 : 970) + values.length * 22;
  const travel = (fraction: number, bend = 0) =>
    'translate(' + (from.x + dx * fraction + bend * direction) + 'px,' + (from.y + dy * fraction) + 'px)';
  const timing = { duration, delay, fill: 'backwards' as const };
  const path = payout ? [
    { transform: travel(0), opacity: 0 },
    { transform: travel(.07), opacity: 1, offset: .16, easing: 'cubic-bezier(.27,.65,.3,1)' },
    { transform: travel(1), opacity: 1, offset: .92 },
    { transform: travel(1), opacity: 0 },
  ] : [
    { transform: travel(0), opacity: 0 },
    { transform: travel(0), opacity: 1, offset: .035, easing: 'ease-in-out' },
    { transform: travel(.32, -lift * .55), offset: .34, easing: 'ease-out' },
    { transform: travel(.34, -lift * .55), offset: .45, easing: 'cubic-bezier(.29,.01,.15,1)' },
    { transform: travel(1), offset: .91, opacity: 1 },
    { transform: travel(1), opacity: 0 },
  ];
  packet.animate(path, timing).onfinish = () => packet.remove();
  if (!payout) {
    const pose = (height: number, angle: number, scale = 1) =>
      'translateY(' + height + 'px) rotate(' + (angle * direction) + 'deg) scale(' + scale + ')';
    pile.animate([
      { transform: pose(0, 0), easing: 'ease-out' },
      { transform: pose(-lift, -5, 1.09), offset: .17, easing: 'ease-in' },
      { transform: pose(1, 1, .99), offset: .34 },
      { transform: pose(0, 0), offset: .41 },
      { transform: pose(0, -3), offset: .55 },
      { transform: pose(0, 2), offset: .84 },
      { transform: pose(0, 0) },
    ], timing);
    shadow.animate([
      { opacity: .6, transform: 'scale(1)' },
      { opacity: .22, transform: 'scale(1.45)', offset: .17 },
      { opacity: .7, transform: 'scale(.96)', offset: .34 },
      { opacity: .55, transform: 'scale(1)', offset: .41 },
      { opacity: .55, transform: 'scale(1)' },
    ], timing);
    pile.lastElementChild?.animate([
      { transform: 'none', offset: .68 },
      { transform: 'translateX(' + direction * 2 + 'px)', offset: .85 },
      { transform: 'translateX(' + -direction + 'px)', offset: .92 },
      { transform: 'none' },
    ], timing);
  }
  return duration;
}

function settleChips() {
  const felt = document.querySelector('.club .felt');
  if (!felt) return;
  felt.querySelectorAll('.betChips i').forEach(chip => chip.getAnimations().forEach(animation => animation.cancel()));
  felt.querySelectorAll('.flight,.chipPacket').forEach(element => {
    element.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    element.remove();
  });
}

export function useTableMotion(events: Action[] | undefined, enabled: boolean,
  { hand, street, finished }: { hand?: number; street?: number; finished?: boolean } = {}) {
  const { lang } = useLang();
  const last = useRef<number | undefined>(undefined);
  const tvRound = useRef<{ hand: number | undefined; street: number | undefined; finished: boolean | undefined }>(undefined);
  const piles = useRef(new Map<string, { stack: DOMRect | undefined; bet: DOMRect | undefined; amount: number }>());
  useLayoutEffect(() => {
    const resize = () => {
      piles.current.clear();
      settleChips();
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = events?.at(-1)?.id ?? (events ? 0 : undefined);
    const previousRound = tvRound.current;
    tvRound.current = { hand, street, finished };
    const felt = document.querySelector<HTMLElement>('.club .felt');
    const previousPiles = piles.current;
    piles.current = new Map(Array.from(felt?.querySelectorAll('.seat') ?? [], seat => {
      const bet = seat.querySelector<HTMLElement>('.betChips');
      return [seat.id, {
        stack: visibleRect(seat.querySelector('.towers > span:first-child i:last-child')),
        bet: visibleRect(bet), amount: Number(bet?.dataset.total ?? 0),
      }];
    }));
    if (!felt) return;
    const tvPot = visibleRect(felt.querySelector('.tvPot'));
    if (!enabled) return settleChips();
    if (!events || previous === undefined) return;
    const table = felt.getBoundingClientRect();
    const cx = felt.clientWidth / 2, cy = felt.clientHeight / 2;
    const point = (rect: DOMRect) => ({
      x: rect.x + rect.width / 2 - table.x - felt.clientLeft,
      y: rect.y + rect.height / 2 - table.y - felt.clientTop,
    });
    const pot = tvPot ? point(tvPot) : { x: cx, y: cy };
    const collect = tvPot && previousRound && previousRound.hand === hand &&
      (previousRound.street !== street || (!previousRound.finished && finished));
    if (collect) {
      for (const { bet, amount } of previousPiles.values()) {
        if (!bet || !amount) continue;
        const values = splitChips(amount, true);
        for (let i = 0; i < values.length; i += 7) pushPile(felt, point(bet), pot, values.slice(i, i + 7), i * 14, true);
      }
    }
    const at = (a: number, b: number, scale: number) => `translate(${a}px,${b}px) translate(-50%,-50%) scale(${scale})`;
    const pending = events.filter(e => e.id > previous && (hand === undefined || e.hand === hand)).slice(-8);
    const payoutDelay = collect ? 820 : 0;
    pending.forEach((event, index) => {
      const source = document.getElementById('seat' + event.from);
      if (!source) return;
      const { x, y } = point(source.getBoundingClientRect());
      const payout = event.kind === 'win';
      const delay = index * 240 + (payout ? payoutDelay : 0);
      const badge = document.createElement('span');
      badge.className = 'flight ' + event.kind;
      badge.textContent = describe(event, lang);
      felt.append(badge);
      const tx = x + (cx-x)*.55, ty = y + (cy-y)*.55;
      badge.animate([
        { transform: at(x,y,.4), opacity: 0 },
        { transform: at(tx,ty,1.15), opacity: 1, offset: .26 },
        { transform: at(tx,ty,1), opacity: 1, offset: .8 },
        { transform: at(tx,ty-15,.9), opacity: 0 },
      ], { duration: 1550, delay }).onfinish = () => badge.remove();
      if (!event.amount || event.kind === 'credit') return;
      const current = piles.current.get(source.id);
      const old = previousPiles.get(source.id);
      const stack = (payout ? current?.stack : old?.stack) ?? current?.stack ?? old?.stack ?? visibleRect(source.querySelector('.balance'));
      const bet = current?.bet ?? old?.bet ?? visibleRect(source.querySelector('.wager'));
      const stackPoint = stack ? point(stack) : { x, y };
      const betPoint = bet ? point(bet) : { x: x + (cx - x) * .32, y: y + (cy - y) * .32 };
      const origin = payout ? pot : stackPoint;
      const settled = tvPot && !payout && (finished || event.street < (street ?? 0));
      const arrivals = Array.from(source.querySelectorAll('.betChips > span'), column =>
        Array.from(column.querySelectorAll<HTMLElement>('i[data-action="' + event.id + '"]'))
      ).filter(column => column.length);
      const groups = arrivals.length ? arrivals.map(column => column.map(chip => Number(chip.dataset.value)))
        : [splitChips(event.amount, true)];
      let group = 0;
      groups.forEach((values, column) => {
        for (let i = 0; i < values.length; i += 7) {
          const batch = values.slice(i, i + 7);
          const landing = arrivals[column]?.slice(i, i + 7) ?? [];
          const first = visibleRect(landing[0] ?? null);
          const target = payout ? stackPoint : settled ? pot : first ? point(first) : betPoint;
          const start = delay + group++ * 120;
          const duration = pushPile(felt, origin, target, batch, start, payout);
          for (const chip of landing) {
            chip.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: duration * .1, delay: start + duration * .9, fill: 'backwards',
            });
          }
        }
      });
    });
  }, [events, enabled, lang, hand, street, finished]);
}
