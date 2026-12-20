// 《海的意志》核心逻辑：玩家、敌鱼 AI、战斗、技能、成长、世界交互
var D = require('./data.js');
var W = require('./world.js');
var S = require('./save.js');
var R = require('./render.js');

var PLAYER_DMG = 1.8;   // 吞噬者加成：主角在同等级下能稳定压制环境鱼
var ENEMY_DMG = 0.4;   // 环境鱼对玩家的伤害系数，保证单局可成长
// ---- 正面交锋参数 ----
var DUEL_GAP = 158;    // 对峙站位：两条鱼嘴对嘴、中间留出可见空隙
var BODY_GAP = 96;     // 玩家与敌鱼最小中心距（硬分离，绝不重叠）
var FISH_GAP = 76;     // 敌鱼彼此最小中心距
var BITE_REACH = 205;  // 玩家咬合有效距离
var WINDUP = 0.62;     // 敌鱼攻击前摇（可读的预警时间）
var BLESSING = 0.01;   // 海的祝福：每秒回复最大血量的 1%（遮蔽中翻倍）
var COOKIE_EXP = 100;  // 饼干经验
var FISH_GROW = 0.3;   // 其他鱼升级所需经验系数
var MINUTE = 60;       // 每分钟类事件的统一周期
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
function rnd(a, b) { return a + Math.random() * (b - a); }

function Game(opts) {
  this.canvas = opts.canvas;
  this.ctx = opts.ctx;
  this.screenW = opts.screenW;
  this.screenH = opts.screenH;
  this.dpr = opts.dpr || 1;
  this.emit = opts.emit || function () {};
  this.save = opts.save;
  this.world = W.createWorld(Math.floor(Math.random() * 100000) + 1);
  this.stick = { x: 0, y: 0 };
  this.running = false;
  this.paused = false;
  this.over = false;
  this.time = 0;
  this.lastTs = 0;
  this.zone = 'sea';
  this.dayTime = 0;          // 一个昼夜 120 秒
  this.fishes = [];
  this.meats = [];
  this.expCrystals = [];
  this.clouds = [];
  this.fx = [];
  this.kills = 0;
  this.geneGain = 0;
  this.iceTimer = MINUTE;      // 开局起每分钟一块浮冰
  this.barrelTimer = 18;
  this.cookieTimer = 8;        // 海面掉饼干
  this.minuteFishTimer = MINUTE; // 每分钟刷一只同级鱼
  this.portalCd = 0;
  this.giftDone = false;
  this.gift = null;
  this.spawnTimer = 0;
  this.hudTimer = 0;
  this.boss = null;
  this.items = { heal: opts.items && opts.items.heal ? opts.items.heal : 0,
    exp: opts.items && opts.items.exp ? opts.items.exp : 0 };
  var fish = D.fishById(opts.fishId || 'F01');
  this.player = {
    x: 900, y: 700, vx: 0, vy: 0, facing: 1,
    level: 0, exp: 0, expNeed: D.expNeed(1),
    fish: fish, hp: 1, maxHp: 1, atk: 1, def: 1, speed: 1,
    biteCd: 0, skillCd: 0, hitCount: 0, onIce: false,
    shellUntil: 0, luredUntil: 0, flyingUntil: 0,
    poison: null, clampUntil: 0, invuln: 0, lastHitBy: null,
    biteWindup: 0, mouthUntil: 0, combo: 0
  };
  this.recalc();
  this.player.hp = this.player.maxHp;
  this.lastFishSpawn = 0;
  // 一局一个的礼物盒：开局就漂在海面，咬一口给 1 基因点
  this.gift = { x: 620 + Math.random() * (W.BOUNDS.w - 1240), y: 0 };
  this._frame = this._frame.bind(this);
}

Game.prototype.recalc = function () {
  var p = this.player, s = this.save;
  var l = D.lambda(p.level);
  p.atk = p.fish.atk * l * (1 + s.stats.atk / 100);
  p.maxHp = p.fish.hp * l * (1 + s.stats.hp / 100);
  p.def = p.fish.def * l * (1 + s.stats.def / 100) + (this.time < p.shellUntil ? 5 : 0);
  p.speed = 215 * (1 + s.stats.speed / 100) *
    (p.fish.skill && p.fish.skill.effect === 'nightSpeed' && this.isNight() ? 2 : 1);
};

Game.prototype.isNight = function () {
  return (this.dayTime % 120) >= 78;
};

Game.prototype.start = function () {
  this.running = true;
  for (var i = 0; i < 8; i++) this.spawnFish(true);
  var self = this;
  var loop = function (ts) {
    if (!self.running) return;
    self._frame(ts);
    if (self.canvas && self.canvas.requestAnimationFrame) self.canvas.requestAnimationFrame(loop);
    else setTimeout(function () { loop(Date.now()); }, 16);
  };
  if (this.canvas && this.canvas.requestAnimationFrame) this.canvas.requestAnimationFrame(loop);
  else setTimeout(function () { loop(Date.now()); }, 16);
};

Game.prototype.stop = function () { this.running = false; };
Game.prototype.pause = function () { this.paused = true; };
Game.prototype.resume = function () { this.paused = false; this.lastTs = 0; };
Game.prototype.setStick = function (x, y) { this.stick.x = x; this.stick.y = y; };

Game.prototype._frame = function (ts) {
  if (!this.running || this.paused || this.over) return;
  var dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 0.016;
  this.lastTs = ts;
  this.time += dt;
  this.dayTime += dt;
  this.world.time = this.time;
  this.update(dt);
  R.draw(this.ctx, this);
  this.hudTimer += dt;
  if (this.hudTimer > 0.2) { this.hudTimer = 0; this.emit('hud', this.getHud()); }
};

Game.prototype.getHud = function () {
  var p = this.player;
  var sk = p.fish.skill;
  return {
    level: p.level, exp: Math.floor(p.exp), expNeed: p.expNeed,
    hp: Math.max(0, Math.floor(p.hp)), maxHp: Math.floor(p.maxHp),
    atk: Math.floor(p.atk), def: Math.floor(p.def),
    gene: this.save.gene, gem: this.save.gem,
    fishName: p.fish.name, skillName: sk ? sk.name : '—',
    skillKind: sk ? sk.kind : 'passive',
    skillCd: Math.ceil(p.skillCd), cdMax: D.ACTIVE_CD,
    night: this.isNight(), zone: this.zone === 'cave' ? '水晶洞穴' : '外海',
    kills: this.kills, time: Math.floor(this.time),
    relics: this.save.relics.length, ice: this.world.ices.length,
    boss: !!this.boss, onIce: p.onIce,
    combo: p.combo || 0
  };
};

Game.prototype.toast = function (text, color) { this.emit('toast', { text: text, color: color || '#9fe6ff' }); };
Game.prototype.sfx = function (name) { this.emit('sfx', { name: name }); };

