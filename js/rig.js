'use strict';
// ================= 仕掛けの水中シミュレーション =================
// cfg: { shape, buoyName, ukidome, tana, karamanbo, gou, harisuLen, gan:[直下,中,ハリ元], baitStyle }
class RigSim {
  constructor(sea, cfg, x, y) {
    this.sea = sea;
    this.cfg = cfg;
    this.float = { x: x, y: y, depth: 0 };
    this.bait = { x: x + 0.4, y: y + 0.4, depth: 0.3 };
    this.baitState = 1.0;     // 1=丸残り 0=素針
    this.hookCut = false;     // フグ・ダツにハリスを切られた
    this.tangle = 0;
    this.messed = false;      // サラシで仕掛けグチャグチャ
    this.snagged = false;     // 根掛かり
    this.snagTime = 0;
    this.lineTight = false;   // 道糸いっぱい
    this.taut = 0;            // 仕掛けの張り 0..1
    this.align = 0;           // 餌先行度 -1..1
    this.vis = 0.5;           // アタリの出やすさ・見やすさ
    this.age = 0;

    this.ganTotal = ganW(cfg.gan[0]) + ganW(cfg.gan[1]) + ganW(cfg.gan[2]);
    const fw = buoyW(cfg.buoyName);
    this.excess = this.ganTotal + 0.02 - fw;   // +なら沈む
    this.sinking = this.excess > 0.02;
    this.lowRatio = this.ganTotal > 0 ? (ganW(cfg.gan[2]) + 0.5 * ganW(cfg.gan[1])) / this.ganTotal : 0;
  }

  update(dt, holding) {
    const sea = this.sea, cfg = this.cfg, f = this.float, b = this.bait;
    const shape = FLOAT_SHAPES[cfg.shape];
    this.age += dt;

    // ---- ウキの移動 ----
    const sc = sea.currentAt(f.x, f.y, Math.max(0.2, f.depth));
    let fvx = sc.x * shape.drift, fvy = sc.y * shape.drift;
    if (f.depth < 0.5) {
      fvx += Math.cos(sea.windDir) * sea.windSpd * 0.012 * shape.wind;
      fvy += Math.sin(sea.windDir) * sea.windSpd * 0.012 * shape.wind;
    }
    const sarF = sea.sarashiAt(f.x, f.y);
    if (sarF > 0.05 && f.depth < 1) {
      const jig = sarF * (1 - shape.sarashi * 0.5) * 0.9;
      fvx += rand(-jig, jig); fvy += rand(-jig, jig);
    }
    if (holding) {
      const toP = norm2(PLAYER.x - f.x, PLAYER.y - f.y);
      fvx = fvx * 0.25 + toP.x * 0.10;
      fvy = fvy * 0.25 + toP.y * 0.10;
    }
    if (this.lineTight) { fvx *= 0.05; fvy *= 0.05; }
    f.x += fvx * dt; f.y += fvy * dt;
    if (sea.isLand(f.x, f.y)) { f.x -= fvx * dt * 2; f.y -= fvy * dt * 2; }

    // ---- 沈め釣り(余剰ガン玉でウキごと沈む) ----
    if (this.sinking) f.depth = Math.min(f.depth + (0.02 + this.excess * 0.10) * dt, 4);
    else f.depth = Math.max(0, f.depth - dt * 0.5);

    // ---- 餌の沈下 ----
    const bottom = sea.depthAt(b.x, b.y);
    const sink = 0.05 + this.ganTotal * 0.30;
    let target;
    if (cfg.ukidome) target = cfg.tana;
    else target = 99; // 全遊動: 沈み続ける
    if (b.depth < target) {
      const slow = (!cfg.ukidome && b.depth > 3) ? 0.45 : 1; // 全遊動は深くなるほどゆっくり
      b.depth += sink * slow * dt;
    }
    if (holding) b.depth = Math.max(0.5, b.depth - 0.22 * dt * (1 - 0.5 * this.lowRatio));

    // 底ベタ→根掛かり
    if (b.depth > bottom - 0.15) {
      b.depth = bottom - 0.15;
      const cur = sea.currentAt(b.x, b.y, b.depth);
      const cs = Math.hypot(cur.x, cur.y);
      this.snagTime += dt * (cs < 0.08 ? 1 : 0.35);
      if (this.snagTime > 3 && Math.random() < 0.25 * dt) this.snagged = true;
    } else {
      this.snagTime = Math.max(0, this.snagTime - dt);
    }

    // ---- 餌の移動(その層の潮に乗る) ----
    const bc = sea.currentAt(b.x, b.y, b.depth);
    let bvx = bc.x * 0.92, bvy = bc.y * 0.92;
    const sarB = sea.sarashiAt(b.x, b.y);
    if (sarB > 0.1 && b.depth < 2) { bvx += rand(-0.4, 0.4) * sarB; bvy += rand(-0.4, 0.4) * sarB; }
    if (holding) { const cd = norm2(bc.x, bc.y); bvx += cd.x * 0.12; bvy += cd.y * 0.12; }
    b.x += bvx * dt; b.y += bvy * dt;

    // ---- ライン制約(ウキ〜餌の張り) ----
    const dz = Math.max(0, b.depth - f.depth);
    const slackLen = dz + 2.2;
    const maxSep = Math.sqrt(Math.max(0.4, slackLen * slackLen - dz * dz));
    const sep = Math.hypot(b.x - f.x, b.y - f.y);
    if (sep > maxSep) {
      const pull = (sep - maxSep) / sep;
      b.x -= (b.x - f.x) * pull;
      b.y -= (b.y - f.y) * pull;
      b.depth = Math.max(0.4, b.depth - (sep - maxSep) * 0.3); // 引っ張られて浮く
    }
    this.taut = clamp(sep / maxSep, 0, 1);

    // ---- 餌先行度(アタリの出やすさ) ----
    const cs = Math.hypot(bc.x, bc.y);
    if (cs > 0.03 && sep > 0.4) {
      const cd = norm2(bc.x, bc.y), sd = norm2(b.x - f.x, b.y - f.y);
      this.align = dot2(cd, sd);
    } else this.align = 0;

    if (this.sinking && f.depth > 0.6) {
      this.vis = holding ? 0.85 : 0.5; // 沈め釣りはラインでアタリを取る
    } else {
      this.vis = clamp(0.22 + 0.78 * (0.55 * Math.max(0, this.align) + 0.45 * this.taut), 0.2, 1)
        * (0.8 + 0.25 * shape.sense);
      this.vis = Math.min(1.05, this.vis);
    }

    // ---- サラシの芯で揉まれて絡む ----
    if (sarF > 0.5 && f.depth < 1) {
      const kf = gauss(cfg.karamanbo, 1.0, 0.6); // からまん棒1m前後が最適
      const light = this.ganTotal < 0.15 ? 1.5 : 1.0;
      this.tangle += dt * sarF * 0.16 * (1 - 0.6 * kf) * (1 - shape.sarashi * 0.3) * light;
      if (this.tangle >= 1) this.messed = true;
    } else {
      this.tangle = Math.max(0, this.tangle - dt * 0.02);
    }
  }
}
