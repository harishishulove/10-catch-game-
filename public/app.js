const socket=io();
let roomCode='',mySeat=0,isHost=false;
let playerId = localStorage.getItem('tenCatchPlayerId');

if (!playerId) {
  playerId = 'P-' + Math.random().toString(36).slice(2) + Date.now();
  localStorage.setItem('tenCatchPlayerId', playerId);
}
const $=id=>document.getElementById(id);
const name=()=>$('name').value.trim()||'Player';
$('create').onclick=()=>{ $('error').textContent=''; socket.emit('createRoom',{name:name()}); };
$('join').onclick=()=>{ $('error').textContent=''; socket.emit('joinRoom',{code:$('code').value.trim(),name:name()}); };
$('start').onclick=()=>socket.emit('startGame');
socket.on('connect',()=>$('connection').textContent='Connected to game server');
socket.on('disconnect',()=>$('connection').textContent='Disconnected — reconnecting…');
socket.on('joined',d=>{roomCode=d.code;mySeat=d.seat;$('entry').hidden=true;$('game').hidden=false;$('room').textContent=roomCode;});
socket.on('state',s=>{
  mySeat=s.mySeat; isHost=!!s.isHost;
  $('players').innerHTML=s.players.map(p=>`<div class="player"><strong>P${p.seat}</strong> · Team ${p.team}<br>${escapeHtml(p.name)} ${p.connected?'🟢':'⚪'}${p.seat===s.hostSeat?' · Host':''}</div>`).join('');
  $('start').hidden=!isHost; $('start').disabled=s.started||!s.players.every(p=>p.connected);
  $('status').textContent=s.started?`Your seat: P${mySeat} · Trump: ${s.trump||'Not set'} · Turn: P${s.turn}`:'Waiting for all six players';
  $('info').textContent=`${s.message} | Team A: ${s.scores.A} tens · Team B: ${s.scores.B} tens`+(s.trick.length?' | Table: '+s.trick.map(x=>`P${x.seat} ${x.card.rank}${x.card.suit}`).join(' · '):'');
  $('hand').innerHTML=(s.hand||[]).map(c=>`<button class="card" data-card="${escapeAttr(c.id)}">${c.rank}${c.suit}</button>`).join('');
  document.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>socket.emit('playCard',{code:roomCode,cardId:b.dataset.card}));
});
socket.on('errorMsg',m=>$('error').textContent=m);
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function escapeAttr(s){return escapeHtml(s);}
