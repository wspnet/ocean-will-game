// 《海的意志》单一数值数据源
// 说明：鱼类属性均为 1 级基础值；实战属性 = 基础值 × max(1, level)

var LEVEL_CAP = 200;
var ACTIVE_CD = 10; // 所有主动技能冷却 10 秒
var STAT_CAP = 100; // 属性面板每项上限

var STAT_META = [
  { key: 'atk', name: '攻击力', desc: '每点提升 1% 攻击力' },
  { key: 'hp', name: '血量', desc: '每点提升 1% 最大血量' },
  { key: 'def', name: '防御', desc: '每点提升 1% 防御力' },
  { key: 'speed', name: '速度', desc: '每点提升 1% 移动速度' },
  { key: 'expRate', name: '经验获取率', desc: '每点提升 1% 经验获取' }
];

// 14 种可解锁鱼类（1 号免费，其余每种累计击杀 100 只解锁）
var FISH = [
  { id: 'F01', name: '新月鱼', atk: 23, hp: 287, def: 3, color: '#7ad7f0', unlockKills: 0,
    skill: { name: '夜影无踪', kind: 'passive', effect: 'nightSpeed', desc: '夜晚速度 ×2' } },
  { id: 'F02', name: '飞鱼', atk: 34, hp: 238, def: 1, color: '#8fe3c8', unlockKills: 100,
    skill: { name: '飞速暴起', kind: 'active', effect: 'skyDash', desc: '急速冲向水面并飞起 3 秒' } },
  { id: 'F03', name: '皮皮虾', atk: 47, hp: 280, def: 5, color: '#ffb27d', unlockKills: 100,
    skill: { name: '弹射起步', kind: 'active', effect: 'blinkForward', desc: '弹射到镜头前方' } },
  { id: 'F04', name: '小螃蟹', atk: 58, hp: 234, def: 8, color: '#ff8b72', unlockKills: 100,
    skill: { name: '微笑万千', kind: 'active', effect: 'clearTargets', desc: '范围内所有鱼丧失攻击目标' } },
  { id: 'F05', name: '海螺', atk: 57, hp: 243, def: 23, color: '#e7c58b', unlockKills: 100,
    skill: { name: '闭壳', kind: 'active', effect: 'shellGuard', desc: '5 秒内防御力 +5 点' } },
  { id: 'F06', name: '水母', atk: 34, hp: 325, def: 3, color: '#d8a8ff', unlockKills: 100,
    skill: { name: '剧毒之体', kind: 'passive', effect: 'venomBody', desc: '攻击附带 10 秒毒；被攻击时敌人也中毒' } },
  { id: 'F07', name: '鱿鱼', atk: 48, hp: 457, def: 2, color: '#c49bff', unlockKills: 100,
    skill: { name: '墨水', kind: 'active', effect: 'inkCloud', desc: '范围内升起墨水，敌人丧失攻击目标' } },
  { id: 'F08', name: '海胆', atk: 49, hp: 372, def: 10, color: '#6f7bd8', unlockKills: 100,
    skill: { name: '反甲', kind: 'passive', effect: 'thorns', desc: '返还攻击者普攻与技能的一半伤害' } },
  { id: 'F09', name: '海星', atk: 52, hp: 412, def: 2, color: '#ff9f68', unlockKills: 100,
    skill: { name: '大卫弹射', kind: 'active', effect: 'grapple', desc: '弹射出去抓住猎物拉到嘴边' } },
  { id: 'F10', name: '扇贝', atk: 110, hp: 389, def: 30, color: '#f2d38a', unlockKills: 100,
    skill: { name: '死咬到底', kind: 'active', effect: 'clamp', desc: '咬住敌人 8 秒，每次挣扎减 100 血' } },
  { id: 'F11', name: '海鲈鱼', atk: 113, hp: 498, def: 4, color: '#9fc6ea', unlockKills: 100,
    skill: { name: '肉质鲜美', kind: 'passive', effect: 'tastyMeat', desc: '自己掉落的肉经验翻倍' } },
  { id: 'F12', name: '石头鱼', atk: 111, hp: 588, def: 18, color: '#a89b86', unlockKills: 100,
    skill: { name: '爆伤', kind: 'passive', effect: 'thirdHit', desc: '每两次攻击后第三次伤害 +20×等级' } },
  { id: 'F13', name: '螳螂虾', atk: 120, hp: 460, def: 8, color: '#79e0a8', unlockKills: 100,
    skill: { name: '击退', kind: 'passive', effect: 'knockFar', desc: '被击中的敌人沿受力方向飞到最远处' } },
  { id: 'F14', name: '灯笼鱼', atk: 135, hp: 532, def: 3, color: '#ffd76a', unlockKills: 100,
    skill: { name: '灯影群与', kind: 'active', effect: 'lampLure', desc: '灯亮起，周围鱼不受控制地游来（玩家被吸引时无法操控方向）' } }
];

