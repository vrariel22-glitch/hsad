const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const TICK_RATE = Number(process.env.TICK_RATE || 30);
const SAVE_INTERVAL_MS = Number(process.env.SAVE_INTERVAL_MS || 15000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'db');
const DB_FILE = path.join(DATA_DIR, 'users.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

const DEFAULT_CHARACTER = {
  race: 'human', className: 'ronin', skin: 2, hair: 3, face: 1, armor: 4, aura: 2,
  primary: '#d8b88a', hairColor: '#2f2017', cloth: '#3457ff', metal: '#d6e7ff', eye: '#8ee7ff'
};

function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) { console.error('DB load failed', err); }
  return { users: {}, byName: {}, chat: [], season: { id: 'S1', endsAt: Date.now() + 1000 * 60 * 60 * 24 * 30 } };
}
let db = loadDB();
function saveDB() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (err) { console.error('DB save failed', err); }
}
setInterval(saveDB, SAVE_INTERVAL_MS).unref();
process.on('SIGINT', () => { saveDB(); process.exit(0); });
process.on('SIGTERM', () => { saveDB(); process.exit(0); });

function cleanName(name) {
  return String(name || '').trim().replace(/[^a-zA-Z0-9_\-\.]/g, '').slice(0, 18);
}
function passHash(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 80000, 32, 'sha256').toString('hex');
}
function createToken() { return crypto.randomBytes(18).toString('hex'); }
function publicUser(u) {
  return {
    id: u.id, username: u.username, level: u.level, xp: u.xp, gold: u.gold, gems: u.gems,
    battlePass: u.battlePass, rankScore: u.rankScore, pvpWins: u.pvpWins, bossesKilled: u.bossesKilled,
    character: u.character, friends: u.friends || [], requests: u.requests || [], sentRequests: u.sentRequests || [],
    inventory: u.inventory || {}, region: u.region || 'SA-East', createdAt: u.createdAt
  };
}
function xpToLevel(level) { return Math.floor(100 + level * level * 28); }
function addXP(u, xp, gold = 0, bp = 0) {
  u.xp += xp; u.gold += gold; u.battlePass.xp += bp; u.rankScore += Math.floor(xp * 0.5 + gold * 0.2);
  while (u.xp >= xpToLevel(u.level)) { u.xp -= xpToLevel(u.level); u.level += 1; u.gems += 5; }
  while (u.battlePass.xp >= 350) { u.battlePass.xp -= 350; u.battlePass.level = Math.min(80, u.battlePass.level + 1); u.gold += 120; }
}
function makeUser(username, password) {
  const id = 'u_' + crypto.randomBytes(8).toString('hex');
  const salt = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  return {
    id, username, salt, pass: passHash(password, salt), createdAt: now, lastLogin: now,
    level: 1, xp: 0, gold: 500, gems: 25, rankScore: 0, pvpWins: 0, bossesKilled: 0,
    battlePass: { level: 1, xp: 0, premium: false }, friends: [], requests: [], sentRequests: [],
    inventory: { potion: 5, elixir: 1, 'skin-ember': 0, 'aura-crystal': 0 },
    character: JSON.parse(JSON.stringify(DEFAULT_CHARACTER)), region: 'SA-East'
  };
}

const sessions = new Map(); // token -> userId
const sockets = new Map(); // socket.id -> {userId, token, roomId}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
  etag: true
}));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 1e6 });

