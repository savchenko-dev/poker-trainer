import { randomInt, randomBytes } from 'node:crypto';

const rooms = new Map();
export const hasTables = () => rooms.size > 0;
const creations = [];
const throwables = ['🍅', '❄️', '💖', '💋'];
const ranks = '23456789TJQKA';
const stakes = [2, 10, 20, 50, 100];
const tournamentStakes = [10, 20, 30, 50, 100, 200, 400, 800, 1600, 3200, 6400];
const tournamentLimits = { durationMinutes: { min: 10, max: 480 }, startingStack: { min: 200, max: 1_000_000 } };
const turnMs = 30_000;
const runoutStepMs = 2_200;
const runoutRiverMs = 4_200;
const absentMs = 300_000;
const heartbeatGraceMs = 10_000;
const present = p => !p.left && !p.expired;
const away = p => Boolean(p.expired || Date.now() - p.visibleAt >= heartbeatGraceMs);
const availableHost = p => !p.spectator && present(p) && !away(p);
const ready = (p) => !p.folded && p.stack > 0;
const seated = p => !p.spectator && !p.left;
const next = (r, id, eligible) => [...r.players.filter(p => p.id > id), ...r.players.filter(p => p.id <= id)].find(eligible);
const fail = (error) => ({ error });

function makeTournamentPlan(durationMinutes, startingStack) {
  const valid = (value, { min, max }) => Number.isSafeInteger(value) && value >= min && value <= max;
  if (!valid(durationMinutes, tournamentLimits.durationMinutes) || !valid(startingStack, tournamentLimits.startingStack)) return null;
  const pressure = Math.max(.005, Math.min(.025, .01 * Math.sqrt(60 / durationMinutes)));
  const first = Math.max(2, 2 * Math.round(startingStack * pressure / 2));
  const last = 2 * startingStack;
  let previous = 0;
  const levels = Array.from({ length: 11 }, (_, i) => {
    const raw = first * (last / first) ** (i / 10);
    const unit = Math.max(2, 2 * 10 ** (Math.floor(Math.log10(raw)) - 1));
    const bigBlind = i === 10 ? last : Math.max(previous + 2, Math.round(raw / unit) * unit);
    previous = bigBlind;
    return { afterSeconds: durationMinutes * 6 * i, smallBlind: bigBlind / 2, bigBlind };
  });
  return { durationMinutes, startingStack, levels };
}

function dueLevel(tournament, now) {
  const elapsed = now - tournament.startedAt;
  return Math.max(0, tournament.levels.findLastIndex(level => level.afterSeconds * 1000 <= elapsed));
}

function viewTournament(tournament, champion) {
  if (tournament.startedAt === null || champion) return { ...tournament, next: null };
  const now = Date.now();
  const target = Math.max(tournament.level + 1, dueLevel(tournament, now));
  const level = tournament.levels[target];
  return { ...tournament, next: level ? {
    level: target, seconds: Math.max(0, Math.ceil((tournament.startedAt + level.afterSeconds * 1000 - now) / 1000)),
  } : null };
}

