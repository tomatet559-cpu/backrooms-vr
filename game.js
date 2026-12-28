// ============================================================
//  Backrooms VR Lobby : réseau, décor, avatars, mouvement VR/bureau
// ============================================================
const $ = id => document.getElementById(id);
const socket = io();

let myId = null, roomCode = null, isHost = false, started = false, world = false;
let supportsVR = false, lobbyData = null;
const lobbyPlayers = new Map(); // id -> { name, color }
const remotes = new Map();      // id -> avatar

// ---------- Interface du lobby ----------
const myName = () => $('name').value.trim() || 'Joueur';
$('create').onclick = () => socket.emit('create-room', { name: myName() });
$('join').onclick = () => socket.emit('join-room', { name: myName(), code: $('code').value });
$('copy').onclick = () => navigator.clipboard && navigator.clipboard.writeText(roomCode);
$('start').onclick = () => socket.emit('start');
$('desk').onclick = () => enterWorld(false);
$('vr').onclick = () => enterVR();

function refreshButtons() {
  $('desk').disabled = !started;
  $('vr').disabled = !(started && supportsVR);
}

if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-vr').then(ok => {
    supportsVR = ok;
    refreshButtons();
    if (!ok) $('status').textContent = 'Aucun casque VR détecté : utilise le mode ordinateur.';
  }).catch(() => {});
}

socket.on('error-msg', m => { $('err').textContent = m; });

socket.on('joined', d => {
  myId = d.id; roomCode = d.code;
  $('join-view').classList.add('hidden');
  $('room-view').classList.remove('hidden');
  $('roomcode').textContent = d.code;
  $('err').textContent = '';
});

socket.on('lobby', d => {
  lobbyData = d;
  isHost = d.host === myId;
  started = d.started;
  lobbyPlayers.clear();
  const ul = $('players');
  ul.innerHTML = '';
  d.players.forEach(p => {
    lobbyPlayers.set(p.id, p);
    const li = document.createElement('li');
    li.textContent = p.name + (p.id === d.host ? ' (hôte)' : '') + (p.id === myId ? ' (toi)' : '');
    li.style.color = p.color;
    ul.appendChild(li);
  });
  $('start').classList.toggle('hidden', !isHost || started);
  refreshButtons();
  drawSign();
});

socket.on('start', () => {
  started = true;
  $('status').textContent = 'Partie lancée : tu peux entrer dans le salon.';
  refreshButtons();
});

socket.on('player-left', id => {
  const a = remotes.get(id);
  if (a) { scene.remove(a.group); remotes.delete(id); }
});

socket.on('state', s => {
  let a = remotes.get(s.id);
  if (!a) a = createRemote(s.id);
  const u = a.userData;
  u.tb.set(s.b[0], 0, s.b[1]);
  u.th = s.h;
  u.tyaw = s.y;
  u.tl.fromArray(s.l);
  u.tr.fromArray(s.r);
});

// ---------- Moteur 3D ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3412);
scene.fog = new THREE.Fog(0x4a4216, 4, 22);
scene.add(new THREE.HemisphereLight(0xfff3b0, 0x3a2e10, 0.9));

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 80);
camera.position.y = 1.6;
const rig = new THREE.Group(); // le "corps" du joueur : il se déplace, la caméra est dedans
rig.add(camera);
scene.add(rig);

// Contrôleurs VR (attachés au rig, comme la caméra)
const ctrl = [renderer.xr.getController(0), renderer.xr.getController(1)];
const handMat = new THREE.MeshStandardMaterial({ color: 0xddd8c0, roughness: .8 });
ctrl.forEach(c => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), handMat);
  m.visible = false;
  c.add(m);
  rig.add(c);
  c.addEventListener('connected', e => { c.userData.hand = e.data.handedness; m.visible = true; });
  c.addEventListener('disconnected', () => { m.visible = false; });
});

// ---------- Textures procédurales ----------
function makeCanvasTex(draw, w, h, rep) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