// ---------- 生成 ----------
Game.prototype.spawnFish = function (initial, timed) {
  if (this.fishes.length > 26) return;
  var r = Math.random();
  var fishDef, level, tier = 'common';
  var inCave = this.zone === 'cave';
  // 洞穴内等级 > 100 刷新超凡鱼类
  if (inCave && this.player.level > 100 && r < 0.3) {
    fishDef = D.APEX[Math.floor(Math.random() * D.APEX.length)];
    tier = 'apex';
  } else if (!inCave && this.player.level > 100 && r < 0.05) {
    fishDef = D.APEX[Math.floor(Math.random() * D.APEX.length)];
    tier = 'apex';
  } else {
    fishDef = D.FISH[Math.floor(Math.random() * D.FISH.length)];
  }
  // 每分钟事件刷出的鱼：等级与玩家相同，落在地图随机位置
  level = timed ? clamp(this.player.level, 1, D.LEVEL_CAP)
    : clamp(this.player.level + Math.floor(rnd(-1, 3)), 1, D.LEVEL_CAP);
  var l = D.lambda(level);
  var maxHp = fishDef.hp * l * (tier === 'apex' ? 1.4 : 1);
  var f = {
    id: 'e' + (this.time.toFixed(3)) + Math.random().toString(36).slice(2, 6),
    def: fishDef, tier: tier, level: level,
    x: timed ? rnd(120, W.BOUNDS.w - 120) : clamp(this.player.x + rnd(-850, 850), 120, W.BOUNDS.w - 120),
    y: inCave ? rnd(W.BOUNDS.caveTop + 120, W.BOUNDS.caveBottom - 90) : rnd(W.BOUNDS.surface + 90, W.BOUNDS.floor - 90),
    vx: 0, vy: 0, facing: 1, maxHp: maxHp, hp: maxHp,
    atk: fishDef.atk * l * (tier === 'apex' ? 1.2 : 1),
    defVal: fishDef.def * l,
    target: null, loseT: 0, biteCd: rnd(0, 1), blindUntil: 0,
    lureTo: null, lureUntil: 0, clampedUntil: 0, clampTick: 0,
    poison: null, knockUntil: 0, wanderT: 0, wander: { x: 0, y: 0 },
    windupT: 0, lungeUntil: 0, staggerUntil: 0, stance: 0,
    growExp: 0, prey: null, mouthUntil: 0,
    slot: Math.floor(Math.random() * 5), duelSide: Math.random() < 0.5 ? -1 : 1
  };
  if (initial) {
    f.x = clamp(this.player.x + rnd(-900, 900), 100, W.BOUNDS.w - 100);
    f.y = clamp(this.player.y + rnd(-500, 500), W.BOUNDS.surface + 80, W.BOUNDS.floor - 80);
  }
  // 不在玩家身上刷鱼：留出可见的对峙距离（定时随机刷不受此限制）
  if (!timed && Math.abs(f.x - this.player.x) < 200 && Math.abs(f.y - this.player.y) < 180) {
    f.x = clamp(this.player.x + (Math.random() < 0.5 ? -1 : 1) * rnd(240, 420), 100, W.BOUNDS.w - 100);
  }
  this.fishes.push(f);
};

Game.prototype.spawnBoss = function () {
  if (this.boss || this.save.relics.length < 3 || this.player.level < 100) return;
  var t = D.TITAN;
  var l = D.lambda(this.player.level);
  var b = {
    id: 'boss', def: t, tier: 'titan', level: D.LEVEL_CAP,
    x: this.player.x + 700, y: W.BOUNDS.floor - 220,
    vx: 0, vy: 0, facing: -1,
    maxHp: t.hp * (1 + l * 0.15), hp: t.hp * (1 + l * 0.15),
    atk: t.atk, defVal: t.def,
    target: null, loseT: 0, biteCd: 1, blindUntil: 0, lureTo: null, lureUntil: 0,
    clampedUntil: 0, clampTick: 0, poison: null, knockUntil: 0,
    wanderT: 0, wander: { x: 0, y: 0 }, beamCd: 6,
    windupT: 0, lungeUntil: 0, staggerUntil: 0, stance: 0, slot: 2, duelSide: -1
  };
  this.fishes.push(b);
  this.boss = b;
  this.sfx('boss');
  this.emit('boss', { name: '核能巨兽', atk: 300, hp: 2500, def: 100 });
  this.toast('三个遗迹已集齐 · 泰坦「核能巨兽」苏醒', '#ffd24a');
};

// ---------- 输入动作 ----------
Game.prototype.action = function (name) {
  if (this.paused || this.over || !this.running) return;
  if (name === 'bite') this.bite();
  else if (name === 'skill') this.useSkill();
  else if (name === 'heal') this.useHeal();
};

// 张嘴动画：所有咬合（玩家咬、敌鱼蓄力、鱼咬鱼）共用
Game.prototype.openMouth = function (u, dur) {
  u.mouthUntil = this.time + (dur || 0.3);
};

// ---------- 传送门：游到中心自动传送，无需任何按键 ----------
Game.prototype.teleportToCave = function (e) {
  this.zone = 'cave';
  e.discovered = true;
  this.player.x = e.caveX;
  this.player.y = W.BOUNDS.caveTop + 240;
  this.player.vx = 0; this.player.vy = 0;
  this.portalCd = 1.6;
  this.sfx('zoneCave');
  this.emit('zone', { zone: 'cave', name: '水晶洞穴' });
  this.toast('传送至水晶洞穴 · 水晶咬 3 口掉落经验水晶', '#a8e9ff');
};

Game.prototype.teleportToSea = function (e) {
  this.zone = 'sea';
  this.player.x = e.x;
  this.player.y = W.BOUNDS.floor - 140;
  this.player.vx = 0; this.player.vy = 0;
  this.portalCd = 1.6;
  this.sfx('zoneSea');
  this.emit('zone', { zone: 'sea', name: '外海' });
};

Game.prototype.updatePortal = function (dt) {
  this.portalCd = Math.max(0, this.portalCd - dt);
  var p = this.player, w = this.world;
  if (this.zone === 'sea') {
    var e = W.entranceNear(w, p.x, p.y);
    if (e && this.portalCd <= 0) { this.teleportToCave(e); return; }
    for (var i = 0; i < w.cave.entrances.length; i++) {
      var en = w.cave.entrances[i];
      if (Math.abs(p.x - en.x) < 190 && Math.abs(p.y - en.y) < 100 && !en.discovered) {
        en.discovered = true;
        this.sfx('discover');
        this.emit('cavefound', { count: w.cave.entrances.filter(function (x) { return x.discovered; }).length });
        this.toast('发现传送门 · 游到中心即可传送', '#8fffc4');
      }
    }
  } else if (this.portalCd <= 0) {
    var e2 = W.caveExitNear(w, p.x, p.y);
    if (e2) this.teleportToSea(e2);
  }
};

Game.prototype.useHeal = function () {
  if (this.items.heal <= 0) { this.toast('没有深海血瓶'); return; }
  this.items.heal -= 1;
  this.player.hp = this.player.maxHp;
  this.sfx('heal');
  this.toast('回复全部血量', '#8fffc4');
};

