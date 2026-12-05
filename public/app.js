
const socket = io();

let roomCode = '';
let mySeat = 1;
let isHost = false;

const $ = id => document.getElementById(id);

const name = () => $('name').value.trim() || 'Player';

const EMOJIS = ['😂', '👍', '❤️', '😮', '😡', '🔥', '👏', '😭'];

function setupExtraControls() {
  if (!$('bots')) {
    const botButton = document.createElement('button');
    botButton.id = 'bots';
    botButton.textContent = 'Play with Bots';
    $('entry').appendChild(botButton);

    botButton.onclick = () => {
      $('error').textContent = '';
      socket.emit('createRoom', { name: name() });
      botButton.disabled = true;
      botButton.textContent = 'Creating bot game...';
    };
  }

  if (!$('emojiPanel')) {
    const panel = document.createElement('div');
    panel.id = 'emojiPanel';
    panel.innerHTML = `
      <h3>Emoji Chat</h3>
      <div id="emojiButtons">
        ${EMOJIS.map(e => `<button class="emoji-btn" data-emoji="${e}">${e}</button>`).join('')}
      </div>
      <div id="emojiMessages" aria-live="polite"></div>
    `;
    $('game').appendChild(panel);

    panel.querySelectorAll('.emoji-btn').forEach(button => {
      button.onclick = () => {
        socket.emit('chatEmoji', {
          code: roomCode,
          emoji: button.dataset.emoji
        });
      };
    });
  }
}

setupExtraControls();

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

  const botButton = $('bots');
  if (botButton) {
    botButton.hidden = !isHost || s.started;
  }

  $('status').textContent = s.started
    ? `Your seat: P${mySeat} · Turn: ${s.turn ? 'P' + s.turn : '-'}`
    : 'Waiting for players';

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

    if (!player || player.name === 'Waiting...') {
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
        ${isMe ? 'You' : player.cardCount + ' cards'}
      </span>
      <span class="connection-dot">
        ${player.isBot ? '🤖' : player.connected ? '🟢' : '⚪'}
      </span>
    `;
  });
}

function renderCenter(s) {
  $('centerCards').innerHTML = (s.trick || []).map(play => {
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
  $('hand').innerHTML = (s.hand || []).map(card => `
    <button
      class="card ${cardColor(card.suit)}"
      data-card="${escapeAttr(card.id)}"
      ${!s.started || s.turn !== mySeat ? 'disabled' : ''}
    >
      ${escapeHtml(card.rank)}${escapeHtml(card.suit)}
    </button>
  `).join('');

  $('hand').querySelectorAll('[data-card]').forEach(button => {
    button.onclick = () => {
      socket.emit('playCard', {
        code: roomCode,
        cardId: button.dataset.card
      });
    };
  });
}

socket.on('chatEmoji', data => {
  const messages = $('emojiMessages');
  if (!messages) return;

  const item = document.createElement('div');
  item.className = 'emoji-message';
  item.textContent = `P${data.seat}: ${data.emoji}`;
  messages.prepend(item);

  while (messages.children.length > 8) {
    messages.lastElementChild.remove();
  }
});

function cardColor(suit) {
  return suit === '♥' || suit === '♦'
    ? 'red-card'
    : 'black-card';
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
