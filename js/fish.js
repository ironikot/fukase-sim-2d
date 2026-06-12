'use strict';
// ================= 魚のふるまい・アタリ発生 =================
class FishManager {
  constructor(sea, seasonName) {
    this.sea = sea;
    this.season = seasonName;
    this.acc = 0;
    this.sabaUntil = 0;
    this.nextSabaCheck = sea.t + rand(40, 90);
  }

  sabaActive() { return this.sea.t < this.sabaUntil; }

  // 場所のゾーン特性
  zoneScores(x, y) {
    const sea = this.sea;
    const sar = sea.sarashiAt(x, y);
    const sarEdge = Math.max(0, 1 - Math.abs(sar - 0.3) / 0.3);
    const sarCore = clamp((sar - 0.5) / 0.5, 0, 1);
    const dWall = sea.distToStructure(x, y);
    const wall = Math.exp(-Math.pow(dWall / 3, 2));
    const offshore = clamp((30 - y) / 16, 0, 1);
    const near = clamp((y - (sea.landEdgeY(x) - 16)) / 16, 0, 1) * (1 - offshore);
    const open = clamp(1 - wall * 0.7 - sarCore, 0.15, 1);
    return { sarEdge, sarCore, offshore, wall, near, open };
  }

  presence(sp, x, y, d) {
    const z = this.zoneScores(x, y);
    let zs = 0;
    for (const k in sp.zones) zs += sp.zones[k] * (z[k] || 0);
    zs = Math.min(1.3, zs);
    const bottom = this.sea.depthAt(x, y);
    let pref, spread;
    if (sp.bottomRef) { pref = Math.max(1, bottom - 0.8); spread = 1.1; }
    else {
      pref = (sp.dep[0] + sp.dep[1]) / 2;
      spread = (sp.dep[1] - sp.dep[0]) / 2 + 0.7;
      if (this.sea.temp < 16) pref += 1.0; // 低水温はタナが深い
    }
    const dm = Math.exp(-Math.pow((d - pref) / spread, 2));
    const tf = timeFactor(sp.time, this.sea.t);
    const sw = sp.seasons ? (sp.seasons[this.season] !== undefined ? sp.seasons[this.season] : 0.4) : 1;
    return zs * dm * tf * sw;
  }

  // 餌取りの圧力(かじられ速度)
  esatoriPressureAt(x, y, d) {
    let p = 0;
    for (const sp of SPECIES) {
      if (!sp.esatori) continue;
      p += this.presence(sp, x, y, d) * sp.rar;
    }
    return p * SEASONS[this.season].esatori * 0.7;
  }

  update(dt, game) {
    const sea = this.sea;
    // 青物(サバ)回遊イベント
    if (sea.t > this.nextSabaCheck) {
      this.nextSabaCheck = sea.t + rand(40, 90);
      if (Math.random() < 0.35) {
        this.sabaUntil = sea.t + rand(3, 6);
        game.alert('沖がざわついている…青物の回遊だ！');
        game.log('海面にナブラ！サバの群れが入ってきたようだ');
      }
    }

    const rig = game.rig;
    if (!rig || rig.messed || rig.snagged || rig.hookCut) return;
    const b = rig.bait;
    const style = BAIT_STYLES[rig.cfg.baitStyle];

    // ---- 餌取りのかじり ----
    if (rig.baitState > 0) {
      const mkBait = sea.makieDensityAt(b.x, b.y, b.depth);
      const shoreMk = sea.makieShoreDensity();
      const distShore = sea.landEdgeY(b.x) - b.y;
      let lure;
      if (distShore > 10) lure = 1 / (1 + 1.6 * shoreMk);     // 手前に撒き餌→沖の餌取りが減る
      else lure = 1 + 0.5 * shoreMk;                           // 手前で釣ると逆に寄る
      const esa = this.esatoriPressureAt(b.x, b.y, b.depth) * (1 + 1.8 * mkBait) * lure * style.esa;
      this.lastEsa = esa;
      rig.baitState = Math.max(0, rig.baitState - esa * 0.040 * dt / style.dura);
      // 餌取りの前アタリ演出
      if (Math.random() < esa * 0.20 * dt) game.floatNudge();
      // フグにハリスを切られる(無音)
      const fugu = speciesById('fugu');
      const fp = this.presence(fugu, b.x, b.y, b.depth) * SEASONS[this.season].esatori;
      if (fp > 0.25 && Math.random() < fp * 0.005 * dt) { rig.hookCut = true; rig.baitState = 0; }
    }

    // ---- アタリ抽選(0.35秒毎) ----
    this.acc += dt;
    if (this.acc < 0.35) return;
    const step = this.acc;
    this.acc = 0;
    if (game.bite || game.mode !== 'drift') return;
    if (rig.baitState <= 0.05) return;

    const tideF = 0.55 + 0.9 * sea.tideSpeedFactor();
    const mkF = 1 + 2.4 * clamp(sea.makieDensityAt(b.x, b.y, b.depth), 0, 1);
    const shy = 1.12 - 0.05 * (rig.cfg.gou - 1);
    const baitF = style.bite * (rig.baitState > 0.6 ? 1 : rig.baitState > 0.2 ? 0.6 : 0.2);

    const cands = [];
    for (const sp of SPECIES) {
      if (sp.esatori || sp.eventOnly) continue;
      const p = this.presence(sp, b.x, b.y, b.depth) * sp.rar;
      if (p < 0.02) continue;
      cands.push({ sp, h: 0.027 * p * mkF * tideF * baitF * shy });
    }
    // サバ回遊中はどの層でも食ってくる
    if (this.sabaActive() && b.depth > 0.5 && b.depth < 7) {
      cands.push({ sp: speciesById('saba'), h: 0.06 * baitF });
    }
    // 餌取り自体が掛かることもある
    let esaTotal = 0;
    const esaCands = [];
    for (const sp of SPECIES) {
      if (!sp.esatori) continue;
      const p = this.presence(sp, b.x, b.y, b.depth) * sp.rar * SEASONS[this.season].esatori;
      if (p < 0.05) continue;
      esaCands.push({ sp, h: 0.012 * p * baitF });
    }

    let total = 0;
    for (const c of cands) total += c.h;
    for (const c of esaCands) { total += c.h; c.esa = true; }
    if (total <= 0) return;
    if (Math.random() < total * step) {
      // 重み付きで魚種を選ぶ
      let r = Math.random() * total;
      let pick = null;
      for (const c of [...cands, ...esaCands]) { r -= c.h; if (r <= 0) { pick = c; break; } }
      if (!pick) pick = cands[0] || esaCands[0];
      const sp = pick.sp;
      let cm = lerp(sp.size[0], sp.size[1], Math.pow(Math.random(), 1.4));
      // 沖の深ダナはデカいグレ(尾長混じり)
      if (sp.offshoreBig) {
        const z = this.zoneScores(b.x, b.y);
        if (z.offshore > 0.5 && b.depth > 3.5) cm = Math.min(53, cm + z.offshore * rand(4, 16));
      }
      game.startBite(sp, Math.round(cm), !!pick.esa);
    }
  }
}