// ---------- 战斗 ----------
Game.prototype.damage = function (atk, defVal) {
  return Math.max(1, atk * (1 - defVal / (defVal + 120)));
};

Game.prototype.bite = function () {
  var p = this.player;
  if (p.biteCd > 0 || p.biteWindup > 0 || p.clampUntil > this.time) return;
  p.biteCd = 0.52;
  p.biteWindup = 0.13;   // 张嘴前摇：出招看得见
  p.hitCount += 1;
  this.openMouth(p, 0.3);
  this.sfx('bite');
};

// 前摇结束后才结算：只与正前方、交锋距离内最近的一条鱼交手
Game.prototype.resolveBite = function () {
  var p = this.player;
  this.openMouth(p, 0.26);
  var best = null, bd = 1e9, hitAny = false;
  for (var i = 0; i < this.fishes.length; i++) {
    var f = this.fishes[i];
    if (f.hp <= 0) continue;
    var dx = f.x - p.x, dy = f.y - p.y;
    if (dx * p.facing < 24) continue;                    // 必须正面交锋
    if (Math.abs(dx) > BITE_REACH || Math.abs(dy) > 92) continue;
    var dd = Math.abs(dx) + Math.abs(dy) * 0.6;
    if (dd < bd) { bd = dd; best = f; }
  }
  if (best) {
    var staggered = this.time < best.staggerUntil;
    var interrupting = best.windupT > 0;
    var third = p.fish.skill && p.fish.skill.effect === 'thirdHit' && p.hitCount % 3 === 0;
    var bonus = third ? 20 * D.lambda(p.level) : 0;
    var dmg = this.damage((p.atk + bonus) * PLAYER_DMG, best.defVal);
    if (staggered) dmg *= 2.2;         // 破绽追击
    else if (interrupting) dmg *= 1.6; // 抢在蓄力时打断
    if (interrupting) {
      best.windupT = 0; best.lungeUntil = 0;
      best.biteCd = Math.max(best.biteCd, 1.0);
    }
    this.hurtFish(best, dmg, 'player');
    this.sfx(staggered ? 'parry' : 'hit');
    if (staggered) this.floatText(best.x, best.y - 46, '破绽追击 ×2.2', '#ffe08a');
    else if (interrupting) {
      this.floatText(best.x, best.y - 46, '打断蓄力 ×1.6', '#9fe6ff');
      this.sfx('interrupt');
    }
    if (third) this.floatText(best.x, best.y - 30, '爆伤', '#ffd76a');
    if (best.hp > 0) {
      best.stance = (best.stance || 0) + 36;
      if (best.stance >= 100) {
        best.stance = 0; best.staggerUntil = this.time + 1.1;
        best.windupT = 0; best.lungeUntil = 0;
        this.floatText(best.x, best.y - 62, '架势崩溃 · 破绽!', '#ffd76a');
        this.sfx('stagger');
      }
    }
    var mx = (p.x + best.x) / 2, my = (p.y + best.y) / 2;
    this.fx.push({ x: mx, y: my, t: 0.32, max: 0.32, type: 'clash', color: '#ffe6b0' });
    this.burst(mx, my, '#fff0c8', 7);
    this.shake = 5;
    if (best.hp > 0) { best.vx = p.facing * 420; best.knockUntil = this.time + 0.32; }
    p.vx -= p.facing * 70;
    hitAny = true;
    if (p.fish.skill && p.fish.skill.effect === 'venomBody') this.applyPoison(best, 50 * D.lambda(p.level), 10);
    if (p.fish.skill && p.fish.skill.effect === 'knockFar') {
      best.vx = p.facing * 900; best.knockUntil = this.time + 0.55;
    }
  }

  // 海面礼物盒：咬一口得 1 基因点，一局仅一个（优先于浮冰，避免被抢咬合）
  if (!hitAny && this.zone === 'sea' && this.gift && !this.giftDone) {
    var gx = this.gift.x, gy = W.waveY(this.world, gx, this.time) - 14;
    if (Math.abs(gx - p.x) < 110 && Math.abs(gy - p.y) < 110) {
      this.giftDone = true; this.gift = null;
      S.addGene(this.save, 1); this.geneGain += 1;
      this.sfx('gene');
      this.toast('礼物盒 · 基因点 +1', '#ffe08a');
      this.burst(gx, gy, '#ffe08a', 16);
      hitAny = true;
    }
  }

  // 浮冰：size 决定需要咬几口
  var ice = W.iceAt(this.world, p.x + p.facing * 50, p.y - 10);
  if (!hitAny && ice && this.zone === 'sea') {
    ice.hits -= 1;
    this.sfx(ice.hits <= 0 ? 'icebreak' : 'icehit');
    this.floatText(ice.x, W.waveY(this.world, ice.x, this.time) - 50, '浮冰 ' + ice.hits + '/' + ice.size, '#cdefff');
    if (ice.hits <= 0) {
      ice.alive = false;
      this.toast('浮冰破碎', '#cdefff');
      this.burst(ice.x, W.waveY(this.world, ice.x, this.time), '#dff6ff', 12);
    }
    hitAny = true;
  }

  // 洞穴水晶：咬三口碎，掉落经验水晶
  if (!hitAny && this.zone === 'cave') {
    var cs = this.world.cave.crystals;
    for (var c = 0; c < cs.length; c++) {
      var cr = cs[c];
      if (cr.broken) continue;
      if (Math.abs(cr.x - p.x) < 90 && Math.abs(cr.y - p.y) < 90) {
        cr.hits -= 1;
        this.sfx(cr.hits <= 0 ? 'crystal' : 'icehit');
        this.floatText(cr.x, cr.y - 40, '水晶 ' + (3 - cr.hits) + '/3', '#9fe6ff');
        if (cr.hits <= 0) {
          cr.broken = true; cr.respawn = this.time + 40;
          this.expCrystals.push({ x: cr.x, y: cr.y + 20, bob: Math.random() * 6.28 });
          this.toast('经验水晶掉落 · 吃掉必定升 1 级', '#ffe08a');
        }
        hitAny = true; break;
      }
    }
  }

  // 核辐射桶：咬掉吃掉 +1 基因点
  if (!hitAny && this.zone === 'sea') {
    for (var b = 0; b < this.world.barrels.length; b++) {
      var bar = this.world.barrels[b];
      if (!bar.alive) continue;
      if (Math.abs(bar.x - p.x) < 100 && Math.abs(p.y - W.waveY(this.world, bar.x, this.time)) < 110) {
        bar.hits -= 1;
        if (bar.hits <= 0) {
          bar.alive = false;
          this.sfx('gene');
          S.addGene(this.save, 1); this.geneGain += 1;
          this.toast('吞下核辐射桶 · 基因点 +1', '#b6ff7a');
          this.burst(bar.x, p.y, '#b6ff7a', 14);
        }
        hitAny = true; break;
      }
    }
  }

  // 遗迹文件
  if (!hitAny) {
    for (var ri = 0; ri < this.world.relics.length; ri++) {
      var rl = this.world.relics[ri];
      if (rl.opened || this.save.relics.indexOf(rl.id) >= 0) continue;
      if (Math.abs(rl.x - p.x) < 110 && Math.abs(rl.y - p.y) < 110) {
        rl.opened = true;
        this.sfx('relic');
        S.readRelic(this.save, rl.id);
        this.emit('relic', { name: rl.name, file: rl.file, value: rl.value, label: rl.label });
        if (this.save.relics.length >= 3) this.spawnBoss();
        hitAny = true; break;
      }
    }
  }
};

