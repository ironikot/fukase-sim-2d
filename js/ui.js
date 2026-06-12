'use strict';
// ================= DOM UI =================
class UI {
  constructor(game) {
    this.g = game;
    this.logEl = document.getElementById('log');
    this.buildTabs();
    this.buildTackle();
    this.buildHelp();
  }

  buildTabs() {
    const names = ['仕掛け', '状況', '釣果', '遊び方'];
    const tabBar = document.getElementById('tabs');
    const bodies = document.getElementById('tabBodies');
    this.tabBtns = {};
    this.tabDivs = {};
    for (const n of names) {
      const b = document.createElement('button');
      b.textContent = n;
      b.className = 'tabBtn';
      b.onclick = () => this.showTab(n);
      tabBar.appendChild(b);
      this.tabBtns[n] = b;
      const d = document.createElement('div');
      d.className = 'tabBody';
      d.style.display = 'none';
      bodies.appendChild(d);
      this.tabDivs[n] = d;
    }
    this.showTab('仕掛け');
  }

  showTab(name) {
    for (const n in this.tabDivs) {
      this.tabDivs[n].style.display = n === name ? 'block' : 'none';
      this.tabBtns[n].classList.toggle('active', n === name);
    }
  }

  // ---------- 仕掛けタブ ----------
  buildTackle() {
    const d = this.tabDivs['仕掛け'];
    const cfg = this.g.cfg;
    const row = (label, el) => {
      const r = document.createElement('div');
      r.className = 'row';
      const l = document.createElement('label');
      l.textContent = label;
      r.appendChild(l); r.appendChild(el);
      d.appendChild(r);
      return r;
    };
    const sel = (opts, val, fn) => {
      const s = document.createElement('select');
      for (const o of opts) {
        const op = document.createElement('option');
        op.value = o; op.textContent = o;
        s.appendChild(op);
      }
      s.value = val;
      s.onchange = () => { fn(s.value); this.refreshSummary(); };
      return s;
    };

    // ウキ
    this.shapeSel = sel(Object.keys(FLOAT_SHAPES), cfg.shape, v => { cfg.shape = v; this.shapeDesc.textContent = FLOAT_SHAPES[v].desc; });
    row('ウキ形状', this.shapeSel);
    this.shapeDesc = document.createElement('div');
    this.shapeDesc.className = 'desc';
    this.shapeDesc.textContent = FLOAT_SHAPES[cfg.shape].desc;
    d.appendChild(this.shapeDesc);
    row('ウキ浮力', sel(FLOAT_BUOY.map(b => b.name), cfg.buoyName, v => cfg.buoyName = v));

    // ウキ止め・タナ
    const ukRow = document.createElement('div'); ukRow.className = 'row';
    const ukL = document.createElement('label'); ukL.textContent = 'ウキ止め';
    const ukC = document.createElement('input'); ukC.type = 'checkbox'; ukC.checked = cfg.ukidome;
    this.tanaWrap = document.createElement('span');
    const tanaR = document.createElement('input');
    tanaR.type = 'range'; tanaR.min = 1; tanaR.max = 10; tanaR.step = 0.5; tanaR.value = cfg.tana;
    const tanaV = document.createElement('span'); tanaV.textContent = ' タナ ' + cfg.tana + 'm';
    tanaR.oninput = () => { cfg.tana = parseFloat(tanaR.value); tanaV.textContent = ' タナ ' + cfg.tana + 'm'; };
    this.tanaWrap.appendChild(tanaR); this.tanaWrap.appendChild(tanaV);
    ukC.onchange = () => {
      cfg.ukidome = ukC.checked;
      this.tanaWrap.style.display = ukC.checked ? 'inline' : 'none';
      ukNote.textContent = ukC.checked ? '' : '全遊動: 餌がゆっくり沈み続け、タナを広く探れる';
      this.refreshSummary();
    };
    ukRow.appendChild(ukL); ukRow.appendChild(ukC); ukRow.appendChild(this.tanaWrap);
    d.appendChild(ukRow);
    const ukNote = document.createElement('div'); ukNote.className = 'desc';
    d.appendChild(ukNote);

    // からまん棒
    const kmR = document.createElement('input');
    kmR.type = 'range'; kmR.min = 0.3; kmR.max = 2.0; kmR.step = 0.1; kmR.value = cfg.karamanbo;
    const kmV = document.createElement('span'); kmV.textContent = ' ' + cfg.karamanbo.toFixed(1) + 'm';
    kmR.oninput = () => { cfg.karamanbo = parseFloat(kmR.value); kmV.textContent = ' ' + cfg.karamanbo.toFixed(1) + 'm'; };
    const kmWrap = document.createElement('span'); kmWrap.appendChild(kmR); kmWrap.appendChild(kmV);
    row('からまん棒(ウキ下)', kmWrap);

    // ハリス
    row('ハリス', sel(HARISU.map(h => h.gou + '号'), cfg.gou + '号', v => cfg.gou = parseFloat(v)));

    // ガン玉
    const ganNames = GAN_DAMA.map(g => g.name);
    const ganLabels = ['ガン玉① 直下', 'ガン玉② ハリス中央', 'ガン玉③ ハリ元'];
    for (let i = 0; i < 3; i++) {
      const idx = i;
      row(ganLabels[i], sel(ganNames, cfg.gan[i], v => cfg.gan[idx] = v));
    }

    // 刺し餌
    row('刺し餌(オキアミ)', sel(Object.keys(BAIT_STYLES), cfg.baitStyle, v => { cfg.baitStyle = v; this.baitDesc.textContent = BAIT_STYLES[v].desc; }));
    this.baitDesc = document.createElement('div');
    this.baitDesc.className = 'desc';
    this.baitDesc.textContent = BAIT_STYLES[cfg.baitStyle].desc;
    d.appendChild(this.baitDesc);

    // サマリー
    this.summary = document.createElement('div');
    this.summary.className = 'summary';
    d.appendChild(this.summary);
    const note = document.createElement('div');
    note.className = 'desc';
    note.textContent = '※変更は次の投入から反映';
    d.appendChild(note);
    this.refreshSummary();
  }

