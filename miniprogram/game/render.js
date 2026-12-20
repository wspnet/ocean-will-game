// Canvas 2D 渲染层：真实海底氛围
// 体积光柱 / 悬浮微粒与气泡 / 视差远景 / 海底焦散与沙地颗粒 / 立体鱼体 / 波浪泡沫 / 暗角
var D = require('./data.js');
var W = require('./world.js');

var TILE = 1200; // 装饰层按世界宽度平铺，保证任意视野都有足够密度

// 角色立绘（miniprogram/assets/fish/*.png，PNG-8 透明小图）
// 由小程序 canvas.createImage() 预加载；未加载/不支持时自动回退到程序化鱼体
var SPRITE_IDS = ['F01','F02','F03','F04','F05','F06','F07','F08','F09','F10','F11','F12','F13','F14','A06','A07'];
var IMAGES = {};
var preloading = false;
// 远景氛围底图：768x432 的极小 JPEG（约 21KB），由参考图扩展生成后压缩。
// 运行时「原图 + 水平镜像」组成无缝周期，等于免费获得 2 倍宽度。
var BG_PATH = '/assets/bg/sea.jpg';
var BG = null;
function setBackdrop(img) { BG = img || null; }
function backdropPath() { return BG_PATH; }
function hasSprite(id) { return SPRITE_IDS.indexOf(id) >= 0; }
function spritePath(id) { return '/assets/fish/' + id + '.png'; }
function getImage(id) { return id ? IMAGES[id] : null; }
function setImages(map) { IMAGES = map || {}; }
function preload(canvas, done) {
  if (preloading || !canvas || typeof canvas.createImage !== 'function') { if (done) done(0); return; }
  preloading = true;
  var left = SPRITE_IDS.length + 1;
  function finish() { left--; if (left <= 0 && done) done(Object.keys(IMAGES).length); }
  for (var i = 0; i < SPRITE_IDS.length; i++) {
    (function (id) {
      var img = canvas.createImage();
      img.onload = function () { IMAGES[id] = img; finish(); };
      img.onerror = function () { finish(); };
      img.src = spritePath(id);
    })(SPRITE_IDS[i]);
  }
  var bg = canvas.createImage();
  bg.onload = function () { BG = bg; finish(); };
  bg.onerror = function () { finish(); };
  bg.src = BG_PATH;
}

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function visible(x, camX, viewW, pad) { pad = pad || 160; return x > camX - pad && x < camX + viewW + pad; }
function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function tone(hex, f) {
  var n = parseInt(hex.slice(1), 16);
  var r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  var g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  var b = clamp(Math.round((n & 255) * f), 0, 255);
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}
function toneA(hex, f, a) {
  var n = parseInt(hex.slice(1), 16);
  var r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  var g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  var b = clamp(Math.round((n & 255) * f), 0, 255);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

// 确定性装饰数据：只生成一次，避免每帧随机导致闪烁
var DECO = null;
function deco() {
  if (DECO) return DECO;
  var motes = [], bubbles = [], caustics = [];
  for (var i = 0; i < 44; i++) {
    motes.push({ x: hash(i * 3 + 1) * TILE, y: hash(i * 3 + 2),
      r: 0.6 + hash(i * 3 + 3) * 1.9, a: 0.07 + hash(i * 7 + 1) * 0.22,
      rise: 3 + hash(i * 5 + 2) * 11, phase: hash(i * 9) * 6.28, wob: 3 + hash(i * 11) * 12 });
  }
  for (var j = 0; j < 16; j++) {
    bubbles.push({ x: hash(j * 3 + 51) * TILE, y: hash(j * 3 + 52),
      r: 1.6 + hash(j * 3 + 53) * 3.2, speed: 26 + hash(j * 5 + 3) * 40,
      phase: hash(j * 9 + 4) * 6.28, wob: 3 + hash(j * 7 + 5) * 9 });
  }
  for (var k = 0; k < 12; k++) {
    caustics.push({ x: hash(k * 3 + 91) * TILE, w: 50 + hash(k * 5 + 1) * 110,
      a: 0.025 + hash(k * 7 + 2) * 0.055, speed: 1 + hash(k * 3 + 4) * 2.4 });
  }
  DECO = { motes: motes, bubbles: bubbles, caustics: caustics };
  return DECO;
}

// 鱼：背深腹亮 + 尾鳍摆动 + 鳞光 + 胸鳍，玩家带柔光
function drawFish(ctx, u, isPlayer, t, hidden) {
  var s = clamp(18 + (u.level || 0) * 0.06, 20, 40) * (u.tier === 'titan' ? 1.9 : 1);
  var col = (u.def && u.def.color) || (u.fish && u.fish.color) || '#8fd8ff';
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.scale(u.facing || 1, 1);
  var winding = !isPlayer && u.windupT > 0;
  var stagger = !isPlayer && u.staggerUntil > t;
  if (winding) { ctx.translate(-s * 0.12, 0); ctx.rotate(0.06); } // 蓄力后仰
  if (stagger) ctx.rotate(Math.sin(t * 14) * 0.09);                 // 破绽晃动
  if (isPlayer) {
    ctx.globalAlpha = hidden ? 0.2 : 0.18;
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(0, 0, s * 2.1, 0, 6.283); ctx.fill();
    ctx.globalAlpha = hidden ? 0.1 : 0.08;
    ctx.beginPath(); ctx.arc(0, 0, s * 3, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = hidden ? 0.45 : 1;

  var id = u.def && u.def.id ? u.def.id : (u.fish && u.fish.id);
  var img = getImage(id);
  if (img && img.width && img.height) {
    // 立绘：按最长边归一，保证不同体型的鱼视觉大小一致
    var k = s * 2.65 / Math.max(img.width, img.height);
    var iw = img.width * k, ih = img.height * k;
    ctx.rotate(Math.sin(t * 5 + u.x * 0.012) * 0.045); // 轻微摆尾感
    ctx.globalAlpha = hidden ? 0.1 : 0.09;
    ctx.fillStyle = toneA(col, 1.25, 1);
    ctx.beginPath(); ctx.ellipse(0, 0, iw * 0.62, ih * 0.62, 0, 0, 6.283); ctx.fill();
    ctx.globalAlpha = hidden ? 0.45 : 1;
    ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
  } else {
  var flick = Math.sin(t * 9 + u.x * 0.02) * s * 0.2;
  // 尾鳍（两片，随游动摆动）
  ctx.fillStyle = toneA(col, 0.95, 0.9);
  ctx.beginPath();
  ctx.moveTo(-s * 0.7, 0);
  ctx.lineTo(-s * 1.6, -s * 0.66 + flick);
  ctx.lineTo(-s * 1.22, 0);
  ctx.lineTo(-s * 1.6, s * 0.66 + flick);
  ctx.closePath(); ctx.fill();
  // 背鳍
  ctx.fillStyle = toneA(col, 0.8, 0.85);
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, -s * 0.48);
  ctx.lineTo(-s * 0.52, -s * 1.02);
  ctx.lineTo(s * 0.34, -s * 0.44);
  ctx.closePath(); ctx.fill();
  // 身体
  ctx.fillStyle = tone(col, 1);
  ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.56, 0, 0, 6.283); ctx.fill();
  // 背部深色（水下自然明暗）
  ctx.fillStyle = toneA(col, 0.6, 0.8);
  ctx.beginPath(); ctx.ellipse(0, -s * 0.1, s * 0.98, s * 0.38, 0, Math.PI, 6.283); ctx.fill();
  // 腹部反光
  ctx.fillStyle = 'rgba(255,255,255,0.17)';
  ctx.beginPath(); ctx.ellipse(s * 0.08, s * 0.2, s * 0.72, s * 0.2, 0, 0, 6.283); ctx.fill();
  // 鳞光弧线
  ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1.5;
  for (var q = -1; q <= 1; q++) {
    ctx.beginPath(); ctx.arc(q * s * 0.34, 0, s * 0.34, -1.05, 1.05); ctx.stroke();
  }
  // 胸鳍
  ctx.fillStyle = toneA(col, 1.2, 0.5);
  ctx.beginPath(); ctx.ellipse(-s * 0.05, s * 0.17, s * 0.34, s * 0.15, -0.4, 0, 6.283); ctx.fill();
  // 眼睛
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(s * 0.52, -s * 0.13, s * 0.17, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#0b1b2b';
  ctx.beginPath(); ctx.arc(s * 0.57, -s * 0.13, s * 0.085, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.arc(s * 0.55, -s * 0.16, s * 0.035, 0, 6.283); ctx.fill();
  }

  // 张嘴动画：玩家咬、敌鱼蓄力、鱼咬鱼时都能看到明确的开合与牙齿
  if (u.mouthUntil && t < u.mouthUntil) {
    var mo = clamp((u.mouthUntil - t) / 0.3, 0, 1);
    var gape = s * (0.14 + mo * 0.36);
    ctx.fillStyle = 'rgba(78,22,30,0.94)';
    ctx.beginPath();
    ctx.moveTo(s * 0.7, -gape * 0.24);
    ctx.quadraticCurveTo(s * 1.24, -gape, s * 1.42, -gape * 0.12);
    ctx.lineTo(s * 1.42, gape * 0.12);
    ctx.quadraticCurveTo(s * 1.24, gape, s * 0.7, gape * 0.24);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = isPlayer ? 'rgba(255,226,150,0.95)' : 'rgba(255,170,155,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(s * 0.7, -gape * 0.24);
    ctx.quadraticCurveTo(s * 1.24, -gape, s * 1.42, -gape * 0.12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * 0.7, gape * 0.24);
    ctx.quadraticCurveTo(s * 1.24, gape, s * 1.42, gape * 0.12); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (var ti = 0; ti < 3; ti++) {
      var tx2 = s * (0.9 + ti * 0.17);
      ctx.beginPath(); ctx.moveTo(tx2, -gape * 0.62);
      ctx.lineTo(tx2 + s * 0.055, -gape * 0.62); ctx.lineTo(tx2, -gape * 0.3);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(tx2, gape * 0.62);
      ctx.lineTo(tx2 + s * 0.055, gape * 0.62); ctx.lineTo(tx2, gape * 0.3);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();

  // 血条与标签
  var bw = s * 2.1;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(u.x - bw / 2, u.y - s - 22, bw, 5);
  ctx.fillStyle = isPlayer ? '#8fffc4' : (u.tier === 'titan' ? '#ffd24a' : (u.tier === 'apex' ? '#ff9ad0' : '#ff8b72'));
  ctx.fillRect(u.x - bw / 2, u.y - s - 22, bw * clamp(u.hp / u.maxHp, 0, 1), 5);
  ctx.fillStyle = isPlayer ? '#ffe08a' : 'rgba(230,246,255,0.85)';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText((isPlayer ? '我 · ' : '') + u.def.name + ' Lv' + (u.level || 1), u.x, u.y - s - 28);
  if (u.poison) { ctx.fillStyle = '#d8a8ff'; ctx.fillText('毒', u.x, u.y + s + 18); }
  if (u.clampedUntil > t) { ctx.fillStyle = '#f2d38a'; ctx.fillText('咬住', u.x, u.y + s + 18); }
  if (u.lureTo && u.lureUntil > t) { ctx.fillStyle = '#ffd76a'; ctx.fillText('被吸引', u.x, u.y + s + 18); }

  // 架势条：连续受击会崩出破绽
  if (!isPlayer && u.stance > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(u.x - bw / 2, u.y - s - 16, bw, 3);
    ctx.fillStyle = '#ffb04a';
    ctx.fillRect(u.x - bw / 2, u.y - s - 16, bw * clamp(u.stance / 100, 0, 1), 3);
  }
  // 蓄力条 + 感叹号：给玩家明确的「它要咬了」信号
  if (!isPlayer && u.windupT > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(u.x - bw / 2, u.y - s - 16, bw, 4);
    ctx.fillStyle = '#ff6a5a';
    ctx.fillRect(u.x - bw / 2, u.y - s - 16, bw * clamp(1 - u.windupT / 0.62, 0, 1), 4);
    ctx.fillStyle = '#ff9a8a'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('!', u.x, u.y - s - 36);
  }
  // 破绽：黄圈 + 头顶提示，是反咬窗口
  if (!isPlayer && u.staggerUntil > t) {
    ctx.strokeStyle = 'rgba(255,215,106,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(u.x, u.y, s * 1.5, 0, 6.283); ctx.stroke();
    ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('破绽!', u.x, u.y - s - 36);
  }
}

// 水草：多叶片、双频自然摇动；高大水草摆幅更大
function drawGrass(ctx, g, t, color, lush) {
  var base = g.tall ? 22 : 11;
  var sway = (Math.sin(t * 1.15 + g.phase) + Math.sin(t * 0.43 + g.phase * 1.7) * 0.45) * base;
  var blades = g.tall ? 4 : (lush ? 3 : 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = g.tall ? 7 : (g.thick ? 6 : 3);
  ctx.beginPath();
  for (var b = 0; b < blades; b++) {
    var off = (b - (blades - 1) / 2) * (g.tall ? 11 : 7);
    var amp = sway * (0.7 + b * 0.14);
    ctx.moveTo(g.x + off * 0.4, g.y);
    ctx.quadraticCurveTo(g.x + off + amp * 0.35, g.y - g.h * 0.6,
      g.x + off + amp, g.y - g.h * (0.85 + b * 0.06));
  }
  ctx.stroke();
}

// 海面掉下的饼干：暖棕圆饼 + 巧克力豆 + 柔光
function drawCookie(ctx, ck, t) {
  var y = ck.y + Math.sin(t * 2 + ck.bob) * 4;
  ctx.globalAlpha = 0.16; ctx.fillStyle = '#ffd9a0';
  ctx.beginPath(); ctx.arc(ck.x, y, 26, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#d99a55';
  ctx.beginPath(); ctx.arc(ck.x, y, 14, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(120,70,30,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ck.x, y, 14, 0, 6.283); ctx.stroke();
  ctx.fillStyle = '#6b3c22';
  for (var i = 0; i < 5; i++) {
    var a = ck.bob + i * 1.257;
    ctx.beginPath(); ctx.arc(ck.x + Math.cos(a) * 7, y + Math.sin(a) * 7, 2.2, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.arc(ck.x - 5, y - 6, 3, 0, 6.283); ctx.fill();
}

// 一局一个的礼物盒：咬一口得 1 基因点
function drawGift(ctx, x, y, t) {
  var bob = Math.sin(t * 2.2) * 5;
  ctx.globalAlpha = 0.18; ctx.fillStyle = '#ffe08a';
  ctx.beginPath(); ctx.arc(x, y + bob, 40, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#e2695f'; ctx.fillRect(x - 17, y - 15 + bob, 34, 32);
  ctx.fillStyle = '#f4d06f'; ctx.fillRect(x - 20, y - 21 + bob, 40, 9);
  ctx.fillStyle = '#ffe9a8'; ctx.fillRect(x - 4, y - 21 + bob, 8, 41);
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x - 8, y - 25 + bob, 7, 0.3, 3.0); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + 8, y - 25 + bob, 7, 0.1, 2.8); ctx.stroke();
}

// 传送门：发光椭圆环 + 旋转弧 + 中心旋涡，游到中心即传送
function drawPortal(ctx, x, y, t, discovered, inCave) {
  var pulse = 0.5 + Math.sin(t * 2.4 + x * 0.01) * 0.5;
  var col = inCave ? '160,255,220' : '150,230,255';
  ctx.globalAlpha = 0.14 + pulse * 0.1;
  ctx.fillStyle = 'rgb(' + col + ')';
  ctx.beginPath(); ctx.ellipse(x, y, 68, 48, 0, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(4,16,34,0.86)';
  ctx.beginPath(); ctx.ellipse(x, y, 46, 34, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(' + col + ',' + (0.55 + pulse * 0.4) + ')';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(x, y, 48, 36, 0, 0, 6.283); ctx.stroke();
  ctx.lineWidth = 2;
  for (var i = 0; i < 3; i++) {
    var a0 = t * 0.9 + i * 2.094;
    ctx.beginPath(); ctx.ellipse(x, y, 48, 36, 0, a0, a0 + 1.1); ctx.stroke();
  }
  ctx.globalAlpha = 0.5 + pulse * 0.3;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y, 5 + pulse * 3, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = discovered ? 'rgba(190,255,235,0.9)' : 'rgba(190,240,255,0.75)';
  ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(inCave ? '↑ 出口' : '传送门', x, y - 52);
}

// 洞穴分支通道：暗色岔道 + 岩壁边缘
function drawBranches(ctx, w, camX, viewW) {
  var bs = w.cave.branches;
  for (var i = 0; i < bs.length; i++) {
    var b = bs[i];
    if (!visible(b.x, camX, viewW, 200)) continue;
    ctx.fillStyle = 'rgba(8,10,38,0.72)';
    ctx.fillRect(b.x - b.w / 2, b.y, b.w, b.h);
    ctx.strokeStyle = 'rgba(120,110,190,0.24)'; ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(b.x - b.w / 2, b.y); ctx.lineTo(b.x - b.w / 2, b.y + b.h);
    ctx.moveTo(b.x + b.w / 2, b.y); ctx.lineTo(b.x + b.w / 2, b.y + b.h);
    ctx.stroke();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = '#9fb8ff';
    ctx.fillRect(b.x - b.w / 2 + 10, b.y + 10, b.w - 20, b.h - 20);
    ctx.globalAlpha = 1;
  }
}

// 水体：按深度渐变 + 近海面透光层 + 水平散射雾带
function drawWater(ctx, v) {
  var g = ctx.createLinearGradient(0, v.camY, 0, v.camY + v.viewH);
  if (v.inCave) { g.addColorStop(0, '#0a0e2b'); g.addColorStop(0.5, '#111842'); g.addColorStop(1, '#1b1c46'); }
  else if (v.night) { g.addColorStop(0, '#062a48'); g.addColorStop(0.35, '#052038'); g.addColorStop(1, '#010a18'); }
  else {
    // 清透浅海：顶部亮青、向下渐深，与远景底图的光柱/沙地同色系
    g.addColorStop(0, '#48b4dd'); g.addColorStop(0.22, '#2b92c8');
    g.addColorStop(0.55, '#176da9'); g.addColorStop(0.82, '#0e5288'); g.addColorStop(1, '#0a3f6e');
  }
  ctx.fillStyle = g;
  ctx.fillRect(v.camX, v.camY, v.viewW, v.viewH);

  if (!v.inCave && v.camY < W.BOUNDS.surface + 220) {
    var sg = ctx.createLinearGradient(0, W.BOUNDS.surface - 160, 0, W.BOUNDS.surface + 220);
    sg.addColorStop(0, v.night ? 'rgba(40,110,160,0.06)' : 'rgba(190,245,255,0.2)');
    sg.addColorStop(1, 'rgba(190,245,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(v.camX, W.BOUNDS.surface - 160, v.viewW, 380);
  }
  ctx.fillStyle = v.night ? 'rgba(90,160,200,0.025)' : 'rgba(210,245,255,0.028)';
  for (var i = 0; i < 3; i++) {
    var y = v.camY + v.viewH * (0.28 + i * 0.26) + Math.sin(v.t * 0.15 + i) * 12;
    ctx.fillRect(v.camX, y, v.viewW, 26 + 14 * i);
  }
}

// 远景氛围底图：屏幕空间绘制，不随镜头上下移动（避免露出边界）；
// 水平方向以 camX 的 0.045 倍慢速视差 + 镜像周期平铺，接缝天然连续。
// 图未加载 / 洞穴内时自动回退到纯程序化水体，不黑屏。
function drawBackdrop(ctx, v, s2) {
  if (!BG || !BG.width || v.inCave) return;
  var bw = v.viewW;
  var period = bw * 2;
  var shift = ((v.camX * 0.045) % period + period) % period;
  ctx.globalAlpha = v.night ? 0.3 : 0.86;
  ctx.setTransform(s2, 0, 0, s2, 0, 0);
  for (var k = 0; k <= 1; k++) {
    var base = k * period - shift;
    if (base > bw) continue;              // 该周期完全落在屏幕外，跳过
    ctx.drawImage(BG, base, 0, bw, v.viewH);
    ctx.save();
    ctx.translate(base + period, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(BG, 0, 0, bw, v.viewH);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(s2, 0, 0, s2, -v.camX * s2, -v.camY * s2);
}

// 视差远景：多层丘陵剪影 + 模糊水草，营造景深
function drawFar(ctx, v) {
  var floorY = v.inCave ? W.BOUNDS.caveBottom : W.BOUNDS.floor;
  var layers = v.inCave
    ? [{ c: 'rgba(18,20,58,0.6)', p: 0.35, amp: 70, off: -100 },
       { c: 'rgba(26,26,70,0.65)', p: 0.55, amp: 44, off: -52 }]
    : [{ c: 'rgba(16,86,130,0.22)', p: 0.35, amp: 90, off: -130 },
       { c: 'rgba(12,96,140,0.24)', p: 0.55, amp: 55, off: -70 },
       { c: 'rgba(10,110,150,0.2)', p: 0.72, amp: 30, off: -30 }];
  for (var L = 0; L < layers.length; L++) {
    var la = layers[L];
    ctx.fillStyle = la.c;
    ctx.beginPath();
    ctx.moveTo(v.camX - 20, floorY + 60);
    for (var px = v.camX - 20; px <= v.camX + v.viewW + 20; px += 36) {
      var ph = (px - v.camX * la.p) * 0.0022 + L * 1.7;
      var yy = floorY + la.off - Math.sin(ph) * la.amp - Math.sin(ph * 2.3) * la.amp * 0.32;
      ctx.lineTo(px, yy);
    }
    ctx.lineTo(v.camX + v.viewW + 20, floorY + 60);
    ctx.closePath(); ctx.fill();
  }
  var spacing = 190;
  var off = (v.camX * 0.55) % spacing;
  var baseIdx = Math.floor(v.camX * 0.55 / spacing);
  for (var k = -1; k * spacing - off < v.viewW + spacing; k++) {
    var sx = v.camX + k * spacing - off;
    var idx = k + baseIdx;
    var h = 70 + hash(idx + 13) * 90;
    ctx.strokeStyle = v.inCave ? 'rgba(26,30,72,0.5)' :
      (v.night ? 'rgba(3,26,44,0.5)' : 'rgba(20,110,140,0.22)');
    ctx.lineWidth = 6 + hash(idx + 7) * 5;
    ctx.beginPath();
    ctx.moveTo(sx, floorY + 20);
    ctx.quadraticCurveTo(sx + Math.sin(v.t * 0.5 + idx) * 14, floorY - h * 0.6,
      sx + Math.sin(v.t * 0.5 + idx) * 26, floorY - h);
    ctx.stroke();
  }
}

// 体积光柱：多层梯形叠加出柔和边缘，随海面摆动
function drawShafts(ctx, v) {
  if (v.inCave) {
    for (var q = 0; q < 5; q++) {
      var cx = 260 + q * 780;
      if (!visible(cx, v.camX, v.viewW)) continue;
      var cg = ctx.createLinearGradient(0, W.BOUNDS.caveTop, 0, W.BOUNDS.caveTop + 420);
      cg.addColorStop(0, 'rgba(150,190,255,0.16)');
      cg.addColorStop(1, 'rgba(150,190,255,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(cx - 40, W.BOUNDS.caveTop); ctx.lineTo(cx + 40, W.BOUNDS.caveTop);
      ctx.lineTo(cx + 190, W.BOUNDS.caveTop + 420); ctx.lineTo(cx - 190, W.BOUNDS.caveTop + 420);
      ctx.closePath(); ctx.fill();
    }
    return;
  }
  // 底图已自带密集静态光柱，这里只做轻微摆动的动态补充，避免过曝
  var intensity = v.night ? 0.022 : 0.032;
  var spacing = 620;
  var start = Math.floor((v.camX - 200) / spacing);
  var end = Math.floor((v.camX + v.viewW + 300) / spacing);
  ctx.fillStyle = v.night ? '#8fc8ff' : '#caf2ff';
  for (var i = start; i <= end; i++) {
    var sway = Math.sin(v.t * 0.22 + i * 1.7) * 60;
    var tx = i * spacing + 120 + sway * 0.35;
    var bx = tx + 230 + sway;
    var halfTop = 40 + hash(i + 3) * 35;
    var halfBot = 170 + hash(i + 9) * 100;
    for (var L = 2; L >= 0; L--) {
      var f = 1 - L * 0.26;
      ctx.globalAlpha = intensity;
      ctx.beginPath();
      ctx.moveTo(tx - halfTop * f, W.BOUNDS.surface - 20);
      ctx.lineTo(tx + halfTop * f, W.BOUNDS.surface - 20);
      ctx.lineTo(bx + halfBot * f, W.BOUNDS.floor);
      ctx.lineTo(bx - halfBot * f, W.BOUNDS.floor);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// 海床：渐变沙地 + 起伏沙丘 + 焦散光斑 + 沙粒碎石
function drawSeabed(ctx, v) {
  var floorY = v.inCave ? W.BOUNDS.caveBottom : W.BOUNDS.floor;
  if (floorY > v.camY - 60 && floorY < v.camY + v.viewH + 60) {
    var g = ctx.createLinearGradient(0, floorY - 10, 0, floorY + 140);
    if (v.inCave) { g.addColorStop(0, '#39335f'); g.addColorStop(1, '#1c1a3e'); }
    else if (v.night) { g.addColorStop(0, '#12313d'); g.addColorStop(1, '#071b28'); }
    else { g.addColorStop(0, '#e4ddc2'); g.addColorStop(0.25, '#c4d0c4'); g.addColorStop(1, '#7fa8ad'); }
    ctx.fillStyle = g;
    ctx.fillRect(v.camX, floorY, v.viewW, v.viewH + 120);

    ctx.fillStyle = v.inCave ? 'rgba(120,110,190,0.1)' :
      (v.night ? 'rgba(80,140,150,0.06)' : 'rgba(255,255,255,0.16)');
    ctx.beginPath();
    ctx.moveTo(v.camX - 10, floorY + 30);
    for (var px = v.camX - 10; px <= v.camX + v.viewW + 20; px += 28) {
      ctx.lineTo(px, floorY + Math.sin(px * 0.006) * 7 + Math.sin(px * 0.017) * 3);
    }
    ctx.lineTo(v.camX + v.viewW + 20, floorY + 30);
    ctx.closePath(); ctx.fill();

    var ca = deco().caustics;
    var ts = Math.floor((v.camX - 200) / TILE), te = Math.floor((v.camX + v.viewW + 200) / TILE);
    for (var ti = ts; ti <= te; ti++) {
      for (var k = 0; k < ca.length; k++) {
        var c = ca[k];
        var cx = ti * TILE + ((c.x + v.t * c.speed * 6) % TILE);
        if (!visible(cx, v.camX, v.viewW, 100)) continue;
        ctx.globalAlpha = c.a * (v.night ? 0.3 : 1) * (v.inCave ? 0.7 : 1);
        ctx.fillStyle = v.inCave ? '#b9a8ff' : (v.night ? '#a9f2ff' : '#ffffff');
        ctx.beginPath();
        ctx.ellipse(cx, floorY + 16 + hash(k) * 22, c.w, 5 + hash(k + 5) * 5, 0, 0, 6.283);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (var sd = 0; sd < 40; sd++) {
      var sx = Math.floor((v.camX + sd * 33) / 33) * 33;
      var sy = floorY + 12 + hash(sd + Math.floor(v.camX / 33)) * 58;
      ctx.fillStyle = v.inCave ? 'rgba(190,175,255,0.18)' :
        (v.night ? 'rgba(190,225,205,0.16)' : 'rgba(60,110,120,0.22)');
      ctx.fillRect(sx, sy, 3 + hash(sd) * 5, 2);
    }
  }
}

// 悬浮微粒（marine snow）与上升气泡
function drawParticles(ctx, v) {
  var d = deco();
  var span = v.inCave ? W.BOUNDS.caveBottom - W.BOUNDS.caveTop : W.BOUNDS.floor - W.BOUNDS.surface;
  var baseY = v.inCave ? W.BOUNDS.caveTop : W.BOUNDS.surface;
  var t = v.t;
  var ts = Math.floor((v.camX - 100) / TILE), te = Math.floor((v.camX + v.viewW + 100) / TILE);
  ctx.fillStyle = v.inCave ? '#c6d4ff' : '#d6f6ff';
  for (var ti = ts; ti <= te; ti++) {
    for (var i = 0; i < d.motes.length; i++) {
      var m = d.motes[i];
      var xx = ti * TILE + m.x + Math.sin(t * 0.35 + m.phase) * m.wob;
      if (!visible(xx, v.camX, v.viewW, 20)) continue;
      var yy = baseY + ((m.y * span - t * m.rise) % span + span) % span;
      if (yy < v.camY - 10 || yy > v.camY + v.viewH + 10) continue;
      ctx.globalAlpha = m.a * (v.night ? 0.7 : 1);
      ctx.beginPath(); ctx.arc(xx, yy, m.r, 0, 6.283); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#dff8ff';
  for (var tj = ts; tj <= te; tj++) {
    for (var j = 0; j < d.bubbles.length; j++) {
      var b = d.bubbles[j];
      var bx = tj * TILE + b.x + Math.sin(t * 0.9 + b.phase) * b.wob;
      if (!visible(bx, v.camX, v.viewW, 20)) continue;
      var by = baseY + span - ((t * b.speed + b.phase * 70) % span);
      if (by < v.camY - 10 || by > v.camY + v.viewH + 10) continue;
      ctx.globalAlpha = v.night ? 0.14 : 0.24;
      ctx.beginPath(); ctx.arc(bx, by, b.r, 0, 6.283); ctx.stroke();
      ctx.globalAlpha = v.night ? 0.1 : 0.2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(bx - b.r * 0.3, by - b.r * 0.3, Math.max(0.6, b.r * 0.25), 0, 6.283); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// 海面波浪：亮水层、三层波、波峰高光、拍打白沫
function drawSurface(ctx, v, w) {
  if (v.inCave) return;
  var surf = W.BOUNDS.surface;
  if (surf < v.camY - 120 || surf > v.camY + v.viewH + 120) return;
  var camX = v.camX, viewW = v.viewW, t = v.t;
  if (surf > v.camY) {
    var wg = ctx.createLinearGradient(0, v.camY, 0, surf);
    wg.addColorStop(0, v.night ? '#04203a' : '#1e8fbd');
    wg.addColorStop(1, v.night ? '#0a3a5c' : '#35b6d8');
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = wg;
    ctx.fillRect(camX, v.camY, viewW, surf - v.camY);
    ctx.globalAlpha = 1;
  }
  for (var pass = 0; pass < 3; pass++) {
    var off = pass * 5;
    ctx.beginPath();
    ctx.moveTo(camX - 10, W.waveY(w, camX - 10, t) + off);
    for (var px = camX; px <= camX + viewW + 20; px += 16) {
      ctx.lineTo(px, W.waveY(w, px, t) + off + Math.sin(px * 0.05 + t * 3 + pass) * 2.5);
    }
    ctx.lineTo(camX + viewW + 20, surf + 110);
    ctx.lineTo(camX - 10, surf + 110);
    ctx.closePath();
    ctx.fillStyle = pass === 0 ? (v.night ? 'rgba(120,190,225,0.5)' : 'rgba(200,248,255,0.72)')
      : (pass === 1 ? 'rgba(70,180,220,0.28)' : (v.night ? 'rgba(10,60,100,0.25)' : 'rgba(25,120,175,0.2)'));
    ctx.fill();
  }
  ctx.strokeStyle = v.night ? 'rgba(160,215,240,0.35)' : 'rgba(235,252,255,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (var qx = camX; qx <= camX + viewW + 20; qx += 14) {
    var qy = W.waveY(w, qx, t);
    if (qx === camX) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
  }
  ctx.stroke();
  ctx.fillStyle = v.night ? 'rgba(200,235,250,0.35)' : 'rgba(255,255,255,0.62)';
  for (var fm = 0; fm < 22; fm++) {
    var fx = camX + ((fm * 97 + t * 85) % (viewW + 40));
    var fy = W.waveY(w, fx, t) - 2 - Math.sin(t * 4 + fm) * 2;
    ctx.beginPath(); ctx.ellipse(fx, fy, 3 + (fm % 3) * 3, 1.2, 0, 0, 6.283); ctx.fill();
  }
}

function draw(ctx, game) {
  var p = game.player, w = game.world, t = game.time;
  // 横屏全屏：以画面高度为基准等比缩放，横向视野随屏幕宽度自然展开；
  // 竖屏容器下回退到宽度基准，保证预览/旋转过渡期间画面不畸变。
  var landscape = game.screenW >= game.screenH;
  var scale = landscape ? game.screenH / 620 : game.screenW / 750;
  var viewW = game.screenW / scale;
  var viewH = game.screenH / scale;
  var camX = clamp(p.x - viewW / 2, 0, w.bounds.w - viewW);
  var inCave = game.zone === 'cave';
  var topLimit = inCave ? W.BOUNDS.caveTop - 120 : 60;
  var botLimit = inCave ? W.BOUNDS.caveBottom + 80 : W.BOUNDS.floor + 90;
  var camY = clamp(p.y - viewH / 2, topLimit, Math.max(topLimit, botLimit - viewH));
  // 咬合冲击的轻微镜头震动
  if (game.shake > 0) {
    camX += (Math.random() - 0.5) * game.shake;
    camY += (Math.random() - 0.5) * game.shake;
  }
  var s2 = game.dpr * scale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, game.canvas.width, game.canvas.height);
  ctx.setTransform(s2, 0, 0, s2, -camX * s2, -camY * s2);

  var night = game.isNight();
  var v = { camX: camX, camY: camY, viewW: viewW, viewH: viewH, t: t, night: night, inCave: inCave, w: w };

  drawWater(ctx, v);
  drawBackdrop(ctx, v, s2);
  drawFar(ctx, v);
  drawShafts(ctx, v);
  drawSeabed(ctx, v);

  // 洋流带（多条相连、错开、交叉）
  if (!inCave) {
    for (var ci = 0; ci < w.currents.length; ci++) {
      var c = w.currents[ci];
      if (c.x2 < camX - 200 || c.x1 > camX + viewW + 200) continue;
      ctx.strokeStyle = c.dir > 0 ? 'rgba(120,235,255,0.12)' : 'rgba(255,182,120,0.12)';
      ctx.lineWidth = c.width * 1.5;
      ctx.beginPath(); ctx.moveTo(c.x1, c.y1); ctx.lineTo(c.x2, c.y2); ctx.stroke();
      ctx.strokeStyle = c.dir > 0 ? 'rgba(120,235,255,0.17)' : 'rgba(255,182,120,0.17)';
      ctx.lineWidth = c.width;
      ctx.beginPath(); ctx.moveTo(c.x1, c.y1); ctx.lineTo(c.x2, c.y2); ctx.stroke();
      ctx.strokeStyle = c.dir > 0 ? 'rgba(160,245,255,0.5)' : 'rgba(255,205,150,0.5)';
      ctx.lineWidth = 2;
      var mx = (c.x1 + c.x2) / 2;
      var off = (t * 90 * c.dir) % 120;
      for (var q = -1; q <= 1; q++) {
        var ax = mx + q * 120 + off, ay = c.y1 + (c.y2 - c.y1) * (ax - c.x1) / Math.max(1, c.x2 - c.x1);
        if (ax < c.x1 || ax > c.x2) continue;
        ctx.beginPath();
        ctx.moveTo(ax - c.dir * 16, ay - 12); ctx.lineTo(ax + c.dir * 14, ay); ctx.lineTo(ax - c.dir * 16, ay + 12);
        ctx.stroke();
      }
    }
  }

  // 洞穴分支通道（背景层，避免盖住前景的水草与石块）
  if (inCave) drawBranches(ctx, w, camX, viewW);

  // 洞穴顶部垂下的水晶
  if (inCave) {
    for (var cr = 0; cr < 26; cr++) {
      var cx = 120 + cr * 165;
      if (!visible(cx, camX, viewW)) continue;
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = cr % 3 === 0 ? '#a0e6ff' : '#be96ff';
      ctx.beginPath(); ctx.arc(cx, W.BOUNDS.caveTop + 30, 46, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = cr % 3 === 0 ? 'rgba(160,230,255,0.55)' : 'rgba(190,150,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(cx - 14, W.BOUNDS.caveTop);
      ctx.lineTo(cx + 14, W.BOUNDS.caveTop);
      ctx.lineTo(cx, W.BOUNDS.caveTop + 40 + (cr % 4) * 16);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(cx - 3, W.BOUNDS.caveTop + 6, 3, 24);
    }
  }

  // 石块（可遮挡身形）：暗面、亮边与苔藓
  var rocks = inCave ? w.cave.rocks : w.rocks;
  for (var ri = 0; ri < rocks.length; ri++) {
    var rk = rocks[ri];
    if (!visible(rk.x, camX, viewW)) continue;
    ctx.fillStyle = inCave ? '#3d3766' : '#3c5a63';
    ctx.beginPath();
    ctx.moveTo(rk.x - rk.w / 2, rk.y + 6);
    ctx.lineTo(rk.x - rk.w * 0.35, rk.y - rk.h);
    ctx.lineTo(rk.x + rk.w * 0.3, rk.y - rk.h * 0.92);
    ctx.lineTo(rk.x + rk.w / 2, rk.y + 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.moveTo(rk.x + rk.w * 0.05, rk.y + 6);
    ctx.lineTo(rk.x + rk.w * 0.3, rk.y - rk.h * 0.92);
    ctx.lineTo(rk.x + rk.w / 2, rk.y + 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(rk.x - rk.w * 0.3, rk.y - rk.h * 0.8, rk.w * 0.4, 6);
    // 每块石头顶上都长青苔：条带 + 几撮苔斑
    if (!inCave) {
      ctx.fillStyle = 'rgba(86,178,120,0.42)';
      ctx.beginPath();
      ctx.moveTo(rk.x - rk.w * 0.35, rk.y - rk.h);
      ctx.quadraticCurveTo(rk.x, rk.y - rk.h - 12, rk.x + rk.w * 0.3, rk.y - rk.h * 0.92);
      ctx.lineTo(rk.x + rk.w * 0.3, rk.y - rk.h * 0.78);
      ctx.quadraticCurveTo(rk.x, rk.y - rk.h * 0.86, rk.x - rk.w * 0.35, rk.y - rk.h * 0.82);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(120,205,140,0.3)';
      for (var mo = 0; mo < 3; mo++) {
        ctx.beginPath();
        ctx.ellipse(rk.x - rk.w * 0.28 + mo * rk.w * 0.24, rk.y - rk.h * (0.86 + (mo % 2) * 0.06),
          rk.w * 0.09, rk.h * 0.07, 0, 0, 6.283);
        ctx.fill();
      }
    }
  }

  // 水草（密集区特殊着色）
  var grass = inCave ? w.cave.grass : w.grass;
  for (var gi = 0; gi < grass.length; gi++) {
    var g = grass[gi];
    if (!visible(g.x, camX, viewW, 60)) continue;
    drawGrass(ctx, g, t, inCave ? (g.tall ? 'rgba(150,235,255,0.62)' : 'rgba(130,200,255,0.5)')
      : 'rgba(78,190,140,0.65)', false);
  }
  if (!inCave) {
    for (var zi = 0; zi < w.grassZones.length; zi++) {
      var z = w.grassZones[zi];
      if (!visible(z.x + z.w / 2, camX, viewW)) continue;
      ctx.fillStyle = 'rgba(50,190,130,0.1)';
      ctx.fillRect(z.x, z.y, z.w, z.h);
      for (var zj = 0; zj < 10; zj++) {
        drawGrass(ctx, { x: z.x + 12 + zj * (z.w - 24) / 10, y: z.y + z.h,
          h: 60 + (zj % 3) * 22, phase: zj, thick: true }, t, 'rgba(70,220,150,0.8)', true);
      }
    }
  }

  // 三处传送门：游到中心即传送，无需按键
  if (!inCave) {
    for (var ei = 0; ei < w.cave.entrances.length; ei++) {
      var e = w.cave.entrances[ei];
      if (!visible(e.x, camX, viewW, 120)) continue;
      drawPortal(ctx, e.x, e.y + 10, t, e.discovered, false);
      for (var ej = 0; ej < 5; ej++) {
        drawGrass(ctx, { x: e.x - 60 + ej * 30, y: e.y + 16, h: 42 + (ej % 3) * 16,
          phase: ej, thick: true, tall: ej === 2 }, t, 'rgba(50,180,120,0.85)', true);
      }
    }
  } else {
    for (var ox = 0; ox < w.cave.entrances.length; ox++) {
      var o = w.cave.entrances[ox];
      if (!visible(o.caveX, camX, viewW, 150)) continue;
      drawPortal(ctx, o.caveX, W.BOUNDS.caveTop + 26, t, true, true);
    }
  }

  // 遗迹
  for (var rl = 0; rl < w.relics.length; rl++) {
    var r = w.relics[rl];
    if (!visible(r.x, camX, viewW)) continue;
    ctx.fillStyle = 'rgba(120,200,255,0.08)';
    ctx.beginPath(); ctx.arc(r.x, r.y, 56, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#54646f';
    ctx.fillRect(r.x - 34, r.y - 26, 68, 52);
    ctx.fillStyle = '#7b909c';
    ctx.fillRect(r.x - 34, r.y - 26, 68, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(r.x + 12, r.y - 18, 22, 44);
    ctx.fillStyle = r.opened || game.save.relics.indexOf(r.id) >= 0 ? '#8fffc4' : '#ffd76a';
    ctx.fillRect(r.x - 10, r.y - 6, 20, 20);
    ctx.fillStyle = '#e8f6ff'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('遗迹 · ' + r.file, r.x, r.y - 38);
  }

  // 洞穴水晶矿（咬 3 口）
  if (inCave) {
    for (var xc = 0; xc < w.cave.crystals.length; xc++) {
      var cr2 = w.cave.crystals[xc];
      if (cr2.broken || !visible(cr2.x, camX, viewW)) continue;
      ctx.globalAlpha = 0.13;
      ctx.fillStyle = '#8fe4ff';
      ctx.beginPath(); ctx.arc(cr2.x, cr2.y, cr2.size * 1.8, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(120,220,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(cr2.x, cr2.y - cr2.size);
      ctx.lineTo(cr2.x + cr2.size * 0.5, cr2.y);
      ctx.lineTo(cr2.x, cr2.y + cr2.size * 0.4);
      ctx.lineTo(cr2.x - cr2.size * 0.5, cr2.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(cr2.x - 6, cr2.y - cr2.size + 8, 8, cr2.size * 0.7);
      ctx.fillStyle = '#cdefff'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('水晶 ' + cr2.hits + '/3', cr2.x, cr2.y + cr2.size * 0.4 + 18);
    }
  }

  // 浮冰（开局起每分钟刷新，size 决定咬几口：3 / 5 / 10）
  if (!inCave) {
    for (var ii = 0; ii < w.ices.length; ii++) {
      var ice = w.ices[ii];
      if (!visible(ice.x, camX, viewW)) continue;
      var iy = W.waveY(w, ice.x, t) - 10;
      ctx.fillStyle = 'rgba(120,190,225,0.35)';
      ctx.fillRect(ice.x - ice.w / 2, iy, ice.w, 16);
      ctx.fillStyle = 'rgba(220,245,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(ice.x - ice.w / 2, iy);
      ctx.lineTo(ice.x - ice.w * 0.28, iy - 26);
      ctx.lineTo(ice.x + ice.w * 0.16, iy - 30);
      ctx.lineTo(ice.x + ice.w / 2, iy);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.moveTo(ice.x - ice.w * 0.28, iy - 26);
      ctx.lineTo(ice.x + ice.w * 0.16, iy - 30);
      ctx.lineTo(ice.x + ice.w * 0.05, iy - 20);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#08405c'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('冰 ' + ice.hits + '/' + ice.size, ice.x, iy - 36);
    }
    // 核辐射桶
    for (var bb = 0; bb < w.barrels.length; bb++) {
      var bar = w.barrels[bb];
      if (!visible(bar.x, camX, viewW)) continue;
      var by = W.waveY(w, bar.x, t) + 16;
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = '#d8ff5a';
      ctx.beginPath(); ctx.arc(bar.x, by, 42, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#c8e64a';
      ctx.fillRect(bar.x - 18, by - 24, 36, 48);
      ctx.fillStyle = '#2b3b00';
      ctx.fillRect(bar.x - 18, by - 10, 36, 8);
      ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('☢', bar.x, by + 4);
    }
  }

  drawSurface(ctx, v, w);
  drawParticles(ctx, v);

  // 海面掉下的饼干，以及一局一个的礼物盒
  if (!inCave) {
    for (var cki = 0; cki < w.cookies.length; cki++) {
      if (visible(w.cookies[cki].x, camX, viewW, 80)) drawCookie(ctx, w.cookies[cki], t);
    }
    if (game.gift && !game.giftDone) {
      var giftY = W.waveY(w, game.gift.x, t) - 14;
      if (visible(game.gift.x, camX, viewW, 100)) drawGift(ctx, game.gift.x, giftY, t);
    }
  }

  // 掉落肉块：红色鱼肉 + 白色条纹，大小由这条鱼的等级决定
  for (var mi = 0; mi < game.meats.length; mi++) {
    var m = game.meats[mi];
    if (!visible(m.x, camX, viewW)) continue;
    var ms = m.size || 12;
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = m.color;
    ctx.beginPath(); ctx.arc(m.x, m.y, ms * 1.7, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = m.color || '#e8504a';
    ctx.beginPath(); ctx.ellipse(m.x, m.y, ms, ms * 0.72, 0.3, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1.5, ms * 0.16);
    for (var st = -1; st <= 1; st++) {
      ctx.beginPath();
      ctx.moveTo(m.x - ms * 0.75, m.y + st * ms * 0.34);
      ctx.quadraticCurveTo(m.x, m.y + st * ms * 0.34 - ms * 0.16,
        m.x + ms * 0.75, m.y + st * ms * 0.34);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(m.x - ms * 0.3, m.y - ms * 0.3, ms * 0.16, 0, 6.283); ctx.fill();
  }
  for (var ec = 0; ec < game.expCrystals.length; ec++) {
    var e2 = game.expCrystals[ec];
    if (!visible(e2.x, camX, viewW)) continue;
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath(); ctx.arc(e2.x, e2.y, 34, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.moveTo(e2.x, e2.y - 20); ctx.lineTo(e2.x + 14, e2.y);
    ctx.lineTo(e2.x, e2.y + 20); ctx.lineTo(e2.x - 14, e2.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.arc(e2.x, e2.y, 5, 0, 6.283); ctx.fill();
  }

  // 敌鱼
  for (var fi = 0; fi < game.fishes.length; fi++) {
    var f = game.fishes[fi];
    if (!visible(f.x, camX, viewW)) continue;
    drawFish(ctx, f, false, t, false);
  }

  // 玩家：水草同位置会遮蔽模型
  var cover = W.grassCover(w, p.x, p.y, inCave);
  drawFish(ctx, p, true, t, cover.weak && !cover.dense);
  if (p.onIce) {
    ctx.fillStyle = '#cdefff'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('浮冰上 · 隐身', p.x, p.y + 52);
  }
  if (game.time < p.luredUntil) {
    ctx.fillStyle = '#ffd76a'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('被灯影吸引 · 无法操控', p.x, p.y + 52);
  }

  // 正面交锋：两鱼中点脉动的张力环，明确"就在这里对咬"
  for (var di = 0; di < game.fishes.length; di++) {
    var df = game.fishes[di];
    if (!df.target || df.hp <= 0) continue;
    var ddx = df.x - p.x, ddy = df.y - p.y;
    if (ddx * ddx + ddy * ddy > 270 * 270) continue;
    var dxm = (df.x + p.x) / 2, dym = (df.y + p.y) / 2;
    var pulse = 0.5 + Math.sin(t * 5 + di) * 0.5;
    ctx.strokeStyle = 'rgba(255,235,180,' + (0.10 + pulse * 0.14) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(dxm, dym, 19 + pulse * 9, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,200,' + (0.3 + pulse * 0.35) + ')';
    ctx.beginPath(); ctx.arc(dxm, dym, 3, 0, 6.283); ctx.fill();
  }

  // 技能云 / 特效
  for (var cl = 0; cl < game.clouds.length; cl++) {
    var c2 = game.clouds[cl];
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = c2.color;
    ctx.beginPath(); ctx.arc(c2.x, c2.y, c2.r, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (var xi = 0; xi < game.fx.length; xi++) {
    var fx = game.fx[xi];
    if (fx.type === 'text') {
      ctx.globalAlpha = clamp(fx.t / fx.max, 0, 1);
      ctx.fillStyle = fx.color; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(fx.text, fx.x, fx.y - (fx.max - fx.t) * 34);
      ctx.globalAlpha = 1;
    } else if (fx.type === 'particle') {
      ctx.globalAlpha = clamp(fx.t / fx.max, 0, 1);
      ctx.fillStyle = fx.color;
      ctx.beginPath(); ctx.arc(fx.x + fx.vx * (fx.max - fx.t), fx.y + fx.vy * (fx.max - fx.t), 3, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (fx.type === 'clash') {
      // 咬合冲击：扩散白环 + 放射水花 + 中心闪光
      var k = 1 - fx.t / fx.max;
      ctx.globalAlpha = clamp(1 - k, 0, 1);
      ctx.strokeStyle = fx.color || '#ffe6b0';
      ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(fx.x, fx.y, 12 + k * 58, 0, 6.283); ctx.stroke();
      ctx.lineWidth = 2;
      for (var rj = 0; rj < 8; rj++) {
        var ra = rj * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(fx.x + Math.cos(ra) * (16 + k * 20), fx.y + Math.sin(ra) * (16 + k * 20));
        ctx.lineTo(fx.x + Math.cos(ra) * (30 + k * 46), fx.y + Math.sin(ra) * (30 + k * 46));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * (1 - k)) + ')';
      ctx.beginPath(); ctx.arc(fx.x, fx.y, 14 * (1 - k) + 3, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (fx.type === 'tellRing') {
      var tk = 1 - fx.t / fx.max;
      ctx.strokeStyle = 'rgba(255,110,90,' + (0.25 + tk * 0.5) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(fx.x, fx.y, 70 * (1 - tk) + 18, 0, 6.283); ctx.stroke();
    } else if (fx.type === 'beam') {
      ctx.fillStyle = 'rgba(120,220,255,0.55)';
      ctx.fillRect(fx.dir > 0 ? fx.x : fx.x - fx.len, fx.y - 26, fx.len, 52);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(fx.dir > 0 ? fx.x : fx.x - fx.len, fx.y - 8, fx.len, 16);
    }
  }

  // 昼夜暗色罩 + 边缘暗角（水下纵深）
  if (night && !inCave) {
    ctx.fillStyle = 'rgba(2,8,26,0.34)';
    ctx.fillRect(camX, camY, viewW, viewH);
  }
  var mx2 = camX + viewW / 2, my2 = camY + viewH / 2;
  var vg = ctx.createRadialGradient(mx2, my2, viewH * 0.34, mx2, my2, viewW * 0.68);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, inCave ? 'rgba(2,3,16,0.55)' : (night ? 'rgba(1,10,26,0.45)' : 'rgba(4,26,48,0.26)'));
  ctx.fillStyle = vg;
  ctx.fillRect(camX, camY, viewW, viewH);
}

module.exports = { draw: draw, preload: preload, setImages: setImages,
  hasSprite: hasSprite, spritePath: spritePath, spriteIds: SPRITE_IDS,
  setBackdrop: setBackdrop, backdropPath: backdropPath };