const maps = [
  { id: 'emerald_forest', name: 'Bosque Esmeralda', biome: 0, color: '#244b2c' },
  { id: 'neon_harbor', name: 'Puerto Neón', biome: 1, color: '#111827' },
  { id: 'frostcrown', name: 'Cumbre Helada', biome: 2, color: '#dceeff' },
  { id: 'ashen_volcano', name: 'Volcán Ceniza', biome: 3, color: '#35130d' },
  { id: 'sungrave', name: 'Dunas del Sol', biome: 4, color: '#b98b4e' },
  { id: 'blackmarsh', name: 'Pantano Negro', biome: 5, color: '#193026' },
  { id: 'ancient_ruins', name: 'Ruinas Antiguas', biome: 6, color: '#4b4a41' },
  { id: 'crystal_cave', name: 'Cueva Cristal', biome: 7, color: '#26304d' },
  { id: 'iron_keep', name: 'Fortaleza de Hierro', biome: 8, color: '#3c3b43' },
  { id: 'sakura_way', name: 'Camino Sakura', biome: 11, color: '#ffb7d4' }
];
const classes = {
  ronin: { hp: 130, speed: 245, dmg: 18, range: 60, energy: 100 },
  guardian: { hp: 190, speed: 195, dmg: 14, range: 62, energy: 100 },
  mystic: { hp: 105, speed: 225, dmg: 23, range: 220, energy: 130 },
  ranger: { hp: 115, speed: 250, dmg: 18, range: 260, energy: 110 },
  shadow: { hp: 100, speed: 285, dmg: 24, range: 70, energy: 100 },
  engineer: { hp: 125, speed: 215, dmg: 16, range: 210, energy: 120 }
};
const enemyTypes = [
  { type: 'wolf', hp: 55, dmg: 8, speed: 125, xp: 20, gold: 10 },
  { type: 'goblin', hp: 75, dmg: 10, speed: 112, xp: 28, gold: 16 },
  { type: 'specter', hp: 90, dmg: 14, speed: 135, xp: 36, gold: 22 },
  { type: 'brute', hp: 150, dmg: 18, speed: 82, xp: 52, gold: 32 },
  { type: 'spider', hp: 65, dmg: 9, speed: 150, xp: 25, gold: 13 },
  { type: 'knight', hp: 170, dmg: 20, speed: 95, xp: 62, gold: 40 }
];
const bossTypes = [
  { type: 'ancient_drake', name: 'Drake Ancestral', hp: 1300, dmg: 38, speed: 82, xp: 360, gold: 420 },
  { type: 'obsidian_titan', name: 'Titán de Obsidiana', hp: 1750, dmg: 45, speed: 58, xp: 460, gold: 560 },
  { type: 'void_queen', name: 'Reina del Vacío', hp: 1450, dmg: 52, speed: 95, xp: 500, gold: 600 }
];

