import * as THREE from './vendor/three.module.js';
import {
  PLAYER, WEAPONS, BOXES, ARENA_HALF, DART_LIFE, MAX_PLAYERS, RESPAWN_TIME,
  stepDart, HEAL_AMOUNT, TEAM_PRESETS, BAZOOKA, MODOS, TEMPOS_SALA, FALAS, MOTIVOS_DENUNCIA, BILUS_JOGO,
  MARTELO, ARCO, ORDEM_ARMAS, usaMunicao, municaoInicial, AGACHADO, DESLIZE,
} from './shared/game-data.js';
import { ClassicWorld, worldFromMap } from './shared/world.js';
import { passoFisica } from './shared/fisica.js';
import { makeRobo, makeDesmonte } from './robo.js';
import { makeBilus, makePixelBurst, makeHeartMesh, makeGooBall, makeFartBall, makeFartCloud, makeShockwave } from './bilus.js';
import { makeCharacter, decodeLook, encodeLook, randomLook, LOOK_KEY, SETTINGS_KEY } from './character.js';
import { ChunkRenderer, addSurroundings } from './voxel-render.js';
import { criarLeitor, navegarMenu } from './controle.js';
import { criarMinimapa } from './minimapa.js';

const $ = id => document.getElementById(id);

// =================== Configurações (conforto) ===================
const SETTINGS_DEF = [
  { k: 'cam', label: 'Câmera', type: 'select', def: '1', opts: [['1', '1ª pessoa'], ['3', '3ª pessoa (atrás do boneco)']] },
  { k: 'fov', label: 'Campo de visão', type: 'range', min: 70, max: 110, step: 1, def: 95 },
  { k: 'sens', label: 'Sensibilidade', type: 'range', min: 1, max: 20, step: 1, def: 6 },
  { k: 'sensPad', label: 'Sensibilidade do controle', type: 'range', min: 1, max: 20, step: 1, def: 6 },
  { k: 'zoom', label: 'Zoom da mira de rifle', type: 'select', def: 'suave', opts: [['suave', 'Suave'], ['instantaneo', 'Instantâneo']] },
  { k: 'invertY', label: 'Inverter mira (vertical)', type: 'select', def: 'no', opts: [['no', 'Não'], ['yes', 'Sim']] },
  { k: 'cross', label: 'Mira fixa', type: 'select', def: 'cross', opts: [['cross', 'Cruz'], ['dot', 'Ponto'], ['circle', 'Círculo + ponto'], ['big', 'Cruz grande']] },
  { k: 'crossColor', label: 'Cor da mira', type: 'select', def: '#22ff55', opts: [['#22ff55', 'Verde'], ['#ffffff', 'Branca'], ['#ffee00', 'Amarela'], ['#00e5ff', 'Ciano'], ['#ff3bf2', 'Rosa']] },
  { k: 'crossSize', label: 'Tamanho da mira', type: 'range', min: 1, max: 4, step: 1, def: 2 },
  { k: 'quality', label: 'Gráficos', type: 'select', def: 'high', opts: [['high', 'Normal'], ['low', 'Leve (PC fraco)']] },
  { k: 'sound', label: 'Som', type: 'select', def: 'on', opts: [['on', 'Ligado'], ['off', 'Desligado']] },
];
const settings = {};
let saved = {};
try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { saved = {}; }
for (const d of SETTINGS_DEF) settings[d.k] = saved[d.k] ?? d.def;
let myLook = '';
try { myLook = localStorage.getItem(LOOK_KEY) || ''; } catch { /* sem armazenamento */ }
if (!/^[mf](\.\d{1,3}){13}$/.test(myLook)) { myLook = encodeLook(randomLook()); try { localStorage.setItem(LOOK_KEY, myLook); } catch { /* */ } }
// Conta (Etapa 4): o jogo só abre com login. O nome no jogo é o apelido, e o visual fica salvo na conta.
const VISUAL_RE = /^[mf](\.\d{1,3}){13}$/;
let eu = null;
try {
  const r = await fetch('/api/eu', { cache: 'no-store' });
  if (r.status === 401) location.href = '/entrar?volta=%2Fjogar';
  else eu = await r.json();
} catch { /* sem conexão: o lobby avisa ao tentar jogar */ }
const salvarVisualNaConta = v => fetch('/api/eu/visual', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: v }) }).catch(() => {});
if (eu && VISUAL_RE.test(eu.visual || '')) { myLook = eu.visual; try { localStorage.setItem(LOOK_KEY, myLook); } catch { /* */ } }
else if (eu) salvarVisualNaConta(myLook);
let chosenWeapon = Number.isInteger(saved.weapon) ? saved.weapon : 0;
function save() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, weapon: chosenWeapon, name: $('nameIn').value, room: selectedRoom })); } catch { /* sem armazenamento */ }
}

function renderSettings(el) {
  el.innerHTML = '';
  for (const d of SETTINGS_DEF) {
    const row = document.createElement('div'); row.className = 'row';
    const lab = document.createElement('span'); lab.textContent = d.label; row.appendChild(lab);
    if (d.type === 'range') {
      const wrap = document.createElement('span'); wrap.style.cssText = 'display:flex;gap:6px;align-items:center;flex:1;justify-content:flex-end';
      const inp = document.createElement('input'); inp.type = 'range'; inp.min = d.min; inp.max = d.max; inp.step = d.step; inp.value = settings[d.k];
      const val = document.createElement('span'); val.className = 'val'; val.textContent = settings[d.k];
      inp.oninput = () => { settings[d.k] = Number(inp.value); val.textContent = inp.value; applySettings(); save(); };
      wrap.append(inp, val); row.appendChild(wrap);
    } else {
      const sel = document.createElement('select');
      for (const [v, t] of d.opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
      sel.value = settings[d.k];
      sel.onchange = () => { settings[d.k] = sel.value; applySettings(); save(); };
      row.appendChild(sel);
    }
    el.appendChild(row);
  }
}

function drawCross() {
  const el = $('cross'); el.innerHTML = '';
  el.style.setProperty('--cc', settings.crossColor);
  const s = Number(settings.crossSize);
  const add = (css) => { const d = document.createElement('div'); d.className = 'c'; d.style.cssText = css; el.appendChild(d); };
  const t = 1 + s; // espessura
  if (settings.cross === 'dot' || settings.cross === 'circle') {
    const r = 2 + s; add(`width:${r * 2}px;height:${r * 2}px;left:${-r}px;top:${-r}px;border-radius:50%`);
  }
  if (settings.cross === 'circle') {
    const R = 10 + s * 4;
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;width:${R * 2}px;height:${R * 2}px;left:${-R}px;top:${-R}px;border-radius:50%;border:${t}px solid ${settings.crossColor};box-shadow:0 0 0 1px #000a, inset 0 0 0 1px #000a`;
    el.appendChild(d);
  }
  if (settings.cross === 'cross' || settings.cross === 'big') {
    const len = (settings.cross === 'big' ? 14 : 7) + s * 3, gap = 4 + s;
    add(`width:${len}px;height:${t}px;left:${gap}px;top:${-t / 2}px`);
    add(`width:${len}px;height:${t}px;left:${-gap - len}px;top:${-t / 2}px`);
    add(`width:${t}px;height:${len}px;top:${gap}px;left:${-t / 2}px`);
    add(`width:${t}px;height:${len}px;top:${-gap - len}px;left:${-t / 2}px`);
    add(`width:${t}px;height:${t}px;left:${-t / 2}px;top:${-t / 2}px`);
  }
}

function applySettings() {
  drawCross();
  if (camera) { camera.fov = Number(settings.fov); camera.updateProjectionMatrix(); }
  if (renderer) renderer.setPixelRatio(settings.quality === 'low' ? 0.75 : Math.min(devicePixelRatio, 1.5));
}

// =================== Texturas e modelos ===================
function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, 128, 3); g.fillRect(0, 0, 3, 128);
  g.fillStyle = '#f0f0f0'; g.beginPath(); g.arc(64, 64, 20, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#dadada'; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 20, 0.3, Math.PI * 1.2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function crateTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#c9c9c9'; g.lineWidth = 12; g.strokeRect(6, 6, 116, 116);
  g.lineWidth = 9; g.beginPath(); g.moveTo(10, 10); g.lineTo(118, 118); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {};

function scaleUVs(geo, w, h, d, tile = 2) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
  }
  uv.needsUpdate = true;
}

const hex = n => '#' + n.toString(16).padStart(6, '0');
function faceTexture(skin) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = hex(skin); g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#111'; g.fillRect(18, 20, 7, 11); g.fillRect(39, 20, 7, 11);
  g.strokeStyle = '#111'; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.arc(32, 34, 13, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}
function nameSprite(text, bg = null, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px Segoe UI, sans-serif';
  const w = Math.min(250, g.measureText(text).width + 24);
  g.fillStyle = bg === null ? '#000000aa' : hex(bg) + 'dd'; g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 48, 12); g.fill();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33, 236);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(1.8, 0.45, 1);
  return s;
}

const lambert = c => new THREE.MeshLambertMaterial({ color: c });

function makeBazooka() {
  const g = new THREE.Group();
  const add = (geo, color, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, lambert(color)); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 14), 0x7c3aed, 0, 0.05, -0.15, Math.PI / 2);   // tubo
  add(new THREE.CylinderGeometry(0.16, 0.13, 0.14, 14), 0x22c55e, 0, 0.05, -0.72, Math.PI / 2);  // boca
  add(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 14), 0x22c55e, 0, 0.05, 0.4, Math.PI / 2);     // traseira
  add(new THREE.BoxGeometry(0.08, 0.2, 0.1), 0x222222, 0, -0.14, 0.05, 0.2);                     // cabo
  add(new THREE.BoxGeometry(0.08, 0.18, 0.1), 0x222222, 0, -0.13, -0.35);                         // apoio
  add(new THREE.BoxGeometry(0.06, 0.12, 0.2), 0xff7a00, 0, 0.22, -0.1);                           // mira
  return g;
}

// Martelo de Espuma: brinquedo de desenho próprio (cabeça laranja em barril, tampas azuis, cabo listrado).
// O cabo fica no eixo +y (a mão segura embaixo); a cabeça fica no alto, deitada no eixo z.
function makeMartelo() {
  const g = new THREE.Group();
  const add = (geo, color, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, lambert(color)); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8), 0xf1f1f1, 0, 0.25, 0);          // cabo
  for (const y of [0.04, 0.2, 0.36]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), 0x2f6fe0, 0, y, 0); // listras
  add(new THREE.CylinderGeometry(0.07, 0.06, 0.1, 8), 0x262b33, 0, -0.08, 0);             // ponta do cabo
  add(new THREE.CylinderGeometry(0.15, 0.15, 0.34, 12), 0xff7a00, 0, 0.62, 0, Math.PI / 2); // cabeça
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12), 0x2f6fe0, 0, 0.62, -0.2, Math.PI / 2); // tampa da frente
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12), 0x2f6fe0, 0, 0.62, 0.2, Math.PI / 2);  // tampa de trás
  add(new THREE.BoxGeometry(0.31, 0.05, 0.05), 0xffffff, 0, 0.62, 0).rotation.y = 0;      // faixa branca
  return g;
}
// Arco de Espuma: arco azul com pontas laranja, corda e flecha de ponta de espuma.
// userData.puxar(f): estica a corda e recua a flecha (f de 0 a 1).
function makeArco() {
  const g = new THREE.Group(), R = 0.5;
  const arcoGeo = new THREE.TorusGeometry(R, 0.03, 6, 18, Math.PI * 0.8);
  arcoGeo.rotateZ(Math.PI * 0.6); arcoGeo.rotateY(-Math.PI / 2);
  const arco = new THREE.Mesh(arcoGeo, lambert(0x2f6fe0)); arco.position.z = R * 0.66; g.add(arco);
  const ponta = R * Math.cos(Math.PI * 0.6) + R * 0.66, alto = R * Math.sin(Math.PI * 0.6); // z e y das pontas
  for (const sy of [-1, 1]) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), lambert(0xff7a00)); t.position.set(0, alto * sy, ponta); g.add(t); }
  const pega = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.08), lambert(0x262b33)); pega.position.set(0, 0, R * 0.66 - R); g.add(pega); // onde a mão segura
  const corda = lambert(0xf1f1f1), c1 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.012), corda), c2 = c1.clone(); g.add(c1, c2);
  const flecha = new THREE.Group();
  const haste = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 6), lambert(0xfacc15)); haste.rotation.x = Math.PI / 2; flecha.add(haste);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.1, 8), lambert(0xff7a00)); cab.rotation.x = Math.PI / 2; cab.position.z = -0.44; flecha.add(cab);
  for (let i = 0; i < 3; i++) { const pena = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.07, 0.12), lambert(0x2f6fe0)); pena.position.z = 0.34; pena.rotation.z = i * Math.PI * 2 / 3; flecha.add(pena); }
  g.add(flecha);
  g.userData.puxar = (f = 0) => {
    const nz = ponta + f * 0.3; // ponto onde a flecha encosta na corda
    for (const [c, sy] of [[c1, 1], [c2, -1]]) {
      const dy = alto, dz = nz - ponta, L = Math.hypot(dy, dz);
      c.scale.y = L; c.position.set(0, sy * alto / 2, (ponta + nz) / 2); c.rotation.x = -sy * Math.atan2(dz, dy);
    }
    flecha.position.z = nz - 0.4;
  };
  g.userData.puxar(0);
  return g;
}

