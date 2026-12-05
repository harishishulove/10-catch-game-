const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = new Map();
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

const rankValue = r => RANKS.indexOf(r);

function makeDeck() {
  return SUITS.flatMap(s => RANKS.map(r => ({
    suit: s,
    rank: r,
    id: r + s
  })));
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newRoom(code, socketId, name) {
  return {
    code,
    host: socketId,
    players: [{ socketId, name }, null, null, null, null, null],
    started: false,
    dealer: 0,
    dealerTeam: 0,
    leader: null,
    turn: null,
    hands: [],
    trick: [],
    roundTarget: 0,
    closedCards: [],
    trump: null,
    trumpCard: null,
    ledSuit: null,
    scores: { A: 0, B: 0 },
    captured: { A: [], B: [] },
    message: ''
  };
}

function publicState(room) {
  return {
    code: room.code,
    hostSeat: room.players.findIndex(
      p => p && p.socketId === room.host
    ) + 1,

    players: room.players.map((p, i) => ({
      seat: i + 1,
      name: p?.name || 'Waiting...',
      team: i % 2 === 0 ? 'A' : 'B',
      connected: !!p,
      cardCount: room.hands[i]?.length || 0
    })),

    started: room.started,
    dealer: room.dealer + 1,
    leader: room.leader == null ? null : room.leader + 1,
    turn: room.turn == null ? null : room.turn + 1,

    trick: room.trick.map(x => ({
      seat: x.seat + 1,
      card: x.card
    })),

    trump: room.trump,
    trumpCard: room.trumpCard,
    closedCount: room.closedCards.length,

    scores: room.scores,
    captured: room.captured,
    message: room.message || ''
  };
}

function emitRoom(room) {
  room.players.forEach((p, i) => {
    if (!p) return;

    io.to(p.socketId).emit('state', {
      ...publicState(room),
      mySeat: i + 1,
      isHost: p.socketId === room.host,
      hand: room.started ? room.hands[i] : []
    });
  });
}

function nextActiveSeat(room, fromSeat, includeStart = false) {
  for (let step = includeStart ? 0 : 1; step < 6; step++) {
    const seat = (fromSeat + step) % 6;

    if (room.hands[seat] && room.hands[seat].length > 0) {
      return seat;
    }
  }

  return null;
}

function deal(room) {
  const deck = shuffle(makeDeck());
  room.hands = Array.from({ length: 6 }, () => []);

  // Original dealing order:
  // Dealer and player immediately before dealer receive 8.
  // Other four players receive 9.
  const shortSeats = new Set([
    room.dealer,
    (room.dealer + 5) % 6
  ]);

  const counts = Array.from({ length: 6 }, (_, i) =>
    shortSeats.has(i) ? 8 : 9
  );

  let pos = 0;

  for (let n = 0; n < 9; n++) {
    for (let step = 1; step <= 6; step++) {
      const seat = (room.dealer + step) % 6;

      if (room.hands[seat].length < counts[seat]) {
        room.hands[seat].push(deck[pos++]);
      }
    }
  }

  // First round: Ace of Spades holder starts.
  const aceSeat = room.hands.findIndex(hand =>
    hand.some(card => card.id === 'A♠')
  );

  room.leader = aceSeat;
  room.turn = aceSeat;

  room.trick = [];
  room.roundTarget = 6;
  room.closedCards = [];
  room.trump = null;
  room.trumpCard = null;
  room.ledSuit = null;
  room.started = true;
  room.message = 'Game started – Ace of Spades starts';
}

function compareCards(a, b, trump, ledSuit) {
  const aTrump = trump && a.suit === trump;
  const bTrump = trump && b.suit === trump;

  // Trump beats every non-trump suit.
  if (aTrump !== bTrump) {
    return aTrump ? 1 : -1;
  }

  // Compare rank if both cards are trump.
  if (aTrump && bTrump) {
    return rankValue(a.rank) - rankValue(b.rank);
  }

  const aLed = a.suit === ledSuit;
  const bLed = b.suit === ledSuit;

  if (aLed !== bLed) {
    return aLed ? 1 : -1;
  }

  if (aLed && bLed) {
    return rankValue(a.rank) - rankValue(b.rank);
  }

  return 0;
}

function playCard(room, seat, cardId) {
  if (!room.started || room.turn !== seat) {
    return { error: 'Not your turn' };
  }

  const hand = room.hands[seat];
  const index = hand.findIndex(c => c.id === cardId);

  if (index < 0) {
    return { error: 'Card not in your hand' };
  }

  const card = hand[index];

  // Follow the led suit whenever possible.
  if (
    room.ledSuit &&
    card.suit !== room.ledSuit &&
    hand.some(c => c.suit === room.ledSuit)
  ) {
    return { error: 'You must follow the led suit' };
  }

  hand.splice(index, 1);

  if (!room.ledSuit) {
    room.ledSuit = card.suit;
  } else if (!room.trump && card.suit !== room.ledSuit) {
    // First off-suit card establishes trump.
    room.trump = card.suit;
    room.trumpCard = { ...card };
  }

  room.trick.push({ seat, card });

  // Wait for all players who have cards in this round.
  if (room.trick.length < room.roundTarget) {
    room.turn = nextActiveSeat(room, seat);

    if (room.turn === null) {
      return { error: 'No active player found' };
    }

    return { done: false };
  }

  // Find the highest card in this round.
  let highest = room.trick[0];

  for (const play of room.trick.slice(1)) {
    if (
      compareCards(
        play.card,
        highest.card,
        room.trump,
        room.ledSuit
      ) > 0
    ) {
      highest = play;
    }
  }

  // All tens in this round go to the highest-card player's team.
  const team = highest.seat % 2 === 0 ? 'A' : 'B';

  const tens = room.trick
    .filter(x => x.card.rank === '10')
    .map(x => x.card);

  room.captured[team].push(...tens);
  room.scores[team] += tens.length;

  // Move all played cards into the closed pile.
  room.closedCards.push(...room.trick.map(x => x.card));

  room.message =
    `Highest card: Player ${highest.seat + 1}` +
    (tens.length
      ? ` | Team ${team} caught ${tens.length} ten(s)`
      : ' | No tens caught');

  // Next round starts with the highest-card player,
  // if they still have a card.
  const nextTarget = room.hands.filter(h => h.length > 0).length;

  room.leader = highest.seat;
  room.turn = nextTarget > 0
    ? nextActiveSeat(room, highest.seat, true)
    : null;

  room.trick = [];
  room.ledSuit = null;
  room.roundTarget = nextTarget;

  // Deal ends when no player has any cards left.
  if (nextTarget === 0) {
    room.started = false;

    if (room.scores.A === 4 || room.scores.B === 4) {
      room.message +=
        ` — COURT! Team ${room.scores.A === 4 ? 'A' : 'B'}`;
    } else if (room.scores.A === 2 && room.scores.B === 2) {
      room.message += ' — Draw (2–2)';
    }

    // Preserve the original dealer-team rotation.
    if (room.scores.A === 2 && room.scores.B === 2) {
      // Same dealer after a draw.
    } else if (room.dealerTeam === 0 && room.scores.A === 4) {
      room.dealerTeam = 1;
      room.dealer = 1;
    } else if (room.dealerTeam === 1 && room.scores.B === 4) {
      room.dealerTeam = 0;
      room.dealer = 0;
    } else {
      room.dealer = (room.dealer + 2) % 6;
    }

    room.message += ` | Next dealer: Player ${room.dealer + 1}`;
  }

  return { done: true };
}

io.on('connection', socket => {
  socket.on('createRoom', ({ name }) => {
    let code;

    do {
      code = String(crypto.randomInt(100000, 1000000));
    } while (rooms.has(code));

    const room = newRoom(
      code,
      socket.id,
      (name || 'Player 1').slice(0, 20)
    );

    rooms.set(code, room);
    socket.join(code);

    socket.emit('joined', { code, seat: 1 });
    emitRoom(room);
  });

  socket.on('joinRoom', ({ code, name }) => {
    const room = rooms.get(String(code || '').trim());

    if (!room) {
      return socket.emit('errorMsg', 'Room not found');
    }

    if (room.started) {
      return socket.emit('errorMsg', 'Game already started');
    }

    const seat = room.players.findIndex(p => !p);

    if (seat < 0) {
      return socket.emit('errorMsg', 'Room is full');
    }

    room.players[seat] = {
      socketId: socket.id,
      name: (name || `Player ${seat + 1}`).slice(0, 20)
    };

    socket.join(room.code);
    socket.emit('joined', { code: room.code, seat: seat + 1 });

    emitRoom(room);
  });

  socket.on('startGame', () => {
    const room = [...rooms.values()].find(
      r => r.host === socket.id
    );

    if (!room) return;

    if (room.started) {
      return socket.emit('errorMsg', 'Game already started');
    }

    if (room.players.some(p => !p)) {
      return socket.emit('errorMsg', 'Need all 6 players');
    }

    room.scores = { A: 0, B: 0 };
    room.captured = { A: [], B: [] };

    deal(room);
    emitRoom(room);
  });

  socket.on('playCard', ({ code, cardId }) => {
    const room = rooms.get(code);
    if (!room) return;

    const seat = room.players.findIndex(
      p => p && p.socketId === socket.id
    );

    if (seat < 0) return;

    const result = playCard(room, seat, cardId);

    if (result.error) {
      socket.emit('errorMsg', result.error);
    } else {
      emitRoom(room);
    }
  });

  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      const index = room.players.findIndex(
        p => p && p.socketId === socket.id
      );

      if (index < 0) continue;

      room.players[index] = null;

      if (room.host === socket.id) {
        const next = room.players.find(p => p);
        room.host = next ? next.socketId : null;
      }

      room.message = `Player ${index + 1} disconnected`;
      emitRoom(room);
    }
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`10 Catch server listening on ${PORT}`);
});
    