const wallTex = makeCanvasTex((g, w, h) => {
  g.fillStyle = '#cdb84a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 32) { g.fillStyle = 'rgba(120,100,20,0.22)'; g.fillRect(i, 0, 4, h); }
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(255,250,200,${Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}, 256, 256, 4);

const carpetTex = makeCanvasTex((g, w, h) => {
  g.fillStyle = '#8a7a3a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8000; i++) {
    g.fillStyle = `rgba(${70 + Math.random() * 60},${60 + Math.random() * 50},30,0.5)`;
    g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
  }
}, 256, 256, 8);

const ceilTex = makeCanvasTex((g, w, h) => {
  g.fillStyle = '#d8cf9a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#8f8650'; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
}, 256, 256, 10);

// ---------- Labyrinthe (style backrooms) ----------
const N = 10, S = 3, H = 3, OX = -N * S / 2;

function makeMaze(n) {
  const g = [];
  for (let y = 0; y < n; y++) {
    g.push([]);
    for (let x = 0; x < n; x++) g[y].push({ n: 1, s: 1, e: 1, w: 1, v: 0 });
  }
  const dirs = [[0, -1, 'n', 's'], [0, 1, 's', 'n'], [1, 0, 'e', 'w'], [-1, 0, 'w', 'e']];
  const st = [[0, 0]];
  g[0][0].v = 1;
  while (st.length) {
    const [x, y] = st[st.length - 1];
    const nb = dirs.filter(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < n && ny < n && !g[ny][nx].v;
    });
    if (!nb.length) { st.pop(); continue; }
    const [dx, dy, a, b] = nb[Math.floor(Math.random() * nb.length)];
    const nx = x + dx, ny = y + dy;
    g[y][x][a] = 0; g[ny][nx][b] = 0; g[ny][nx].v = 1;
    st.push([nx, ny]);
  }
  return g;
}

const maze = makeMaze(N);
// Petit salon ouvert dans le coin (2x2 cases) : c'est ici que se trouve le lobby
maze[0][0].e = 0; maze[0][1].w = 0;
maze[0][0].s = 0; maze[1][0].n = 0;
maze[0][1].s = 0; maze[1][1].n = 0;
maze[1][0].e = 0; maze[1][1].w = 0;

const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: .9 });
const boxes = []; // pour les collisions

function addWall(x, z, hx, hz) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, H, hz * 2), wallMat);
  m.position.set(x, H / 2, z);
  scene.add(m);
  boxes.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
}

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const c = maze[y][x];
    const cx = OX + x * S, cz = OX + y * S;
    if (c.e) addWall(cx + S, cz + S / 2, 0.1, S / 2);
    if (c.s) addWall(cx + S / 2, cz + S, S / 2, 0.1);
    if (y === 0 && c.n) addWall(cx + S / 2, cz, S / 2, 0.1);
    if (x === 0 && c.w) addWall(cx, cz + S / 2, 0.1, S / 2);
  }
}

const size = N * S;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
  new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const ceil = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
  new THREE.MeshStandardMaterial({ map: ceilTex, color: 0xe8e0b0 }));
ceil.rotation.x = Math.PI / 2;
ceil.position.y = H;
scene.add(ceil);

// Néons au plafond (certains clignotent)
const panelMats = [];
const panelGeo = new THREE.PlaneGeometry(1.2, 1.2);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    if ((x + y) % 2) continue;
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff8d0 });
    const p = new THREE.Mesh(panelGeo, mat);
    p.rotation.x = Math.PI / 2;
    p.position.set(OX + x * S + S / 2, H - 0.01, OX + y * S + S / 2);
    scene.add(p);
    panelMats.push(mat);
  }
}

const lobbyLight = new THREE.PointLight(0xffe9a0, 1.2, 12);
lobbyLight.position.set(OX + S, H - 0.5, OX + S);
scene.add(lobbyLight);

// Panneau du salon (affiche le code et les joueurs)
const signCanvas = document.createElement('canvas');
signCanvas.width = 512; signCanvas.height = 256;
const signTex = new THREE.CanvasTexture(signCanvas);
const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), new THREE.MeshBasicMaterial({ map: signTex }));
sign.position.set(OX + 0.12, 1.8, OX + S);
sign.rotation.y = Math.PI / 2;
scene.add(sign);

function drawSign() {
  const g = signCanvas.getContext('2d');
  g.fillStyle = '#1a1500'; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = '#e8d060'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 244);
  g.fillStyle = '#ffe98a'; g.textAlign = 'center';
  g.font = 'bold 46px sans-serif';
  g.fillText('SALON ' + (lobbyData ? lobbyData.code : ''), 256, 64);
  g.font = '26px sans-serif';
  if (lobbyData) {
    lobbyData.players.slice(0, 6).forEach((p, i) => g.fillText((i + 1) + '. ' + p.name, 256, 108 + i * 26));
  }
  signTex.needsUpdate = true;
}
drawSign();

