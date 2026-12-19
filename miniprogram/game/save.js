// 局外养成存档：等级每局从 0 开始，基因点/宝石/属性点/解锁/遗迹跨局保留
var KEY = 'HAI_DE_YI_ZHI_SAVE_V1';
var D = require('./data.js');

function defaults() {
  return {
    gene: 0,
    gem: 0,
    stats: { atk: 0, hp: 0, def: 0, speed: 0, expRate: 0 },
    kills: {},          // 各鱼种累计击杀数
    totalKills: 0,
    unlocked: ['F01'], // 已解锁鱼 id
    relics: [],        // 已打开的遗迹文件
    cards: { apex: 0, titan: 0 },
    items: { heal: 0, exp: 0 },
    best: { level: 0, kills: 0, gene: 0 },
    games: 0
  };
}

function load() {
  var s = defaults();
  try {
    var raw = wx.getStorageSync(KEY);
    if (raw && typeof raw === 'object') {
      s.gene = raw.gene || 0;
      s.gem = raw.gem || 0;
      s.totalKills = raw.totalKills || 0;
      s.games = raw.games || 0;
      s.kills = raw.kills || {};
      s.unlocked = raw.unlocked || ['F01'];
      s.relics = raw.relics || [];
      if (raw.stats) {
        for (var k in s.stats) if (raw.stats[k]) s.stats[k] = raw.stats[k];
      }
      if (raw.cards) { s.cards.apex = raw.cards.apex || 0; s.cards.titan = raw.cards.titan || 0; }
      if (raw.items) { s.items.heal = raw.items.heal || 0; s.items.exp = raw.items.exp || 0; }
      if (raw.best) {
        s.best.level = raw.best.level || 0;
        s.best.kills = raw.best.kills || 0;
        s.best.gene = raw.best.gene || 0;
      }
    }
  } catch (e) {}
  return s;
}

function save(s) {
  try { wx.setStorageSync(KEY, s); } catch (e) {}
  return s;
}

function reset() {
  var s = defaults();
  return save(s);
}

// 击杀一种鱼 100 只解锁该鱼
function addKill(s, fishId) {
  s.kills[fishId] = (s.kills[fishId] || 0) + 1;
  s.totalKills += 1;
  var f = D.fishById(fishId);
  if (f.unlockKills > 0 && s.totalKills % 100 === 0) {
    // 累计击杀每 100 只解锁下一种普通鱼
    var next = null;
    for (var i = 0; i < D.FISH.length; i++) {
      if (s.unlocked.indexOf(D.FISH[i].id) < 0) { next = D.FISH[i]; break; }
    }
    if (next) { s.unlocked.push(next.id); return { unlocked: next }; }
  }
  return { unlocked: null };
}

function addGene(s, n) {
  s.gene += n;
  if (s.gene > s.best.gene) s.best.gene = s.gene;
  save(s);
}

function upgradeStat(s, key, n) {
  n = n || 1;
  if (D.STAT_META.map(function (m) { return m.key; }).indexOf(key) < 0) return false;
  if (s.stats[key] + n > D.STAT_CAP || s.gene < n) return false;
  s.gene -= n;
  s.stats[key] += n;
  save(s);
  return true;
}

function exchangeGem(s, n) {
  n = n || 1;
  if (s.gene < n) return false;
  s.gene -= n;
  s.gem += n;
  save(s);
  return true;
}

function buyShop(s, shop) {
  if (shop.kind === 'exchange') return exchangeGem(s, 1);
  if (s.gem < shop.price) return false;
  s.gem -= shop.price;
  if (shop.kind === 'card') s.cards[shop.card] += 1;
  if (shop.kind === 'item') s.items[shop.item] += 1;
  save(s);
  return true;
}

function readRelic(s, id) {
  if (s.relics.indexOf(id) < 0) s.relics.push(id);
  save(s);
}

function finishGame(s, level, kills) {
  s.games += 1;
  if (level > s.best.level) s.best.level = level;
  if (kills > s.best.kills) s.best.kills = kills;
  save(s);
}

module.exports = {
  load: load,
  save: save,
  reset: reset,
  addKill: addKill,
  addGene: addGene,
  upgradeStat: upgradeStat,
  exchangeGem: exchangeGem,
  buyShop: buyShop,
  readRelic: readRelic,
  finishGame: finishGame
};
