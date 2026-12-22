import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { parseCard } from '../../engine/cards';
import { PlayingCard } from '../components/PlayingCard';
import './club.css';

const num = z.number(), str = z.string();
const table = z.object({
  room: str, me: num, version: num, hand: num, dealer: num, turn: num, seconds: num,
  pot: num, board: str.array(), call: num, min: num, max: num, result: str,
  players: z.object({ id: num, name: str, stack: num, bet: num, folded: z.boolean(), cards: str.array() }).array(),
  messages: z.object({ id: num, from: num, name: str, text: str, target: num.optional() }).array(),
});
type Game = z.infer<typeof table>;
type Message = Game['messages'][number];
const response = z.union([table, z.object({ error: str })]);
const faces = ['🦊', '🐼', '🐸', '🐯', '🐙', '🐨'];
const reactions = ['😂', '😎', '🤯', '🔥', '😭', '❤️'];

function Cards({ cards }: { cards: string[] }) {
  return <div className="cards">{cards.map((code, i) => {
    const card = parseCard(code);
    return card ? <PlayingCard key={code} card={card} size="sm" /> : <i key={i} />;
  })}</div>;
}

function animate({ from, target, text }: Message, motionEnabled: boolean) {
  const source = document.getElementById('seat' + from);
  const start = source?.getBoundingClientRect();
  const end = document.getElementById('seat' + (target ?? from))?.getBoundingClientRect();
  if (!start || !end || (target === undefined && !reactions.includes(text))) return;
  let x = start.x + start.width / 2, y = start.y + start.height / 2;
  let u = end.x + end.width / 2, v = end.y + end.height / 2;
  const at = (a: number, b: number, scale = 1, angle = 0) =>
    `translate(${a}px,${b}px) rotate(${angle}deg) scale(${scale})`;
  const snow = text === '❄️';
  function pop(label: string, frames: string[], duration: number, delay = 0, style = '') {
    const node = document.createElement('span');
    node.className = 'toss ' + (snow ? 'ice ' : 'sauce ') + style;
    node.textContent = label;
    (style === 'fountain' ? source?.parentElement : document.body)?.append(node);
    const motion = node.animate({ transform: frames, opacity: style === 'ball' ? [1, 1] : [1, 1, 1, 1, 0] }, { duration, delay });
    motion.onfinish = () => node.remove();
    return motion.finished;
  }
  if (target === undefined) {
    const felt = source?.parentElement, face = source?.querySelector('b')?.getBoundingClientRect();
    if (!felt || !face) return;
    const rect = felt.getBoundingClientRect();
    x = face.x + face.width/2 - rect.x - felt.clientLeft;
    y = face.y + face.height/2 - rect.y - felt.clientTop;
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
    if (Math.min(y,v) < 48 || Math.max(y,v) > innerHeight - 48) {
      x = 70;
      u = innerWidth - 70;
      y = v = innerHeight * .42;
      const seatName = (id: number) => document.querySelector('#seat' + id + ' strong')?.textContent ?? '';
      pop(seatName(from), [at(x,y+48), at(x,y+48)], 1750, 0, 'tag');
      pop(seatName(target), [at(u,v+48), at(u,v+48)], 1750, 0, 'tag');
    }
    const arc = Array.from({ length: 19 }, (_, i) => {
      const t = i / 18, lift = 4 * t * (1 - t);
      return at(x + (u-x)*t + (x < innerWidth/2 ? 40 : -40)*lift, y + (v-y)*t - Math.min(110, y-35, v-35)*lift,
        .8 + .65*lift, (u > x ? 1 : -1)*540*t);
    });
    arc.forEach((point, i) => pop('●', [point, point], 1600 - i*55, i*55, 'trail'));
    pop(snow ? '' : text, arc, 990, 0, 'ball').then(() => {
      document.querySelector('#seat' + target + ' strong')?.animate(
        { transform: ['none', 'translateY(-9px) rotate(-8deg)', 'rotate(5deg)', 'none'] }, 360);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, radius = i % 2 ? 55 : 87;
        const dx = radius * Math.cos(a), dy = radius * Math.sin(a);
        pop(snow ? '❄' : '●', [at(u,v,.3), at(u+dx*.7,v+dy*.7,1,90), at(u+dx,v+dy+25,.4,210)], 530+i*17, 0, 'drop');
      }
      pop(snow ? 'БРРР!' : 'ШМЯК!', [at(u,v,.3), at(u,v-20,1.25,-12), at(u,v-30,1,-7), at(u,v-54,.9,-10)], 850, 0, 'impact');
    });
  }
}