Game.prototype.hurtFish = function (f, dmg, source) {
  f.hp -= dmg;
  this.floatText(f.x, f.y - 24, '-' + Math.floor(dmg), source === 'player' ? '#ffe08a' : '#ff9a9a');
  // 水母被主动攻击时攻击者照样中毒
  if (source === 'player' && f.def && f.def.skill && f.def.skill.effect === 'venomBody') {
    this.applyPoison(this.player, 50 * D.lambda(f.level) * 0.1, 10); // 环境水母反噬按 20% 结算，避免低等级局被毒秒杀
    this.toast('剧毒之体反噬', '#d8a8ff');
  }
  // 海胆反甲：返还普攻与技能的一半伤害
  if (source === 'player' && f.def && f.def.skill && f.def.skill.effect === 'thorns') {
    this.hurtPlayer(dmg * 0.5, f, true);
  }
  if (f.hp <= 0) this.killFish(f, source === 'player');
};

Game.prototype.hurtPlayer = function (dmg, attacker, noThorns) {
  var p = this.player;
  if (p.invuln > this.time || this.over) return;
  var soft = p.level < 5 ? 0.6 : 1; // 低等级新手保护
  var real = this.damage(dmg * ENEMY_DMG * soft, p.def);
  p.hp -= real;
  this.sfx('hurt');
  p.invuln = this.time + 0.4; // 受击保护，避免被鱼群瞬间集火
  p.lastHitBy = attacker || null;
  this.floatText(p.x, p.y - 34, '-' + Math.floor(real), '#ff7b7b');
  if (attacker && !noThorns && p.fish.skill && p.fish.skill.effect === 'thorns') {
    attacker.hp -= real * 0.5;
    this.floatText(attacker.x, attacker.y - 20, '反甲', '#9fe6ff');
    if (attacker.hp <= 0) this.killFish(attacker, true);
  }
  if (attacker && p.fish.skill && p.fish.skill.effect === 'venomBody') {
    this.applyPoison(attacker, 50 * D.lambda(p.level), 10);
  }
  if (p.hp <= 0) this.gameOver('被其他鱼类咬死');
};

Game.prototype.applyPoison = function (unit, dps, dur) {
  unit.poison = { dps: dps, until: this.time + dur }; // 再触发刷新时间，不叠加
};

Game.prototype.killFish = function (f, byPlayer) {
  var idx = this.fishes.indexOf(f);
  if (idx >= 0) this.fishes.splice(idx, 1);
  if (f.id === 'boss') {
    this.boss = null;
    this.toast('泰坦「核能巨兽」被击败 · 深海之王', '#ffd24a');
    S.addGene(this.save, 5); this.geneGain += 5;
    this.emit('bosskill', {});
  }
  var grp = { left: 4, exp: 0 };
  var tasty = f.def && f.def.skill && f.def.skill.effect === 'tastyMeat';
  // 这条鱼的「全部经验」化成肉：升到当前等级累计所需经验
  var exp = D.expNeed(Math.max(1, f.level)) * (tasty ? 2 : 1) * (f.tier === 'apex' ? 3 : 1);
  grp.exp = exp;
  var meatSize = 9 + Math.min(30, f.level * 0.2); // 肉大小由这条鱼的等级决定
  for (var i = 0; i < 4; i++) {
    this.meats.push({ x: f.x + rnd(-30, 30), y: f.y + rnd(-25, 25),
      vx: rnd(-50, 50), vy: rnd(-40, 10), group: grp, life: 30,
      value: exp / 4, size: meatSize, color: '#e8504a' });
  }
  this.burst(f.x, f.y, f.def.color || '#ff9a86', 10);
  this.sfx(f.id === 'boss' ? 'bosskill' : 'kill');
  if (byPlayer) {
    this.kills += 1;
    var res = S.addKill(this.save, f.def.id);
    if (res.unlocked) this.emit('unlock', { name: res.unlocked.name });
    if (f.tier === 'apex') { S.addGene(this.save, 1); this.geneGain += 1; this.toast('超凡鱼类击杀 · 基因点 +1', '#b6ff7a'); }
  }
};

// ---------- 其他生物成长与互咬 ----------
Game.prototype.fishEat = function (f, value) {
  f.hp = Math.min(f.maxHp, f.hp + value);       // 吃肉 / 饼干回血
  f.growExp = (f.growExp || 0) + value;
  var need = D.expNeed(Math.min(D.LEVEL_CAP, f.level + 1)) * FISH_GROW;
  if (f.growExp >= need && f.level < D.LEVEL_CAP) this.levelUpFish(f, 1);
};

Game.prototype.levelUpFish = function (f, n) {
  f.level = Math.min(D.LEVEL_CAP, f.level + n);
  var l = D.lambda(f.level), oldMax = f.maxHp;
  f.maxHp = f.def.hp * l * (f.tier === 'apex' ? 1.4 : 1);
  f.atk = f.def.atk * l * (f.tier === 'apex' ? 1.2 : 1);
  f.defVal = f.def.def * l;
  f.hp = Math.min(f.maxHp, f.hp + (f.maxHp - oldMax) + f.maxHp * 0.25);
  f.growExp = 0;
  this.burst(f.x, f.y, '#ffe08a', 6);
};

Game.prototype.fishBiteFish = function (f, prey) {
  f.biteCd = 1.4;
  this.openMouth(f, 0.34);      // 鱼咬其他鱼的张嘴动画
  f.facing = prey.x > f.x ? 1 : -1;
  var dmg = this.damage(f.atk * 0.6, prey.defVal);
  prey.hp -= dmg;
  this.floatText(prey.x, prey.y - 22, '-' + Math.floor(dmg), '#ffb4a0');
  this.burst((f.x + prey.x) / 2, (f.y + prey.y) / 2, '#fff0c8', 4);
  if (prey.hp <= 0) this.killFish(prey, false);
};

// 用快照遍历，避免击杀掉肉时 splice 打乱主 AI 循环
Game.prototype.updateFishCombat = function () {
  var list = this.fishes.slice();
  for (var i = 0; i < list.length; i++) {
    var f = list[i];
    if (f.hp <= 0 || this.fishes.indexOf(f) < 0) continue;
    var prey = f.prey;
    if (!prey || prey.hp <= 0 || this.fishes.indexOf(prey) < 0) continue;
    if (dist(f, prey) < 105 && f.biteCd <= 0) this.fishBiteFish(f, prey);
  }
};

