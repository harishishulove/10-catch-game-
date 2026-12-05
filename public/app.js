const socket = io();

let roomCode = '';
let mySeat = 1;
let isHost = false;

const $ = id => document.getElementById(id);

const EMOJIS = ['😂', '👍', '❤️', '😮', '😡', '🔥', '👏', '😭'];

function playerName() {
  return $('name').value.trim() || 'Player';
}

// CREATE BOT BUTTON AND EMOJI CHAT
function setupControls() {
  if (!$('bots')) {
    const btn = document.createElement('button');
    btn.id = 'bots';
    btn.textContent = 'Play with Bots';
    btn.hidden = true;
    $('start').insertAdjacentElement('afterend', btn);

    btn.onclick = () => {
      $('error').textContent = '';
      btn.disabled = true;
      btn.textContent = 'Starting bot game...';
      socket.emit('startWithBots');
    };
  }

  if (!$('emojiPanel')) {
    const panel = document.createElement('div');
    panel.id = 'emojiPanel';

    const heading = document.createElement('h3');
    heading.textContent = 'Emoji Chat';
    panel.appendChild(heading);

    const buttons = document.createElement('div');
    buttons.id = 'emojiButtons';

    EMOJIS.forEach(emoji => {
      const btn = document.createElement('button');
      btn.className = 'emoji-btn';
      btn.textContent = emoji;

      btn.onclick = () => {
        socket.emit('chatEmoji', {
          code: roomCode,
          emoji
        });
      };

      buttons.appendChild(btn);
    });

    panel.appendChild(buttons);

    const messages = document.createElement('div');
    messages.id = 'emojiMessages';
    messages.setAttribute('aria-live', 'polite');
    panel.appendChild(messages);

    $('game').appendChild(panel);
  }
}

setupControls();

// CREATE ROOM
$('create').onclick = () => {
  $('error').textContent = '';
  socket.emit('createRoom', {
    name: playerName()
  });
};

// JOIN ROOM
$('join').onclick = () => {
  $('error').textContent = '';
  socket.emit('joinRoom', {
    code: $('code').value.trim(),
    name: playerName()
  });
};

// NORMAL SIX PLAYER START
$('start').onclick = () => {
  socket.emit('startGame');
};

// CONNECTION
socket.on('connect', () => {
  $('connection').textContent = 'Connected to game server';
});

socket.on('disconnect', () => {
  $('connection').textContent = 'Disconnected — reconnecting...';
});

// ROOM JOINED
socket.on('joined', data => {
  roomCode = data.code;
  mySeat = data.seat;

  $('entry').hidden = true;
  $('game').hidden = false;
  $('room').textContent = roomCode;

  const botButton = $('bots');
  if (botButton) {
    botButton.disabled = false;
    botButton.textContent = 'Play with Bots';
  }
});

// GAME STATE
socket.on('state', s => {
  mySeat = s.mySeat;
  isHost = !!s.isHost;

  $('start').hidden = !isHost;
  $('start').disabled =
    s.started || !s.players.every(p => p.connected);

  const botButton = $('bots');

  if (botButton) {
    const hasEmptySeats = s.players.some(p => !p.connected);

    botButton.hidden =
      !isHost || s.started || !hasEmptySeats;

    if (!s.started) {
      botButton.disabled = false;
      botButton.textContent = 'Play with Bots';
    }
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

// PLAYER SEATS
function renderSeats(s) {
  const seats = document.querySelectorAll('.player-seat');

  seats.forEach((element, relativeIndex) => {
    const actualSeat = (mySeat - 1 + relativeIndex) % 6;

    const player = s.players.find(
      p => p.seat === actualSeat + 1
    );

    if (!player || !player.connected) {
      element.className = 'player-seat';
      element.innerHTML = '<span>Waiting...</span>';
      return;
    }

    const isMe = player.seat === mySeat;
    const isTurn = s.started && s.turn === player.seat;

    element.className = 'player-seat';

    if (isMe) element.classList.add('my-seat');
    if (isTurn) element.classList.add('current-turn');

    const playerLabel = player.isBot
      ? '🤖 Bot'
      : isMe
        ? 'You'
        : `${player.cardCount ?? 0} cards`;

    element.innerHTML = `
      <strong>${escapeHtml(player.name)}</strong>
      <span class="team-name">Team ${player.team}</span>
      <span class="player-count">${playerLabel}</span>
      <span class="connection-dot">
        ${player.isBot ? '🤖' : '🟢'}
      </span>
    `;
  });
}

// CENTER CARDS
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

// TRUMP CARD
function renderTrump(s) {
  const card = s.trumpCard;

  $('trumpCard').innerHTML = card
    ? `<strong class="${cardColor(card.suit)}">${escapeHtml(card.rank)}${escapeHtml(card.suit)}</strong>`
    : '?';
}

// CLOSED PILE
function renderClosed(s) {
  $('closedCards').textContent = s.closedCount || 0;
}

// CAPTURED TENS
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

// MY HAND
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

// EMOJI CHAT RECEIVE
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

// CARD COLOURS
function cardColor(suit) {
  return suit === '♥' || suit === '♦'
    ? 'red-card'
    : 'black-card';
}

// HTML SAFETY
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

// SERVER ERRORS
socket.on('errorMsg', message => {
  $('error').textContent = message;

  const botButton = $('bots');
  if (botButton) {
    botButton.disabled = false;
    botButton.textContent = 'Play with Bots';
  }
});