function makeBlaster(wid) {
  if (wid === BAZOOKA) return makeBazooka();
  if (wid === MARTELO) return makeMartelo();
  if (wid === ARCO) return makeArco();
  const w = WEAPONS[wid];
  const g = new THREE.Group();
  const body = lambert(w.body), acc = lambert(w.accent), dark = lambert(0x222222), tip = lambert(w.tip);
  const sc = wid === 1 ? 1.25 : 1;
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x * sc, y * sc, z * sc); m.rotation.x = rx; m.scale.setScalar(sc); g.add(m); return m; };
  add(new THREE.BoxGeometry(0.14, 0.17, 0.5), body, 0, 0, 0);
  add(new THREE.BoxGeometry(0.08, 0.06, 0.42), acc, 0, 0.11, 0);           // trilho
  add(new THREE.BoxGeometry(0.09, 0.22, 0.1), dark, 0, -0.16, 0.16, 0.25);  // cabo
  add(new THREE.BoxGeometry(0.1, 0.14, 0.14), acc, 0, -0.13, -0.06);        // carregador
  const barrels = wid === 2 ? [-0.04, 0.04] : [0];
  for (const bx of barrels) {
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10), acc, bx, 0.02, -0.38, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.048, 0.048, 0.05, 10), tip, bx, 0.02, -0.54, Math.PI / 2);
  }
  if (wid === 1) add(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 8), dark, 0, 0.02, 0.02, Math.PI / 2); // tambor
  return g;
}

// Personagem: corpo do criador (character.js) + blaster do jogo + nome + anel do time.
// uniform (opcional) = roupa e capacete do time, que substituem os do jogador.
const CHAR_SCALE = 0.8;
// Robô de Treino (Etapa 10): modelo próprio (robo.js), com o blaster de treino dele
function makeAvatarRobo(label, tc) {
  const rb = makeRobo();
  rb.root.scale.setScalar(CHAR_SCALE);
  const root = new THREE.Group(); root.add(rb.root);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20), new THREE.MeshBasicMaterial({ color: tc ?? 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; root.add(shadow);
  let tag = null;
  if (label) { tag = nameSprite(label, tc); tag.position.y = 2.15; root.add(tag); }
  const a = { root, body: rb.body, head: rb.head, gunHolder: rb.gunHolder, tag, w: 0, robo: true };
  a.setWeapon = () => {};
  a.pose = (pitch, moving, dt, dead) => rb.pose(pitch, moving, dt, dead);
  return a;
}
function makeAvatar(lookCode, wid, label, tc = null, ally = false, uniform = null) {
  if (lookCode === 'robo') return makeAvatarRobo(label, tc);
  let look = decodeLook(lookCode);
  if (uniform) look = { ...look, primary: uniform.primary, secondary: uniform.secondary, pattern: uniform.pattern, helmet: uniform.helmet };
  const c = makeCharacter(look);
  c.blaster.visible = false;
  c.root.scale.setScalar(CHAR_SCALE);
  const root = new THREE.Group(); root.add(c.root);
  const body = c.body, [legL, legR] = c.legs, [armL, armR] = c.arms, head = c.head, tail = head.userData.tail;
  const gunHolder = new THREE.Group(); gunHolder.position.set(0, -0.74, -0.06); gunHolder.rotation.x = -Math.PI / 2;
  gunHolder.scale.setScalar(1 / CHAR_SCALE); armR.add(gunHolder);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20), new THREE.MeshBasicMaterial({ color: tc ?? 0x000000, transparent: true, opacity: tc === null ? 0.25 : 0.6, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; root.add(shadow);
  let tag = null;
  if (label) {
    tag = nameSprite(label, tc); tag.position.y = 2.25; root.add(tag);
    if (ally) { tag.material.depthTest = false; tag.renderOrder = 5; } // colegas de time: nome visível através das paredes
  }
  const a = { root, body, legL, legR, armL, armR, head, gunHolder, tag, w: -1, walk: 0, golpeT: 0, agY: 0 };
  a.setWeapon = (id) => {
    if (a.w === id) return; a.w = id;
    gunHolder.clear(); const gun = makeBlaster(id); gun.position.z = -0.1; gunHolder.add(gun);
  };
  a.setWeapon(wid);
  a.golpe = () => { a.golpeT = 0.3; };
  // ag: 0 em pé, 1 agachado, 2 deslizando (o corpo desce e as pernas vão para a frente)
  a.pose = (pitch, moving, dt, dead, ag = 0) => {
    a.walk += dt * (moving && !ag ? 10 : 0);
    const sw = moving && !ag ? Math.sin(a.walk) * 0.6 : 0;
    const alvoY = dead ? 0 : ag === 2 ? -0.62 : ag === 1 ? -0.5 : 0;
    a.agY += (alvoY - a.agY) * Math.min(1, dt * 14);
    const dobra = -a.agY / 0.5; // 0 em pé, 1 agachado, ~1,24 deslizando
    legL.rotation.x = sw + dobra * 1.15; legR.rotation.x = -sw + dobra * (ag === 2 ? 1.15 : 0.75);
    a.golpeT = Math.max(0, a.golpeT - dt);
    const bate = a.golpeT > 0 ? -Math.sin((1 - a.golpeT / 0.3) * Math.PI) * 1.1 : 0; // martelo: o braço desce e volta
    armR.rotation.set(Math.PI / 2 + pitch + bate, 0, 0);
    armL.rotation.set(Math.PI / 2 + pitch * 0.9, -0.6, 0);
    head.rotation.set(pitch * 0.5, 0, 0);
    if (tail) tail.rotation.z = moving ? Math.sin(a.walk) * 0.12 : 0;
    if (dead) { body.rotation.set(0, 0, Math.PI / 2); body.position.y = 0.3; }
    else { body.rotation.set(ag === 2 ? 0.3 : 0, 0, 0); body.position.y = a.agY; }
  };
  a.pose(0, false, 0, false);
  return a;
}
const uniformOf = (team) => (team >= 0 && teams[team] ? teams[team].uniform : null);

// =================== Lobby ===================
function buildLobby() {
  $('editChar').onclick = () => { save(); location.href = '/personagem?jogo=1'; };
  $('randChar').onclick = () => { myLook = encodeLook(randomLook()); try { localStorage.setItem(LOOK_KEY, myLook); } catch { /* */ } salvarVisualNaConta(myLook); updatePreview(); };
  const wg = $('weaponGrid');
  // arma com que se começa: os 3 blasters e o arco (o martelo e a bazuca não)
  const iniciais = ORDEM_ARMAS.map(id => WEAPONS[id]).filter(w => usaMunicao(w));
  if (!iniciais.some(w => w.id === chosenWeapon)) chosenWeapon = 0;
  iniciais.forEach(w => {
    const b = document.createElement('button'); b.className = 'opt' + (w.id === chosenWeapon ? ' sel' : '');
    b.innerHTML = `<b style="color:${hex(w.body)}">■</b> `; b.append(w.name);
    const s = document.createElement('small'); s.textContent = w.desc; b.appendChild(s);
    b.onclick = () => { chosenWeapon = w.id; [...wg.children].forEach(c => c.classList.toggle('sel', c === b)); updatePreview(); save(); };
    wg.appendChild(b);
  });
  $('nameIn').value = eu ? eu.apelido : (saved.name || '');
  $('nameIn').readOnly = true;
  if (eu && eu.visitante) { // visitante: só a sala de teste, sem criar sala
    $('nameIn').title = 'Nome de visitante. Para mudar, use "Trocar nome" no alto.';
    $('novaSalaBtn').style.display = 'none';
    $('rodapeSalas').textContent = '🎭 Você está testando sem cadastro: os pontos valem só para o placar desta partida. Com um convite, você cria a sua conta e entra no ranking.';
  }
  selectedRoom = saved.room || '';
  renderSettings($('settingsLobby'));
  drawCross();
  $('playBtn').onclick = startGame;
  $('nameIn').onkeydown = e => { if (e.key === 'Enter') startGame(); };
  $('novaSalaBtn').onclick = abrirCriarSala;
  $('csCancelar').onclick = fecharCriarSala;
  $('criarSala').onclick = e => { if (e.target === $('criarSala')) fecharCriarSala(); };
  $('csAcesso').querySelectorAll('.opt').forEach(b => b.onclick = () => { csSenha = b.dataset.senha === '1'; $('csAcesso').querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === b)); });
  $('csForm').onsubmit = async e => {
    e.preventDefault();
    $('csCriar').disabled = true; $('csMsg').textContent = '';
    const modo = ($('csModo').querySelector('.opt.sel') || {}).dataset?.modo || 'todos';
    const j = await api('/api/salas', { nome: $('csNome').value, mapa: $('csMapa').value, modo, times: Number($('csTimes').value), minutos: Number($('csTempo').value), senha: csSenha,
      robos: Number($('csRobos').value), dificuldade: $('csDificuldade').value });
    $('csCriar').disabled = false;
    if (!j.ok) { $('csMsg').textContent = j.error || 'Não deu certo.'; return; }
    fecharCriarSala(); selectedRoom = j.sala.name; chosenTeam = -1; save(); refreshRooms(); updatePreview();
  };
  refreshRooms(); roomTimer = setInterval(refreshRooms, 3000);
  initPreview();
}
let roomTimer = 0, selectedRoom = '', chosenTeam = -1, roomsCache = [];
const NOME_MODO = Object.fromEntries(MODOS.map(m => [m.id, m.nome]));
async function refreshRooms() {
  let list;
  try {
    const r = await fetch('/api/rooms', { cache: 'no-store' });
    if (r.status === 401) { location.href = '/entrar?volta=%2Fjogar'; return; }
    list = await r.json();
  } catch { return; }
  roomsCache = list;
  const focoSala = document.activeElement?.dataset.sala;
  const focoTime = document.activeElement?.dataset.time;
  const el = $('roomList'); el.innerHTML = '';
  if (!list.length) el.innerHTML = '<span style="color:#9fb2d9;font-size:14px">Nenhuma sala aberta agora. Crie a primeira em <b>➕ Criar sala</b>!</span>';
  if (!list.some(r => r.name === selectedRoom)) selectedRoom = list.length === 1 ? list[0].name : (list.find(r => r.minha) || {}).name || '';
  for (const r of list) {
    const b = document.createElement('button'); b.dataset.sala = r.name; b.className = 'opt room' + (r.name === selectedRoom ? ' sel' : '');
    const t = document.createElement('b'); t.textContent = (r.lock ? '🔒 ' : '') + (r.minha ? '👑 ' : '') + (r.titulo || r.name); b.appendChild(t);
    const sm = document.createElement('small');
    const modo = r.modo === 'bilus' ? '👾 Defender Guaréba City' : r.modo === 'robos' ? `🤖 ${r.robos} robôs · ${r.dificuldade}` : r.teams.length ? r.teams.map(x => x.name).join(' × ') : (NOME_MODO[r.modo] || 'todos contra todos');
    sm.textContent = `🗺️ ${r.map} · ${r.players}/${r.max} jogadores · ${modo} · ${r.minutes} min` + (r.teste ? ' · aberta a visitantes, não conta no ranking' : r.dono ? ` · sala de ${r.dono}` : ' · sala oficial');
    b.appendChild(sm);
    if (r.players >= r.max) b.style.opacity = 0.5;
    b.onclick = () => { if (selectedRoom !== r.name) { chosenTeam = -1; $('senhaSala').value = ''; } selectedRoom = r.name; save(); refreshRooms(); updatePreview(); };
    el.appendChild(b);
  }
  const sel = list.find(r => r.name === selectedRoom);
  $('senhaBox').classList.toggle('hidden', !(sel && sel.lock && !sel.minha && !(eu && eu.papel === 'administrador')));
  renderMinhaSala(list.find(r => r.minha));
  $('novaSalaBtn').classList.toggle('hidden', list.some(r => r.minha));
  renderTeamPick();
  if (focoSala) Array.from(el.children).find(b => b.dataset.sala === focoSala)?.focus({ preventScroll: true });
  if (focoTime) Array.from($('teamGrid').children).find(b => b.dataset.time === focoTime)?.focus({ preventScroll: true });
}

