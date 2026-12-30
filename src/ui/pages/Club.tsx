import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { z } from 'zod';
import { useLang, type Lang } from '../../i18n/LanguageContext';
import { clubError, clubText } from '../../i18n/club';
import { formatCard, parseCard } from '../../engine/cards';
import type { RunoutOdds, RunoutOddsInput } from '../../engine/runoutOdds';
import { PlayingCard } from '../components/PlayingCard';
import { cardLabel, currentHand, HandGuide } from './ClubHands';
import { actionLabels, actionSchema, ActionHistory, Chips, describe, useTableMotion } from './ClubActions';
import { ClubAudio, readClubMute } from './clubAudio';
import './club.css';

const num = z.number(), str = z.string();
const tournamentPlan = z.object({
  durationMinutes: num, startingStack: num,
  levels: z.object({ afterSeconds: num, smallBlind: num, bigBlind: num }).array().min(2),
});
const range = z.object({ min: num, max: num });
const tournamentPreview = z.object({
  plan: tournamentPlan.optional(),
  limits: z.object({ durationMinutes: range, startingStack: range }),
});
type TournamentPlan = z.infer<typeof tournamentPlan>;
const eveningStats = z.object({
  hands: num,
  recordPot: z.object({ amount: num, hand: num }).nullable(),
  bestHand: z.object({ id: num, name: str, hand: num, cards: str.array().length(5) }).nullable(),
  bestStreak: z.object({ id: num, name: str, count: num }).nullable(),
  standings: z.object({ id: num, name: str, rank: num, stack: num, net: num.nullable(), wins: num }).array(),
});
const table = z.object({
  room: str, me: num.nullable(), version: num, hand: num, dealer: num, turn: num, seconds: num,
  rabbit: str.array().default([]), canRabbit: z.boolean().default(false),
  showdown: z.boolean().optional(),
  winners: z.object({ id: num, name: str, amount: num, cards: str.array() }).array(),
  mode: z.enum(['cash', 'tournament']).optional(), champion: str.nullish(), bigBlind: num.default(10),
  host: num, sb: num, bb: num, events: actionSchema.array(),
  pot: num, pots: num.array().default([]), refund: num.default(0), board: str.array(), call: num, min: num, max: num, result: str,
  players: z.object({ id: num, name: str, stack: num, bet: num, sittingOut: z.boolean().default(false), spectator: z.boolean().default(false), away: z.boolean().default(false), shown: num, folded: z.boolean(), cards: str.array() }).array(),
  messages: z.object({ id: num, from: num, name: str, text: str, target: num.optional() }).array(),
  throwables: str.array().default(['🍅', '❄️']),
  canWatch: z.boolean().optional(),
  runout: z.object({ contenders: num.array().array() }).nullish(),
  stats: eveningStats.optional(),
  tournamentPlan: tournamentPlan.extend({
    startedAt: num.nullable(), level: num, next: z.object({ level: num, seconds: num }).nullable(),
  }).optional(),
});
type Game = z.infer<typeof table>;
type Message = Game['messages'][number];
const response = z.union([table, z.object({ error: str })]);
const faces = ['🦊', '🐼', '🐸', '🐯', '🐙', '🐨'];
const reactions = ['😂', '😎', '🤔', '🤯', '🔥', '😭', '❤️'];
const throwables = [
  { emoji: '🍅', label: 'Помидор', kind: 'sauce', cue: 'tomato' },
  { emoji: '❄️', label: 'Снежок', kind: 'ice', cue: 'snow' },
  { emoji: '💖', label: 'Сердечко', kind: 'heart', cue: 'reaction' },
  { emoji: '💋', label: 'Поцелуйчик', kind: 'kiss', cue: 'reaction' },
] as const;
type Throwable = (typeof throwables)[number];
const throwDuration = 990;
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
const seatKey = (room: string, name: string) => 'seat:' + room + ':' + name.trim().toLowerCase();
const pokerUrl = (release?: string) => release ? '/api/poker/' + release : '/api/poker';

function playTableSounds(audio: ClubAudio, previous: Game, next: Game) {
  const dealt = next.hand > previous.hand || next.board.length > previous.board.length ||
    next.rabbit.length > previous.rabbit.length;
  if (dealt) audio.play('deal');

  const lastEvent = previous.events.at(-1)?.id ?? 0;
  const events = next.events.filter(event => event.id > lastEvent).slice(-3);
  let delay = dealt ? 0.18 : 0;
  let won = false;
  for (const { kind } of events) {
    if (kind === 'win') {
      if (won) continue;
      won = true;
      audio.play('win', delay);
    } else if (kind === 'sb' || kind === 'bb') {
      continue;
    } else {
      const cue = kind === 'check' || kind === 'fold' || kind === 'allin' ? kind : 'chips';
      audio.play(cue, delay);
    }
    delay += 0.16;
  }
  if (next.turn === next.me && (previous.turn !== next.turn || dealt)) audio.play('turn', delay);
}

function Cards({ cards, shown = 0, rabbit = [], best, boardSlots = 0 }: {
  cards: string[]; shown?: number; rabbit?: string[]; best?: ReadonlySet<string>; boardSlots?: number;
}) {
  return <div className="cards">{[...cards, ...rabbit].map((code, i) => {
    const card = parseCard(code);
    return <span key={i + code} className="piece" data-rabbit={i >= cards.length ? i - cards.length + 1 : undefined}
      data-shown={Boolean(shown & (1 << i))} data-face-up={Boolean(card)}
      data-best={card && i < cards.length ? best?.has(formatCard(card)) : undefined}>
      {card ? <PlayingCard card={card} size="sm" /> : <i />}
    </span>;
  })}{Array.from({ length: Math.max(0, boardSlots - cards.length - rabbit.length) }, (_, i) =>
    <span key={'slot' + i} className="boardSlot" aria-hidden="true" />)}</div>;
}

type TvDisplay = 'normal' | 'fullscreen' | 'tab';

function useTvPresentation(tv: boolean, ready: boolean, panelOpen: boolean) {
  const [display, setDisplay] = useState<TvDisplay>(() => tv && document.fullscreenElement ? 'fullscreen' : 'normal');
  const [idle, setIdle] = useState(false);
  const [pending, setPending] = useState(false);
  const [tabNotice, setTabNotice] = useState(false);
  const hidden = useRef(false);
  const root = useRef<HTMLElement>(null);
  const escapeTab = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && display === 'tab' && !panelOpen) setDisplay('normal');
  });
  useEffect(() => {
    if (!tv || !ready) return;
    let timer: number | undefined;
    const resetTimer = () => {
      clearTimeout(timer);
      if (panelOpen) return;
      timer = window.setTimeout(() => {
        const focus = document.activeElement;
        if (focus?.matches(':focus-visible') && root.current?.contains(focus)) return;
        hidden.current = true;
        setIdle(true);
      }, 8000);
    };
    const wake = () => {
      if (hidden.current) {
        hidden.current = false;
        setIdle(false);
      }
      resetTimer();
    };
    const keydown = (event: KeyboardEvent) => {
      if (hidden.current) flushSync(wake);
      else wake();
      escapeTab(event);
    };
    const fullscreenChange = () => {
      setDisplay(document.fullscreenElement ? 'fullscreen' : 'normal');
      wake();
    };
    const activity = ['pointermove', 'pointerdown', 'wheel', 'focusin', 'focusout'];
    activity.forEach(event => window.addEventListener(event, wake, { passive: true }));
    window.addEventListener('keydown', keydown, true);
    document.addEventListener('fullscreenchange', fullscreenChange);
    document.addEventListener('visibilitychange', wake);
    resetTimer();
    return () => {
      clearTimeout(timer);
      activity.forEach(event => window.removeEventListener(event, wake));
      window.removeEventListener('keydown', keydown, true);
      document.removeEventListener('fullscreenchange', fullscreenChange);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [tv, ready, panelOpen]);
  useEffect(() => {
    if (display !== 'tab') return;
    const timer = window.setTimeout(() => setTabNotice(false), 6500);
    return () => clearTimeout(timer);
  }, [display]);

  const toggle = async () => {
    if (pending) return;
    if (display === 'tab') {
      setDisplay('normal');
      return;
    }
    const enterTab = () => {
      setDisplay('tab');
      setTabNotice(true);
    };
    setPending(true);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen();
      else enterTab();
    } catch {
      if (!document.fullscreenElement) enterTab();
    } finally {
      setPending(false);
    }
  };
  return { root, display, toggle, idle: tv && ready && idle && !panelOpen, tabNotice: display === 'tab' && tabNotice && !idle };
}

function TvFullscreen({ display, toggle }: { display: TvDisplay; toggle: () => void }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const label = t(display === 'tab' ? 'Выйти из режима показа' : display === 'fullscreen' ? 'Выйти из полноэкранного режима' : 'На весь экран');
  return <button className="tvFullscreen" type="button" title={label} aria-label={label} onClick={toggle}>
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={display !== 'normal' ? 'M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5' : 'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5'} />
    </svg><span>{display === 'normal' ? label : t('Выйти из показа')}</span>
  </button>;
}

