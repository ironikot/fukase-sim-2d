'use strict';
// ================= 共通ヘルパー =================
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function gauss(x, mu, sigma) { const d = (x - mu) / sigma; return Math.exp(-d * d); }
function dist2d(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function norm2(x, y) { const l = Math.hypot(x, y); return l < 1e-6 ? { x: 0, y: 0 } : { x: x / l, y: y / l }; }
function dot2(a, b) { return a.x * b.x + a.y * b.y; }
function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * clamp(t, 0, 1);
}
function fmtTime(min) {
  const h = Math.floor(min / 60), m = Math.floor(min % 60);
  return h + ':' + String(m).padStart(2, '0');
}

// ================= ワールド定義 =================
const WORLD = { W: 80, H: 60, SCALE: 10 }; // 単位:m / 描画10px=1m
const PLAYER = { x: 40, y: 55.0 };

// ================= タックルデータ =================
const GAN_DAMA = [
  { name: 'なし', w: 0 },
  { name: 'G5', w: 0.075 },
  { name: 'G4', w: 0.09 },
  { name: 'G3', w: 0.10 },
  { name: 'G2', w: 0.12 },
  { name: 'G1', w: 0.16 },
  { name: 'B', w: 0.30 },
  { name: '2B', w: 0.45 },
  { name: '3B', w: 0.60 },
];
function ganW(name) { const g = GAN_DAMA.find(g => g.name === name); return g ? g.w : 0; }

const FLOAT_BUOY = [
  { name: '00', w: -0.04 },
  { name: '0', w: 0.04 },
  { name: 'G2', w: 0.12 },
  { name: 'B', w: 0.30 },
  { name: '2B', w: 0.45 },
  { name: '3B', w: 0.60 },
  { name: '5B', w: 0.90 },
];
function buoyW(name) { const b = FLOAT_BUOY.find(b => b.name === name); return b ? b.w : 0.3; }

const FLOAT_SHAPES = {
  'どんぐり': { drift: 0.85, wind: 0.50, sense: 0.78, sarashi: 0.80, desc: 'バランス型。迷ったらこれ' },
  '下ぶくれ': { drift: 1.00, wind: 0.45, sense: 0.65, sarashi: 0.95, desc: '潮乗り抜群。流れに乗せて沖を攻める' },
  '棒ウキ': { drift: 0.62, wind: 0.25, sense: 1.00, sarashi: 0.30, desc: '感度最高。だがサラシ・波に弱い' },
};

const BAIT_STYLES = {
  '頭掛け': { bite: 1.15, dura: 0.75, appeal: 1.0, esa: 1.0, desc: '食い込み重視。餌持ちは悪い' },
  '尾掛け': { bite: 1.00, dura: 1.25, appeal: 1.0, esa: 1.0, desc: '自然に流れて餌持ち◎' },
  '抱き合わせ': { bite: 1.05, dura: 1.45, appeal: 1.4, esa: 1.5, desc: '2匹掛け。大物アピール。餌取りも寄る' },
};

const HARISU = [
  { gou: 1.0, str: 1.7 },
  { gou: 1.2, str: 2.1 },
  { gou: 1.5, str: 2.6 },
  { gou: 1.7, str: 3.0 },
  { gou: 2.0, str: 3.6 },
  { gou: 2.5, str: 4.6 },
  { gou: 3.0, str: 5.6 },
];
function harisuStr(gou) { const h = HARISU.find(h => h.gou === gou); return h ? h.str : 2.6; }

const SEASONS = {
  '春': { temp: 16, esatori: 0.7, desc: '乗っ込みチヌの季節。春グレも' },
  '夏': { temp: 26, esatori: 2.2, desc: '餌取り地獄。撒き餌ワークで分離せよ' },
  '秋': { temp: 21, esatori: 1.2, desc: '数釣りシーズン。青物の回遊も' },
  '冬': { temp: 14, esatori: 0.25, desc: '寒グレ本番。タナは深く、じっくり' },
};

