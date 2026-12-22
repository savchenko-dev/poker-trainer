import { useLayoutEffect, useRef } from 'react';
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
  sb: 'SB', bb: 'BB', check: 'Чек', call: 'Колл', bet: 'Ставка', raise: 'Рейз',
  fold: 'Пас', allin: 'Олл-ин', credit: 'Пополнение', win: 'Выигрыш',
};

export function describe(event: Action) {
  const { kind, amount, total } = event;
  if (kind === 'win') return '♛ +' + amount;
  if (kind === 'raise') return 'Рейз до ' + total;
  if (kind === 'allin') return 'Олл-ин ' + total;
  return actionLabels[kind] + (amount ? ' ' + amount : '');
}

export function Chips({ stack }: { stack: number }) {
  if (!stack) return null;
  const count = Math.min(24, Math.ceil(stack / 100));
  return <span className="towers" aria-hidden="true">
    {[0, 8, 16].filter(n => n < count).map(n => <span key={n}>
      {Array.from({ length: Math.min(8, count - n) }, (_, i) => <i key={i} />)}
    </span>)}
  </span>;
}

export function ActionHistory({ events }: { events: Action[] }) {
  return <div className="history actions" role="log">
    {!events.length && <p>Здесь появятся ставки и ходы игроков.</p>}
    {events.toReversed().map(e => <div key={e.id}>
      <small>№{e.hand} · {['Префлоп', '', '', 'Флоп', 'Тёрн', 'Ривер'][e.street]}</small>
      <b>{e.name}</b> · {describe(e)}
      {e.kind === 'win' && <small>{e.cards?.length ? currentHand(e.cards.slice(0, 2), e.cards.slice(2)).title : 'Без вскрытия'}</small>}
      {e.amount > 0 && e.total !== e.amount && !['win', 'credit'].includes(e.kind) &&
        <span> (+{e.amount}, всего {e.total})</span>}
    </div>)}
  </div>;
}

export function useTableMotion(events: Action[] | undefined, enabled: boolean) {
  const last = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = events?.at(-1)?.id ?? (events ? 0 : undefined);
    const felt = document.querySelector<HTMLElement>('.club .felt');
    if (!felt || !events || previous === undefined || !enabled) return;
    const table = felt.getBoundingClientRect();
    const cx = felt.clientWidth / 2, cy = felt.clientHeight / 2;
    events.filter(e => e.id > previous).slice(-8).forEach((event, index) => {
      const source = document.getElementById('seat' + event.from);
      if (!source) return;
      const seat = source.getBoundingClientRect();
      const x = seat.x + seat.width/2 - table.x - felt.clientLeft;
      const y = seat.y + seat.height/2 - table.y - felt.clientTop;
      const delay = index * 240;
      const badge = document.createElement('span');
      badge.className = 'flight ' + event.kind;
      badge.textContent = describe(event);
      felt.append(badge);
      const at = (a: number, b: number, scale: number) => `translate(${a}px,${b}px) translate(-50%,-50%) scale(${scale})`;
      const tx = x + (cx-x)*.55, ty = y + (cy-y)*.55;
      badge.animate([
        { transform: at(x,y,.4), opacity: 0 },
        { transform: at(tx,ty,1.15), opacity: 1, offset: .26 },
        { transform: at(tx,ty,1), opacity: 1, offset: .8 },
        { transform: at(tx,ty-15,.9), opacity: 0 },
      ], { duration: 1550, delay }).onfinish = () => badge.remove();
      if (!event.amount || event.kind === 'credit') return;
      const pile = source.querySelector('.wager')?.getBoundingClientRect();
      const landingX = pile ? pile.x + pile.width / 2 - table.x - felt.clientLeft : cx;
      const landingY = pile ? pile.y + pile.height / 2 - table.y - felt.clientTop : cy - 36;
      for (let i = 0; i < 3; i++) {
        const chip = document.createElement('i');
        chip.className = 'flyingChip';
        felt.append(chip);
        const path = [at(x,y,1), at(landingX+(i-1)*7,landingY,.82)];
        chip.animate({ transform: event.kind === 'win' ? path.reverse() : path, opacity: [1,1,1,0] },
          { duration: 670, easing: 'ease-out', delay: delay+i*90 }).onfinish = () => chip.remove();
      }
    });
  }, [events, enabled]);
}
