'use strict';
// ================= 海・潮・流れ =================
class Sea {
  constructor(seasonName) {
    this.season = seasonName;
    this.temp = SEASONS[seasonName].temp;
    this.wave = rand(0.4, 1.5);            // 波高(m) → サラシ・離岸流の強さ
    this.windSpd = rand(0, 7);             // 風速(m/s)
    this.windDir = rand(0, Math.PI * 2);
    const shios = [
      { n: '大潮', amp: 1.0 }, { n: '中潮', amp: 0.8 }, { n: '小潮', amp: 0.5 },
      { n: '長潮', amp: 0.38 }, { n: '若潮', amp: 0.45 },
    ];
    const s = shios[Math.floor(Math.random() * shios.length)];
    this.shioName = s.n;
    this.tideAmp = s.amp * 0.8;            // 潮位振幅(m)
    this.tidePhase = rand(0, 745);
    this.t = 360;                          // 6:00スタート (分)
    this.wavePhase = 0;
    this.makie = [];                       // 撒き餌粒子
    this.deepPhase = rand(0, 1000);
    this.futaeBias = rand(-1.2, 1.2);      // 二枚潮の出やすさ(下層の振れ角)

    this.rocks = [
      { x: 58, y: 14, r: 4.5, top: 1.2, name: '沖磯' },
      { x: 14, y: 30, r: 3.2, top: 0.45, name: 'ハナレ' },
      { x: 30, y: 24, r: 3.5, top: -0.55, name: '沈み根' },
      { x: 47, y: 34, r: 2.6, top: -1.1, name: '沈み根2' },
    ];
    // 離岸流の水道: 手前(36,52)から沖(27,6)へ
    this.ripA = { x: 36, y: 52 };
    this.ripB = { x: 27, y: 6 };
  }

  update(dt) {
    this.t += dt;                          // 実1秒 = ゲーム内1分
    this.wavePhase += dt * 60 * (1.2 + this.wave * 0.5);
    // 撒き餌粒子の漂流
    for (let i = this.makie.length - 1; i >= 0; i--) {
      const p = this.makie[i];
      p.life -= dt * 60;
      if (p.life <= 0) { this.makie.splice(i, 1); continue; }
      const c = this.currentAt(p.x, p.y, p.d);
      p.x += c.x * dt * 60; p.y += c.y * dt * 60;
      p.d = Math.min(p.d + 0.045 * dt * 60, this.depthAt(p.x, p.y) - 0.2);
      if (this.isLand(p.x, p.y)) { this.makie.splice(i, 1); }
    }
  }

  tideLevel(tm) {
    if (tm === undefined) tm = this.t;
    return this.tideAmp * Math.sin(2 * Math.PI * (tm - this.tidePhase) / 745);
  }
  tideRate() { return Math.cos(2 * Math.PI * (this.t - this.tidePhase) / 745); } // -1..1
  tideRising() { return this.tideRate() > 0; }
  tideSpeedFactor() { return Math.abs(this.tideRate()); }

  landEdgeY(x) { return 53.5 - 1.8 * Math.sin(x * 0.22) - 1.0 * Math.sin(x * 0.045 + 2); }
  waterOver(rk) { return this.tideLevel() - rk.top; } // 岩の頭の上の水深(負=露出)
  emergent(rk) { return this.waterOver(rk) < 0.1; }

  isLand(x, y) {
    if (x < 0 || x > WORLD.W || y < 0) return true;
    if (y >= this.landEdgeY(x)) return true;
    for (const rk of this.rocks) {
      if (this.emergent(rk) && Math.hypot(x - rk.x, y - rk.y) < rk.r * 0.6) return true;
    }
    return false;
  }

  // 水深(潮位込み)
  depthAt(x, y) {
    const edge = this.landEdgeY(x);
    let d = 3.0 + Math.max(0, edge - y) * 0.20;
    d = Math.min(d, 12);
    d += this.tideLevel();
    for (const rk of this.rocks) {
      const ds = Math.hypot(x - rk.x, y - rk.y);
      if (ds < rk.r + 6) {
        const topD = Math.max(0.05, this.waterOver(rk));
        const slope = Math.max(0, ds - rk.r * 0.5) * 1.4;
        d = Math.min(d, topD + slope);
      }
    }
    return Math.max(0.3, d);
  }

  // 流れベクトル (depth: 水面=0)
  currentAt(x, y, depth) {
    const tf = this.tideSpeedFactor();
    const dir = this.tideRising() ? 1 : -1;
    let sp = 0.26 * (0.25 + 0.75 * tf);
    let vx = dir * sp, vy = dir > 0 ? -0.015 : 0.015;
    // 二枚潮: 下層(3.5m〜)は向きがズレる
    if (depth > 3.5) {
      const ang = this.futaeBias * Math.sin(this.t / 130 + this.deepPhase);
      const c = Math.cos(ang), s = Math.sin(ang);
      const nx = vx * c - vy * s, ny = vx * s + vy * c;
      vx = nx * 0.8; vy = ny * 0.8;
    }
    // 表層: 風による吹送流
    if (depth < 0.8) {
      vx += Math.cos(this.windDir) * this.windSpd * 0.016;
      vy += Math.sin(this.windDir) * this.windSpd * 0.016;
    }
    // 離岸流 (水面〜6m)
    if (depth < 6) {
      const rip = this.ripAt(x, y);
      if (rip > 0.02) {
        const ax = this.ripB.x - this.ripA.x, ay = this.ripB.y - this.ripA.y;
        const al = Math.hypot(ax, ay);
        const str = 0.34 * (0.35 + 0.65 * Math.min(1, this.wave / 1.3));
        vx += ax / al * str * rip;
        vy += ay / al * str * rip;
      }
    }
    // 磯まわりの流れの変形(回り込み)
    for (const rk of this.rocks) {
      const dx = x - rk.x, dy = y - rk.y;
      const ds = Math.hypot(dx, dy);
      if (ds < rk.r + 4 && ds > 0.3) {
        const f = (1 - (ds - rk.r) / 4) * 0.5;
        if (f > 0) {
          // 流れに対し岩を避ける接線成分
          const side = (dx * vy - dy * vx) > 0 ? 1 : -1;
          vx += (-dy / ds) * side * f * 0.18;
          vy += (dx / ds) * side * f * 0.18;
        }
      }
    }
    // サラシの払い出し(表層)
    if (depth < 1.5) {
      const sar = this.sarashiAt(x, y);
      if (sar > 0.05) {
        const pulse = 0.5 + 0.5 * Math.sin(this.wavePhase * 0.8);
        // 岸・岩から離れる向き
        const away = this.awayFromStructure(x, y);
        vx += away.x * sar * 0.3 * pulse;
        vy += away.y * sar * 0.3 * pulse;
      }
    }
    return { x: vx, y: vy };
  }