// ---------- Minha sala (o dono vê a senha, tira jogadores e fecha) ----------
const api = (url, corpo) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(r => r.json()).catch(() => ({ error: 'Sem conexão com o servidor.' }));
function listaDono(el, r) {
  const jog = r.list.filter(p => p.name !== (eu && eu.apelido));
  el.innerHTML += jog.length ? '' : '<div style="color:#9fb2d9;margin-top:4px">Ninguém além de você na sala.</div>';
  for (const p of jog) {
    const d = document.createElement('div'); d.className = 'jog';
    const n = document.createElement('span'); n.textContent = '👤 ' + p.name;
    const b = document.createElement('button'); b.textContent = 'Tirar da sala';
    b.onclick = async () => {
      if (!confirm(`Tirar ${p.name} da sala? A pessoa não vai poder voltar para esta sala.`)) return;
      const j = await api('/api/salas/expulsar', { sala: r.name, jogador: p.id });
      if (j.error) alert(j.error);
      refreshRooms(); if (inGame) renderDonoPausa();
    };
    d.append(n, b); el.appendChild(d);
  }
}
function renderMinhaSala(r) {
  const el = $('minhaSala');
  el.classList.toggle('hidden', !r);
  if (!r) return;
  el.innerHTML = `<div>👑 <b>Sua sala: ${esc(r.name)}</b> · ${r.players}/${r.max} jogadores</div>` +
    (r.senha ? `<div style="margin:6px 0">Senha para os amigos: <b class="senha">${esc(r.senha)}</b> <button type="button" id="copiarSenha">Copiar</button></div>` : '<div style="margin:6px 0;color:#bbf7d0">Sala aberta: qualquer jogador pode entrar.</div>');
  listaDono(el, r);
  const f = document.createElement('div'); f.style.marginTop = '8px';
  const fechar = document.createElement('button'); fechar.className = 'perigo'; fechar.textContent = 'Fechar minha sala';
  fechar.onclick = async () => { if (!confirm('Fechar a sua sala? Quem estiver jogando nela volta para a tela inicial.')) return; const j = await api('/api/salas/fechar', { sala: r.name }); if (j.error) alert(j.error); refreshRooms(); };
  f.appendChild(fechar); el.appendChild(f);
  const c = $('copiarSenha');
  if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(r.senha); c.textContent = '✅ Copiado'; } catch { /* sem área de transferência */ } };
}
// No menu de pausa, o dono também pode tirar jogadores sem sair da partida
async function renderDonoPausa() {
  const el = $('donoPausa');
  let r = null;
  try { r = (await (await fetch('/api/rooms', { cache: 'no-store' })).json()).find(x => x.minha && x.name === selectedRoom); } catch { /* */ }
  el.classList.toggle('hidden', !r);
  if (!r) return;
  el.innerHTML = `<div>👑 <b>Sua sala</b>${r.senha ? ` · senha <b class="senha" style="color:#fde68a">${esc(r.senha)}</b>` : ''}</div>`;
  listaDono(el, r);
}

// ---------- Criar sala ----------
let csSenha = false;
async function abrirCriarSala() {
  $('csMsg').textContent = '';
  const mapas = await fetch('/api/maps', { cache: 'no-store' }).then(r => r.json()).catch(() => []);
  $('csMapa').innerHTML = mapas.map(m => `<option value="${esc(m.id)}"${m.id === 'guareba-city' ? ' selected' : ''}>${esc(m.name)} (${m.sx} × ${m.sz})</option>`).join('');
  $('csTempo').innerHTML = TEMPOS_SALA.map(t => `<option value="${t}"${t === 15 ? ' selected' : ''}>${t} minutos</option>`).join('');
  const g = $('csModo'); g.innerHTML = '';
  for (const m of MODOS) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'opt' + (m.id === 'todos' ? ' sel' : ''); b.dataset.modo = m.id;
    b.disabled = !m.pronto; b.textContent = m.nome;
    if (!m.pronto) { const sm = document.createElement('small'); sm.textContent = 'em breve'; b.appendChild(sm); }
    b.onclick = () => {
      g.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === b));
      $('csTimesBox').classList.toggle('hidden', m.id !== 'times'); $('csRobosBox').classList.toggle('hidden', m.id !== 'robos');
      // Defender Guaréba City: o mapa é sempre o Guaréba City
      if (m.id === 'bilus') $('csMapa').value = 'guareba-city';
      $('csMapa').disabled = m.id === 'bilus';
    };
    g.appendChild(b);
  }
  $('csTimesBox').classList.add('hidden'); $('csRobosBox').classList.add('hidden'); $('csMapa').disabled = false;
  csSenha = false; $('csAcesso').querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x.dataset.senha === '0'));
  $('criarSala').classList.remove('hidden');
  $('csNome').focus();
}
function fecharCriarSala() { $('criarSala').classList.add('hidden'); }
function renderTeamPick() {
  const r = roomsCache.find(x => x.name === selectedRoom);
  const box = $('teamPick'), g = $('teamGrid');
  if (r && (r.modo === 'robos' || r.modo === 'bilus')) { box.classList.add('hidden'); chosenTeam = 0; return; } // Robôs e Bilus: todos na Tropa
  if (!r || !r.teams.length) { box.classList.add('hidden'); chosenTeam = -1; return; }
  box.classList.remove('hidden');
  if (chosenTeam >= r.teams.length) chosenTeam = -1;
  g.innerHTML = '';
  r.teams.forEach((t, i) => {
    const b = document.createElement('button'); b.dataset.time = String(i); b.className = 'opt team' + (i === chosenTeam ? ' sel' : '');
    b.style.setProperty('--tc', hex(t.color));
    b.textContent = t.name;
    const sm = document.createElement('small'); sm.textContent = `${t.count} jogador${t.count === 1 ? '' : 'es'}`; b.appendChild(sm);
    b.onclick = () => { chosenTeam = i; renderTeamPick(); g.children[i]?.focus({ preventScroll: true }); updatePreview(); };
    g.appendChild(b);
  });
}
let pv = null;
function initPreview() {
  const cv = $('preview');
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.2));
  const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(2, 4, -3); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50); cam.position.set(0, 1.35, -4.4); cam.lookAt(0, 1.0, 0);
  pv = { r, sc, cam, avatar: null, alive: true };
  updatePreview();
  const loop = () => {
    if (!pv.alive) return;
    requestAnimationFrame(loop);
    controleLobby();
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.floor(w * r.getPixelRatio())) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (pv.avatar) pv.avatar.root.rotation.y += 0.006;
    r.render(sc, cam);
  };
  loop();
}
function updatePreview() {
  if (!pv) return;
  const rot = pv.avatar ? pv.avatar.root.rotation.y : Math.PI + 0.5;
  if (pv.avatar) pv.sc.remove(pv.avatar.root);
  const room = roomsCache.find(r => r.name === selectedRoom);
  const uni = room && room.teams[chosenTeam] ? room.teams[chosenTeam].uniform : null;
  pv.avatar = makeAvatar(myLook, chosenWeapon, null, null, false, uni);
  const note = $('uniNote');
  if (note) note.textContent = uni ? `No time ${room.teams[chosenTeam].name}, você usa o uniforme e o capacete do time.` : '';
  pv.avatar.pose(-0.15, false, 0, false);
  pv.avatar.root.rotation.y = rot;
  pv.sc.add(pv.avatar.root);
}

// =================== Áudio ===================
let actx = null, noiseBuf = null;
function initAudio() {
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.2, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { actx = null; }
}
function sfx(kind, vol = 1) {
  if (!actx || settings.sound !== 'on' || vol < 0.03) return;
  const t = actx.currentTime, g = actx.createGain(); g.connect(actx.destination);
  if (kind === 'boom') {
    const s = actx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.35;
    const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    s.connect(f); f.connect(g);
    g.gain.setValueAtTime(0.9 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    s.start(t); s.stop(t + 0.55);
  } else if (kind === 'shoot') {
    const s = actx.createBufferSource(); s.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
    s.connect(f); f.connect(g);
    g.gain.setValueAtTime(0.35 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    s.start(t); s.stop(t + 0.15);
  } else if (kind === 'squeak') { // martelo de brinquedo: "fiiu" agudo que sobe e desce
    const o = actx.createOscillator(); o.type = 'triangle'; o.connect(g);
    o.frequency.setValueAtTime(1300, t); o.frequency.linearRampToValueAtTime(2300, t + 0.06); o.frequency.linearRampToValueAtTime(1500, t + 0.16);
    g.gain.setValueAtTime(0.12 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.start(t); o.stop(t + 0.22);
  } else {
    const o = actx.createOscillator(); o.connect(g);
    const cfg = { cabeca: ['square', 1300, 2200, 0.09, 0.1], hit: ['square', 900, 1500, 0.07, 0.08], hurt: ['sine', 220, 90, 0.18, 0.35], empty: ['square', 300, 280, 0.04, 0.05], ko: ['triangle', 500, 1000, 0.25, 0.15], eat: ['sine', 400, 900, 0.2, 0.25] }[kind];
    o.type = cfg[0]; o.frequency.setValueAtTime(cfg[1], t); o.frequency.exponentialRampToValueAtTime(cfg[2], t + cfg[3]);
    g.gain.setValueAtTime(cfg[4] * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + cfg[3] + 0.05);
    o.start(t); o.stop(t + cfg[3] + 0.06);
  }
}

// =================== Jogo ===================
let renderer, scene, camera, fpScene, fpCam, fpGun = null, myAvatar = null, gunKick = 0;
let ws = null, myId = 0, inGame = false, locked = false;
const remotes = new Map();
const darts = new Map();
const stuck = [];
let scores = [], teamScores = [], teams = [], myTeam = -1;
const bazMeshes = [];
let world = null, mapReady = false, spots = { heal: [], baz: [], bazCount: 0 }, chunks = null, closedMsg = '', closedTitulo = '';
const booms = [];
function boom(p) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.75, depthWrite: false }));
  m.position.set(p[0], p[1], p[2]); m.scale.setScalar(0.3); scene.add(m);
  booms.push({ m, t: 0 });
  const dist = Math.hypot(p[0] - me.x, p[2] - me.z);
  sfx('boom', Math.max(0.15, 1 - dist / 60));
}
const kitMeshes = [], caixaMeshes = [];
let timeLeft = 0, roundPlaying = true;
const keys = {};
let mouseDown = false, clickQueued = false;
const me = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: 0, onGround: true, hp: 100, alive: false, life: 0, w: 0,
  ammo: WEAPONS.map(w => (usaMunicao(w) ? w.clip : 0)), res: municaoInicial().map((t, i) => Math.max(0, t - WEAPONS[i].clip)),
  lastShot: WEAPONS.map(() => 0), prevW: 0, viewY: 0, reloadUntil: 0, moving: false, deadUntil: 0, killer: '',
  lanche: 0, ag: 0, olho: PLAYER.eye, desliza: null, deslizeEspera: 0, zoom: 0, puxando: 0, golpeAnim: 0 };
