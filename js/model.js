/*
 * Moment - Eğrilik İlişkisi — hesap motoru
 * Telif hakkı (c) 2026 Tolga Yılmaz. Tüm hakları saklıdır. Kullanım koşulları: LICENSE
 * https://drtolgayilmaz.github.io/Moment-Egrilik/
 *
 * Kesit modeli, çekmede beton bağıntısı ve tarama adımları "Sargılı.xls"
 * (U. Ersoy, G. Özcebe, 2001) programından alınmıştır.
 * Basınçta sargılı ve sargısız beton: Mander modeli (TBDY 2018 Ek 5A).
 * Donatı çeliği: TBDY 2018 Denk.(5A.7).
 *
 * İç birimler: cm, kgf/cm², ton (t), t·m.
 */
(function (root) {
  'use strict';

  var NSTRIP = 79;      // kesit 79 şeride bölünür (N ≥ 0)
  var NSTRIP_T = 319;   // eksenel çekmede (N < 0): basınç bölgesi birkaç mm'ye iner, daha sık bölünür
  var NSTEP = 200;      // eğrilik adımı sayısı 

  /**
   * Geometri denetimi (mm). Bunlar sağlanmazsa hesap yapılmaz.
   * İlk hatanın metnini, hata yoksa null döndürür.
   */
  function geometryError(inp) {
    var pos = [['b', 'b'], ['h', 'h'], ['s', 's (etriye aralığı)'], ['bk', 'b_k'], ['hk', 'h_k']], tol = 1e-6;
    for (var i = 0; i < pos.length; i++) if (!(inp[pos[i][0]] > 0)) return pos[i][1] + ' sıfırdan büyük olmalı.';
    if (!(inp.Cc >= 0)) return 'C_c eksi olamaz.';
    if (!(inp.phiw >= 0)) return 'φ_e eksi olamaz.';
    if (inp.sumAi2 < 0) return 'Σa_i² eksi olamaz.';
    if (inp.bk > inp.b + tol) return 'b_k, kesit genişliği b\'den büyük olamaz.';
    if (inp.hk > inp.h + tol) return 'h_k, kesit yüksekliği h\'den büyük olamaz.';
    var bars = inp.bars || [], any = false;
    for (var j = 0; j < bars.length; j++) {
      var r = bars[j], n = +r.n || 0, dia = +r.dia || 0, no = (j + 1) + '. donatı sırası: ';
      if (n < 0 || dia < 0) return no + 'çap ve adet eksi olamaz.';
      if (!(n > 0 && dia > 0)) continue;                  // boş ya da yarım satır hesaba girmez
      any = true;
      if (r.x === '' || r.x === null || r.x === undefined || !isFinite(+r.x)) return no + 'merkeze uzaklık girilmeli.';
      if (Math.abs(+r.x) + dia / 2 > inp.h / 2 + tol) return no + 'çubuklar kesitin dışında (|uzaklık| + φ/2 > h/2).';
    }
    return any ? null : 'Boyuna donatı girilmeli (φ, adet ve merkeze uzaklık).';
  }

  /**
   * Donatı sıralarını tabakalara toplar: merkeze uzaklık farkı çap ortalamasından küçük olan sıralar üst üste
   * binmeden ayrı tabaka olamaz, yan yana aynı tabakadadır (ör. köşede 2φ20, ortada 2φ16). x ve çap aynı birimde.
   * Dönen: alttan üste [{ x (adetle ağırlıklı), n, dia (en büyük), rows }]
   */
  function barLayers(rows) {
    var out = [];
    rows.slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (r) {
      var g = out[out.length - 1], f = g && g.rows[0];
      if (g && r.x - f.x < (r.dia + f.dia) / 2) g.rows.push(r);
      else out.push({ rows: [r] });
    });
    out.forEach(function (g) {
      g.n = g.rows.reduce(function (s, r) { return s + r.n; }, 0);
      g.dia = Math.max.apply(null, g.rows.map(function (r) { return r.dia; }));
      g.x = g.rows.length === 1 ? g.rows[0].x : g.rows.reduce(function (s, r) { return s + r.n * r.x; }, 0) / g.n;
    });
    return out;
  }

  /** Sheet1 girdilerinden (MPa, mm, kN) türetilmiş parametreler — "Sargılı" sayfası üst bölümü */
  function derive(inp) {
    var p = {};
    // Girdi denetimi: malzeme katsayıları ≥ 1 (TBDY performans değerlendirmesi için 1), dayanımlar > 0.
    var bad = [];
    if (!(inp.gmc >= 1)) bad.push('γ_mc');
    if (!(inp.gms >= 1)) bad.push('γ_ms');
    p.inputError = bad.length ? 'Malzeme katsayısı ' + bad.join(' ve ') + ' 1 ya da daha büyük olmalı.' : null;
    ['fck', 'fyk', 'fu', 'Es', 'fyw'].forEach(function (k) {
      if (!(inp[k] > 0) && !p.inputError) p.inputError = k + ' sıfırdan büyük olmalı.';
    });
    if (!p.inputError) p.inputError = geometryError(inp);
    p.b = inp.b / 10;                 // (cm)
    p.d = inp.d / 10;
    p.h = inp.h / 10;
    p.fc = inp.fck * 10 / inp.gmc;    // (kgf/cm²)
    p.fy = inp.fyk * 10 / inp.gms;
    p.fu = inp.fu * 10 / inp.gms;
    p.Es = inp.Es * 10;
    p.fcr = 1.1 * Math.sqrt(p.fc);
    // Çatlama birim uzaması: parabolün başlangıç eğimi 2f_cr/ε_cr, TBDY 5A.6'daki E_c = 5000√f_co'ya eşit olsun diye
    // ε_cr = 2f_cr/E_c alınır. f_cr ve E_c ikisi de √f_c ile orantılı: ε_cr ≈ 0,000139.
    p.ecr = 2 * p.fcr / (5000 * Math.sqrt(p.fc / 10) * 10);
    p.Cc = inp.Cc / 10;

    p.ey = p.fy / p.Es;
    p.esh = inp.esh;
    p.esu = inp.esu;
    p.steelError = (p.fu < p.fy || !(p.esh > p.ey) || !(p.esu > p.esh))
      ? 'Çelik modeli (TBDY 5A.7): f_su ≥ f_sy ve ε_sy < ε_sh < ε_su olmalı.' : null;
    p.et0 = -p.ecr;
    p.etu = -2 * p.ecr;               // gerilmenin 0,5 f_cr'ye indiği birim uzama
    p.etz = -3 * p.ecr;               // aynı eğimle sıfıra indiği birim uzama

    p.bk = inp.bk / 10;
    p.hk = inp.hk / 10;
    p.fyw = inp.fyw * 10 / inp.gms;
    p.fw = inp.phiw;                  // (mm)
    p.s = inp.s / 10;

    // Şeritler
    var ns = inp.N < 0 ? NSTRIP_T : NSTRIP;
    var h = p.h, b = p.b, dy = h / ns, half = h / (2 * ns);
    // Sargılı çekirdek: TBDY 5A.4'teki b_o × h_o, yani etriye eksenleri arası.
    var coreHalf = p.hk / 2, coreB = p.bk;
    p.strips = [];
    var y = h / 2 - half;                // ilk şeridin ortası
    for (var i = 0; i < ns; i++) {
      var ay = Math.abs(y), Acore;
      if (ay - half > coreHalf) Acore = 0;
      else if (ay + half < coreHalf) Acore = coreB * h / ns;
      else Acore = coreB * (coreHalf - (ay - half));
      p.strips.push({ y: y, Acore: Acore, Acover: b * h / ns - Acore });
      y -= dy;
    }

    // Boyuna donatı — ast: cm², xs: cm (kesit merkezine uzaklık, + üst/basınç tarafı)
    p.bars = [];
    p.Ast = 0;
    (inp.bars || []).forEach(function (r) {
      var dia = +r.dia || 0, n = +r.n || 0;
      var A = Math.PI * dia * dia / 4 * n / 100;
      if (A > 0) { p.bars.push({ x: (+r.x || 0) / 10, A: A, dia: dia, n: n }); p.Ast += A; }
    });

    p.N = inp.N / 10;                 // (t)
    p.NmaxCol = 0.4 * inp.fck * 10 * p.b * p.h / 1000;   // 0,40 A_c f_ck (t), TBDY 7.3.1.2

    p.coreHalf = coreHalf;            // çekirdek betonun en dış lifi = etriye ekseni (kesit merkezinden, cm)
    p.coreB = coreB;                  // çekirdek genişliği = b_o (cm)
    deriveMander(p, inp);
    return p;
  }

  /**
   * TBDY 2018 Ek 5A — Mander modeli (sargılı ve sargısız beton, basınç).
   * Bağıntılar MPa ile tanımlıdır; burada gerilmeler kgf/cm² olarak saklanır (1 MPa = 10 kgf/cm²).
   */
  function deriveMander(p, inp) {
    var fw = p.fw / 10;                                   // etriye çapı (cm)
    var Ab = Math.PI * fw * fw / 4;                       // bir etriye kolu alanı (cm²)
    p.bo = p.bk; p.ho = p.hk;                             // göbek boyutları (etriye eksenleri arası, cm)
    p.nLegB = +inp.nLegB; p.nLegH = +inp.nLegH;           // b ve h doğrultusundaki (eşdeğer) kol sayısı
    // ρ_sh = A_sh / (b_k s): A_sh ilgili doğrultudaki kolların toplam alanı, b_k dik doğrultudaki çekirdek boyutu (5.4d)
    p.rhoB = p.nLegB * Ab / (p.ho * p.s);
    p.rhoH = p.nLegH * Ab / (p.bo * p.s);
    p.rhoS = p.rhoB + p.rhoH;                             // ρ_s = ρ_x + ρ_y
    p.sumAi2Auto = autoSumAi2(p);
    var sa = inp.sumAi2;
    p.sumAi2 = (sa === '' || sa === null || sa === undefined || !isFinite(+sa)) ? p.sumAi2Auto : +sa / 100; // mm² → cm²
    p.sumAi2IsAuto = p.sumAi2 === p.sumAi2Auto;
    var boho = p.bo * p.ho;
    p.alphaSe = (1 - p.sumAi2 / (6 * boho)) * (1 - p.s / (2 * p.bo)) * (1 - p.s / (2 * p.ho)); // 5.4d
    p.ke = p.alphaSe / (1 - p.Ast / boho);                                                     // 5A.4
    p.fex = p.ke * p.rhoB * p.fyw;                                                             // 5A.3
    p.fey = p.ke * p.rhoH * p.fyw;
    p.fe = (p.fex + p.fey) / 2;
    p.fco = p.fc;
    var q = p.fe / p.fco;
    p.lambdaC = 2.254 * Math.sqrt(1 + 7.94 * q) - 2 * q - 1.254;                               // 5A.2
    p.fccM = p.lambdaC * p.fco;
    p.ecoM = 0.002;
    p.eccM = p.ecoM * (1 + 5 * (p.lambdaC - 1));                                               // 5A.5
    p.EcM = 5000 * Math.sqrt(p.fco / 10) * 10;                                                 // 5A.6 (kgf/cm²)
    p.EsecC = p.fccM / p.eccM;
    p.EsecU = p.fco / p.ecoM;
    p.rC = p.EcM / (p.EcM - p.EsecC);
    p.rU = p.EcM / (p.EcM - p.EsecU);
    p.eSp1 = 0.0035;                  // sargısız: Denk.(5A.1) bu değere kadar (Şekil 5A.1)
    p.eSp2 = 0.005;                   // sargısız: doğrusal azalarak bu değerde sıfır
    p.fSp1 = manderCurve(p.fco, p.ecoM, p.rU, p.eSp1);
    // Göçmenin Önlenmesi sınırı (5.8.1.1): εc(GÖ) = 0.0035 + 0.04 √ω_we ≤ 0.018
    p.omegaWe = p.alphaSe * Math.min(p.rhoB, p.rhoH) * p.fyw / p.fco;                          // 5.4c
    p.ecuGO = Math.min(0.0035 + 0.04 * Math.sqrt(Math.max(p.omegaWe, 0)), 0.018);
    p.esGO = 0.4 * p.esu;             // 5.5
    // Tarama: çekirdek betonun en dış lifindeki birim kısalma ile yapılır, εc(GÖ)'ye kadar
    p.yref = p.coreHalf;
    p.ecu = p.ecuGO;
    var bad = [];
    if (!(p.nLegB > 0) || !(p.nLegH > 0)) bad.push('etriye kol sayıları sıfırdan büyük olmalı');
    // s ≥ 2b_k ve s ≥ 2h_k iken α_se'nin iki çarpanı da eksi olur, çarpımları artı çıkar; ayrıca denetlenir.
    if (p.s >= 2 * Math.min(p.bo, p.ho)) bad.push('etriye aralığı s, 2b_k ve 2h_k değerlerinden küçük olmalı');
    else if (!(p.ke > 0)) bad.push('k_e ≤ 0 (Σa_i², s veya göbek boyutlarını kontrol edin)');
    if (!(p.rC > 1) || !(p.rU > 1)) bad.push('E_c ≤ E_sec (f_co çok yüksek)');
    p.manderError = bad.length ? 'Mander modeli: ' + bad.join('; ') + '.' : null;
  }

  /**
   * Σa_i² (cm²) — boyuna donatı düzeninden yaklaşık hesap: en üst ve en alt sıradaki çubuklar etriye genişliğine
   * eşit aralıklı yayılmış, ara sıraların iki ucundaki çubuklar kenar boyunca kabul edilir (kesit çiziminde olduğu gibi).
   * Aynı hizadaki sıralar tek tabaka sayılır (barLayers).
   * Tüm çevre çubuklarının etriye kolu veya çirozla mesnetlendiği varsayılır.
   */
  function autoSumAi2(p) {
    var L = barLayers(p.bars.map(function (b) { return { x: b.x * 10, n: b.n, dia: b.dia }; }));   // mm
    if (!L.length) return 0;
    var sum = 0, last = L.length - 1;
    L.forEach(function (g, i) {
      if ((i === 0 || i === last) && g.n > 1) {
        var span = Math.max(0, p.bk - (p.fw + g.dia) / 10);
        var a = span / (g.n - 1);
        sum += (g.n - 1) * a * a;
      }
    });
    var side = L.filter(function (g) { return g.n >= 2; });
    for (var i = 1; i < side.length; i++) { var d = (side[i].x - side[i - 1].x) / 10; sum += 2 * d * d; }
    return sum;
  }

  function manderCurve(fpk, epk, r, e) {
    var x = e / epk;
    return fpk * x * r / (r - 1 + Math.pow(x, r));
  }

  // ---- Malzeme modelleri ----
  function sigTension(p, e) {          // H sütunu: çekme (beton)
    if (e > 0) return 0;
    if (e > p.et0) return -p.fcr * ((2 * e / p.et0) - Math.pow(e / p.et0, 2));
    // ε_cr'den sonra doğrusal yumuşama: 2ε_cr'de 0,5 f_cr, 3ε_cr'de sıfır.
    if (e >= p.etz) return -p.fcr + 0.5 * p.fcr / (p.etu - p.et0) * (e - p.et0);
    return 0;
  }
  function sigCover(p, e) {           // kabuk (sargısız) beton — TBDY Şekil 5A.1
    if (e <= 0) return 0;
    if (e <= p.eSp1) return manderCurve(p.fco, p.ecoM, p.rU, e);
    if (e <= p.eSp2) return p.fSp1 * (p.eSp2 - e) / (p.eSp2 - p.eSp1);
    return 0;
  }
  function sigCore(p, e) {            // çekirdek (sargılı) beton — TBDY Denk.(5A.1)
    if (e <= 0) return 0;
    return manderCurve(p.fccM, p.eccM, p.rC, e);
  }
  /**
   * Donatı çeliği — TBDY 2018 Denk.(5A.7), çekme ve basınçta simetrik:
   *   fs = Es·εs                                   (εs ≤ εsy)
   *   fs = fsy                                     (εsy < εs ≤ εsh)
   *   fs = fsu − (fsu − fsy)·(εsu − εs)²/(εsu − εsh)²  (εsh < εs ≤ εsu)
   * εs > εsu: kopma, gerilme sıfır.
   */
  function sigSteel(p, e) {
    var a = Math.abs(e), sg = e > 0 ? 1 : (e < 0 ? -1 : 0);
    if (a <= p.ey) return e * p.Es;
    if (a <= p.esh) return sg * p.fy;
    if (a <= p.esu) {
      var q = (p.esu - a) / (p.esu - p.esh);
      return sg * (p.fu - (p.fu - p.fy) * q * q);
    }
    return 0;
  }

  /**
   * Kesit merkezindeki birim kısalma em ve eğrilik kk (1/cm) için iç kuvvetler: N (t), geometrik merkeze göre M (t·m).
   * Beton net alanla alınır: şeritler brüt alanla toplanır, donatının yerindeki beton katkısı çubuk düzeyinde düşülür.
   */
  function sectionK(p, em, kk) {
    var Fc = 0, Fs = 0, Mc = 0, Ms = 0;
    for (var i = 0; i < p.strips.length; i++) {
      var st = p.strips[i];
      var e = em + st.y * kk;
      var L = sigCover(p, e) * st.Acover + sigCore(p, e) * st.Acore +
        sigTension(p, e) * (st.Acore + st.Acover);
      Fc += L; Mc += L * st.y;
    }
    var esMin = Infinity;
    for (var j = 0; j < p.bars.length; j++) {
      var br = p.bars[j];
      var es = em + br.x * kk;
      if (es < esMin) esMin = es;
      // Çubuk çekirdek sınırları içindeyse sargılı, dışındaysa sargısız beton gerilmesi düşülür.
      var sc = (Math.abs(br.x) <= p.coreHalf ? sigCore(p, es) : sigCover(p, es)) + sigTension(p, es);
      var M = (sigSteel(p, es) - sc) * br.A;
      Fs += M; Ms += M * br.x;
    }
    return {
      N: (Fc + Fs) / 1000, M: (Mc + Ms) / 100000, k: kk * 100, em: em,
      eTop: em + kk * p.h / 2, eCore: em + kk * p.coreHalf, esMin: isFinite(esMin) ? esMin : 0
    };
  }

  /**
   * Referans lifteki (y = yr; verilmezse p.yref, çekirdeğin en dış lifi) birim kısalma eref ve tarafsız eksen
   * derinliği c (üst yüzden) için iç kuvvetler.
   */
  function section(p, eref, c, yr) {
    var h2 = p.h / 2;
    var kk = eref / ((yr === undefined ? p.yref : yr) - h2 + c);   // eğrilik (1/cm)
    return sectionK(p, (c - h2) * kk, kk);
  }

  /** Düzgün birim kısalma e (eğrilik 0) altında iç kuvvetler. Donatısı simetrik olmayan kesitte M ≠ 0'dır. */
  function centric(p, e) { return sectionK(p, e, 0); }

  /**
   * Eksenel kapasiteler (t): Nc merkezî basınç (kabuk sargısız), NcCore kabuk dökülmüş (yalnız çekirdek ve donatı),
   * Nt merkezî çekme. Düzgün birim kısalma 2e-5 adımla taranır. Ayrıca N altında eğrilik sıfırken birim kısalma e0
   * ve moment M0.
   */
  function axialCapacity(p) {
    var top = Math.max(p.ecu, 0.02), de = 2e-5, Nc = 0, NcCore = 0, e0 = null;
    // e0: 0'dan başlayarak N'ye ilk ulaşılan birim kısalma. Kabuk dökülürken N(ε) iki tepeli olabilir; fiziksel yol
    // ilk köktür, bu yüzden kök bütün aralıkta değil ilk işaret değişiminin olduğu adımda aranır.
    var first = function (a, b) {
      return bisect(function (x) { return centric(p, x).N - p.N; }, a, b, centric(p, a).N - p.N, 1e-14);
    };
    if (p.N === 0) e0 = 0;
    for (var e = de; e <= top; e += de) {
      var n = centric(p, e).N;
      if (n > Nc) Nc = n;
      if (e0 === null && p.N > 0 && n >= p.N) e0 = first(e - de, e);
      var nk = 0;
      for (var i = 0; i < p.strips.length; i++) nk += sigCore(p, e) * p.strips[i].Acore;
      for (var j = 0; j < p.bars.length; j++)
        nk += (sigSteel(p, e) - (Math.abs(p.bars[j].x) <= p.coreHalf ? sigCore(p, e) : 0)) * p.bars[j].A;
      if (nk / 1000 > NcCore) NcCore = nk / 1000;
    }
    var Nt = 0;
    for (var et = -de; et >= -p.esu; et -= de) {
      var nt = centric(p, et).N;
      if (nt < Nt) Nt = nt;
      if (e0 === null && p.N < 0 && nt <= p.N) e0 = first(et + de, et);
    }
    p.Nc = Nc; p.NcCore = NcCore; p.Nt = Nt;
    if (e0 === null) e0 = 0;                        // N kapasitenin dışında; run() hesabı durdurur
    p.e0 = e0; p.M0 = e0 === 0 ? 0 : centric(p, e0).M;
    if (Math.abs(p.M0) < 1e-9) p.M0 = 0;            // simetrik kesitte yuvarlama artığı
  }

  function kN(t) { return Math.round(t * 10).toLocaleString('tr-TR') + ' kN'; }

  function bisect(f, lo, hi, flo, tol, maxit) {
    for (var it = 0; it < (maxit || 200); it++) {
      var mid = 0.5 * (lo + hi), fm = f(mid);
      if (fm === 0 || Math.abs(hi - lo) < tol) return mid;
      if ((fm > 0) === (flo > 0)) { lo = mid; flo = fm; } else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  /**
   * Eğrilik kk (1/cm) dayatıldığında N dengesini sağlayan merkez birim kısalması. Kök, tahminden (guess) iki yana
   * genişleyen aralıkta aranır; en yakın kök alınır. wmax: tahminden en çok uzaklık. Bulunamazsa null.
   */
  function solveE(p, kk, Ntarget, guess, w0, wmax) {
    var f = function (x) { return sectionK(p, x, kk).N - Ntarget; };
    var L = guess, R = guess, fL = f(guess), fR = fL, w = w0;
    if (fL === 0) return guess;
    while (guess - L < wmax) {
      var L2 = L - w, R2 = R + w, a = f(L2), b = f(R2), x = null;
      if ((b > 0) !== (fR > 0)) { x = bisect(f, R, R2, fR, 1e-15); if (Math.abs(f(x)) > 1e-3) x = null; }   // sıçrama kök değildir
      if (x === null && (a > 0) !== (fL > 0)) { x = bisect(f, L, L2, fL, 1e-15); if (Math.abs(f(x)) > 1e-3) x = null; }
      if (x !== null) return x;
      L = L2; R = R2; fL = a; fR = b;
      w = Math.min(w * 1.3, 2e-4);
    }
    return null;
  }

  /**
   * Belirli ec için N(c) = N kökünü bulur. Birden fazla kök varsa önceki c'ye en yakın kök seçilir.
   */
  function solveC(p, ec, Ntarget, cPrev, yr) {
    // c, referans lifin (y = yr; verilmezse p.yref) altında kalmalıdır: c = d0 + t, t > 0
    if (yr === undefined) yr = p.yref;
    var d0 = p.h / 2 - yr;
    var f = function (t) { return section(p, ec, d0 + t, yr).N - Ntarget; };
    var h = p.h, tmin = h * 1e-3, tmax = h * 200, n = 600;
    var ratio = Math.pow(tmax / tmin, 1 / n);
    var roots = [];
    var t0 = tmin, f0 = f(t0);
    for (var i = 1; i <= n; i++) {
      var t1 = t0 * ratio, f1 = f(t1);
      if (f0 === 0) roots.push(t0);
      else if ((f0 > 0) !== (f1 > 0)) {
        // İşaret değişimi bir sıçrama da olabilir (ör. çubuğun εsu'da kopması: gerilme fsu'dan sıfıra iner).
        // Orada kalan fark büyüktür; denge kökü değildir, alınmaz (yoksa yakındaki gerçek kök yerine seçilebiliyordu).
        var tr = bisect(f, t0, t1, f0, 1e-12 * h, 200);
        if (Math.abs(f(tr)) <= 0.5) roots.push(tr);
      }
      t0 = t1; f0 = f1;
    }
    if (!roots.length) return null;
    var tPrev = Math.max(cPrev - d0, tmin);
    var best = roots[0];
    for (var k = 1; k < roots.length; k++)
      if (Math.abs(Math.log(roots[k] / tPrev)) < Math.abs(Math.log(best / tPrev))) best = roots[k];
    return d0 + best;
  }

  /**
   * TBDY GÖ sınırları — beton: εc(GÖ), taramanın sonu; çelik: εs(GÖ) = 0,4 εsu (çekme). Çelik sınırı iki satır arasında
   * aşılır; tam εs(GÖ)'deki denge durumu ikiye bölmeyle çözülüp satır olarak eklenir.
   * Ayrıca uyarılar: 0,40 A_c f_ck ve φu'dan önce dayanım kaybı.
   */
  function limits(out, origin, scanOf, solveAt, mkRow) {
    var p = out.params, rows = out.rows;
    out.warnings = [];
    if (p.N > p.NmaxCol) out.warnings.push('N = ' + kN(p.N) + ', 0,40·A_c·f_ck = ' + kN(p.NmaxCol) + ' değerini aşıyor (kolonlarda TBDY 7.3.1.2 sınırı).');
    if (!rows.length) return;
    out.steelGO = -1;
    if (-origin.es >= p.esGO) {
      out.steelAtZero = true;
      out.warnings.push('Donatı, eğrilik sıfırken bile εs(GÖ) = 0,4εsu sınırını aşıyor (N = ' + kN(p.N) + '); φu tanımlı değil.');
    } else {
      for (var q = 0; q < rows.length; q++) if (-rows[q].es >= p.esGO) { out.steelGO = q; break; }
      if (out.steelGO >= 0) {
        var R = rows[q], P = q ? rows[q - 1] : origin, lo = scanOf(P, R.st), hi = scanOf(R, R.st), pLo = P, best = null;
        for (var it = 0; it < 50; it++) {
          var am = (lo + hi) / 2, rm = solveAt(R.st, am, pLo);
          if (rm === null) break;
          if (-rm.esMin >= p.esGO) { hi = am; best = rm; } else { lo = am; pLo = mkRow(rm, R.st); }
        }
        if (best && Math.abs(-best.esMin - p.esGO) < 1e-8 && Math.abs(best.N - p.N) < 1e-3 && best.k > P.k && best.k < R.k) {
          rows.splice(q, 0, mkRow(best, R.st));
          rows[q].go = true;                              // ara satır (tarama adımı değil)
          if (out.rupture >= q) out.rupture++;
        }
      }
    }
    out.concreteGO = rows[rows.length - 1].eref >= p.ecu * (1 - 1e-6) ? rows.length - 1 : -1;
    var cand = [out.concreteGO, out.steelGO].filter(function (x) { return x >= 0; });
    out.uIdx = cand.length && !out.steelAtZero ? Math.min.apply(null, cand) : -1;

    // Tepeden sonra momentin 0,85 M_maks'a indiği eğrilik (φu'dan önceyse uyarı; TBDY'nin GÖ tanımı buna bakmaz)
    var im = 0;
    rows.forEach(function (r, i) { if (r.M > rows[im].M) im = i; });
    var M85 = 0.85 * rows[im].M;
    out.k85 = null;
    if (M85 <= 0) return;
    for (var j = im + 1; j < rows.length; j++) {
      if (rows[j].M < M85) {
        out.k85 = rows[j - 1].k + (rows[j].k - rows[j - 1].k) * (rows[j - 1].M - M85) / (rows[j - 1].M - rows[j].M);
        break;
      }
    }
    if (out.k85 !== null && (out.uIdx < 0 || j <= out.uIdx))
      out.warnings.push('Moment, ' + (out.uIdx < 0 ? '' : 'φu\'dan önce ') + 'φ = ' + out.k85.toFixed(4).replace('.', ',') + ' rad/m\'de 0,85 M_maks\'a iniyor'
        + (out.uIdx < 0 ? '.' : '; φu\'da M = %' + Math.round(rows[out.uIdx].M / rows[im].M * 100) + ' M_maks.'));
  }

  /** Moment–eğrilik eğrisi */
  function run(inp) {
    var p = derive(inp);
    var out = { params: p, rows: [], messages: [] };
    if (p.inputError || p.manderError || p.steelError) {
      // geçersiz girdide türetilen Mander/çelik hataları yanıltıcı olur: yalnız girdi hatası gösterilir
      var err = p.inputError || [p.manderError, p.steelError].filter(Boolean).join(' ');
      out.messages.push(err); out.error = err; return out;
    }
    // Kapasite denetimi: N kesitin merkezî kapasitesini aşıyorsa hiçbir eğrilikte denge yoktur.
    axialCapacity(p);
    out.M0 = p.M0;
    if (p.N >= p.Nc || p.N <= p.Nt) {
      var ce = p.N > 0
        ? 'N = ' + kN(p.N) + ', kesitin merkezî basınç kapasitesini (N_c = ' + kN(p.Nc) + ') aşıyor; eğri hesaplanamaz.'
        : 'N = ' + kN(p.N) + ', kesitin merkezî çekme kapasitesini (' + kN(p.Nt) + ') aşıyor; eğri hesaplanamaz.';
      out.messages.push(ce); out.error = ce; return out;
    }
    // Moment, geometrik merkeze göredir. Donatısı simetrik olmayan kesitte yüksek N altında eğri negatif momentle
    // (M0) başlayabilir; bu yüzden yalnızca eğri pozitif momente ulaştıktan sonra sıfırın altına inerse durulur.
    // Yalnız N > 0 için: eksenel çekmede kesit çatlarken moment kısa süre negatife inip yeniden artabilir.
    var hadPos = false;
    var spall = p.N > p.NcCore;
    var endMsg = function (why) {
      return why + (spall
        ? ' Kabuk döküldükten sonra sargılı çekirdek ve donatı bu eksenel yükü taşıyamıyor (çekirdeğin merkezî kapasitesi '
          + kN(p.NcCore) + ' < N = ' + kN(p.N) + '); eğri burada biter.'
        : ' Kesit bu eksenel yükü daha büyük eğrilikte taşıyamıyor; eğri burada biter.');
    };

    // Tarama değişkeni a, üç aşamalıdır:
    //  0. (yalnız N ≠ 0) Eğrilik. Eğrilik sıfırken birim kısalma e0'dır; tarama oradan başlar.
    //     N > 0: üst lif 1,25 e0'a gelince (ya da eğrilikte limit noktada) 1. aşamaya geçilir. N < 0: sonuna dek sürer.
    //  1. Kesitin en dış basınç lifindeki (üst yüz) birim kısalma. Az donatılı kesitte M_maks anında
    //     tarafsız eksen kabuğun içinde olabilir; çekirdek lifi çekmeye geçer.
    //     Üst lif bu aşamada hep basınçtadır.
    //  2. Kabuk tamamen dökülünce (ε_üst ≥ ε_sp2 = 0,005) ve çekirdek lifi basınçtaysa çekirdeğin en dış lifindeki
    //     birim kısalma. Dökülmeden sonra üst lifin birim kısalması denge yolunda geri dönebilir.
    // Adım 1. ve 2. aşamada da = (εc(GÖ) − 1,25 e0)/200. Bitiş: çekirdek lifi εc(GÖ)'ye (TBDY 5.8.1.1)
    // ulaşınca ya da en çok çekilen donatı kopunca (εs = εsu), hangisi önce gelirse.
    var N = p.N, ytop = p.h / 2, e0 = p.e0;
    var da = (p.ecu - Math.min(1.25 * Math.max(e0, 0), 0.5 * p.ecu)) / NSTEP;
    var maxStep = 50 * NSTEP, stage = N === 0 ? 1 : 0, a1 = 0, n1 = 0, aCore = 0, a;
    // 0. aşamanın eğrilik adımı. Çekmede: çatlama bölgesinde sık (kcap/50), sonra eğrilikle büyür, en çok kcap.
    var xLow = p.bars.reduce(function (m, b) { return Math.min(m, b.x); }, 0);
    var kcap = (p.esu + p.ecu) / (ytop - xLow) / NSTEP;
    var dkOf = function (k) { return N > 0 ? e0 / (40 * p.h) : Math.min(kcap, Math.max(kcap / 50, 0.05 * k)); };
    var mkRow = function (r, st) {
      return { ec: r.eTop, eref: r.eCore, ecore: r.eCore, es: r.esMin, em: r.em, c: p.h / 2 + r.em / (r.k / 100),
        N: r.N, k: r.k, M: r.M, MkNm: r.M * 10, st: st };
    };
    var origin = { ec: e0, eref: e0, ecore: e0, es: e0, em: e0, c: N === 0 ? p.h : p.h * 200, N: N, k: 0, M: p.M0, MkNm: p.M0 * 10, st: 0 };
    out.origin = origin;                                                   // eğrilik sıfırken durum (tablo ve grafik)
    var lastRow = function () { return out.rows.length ? out.rows[out.rows.length - 1] : origin; };
    var scanOf = function (row, st) { return st === 0 ? row.k / 100 : st === 1 ? row.ec : row.eref; };
    // Tarama değişkeni a iken denge durumu; prev önceki satır (kök seçimi ona en yakın olana göre), prev2 ondan önceki.
    var solveAt = function (st, a, prev, prev2) {
      if (st !== 0) {
        var yr = st === 1 ? ytop : p.yref, c = solveC(p, a, N, prev.c, yr);
        return c === null ? null : section(p, a, c, yr);
      }
      var dk = a - prev.k / 100, g = prev.em;
      if (prev2 && prev.k > prev2.k) g += (prev.em - prev2.em) / (prev.k - prev2.k) * dk * 100;
      var w0 = Math.max(0.02 * dk * p.h, 1e-9);
      var em = solveE(p, a, N, g, w0, N > 0 ? 3 * dk * p.h + 1e-4 : p.esu + a * p.h);
      return em === null ? null : sectionK(p, em, a);
    };
    var past = function (r) { return -r.esMin > p.esu || r.eCore > p.ecu * (1 + 1e-12); };
    for (var i = 0; i <= maxStep; i++) {
      var prev = lastRow(), prev2 = out.rows.length > 1 ? out.rows[out.rows.length - 2] : (out.rows.length ? origin : null);
      if (stage === 0) a = prev.k / 100 + dkOf(prev.k / 100);
      else if (stage === 1) a = a1 + (++n1) * da;
      else { aCore = Math.min(aCore + da, p.ecu); a = aCore; }
      var r = solveAt(stage, a, prev, prev2);
      // Kopmaya çok yakın (εs > 0,95 εsu) bir satırdan sonra hiç kök kalmıyorsa da donatı kopmuştur: kopmuş çubukla
      // denge yoktur (çekme kuvveti birden kaybolur).
      var nearRup = r === null && -prev.es > 0.95 * p.esu;
      if (stage === 0 && N > 0 && r === null && !nearRup) {              // eğrilikte limit nokta: birim kısalmayla sürdür
        stage = 1; a1 = prev.ec; n1 = 0;
        continue;
      }
      if ((r !== null && past(r)) || nearRup) {
        // Beton sınırı aşıldıysa: çekirdek lifi tam εc(GÖ)'de, çekirdek lifiyle çözülür.
        if (r !== null && stage === 1 && r.eCore > p.ecu) {
          var ru = solveAt(2, p.ecu, prev);
          if (ru !== null && -ru.esMin <= p.esu && Math.abs(N - ru.N) <= 1 && (ru.M >= 0 || !hadPos) && ru.eTop >= prev.ec) {
            out.rows.push(mkRow(ru, 2));
            break;
          }
        }
        // Son geçerli nokta ikiye bölmeyle aranır. Kopmaya yakın denge yolu geri döner (a artarken
        // çubuk sağlamken denge kalmaz); bu durumda son geçerli satır kopma noktasıdır (εs ≈ εsu).
        var lo = scanOf(prev, stage), hi = a, pLo = prev, best = null;
        for (var it = 0; it < 60 && hi - lo > 1e-14; it++) {
          var am = (lo + hi) / 2, rm = solveAt(stage, am, pLo);
          if (rm === null || past(rm) || Math.abs(N - rm.N) > 1 || (rm.M < 0 && hadPos)) hi = am;
          else { lo = am; best = pLo = mkRow(rm, stage); }
        }
        if (best) out.rows.push(best);
        if ((nearRup || -r.esMin > p.esu) && out.rows.length) out.rupture = out.rows.length - 1;
        break;
      }
      if (r === null) {
        out.messages.push(!out.rows.length
          ? 'İlk adımda denge kurulamadı: N = ' + kN(N) + ' (merkezî ' + (N < 0 ? 'çekme' : 'basınç') + ' kapasitesi '
            + kN(N < 0 ? p.Nt : p.Nc) + ').'
          : N < 0 && -N * 1000 >= p.Ast * p.fu * 0.999
            ? 'Kesit çatlayınca donatı bu çekmeyi tek başına taşıyamıyor (A_s·f_su = ' + kN(p.Ast * p.fu / 1000) + ', N = ' + kN(N) + '); eğri çatlamada biter.'
          : spall ? endMsg('ε = ' + a.toExponential(3) + ' için denge bulunamadı.')
            : (stage === 0 ? 'Eğrilik ' + (a * 100).toFixed(4) + ' rad/m' : 'ε = ' + a.toExponential(3)) + ' için denge bulunamadı; hesap durduruldu.');
        break;
      }
      if (Math.abs(N - r.N) > 1) { out.messages.push('ec = ' + r.eTop.toExponential(4) + ' için eksenel kuvvet dengesi > 1 t; hesap durduruldu.'); break; }
      if (r.M < 0 && hadPos) { out.messages.push(endMsg('Moment sıfıra indi.')); break; }
      if (r.M > 0 && N > 0) hadPos = true;
      out.rows.push(mkRow(r, stage));
      if (stage === 2 && a >= p.ecu) break;                                            // çekirdek lifi εc(GÖ)'de
      if (stage === 0 && N > 0 && r.eTop >= 1.25 * e0) { stage = 1; a1 = r.eTop; n1 = 0; }
      if (stage === 1 && r.eTop >= p.eSp2 && r.eCore > 0) { stage = 2; aCore = r.eCore; }
      if (i === maxStep) out.messages.push('Çekirdek lifi ' + maxStep + ' adımda εc(GÖ)\'ye ulaşmadı; hesap durduruldu.');
    }
    if (out.rupture === undefined) out.rupture = -1;
    limits(out, origin, scanOf, solveAt, mkRow);
    return out;
  }

  var api = {
    derive: derive, run: run, barLayers: barLayers, section: section, sectionK: sectionK, centric: centric,
    sigCover: sigCover, sigCore: sigCore, sigSteel: sigSteel, sigTension: sigTension,
    NSTRIP: NSTRIP, NSTRIP_T: NSTRIP_T, NSTEP: NSTEP
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MK = api;
})(this);
