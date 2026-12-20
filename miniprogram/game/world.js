// 世界生成：海面波浪、浮冰、洋流、水草、石块、传送门、水晶洞穴分支、遗迹、核辐射桶
var D = require('./data.js');

// 世界基准尺寸；growWorld() 会随玩家等级直接放大这个对象，
// w.bounds 与 BOUNDS 指向同一份，渲染层读 W.BOUNDS 时自动跟着变。
var BOUNDS = {
  w: 4200,
  surface: 260,      // 海面基准线
  floor: 1700,       // 海底基准线
  caveTop: 1790,
  caveBottom: 2520
};
var BASE_W = 4200, BASE_FLOOR = 1700, CAVE_H = 730;

function rng(seed) {
  var a = seed >>> 0;
  return function () {
    a += 0x6D2B79F5;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
function range(r, a, b) { return a + r() * (b - a); }

// 洋流：三段链 + 一组交叉链，段与段首尾相接并错开
function makeCurrents(r) {
  var list = [];
  var chains = [
    { y: 620, x: 180, n: 5, dir: 1, strength: 230 },
    { y: 980, x: 3200, n: 4, dir: -1, strength: 200 },
    { y: 1320, x: 900, n: 4, dir: 1, strength: 260 }
  ];
  for (var c = 0; c < chains.length; c++) {
    var ch = chains[c];
    var x = ch.x;
    var y = ch.y;
    var step = ch.dir > 0 ? 1 : -1;
    for (var i = 0; i < ch.n; i++) {
      var len = range(r, 330, 520);
      var nx = x + step * len;
      var ny = y + range(r, -110, 110);
      list.push({ x1: Math.min(x, nx), y1: y, x2: Math.max(x, nx), y2: ny,
        width: range(r, 70, 105), dir: ch.dir, strength: ch.strength, chain: c });
      x = nx; y = ny;
    }
  }
  // 互相交叉的斜向洋流
  for (var k = 0; k < 3; k++) {
    var cx = range(r, 700, 3400);
    var cy = range(r, 700, 1300);
    list.push({ x1: cx - 300, y1: cy - 190, x2: cx + 300, y2: cy + 190,
      width: 80, dir: k % 2 === 0 ? 1 : -1, strength: 210, chain: 3 });
  }
  return list;
}

function makeGrass(r) {
  var grass = [];
  var zones = [];
  // 海底水草带，含 8 处密集区
  for (var i = 0; i < 150; i++) {
    grass.push({ x: range(r, 60, BOUNDS.w - 60), y: BOUNDS.floor - range(r, 10, 70),
      h: range(r, 45, 115), phase: r() * 6.28, thick: r() > 0.7 });
  }
  for (var z = 0; z < 9; z++) {
    zones.push({ x: range(r, 120, BOUNDS.w - 400), y: BOUNDS.floor - 130,
      w: range(r, 170, 290), h: 140 });
  }
  return { grass: grass, zones: zones };
}

function makeRocks(r) {
  var rocks = [];
  // 散落大石块：足够藏下一条鱼
  for (var i = 0; i < 26; i++) {
    rocks.push({ x: range(r, 100, BOUNDS.w - 100), y: BOUNDS.floor - range(r, 20, 80),
      w: range(r, 150, 270), h: range(r, 120, 230), stacked: false });
  }
  // 堆叠石块（2~3 层）
  for (var s = 0; s < 7; s++) {
    var bx = range(r, 200, BOUNDS.w - 200);
    var baseW = range(r, 230, 330);
    for (var j = 0; j < 3; j++) {
      rocks.push({ x: bx + range(r, -20, 20), y: BOUNDS.floor - 30 - j * 96,
        w: baseW - j * 34, h: 92, stacked: true });
    }
  }
  return rocks;
}

function makeCave(r) {
  var entrances = [];
  var xs = [420, 2000, 3650];
  for (var i = 0; i < 3; i++) {
    entrances.push({ id: 'C' + i, x: xs[i], y: BOUNDS.floor - 8, w: 120, h: 46,
      caveX: 700 + i * 1350, discovered: false });
  }
  var crystals = [];
  for (var k = 0; k < 3; k++) {
    crystals.push({ id: 'X' + k, x: 620 + k * 1350, y: BOUNDS.caveTop + 150 + (k % 2) * 160,
      hits: 3, broken: false, respawn: 0, size: 46 });
  }
  var caveGrass = [];
  var caveRocks = [];
  // 高大水草 + 普通水草，给洞穴更多遮蔽层次
  for (var g = 0; g < 90; g++) {
    var tall = r() > 0.62;
    caveGrass.push({ x: range(r, 60, BOUNDS.w - 60), y: BOUNDS.caveBottom - range(r, 10, 50),
      h: tall ? range(r, 165, 280) : range(r, 40, 100), phase: r() * 6.28, tall: tall });
  }
  for (var t = 0; t < 45; t++) {
    caveRocks.push({ x: range(r, 40, BOUNDS.w - 40), y: BOUNDS.caveBottom - range(r, 5, 30),
      w: range(r, 18, 55), h: range(r, 12, 34) });
  }
  // 分支通道：从主洞穴向上 / 向下延伸的岩壁岔道
  var branches = [];
  for (var b = 0; b < 7; b++) {
    branches.push({ x: range(r, 260, BOUNDS.w - 260), w: range(r, 150, 280),
      y: b % 2 === 0 ? BOUNDS.caveTop - range(r, 40, 130) : BOUNDS.caveBottom - range(r, 80, 180),
      h: range(r, 260, 470), up: b % 2 === 0 });
  }
  return { entrances: entrances, crystals: crystals, grass: caveGrass,
    rocks: caveRocks, branches: branches };
}

function createWorld(seed) {
  // 每局从基础尺寸开始，避免上一局 growWorld 放大后的全局 BOUNDS 带进新局
  BOUNDS.w = BASE_W;
  BOUNDS.floor = BASE_FLOOR;
  BOUNDS.caveTop = BASE_FLOOR + 90;
  BOUNDS.caveBottom = BASE_FLOOR + 90 + CAVE_H;
  var r = rng(seed || Date.now() % 100000);
  var g = makeGrass(r);
  var w = {
    seed: seed,
    bounds: BOUNDS,
    time: 0,
    currents: makeCurrents(r),
    grass: g.grass,
    grassZones: g.zones,
    rocks: makeRocks(r),
    cave: makeCave(r),
    ices: [],
    barrels: [],
    cookies: [],
    relics: D.RELICS.map(function (rl, i) {
      return { id: rl.id, name: rl.name, file: rl.file, value: rl.value, label: rl.label,
        x: [700, 2200, 3700][i], y: [640, 1150, BOUNDS.floor - 70][i], opened: false };
    }),
    waveBands: [
      { amp: 18, len: 240, speed: 62, phase: 0 },
      { amp: 11, len: 150, speed: -95, phase: 1.7 },
      { amp: 7, len: 95, speed: 130, phase: 3.1 }
    ]
  };
  return w;
}

// 海面在 x 处、t 时刻的高度；三条波浪带叠加且不停移动拍打
function waveY(w, x, t) {
  var y = w.bounds.surface;
  for (var i = 0; i < w.waveBands.length; i++) {
    var b = w.waveBands[i];
    y += Math.sin((x + t * b.speed) / b.len * Math.PI * 2 + b.phase) * b.amp;
  }
  return y;
}

// 玩家/物体是否处在洋流内，返回加速度向量
function currentAt(w, x, y) {
  for (var i = 0; i < w.currents.length; i++) {
    var c = w.currents[i];
    if (x < c.x1 - 20 || x > c.x2 + 20) continue;
    var t = (x - c.x1) / Math.max(1, c.x2 - c.x1);
    var cy = c.y1 + (c.y2 - c.y1) * t;
    var dy = Math.abs(y - cy);
    if (dy < c.width * 0.5) {
      return { vx: c.dir * c.strength * (1 - dy / (c.width * 0.5) * 0.35),
        vy: (c.y2 - c.y1) * 0.35, chain: c.chain };
    }
  }
  return null;
}

// 水草：单株遮蔽模型；密集区使敌鱼无法主动攻击、并丢失目标
function grassCover(w, x, y, inCave) {
  var weak = false;
  var dense = false;
  var zones = w.grassZones;
  if (inCave) {
    var cg = w.cave.grass;
    for (var k = 0; k < cg.length; k++) {
      var reach = cg[k].tall ? 48 : 34;
      if (Math.abs(x - cg[k].x) < reach && y > cg[k].y - cg[k].h && y < cg[k].y + 20) { weak = true; break; }
    }
    return { weak: weak, dense: false };
  }
  for (var i = 0; i < zones.length; i++) {
    var z = zones[i];
    if (x > z.x && x < z.x + z.w && y > z.y && y < z.y + z.h) dense = true;
  }
  var arr = w.grass;
  for (var j = 0; j < arr.length; j++) {
    var s = arr[j];
    if (Math.abs(x - s.x) < 30 && y > s.y - s.h && y < s.y + 20) { weak = true; break; }
  }
  return { weak: dense || weak, dense: dense };
}

function rockBetween(w, x1, y1, x2, y2, inCave) {
  var arr = inCave ? w.cave.rocks : w.rocks;
  var steps = 8;
  for (var i = 0; i < arr.length; i++) {
    var rk = arr[i];
    for (var s = 1; s < steps; s++) {
      var t = s / steps;
      var px = x1 + (x2 - x1) * t;
      var py = y1 + (y2 - y1) * t;
      if (px > rk.x - rk.w / 2 && px < rk.x + rk.w / 2 &&
          py > rk.y - rk.h && py < rk.y + 10) return true;
    }
  }
  return false;
}

// 浮冰：开局起每分钟刷一块；小 3 口 / 大 5 口 / 超大 10 口
function spawnIce(w) {
  if (w.ices.length >= 9) return null;
  var r = rng((Date.now() + Math.floor(Math.random() * 99999)) >>> 0);
  var sizes = [3, 5, 10];
  var size = sizes[Math.floor(r() * sizes.length)];
  var ice = { x: range(r, 120, w.bounds.w - 120), size: size, hits: size,
    w: 84 + size * 11, bob: r() * 6.28, alive: true };
  w.ices.push(ice);
  return ice;
}

// 海面掉下的饼干：吃下 +100 经验，其他生物也会抢
function spawnCookie(w) {
  if (w.cookies.length >= 6) return null;
  var r = rng((Date.now() * 7 + Math.floor(Math.random() * 99999)) >>> 0);
  var x = range(r, 120, w.bounds.w - 120);
  var c = { x: x, y: waveY(w, x, w.time) + 24, vy: 20,
    bob: r() * 6.28, alive: true };
  w.cookies.push(c);
  return c;
}

function spawnBarrel(w) {
  if (w.barrels.length >= 2) return null;
  var r = rng((Date.now() * 3 + Math.floor(Math.random() * 99999)) >>> 0);
  var b = { x: range(r, 200, w.bounds.w - 200), hits: 2, alive: true, bob: r() * 6.28 };
  w.barrels.push(b);
  return b;
}

function iceAt(w, x, y) {
  for (var i = 0; i < w.ices.length; i++) {
    var ice = w.ices[i];
    if (!ice.alive) continue;
    var iy = waveY(w, ice.x, w.time) - 6;
    if (Math.abs(x - ice.x) < ice.w * 0.6 && y > iy - 70 && y < iy + 18) return ice;
  }
  return null;
}

// 传送门：游到门中心即触发，不再需要按键
function entranceNear(w, x, y) {
  for (var i = 0; i < w.cave.entrances.length; i++) {
    var e = w.cave.entrances[i];
    if (Math.abs(x - e.x) < 48 && Math.abs(y - (e.y + 10)) < 66) return e;
  }
  return null;
}

function caveExitNear(w, x, y) {
  if (y > BOUNDS.caveTop + 200) return null;
  for (var i = 0; i < w.cave.entrances.length; i++) {
    var e = w.cave.entrances[i];
    if (Math.abs(x - e.caveX) < 52) return e;
  }
  return null;
}

// 海洋与洞穴随玩家等级变宽变深；贴地装饰整体下移，新区域补上草与石块
function growWorld(w, level) {
  var nw = BASE_W + level * 12;
  var nfloor = BASE_FLOOR + level * 2;
  if (nw <= BOUNDS.w && nfloor <= BOUNDS.floor) return false;
  var r = rng(((w.seed || 1) + level * 7919) >>> 0);
  var dFloor = nfloor - BOUNDS.floor;
  var oldW = BOUNDS.w, i;
  for (i = 0; i < w.grass.length; i++) w.grass[i].y += dFloor;
  for (i = 0; i < w.grassZones.length; i++) w.grassZones[i].y += dFloor;
  for (i = 0; i < w.rocks.length; i++) w.rocks[i].y += dFloor;
  for (i = 0; i < w.cave.entrances.length; i++) w.cave.entrances[i].y += dFloor;
  for (i = 0; i < w.relics.length; i++) if (w.relics[i].y > BASE_FLOOR - 200) w.relics[i].y += dFloor;
  for (i = 0; i < w.cave.grass.length; i++) w.cave.grass[i].y += dFloor;
  for (i = 0; i < w.cave.rocks.length; i++) w.cave.rocks[i].y += dFloor;
  for (i = 0; i < w.cave.crystals.length; i++) w.cave.crystals[i].y += dFloor;
  for (i = 0; i < w.cave.branches.length; i++) w.cave.branches[i].y += dFloor;

  var addGrass = Math.min(26, Math.floor((nw - oldW) / 90) + 3);
  for (i = 0; i < addGrass; i++) {
    w.grass.push({ x: range(r, oldW + 20, nw - 20), y: nfloor - range(r, 10, 70),
      h: range(r, 45, 115), phase: r() * 6.28, thick: r() > 0.7 });
    if (i % 3 === 0) w.grassZones.push({ x: range(r, oldW + 20, nw - 320),
      y: nfloor - 130, w: range(r, 170, 290), h: 140 });
  }
  var addRocks = Math.min(8, Math.floor((nw - oldW) / 300) + 2);
  for (i = 0; i < addRocks; i++) {
    w.rocks.push({ x: range(r, oldW + 40, nw - 40), y: nfloor - range(r, 20, 80),
      w: range(r, 150, 270), h: range(r, 120, 230), stacked: false });
  }
  for (i = 0; i < addGrass; i++) {
    var tall = r() > 0.6;
    w.cave.grass.push({ x: range(r, oldW + 20, nw - 20),
      y: nfloor + 90 + CAVE_H - range(r, 10, 50),
      h: tall ? range(r, 165, 280) : range(r, 40, 100), phase: r() * 6.28, tall: tall });
  }

  BOUNDS.w = nw;
  BOUNDS.floor = nfloor;
  BOUNDS.caveTop = nfloor + 90;
  BOUNDS.caveBottom = nfloor + 90 + CAVE_H;
  return true;
}

module.exports = {
  BOUNDS: BOUNDS,
  createWorld: createWorld,
  waveY: waveY,
  currentAt: currentAt,
  grassCover: grassCover,
  rockBetween: rockBetween,
  spawnIce: spawnIce,
  spawnCookie: spawnCookie,
  spawnBarrel: spawnBarrel,
  iceAt: iceAt,
  entranceNear: entranceNear,
  caveExitNear: caveExitNear,
  growWorld: growWorld,
  rng: rng,
  range: range
};