// ---------- 技能 ----------
Game.prototype.useSkill = function () {
  var p = this.player;
  var sk = p.fish.skill;
  if (!sk || sk.kind !== 'active') { this.toast('当前鱼类只有被动技能'); return; }
  if (p.skillCd > 0) { this.sfx('deny'); this.toast('技能冷却中 ' + Math.ceil(p.skillCd) + 's'); return; }
  p.skillCd = D.ACTIVE_CD;
  this.sfx('skill');
  var e = sk.effect;
  var i, f;
  if (e === 'skyDash') {
    p.y = W.waveY(this.world, p.x, this.time) - 40;
    p.vy = -260; p.flyingUntil = this.time + 3;
    p.vx = p.facing * 620; p.invuln = this.time + 3;
    this.toast('飞速暴起 · 飞起 3 秒', '#8fe3c8');
  } else if (e === 'blinkForward') {
    p.x = clamp(p.x + p.facing * 560, 40, W.BOUNDS.w - 40);
    this.burst(p.x, p.y, '#ffb27d', 12);
  } else if (e === 'clearTargets') {
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i];
      if (dist(f, p) < 360) { f.target = null; f.blindUntil = this.time + 3.5; }
    }
    this.clouds.push({ x: p.x, y: p.y, r: 360, until: this.time + 1, color: '#ff8b72' });
    this.toast('微笑万千 · 范围内敌鱼丧失目标', '#ff8b72');
  } else if (e === 'shellGuard') {
    p.shellUntil = this.time + 5; this.recalc();
    this.toast('闭壳 · 5 秒防御 +5', '#e7c58b');
  } else if (e === 'inkCloud') {
    this.clouds.push({ x: p.x, y: p.y, r: 300, until: this.time + 4, color: '#2b1a4d' });
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i];
      if (dist(f, p) < 300) { f.target = null; f.blindUntil = this.time + 4; }
    }
    this.toast('墨水升起 · 敌鱼丧失目标', '#c49bff');
  } else if (e === 'grapple') {
    var best = null, bd = 9999;
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i]; var d = dist(f, p);
      if (d < 420 && d < bd) { bd = d; best = f; }
    }
    if (best) {
      best.x = p.x + p.facing * 70; best.y = p.y; best.vx = 0; best.vy = 0;
      this.hurtFish(best, this.damage(p.atk * 1.6 * PLAYER_DMG, best.defVal), 'player');
      this.toast('大卫弹射 · 猎物拉到嘴边', '#ff9f68');
    }
  } else if (e === 'clamp') {
    var t = null, td = 9999;
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i]; var dd = dist(f, p);
      if (dd < 180 && dd < td) { td = dd; t = f; }
    }
    if (t) { t.clampedUntil = this.time + 8; t.clampTick = this.time; this.toast('死咬到底 · 持续 8 秒', '#f2d38a'); }
  } else if (e === 'lampLure') {
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i];
      if (dist(f, p) < 520) { f.lureTo = { x: p.x, y: p.y }; f.lureUntil = this.time + 3; }
    }
    this.clouds.push({ x: p.x, y: p.y, r: 520, until: this.time + 3, color: '#ffd76a' });
    this.toast('灯影群与 · 周围鱼不受控制地游来', '#ffd76a');
  } else if (e === 'beam') {
    this.fx.push({ x: p.x, y: p.y, t: 0.6, type: 'beam', dir: p.facing, len: 700 });
    for (i = 0; i < this.fishes.length; i++) {
      f = this.fishes[i];
      if (Math.abs(f.y - p.y) < 70 && (f.x - p.x) * p.facing > 0 && (f.x - p.x) * p.facing < 700) {
        this.hurtFish(f, this.damage(p.atk * 2.5 * PLAYER_DMG, f.defVal), 'player');
      }
    }
    this.toast('粒子吐息', '#ffd24a');
  }
};

// ---------- 成长 ----------
Game.prototype.addExp = function (n) {
  var p = this.player;
  var mul = (1 + this.save.stats.expRate / 100) * (this.items.exp > 0 ? 1.5 : 1);
  p.exp += n * mul;
  while (p.exp >= p.expNeed && p.level < D.LEVEL_CAP) this.levelUp(1);
  if (p.level >= D.LEVEL_CAP) p.exp = Math.min(p.exp, p.expNeed);
};

Game.prototype.levelUp = function (n) {
  var p = this.player;
  p.level = Math.min(D.LEVEL_CAP, p.level + n);
  p.exp = 0;
  p.expNeed = D.expNeed(Math.min(D.LEVEL_CAP + 1, p.level + 1));
  this.recalc();
  p.hp = p.maxHp;
  this.burst(p.x, p.y, '#ffe08a', 20);
  this.sfx('levelup');
  this.emit('levelup', { level: p.level });
  W.growWorld(this.world, p.level);   // 海洋与洞穴随等级变大
  if (p.level === 100) this.toast('100 级 · 洞穴开始刷新超凡鱼类', '#ff9ad0');
  if (p.level > 100 && this.save.relics.length >= 3) this.spawnBoss();
};

// ---------- 主更新 ----------
Game.prototype.update = function (dt) {
  var p = this.player;
  var w = this.world;
  p.biteCd = Math.max(0, p.biteCd - dt);
  p.skillCd = Math.max(0, p.skillCd - dt);
  this.recalc();

  // 昼夜、毒、状态
  if (p.poison) {
    if (this.time < p.poison.until) { p.hp -= p.poison.dps * dt; if (p.hp <= 0) this.gameOver('毒素侵染'); }
    else p.poison = null;
  }
  if (p.shellUntil && this.time >= p.shellUntil) p.shellUntil = 0;

  if (p.biteWindup > 0) {
    p.biteWindup -= dt;
    if (p.biteWindup <= 0) { p.biteWindup = 0; this.resolveBite(); }
  }
  this.updatePlayer(dt);
  this.updateFishes(dt);
  this.updateFishCombat();
  this.updatePickups(dt);
  this.updateWorld(dt);
  this.separate();   // 放在最后：本帧新刷出的鱼也要立刻分开，绝不重叠
  this.updateFx(dt);

  // 海的祝福：每秒回 1% 最大血量，水草 / 石块中翻倍
  var cover = this.playerCover();
  p.hp = Math.min(p.maxHp, p.hp + p.maxHp * BLESSING * (cover ? 2 : 1) * dt);
  this.updatePortal(dt);
};