function deck() {
  const cards = [...ranks].flatMap(rank => [...'cdhs'].map(suit => rank + suit));
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function scoreFive(cards) {
  const values = cards.map(c => ranks.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const groups = [...new Set(values)].map(v => [values.filter(x => x === v).length, v])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const straight = groups.length === 5 && (values[0] - values[4] === 4 ? values[0] :
    values.join(',') === '14,5,4,3,2' ? 5 : 0);
  const [first, second] = groups;
  const category = flush && straight ? 8 : first[0] === 4 ? 7 : first[0] === 3 && second[0] === 2 ? 6 :
    flush ? 5 : straight ? 4 : first[0] === 3 ? 3 : first[0] === 2 && second[0] === 2 ? 2 : first[0] === 2 ? 1 : 0;
  const digits = straight && (category === 4 || category === 8) ? [straight] : groups.map(g => g[1]);
  return [category, ...digits, ...Array(5 - digits.length).fill(0)].reduce((n, digit) => n * 15 + digit, 0);
}

function score(cards) {
  let best = 0;
  for (let i = 0; i < 7; i++)
    for (let j = i + 1; j < 7; j++)
      best = Math.max(best, scoreFive(cards.filter((_, n) => n !== i && n !== j)));
  return best;
}

function bestPublicFive(cards) {
  if (cards.length === 5) return { cards, value: scoreFive(cards) };
  let best = { cards: [], value: -1 };
  for (let i = 0; i < cards.length; i++) {
    const candidate = bestPublicFive(cards.filter((_, n) => n !== i));
    if (candidate.value > best.value) best = candidate;
  }
  return best;
}

function recordPublicHand(r, p) {
  if (!p.shown) return;
  const known = [...r.board, ...p.cards.filter((_, i) => p.shown & (1 << i))];
  if (known.length < 5) return;
  const best = bestPublicFive(known);
  if (best.value > (r.stats.bestHand?.value ?? -1)) r.stats.bestHand = { ...best, id: p.id, name: p.name, hand: r.hand };
}

function recordResults(r) {
  const stats = r.stats;
  stats.hands++;
  const payouts = r.winners.filter(w => w.amount > 0);
  const amount = payouts.reduce((sum, w) => sum + w.amount, 0);
  if (amount > (stats.recordPot?.amount ?? 0)) stats.recordPot = { amount, hand: r.hand };
  const paid = new Set(payouts.map(w => w.id));
  for (const p of r.players) {
    if (!p.cards.length) continue;
    p.hands++;
    if (paid.has(p.id)) p.wins++;
    p.streak = paid.size === 1 && paid.has(p.id) ? p.streak + 1 : 0;
    if (p.streak > (stats.bestStreak?.count ?? 0)) stats.bestStreak = { id: p.id, name: p.name, count: p.streak };
    recordPublicHand(r, p);
  }
}

function eveningStats(r) {
  const { hands, recordPot, bestHand, bestStreak } = r.stats;
  const entries = r.players.filter(p => p.hands > 0).map(p => {
    const stack = p.forfeited ? 0 : p.stack + p.paid;
    return { id: p.id, name: p.name, stack, net: r.mode === 'cash' ? stack - p.buyIn : null, wins: p.wins };
  });
  const standing = p => p.net ?? p.stack;
  entries.sort((a, b) => standing(b) - standing(a) || b.wins - a.wins || a.id - b.id);
  let rank = 0;
  const standings = entries.map((p, i) => {
    if (!i || standing(p) !== standing(entries[i - 1])) rank = i + 1;
    return { ...p, rank };
  });
  return { hands, recordPot, bestStreak, standings,
    bestHand: bestHand && { id: bestHand.id, name: bestHand.name, hand: bestHand.hand, cards: bestHand.cards } };
}

function pay(p, amount) {
  const paid = Math.min(amount, p.stack);
  p.stack -= paid;
  p.bet += paid;
  p.paid += paid;
}

function event(r, p, kind, amount = 0, cards) {
  r.events.push({ id: ++r.eventId, from: p.id, kind, amount, cards, total: p.bet, street: r.board.length, hand: r.hand, name: p.name });
  if (r.events.length > 40) r.events.shift();
}

function transferHost(r) {
  if (r.players.some(p => p.id === r.host && availableHost(p))) return;
  const host = r.players.find(availableHost)?.id ?? -1;
  if (r.host !== host) {
    r.host = host;
    r.version++;
  }
}

function seatWaiting(r) {
  if (r.turn !== -1 || (r.mode === 'tournament' && r.hand)) return;
  const queue = r.players.filter(p => p.spectator && present(p));
  if (!queue.length) return;
  const available = Math.max(0, 6 - r.players.filter(seated).length);
  const waiting = queue.slice(0, available);
  for (const p of waiting) {
    p.spectator = false;
    if (p.stack == null) {
      p.stack = r.tournamentPlan?.startingStack ?? 1000;
      p.buyIn = p.stack;
    }
  }
  if (waiting.length) r.version++;
  transferHost(r);
}

function updateChampion(r) {
  if (r.mode !== 'tournament' || !r.hand || r.champion) return;
  const remaining = r.players.filter(p => seated(p) && !p.forfeited && p.stack > 0);
  if (remaining.length === 1) r.champion = remaining[0].name;
}

function splitPots(r, live) {
  const pots = new Map();
  const refunds = [];
  let previous = 0;
  const levels = [...new Set(r.players.map(p => p.paid))].sort((a, b) => a - b);
  for (const level of levels) {
    const contributors = r.players.filter(p => p.paid >= level);
    const pot = (level - previous) * contributors.length;
    previous = level;
    if (!pot) continue;
    if (contributors.length === 1 && !contributors[0].folded) {
      refunds.push({ player: contributors[0], amount: pot });
      continue;
    }
    const eligible = contributors.filter(p => !p.folded);
    const contenders = eligible.length ? eligible : live.filter(p => p.paid === Math.max(...live.map(q => q.paid)));
    const key = contenders.map(p => p.id).join(',');
    const amount = (pots.get(key)?.pot ?? 0) + pot;
    pots.set(key, { contenders, pot: amount });
  }
  return { pots, refunds };
}

function finish(r) {
  const live = r.players.filter(p => !p.folded);
  const winnings = new Map();
  r.showdown = live.length > 1;
  const scores = new Map(r.showdown ? live.map(p => [p.id, score([...p.cards, ...r.board])]) : []);
  const { pots, refunds } = splitPots(r, live);
  for (const { player, amount } of refunds) player.stack += amount;
  for (const { contenders, pot } of pots.values()) {
    const best = Math.max(...contenders.map(p => scores.get(p.id) ?? 0));
    const winners = contenders.filter(p => (scores.get(p.id) ?? 0) === best);
    const order = [...winners.filter(p => p.id > r.dealer), ...winners.filter(p => p.id <= r.dealer)];
    order.forEach((p, i) => {
      const amount = Math.floor(pot / order.length) + Number(i < pot % order.length);
      p.stack += amount;
      winnings.set(p.id, (winnings.get(p.id) ?? 0) + amount);
    });
  }
  r.winners = [...winnings].map(([id, amount]) => {
    const p = r.players.find(p => p.id === id);
    if (r.showdown) p.shown = 3;
    event(r, p, 'win', amount, r.showdown ? [...p.cards, ...r.board] : []);
    return { id, name: p.name, amount, cards: r.showdown ? p.cards : [] };
  });
  r.result = r.winners.map(({ name, amount }) => `${name}: +${amount}`).join(', ');
  recordResults(r);
  updateChampion(r);
  r.players.forEach(p => { p.bet = 0; p.paid = 0; });
  r.turn = -1;
  r.deadline = null;
  r.runoutAt = null;
  seatWaiting(r);
}

function advance(r, from) {
  const live = r.players.filter(p => !p.folded);
  if (live.length === 1) return finish(r);
  const able = live.filter(ready);
  if (able.length === 1) r.wager = Math.max(...live.map(p => p.bet));
  const upcoming = next(r, from, p => ready(p) && (p.bet < r.wager || (able.length > 1 && p.acted === null)));
  if (upcoming) {
    r.turn = upcoming.id;
    r.deadline = null;
    return;
  }
  if (live.some(p => !p.stack) && (able.length <= 1 || r.board.length === 5)) {
    live.forEach(p => { p.shown = 3; });
    r.runoutAt = Date.now() + (r.board.length === 4 ? runoutRiverMs : runoutStepMs);
  }
  r.turn = -2;
  r.deadline = null;
}

function dealStreet(deck, boardLength) {
  deck.shift();
  return deck.splice(0, boardLength ? 1 : 3);
}

function canRabbit(r, me) {
  return !me.spectator && me.id === r.host && r.turn === -1 && r.winners.length > 0 && !r.showdown &&
    [0, 3, 4].includes(r.board.length) && r.rabbit.length === 0;
}

function openStreet(r) {
  r.board.push(...dealStreet(r.deck, r.board.length));
  r.wager = 0;
  r.raise = r.bigBlind;
  r.players.forEach(p => { p.bet = 0; p.acted = null; });
}

function nextStreet(r) {
  if (r.board.length === 5) return finish(r);
  openStreet(r);
  advance(r, r.dealer);
}

function start(r) {
  if (r.champion) return fail('Турнир завершён');
  const tournament = r.mode === 'tournament' && r.hand > 0;
  const players = r.players.filter(p => seated(p) && (tournament || (present(p) && !away(p))) && p.stack > 0 && !p.sittingOut);
  if (players.length < 2) return fail('Нужно минимум два игрока с фишками');
  if (r.tournamentPlan) {
    const now = Date.now();
    const plan = r.tournamentPlan;
    plan.startedAt ??= now;
    plan.level = Math.max(plan.level, dueLevel(plan, now));
    r.bigBlind = plan.levels[plan.level].bigBlind;
  } else if (r.mode === 'tournament') {
    r.bigBlind = tournamentStakes[Math.min(Math.floor(r.hand / 5), tournamentStakes.length - 1)];
  }
  r.deck = deck();
  r.board = [];
  r.rabbit = [];
  r.result = '';
  r.winners = [];
  r.showdown = false;
  r.hand++;
  r.players.forEach(p => {
    const dealt = players.includes(p);
    Object.assign(p, { bet: 0, paid: 0, folded: !dealt, acted: null, shown: 0, cards: [], hideOwnCards: false });
  });
  const eligible = p => !p.folded;
  r.dealer = next(r, r.dealer, eligible).id;
  if (players.length === 2 && r.bb !== -1) {
    const big = next(r, r.bb, eligible);
    r.dealer = next(r, big.id, eligible).id;
  }
  for (let round = 0; round < 2; round++) {
    let seat = r.dealer;
    for (let i = 0; i < players.length; i++) {
      const p = next(r, seat, eligible);
      p.cards.push(r.deck.shift());
      seat = p.id;
    }
  }
  const small = players.length === 2 ? players.find(p => p.id === r.dealer) : next(r, r.dealer, eligible);
  const big = next(r, small.id, eligible);
  r.sb = small.id;
  r.bb = big.id;
  pay(small, r.bigBlind / 2);
  event(r, small, small.stack === 0 ? 'allin' : 'sb', small.bet);
  pay(big, r.bigBlind);
  event(r, big, big.stack === 0 ? 'allin' : 'bb', big.bet);
  r.wager = r.raise = r.bigBlind;
  advance(r, big.id);
}

function limits(r, p) {
  const total = p.bet + p.stack;
  const max = total > r.wager && (p.acted === null || r.wager - p.acted >= r.raise) &&
    r.players.some(other => other !== p && ready(other)) ? total : 0;
  return { call: Math.min(p.stack, Math.max(0, r.wager - p.bet)), min: max ? Math.min(max, r.wager + r.raise) : 0, max };
}

function move(r, p, action, amount) {
  const before = p.bet;
  const kind = action === 'raise' && r.wager === 0 ? 'bet' : action === 'call' && p.bet === r.wager ? 'check' : action;
  if (action === 'fold') p.folded = true;
  if (action === 'call') pay(p, r.wager - p.bet);
  if (action === 'raise') {
    const { min, max } = limits(r, p);
    if (!max || !Number.isSafeInteger(amount) || amount < min || amount > max) return fail('Недопустимая ставка');
    pay(p, amount - p.bet);
    const increase = amount - r.wager;
    p.priorRaise = r.raise;
    if (increase >= r.raise) r.raise = increase;
    r.wager = amount;
  }
  event(r, p, p.stack === 0 && action !== 'fold' ? 'allin' : kind, p.bet - before);
  p.acted = r.wager;
  advance(r, p.id);
  r.version++;
}

function disconnect(r, p, forfeit = false) {
  const bettingOver = r.runoutAt !== null || (r.turn === -2 && (r.board.length === 5 || r.players.filter(ready).length <= 1));
  if (forfeit) {
    if (r.turn !== -1 && !p.folded && (bettingOver || !p.stack)) return fail('Дождись вскрытия перед выходом из турнира');
    p.forfeited = true;
  }
  p.left = true;
  if (r.turn !== -1 && !bettingOver && ready(p)) {
    p.folded = true;
    event(r, p, 'fold');
    const others = r.players.filter(other => other !== p);
    const matched = Math.max(r.board.length ? 0 : r.bigBlind, ...others.map(other => other.bet));
    if (p.bet > matched) {
      const refund = p.bet - matched;
      p.stack += refund;
      p.paid -= refund;
      r.wager = p.bet = matched;
      r.raise = p.priorRaise;
    }
    const { turn, deadline } = r;
    const street = r.board.length;
    if (turn >= 0 || r.players.filter(ready).length <= 1) advance(r, turn - 1);
    if (r.turn === turn && street === r.board.length) r.deadline = deadline;
  }
  if (p.forfeited) p.stack = 0;
  if (r.turn === -1) updateChampion(r);
  seatWaiting(r);
  transferHost(r);
  r.version++;
}

function tick(r) {
  const now = Date.now();
  for (const p of r.players) {
    if (!present(p) || now - p.activeAt < absentMs) continue;
    p.expired = true;
    if (!p.spectator && r.mode === 'tournament' && r.hand) continue;
    if (p.spectator) p.left = true;
    else disconnect(r, p);
  }
  seatWaiting(r);
  transferHost(r);
  if (r.runoutAt !== null && now >= r.runoutAt) {
    if (r.board.length === 5) finish(r);
    else {
      openStreet(r);
      r.runoutAt = now + (r.board.length === 4 ? runoutRiverMs : runoutStepMs);
    }
    r.version++;
  }
  const p = r.players.find(p => p.id === r.turn);
  if (p && (p.expired || (r.deadline != null && now >= r.deadline))) move(r, p, p.bet === r.wager ? 'call' : 'fold');
}

function touch(p, action, { tab, visible, activity }) {
  const now = Date.now();
  if (action !== 'poll' || activity === true) p.activeAt = now;
  if (visible !== false) {
    p.visibleAt = now;
    p.visibleTab = tab;
  } else if (p.visibleTab === tab) {
    p.visibleAt = 0;
  }
}

function view(r, me) {
  const players = r.players.filter(p => !p.left || (r.turn !== -1 && p.cards.length)).map(p => ({
    id: p.id, name: p.name, stack: p.spectator ? 0 : p.stack, spectator: Boolean(p.spectator), away: away(p), bet: p.bet, folded: p.folded, sittingOut: p.sittingOut,
    shown: p.shown, cards: p === me && p.hideOwnCards ? [] : p.cards.map((card, i) => p === me || p.shown & (1 << i) ? card : '??'),
  }));
  const split = r.turn === -2 ? splitPots(r, r.players.filter(p => !p.folded)) : null;
  return {
    pots: split ? [...split.pots.values()].map(({ pot }) => pot) : [],
    refund: split?.refunds[0]?.amount ?? 0,
    runout: r.runoutAt !== null && split ? { contenders: [...split.pots.values()].map(({ contenders }) => contenders.map(p => p.id)) } : null,
    room: r.room, me: me?.id ?? null, version: r.version, hand: r.hand, players, dealer: r.dealer, turn: r.turn,
    host: r.host, sb: r.sb, bb: r.bb, bigBlind: r.bigBlind, mode: r.mode, champion: r.champion, events: r.events,
    seconds: r.turn === -1 || r.deadline == null ? 0 : Math.max(0, Math.ceil((r.deadline - Date.now()) / 1000)),
    board: r.board, rabbit: r.rabbit, canRabbit: Boolean(me && canRabbit(r, me)), pot: r.players.reduce((sum, p) => sum + p.paid, 0),
    ...(r.turn === me?.id ? limits(r, me) : { call: 0, min: 0, max: 0 }),
    ...(r.tournamentPlan && { tournamentPlan: viewTournament(r.tournamentPlan, r.champion) }),
    ...(!me && { stats: eveningStats(r) }),
    result: r.result, showdown: Boolean(r.showdown), winners: r.winners, messages: r.messages, throwables, canWatch: true,
  };
}

function addPlayer(r, token, name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 24) return fail('Имя от 1 до 24 символов');
  let previous = r.players.find(p => p.token === token);
  const named = r.players.find(p => p !== previous && p.name.toLowerCase() === name.trim().toLowerCase());
  if (named) {
    if (previous || r.mode !== 'cash' || (!named.expired && (!named.left || Date.now() - named.activeAt < absentMs)) ||
      (r.turn !== -1 && !named.folded && named.cards.length && named.shown !== 3)) return fail('Это имя уже занято');
    if (named.shown !== 3) named.hideOwnCards = true;
    previous = named;
    previous.token = token;
  }
  if (!previous && r.players.length >= 60) return fail('Слишком много участников стола');
  if (previous && !previous.left) {
    previous.expired = false;
    touch(previous, 'join', {});
    return;
  }
  const occupied = previous && !previous.spectator && r.turn !== -1 && previous.cards.length;
  const tournamentSeat = previous && !previous.spectator && previous.forfeited;
  if (previous) {
    Object.assign(previous, { left: false, expired: false });
    touch(previous, 'join', {});
    if (!occupied && !tournamentSeat) {
      Object.assign(previous, { spectator: true, folded: true, bet: 0, paid: 0, cards: [], shown: 0 });
    }
  } else {
    r.players.push({ id: ++r.seat, token, name: name.trim(), stack: null, spectator: true, bet: 0, paid: 0,
      buyIn: 0, hands: 0, wins: 0, streak: 0, cards: [], shown: 0, folded: true, sittingOut: false, activeAt: Date.now(), visibleAt: Date.now() });
  }
  seatWaiting(r);
}

export function poker(body) {
  if (!body || typeof body !== 'object') return fail('Неверный запрос');
  const { action, token, room, name, version, amount, text, target, mask, sittingOut, mode = 'cash' } = body;
  const { durationMinutes, startingStack } = body;
  const customTournament = durationMinutes !== undefined || startingStack !== undefined;
  if (action === 'tournamentPlan') {
    const plan = customTournament ? makeTournamentPlan(durationMinutes, startingStack) : makeTournamentPlan(60, 1000);
    return { limits: tournamentLimits, ...(plan ? { plan } : fail('Недопустимые настройки турнира')) };
  }
  let r = rooms.get(room);
  if (action === 'watch') return r ? view(r) : fail('Стол не найден');
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) return fail('Неверный токен');
  if (action === 'create') {
    if (!['cash', 'tournament'].includes(mode)) return fail('Неверный режим игры');
    const plan = mode === 'tournament' && customTournament ? makeTournamentPlan(durationMinutes, startingStack) : null;
    if (mode === 'tournament' && customTournament && !plan) return fail('Недопустимые настройки турнира');
    const existing = [...rooms.values()].find(table => table.players.some(p => p.token === token && present(p)));
    if (existing) {
      const p = existing.players.find(p => p.token === token && present(p));
      touch(p, action, body);
      return view(existing, p);
    }
    while (creations.length && Date.now() - creations[0] >= 60_000) creations.shift();
    if (rooms.size >= 1000 || creations.length >= 30) return fail('Слишком много столов');
    let code;
    do { code = randomBytes(12).toString('hex').toUpperCase(); } while (rooms.has(code));
    r = { room: code, players: [], version: 0, hand: 0, seat: -1, dealer: -1, turn: -1,
      host: -1, sb: -1, bb: -1, bigBlind: 10, mode, champion: null, board: [], rabbit: [], result: '', winners: [], messages: [], messageId: 0,
      events: [], eventId: 0, deadline: null, runoutAt: null, seen: Date.now() };
    if (plan) {
      r.tournamentPlan = { ...plan, startedAt: null, level: 0 };
      r.bigBlind = plan.levels[0].bigBlind;
    }
    r.stats = { hands: 0, recordPot: null, bestHand: null, bestStreak: null };
    const error = addPlayer(r, token, name);
    if (error) return error;
    touch(r.players[0], action, body);
    rooms.set(code, r);
    creations.push(Date.now());
    return view(r, r.players[0]);
  }
  if (!r) return fail('Стол не найден');
  tick(r);
  let p = r.players.find(p => p.token === token);
  if (action === 'join' && (!p || p.left || p.expired)) {
    const error = addPlayer(r, token, name);
    if (error) return error;
    p = r.players.find(p => p.token === token);
  }
  if (p?.expired) return fail('Вы отключены за бездействие');
  if (!p || p.left) return fail('Вы не за этим столом');
  touch(p, action, body);
  r.seen = Date.now();
  transferHost(r);
  if (action === 'poll' || action === 'join') return view(r, p);
  if (action === 'say' || action === 'throw') {
    if (typeof text !== 'string' || !text.trim() || text.length > 200 ||
        (action === 'throw' && (!throwables.includes(text) || !r.players.some(other => other.id === target && !other.left)))) {
      return fail('Неверное сообщение');
    }
    if (p.lastMessage && Date.now() - p.lastMessage < 500) return fail('Слишком часто');
    p.lastMessage = Date.now();
    r.messages.push({ id: ++r.messageId, from: p.id, name: p.name, text: text.trim(), ...(action === 'throw' ? { target } : {}) });
    if (r.messages.length > 50) r.messages.shift();
  } else if (action === 'leave') {
    if (p.spectator) {
      p.left = true;
      if (r.runoutAt === null && r.players.every(other => other.left)) rooms.delete(r.room);
      return view(r, p);
    }
    const error = disconnect(r, p, r.mode === 'tournament' && r.hand > 0);
    if (error) return error;
    if (r.runoutAt === null && r.players.every(other => other.left)) rooms.delete(r.room);
  } else {
    if (p.spectator) return fail('Зритель не может управлять игрой');
    if (version !== r.version) return fail('Состояние стола изменилось');
    if (action === 'clock') {
      if (r.turn < 0 || r.deadline != null) return fail('Таймер недоступен');
      r.deadline = Date.now() + turnMs;
    } else if (action === 'rabbit') {
      if (!canRabbit(r, p)) return fail('Оставшиеся карты недоступны');
      const remainingDeck = [...r.deck];
      while (r.board.length + r.rabbit.length < 5) {
        r.rabbit.push(...dealStreet(remainingDeck, r.board.length + r.rabbit.length));
      }
      r.version++;
    } else if (action === 'sitout') {
      if (r.mode === 'tournament') return fail('В турнире нельзя пропускать раздачи');
      if (typeof sittingOut !== 'boolean') return fail('Неверное состояние паузы');
      p.sittingOut = sittingOut;
      r.version++;
    } else if (action === 'start' || action === 'next' || action === 'credit' || action === 'stakes') {
      if (p.id !== r.host) return fail('Только ведущий');
      if (action === 'next') {
        if (r.runoutAt !== null || r.turn !== -2) return fail('Раунд ещё не завершён');
        nextStreet(r);
        r.version++;
        return view(r, p);
      }
      if (r.turn !== -1) return fail('Раздача уже идёт');
      if (action === 'stakes') {
        if (r.mode === 'tournament') return fail('Блайнды в турнире растут автоматически');
        if (!stakes.includes(amount)) return fail('Недопустимый размер блайндов');
        r.bigBlind = amount;
        r.version++;
        return view(r, p);
      }
      if (action === 'credit') {
        if (r.mode === 'tournament') return fail('В турнире нет пополнений');
        const recipient = r.players.find(other => other.id === target && seated(other));
        if (!recipient || recipient.stack !== 0 || !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000) {
          return fail('Недопустимое пополнение');
        }
        recipient.stack = amount;
        recipient.buyIn += amount;
        event(r, recipient, 'credit', amount);
        r.version++;
        return view(r, p);
      }
      const error = start(r);
      if (error) return error;
      r.version++;
    } else if (action === 'reveal') {
      if (r.turn !== -1 || p.hideOwnCards || p.cards.length !== 2 || ![1, 2, 3].includes(mask)) return fail('Карты недоступны');
      p.shown |= mask;
      recordPublicHand(r, p);
      const winner = r.winners.find(w => w.id === p.id);
      if (winner && p.shown === 3) {
        winner.cards = p.cards;
        const payout = r.events.find(e => e.hand === r.hand && e.kind === 'win' && e.from === p.id);
        if (payout) payout.cards = [...p.cards, ...r.board];
      }
      r.version++;
    } else {
      if (r.turn !== p.id) return fail('Сейчас не ваш ход');
      if (!['fold', 'call', 'raise'].includes(action)) return fail('Неизвестное действие');
      const error = move(r, p, action, amount);
      if (error) return error;
    }
  }
  return view(r, p);
}

setInterval(() => {
  for (const [code, r] of rooms) {
    if (Date.now() - r.seen > 3_600_000) rooms.delete(code);
    else tick(r);
  }
}, 1000).unref();
