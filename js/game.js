'use strict';
// ================= ゲーム本体 =================
class Game {
  constructor() {
    this.state = 'title'; // title / play / result
    this.mode = 'idle';   // idle / aim / drift / fight
    this.cfg = {
      shape: 'どんぐり', buoyName: 'B', ukidome: true, tana: 3,
      karamanbo: 1.0, gou: 1.5, harisuLen: 3,
      gan: ['B', 'なし', 'なし'], baitStyle: '頭掛け',
    };
    this.sea = null; this.fm = null; this.rig = null; this.fight = null;
    this.rigCfg = this.cfg;
    this.bite = null;
    this.score = 0;
    this.catches = [];
    this.makieLeft = 70;
    this.fast = false;
    this.holdLine = false;
    this.mouseDown = false;
    this.nudgeT = 0;
    this.tNow = 0;
    this.dt = 0.016;
    this.aim = { active: false, charging: false, kind: 'makie', power: 0, t: 0, maxDist: 25, scatter: 1.5 };
    this.mouse = { x: 0, y: 0, wx: 40, wy: 30 };
    this.netPos = { x: PLAYER.x, y: PLAYER.y - 3 };
    // ヒント用カウンタ
    this.hintState = { noBite: 0, stolen: 0, intact: 0, futaeT: 0, sarashiMess: 0, ripRide: false };

    this.audio = new AudioFX();
    this.ui = new UI(this);
    this.renderer = new Renderer(
      document.getElementById('mainCanvas'),
      document.getElementById('sideCanvas'),
      null
    );
    this.bindInput();
    this.ui.showTitle();
    this.lastFrame = performance.now();
    requestAnimationFrame(() => this.loop());
  }

  // ---------- セッション ----------
  start(season) {
    this.season = season;
    this.sea = new Sea(season);
    this.fm = new FishManager(this.sea, season);
    this.rig = null; this.fight = null; this.bite = null;
    this.score = 0; this.catches = [];
    this.makieLeft = 70;
    this.mode = 'idle';
    this.fast = false;
    this.state = 'play';
    this.hintState = { noBite: 0, stolen: 0, intact: 0, futaeT: 0, sarashiMess: 0, ripRide: false };
    this.renderer.bg = null;
    this.ui.buildStatus();
    this.ui.buildCatches();
    this.ui.hideOverlay();
    this.renderer.tctx = null;
    if (this.ui.tideCanvas) {
      this.renderer.tc = this.ui.tideCanvas;
      this.renderer.tctx = this.ui.tideCanvas.getContext('2d');
    }
    this.log('=== ' + season + 'の磯に渡礁。6:00 実釣開始！ ===');
    this.log('本日: ' + this.sea.shioName + ' / 波' + this.sea.wave.toFixed(1) + 'm / 風' + this.sea.windSpd.toFixed(1) + 'm/s / 水温' + this.sea.temp + '℃');
    this.log('まずは[1]で撒き餌を打って様子を見よう');
    this.statusTimer = 0;
  }

  finishDay() {
    this.state = 'result';
    this.ui.showResult();
  }

  log(t) { this.ui.log(t); }
  alert(t) { this.renderer.alert(t); this.audio.alert(); }
  floatNudge() { this.nudgeT = 0.4; }