const rooms = new Map();
function randomId(prefix) { return prefix + '_' + crypto.randomBytes(4).toString('hex'); }
function makeRoom(ownerId, opts = {}) {
  const map = maps.find(m => m.id === opts.mapId) || maps[0];
  const id = randomId('r');
  const room = {
    id, code: id.slice(-5).toUpperCase(), ownerId, name: String(opts.name || 'Sala épica').slice(0, 24),
    region: opts.region || 'SA-East', mapId: map.id, mapBiome: map.biome, mode: opts.mode || 'coop', difficulty: Number(opts.difficulty || 1),
    maxPlayers: Math.min(8, Math.max(2, Number(opts.maxPlayers || 6))), password: String(opts.password || '').slice(0, 18),
    status: 'lobby', players: new Map(), enemies: new Map(), drops: new Map(), particles: [], wave: 0, boss: null,
    width: 3600, height: 2400, createdAt: Date.now(), lastSpawn: 0, lastBossSkill: 0, events: []
  };
  rooms.set(id, room);
  return room;
}
function roomSummary(room) {
  return { id: room.id, code: room.code, name: room.name, region: room.region, mapId: room.mapId, mapBiome: room.mapBiome, mode: room.mode, difficulty: room.difficulty, players: room.players.size, maxPlayers: room.maxPlayers, status: room.status, locked: !!room.password, wave: room.wave };
}
function getUser(socket) {
  const s = sockets.get(socket.id);
  return s ? db.users[s.userId] : null;
}
function sanitizeCharacter(ch) {
  const out = Object.assign({}, DEFAULT_CHARACTER, ch || {});
  const races = ['human','elf','orc','dwarf','kitsune','automaton'];
  const classNames = Object.keys(classes);
  if (!races.includes(out.race)) out.race = 'human';
  if (!classNames.includes(out.className)) out.className = 'ronin';
  for (const k of ['skin','hair','face','armor','aura']) out[k] = Math.max(0, Math.min(9, Number(out[k] || 0)));
  for (const k of ['primary','hairColor','cloth','metal','eye']) {
    out[k] = /^#[0-9a-fA-F]{6}$/.test(String(out[k])) ? out[k] : DEFAULT_CHARACTER[k];
  }
  return out;
}
function authSocket(socket, token) {
  const userId = sessions.get(String(token || ''));
  if (!userId || !db.users[userId]) return null;
  sockets.set(socket.id, { userId, token, roomId: null });
  return db.users[userId];
}
function leaderboard() {
  return Object.values(db.users).map(u => ({ username: u.username, level: u.level, rankScore: u.rankScore, pvpWins: u.pvpWins, bossesKilled: u.bossesKilled, battlePass: u.battlePass?.level || 1, character: u.character }))
    .sort((a,b) => (b.rankScore - a.rankScore) || (b.level - a.level)).slice(0, 50);
}
function friendList(u) {
  return (u.friends || []).map(id => db.users[id]).filter(Boolean).map(f => ({ id: f.id, username: f.username, level: f.level, online: [...sockets.values()].some(s => s.userId === f.id), character: f.character }));
}
function roomRoster(room) {
  return [...room.players.values()].map(p => ({ id: p.id, username: p.username, level: p.level, character: p.character, hp: Math.max(0, Math.round(p.hp)), maxHp: p.maxHp }));
}
function addRoomEvent(room, text, kind='info') {
  room.events.push({ t: Date.now(), text, kind });
  if (room.events.length > 8) room.events.shift();
}
function spawnPlayer(room, u) {
  const stats = classes[u.character.className] || classes.ronin;
  return {
    id: u.id, username: u.username, level: u.level, character: u.character,
    x: room.width/2 + (Math.random()-0.5)*220, y: room.height/2 + (Math.random()-0.5)*180,
    vx: 0, vy: 0, dir: 1, angle: 0, moving: false, attack: false, skill: null, lastAttack: 0, lastSkill: {},
    maxHp: stats.hp + (u.level - 1) * 7, hp: stats.hp + (u.level - 1) * 7,
    maxEnergy: stats.energy, energy: stats.energy, speed: stats.speed, dmg: stats.dmg + (u.level - 1) * 1.2, range: stats.range,
    invuln: 0, score: 0
  };
}
function joinRoom(socket, room, pass='') {
  const u = getUser(socket); if (!u) return { ok: false, error: 'No logueado.' };
  if (room.password && room.password !== pass) return { ok: false, error: 'Contraseña incorrecta.' };
  if (room.players.size >= room.maxPlayers) return { ok: false, error: 'Sala llena.' };
  leaveRoom(socket);
  const p = spawnPlayer(room, u);
  room.players.set(u.id, p);
  sockets.get(socket.id).roomId = room.id;
  socket.join(room.id);
  addRoomEvent(room, `${u.username} entró a la sala`, 'join');
  io.to(room.id).emit('room:roster', roomRoster(room));
  return { ok: true, room: roomSummary(room), player: p, roster: roomRoster(room) };
}
function leaveRoom(socket) {
  const s = sockets.get(socket.id); if (!s || !s.roomId) return;
  const room = rooms.get(s.roomId); const u = db.users[s.userId];
  if (room) {
    room.players.delete(s.userId);
    socket.leave(room.id);
    if (u) addRoomEvent(room, `${u.username} salió`, 'leave');
    if (room.players.size === 0) rooms.delete(room.id);
    else io.to(room.id).emit('room:roster', roomRoster(room));
  }
  s.roomId = null;
}
function spawnEnemy(room, boss=false) {
  if (boss) {
    const base = bossTypes[Math.floor(Math.random()*bossTypes.length)];
    const hp = Math.round(base.hp * (1 + room.difficulty * 0.32 + room.wave * 0.05));
    room.boss = { id: randomId('b'), ...base, hp, maxHp: hp, x: Math.random()*room.width, y: Math.random()*room.height, targetId: null, stun: 0, cooldown: 0, t: 0 };
    addRoomEvent(room, `Apareció ${base.name}`, 'boss');
    return;
  }
  const base = enemyTypes[Math.floor(Math.random()*enemyTypes.length)];
  const edge = Math.floor(Math.random()*4);
  const x = edge === 0 ? -80 : edge === 1 ? room.width + 80 : Math.random()*room.width;
  const y = edge === 2 ? -80 : edge === 3 ? room.height + 80 : Math.random()*room.height;
  const hp = Math.round(base.hp * (1 + room.difficulty*0.18 + room.wave*0.04));
  room.enemies.set(randomId('e'), { id: randomId('e'), ...base, hp, maxHp: hp, x, y, vx: 0, vy: 0, targetId: null, hit: 0, t: Math.random()*10 });
}
function damageEnemy(room, enemy, dmg, player) {
  enemy.hp -= dmg; enemy.hit = 0.14;
  room.particles.push({ type: 'dmg', x: enemy.x, y: enemy.y-55, text: Math.round(dmg), ttl: 0.9, vx: (Math.random()-0.5)*25, vy: -55 });
  if (enemy.hp <= 0) {
    room.enemies.delete(enemy.id);
    const u = db.users[player.id]; if (u) addXP(u, enemy.xp, enemy.gold, Math.round(enemy.xp*0.4));
    player.score += enemy.xp; player.hp = Math.min(player.maxHp, player.hp + 4);
    if (Math.random() < 0.18) room.drops.set(randomId('d'), { id: randomId('d'), kind: Math.random() < 0.55 ? 'gold' : 'potion', x: enemy.x, y: enemy.y, ttl: 60 });
  }
}
function damageBoss(room, boss, dmg, player) {
  boss.hp -= dmg;
  room.particles.push({ type: 'dmg', x: boss.x, y: boss.y-110, text: Math.round(dmg), ttl: 1.0, vx: (Math.random()-0.5)*38, vy: -65 });
  if (boss.hp <= 0) {
    const u = db.users[player.id];
    if (u) { addXP(u, boss.xp, boss.gold, 250); u.bossesKilled += 1; }
    player.score += boss.xp;
    addRoomEvent(room, `${player.username} derrotó a ${boss.name}`, 'loot');
    room.drops.set(randomId('d'), { id: randomId('d'), kind: 'chest', x: boss.x, y: boss.y, ttl: 90 });
    room.boss = null;
  }
}
function applyPlayerAttack(room, p, now, skill) {
  const cls = p.character.className;
  const cd = skill ? ({ q: 550, e: 1200, r: 3800, f: 9500 }[skill] || 900) : 310;
  const key = skill || 'basic';
  if (now - (p.lastSkill[key] || p.lastAttack || 0) < cd) return;
  if (skill && p.energy < ({ q: 14, e: 22, r: 45, f: 75 }[skill] || 20)) return;
  if (skill) { p.energy -= ({ q: 14, e: 22, r: 45, f: 75 }[skill] || 20); p.lastSkill[key] = now; }
  else { p.lastAttack = now; }

  let radius = p.range + (skill === 'e' ? 70 : 0) + (skill === 'r' ? 130 : 0) + (skill === 'f' ? 220 : 0);
  let dmg = p.dmg * (skill === 'q' ? 1.45 : skill === 'e' ? 1.9 : skill === 'r' ? 3.2 : skill === 'f' ? 5.3 : 1);
  if (cls === 'mystic' && skill) dmg *= 1.15;
  if (cls === 'guardian') radius += 14;
  if (cls === 'shadow' && skill === 'q') dmg *= 1.35;

  room.particles.push({ type: 'slash', x: p.x, y: p.y, a: p.angle, r: radius, ttl: skill === 'f' ? 0.7 : 0.28, skill: skill || 'basic' });
  for (const e of room.enemies.values()) {
    const dx = e.x - p.x, dy = e.y - p.y, dist = Math.hypot(dx, dy);
    if (dist < radius) damageEnemy(room, e, dmg * (0.82 + Math.random()*0.35), p);
  }
  if (room.boss) {
    const dx = room.boss.x - p.x, dy = room.boss.y - p.y;
    if (Math.hypot(dx,dy) < radius + 105) damageBoss(room, room.boss, dmg * (0.75 + Math.random()*0.3), p);
  }
}
function updateRoom(room, dt, now) {
  if (room.status === 'lobby') return;
  room.waveTime = (room.waveTime || 0) + dt;
  if (now - room.lastSpawn > Math.max(450, 1550 - room.difficulty*120 - room.wave*16) && room.enemies.size < 8 + room.players.size * 5 + room.wave) {
    spawnEnemy(room); room.lastSpawn = now;
  }
  if (!room.boss && room.wave > 0 && room.wave % 4 === 0 && room.enemies.size < 3) spawnEnemy(room, true);
  if (room.enemies.size === 0 && !room.boss && room.waveTime > 8) {
    room.wave += 1; room.waveTime = 0; addRoomEvent(room, `Oleada ${room.wave}`, 'wave');
    for (let i=0;i<4+room.wave+room.players.size*2;i++) spawnEnemy(room);
  }

  for (const p of room.players.values()) {
    const nx = (p.inputX || 0), ny = (p.inputY || 0);
    const len = Math.hypot(nx, ny) || 1;
    const speed = p.speed * (p.energy < 8 ? 0.72 : 1);
    p.vx = (nx / len) * speed; p.vy = (ny / len) * speed;
    if (Math.abs(nx)+Math.abs(ny) > 0.05) {
      p.x = Math.max(40, Math.min(room.width-40, p.x + p.vx * dt));
      p.y = Math.max(40, Math.min(room.height-40, p.y + p.vy * dt));
      p.dir = p.vx < -5 ? -1 : p.vx > 5 ? 1 : p.dir;
      p.moving = true;
      p.energy = Math.max(0, p.energy - dt*2.2);
    } else { p.moving = false; }
    p.energy = Math.min(p.maxEnergy, p.energy + dt*12);
    p.invuln = Math.max(0, p.invuln - dt);
    if (p.wantAttack) { applyPlayerAttack(room, p, now, null); p.wantAttack = false; }
    if (p.wantSkill) { applyPlayerAttack(room, p, now, p.wantSkill); p.wantSkill = null; }
    for (const d of room.drops.values()) {
      if (Math.hypot(d.x-p.x, d.y-p.y) < 55) {
        const u = db.users[p.id];
        if (u) {
          if (d.kind === 'gold') addXP(u, 4, 30, 2);
          if (d.kind === 'potion') u.inventory.potion = (u.inventory.potion || 0) + 1;
          if (d.kind === 'chest') addXP(u, 80, 180, 90);
        }
        room.particles.push({ type: 'loot', x: d.x, y: d.y-20, text: d.kind, ttl: 0.8, vx:0, vy:-50 });
        room.drops.delete(d.id);
      }
    }
  }

  const livingPlayers = [...room.players.values()].filter(p => p.hp > 0);
  for (const e of room.enemies.values()) {
    e.t += dt; e.hit = Math.max(0, e.hit - dt);
    let target = null, best = 1e9;
    for (const p of livingPlayers) { const d = Math.hypot(p.x-e.x, p.y-e.y); if (d < best) { best = d; target = p; } }
    if (target) {
      const dx = target.x - e.x, dy = target.y - e.y, len = Math.hypot(dx,dy)||1;
      e.vx = dx/len*e.speed; e.vy = dy/len*e.speed;
      e.x += e.vx*dt; e.y += e.vy*dt;
      if (best < 52 && target.invuln <= 0) {
        target.hp = Math.max(0, target.hp - e.dmg * (0.8 + Math.random()*0.35)); target.invuln = 0.55;
        room.particles.push({ type: 'dmg', x: target.x, y: target.y-55, text: Math.round(e.dmg), ttl: 0.7, vx:(Math.random()-0.5)*20, vy:-50 });
      }
    }
  }
  if (room.boss) {
    const b = room.boss; b.t += dt;
    let target = null, best = 1e9;
    for (const p of livingPlayers) { const d = Math.hypot(p.x-b.x, p.y-b.y); if (d < best) { best = d; target = p; } }
    if (target) {
      const dx = target.x - b.x, dy = target.y - b.y, len = Math.hypot(dx,dy)||1;
      b.x += dx/len*b.speed*dt; b.y += dy/len*b.speed*dt;
      if (best < 130 && target.invuln <= 0) { target.hp = Math.max(0, target.hp - b.dmg); target.invuln = 0.85; }
      if (now - room.lastBossSkill > 4200) {
        room.lastBossSkill = now;
        room.particles.push({ type: 'bossnova', x: b.x, y: b.y, r: 320, ttl: 1.0, skill: 'boss' });
        for (const p of livingPlayers) if (Math.hypot(p.x-b.x, p.y-b.y) < 320 && p.invuln <= 0) { p.hp = Math.max(0, p.hp - b.dmg*1.4); p.invuln = 1.0; }
      }
    }
  }
  for (const p of room.players.values()) {
    if (p.hp <= 0) {
      p.respawn = (p.respawn || 4) - dt;
      if (p.respawn <= 0) { p.hp = Math.floor(p.maxHp*0.65); p.x = room.width/2; p.y = room.height/2; p.respawn = 4; p.invuln = 1.5; }
    }
  }
  for (const d of room.drops.values()) { d.ttl -= dt; if (d.ttl <= 0) room.drops.delete(d.id); }
  for (const prt of room.particles) { prt.ttl -= dt; prt.x += (prt.vx||0)*dt; prt.y += (prt.vy||0)*dt; }
  room.particles = room.particles.filter(p => p.ttl > 0).slice(-90);
}
function serialRoomState(room) {
  return {
    t: Date.now(), id: room.id, mapId: room.mapId, mapBiome: room.mapBiome, width: room.width, height: room.height, wave: room.wave,
    players: [...room.players.values()].map(p => ({ id:p.id, username:p.username, level:p.level, character:p.character, x:p.x, y:p.y, vx:p.vx, vy:p.vy, dir:p.dir, moving:p.moving, angle:p.angle, hp:Math.round(p.hp), maxHp:p.maxHp, energy:Math.round(p.energy), maxEnergy:p.maxEnergy, score:p.score, invuln:p.invuln })),
    enemies: [...room.enemies.values()].map(e => ({ id:e.id, type:e.type, x:e.x, y:e.y, hp:Math.round(e.hp), maxHp:e.maxHp, hit:e.hit, t:e.t })),
    boss: room.boss ? { id:room.boss.id, type:room.boss.type, name:room.boss.name, x:room.boss.x, y:room.boss.y, hp:Math.round(room.boss.hp), maxHp:room.boss.maxHp, t:room.boss.t } : null,
    drops: [...room.drops.values()].map(d => ({ id:d.id, kind:d.kind, x:d.x, y:d.y })), particles: room.particles, events: room.events
  };
}

