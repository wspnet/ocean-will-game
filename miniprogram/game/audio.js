// game/audio.js
// 《海的意志》水下音效系统：全部用 WebAudio 程序化合成，零音频资源文件。
// 设计原则：干净（只用正弦/三角波）、简单（短包络、五声音阶）、好听（全部经过水下低通 + 极轻的环境层）。
// 任何能力缺失或异常都静默降级，绝不影响游戏逻辑。

var CTX = null, master = null, wet = null, noiseBuf = null;
var ready = false, muted = false, ambienceOn = false, caveMode = false, awakened = false;
var lastAt = {}, voices = 0;
var ambTimer = null, swellTimer = null, ambNodes = [];
var MUTE_KEY = 'hai_mute_v1';
var MASTER_VOL = 0.32;

// 五声音阶（C D E G A）：任意组合都不会出现刺耳的不和谐音程
var N = {
  C3: 130.81, G3: 196.00, A3: 220.00, C4: 261.63, D4: 293.66,
  E4: 329.63, G4: 392.00, A4: 440.00, C5: 523.25, D5: 587.33,
  E5: 659.25, G5: 783.99, A5: 880.00, C6: 1046.50, E6: 1318.51
};
var MELODY = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6];
var melodyIdx = 0;

// 同类音效最小间隔，避免长按连咬时叠成噪音
var GAP = {
  bite: 0.10, hit: 0.07, eat: 0.055, hurt: 0.30, icehit: 0.08,
  jump: 0.20, ui: 0.05, deny: 0.20, land: 0.30, kill: 0.12,
  tell: 0.35, lunge: 0.20, clash: 0.14, guard: 0.12,
  parry: 0.25, interrupt: 0.20, stagger: 0.25
};

function now() { return CTX ? CTX.currentTime : 0; }

function makeNoise(ctx) {
  try {
    var sr = ctx.sampleRate || 44100;
    var buf = ctx.createBuffer(1, Math.floor(sr * 2), sr);
    var d = buf.getChannelData(0);
    var last = 0;
    for (var i = 0; i < d.length; i++) {
      // 粉噪近似：比白噪柔和，更像水流
      last = (last + (Math.random() * 2 - 1) * 0.12) * 0.985;
      d[i] = last;
    }
    return buf;
  } catch (e) { return null; }
}

function init() {
  if (ready) return true;
  try {
    if (typeof wx === 'undefined' || !wx.createWebAudioContext) return false;
    CTX = wx.createWebAudioContext();
    if (!CTX || !CTX.createGain || !CTX.createOscillator) { CTX = null; return false; }
    master = CTX.createGain();
    master.gain.value = 0.0001;
    master.connect(CTX.destination);
    // 水下低通：所有音效都变柔、变闷，这是"海底听感"的关键
    wet = CTX.createBiquadFilter();
    wet.type = 'lowpass';
    wet.frequency.value = 3000;
    wet.Q.value = 0.4;
    wet.connect(master);
    noiseBuf = makeNoise(CTX);
    try { muted = wx.getStorageSync(MUTE_KEY) === '1'; } catch (e) {}
    ready = true;
    return true;
  } catch (e) { CTX = null; return false; }
}

// 小程序 WebAudio 必须在用户手势里唤醒；首个音效触发时自动完成
function wake() {
  if (awakened || !ready) return;
  awakened = true;
  try { if (CTX.state === 'suspended' && CTX.resume) CTX.resume(); } catch (e) {}
  try {
    master.gain.cancelScheduledValues(now());
    master.gain.linearRampToValueAtTime(muted ? 0.0001 : MASTER_VOL, now() + 0.12);
  } catch (e) {}
}
function resume() { if (init()) wake(); }