let mouseDir = false; // botão direito (mira de rifle)
// munição: o pente (me.ammo) e a reserva (me.res) de cada arma, a partir do total que o servidor conta
function municaoDoTotal(totais) {
  totais.forEach((t, i) => { if (usaMunicao(WEAPONS[i])) { me.ammo[i] = Math.min(me.ammo[i], t); me.res[i] = Math.max(0, t - me.ammo[i]); } });
}

function startGame() {
  const name = $('nameIn').value.trim();
  if (!name) { $('err').textContent = 'Digite seu nome para jogar.'; $('nameIn').focus(); return; }
  const room = roomsCache.find(r => r.name === selectedRoom);
  if (!room) { $('err').textContent = 'Escolha uma sala da lista.'; return; }
  if (room.teams.length && chosenTeam < 0) { $('err').textContent = 'Escolha o seu time.'; return; }
  save();
  $('err').textContent = 'Conectando...';
  $('playBtn').disabled = true;
  if (!actx) initAudio();
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, look: myLook, room: selectedRoom, team: chosenTeam, senha: $('senhaSala').value }));
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => {
    if (inGame) {
      inGame = false; document.exitPointerLock?.();
      $('pause').classList.add('hidden');
      $('center').innerHTML = (closedMsg ? '<h2>' + esc(closedTitulo || 'Sala fechada') + '</h2><p>' + esc(closedMsg) + '</p>' : '<h2>Conexão perdida</h2><p>O servidor foi desligado ou a rede caiu.</p>') + '<p><button class="play" style="width:auto;padding:10px 24px;pointer-events:auto" onclick="location.reload()">Voltar ao início</button></p>';
      $('hud').style.pointerEvents = 'auto';
    } else {
      $('playBtn').disabled = false;
      if ($('err').textContent === 'Conectando...') $('err').textContent = 'Não foi possível conectar ao servidor.';
      // a conexão pode ter sido recusada porque a sessão acabou
      fetch('/api/eu', { cache: 'no-store' }).then(r => { if (r.status === 401) location.href = '/entrar?volta=%2Fjogar'; }).catch(() => {});
    }
  };
}

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

function onMsg(m) {
  switch (m.t) {
    case 'error': $('err').textContent = m.msg; $('playBtn').disabled = false; if (m.senha) { $('senhaBox').classList.remove('hidden'); $('senhaSala').select(); } break;
    case 'welcome': enterGame(m); break;
    case 'closed': closedMsg = m.msg; closedTitulo = m.titulo || ''; break;
    case 'chat': mostrarFala(m); break;
    case 'bhit': { const v = bilusVis.get(m.id); if (v) v.b.hit(); break; }
    case 'bfim': fimDoBilus(m); break;
    case 'bproj': novoProjetil(m); break;
    case 'bfx': pousoDeGosma(m); break;
    case 'lento': me.lentoAte = performance.now() + m.ms; break;
    case 'inv': mostrarInvasao(m); break;
    case 'onda': $('center').innerHTML = `<p style="color:#a3e635;font-weight:800;font-size:22px">👾 Onda ${m.n} chegando!</p>`; setTimeout(() => { if (roundPlaying && me.alive) $('center').innerHTML = ''; }, 2500); break;
    case 'denuncia': $('denMsg').className = m.ok ? '' : 'erro'; $('denMsg').textContent = m.msg; if (m.ok) { $('denJogador').value = ''; $('denMotivo').value = ''; } break;
    case 'join': addRemote(m.id, m.name, m.a, m.team); feed(`👋 ${m.name} entrou${m.team >= 0 && teams[m.team] ? ' no time ' + teams[m.team].name : ''}`); break;
    case 'leave': { const r = remotes.get(m.id); if (r) { scene.remove(r.av.root); feed(`🚪 ${r.name} saiu`); remotes.delete(m.id); } break; }
    case 's':
      timeLeft = m.tl;
      if (m.b) atualizarBilus(m.b);
      for (const [id, x, y, z, yaw, pitch, hp, alive, w, mv, ag] of m.p) {
        if (id === myId) { me.hp = hp; continue; }
        const r = remotes.get(id); if (!r) continue;
        if (!r.tg || (!r.alive && alive)) r.cur = { x, y, z, yaw, pitch };
        r.tg = { x, y, z, yaw, pitch }; r.hp = hp; r.alive = !!alive; r.m = !!mv; r.ag = ag || 0;
        r.av.setWeapon(w);
      }
      break;
    case 'spawn':
      if (m.id === myId) {
        Object.assign(me, { x: m.x, y: m.y, z: m.z, viewY: m.y, yaw: m.yaw, pitch: 0, vy: 0, life: m.life, alive: true, hp: PLAYER.maxHp,
          ammo: WEAPONS.map(w => (usaMunicao(w) ? w.clip : 0)), res: municaoInicial().map((t, i) => Math.max(0, t - WEAPONS[i].clip)),
          reloadUntil: 0, lanche: 0, ag: 0, desliza: null, olho: PLAYER.eye, puxando: 0 });
        if (me.w === BAZOOKA || me.w === MARTELO) setWeapon(me.prevW === BAZOOKA || me.prevW === MARTELO ? 0 : me.prevW); else renderWeaponBar();
        if (roundPlaying) $('center').innerHTML = '';
      } else {
        const r = remotes.get(m.id);
        if (r) { r.cur = { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: 0 }; r.tg = { ...r.cur }; r.alive = true; r.hp = PLAYER.maxHp; }
      }
      break;
    case 'dart': spawnDart(m); break;
    case 'boom': boom(m.p); break;
    case 'baz':
      if (bazMeshes[m.i]) { bazMeshes[m.i].visible = !!m.on; if (m.on) bazMeshes[m.i].position.set(...spots.baz[m.spot]); }
      if (m.on) feed('🚀 Uma bazuca apareceu no mapa!');
      else if (m.by) {
        feed(`🚀 ${m.name} pegou uma bazuca!`);
        if (m.by === myId) { me.ammo[BAZOOKA] = m.ammo; if (me.w !== BAZOOKA) me.prevW = me.w; setWeapon(BAZOOKA); sfx('eat'); }
      }
      break;
    case 'dartEnd': endDart(m); break;
    case 'hit':
      if (m.id === myId) { me.hp = m.hp; flashHurt(); sfx('hurt'); }
      if (m.by === myId) { hitMarker(m.hs); sfx(m.hs ? 'cabeca' : 'hit'); }
      if (m.golpe) { const r = remotes.get(m.id); sfx('squeak', r ? Math.max(0.2, 1 - Math.hypot(r.cur.x - me.x, r.cur.z - me.z) / 30) : 1); }
      break;
    case 'golpe': { // alguém bateu com o martelo
      if (m.id === myId) break;
      const r = remotes.get(m.id); if (r && r.av.golpe) r.av.golpe();
      break;
    }
    case 'lanche': me.lanche = m.tem; me.hp = m.hp; sfx('eat'); centro(`<p style="color:#86efac;font-weight:800">🍔 +${HEAL_AMOUNT} de vida!</p>`, 1200); break;
    case 'cx': {
      const c = caixaMeshes[m.id]; if (c) c.visible = !!m.on;
      if (!m.on && m.by === myId) { sfx('eat'); centro('<p style="color:#93c5fd;font-weight:800">📦 Munição: +1 pente de cada arma</p>', 1300); }
      break;
    }
    case 'mun': municaoDoTotal(m.a); renderWeaponBar(); break;
    case 'kill': onKill(m); break;
    case 'score': scores = m.list; teamScores = m.ts || []; renderScores(); break;
    case 'kit': {
      const k = kitMeshes[m.id]; if (k) k.visible = !!m.on;
      if (!m.on && m.by === myId) { me.lanche = 1; sfx('eat'); centro('<p style="color:#86efac;font-weight:800">🍔 Você guardou um hambúrguer! Aperte <b>F</b> ou <b>Y</b> no controle para comer (+50 de vida)</p>', 2200); }
      break;
    }
    case 'round':
      if (m.s === 'end') {
        roundPlaying = false; $('invBox').classList.add('hidden');
        const top = m.top.map((t, i) => `${['🥇', '🥈', '🥉'][i]} ${esc(t[0])} — ${t[1]}`).join('<br>');
        let head = m.winner ? '🏆 Vencedor: <b>' + esc(m.winner) + '</b>' : '';
        if (m.teamWin) {
          head = (m.teamWin.names.length > 1 ? '🤝 Empate: ' : '🏆 Time vencedor: ') + m.teamWin.names.map(n => '<b>' + esc(n) + '</b>').join(' e ') +
            '<br>' + m.teamWin.all.map(([n, sc, c]) => `<span style="color:${hex(c)}">${esc(n)} ${sc}</span>`).join(' &nbsp;×&nbsp; ');
        }
        if (m.bilus) {
          head = m.bilus.resultado === 'perdeu'
            ? `😱 <b>Os Bilus tomaram a praça</b> na onda ${m.bilus.onda}.`
            : `🎉 <b>Guaréba City está salva!</b> A tropa segurou ${m.bilus.onda} onda${m.bilus.onda === 1 ? '' : 's'} de Bilus.`;
          limparBilus();
        }
        $('center').innerHTML = `<h2>Fim da rodada!</h2><p>${head}</p><p>${top}</p><p>Nova rodada em 8 segundos...</p>`;
      } else { roundPlaying = true; $('center').innerHTML = ''; limparBilus(); feed('🔔 Nova rodada começou!'); }
      break;
  }
}
// mensagem rápida no meio da tela, que some sozinha
function centro(html, ms) { $('center').innerHTML = html; setTimeout(() => { if (me.alive && roundPlaying && $('center').innerHTML === html) $('center').innerHTML = ''; }, ms); }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function enterGame(m) {
  myId = m.id; inGame = true;
  clearInterval(roomTimer);
  if (pv) { pv.alive = false; pv.r.dispose(); }
  $('lobby').classList.add('hidden'); $('game').classList.remove('hidden'); $('hud').classList.remove('hidden');
  $('roomLbl').textContent = 'Sala: ' + m.room; $('myName').textContent = m.name;
  timeLeft = m.tl; teams = m.teams || []; myTeam = m.team ?? -1;
  if (myTeam >= 0) { $('teamLbl').textContent = 'Time ' + teams[myTeam].name; $('teamLbl').style.color = hex(teams[myTeam].color); }
  spots = m.spots;
  initWorld(m.map);
  for (const id of m.kits || []) if (kitMeshes[id]) kitMeshes[id].visible = false;
  for (const id of m.cx || []) if (caixaMeshes[id]) caixaMeshes[id].visible = false;
  for (const [i, spot] of m.baz || []) if (bazMeshes[i]) { bazMeshes[i].visible = true; bazMeshes[i].position.set(...spots.baz[spot]); }
  Object.assign(me, m.me, { alive: true, hp: PLAYER.maxHp, w: chosenWeapon, viewY: m.me.y });
  $('roomLbl').textContent = 'Sala: ' + m.room + ' · ' + m.map.name;
  for (const p of m.players) addRemote(p.id, p.name, p.a, p.team);
  myAvatar = makeAvatar(myLook, me.w, null, myTeam >= 0 ? teams[myTeam].color : null, false, uniformOf(myTeam)); scene.add(myAvatar.root);
  setWeapon(me.w);
  renderWeaponBar();
  renderSettings($('settingsPause'));
  $('pause').querySelector('h1').textContent = 'Pronto para jogar!';
  $('pause').querySelector('.sub').textContent = 'Clique em Continuar ou aperte Menu no controle para entrar na arena.';
  $('pause').classList.remove('hidden');
  renderDonoPausa(); renderDenuncia();
  setInterval(() => {
    if (me.alive) send({ t: 'p', x: r2(me.x), y: r2(me.y), z: r2(me.z), yaw: r2(me.yaw), pitch: r2(me.pitch), w: me.w, m: me.moving ? 1 : 0, l: me.life, c: me.ag });
  }, 50);
  lastT = performance.now();
  requestAnimationFrame(frame);
}
const r2 = v => Math.round(v * 100) / 100;