  refreshSummary() {
    const cfg = this.g.cfg;
    const total = ganW(cfg.gan[0]) + ganW(cfg.gan[1]) + ganW(cfg.gan[2]);
    const fb = buoyW(cfg.buoyName);
    const rest = fb - total;
    let state;
    if (rest > 0.08) state = '🎈 余浮力大きめ。アタリは出にくいが波に強い';
    else if (rest > -0.02) state = '⚖️ ほぼトントン。感度よし';
    else state = '🌀 ウキごとゆっくり沈む【沈め釣り】二枚潮に強い。アタリはラインで取る';
    this.summary.innerHTML =
      'ガン玉合計 ' + total.toFixed(2) + 'g / ウキ浮力 ' + (fb >= 0 ? '+' : '') + fb.toFixed(2) + 'g<br>' + state;
  }

  // ---------- 状況タブ ----------
  buildStatus() {
    const d = this.tabDivs['状況'];
    d.innerHTML = '';
    this.statusEl = document.createElement('div');
    d.appendChild(this.statusEl);
    this.tideCanvas = document.createElement('canvas');
    this.tideCanvas.width = 330; this.tideCanvas.height = 70;
    d.appendChild(this.tideCanvas);
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'hintBox';
    this.hintEl.textContent = 'ヒント: まずは撒き餌を打って魚を寄せよう';
    d.appendChild(this.hintEl);
  }

  setHint(text) {
    if (this.hintEl && text) this.hintEl.textContent = '💡 ' + text;
  }

  refreshStatus() {
    if (!this.statusEl) return;
    const g = this.g, sea = g.sea;
    const cs = sea.currentAt(40, 40, 0.3);
    const cd = sea.currentAt(40, 40, 5);
    const angDiff = Math.abs(Math.atan2(cs.y, cs.x) - Math.atan2(cd.y, cd.x));
    const futae = Math.min(angDiff, Math.PI * 2 - angDiff) > 0.9;
    this.statusEl.innerHTML =
      '<b>' + fmtTime(sea.t) + '</b> ' + sea.shioName + '・' + (sea.tideRising() ? '上げ潮' : '下げ潮') +
      ' (流速係数 ' + sea.tideSpeedFactor().toFixed(2) + ')<br>' +
      '季節: ' + g.season + ' / 水温 ' + sea.temp + '℃<br>' +
      '風 ' + sea.windSpd.toFixed(1) + 'm/s ・ 波 ' + sea.wave.toFixed(1) + 'm<br>' +
      '下層の潮: ' + (futae ? '<span style="color:#ff9090">表層とズレあり(二枚潮気味)</span>' : '表層とほぼ同調') + '<br>' +
      '撒き餌残り ' + g.makieLeft + '杯';
  }

  // ---------- 釣果タブ ----------
  buildCatches() {
    const d = this.tabDivs['釣果'];
    d.innerHTML = '<div id="catchTotal">合計 0点</div><ul id="catchList"></ul>';
  }