io.on('connection', socket => {
  socket.emit('meta', { maps, classes: Object.keys(classes), races: ['human','elf','orc','dwarf','kitsune','automaton'], regions: ['SA-East','US-East','US-West','EU-West','Brazil','Custom'] });

  socket.on('auth:register', ({ username, password, character, region }, cb) => {
    username = cleanName(username);
    if (username.length < 3) return cb?.({ ok:false, error:'Usuario mínimo 3 caracteres.' });
    if (String(password||'').length < 4) return cb?.({ ok:false, error:'Contraseña mínimo 4 caracteres.' });
    const key = username.toLowerCase();
    if (db.byName[key]) return cb?.({ ok:false, error:'Ese nombre ya existe.' });
    const u = makeUser(username, password); u.character = sanitizeCharacter(character); u.region = String(region || 'SA-East').slice(0,20);
    db.users[u.id] = u; db.byName[key] = u.id; saveDB();
    const token = createToken(); sessions.set(token, u.id); sockets.set(socket.id, { userId:u.id, token, roomId:null });
    cb?.({ ok:true, token, profile: publicUser(u), leaderboard: leaderboard() });
  });
  socket.on('auth:login', ({ username, password }, cb) => {
    username = cleanName(username); const id = db.byName[username.toLowerCase()]; const u = id && db.users[id];
    if (!u || passHash(password, u.salt) !== u.pass) return cb?.({ ok:false, error:'Usuario o contraseña incorrectos.' });
    u.lastLogin = Date.now(); const token = createToken(); sessions.set(token, u.id); sockets.set(socket.id, { userId:u.id, token, roomId:null });
    cb?.({ ok:true, token, profile: publicUser(u), leaderboard: leaderboard(), friends: friendList(u) });
  });
  socket.on('auth:token', ({ token }, cb) => {
    const u = authSocket(socket, token);
    if (!u) return cb?.({ ok:false });
    cb?.({ ok:true, profile: publicUser(u), leaderboard: leaderboard(), friends: friendList(u) });
  });

  socket.on('profile:update', ({ token, character, region }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false, error:'No logueado.' });
    u.character = sanitizeCharacter(character); if (region) u.region = String(region).slice(0,20); saveDB();
    cb?.({ ok:true, profile: publicUser(u) });
  });
  socket.on('shop:buy', ({ token, item }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false, error:'No logueado.' });
    const shop = { potion:120, elixir:280, 'aura-crystal':900, 'skin-ember':1200, 'bp-xp':260 };
    if (!shop[item]) return cb?.({ ok:false, error:'Item inexistente.' });
    if (u.gold < shop[item]) return cb?.({ ok:false, error:'Oro insuficiente.' });
    u.gold -= shop[item];
    if (item === 'bp-xp') u.battlePass.xp += 180; else u.inventory[item] = (u.inventory[item]||0)+1;
    saveDB(); cb?.({ ok:true, profile: publicUser(u) });
  });

  socket.on('friends:search', ({ token, q }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false });
    q = String(q || '').toLowerCase();
    const res = Object.values(db.users).filter(x => x.id !== u.id && x.username.toLowerCase().includes(q)).slice(0,12).map(x => ({ id:x.id, username:x.username, level:x.level, character:x.character, already: u.friends.includes(x.id), requested: x.requests.includes(u.id) }));
    cb?.({ ok:true, results:res });
  });
  socket.on('friends:request', ({ token, userId }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); const v = db.users[userId];
    if (!u || !v || u.id === v.id) return cb?.({ ok:false, error:'Usuario inválido.' });
    if (!v.requests.includes(u.id) && !v.friends.includes(u.id)) v.requests.push(u.id);
    if (!u.sentRequests.includes(v.id) && !u.friends.includes(v.id)) u.sentRequests.push(v.id);
    saveDB(); cb?.({ ok:true, profile: publicUser(u) });
  });
  socket.on('friends:accept', ({ token, userId }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); const v = db.users[userId];
    if (!u || !v) return cb?.({ ok:false, error:'Usuario inválido.' });
    u.requests = u.requests.filter(id => id !== v.id); v.sentRequests = v.sentRequests.filter(id => id !== u.id);
    if (!u.friends.includes(v.id)) u.friends.push(v.id); if (!v.friends.includes(u.id)) v.friends.push(u.id);
    saveDB(); cb?.({ ok:true, profile: publicUser(u), friends: friendList(u) });
  });
  socket.on('friends:list', ({ token }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false });
    cb?.({ ok:true, friends: friendList(u), requests: (u.requests||[]).map(id => db.users[id]).filter(Boolean).map(publicUser) });
  });

  socket.on('lobby:chat', ({ token, text }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false });
    const msg = { username:u.username, text:String(text||'').slice(0,180), t:Date.now() };
    db.chat.push(msg); db.chat = db.chat.slice(-80); io.emit('lobby:chat', msg); cb?.({ ok:true });
  });
  socket.on('rooms:list', (_, cb) => cb?.({ ok:true, rooms:[...rooms.values()].map(roomSummary), leaderboard: leaderboard() }));
  socket.on('room:create', ({ token, options }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false, error:'No logueado.' });
    const room = makeRoom(u.id, options || {}); const result = joinRoom(socket, room, room.password);
    cb?.(result);
  });
  socket.on('room:join', ({ token, roomId, code, password }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); if (!u) return cb?.({ ok:false, error:'No logueado.' });
    const room = rooms.get(roomId) || [...rooms.values()].find(r => r.code === String(code||'').toUpperCase());
    if (!room) return cb?.({ ok:false, error:'Sala no encontrada.' });
    cb?.(joinRoom(socket, room, String(password||'')));
  });
  socket.on('room:leave', () => leaveRoom(socket));
  socket.on('room:start', ({ token }, cb) => {
    const u = authSocket(socket, token) || getUser(socket); const s = sockets.get(socket.id); const room = s && rooms.get(s.roomId);
    if (!u || !room) return cb?.({ ok:false });
    room.status = 'playing'; room.wave = Math.max(1, room.wave); room.waveTime = 0; addRoomEvent(room, 'La batalla empezó', 'start');
    for (let i=0;i<8+room.players.size*2;i++) spawnEnemy(room);
    io.to(room.id).emit('room:started', roomSummary(room)); cb?.({ ok:true });
  });
  socket.on('input', data => {
    const s = sockets.get(socket.id); const room = s && rooms.get(s.roomId); if (!room) return;
    const p = room.players.get(s.userId); if (!p) return;
    p.inputX = Math.max(-1, Math.min(1, Number(data.x || 0))); p.inputY = Math.max(-1, Math.min(1, Number(data.y || 0)));
    p.angle = Number(data.angle || p.angle || 0);
    if (data.attack) p.wantAttack = true; if (data.skill) p.wantSkill = String(data.skill).slice(0,1);
  });
  socket.on('disconnect', () => { leaveRoom(socket); sockets.delete(socket.id); });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now(); const dt = Math.min(0.08, (now-last)/1000); last = now;
  for (const room of rooms.values()) updateRoom(room, dt, now);
}, 1000/TICK_RATE).unref();
setInterval(() => {
  for (const room of rooms.values()) if (room.status === 'playing') io.to(room.id).emit('state', serialRoomState(room));
}, 50).unref();

app.get('/health', (_, res) => res.json({ ok:true, rooms: rooms.size, users: Object.keys(db.users).length }));
server.listen(PORT, () => console.log(`Aetherfall Forged online at http://localhost:${PORT}`));
