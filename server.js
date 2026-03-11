const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// ==============================
// GAME DATA
// ==============================
const ORGANS = ['heart', 'brain', 'bone', 'stomach'];
const ORGAN_NAMES = { heart: 'Corazón', brain: 'Cerebro', bone: 'Hueso', stomach: 'Estómago', wild: 'Comodín' };
const ORGAN_ICONS = { heart: '❤️', brain: '🧠', bone: '🦴', stomach: '🫙', wild: '🌈' };

// ==============================
// ROOMS
// ==============================
// rooms[roomId] = { players: [], deck: [], discard: [], currentPlayer: 0, started: false, gloveActiveUntil: -1 }
const rooms = {};

function getRoomId(socket) {
  return [...socket.rooms].find(r => r !== socket.id);
}

// ==============================
// DECK BUILDER
// ==============================
function buildDeck() {
  const cards = [];
  let id = 0;

  const organCounts = { heart: 5, brain: 5, bone: 5, stomach: 5, wild: 4 };
  for (const [organ, count] of Object.entries(organCounts)) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: id++, type: 'organ', organ, icon: ORGAN_ICONS[organ], name: `Órgano ${ORGAN_NAMES[organ]}` });
    }
  }

  const virusCounts = { heart: 4, brain: 4, bone: 4, stomach: 4, wild: 3 };
  for (const [organ, count] of Object.entries(virusCounts)) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: id++, type: 'virus', organ, icon: '🦠', name: `Virus ${ORGAN_NAMES[organ]}` });
    }
  }

  const medCounts = { heart: 4, brain: 4, bone: 4, stomach: 4, wild: 3 };
  for (const [organ, count] of Object.entries(medCounts)) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: id++, type: 'medicine', organ, icon: '💊', name: `Medicina ${ORGAN_NAMES[organ]}` });
    }
  }

  for (let i = 0; i < 3; i++) cards.push({ id: id++, type: 'action', action: 'steal', icon: '🫴', name: 'Ladrón de Órganos', organ: 'wild' });
  for (let i = 0; i < 3; i++) cards.push({ id: id++, type: 'action', action: 'lab_error', icon: '🔬', name: 'Error de Laboratorio', organ: 'wild' });
  for (let i = 0; i < 2; i++) cards.push({ id: id++, type: 'action', action: 'latex', icon: '🧤', name: 'Guante de Látex', organ: 'wild' });
  for (let i = 0; i < 3; i++) cards.push({ id: id++, type: 'action', action: 'transplant', icon: '🔄', name: 'Transplante', organ: 'wild' });

  return shuffle(cards);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawCard(room) {
  if (room.deck.length === 0) {
    room.deck = shuffle(room.discard);
    room.discard = [];
    broadcastLog(room, '🔄 La baraja se ha recargado con las cartas descartadas.');
  }
  return room.deck.pop();
}

function drawUpToThree(room, playerIdx) {
  const p = room.players[playerIdx];
  while (p.hand.length < 3 && (room.deck.length + room.discard.length) > 0) {
    const card = drawCard(room);
    if (card) p.hand.push(card);
  }
}

function getOrganState(od) {
  if (!od || !od.hasOrgan) return 'empty';
  if (od.medicines >= 2) return 'immune';
  if (od.viruses > 0 && od.medicines > 0) return 'vaccinated';
  if (od.viruses > 0) return 'infected';
  if (od.medicines > 0) return 'vaccinated';
  return 'healthy';
}

function emptyBody() {
  const body = {};
  [...ORGANS, 'wild'].forEach(o => {
    body[o] = { hasOrgan: false, viruses: 0, medicines: 0 };
  });
  return body;
}

function checkWin(room) {
  for (const p of room.players) {
    const healthyOrgans = [...ORGANS, 'wild'].filter(o => {
      const od = p.body[o];
      return od && od.hasOrgan && od.viruses === 0;
    });
    if (healthyOrgans.length >= 4) return p;
  }
  return null;
}

// ==============================
// BROADCAST HELPERS
// ==============================
function broadcastLog(room, msg) {
  io.to(room.id).emit('log', msg);
}