  addCatch(c) {
    const ul = document.getElementById('catchList');
    if (!ul) return;
    const li = document.createElement('li');
    li.innerHTML = '<b>' + c.name + '</b> ' + c.cm + 'cm (' + c.kg.toFixed(2) + 'kg) +' + c.pts + '点 <span class="desc">' + c.time + '</span>';
    ul.insertBefore(li, ul.firstChild);
    document.getElementById('catchTotal').textContent = '合計 ' + this.g.score + '点 / ' + this.g.catches.length + '匹';
  }

  // ---------- 遊び方タブ ----------
  buildHelp() {
    this.tabDivs['遊び方'].innerHTML = `
<div class="help">
<b>■ 基本の流れ</b><br>
1. <b>[1]撒き餌</b>を打って魚を寄せる(長押しで強さ調整)<br>
2. 右パネルで<b>仕掛け</b>を組む(ウキ・ガン玉・タナ・ハリス・餌の刺し方)<br>
3. <b>[2]仕掛け投入</b>。撒き餌と同じ筋に流すのが基本<br>
4. ウキがスパッと消し込んだら<b>クリック/Spaceで合わせ</b>！<br>
5. 掛けたら<b>長押し=巻く/張る、離す=送る</b>でやり取り。最後はタモ入れ<br><br>
<b>■ 釣れない時に考えること</b><br>
・餌が丸残り → タナが合っていない。深く/浅く変える<br>
・餌が瞬殺 → 餌取り。<b>手前に撒き餌</b>を打って足止めし、仕掛けは沖へ<br>
・ウキだけ先に流れる → 二枚潮。ガン玉を下に追加 or 00ウキで沈め釣り<br>
・アタリが小さい → 仕掛けがダブついている。<b>右クリック/Shiftで張る</b>と餌が先行して一直線に<br>
・サラシの芯は仕掛けが揉まれて絡む。<b>サラシの際・払い出し</b>に乗せる<br>
・<b>離岸流</b>に乗せて沖まで送り込み、深ダナで沖のデカいグレを狙え<br><br>
<b>■ やり取りのコツ</b><br>
・走られたら離して送る。テンション限界(白線)を越えるとラインブレイク<br>
・止まったら巻く。根に向かったら張って魚を矯める(根ズレ注意)<br>
・突っ込み中に強く張りすぎると「のされる」<br>
・アジ・イサキ・シマアジは口が弱い。テンションかけすぎは口切れ
</div>`;
  }

  // ---------- ログ ----------
  log(text) {
    const line = document.createElement('div');
    line.innerHTML = '<span class="ts">[' + fmtTime(this.g.sea ? this.g.sea.t : 360) + ']</span> ' + text;
    this.logEl.insertBefore(line, this.logEl.firstChild);
    while (this.logEl.children.length > 80) this.logEl.removeChild(this.logEl.lastChild);
  }

  // ---------- オーバーレイ ----------
  showTitle() {
    const ov = document.getElementById('overlay');
    ov.style.display = 'flex';
    ov.innerHTML = `
<div class="panel">
<h1>磯フカセ釣りシミュレーター</h1>
<p>潮を読み、撒き餌を効かせ、仕掛けを練って、一枚のグレに辿り着け。</p>
<p>季節を選んで釣行開始:</p>
<div id="seasonBtns"></div>
</div>`;
    const sb = ov.querySelector('#seasonBtns');
    for (const s in SEASONS) {
      const b = document.createElement('button');
      b.className = 'bigBtn';
      b.innerHTML = s + '<br><small>' + SEASONS[s].desc + '</small>';
      b.onclick = () => this.g.start(s);
      sb.appendChild(b);
    }
  }

  showResult() {
    const g = this.g;
    const ov = document.getElementById('overlay');
    ov.style.display = 'flex';
    let rows = '';
    const sorted = [...g.catches].sort((a, b) => b.pts - a.pts);
    for (const c of sorted.slice(0, 12)) {
      rows += '<tr><td>' + c.name + '</td><td>' + c.cm + 'cm</td><td>' + c.pts + '点</td><td>' + c.time + '</td></tr>';
    }
    if (!rows) rows = '<tr><td colspan="4">ボウズ…次は潮を読もう</td></tr>';
    ov.innerHTML = `
<div class="panel">
<h1>納竿！</h1>
<p><b>合計 ${g.score}点 / ${g.catches.length}匹</b></p>
<table class="resultTable"><tr><th>魚</th><th>サイズ</th><th>点</th><th>時刻</th></tr>${rows}</table>
<button class="bigBtn" id="retryBtn">もう一度釣行する</button>
</div>`;
    ov.querySelector('#retryBtn').onclick = () => this.showTitle();
  }

  hideOverlay() {
    document.getElementById('overlay').style.display = 'none';
  }
}
