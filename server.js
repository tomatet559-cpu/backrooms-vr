const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const path = require('path');
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const MAX_PLAYERS = 6;
const PALETTE = ['#ff8a3d', '#5ad1ff', '#b6ff5a', '#ff5ab8', '#c59bff', '#ffe45a'];
const rooms = new Map(); // code -> { host, started, players: Map }

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  do {
    s = '';
    for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms.has(s));
  return s;
}

function broadcastLobby(code) {
  const r = rooms.get(code);
  if (!r) return;
  io.to(code).emit('lobby', {
    code,
    host: r.host,
    started: r.started,
    players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color })),
  });
}

io.on('connection', socket => {
  let roomCode = null;

  function join(code, name) {
    const r = rooms.get(code);
    roomCode = code;
    const color = PALETTE[r.players.size % PALETTE.length];
    r.players.set(socket.id, {
      id: socket.id,
      name: String(name || 'Joueur').slice(0, 16),
      color,
    });
    socket.join(code);
    socket.emit('joined', { code, id: socket.id, host: r.host });
    broadcastLobby(code);
  }

  function leave() {
    if (!roomCode) return;
    const code = roomCode;
    const r = rooms.get(code);
    roomCode = null;
    if (!r) return;
    r.players.delete(socket.id);
    socket.leave(code);
    if (r.players.size === 0) {
      rooms.delete(code);
      return;
    }
    if (r.host === socket.id) r.host = [...r.players.keys()][0];
    io.to(code).emit('player-left', socket.id);
    broadcastLobby(code);
  }

  socket.on('create-room', ({ name } = {}) => {
    leave();
    const code = makeCode();
    rooms.set(code, { host: socket.id, started: false, players: new Map() });
    join(code, name);
  });

  socket.on('join-room', ({ name, code } = {}) => {
    const c = String(code || '').toUpperCase().trim();
    const r = rooms.get(c);
    if (!r) return socket.emit('error-msg', 'Salon introuvable.');
    if (r.started) return socket.emit('error-msg', 'La partie a déjà commencé.');
    if (r.players.size >= MAX_PLAYERS) return socket.emit('error-msg', 'Salon plein (6 joueurs max).');
    leave();
    join(c, name);
  });

  socket.on('start', () => {
    const r = rooms.get(roomCode);
    if (!r || r.host !== socket.id) return;
    r.started = true;
    io.to(roomCode).emit('start');
    broadcastLobby(roomCode);
  });

  // Position relayée aux autres joueurs (perte de paquets acceptable)
  socket.on('state', s => {
    if (roomCode) socket.to(roomCode).volatile.emit('state', { id: socket.id, ...s });
  });

  socket.on('leave', leave);
  socket.on('disconnect', leave);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Backrooms lobby sur http://localhost:${PORT}`));