function broadcastState(room) {
  // Send full state to all, but hide other players' hands
  room.players.forEach((player, pi) => {
    const socket = io.sockets.sockets.get(player.socketId);
    if (!socket) return;

    const state = {
      players: room.players.map((p, i) => ({
        name: p.name,
        colorIdx: p.colorIdx,
        body: p.body,
        handCount: p.hand.length,
        hand: i === pi ? p.hand : null, // Only send own hand
        isCurrentPlayer: i === room.currentPlayer,
        isMe: i === pi,
      })),
      currentPlayer: room.currentPlayer,
      currentPlayerName: room.players[room.currentPlayer]?.name,
      deckCount: room.deck.length,
      myIndex: pi,
      isMyTurn: pi === room.currentPlayer,
      gloveActive: room.gloveActiveUntil !== -1,
      started: room.started,
      gameOver: room.gameOver || false,
      winner: room.winner || null,
    };
    socket.emit('state', state);
  });
}

function broadcastToRoom(room, event, data) {
  io.to(room.id).emit(event, data);
}

// ==============================
// SOCKET EVENTS
// ==============================
io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  // Create room
  socket.on('create_room', ({ playerName }) => {
    const roomId = Math.random().toString(36).substring(2, 7).toUpperCase();
    rooms[roomId] = {
      id: roomId,
      players: [],
      deck: [],
      discard: [],
      currentPlayer: 0,
      started: false,
      gloveActiveUntil: -1,
      gameOver: false,
      winner: null,
    };
    joinRoom(socket, roomId, playerName);
  });

  // Join room
  socket.on('join_room', ({ roomId, playerName }) => {
    const room = rooms[roomId.toUpperCase()];
    if (!room) { socket.emit('error', 'Sala no encontrada.'); return; }
    if (room.started) { socket.emit('error', 'La partida ya comenzó.'); return; }
    if (room.players.length >= 6) { socket.emit('error', 'La sala está llena.'); return; }
    joinRoom(socket, roomId.toUpperCase(), playerName);
  });

  function joinRoom(socket, roomId, playerName) {
    socket.join(roomId);
    const room = rooms[roomId];
    const colorIdx = room.players.length;
    room.players.push({
      socketId: socket.id,
      name: playerName || `Jugador ${colorIdx + 1}`,
      colorIdx,
      hand: [],
      body: emptyBody(),
    });
    socket.emit('joined', { roomId, playerIndex: room.players.length - 1 });
    broadcastLog(room, `🟢 <span>${playerName}</span> se unió a la sala.`);
    broadcastState(room);
  }

  // Start game
  socket.on('start_game', () => {
    const roomId = getRoomId(socket);
    const room = rooms[roomId];
    if (!room || room.started) return;
    if (room.players.length < 2) { socket.emit('error', 'Necesitas al menos 2 jugadores.'); return; }

    room.deck = buildDeck();
    room.discard = [];
    room.currentPlayer = 0;
    room.started = true;
    room.gameOver = false;
    room.winner = null;
    room.gloveActiveUntil = -1;

    room.players.forEach((p, i) => {
      p.hand = [];
      p.body = emptyBody();
      drawUpToThree(room, i);
    });

    broadcastLog(room, `🎮 ¡La partida ha comenzado! Turno de <span>${room.players[0].name}</span>.`);
    broadcastState(room);
  });

  // Play card
  socket.on('play_card', ({ cardIdx, targetPlayerIdx, targetOrgan }) => {
    const roomId = getRoomId(socket);
    const room = rooms[roomId];
    if (!room || !room.started || room.gameOver) return;

    const myIdx = room.players.findIndex(p => p.socketId === socket.id);
    if (myIdx !== room.currentPlayer) { socket.emit('error', 'No es tu turno.'); return; }

    const p = room.players[myIdx];
    const card = p.hand[cardIdx];
    if (!card) { socket.emit('error', 'Carta inválida.'); return; }

    let played = false;

    if (card.type === 'organ') {
      played = playOrgan(room, myIdx, cardIdx);
    } else if (card.type === 'virus') {
      played = playVirus(room, myIdx, cardIdx, targetPlayerIdx, targetOrgan);
    } else if (card.type === 'medicine') {
      played = playMedicine(room, myIdx, cardIdx, targetPlayerIdx, targetOrgan);
    } else if (card.type === 'action') {
      played = playAction(room, myIdx, cardIdx, targetPlayerIdx, targetOrgan);
    }

    if (played) {
      endTurn(room);
    }
  });

  // Discard cards
  socket.on('discard_cards', ({ cardIndices }) => {
    const roomId = getRoomId(socket);
    const room = rooms[roomId];
    if (!room || !room.started || room.gameOver) return;

    const myIdx = room.players.findIndex(p => p.socketId === socket.id);
    if (myIdx !== room.currentPlayer) return;

    const p = room.players[myIdx];
    const sorted = [...cardIndices].sort((a, b) => b - a);
    sorted.forEach(i => {
      if (p.hand[i]) room.discard.push(p.hand.splice(i, 1)[0]);
    });

    broadcastLog(room, `<span>${p.name}</span> descarta ${cardIndices.length} carta(s).`);
    drawUpToThree(room, myIdx);
    endTurn(room);
  });

  // Get valid targets (for UI assistance)
  socket.on('get_targets', ({ cardIdx }, callback) => {
    const roomId = getRoomId(socket);
    const room = rooms[roomId];
    if (!room) return;
    const myIdx = room.players.findIndex(p => p.socketId === socket.id);
    const card = room.players[myIdx]?.hand[cardIdx];
    if (!card) return;

    const targets = getValidTargets(room, myIdx, card);
    if (callback) callback(targets);
  });

  socket.on('disconnect', () => {
    for (const [roomId, room] of Object.entries(rooms)) {
      const pi = room.players.findIndex(p => p.socketId === socket.id);
      if (pi !== -1) {
        const name = room.players[pi].name;
        broadcastLog(room, `🔴 <span>${name}</span> se desconectó.`);
        if (!room.started) {
          room.players.splice(pi, 1);
          room.players.forEach((p, i) => p.colorIdx = i);
        }
        broadcastState(room);
        break;
      }
    }
  });
});