function addRemote(id, name, a, team = -1) {
  if (remotes.has(id) || id === myId) return;
  const tc = team >= 0 && teams[team] ? teams[team].color : null;
  const av = makeAvatar(a, 0, name, tc, team >= 0 && team === myTeam, uniformOf(team));
  scene.add(av.root);
  remotes.set(id, { id, name, team, av, robo: a === 'robo', cur: { x: 0, y: -50, z: 0, yaw: 0, pitch: 0 }, tg: null, hp: 100, alive: true, m: false, ag: 0 });
}

function initWorld(map) {
  const cv = $('game');
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
  renderer.setSize(innerWidth, innerHeight);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fd3ff);
  camera = new THREE.PerspectiveCamera(Number(settings.fov), innerWidth / innerHeight, 0.05, map.kind === 'voxel' ? 260 : 200);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  applySettings();
  renderer.autoClear = false;
  // a arma em 1ª pessoa é desenhada numa cena separada: fica sempre parada no mesmo lugar da tela
  fpScene = new THREE.Scene();
  fpScene.add(new THREE.HemisphereLight(0xeaf6ff, 0x6b7a8f, 2.0));
  const fl = new THREE.DirectionalLight(0xffffff, 1.4); fl.position.set(1, 2, 1); fpScene.add(fl);
  fpCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = fpCam.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); fpCam.updateProjectionMatrix();
  });

  scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x6b7a8f, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(25, 50, 15); scene.add(sun);

  // hambúrgueres de vida
  spots.heal.forEach((k, i) => { const b = makeBurger(); b.position.set(k[0], k[1], k[2]); scene.add(b); kitMeshes[i] = b; });
  // caixas de munição
  (spots.mun || []).forEach((c, i) => { const b = makeCaixa(); b.position.set(c[0], c[1], c[2]); scene.add(b); caixaMeshes[i] = b; });
  // bazucas no chão (aparecem de tempos em tempos)
  for (let i = 0; i < spots.bazCount; i++) {
    const bm = new THREE.Group();
    const bzSpin = new THREE.Group(); const bz = makeBazooka(); bz.scale.setScalar(1.6); bzSpin.add(bz); bm.add(bzSpin);
    const bzRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.95, 28), new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    bzRing.rotation.x = -Math.PI / 2; bzRing.position.y = 0.03; bm.add(bzRing);
    const bzTag = nameSprite('🚀 BAZUCA', 0x7c3aed); bzTag.position.y = 1.5; bm.add(bzTag);
    bm.userData.spin = bzSpin; bm.visible = false; scene.add(bm); bazMeshes.push(bm);
  }
  bindInput();
  if (map.kind === 'voxel') loadVoxelMap(map);
  else { world = new ClassicWorld(); buildClassic(); mapReady = true; }
}

async function loadVoxelMap(map) {
  scene.fog = new THREE.Fog(0x8fd3ff, 70, 230);
  const show = (t) => { $('center').innerHTML = `<h2>Carregando o mapa</h2><p>${esc(map.name)} — ${t}</p>`; };
  show('baixando...');
  try {
    const m = await (await fetch('/api/mapdata/' + encodeURIComponent(map.key))).json();
    show('montando os blocos...');
    world = worldFromMap(m);
    addSurroundings(scene, world);
    chunks = new ChunkRenderer(scene, world);
    await chunks.buildAll(p => show(`montando os blocos... ${Math.round(p * 100)}%`));
    mapReady = true;
    if (roundPlaying && me.alive) $('center').innerHTML = '';
  } catch (e) {
    $('center').innerHTML = '<h2>Não foi possível carregar o mapa</h2><p>Recarregue a página (F5).</p>';
  }
}

function buildClassic() {
  TEX.grid = gridTexture(); TEX.crate = crateTexture();
  const fTex = TEX.grid.clone(); fTex.repeat.set(ARENA_HALF, ARENA_HALF); fTex.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_HALF * 2 + 2, ARENA_HALF * 2 + 2), new THREE.MeshLambertMaterial({ color: 0x6cc36c, map: fTex }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  // anel externo de "grama" para o horizonte não ficar vazio
  const outer = new THREE.Mesh(new THREE.RingGeometry(ARENA_HALF * 1.45, 260, 40), new THREE.MeshLambertMaterial({ color: 0x4f9e4f }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; scene.add(outer);

  for (const b of BOXES) {
    const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
    let mat;
    if (b.kind === 'crate') mat = new THREE.MeshLambertMaterial({ color: b.color, map: TEX.crate });
    else { scaleUVs(geo, b.w, b.h, b.d); mat = new THREE.MeshLambertMaterial({ color: b.color, map: TEX.grid }); }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(b.x, b.y + b.h / 2, b.z);
    scene.add(mesh);
  }
  // árvores de bloco fora da arena (decoração / referência visual estável)
  for (let i = 0; i < 28; i++) {
    const a = i / 28 * Math.PI * 2, d = ARENA_HALF * 1.5 + (i % 3) * 6;
    const tr = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), lambert(0x8b5a2b)); tr.position.set(Math.cos(a) * d, 1.5, Math.sin(a) * d);
    const lf = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), lambert(0x2f8f3f)); lf.position.set(tr.position.x, 4.4, tr.position.z);
    scene.add(tr, lf);
  }
}

function makeBurger() {
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g);
  const add = (geo, color, y) => { const m = new THREE.Mesh(geo, lambert(color)); m.position.y = y; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.34, 0.3, 0.12, 16), 0xd9923b, 0.06);          // pão de baixo
  add(new THREE.CylinderGeometry(0.37, 0.37, 0.1, 16), 0x5a3418, 0.17);          // carne
  const ch = add(new THREE.BoxGeometry(0.62, 0.03, 0.62), 0xfacc15, 0.235); ch.rotation.y = Math.PI / 4; // queijo
  add(new THREE.CylinderGeometry(0.39, 0.39, 0.04, 16), 0x4ade80, 0.27);         // alface
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 16), 0xef4444, 0.31);           // tomate
  const top = add(new THREE.SphereGeometry(0.36, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0xe5a14e, 0.33); top.scale.y = 0.75;
  for (let i = 0; i < 9; i++) {                                                    // gergelim
    const a = i * 2.4, r = 0.1 + (i % 3) * 0.07;
    const s = add(new THREE.SphereGeometry(0.025, 6, 4), 0xfff7e0, 0.33 + Math.sqrt(Math.max(0, 0.36 * 0.36 - r * r)) * 0.75);
    s.position.x = Math.cos(a) * r; s.position.z = Math.sin(a) * r; s.scale.set(1, 0.6, 1.6);
  }
  g.scale.setScalar(1.3);
  const glow = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.7, 24), new THREE.MeshBasicMaterial({ color: 0x86efac, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; root.add(glow);
  root.userData.spin = g;
  return root;
}

// Caixa de munição: caixote azul com tampa laranja e dardos em cima, girando devagar sobre um anel azul
function makeCaixa() {
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g);
  const cx = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.5), lambert(0x1e66ff)); cx.position.y = 0.2; g.add(cx);
  const tampa = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.54), lambert(0xff7a00)); tampa.position.y = 0.44; g.add(tampa);
  const fx = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.52), lambert(0xffffff)); fx.position.y = 0.2; g.add(fx);
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6), lambert(0xff7a00)); d.rotation.z = Math.PI / 2; d.position.set(0, 0.52, -0.12 + i * 0.12); g.add(d);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 6), lambert(0x1e66ff)); p.rotation.z = Math.PI / 2; p.position.set(0.17, 0.52, -0.12 + i * 0.12); g.add(p);
  }
  const anel = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.7, 24), new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
  anel.rotation.x = -Math.PI / 2; anel.position.y = 0.03; root.add(anel);
  root.userData.spin = g;
  return root;
}

// =================== Entrada ===================
const leitor = criarLeitor();
let partidaControle = false, entradaPad = null, corridaPad = false, indiceFala = 0;
let apiControleDisponivel = true;

function lerControle() {
  if (!apiControleDisponivel || document.hidden || !document.hasFocus()) return null;
  try { return leitor.ler(navigator.getGamepads?.()); }
  catch { apiControleDisponivel = false; return null; } // iframe sem permissão para a API
}

function mostrarPartida() {
  $('pause').classList.add('hidden');
  $('pause').querySelector('h1').textContent = 'Pausa';
  $('pause').querySelector('.sub').textContent = 'O jogo continua para os outros. Ajuste o conforto abaixo.';
  leitor.bloquearSegurados();
}

function pausar() {
  if (!inGame || !$('pause').classList.contains('hidden')) return;
  partidaControle = false; entradaPad = null; corridaPad = false;
  for (const k in keys) keys[k] = false;
  mouseDir = mouseDown = clickQueued = false;
  me.puxando = 0; me.desliza = null;
  abrirChat(false); $('board').classList.add('hidden');
  $('denMsg').textContent = ''; renderSettings($('settingsPause')); renderDonoPausa(); renderDenuncia();
  $('pause').classList.remove('hidden');
  $('resumeBtn').focus();
  if (document.pointerLockElement) document.exitPointerLock();
  leitor.bloquearSegurados();
}

function continuarControle() {
  partidaControle = true;
  mostrarPartida();
}

function trocarArma(passo) {
  const lista = ORDEM_ARMAS.filter(id => id !== BAZOOKA || me.ammo[BAZOOKA] > 0);
  const i = Math.max(0, lista.indexOf(me.w));
  if (me.w !== BAZOOKA) me.prevW = me.w;
  setWeapon(lista[(i + passo + lista.length) % lista.length]);
}

function alternarCamera() {
  settings.cam = settings.cam === '1' ? '3' : '1'; save();
}

function tentarDeslizar(correndo) {
  if (correndo && me.onGround && !me.desliza && performance.now() > me.deslizeEspera)
    me.desliza = { fim: performance.now() + DESLIZE.dura * 1000, yaw: me.yaw };
}

function selecionarFala(indice) {
  const itens = $('chatOpcoes').children;
  itens[indiceFala]?.classList.remove('falaSelecionada');
  indiceFala = (indice + itens.length) % itens.length;
  itens[indiceFala]?.classList.add('falaSelecionada');
}

function atualizarControle(dt) {
  const c = lerControle();
  const anterior = entradaPad;
  entradaPad = null;
  if (!c) {
    if (partidaControle) pausar();
    else if (anterior) { corridaPad = false; me.puxando = 0; $('board').classList.toggle('hidden', !keys.Tab); }
    return;
  }
  const p = c.apertou;
  if (!$('pause').classList.contains('hidden')) {
    if (p('menu') || p('b')) continuarControle();
    else navegarMenu($('pause'), c, $('resumeBtn'), el => el === $('resumeBtn') ? continuarControle() : el.click());
    return;
  }
  if (p('menu')) { pausar(); return; }
  if (chatAberto) {
    if (p('a')) { send({ t: 'chat', f: indiceFala }); abrirChat(false); }
    else if (p('b')) abrirChat(false);
    else if (p('baixo') || p('cima') || p('direita') || p('esquerda'))
      selecionarFala(indiceFala + (p('baixo') ? 2 : p('cima') ? -2 : p('direita') ? 1 : -1));
    leitor.bloquearSegurados();
    return;
  }
  if (p('cima')) { me.puxando = 0; corridaPad = false; $('board').classList.toggle('hidden', !keys.Tab); abrirChat(true); selecionarFala(0); return; }
  entradaPad = c;
  if (p('view') || (anterior?.segurou('view') && !c.segurou('view'))) {
    $('board').classList.toggle('hidden', !(keys.Tab || c.segurou('view')));
    if (p('view')) renderScores();
  }
  if (p('ls')) corridaPad = !corridaPad;
  if (c.movimento[1] >= 0) corridaPad = false;
  if (p('b')) tentarDeslizar(corridaPad && c.movimento[1] < 0);
  if (p('y')) comer();
  if (p('x')) startReload();
  if (p('lb')) trocarArma(-1);
  if (p('rb')) trocarArma(1);
  if (p('rs')) alternarCamera();
  const velocidade = (Number(settings.sensPad) * 0.35) * dt / (1 + me.zoom);
  me.yaw -= c.mira[0] * velocidade;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - c.mira[1] * velocidade * (settings.invertY === 'yes' ? -1 : 1)));
}

