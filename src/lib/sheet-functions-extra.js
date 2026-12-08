/* eslint-disable -- written in the engine's own style (sheet-engine.js), which lint rules would change */
// @ts-nocheck
// The last groups of Google Sheets' functions (8 Dec 2026): complex numbers (IM…), bonds and loans (coupons, PRICE,
// YIELD, DURATION, IPMT/PPMT, XNPV/XIRR…), the t, F, chi-square, beta and gamma distributions, and the LAMBDA family
// (LAMBDA, MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY; a LAMBDA named with LET is called by its name). Tested in
// src/lib/__tests__/sheet-functions.test.ts against values worked out independently (numerical integration, Python's
// complex maths, and the worked examples published for each finance function).
export function installExtra(h, helpers) {
  const { FN, ERR, isErr, isArr, isRg, num, str, truthy, fromSerial, toSerial } = h;
  const { numbers } = helpers;
  const bool = function (v) { return truthy(v) === true; };
  const sumOf = function (a) { return a.reduce(function (s, x) { return s + x; }, 0); };

  // ---------- complex numbers: "3+4i" text, as Google writes them (15 significant digits) ----------
  const NUM = '(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
  const coef = function (t) { return t === '' || t === '+' ? 1 : t === '-' ? -1 : Number(t); };
  function parseC(v) {
    if (typeof v === 'number') return [v, 0];
    const s = str(v).replace(/\s+/g, '');
    if (s === '') return [0, 0];
    let m;
    if ((m = new RegExp('^([+-]?' + NUM + ')$', 'i').exec(s))) return [Number(m[1]), 0];
    if ((m = new RegExp('^([+-]?(?:' + NUM + ')?)[ij]$', 'i').exec(s))) return [0, coef(m[1])];
    if ((m = new RegExp('^([+-]?' + NUM + ')([+-](?:' + NUM + ')?)[ij]$', 'i').exec(s))) return [Number(m[1]), coef(m[2])];
    return null;
  }
  const n15 = function (x) { const s = Number(x.toPrecision(15)); return String(Math.abs(s) < 1e-15 ? 0 : s); };
  function fmtC(re, im, unit) {
    unit = unit || 'i';
    if (Math.abs(im) < 1e-15) return n15(re);
    const mag = Math.abs(Number(im.toPrecision(15))), ims = (mag === 1 ? '' : n15(mag)) + unit;
    if (Math.abs(re) < 1e-15) return (im < 0 ? '-' : '') + ims;
    return n15(re) + (im < 0 ? '-' : '+') + ims;
  }
  const cfn = function (f) { return function () { const a = Array.prototype.map.call(arguments, function (x) { return parseC(this.scalar(x)); }, this); if (a.some(function (x) { return !x; })) return ERR('#NUM!'); const r = f.apply(null, a); return Array.isArray(r) ? fmtC(r[0], r[1]) : r; }; };
  const cmul = function (a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; };
  const cdiv = function (a, b) { const d = b[0] * b[0] + b[1] * b[1]; return d === 0 ? null : [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const cabs = function (a) { return Math.hypot(a[0], a[1]); }, carg = function (a) { return Math.atan2(a[1], a[0]); };
  const cln = function (a) { return [Math.log(cabs(a)), carg(a)]; };

  // ---------- incomplete beta and gamma (Numerical Recipes), for the t, F, chi-square, beta and gamma distributions ----------
  const lgam = function (x) { return FN.GAMMALN.call({ lift: function (a, f) { return f.apply(null, a); } }, x); };
  function betacf(a, b, x) {
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < 1e-300) d = 1e-300; d = 1 / d; let hh = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; hh *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d;
      const del = d * c; hh *= del; if (Math.abs(del - 1) < 1e-15) break;
    }
    return hh;
  }
  function ibeta(x, a, b) { // regularized I_x(a, b)
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgam(a + b) - lgam(a) - lgam(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  function gammp(a, x) { // regularized lower P(a, x)
    if (x <= 0) return 0;
    if (x < a + 1) { let ap = a, del = 1 / a, s = del; for (let n = 0; n < 500; n++) { ap++; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-16) break; } return s * Math.exp(-x + a * Math.log(x) - lgam(a)); }
    let b = x + 1 - a, c = 1e300, d = 1 / b, hh = d;
    for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; hh *= del; if (Math.abs(del - 1) < 1e-16) break; }
    return 1 - Math.exp(-x + a * Math.log(x) - lgam(a)) * hh;
  }
  // The point where a rising cumulative curve reaches p (bisection then Newton-free polish; 1e-13).
  function invert(F, p, lo, hi) { while (F(hi) < p) hi *= 2; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (F(m) < p) lo = m; else hi = m; if (hi - lo < 1e-14 * Math.max(1, Math.abs(m))) break; } return (lo + hi) / 2; }
  const tcdf = function (t, v) { const x = v / (v + t * t), tail = 0.5 * ibeta(x, v / 2, 0.5); return t >= 0 ? 1 - tail : tail; };
  const tpdf = function (t, v) { return Math.exp(lgam((v + 1) / 2) - lgam(v / 2)) / Math.sqrt(v * Math.PI) * Math.pow(1 + t * t / v, -(v + 1) / 2); };
  const fcdf = function (x, a, b) { return x <= 0 ? 0 : ibeta(a * x / (a * x + b), a / 2, b / 2); };
  const fpdf = function (x, a, b) { return x <= 0 ? 0 : Math.exp(0.5 * (a * Math.log(a * x) + b * Math.log(b) - (a + b) * Math.log(a * x + b)) - Math.log(x) - (lgam(a / 2) + lgam(b / 2) - lgam((a + b) / 2))); };
  const chicdf = function (x, k) { return gammp(k / 2, x / 2); };
  const chipdf = function (x, k) { return x <= 0 ? 0 : Math.exp((k / 2 - 1) * Math.log(x) - x / 2 - (k / 2) * Math.LN2 - lgam(k / 2)); };
  const lift = function (fn) { return function () { const args = Array.prototype.slice.call(arguments); return this.lift(args, function () { const v = Array.prototype.map.call(arguments, function (x) { return typeof x === 'boolean' ? x : num(x); }); for (const x of v) if (isErr(x)) return x; const out = fn.apply(null, v); return typeof out === 'number' && !Number.isFinite(out) ? ERR('#NUM!') : out; }); }; };

  // ---------- bonds and loans: day counts (basis 0 US 30/360, 1 actual/actual, 2 actual/360, 3 actual/365, 4 European 30/360) ----------
  const ymd = function (s) { return fromSerial(Math.floor(s)); };
  const leap = function (y) { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); };
  function days360(a, b, european) { const x = ymd(a), y = ymd(b); let d1 = x.d, d2 = y.d;
    if (european) { if (d1 === 31) d1 = 30; if (d2 === 31) d2 = 30; }
    else { const lastFeb = function (t) { return t.m === 1 && t.d === new Date(Date.UTC(t.y, 2, 0)).getUTCDate(); }; if (lastFeb(x) && lastFeb(y)) d2 = 30; if (lastFeb(x)) d1 = 30; if (d2 === 31 && d1 >= 30) d2 = 30; if (d1 === 31) d1 = 30; }
    return (y.y - x.y) * 360 + (y.m - x.m) * 30 + (d2 - d1); }
  const dayCount = function (a, b, basis) { return basis === 0 ? days360(a, b, false) : basis === 4 ? days360(a, b, true) : Math.floor(b) - Math.floor(a); };
  const yearDays = function (a, basis) { return basis === 1 ? (leap(ymd(a).y) ? 366 : 365) : basis === 3 ? 365 : 360; };
  const addMonths = function (s, n) { const d = ymd(s), t = new Date(Date.UTC(d.y, d.m + n, 1)), last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return toSerial(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d.d, last)); };
  // Coupon dates around settlement: step back from maturity by 12/frequency months.
  function coupons(settle, mat, freq) { const step = 12 / freq; let n = 0, next = mat, prev = addMonths(mat, -step); while (prev > settle) { next = prev; n++; prev = addMonths(mat, -step * (n + 1)); } return { pcd: prev, ncd: next, num: n + 1 }; }
  function couponDays(settle, mat, freq, basis) { const c = coupons(settle, mat, freq); const E = basis === 1 ? c.ncd - c.pcd : basis === 3 ? 365 / freq : 360 / freq; const A = dayCount(c.pcd, settle, basis); return { E: E, A: A, DSC: basis === 0 || basis === 4 ? E - A : c.ncd - settle, N: c.num, c: c }; }
  function priceOf(settle, mat, rate, yld, redemption, freq, basis) {
    const d = couponDays(settle, mat, freq, basis), cpn = 100 * rate / freq, N = d.N;
    if (N === 1) { const t = d.DSC / d.E; return (redemption + cpn) / (1 + t * yld / freq) - d.A / d.E * cpn; }
    let p = redemption / Math.pow(1 + yld / freq, N - 1 + d.DSC / d.E);
    for (let k = 1; k <= N; k++) p += cpn / Math.pow(1 + yld / freq, k - 1 + d.DSC / d.E);
    return p - d.A / d.E * cpn;
  }
  const bondArgs = function (fn) { return function () { const v = Array.prototype.map.call(arguments, function (x) { return x == null ? null : num(this.scalar(x)); }, this); for (const x of v) if (isErr(x)) return x; return fn.apply(this, v); }; };
  const okBond = function (s, m, f, b) { return s < m && [1, 2, 4].includes(f) && b >= 0 && b <= 4; };
  const per = function (r, nper, pv, fv, type) { const q = Math.pow(1 + r, nper); return r === 0 ? -(pv + fv) / nper : -(r * (pv * q + fv)) / ((1 + r * type) * (q - 1)); };

  // ---------- LAMBDA: a value holding its parameters, its body and the names it can see ----------
  const isLam = function (v) { return v && typeof v === 'object' && 'lam' in v; };
  const call = function (wb, lam, args) { const vars = Object.assign({}, lam.lam.vars); lam.lam.params.forEach(function (p, i) { vars[p] = args[i]; }); return wb.eval(lam.lam.body, Object.assign({}, lam.lam.ctx, { vars: vars })); };
  FN.__call = call; // the engine calls a LAMBDA value through this (by name, or LAMBDA(…)(…))

  Object.assign(FN, {
    // complex
    COMPLEX: function (re, im, unit) { const a = num(this.scalar(re)), b = num(this.scalar(im)), u = unit == null ? 'i' : str(this.scalar(unit)); if (isErr(a) || isErr(b)) return ERR('#VALUE!'); if (u !== 'i' && u !== 'j') return ERR('#VALUE!'); return fmtC(a, b, u); },
    IMREAL: cfn(function (a) { return a[0]; }), IMAGINARY: cfn(function (a) { return a[1]; }), IMABS: cfn(cabs), IMARGUMENT: cfn(function (a) { return a[0] === 0 && a[1] === 0 ? ERR('#DIV/0!') : carg(a); }),
    IMCONJUGATE: cfn(function (a) { return [a[0], -a[1]]; }), IMSUM: cfn(function () { return Array.prototype.reduce.call(arguments, function (s, x) { return [s[0] + x[0], s[1] + x[1]]; }, [0, 0]); }),
    IMSUB: cfn(function (a, b) { return [a[0] - b[0], a[1] - b[1]]; }), IMPRODUCT: cfn(function () { return Array.prototype.reduce.call(arguments, cmul, [1, 0]); }),
    IMDIV: cfn(function (a, b) { return cdiv(a, b) || ERR('#NUM!'); }), IMEXP: cfn(function (a) { const e = Math.exp(a[0]); return [e * Math.cos(a[1]), e * Math.sin(a[1])]; }),
    IMLN: cfn(function (a) { return cabs(a) === 0 ? ERR('#NUM!') : cln(a); }), IMLOG10: cfn(function (a) { const l = cln(a); return [l[0] / Math.LN10, l[1] / Math.LN10]; }), IMLOG2: cfn(function (a) { const l = cln(a); return [l[0] / Math.LN2, l[1] / Math.LN2]; }),
    IMPOWER: function (z, n) { const a = parseC(this.scalar(z)), k = num(this.scalar(n)); if (!a || isErr(k)) return ERR('#NUM!'); if (Number.isInteger(k) && k >= 0) { let r = [1, 0]; for (let i = 0; i < k; i++) r = cmul(r, a); return fmtC(r[0], r[1]); } const m = Math.pow(cabs(a), k), t = carg(a) * k; return fmtC(m * Math.cos(t), m * Math.sin(t)); },
    IMSQRT: cfn(function (a) { const m = Math.sqrt(cabs(a)), t = carg(a) / 2; return [m * Math.cos(t), m * Math.sin(t)]; }),
    IMSIN: cfn(function (a) { return [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])]; }), IMCOS: cfn(function (a) { return [Math.cos(a[0]) * Math.cosh(a[1]), -Math.sin(a[0]) * Math.sinh(a[1])]; }),

    // distributions
    'T.DIST': lift(function (t, v, c) { v = Math.floor(v); if (v < 1) return ERR('#NUM!'); return bool(c) ? tcdf(t, v) : tpdf(t, v); }),
    'T.DIST.2T': lift(function (t, v) { v = Math.floor(v); return t < 0 || v < 1 ? ERR('#NUM!') : 2 * (1 - tcdf(t, v)); }),
    'T.DIST.RT': lift(function (t, v) { v = Math.floor(v); return v < 1 ? ERR('#NUM!') : 1 - tcdf(t, v); }),
    'T.INV': lift(function (p, v) { v = Math.floor(v); if (p <= 0 || p >= 1 || v < 1) return ERR('#NUM!'); const x = invert(function (t) { return tcdf(t, v); }, Math.max(p, 1 - p), 0, 10); return p < 0.5 ? -x : x; }),
    'T.INV.2T': lift(function (p, v) { v = Math.floor(v); if (p <= 0 || p > 1 || v < 1) return ERR('#NUM!'); return invert(function (t) { return tcdf(t, v); }, 1 - p / 2, 0, 10); }),
    'CHISQ.DIST': lift(function (x, k, c) { if (x < 0 || k < 1) return ERR('#NUM!'); return bool(c) ? chicdf(x, k) : chipdf(x, k); }),
    'CHISQ.DIST.RT': lift(function (x, k) { return x < 0 || k < 1 ? ERR('#NUM!') : 1 - chicdf(x, k); }),
    'CHISQ.INV': lift(function (p, k) { return p < 0 || p >= 1 || k < 1 ? ERR('#NUM!') : invert(function (x) { return chicdf(x, k); }, p, 0, 10 + k); }),
    'CHISQ.INV.RT': lift(function (p, k) { return p <= 0 || p > 1 || k < 1 ? ERR('#NUM!') : invert(function (x) { return chicdf(x, k); }, 1 - p, 0, 10 + k); }),
    'F.DIST': lift(function (x, a, b, c) { if (x < 0 || a < 1 || b < 1) return ERR('#NUM!'); return bool(c) ? fcdf(x, a, b) : fpdf(x, a, b); }),
    'F.DIST.RT': lift(function (x, a, b) { return x < 0 || a < 1 || b < 1 ? ERR('#NUM!') : 1 - fcdf(x, a, b); }),
    'F.INV': lift(function (p, a, b) { return p < 0 || p >= 1 || a < 1 || b < 1 ? ERR('#NUM!') : invert(function (x) { return fcdf(x, a, b); }, p, 0, 10); }),
    'F.INV.RT': lift(function (p, a, b) { return p <= 0 || p > 1 || a < 1 || b < 1 ? ERR('#NUM!') : invert(function (x) { return fcdf(x, a, b); }, 1 - p, 0, 10); }),
    'BETA.DIST': function (x, a, b, c, lo, hi) { return lift(function (v, al, be, cu, A, B) { A = A == null ? 0 : A; B = B == null ? 1 : B; if (al <= 0 || be <= 0 || v < A || v > B || A >= B) return ERR('#NUM!'); const z = (v - A) / (B - A); return bool(cu) ? ibeta(z, al, be) : Math.exp((al - 1) * Math.log(z) + (be - 1) * Math.log(1 - z) - (lgam(al) + lgam(be) - lgam(al + be))) / (B - A); }).call(this, x, a, b, c, lo == null ? 0 : lo, hi == null ? 1 : hi); },
    'BETA.INV': function (p, a, b, lo, hi) { return lift(function (q, al, be, A, B) { if (q <= 0 || q >= 1 || al <= 0 || be <= 0) return ERR('#NUM!'); return A + (B - A) * invert(function (z) { return ibeta(z, al, be); }, q, 0, 1); }).call(this, p, a, b, lo == null ? 0 : lo, hi == null ? 1 : hi); },
    'GAMMA.DIST': lift(function (x, a, b, c) { if (x < 0 || a <= 0 || b <= 0) return ERR('#NUM!'); return bool(c) ? gammp(a, x / b) : Math.exp((a - 1) * Math.log(x) - x / b - lgam(a) - a * Math.log(b)); }),
    'GAMMA.INV': lift(function (p, a, b) { return p < 0 || p >= 1 || a <= 0 || b <= 0 ? ERR('#NUM!') : invert(function (x) { return gammp(a, x / b); }, p, 0, 10 * a * b + 10); }),

    // bonds, bills and loans
    COUPNUM: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? coupons(s, m, f).num : ERR('#NUM!'); }),
    COUPNCD: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? coupons(s, m, f).ncd : ERR('#NUM!'); }),
    COUPPCD: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? coupons(s, m, f).pcd : ERR('#NUM!'); }),
    COUPDAYS: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? couponDays(s, m, f, b).E : ERR('#NUM!'); }),
    COUPDAYBS: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? couponDays(s, m, f, b).A : ERR('#NUM!'); }),
    COUPDAYSNC: bondArgs(function (s, m, f, b) { b = b || 0; return okBond(s, m, f, b) ? couponDays(s, m, f, b).DSC : ERR('#NUM!'); }),
    PRICE: bondArgs(function (s, m, rate, yld, red, f, b) { b = b || 0; return okBond(s, m, f, b) && rate >= 0 && yld >= 0 ? priceOf(s, m, rate, yld, red, f, b) : ERR('#NUM!'); }),
    YIELD: bondArgs(function (s, m, rate, pr, red, f, b) { b = b || 0; if (!okBond(s, m, f, b)) return ERR('#NUM!'); let lo = -0.99, hi = 2; for (let i = 0; i < 200; i++) { const y = (lo + hi) / 2; if (priceOf(s, m, rate, y, red, f, b) > pr) lo = y; else hi = y; } return (lo + hi) / 2; }),
    DURATION: bondArgs(function (s, m, cpn, yld, f, b) { b = b || 0; if (!okBond(s, m, f, b)) return ERR('#NUM!'); const d = couponDays(s, m, f, b), N = d.N, c = 100 * cpn / f, y = 1 + yld / f, t0 = d.DSC / d.E; let pv = 0, w = 0; for (let k = 1; k <= N; k++) { const t = k - 1 + t0, cf = c + (k === N ? 100 : 0), v = cf / Math.pow(y, t); pv += v; w += t * v; } return w / pv / f; }),
    MDURATION: function () { const d = FN.DURATION.apply(this, arguments); if (isErr(d)) return d; const yld = num(this.scalar(arguments[3])), f = num(this.scalar(arguments[4])); return d / (1 + yld / f); },
    ACCRINTM: bondArgs(function (iss, s, rate, par, b) { b = b || 0; return iss >= s || rate <= 0 ? ERR('#NUM!') : par * rate * dayCount(iss, s, b) / yearDays(iss, b); }),
    DISC: bondArgs(function (s, m, pr, red, b) { b = b || 0; return s >= m || pr <= 0 || red <= 0 ? ERR('#NUM!') : (red - pr) / red * yearDays(s, b) / dayCount(s, m, b); }),
    INTRATE: bondArgs(function (s, m, inv, red, b) { b = b || 0; return s >= m ? ERR('#NUM!') : (red - inv) / inv * yearDays(s, b) / dayCount(s, m, b); }),
    RECEIVED: bondArgs(function (s, m, inv, disc, b) { b = b || 0; return s >= m ? ERR('#NUM!') : inv / (1 - disc * dayCount(s, m, b) / yearDays(s, b)); }),
    PRICEDISC: bondArgs(function (s, m, disc, red, b) { b = b || 0; return s >= m ? ERR('#NUM!') : red - disc * red * dayCount(s, m, b) / yearDays(s, b); }),
    YIELDDISC: bondArgs(function (s, m, pr, red, b) { b = b || 0; return s >= m ? ERR('#NUM!') : (red - pr) / pr * yearDays(s, b) / dayCount(s, m, b); }),
    TBILLPRICE: bondArgs(function (s, m, disc) { return s >= m ? ERR('#NUM!') : 100 * (1 - disc * (m - s) / 360); }),
    TBILLYIELD: bondArgs(function (s, m, pr) { return s >= m ? ERR('#NUM!') : (100 - pr) / pr * 360 / (m - s); }),
    TBILLEQ: bondArgs(function (s, m, disc) { return s >= m ? ERR('#NUM!') : 365 * disc / (360 - disc * (m - s)); }),
    IPMT: bondArgs(function (r, p, n, pv, fv, type) { fv = fv || 0; type = type || 0; if (p < 1 || p > n) return ERR('#NUM!'); const pmt = per(r, n, pv, fv, type); let bal = pv; for (let k = 1; k < p; k++) bal = bal * (1 + r) + pmt; return type === 1 ? (p === 1 ? 0 : -(bal + pmt) * r) : -bal * r; }),
    PPMT: bondArgs(function (r, p, n, pv, fv, type) { fv = fv || 0; type = type || 0; return per(r, n, pv, fv, type) - FN.IPMT.call(this, r, p, n, pv, fv, type); }),
    CUMIPMT: bondArgs(function (r, n, pv, a, b, type) { if (a < 1 || b < a || b > n || r <= 0 || pv <= 0) return ERR('#NUM!'); let s = 0; for (let p = a; p <= b; p++) s += FN.IPMT.call(this, r, p, n, pv, 0, type); return s; }),
    CUMPRINC: bondArgs(function (r, n, pv, a, b, type) { if (a < 1 || b < a || b > n || r <= 0 || pv <= 0) return ERR('#NUM!'); let s = 0; for (let p = a; p <= b; p++) s += FN.PPMT.call(this, r, p, n, pv, 0, type); return s; }),
    DB: bondArgs(function (cost, salvage, life, period, month) { month = month == null ? 12 : month; if (cost < 0 || life <= 0 || period < 1) return ERR('#NUM!'); const rate = Math.round((1 - Math.pow(salvage / cost, 1 / life)) * 1000) / 1000; let total = 0, dep = 0; for (let p = 1; p <= period; p++) { if (p === 1) dep = cost * rate * month / 12; else if (p === Math.floor(life) + 1) dep = (cost - total) * rate * (12 - month) / 12; else dep = (cost - total) * rate; total += dep; } return dep; }),
    DDB: bondArgs(function (cost, salvage, life, period, factor) { factor = factor == null ? 2 : factor; if (life <= 0 || period < 1 || period > life) return ERR('#NUM!'); let book = cost, dep = 0; for (let p = 1; p <= period; p++) { dep = Math.min(book * factor / life, Math.max(0, book - salvage)); book -= dep; } return dep; }),
    SYD: bondArgs(function (cost, salvage, life, p) { return life <= 0 || p < 1 || p > life ? ERR('#NUM!') : (cost - salvage) * (life - p + 1) * 2 / (life * (life + 1)); }),
    FVSCHEDULE: function (pv, rates) { const p = num(this.scalar(pv)), r = this.values(rates); return r.reduce(function (s, x) { return s * (1 + (typeof x === 'number' ? x : 0)); }, p); },
    MIRR: function (vals, fin, re) { const a = numbers(this, [vals]); if (isErr(a)) return a; const f = num(this.scalar(fin)), rr = num(this.scalar(re)), n = a.length; let pvNeg = 0, fvPos = 0; a.forEach(function (x, i) { if (x < 0) pvNeg += x / Math.pow(1 + f, i); else fvPos += x * Math.pow(1 + rr, n - 1 - i); }); return pvNeg === 0 || fvPos === 0 ? ERR('#DIV/0!') : Math.pow(-fvPos / pvNeg, 1 / (n - 1)) - 1; },
    XNPV: function (rate, vals, dates) { const r = num(this.scalar(rate)), v = this.values(vals), d = this.values(dates); if (v.length !== d.length) return ERR('#NUM!'); return v.reduce(function (s, x, i) { return s + x / Math.pow(1 + r, (d[i] - d[0]) / 365); }, 0); },
    XIRR: function (vals, dates, guess) { const v = this.values(vals), d = this.values(dates); if (v.length !== d.length) return ERR('#NUM!'); let r = guess == null ? 0.1 : num(this.scalar(guess)); for (let i = 0; i < 100; i++) { let f = 0, df = 0; v.forEach(function (x, k) { const t = (d[k] - d[0]) / 365; f += x / Math.pow(1 + r, t); df -= t * x / Math.pow(1 + r, t + 1); }); const n = r - f / df; if (Math.abs(n - r) < 1e-12) return n; r = n; } return ERR('#NUM!'); },

    // LAMBDA family
    LAMBDA: { lazy: true, run: function (args, ctx) { const params = args.slice(0, -1).map(function (a) { return a.k === 'name' ? a.v : null; }); if (params.some(function (p) { return !p; })) return ERR('#VALUE!'); return { lam: { params: params, body: args[args.length - 1], vars: Object.assign({}, ctx.vars), ctx: ctx } }; } },
    MAP: function () { const f = arguments[arguments.length - 1]; if (!isLam(f)) return ERR('#VALUE!'); const lists = Array.prototype.slice.call(arguments, 0, -1).map(function (a) { return this.values(a); }, this); const self = this; return { a: lists[0].map(function (_, i) { return self.scalar(call(self, f, lists.map(function (l) { return l[i]; }))); }) }; },
    REDUCE: function (init, range, f) { if (!isLam(f)) return ERR('#VALUE!'); const self = this; return this.values(range).reduce(function (acc, x) { return self.scalar(call(self, f, [acc, x])); }, this.scalar(init)); },
    SCAN: function (init, range, f) { if (!isLam(f)) return ERR('#VALUE!'); const self = this, out = []; let acc = this.scalar(init); for (const x of this.values(range)) { acc = self.scalar(call(self, f, [acc, x])); out.push(acc); } return { a: out }; },
    BYROW: function (range, f) { if (!isRg(range) || !isLam(f)) return ERR('#VALUE!'); const g = range.rg, out = []; for (let r = g.r1; r <= g.r2; r++) out.push(this.scalar(call(this, f, [{ rg: { t: g.t, r1: r, c1: g.c1, r2: r, c2: g.c2 } }]))); return { a: out }; },
    BYCOL: function (range, f) { if (!isRg(range) || !isLam(f)) return ERR('#VALUE!'); const g = range.rg, out = []; for (let c = g.c1; c <= g.c2; c++) out.push(this.scalar(call(this, f, [{ rg: { t: g.t, r1: g.r1, c1: c, r2: g.r2, c2: c } }]))); return { a: out }; },
    MAKEARRAY: function (rows, cols, f) { if (!isLam(f)) return ERR('#VALUE!'); const R = num(this.scalar(rows)), C = num(this.scalar(cols)), out = []; for (let i = 1; i <= R; i++) for (let j = 1; j <= C; j++) out.push(this.scalar(call(this, f, [i, j]))); return { a: out }; }
  });
  FN.TDIST = function (t, v, tails) { return num(this.scalar(tails)) === 1 ? FN['T.DIST.RT'].call(this, t, v) : FN['T.DIST.2T'].call(this, t, v); };
  FN.TINV = FN['T.INV.2T']; FN.CHIDIST = FN['CHISQ.DIST.RT']; FN.CHIINV = FN['CHISQ.INV.RT']; FN.FDIST = FN['F.DIST.RT']; FN.FINV = FN['F.INV.RT'];
  FN.BETADIST = function (x, a, b, lo, hi) { return FN['BETA.DIST'].call(this, x, a, b, true, lo, hi); }; FN.BETAINV = FN['BETA.INV'];
  FN.GAMMADIST = FN['GAMMA.DIST']; FN.GAMMAINV = FN['GAMMA.INV'];
}
