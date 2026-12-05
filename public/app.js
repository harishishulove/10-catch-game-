const socket = io();

let roomCode = '';
let mySeat = 1;
let isHost = false;

const $ = id => document.getElementById(id);

const name = () => $('name').value.trim() || 'Player';

$('create').onclick = () => {
  $('error').textContent = '';
  socket.emit('createRoom', { name: name() });
};

$('join').onclick = () => {
  $('error').textContent = '';
  socket.emit('joinRoom', {
    code: $('code').value.trim(),
    name: name()
  });
};

$('start').onclick = () => socket.emit('startGame');

socket.on('connect', () => {
  $('connection').textContent = 'Connected to game server';
});

socket.on('disconnect', () => {
  $('connection').textContent = 'Disconnected — reconnecting...';
});

socket.on('joined', data => {
  roomCode = data.code;
  mySeat = data.seat;

  $('entry').hidden = true;
  $('game').hidden = false;
  $('room').textContent = roomCode;
});

socket.on('state', s => {
  mySeat = s.mySeat;
  isHost = !!s.isHost;

  $('start').hidden = !isHost;
  $('start').disabled =
    s.started || !s.players.every(p => p.connected);

  $('status').textContent = s.started
    ? `Your seat: P${mySeat} · Turn: ${s.turn ? 'P' + s.turn : '-'}`
    : 'Waiting for all six players';

  $('info').textContent =
    `${s.message || ''} | Team A: ${s.scores.A} tens · Team B: ${s.scores.B} tens`;

  renderSeats(s);
  renderCenter(s);
  renderTrump(s);
  renderClosed(s);
  renderCaptured(s);
  renderHand(s);
});

function renderSeats(s) {
  const seats = document.querySelectorAll('.player-seat');

  seats.forEach((element, relativeIndex) => {
    const actualSeat = (mySeat - 1 + relativeIndex) % 6;
    const player = s.players.find(p => p.seat === actualSeat + 1);

    if (!player) {
      element.innerHTML = '<span>Waiting...</span>';
      return;
    }

    const isMe = player.seat === mySeat;
    const isTurn = s.started && s.turn === player.seat;

    element.className = 'player-seat';
    if (isMe) element.classList.add('my-seat');
    if (isTurn) element.classList.add('current-turn');

    element.innerHTML = `
      <strong>${escapeHtml(player.name)}</strong>
      <span class="team-name">Team ${player.team}</span>
      <span class="player-count">
        ${isMe ? 'You' : (player.cardCount ?? 0) + ' cards'}
      </span>
      <span class="connection-dot">
        ${player.connected ? '🟢' : '⚪'}
      </span>
    `;
  });
}

function renderCenter(s) {
  const area = $('centerCards');

  area.innerHTML = (s.trick || []).map(play => {
    const card = play.card;

    return `
      <div class="played-card ${cardColor(card.suit)}">
        <small>P${play.seat}</small>
        <strong>${escapeHtml(card.rank)}${escapeHtml(card.suit)}</strong>
      </div>
    `;
  }).join('');
}

function renderTrump(s) {
  const card = s.trumpCard;

  $('trumpCard').innerHTML = card
    ? `<strong class="${cardColor(card.suit)}">${escapeHtml(card.rank)}${escapeHtml(card.suit)}</strong>`
    : '?';
}

function renderClosed(s) {
  $('closedCards').textContent = s.closedCount || 0;
}

function renderCaptured(s) {
  renderTeamSlots('teamASlots', s.captured?.A || []);
  renderTeamSlots('teamBSlots', s.captured?.B || []);
}

function renderTeamSlots(id, cards) {
  const slots = $(id).querySelectorAll('span');

  slots.forEach((slot, index) => {
    const card = cards.filter(c => c.rank === '10')[index];

    slot.className = card ? cardColor(card.suit) : '';
    slot.textContent = card ? `10${card.suit}` : '';
  });
}

function renderHand(s) {
  const hand = $('hand');

  hand.innerHTML = (s.hand || []).map(card => `
    <button
      class="card ${cardColor(card.suit)}"
      data-card="${escapeAttr(card.id)}"
      ${!s.started || s.turn !== mySeat ? 'disabled' : ''}
    >
      ${escapeHtml(card.rank)}${escapeHtml(card.suit)}
    </button>
  `).join('');

  hand.querySelectorAll('[data-card]').forEach(button => {
    button.onclick = () => {
      socket.emit('playCard', {
        code: roomCode,
        cardId: button.dataset.card
      });
    };
  });
}

function cardColor(suit) {
  return suit === '♥' || suit === '♦' ? 'red-card' : 'black-card';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}

socket.on('errorMsg', message => {
  $('error').textContent = message;
});
