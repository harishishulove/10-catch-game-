const socket = io();

let roomCode = '';
let mySeat = 1;
let isHost = false;

const $ = id => document.getElementById(id);

const EMOJIS = ['😂', '👍', '❤️', '😮', '😡', '🔥', '👏', '😭'];

function playerName() {
  return $('name').value.trim() || 'Player';
}

function setupControls() {
  $('bots').onclick = () => {
    $('error').textContent = '';
    $('bots').disabled = true;
    $('bots').textContent = 'Starting bot game...';
    socket.emit('startWithBots');
  };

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
      btn.onclick = () => socket.emit('chatEmoji', {
        code: roomCode,
        emoji
      });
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

$('create').onclick = () => {
  $('error').textContent = '';
  socket.emit('createRoom', { name: playerName() });
};

$('join').onclick = () => {
  $('error').textContent = '';
  socket.emit('joinRoom', {
    code: $('code').value.trim(),
    name: playerName()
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
  $('start').disabled = s.started || !s.players.every(p => p.connected);

  $('bots').hidden = !isHost || s.started;

  if (!s.started) {
    $('bots').disabled = false;
    $('bots').textContent = 'Play with Bots';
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
  document.querySelectorAll('.player-seat').forEach((element, relativeIndex) => {
    const actualSeat = (mySeat - 1 + relativeIndex) % 6;
    const player = s.players.find(p => p.seat === actualSeat + 1);

    element.className = 'player-seat';

    if (!player || !player.connected) {
      element.textContent = 'Waiting';
      return;
    }

    if (player.seat === mySeat) {
      element.classList.add('my-seat');
    }

    if (s.started && s.turn === player.seat) {
      element.classList.add('current-turn');
    }

    const team = String(player.team || '').toUpperCase();
    const count = player.cardCount ?? 0;

    element.innerHTML = `
      <span class="player-name">
        ${escapeHtml(player.name)}
      </span>

      <small class="team-badge team-${team.toLowerCase()}">
        ${escapeHtml(team ? 'TEAM ' + team : '')}
      </small>

      <small class="card-count">
        🂠 ${count}
      </small>
    `;
  });
}

function renderCenter(s) {
  $('centerCards').innerHTML = (s.trick || []).map(play => {
    const player = s.players.find(p => p.seat === play.seat);
    const name = player ? player.name : `P${play.seat}`;

    return `
      <div class="played-card ${cardColor(play.card.suit)}">
        <small title="${escapeAttr(name)}">${escapeHtml(name)}</small>
        <strong>${escapeHtml(play.card.rank)}${escapeHtml(play.card.suit)}</strong>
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
    <button class="card ${cardColor(card.suit)}"
      data-card="${escapeAttr(card.id)}"
      ${!s.started || s.turn !== mySeat ? 'disabled' : ''}>
      ${escapeHtml(card.rank)}${escapeHtml(card.suit)}
    </button>
  `).join('');

  $('hand').querySelectorAll('[data-card]').forEach(button => {
    button.onclick = () => socket.emit('playCard', {
      code: roomCode,
      cardId: button.dataset.card
    });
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
  $('bots').disabled = false;
  $('bots').textContent = 'Play with Bots';
});