export default function Club() {
  const { room } = useParams();
  const navigate = useNavigate();
  const [game, setGame] = useState<Game>();
  const [name, setName] = useState(() => localStorage.getItem('clubName') ?? '');
  const [token] = useState(() => (room && sessionStorage.getItem('seat:' + room)) ||
    Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''));
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false), [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState('');
  const [motion, setMotion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [aim, setAim] = useState('');
  const [raise, setRaise] = useState(0);
  const busy = useRef(false), polling = useRef(false);
  const request = useRef(0), followChat = useRef(true);
  const chat = useRef<HTMLDivElement>(null);
  const last = useRef<number | undefined>(undefined);
  const version = game?.version;
  const send = useCallback(async (action: string, extra = {}) => {
    if (busy.current) return;
    const poll = action === 'poll';
    if (poll && polling.current) return;
    if (poll) polling.current = true;
    else busy.current = true;
    const id = ++request.current;
    try {
      const res = await fetch('/api/poker', { method: 'POST', signal: AbortSignal.timeout(6000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, room, token, version, ...extra }) });
      const data = response.parse(await res.json());
      if (id !== request.current) return;
      setOffline(false);
      if ('error' in data) {
        setError(data.error);
        if (poll) setGame(undefined);
        return;
      }
      if (!poll) setError('');
      if (action === 'leave') {
        sessionStorage.removeItem('seat:' + room);
        location.replace('/play');
        return;
      }
      if (action === 'create' || action === 'join') {
        sessionStorage.setItem('seat:' + data.room, token);
        localStorage.setItem('clubName', name.trim());
        navigate('/play/' + data.room, { replace: true });
      }
      for (const msg of data.messages.slice(-6)) if (last.current !== undefined && msg.id > last.current) animate(msg, motion);
      last.current = data.messages.at(-1)?.id ?? 0;
      if (action === 'say' && 'text' in extra && !reactions.includes(String(extra.text))) setDraft(old => old === extra.text ? '' : old);
      if (data.version !== version) setRaise(data.min);
      setGame(data);
    } catch {
      if (id === request.current) setOffline(true);
    } finally {
      if (poll) polling.current = false;
      else busy.current = false;
    }
  }, [room, token, version, navigate, name, motion]);

  useEffect(() => {
    if (version === undefined) return;
    const timer = setInterval(() => send('poll'), 1000);
    return () => clearInterval(timer);
  }, [send, version]);
  const latest = game?.messages.at(-1)?.id;
  useEffect(() => { if (followChat.current && chat.current) chat.current.scrollTop = chat.current.scrollHeight; }, [latest]);

  const notice = <output role="alert">{offline ? 'Нет связи со столом. Попробуйте ещё раз.' : error}</output>;
  const brand = <b className="brand">♠ Tomato Club</b>;
  if (!game) return <main className="club" id="main">
    <header>{brand}<Link to="/">Тренажёр ↗</Link></header>
    <section className="lobby">
      <img src="/tomato.svg" alt="" />
      <form onSubmit={e => { e.preventDefault(); send(room ? 'join' : 'create', { name }); }}>
        <small>Техасский холдем · 2–6 игроков</small>
        <h1>Покер<br/><em>с друзьями</em></h1>
        <p>{room ? 'Тебя зовут за стол! Выбери имя для игры.' : 'Создай стол и отправь друзьям ссылку. На кону только фишки и репутация.'}</p>
        <label>Твоё имя<input required maxLength={24} placeholder="Например, Дон Помидор" value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="gold" disabled={!name.trim()}>{room ? 'Сесть за стол' : 'Создать стол'} →</button>
        {notice}
        {room && <a href="/play">Создать свой стол</a>}
      </form>
    </section>
  </main>;

  const { players, me, turn, messages, hand, board, pot, min, max } = game;
  const toss = (target: number) => { send('throw', { text: aim, target }); setAim(''); };
  const player = (id: number) => players.find(p => p.id === id);
  const mine = players.findIndex(p => p.id === me);
  const positions = [[0], [0,3], [0,2,4], [0,1,3,5], [0,1,2,4,5], [0,1,2,3,4,5]];
  const share = <button className="gold" onClick={async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { prompt('Ссылка на стол', location.href); }
  }}>{copied ? 'Скопировано ✓' : 'Пригласить +'}</button>;
  return <main className="club" id="main">
    <header>{brand}{share}<button onClick={() => confirm('Покинуть стол?') && send('leave')}>Выйти</button></header>
    <div className="room">
      <section>
        <div className="stakes">Холдем · 5 / 10 <span>{hand ? 'Раздача №' + hand : 'За столом ' + players.length + ' из 6'}</span></div>
        <div className="felt">
          {aim && <button className="cancel" onClick={() => setAim('')}>{aim} Выбери цель · ×</button>}
          {hand ? <><b>{turn < 0 ? 'Итоги раздачи' : 'Банк · ' + pot}</b><Cards cards={board} /></> :
            <><img src="/tomato.svg" alt="" /><b>{players.length < 2 ? 'Ждём друзей' : 'Все в сборе?'}</b></>}
          {players.map((p, i) => <button key={p.id} id={'seat' + p.id} className="seat"
            data-pos={positions[players.length - 1]?.[(i - mine + players.length) % players.length]}
            data-active={turn === p.id} disabled={!aim || p.id === me}
            onClick={() => toss(p.id)}>
            <Cards cards={p.cards} />
            <strong><b>{faces[p.id % 6]}</b> {p.name}</strong>
            <span>{p.stack} ♦ {p.id === me && 'Вы'} {game.dealer === p.id && 'Ⓓ'}</span>
            {hand > 0 && <small>{p.folded ? 'Пас' : p.stack === 0 ? 'Олл-ин' : p.bet ? '+' + p.bet : ''}</small>}
          </button>)}
        </div>
        <div className="reactions">{reactions.map(text => <button key={text} onClick={() => send('say', { text })}>{text}</button>)}</div>
        <div className="controls">
          {notice}
          {turn < 0 ? <>{game.result && <b>{game.result}</b>}
            {players.length > 1 ? <button className="gold" onClick={() => send('start')}>{hand ? 'Следующая раздача' : 'Раздать карты'}</button> :
              <span>Пригласи друзей по ссылке ↑</span>}</> :
            <><div className="turn">
              <b>{turn === me ? 'Твой ход' : 'Ходит ' + player(turn)?.name}</b>
              {game.seconds > 0 ? <span>Осталось {game.seconds} с</span> :
                <button onClick={() => send('clock')}>Дать 30 с</button>}
            </div>
              {turn === me && <div className="moves">
                <button onClick={() => send('fold')}>Пас</button>
                <button className="gold" onClick={() => send('call')}>{game.call ? 'Колл ' + game.call : 'Чек'}</button>
                {max > 0 && <><button onClick={() => send('raise', { amount: raise })}>{raise === max ? 'Олл-ин' : 'До'} {raise}</button>
                  <input aria-label="Ставка до" type="range" min={min} max={max} value={raise} onChange={e => setRaise(e.target.valueAsNumber)} /></>}
              </div>}</>}
        </div>
      </section>
      <aside>
        <h2>Чат стола <span>{players.length} / 6</span></h2>
        <div className="history" ref={chat} role="log" onScroll={({ currentTarget: box }) => {
          followChat.current = box.scrollHeight - box.clientHeight - box.scrollTop < 24;
        }}>
          {!messages.length && <p>Поприветствуй друзей или кинь в кого-нибудь помидор!</p>}
          {messages.map(m => <div key={m.id}><b>{m.name} </b>{m.text} {m.target !== undefined && '→ ' + (player(m.target)?.name ?? 'игрок')}</div>)}
        </div>
        <div className="toys">{['🍅','❄️'].map(t => <button key={t} disabled={players.length < 2} aria-pressed={aim === t} onClick={() => setAim(t === aim ? '' : t)}>
          {t} {t === '🍅' ? 'Помидор' : 'Снежок'}</button>)}</div>
        {aim ? <select aria-label="Кому бросить" value="" onChange={e => toss(Number(e.target.value))}>
          <option value="" disabled>Кому бросить {aim}?</option>
          {players.filter(p => p.id !== me).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select> : <button aria-pressed={motion} onClick={() => setMotion(!motion)}>Анимации · {motion ? 'вкл' : 'выкл'}</button>}
        <form onSubmit={e => { e.preventDefault(); send('say', { text: draft }); }}>
          <input aria-label="Сообщение" maxLength={200} placeholder="Написать…" value={draft} onChange={e => setDraft(e.target.value)} />
          <button className="gold" aria-label="Отправить" disabled={!draft.trim()}>↑</button>
        </form>
      </aside>
    </div>
  </main>;
}