Game.prototype.updatePlayer = function (dt) {
  var p = this.player, w = this.world;
  var inCave = this.zone === 'cave';
  var minY = inCave ? W.BOUNDS.caveTop + 40 : W.waveY(w, p.x, this.time) + 26;
  var maxY = inCave ? W.BOUNDS.caveBottom - 34 : W.BOUNDS.floor - 26;
  var lured = this.time < p.luredUntil;
  var sx = lured ? 0 : this.stick.x;
  var sy = lured ? 0 : this.stick.y;
  if (sx !== 0) p.facing = sx > 0 ? 1 : -1;

  var cur = inCave ? null : W.currentAt(w, p.x, p.y);
  var speed = p.speed * (p.onIce ? 0.35 : 1);
  var tvx = sx * speed + (cur ? cur.vx : 0);
  var tvy = sy * speed + (cur ? cur.vy : 0);
  p.vx += (tvx - p.vx) * Math.min(1, dt * 7);
  p.vy += (tvy - p.vy) * Math.min(1, dt * 7);
  if (p.vy < -60 || p.onIce === false) {
    // 跳跃冲量 / 轻微重力，保证能从水面跳上浮冰
    if (p.vy < 0) p.vy += 420 * dt;
  }
  if (this.time < p.flyingUntil) { p.vy = -90; }
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  // 浮冰落脚：落在冰面时进入 onIce，可躲避追击
  if (!inCave && p.vy >= 0) {
    var ice = W.iceAt(w, p.x, p.y - 24);
    if (ice) {
      var iy = W.waveY(w, ice.x, this.time) - 12;
      if (p.y > iy - 70 && p.y < iy + 10 && !p.onIce) {
        p.onIce = true; p.y = iy - 26; p.vy = 0;
        this.sfx('land');
        this.toast('跳上浮冰 · 敌鱼无法锁定你', '#cdefff');
      }
    }
  } else if (p.onIce && this.stick.y < -0.2) { p.onIce = false; }

  p.x = clamp(p.x, 30, w.bounds.w - 30);
  p.y = clamp(p.y, minY, maxY);
  if (p.y >= maxY && p.vy > 0) p.vy = 0;
};

// 水草 / 大石块遮蔽：既是隐身，也是回血翻倍的判定
Game.prototype.playerCover = function () {
  var p = this.player, w = this.world, inCave = this.zone === 'cave';
  var g = W.grassCover(w, p.x, p.y, inCave);
  if (g.weak || g.dense) return true;
  var rocks = inCave ? w.cave.rocks : w.rocks;
  for (var i = 0; i < rocks.length; i++) {
    var rk = rocks[i];
    if (Math.abs(p.x - rk.x) < rk.w * 0.5 + 26 &&
        p.y > rk.y - rk.h - 20 && p.y < rk.y + 26) return true;
  }
  return false;
};

Game.prototype.playerStealth = function () {
  return this.player.onIce || this.time < this.player.flyingUntil || this.playerCover();
};

Game.prototype.updateFishes = function (dt) {
  var p = this.player, w = this.world;
  var inCave = this.zone === 'cave';
  var stealth = this.playerStealth();
  for (var i = 0; i < this.fishes.length; i++) {
    var f = this.fishes[i];
    if (f.hp <= 0) continue;
    f.biteCd -= dt;
    if (f.poison) {
      if (this.time < f.poison.until) { f.hp -= f.poison.dps * dt; if (f.hp <= 0) { this.killFish(f, true); i--; continue; } }
      else f.poison = null;
    }
    if (f.clampedUntil > this.time) {
      if (this.time - f.clampTick >= 1) {
        f.clampTick = this.time; f.hp -= 100;
        this.floatText(f.x, f.y - 30, '-100', '#f2d38a');
        if (f.hp <= 0) { this.killFish(f, true); i--; continue; }
      }
      f.vx = 0; f.vy = 0;
      continue;
    }

    var d = dist(f, p);
    // 敌意规则：周围有等级不高于自己的其他生物时先互相争斗，落单才会攻击玩家；
    // 绝不主动攻击比自己更高等级的目标。
    var prey = null, pd = 360;
    for (var pi = 0; pi < this.fishes.length; pi++) {
      var o = this.fishes[pi];
      if (o === f || o.hp <= 0 || o.level > f.level) continue;
      var od = dist(f, o);
      if (od < pd) { pd = od; prey = o; }
    }
    f.prey = prey;

    var canSee = d < 380 && !stealth && !prey && p.level <= f.level && this.time > f.blindUntil;
    if (canSee && !inCave) canSee = !W.rockBetween(w, f.x, f.y, p.x, p.y, false);
    for (var c = 0; c < this.clouds.length; c++) {
      var cl = this.clouds[c];
      if (cl.color === '#2b1a4d' && dist(f, cl) < cl.r * 0.7) canSee = false;
    }
    if (stealth) { f.target = null; f.loseT = 0; }   // 进入水草 / 石头立刻失去攻击目标
    else if (canSee) { f.target = p; f.loseT = 0; }
    else if (f.target) {
      f.loseT += dt;
      if (f.loseT > 3 || d > 700) f.target = null; // 丢失攻击目标
    }

    var tx = 0, ty = 0, sp = 105 + D.lambda(f.level) * 0.35;
    if (this.time < f.staggerUntil) {
      // 破绽僵直：只能顺着惯性飘，取消一切攻势
      f.windupT = 0; f.lungeUntil = 0;
      f.vx *= (1 - Math.min(1, dt * 5)); f.vy *= (1 - Math.min(1, dt * 5));
      f.facing = p.x > f.x ? 1 : -1;
      f.x = clamp(f.x + f.vx * dt, 30, w.bounds.w - 30);
      f.y = clamp(f.y + f.vy * dt,
        inCave ? W.BOUNDS.caveTop + 45 : W.waveY(w, f.x, this.time) + 30,
        inCave ? W.BOUNDS.caveBottom - 40 : W.BOUNDS.floor - 30);
      continue;
    }
    if (f.lureTo && this.time < f.lureUntil) {
      tx = f.lureTo.x; ty = f.lureTo.y; sp = 190; f.facing = tx > f.x ? 1 : -1;
    } else if (prey) {
      // 追猎其他鱼：不锁玩家，靠近后由 updateFishCombat 结算张嘴撕咬
      tx = prey.x; ty = prey.y; sp = 158;
      f.facing = prey.x > f.x ? 1 : -1;
      f.target = null; f.loseT = 0;
    } else if (f.target) {
      var dp = this.duelTarget(f);
      tx = dp.x; ty = dp.y;
      sp = f.tier === 'titan' ? 175 : 168;
      // 还在背后/侧面时加速绕行，尽快进入正面交锋
      if ((f.x - p.x) * p.facing < 40) sp *= 1.45;
      f.facing = p.x > f.x ? 1 : -1; // 始终与玩家对脸
    } else {
      f.wanderT -= dt;
      if (f.wanderT <= 0) {
        f.wanderT = rnd(1.4, 3.4);
        f.wander = { x: clamp(f.x + rnd(-320, 320), 60, w.bounds.w - 60), y: clamp(f.y + rnd(-220, 220),
          inCave ? W.BOUNDS.caveTop + 80 : W.BOUNDS.surface + 80,
          inCave ? W.BOUNDS.caveBottom - 70 : W.BOUNDS.floor - 70) };
      }
      tx = f.wander.x; ty = f.wander.y;
      if (Math.abs(tx - f.x) > 8) f.facing = tx > f.x ? 1 : -1;
    }

    // 攻击状态机：前摇（可读预警）→ 突进 → 中点结算
    if (this.time < f.lungeUntil) {
      tx = p.x; ty = p.y; sp = 470;
      f.facing = p.x > f.x ? 1 : -1;
    } else if (f.windupT > 0) {
      f.windupT -= dt;
      tx = f.x + (f.x - p.x) * 0.06;  // 后仰蓄力，拉开一点距离
      ty = f.y + (f.y - p.y) * 0.06;
      sp = 55;
      f.facing = p.x > f.x ? 1 : -1;
      if (f.windupT <= 0) {
        f.lungeUntil = this.time + 0.42;
        this.sfx('lunge');
      }
    } else if (f.target && f.biteCd <= 0 && this.time > f.blindUntil &&
      (f.x - p.x) * p.facing > 40 && d < DUEL_GAP + 110 &&
      Math.abs(f.x - (p.x + p.facing * DUEL_GAP)) < 105) {
      f.windupT = WINDUP;
      f.biteCd = f.tier === 'titan' ? 2.4 : 2.0;
      this.openMouth(f, WINDUP + 0.24);
      this.sfx('tell');
      this.fx.push({ x: f.x, y: f.y, t: WINDUP, max: WINDUP, type: 'tellRing' });
    }

    var dx = tx - f.x, dy = ty - f.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var goalX = (f.target || prey || (f.lureTo && this.time < f.lureUntil)) ? sp : sp * 0.62;
    var cur = inCave ? null : W.currentAt(w, f.x, f.y);
    // 已锁定的鱼减弱洋流影响，保证正面交锋站位不被水流冲散
    var cf = (f.target || prey) ? 0.25 : 0.6;
    var vx = dx / len * goalX + (cur ? cur.vx * cf : 0);
    var vy = dy / len * goalX + (cur ? cur.vy * cf : 0);
    if (this.time < f.knockUntil) vx = f.vx;
    f.vx += (vx - f.vx) * Math.min(1, dt * 5);
    f.vy += (vy - f.vy) * Math.min(1, dt * 5);
    f.x = clamp(f.x + f.vx * dt, 30, w.bounds.w - 30);
    f.y = clamp(f.y + f.vy * dt,
      inCave ? W.BOUNDS.caveTop + 45 : W.waveY(w, f.x, this.time) + 30,
      inCave ? W.BOUNDS.caveBottom - 40 : W.BOUNDS.floor - 30);

    // 突进到交锋距离就结算，不再贴脸重叠
    if (this.time < f.lungeUntil && d < BODY_GAP + 34) {
      f.lungeUntil = 0;
      this.clash(f);
    }
    if (f.tier === 'titan') {
      f.beamCd -= dt;
      if (f.beamCd <= 0 && f.target && d < 560) {
        f.beamCd = 6.5;
        this.fx.push({ x: f.x, y: f.y, t: 0.8, type: 'beam', dir: f.facing, len: 900 });
        if (Math.abs(p.y - f.y) < 80 && (p.x - f.x) * f.facing > 0) this.hurtPlayer(16000, f);
      }
    }
  }
};