function TvJoinDialog({ url, close }: { url: string; close: () => void }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<'ready' | 'copied' | 'select'>('ready');
  useLayoutEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);
  return <dialog ref={dialog} className="tvJoinDialog" aria-labelledby="tvJoinTitle" onCancel={event => {
    event.preventDefault();
    close();
  }}>
    <div className="panelTop tvJoinHeading">
      <h2 id="tvJoinTitle">{t('Присоединиться к столу')}</h2>
      <button type="button" className="closeGuide" aria-label={t('Закрыть')} onClick={close} />
    </div>
    <div className="panelBody tvJoinBody">
      <div className="tvJoinCode"><QRCodeSVG value={url} size={512} level="M" marginSize={4}
        bgColor="#ffffff" fgColor="#091612" title={t('QR-код для входа за стол')} /></div>
      <div className="tvJoinInstructions">
        <p>{t('Наведите камеру телефона на QR-код, затем выберите имя.')}</p>
        <input ref={field} readOnly aria-label={t('Ссылка на стол')} value={url} onFocus={event => event.currentTarget.select()} />
        <button type="button" className="gold" onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopy('copied');
          } catch {
            field.current?.focus();
            field.current?.select();
            setCopy('select');
          }
        }}>{t('Скопировать ссылку')}</button>
        <output role="status">{copy === 'copied' ? t('Скопировано ✓') : copy === 'select' ? t('Скопируйте выделенную ссылку.') : ''}</output>
      </div>
    </div>
  </dialog>;
}

function RoundResults({ game }: { game: Game }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const { board, winners } = game;
  return <div className="payouts" role="status">
    <div className="total"><span>{t('Разыграно')}</span><b>{winners.reduce((sum, w) => sum + w.amount, 0)} ♦</b></div>
    {winners.map(w => {
      const winning = currentHand(w.cards, board, lang);
      const seat = game.players.find(p => p.id === w.id);
      const shown = w.cards.length ? w.cards : seat?.cards.filter((_, i) => seat.shown & (1 << i)) ?? [];
      return <div key={w.id} className="winner">
        <div className="winnerHead">
          <strong>{w.name}</strong>
          <span>{t('Получено')}<b>{w.amount} ♦</b></span>
        </div>
        <b>{winning.title || t('Победа без вскрытия')}</b>
        {winning.best.length > 0 && <Cards cards={winning.best} />}
        {shown.length > 0 && <div className="publicCards">{t('На руках ')}<b>{shown.map(cardLabel).join(' ')}</b></div>}
      </div>;
    })}
    {board.length > 0 && <div className="publicCards">{t('На столе ')}<b>{board.map(cardLabel).join(' ')}</b></div>}
  </div>;
}

function animate({ from, name, target, text }: Message, motionEnabled: boolean, lang: Lang) {
  const t = clubText(lang);
  const source = document.getElementById('seat' + from);
  const recipient = target === undefined ? source : document.getElementById('seat' + target);
  const end = recipient?.getBoundingClientRect();
  if (!end || (target === undefined && !reactions.includes(text))) return;
  let u = end.x + end.width / 2, v = end.y + end.height / 2;
  const at = (a: number, b: number, scale = 1, angle = 0) =>
    `translate(${a}px,${b}px) rotate(${angle}deg) scale(${scale})`;
  const kind = target === undefined ? 'sauce' : throwables.find(item => item.emoji === text)?.kind ?? 'sauce';
  const snow = kind === 'ice';
  const affectionate = kind === 'heart' || kind === 'kiss';
  function pop(label: string, frames: string[], duration: number, delay = 0, style = '') {
    const node = document.createElement('span');
    node.className = `toss ${kind} ${style}`;
    node.setAttribute('aria-hidden', 'true');
    node.textContent = label;
    (style === 'fountain' ? source?.parentElement : document.body)?.append(node);
    const motion = node.animate({ transform: frames, opacity: style === 'ball' ? [1, 1] : [1, 1, 1, 1, 0] }, { duration, delay });
    motion.onfinish = () => node.remove();
    return motion.finished;
  }
  if (target === undefined) {
    const felt = source?.parentElement, face = source?.querySelector('.avatar, .identity')?.getBoundingClientRect();
    if (!felt || !face) return;
    const rect = felt.getBoundingClientRect();
    const x = face.x + face.width/2 - rect.x - felt.clientLeft;
    const y = face.y + face.height/2 - rect.y - felt.clientTop;
    if (!motionEnabled) return void pop(text, [at(x,y), at(x,y)], 800, 0, 'fountain');
    for (let i = 0; i < 11; i++) {
      const angle = Math.atan2(felt.clientHeight/2 - y, felt.clientWidth/2 - x) + (i*7%11-5)*.11;
      const length = Math.min(220, felt.clientHeight*.53) * (.72 + i%4*.09);
      const path = Array.from({ length: 17 }, (_, j) => {
        const t = j/16, r = length*t*(3 - 2.35*t);
        return at(x + Math.cos(angle)*r, y + Math.sin(angle)*r, .25 + (.65 + i%3*.2)*Math.sin(Math.PI*t), (i-5)*t*10);
      });
      pop(text, path, 950 + i%4*95, i*48, 'fountain');
    }
  } else if (!motionEnabled) pop(text, [at(u,v), at(u,v)], 800);
  else {
    const start = source?.getBoundingClientRect();
    let x = start ? start.x + start.width / 2 : 70;
    let y = start ? start.y + start.height / 2 : v;
    if (Math.min(y,v) < 48 || Math.max(y,v) > innerHeight - 48) {
      x = 70;
      u = innerWidth - 70;
      y = v = innerHeight * .42;
      pop(name, [at(x,y+48), at(x,y+48)], 1750, 0, 'tag');
      pop(recipient?.querySelector('strong')?.textContent ?? '', [at(u,v+48), at(u,v+48)], 1750, 0, 'tag');
    } else if (!start) {
      x = u < innerWidth / 2 ? innerWidth - 70 : 70;
      pop(name, [at(x,y+48), at(x,y+48)], 1750, 0, 'tag');
    }
    const arc = Array.from({ length: 19 }, (_, i) => {
      const t = i / 18, lift = 4 * t * (1 - t);
      return at(x + (u-x)*t + (x < innerWidth/2 ? 40 : -40)*lift, y + (v-y)*t - Math.min(110, y-35, v-35)*lift,
        .8 + .65*lift, affectionate ? 22 * Math.sin(Math.PI * 2 * t) : (u > x ? 1 : -1)*540*t);
    });
    const sparkle = kind === 'heart' ? '♥' : '✦';
    arc.forEach((point, i) => {
      const particle = affectionate ? (i % 3 === 0 ? sparkle : '·') : '●';
      pop(particle, [point, point], 1600 - i * 55, i * 55, 'trail');
    });
    pop(snow ? '' : text, arc, throwDuration, 0, 'ball').then(() => {
      const bounce = affectionate
        ? ['none', 'translateY(-5px) scale(1.16)', 'scale(1.05)', 'none']
        : ['none', 'translateY(-9px) rotate(-8deg)', 'rotate(5deg)', 'none'];
      recipient?.querySelector('strong')?.animate({ transform: bounce }, 360);
      if (affectionate) {
        pop('', [at(u,v,.35), at(u,v,1.3), at(u,v,2)], 660, 0, 'halo');
        for (let i = 0; i < 9; i++) {
          const angle = i * Math.PI * 2 / 9;
          const dx = Math.cos(angle) * (i % 2 ? 49 : 68);
          const dy = Math.sin(angle) * 40 - 18;
          pop(i % 3 === 0 ? text : i % 2 ? '✦' : '♥',
            [at(u,v,.28), at(u+dx*.6,v+dy*.6,.9,dx/3), at(u+dx,v+dy-23,.5,dx/2)], 740 + (i % 3) * 75, i * 22, 'drop');
        }
        pop(kind === 'kiss' ? t('ЧМОК!') : '♥', [at(u,v,.35), at(u,v-27,1.25,-8), at(u,v-56,.95,6)], 950, 0, 'impact');
        return;
      }
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, radius = i % 2 ? 55 : 87;
        const dx = radius * Math.cos(a), dy = radius * Math.sin(a);
        pop(snow ? '❄' : '●', [at(u,v,.3), at(u+dx*.7,v+dy*.7,1,90), at(u+dx,v+dy+25,.4,210)], 530+i*17, 0, 'drop');
      }
      pop(snow ? t('БРРР!') : t('ШМЯК!'), [at(u,v,.3), at(u,v-20,1.25,-12), at(u,v-30,1,-7), at(u,v-54,.9,-10)], 850, 0, 'impact');
    });
  }
}

const speechObstacles = '.seat, .seat .cards, .seat .avatar, .seat .towers, .seat .positions, button.seat .shotClock, .seat small, .felt > .cards, .felt > .pot, .felt > img, .felt > b, .tvCenter, .rabbitResult, .chipPacket, .chipLift';