function isMuted() { return muted; }
function setMuted(v) {
  muted = !!v;
  try { wx.setStorageSync(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
  if (ready) {
    try {
      master.gain.cancelScheduledValues(now());
      master.gain.linearRampToValueAtTime(muted ? 0.0001 : MASTER_VOL, now() + 0.08);
    } catch (e) {}
  }
}

// ---------- 基础发声单元 ----------
function tone(o) {
  if (!ready || muted || voices > 26) return;
  try {
    var t0 = now() + (o.delay || 0);
    var dur = o.dur || 0.2;
    var osc = CTX.createOscillator();
    var g = CTX.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(24, o.f2), t0 + dur);
    var peak = o.vol || 0.08;
    var atk = o.attack || 0.008;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(atk, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(wet);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
    voices++;
    // 用定时器兜底回收，不依赖 onended（部分小程序基础库不触发）
    setTimeout(function () {
      voices = Math.max(0, voices - 1);
      try { osc.disconnect(); g.disconnect(); } catch (e) {}
    }, (dur + (o.delay || 0) + 0.12) * 1000);
  } catch (e) {}
}

function noise(o) {
  if (!ready || muted || !noiseBuf || voices > 26) return;
  try {
    var t0 = now() + (o.delay || 0);
    var dur = o.dur || 0.12;
    var src = CTX.createBufferSource(); src.buffer = noiseBuf;
    var bp = CTX.createBiquadFilter();
    bp.type = o.type || 'bandpass';
    bp.frequency.value = o.freq || 900;
    bp.Q.value = o.q || 1.1;
    var g = CTX.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.04, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp); bp.connect(g); g.connect(wet);
    src.start(t0, Math.random() * 1.2); src.stop(t0 + dur + 0.02);
    voices++;
    setTimeout(function () {
      voices = Math.max(0, voices - 1);
      try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (e) {}
    }, (dur + (o.delay || 0) + 0.12) * 1000);
  } catch (e) {}
}

// 一颗干净的小铃音（正弦 + 一点二次泛音），主要旋律单元
function bell(f, dur, vol, delay) {
  tone({ f: f, dur: dur || 0.24, vol: vol || 0.075, delay: delay || 0 });
  tone({ f: f * 2, dur: (dur || 0.24) * 0.55, vol: (vol || 0.075) * 0.22, delay: delay || 0 });
}
function arp(notes, step, dur, vol) {
  for (var i = 0; i < notes.length; i++) bell(notes[i], dur, vol, i * step);
}

// ---------- 音效表 ----------
var SFX = {
  // 咬合：低沉短促的"噗"，像水下张嘴闭嘴
  bite: function () {
    tone({ f: 155, f2: 88, dur: 0.11, vol: 0.055, type: 'sine' });
    noise({ freq: 340, q: 0.8, dur: 0.08, vol: 0.032 });
  },
  // 咬中鱼：柔和的撞击
  hit: function () {
    tone({ f: 210, f2: 150, dur: 0.10, vol: 0.085, type: 'triangle' });
    noise({ freq: 620, q: 1.0, dur: 0.055, vol: 0.028 });
  },
  // 吃一块肉：五声音阶递进，连吃会形成一小段旋律
  eat: function () {
    bell(MELODY[melodyIdx % MELODY.length], 0.20, 0.062);
    melodyIdx++;
  },
  // 吃完一条鱼的全部肉：三音上行，干净利落
  exp: function () { arp([N.C5, N.E5, N.G5], 0.072, 0.26, 0.068); },
  // 升级：五音上行 + 一颗长尾音
  levelup: function () {
    arp([N.C5, N.D5, N.E5, N.G5, N.A5], 0.082, 0.30, 0.078);
    tone({ f: N.C6, dur: 0.85, vol: 0.045, delay: 0.42, attack: 0.05 });
  },
  // 水晶：玻璃质感的双音
  crystal: function () {
    bell(N.G5, 0.55, 0.07);
    bell(N.C6, 0.62, 0.055, 0.075);
    tone({ f: N.E6, dur: 0.7, vol: 0.022, delay: 0.14, attack: 0.03 });
  },
  icehit: function () { bell(N.A5, 0.11, 0.045); noise({ freq: 2400, q: 1.6, dur: 0.06, vol: 0.022 }); },
  icebreak: function () {
    noise({ freq: 2600, q: 1.2, dur: 0.19, vol: 0.055 });
    arp([N.E5, N.A5, N.C6], 0.045, 0.24, 0.055);
  },
  // 技能：柔和上滑的水流 whoosh + 一颗确认音
  skill: function () {
    tone({ f: 280, f2: 760, dur: 0.28, vol: 0.055, attack: 0.04 });
    noise({ freq: 1150, q: 0.7, dur: 0.24, vol: 0.032 });
    bell(N.E5, 0.30, 0.055, 0.10);
  },
  // 跳跃 / 出水：一簇小水花
  jump: function () {
    noise({ freq: 1500, q: 0.9, dur: 0.14, vol: 0.045 });
    tone({ f: 380, f2: 720, dur: 0.15, vol: 0.05 });
  },
  land: function () { bell(N.G5, 0.16, 0.045); noise({ freq: 800, q: 1.0, dur: 0.09, vol: 0.024 }); },
  // 受伤：低沉但不刺耳
  hurt: function () {
    tone({ f: 175, f2: 112, dur: 0.20, vol: 0.10, type: 'triangle' });
    noise({ freq: 300, q: 0.7, dur: 0.10, vol: 0.03 });
  },
  heal: function () { arp([N.C5, N.E5, N.G5], 0.10, 0.48, 0.06); },
  gene: function () { bell(N.C5, 0.32, 0.07); bell(N.G5, 0.44, 0.06, 0.10); },
  kill: function () { tone({ f: 240, f2: 150, dur: 0.15, vol: 0.055, type: 'triangle' }); bell(N.G5, 0.20, 0.045, 0.05); },
  discover: function () { arp([N.E5, N.A5], 0.11, 0.42, 0.065); },
  relic: function () { bell(N.E5, 0.55, 0.07); bell(N.A5, 0.65, 0.058, 0.13); },
  unlock: function () { arp([N.C5, N.E5, N.G5, N.C6], 0.085, 0.34, 0.07); },
  zoneCave: function () {
    tone({ f: N.C4, dur: 1.5, vol: 0.06, attack: 0.30 });
    tone({ f: N.G4, dur: 1.6, vol: 0.04, attack: 0.45, delay: 0.10 });
    bell(N.E5, 0.8, 0.035, 0.25);
  },
  zoneSea: function () { tone({ f: N.E5, f2: N.A5, dur: 0.65, vol: 0.06, attack: 0.06 }); },
  boss: function () {
    tone({ f: 58, f2: 42, dur: 1.8, vol: 0.13, attack: 0.35 });
    tone({ f: 87, f2: 70, dur: 1.7, vol: 0.055, attack: 0.40 });
    noise({ freq: 220, q: 0.6, dur: 1.4, vol: 0.03 });
  },
  bosskill: function () { arp([N.C5, N.E5, N.G5, N.C6, N.E6], 0.10, 0.6, 0.085); },
  gameover: function () { arp([N.A4, N.G4, N.E4, N.C4], 0.17, 0.60, 0.065); },
  deny: function () { tone({ f: N.A3, dur: 0.12, vol: 0.05, type: 'triangle' }); },
  // ---- 正面交锋：可读的攻防节奏 ----
  tell: function () {   // 敌鱼蓄力：低鸣缓缓上滑，配合红圈预警
    tone({ f: 170, f2: 330, dur: 0.42, vol: 0.048, attack: 0.10, type: 'triangle' });
    tone({ f: N.A3, dur: 0.45, vol: 0.026, attack: 0.12 });
  },
  lunge: function () {  // 突进的水声
    noise({ freq: 950, q: 0.6, dur: 0.20, vol: 0.045 });
    tone({ f: 320, f2: 150, dur: 0.18, vol: 0.04 });
  },
  clash: function () {  // 两鱼咬合的撞击
    tone({ f: 190, f2: 95, dur: 0.18, vol: 0.10, type: 'triangle' });
    noise({ freq: 700, q: 0.9, dur: 0.10, vol: 0.038 });
  },
  guard: function () {  // 挡下：干净的一记双铃
    bell(N.A5, 0.22, 0.062);
    tone({ f: N.E4, dur: 0.22, vol: 0.05, type: 'triangle' });
  },
  parry: function () {  // 完美弹反：清亮上行
    arp([N.E5, N.G5, N.C6], 0.055, 0.34, 0.075);
    noise({ freq: 2200, q: 1.4, dur: 0.09, vol: 0.028 });
  },
  interrupt: function () { // 打断蓄力
    tone({ f: N.G5, f2: N.D5, dur: 0.24, vol: 0.062 });
    noise({ freq: 1400, q: 1.1, dur: 0.08, vol: 0.03 });
  },
  stagger: function () {   // 架势崩溃、露出破绽
    tone({ f: 240, f2: 110, dur: 0.36, vol: 0.075, type: 'triangle' });
    bell(N.G5, 0.30, 0.045, 0.06);
  },
  ui: function () { bell(N.E5, 0.10, 0.032); }
};

function play(name) {
  if (!ready) return;
  wake();
  if (muted || !SFX[name]) return;
  var t = now();
  var gap = GAP[name] || 0;
  if (gap && lastAt[name] && t - lastAt[name] < gap) return;
  lastAt[name] = t;
  try { SFX[name](); } catch (e) {}
}

// ---------- 环境层：深海低鸣 + 气泡 / 水滴 + 远处波浪 ----------
function ambBubble() {
  // 经典气泡音色：正弦快速上滑，极轻
  tone({ f: 250 + Math.random() * 170, f2: 680 + Math.random() * 320, dur: 0.10, vol: 0.024 });
}
function ambDrop() {
  // 洞穴水滴：清亮、带一点回响感（两次触发）
  bell(caveMode ? N.E6 : N.A5, 0.30, 0.022);
}
function ambSwell() {
  // 海面波浪缓慢拍打：低频起伏 + 一层极轻的水声
  tone({ f: 70, f2: 50, dur: 1.9, vol: caveMode ? 0.022 : 0.05, attack: 0.55 });
  if (!caveMode) noise({ freq: 420, q: 0.6, dur: 1.3, vol: 0.016 });
}
function ambTick() {
  if (!ambienceOn || muted) return;
  var r = Math.random();
  if (caveMode) {
    if (r < 0.55) ambDrop();
    else if (r < 0.8) ambBubble();
  } else {
    if (r < 0.62) ambBubble();
    else if (r < 0.78) { ambBubble(); setTimeout(ambBubble, 150); }
  }
}

function startAmbience() {
  if (!init() || ambienceOn) return;
  wake();
  ambienceOn = true;
  melodyIdx = 0;
  try {
    // 持续的低频水流噪声 + 缓慢 LFO 呼吸
    var src = CTX.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    var lp = CTX.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 170; lp.Q.value = 0.5;
    var g = CTX.createGain(); g.gain.value = 0.0001;
    src.connect(lp); lp.connect(g); g.connect(master);
    g.gain.linearRampToValueAtTime(0.075, now() + 2.2);
    src.start();

    var lfo = CTX.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.075;
    var lg = CTX.createGain(); lg.gain.value = 0.028;
    lfo.connect(lg); lg.connect(g.gain); lfo.start();

    // 一层极远的水声（带通），让环境不空
    var src2 = CTX.createBufferSource();
    src2.buffer = noiseBuf; src2.loop = true;
    var bp = CTX.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.7;
    var g2 = CTX.createGain(); g2.gain.value = 0.0001;
    src2.connect(bp); bp.connect(g2); g2.connect(master);
    g2.gain.linearRampToValueAtTime(0.02, now() + 2.5);
    src2.start();

    ambNodes = [src, lfo, src2, g, g2, lp, bp, lg];
  } catch (e) {}
  if (ambTimer) clearInterval(ambTimer);
  if (swellTimer) clearInterval(swellTimer);
  ambTimer = setInterval(ambTick, 2600);
  swellTimer = setInterval(ambSwell, 7200);
  setTimeout(ambTick, 900);
}

function stopAmbience() {
  if (!ambienceOn) return;
  ambienceOn = false;
  if (ambTimer) { clearInterval(ambTimer); ambTimer = null; }
  if (swellTimer) { clearInterval(swellTimer); swellTimer = null; }
  for (var i = 0; i < ambNodes.length; i++) {
    try {
      if (ambNodes[i].gain) ambNodes[i].gain.linearRampToValueAtTime(0.0001, now() + 0.5);
      if (ambNodes[i].stop) ambNodes[i].stop(now() + 0.6);
      ambNodes[i].disconnect();
    } catch (e) {}
  }
  ambNodes = [];
}

function setCave(v) {
  caveMode = !!v;
  if (!ready) return;
  try {
    // 洞穴里水声更闷、更空，外海更开阔
    var lp = null;
    for (var i = 0; i < ambNodes.length; i++) if (ambNodes[i].type === 'lowpass') lp = ambNodes[i];
    if (lp) lp.frequency.linearRampToValueAtTime(caveMode ? 105 : 170, now() + 0.6);
    if (wet) wet.frequency.linearRampToValueAtTime(caveMode ? 2400 : 3000, now() + 0.6);
  } catch (e) {}
}

module.exports = {
  init: init, resume: resume, play: play,
  startAmbience: startAmbience, stopAmbience: stopAmbience, setCave: setCave,
  isMuted: isMuted, setMuted: setMuted
};
