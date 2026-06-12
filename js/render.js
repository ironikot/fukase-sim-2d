'use strict';
// ================= 描画 =================
const S = WORLD.SCALE;
function wx(v) { return v * S; }

class Renderer {
  constructor(mainC, sideC, tideC) {
    this.mc = mainC; this.mctx = mainC.getContext('2d');
    this.sc = sideC; this.sctx = sideC.getContext('2d');
    this.tc = tideC; this.tctx = tideC ? tideC.getContext('2d') : null;
    this.bg = null; this.bgTide = -99;
    this.streaks = null;
    this.foam = [];
    this.alerts = [];
    this.lastRay = { x: 0, y: -1 };
  }

  alert(text) { this.alerts.push({ text, t: 3.2 }); }

  // ---------- メインビュー ----------
  drawMain(g) {
    const ctx = this.mctx, sea = g.sea;
    if (!this.bg || Math.abs(sea.tideLevel() - this.bgTide) > 0.08) this.rebuildBg(sea);
    ctx.drawImage(this.bg, 0, 0);
    this.drawStreaks(ctx, sea, g.dt);
    this.drawFoam(ctx, sea, g.dt);
    this.drawMakie(ctx, sea);
    this.drawPlayer(ctx, g);
    if (g.rig) this.drawRig(ctx, g);
    if (g.mode === 'fight' && g.fight) this.drawFight(ctx, g);
    if (g.aim.active) this.drawAim(ctx, g);
    this.drawHud(ctx, g);
    this.drawAlerts(ctx, g.dt);
  }

  rebuildBg(sea) {
    if (!this.bg) {
      this.bg = document.createElement('canvas');
      this.bg.width = this.mc.width; this.bg.height = this.mc.height;
    }
    this.bgTide = sea.tideLevel();
    const c = this.bg.getContext('2d');
    const cell = 4;
    for (let py = 0; py < this.bg.height; py += cell) {
      for (let px = 0; px < this.bg.width; px += cell) {
        const x = (px + 2) / S, y = (py + 2) / S;
        if (sea.isLand(x, y)) {
          const n = (Math.sin(px * 1.7) + Math.sin(py * 2.3)) * 4;
          c.fillStyle = `rgb(${72 + n | 0},${66 + n | 0},${60 + n | 0})`;
        } else {
          const d = sea.depthAt(x, y);
          const t = clamp(d / 12, 0, 1);
          const r = lerp(58, 6, t), gg = lerp(138, 38, t), b = lerp(155, 78, t);
          c.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
        }
        c.fillRect(px, py, cell, cell);
      }
    }
    // 岩の名前
    c.font = '11px sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.55)';
    for (const rk of sea.rocks) {
      if (sea.emergent(rk)) c.fillText(rk.name, wx(rk.x) - 14, wx(rk.y) - wx(rk.r) - 4);
      else c.fillText('(' + rk.name + ')', wx(rk.x) - 18, wx(rk.y) - wx(rk.r) - 4);
    }
  }

  drawStreaks(ctx, sea, dt) {
    if (!this.streaks) {
      this.streaks = [];
      for (let i = 0; i < 220; i++) this.streaks.push(this.newStreak(sea));
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const p of this.streaks) {
      const v = sea.currentAt(p.x, p.y, 0.3);
      ctx.moveTo(wx(p.x), wx(p.y));
      ctx.lineTo(wx(p.x) - v.x * 16, wx(p.y) - v.y * 16);
      p.x += v.x * dt * 6; p.y += v.y * dt * 6;
      p.life -= dt;
      if (p.life <= 0 || sea.isLand(p.x, p.y) || p.x < 0 || p.x > WORLD.W || p.y < 0) {
        Object.assign(p, this.newStreak(sea));
      }
    }
    ctx.stroke();
  }

  newStreak(sea) {
    for (let i = 0; i < 8; i++) {
      const x = rand(1, WORLD.W - 1), y = rand(1, WORLD.H - 5);
      if (!sea.isLand(x, y)) return { x, y, life: rand(2, 6) };
    }
    return { x: 5, y: 5, life: 3 };
  }