// ---------- Avatars originaux (formes simples) ----------
function makeLabel(name) {
  const lc = document.createElement('canvas');
  lc.width = 256; lc.height = 64;
  const lg = lc.getContext('2d');
  lg.fillStyle = 'rgba(0,0,0,.6)'; lg.fillRect(0, 0, 256, 64);
  lg.fillStyle = '#fff'; lg.font = 'bold 32px sans-serif'; lg.textAlign = 'center';
  lg.fillText(name.slice(0, 14), 128, 42);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(lc), depthTest: false }));
  sprite.scale.set(0.6, 0.15, 1);
  return sprite;
}

function createRemote(id) {
  const info = lobbyPlayers.get(id) || { name: 'Joueur', color: '#888888' };

  // Matériaux : employé de bureau des backrooms (veste jaune usée, pantalon marron)
  const suit   = new THREE.MeshStandardMaterial({ color: 0xd9c24a, roughness: .9 });
  const pants  = new THREE.MeshStandardMaterial({ color: 0x4a3b2a, roughness: 1 });
  const shirt  = new THREE.MeshStandardMaterial({ color: 0xeeeadb, roughness: .8 });
  const tie    = new THREE.MeshStandardMaterial({ color: info.color, roughness: .6 });
  const skin   = new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: .8 });
  const hair   = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 1 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

  const group = new THREE.Group();

  // Jambes
  [-0.1, 0.1].forEach(x => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.8, 10), pants);
    leg.position.set(x, 0.4, 0);
    group.add(leg);
  });

  // Torse (veste) et chemise
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.7, 12), suit);
  torso.position.y = 1.0;
  torso.scale.z = 0.6;
  group.add(torso);

  const shirtPanel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.02), shirt);
  shirtPanel.position.set(0, 1.2, -0.11);
  group.add(shirtPanel);

  const tiePiece = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.35, 0.02), tie);
  tiePiece.position.set(0, 1.1, -0.13);
  group.add(tiePiece);

  // Tête : visage, yeux, cheveux
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16), skin);
  head.position.y = 1.5;
  group.add(head);

  [-0.055, 0.055].forEach(x => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), eyeMat);
    eye.position.set(x, 0.02, -0.14);
    head.add(eye);
  });

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
    hair
  );
  hairCap.position.y = 0.02;
  head.add(hairCap);

  const label = makeLabel(info.name);
  label.position.y = 0.32;
  head.add(label);

  // Mains (sphères de peau)
  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), skin);
  const hr = hl.clone();
  group.add(hl, hr);

  scene.add(group);
  const a = {
    group, head, hl, hr,
    userData: {
      tb: new THREE.Vector3(), th: 1.5, tyaw: 0,
      tl: new THREE.Vector3(), tr: new THREE.Vector3(),
    },
  };
  remotes.set(id, a);
  return a;
}

function updateRemote(a) {
  const u = a.userData;
  a.group.position.lerp(u.tb, 0.3);
  a.head.position.y += (u.th - a.head.position.y) * 0.3;
  let d = u.tyaw - a.head.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  a.head.rotation.y += d * 0.3;
  a.hl.position.lerp(u.tl.clone().sub(a.group.position), 0.3);
  a.hr.position.lerp(u.tr.clone().sub(a.group.position), 0.3);
}

// ---------- Entrée dans le monde ----------
function enterWorld(vr) {
  if (world) return;
  world = true;
  $('menu').classList.add('hidden');
  if (!vr) $('hud').classList.remove('hidden');

  const ids = [...lobbyPlayers.keys()];
  const idx = Math.max(ids.indexOf(myId), 0);
  const ang = idx / Math.max(ids.length, 1) * Math.PI * 2;
  const cx = OX + S, cz = OX + S;
  rig.position.set(cx + Math.cos(ang) * 1.2, 0, cz + Math.sin(ang) * 1.2);
  yaw = Math.atan2(rig.position.x - cx, rig.position.z - cz); // regarde le centre du salon
  renderer.setAnimationLoop(loop);
  if (!vr) renderer.domElement.requestPointerLock();
}

async function enterVR() {
  try {
    const s = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'hand-tracking'],
    });
    s.addEventListener('end', () => location.reload());
    await renderer.xr.setSession(s);
    enterWorld(true);
  } catch (e) {
    $('status').textContent = 'VR indisponible : ' + e.message;
  }
}

// ---------- Mouvement ----------
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; });
addEventListener('keyup', e => { keys[e.code] = false; });