  // ---------- 入力 ----------
  bindInput() {
    const cv = document.getElementById('mainCanvas');
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousemove', e => {
      const r = cv.getBoundingClientRect();
      this.mouse.x = (e.clientX - r.left) * (cv.width / r.width);
      this.mouse.y = (e.clientY - r.top) * (cv.height / r.height);
      this.mouse.wx = this.mouse.x / WORLD.SCALE;
      this.mouse.wy = this.mouse.y / WORLD.SCALE;
      if (this.fight && this.fight.phase === 'landing') {
        const d = norm2(this.mouse.wx - PLAYER.x, this.mouse.wy - PLAYER.y);
        const dd = Math.min(5, Math.hypot(this.mouse.wx - PLAYER.x, this.mouse.wy - PLAYER.y));
        this.netPos = { x: PLAYER.x + d.x * dd, y: PLAYER.y + d.y * dd };
      }
    });
    cv.addEventListener('mousedown', e => {
      this.audio.init();
      if (this.state !== 'play') return;
      if (e.button === 2) {
        if (this.mode === 'drift') this.holdLine = true;
        return;
      }
      if (this.mode === 'aim') {
        this.aim.charging = true;
        this.aim.t = 0;
      } else if (this.mode === 'drift') {
        this.onAwase();
      } else if (this.mode === 'fight') {
        if (this.fight && this.fight.phase === 'landing') this.fight.tryScoop(this.netPos);
        else this.mouseDown = true;
      }
    });
    window.addEventListener('mouseup', e => {
      if (e.button === 2) { this.holdLine = false; return; }
      this.mouseDown = false;
      if (this.mode === 'aim' && this.aim.charging) this.throwNow();
    });
    window.addEventListener('keydown', e => {
      this.audio.init();
      if (this.state !== 'play') return;
      if (e.key === '1') this.enterAim('makie');
      else if (e.key === '2') this.enterAim('cast');
      else if (e.key === 'r' || e.key === 'R') this.retrieve();
      else if (e.key === 'Escape') { if (this.mode === 'aim') this.cancelAim(); }
      else if (e.key === 'f' || e.key === 'F') this.fast = !this.fast;
      else if (e.key === 'Shift') { if (this.mode === 'drift') this.holdLine = true; }
      else if (e.key === ' ') {
        e.preventDefault();
        if (this.mode === 'drift') this.onAwase();
      }
    });
    window.addEventListener('keyup', e => {
      if (e.key === 'Shift') this.holdLine = false;
    });
    document.getElementById('btnMakie').onclick = () => { this.audio.init(); this.enterAim('makie'); };
    document.getElementById('btnCast').onclick = () => { this.audio.init(); this.enterAim('cast'); };
    document.getElementById('btnRetrieve').onclick = () => this.retrieve();
    document.getElementById('btnFast').onclick = () => { this.fast = !this.fast; };
  }

  enterAim(kind) {
    if (this.state !== 'play') return;
    if (this.mode === 'fight') return;
    if (kind === 'cast' && this.rig) { this.log('仕掛けが入ったまま。先に[R]で回収しよう'); return; }
    if (kind === 'makie' && this.makieLeft <= 0) { this.log('撒き餌が尽きた…'); return; }
    this.prevMode = this.mode;
    this.mode = 'aim';
    this.aim.active = true;
    this.aim.kind = kind;
    this.aim.charging = false;
    this.aim.power = 0.5;
    this.aim.maxDist = kind === 'makie' ? 26 : 38;
    this.updateScatter();
  }

  cancelAim() {
    this.aim.active = false;
    this.aim.charging = false;
    this.mode = this.rig ? 'drift' : 'idle';
  }

  updateScatter() {
    const sea = this.sea;
    if (this.aim.kind === 'makie') {
      this.aim.scatter = 1.2 + sea.windSpd * 0.22;
    } else {
      const castW = 0.25 + buoyW(this.cfg.buoyName) + ganW(this.cfg.gan[0]) + ganW(this.cfg.gan[1]) + ganW(this.cfg.gan[2]);
      this.aim.scatter = clamp((0.6 + sea.windSpd * 0.35) / (0.5 + castW * 1.5), 0.3, 3.2);
    }
  }

  throwNow() {
    const a = this.aim;
    a.charging = false;
    a.active = false;
    const dir = norm2(this.mouse.wx - PLAYER.x, this.mouse.wy - PLAYER.y);
    const dist = a.power * a.maxDist;
    let tx = PLAYER.x + dir.x * dist + rand(-a.scatter, a.scatter) * 0.6;
    let ty = PLAYER.y + dir.y * dist + rand(-a.scatter, a.scatter) * 0.6;
    tx = clamp(tx, 1, WORLD.W - 1);
    ty = clamp(ty, 1, WORLD.H - 1);
    if (a.kind === 'makie') {
      this.makieLeft--;
      if (this.sea.isLand(tx, ty)) {
        this.log('磯の上に撒き餌が乗った…もったいない');
      } else {
        this.sea.throwMakie(tx, ty, 1 + a.scatter * 0.5);
        this.audio.plop();
      }
      this.mode = this.rig ? 'drift' : 'idle';
    } else {
      let baitPenalty = 1;
      if (this.sea.isLand(tx, ty)) {
        this.alert('磯の上に乗った！そっと引きずり落とす…');
        // 手前の水面へずらす
        for (let i = 0; i < 40; i++) {
          tx += (PLAYER.x - tx) * 0.08;
          ty += (PLAYER.y - 4 - ty) * 0.08;
          if (!this.sea.isLand(tx, ty)) break;
        }
        if (Math.random() < 0.5) baitPenalty = 0.3;
      }
      if (a.power > 0.95 && Math.random() < 0.25) baitPenalty = 0; // フルキャストで餌が飛んだ(気づけない)
      this.rigCfg = JSON.parse(JSON.stringify(this.cfg));
      this.rig = new RigSim(this.sea, this.rigCfg, tx, ty);
      this.rig.baitState = baitPenalty;
      this.messedWarned = false;
      this.snagWarned = false;
      this.tightWarned = false;
      this.audio.splash();
      this.mode = 'drift';
      if (this.rig.sinking) this.log('仕掛け投入。沈め釣り設定 — ウキごと馴染ませてラインでアタリを取る');
      else this.log('仕掛け投入。流していく…');
    }
  }

  retrieve() {
    if (this.mode === 'fight') return;
    if (!this.rig) return;
    this.aim.active = false;
    this.aim.charging = false;
    const rig = this.rig;
    if (rig.snagged) {
      if (Math.random() < 0.5) this.log('回収…根掛かりが外れた！仕掛けは無事');
      else this.log('回収…根掛かりでハリスから切れた。仕掛けを組み直す');
    } else if (rig.hookCut) {
      this.log('回収…ハリスがスパッと切られている！フグかダツの仕業か');
      this.hintState.stolen++;
    } else if (rig.messed) {
      this.log('回収…サラシに揉まれて仕掛けがグチャグチャだ。組み直し');
      this.hintState.sarashiMess++;
    } else if (rig.baitState > 0.85) {
      this.log('回収…餌は丸残り。タナが合ってない？それとも時合待ちか');
      this.hintState.intact++;
      this.hintState.stolen = 0;
    } else if (rig.baitState > 0.25) {
      this.log('回収…餌がかじられている！何かいるぞ');
    } else {
      this.log('回収…素針だ。餌取りか、アタリを見逃したか');
      this.hintState.stolen++;
      this.hintState.intact = 0;
    }
    this.rig = null;
    this.bite = null;
    this.holdLine = false;
    this.mode = 'idle';
  }

  // ---------- アタリ・合わせ ----------
  startBite(sp, cm, esaSmall) {
    if (this.bite || !this.rig) return;
    const vis = this.rig.vis;
    this.bite = {
      sp, cm, esaSmall,
      t: 0,
      preDur: esaSmall ? rand(0.3, 0.6) : rand(0.7, 1.6),
      mainDur: (0.5 + 0.9 * vis) * (esaSmall ? 0.45 : 1),
    };
    if (this.rig.sinking && this.rig.float.depth > 0.6) {
      this.alert(this.holdLine ? 'ライン走った！！' : 'ラインがパラパラと走る…！');
    }
  }

  updateBite(dt) {
    const b = this.bite;
    if (!b) return;
    b.t += dt;
    if (b.t > b.preDur + b.mainDur) {
      // 合わせなかった
      if (Math.random() < (b.sp.esatori ? 0.85 : 0.5)) {
        this.rig.baitState = Math.max(0, this.rig.baitState - rand(0.6, 1));
      }
      this.bite = null;
    }
  }

  onAwase() {
    if (this.mode !== 'drift' || !this.rig) return;
    const b = this.bite;
    if (!b) {
      // 空合わせ: 仕掛けが少し浮く
      this.rig.bait.depth = Math.max(0.5, this.rig.bait.depth - 0.6);
      return;
    }
    const rig = this.rig;
    if (b.t < b.preDur) {
      // 早合わせ
      if (Math.random() < 0.15) { this.hookFish(b); return; }
      this.log('合わせが早い！すっぽ抜けた');
      if (Math.random() < 0.4) rig.baitState = Math.max(0, rig.baitState - 0.7);
      this.bite = null;
      return;
    }
    // 本アタリ中
    const style = BAIT_STYLES[rig.cfg.baitStyle];
    const p = clamp((0.5 + 0.45 * rig.vis) * (style.bite > 1.1 ? 1.08 : 1), 0, 0.93);
    if (Math.random() < p) this.hookFish(b);
    else {
      this.log('すっぽ抜け！…仕掛けが浮いた');
      if (Math.random() < 0.5) rig.baitState = Math.max(0, rig.baitState - 0.7);
      this.bite = null;
    }
  }

  hookFish(b) {
    const sp = b.sp;
    this.bite = null;
    if (sp.cut && sp.id === 'datsu' && Math.random() < 0.35) {
      this.alert('ダツだ！鋭い歯でハリスが飛んだ！');
      this.rig = null;
      this.mode = 'idle';
      return;
    }
    this.alert('ヒット！！ ' + (b.cm > 35 ? 'デカい！！' : ''));
    this.audio.chime();
    const hookPos = { x: this.rig.bait.x, y: this.rig.bait.y };
    this.fight = new Fight(this, sp, b.cm, hookPos, this.rigCfg.gou);
    this.rig = null;
    this.holdLine = false;
    this.fast = false;
    this.mode = 'fight';
    this.netPos = { x: PLAYER.x, y: PLAYER.y - 3 };
  }

  resolveFight() {
    const ft = this.fight;
    if (ft.result === 'catch') {
      const pts = Math.max(1, Math.round(ft.sp.pts * Math.pow(ft.cm / ft.sp.ref, 2.2)));
      this.score += pts;
      const c = { name: ft.sp.name, cm: ft.cm, kg: ft.w, pts, time: fmtTime(this.sea.t) };
      this.catches.push(c);
      this.ui.addCatch(c);
      this.alert('🎣 ' + ft.sp.name + ' ' + ft.cm + 'cm キャッチ！ +' + pts + '点');
      this.log(ft.sp.name + ' ' + ft.cm + 'cm (' + ft.w.toFixed(2) + 'kg) を取り込んだ！ +' + pts + '点');
      this.audio.chime();
      this.hintState.noBite = 0;
    } else {
      this.log(ft.endMsg || 'バラした…');
    }
    this.fight = null;
    this.mode = 'idle';
  }

  // ---------- ヒントエンジン ----------
  updateHints(dt) {
    const hs = this.hintState;
    if (this.mode === 'drift' && !this.bite) hs.noBite += dt;
    if (this.rig && this.rig.align < -0.15) hs.futaeT += dt; else hs.futaeT = Math.max(0, this.hintState.futaeT - dt);
    if (this.rig && this.sea.ripAt(this.rig.float.x, this.rig.float.y) > 0.5 && !hs.ripRide) {
      hs.ripRide = true;
      this.log('離岸流に乗った！このまま沖まで送り込めばデカいのがいるかも');
    }
    if (this.rig && this.sea.ripAt(this.rig.float.x, this.rig.float.y) < 0.2) hs.ripRide = false;

    this.hintTimer = (this.hintTimer || 0) + dt;
    if (this.hintTimer < 5) return;
    this.hintTimer = 0;
    let hint = null;
    if (hs.stolen >= 2) hint = '餌が瞬殺されている。手前に撒き餌を打って餌取りを足止めし、仕掛けはその先の沖へ';
    else if (hs.futaeT > 12) hint = 'ウキだけ先行している…二枚潮だ。ガン玉をハリ元に追加するか、00ウキの沈め釣りで下の潮を掴め';
    else if (hs.sarashiMess >= 1) hint = 'サラシの芯は仕掛けが揉まれる。サラシの際(払い出しの筋)に乗せよう。からまん棒の位置も効く';
    else if (hs.intact >= 2) hint = '餌が丸残り＝魚はいるのにタナが合っていないかも。タナを1m刻みで変えて探ろう';
    else if (hs.noBite > 240) hint = '沈黙が続く…潮が動き出すタイミングや朝夕マズメが時合。撒き餌を切らさず打ち返そう';
    else if (this.rig && this.rig.vis < 0.4) hint = '仕掛けがダブついてアタリが出にくい。右クリック/Shiftで張って餌を先行させよう';
    if (hint) this.ui.setHint(hint);
    if (hs.sarashiMess >= 1) hs.sarashiMess = 0;
  }

  // ---------- メインループ ----------
  loop() {
    const now = performance.now();
    let dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.dt = dt;
    this.tNow = now / 1000;
    if (this.state === 'play') this.update(dt);
    if (this.state === 'play') {
      this.renderer.drawMain(this);
      this.renderer.drawSide(this);
      this.statusTimer = (this.statusTimer || 0) + dt;
      if (this.statusTimer > 0.5) {
        this.statusTimer = 0;
        this.ui.refreshStatus();
        this.renderer.drawTide(this);
      }
    }
    requestAnimationFrame(() => this.loop());
  }

  update(dt) {
    // 早送りはアタリ・ファイト中は無効
    if (this.bite || this.mode === 'fight') this.fastBlocked = true; else this.fastBlocked = false;
    const speed = (this.fast && !this.fastBlocked) ? 4 : 1;
    const sdt = dt * speed;
    this.sea.update(sdt);
    this.nudgeT = Math.max(0, this.nudgeT - dt);

    if (this.sea.t >= 1080 && this.mode !== 'fight') { this.finishDay(); return; }

    if (this.aim.active) {
      if (this.aim.charging) {
        this.aim.t += dt;
        const ph = (this.aim.t * 1.1) % 2;
        this.aim.power = ph < 1 ? ph : 2 - ph;
      }
      this.updateScatter();
    }

    if (this.mode === 'drift' && this.rig) {
      const rig = this.rig;
      rig.lineTight = dist2d(PLAYER, rig.float) > 46;
      if (rig.lineTight && !this.tightWarned) {
        this.tightWarned = true;
        this.log('道糸がいっぱいだ。これ以上流せない。[R]で回収');
      }
      rig.update(sdt, this.holdLine);
      if (rig.messed && !this.messedWarned) {
        this.messedWarned = true;
        this.alert('サラシに揉まれて仕掛けがグチャグチャに！[R]で回収');
      }
      if (rig.snagged && !this.snagWarned) {
        this.snagWarned = true;
        this.alert('根掛かりした！[R]で回収');
      }
      this.fm.update(sdt, this);
      if (this.bite) this.updateBite(dt);
    }

    if (this.mode === 'fight' && this.fight) {
      this.fight.update(dt, this.mouseDown);
      if (this.fight.phase === 'done') this.resolveFight();
    }

    this.updateHints(dt);
  }
}

window.addEventListener('load', () => { window.game = new Game(); });
