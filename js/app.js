/*
 * Moment - Eğrilik İlişkisi — arayüz: girdiler, grafik, kesit çizimi, tablo
 * Telif hakkı (c) 2026 Tolga Yılmaz. Tüm hakları saklıdır. Kullanım koşulları: LICENSE
 * https://drtolgayilmaz.github.io/Moment-Egrilik/
 */
(function () {
  'use strict';

  // Örnek: 30×50 kiriş, C30 / B420C, alt 4φ16 (çekme), üst 3φ18 (basınç), φ8/100 dış etriye, C_c = 20 mm.
  // Türetilenler hızlı yerleşimin bağıntılarıyla: d = h − C_c − φ_e − φ_l/2, b_k = b − 2C_c − φ_e, h_k = h − 2C_c − φ_e,
  // sıralar ±(h/2 − C_c − φ_e − φ_l/2). Yalnız dış etriye: kollar 2 / 2, Σa_i² köşe çubukları arasından
  // = (252 − 8 − 16)² + (252 − 8 − 18)² + 2·(214 + 213)² = 467 718 mm².
  var DEFAULTS = {
    b: 300, h: 500, d: 464, Cc: 20, N: 0,
    fck: 30, gmc: 1.5, fyk: 420, fu: 483, gms: 1.15, Es: 200000, esh: 0.008, esu: 0.08,   // B420C: TBDY Tablo 5A.1, f_su = 1,15 f_sy
    fyw: 420, phiw: 8, s: 100, bk: 252, hk: 452,
    nLegB: 2, nLegH: 2, sumAi2: 467718,
    bars: [{ dia: 16, n: 4, x: -214 }, { dia: 18, n: 3, x: 213 }]
  };
  var NBARS = 10;
  var STORE = 'mk-mander-v1';
  var form = document.getElementById('inputs');
  var last = null;

  // ---------- yardımcılar ----------
  function fmt(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '–';
    return v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtE(v) {
    if (!isFinite(v)) return '–';
    if (v === 0) return '0';
    return v.toFixed(6).replace('.', ',');
  }
  function el(tag, attrs, parent) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  // ---------- donatı tablosu ----------
  var tbody = document.getElementById('barRows');
  var MINBARS = 3, nVis = MINBARS;
  var btnAdd = document.getElementById('btnAddBar');
  for (var i = 0; i < NBARS; i++) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td>' + (i + 1) + '</td>' +
      '<td><input type="number" step="any" data-bar="dia" data-i="' + i + '"></td>' +
      '<td><input type="number" step="1" data-bar="n" data-i="' + i + '"></td>' +
      '<td class="num" data-area="' + i + '"></td>' +
      '<td><input type="number" step="any" data-bar="x" data-i="' + i + '"></td>' +
      '<td><button type="button" class="del" data-del="' + i + '" title="Sırayı sil" aria-label="' + (i + 1) + '. sırayı sil">×</button></td>';
    tbody.appendChild(tr);
  }
  function barInput(f, i) { return tbody.querySelector('[data-bar="' + f + '"][data-i="' + i + '"]'); }
  function rowFilled(i) { return ['dia', 'n', 'x'].some(function (f) { return barInput(f, i).value !== ''; }); }
  function lastFilled() { for (var i = NBARS - 1; i >= 0; i--) if (rowFilled(i)) return i; return -1; }
  function updateRows() {
    nVis = Math.min(NBARS, Math.max(MINBARS, nVis, lastFilled() + 1));
    Array.prototype.forEach.call(tbody.rows, function (tr, i) { tr.classList.toggle('off', i >= nVis); });
    btnAdd.disabled = nVis >= NBARS;
  }
  btnAdd.addEventListener('click', function () {
    nVis = Math.min(NBARS, nVis + 1);
    updateRows();
    barInput('dia', nVis - 1).focus();
  });
  tbody.addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]');
    if (!b) return;
    var k = +b.getAttribute('data-del');
    for (var i = k; i < NBARS; i++) {
      ['dia', 'n', 'x'].forEach(function (f) { barInput(f, i).value = i + 1 < NBARS ? barInput(f, i + 1).value : ''; });
    }
    nVis = Math.max(MINBARS, nVis - 1);
    updateRows();
    compute();
  });
  // Excel'den kopyalanan hücreleri tabloya yapıştırma
  tbody.addEventListener('paste', function (e) {
    var t = e.target;
    if (!t.dataset || !t.dataset.bar) return;
    var text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\t\n]/.test(text.replace(/\s+$/, ''))) return;   // tek hücre: normal yapıştırma
    e.preventDefault();
    var lines = text.replace(/\s+$/, '').split(/\r?\n/);
    var start = +t.dataset.i;
    lines.forEach(function (ln, j) {
      var r = start + j;
      if (r >= NBARS) return;
      var c = ln.split('\t').map(function (s) { return cleanNum(s); });
      var map;
      if (c.length === 1) { map = {}; map[t.dataset.bar] = c[0]; }
      else map = colsToBar(c);
      Object.keys(map).forEach(function (f) { barInput(f, r).value = map[f]; });
    });
    nVis = Math.max(nVis, Math.min(NBARS, start + lines.length));
    updateRows();
    compute();
  });
  // Sütun sayısına göre: 2 → φ, Adet · 3 → φ, Adet, Uzaklık · 4 → φ, Adet, Alan, Uzaklık · 5+ → No, φ, Adet, Alan, Uzaklık
  function colsToBar(c) {
    if (c.length === 2) return { dia: c[0], n: c[1] };
    if (c.length === 3) return { dia: c[0], n: c[1], x: c[2] };
    if (c.length === 4) return { dia: c[0], n: c[1], x: c[3] };
    return { dia: c[1], n: c[2], x: c[4] };
  }
  function cleanNum(s) {
    s = String(s).trim().replace(/\s/g, '');
    if (s === '') return '';
    if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,5
    else s = s.replace(',', '.');
    var v = parseFloat(s);
    return isFinite(v) ? v : '';
  }

  function setValues(v) {
    Object.keys(v).forEach(function (k) {
      if (k === 'bars') return;
      var inp = form.elements[k];
      if (inp) inp.value = v[k];
    });
    for (var i = 0; i < NBARS; i++) {
      var r = (v.bars && v.bars[i]) || {};
      ['dia', 'n', 'x'].forEach(function (f) {
        var inp = tbody.querySelector('[data-bar="' + f + '"][data-i="' + i + '"]');
        inp.value = (r[f] === undefined || r[f] === null || r[f] === '') ? '' : r[f];
      });
    }
    nVis = MINBARS;
    updateRows();
    if (typeof syncSteel === 'function' && steelSel) syncSteel();
  }

  function getValues() {
    var v = {}, ok = true;
    Object.keys(DEFAULTS).forEach(function (k) {
      if (k === 'bars') return;
      var inp = form.elements[k];
      var raw = String(inp.value).trim();
      if (k === 'sumAi2' && raw === '') { inp.classList.remove('bad'); v[k] = ''; return; }   // boş = otomatik
      var x = parseFloat(raw.replace(',', '.'));
      var bad = !isFinite(x);
      inp.classList.toggle('bad', bad);
      if (bad) ok = false;
      v[k] = x;
    });
    v.bars = [];
    var As = 0;
    for (var i = 0; i < NBARS; i++) {
      var g = function (f) {
        var s = tbody.querySelector('[data-bar="' + f + '"][data-i="' + i + '"]').value;
        return s === '' ? '' : parseFloat(String(s).replace(',', '.'));
      };
      var r = { dia: g('dia'), n: g('n'), x: g('x') };
      var area = (isFinite(r.dia) && isFinite(r.n) && r.dia !== '' && r.n !== '') ? Math.PI * r.dia * r.dia / 4 * r.n : 0;
      tbody.querySelector('[data-area="' + i + '"]').textContent = area ? fmt(area, 1) : '';
      if (area) As += area;
      v.bars.push(r);
    }
    document.getElementById('AsTot').textContent = fmt(As, 1);
    v._ok = ok;
    return v;
  }

  // ---------- grafik ----------
  var chartBox = document.getElementById('chart');
  function niceTicks(max, count) {
    if (!(max > 0)) max = 1;
    var raw = max / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).find(function (s) { return s >= raw; });
    var ticks = [];
    for (var t = 0; t <= max + step * 1e-9; t += step) ticks.push(+t.toPrecision(12));
    if (ticks[ticks.length - 1] < max) ticks.push(+(ticks[ticks.length - 1] + step).toPrecision(12));
    return ticks;
  }
  // lo < 0 olabilen aralık için yuvarlak tik değerleri (negatif moment: simetrik olmayan kesit, yüksek N)
  function niceRange(lo, hi, count) {
    if (!(lo < 0)) return niceTicks(hi, count);
    if (!(hi > lo)) hi = lo + 1;
    var raw = (hi - lo) / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).find(function (s) { return s >= raw; });
    var ticks = [];
    for (var t = Math.floor(lo / step) * step; t <= hi + step * (1 - 1e-9); t += step) ticks.push(+t.toPrecision(12));
    return ticks;
  }
  /** Eksen etiketi: tik değeri yuvarlanmadan, gereksiz sıfırsız (0,025 · 0,125 · 1.000). */
  function fmtTick(v) { return v.toLocaleString('tr-TR', { maximumFractionDigits: 8 }); }
  function drawChart(rows) {
    chartBox.innerHTML = '';
    var W = chartBox.clientWidth || 800, H = chartBox.clientHeight || 420;
    var m = { l: 62, r: 20, t: 14, b: 50 };
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' }, chartBox);
    // Eğri κ = 0'da M0'dan başlar: donatısı simetrik olmayan kesitte eksenel yük altında eğrilik sıfırken de
    // geometrik merkeze göre moment vardır (N = 0'da ve simetrik kesitte M0 = 0).
    var M0 = last && rows.length && isFinite(last.M0) ? last.M0 * 10 : 0;
    var pts = [{ k: 0, M: M0 }].concat(rows.map(function (r) { return { k: r.k, M: r.MkNm, r: r }; }));
    var xt = niceTicks(Math.max.apply(null, pts.map(function (p) { return p.k; })), 8);
    var Ms = pts.map(function (p) { return p.M; });
    var yt = niceRange(Math.min.apply(null, Ms), Math.max.apply(null, Ms), 6);
    var xmax = xt[xt.length - 1], ymin = Math.min(0, yt[0]), ymax = yt[yt.length - 1];
    var X = function (v) { return m.l + v / xmax * (W - m.l - m.r); };
    var Y = function (v) { return H - m.b - (v - ymin) / (ymax - ymin) * (H - m.t - m.b); };

    var g = el('g', { 'class': 'grid' }, svg);
    xt.forEach(function (t) { el('line', { x1: X(t), x2: X(t), y1: m.t, y2: H - m.b }, g); });
    yt.forEach(function (t) { el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }, g); });
    var ax = el('g', { 'class': 'axis' }, svg);
    el('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }, ax);
    if (ymin < 0) el('line', { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0) }, ax);   // M = 0 çizgisi
    el('line', { x1: m.l, x2: m.l, y1: m.t, y2: H - m.b }, ax);
    xt.forEach(function (t) {
      var tx = el('text', { x: X(t), y: H - m.b + 17, 'text-anchor': 'middle' }, svg);
      tx.textContent = fmtTick(t);
    });
    yt.forEach(function (t) {
      var tx = el('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end' }, svg);
      tx.textContent = fmtTick(t);
    });
    var xl = el('text', { x: (m.l + W - m.r) / 2, y: H - 10, 'text-anchor': 'middle', 'class': 'ttl' }, svg);
    xl.textContent = 'Eğrilik (rad/m)';
    var yl = el('text', { x: 14, y: (m.t + H - m.b) / 2, 'text-anchor': 'middle', 'class': 'ttl', transform: 'rotate(-90 14 ' + ((m.t + H - m.b) / 2) + ')' }, svg);
    yl.textContent = 'Moment (kN·m)';

    if (rows.length) {
      el('path', { 'class': 'curve', d: pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p.k).toFixed(1) + ' ' + Y(p.M).toFixed(1); }).join('') }, svg);
      var pk = rows.reduce(function (a, b) { return b.MkNm > a.MkNm ? b : a; });
      el('circle', { 'class': 'peak', cx: X(pk.k), cy: Y(pk.MkNm), r: 4.5 }, svg);
      if (last && last.uIdx >= 0) {
        var u = rows[last.uIdx];
        el('circle', { 'class': 'gomark', cx: X(u.k), cy: Y(u.MkNm), r: 5.5 }, svg);
        var lb = el('text', { 'class': 'golbl', x: X(u.k), y: Y(u.MkNm) - 12, 'text-anchor': X(u.k) > W * 0.8 ? 'end' : 'middle' }, svg);
        lb.textContent = 'φu (GÖ)';
      }
      if (last && last.rupture >= 0) {              // tarama donatı kopunca bitti
        var rp = rows[last.rupture];
        var rl = el('text', { 'class': 'golbl', x: X(rp.k), y: Y(rp.MkNm) + 18, 'text-anchor': X(rp.k) > W * 0.8 ? 'end' : 'middle' }, svg);
        rl.textContent = 'donatı kopması (εsu)';
      }
    }

    // etkileşim
    var cross = el('line', { 'class': 'cross', y1: m.t, y2: H - m.b, visibility: 'hidden' }, svg);
    var dot = el('circle', { 'class': 'dot', r: 5, visibility: 'hidden' }, svg);
    var tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; chartBox.appendChild(tip);
    svg.addEventListener('mousemove', function (ev) {
      if (!rows.length) return;
      var bb = svg.getBoundingClientRect(), sx = (ev.clientX - bb.left) * W / bb.width;
      var best = pts[0], bd = Infinity;
      pts.forEach(function (p) { var d = Math.abs(X(p.k) - sx); if (d < bd) { bd = d; best = p; } });
      var px = X(best.k), py = Y(best.M);
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = 'k = ' + fmt(best.k, 5) + ' rad/m<br>M = ' + fmt(best.M, 2) + ' kN·m' +
        (best.r ? '<br>ε<sub>c</sub> = ' + fmtE(best.r.ec) + ' (üst) · ' + fmtE(best.r.ecore) + ' (çekirdek)' +
          '<br>ε<sub>s</sub> = ' + fmtE(best.r.es) + ' · c = ' + fmt(best.r.c, 2) + ' cm' : '');
      tip.style.left = (px / W * bb.width) + 'px';
      tip.style.top = (py / H * bb.height) + 'px';
      tip.classList.toggle('left', px > W * 0.65);
    });
    svg.addEventListener('mouseleave', function () {
      cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true;
    });
  }

  // ---------- kesit çizimi ----------
  function drawSection(v) {
    var box = document.getElementById('sectionSvg');
    box.innerHTML = '';
    var b = v.b, h = v.h;
    if (!(b > 0 && h > 0)) return;
    var pad = 34, S = 260 / Math.max(b, h);
    var W = b * S + 2 * pad + 40, H = h * S + 2 * pad + 18;
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H }, box);
    var ox = pad, oy = pad;
    el('rect', { x: ox, y: oy, width: b * S, height: h * S, fill: 'var(--cover)', stroke: '#8b939f' }, svg);
    var cx = ox + b * S / 2, cy = oy + h * S / 2;
    // çekirdek (etriye eksenleri)
    if (v.bk > 0 && v.hk > 0) {
      el('rect', { x: cx - v.bk * S / 2, y: cy - v.hk * S / 2, width: v.bk * S, height: v.hk * S, fill: 'var(--core)', stroke: 'none' }, svg);
      el('rect', { x: cx - v.bk * S / 2, y: cy - v.hk * S / 2, width: v.bk * S, height: v.hk * S, fill: 'none', stroke: '#6b4e16', 'stroke-width': Math.max(1, v.phiw * S), rx: 3 }, svg);
    }
    // boyuna donatı: konumlar (üst/alt sıra köşeden köşeye yayılır; ara sıralar yan yüzlerde)
    var spanOf = function (dia) { return Math.max(0, (v.bk > 0 ? v.bk : b - 2 * v.Cc) - (v.phiw || 0) - dia); };
    var rows = [];
    v.bars.forEach(function (r) {
      var n = +r.n, dia = +r.dia, x = +r.x;
      if (!(n > 0 && dia > 0) || r.x === '' || !isFinite(x)) return;      // uzaklığı boş sıra çizilmez
      rows.push({ x: x, n: n, dia: dia });
    });
    // aynı hizadaki sıralar tek tabakadır: çubuklar birlikte yayılır, büyük çaplılar köşelere
    rows = MK.barLayers(rows).map(function (g) {
      var span = spanOf(g.dia), pts = [], bars = [];
      for (var j = 0; j < g.n; j++) pts.push(g.n === 1 ? cx : cx - span * S / 2 + j * span * S / (g.n - 1));
      g.rows.forEach(function (r) { for (var i = 0; i < r.n; i++) bars.push(r); });
      bars.sort(function (a, b) { return b.dia - a.dia; });
      var order = pts.slice().sort(function (a, b) { return Math.abs(b - cx) - Math.abs(a - cx); });
      return { y: cy - g.x * S, x: g.x, pts: pts, bars: bars.map(function (r, i) { return { px: order[i], y: cy - r.x * S, dia: r.dia }; }) };
    });
    // etriye kolları ve çirozlar (kol sayılarından): tam sayı fazlalık → düz çiroz, 2 + 4·cos45° → 45° iç etriye
    if (v.bk > 0 && v.hk > 0) drawTies(svg, v, rows, cx, cy, S, oy + h * S + 38);
    rows.forEach(function (r) {
      r.bars.forEach(function (b) { if (b.px !== undefined) el('circle', { cx: b.px, cy: b.y, r: Math.max(2, b.dia * S / 2), fill: 'var(--steel)' }, svg); });
    });
    // ölçüler
    var t1 = el('text', { x: cx, y: oy + h * S + 20, 'text-anchor': 'middle' }, svg); t1.textContent = 'b = ' + fmt(b, 0) + ' mm';
    var t2 = el('text', { x: ox + b * S + 10, y: cy + 4 }, svg); t2.textContent = 'h = ' + fmt(h, 0);
    var t3 = el('text', { x: cx, y: oy - 12, 'text-anchor': 'middle' }, svg); t3.textContent = 'basınç tarafı ↑';
  }

  /** Dış etriyeye ek kolları çizer. h yönündeki kollar (düşey) üst/alt sıranın ara çubuklarında, b yönündeki kollar (yatay) ara sıralarda. */
  function drawTies(svg, v, rows, cx, cy, S, capY) {
    var L = cx - v.bk * S / 2, R = cx + v.bk * S / 2, T = cy - v.hk * S / 2, B = cy + v.hk * S / 2;
    var st = { stroke: '#6b4e16', 'stroke-width': Math.max(1, v.phiw * S * 0.8), fill: 'none', 'stroke-linecap': 'round' };
    var exB = v.nLegB - 2, exH = v.nLegH - 2, DIA = 4 * Math.SQRT1_2;
    var pick = function (cands, k, lo, hi) {            // k konum: adaylar yeterliyse onlardan, değilse eşit aralıklı
      if (cands.length === k) return cands;
      if (cands.length > k) { var o = []; for (var i = 0; i < k; i++) o.push(cands[Math.round((i + 1) * (cands.length + 1) / (k + 1)) - 1]); return o; }
      var e = []; for (var j = 1; j <= k; j++) e.push(lo + (hi - lo) * j / (k + 1)); return e;
    };
    var isInt = function (x) { return x >= 0.95 && Math.abs(x - Math.round(x)) < 0.05; };
    if (Math.abs(exB - DIA) < 0.05 && Math.abs(exH - DIA) < 0.05) {
      el('polygon', Object.assign({ points: [cx, T, R, cy, cx, B, L, cy].join(' ') }, st), svg);   // 45° iç etriye
    } else if (rows.length) {
      var top = rows.reduce(function (a, r) { return r.x > a.x ? r : a; }, rows[0]);
      if (isInt(exH)) {
        pick(top.pts.slice(1, -1), Math.round(exH), L, R).forEach(function (px) {
          el('line', Object.assign({ x1: px, y1: T, x2: px, y2: B }, st), svg);
        });
      }
      if (isInt(exB)) {
        var xs = rows.map(function (r) { return r.x; }), xmax = Math.max.apply(null, xs), xmin = Math.min.apply(null, xs);
        var mids = rows.filter(function (r) { return r.x < xmax && r.x > xmin && r.pts.length >= 2; })
          .map(function (r) { return r.y; }).sort(function (a, b) { return a - b; });
        pick(mids, Math.round(exB), T, B).forEach(function (py) {
          el('line', Object.assign({ x1: L, y1: py, x2: R, y2: py }, st), svg);
        });
      }
    }
    var cap = el('text', { x: cx, y: capY, 'text-anchor': 'middle', class: 'legs' }, svg);
    cap.textContent = 'kol sayısı: b yönü ' + fmt(v.nLegB, 2) + ' · h yönü ' + fmt(v.nLegH, 2);
  }

  /** Elle girilen yerleşimin kendi içinde tutarlılığı (hesabı durdurmaz, uyarır). Birimler mm. */
  function layoutWarnings(v) {
    var w = [], tol = 1;
    var bk = v.b - 2 * v.Cc - v.phiw, hk = v.h - 2 * v.Cc - v.phiw;
    if (Math.abs(v.bk - bk) > tol) w.push('b_k = ' + fmt(v.bk, 1) + ' mm, ama b − 2C_c − φ_e = ' + fmt(bk, 1) + ' mm.');
    if (Math.abs(v.hk - hk) > tol) w.push('h_k = ' + fmt(v.hk, 1) + ' mm, ama h − 2C_c − φ_e = ' + fmt(hk, 1) + ' mm.');
    var bars = v.bars.filter(function (r) { return +r.n > 0 && +r.dia > 0 && isFinite(+r.x) && r.x !== ''; });
    if (bars.length) {
      var low = bars.reduce(function (a, r) { return +r.x < +a.x ? r : a; }, bars[0]);
      var dB = v.h / 2 - low.x;
      if (Math.abs(v.d - dB) > tol) w.push('d = ' + fmt(v.d, 1) + ' mm, ama en alt sıraya göre ' + fmt(dB, 1) + ' mm (hesapta donatı konumları kullanılır).');
      var lim = v.hk / 2 - v.phiw / 2;                   // etriyenin iç yüzü, merkezden
      bars.forEach(function (r, i) {
        if (Math.abs(r.x) + r.dia / 2 > lim + tol) w.push((v.bars.indexOf(r) + 1) + '. sıra etriyenin dışına taşıyor.');
      });
    }
    return w.length ? ['Yerleşim uyarısı: ' + w.join(' ')] : [];
  }

  // ---------- ara değerler ----------
  function drawParams(p) {
    var mat = [
      ['sep', 'Beton'],
      ['f<sub>c</sub> = f<sub>co</sub>', p.fc, 1, 'kgf/cm²'], ['E<sub>c</sub>', p.EcM, 0, 'kgf/cm²'], ['f<sub>cr</sub> (çekme)', p.fcr, 2, 'kgf/cm²'], ['ε<sub>cr</sub> = 2f<sub>cr</sub>/E<sub>c</sub>', p.ecr, 6, ''],
      ['sep', 'Donatı çeliği (TBDY 2018 Denk. 5A.7)'],
      ['f<sub>sy</sub>', p.fy, 0, 'kgf/cm²'], ['f<sub>su</sub>', p.fu, 0, 'kgf/cm²'], ['E<sub>s</sub>', p.Es, 0, 'kgf/cm²'],
      ['ε<sub>sy</sub>', p.ey, 5, ''], ['ε<sub>sh</sub>', p.esh, 4, ''], ['ε<sub>su</sub>', p.esu, 4, '']
    ];
    var mander = [
      ['sep', 'Sargı (Mander — TBDY 2018 Ek 5A)'],
      ['b<sub>o</sub> × h<sub>o</sub>', p.bo, 1, '× ' + fmt(p.ho, 1) + ' cm'],
      ['ρ<sub>x</sub> (b yönü)', p.rhoB, 5, ''], ['ρ<sub>y</sub> (h yönü)', p.rhoH, 5, ''],
      ['Σa<sub>i</sub>²', p.sumAi2 * 100, 0, 'mm²' + (p.sumAi2IsAuto ? ' (otomatik)' : '')],
      ['k<sub>e</sub>', p.ke, 4, ''], ['α<sub>se</sub>', p.alphaSe, 4, ''],
      ['f<sub>yw</sub>', p.fyw, 0, 'kgf/cm²'], ['f<sub>e</sub>', p.fe, 2, 'kgf/cm²'],
      ['λ<sub>c</sub>', p.lambdaC, 4, ''], ['f<sub>co</sub>', p.fco, 1, 'kgf/cm²'], ['f<sub>cc</sub>', p.fccM, 1, 'kgf/cm²'],
      ['ε<sub>cc</sub>', p.eccM, 5, ''], ['r (sargılı)', p.rC, 3, ''], ['r (sargısız)', p.rU, 3, ''],
      ['sep', 'TBDY GÖ sınırları (5.8.1.1)'],
      ['ω<sub>we</sub>', p.omegaWe, 4, ''], ['ε<sub>c</sub><sup>(GÖ)</sup>', p.ecuGO, 5, 'çekirdek'],
      ['ε<sub>s</sub><sup>(GÖ)</sup> = 0,4ε<sub>su</sub>', p.esGO, 4, 'çekme']
    ];
    var ax = [
      ['sep', 'Eksenel yük'],
      ['N', p.N, 2, 't'], ['N<sub>c</sub> (merkezî basınç)', p.Nc, 2, 't'], ['N<sub>t</sub> (merkezî çekme)', p.Nt, 2, 't'],
      ['0,40A<sub>c</sub>f<sub>ck</sub>', p.NmaxCol, 2, 't'], ['A<sub>st</sub>', p.Ast, 2, 'cm²'],
      ['ε<sub>0</sub> (N altında, κ = 0)', p.e0, 6, '']
    ];
    var rows = mat.concat(mander, ax);
    document.getElementById('params').innerHTML = rows.map(function (r) {
      if (r[0] === 'sep') return '<tr class="sep"><td colspan="3">' + r[1] + '</td></tr>';
      return '<tr><td>' + r[0] + '</td><td class="num">' + fmt(r[1], r[2]) + '</td><td class="u">' + r[3] + '</td></tr>';
    }).join('');
  }

  // ---------- tablo ----------
  function drawTable(rows) {
    var tb = document.querySelector('#outTable tbody');
    var imax = -1, mmax = -Infinity;
    rows.forEach(function (r, i) { if (r.M > mmax) { mmax = r.M; imax = i; } });
    var ui = last ? last.uIdx : -1;
    // 0. satır: eğrilik sıfırken durum (N ≠ 0 ise ε0; donatısı simetrik olmayan kesitte M0 ≠ 0)
    var o = last && rows.length ? last.origin : null, z = function (s) { return o && o.N !== 0 ? s : '0'; };
    var html = '<tr><td>0</td><td>' + z(o && fmtE(o.ec)) + '</td><td>' + z(o && fmtE(o.ecore)) + '</td><td>' + z(o && fmtE(o.es)) + '</td><td></td><td>' +
      z(o && fmt(o.N, 2)) + '</td><td>0</td><td>' + z(o && fmt(o.M, 4)) + '</td><td>' + z(o && fmt(o.MkNm, 3)) + '</td></tr>';
    html += rows.map(function (r, i) {
      var cls = i === ui ? ' class="go" title="φu (GÖ)"' : (i === imax ? ' class="max"' : '');
      return '<tr' + cls + '><td>' + (i + 1) + '</td><td>' + fmtE(r.ec) + '</td><td>' + fmtE(r.ecore) + '</td><td>' + fmtE(r.es) + '</td><td>' + fmt(r.c, 3) +
        '</td><td>' + fmt(r.N, 2) + '</td><td>' + fmt(r.k, 5) + '</td><td>' + fmt(r.M, 4) + '</td><td>' + fmt(r.MkNm, 3) + '</td></tr>';
    }).join('');
    tb.innerHTML = html;
    document.getElementById('rowCount').textContent = rows.length ? (rows.length + 1) + ' satır' : '';
  }

  function drawKpis(rows, p) {
    var k = document.getElementById('kpis');
    if (!rows.length) { k.innerHTML = ''; return; }
    var pk = rows.reduce(function (a, b) { return b.MkNm > a.MkNm ? b : a; });
    var ul = rows[rows.length - 1];
    k.innerHTML =
      '<div class="kpi"><span>M<sub>maks</sub></span><b>' + fmt(pk.MkNm, 1) + ' kN·m</b></div>' +
      '<div class="kpi"><span>k (M<sub>maks</sub>)</span><b>' + fmt(pk.k, 4) + ' rad/m</b></div>' +
      (last
        ? '<div class="kpi"><span>φ<sub>u</sub> (GÖ' + (last.steelAtZero ? ' — N ile aşıldı' : last.uIdx < 0 ? ' — ulaşılmadı' : last.uIdx === last.steelGO ? ', çelik' : ', beton') + ')</span><b>' +
          (last.uIdx >= 0 ? fmt(rows[last.uIdx].k, 4) + ' rad/m' : '–') + '</b></div>' +
          '<div class="kpi"><span>M (φ<sub>u</sub>)</span><b>' + (last.uIdx >= 0 ? fmt(rows[last.uIdx].MkNm, 1) + ' kN·m' : '–') + '</b></div>'
        : '<div class="kpi"><span>k<sub>son</sub></span><b>' + fmt(ul.k, 4) + ' rad/m</b></div>') +
      '<div class="kpi"><span>N</span><b>' + fmt(p.N * 10, 0) + ' kN</b></div>';
  }

  function showMsg(list) {
    var m = document.getElementById('msg');
    if (!list || !list.length) { m.hidden = true; m.textContent = ''; return; }
    m.hidden = false;
    m.textContent = list.join(' ');
  }

  // ---------- hesap ----------
  function compute() {
    var v = getValues();
    drawSection(v);
    try { localStorage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* yok say */ }
    if (!v._ok) { clearResults(); showMsg(['Geçersiz girdi: kırmızı işaretli alanları kontrol edin.']); return; }
    var res = MK.run(v);
    if (res.params.inputError) { clearResults(); showMsg(res.messages); return; }
    last = res;
    var msgs = res.messages.slice();
    showMsg(msgs.concat(res.warnings || [], layoutWarnings(v)));
    var sa = form.elements.sumAi2;
    if (res.params.sumAi2Auto !== undefined) sa.placeholder = 'otomatik: ' + fmt(res.params.sumAi2Auto * 100, 0);
    drawParams(res.params);
    drawKpis(res.rows, res.params);
    drawChart(res.rows);
    drawTable(res.rows);
    setExport(res.rows.length > 0);
  }
  function setExport(on) { ['btnCsv', 'btnCopy'].forEach(function (id) { document.getElementById(id).disabled = !on; }); }
  /** Geçersiz girdide önceki sonuç ekranda kalmasın. */
  function clearResults() {
    last = null;
    document.getElementById('params').innerHTML = '';
    drawKpis([]); drawChart([]); drawTable([]);
    document.querySelector('#outTable tbody').innerHTML = '';
    setExport(false);
  }

  var timer = null;
  // ---------- donatı çeliği sınıfı (TBDY Tablo 5A.1) ----------
  // Seçilince f_yk, f_su, E_s, ε_sh, ε_su ve etriye f_yw doldurulur. f_su/f_sy tablodaki aralığın alt sınırıdır
  // (S220 için tablodaki tek değer). Alanlar elle değişince seçim eşleşen sınıfa ya da "Özel"e geçer.
  var STEELS = {
    B420C: { fyk: 420, ratio: [1.15, 1.35], esh: 0.008, esu: 0.08 },
    B500C: { fyk: 500, ratio: [1.15, 1.35], esh: 0.008, esu: 0.08 },
    S420: { fyk: 420, ratio: [1.15, 1.35], esh: 0.008, esu: 0.08 },
    S220: { fyk: 220, ratio: [1.20, 1.20], esh: 0.011, esu: 0.12 }
  };
  var steelSel = document.getElementById('steelClass');
  function syncSteel() {
    var g = function (k) { return parseFloat(String(form.elements[k].value).replace(',', '.')); };
    var fyk = g('fyk'), fu = g('fu'), Es = g('Es'), esh = g('esh'), esu = g('esu');
    var found = 'custom', names = Object.keys(STEELS);
    // S420 ile B420C'nin değerleri aynıdır: seçili sınıf hâlâ uyuyorsa o korunur
    if (STEELS[steelSel.value]) names.unshift(steelSel.value);
    names.some(function (k) {
      var c = STEELS[k], r = fu / fyk;
      var ok = fyk === c.fyk && Es === 200000 && Math.abs(esh - c.esh) < 1e-9 && Math.abs(esu - c.esu) < 1e-9 &&
        r >= c.ratio[0] - 1e-3 && r <= c.ratio[1] + 1e-3;
      if (ok) found = k;
      return ok;
    });
    steelSel.value = found;
  }
  steelSel.addEventListener('change', function () {
    var c = STEELS[steelSel.value];
    if (!c) return;                                       // "Özel": alanlar değişmez
    var v = { fyk: c.fyk, fu: Math.round(c.fyk * c.ratio[0]), Es: 200000, esh: c.esh, esu: c.esu, fyw: c.fyk };
    Object.keys(v).forEach(function (k) { form.elements[k].value = v[k]; });
    syncSteel();
    compute();
  });

  form.addEventListener('input', function (e) {
    if (e.target.closest && e.target.closest('#foldQuick')) return;
    if (e.target === steelSel) return;                    // değişim "change" ile uygulanır
    syncSteel();   // hızlı yerleşim alanları "Yerleştir" ile uygulanır
    if (!document.getElementById('auto').checked) { getValues(); drawSection(getValues()); return; }
    clearTimeout(timer); timer = setTimeout(compute, 250);
  });
  document.getElementById('btnRun').addEventListener('click', compute);
  document.getElementById('btnReset').addEventListener('click', function () {
    steelSel.value = 'B420C';
    setValues(DEFAULTS); compute();
    info('');
  });
  window.addEventListener('resize', function () { if (last) drawChart(last.rows); });

  function tableText(sep, dec) {
    if (!last) return '';
    var f = function (x) { return String(x).replace('.', dec); };
    var lines = [['ec (ust lif)', 'ec (cekirdek)', 'es (en cok cekme)', 'c (cm)', 'N (t)', 'k (rad/m)', 'M (t.m)', 'M (kN.m)'].join(sep), (last.origin ? [last.origin.ec, last.origin.ecore, last.origin.es, '', last.origin.N, 0, last.origin.M, last.origin.MkNm] : [0, 0, 0, '', '', 0, 0, 0]).map(f).join(sep)];
    last.rows.forEach(function (r) { lines.push([r.ec, r.ecore, r.es, r.c, r.N, r.k, r.M, r.MkNm].map(f).join(sep)); });
    return lines.join('\r\n');
  }
  document.getElementById('btnCsv').addEventListener('click', function () {
    var blob = new Blob(['﻿' + tableText(';', ',')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'moment-egrilik.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  document.getElementById('btnCopy').addEventListener('click', function (e) {
    var btn = e.currentTarget;
    navigator.clipboard.writeText(tableText('\t', ',')).then(function () {
      btn.textContent = 'Kopyalandı'; setTimeout(function () { btn.textContent = 'Kopyala'; }, 1200);
    });
  });

  // ---------- Boyuna donatıyı Excel'den okuma ----------
  // 1) Başlık satırı aranır (φ/fl/çap, Adet, Uzaklık/Merkez); altındaki satırlar okunur.
  // 2) Başlık yoksa sayısal hücreleri olan satırlar sütun sayısına göre yorumlanır (colsToBar).
  var xlInfo = document.getElementById('xlInfo');
  function info(text, cls) { xlInfo.textContent = text || ''; xlInfo.className = 'hint' + (cls ? ' ' + cls : ''); }

  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'js/vendor/xlsx.full.min.js';
      s.onload = function () { res(window.XLSX); };
      s.onerror = function () { rej(new Error('Excel kütüphanesi yüklenemedi.')); };
      document.head.appendChild(s);
    });
  }
  function isNum(v) { return v !== '' && v !== null && v !== undefined && isFinite(v); }
  function num(v) { return typeof v === 'number' ? v : cleanNum(v === undefined || v === null ? '' : v); }

  var RE_DIA = /^\s*(φ|ϕ|Φ|fl\b|çap|cap|dia|ø|Ø)/i;
  var RE_N = /adet|sayı|sayi/i;
  var RE_X = /uzakl|merkez|konum|mesafe|^\s*x\b/i;

  function barsFromRows(rows) {
    // başlık satırı
    for (var r = 0; r < rows.length; r++) {
      var cd = -1, cn = -1, cx = -1;
      rows[r].forEach(function (v, j) {
        if (typeof v !== 'string') return;
        if (cd < 0 && RE_DIA.test(v)) cd = j;
        else if (cn < 0 && RE_N.test(v)) cn = j;
        else if (cx < 0 && RE_X.test(v)) cx = j;
      });
      if (cd >= 0 && cn >= 0) {
        var bars = [];
        for (var k = r + 1; k < rows.length && bars.length < NBARS; k++) {
          var row = rows[k], d = num(row[cd]), n = num(row[cn]), x = cx >= 0 ? num(row[cx]) : '';
          if (isNum(d) && isNum(n)) { if (d > 0 && n > 0) bars.push({ dia: d, n: n, x: isNum(x) ? x : '' }); }
          else if (bars.length && row.some(function (v) { return typeof v === 'string' && v.trim(); })) break; // yeni bölüm başladı
        }
        if (bars.length) return { bars: bars, how: 'başlık satırı ' + (r + 1) };
      }
    }
    // başlıksız tablo
    var out = [];
    rows.forEach(function (row) {
      if (out.length >= NBARS) return;
      var c = row.map(num);
      while (c.length && !isNum(c[c.length - 1])) c.pop();
      while (c.length && !isNum(c[0])) c.shift();
      if (c.length < 2 || c.some(function (v) { return !isNum(v); })) return;
      var b = colsToBar(c);
      if (b.dia > 0 && b.n > 0) out.push({ dia: b.dia, n: b.n, x: isNum(b.x) ? b.x : '' });
    });
    return { bars: out, how: 'sütun sırası' };
  }

  function readBars(X, buf) {
    var wb = X.read(buf, { type: 'array' });
    for (var i = 0; i < wb.SheetNames.length; i++) {
      var rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[i]], { header: 1, raw: true, defval: '' });
      var r = barsFromRows(rows);
      if (r.bars.length) { r.sheet = wb.SheetNames[i]; return r; }
    }
    throw new Error('Dosyada donatı tablosu bulunamadı. Sütunlar: φ (mm), Adet, Merkeze uzaklık (mm). “Excel şablonu” ile örnek dosya alabilirsiniz.');
  }

  var fileInp = document.getElementById('xlFile');
  document.getElementById('btnXlIn').addEventListener('click', function () { fileInp.value = ''; fileInp.click(); });
  fileInp.addEventListener('change', function () {
    var f = fileInp.files && fileInp.files[0];
    if (!f) return;
    info('Okunuyor: ' + f.name + ' …');
    Promise.all([loadXLSX(), f.arrayBuffer()]).then(function (a) {
      var r = readBars(a[0], new Uint8Array(a[1]));
      var v = getValues();
      v.bars = r.bars;
      setValues(v);
      compute();
      var noX = r.bars.filter(function (b) { return b.x === ''; }).length;
      info('“' + f.name + '” dosyasından ' + r.bars.length + ' donatı sırası okundu (' + r.sheet + ' sayfası).' +
        (noX ? ' ' + noX + ' sırada merkeze uzaklık yok; tabloya elle girin.' : ''), noX ? 'err' : 'ok');
    }).catch(function (err) { info('Okunamadı: ' + (err && err.message || err), 'err'); });
  });

  document.getElementById('btnXlTpl').addEventListener('click', function () {
    loadXLSX().then(function (X) {
      var v = getValues();
      var aoa = [['No', 'φ (mm)', 'Adet', 'Alan (mm²)', 'Merkeze uzaklık (mm)']];
      var bars = v.bars.filter(function (b) { return isNum(b.dia) && isNum(b.n); });
      bars.forEach(function (b, i) { aoa.push([i + 1, b.dia, b.n, null, isNum(b.x) ? b.x : null]); });
      var ws = X.utils.aoa_to_sheet(aoa);
      bars.forEach(function (b, i) {
        var r = i + 2;
        ws['D' + r] = { t: 'n', v: Math.PI * b.dia * b.dia / 4 * b.n, f: 'PI()*B' + r + '^2/4*C' + r };
      });
      ws['!cols'] = [{ wch: 5 }, { wch: 9 }, { wch: 7 }, { wch: 11 }, { wch: 21 }];
      var wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, ws, 'Donatı');
      X.writeFile(wb, 'boyuna-donati.xlsx');
      info('“boyuna-donati.xlsx” indirildi. Excel\'de düzenleyip “Excel\'den oku” ile geri yükleyebilirsiniz.', 'ok');
    }).catch(function (err) { info('Şablon oluşturulamadı: ' + (err && err.message || err), 'err'); });
  });

  // ---------- yardım ----------
  var helpDlg = document.getElementById('help');
  document.getElementById('btnHelp').addEventListener('click', function () { helpDlg.showModal(); });
  document.getElementById('btnHelpClose').addEventListener('click', function () { helpDlg.close(); });
  helpDlg.addEventListener('click', function (e) { if (e.target === helpDlg) helpDlg.close(); });   // dışına tıklayınca kapanır

  // ---------- hızlı yerleşim ----------
  // Pas payı (C_c), etriye çapı (φ_e) ve donatı çaplarından d, donatı sıraları, b_k, h_k, kol sayıları ve Σa_i² üretilir.
  var QUICK = 'mk-quick-v1', qIds = ['qDiaT', 'qNT', 'qDiaB', 'qNB', 'qDia2', 'qNh', 'qTie'];
  try {
    var qs = JSON.parse(localStorage.getItem(QUICK)) || {};
    if (qs.qDia1 !== undefined && qs.qDiaT === undefined) {   // eski kayıt: üst ve alt aynı çap ve adet
      qs.qDiaT = qs.qDiaB = qs.qDia1; qs.qNT = qs.qNB = qs.qNb;
    }
    qIds.forEach(function (id) { if (qs[id] !== undefined) document.getElementById(id).value = qs[id]; });
  } catch (e) { /* yok say */ }

  // Yan çubuk yalnız h yüzündeki adet > 2 iken vardır; yoksa yan çap kullanılmaz ve alan pasif olur.
  function syncSideDia() {
    var nh = Math.round(parseFloat(String(document.getElementById('qNh').value).replace(',', '.')));
    var el = document.getElementById('qDia2');
    el.disabled = !(nh > 2);
    el.title = el.disabled ? 'Adet / h yüzü 2 iken yan çubuk yoktur; yan çap kullanılmaz.' : '';
  }
  document.getElementById('qNh').addEventListener('input', syncSideDia);
  syncSideDia();

  function quickLayout() {
    var num = function (el) { return parseFloat(String(el.value).replace(',', '.')); };
    var q = function (id) { return num(document.getElementById(id)); };
    var b = num(form.elements.b), h = num(form.elements.h), Cc = num(form.elements.Cc), fw = num(form.elements.phiw);
    var dT = q('qDiaT'), dB = q('qDiaB'), d2 = q('qDia2');
    var nT = Math.round(q('qNT')), nB = Math.round(q('qNB')), nh = Math.round(q('qNh'));
    var tie = document.getElementById('qTie').value;
    var box = document.getElementById('quickInfo');
    var err = [];
    if (![b, h, Cc, fw].every(isFinite)) err.push('b, h, C_c ve φ_e girilmeli');
    if (!(dT > 0) || !(dB > 0)) err.push('üst ve alt çap > 0 olmalı');
    if (!(nT >= 2) || !(nB >= 2)) err.push('üst ve alt adet ≥ 2 olmalı');
    if (!(nh >= 2) || nh > NBARS) err.push('h yüzündeki adet 2…' + NBARS + ' olmalı');
    if (nh > 2 && !(d2 > 0)) err.push('yan çubuk çapı > 0 olmalı');
    var inner = function (dia) { return b - 2 * Cc - 2 * fw - dia; };       // bir sıradaki köşe çubuk eksenleri arası
    var xTop = h / 2 - Cc - fw - dT / 2, xBot = -(h / 2 - Cc - fw - dB / 2);  // sıralar, merkezden
    var spanT = inner(dT), spanBt = inner(dB), spanH = xTop - xBot;
    if (!err.length && (spanT <= 0 || spanBt <= 0 || spanH <= 0)) err.push('çubuklar kesite sığmıyor');
    if (err.length) { box.className = 'hint err'; box.textContent = 'Yerleştirilemedi: ' + err.join('; ') + '.'; return; }

    var r1 = function (x) { return Math.round(x * 10) / 10; };
    var bars = [{ dia: dB, n: nB, x: r1(xBot) }];
    for (var i = 1; i < nh - 1; i++) bars.push({ dia: d2, n: 2, x: r1(xBot + spanH * i / (nh - 1)) });
    bars.push({ dia: dT, n: nT, x: r1(xTop) });

    var v = {
      d: r1(h - Cc - fw - dB / 2), bk: r1(b - 2 * Cc - fw), hk: r1(h - 2 * Cc - fw), bars: bars
    };
    // h yönündeki kollar üst ve alt çubukları birlikte bağlar: sayıları az olan sıra belirler.
    if (tie === 'all') { v.nLegB = nh; v.nLegH = Math.min(nT, nB); v.sumAi2 = ''; }
    else if (tie === 'hoop') {
      v.nLegB = 2; v.nLegH = 2;
      v.sumAi2 = Math.round(spanT * spanT + spanBt * spanBt + 2 * spanH * spanH);   // yalnız köşe çubukları mesnetli
    }
    Object.keys(v).forEach(function (k) { if (k !== 'bars') form.elements[k].value = v[k]; });
    for (var j = 0; j < NBARS; j++) {
      var r = bars[j] || {};
      ['dia', 'n', 'x'].forEach(function (f) { barInput(f, j).value = r[f] === undefined ? '' : r[f]; });
    }
    nVis = MINBARS;
    updateRows();
    var qs = {};
    qIds.forEach(function (id) { qs[id] = document.getElementById(id).value; });
    try { localStorage.setItem(QUICK, JSON.stringify(qs)); } catch (e) { /* yok say */ }
    box.className = 'hint ok';
    // yalnızca sayılar ve sabit metin: innerHTML güvenli
    box.innerHTML = 'Yerleştirildi: d = ' + fmt(v.d, 1) + ' mm · ' + bars.length + ' sıra, toplam ' + (nT + nB + 2 * (nh - 2)) +
      ' çubuk · b<sub>k</sub> × h<sub>k</sub> = ' + fmt(v.bk, 1) + ' × ' + fmt(v.hk, 1) + ' mm' +
      (tie === 'keep' ? ' · kol sayıları değiştirilmedi' : ' · kol sayısı: b yönü ' + v.nLegB + ', h yönü ' + v.nLegH) +
      (tie === 'hoop' ? ' · Σa<sub>i</sub>² = ' + fmt(v.sumAi2, 0) + ' mm²' : '') + '.';
    compute();
  }
  document.getElementById('btnQuick').addEventListener('click', quickLayout);
  document.getElementById('foldQuick').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); quickLayout(); }
  });

  // açılır bölümler: açık/kapalı durumu hatırlanır (varsayılan kapalı)
  var FOLDS = 'mk-folds-v1', folds = {};
  try { folds = JSON.parse(localStorage.getItem(FOLDS)) || {}; } catch (e) { folds = {}; }
  ['foldParams', 'foldTable', 'foldQuick'].forEach(function (id) {
    var d = document.getElementById(id);
    d.open = id in folds ? !!folds[id] : d.open;      // kayıt yoksa HTML'deki varsayılan
    d.addEventListener('toggle', function () {
      folds[id] = d.open;
      try { localStorage.setItem(FOLDS, JSON.stringify(folds)); } catch (e) { /* yok say */ }
    });
  });

  // başlangıç
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch (e) { saved = null; }
  if (saved && saved.bars) {
    // eski sürümlerden kalmış geçersiz malzeme katsayıları (ör. γ_mc = −3) varsayılana döner
    ['gmc', 'gms'].forEach(function (k) { if (!(+saved[k] >= 1)) saved[k] = DEFAULTS[k]; });
  }
  setValues(saved && saved.bars ? Object.assign({}, DEFAULTS, saved) : DEFAULTS);
  compute();
})();