function controleLobby() {
  const c = lerControle();
  if (!c) return;
  const modal = !$('criarSala').classList.contains('hidden');
  if (modal && c.apertou('b')) { fecharCriarSala(); $('novaSalaBtn').focus(); return; }
  navegarMenu(modal ? $('criarSala') : $('lobby'), c, modal ? $('csCancelar') : $('playBtn'), el => el.click());
}

function bindInput() {
  const cv = $('game');
  cv.addEventListener('click', () => { if (inGame && !locked) cv.requestPointerLock?.()?.catch?.(() => {}); });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === cv;
    if (locked) { partidaControle = false; mostrarPartida(); }
    else pausar();
  });
  window.addEventListener('blur', pausar);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pausar(); });
  $('resumeBtn').onclick = () => { const p = cv.requestPointerLock?.(); if (p && p.catch) p.catch(() => setTimeout(() => cv.requestPointerLock(), 600)); };
  $('leaveBtn').onclick = () => { inGame = false; ws?.close(); location.reload(); };
  document.addEventListener('mousemove', e => {
    if (!locked) return;
    const s = Number(settings.sens) * 0.0004 / (1 + me.zoom); // com a mira de rifle, o mouse fica mais calmo
    me.yaw -= e.movementX * s;
    me.pitch -= e.movementY * s * (settings.invertY === 'yes' ? -1 : 1);
    me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch));
  });
  document.addEventListener('mousedown', e => { if (locked && e.button === 0) { mouseDown = true; clickQueued = true; } if (locked && e.button === 2) mouseDir = true; });
  document.addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; if (e.button === 2) mouseDir = false; });
  document.addEventListener('contextmenu', e => { if (inGame) e.preventDefault(); });
  document.addEventListener('keydown', e => {
    if (!inGame) return;
    if (e.code === 'Escape' && partidaControle) { pausar(); return; }
    if (e.code === 'Tab') { keys.Tab = true; e.preventDefault(); $('board').classList.remove('hidden'); renderScores(); return; }
    if (!locked && !partidaControle) return;
    // Chat de frases prontas: T abre/fecha; com o painel aberto, as teclas escolhem a fala
    if (e.code === 'KeyT') { abrirChat(!chatAberto); return; }
    if (chatAberto) {
      const f = TECLAS_FALA.indexOf(e.code);
      if (f >= 0) { send({ t: 'chat', f }); abrirChat(false); return; }
    }
    keys[e.code] = true;
    const tecla = /^(Digit|Numpad)([1-6])$/.exec(e.code);
    if (tecla) {
      const w = WEAPONS.find(x => x.tecla === Number(tecla[2]));
      if (w && (w.id !== BAZOOKA || me.ammo[BAZOOKA] > 0)) { if (me.w !== w.id && me.w !== BAZOOKA) me.prevW = me.w; setWeapon(w.id); }
    }
    if (e.code === 'KeyR') startReload();
    if (e.code === 'KeyF') comer();
    // C: agachar (segurando). Correndo (Shift + W), C desliza.
    if (e.code === 'KeyC' && !e.repeat) {
      const correndo = (keys.ShiftLeft || keys.ShiftRight) && (keys.KeyW || keys.ArrowUp) && me.onGround;
      tentarDeslizar(correndo);
    }
    if (e.code === 'KeyV') alternarCamera();
    if (e.code === 'KeyM') { settings.sound = settings.sound === 'on' ? 'off' : 'on'; save(); feed(settings.sound === 'on' ? '🔊 Som ligado' : '🔇 Som desligado'); }
    if (e.code === 'Space') e.preventDefault();
  });
  document.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'Tab') { e.preventDefault(); $('board').classList.toggle('hidden', !entradaPad?.segurou('view')); }
  });
  document.addEventListener('wheel', e => {
    if (!locked) return;
    trocarArma(e.deltaY > 0 ? 1 : -1);
  });
}


// posição da arma na tela em 1ª pessoa (o martelo e o arco ficam diferentes dos blasters)
const FP_POS = { [BAZOOKA]: [0.4, -0.3, -0.85], [MARTELO]: [0.5, -0.62, -1.05], [ARCO]: [0.16, -0.2, -1.0] };
function setWeapon(id) {
  if (me.w !== id) { me.reloadUntil = 0; me.puxando = 0; }
  me.w = id;
  if (fpGun) fpScene.remove(fpGun);
  fpGun = makeBlaster(id); fpGun.position.set(...(FP_POS[id] || [0.34, -0.32, -0.95])); fpGun.rotation.y = 0;
  if (id === BAZOOKA) fpGun.scale.setScalar(0.6);
  if (id === MARTELO) { fpGun.scale.setScalar(0.62); fpGun.rotation.set(-0.2, 0, -0.3); }
  if (id === ARCO) { fpGun.scale.setScalar(0.5); fpGun.rotation.set(0, 0, -0.18); }
  fpGun.userData.base = fpGun.position.clone(); fpGun.userData.rot = fpGun.rotation.clone();
  fpScene.add(fpGun);
  if (myAvatar) myAvatar.setWeapon(id);
  renderWeaponBar();
}
function renderWeaponBar() {
  $('wsel').innerHTML = ORDEM_ARMAS.map(id => WEAPONS[id]).filter(w => !w.special || me.ammo[w.id] > 0).map(w => {
    const vazia = usaMunicao(w) && me.ammo[w.id] + me.res[w.id] === 0;
    return `<div class="${w.id === me.w ? 'on' : ''}${vazia ? ' vazia' : ''}">${w.tecla} · ${w.special ? '🚀 ' : ''}${w.name}${w.special ? ' (' + me.ammo[w.id] + ')' : ''}</div>`;
  }).join('');
}
function startReload() {
  const w = WEAPONS[me.w];
  if (!usaMunicao(w) || me.reloadUntil || me.ammo[me.w] >= w.clip || !me.res[me.w] || !me.alive) return;
  me.puxando = 0;
  me.reloadUntil = performance.now() + w.reload * 1000;
}
// tudo vazio (menos o martelo e a bazuca)?
const semMunicao = () => WEAPONS.every(w => !usaMunicao(w) || me.ammo[w.id] + me.res[w.id] === 0);
function comer() {
  if (!me.alive) return;
  if (!me.lanche) { feed('🍔 Você não tem hambúrguer guardado'); return; }
  if (me.hp >= PLAYER.maxHp) { feed('🍔 Sua vida já está cheia: guarde o hambúrguer para depois'); return; }
  send({ t: 'comer' });
}

// =================== Física local ===================
// A física em si fica em shared/fisica.js (a mesma que os Robôs de Treino usam no servidor).
function updateLocal(dt, now) {
  if (me.reloadUntil && now >= me.reloadUntil) {
    const w = WEAPONS[me.w], poe = Math.min(w.clip - me.ammo[me.w], me.res[me.w]);
    me.ammo[me.w] += poe; me.res[me.w] -= poe; me.reloadUntil = 0; renderWeaponBar();
  }
  if (!me.alive || !mapReady) { me.moving = false; me.ag = 0; me.desliza = null; return; }
  let fx = 0, fz = 0;
  if (keys.KeyW || keys.ArrowUp) fz += 1;
  if (keys.KeyS || keys.ArrowDown) fz -= 1;
  if (keys.KeyD || keys.ArrowRight) fx += 1;
  if (keys.KeyA || keys.ArrowLeft) fx -= 1;
  if (!fx && !fz && entradaPad) { fx = entradaPad.movimento[0]; fz = -entradaPad.movimento[1]; }
  const intensidade = Math.min(1, Math.hypot(fx, fz));
  const pular = keys.Space || entradaPad?.segurou('a');
  me.moving = intensidade > 0;
  const lento = me.lentoAte > now; // gosma de Bilus: anda mais devagar (só isso; nada mexe na câmera)
  let ritmo = lento ? 0.55 : 1, correr = keys.ShiftLeft || keys.ShiftRight || corridaPad;
  // deslizar: segue reto na direção em que começou, cada vez mais devagar; pular encerra
  if (me.desliza && (now >= me.desliza.fim || pular || me.wet)) { me.desliza = null; me.deslizeEspera = now + DESLIZE.espera * 1000; }
  me.ag = me.desliza ? 2 : (keys.KeyC || entradaPad?.segurou('b')) && !chatAberto ? 1 : 0;
  if (me.desliza) {
    const t = 1 - (me.desliza.fim - now) / (DESLIZE.dura * 1000);
    ritmo *= DESLIZE.ritmoInicio + (DESLIZE.ritmoFim - DESLIZE.ritmoInicio) * t;
    const yaw = me.yaw; me.yaw = me.desliza.yaw;
    passoFisica(world, me, { fx: 0, fz: 1, correr: false, pular: false, subirNadando: false, ritmo }, dt);
    me.yaw = yaw; me.moving = true;
  } else {
    if (me.ag) { ritmo *= AGACHADO.ritmo; correr = false; }
    passoFisica(world, me, { fx, fz, correr, pular, subirNadando: pular, ritmo: ritmo * intensidade }, dt);
  }
  $('lentoAviso').classList.toggle('hidden', !lento);
  // altura do olho: desce e sobe suave ao agachar e deslizar (a câmera não inclina nem balança)
  const olho = me.ag === 2 ? DESLIZE.olho : me.ag === 1 ? AGACHADO.olho : PLAYER.eye;
  me.olho += (olho - me.olho) * Math.min(1, dt * 10);
  // mira de rifle (Mega Trovão, botão direito)
  const ativo = locked || partidaControle;
  const gatilho = mouseDown || entradaPad?.segurou('rt');
  const clique = clickQueued || entradaPad?.apertou('rt');
  const mirando = (mouseDir || entradaPad?.segurou('lt')) && WEAPONS[me.w].scope && !me.reloadUntil && ativo;
  if (settings.zoom === 'instantaneo') me.zoom = mirando ? 1 : 0;
  else me.zoom = Math.max(0, Math.min(1, me.zoom + (mirando ? 1 : -1) * dt / 0.15));

  // tiro
  const w = WEAPONS[me.w];
  if (w.arco) { // arco: segure para esticar, solte para atirar
    if (gatilho && ativo && roundPlaying && !me.puxando && !me.reloadUntil && now - me.lastShot[me.w] >= w.rate * 1000) {
      if (me.ammo[me.w] > 0) me.puxando = now; else if (clique) semFlechas(w);
    }
    if (!gatilho && me.puxando) { const f = Math.min(1, (now - me.puxando) / (w.carga * 1000)); me.puxando = 0; if (ativo && roundPlaying) tryFire(now, f); }
    clickQueued = false;
    return;
  }
  const wantFire = w.auto ? gatilho : clique;
  clickQueued = false;
  if (wantFire && ativo && roundPlaying) tryFire(now);
}
function semFlechas(w) {
  sfx('empty');
  if (me.res[w.id]) startReload();
  else if (semMunicao()) { setWeapon(MARTELO); feed('📦 Sem munição! Use o martelo e procure uma caixa de munição'); }
  else feed(`📦 ${w.name} sem munição: troque de arma ou ache uma caixa`);
}

const tmpV = new THREE.Vector3();
function tryFire(now, forca = 1) {
  const w = WEAPONS[me.w];
  if (me.reloadUntil) return;
  if (now - me.lastShot[me.w] < w.rate * 1000) return;
  if (w.melee) { // martelo: nunca acaba
    me.lastShot[me.w] = now; me.golpeAnim = 0.3; if (myAvatar.golpe) myAvatar.golpe();
    camera.getWorldDirection(tmpV);
    send({ t: 'shoot', w: me.w, o: [r2(me.x), r2(me.y + me.olho), r2(me.z)], d: [tmpV.x, tmpV.y, tmpV.z].map(v => Math.round(v * 10000) / 10000) });
    sfx('squeak', 0.6);
    return;
  }
  if (me.ammo[me.w] <= 0) { if (w.special) { sfx('empty'); setWeapon(me.prevW); } else semFlechas(w); return; }
  me.lastShot[me.w] = now; me.ammo[me.w]--;
  const ox = me.x, oy = me.y + me.olho, oz = me.z;
  camera.getWorldDirection(tmpV);
  let d = [tmpV.x, tmpV.y, tmpV.z];
  if (settings.cam === '3') {
    // mira pelo centro da tela: acha o ponto que a câmera enxerga e atira do olho até lá
    const cp = camera.position;
    const t = world ? world.rayCast(cp.x, cp.y, cp.z, tmpV.x, tmpV.y, tmpV.z, 80) : 80;
    const tx = cp.x + tmpV.x * t, ty = cp.y + tmpV.y * t, tz = cp.z + tmpV.z * t;
    const l = Math.hypot(tx - ox, ty - oy, tz - oz) || 1;
    d = [(tx - ox) / l, (ty - oy) / l, (tz - oz) / l];
  }
  send({ t: 'shoot', w: me.w, o: [r2(ox), r2(oy), r2(oz)], d: d.map(v => Math.round(v * 10000) / 10000),
    ...(w.arco ? { f: Math.round(forca * 100) / 100 } : {}) });
  sfx('shoot');
  gunKick = 1;
  if (w.special) { renderWeaponBar(); if (me.ammo[me.w] === 0) setTimeout(() => { if (me.w === BAZOOKA) setWeapon(me.prevW); }, 600); }
  else if (me.ammo[me.w] === 0) { renderWeaponBar(); setTimeout(startReload, 250); }
}