  // 構造物(岸・岩)から離れる単位ベクトル
  awayFromStructure(x, y) {
    let bx = 0, by = -1, bd = this.landEdgeY(x) - y;
    for (const rk of this.rocks) {
      if (!this.emergent(rk) && this.waterOver(rk) > 0.4) continue;
      const ds = Math.hypot(x - rk.x, y - rk.y) - rk.r;
      if (ds < bd) { bd = ds; const n = norm2(x - rk.x, y - rk.y); bx = n.x; by = n.y; }
    }
    return { x: bx, y: by };
  }

  // サラシの強さ 0..1 (波が岩・岸に当たって出る泡)
  sarashiAt(x, y) {
    const wv = Math.min(1, this.wave / 1.4);
    let s = 0;
    const dl = this.landEdgeY(x) - y; // 岸からの距離(海側+)
    if (dl > -1) s = Math.max(s, wv * Math.exp(-Math.pow(Math.max(0, dl) / 2.4, 2)));
    for (const rk of this.rocks) {
      const over = this.waterOver(rk);
      if (over > 0.5) continue; // 深く沈んだ根はサラシなし
      const awash = over > -0.3 && over < 0.4 ? 1.3 : 1.0; // 波を被る根はサラシ大
      const ds = Math.hypot(x - rk.x, y - rk.y) - rk.r;
      s = Math.max(s, wv * awash * Math.exp(-Math.pow(Math.max(0, ds) / 2.2, 2)));
    }
    return clamp(s, 0, 1);
  }

  // 離岸流の強さ 0..1
  ripAt(x, y) {
    const ax = this.ripB.x - this.ripA.x, ay = this.ripB.y - this.ripA.y;
    const al2 = ax * ax + ay * ay;
    let t = ((x - this.ripA.x) * ax + (y - this.ripA.y) * ay) / al2;
    t = clamp(t, 0, 1);
    const px = this.ripA.x + ax * t, py = this.ripA.y + ay * t;
    const dch = Math.hypot(x - px, y - py);
    const fade = t > 0.85 ? (1 - t) / 0.15 : 1; // 沖の終端で減衰
    return Math.exp(-Math.pow(dch / 3.2, 2)) * fade;
  }

  // 構造物までの距離(壁際判定)
  distToStructure(x, y) {
    let d = Math.abs(this.landEdgeY(x) - y);
    for (const rk of this.rocks) {
      if (this.waterOver(rk) > 2.5) continue;
      d = Math.min(d, Math.max(0, Math.hypot(x - rk.x, y - rk.y) - rk.r));
    }
    return d;
  }

  // 最寄りの根(ファイト時の危険地帯) — 沈み根も含む
  nearestHazard(x, y) {
    let best = null, bd = 1e9;
    // 岸際
    for (let dx = -6; dx <= 6; dx += 1.5) {
      const lx = clamp(x + dx, 1, WORLD.W - 1);
      const ly = this.landEdgeY(lx);
      const dd = Math.hypot(x - lx, y - ly);
      if (dd < bd) { bd = dd; best = { x: lx, y: ly }; }
    }
    for (const rk of this.rocks) {
      const dd = Math.max(0, Math.hypot(x - rk.x, y - rk.y) - rk.r);
      if (dd < bd) { bd = dd; const n = norm2(rk.x - x, rk.y - y); best = { x: rk.x - n.x * rk.r, y: rk.y - n.y * rk.r }; }
    }
    return { x: best.x, y: best.y, d: bd };
  }

  // 撒き餌
  throwMakie(x, y, scatter) {
    for (let i = 0; i < 22; i++) {
      const px = x + rand(-scatter, scatter), py = y + rand(-scatter, scatter);
      if (this.isLand(px, py)) continue;
      this.makie.push({ x: px, y: py, d: rand(0, 0.3), life: rand(90, 130) });
    }
    if (this.makie.length > 700) this.makie.splice(0, this.makie.length - 700);
  }

  makieDensityAt(x, y, d) {
    let sum = 0;
    for (const p of this.makie) {
      const h2 = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (h2 > 30) continue;
      sum += Math.exp(-h2 / (2.4 * 2.4)) * gauss(d, p.d, 1.7) * (p.life / 120) * 0.18;
    }
    return Math.min(1.5, sum);
  }

  // 岸寄りに効いている撒き餌量(餌取りの足止め判定)
  makieShoreDensity() {
    let n = 0;
    for (const p of this.makie) {
      if (this.landEdgeY(p.x) - p.y < 9) n += p.life / 120;
    }
    return Math.min(2, n / 30);
  }
}