// ==============================
// GAME ACTIONS
// ==============================
function removeCard(room, playerIdx, cardIdx) {
  const card = room.players[playerIdx].hand.splice(cardIdx, 1)[0];
  room.discard.push(card);
  return card;
}

function playOrgan(room, myIdx, cardIdx) {
  const card = room.players[myIdx].hand[cardIdx];
  const p = room.players[myIdx];
  let organ = card.organ;

  if (organ !== 'wild') {
    if (p.body[organ]?.hasOrgan) {
      io.to(p.socketId).emit('error', `Ya tienes ${ORGAN_NAMES[organ]}.`);
      return false;
    }
    p.body[organ] = { hasOrgan: true, viruses: 0, medicines: 0 };
    broadcastLog(room, `<span>${p.name}</span> coloca ${ORGAN_ICONS[organ]} ${ORGAN_NAMES[organ]} en su cuerpo.`);
  } else {
    const freeOrgan = ORGANS.find(o => !p.body[o]?.hasOrgan);
    if (!freeOrgan) {
      if (p.body['wild']?.hasOrgan) { io.to(p.socketId).emit('error', 'No tienes espacio.'); return false; }
      p.body['wild'] = { hasOrgan: true, viruses: 0, medicines: 0 };
      broadcastLog(room, `<span>${p.name}</span> coloca 🌈 Comodín en su cuerpo.`);
    } else {
      p.body[freeOrgan] = { hasOrgan: true, viruses: 0, medicines: 0 };
      broadcastLog(room, `<span>${p.name}</span> coloca ${ORGAN_ICONS['wild']} como ${ORGAN_NAMES[freeOrgan]}.`);
    }
  }
  removeCard(room, myIdx, cardIdx);
  return true;
}

