'use strict';
// ================= ファイト(やり取り)・タモ入れ =================
class Fight {
  constructor(game, sp, cm, hookPos, harisuGou) {
    this.g = game;
    this.sp = sp;
    this.cm = cm;
    const cond = sp.cond || 1;
    this.w = Math.max(0.05, 0.018 * Math.pow(cm / 10, 3) * cond); // kg
    this.pull = sp.fight.pow * this.w;
    this.maxSta = 40 + this.w * 55 * sp.fight.sta;
    this.sta = this.maxSta;
    this.cap = harisuStr(harisuGou);
    this.pos = { x: hookPos.x, y: hookPos.y };
    this.heading = Math.atan2(-(PLAYER.y - hookPos.y), -(PLAYER.x - hookPos.x));
    this.depth = 3;
    this.tension = 0.4;
    this.overT = 0; this.nosare = 0; this.rub = 0; this.rubWarn = false;
    this.hookHP = 2.6 + Math.random() * 2;
    this.burst = 0; this.rest = 0.3;
    this.phase = 'fight';   // fight / landing / done
    this.result = null;     // catch / break / bara
    this.endMsg = '';
    this.misses = 0;
    this.landAngle = 0;
    this.tickT = 0;
    this.hazard = game.sea.nearestHazard(this.pos.x, this.pos.y);
    this.startBurst();
  }

  startBurst() {
    this.burst = rand(0.8, 2.4);
    const f = this.sp.fight;
    const rockP = f.rock * (this.sta / this.maxSta > 0.4 ? 1 : 0.5); // 疲れた魚は突っ込まない
    if (Math.random() < rockP) {
      this.hazard = this.g.sea.nearestHazard(this.pos.x, this.pos.y);
      this.target = { x: this.hazard.x, y: this.hazard.y };
    } else {
      this.target = { x: this.pos.x + rand(-20, 20), y: Math.max(3, this.pos.y - rand(5, 18)) };
    }
  }