function positionSpeech(arena: HTMLElement) {
  const bounds = arena.getBoundingClientRect();
  const gap = bounds.height < 335 ? 9 : 12;
  const obstacles = Array.from(arena.querySelectorAll(speechObstacles), part => part.getBoundingClientRect())
    .filter(rect => rect.width && rect.height);
  const chat = arena.closest('.room')?.querySelector('aside[data-open=true]');
  if (chat) obstacles.push(chat.getBoundingClientRect());
  const placed = new Set<number>();
  const bubbles = Array.from(arena.querySelectorAll<HTMLElement>('.speechBubble'))
    .sort((a, b) => Number(b.dataset.placed === 'true') - Number(a.dataset.placed === 'true') ||
      Number(a.dataset.message) - Number(b.dataset.message));
  for (const bubble of bubbles) {
    const seat = bubble.parentElement;
    if (!seat) continue;
    const rect = seat.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2, centerY = rect.top + rect.height / 2;
    const choose = (maxDistance: number) => {
      const w = bubble.offsetWidth, h = bubble.offsetHeight;
      if (w + gap * 2 > bounds.width || h + gap * 2 > bounds.height) return;
      const xs = new Set([centerX - w / 2, rect.left, rect.right - w, bounds.left + gap, bounds.right - w - gap]);
      const ys = new Set([centerY - h / 2, rect.top, rect.bottom - h, bounds.top + gap, bounds.bottom - h - gap]);
      for (const item of obstacles) {
        if (item.right < rect.left - maxDistance - w || item.left > rect.right + maxDistance + w ||
          item.bottom < rect.top - maxDistance - h || item.top > rect.bottom + maxDistance + h) continue;
        xs.add(item.left - w - gap);
        xs.add(item.right + gap);
        ys.add(item.top - h - gap);
        ys.add(item.bottom + gap);
      }
      let best: DOMRect | undefined;
      let score = Infinity;
      for (const left of xs) for (const top of ys) {
        const candidate = new DOMRect(
          Math.max(bounds.left + gap, Math.min(left, bounds.right - w - gap)),
          Math.max(bounds.top + gap, Math.min(top, bounds.bottom - h - gap)), w, h);
        const distance = Math.hypot(Math.max(rect.left - candidate.right, candidate.left - rect.right, 0),
          Math.max(rect.top - candidate.bottom, candidate.top - rect.bottom, 0));
        if (distance > maxDistance || obstacles.some(item =>
          candidate.right + gap > item.left && candidate.left - gap < item.right &&
          candidate.bottom + gap > item.top && candidate.top - gap < item.bottom)) continue;
        const centerDistance = Math.hypot(candidate.left + w / 2 - centerX, candidate.top + h / 2 - centerY);
        if (centerDistance < score) {
          best = candidate;
          score = centerDistance;
        }
      }
      return best;
    };
    bubble.style.visibility = 'hidden';
    delete bubble.dataset.placed;
    let best: DOMRect | undefined;
    for (const displaced of [false, true]) {
      bubble.dataset.displaced = String(displaced);
      for (const size of ['full', 'compact', 'tiny']) {
        bubble.dataset.size = size;
        best = choose(displaced ? Math.min(150, bounds.width * .42) : 44);
        if (best) break;
      }
      if (best) break;
    }
    if (!best) continue;
    bubble.style.left = `${best.left - rect.left - seat.clientLeft}px`;
    bubble.style.top = `${best.top - rect.top - seat.clientTop}px`;
    const dx = centerX - (best.left + best.width / 2), dy = centerY - (best.top + best.height / 2);
    const vertical = Math.abs(dy) / best.height > Math.abs(dx) / best.width;
    const direction = Math.sign(vertical ? dy : dx);
    bubble.dataset.tail = vertical ? (direction > 0 ? 'bottom' : 'top') : (direction > 0 ? 'right' : 'left');
    const offset = vertical ? centerX - best.left : centerY - best.top;
    const edge = vertical ? best.width : best.height;
    const inset = Math.min(18, edge / 2);
    const base = Math.max(inset, Math.min(offset, edge - inset));
    const distance = vertical ? Math.abs(dy) - best.height / 2 : Math.abs(dx) - best.width / 2;
    const skew = Math.atan2(offset - base, distance);
    bubble.style.setProperty('--tail-offset', `${base}px`);
    bubble.style.setProperty('--tail-skew', `${direction * Math.max(-0.75, Math.min(skew, 0.75))}rad`);
    bubble.style.visibility = 'visible';
    bubble.dataset.placed = 'true';
    obstacles.push(best);
    placed.add(Number(bubble.dataset.message));
  }
  return placed;
}

function useRunoutOdds(game: Game | undefined) {
  const handKey = game?.runout ? `${game.room}/${game.hand}` : '';
  const key = handKey ? `${handKey}/${game?.board.join('')}` : '';
  const [result, setResult] = useState<{ handKey: string; key: string; values: RunoutOdds[] }>();
  const input = useEffectEvent((): RunoutOddsInput | undefined => game?.runout ? {
    board: game.board,
    hands: game.players.filter(p => !p.folded && p.shown === 3).map(({ id, cards }) => ({ id, cards })),
    contenders: game.runout.contenders,
  } : undefined);
  useEffect(() => {
    if (!key) return;
    const request = input();
    if (!request) return;
    const worker = new Worker(new URL('../../engine/runoutOdds.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<RunoutOdds[]>) => {
      setResult({ handKey, key, values: data });
      worker.terminate();
    };
    worker.postMessage(request);
    return () => worker.terminate();
  }, [handKey, key]);
  return { values: handKey && result?.handKey === handKey ? result.values : [], pending: result?.key !== key };
}

function Runout({ game, odds }: { game: Game; odds: ReturnType<typeof useRunoutOdds> }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const { board, players, pot, refund } = game;
  const contenders = players.filter(p => !p.folded && p.shown === 3);
  const street = board.length === 5 ? t('Ривер') : board.length === 4 ? t('Тёрн') : board.length === 3 ? t('Флоп') : t('Префлоп');
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: board.length ? 1 : 0 });
  const probability = (value: number | undefined) => value === undefined || odds.pending ? '…' : `${board.length ? '' : '≈'}${percent.format(value)}`;

  return <section className="tvRunout" aria-labelledby="runoutTitle">
    <div className="runoutLayout" data-duel={contenders.length === 2}>
      <div className="runoutIntro">
        <h1 id="runoutTitle">{t('ALL IN')}</h1>
        <div className="runoutBank">{t('Банк')} <b>{(pot - refund).toLocaleString(lang)} ♦</b></div>
      </div>
      <div className="runoutBoard" data-street={board.length}>
        <div key={street} className="runoutStreet" role="status">{street}</div>
        <Cards cards={board} boardSlots={5} />
      </div>
      <div className="runoutLineup" data-count={contenders.length}>
        {contenders.map(p => {
          const chance = odds.values.find(value => value.id === p.id);
          const ownHand = p.id === game.me;
          return <div key={p.id} className="runoutContender" data-hero={ownHand || undefined}>
            <Cards cards={p.cards} />
            <div className="runoutPlayer" title={p.name}>{ownHand ? <><span>{p.name}</span><b>{t('Вы')}</b></> : p.name}</div>
            <div className="runoutWin">
              <strong>{probability(chance?.win)}</strong>
              <span>{t('Победа в банке')}</span>
            </div>
            <div className="runoutBar" aria-hidden="true"><i style={{ transform: `scaleX(${chance?.win ?? 0})` }} /></div>
            <div className="runoutSplit"><span>{t('Только делёж')}</span> <b>{probability(chance?.split)}</b></div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}

type TvWinner = Game['winners'][number] & { combo: ReturnType<typeof currentHand> };

function TvVictory({ winners, board, rabbit, bigBlind }: {
  winners: TvWinner[]; board: string[]; rabbit: string[]; bigBlind: number;
}) {
  const { lang } = useLang();
  const t = clubText(lang);
  const total = winners.reduce((sum, w) => sum + w.amount, 0);
  const multiple = winners.length > 1;
  const grouped = winners.length >= 3;
  const boardBest = grouped ? new Set(winners.flatMap(w => w.combo.best)) : undefined;
  return <div className="tvVictory" data-count={winners.length} data-grouped={grouped} data-big-pot={total >= bigBlind * 100} role="status">
    <div className="tvPot victoryKicker">{t(multiple ? 'Разыграно' : 'Победитель')}{multiple && <b>{total.toLocaleString(lang)} ♦</b>}</div>
    <div className="victoryLineup">
      {winners.map(w => <div key={w.id} className="victoryPlayer">
        <div className="victoryHeadline">
          <strong className="victoryName" title={w.name}>{w.name}</strong>
          <b className="victoryAmount">+{w.amount.toLocaleString(lang)} <span aria-hidden="true">♦</span></b>
        </div>
        <span className="victoryCombo" title={w.combo.title || undefined}>{w.combo.title || t('Победа без вскрытия')}</span>
        {!grouped && w.combo.best.length > 0 && <Cards cards={w.combo.best} best={new Set(w.combo.best)} />}
      </div>)}
    </div>
    {(grouped || !winners.some(w => w.combo.best.length) || rabbit.length > 0) && board.length + rabbit.length > 0 &&
      <div className="victoryBoard">
        {rabbit.length > 0 && <span>🐇 {t('Докрутка карт')}</span>}
        <Cards cards={board} rabbit={rabbit} best={boardBest?.size ? boardBest : undefined} />
      </div>}
  </div>;
}

function ShotClock({ seconds }: { seconds: number }) {
  return <span className="shotClock" data-urgent={seconds <= 5} aria-hidden="true">
    <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" />
      <circle cx="16" cy="16" r="13" pathLength="30" strokeDasharray={Math.min(30, seconds) + ' 30'} /></svg>
    <b>{seconds}</b>
  </span>;
}

function TvEveningStats({ stats, tournament, close }: {
  stats: z.infer<typeof eveningStats>; tournament: boolean; close: () => void;
}) {
  const { lang } = useLang();
  const t = clubText(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const { hands, recordPot, bestHand, bestStreak, standings } = stats;
  const leaders = standings.filter(p => p.rank === 1);
  const leader = leaders[0];
  const leaderNames = leaders.slice(0, 2).map(p => p.name).join(' · ') + (leaders.length > 2 ? ` +${leaders.length - 2}` : '');
  const number = new Intl.NumberFormat(lang);
  const signed = new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' });
  const handNumber = (hand: number) => t('Раздача №') + number.format(hand);
  const combo = bestHand ? currentHand(bestHand.cards, [], lang) : undefined;
  useLayoutEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);
  return <dialog ref={dialog} className="tvEveningStats" aria-labelledby="eveningTitle" onCancel={event => {
    event.preventDefault();
    close();
  }}>
    <div className="panelTop eveningHeader">
      <div>
        <h2 id="eveningTitle">{t('Статистика вечера')}</h2>
        <p>{t('Сыграно раздач')} <b>{number.format(hands)}</b></p>
      </div>
      <button type="button" className="closeGuide" aria-label={t('Закрыть')} onClick={close} />
    </div>
    <div className="panelBody eveningBody">
      {leader ? <>
        <div className="eveningMetrics">
          <div className="eveningLeader">
            <p>{t(leaders.length > 1 ? 'Лидеры вечера' : 'Лидер вечера')}</p>
            <strong title={leaders.map(p => p.name).join(' · ')}>{leaderNames}</strong>
            <b>{leader.net === null ? number.format(leader.stack) : signed.format(leader.net)} ♦</b>
            <span>{t(tournament ? 'Фишки' : 'Чистый итог')}</span>
          </div>
          <div className="eveningPot">
            <p>{t('Рекорд банка')}</p>
            <b>{recordPot ? `${number.format(recordPot.amount)} ♦` : '—'}</b>
            {recordPot && <span>{handNumber(recordPot.hand)}</span>}
          </div>
          <div className="eveningSeries">
            <p>{t('Лучшая серия побед')}</p>
            <b>{bestStreak ? `×${number.format(bestStreak.count)}` : '—'}</b>
            {bestStreak && <span title={bestStreak.name}>{bestStreak.name}</span>}
          </div>
          <div className="eveningHand">
            <p>{t('Лучшая открытая рука')}</p>
            {bestHand && combo ? <>
              <Cards cards={combo.best} />
              <strong>{combo.title}</strong>
              <span title={bestHand.name}>{bestHand.name} · {handNumber(bestHand.hand)}</span>
            </> : <span>{t('Пока без открытой комбинации')}</span>}
          </div>
        </div>
        <table className="eveningStandings" aria-label={t('Таблица вечера')}>
          <thead><tr><th scope="col">#</th><th scope="col">{t('Игрок')}</th><th scope="col">{t('Фишки')}</th>
            {!tournament && <th scope="col">{t('Чистый итог')}</th>}<th scope="col">{t('Победы')}</th></tr></thead>
          <tbody>{standings.map(p => <tr key={p.id} data-leader={p.rank === 1}>
            <td>{p.rank}</td><th scope="row" title={p.name}>{p.name}</th><td>{number.format(p.stack)}</td>
            {!tournament && <td data-positive={(p.net ?? 0) > 0}>{signed.format(p.net ?? 0)}</td>}<td>{number.format(p.wins)}</td>
          </tr>)}</tbody>
        </table>
        <p className="eveningNotes">{t('Фишки обновляются после выплат. Победы включают делёж банка. В серию идут только единоличные победы подряд.')}
          {!tournament && <> {t('Чистый итог учитывает стартовые фишки и пополнения.')}</>}</p>
      </> : <p className="eveningEmpty">{t('Статистика появится после первой раздачи')}</p>}
    </div>
  </dialog>;
}

function useTournamentPreview(enabled: boolean) {
  const [values, setValues] = useState({ durationMinutes: '60', startingStack: '1000' });
  const [limits, setLimits] = useState<z.infer<typeof tournamentPreview>['limits']>();
  const [result, setResult] = useState<{ key: string; plan?: TournamentPlan }>();
  const [attempt, setAttempt] = useState(0);
  const durationMinutes = Number(values.durationMinutes), startingStack = Number(values.startingStack);
  const key = `${durationMinutes}/${startingStack}`;
  const valid = (value: number, bounds?: z.infer<typeof range>) => Number.isSafeInteger(value) && value > 0 &&
    (!bounds || value >= bounds.min && value <= bounds.max);
  const usable = valid(durationMinutes, limits?.durationMinutes) && valid(startingStack, limits?.startingStack);
  const needLimits = !usable && !limits;
  useEffect(() => {
    if (!enabled || !usable && !needLimits) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const reply = await fetch(pokerUrl(import.meta.env.VITE_TABLE_VERSION), {
          method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'tournamentPlan', ...(usable && { durationMinutes, startingStack }) }),
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
        });
        const preview = tournamentPreview.safeParse(await reply.json());
        if (request.signal.aborted) return;
        if (preview.success) setLimits(preview.data.limits);
        if (usable) setResult({ key, plan: preview.success ? preview.data.plan : undefined });
      } catch {
        if (usable && !request.signal.aborted) setResult({ key });
      }
    }, needLimits ? 0 : 200);
    return () => { clearTimeout(timer); request.abort(); };
  }, [enabled, usable, needLimits, key, durationMinutes, startingStack, attempt]);
  const current = usable && result?.key === key ? result : undefined;
  return { values, setValues, limits, usable, plan: current?.plan, failed: Boolean(current && !current.plan), retry: () => {
    setResult(undefined);
    setAttempt(n => n + 1);
  } };
}