function playVirus(room, myIdx, cardIdx, targetPi, targetOrgan) {
  const card = room.players[myIdx].hand[cardIdx];
  const attacker = room.players[myIdx];

  if (targetPi === undefined || targetOrgan === undefined) {
    const targets = getValidTargets(room, myIdx, card);
    io.to(attacker.socketId).emit('need_target', { cardIdx, targets, type: 'virus' });
    return false;
  }

  if (room.gloveActiveUntil !== -1 && room.gloveActiveUntil !== myIdx) {
    io.to(attacker.socketId).emit('error', '¡El Guante de Látex bloquea esta acción!');
    return false;
  }

  const victim = room.players[targetPi];
  if (!victim) return false;
  const od = victim.body[targetOrgan];
  if (!od?.hasOrgan) return false;
  if (getOrganState(od) === 'immune') { io.to(attacker.socketId).emit('error', 'Ese órgano es inmune.'); return false; }
  if (card.organ !== 'wild' && targetOrgan !== card.organ && targetOrgan !== 'wild') {
    io.to(attacker.socketId).emit('error', 'Color incompatible.'); return false;
  }

  if (od.medicines > 0) {
    od.medicines--;
    broadcastLog(room, `<span>${attacker.name}</span> atacó ${ORGAN_ICONS[targetOrgan]} de <span>${victim.name}</span>, pero una medicina lo protegió.`);
  } else {
    od.viruses++;
    if (od.viruses >= 2) {
      victim.body[targetOrgan] = { hasOrgan: false, viruses: 0, medicines: 0 };
      broadcastLog(room, `<span>${attacker.name}</span> destruyó ${ORGAN_ICONS[targetOrgan]} de <span>${victim.name}</span>! 💀`);
      broadcastToRoom(room, 'effect', { type: 'destroy', playerName: victim.name, organ: ORGAN_ICONS[targetOrgan] });
    } else {
      broadcastLog(room, `<span>${attacker.name}</span> infectó ${ORGAN_ICONS[targetOrgan]} de <span>${victim.name}</span>. 🦠`);
    }
  }

  removeCard(room, myIdx, cardIdx);
  return true;
}

function playMedicine(room, myIdx, cardIdx, targetPi, targetOrgan) {
  const card = room.players[myIdx].hand[cardIdx];
  const player = room.players[myIdx];

  // Medicine can only be used on own organs
  const realTargetPi = targetPi !== undefined ? targetPi : myIdx;
  if (realTargetPi !== myIdx) {
    io.to(player.socketId).emit('error', 'Solo puedes curar tus propios órganos.');
    return false;
  }

  if (targetOrgan === undefined) {
    const targets = getValidTargets(room, myIdx, card);
    io.to(player.socketId).emit('need_target', { cardIdx, targets, type: 'medicine' });
    return false;
  }

  const od = player.body[targetOrgan];
  if (!od?.hasOrgan) { io.to(player.socketId).emit('error', 'No tienes ese órgano.'); return false; }
  if (getOrganState(od) === 'immune') { io.to(player.socketId).emit('error', 'Ese órgano ya es inmune.'); return false; }
  if (card.organ !== 'wild' && targetOrgan !== card.organ && targetOrgan !== 'wild') {
    io.to(player.socketId).emit('error', 'Color incompatible.'); return false;
  }

  if (od.viruses > 0) {
    od.viruses = 0;
    broadcastLog(room, `<span>${player.name}</span> cura ${ORGAN_ICONS[targetOrgan]} con una medicina. 💊`);
  } else {
    od.medicines = Math.min(od.medicines + 1, 2);
    if (od.medicines >= 2) {
      broadcastLog(room, `<span>${player.name}</span> hace inmune ${ORGAN_ICONS[targetOrgan]}! ⭐`);
      broadcastToRoom(room, 'effect', { type: 'immune', playerName: player.name, organ: ORGAN_ICONS[targetOrgan] });
    } else {
      broadcastLog(room, `<span>${player.name}</span> vacuna ${ORGAN_ICONS[targetOrgan]}. 💊`);
    }
  }

  removeCard(room, myIdx, cardIdx);
  return true;
}

