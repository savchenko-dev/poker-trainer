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
  felt.querySelectorAll<HTMLElement>('.stackAmount[data-count],.tvVictory[data-live],.dealerChip[data-moving]').forEach(part => {
    delete part.dataset.count;
    delete part.dataset.live;
    delete part.dataset.moving;
  });
  felt.querySelectorAll('.betChips i,.stackAmount,.dealerChip,.tvVictory').forEach(part => part.getAnimations().forEach(animation => animation.cancel()));
  felt.querySelectorAll('.seat').forEach(seat => {
    seat.getAnimations().filter(animation => animation.id === 'allin').forEach(animation => animation.cancel());
  });
  felt.querySelectorAll('.flight,.chipPacket,.tvConfetti').forEach(element => {
    element.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    element.remove();
  });
}

function countStack(stack: HTMLElement, amount: number, delay: number) {
  const end = Number(stack.dataset.stack);
  const start = Math.max(0, end - amount);
  stack.dataset.count = String(start);
  const clock = stack.animate([], { duration: 930, delay, easing: 'cubic-bezier(.19,.62,.31,1)' });
  clock.oncancel = clock.onfinish = () => { delete stack.dataset.count; };
  const update = () => {
    if (!stack.isConnected || clock.playState !== 'running') return;
    const progress = clock.effect?.getComputedTiming().progress;
    if (typeof progress === 'number') stack.dataset.count = String(Math.round(start + (end - start) * progress));
    requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
}

function celebrate(felt: HTMLElement) {
  const prize = felt.querySelector<HTMLElement>('.tvVictory');
  if (!prize) return;
  prize.dataset.live = 'true';
  const confetti = document.createElement('span');
  const clock = prize.animate([], { duration: 2900 });
  clock.oncancel = clock.onfinish = () => {
    delete prize.dataset.live;
    confetti.remove();
  };
  if (prize.dataset.bigPot !== 'true') return;
  confetti.className = 'tvConfetti';
  confetti.setAttribute('aria-hidden', 'true');
  felt.append(confetti);
  for (let i = 0; i < 36; i++) {
    const shard = document.createElement('i');
    const direction = i % 2 ? 1 : -1;
    const span = felt.clientWidth * (.23 + i % 9 * .028) * direction;
    const rise = felt.clientHeight * (.32 + i % 7 * .035);
    shard.dataset.tone = String(i % 4);
    confetti.append(shard);
    shard.animate([
      { transform: 'translate(0,0) scale(.1)', opacity: 0 },
      { transform: `translate(${span * .66}px,${-rise}px) rotate(${direction * 170}deg)`, opacity: 1, offset: .36 },
      { transform: `translate(${span}px,${felt.clientHeight * .42}px) rotate(${direction * 570}deg)`, opacity: 0 },
    ], { duration: 1950 + i % 5 * 130, delay: i % 7 * 31, fill: 'backwards', easing: 'cubic-bezier(.18,.57,.53,1)' });
  }
}

export function useTableMotion(events: Action[] | undefined, enabled: boolean,
  { tv, room, hand, street, finished }: { tv?: boolean; room?: string; hand?: number; street?: number; finished?: boolean } = {}) {
  const { lang } = useLang();
  const last = useRef<number | undefined>(undefined);
  const round = useRef<{ tv: typeof tv; room: typeof room; hand: typeof hand; street: typeof street; finished: typeof finished }>(undefined);
  const dealerPosition = useRef<{ seat: string; rect: DOMRect }>(undefined);
  const piles = useRef(new Map<string, { stack: DOMRect | undefined; bet: DOMRect | undefined; amount: number }>());
  useLayoutEffect(() => {
    const resize = () => {
      piles.current.clear();
      dealerPosition.current = undefined;
      settleChips();
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = events?.at(-1)?.id ?? (events ? 0 : undefined);
    const previousRound = round.current;
    round.current = { tv, room, hand, street, finished };
    const felt = document.querySelector<HTMLElement>('.club .felt:not([inert])');
    const previousPiles = piles.current;
    piles.current = new Map(Array.from(felt?.querySelectorAll('.seat') ?? [], seat => {
      const bet = seat.querySelector<HTMLElement>('.betChips');
      return [seat.id, {
        stack: visibleRect(seat.querySelector('.towers > span:first-child i:last-child')),
        bet: visibleRect(bet), amount: Number(bet?.dataset.total ?? 0),
      }];
    }));
    if (!felt) return settleChips();
    if (previousRound && (room !== previousRound.room || hand !== previousRound.hand || tv !== previousRound.tv)) settleChips();
    const potRect = visibleRect(felt.querySelector(tv ? '.tvPot' : '.pot'));
    const marker = felt.querySelector<HTMLElement>('.dealerChip');
    const markerRect = visibleRect(marker);
    const dealerSeat = marker?.closest('.seat')?.id;
    const oldDealer = dealerPosition.current;
    dealerPosition.current = markerRect && dealerSeat ? { seat: dealerSeat, rect: markerRect } : undefined;
    if (!enabled) return settleChips();
    if (!events || previous === undefined || room !== previousRound?.room || tv !== previousRound?.tv) return;
    if (marker && markerRect && oldDealer && dealerSeat !== oldDealer.seat) {
      const x = oldDealer.rect.x - markerRect.x, y = oldDealer.rect.y - markerRect.y;
      marker.dataset.moving = 'true';
      const flight = marker.animate([
        { transform: `translate(${x}px,${y}px)` },
        { transform: `translate(${x * .35}px,${y * .35 - 20}px) scale(1.11)`, offset: .58 },
        { transform: 'none' },
      ], { duration: 650, easing: 'cubic-bezier(.23,.66,.28,1)' });
      flight.oncancel = flight.onfinish = () => { delete marker.dataset.moving; };
    }
    const table = felt.getBoundingClientRect();
    const cx = felt.clientWidth / 2, cy = felt.clientHeight / 2;
    const point = (rect: DOMRect) => ({
      x: rect.x + rect.width / 2 - table.x - felt.clientLeft,
      y: rect.y + rect.height / 2 - table.y - felt.clientTop,
    });
    const pot = potRect ? point(potRect) : { x: cx, y: cy };
    const collect = potRect && previousRound && previousRound.hand === hand &&
      (previousRound.street !== street || (!previousRound.finished && finished));
    let chipsSettledAt = 0;
    if (collect) {
      for (const { bet, amount } of previousPiles.values()) {
        if (!bet || !amount) continue;
        const values = splitChips(amount, true);
        for (let i = 0; i < values.length; i += 7) {
          const delay = i * 14;
          const duration = pushPile(felt, point(bet), pot, values.slice(i, i + 7), delay, true);
          chipsSettledAt = Math.max(chipsSettledAt, delay + duration);
        }
      }
    }
    const at = (a: number, b: number, scale: number) => `translate(${a}px,${b}px) translate(-50%,-50%) scale(${scale})`;
    const pending = events.filter(e => e.id > previous && (hand === undefined || e.hand === hand)).slice(-8);
    if (tv && potRect && pending.some(event => event.kind === 'win')) celebrate(felt);
    pending.forEach((event, index) => {
      const source = document.getElementById('seat' + event.from);
      if (!source) return;
      const { x, y } = point(source.getBoundingClientRect());
      const payout = event.kind === 'win';
      const payoutDelay = tv ? collect ? 820 : 0 : chipsSettledAt;
      const delay = index * 240 + (payout ? payoutDelay : 0);
      if (!tv && event.kind === 'allin') {
        if (!finished) {
          const spark = source.animate([
            { boxShadow: '0 0 0 2px #ffc39e,0 0 30px #ff7849c9,inset 0 0 17px #e9924c65', offset: .22 },
            { boxShadow: '0 0 0 1px #ea8845,0 0 16px #f469435c', offset: .58 },
          ], { duration: 960, delay, easing: 'ease-out' });
          spark.id = 'allin';
        }
      } else if (!tv || !potRect || !payout) {
        const featured = tv && ['raise', 'call', 'fold'].includes(event.kind);
        const badge = document.createElement('span');
        badge.className = 'flight ' + event.kind + (featured ? ' tvMove' : '');
        badge.textContent = describe(event, lang);
        badge.setAttribute('aria-hidden', 'true');
        felt.append(badge);
        const travel = featured ? .34 : .55;
        const tx = x + (cx - x) * travel, ty = y + (cy - y) * travel;
        badge.animate([
          { transform: at(x,y,.4), opacity: 0 },
          { transform: at(tx,ty,1.15), opacity: 1, offset: .26 },
          { transform: at(tx,ty,1), opacity: 1, offset: .8 },
          { transform: at(tx,ty-15,.9), opacity: 0 },
        ], { duration: featured ? 1830 : 1550, delay }).onfinish = () => badge.remove();
      }
      if (!event.amount || event.kind === 'credit') return;
      const balance = payout && potRect ? source.querySelector<HTMLElement>('.stackAmount') : undefined;
      const current = piles.current.get(source.id);
      const old = previousPiles.get(source.id);
      const stack = (payout ? current?.stack : old?.stack) ?? current?.stack ?? old?.stack ?? visibleRect(source.querySelector('.balance'));
      const bet = current?.bet ?? old?.bet ?? visibleRect(source.querySelector('.wager'));
      const stackPoint = stack ? point(stack) : { x, y };
      const betPoint = bet ? point(bet) : { x: x + (cx - x) * .32, y: y + (cy - y) * .32 };
      const origin = payout ? pot : stackPoint;
      const settled = potRect && !payout && (finished || event.street < (street ?? 0));
      const arrivals = Array.from(source.querySelectorAll('.betChips > span'), column =>
        Array.from(column.querySelectorAll<HTMLElement>('i[data-action="' + event.id + '"]'))
      ).filter(column => column.length);
      const groups = arrivals.length ? arrivals.map(column => column.map(chip => Number(chip.dataset.value)))
        : [splitChips(event.amount, true)];
      let group = 0;
      let landedAt = delay;
      groups.forEach((values, column) => {
        for (let i = 0; i < values.length; i += 7) {
          const batch = values.slice(i, i + 7);
          const landing = arrivals[column]?.slice(i, i + 7) ?? [];
          const first = visibleRect(landing[0] ?? null);
          const target = payout ? stackPoint : settled ? pot : first ? point(first) : betPoint;
          const start = delay + group++ * 120;
          const duration = pushPile(felt, origin, target, batch, start, payout);
          landedAt = Math.max(landedAt, start + duration);
          for (const chip of landing) {
            chip.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: duration * .1, delay: start + duration * .9, fill: 'backwards',
            });
          }
        }
      });
      if (settled) chipsSettledAt = Math.max(chipsSettledAt, landedAt);
      if (balance) countStack(balance, event.amount, tv ? delay + 550 : landedAt);
    });
  }, [events, enabled, lang, tv, room, hand, street, finished]);
}