function blindClock(seconds: number, withHours = seconds >= 3600) {
  const time = new Date(seconds * 1000).toISOString();
  return time.slice(withHours ? 11 : 14, 19);
}

function TournamentSetup({ preview, open }: { preview: ReturnType<typeof useTournamentPreview>; open: () => void }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const { values, setValues, limits, plan, usable, failed, retry } = preview;
  const number = new Intl.NumberFormat(lang);
  return <section className="tournamentSetup" aria-label={t('Настройки турнира')}>
    <div className="tournamentInputs">
      <label>{t('Длительность, мин')}<input type="number" inputMode="numeric" step="1" required
        min={limits?.durationMinutes.min} max={limits?.durationMinutes.max} value={values.durationMinutes}
        onChange={e => setValues({ ...values, durationMinutes: e.target.value })} />
        {limits && <span className="tournamentLimit">{limits.durationMinutes.min}–{limits.durationMinutes.max}</span>}</label>
      <label>{t('Стартовый стек')}<input type="number" inputMode="numeric" step="1" required
        min={limits?.startingStack.min} max={limits?.startingStack.max} value={values.startingStack}
        onChange={e => setValues({ ...values, startingStack: e.target.value })} />
        {limits && <span className="tournamentLimit">{number.format(limits.startingStack.min)}–{number.format(limits.startingStack.max)}</span>}</label>
    </div>
    <p>{t('Длительность ориентировочная. Блайнды меняются между раздачами.')}</p>
    {plan ? <>
      <div className="tournamentPreview" aria-label={t('Предпросмотр блайндов')}>
        {plan.levels.filter((_, i) => i === 0 || i === 1 || i === plan.levels.length - 1).map(level =>
          <div key={level.afterSeconds}><span>{blindClock(level.afterSeconds, plan.durationMinutes >= 60)}</span>
            <b>{number.format(level.smallBlind)} / {number.format(level.bigBlind)}</b></div>)}
      </div>
      <button type="button" className="tournamentScheduleLink" aria-haspopup="dialog" onClick={open}>{t('Все уровни ↗')}</button>
    </> : <p className="tournamentPreviewStatus" role="status">{t(!usable ? 'Проверьте значения в полях.' : failed ? 'Не удалось рассчитать уровни.' : 'Рассчитываем уровни…')}
      {failed && <button type="button" onClick={retry}>{t('Повторить')}</button>}</p>}
  </section>;
}