// ---------- 正面交锋：对峙站位、硬分离、攻防结算 ----------
// 敌鱼锁定后不冲玩家中心，而是绕到玩家正面的对峙位，与玩家面对面
Game.prototype.duelTarget = function (f) {
  var p = this.player;
  var lane = 16 + f.slot * 13;   // 通道窄一些，两条鱼基本在同一水平线嘴对嘴
  var tx = p.x + p.facing * DUEL_GAP;
  var ty = p.y + f.duelSide * lane;
  // 还在玩家背后时先走侧上方绕行，避免穿过玩家身体
  if ((f.x - p.x) * p.facing < 0 && Math.abs(f.x - p.x) < 260) {
    ty = p.y + f.duelSide * (125 + f.slot * 12);
  }
  return { x: tx, y: ty };
};

// 硬分离：任何情况下两条鱼都不重叠
Game.prototype.separate = function () {
  var p = this.player, w = this.world, fs = this.fishes;
  var i, j, f, g, dx, dy, d, ux, uy, push, inCave = this.zone === 'cave';
  for (i = 0; i < fs.length; i++) {
    f = fs[i];
    if (f.hp <= 0) continue;
    dx = f.x - p.x; dy = f.y - p.y;
    d = Math.sqrt(dx * dx + dy * dy) || 0.001;
    var min = BODY_GAP + (f.tier === 'titan' ? 26 : 0);
    if (d < min) {
      push = min - d; ux = dx / d; uy = dy / d;
      f.x += ux * push * 0.72; f.y += uy * push * 0.72;
      p.x -= ux * push * 0.28; p.y -= uy * push * 0.28;
    }
  }
  for (i = 0; i < fs.length; i++) {
    for (j = i + 1; j < fs.length; j++) {
      f = fs[i]; g = fs[j];
      if (f.hp <= 0 || g.hp <= 0) continue;
      dx = g.x - f.x; dy = g.y - f.y;
      d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      if (d < FISH_GAP) {
        var q = (FISH_GAP - d) * 0.5; ux = dx / d; uy = dy / d;
        f.x -= ux * q; f.y -= uy * q;
        g.x += ux * q; g.y += uy * q;
      }
    }
  }
  p.x = clamp(p.x, 30, w.bounds.w - 30);
  p.y = clamp(p.y,
    inCave ? W.BOUNDS.caveTop + 40 : W.waveY(w, p.x, this.time) + 26,
    inCave ? W.BOUNDS.caveBottom - 34 : W.BOUNDS.floor - 26);
  for (i = 0; i < fs.length; i++) {
    f = fs[i];
    f.x = clamp(f.x, 30, w.bounds.w - 30);
    f.y = clamp(f.y,
      inCave ? W.BOUNDS.caveTop + 45 : W.waveY(w, f.x, this.time) + 30,
      inCave ? W.BOUNDS.caveBottom - 40 : W.BOUNDS.floor - 30);
  }
  // 二次校正：玩家贴着海面/海底被边界拉回时，只把鱼单向推开，保证绝不重叠
  for (i = 0; i < fs.length; i++) {
    f = fs[i];
    if (f.hp <= 0) continue;
    dx = f.x - p.x; dy = f.y - p.y;
    d = Math.sqrt(dx * dx + dy * dy) || 0.001;
    var min2 = BODY_GAP + (f.tier === 'titan' ? 26 : 0);
    if (d < min2) {
      var q2 = min2 - d;
      f.x += dx / d * q2; f.y += dy / d * q2;
    }
    f.x = clamp(f.x, 30, w.bounds.w - 30);
    f.y = clamp(f.y,
      inCave ? W.BOUNDS.caveTop + 45 : W.waveY(w, f.x, this.time) + 30,
      inCave ? W.BOUNDS.caveBottom - 40 : W.BOUNDS.floor - 30);
  }
};