// 超凡鱼类：不可解锁，仅超凡体验卡可用；击杀掉落 1 基因点
var APEX = [
  { id: 'A01', name: '巨齿鲨', atk: 158, hp: 837, def: 5, color: '#ff6f7c', tier: 'apex' },
  { id: 'A02', name: '邓氏鱼', atk: 153, hp: 745, def: 23, color: '#ff9d5c', tier: 'apex' },
  { id: 'A03', name: '沧龙', atk: 157, hp: 845, def: 3, color: '#ff5fa2', tier: 'apex' },
  { id: 'A04', name: '板足鲎', atk: 123, hp: 687, def: 18, color: '#ff8ad0', tier: 'apex' },
  { id: 'A05', name: '史前齿鲸', atk: 140, hp: 900, def: 23, color: '#ff7a4d', tier: 'apex' },
  { id: 'A06', name: '蓝鳍金枪鱼', atk: 150, hp: 720, def: 8, color: '#7fb8ff', tier: 'apex' },
  { id: 'A07', name: '海蛇', atk: 145, hp: 760, def: 12, color: '#c9e8ff', tier: 'apex' }
];

// 泰坦：遗迹文件揭示的面板数值，仅超级体验卡可用
var TITAN = {
  id: 'T01', name: '核能巨兽', atk: 300, hp: 2500, def: 100, color: '#ffd24a', tier: 'titan',
  skill: { name: '粒子吐息', kind: 'active', effect: 'beam', desc: '蓄力后吐出贯穿光束' }
};

var RELICS = [
  { id: 'R1', name: '遗迹 · 沉船数据中心', file: '攻击日志.txt', value: 300, label: '泰坦 Boss 攻击力' },
  { id: 'R2', name: '遗迹 · 海底观测站', file: '生物档案.txt', value: 2500, label: '泰坦 Boss 血量' },
  { id: 'R3', name: '遗迹 · 黑匣子残骸', file: '装甲参数.txt', value: 100, label: '泰坦 Boss 防御' }
];

var SHOP = [
  { id: 'S_APEX', name: '超凡体验卡', price: 30, desc: '本局可选超凡鱼类', kind: 'card', card: 'apex' },
  { id: 'S_TITAN', name: '超级体验卡', price: 80, desc: '本局可选泰坦 · 核能巨兽', kind: 'card', card: 'titan' },
  { id: 'S_HEAL', name: '深海血瓶', price: 8, desc: '本局立即回复全部血量', kind: 'item', item: 'heal' },
  { id: 'S_EXP', name: '经验增幅符', price: 20, desc: '本局经验获取 +50%', kind: 'item', item: 'exp' },
  { id: 'S_GENE', name: '基因点兑换', price: 0, desc: '用 1 基因点换 1 宝石', kind: 'exchange' }
];

// 经验曲线：升到第 L 级所需经验 = 前 L 级"每级加值"的累加
function expStep(L) {
  if (L <= 10) return 100;
  if (L <= 20) return 500;
  if (L <= 30) return 1000;
  if (L <= 40) return 2000;
  if (L <= 50) return 3000;
  if (L <= 60) return 4000;
  if (L <= 70) return 5000;
  if (L <= 80) return 6000;
  if (L <= 90) return 7000;
  if (L <= 100) return 8000;
  return 10000; // 101 ~ 200
}

var _expCache = {};
function expNeed(L) {
  if (L <= 1) return 100;
  if (_expCache[L]) return _expCache[L];
  var v = expNeed(L - 1) + expStep(L);
  _expCache[L] = v;
  return v;
}

function lambda(level) {
  return Math.max(1, level);
}

function fishById(id) {
  var i;
  for (i = 0; i < FISH.length; i++) if (FISH[i].id === id) return FISH[i];
  for (i = 0; i < APEX.length; i++) if (APEX[i].id === id) return APEX[i];
  if (id === TITAN.id) return TITAN;
  return FISH[0];
}

module.exports = {
  LEVEL_CAP: LEVEL_CAP,
  ACTIVE_CD: ACTIVE_CD,
  STAT_CAP: STAT_CAP,
  STAT_META: STAT_META,
  FISH: FISH,
  APEX: APEX,
  TITAN: TITAN,
  RELICS: RELICS,
  SHOP: SHOP,
  expStep: expStep,
  expNeed: expNeed,
  lambda: lambda,
  fishById: fishById
};