function TournamentSchedule({ plan, current, upcoming, close }: {
  plan: TournamentPlan; current?: number; upcoming?: number; close: () => void;
}) {
  const { lang } = useLang();
  const t = clubText(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const number = new Intl.NumberFormat(lang);
  useLayoutEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);
  return <dialog ref={dialog} className="tournamentSchedule" aria-labelledby="tournamentScheduleTitle" onCancel={event => {
    event.preventDefault();
    close();
  }}>
    <div className="panelTop tournamentScheduleHead">
      <div><h2 id="tournamentScheduleTitle">{t('Расписание блайндов')}</h2>
        <p>{number.format(plan.durationMinutes)} {t('мин · ориентир')} · {number.format(plan.startingStack)} ♦</p></div>
      <button type="button" className="closeGuide" aria-label={t('Закрыть')} onClick={close} />
    </div>
    <div className="panelBody tournamentScheduleBody">
      <p>{t('Отсчёт начинается с первой раздачи. После последнего повышения турнир продолжается на этом уровне.')}</p>
      <table>
        <thead><tr><th scope="col">{t('Уровень')}</th><th scope="col">{t('От начала')}</th><th scope="col">{t('Блайнды')}</th></tr></thead>
        <tbody>{plan.levels.map((level, i) => <tr key={level.afterSeconds} aria-current={i === current ? 'step' : undefined} data-upcoming={i === upcoming}>
          <th scope="row">{i + 1}</th><td>{blindClock(level.afterSeconds, plan.durationMinutes >= 60)}</td><td>{number.format(level.smallBlind)} / {number.format(level.bigBlind)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </dialog>;
}

export default function Club({ tv = false }: { tv?: boolean }) {
  const { lang } = useLang();
  const t = clubText(lang);
  const { room } = useParams();
  const [mode, setMode] = useState('cash');
  const [panel, setPanel] = useState<'guide' | 'settings' | 'results' | 'chat' | 'stats' | 'join' | 'schedule' | null>(null);
  const tournamentLobby = !tv && !room && mode === 'tournament';
  const preview = useTournamentPreview(tournamentLobby);
  const navigate = useNavigate();
  const [game, setGame] = useState<Game>();
  const presentation = useTvPresentation(tv, Boolean(game), panel !== null);
  const runoutOdds = useRunoutOdds(game);
  const [speech, setSpeech] = useState<Message[]>([]);
  const speechTimers = useRef(new Map<number, number>());
  const [initialName] = useState(() => tv ? '' : localStorage.getItem('clubName') ?? '');
  const [name, setName] = useState(initialName);
  const [token, setToken] = useState(() => tv ? '' : newToken());
  const [tab] = useState(() => tv ? '' : newToken());
  const input = useRef(0), acknowledgedInput = useRef(0);
  const pendingSeat = useRef<{ key: string; token: string } | undefined>(undefined);
  const [error, setError] = useState('');
  const [restoredRoom, setRestoredRoom] = useState<string>();
  useEffect(() => {
    if (!restoredRoom) return;
    const timer = setTimeout(() => setRestoredRoom(undefined), 12_000);
    return () => clearTimeout(timer);
  }, [restoredRoom]);
  const [offline, setOffline] = useState(false);
  const [copied, setCopied] = useState<'players' | 'tv'>();
  const [draft, setDraft] = useState('');
  const [motion, setMotion] = useState(true);
  const [muted, setMuted] = useState(() => tv || readClubMute());
  const [audio] = useState(() => new ClubAudio(muted));
  useEffect(() => () => audio.close(), [audio]);
  const [large, setLarge] = useState(() => tv || localStorage.getItem('clubLarge') === 'true');
  const [hideGuide, setHideGuide] = useState(() => tv || localStorage.getItem('clubHideGuide') === 'true');
  const [history, setHistory] = useState(false);
  useTableMotion(game?.events, motion, game && { tv, room: game.room, hand: game.hand, street: game.board.length, finished: game.turn === -1 });
  const [aim, setAim] = useState<Throwable>();
  const [raise, setRaise] = useState(0);
  const busy = useRef(false), polling = useRef(false);
  const request = useRef(0), followChat = useRef(true);
  const chat = useRef<HTMLDivElement>(null);
  const previousGame = useRef<Game>(undefined);
  const hole = game?.players.find(p => p.id === game.me)?.cards ?? [];
  const exposed = game?.players.flatMap(p => p.id === game.me ? [] : p.cards.filter(c => c !== '??')) ?? [];
  const oddsKey = hole.length === 2 && (!game?.runout || panel === 'guide') ? hole.join('') + game?.board.join('') + '/' + exposed.join('') : '';
  const [odds, setOdds] = useState<{ key: string; values: number[] }>();
  useEffect(() => {
    if (!oddsKey) return;
    const worker = new Worker(new URL('../../engine/riverOdds.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<number[]>) => {
      setOdds({ key: oddsKey, values: data });
      worker.terminate();
    };
    worker.postMessage(oddsKey);
    return () => worker.terminate();
  }, [oddsKey]);
  const version = game?.version;
  const myTurn = game && game.turn === game.me;
  const lastAction = game?.events.at(-1)?.id;
  const send = useCallback(async (action: string, extra = {}) => {
    if (busy.current) return;
    const poll = action === 'poll';
    if (tv && !poll) return;
    if (poll && polling.current) return;
    if (poll) polling.current = true;
    else {
      busy.current = true;
      audio.unlock();
    }
    const id = ++request.current;
    try {
      const release = room ? /^([a-f0-9]{12})-/.exec(room)?.[1] : import.meta.env.VITE_TABLE_VERSION;
      const code = release ? room?.slice(13) : room;
      let seatToken = token;
      if (!tv && action === 'join' && room) {
        const key = seatKey(room, name);
        const legacyToken = name.trim().toLowerCase() === initialName.trim().toLowerCase()
          ? sessionStorage.getItem('seat:' + room) : null;
        if (pendingSeat.current?.key !== key) pendingSeat.current = { key, token: newToken() };
        seatToken = sessionStorage.getItem(key) || localStorage.getItem(key) || legacyToken || pendingSeat.current.token;
      }
      const activity = input.current;
      const visible = document.visibilityState === 'visible';
      const body = tv ? { action: 'watch', room: code } :
        { action, room: code, token: seatToken, version, tab, visible, activity: activity > acknowledgedInput.current, ...extra };
      const res = await fetch(pokerUrl(release), { method: 'POST', signal: AbortSignal.timeout(6000),
        credentials: tv ? 'omit' : 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = response.parse(await res.json());
      if (id !== request.current) return;
      setOffline(false);
      if ('error' in data) {
        setError(data.error);
        if (poll || data.error === 'Вы отключены за бездействие') {
          previousGame.current = undefined;
          setGame(undefined);
        }
        return;
      }
      if (tv !== (data.me === null)) throw new Error('Unexpected table view');
      acknowledgedInput.current = Math.max(acknowledgedInput.current, activity);
      if (!poll || tv) setError('');
      if (['start', 'next', 'fold', 'call', 'raise', 'rabbit', 'credit'].includes(action)) setPanel(null);
      if (action === 'leave') {
        location.replace('/play');
        return;
      }
      if (action === 'create' || action === 'join') {
        if (action === 'create') {
          const differentMode = 'mode' in extra && data.mode !== undefined && extra.mode !== data.mode;
          const differentPlan = 'durationMinutes' in extra && 'startingStack' in extra &&
            (data.tournamentPlan?.durationMinutes !== extra.durationMinutes || data.tournamentPlan?.startingStack !== extra.startingStack);
          setRestoredRoom(differentMode || differentPlan ? data.room : undefined);
        }
        const link = release ? release + '-' + data.room : data.room;
        const player = data.players.find(p => p.id === data.me);
        if (player) {
          const key = seatKey(link, player.name);
          sessionStorage.setItem(key, seatToken);
          localStorage.setItem(key, seatToken);
          if (sessionStorage.getItem('seat:' + link) === seatToken) sessionStorage.removeItem('seat:' + link);
        }
        setToken(seatToken);
        localStorage.setItem('clubName', player?.name ?? name.trim());
        navigate('/play/' + link, { replace: true });
      }
      const previous = previousGame.current;
      previousGame.current = data;
      if (!tv && data.runout && !previous?.runout) setAim(undefined);
      if (action === 'create' || action === 'join') setSpeech([]);
      else if (previous?.room === data.room) {
        playTableSounds(audio, previous, data);
        const lastMessageId = previous.messages.at(-1)?.id ?? 0;
        const incoming = data.messages.filter(msg => msg.id > lastMessageId);
        incoming.slice(-6).forEach((msg, index) => {
          animate(msg, motion, lang);
          const delay = index * 0.07;
          if (msg.target !== undefined) {
            const cue = throwables.find(item => item.emoji === msg.text)?.cue ?? 'tomato';
            audio.play(cue, delay + (motion ? throwDuration / 1000 : 0));
          }
          else if (reactions.includes(msg.text)) audio.play('reaction', delay);
          else if (msg.from !== data.me) audio.play('chat', delay);
        });
        const textMessages = incoming.filter(msg => msg.target === undefined && !reactions.includes(msg.text) &&
          data.players.some(player => player.id === msg.from && !player.spectator));
        if (textMessages.length) {
          setSpeech(old => {
            const latest = new Map(old.map(message => [message.from, message]));
            for (const message of textMessages) latest.set(message.from, message);
            return [...latest.values()];
          });
        }
      }
      setSpeech(old => old.some(msg => !data.players.some(player => player.id === msg.from && !player.spectator))
        ? old.filter(msg => data.players.some(player => player.id === msg.from && !player.spectator)) : old);
      if (action === 'say' && 'text' in extra && !reactions.includes(String(extra.text))) setDraft(old => old === extra.text ? '' : old);
      if (data.version !== version && (!myTurn || data.turn !== data.me || data.events.at(-1)?.id !== lastAction)) {
        setRaise(data.min);
      }
      if (data.turn !== -1) setPanel(old => old === 'results' ? null : old);
      setGame(data);
    } catch {
      if (id === request.current) setOffline(true);
    } finally {
      if (poll) polling.current = false;
      else busy.current = false;
    }
  }, [room, token, tab, version, navigate, name, initialName, motion, myTurn, lastAction, lang, setPanel, setRaise, audio, tv]);

  useLayoutEffect(() => {
    const timers = speechTimers.current;
    const arena = document.querySelector<HTMLElement>('.club .arena');
    const position = () => {
      const placed = arena && speech.length ? positionSpeech(arena) : new Set<number>();
      for (const [id, timer] of timers) if (!placed.has(id)) {
        window.clearTimeout(timer);
        timers.delete(id);
      }
      for (const message of speech) if (placed.has(message.id) && !timers.has(message.id)) {
        timers.set(message.id, window.setTimeout(() => {
          timers.delete(message.id);
          setSpeech(old => old.filter(item => item.id !== message.id));
        }, 5000 + Math.min(5000, message.text.length * 25)));
      }
    };
    position();
    if (!arena || !speech.length) return;
    const observer = new ResizeObserver(position);
    observer.observe(arena);
    arena.querySelectorAll(speechObstacles).forEach(part => observer.observe(part));
    return () => observer.disconnect();
  }, [speech, version, game?.players.length, hideGuide, large, panel]);

  useEffect(() => {
    const timers = speechTimers.current;
    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const atTable = version !== undefined;
  const tvUnsupported = tv && error === 'Неверный токен';
  const shouldPoll = tv ? !tvUnsupported : atTable;
  const poll = useEffectEvent(() => send('poll'));
  useEffect(() => {
    if (!shouldPoll) return;
    const first = tv ? setTimeout(() => poll(), 0) : undefined;
    const timer = setInterval(() => poll(), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [room, shouldPoll, tv]);
  useEffect(() => {
    if (tv || !room || !atTable) return;
    const release = /^([a-f0-9]{12})-/.exec(room)?.[1];
    const presence = (visible: boolean) => {
      const activity = input.current;
      if (navigator.sendBeacon(release ? '/api/poker/' + release : '/api/poker', new Blob([
        JSON.stringify({ action: 'poll', room: release ? room.slice(13) : room, token, tab, visible, activity: activity > acknowledgedInput.current }),
      ], { type: 'application/json' }))) acknowledgedInput.current = activity;
    };
    const markActive = () => { if (document.visibilityState === 'visible') input.current++; };
    const away = () => presence(false);
    const visibility = () => presence(document.visibilityState === 'visible');
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'];
    events.forEach(event => window.addEventListener(event, markActive, { passive: true }));
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', away);
    return () => {
      events.forEach(event => window.removeEventListener(event, markActive));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', away);
      away();
    };
  }, [room, token, tab, atTable, tv]);
  const latest = game?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    const box = chat.current;
    if (box && followChat.current) box.scrollTop = box.scrollHeight;
  }, [latest, history, panel]);

  const restored = Boolean(restoredRoom && game?.room === restoredRoom && !error && !offline);
  const notice = <output role={restored ? 'status' : 'alert'} data-restored={restored}>{offline ? t('Нет связи со столом. Попробуйте ещё раз.') :
    tvUnsupported ? t('Для стола этой версии нет трансляции.') : restored ? t('Восстановлен ранее созданный стол с прежними настройками.') : clubError(lang, error)}</output>;
  const brand = <b className="brand">♠ Tomato Club</b>;
  if (tv && !game) return <main className="club tv" id="main">
    <header>{brand}<span>{t('Трансляция стола')}</span></header>
    <div className="tvLoading">{error || offline ? notice : <p role="status">{t('Подключаемся к столу…')}</p>}</div>
  </main>;
  if (!game) return <main className="club" id="main">
    <header>{brand}<Link to="/">{t('Тренажёр ↗')}</Link></header>
    <section className="lobby" data-tournament={tournamentLobby}>
      <img src="/tomato.svg" alt="" />
      <form onSubmit={e => {
        e.preventDefault();
        if (tournamentLobby) {
          if (preview.plan) send('create', { name, mode, durationMinutes: preview.plan.durationMinutes, startingStack: preview.plan.startingStack });
        } else send(room ? 'join' : 'create', { name, mode });
      }}>
        <small>{t('Техасский холдем · 2–6 игроков')}</small>
        <h1>{t('Покер')}<br/><em>{t('с друзьями')}</em></h1>
        <p>{room ? t('Тебя зовут за стол! Выбери имя для игры.') : t('Создай стол и отправь друзьям ссылку. На кону только фишки и репутация.')}</p>
        {!room && <div className="formats">
          <div><button type="button" aria-pressed={mode === 'cash'} onClick={() => setMode('cash')}>{t('Домашняя')}</button>
            <button type="button" aria-pressed={mode === 'tournament'} onClick={() => setMode('tournament')}>{t('Турнир')}</button></div>
          <p>{mode === 'cash' ? t('Ведущий выбирает блайнды и пополняет пустые стеки. Можно взять паузу.') :
            t('До последнего игрока. Без докупок и позднего входа.')}</p>
        </div>}
        {tournamentLobby && <TournamentSetup preview={preview} open={() => setPanel('schedule')} />}
        {room && /^([a-f0-9]{12})-/.exec(room)?.[1] === import.meta.env.VITE_TABLE_VERSION &&
          <p>{t('После 5 минут бездействия тебя отключат. В домашней игре любой, у кого есть ссылка, сможет вернуться по твоему имени с твоим стеком.')}</p>}
        <label>{t('Твоё имя')}<input required maxLength={24} placeholder={t('Например, Дон Помидор')} value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="gold" disabled={!name.trim() || tournamentLobby && !preview.plan}>{room ? t('Сесть за стол') : t('Создать стол')} →</button>
        {notice}
        {room && <a href="/play">{t('Создать свой стол')}</a>}
      </form>
    </section>
    {tournamentLobby && preview.plan && panel === 'schedule' && <TournamentSchedule plan={preview.plan} close={() => setPanel(null)} />}
  </main>;

  const { me, turn, messages, hand, board, pot, min, max, rabbit, runout } = game;
  const playerRunout = !tv && Boolean(runout);
  const players = game.players.filter(p => !p.spectator);
  const spectators = game.players.filter(p => p.spectator);
  const toss = (target: number) => {
    if (!aim) return;
    send('throw', { text: aim.emoji, target });
    setAim(undefined);
  };
  const player = (id: number | null) => game.players.find(p => p.id === id);
  const mine = players.findIndex(p => p.id === me);
  const hero = player(me);
  const watching = Boolean(hero?.spectator);
  const combo = currentHand(hole, board, lang);
  const hypothetical = rabbit.length ? currentHand(hole, [...board, ...rabbit], lang).title : '';
  const host = game.host === me;
  const idle = turn === -1;
  const busted = players.filter(p => p.stack === 0);
  const tournament = game.mode === 'tournament';
  const plan = game.tournamentPlan;
  const upcoming = plan?.next;
  const nextStakes = upcoming && plan?.levels[upcoming.level];
  const blindNumber = new Intl.NumberFormat(lang);
  const blinds = `${blindNumber.format(game.bigBlind / 2)} / ${blindNumber.format(game.bigBlind)}`;
  const nextBlind = !plan || game.champion ? '' : upcoming ?
    (upcoming.seconds ? `${t('Далее')} ${blindClock(upcoming.seconds)}` : t('Со следующей раздачи')) :
    plan.startedAt === null ? t('До первой раздачи') : t('Последний уровень');
  const canDeal = players.filter(p => p.stack && !p.sittingOut && (tournament || !p.away)).length >= 2;
  const toggleGuide = () => {
    localStorage.setItem('clubHideGuide', String(!hideGuide));
    setHideGuide(!hideGuide);
    setPanel(null);
  };
  const guideContent = <HandGuide combo={combo} hole={hole} odds={odds?.key === oddsKey ? odds.values : []} />;
  const winner = game.winners.length === 1 ? game.winners[0] : undefined;
  const showdown = board.length === 5 && (game.showdown ??
    (game.winners.length > 1 || players.filter(p => !p.folded && p.cards.length === 2).length > 1));
  const winners = idle && (tv || showdown) ? game.winners.map(w => ({ ...w, combo: currentHand(w.cards, board, lang) })) : [];
  const boardBest = !tv && winners.length ? new Set(winners.flatMap(w => w.combo.best)) : undefined;
  const panelTitle = panel === 'settings' ? t('Настройки стола') : panel === 'results' ? t('Итоги · №') + hand : t('Комбинации');
  const wager = (hero?.bet ?? 0) + game.call;
  const invalidBet = !Number.isSafeInteger(raise) ? t('Только целые') : raise < min ? t('Мин. ') + min : raise > max ? t('Макс. ') + max : '';
  const next = [t('Открыть флоп'), '', '', t('Открыть тёрн'), t('Открыть ривер'), t('Вскрытие')][board.length];
  const positions = [[0], [0,3], [0,2,4], [0,1,3,5], [0,1,2,4,5], [0,1,2,3,4,5]];
  const tvPath = '/play/' + room + '/tv';
  const release = room && /^([a-f0-9]{12}-)/.exec(room)?.[1];
  const joinUrl = tv ? new URL('/play/' + encodeURIComponent((release || '') + game.room), location.origin).href : '';
  const copyLink = async (target: 'players' | 'tv') => {
    const url = target === 'tv' ? new URL(tvPath, location.origin).href : location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(target);
      setTimeout(() => setCopied(old => old === target ? undefined : old), 2500);
    } catch {
      prompt(t(target === 'tv' ? 'Ссылка для ТВ' : 'Ссылка на стол'), url);
    }
  };
  const share = <button className="gold" onClick={() => copyLink('players')}>{copied === 'players' ? t('Скопировано ✓') : t('Пригласить +')}</button>;
  const Seat = tv ? 'div' : 'button';
  return <main ref={tv ? presentation.root : undefined} className={tv ? 'club playing tv' : 'club playing'} id="main"
    data-large={large} data-motion={motion} data-player-runout={playerRunout || undefined} data-tv-display={tv ? presentation.display : undefined}
    data-tv-idle={tv ? presentation.idle : undefined} onKeyDown={e => { if (e.key === 'Escape') setPanel(null); }}>
    <div className="tableScroll">
      <header>
        {tv ? <>
          <div className="tvBrandSlot">{brand}
            {presentation.tabNotice && <p className="tvTabNotice" role="status">
              <strong>{t('Показ во вкладке')}</strong> <span>{t('Полный экран — через меню браузера.')}</span>
            </p>}
          </div>
          <span className="tvLive" data-online={!offline}><span>{t(offline ? 'Связь потеряна' : 'Прямой эфир')}</span></span>
          <div className="tvHeaderActions" inert={presentation.idle}>
            <button type="button" className="tvJoinToggle" title={t('QR-код для входа за стол')} aria-label={t('QR-код для входа за стол')}
              aria-haspopup="dialog" onClick={() => setPanel('join')}>QR</button>
            <button className="tvHistoryToggle" aria-expanded={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}>{t('Ходы')}</button>
            <button type="button" className="tvMotion" aria-pressed={motion} onClick={() => setMotion(active => !active)}>{t('Анимации')}</button>
            <TvFullscreen display={presentation.display} toggle={presentation.toggle} />
          </div>
        </> : <>
        <b className="brand"><span aria-hidden="true">♠</span><span className="brandName"> Tomato Club</span></b>
        <button className="guideToggle" onClick={toggleGuide} aria-expanded={!hideGuide}>
          {hideGuide ? t('Показать комбинации') : t('Скрыть комбинации')}
        </button>
        {share}
        {game.canWatch && <a className="tvLink" href={tvPath} target="_blank" rel="noopener noreferrer">{t('На ТВ')}</a>}
        <button className="chatToggle" aria-expanded={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}>{t('Чат')}</button>
        <button type="button" className="soundToggle" aria-label={t('Звук игры')} aria-pressed={!muted}
          title={t(muted ? 'Включить звук' : 'Выключить звук')} onClick={() => {
            audio.setMuted(!muted);
            setMuted(!muted);
          }}><span aria-hidden="true">{muted ? '🔇' : '🔊'}</span></button>
        <button aria-label={t('Настройки стола')} className="settingsToggle" onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M10.4 2h3.2l.6 2.6 1.5.6L18 3.8 20.2 6l-1.4 2.3.6 1.5 2.6.6v3.2l-2.6.6-.6 1.5 1.4 2.3-2.2 2.2-2.3-1.4-1.5.6-.6 2.6h-3.2l-.6-2.6-1.5-.6L6 20.2 3.8 18l1.4-2.3-.6-1.5-2.6-.6v-3.2l2.6-.6.6-1.5L3.8 6 6 3.8l2.3 1.4 1.5-.6Z" />
            <circle cx="12" cy="12" r="3.3" />
          </svg>
        </button>
        </>}
      </header>
    <div className="room" data-motion={motion} data-compact={hideGuide}>
      {!hideGuide && guideContent}
      <section>
        <div className="stakes" data-timed={Boolean(plan)}>
          {plan ? <>
            <div className="tournamentTicker" data-idle={tv && presentation.idle}>
              <span><span className="tournamentFullLevel">{t('Уровень ')}</span><span className="tournamentShortLevel">{t('Ур. ')}</span>
                {plan.level + 1} · {blinds}</span>
              <span className="tournamentOpenIcon" aria-hidden="true">↗</span>
              <button type="button" inert={tv && presentation.idle} aria-haspopup="dialog"
                aria-label={`${t('Расписание блайндов')}. ${t('Уровень ')}${plan.level + 1} · ${blinds}`} onClick={() => setPanel('schedule')} />
            </div>
            {nextBlind && <span className="tournamentNext" data-due={upcoming?.seconds === 0}>
              <span className="tournamentFullNext">{nextBlind}</span>
              <span className="tournamentShortNext">{upcoming?.seconds === 0 ? t('Со след. раздачи') : nextBlind}</span>
              {nextStakes && <span className="tournamentNextBlinds"> · {blindNumber.format(nextStakes.smallBlind)} / {blindNumber.format(nextStakes.bigBlind)}</span>}
            </span>}
          </> : <>{tournament ? t('Турнир') : t('Холдем')} · {game.bigBlind / 2} / {game.bigBlind}</>}
          <span className="host">{t('Ведущий · ')}{host ? t('ты') : player(game.host)?.name}</span>
          <span>{hand ? (lang === 'ru' ? '№' : '#') + hand : players.length + ' / 6'}</span>
        </div>
        <div className="arena" onPointerDown={() => setPanel(null)}>
        {runout && <Runout game={game} odds={runoutOdds} />}
        {(!tv || !runout) && <div className="felt" data-aim={aim?.kind} inert={playerRunout}>
          {tv ? <div className="tvCenter" data-result={winners.length > 0}>
            {winners.length > 0 ? <TvVictory winners={winners} board={board} rabbit={rabbit} bigBlind={game.bigBlind} /> : hand > 0 ? <>
              <div className="tvPot">
                <Chips stack={pot} />
                <b>{t('Банк')} <strong>{pot} ♦</strong></b>
              </div>
              <Cards key={hand} cards={board} rabbit={rabbit} boardSlots={5} />
              {rabbit.length > 0 && <span className="rabbitResult" data-count={rabbit.length}>🐇 {t('Докрутка карт')}</span>}
            </> : <div className="tvWaiting">
              <span aria-hidden="true">♠</span><strong>Tomato Club</strong>
              <small>{t(players.length < 2 ? 'Ждём друзей' : 'Все в сборе?')}</small>
            </div>}
          </div> : hand ? <><b key={'pot'+pot} className="pot">{idle
            ? winner ? <><span>♛ {winner.name}</span><em>{winner.amount} ♦</em></> : t('Победителей · ') + game.winners.length
            : <><span>{t('Банк')}</span>{' '}<em>{pot} ♦</em></>}</b>
            <Cards key={hand} cards={board} rabbit={rabbit} best={boardBest?.size ? boardBest : undefined} />
            {rabbit.length > 0 && <span role="status" className="rabbitResult" data-count={rabbit.length}>
              🐇 {hypothetical ? t('Было бы · ') + hypothetical : t('Докрутка карт')}
            </span>}</> :
            <><img src="/tomato.svg" alt="" /><b>{players.length < 2 ? t('Ждём друзей') : t('Все в сборе?')}</b></>}
          {players.map((p, i) => {
            const lastMove = game.events.findLast(e => e.hand === hand && e.from === p.id && !['credit', 'win'].includes(e.kind));
            const position = positions[players.length - 1]?.[(i - Math.max(0, mine) + players.length) % players.length];
            const suffix = p.name.match(/\d{1,3}$/)?.[0] ?? '';
            const longStack = p.stack >= 10000;
            const payout = game.winners.find(w => w.id === p.id);
            const best = winners.find(w => w.id === p.id)?.combo.best;
            const message = speech.find(item => item.from === p.id);
            const spectator = !p.stack && (idle || !p.cards.length);
            const badge = p.away ? t('Отошёл') : p.sittingOut && (idle || !p.cards.length) ? t('На паузе') : spectator ? t('Зритель') : !idle && !p.cards.length ? t('Со следующей раздачи') : idle ? '' : p.folded ? t('Пас') :
              lastMove && (lastMove.street === board.length || lastMove.kind === 'allin') ?
                lastMove.kind === 'allin' ? t('ALL IN') : describe(lastMove, lang) : '';
            return <Seat key={p.id} id={'seat' + p.id} className="seat"
            data-pos={position} data-lower={position === 0 || position === 1 || position === 5}
            data-speaking={Boolean(message)} title={message?.text} data-won={Boolean(payout)} data-active={turn === p.id}
            data-folded={!idle && p.folded}
            disabled={tv ? undefined : !aim || p.id === me}
            onClick={tv ? undefined : () => toss(p.id)}>
            <Cards key={hand} cards={p.cards} shown={p.id === me ? p.shown : 0} best={best?.length ? new Set(best) : undefined} />
            {!tv && <b className="avatar">{payout ? '♛' : faces[p.id % 6]}</b>}
            <span className="bankroll">
              <Chips stack={p.stack} />
              <span className="identity">
                <strong title={p.name}><span>{p.name.slice(0, p.name.length - suffix.length)}</span>{suffix}{longStack && p.id === me && t(' · Вы')}</strong>
                <span className="balance" data-long={longStack}>
                  <span key={`${hand}/${p.stack}`} className="stackAmount" data-stack={p.stack}>{p.stack}</span>
                  {!longStack && (p.id === me ? t(' ♦ Вы') : ' ♦')}
                </span>
              </span>
            </span>
            <span className="positions">
              {game.dealer === p.id && <i className="dealerChip" title={t('Дилер')}>D</i>}
              {game.sb === p.id && <i data-position="sb" title={t('Малый блайнд')}>SB</i>}
              {game.bb === p.id && <i data-position="bb" title={t('Большой блайнд')}>BB</i>}
            </span>
            {turn === p.id && game.seconds > 0 && <ShotClock seconds={game.seconds} />}
            {p.bet > 0 ? <small key={hand + '-' + board.length} className="wager" data-kind={lastMove?.kind} aria-label={t('Ставка ') + p.name + ' · ' + p.bet}>
              <Chips stack={p.bet} bets={game.events.filter(e => e.from === p.id && e.hand === hand &&
                e.street === board.length && e.amount > 0 && e.kind !== 'credit' && e.kind !== 'win')} />
              <span key={p.bet} className="betInfo">
                {p.away ? <span className="betAction">{t('Отошёл')}</span> : lastMove && <span className="betAction">{lastMove.kind === 'allin' ? t('ALL IN') : actionLabels[lang][lastMove.kind]}</span>}
                {p.bet}
              </span>
            </small> : badge && <small key={'move'+lastMove?.id} data-kind={lastMove?.kind}>{badge}</small>}
            {message && <span key={'speech' + message.id} className="speechBubble" data-message={message.id}><span className="speechText"><span className="speechName">{message.name}: </span>{message.text}</span></span>}
          </Seat>;
          })}
        </div>}
        </div>
        {(game.pots.length > 1 || game.refund > 0) && <div className="split">
          {game.pots.map((value, i) => <span key={i}>{i ? t('Побочный ') + i : t('Основной')} · {value}</span>)}
          {game.refund > 0 && <span>{t('Возврат · ')}{game.refund}</span>}
          {playerRunout && game.pots.length > 1 && <span className="runoutOddsKey">{t('Победа хотя бы в одном банке / только делёж')}</span>}
        </div>}
        {!playerRunout && spectators.length > 0 && <p title={spectators.map(p => p.name).join(', ')}>{t('Зрители · ')}{spectators.length}</p>}
        {!tv && !playerRunout && <div className="reactions">
          {aim ? <button className="stopAim" onClick={() => setAim(undefined)}>{aim.emoji}{t(' Выбери цель на столе · Отмена ×')}</button> :
            reactions.map(text => <button key={text} onClick={() => send('say', { text })}>{text}</button>)}
          {!aim && throwables.filter(item => game.throwables.includes(item.emoji)).map(item =>
            <button key={item.emoji} aria-label={t(item.label)} title={t(item.label)} data-kind={item.kind}
              disabled={players.length < 2} onClick={() => { setPanel(null); setAim(item); }}>{item.emoji}</button>)}
        </div>}
      </section>
      {tv ? <aside className="tvActions" data-open={panel === 'chat'}>
        <h2>{t('Ходы')}<button className="tvHistoryToggle" aria-label={t('Закрыть')} onClick={() => setPanel(null)}>×</button></h2>
        <ActionHistory events={game.events} />
      </aside> : <aside data-open={panel === 'chat'}>
        <h2><button aria-pressed={!history} onClick={() => { followChat.current = true; setHistory(false); }}>{t('Чат')}</button>
          <button aria-pressed={history} onClick={() => setHistory(true)}>{t('Ходы')}</button><span>{players.length} / 6</span>
          <button className="chatToggle" aria-label={t('Закрыть чат')} onClick={() => setPanel(null)}>×</button></h2>
        {history ? <ActionHistory events={game.events} /> : <div className="history" ref={chat} role="log" onScroll={({ currentTarget: box }) => {
          followChat.current = box.scrollHeight - box.clientHeight - box.scrollTop < 24;
        }}>
          {!messages.length && <p>{t('Поприветствуй друзей или кинь в кого-нибудь помидор!')}</p>}
          {messages.map(m => <div key={m.id}><b>{m.name} </b>{m.text} {m.target !== undefined && '→ ' + (player(m.target)?.name ?? t('игрок'))}</div>)}
        </div>}
        <form onSubmit={e => { e.preventDefault(); setHistory(false); send('say', { text: draft }); }}>
          <input aria-label={t('Сообщение')} maxLength={200} placeholder={t('Написать…')} value={draft} onChange={e => setDraft(e.target.value)} />
          <button className="gold" aria-label={t('Отправить')} disabled={!draft.trim()}>↑</button>
        </form>
      </aside>}
    </div>
    </div>
    <dialog open={panel === 'settings' || panel === 'results' || panel === 'guide'} aria-label={panelTitle}>
      <h2 className="panelTop">{panelTitle}
        <button className="closeGuide" onClick={() => setPanel(null)} aria-label={t('Закрыть')} />
      </h2>
      <div className="panelBody" key={panel}>
      {panel === 'settings' ? <div className="settings">
        <div className="host">{t('Ведущий · ')}{host ? t('Вы') : player(game.host)?.name}</div>
        {game.canWatch && <button onClick={() => copyLink('tv')}>{copied === 'tv' ? t('Скопировано ✓') : t('Скопировать ссылку для ТВ')}</button>}
        {tournament && <div className="host">{t('Уровень ')}{plan ? plan.level + 1 : Math.min(11, Math.floor(Math.max(0, hand - 1) / 5) + 1)} · {players.filter(p => p.stack || (!idle && !p.folded)).length}{t(' в игре · Без докупок')}</div>}
        {game.mode === 'cash' && <div className="options">
          {idle && host && <select aria-label={t('Блайнды')} value={game.bigBlind} onChange={e => send('stakes', { amount: Number(e.target.value) })}>
            {[2,10,20,50,100].map(bb => <option key={bb} value={bb}>{t('Блайнды ')}{bb/2} / {bb}</option>)}
          </select>}
          {hero && hero.stack > 0 && <button aria-pressed={hero.sittingOut} onClick={() => send('sitout', { sittingOut: !hero.sittingOut })}>
            {hero.sittingOut ? t('Вернуться в игру') : idle ? t('Взять паузу') : t('Пауза со следующей')}
          </button>}
        </div>}
            {idle && host && !tournament && busted.length > 0 && <form className="credit" onSubmit={e => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              send('credit', { target: Number(data.get('target')), amount: Number(data.get('amount')) });
            }}>
              <select name="target" aria-label={t('Кому начислить')}>{busted.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input name="amount" aria-label={t('Фишки')} type="number" defaultValue="1000" min="1" max="1000000" required />
              <button>{t('Начислить')}</button>
            </form>}
        <button className="textSize" aria-pressed={large} onClick={() => {
          localStorage.setItem('clubLarge', String(!large));
          setLarge(!large);
        }}>{t('Крупный текст · ')}{large ? t('вкл') : t('выкл')}</button>
        <button aria-pressed={!hideGuide} onClick={toggleGuide}>{hideGuide ? t('Показать комбинации') : t('Скрыть комбинации')}</button>
        <button aria-pressed={motion} onClick={() => setMotion(!motion)}>{t('Анимации · ')}{motion ? t('вкл') : t('выкл')}</button>
        <button onClick={() => confirm(!watching && tournament && hand && !game.champion ? t('Выйти из турнира и потерять стек?') : t('Покинуть стол?')) && send('leave')}>{t('Выйти из игры')}</button>
      </div> : panel === 'results' ? <RoundResults game={game} /> : panel === 'guide' && guideContent}
      </div>
    </dialog>
    {plan && panel === 'schedule' && <TournamentSchedule plan={plan} current={plan.level} upcoming={upcoming?.level} close={() => setPanel(null)} />}
    {tv && panel === 'join' && <TvJoinDialog url={joinUrl} close={() => setPanel(null)} />}
    {tv && game.stats && panel === 'stats' && <TvEveningStats stats={game.stats} tournament={tournament} close={() => setPanel(null)} />}
    {tv ? <footer className="tvStatus">
      {notice}
      {game.champion && <strong>{t('🏆 Победа в турнире · ')}{game.champion}</strong>}
      {turn >= 0 && <div className="turn"><b>{t('Ходит ')}{player(turn)?.name}</b>
        {game.seconds > 0 && <span>{game.seconds}{t(' с')}</span>}</div>}
      {runout ? <strong>{t('Победа хотя бы в одном банке / только делёж')}</strong> : turn === -2 && <strong>{t('Ждём ведущего · ')}{next}</strong>}
      {idle && game.winners.length > 0 && <button className="won" inert={presentation.idle} onClick={() => setPanel('results')}>{t('Итоги ↗')}</button>}
      {game.stats && <button type="button" className="eveningLink" inert={presentation.idle} aria-haspopup="dialog" onClick={() => setPanel('stats')}>
        {t('Статистика')} <span aria-hidden="true">↗</span>
        {game.stats.recordPot && <small>{t('Рекорд')} <b>{game.stats.recordPot.amount.toLocaleString(lang)} ♦</b></small>}
      </button>}
    </footer> : <div className="controls" aria-label={t('Управление игрой')}>
      {notice}
      <div className="dockHead">
        <button className="myHand" onClick={() => setPanel(panel === 'guide' ? null : 'guide')}>
          {!playerRunout && hero?.cards.length === 2 && <strong>{hero.cards.map(cardLabel).join(' ')} </strong>}
          <span>{hideGuide ? t('Комбинации') : combo.name || t('Комбинации')} ⓘ</span>
        </button>
        {turn === -2 && !playerRunout && <b>{t('Банк · ')}{pot}</b>}
        {turn < 0 && game.winners.length > 0 && <button className="won" onClick={() => setPanel(panel === 'results' ? null : 'results')}>
          {t('Итоги ↗')}
          <span>{winner ? currentHand(winner.cards, board, lang).name || t('Без вскрытия') : t('Победителей · ') + game.winners.length}</span>
        </button>}
        {turn >= 0 && <div className="turn">
          <b>{turn === me ? t('Твой ход') : t('Ходит ') + player(turn)?.name}</b>
          {game.seconds > 0 ? <span>{game.seconds}{t(' с')}</span> : !watching && <button onClick={() => send('clock')}>{t('Дать 30 с')}</button>}
        </div>}
      </div>
      {watching && !playerRunout && <p role="status">{tournament && hand ? t('Ты наблюдаешь за турниром') : players.length + spectators.findIndex(p => p.id === me) < 6 ? t('Ты сыграешь со следующей раздачи') : t('Ты наблюдаешь. Сыграешь, когда освободится место.')}</p>}
      {!playerRunout && (turn < 0 ? <>
          <div className="dealRow">
            {game.champion ? <strong>{t('🏆 Победа в турнире · ')}{game.champion}</strong> :
              idle && host && !tournament && busted.length > 0 && !canDeal ? <button className="gold" onClick={() => setPanel('settings')}>{t('Пополнить стек')}</button> :
              idle && players.length === 1 ? share :
              idle && !canDeal ? <span>{t('Нужны два игрока с фишками без паузы')}</span> :
              host ? <button className="gold" onClick={() => send(idle ? 'start' : 'next')}>
                {idle ? (hand ? t('Следующая раздача') : t('Раздать карты')) : next}
              </button> : <span>{t('Ждём ведущего · ')}{idle ? t('Раздача') : next}</span>}
            {host && (game.canRabbit || rabbit.length > 0) && <button className="rabbit" disabled={!game.canRabbit}
              onClick={() => send('rabbit')}>🐇 {rabbit.length ? t('Докручено') : t('Докрутить карты')}</button>}
          </div>
            {idle && hero?.cards.length === 2 && hero.shown !== 3 && <div className="reveal">
              <span>{t('Показать всем')}</span>
              {hero.cards.map((code, i) => <button key={code} disabled={Boolean(hero.shown & (1 << i))}
                onClick={() => send('reveal', { mask: 1 << i })}>{cardLabel(code)}</button>)}
              {!hero.shown && <button onClick={() => send('reveal', { mask: 3 })}>{t('Обе')}</button>}
            </div>}
          </> :
            turn === me && <div className="moves">
                <button onClick={() => send('fold')}>{t('Пас')}</button>
                <button className="gold" onClick={() => send('call')}>{game.call ? (hero?.stack === game.call ? t('Олл-ин ') : t('Колл ')) + game.call : t('Чек')}</button>
                {max > 0 && <><button disabled={Boolean(invalidBet)} onClick={() => send('raise', { amount: raise })}>
                  {invalidBet || (raise === max ? t('Олл-ин ') : wager ? t('До ') : t('Ставка ')) + raise}
                </button>
                {max > min && <div className="sizing">
                  <input aria-label={t('Ставка до')} aria-invalid={Boolean(invalidBet)} type="number" inputMode="numeric" step="1" min={min} max={max} value={raise || ''} onChange={e => setRaise(Number(e.target.value))} />
                  <input aria-label={t('Размер ставки')} type="range" min={min} max={max} value={raise} onChange={e => setRaise(e.target.valueAsNumber)} />
                  {[.5, 2/3, 1].map((fraction, i) => <button key={fraction} onClick={() => setRaise(Math.max(min, Math.min(max, wager + Math.round((pot + game.call) * fraction))))}>
                    {['½', '⅔', t('Банк')][i]}</button>)}
                  <button onClick={() => setRaise(max)}>{t('Олл-ин')}</button>
                </div>}</>}
              </div>)}
        </div>}
  </main>;
}