function playAction(room, myIdx, cardIdx, targetPi, targetOrgan) {
  const card = room.players[myIdx].hand[cardIdx];
  const player = room.players[myIdx];

  if (room.gloveActiveUntil !== -1 && room.gloveActiveUntil !== myIdx && card.action !== 'latex') {
    io.to(player.socketId).emit('error', '¡El Guante de Látex bloquea las cartas de acción!');
    return false;
  }

  if (card.action === 'lab_error') {
    return playLabError(room, myIdx, cardIdx);
  } else if (card.action === 'latex') {
    return playLatex(room, myIdx, cardIdx);
  } else if (card.action === 'steal') {
    return playSteal(room, myIdx, cardIdx, targetPi, targetOrgan);
  } else if (card.action === 'transplant') {
    return playTransplant(room, myIdx, cardIdx, targetPi, targetOrgan, null);
  }
  return false;
}

function playLabError(room, myIdx, cardIdx) {
  const firstHand = room.players[0].hand;
  for (let i = 0; i < room.players.length - 1; i++) {
    room.players[i].hand = room.players[i + 1].hand;
  }
  room.players[room.players.length - 1].hand = firstHand;
  broadcastLog(room, `<span>${room.players[myIdx].name}</span> juega Error de Laboratorio! 🔬 ¡Todos intercambian sus manos!`);
  broadcastToRoom(room, 'effect', { type: 'lab_error' });
  // Remove from whoever now holds position myIdx
  removeCard(room, myIdx, cardIdx);
  return true;
}

function playLatex(room, myIdx, cardIdx) {
  room.gloveActiveUntil = myIdx;
  broadcastLog(room, `<span>${room.players[myIdx].name}</span> usa Guante de Látex! 🧤 Las cartas de acción están bloqueadas.`);
  removeCard(room, myIdx, cardIdx);
  return true;
}

function playSteal(room, myIdx, cardIdx, targetPi, targetOrgan) {
  const thief = room.players[myIdx];

  if (targetPi === undefined || targetOrgan === undefined) {
    const card = thief.hand[cardIdx];
    const targets = getValidTargets(room, myIdx, card);
    io.to(thief.socketId).emit('need_target', { cardIdx, targets, type: 'steal' });
    return false;
  }

  const victim = room.players[targetPi];
  const od = victim.body[targetOrgan];
  if (!od?.hasOrgan || od.viruses > 0 || od.medicines >= 2) {
    io.to(thief.socketId).emit('error', 'No puedes robar ese órgano.'); return false;
  }

  // Check thief doesn't already have this organ type
  const destOrgan = targetOrgan;
  if (destOrgan !== 'wild' && thief.body[destOrgan]?.hasOrgan) {
    io.to(thief.socketId).emit('error', `Ya tienes ${ORGAN_NAMES[destOrgan]}.`); return false;
  }

  thief.body[destOrgan] = { ...od };
  victim.body[targetOrgan] = { hasOrgan: false, viruses: 0, medicines: 0 };
  broadcastLog(room, `<span>${thief.name}</span> roba ${ORGAN_ICONS[targetOrgan]} de <span>${victim.name}</span>! 🫴`);
  broadcastToRoom(room, 'effect', { type: 'steal', from: victim.name, organ: ORGAN_ICONS[targetOrgan] });
  removeCard(room, myIdx, cardIdx);
  return true;
}