// ================= 魚種データ =================
// zones: sarEdge=サラシの際 sarCore=サラシの芯 offshore=沖 wall=際/壁 near=手前 open=中層オープン
// fight: pow=引きの強さ spd=速さ sta=持久力 rock=根に突っ込む性質
const SPECIES = [
  { id: 'mejina', name: 'グレ(メジナ)', rar: 1.0, size: [22, 38], dep: [2.5, 6], time: 'mazume',
    zones: { sarEdge: 1.0, wall: 0.55, offshore: 0.75, near: 0.25, open: 0.3 },
    seasons: { 春: 1.0, 夏: 0.8, 秋: 1.2, 冬: 1.1 },
    fight: { pow: 2.3, spd: 1.6, sta: 1.25, rock: 0.85 }, pts: 100, ref: 30, offshoreBig: true },
  { id: 'chinu', name: 'クロダイ', rar: 0.5, size: [25, 48], bottomRef: true, dep: [4, 8], time: 'any',
    zones: { wall: 1.0, near: 0.6, sarEdge: 0.3, offshore: 0.15, open: 0.3 },
    seasons: { 春: 1.4, 夏: 0.7, 秋: 0.8, 冬: 0.5 },
    fight: { pow: 1.8, spd: 1.3, sta: 1.2, rock: 0.6 }, pts: 95, ref: 35 },
  { id: 'aji', name: 'アジ', rar: 0.8, size: [15, 28], dep: [3, 6], time: 'evening',
    zones: { open: 1.0, offshore: 0.6, near: 0.5 },
    seasons: { 春: 0.7, 夏: 1.0, 秋: 1.3, 冬: 0.5 },
    fight: { pow: 1.1, spd: 1.2, sta: 0.7, rock: 0.1, mouth: true }, pts: 30, ref: 20 },
  { id: 'iwashi', name: 'イワシ', rar: 0.6, size: [10, 15], dep: [0.5, 2.5], time: 'day',
    zones: { open: 1.0, near: 0.8 },
    seasons: { 春: 1.0, 夏: 0.8, 秋: 1.2, 冬: 0.6 },
    fight: { pow: 0.6, spd: 1.0, sta: 0.4, rock: 0 }, pts: 10, ref: 12 },
  { id: 'saba', name: 'サバ', rar: 0, eventOnly: true, size: [25, 42], dep: [1, 6], time: 'any',
    zones: { open: 1.0, offshore: 1.0 },
    seasons: { 春: 1, 夏: 1, 秋: 1, 冬: 1 },
    fight: { pow: 1.9, spd: 2.6, sta: 1.4, rock: 0.1 }, pts: 45, ref: 30 },
  { id: 'isaki', name: 'イサキ', rar: 0.45, size: [20, 35], dep: [4, 8], time: 'evening',
    zones: { offshore: 0.9, open: 0.8, sarEdge: 0.3 },
    seasons: { 春: 0.4, 夏: 1.4, 秋: 0.9, 冬: 0.1 },
    fight: { pow: 1.6, spd: 1.5, sta: 0.9, rock: 0.3, mouth: true }, pts: 80, ref: 28 },
  { id: 'shimaaji', name: 'シマアジ', rar: 0.12, size: [25, 42], dep: [3, 7], time: 'mazume',
    zones: { offshore: 1.0, open: 0.5 },
    seasons: { 春: 0.2, 夏: 0.7, 秋: 1.3, 冬: 0.1 },
    fight: { pow: 2.4, spd: 2.2, sta: 1.3, rock: 0.2, mouth: true }, pts: 200, ref: 35 },
  { id: 'shogo', name: 'ショゴ(カンパチ若魚)', rar: 0.35, size: [20, 35], dep: [1, 4], time: 'day',
    zones: { offshore: 0.9, open: 0.8, sarEdge: 0.4 },
    seasons: { 春: 0.1, 夏: 1.2, 秋: 1.3, 冬: 0 },
    fight: { pow: 2.2, spd: 2.4, sta: 1.1, rock: 0.15 }, pts: 70, ref: 28 },
  { id: 'kanpachi', name: 'カンパチ', rar: 0.08, size: [35, 60], dep: [2, 6], time: 'mazume',
    zones: { offshore: 1.0, open: 0.5 },
    seasons: { 春: 0, 夏: 0.6, 秋: 1.3, 冬: 0.1 },
    fight: { pow: 2.9, spd: 2.5, sta: 1.7, rock: 0.3 }, pts: 250, ref: 45, cond: 1.1 },
  { id: 'seabass', name: 'シーバス', rar: 0.18, size: [40, 78], dep: [1, 3.5], time: 'mazume',
    zones: { sarCore: 1.0, sarEdge: 0.7, wall: 0.3 },
    seasons: { 春: 0.8, 夏: 0.6, 秋: 1.1, 冬: 0.9 },
    fight: { pow: 2.0, spd: 1.9, sta: 1.3, rock: 0.2, mouth: true }, pts: 150, ref: 55, cond: 0.55 },
  { id: 'datsu', name: 'ダツ', rar: 0.3, size: [40, 80], dep: [0, 1.2], time: 'day',
    zones: { open: 1.0, offshore: 0.7 },
    seasons: { 春: 0.4, 夏: 1.2, 秋: 1.0, 冬: 0.1 },
    fight: { pow: 1.5, spd: 2.2, sta: 0.8, rock: 0, cut: true }, pts: 40, ref: 60, cond: 0.3 },
  { id: 'bora', name: 'ボラ', rar: 0.4, size: [40, 65], dep: [0.5, 3], time: 'any',
    zones: { near: 1.0, wall: 0.6, open: 0.5 },
    seasons: { 春: 0.8, 夏: 0.8, 秋: 0.8, 冬: 0.8 },
    fight: { pow: 1.9, spd: 1.6, sta: 1.5, rock: 0.2 }, pts: 25, ref: 50, cond: 0.8 },
  { id: 'sannoji', name: 'サンノジ(ニザダイ)', rar: 0.35, size: [28, 45], dep: [2, 5], time: 'day',
    zones: { sarEdge: 1.0, wall: 0.8, offshore: 0.3 },
    seasons: { 春: 0.6, 夏: 1.2, 秋: 1.0, 冬: 0.3 },
    fight: { pow: 2.7, spd: 1.7, sta: 1.6, rock: 0.95 }, pts: 35, ref: 35 },
  { id: 'takanoha', name: 'タカノハダイ', rar: 0.3, size: [25, 40], bottomRef: true, dep: [3, 7], time: 'any',
    zones: { wall: 0.8, near: 0.8, sarEdge: 0.4 },
    seasons: { 春: 1, 夏: 1, 秋: 1, 冬: 1 },
    fight: { pow: 1.9, spd: 1.2, sta: 1.3, rock: 0.5 }, pts: 20, ref: 32 },
  { id: 'budai', name: 'ブダイ', rar: 0.25, size: [30, 45], bottomRef: true, dep: [3, 7], time: 'day',
    zones: { wall: 0.7, sarEdge: 0.6, near: 0.6 },
    seasons: { 春: 0.4, 夏: 0.2, 秋: 0.5, 冬: 1.5 },
    fight: { pow: 2.1, spd: 1.3, sta: 1.2, rock: 0.7 }, pts: 60, ref: 38 },
  { id: 'bera', name: 'ベラ', rar: 0.5, esatori: true, size: [12, 22], bottomRef: true, dep: [2, 5], time: 'day',
    zones: { near: 1.0, wall: 0.8 },
    seasons: { 春: 0.8, 夏: 1.5, 秋: 1.0, 冬: 0.2 },
    fight: { pow: 0.7, spd: 0.9, sta: 0.4, rock: 0.3 }, pts: 8, ref: 16 },
  { id: 'fugu', name: 'クサフグ', rar: 0.6, esatori: true, cut: true, size: [10, 16], dep: [1, 4], time: 'day',
    zones: { near: 1.0, wall: 0.6, open: 0.3 },
    seasons: { 春: 0.8, 夏: 1.5, 秋: 1.2, 冬: 0.3 },
    fight: { pow: 0.5, spd: 0.7, sta: 0.3, rock: 0 }, pts: 5, ref: 12 },
  { id: 'suzumedai', name: 'スズメダイ', rar: 0.7, esatori: true, size: [8, 12], dep: [0.5, 3], time: 'day',
    zones: { near: 1.0, sarEdge: 0.4, wall: 0.5 },
    seasons: { 春: 0.5, 夏: 1.8, 秋: 1.0, 冬: 0.1 },
    fight: { pow: 0.4, spd: 0.8, sta: 0.3, rock: 0 }, pts: 4, ref: 10 },
  { id: 'takabe', name: 'タカベ', rar: 0.4, size: [15, 20], dep: [1.5, 4], time: 'day',
    zones: { offshore: 0.6, open: 1.0, sarEdge: 0.5 },
    seasons: { 春: 0.2, 夏: 1.5, 秋: 0.8, 冬: 0 },
    fight: { pow: 0.9, spd: 1.4, sta: 0.6, rock: 0.1, mouth: true }, pts: 35, ref: 17 },
  { id: 'muroaji', name: 'ムロアジ', rar: 0.3, size: [25, 35], dep: [2, 5], time: 'day',
    zones: { open: 1.0, offshore: 0.8 },
    seasons: { 春: 0.1, 夏: 0.7, 秋: 1.5, 冬: 0.1 },
    fight: { pow: 1.7, spd: 2.3, sta: 1.2, rock: 0.1 }, pts: 45, ref: 28 },
  { id: 'nanyo', name: 'ナンヨウカイワリ', rar: 0.07, size: [25, 40], dep: [2, 5], time: 'day',
    zones: { offshore: 1.0, open: 0.6 },
    seasons: { 春: 0, 夏: 0.5, 秋: 1.4, 冬: 0 },
    fight: { pow: 2.3, spd: 2.0, sta: 1.3, rock: 0.2 }, pts: 220, ref: 32 },
  { id: 'kuromutsu', name: 'クロムツ', rar: 0.12, size: [20, 30], dep: [7, 10], time: 'night',
    zones: { offshore: 0.8, open: 0.6 },
    seasons: { 春: 0.4, 夏: 0.4, 秋: 1.0, 冬: 1.0 },
    fight: { pow: 1.5, spd: 1.2, sta: 0.9, rock: 0.3 }, pts: 90, ref: 25 },
  { id: 'kasago', name: 'カサゴ', rar: 0.3, size: [15, 25], bottomRef: true, dep: [3, 8], time: 'any',
    zones: { wall: 1.0, sarEdge: 0.5, near: 0.6 },
    seasons: { 春: 1, 夏: 0.8, 秋: 1, 冬: 1 },
    fight: { pow: 1.4, spd: 1.0, sta: 0.5, rock: 1.0 }, pts: 30, ref: 20 },
  { id: 'ojisan', name: 'オジサン', rar: 0.25, size: [15, 25], bottomRef: true, dep: [2, 6], time: 'day',
    zones: { near: 0.8, wall: 0.6, open: 0.4 },
    seasons: { 春: 0.3, 夏: 1.2, 秋: 1.2, 冬: 0.2 },
    fight: { pow: 1.2, spd: 1.1, sta: 0.7, rock: 0.3 }, pts: 25, ref: 20 },
  { id: 'haze', name: 'ハゼ', rar: 0.08, size: [10, 18], bottomRef: true, dep: [2, 4], time: 'day',
    zones: { near: 1.0 },
    seasons: { 春: 0.5, 夏: 1.0, 秋: 1.2, 冬: 0.3 },
    fight: { pow: 0.4, spd: 0.6, sta: 0.3, rock: 0 }, pts: 15, ref: 14 },
];
function speciesById(id) { return SPECIES.find(s => s.id === id); }

// 時間帯の活性係数 (tmin = 0:00からの分)
function timeFactor(tag, tmin) {
  const h = tmin / 60;
  const dawn = gauss(h, 6.5, 1.0), dusk = gauss(h, 17.2, 1.0);
  switch (tag) {
    case 'mazume': return 0.55 + 1.1 * Math.max(dawn, dusk);
    case 'day': return (h > 8.5 && h < 16) ? 1.1 : 0.6;
    case 'evening': return 0.3 + 1.3 * Math.max(dusk, h > 15 ? 0.4 : 0);
    case 'night': return h < 16 ? 0.05 : clamp((h - 16) / 2, 0, 1) * 1.5;
    default: return 1;
  }
}