  drawFoam(ctx, sea, dt) {
    // サラシのグロー
    for (const rk of sea.rocks) {
      const over = sea.waterOver(rk);
      if (over > 0.5) continue;
      const inten = Math.min(1, sea.wave / 1.4) * (over > -0.3 && over < 0.4 ? 1.3 : 1);
      const pulse = 0.75 + 0.25 * Math.sin(sea.wavePhase * 0.8);
      const rad = wx(rk.r + 2.2);
      const grd = ctx.createRadialGradient(wx(rk.x), wx(rk.y), wx(rk.r) * 0.4, wx(rk.x), wx(rk.y), rad);
      grd.addColorStop(0, `rgba(255,255,255,${0.45 * inten * pulse})`);
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(wx(rk.x), wx(rk.y), rad, 0, Math.PI * 2); ctx.fill();
    }
    // 岸沿いの白帯
    ctx.fillStyle = `rgba(255,255,255,${0.20 * Math.min(1, sea.wave / 1.4)})`;
    ctx.beginPath();
    for (let x = 0; x <= WORLD.W; x += 2) {
      const ey = sea.landEdgeY(x) - 0.2 - Math.max(0, Math.sin(sea.wavePhase * 0.8 + x * 0.5)) * sea.wave * 1.2;
      if (x === 0) ctx.moveTo(wx(x), wx(ey)); else ctx.lineTo(wx(x), wx(ey));
    }
    for (let x = WORLD.W; x >= 0; x -= 2) ctx.lineTo(wx(x), wx(sea.landEdgeY(x)));
    ctx.fill();
    // 泡パーティクル
    if (this.foam.length < 420) {
      for (const rk of sea.rocks) {
        if (sea.waterOver(rk) > 0.5) continue;
        if (Math.random() < sea.wave * 0.5) {
          const a = rand(0, Math.PI * 2);
          this.foam.push({ x: rk.x + Math.cos(a) * rk.r, y: rk.y + Math.sin(a) * rk.r, life: rand(1, 2.5), max: 2.5, r: rand(1.5, 4) });
        }
      }
      for (let i = 0; i < 3; i++) {
        if (Math.random() < sea.wave * 0.6) {
          const x = rand(2, WORLD.W - 2);
          this.foam.push({ x, y: sea.landEdgeY(x) - rand(0, 1.5), life: rand(1, 2.5), max: 2.5, r: rand(1.5, 4) });
        }
      }
    }
    for (let i = this.foam.length - 1; i >= 0; i--) {
      const p = this.foam[i];
      p.life -= dt;
      if (p.life <= 0) { this.foam.splice(i, 1); continue; }
      const away = sea.awayFromStructure(p.x, p.y);
      const c = sea.currentAt(p.x, p.y, 0);
      p.x += (away.x * 0.5 * sea.wave + c.x) * dt;
      p.y += (away.y * 0.5 * sea.wave + c.y) * dt;
      ctx.fillStyle = `rgba(255,255,255,${0.5 * p.life / p.max})`;
      ctx.beginPath(); ctx.arc(wx(p.x), wx(p.y), p.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawMakie(ctx, sea) {
    for (const p of sea.makie) {
      const a = (p.life / 120) * clamp(1 - p.d / 9, 0.15, 1) * 0.7;
      ctx.fillStyle = `rgba(150,95,45,${a})`;
      const r = 2.5 - p.d * 0.15;
      ctx.fillRect(wx(p.x) - r / 2, wx(p.y) - r / 2, r, r);
    }
  }

  drawPlayer(ctx, g) {
    const px = wx(PLAYER.x), py = wx(PLAYER.y);
    ctx.fillStyle = '#ffd27a';
    ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd27a';
    ctx.lineWidth = 2;
    // 竿
    let tip = { x: px, y: py - 16 };
    if (g.rig) {
      const d = norm2(g.rig.float.x - PLAYER.x, g.rig.float.y - PLAYER.y);
      tip = { x: px + d.x * 22, y: py + d.y * 22 };
    } else if (g.mode === 'fight' && g.fight) {
      const d = norm2(g.fight.pos.x - PLAYER.x, g.fight.pos.y - PLAYER.y);
      tip = { x: px + d.x * 22, y: py + d.y * 22 };
    }
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    this.rodTip = tip;
  }

  drawRig(ctx, g) {
    const rig = g.rig, f = rig.float;
    // 道糸
    ctx.strokeStyle = g.holdLine ? 'rgba(255,255,220,0.75)' : 'rgba(255,255,255,0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.rodTip.x, this.rodTip.y);
    const mx = (this.rodTip.x + wx(f.x)) / 2, my = (this.rodTip.y + wx(f.y)) / 2 + (g.holdLine ? 2 : 14);
    ctx.quadraticCurveTo(mx, my, wx(f.x), wx(f.y));
    ctx.stroke();
    // ウキ
    let bob = Math.sin(g.sea.wavePhase * 0.9 + f.x) * 1.5;
    let under = f.depth > 0.3;
    let r = 5;
    if (g.bite) {
      const b = g.bite;
      if (b.t < b.preDur) { bob += Math.sin(b.t * 25) * 3; }
      else { under = true; r = 3.5; }
    }
    if (g.nudgeT > 0) bob += Math.sin(g.nudgeT * 40) * 2.5;
    if (under) {
      ctx.fillStyle = 'rgba(255,120,40,0.45)';
      ctx.beginPath(); ctx.arc(wx(f.x), wx(f.y) + bob, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(wx(f.x), wx(f.y), r + 4 + Math.sin(g.sea.wavePhase) * 2, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.fillStyle = '#ff6a1e';
      ctx.beginPath(); ctx.arc(wx(f.x), wx(f.y) + bob, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe04a';
      ctx.beginPath(); ctx.arc(wx(f.x), wx(f.y) + bob, 2, 0, Math.PI * 2); ctx.fill();
    }
    if (g.holdLine) {
      ctx.fillStyle = 'rgba(255,255,160,0.9)';
      ctx.font = '11px sans-serif';
      ctx.fillText('張り', wx(f.x) + 8, wx(f.y) - 8);
    }
    if (rig.messed) {
      ctx.fillStyle = '#ff8080';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('絡んだ!', wx(f.x) + 8, wx(f.y) + 4);
    }
  }

  drawAim(ctx, g) {
    const a = g.aim;
    const px = wx(PLAYER.x), py = wx(PLAYER.y);
    const dir = norm2(g.mouse.wx - PLAYER.x, g.mouse.wy - PLAYER.y);
    const dist = a.power * a.maxDist;
    const tx = PLAYER.x + dir.x * dist, ty = PLAYER.y + dir.y * dist;
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = a.kind === 'makie' ? 'rgba(220,170,90,0.8)' : 'rgba(140,220,255,0.8)';
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(wx(tx), wx(ty)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(wx(tx), wx(ty), wx(a.scatter), 0, Math.PI * 2); ctx.stroke();
    // パワーゲージ
    if (a.charging) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(px - 30, py - 38, 60, 10);
      ctx.fillStyle = a.power > 0.85 ? '#ff5050' : '#6aff6a';
      ctx.fillRect(px - 28, py - 36, 56 * a.power, 6);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '12px sans-serif';
    ctx.fillText(a.kind === 'makie' ? '撒き餌: 押して溜めて離す' : '投入: 押して溜めて離す', px - 60, py + 22);
  }

  drawFight(ctx, g) {
    const ft = g.fight;
    const fx = wx(ft.pos.x), fy = wx(ft.pos.y);
    // ライン
    ctx.strokeStyle = ft.tension > ft.cap * 0.85 ? 'rgba(255,90,90,0.9)' : 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(this.rodTip.x, this.rodTip.y); ctx.lineTo(fx, fy); ctx.stroke();
    // 魚影
    const len = Math.max(12, ft.cm * 0.26);
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(ft.heading);
    const surf = ft.phase === 'landing';
    ctx.fillStyle = surf ? 'rgba(200,210,220,0.85)' : 'rgba(20,30,40,0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, len / 2, len / 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    const tw = Math.sin(g.tNow * 14) * len / 6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0); ctx.lineTo(-len / 2 - len / 4, tw); ctx.lineTo(-len / 2 - len / 4, -tw * 0.5);
    ctx.fill();
    ctx.restore();
    if (ft.burst > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(fx, fy, len * 0.7 + Math.sin(g.tNow * 20) * 3, 0, Math.PI * 2); ctx.stroke();
    }
    if (ft.rubWarn) {
      ctx.fillStyle = '#ff6060';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('⚠ 根ズレ注意!', fx + 12, fy - 10);
    }
    // タモ入れ
    if (ft.phase === 'landing') {
      const np = g.netPos;
      ctx.strokeStyle = 'rgba(120,255,160,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(wx(np.x), wx(np.y), wx(1.35), 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx(PLAYER.x), wx(PLAYER.y)); ctx.lineTo(wx(np.x), wx(np.y)); ctx.stroke();
      ctx.lineWidth = 1;
    }
    // ゲージ
    const cw = this.mc.width;
    const bx = cw / 2 - 160, by = this.mc.height - 64;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx - 10, by - 22, 340, 60);
    ctx.fillStyle = '#ccc'; ctx.font = '11px sans-serif';
    ctx.fillText('テンション (ハリス' + g.rigCfg.gou + '号 限界' + ft.cap.toFixed(1) + 'kg)', bx, by - 8);
    ctx.fillStyle = '#333'; ctx.fillRect(bx, by - 4, 300, 12);
    const tr = clamp(ft.tension / (ft.cap * 1.15), 0, 1);
    ctx.fillStyle = tr > 0.78 ? '#ff4040' : tr > 0.55 ? '#ffcc40' : '#50d050';
    ctx.fillRect(bx, by - 4, 300 * tr, 12);
    ctx.strokeStyle = '#fff';
    const capX = bx + 300 * (1 / 1.15);
    ctx.beginPath(); ctx.moveTo(capX, by - 6); ctx.lineTo(capX, by + 10); ctx.stroke();
    ctx.fillStyle = '#9cf'; ctx.fillText('魚の体力', bx, by + 24);
    ctx.fillStyle = '#246'; ctx.fillRect(bx + 60, by + 16, 200, 8);
    ctx.fillStyle = '#4af'; ctx.fillRect(bx + 60, by + 16, 200 * ft.sta / ft.maxSta, 8);
    ctx.fillStyle = '#fff';
    ctx.fillText('距離 ' + dist2d(PLAYER, ft.pos).toFixed(1) + 'm', bx + 270, by + 24);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(g.mouseDown ? '【溜め中】離すと送る' : '左クリック長押し=溜める/巻く  離す=送る', bx, by + 36);
  }

  drawHud(ctx, g) {
    const sea = g.sea;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, this.mc.width, 24);
    ctx.fillStyle = '#eee';
    ctx.font = '12px sans-serif';
    const cur = sea.currentAt(40, 40, 0.3);
    const arrow = Math.abs(cur.x) > Math.abs(cur.y) ? (cur.x > 0 ? '→' : '←') : (cur.y > 0 ? '↓' : '↑');
    const spd = Math.hypot(cur.x, cur.y);
    let txt = '🕐 ' + fmtTime(sea.t) + (g.fast ? ' ⏩' : '') +
      '   ' + sea.shioName + '・' + (sea.tideRising() ? '上げ' : '下げ') +
      '   潮 ' + arrow + ' ' + spd.toFixed(2) + 'm/s' +
      '   風 ' + sea.windSpd.toFixed(0) + 'm  波 ' + sea.wave.toFixed(1) + 'm' +
      '   撒き餌 ×' + g.makieLeft +
      '   スコア ' + g.score;
    if (g.fm && g.fm.sabaActive()) txt += '   🐟青物回遊中!';
    ctx.fillText(txt, 8, 16);
    // モードヒント
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, this.mc.height - 20, this.mc.width, 20);
    ctx.fillStyle = '#bdf';
    const hints = {
      idle: '[1]撒き餌  [2]仕掛け投入  …右パネルで仕掛けを調整',
      aim: 'クリック長押しでパワーを溜めて、離して投げる ([Esc]キャンセル)',
      drift: 'アタリが出たら[クリック/Space]で合わせ！  [右クリック/Shift]長押し=ラインを張る  [1]撒き餌追加  [R]回収',
      fight: '魚とのやり取り中！ テンション管理だ',
    };
    ctx.fillText(hints[g.mode] || '', 8, this.mc.height - 6);
  }

  drawAlerts(ctx, dt) {
    let y = 70;
    for (let i = this.alerts.length - 1; i >= 0; i--) {
      const a = this.alerts[i];
      a.t -= dt;
      if (a.t <= 0) { this.alerts.splice(i, 1); continue; }
      const alpha = Math.min(1, a.t);
      ctx.font = 'bold 20px sans-serif';
      const w = ctx.measureText(a.text).width;
      ctx.fillStyle = `rgba(0,0,0,${0.5 * alpha})`;
      ctx.fillRect(this.mc.width / 2 - w / 2 - 12, y - 20, w + 24, 30);
      ctx.fillStyle = `rgba(255,230,140,${alpha})`;
      ctx.fillText(a.text, this.mc.width / 2 - w / 2, y);
      y += 36;
    }
  }

  // ---------- 水中断面ビュー ----------
  drawSide(g) {
    const ctx = this.sctx, W = this.sc.width, H = this.sc.height;
    const sea = g.sea;
    // 背景
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#1d4e6b');
    grd.addColorStop(1, '#06141f');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);

    let anchor = null, fish = null;
    if (g.rig) anchor = g.rig.float;
    else if (g.fight) { anchor = g.fight.pos; fish = g.fight; }

    if (!anchor) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '12px sans-serif';
      ctx.fillText('仕掛けを投入すると水中の様子が見える', 60, H / 2);
      return;
    }

    const rayDist = Math.max(0.1, dist2d(PLAYER, anchor));
    const ray = norm2(anchor.x - PLAYER.x, anchor.y - PLAYER.y);
    this.lastRay = ray;
    const L = Math.max(18, rayDist + 7);
    let maxBottom = 6;
    for (let i = 0; i <= 30; i++) {
      const d = sea.depthAt(PLAYER.x + ray.x * (L * i / 30), PLAYER.y + ray.y * (L * i / 30));
      if (d > maxBottom) maxBottom = d;
    }
    const maxD = Math.max(9, maxBottom + 0.5);
    const sx = d => 26 + d / L * (W - 40);
    const sy = z => 16 + z / maxD * (H - 44);

    // タナ目盛り
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '10px sans-serif';
    for (let z = 2; z < maxD; z += 2) {
      ctx.beginPath(); ctx.moveTo(20, sy(z)); ctx.lineTo(W, sy(z)); ctx.stroke();
      ctx.fillText(z + 'm', 2, sy(z) + 3);
    }
    // 海底
    ctx.fillStyle = '#3a3530';
    ctx.beginPath();
    ctx.moveTo(sx(0), H);
    for (let i = 0; i <= 40; i++) {
      const t = L * i / 40;
      const d = sea.depthAt(PLAYER.x + ray.x * t, PLAYER.y + ray.y * t);
      ctx.lineTo(sx(t), sy(d));
    }
    ctx.lineTo(sx(L), H);
    ctx.fill();
    // 水面
    ctx.strokeStyle = 'rgba(180,230,255,0.8)';
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = L * i / 60;
      const yy = sy(0) + Math.sin(sea.wavePhase * 0.8 + i * 0.5) * sea.wave * 2.5;
      if (i === 0) ctx.moveTo(sx(t), yy); else ctx.lineTo(sx(t), yy);
    }
    ctx.stroke();

    // 撒き餌(断面に近い粒子)
    for (const p of sea.makie) {
      const relx = (p.x - PLAYER.x) * ray.x + (p.y - PLAYER.y) * ray.y;
      const perp = Math.abs(-(p.x - PLAYER.x) * ray.y + (p.y - PLAYER.y) * ray.x);
      if (relx < 0 || relx > L || perp > 3.5) continue;
      const a = (p.life / 120) * (1 - perp / 3.5) * 0.8;
      ctx.fillStyle = `rgba(160,105,50,${a})`;
      ctx.fillRect(sx(relx) - 1, sy(p.d) - 1, 2.5, 2.5);
    }

    if (g.rig) this.drawSideRig(ctx, g, ray, sx, sy, L);
    if (fish) {
      const relx = clamp((fish.pos.x - PLAYER.x) * ray.x + (fish.pos.y - PLAYER.y) * ray.y, 0, L);
      this.drawFishSil(ctx, sx(relx), sy(fish.depth), fish.cm * 0.5, 0.9);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.moveTo(8, sy(0) - 10); ctx.lineTo(sx(relx), sy(fish.depth)); ctx.stroke();
    }

    // 魚の気配(雰囲気)
    if (g.rig && g.fm) {
      const b = g.rig.bait;
      const esa = g.fm.esatoriPressureAt(b.x, b.y, 1.5);
      const relB = clamp((b.x - PLAYER.x) * ray.x + (b.y - PLAYER.y) * ray.y, 0, L);
      const nEsa = Math.min(6, Math.floor(esa * 5));
      for (let i = 0; i < nEsa; i++) {
        const xx = sx(relB + Math.sin(g.tNow * 2 + i * 2.1) * 2.5);
        const yy = sy(0.8 + (i % 3) * 0.7 + Math.sin(g.tNow * 3 + i) * 0.3);
        this.drawFishSil(ctx, xx, yy, 5, 0.35);
      }
      const mej = speciesById('mejina');
      const mp = g.fm.presence(mej, b.x, b.y, b.depth);
      if (mp > 0.4) {
        const xx = sx(relB + Math.sin(g.tNow * 0.7) * 3);
        const yy = sy(clamp(b.depth + Math.sin(g.tNow * 0.5) * 1, 1, maxD - 1));
        this.drawFishSil(ctx, xx, yy, 14, 0.18);
      }
    }

    // 流れの矢印(表層/タナ) — 二枚潮の可視化
    if (g.rig) {
      const f = g.rig.float, b = g.rig.bait;
      const cs = sea.currentAt(f.x, f.y, 0.3);
      const cb = sea.currentAt(b.x, b.y, b.depth);
      const ps = cs.x * ray.x + cs.y * ray.y;
      const pb = cb.x * ray.x + cb.y * ray.y;
      this.drawArrow(ctx, W - 64, sy(0.6), ps, '表層');
      this.drawArrow(ctx, W - 64, sy(Math.max(1.8, b.depth)), pb, 'タナ');
      if (ps * pb < -0.002) {
        ctx.fillStyle = '#ff9090';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('二枚潮!', W - 64, sy(0.6) + 28);
      }
    }
  }

  drawArrow(ctx, x, y, v, label) {
    const len = clamp(v * 130, -34, 34);
    ctx.strokeStyle = 'rgba(140,220,255,0.9)';
    ctx.fillStyle = 'rgba(140,220,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - len, y); ctx.lineTo(x + len, y); ctx.stroke();
    const s = Math.sign(len) || 1;
    ctx.beginPath();
    ctx.moveTo(x + len, y);
    ctx.lineTo(x + len - 6 * s, y - 4);
    ctx.lineTo(x + len - 6 * s, y + 4);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.font = '10px sans-serif';
    ctx.fillText(label, x - 10, y - 7);
  }

  drawSideRig(ctx, g, ray, sx, sy, L) {
    const rig = g.rig, f = rig.float, b = rig.bait;
    const relF = clamp((f.x - PLAYER.x) * ray.x + (f.y - PLAYER.y) * ray.y, 0, L);
    const relB = clamp((b.x - PLAYER.x) * ray.x + (b.y - PLAYER.y) * ray.y, 0, L);
    const fX = sx(relF), fY = sy(f.depth);
    const bX = sx(relB), bY = sy(b.depth);
    // 道糸
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(8, sy(0) - 10);
    ctx.quadraticCurveTo((8 + fX) / 2, sy(0) + (g.holdLine ? 0 : 8), fX, fY);
    ctx.stroke();
    // ウキ止め
    if (rig.cfg.ukidome) {
      ctx.fillStyle = '#ffb030';
      ctx.fillRect(fX - 2, fY - 9, 4, 3);
    }
    // ウキ下のライン(たるみを曲線で表現)
    const slack = (1 - rig.taut) * 22;
    const driftDir = (bX >= fX ? 1 : -1);
    ctx.strokeStyle = rig.taut > 0.75 && rig.align > 0.3 ? 'rgba(160,255,160,0.8)' : 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(fX, fY);
    ctx.quadraticCurveTo((fX + bX) / 2 - driftDir * slack, (fY + bY) / 2 + slack * 0.5, bX, bY);
    ctx.stroke();
    // からまん棒
    const kt = clamp(rig.cfg.karamanbo / 4, 0.05, 0.5);
    const kX = lerp(fX, bX, kt), kY = lerp(fY, bY, kt);
    ctx.fillStyle = '#ff5050';
    ctx.fillRect(kX - 1.5, kY - 4, 3, 8);
    // ガン玉
    const slots = [0.45, 0.7, 0.92];
    for (let i = 0; i < 3; i++) {
      if (rig.cfg.gan[i] === 'なし') continue;
      const t = slots[i];
      const gX = lerp(fX, bX, t) - driftDir * slack * Math.sin(Math.PI * t) * 0.8;
      const gY = lerp(fY, bY, t) + slack * 0.5 * Math.sin(Math.PI * t);
      const r = 2 + ganW(rig.cfg.gan[i]) * 5;
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(gX, gY, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#888'; ctx.stroke();
    }
    // ウキ本体
    ctx.fillStyle = f.depth > 0.3 ? 'rgba(255,110,30,0.6)' : '#ff6a1e';
    ctx.beginPath();
    if (rig.cfg.shape === '棒ウキ') ctx.ellipse(fX, fY, 2.5, 9, 0, 0, Math.PI * 2);
    else if (rig.cfg.shape === '下ぶくれ') ctx.ellipse(fX, fY + 2, 5.5, 7, 0, 0, Math.PI * 2);
    else ctx.ellipse(fX, fY, 5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 刺し餌(オキアミ) — 残量は見えない仕様
    ctx.fillStyle = '#ffc09a';
    ctx.beginPath(); ctx.ellipse(bX, bY, 3.5, 2.2, 0.6, 0, Math.PI * 2); ctx.fill();
    if (rig.cfg.baitStyle === '抱き合わせ') {
      ctx.beginPath(); ctx.ellipse(bX + 4, bY + 2, 3.5, 2.2, 0.6, 0, Math.PI * 2); ctx.fill();
    }
    // 張り状態メーター
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(6, this.sc.height - 22, 170, 16);
    ctx.fillStyle = '#ccc'; ctx.font = '10px sans-serif';
    ctx.fillText('張り', 10, this.sc.height - 10);
    ctx.fillStyle = '#333'; ctx.fillRect(36, this.sc.height - 18, 100, 8);
    const q = clamp(rig.vis, 0, 1.05) / 1.05;
    ctx.fillStyle = q > 0.65 ? '#50d050' : q > 0.4 ? '#ffcc40' : '#ff7050';
    ctx.fillRect(36, this.sc.height - 18, 100 * q, 8);
    ctx.fillStyle = '#ccc';
    ctx.fillText(q > 0.65 ? '一直線!' : q > 0.4 ? 'まずまず' : 'ダブつき', 140, this.sc.height - 10);
    // タナ表示
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('餌の深さ ' + b.depth.toFixed(1) + 'm', this.sc.width - 90, this.sc.height - 10);
  }

  drawFishSil(ctx, x, y, len, alpha) {
    ctx.fillStyle = `rgba(60,80,100,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(x, y, len / 2, len / 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------- 潮位グラフ ----------
  drawTide(g) {
    if (!this.tctx) return;
    const ctx = this.tctx, W = this.tc.width, H = this.tc.height;
    const sea = g.sea;
    ctx.fillStyle = '#0a1822';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#3a8abf';
    ctx.beginPath();
    for (let i = 0; i <= W; i += 2) {
      const tm = 360 + (i / W) * 720; // 6:00-18:00
      const y = H / 2 - sea.tideLevel(tm) / Math.max(0.3, sea.tideAmp) * (H / 2 - 8);
      if (i === 0) ctx.moveTo(i, y); else ctx.lineTo(i, y);
    }
    ctx.stroke();
    const nx = (sea.t - 360) / 720 * W;
    const ny = H / 2 - sea.tideLevel() / Math.max(0.3, sea.tideAmp) * (H / 2 - 8);
    ctx.fillStyle = '#ffd040';
    ctx.beginPath(); ctx.arc(nx, ny, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9bc';
    ctx.font = '10px sans-serif';
    ctx.fillText('6時', 2, H - 3);
    ctx.fillText('18時', W - 26, H - 3);
    ctx.fillText(sea.shioName + ' 潮位' + (sea.tideLevel() >= 0 ? '+' : '') + sea.tideLevel().toFixed(2) + 'm', W / 2 - 40, 11);
  }
}