// =================== Dardos ===================
const dartGeo = {}, dartMat = {};
const DART_COLORS = [[0x2563eb, 0xff7a00], [0xdc2626, 0x111111], [0x16a34a, 0xfacc15]];
function makeDart(wid) {
  if (wid === BAZOOKA) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10), lambert(0x22c55e)); body.rotation.x = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), lambert(0xff7a00)); nose.position.z = 0.25;
    g.add(body, nose);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.14), lambert(0x7c3aed));
      const a = i * Math.PI / 2; f.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, -0.2); f.rotation.z = a; g.add(f);
    }
    return g;
  }
  if (wid === ARCO) { // flecha de espuma
    const g = new THREE.Group();
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 6), lambert(0xfacc15)); h.rotation.x = Math.PI / 2; g.add(h);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.1, 8), lambert(0xff7a00)); c.rotation.x = Math.PI / 2; c.position.z = 0.44; g.add(c);
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.08, 0.14), lambert(0x2f6fe0)); p.position.z = -0.34; g.add(p);
    const p2 = p.clone(); p2.rotation.z = Math.PI / 2; g.add(p2);
    return g;
  }
  const size = WEAPONS[wid].size;
  if (!dartGeo[wid]) {
    const b = new THREE.CylinderGeometry(0.035 * size, 0.035 * size, 0.2 * size, 6); b.rotateX(Math.PI / 2);
    const t = new THREE.CylinderGeometry(0.038 * size, 0.038 * size, 0.05 * size, 6); t.rotateX(Math.PI / 2); t.translate(0, 0, 0.12 * size);
    dartGeo[wid] = [b, t];
    dartMat[wid] = [new THREE.MeshLambertMaterial({ color: DART_COLORS[wid][0] }), new THREE.MeshLambertMaterial({ color: DART_COLORS[wid][1] })];
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(dartGeo[wid][0], dartMat[wid][0]), new THREE.Mesh(dartGeo[wid][1], dartMat[wid][1]));
  return g;
}
let lastRemoteShot = {};
function spawnDart(m) {
  const mesh = makeDart(m.w);
  const d = { x: m.p[0], y: m.p[1], z: m.p[2], vx: m.v[0], vy: m.v[1], vz: m.v[2], age: 0, mesh, w: m.w, ...(WEAPONS[m.w]?.gravidade ? { g: WEAPONS[m.w].gravidade } : {}) };
  mesh.position.set(d.x, d.y, d.z);
  scene.add(mesh);
  darts.set(m.id, d);
  if (m.o !== myId) {
    const now = performance.now();
    if (!lastRemoteShot[m.o] || now - lastRemoteShot[m.o] > 40) {
      lastRemoteShot[m.o] = now;
      const dist = Math.hypot(d.x - me.x, d.z - me.z);
      sfx('shoot', Math.max(0, 1 - dist / 45) * 0.7);
    }
  }
}
function endDart(m) {
  const d = darts.get(m.id); if (!d) return;
  darts.delete(m.id);
  d.mesh.position.set(m.p[0], m.p[1], m.p[2]);
  if (d.w === BAZOOKA) { scene.remove(d.mesh); return; }
  stuck.push({ mesh: d.mesh, until: performance.now() + 4000 });
  if (stuck.length > 80) scene.remove(stuck.shift().mesh);
}
const lookV = new THREE.Vector3();
function updateDarts(dt, now) {
  for (const [id, d] of darts) {
    stepDart(d, dt); d.age += dt;
    if (d.y < 0.03) { d.y = 0.03; d.vx = d.vy = d.vz = 0; }
    d.mesh.position.set(d.x, d.y, d.z);
    if (d.vx || d.vy || d.vz) { lookV.set(d.x + d.vx, d.y + d.vy, d.z + d.vz); d.mesh.lookAt(lookV); }
    if (d.age > DART_LIFE + 1) { scene.remove(d.mesh); darts.delete(id); }
  }
  while (stuck.length && stuck[0].until < now) scene.remove(stuck.shift().mesh);
}

// =================== Outros jogadores ===================
function angLerp(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
function updateRemotes(dt) {
  const t = 1 - Math.exp(-dt * 14);
  for (const r of remotes.values()) {
    if (!r.tg) { r.av.root.visible = false; continue; }
    r.av.root.visible = !(r.robo && !r.alive); // robô derrubado: se desmontou (some até voltar)
    const c = r.cur;
    c.x += (r.tg.x - c.x) * t; c.y += (r.tg.y - c.y) * t; c.z += (r.tg.z - c.z) * t;
    c.yaw = angLerp(c.yaw, r.tg.yaw, t); c.pitch += (r.tg.pitch - c.pitch) * t;
    r.av.root.position.set(c.x, c.y, c.z);
    r.av.root.rotation.y = c.yaw;
    r.av.pose(c.pitch, r.m && r.alive, dt, !r.alive, r.ag);
  }
}

// =================== Câmera ===================
function updateCamera(dt) {
  // subir degrau/bloco: a câmera sobe suave (menos enjoo); cair é imediato
  if (me.y > me.viewY) me.viewY += (me.y - me.viewY) * Math.min(1, dt * 14); else me.viewY = me.y;
  if (me.y - me.viewY > 2) me.viewY = me.y;
  const eyeY = me.viewY + me.olho;
  const third = settings.cam === '3' || !me.alive;
  camera.rotation.set(me.pitch, me.yaw, 0);
  // mira de rifle: aproxima 2× (só enquanto segura o botão direito)
  const fov = Number(settings.fov), fovZoom = me.zoom ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) / (1 + me.zoom))) : fov;
  if (Math.abs(camera.fov - fovZoom) > 0.01) { camera.fov = fovZoom; camera.updateProjectionMatrix(); }
  if (!third) {
    camera.position.set(me.x, eyeY, me.z);
  } else {
    const cp = Math.cos(me.pitch), fx = -Math.sin(me.yaw) * cp, fy = Math.sin(me.pitch), fz = -Math.cos(me.yaw) * cp;
    const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    const back = me.alive ? 3.2 : 4.5;
    let px = -fx * back + rx * 0.9, py = -fy * back + 0.4, pz = -fz * back + rz * 0.9;
    const L = Math.hypot(px, py, pz);
    const hit = world ? world.rayCast(me.x, eyeY, me.z, px / L, py / L, pz / L, L) : L;
    const k = Math.max(0.2, (hit - 0.25) / L);
    camera.position.set(me.x + px * k, Math.max(0.2, eyeY + py * k), me.z + pz * k);
  }
  myAvatar.root.visible = third;
  myAvatar.root.position.set(me.x, me.viewY, me.z);
  myAvatar.root.rotation.y = me.yaw;
  if (fpGun) fpGun.visible = !third && me.alive && me.zoom < 0.5;
}

// =================== HUD ===================
let hurtTO = 0, hitTO = 0;
function flashHurt() { $('hurt').classList.add('on'); clearTimeout(hurtTO); hurtTO = setTimeout(() => $('hurt').classList.remove('on'), 90); }
function hitMarker(cabeca = false) { $('hitmark').classList.add('show'); $('hitmark').classList.toggle('cabeca', !!cabeca); clearTimeout(hitTO); hitTO = setTimeout(() => $('hitmark').classList.remove('show'), cabeca ? 250 : 120); }
// ---------- Chat de frases prontas e denúncia (Etapa 9) ----------
const TECLAS_FALA = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0',
  'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'];
const ROTULO_TECLA = c => c.replace('Digit', '').replace('Key', '');
let chatAberto = false;
function abrirChat(sim) {
  chatAberto = sim;
  if (sim && !$('chatOpcoes').children.length)
    $('chatOpcoes').innerHTML = FALAS.map((f, i) => `<div><kbd>${ROTULO_TECLA(TECLAS_FALA[i])}</kbd>${esc(f)}</div>`).join('');
  $('chatMenu').classList.toggle('hidden', !sim);
}
function mostrarFala(m) {
  const d = document.createElement('div');
  const n = document.createElement('b'); n.textContent = m.n + ':';
  if (m.team >= 0 && teams[m.team]) n.style.color = '#' + teams[m.team].color.toString(16).padStart(6, '0');
  d.append(n, document.createTextNode(FALAS[m.f] || ''));
  $('chatLog').prepend(d);
  setTimeout(() => d.remove(), 8000);
  while ($('chatLog').children.length > 5) $('chatLog').lastChild.remove();
}
function renderDenuncia() {
  const lista = eu && eu.visitante ? [] : [...remotes.values()]; // visitante não denuncia
  $('denunciaBox').classList.toggle('hidden', !lista.length);
  if (!lista.length) return;
  const atual = $('denJogador').value;
  $('denJogador').innerHTML = '<option value="">Quem?</option>' + lista.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  if (lista.some(r => String(r.id) === atual)) $('denJogador').value = atual;
  if (!$('denMotivo').children.length) $('denMotivo').innerHTML = '<option value="">Motivo?</option>' + MOTIVOS_DENUNCIA.map((m, i) => `<option value="${i}">${esc(m)}</option>`).join('');
  $('denEnviar').onclick = () => {
    const msg = $('denMsg');
    if (!$('denJogador').value || $('denMotivo').value === '') { msg.className = 'erro'; msg.textContent = 'Escolha o jogador e o motivo.'; return; }
    send({ t: 'denuncia', id: Number($('denJogador').value), motivo: Number($('denMotivo').value) });
    msg.className = ''; msg.textContent = 'Enviando...';
  };
}
function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').prepend(d);
  setTimeout(() => d.remove(), 5000);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
}
const efeitos = []; // efeitos com update(dt)/done, como o desmonte dos robôs