  update(dt, holding) {
    if (this.phase === 'done') return;
    if (this.phase === 'landing') { this.updateLanding(dt); return; }
    const f = this.sp.fight;
    const staF = 0.3 + 0.7 * (this.sta / this.maxSta);

    if (this.burst > 0) {
      this.burst -= dt;
      if (this.burst <= 0) this.rest = rand(0.8, 3.0);
    } else {
      this.rest -= dt;
      if (this.rest <= 0 && this.sta > this.maxSta * 0.12) this.startBurst();
    }
    const bursting = this.burst > 0;

    // ---- テンション ----
    const pullKg = this.pull * (bursting ? 1.6 : 0.5) * staF + 0.2;
    // 竿の溜め: 強い引きはロッドが吸収し、ラインへの伝達は圧縮される
    const knee = this.cap * 0.55;
    const rodT = pullKg <= knee ? pullKg : knee + (pullKg - knee) * 0.45;
    const targetT = holding ? rodT + 0.5 : pullKg * 0.25;
    this.tension += (targetT - this.tension) * Math.min(1, dt * 4.5);

    // ドラグ音
    if (bursting && this.tension > this.cap * 0.5) {
      this.tickT -= dt;
      if (this.tickT <= 0) { this.g.audio.tick(); this.tickT = 0.09; }
    }

    // ---- 魚の移動 ----
    let desired;
    if (bursting) desired = Math.atan2(this.target.y - this.pos.y, this.target.x - this.pos.x);
    else desired = this.heading + rand(-0.6, 0.6);
    this.heading = angleLerp(this.heading, desired, dt * 2.2);
    if (holding) {
      // テンションで魚を矯める(根から引き剥がす)
      const away = Math.atan2(this.pos.y - this.hazard.y, this.pos.x - this.hazard.x);
      const turn = (this.tension / this.cap) * 3.2 / (0.5 + this.w * 0.45);
      this.heading = angleLerp(this.heading, away, clamp(turn * dt, 0, 0.12));
    }
    const spd = f.spd * (bursting ? 2.6 : 0.5) * staF * (holding ? (1 - 0.45 * Math.min(1, this.tension / this.cap)) : 1);
    let nx = this.pos.x + Math.cos(this.heading) * spd * dt;
    let ny = this.pos.y + Math.sin(this.heading) * spd * dt;
    if (!this.g.sea.isLand(nx, ny)) { this.pos.x = nx; this.pos.y = ny; }
    else this.heading += Math.PI / 2;
    this.pos.x = clamp(this.pos.x, 1, WORLD.W - 1);
    this.pos.y = clamp(this.pos.y, 1, WORLD.H - 1);

    // リールで寄せる(休んでいる時)
    if (holding && !bursting && this.tension < this.cap * 0.85) {
      const d = dist2d(PLAYER, this.pos);
      if (d > 2.5) {
        const toP = norm2(PLAYER.x - this.pos.x, PLAYER.y - this.pos.y);
        const rs = 1.6 * (this.tension > 0.3 ? 1 : 0.4);
        this.pos.x += toP.x * rs * dt;
        this.pos.y += toP.y * rs * dt;
      }
    }

    // ---- スタミナ ----
    this.sta -= this.tension * dt * 2.0 / (0.5 + this.w * 0.45);
    if (bursting) this.sta -= dt * 2.5;
    this.sta = Math.max(0, this.sta);
    this.depth = (0.2 + 0.8 * this.sta / this.maxSta) * Math.min(6, this.g.sea.depthAt(this.pos.x, this.pos.y) - 0.3);

    // ---- ラインブレイク ----
    if (this.tension > this.cap) {
      this.overT += dt * (1 + (this.tension - this.cap) * 2);
      if (this.overT > 0.7) return this.end('break', 'プツンッ！ ラインブレイク… ハリス' + this.g.rigCfg.gou + '号では止められなかった');
    } else this.overT = Math.max(0, this.overT - dt * 2);

    // ---- のされ ----
    if (bursting && holding && this.tension > this.cap * 0.92) {
      this.nosare += dt;
      if (this.nosare > 1.1) {
        this.nosare = 0;
        this.g.alert('のされた！ 竿が伸された！');
        this.pos.x += Math.cos(this.heading) * 3;
        this.pos.y += Math.sin(this.heading) * 3;
        this.tension *= 0.4;
        if (Math.random() < 0.25) return this.end('break', '竿をのされてラインブレイク！');
      }
    } else this.nosare = Math.max(0, this.nosare - dt);

    // ---- 口切れ(口の弱い魚) ----
    if (f.mouth && this.tension > this.cap * 0.6) {
      this.hookHP -= dt * 1.2;
      if (this.hookHP <= 0) return this.end('bara', 'フッ…と軽くなった。口切れでバラシ！');
    }

    // ---- 根ズレ ----
    const hz = this.g.sea.nearestHazard(this.pos.x, this.pos.y);
    if (hz.d < 1.6) {
      this.rub += dt * (0.5 + this.tension / this.cap) * (0.4 + 0.6 * Math.min(1, this.w));
      this.rubWarn = true;
      if (this.rub > 2.6) return this.end('break', 'ザラッ…根ズレでハリスが飛んだ！');
    } else {
      this.rubWarn = false;
      this.rub = Math.max(0, this.rub - dt * 0.4);
    }

    // ---- 浮かせたらタモ入れへ ----
    if (this.sta < this.maxSta * 0.16 && dist2d(PLAYER, this.pos) < 6) {
      this.phase = 'landing';
      this.anchor = { x: this.pos.x, y: this.pos.y };
      this.g.alert('浮いた！ タモ入れだ！(マウスでタモを寄せてクリック)');
    }
  }

  updateLanding(dt) {
    this.landAngle += dt * 1.3;
    const toP = norm2(PLAYER.x - this.anchor.x, PLAYER.y - this.anchor.y);
    if (dist2d(PLAYER, this.anchor) > 2.4) {
      this.anchor.x += toP.x * dt * 0.5;
      this.anchor.y += toP.y * dt * 0.5;
    }
    const surge = Math.sin(this.g.sea.wavePhase * 0.7) * this.g.sea.wave * 0.8;
    this.pos.x = this.anchor.x + Math.cos(this.landAngle) * 1.6 + surge * 0.4;
    this.pos.y = this.anchor.y + Math.sin(this.landAngle) * 1.0 + surge * 0.3;
    this.depth = 0.2;
  }

  tryScoop(p) {
    if (this.phase !== 'landing') return;
    if (Math.hypot(p.x - this.pos.x, p.y - this.pos.y) < 1.35) {
      this.end('catch', null);
    } else {
      this.misses++;
      this.g.log('タモ入れ失敗！ 魚が走った');
      this.anchor.x += rand(-3, 3);
      this.anchor.y -= 2;
      this.sta += 5;
      if (this.misses >= 4 && Math.random() < 0.4) {
        this.end('bara', 'タモ入れでもたついてフックアウト…');
      }
    }
  }

  end(result, msg) {
    this.phase = 'done';
    this.result = result;
    this.endMsg = msg;
    if (msg) this.g.alert(msg);
    if (result === 'break') this.g.audio.snap();
  }
}
