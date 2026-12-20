var D = require('../../game/data.js');
var S = require('../../game/save.js');
var E = require('../../game/engine.js');
var A = require('../../game/audio.js');
var R = require('../../game/render.js');

var PANEL_TITLES = {
  stats: '属性面板', shop: '深海商店', fish: '鱼类图鉴 / 选择',
  guide: '玩法说明', relic: '遗迹文件', pause: '暂停', over: '本局结算'
};

var GUIDE = [
  { t: '基础操作', d: '左下摇杆移动；右下「咬」长按连咬，「技」释放技能（主动技能统一冷却 10 秒），「瓶」用血瓶。防御是属性面板里的数值，不是技能。' },
  { t: '海的祝福', d: '玩家每秒回复最大血量的 1%；躲在水草或大石块里回复速度翻倍。吃肉回复与该肉经验等量的血量。' },
  { t: '波浪与浮冰', d: '海面波浪不停移动拍打。开局起每分钟刷新一块浮冰：小的咬 3 口、大的 5 口、超大 10 口才碎；游到浮冰上可躲避追击。' },
  { t: '洋流', d: '多条洋流首尾相连、错开或互相交叉。进入洋流会被加速，可游出也可再游入用来自保与加速。' },
  { t: '水草与石块', d: '石头变大且长满青苔，水草会自然摇动。只要游进水草或大石块背后，敌方立刻失去攻击目标，回血也翻倍。' },
  { t: '传送门与水晶洞穴', d: '海底三处传送门连通同一个水晶洞穴，游到门中心即传送，无需按键。洞内有分支通道、高大水草、水晶与碎石。' },
  { t: '经验水晶与超凡鱼', d: '洞穴水晶咬 3 口碎裂掉落经验水晶，只有玩家能吃，吃掉必定升 1 级。等级超过 100 级时洞穴刷新超凡鱼类。' },
  { t: '饼干与礼物', d: '海面会掉下饼干，吃掉 +100 经验；其他生物也会抢吃。海面还会刷出一个礼物盒，咬一口得 1 基因点后消失，每局仅一个。' },
  { t: '成长与掉肉', d: '开局 0 级，上限 200。咬死鱼会把它全部经验化成红色带白条纹的肉，肉的大小随这条鱼的等级变化；吃满一条鱼的所有肉才拿到全部经验，吃肉同时回等量血。' },
  { t: '其他生物的生态', d: '每条鱼会攻击周围等级不高于自己的其他鱼，落单时才会攻击玩家；不会主动攻击比自己等级更高的对手。鱼也能吃肉和饼干升级、回血。每分钟还会刷出一只与玩家同级的随机鱼，落在地图随机位置。' },
  { t: '世界会长大', d: '海洋与洞穴随玩家升级一起变宽变深，新区域会自动补上水草与石块。' },
  { t: '基因点 / 宝石 / 商店', d: '击杀超凡鱼或咬开礼物得基因点；海面核辐射桶咬掉也掉 1 个。基因点可升级属性面板（攻击/血量/防御/速度/经验获取率各最多 +100），多余的可换宝石。' },
  { t: '解锁规则', d: '普通鱼类每累计击杀 100 只解锁一种；超凡生物与泰坦无法解锁，只能用体验卡。' },
  { t: '三个遗迹', d: '三份文件分别给出数字 300 / 2500 / 100。集齐且达 100 级后泰坦「核能巨兽」苏醒。' },
  { t: '昼夜', d: '游戏内有昼夜循环，夜晚场景变暗；新月鱼被动在夜晚速度翻倍。' },
  { t: '正面交锋', d: '敌鱼不会与你重叠，只会绕到正前方嘴对嘴对峙。它咬之前会红圈预警并张嘴，抢在蓄力时咬中可打断，连续咬会打崩架势打出破绽，此时反咬伤害 ×2.2。' }
];

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

