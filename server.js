const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: true
  }
});
app.use(express.static('public'));
const rooms = new Map();
const SUITS = ['♠','♥','♦','♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const rankValue = r => RANKS.indexOf(r);
function makeDeck(){ return SUITS.flatMap(s => RANKS.map(r => ({suit:s, rank:r, id:r+s}))); }
function shuffle(a){ for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];} return a; }
function publicState(room){
  return { code:room.code, hostSeat:room.players.findIndex(p=>p&&p.socketId===room.host)+1, players:room.players.map((p,i)=>({seat:i+1,name:p?.name||'Waiting...',team:i%2===0?'A':'B',connected:!!p})), started:room.started,
    dealer:room.dealer+1, leader:room.leader==null?null:room.leader+1, turn:room.turn==null?null:room.turn+1,
    trick:room.trick.map(x=>({seat:x.seat+1,card:x.card})), trump:room.trump,
    scores:room.scores, message:room.message||'' };
}
function emitRoom(room){ room.players.forEach((p,i)=>{if(p) io.to(p.socketId).emit('state',{...publicState(room),mySeat:i+1,isHost:p.socketId===room.host,hand:room.started?room.hands[i]:[]});}); }
function newRoom(code,socketId,name){return {code,host:socketId,players:[{socketId,name},null,null,null,null,null],started:false,dealer:0,dealerTeam:0,leader:null,turn:null,hands:[],trick:[],trump:null,ledSuit:null,scores:{A:0,B:0},captured:{A:[],B:[]},message:''};}
function deal(room){
  const deck=shuffle(makeDeck()); room.hands=Array.from({length:6},()=>[]);
  // Dealer and the seat immediately before dealer receive 8; the other four receive 9.
  const shortSeats=new Set([room.dealer,(room.dealer+5)%6]);
  const counts=Array.from({length:6},(_,i)=>shortSeats.has(i)?8:9);
  // Deal clockwise beginning immediately after dealer.
  let pos=0; for(let n=0;n<9;n++) for(let step=1;step<=6;step++){
    const seat=(room.dealer+step)%6; if(room.hands[seat].length<counts[seat]) room.hands[seat].push(deck[pos++]);
  }
  room.leader=(room.dealer+1)%6; room.turn=room.leader; room.trick=[]; room.trump=null; room.ledSuit=null; room.started=true; room.message='Game started';
}
function compareCards(a,b,trump,led){
  const at=trump && a.suit===trump, bt=trump && b.suit===trump;
  if(at!==bt) return at?1:-1;
  if(at&&bt) return rankValue(a.rank)-rankValue(b.rank);
  const al=a.suit===led, bl=b.suit===led;
  if(al!==bl) return al?1:-1;
  return rankValue(a.rank)-rankValue(b.rank);
}
function playCard(room,seat,cardId){
  if(!room.started || room.turn!==seat) return {error:'Not your turn'};
  const hand=room.hands[seat], idx=hand.findIndex(c=>c.id===cardId); if(idx<0) return {error:'Card not in your hand'};
  const card=hand[idx];
  if(room.ledSuit && card.suit!==room.ledSuit && hand.some(c=>c.suit===room.ledSuit)) return {error:'You must follow the led suit'};
  hand.splice(idx,1);
  if(!room.ledSuit) room.ledSuit=card.suit;
  else if(!room.trump && card.suit!==room.ledSuit) room.trump=card.suit;
  room.trick.push({seat,card});
  if(room.trick.length<6){room.turn=(seat+1)%6;return {done:false};}
  let winner=room.trick[0]; for(const play of room.trick.slice(1)) if(compareCards(play.card,winner.card,room.trump,room.ledSuit)>0) winner=play;
  const team=winner.seat%2===0?'A':'B';
  const tens=room.trick.filter(x=>x.card.rank==='10').map(x=>x.card);
  room.captured[team].push(...tens); room.scores[team]+=tens.length;
  room.message=`Player ${winner.seat+1} wins the trick${tens.length?` and captures ${tens.length} ten(s)`:''}`;
  room.leader=winner.seat; room.turn=winner.seat; room.trick=[]; room.ledSuit=null;
  if(room.hands.every(h=>h.length===0)){
    room.started=false;
    if(room.scores.A===4 || room.scores.B===4) room.message+=` — COURT! Team ${room.scores.A===4?'A':'B'}`;
    else if(room.scores.A===2 && room.scores.B===2) room.message+=' — Draw (2–2)';
    // Team 1-3-5 keeps dealing until it achieves Court; then Team 2-4-6 takes over.
    if(room.scores.A===2 && room.scores.B===2) { /* tied game: same dealer */ }
    else {
      // Team A (P1/P3/P5) keeps dealing until Team A makes Court.
      // Then dealing switches to Team B (P2/P4/P6); symmetric thereafter.
      if(room.dealerTeam===0 && room.scores.A===4) { room.dealerTeam=1; room.dealer=1; }
      else if(room.dealerTeam===1 && room.scores.B===4) { room.dealerTeam=0; room.dealer=0; }
      else room.dealer=(room.dealer+2)%6;
    }
    room.message+=` | Next dealer: Player ${room.dealer+1}`;
  }
  return {done:true};
}
io.on('connection',socket=>{
 socket.on('createRoom',({name})=>{let code;do{code=String(crypto.randomInt(100000,1000000));}while(rooms.has(code));const r=newRoom(code,socket.id,(name||'Player 1').slice(0,20));rooms.set(code,r);socket.join(code);socket.emit('joined',{code,seat:1});emitRoom(r);});
 socket.on('joinRoom',({code,name})=>{const r=rooms.get(String(code||'').trim());if(!r)return socket.emit('errorMsg','Room not found');if(r.started)return socket.emit('errorMsg','Game already started');const seat=r.players.findIndex(p=>!p);if(seat<0)return socket.emit('errorMsg','Room is full');r.players[seat]={socketId:socket.id,name:(name||`Player ${seat+1}`).slice(0,20)};socket.join(r.code);socket.emit('joined',{code:r.code,seat:seat+1});emitRoom(r);});
 socket.on('startGame',()=>{const r=[...rooms.values()].find(x=>x.host===socket.id);if(!r)return;if(r.players.some(p=>!p))return socket.emit('errorMsg','Need all 6 players');r.scores={A:0,B:0};r.captured={A:[],B:[]};deal(r);emitRoom(r);});
 socket.on('playCard',({code,cardId})=>{const r=rooms.get(code);if(!r)return;const seat=r.players.findIndex(p=>p&&p.socketId===socket.id);if(seat<0)return;const result=playCard(r,seat,cardId);if(result.error)socket.emit('errorMsg',result.error);else emitRoom(r);});
 socket.on('disconnect',()=>{
  const disconnectedId=socket.id;

  setTimeout(()=>{
    if(io.sockets.sockets.has(disconnectedId)) return;

    for(const r of rooms.values()){
      const i=r.players.findIndex(p=>p&&p.socketId===disconnectedId);

      if(i>=0){
        r.players[i]=null;

        if(r.host===disconnectedId){
          const next=r.players.find(p=>p);
          r.host=next?next.socketId:null;
        }

        r.message=`Player ${i+1} disconnected`;
        emitRoom(r);
      }
    }
  },120000);
});
});
const PORT=process.env.PORT||3000;server.listen(PORT,()=>console.log(`10 Catch server listening on ${PORT}`));