// ---------- Defender Guaréba City (Etapa 11): Bilus, gosma e o painel da onda ----------
const bilusVis = new Map();  // id -> { b (modelo do bilus.js), holder, cur, tg, estado }
const projVis = new Map();   // id -> { mesh, v, g, idade }
const ESTADO_BILUS = ['parado', 'andando', 'atacando'];
const sombraBilus = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false });
function atualizarBilus(lista) {
  const vistos = new Set();
  for (const [id, tipo, x, y, z, yaw, estado] of lista) {
    vistos.add(id);
    let v = bilusVis.get(id);
    if (!v) {
      const T = BILUS_JOGO[tipo];
      const b = makeBilus(T.id), holder = new THREE.Group();
      holder.add(b.root);
      const sh = new THREE.Mesh(new THREE.CircleGeometry(0.55 * T.tamanho, 18), sombraBilus); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; holder.add(sh);
      holder.position.set(x, y, z); scene.add(holder);
      v = { b, holder, cur: { x, y, z, yaw }, tg: null };
      bilusVis.set(id, v);
    }
    v.tg = { x, y, z, yaw }; v.estado = estado;
  }
  for (const [id, v] of bilusVis) if (!vistos.has(id)) { scene.remove(v.holder); bilusVis.delete(id); }
}
function animarBilus(dt) {
  const t = 1 - Math.exp(-dt * 12);
  for (const v of bilusVis.values()) {
    const c = v.cur, g = v.tg;
    if (g) { c.x += (g.x - c.x) * t; c.y += (g.y - c.y) * t; c.z += (g.z - c.z) * t; c.yaw = angLerp(c.yaw, g.yaw, t); }
    v.holder.position.set(c.x, c.y, c.z); v.holder.rotation.y = c.yaw;
    v.b.update(dt, ESTADO_BILUS[v.estado] || 'parado');
  }
  for (const [id, p] of projVis) {
    p.idade += dt; p.v.y -= p.g * dt; p.mesh.position.addScaledVector(p.v, dt);
    p.mesh.rotation.y += dt * 5;
    if (p.idade > 3.5) { scene.remove(p.mesh); projVis.delete(id); }
  }
}
function fimDoBilus(m) {
  const v = bilusVis.get(m.id);
  const T = BILUS_JOGO[m.tipo] || BILUS_JOGO[0];
  if (v) {
    if (!m.chegou) { const fx = v.b.disintegrate(scene); if (fx) efeitos.push(fx); }
    scene.remove(v.holder); bilusVis.delete(m.id);
  }
  if (m.chegou) feed(`⚠️ Um ${T.nome} chegou à praça!`);
  else if (m.by) feed(`✨ ${m.n} desintegrou ${T.id === 'bilao' ? 'o' : 'um'} ${T.nome} (+${m.pontos})`);
}
function novoProjetil(m) {
  const cores = { coracao: 0xf472b6, cuspe: 0xff9f1a, pisao: 0x8b5cf6 };
  const mesh = m.arma === 'pum' ? makeFartBall() : m.arma === 'coracao' ? makeHeartMesh(cores.coracao, 0.42) : makeGooBall(cores[m.arma] || 0x7cd02f, m.arma === 'pisao' ? 0.55 : 0.3);
  mesh.position.set(...m.p); scene.add(mesh);
  projVis.set(m.id, { mesh, v: new THREE.Vector3(...m.v), g: m.g, idade: 0 });
}
function pousoDeGosma(m) {
  const p = projVis.get(m.id);
  if (p) { scene.remove(p.mesh); projVis.delete(m.id); }
  const pos = new THREE.Vector3(...m.p);
  if (m.fx === 'nuvem') efeitos.push(makeFartCloud(scene, pos, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4)));
  else if (m.fx === 'onda') efeitos.push(makeShockwave(scene, pos, 0x8b5cf6, pos.y - 0.3));
  else if (m.fx === 'poca') efeitos.push(fazerPoca(pos));
  else efeitos.push(makePixelBurst(scene, pos, 0xf472b6, 0.4));
}
// Poça de gosma laranja no chão, que some em 4 s (deixa lento quem pisa)
function fazerPoca(pos) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20), new THREE.MeshBasicMaterial({ color: 0xff9f1a, transparent: true, opacity: 0.55, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(pos.x, Math.floor(pos.y + 0.5) + 0.03, pos.z); scene.add(m);
  const fx = { t: 0, done: false };
  fx.update = dt => { fx.t += dt; if (fx.t > 3.4) m.material.opacity = 0.55 * Math.max(0, (4 - fx.t) / 0.6); if (fx.t > 4) { fx.done = true; scene.remove(m); } };
  return fx;
}
function limparBilus() {
  for (const v of bilusVis.values()) scene.remove(v.holder);
  bilusVis.clear();
  for (const p of projVis.values()) scene.remove(p.mesh);
  projVis.clear();
}
// Painel da onda: "Onda 3 · faltam 7" e uma barrinha fina de invasão da praça (sem piscar)
function mostrarInvasao(m) {
  const el = $('invBox');
  el.classList.toggle('hidden', !roundPlaying); // na pausa do fim da rodada, só o resultado aparece
  const txt = m.fase === 'onda' ? `👾 Onda <b>${m.onda}</b> · faltam <b>${m.faltam}</b> Bilus` : `⏳ Próxima onda em <b>${m.prox}</b> s`;
  el.innerHTML = `<div>${txt}</div><div class="inv-rotulo">Invasão da praça: ${m.invasao}%</div><div class="inv-barra"><i style="width:${m.invasao}%"></i></div>`;
}
function onKill(m) {
  const vr = remotes.get(m.victim);
  if (vr && vr.robo) efeitos.push(makeDesmonte(scene, vr.cur.x, vr.cur.y, vr.cur.z));
  feed(!m.killer && m.kn && m.kn !== '?' ? `👾 ${m.kn} acertou ${m.vn}` : m.killer === m.victim || !m.killer ? `💥 ${m.vn} caiu` : `🎯 ${m.kn} acertou ${m.vn}${m.hs ? ' na cabeça!' : ''}`);
  if (m.victim === myId) {
    me.alive = false; me.hp = 0; me.deadUntil = performance.now() + RESPAWN_TIME * 1000; me.killer = m.kn; mouseDown = false; me.lanche = 0; me.zoom = 0;
  } else if (m.killer === myId) {
    sfx('ko');
    if (roundPlaying) { $('center').innerHTML = `<p style="color:#ffb366;font-weight:800">🎯 Você acertou ${esc(m.vn)}!</p>`; setTimeout(() => { if (me.alive && roundPlaying) $('center').innerHTML = ''; }, 1500); }
  }
}
function renderScores() {
  const sorted = [...scores].sort((a, b) => b[2] - a[2] || a[3] - b[3]);
  const mine = sorted.findIndex(s => s[0] === myId);
  let top = '';
  if (teams.length) top = teams.map((t, i) => `<b style="color:${hex(t.color)}">${esc(t.name)} ${teamScores[i] || 0}</b>`).join(' &nbsp;×&nbsp; ') + '<br>';
  // na sala de robôs, a posição conta só as pessoas (os robôs ficam fora da disputa)
  const pessoas = sorted.filter(s => !(remotes.get(s[0]) || {}).robo);
  const minha = pessoas.findIndex(s => s[0] === myId);
  if (mine >= 0) $('myScore').innerHTML = top + `Pontos: <b>${sorted[mine][2]}</b> &nbsp; Quedas: ${sorted[mine][3]} &nbsp; Posição: <b>${minha + 1}º</b> de ${pessoas.length}`;
  if ($('board').classList.contains('hidden')) return;
  const row = (s, i) => `<tr class="${s[0] === myId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(s[1])}</td><td>${s[2]}</td><td>${s[3]}</td></tr>`;
  const head = '<tr><th>#</th><th>Nome</th><th>Pontos</th><th>Quedas</th></tr>';
  let html = `<h3 style="margin:0 0 8px">Placar — ${sorted.length}/${MAX_PLAYERS} jogadores</h3>`;
  if (teams.length) {
    html += '<div style="display:flex;gap:18px;align-items:flex-start">' + teams.map((t, ti) => {
      const list = sorted.filter(s => s[4] === ti);
      return `<div style="flex:1;min-width:200px"><h3 style="margin:4px 0;color:${hex(t.color)}">${esc(t.name)} — ${teamScores[ti] || 0}</h3><table>${head}${list.map(row).join('')}</table></div>`;
    }).join('') + '</div>';
  } else html += `<table>${head}${sorted.map(row).join('')}</table>`;
  $('board').innerHTML = html;
}
function updateHUD(now) {
  const hp = Math.max(0, me.hp);
  $('hpTxt').textContent = hp; $('hpFill').style.width = hp + '%';
  $('hpFill').style.background = hp > 50 ? 'linear-gradient(90deg,#22c55e,#84cc16)' : hp > 25 ? 'linear-gradient(90deg,#f59e0b,#facc15)' : 'linear-gradient(90deg,#dc2626,#f97316)';
  const w = WEAPONS[me.w];
  $('wname').textContent = w.name;
  if (w.melee) $('ammo').innerHTML = '∞';
  else if (w.special) $('ammo').innerHTML = `${me.ammo[me.w]}`;
  else $('ammo').innerHTML = `${me.ammo[me.w]}<small> / ${me.res[me.w]}</small>`;
  $('reloadMsg').textContent = me.reloadUntil ? 'Recarregando...' : w.melee || w.special ? '' : me.ammo[me.w] === 0 && me.res[me.w] === 0 ? 'Sem munição: ache uma 📦' : me.ammo[me.w] === 0 ? 'Aperte R' : '';
  $('lancheBox').classList.toggle('hidden', !me.lanche || !me.alive);
  const t = Math.max(0, timeLeft);
  $('timer').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('cross').style.display = me.alive && me.zoom < 0.5 ? '' : 'none';
  if (!me.alive && roundPlaying) {
    const s = Math.max(0, Math.ceil((me.deadUntil - now) / 1000));
    $('center').innerHTML = `<h2>Atingido!</h2><p>${esc(me.killer)} acertou você</p><p>Voltando em ${s}...</p>`;
  }
}

// =================== Laço principal ===================
// Minimapa: todos os jogadores de pé (na cor do time; sem times, vermelho) e a seta branca de quem joga
let minimapa = null, miniT = 0;
function desenharMinimapa() {
  if (!mapReady) return;
  minimapa ??= criarMinimapa($('minimapa'), world);
  const outros = [];
  for (const r of remotes.values()) if (r.tg && r.alive) outros.push({ x: r.cur.x, z: r.cur.z, cor: r.team >= 0 && teams[r.team] ? hex(teams[r.team].color) : '#ff3b3b' });
  minimapa(me, outros);
}
let lastT = 0, hudT = 0;
function frame(now) {
  if (!inGame) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  atualizarControle(dt);
  updateLocal(dt, now);
  updateRemotes(dt);
  updateDarts(dt, now);
  for (let i = efeitos.length - 1; i >= 0; i--) { efeitos[i].update(dt); if (efeitos[i].done) efeitos.splice(i, 1); }
  animarBilus(dt);
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i]; b.t += dt;
    b.m.scale.setScalar(0.3 + b.t * 9); b.m.material.opacity = Math.max(0, 0.75 - b.t * 1.9);
    if (b.t > 0.4) { scene.remove(b.m); booms.splice(i, 1); }
  }
  for (const bm of bazMeshes) if (bm.visible) { const g = bm.userData.spin; g.rotation.y += dt * 1.5; g.position.y = 0.5 + Math.sin(now / 450) * 0.08; }
  for (const k of kitMeshes) if (k && k.visible) { const g = k.userData.spin; g.rotation.y += dt * 1.2; g.position.y = 0.25 + Math.sin(now / 500) * 0.06; }
  for (const c of caixaMeshes) if (c && c.visible) { const g = c.userData.spin; g.rotation.y += dt * 1.2; g.position.y = 0.15 + Math.sin(now / 520) * 0.05; }
  updateCamera(dt);
  myAvatar.pose(me.pitch, me.moving, dt, !me.alive, me.ag);
  $('scope').style.opacity = me.zoom; $('scope').style.display = me.zoom > 0 && me.alive ? '' : 'none';
  if (now - hudT > 100) { hudT = now; updateHUD(now); }
  if (now - miniT > 50) { miniT = now; desenharMinimapa(); }
  renderer.clear();
  renderer.render(scene, camera);
  if (fpGun && fpGun.visible) {
    // só a arma se mexe na tela (a câmera fica parada)
    gunKick = Math.max(0, gunKick - dt * 8);
    const base = fpGun.userData.base, rot = fpGun.userData.rot;
    fpGun.position.z = base.z + gunKick * 0.06;
    if (me.w === MARTELO) {
      me.golpeAnim = Math.max(0, me.golpeAnim - dt);
      fpGun.rotation.x = rot.x - Math.sin((1 - me.golpeAnim / 0.3) * Math.PI) * (me.golpeAnim > 0 ? 1.2 : 0);
    }
    if (me.w === ARCO && fpGun.userData.puxar) {
      const w = WEAPONS[ARCO], f = me.puxando ? Math.min(1, (now - me.puxando) / (w.carga * 1000)) : 0;
      fpGun.userData.puxar(f);
      fpGun.children[fpGun.children.length - 1].visible = me.ammo[ARCO] > 0 && !me.reloadUntil; // a flecha só aparece se houver
    }
    renderer.clearDepth();
    renderer.render(fpScene, fpCam);
  }
}

// ajuda para testes (o pointer lock não funciona no navegador headless): "teste" simula o mouse preso
window.__aueba = { me, settings, abrirChat, remotes, bilusVis, setWeapon, keys,
  teste: { travar: v => { locked = v; }, mouse: v => { mouseDown = v; }, direito: v => { mouseDir = v; } } };
buildLobby();