Page({
  data: {
    screen: 'menu',
    panel: '',
    panelTitle: '',
    selectedFishId: 'F01', selectedFishImg: '',
    selectedFishName: '新月鱼',
    selectedFishSkill: '夜影无踪（被动）· 夜晚速度 ×2',
    saveView: { gene: 0, gem: 0, totalKills: 0, unlocked: ['F01'], relics: [], best: { level: 0 } },
    statCap: D.STAT_CAP,
    statList: [], shopList: [], fishList: [],
    guideList: GUIDE,
    menuBtns: [
      { key: 'fish', name: '鱼类' }, { key: 'stats', name: '属性面板' },
      { key: 'shop', name: '商店' }, { key: 'guide', name: '玩法说明' }
    ],
    hud: { level: 0, exp: 0, expNeed: 100, hp: 287, maxHp: 287, hpPct: 100, expPct: 0,
      atk: 23, def: 3, gene: 0, gem: 0, fishName: '新月鱼', skillName: '夜影无踪',
      skillKind: 'passive', skillCd: 0, night: false, zone: '外海', kills: 0,
      relics: 0, time: 0 },
    knob: { x: 0, y: 0 },
    items: { heal: 0 },
    toast: { show: false, text: '', color: '#9fe6ff' },
    muted: false,
    relicData: { file: '', value: 0, label: '' },
    overData: { reason: '', level: 0, kills: 0, gene: 0, relics: 0, time: 0 }
  },

  onLoad: function () {
    this.save = S.load();
    A.init();
    this.setData({ muted: A.isMuted() });
    this.canvasReady = false;
    this.toastTimer = null;
    this.holdTimer = null;
    this.refresh();
    var self = this;
    wx.createSelectorQuery().select('#game').fields({ node: true, size: true }).exec(function (res) {
      if (!res || !res[0] || !res[0].node) {
        self.showToast('画布初始化失败，请重进小程序', '#ff9a9a');
        return;
      }
      self.setupCanvas(res[0]);
    });
  },

  // 横屏全屏：按画布实际渲染尺寸设置像素，避免旋转后拉伸或留黑边
  setupCanvas: function (r) {
    var canvas = r.node;
    var dpr = 1;
    try { dpr = wx.getSystemInfoSync().pixelRatio || 1; } catch (e) {}
    canvas.width = Math.floor(r.width * dpr);
    canvas.height = Math.floor(r.height * dpr);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.screenW = r.width;
    this.screenH = r.height;
    this.dpr = dpr;
    this.canvasReady = true;
    R.preload(canvas); // 预加载 16 张角色立绘（PNG-8，总约 107KB）
    if (this.game) {
      this.game.canvas = canvas;
      this.game.ctx = this.ctx;
      this.game.screenW = r.width;
      this.game.screenH = r.height;
      this.game.dpr = dpr;
    }
  },

  // 屏幕旋转 / 显示区域变化时重新对齐画布（pageOrientation: landscape）
  onResize: function () {
    var self = this;
    wx.createSelectorQuery().select('#game').fields({ node: true, size: true }).exec(function (res) {
      if (res && res[0] && res[0].node) self.setupCanvas(res[0]);
    });
  },

  onUnload: function () {
    if (this.game) this.game.stop();
    if (this.holdTimer) clearInterval(this.holdTimer);
    A.stopAmbience();
  },

  // 音效开关：记忆到本机，随时可切
  toggleMute: function () {
    var m = !A.isMuted();
    A.setMuted(m);
    this.setData({ muted: m });
    if (!m) { A.resume(); A.play('ui'); }
    this.showToast(m ? '音效已关闭' : '音效已开启', '#a8e9ff');
  },

  refresh: function () {
    var s = this.save;
    var statList = D.STAT_META.map(function (m) {
      return { key: m.key, name: m.name, value: s.stats[m.key], desc: m.desc };
    });
    var shopList = D.SHOP.map(function (it) {
      return { id: it.id, name: it.name, desc: it.desc,
        priceText: it.kind === 'exchange' ? '1 基因点' : it.price + ' 宝石' };
    });
    var self = this;
    var all = D.FISH.concat(D.APEX, [D.TITAN]);
    var fishList = all.map(function (f) {
      var unlocked = s.unlocked.indexOf(f.id) >= 0;
      var cardOk = f.tier === 'apex' ? s.cards.apex > 0 : (f.tier === 'titan' ? s.cards.titan > 0 : false);
      return { id: f.id, name: f.name, atk: f.atk, hp: f.hp, def: f.def,
        img: R.hasSprite(f.id) ? R.spritePath(f.id) : '',
        skillName: f.skill ? f.skill.name : '—',
        skillKindText: f.skill && f.skill.kind === 'active' ? '主动 · 10s' : '被动',
        skillDesc: f.skill ? f.skill.desc : '泰坦级',
        stateText: unlocked ? '已解锁' : (f.tier ? '体验卡 ' + (f.tier === 'apex' ? s.cards.apex : s.cards.titan) + ' 张' : '击杀解锁'),
        selectable: unlocked || cardOk };
    });
    var sel = D.fishById(this.data.selectedFishId);
    this.setData({
      saveView: { gene: s.gene, gem: s.gem, totalKills: s.totalKills,
        unlocked: s.unlocked, relics: s.relics, best: s.best },
      statList: statList, shopList: shopList, fishList: fishList,
      selectedFishName: sel.name,
      selectedFishImg: R.hasSprite(sel.id) ? R.spritePath(sel.id) : '',
      selectedFishSkill: sel.skill ? sel.skill.name + '（' + (sel.skill.kind === 'active' ? '主动' : '被动') + '）· ' + sel.skill.desc : ''
    });
  },

  showToast: function (text, color) {
    var self = this;
    this.setData({ toast: { show: true, text: text, color: color || '#9fe6ff' } });
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(function () {
      self.setData({ toast: { show: false, text: '', color: '#9fe6ff' } });
    }, 1900);
  },

  startGame: function () {
    if (!this.canvasReady) { this.showToast('画布初始化中，请稍候'); return; }
    if (this.game) this.game.stop();
    var s = this.save;
    var items = { heal: s.items.heal, exp: s.items.exp };
    s.items.heal = 0; s.items.exp = 0;
    S.save(s);
    var self = this;
    var game = E.createGame({
      canvas: this.canvas, ctx: this.ctx,
      screenW: this.screenW, screenH: this.screenH, dpr: this.dpr,
      save: s, fishId: this.data.selectedFishId, items: items,
      emit: function (type, payload) { self.onEvent(type, payload); }
    });
    this.game = game;
    A.resume(); A.setCave(false); A.startAmbience(); A.play('ui');
    this.setData({ screen: 'game', panel: '', items: { heal: items.heal }, hud: game.getHud() });
    game.start();
    this.showToast('开局 0 级 · 咬死鱼吃完肉拿经验，游到传送门中心进洞穴', '#9fe6ff');
  },

  onEvent: function (type, payload) {
    if (type === 'sfx') {
      A.play(payload.name);
    } else if (type === 'hud') {
      var h = payload;
      h.hpPct = clamp(h.hp / Math.max(1, h.maxHp) * 100, 0, 100);
      h.expPct = clamp(h.exp / Math.max(1, h.expNeed) * 100, 0, 100);
      this.setData({ hud: h });
    } else if (type === 'toast') {
      this.showToast(payload.text, payload.color);
    } else if (type === 'levelup') {
      this.showToast('升到 ' + payload.level + ' 级', '#ffe08a');
    } else if (type === 'unlock') {
      this.showToast('解锁新鱼类：' + payload.name, '#8fffc4');
      this.refresh();
    } else if (type === 'cavefound') {
      this.showToast('发现第 ' + payload.count + ' 个传送门（三个门彼此连通）', '#8fffc4');
    } else if (type === 'zone') {
      A.setCave(payload.zone === 'cave');
      this.showToast(payload.zone === 'cave' ? '进入水晶洞穴' : '回到外海', '#a8e9ff');
    } else if (type === 'boss') {
      this.showToast('泰坦苏醒 · 攻击 ' + payload.atk + ' / 血量 ' + payload.hp + ' / 防御 ' + payload.def, '#ffd24a');
    } else if (type === 'relic') {
      this.refresh();
      this.setData({ panel: 'relic', panelTitle: PANEL_TITLES.relic, relicData: payload });
      if (this.game) this.game.pause();
    } else if (type === 'gameover') {
      A.stopAmbience();
      if (this.game) this.game.stop();
      this.refresh();
      this.setData({ screen: 'over', panel: 'over', panelTitle: PANEL_TITLES.over, overData: payload });
    }
  },

  openPanel: function (e) {
    A.play('ui');
    var key = e.currentTarget.dataset.panel;
    this.refresh();
    this.setData({ panel: key, panelTitle: PANEL_TITLES[key] || '' });
    if (this.game && this.data.screen === 'game') this.game.pause();
  },

  closePanel: function () {
    A.play('ui');
    this.setData({ panel: '' });
    if (this.game && this.data.screen === 'game') this.game.resume();
  },

  quitGame: function () {
    A.play('ui');
    if (this.game) this.game.gameOver('主动结束本局');
  },

  backMenu: function () {
    A.play('ui'); A.stopAmbience();
    if (this.game) this.game.stop();
    this.game = null;
    this.refresh();
    this.setData({ screen: 'menu', panel: '' });
  },

  upgradeStat: function (e) {
    var key = e.currentTarget.dataset.key;
    var n = Number(e.currentTarget.dataset.n) || 1;
    if (S.upgradeStat(this.save, key, n)) {
      A.play('gene');
      this.showToast(D.STAT_META.filter(function (m) { return m.key === key; })[0].name + ' +' + n, '#b6ff7a');
      if (this.game) this.game.recalc();
      this.refresh();
    } else this.showToast('基因点不足或已达上限 100', '#ff9a9a');
  },

  buyShop: function (e) {
    var id = e.currentTarget.dataset.id;
    var item = null;
    for (var i = 0; i < D.SHOP.length; i++) if (D.SHOP[i].id === id) item = D.SHOP[i];
    if (!item) return;
    if (S.buyShop(this.save, item)) {
      A.play('gene');
      this.showToast(item.kind === 'exchange' ? '兑换成功 · 宝石 +1' : '购买成功：' + item.name, '#ffe08a');
      this.refresh();
    } else this.showToast(item.kind === 'exchange' ? '基因点不足' : '宝石不足', '#ff9a9a');
  },

  selectFish: function (e) {
    var id = e.currentTarget.dataset.id;
    var f = D.fishById(id);
    var s = this.save;
    if (s.unlocked.indexOf(id) < 0) {
      if (f.tier === 'apex' && s.cards.apex > 0) { s.cards.apex -= 1; S.save(s); }
      else if (f.tier === 'titan' && s.cards.titan > 0) { s.cards.titan -= 1; S.save(s); }
      else { this.showToast('尚未解锁', '#ff9a9a'); return; }
      this.showToast('消耗 1 张体验卡 · 本局可用 ' + f.name, '#ffe08a');
    }
    A.play('ui');
    this.setData({ selectedFishId: id });
    this.refresh();
    this.closePanel();
    this.showToast('已选择 ' + f.name, '#8fffc4');
  },

  onStickStart: function (e) {
    if (!e.touches || !e.touches[0]) return;
    this.origin = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    this.applyStick(e);
  },
  onStickMove: function (e) { this.applyStick(e); },
  applyStick: function (e) {
    if (!this.origin || !this.game || !e.touches || !e.touches[0]) return;
    var t = e.touches[0];
    var dx = clamp((t.clientX - this.origin.x) / 46, -1, 1);
    var dy = clamp((t.clientY - this.origin.y) / 46, -1, 1);
    this.game.setStick(dx, dy);
    this.setData({ knob: { x: Math.round(dx * 28), y: Math.round(dy * 28) } });
  },
  onStickEnd: function () {
    this.origin = null;
    if (this.game) this.game.setStick(0, 0);
    this.setData({ knob: { x: 0, y: 0 } });
  },

  onAction: function (e) {
    if (!this.game) return;
    A.play('ui');
    var act = e.currentTarget.dataset.act;
    if (act === 'heal') this.setData({ items: { heal: this.game.items.heal } });
    this.game.action(act);
    if (act === 'heal') this.setData({ items: { heal: this.game.items.heal } });
  },
  onHoldStart: function (e) {
    var self = this;
    if (!this.game) return;
    this.game.action('bite');
    if (this.holdTimer) clearInterval(this.holdTimer);
    this.holdTimer = setInterval(function () { if (self.game) self.game.action('bite'); }, 180);
  },
  onHoldEnd: function () {
    if (this.holdTimer) clearInterval(this.holdTimer);
    this.holdTimer = null;
  }
});