let yaw = 0, pitch = 0;
renderer.domElement.addEventListener('click', () => {
  if (world && !renderer.xr.isPresenting) renderer.domElement.requestPointerLock();
});
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement || renderer.xr.isPresenting) return;
  yaw -= e.movementX * 0.002;
  pitch = clamp(pitch - e.movementY * 0.002, -1.4, 1.4);
  camera.rotation.x = pitch;
});

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dead = v => (Math.abs(v) < 0.15 ? 0 : v);
let snapCool = 0;

function readInput(dt) {
  let ix = 0, iz = 0;
  if (keys.KeyD) ix += 1;
  if (keys.KeyA) ix -= 1;
  if (keys.KeyS) iz += 1;
  if (keys.KeyW) iz -= 1;

  const session = renderer.xr.getSession && renderer.xr.getSession();
  if (session) {
    for (const src of session.inputSources) {
      const ax = src.gamepad && src.gamepad.axes;
      if (!ax) continue;
      if (src.handedness === 'left') { ix += dead(ax[2]); iz += dead(ax[3]); }
      if (src.handedness === 'right' && snapCool <= 0 && Math.abs(ax[2]) > 0.7) {
        yaw -= Math.sign(ax[2]) * Math.PI / 6; // rotation par à-coups
        snapCool = 0.35;
      }
    }
  }
  snapCool -= dt;

  if (ix || iz) {
    const len = Math.hypot(ix, iz);
    ix /= len; iz /= len;
    const speed = 2.2 * dt;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // avant
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);  // droite
    rig.position.x += (rx * ix - fx * iz) * speed;
    rig.position.z += (rz * ix - fz * iz) * speed;
  }
}

// Collision cercle / pavés (le joueur ne traverse pas les murs)
const PLAYER_R = 0.3;
function collide(p) {
  for (const b of boxes) {
    const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
    const dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < PLAYER_R * PLAYER_R) {
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = (PLAYER_R - d) / d;
        p.x += dx * push; p.z += dz * push;
      } else {
        p.x += PLAYER_R;
      }
    }
  }
}

// ---------- Envoi de la position ----------
const round = v => Math.round(v * 1000) / 1000;

function getHands(cam, fwd) {
  if (renderer.xr.isPresenting) {
    const left = ctrl.find(c => c.userData.hand === 'left') || ctrl[0];
    const right = ctrl.find(c => c.userData.hand === 'right') || ctrl[1];
    const l = new THREE.Vector3(), r = new THREE.Vector3();
    left.getWorldPosition(l);
    right.getWorldPosition(r);
    return { l, r };
  }
  // Bureau : mains fictives devant la caméra
  const rt = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const base = cam.clone().addScaledVector(fwd, 0.4).add(new THREE.Vector3(0, -0.35, 0));
  return { l: base.clone().addScaledVector(rt, -0.25), r: base.clone().addScaledVector(rt, 0.25) };
}

function sendState() {
  if (!roomCode) return;
  const cam = new THREE.Vector3(), fwd = new THREE.Vector3();
  camera.getWorldPosition(cam);
  camera.getWorldDirection(fwd);
  const hands = getHands(cam, fwd);
  socket.volatile.emit('state', {
    b: [round(cam.x), round(cam.z)],
    h: round(cam.y),
    y: round(Math.atan2(-fwd.x, -fwd.z)),
    l: hands.l.toArray().map(round),
    r: hands.r.toArray().map(round),
  });
}

// ---------- Boucle principale ----------
let last = performance.now(), sendAcc = 0;

function flicker(t) {
  panelMats.forEach((m, i) => {
    const f = Math.sin(t * 0.002 + i * 12.9) * 0.5 + 0.5;
    const off = ((i * 7919 + Math.floor(t / 3000)) % 23 === 0) ? 0.25 : 1; // panne ponctuelle
    m.color.setRGB(off * (0.9 + 0.1 * f), off * (0.95 + 0.05 * f), off * 0.7);
  });
  lobbyLight.intensity = 1.2 * (Math.random() < 0.02 ? 0.4 : 1);
}

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  readInput(dt);
  collide(rig.position);
  rig.rotation.y = yaw;
  camera.rotation.x = renderer.xr.isPresenting ? camera.rotation.x : pitch;

  // Mains VR visibles uniquement quand elles sont suivies
  ctrl.forEach(c => { if (c.children[0]) c.children[0].visible = renderer.xr.isPresenting && !!c.userData.hand; });

  remotes.forEach(updateRemote);
  flicker(now);

  sendAcc += dt;
  if (sendAcc > 0.066) { sendAcc = 0; sendState(); }

  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Affichage initial : le rendu ne démarre qu'à l'entrée dans le monde