// 一次咬合在两鱼中点结算：防御是属性面板数值，不再有格挡技能
Game.prototype.clash = function (f) {
  var p = this.player;
  var mx = (f.x + p.x) / 2, my = (f.y + p.y) / 2;
  this.fx.push({ x: mx, y: my, t: 0.38, max: 0.38, type: 'clash', color: '#ffb4a0' });
  this.burst(mx, my, '#ffd9c0', 8);
  this.shake = 6;
  f.biteCd = f.tier === 'titan' ? 1.5 : 1.35;
  this.openMouth(f, 0.3);
  this.sfx('clash');
  this.hurtPlayer(f.atk, f);
  p.vx += ((f.x - p.x) > 0 ? -1 : 1) * 150;
};

Game.prototype.updatePickups = function (dt) {
  var p = this.player, w = this.world;
  var i, j, m, f;
  // 肉块：吃满一条鱼的全部肉才拿到全部经验；吃肉回等同经验的血量，其他生物也会抢
  for (i = this.meats.length - 1; i >= 0; i--) {
    m = this.meats[i];
    m.life -= dt;
    m.vx *= (1 - dt * 2); m.vy += 22 * dt;
    m.x += m.vx * dt; m.y += m.vy * dt;
    if (m.life <= 0) { this.meats.splice(i, 1); continue; }
    var reach = 44 + (m.size || 10) * 0.5;
    var value = m.value || m.group.exp / 4;
    if (dist(m, p) < reach) {
      this.meats.splice(i, 1);
      m.group.left -= 1;
      this.burst(m.x, m.y, m.color, 4);
      this.sfx('eat');
      p.hp = Math.min(p.maxHp, p.hp + value);
      if (m.group.left <= 0) {
        this.sfx('exp');
        this.addExp(m.group.exp);
        this.floatText(p.x, p.y - 46, '+' + Math.floor(m.group.exp) + ' 经验', '#9fe6ff');
      }
      continue;
    }
    for (j = 0; j < this.fishes.length; j++) {
      f = this.fishes[j];
      if (f.hp > 0 && dist(m, f) < reach) {
        this.meats.splice(i, 1);
        m.group.left -= 1;
        this.fishEat(f, value);
        break;
      }
    }
  }
  // 海面掉下的饼干：+100 经验并回血；其他生物也能吃来升级
  for (i = w.cookies.length - 1; i >= 0; i--) {
    var ck = w.cookies[i];
    ck.y += ck.vy * dt;
    if (ck.y > W.BOUNDS.surface + 620) ck.vy = 0;
    if (dist(ck, p) < 50) {
      w.cookies.splice(i, 1);
      this.addExp(COOKIE_EXP);
      p.hp = Math.min(p.maxHp, p.hp + COOKIE_EXP);
      this.sfx('exp');
      this.floatText(p.x, p.y - 44, '+100 经验', '#ffd9a0');
      this.burst(ck.x, ck.y, '#ffd9a0', 8);
      continue;
    }
    for (j = 0; j < this.fishes.length; j++) {
      f = this.fishes[j];
      if (f.hp > 0 && dist(ck, f) < 50) {
        w.cookies.splice(i, 1);
        this.fishEat(f, COOKIE_EXP);
        this.burst(ck.x, ck.y, '#ffd9a0', 5);
        break;
      }
    }
  }
  // 经验水晶：只有玩家能吃，吃掉必定升 1 级
  for (i = this.expCrystals.length - 1; i >= 0; i--) {
    var ec = this.expCrystals[i];
    if (dist(ec, p) < 62) {
      this.expCrystals.splice(i, 1);
      this.levelUp(1);
      this.sfx('crystal');
      this.toast('经验水晶 · 必定升 1 级', '#ffe08a');
      this.burst(ec.x, ec.y, '#ffe08a', 18);
    }
  }
};

Game.prototype.updateWorld = function (dt) {
  var w = this.world, p = this.player;
  this.iceTimer -= dt; this.barrelTimer -= dt; this.spawnTimer -= dt;
  this.cookieTimer -= dt; this.minuteFishTimer -= dt;
  if (this.iceTimer <= 0) {
    this.iceTimer = MINUTE;                 // 开局起每分钟一块浮冰
    W.spawnIce(w);
  }
  if (this.cookieTimer <= 0) {
    this.cookieTimer = 12;                  // 海面持续掉饼干
    W.spawnCookie(w);
  }
  if (this.minuteFishTimer <= 0) {
    this.minuteFishTimer = MINUTE;          // 每分钟一只与玩家同级的随机鱼，落在随机位置
    this.spawnFish(false, true);
  }
  if (this.barrelTimer <= 0) {
    this.barrelTimer = rnd(22, 36);
    W.spawnBarrel(w);
  }
  if (this.spawnTimer <= 0) {
    this.spawnTimer = 2.4;
    if (this.fishes.length < (this.zone === 'cave' ? 14 : 20)) this.spawnFish(false);
  }
  for (var i = w.ices.length - 1; i >= 0; i--) if (!w.ices[i].alive) w.ices.splice(i, 1);
  for (var b = w.barrels.length - 1; b >= 0; b--) if (!w.barrels[b].alive) w.barrels.splice(b, 1);
  // 洞穴水晶刷新（一个洞穴最多 3 处经验水晶）
  for (var c = 0; c < w.cave.crystals.length; c++) {
    var cr = w.cave.crystals[c];
    if (cr.broken && this.time > cr.respawn) { cr.broken = false; cr.hits = 3; }
  }
};

Game.prototype.updateFx = function (dt) {
  var i;
  this.shake = Math.max(0, (this.shake || 0) - dt * 30);
  for (i = this.fx.length - 1; i >= 0; i--) { this.fx[i].t -= dt; if (this.fx[i].t <= 0) this.fx.splice(i, 1); }
  for (i = this.clouds.length - 1; i >= 0; i--) if (this.time > this.clouds[i].until) this.clouds.splice(i, 1);
};

Game.prototype.floatText = function (x, y, text, color) {
  this.fx.push({ x: x, y: y, t: 0.9, type: 'text', text: text, color: color, max: 0.9 });
};
Game.prototype.burst = function (x, y, color, n) {
  for (var i = 0; i < n; i++) {
    this.fx.push({ x: x, y: y, vx: rnd(-160, 160), vy: rnd(-160, 60),
      t: rnd(0.3, 0.8), max: 0.8, type: 'particle', color: color });
  }
};

Game.prototype.gameOver = function (reason) {
  if (this.over) return;
  this.over = true;
  this.running = false;
  this.sfx('gameover');
  S.finishGame(this.save, this.player.level, this.kills);
  this.emit('gameover', { reason: reason, level: this.player.level, kills: this.kills,
    gene: this.geneGain, relics: this.save.relics.length, time: Math.floor(this.time) });
};

module.exports = { createGame: function (opts) { return new Game(opts); } };