function playTransplant(room, myIdx, cardIdx, targetPi, targetOrgan, myOrgan) {
  const me = room.players[myIdx];

  if (targetPi === undefined || targetOrgan === undefined || myOrgan === undefined) {
    const card = me.hand[cardIdx];
    const targets = getValidTargets(room, myIdx, card);
    io.to(me.socketId).emit('need_target', { cardIdx, targets, type: 'transplant' });
    return false;
  }

  const them = room.players[targetPi];
  const myOd = me.body[myOrgan];
  const theirOd = them.body[targetOrgan];

  if (!myOd?.hasOrgan || !theirOd?.hasOrgan) return false;
  if (myOd.medicines >= 2 || theirOd.medicines >= 2) {
    io.to(me.socketId).emit('error', 'No se puede transplantar un órgano inmune.'); return false;
  }

  me.body[myOrgan] = { ...theirOd };
  them.body[targetOrgan] = { ...myOd };

  broadcastLog(room, `<span>${me.name}</span> intercambia ${ORGAN_ICONS[myOrgan]} con ${ORGAN_ICONS[targetOrgan]} de <span>${them.name}</span>. 🔄`);
  removeCard(room, myIdx, cardIdx);
  return true;
}

// ==============================
// VALID TARGETS HELPER
// ==============================
function getValidTargets(room, myIdx, card) {
  const targets = [];

  if (card.type === 'virus') {
    room.players.forEach((p, pi) => {
      if (pi === myIdx) return;
      [...ORGANS, 'wild'].forEach(o => {
        const od = p.body[o];
        if (!od?.hasOrgan) return;
        if (getOrganState(od) === 'immune') return;
        if (card.organ !== 'wild' && o !== card.organ && o !== 'wild') return;
        targets.push({ playerIdx: pi, playerName: p.name, organ: o, organIcon: ORGAN_ICONS[o] });
      });
    });
  } else if (card.type === 'medicine') {
    [...ORGANS, 'wild'].forEach(o => {
      const od = room.players[myIdx].body[o];
      if (!od?.hasOrgan) return;
      if (getOrganState(od) === 'immune') return;
      if (card.organ !== 'wild' && o !== card.organ && o !== 'wild') return;
      targets.push({ playerIdx: myIdx, playerName: room.players[myIdx].name, organ: o, organIcon: ORGAN_ICONS[o] });
    });
  } else if (card.type === 'organ') {
    targets.push({ playerIdx: myIdx, self: true });
  } else if (card.action === 'steal') {
    room.players.forEach((p, pi) => {
      if (pi === myIdx) return;
      [...ORGANS, 'wild'].forEach(o => {
        const od = p.body[o];
        if (!od?.hasOrgan) return;
        if (od.viruses > 0 || od.medicines >= 2) return;
        if (o !== 'wild' && room.players[myIdx].body[o]?.hasOrgan) return;
        targets.push({ playerIdx: pi, playerName: p.name, organ: o, organIcon: ORGAN_ICONS[o] });
      });
    });
  } else if (card.action === 'transplant') {
    const myOrgans = [...ORGANS, 'wild'].filter(o => {
      const od = room.players[myIdx].body[o];
      return od?.hasOrgan && od.medicines < 2;
    });
    room.players.forEach((p, pi) => {
      if (pi === myIdx) return;
      [...ORGANS, 'wild'].forEach(o => {
        const od = p.body[o];
        if (!od?.hasOrgan || od.medicines >= 2) return;
        myOrgans.forEach(mo => {
          if (mo !== o || mo === 'wild') {
            targets.push({ playerIdx: pi, playerName: p.name, organ: o, organIcon: ORGAN_ICONS[o], myOrgan: mo, myOrganIcon: ORGAN_ICONS[mo] });
          }
        });
      });
    });
  }

  return targets;
}

// ==============================
// END TURN
// ==============================
function endTurn(room) {
  const winner = checkWin(room);
  if (winner) {
    room.gameOver = true;
    room.winner = winner.name;
    broadcastLog(room, `🏆 ¡<span>${winner.name}</span> gana la partida!`);
    broadcastState(room);
    return;
  }

  drawUpToThree(room, room.currentPlayer);
  room.currentPlayer = (room.currentPlayer + 1) % room.players.length;

  if (room.currentPlayer === room.gloveActiveUntil) {
    room.gloveActiveUntil = -1;
  }

  broadcastLog(room, `Turno de <span>${room.players[room.currentPlayer].name}</span>.`);
  broadcastState(room);
}

// ==============================
// START SERVER
// ==============================
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🦠 Virus! Game Server running on port ${PORT}`);
});
