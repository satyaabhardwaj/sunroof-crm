/* eslint-disable -- written in the engine's own style (sheet-engine.js), which lint rules would change */
// @ts-nocheck
// Google Sheets' functions for the CRM's sheet engine (8 Dec 2026, owner: "each and every function of Google Sheets
// defined and tested"). sheet-engine.js has the ones the Pipeline Grip Tracker itself uses; these are the rest, with
// Google's rules: in ranges only numbers count (text and TRUE/FALSE are skipped), typed arguments count as given
// ("3" is 3, TRUE is 1); errors pass through; dates are serial numbers (30 Dec 1899 = 0). Each one is tested in
// src/lib/__tests__/sheet-functions.test.ts against the result Google gives.
import { installMore } from './sheet-functions-more.js';
import { installExtra } from './sheet-functions-extra.js';

export function install(h) {
  const { FN, ERR, isErr, isArr, isRg, num, str, truthy, compare, criterion, multi, DATE, toSerial, fromSerial, textFmt, format } = h;

  // ---------- helpers ----------
  const flat = function (wb, args) { const out = []; for (const a of args) for (const v of wb.values(a)) out.push(v); return out; };
  // Numbers of a list of arguments, as SUM / AVERAGE read them.
  function numbers(wb, args) {
    const out = [];
    for (const a of args) {
      if (isRg(a) || isArr(a)) { for (const v of wb.values(a)) { if (isErr(v)) return v; if (typeof v === 'number') out.push(v); } }
      else { if (a == null) continue; const n = num(a); if (isErr(n)) return n; out.push(n); }
    }
    return out;
  }
  // Values as the "A" functions read them (AVERAGEA, MAXA…): text 0, TRUE 1, blanks skipped.
  function numbersA(wb, args) {
    const out = [];
    for (const v of flat(wb, args)) { if (isErr(v)) return v; if (v == null || v === '') continue; out.push(typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : 0); }
    return out;
  }
  const one = function (f) { return function (v) { return this.lift([v], function (x) { if (isErr(x)) return x; const n = num(x); return isErr(n) ? n : f(n); }); }; };
  const two = function (f) { return function (a, b) { return this.lift([a, b], function (x, y) { if (isErr(x)) return x; if (isErr(y)) return y; const p = num(x), q = num(y); if (isErr(p)) return p; if (isErr(q)) return q; return f(p, q); }); }; };
  const text1 = function (f) { return function (v) { return this.lift([v], function (x) { return isErr(x) ? x : f(str(x)); }); }; };
  const fin = function (n) { return Number.isFinite(n) ? n : ERR('#NUM!'); };
  const round = function (x, d) { const m = Math.pow(10, d); const y = Math.abs(x) * m; const r = Math.round(y + 1e-9 * Math.max(1, y)) / m; return x < 0 ? -r : r; };
  const sumOf = function (a) { return a.reduce(function (s, x) { return s + x; }, 0); };
  const mean = function (a) { return a.length ? sumOf(a) / a.length : ERR('#DIV/0!'); };
  const variance = function (a, sample) { if (a.length < (sample ? 2 : 1)) return ERR('#DIV/0!'); const m = sumOf(a) / a.length; return sumOf(a.map(function (x) { return (x - m) * (x - m); })) / (a.length - (sample ? 1 : 0)); };
  const sorted = function (a) { return a.slice().sort(function (x, y) { return x - y; }); };
  const gcd2 = function (a, b) { a = Math.abs(Math.trunc(a)); b = Math.abs(Math.trunc(b)); while (b) { const t = b; b = a % b; a = t; } return a; };
  const fact = function (n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
  const ifs = function (wb, rangeIdx, args) { const pairs = []; for (let i = rangeIdx; i < args.length; i += 2) pairs.push([args[i], args[i + 1]]); return multi(wb, pairs); };
  const dims = function (v) { if (isRg(v)) return { rows: v.rg.r2 - v.rg.r1 + 1, cols: v.rg.c2 - v.rg.c1 + 1 }; if (isArr(v)) return { rows: v.a.length, cols: 1 }; return { rows: 1, cols: 1 }; };
  const blank = function (v) { return v == null || v === ''; };
  const weekday1 = function (serial) { return ((Math.floor(serial) % 7) + 6) % 7 + 1; }; // 1 = Sunday (serial 1 = Sun 31 Dec 1899)

  Object.assign(FN, {
    // ---------- maths ----------
    ABS: one(Math.abs), SIGN: one(Math.sign), INT: one(Math.floor), SQRT: one(function (x) { return x < 0 ? ERR('#NUM!') : Math.sqrt(x); }),
    SQRTPI: one(function (x) { return x < 0 ? ERR('#NUM!') : Math.sqrt(x * Math.PI); }),
    EXP: one(function (x) { return fin(Math.exp(x)); }), LN: one(function (x) { return x <= 0 ? ERR('#NUM!') : Math.log(x); }),
    LOG10: one(function (x) { return x <= 0 ? ERR('#NUM!') : Math.log10(x); }),
    LOG: function (x, b) { return this.lift([x, b == null ? 10 : b], function (v, base) { v = num(v); base = num(base); if (isErr(v)) return v; if (isErr(base)) return base; return v <= 0 || base <= 0 || base === 1 ? ERR('#NUM!') : Math.log(v) / Math.log(base); }); },
    POWER: two(function (a, b) { return a === 0 && b < 0 ? ERR('#DIV/0!') : fin(Math.pow(a, b)); }),
    PI: function () { return Math.PI; },
    SIN: one(Math.sin), COS: one(Math.cos), TAN: one(Math.tan), ASIN: one(function (x) { return Math.abs(x) > 1 ? ERR('#NUM!') : Math.asin(x); }),
    ACOS: one(function (x) { return Math.abs(x) > 1 ? ERR('#NUM!') : Math.acos(x); }), ATAN: one(Math.atan),
    ATAN2: two(function (x, y) { return x === 0 && y === 0 ? ERR('#DIV/0!') : Math.atan2(y, x); }),
    SINH: one(Math.sinh), COSH: one(Math.cosh), TANH: one(Math.tanh), ASINH: one(Math.asinh),
    ACOSH: one(function (x) { return x < 1 ? ERR('#NUM!') : Math.acosh(x); }), ATANH: one(function (x) { return Math.abs(x) >= 1 ? ERR('#NUM!') : Math.atanh(x); }),
    DEGREES: one(function (x) { return x * 180 / Math.PI; }), RADIANS: one(function (x) { return x * Math.PI / 180; }),
    ROUND: function (v, d) { return this.lift([v, d == null ? 0 : d], function (x, k) { x = num(x); k = num(k); if (isErr(x)) return x; if (isErr(k)) return k; return round(x, Math.trunc(k)); }); },
    ROUNDUP: function (v, d) { return this.lift([v, d == null ? 0 : d], function (x, k) { x = num(x); k = num(k); if (isErr(x)) return x; if (isErr(k)) return k; const m = Math.pow(10, Math.trunc(k)), y = Math.abs(x) * m; const r = Math.ceil(y - 1e-9 * Math.max(1, y)) / m; return x < 0 ? -r : r; }); },
    ROUNDDOWN: function (v, d) { return this.lift([v, d == null ? 0 : d], function (x, k) { x = num(x); k = num(k); if (isErr(x)) return x; if (isErr(k)) return k; const m = Math.pow(10, Math.trunc(k)), y = Math.abs(x) * m; const r = Math.floor(y + 1e-9 * Math.max(1, y)) / m; return x < 0 ? -r : r; }); },
    TRUNC: function (v, d) { return FN.ROUNDDOWN.call(this, v, d); },
    CEILING: function (v, s) { return this.lift([v, s == null ? 1 : s], function (x, f) { x = num(x); f = num(f); if (isErr(x)) return x; if (isErr(f)) return f; if (f === 0) return 0; if (x > 0 && f < 0) return ERR('#NUM!'); return Math.ceil(x / f - 1e-12) * f; }); },
    'CEILING.MATH': function (v, s, mode) { return this.lift([v, s == null ? 1 : s, mode == null ? 0 : mode], function (x, f, m) { x = num(x); f = Math.abs(num(f)); if (isErr(x)) return x; if (f === 0) return 0; return x < 0 && num(m) ? -Math.ceil(-x / f - 1e-12) * f : Math.ceil(x / f - 1e-12) * f; }); },
    FLOOR: function (v, s) { return this.lift([v, s == null ? 1 : s], function (x, f) { x = num(x); f = num(f); if (isErr(x)) return x; if (isErr(f)) return f; if (f === 0) return ERR('#DIV/0!'); if (x > 0 && f < 0) return ERR('#NUM!'); return Math.floor(x / f + 1e-12) * f; }); },
    'FLOOR.MATH': function (v, s, mode) { return this.lift([v, s == null ? 1 : s, mode == null ? 0 : mode], function (x, f, m) { x = num(x); f = Math.abs(num(f)); if (isErr(x)) return x; if (f === 0) return 0; return x < 0 && num(m) ? -Math.floor(-x / f + 1e-12) * f : Math.floor(x / f + 1e-12) * f; }); },
    MROUND: two(function (x, m) { if (m === 0) return 0; if (x * m < 0) return ERR('#NUM!'); return round(x / m, 0) * m; }),
    EVEN: one(function (x) { const r = Math.ceil(Math.abs(x) / 2) * 2; return x < 0 ? -r : r; }),
    ODD: one(function (x) { let r = Math.ceil(Math.abs(x)); if (r % 2 === 0) r += 1; return x < 0 ? -r : r; }),
    FACT: one(function (x) { return x < 0 ? ERR('#NUM!') : fact(Math.floor(x)); }),
    FACTDOUBLE: one(function (x) { if (x < -1) return ERR('#NUM!'); let r = 1; for (let i = Math.floor(x); i > 1; i -= 2) r *= i; return r; }),
    COMBIN: two(function (n, k) { n = Math.floor(n); k = Math.floor(k); if (n < 0 || k < 0 || k > n) return ERR('#NUM!'); return Math.round(fact(n) / (fact(k) * fact(n - k))); }),
    PERMUT: two(function (n, k) { n = Math.floor(n); k = Math.floor(k); if (n < 0 || k < 0 || k > n) return ERR('#NUM!'); return Math.round(fact(n) / fact(n - k)); }),
    QUOTIENT: two(function (a, b) { return b === 0 ? ERR('#DIV/0!') : Math.trunc(a / b); }),
    GCD: function () { const a = numbers(this, arguments); if (isErr(a)) return a; if (a.some(function (x) { return x < 0; })) return ERR('#NUM!'); return a.reduce(gcd2, 0); },
    LCM: function () { const a = numbers(this, arguments); if (isErr(a)) return a; if (a.some(function (x) { return x < 0; })) return ERR('#NUM!'); return a.reduce(function (m, x) { x = Math.trunc(x); return m === 0 || x === 0 ? 0 : Math.abs(m * x) / gcd2(m, x); }, 1); },
    PRODUCT: function () { const a = numbers(this, arguments); if (isErr(a)) return a; return a.length ? a.reduce(function (p, x) { return p * x; }, 1) : 0; },
    SUMSQ: function () { const a = numbers(this, arguments); if (isErr(a)) return a; return sumOf(a.map(function (x) { return x * x; })); },
    SUMIF: function (range, crit, sumRange) { const ok = multi(this, [[range, crit]]), vals = this.values(sumRange || range); let s = 0; ok.forEach(function (y, i) { if (y && typeof vals[i] === 'number') s += vals[i]; }); return s; },
    SUMX2MY2: function (a, b) { const x = this.values(a), y = this.values(b); let s = 0; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'number' && typeof y[i] === 'number') s += x[i] * x[i] - y[i] * y[i]; return s; },
    SUMX2PY2: function (a, b) { const x = this.values(a), y = this.values(b); let s = 0; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'number' && typeof y[i] === 'number') s += x[i] * x[i] + y[i] * y[i]; return s; },
    SUMXMY2: function (a, b) { const x = this.values(a), y = this.values(b); let s = 0; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'number' && typeof y[i] === 'number') s += (x[i] - y[i]) * (x[i] - y[i]); return s; },
    RAND: function () { return Math.random(); },
    RANDBETWEEN: two(function (lo, hi) { lo = Math.ceil(lo); hi = Math.floor(hi); return lo > hi ? ERR('#NUM!') : lo + Math.floor(Math.random() * (hi - lo + 1)); }),
    BASE: function (v, b, len) { return this.lift([v, b, len == null ? 0 : len], function (x, base, l) { x = num(x); base = num(base); l = num(l); if (isErr(x) || isErr(base)) return ERR('#VALUE!'); if (x < 0 || base < 2 || base > 36) return ERR('#NUM!'); return Math.trunc(x).toString(base).toUpperCase().padStart(l, '0'); }); },
    DECIMAL: function (v, b) { return this.lift([v, b], function (x, base) { base = num(base); const n = parseInt(str(x), base); return isNaN(n) || base < 2 || base > 36 ? ERR('#NUM!') : n; }); },
    ROMAN: one(function (x) { x = Math.floor(x); if (x < 1 || x > 3999) return ERR('#VALUE!'); const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [n, r] of t) while (x >= n) { s += r; x -= n; } return s; }),
    MULTINOMIAL: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const n = a.map(Math.floor); return Math.round(fact(sumOf(n)) / n.reduce(function (p, x) { return p * fact(x); }, 1)); },

    // ---------- statistics ----------
    AVERAGE: function () { const a = numbers(this, arguments); return isErr(a) ? a : mean(a); },
    AVERAGEA: function () { const a = numbersA(this, arguments); return isErr(a) ? a : mean(a); },
    AVERAGEIF: function (range, crit, avgRange) { const ok = multi(this, [[range, crit]]), vals = this.values(avgRange || range), a = []; ok.forEach(function (y, i) { if (y && typeof vals[i] === 'number') a.push(vals[i]); }); return mean(a); },
    AVERAGEIFS: function (avgRange) { const ok = ifs(this, 1, arguments), vals = this.values(avgRange), a = []; ok.forEach(function (y, i) { if (y && typeof vals[i] === 'number') a.push(vals[i]); }); return mean(a); },
    COUNT: function () { let n = 0; for (const a of arguments) { if (isRg(a) || isArr(a)) { for (const v of this.values(a)) if (typeof v === 'number') n++; } else if (a != null && !isErr(num(a))) n++; } return n; },
    COUNTA: function () { let n = 0; for (const a of arguments) for (const v of this.values(a)) if (!blank(v)) n++; return n; },
    COUNTBLANK: function (r) { return this.values(r).filter(blank).length; },
    COUNTUNIQUE: function () { const seen = new Set(); for (const v of flat(this, arguments)) if (!blank(v)) seen.add(typeof v === 'string' ? 's:' + v.toLowerCase() : typeof v + ':' + v); return seen.size; },
    MAX: function () { const a = numbers(this, arguments); return isErr(a) ? a : a.length ? Math.max.apply(null, a) : 0; },
    MIN: function () { const a = numbers(this, arguments); return isErr(a) ? a : a.length ? Math.min.apply(null, a) : 0; },
    MAXA: function () { const a = numbersA(this, arguments); return isErr(a) ? a : a.length ? Math.max.apply(null, a) : 0; },
    MINA: function () { const a = numbersA(this, arguments); return isErr(a) ? a : a.length ? Math.min.apply(null, a) : 0; },
    MAXIFS: function (r) { const ok = ifs(this, 1, arguments), v = this.values(r), a = []; ok.forEach(function (y, i) { if (y && typeof v[i] === 'number') a.push(v[i]); }); return a.length ? Math.max.apply(null, a) : 0; },
    MINIFS: function (r) { const ok = ifs(this, 1, arguments), v = this.values(r), a = []; ok.forEach(function (y, i) { if (y && typeof v[i] === 'number') a.push(v[i]); }); return a.length ? Math.min.apply(null, a) : 0; },
    MEDIAN: function () { const a = numbers(this, arguments); if (isErr(a)) return a; if (!a.length) return ERR('#NUM!'); const s = sorted(a), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; },
    MODE: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const n = new Map(); let best = null, top = 1; for (const x of a) { const c = (n.get(x) || 0) + 1; n.set(x, c); if (c > top) { top = c; best = x; } } return best == null ? ERR('#N/A') : best; },
    LARGE: function (r, k) { const a = numbers(this, [r]); if (isErr(a)) return a; k = num(this.scalar(k)); const s = sorted(a).reverse(); return k < 1 || k > s.length ? ERR('#NUM!') : s[Math.ceil(k) - 1]; },
    SMALL: function (r, k) { const a = numbers(this, [r]); if (isErr(a)) return a; k = num(this.scalar(k)); const s = sorted(a); return k < 1 || k > s.length ? ERR('#NUM!') : s[Math.ceil(k) - 1]; },
    RANK: function (v, r, asc) { const x = num(this.scalar(v)), a = numbers(this, [r]); if (isErr(a)) return a; if (!a.includes(x)) return ERR('#N/A'); const up = asc != null && truthy(this.scalar(asc)); return 1 + a.filter(function (y) { return up ? y < x : y > x; }).length; },
    'RANK.AVG': function (v, r, asc) { const x = num(this.scalar(v)), a = numbers(this, [r]); if (isErr(a)) return a; const same = a.filter(function (y) { return y === x; }).length; if (!same) return ERR('#N/A'); const up = asc != null && truthy(this.scalar(asc)); const before = a.filter(function (y) { return up ? y < x : y > x; }).length; return before + (same + 1) / 2; },
    STDEV: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const v = variance(a, true); return isErr(v) ? v : Math.sqrt(v); },
    STDEVP: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const v = variance(a, false); return isErr(v) ? v : Math.sqrt(v); },
    VAR: function () { const a = numbers(this, arguments); return isErr(a) ? a : variance(a, true); },
    VARP: function () { const a = numbers(this, arguments); return isErr(a) ? a : variance(a, false); },
    PERCENTILE: function (r, p) { const a = numbers(this, [r]); if (isErr(a)) return a; p = num(this.scalar(p)); if (!a.length || p < 0 || p > 1) return ERR('#NUM!'); const s = sorted(a), i = p * (s.length - 1), lo = Math.floor(i); return lo + 1 < s.length ? s[lo] + (i - lo) * (s[lo + 1] - s[lo]) : s[lo]; },
    QUARTILE: function (r, q) { q = num(this.scalar(q)); return q < 0 || q > 4 ? ERR('#NUM!') : FN.PERCENTILE.call(this, r, Math.floor(q) / 4); },
    PERCENTRANK: function (r, x) { const a = sorted(numbers(this, [r])); x = num(this.scalar(x)); if (!a.length || x < a[0] || x > a[a.length - 1]) return ERR('#N/A'); const below = a.filter(function (y) { return y < x; }).length; return Math.floor(below / (a.length - 1) * 1000) / 1000; },
    GEOMEAN: function () { const a = numbers(this, arguments); if (isErr(a)) return a; if (!a.length || a.some(function (x) { return x <= 0; })) return ERR('#NUM!'); return Math.exp(mean(a.map(Math.log))); },
    HARMEAN: function () { const a = numbers(this, arguments); if (isErr(a)) return a; if (!a.length || a.some(function (x) { return x <= 0; })) return ERR('#NUM!'); return a.length / sumOf(a.map(function (x) { return 1 / x; })); },
    AVEDEV: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const m = mean(a); return isErr(m) ? m : mean(a.map(function (x) { return Math.abs(x - m); })); },
    DEVSQ: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const m = mean(a); return isErr(m) ? 0 : sumOf(a.map(function (x) { return (x - m) * (x - m); })); },
    CORREL: function (a, b) { return pair(this, a, b, function (x, y) { const mx = mean(x), my = mean(y); let n = 0, dx = 0, dy = 0; for (let i = 0; i < x.length; i++) { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) * (x[i] - mx); dy += (y[i] - my) * (y[i] - my); } return dx && dy ? n / Math.sqrt(dx * dy) : ERR('#DIV/0!'); }); },
    COVAR: function (a, b) { return pair(this, a, b, function (x, y) { const mx = mean(x), my = mean(y); let n = 0; for (let i = 0; i < x.length; i++) n += (x[i] - mx) * (y[i] - my); return n / x.length; }); },
    SLOPE: function (ys, xs) { return pair(this, xs, ys, function (x, y) { const mx = mean(x), my = mean(y); let n = 0, d = 0; for (let i = 0; i < x.length; i++) { n += (x[i] - mx) * (y[i] - my); d += (x[i] - mx) * (x[i] - mx); } return d ? n / d : ERR('#DIV/0!'); }); },
    INTERCEPT: function (ys, xs) { const s = FN.SLOPE.call(this, ys, xs); if (isErr(s)) return s; return pair(this, xs, ys, function (x, y) { return mean(y) - s * mean(x); }); },
    FORECAST: function (x0, ys, xs) { const s = FN.SLOPE.call(this, ys, xs), b = FN.INTERCEPT.call(this, ys, xs); if (isErr(s)) return s; return b + s * num(this.scalar(x0)); },
    RSQ: function (ys, xs) { const r = FN.CORREL.call(this, ys, xs); return isErr(r) ? r : r * r; },
    STANDARDIZE: function (x, m, s) { return this.lift([x, m, s], function (a, b, c) { a = num(a); b = num(b); c = num(c); return c <= 0 ? ERR('#NUM!') : (a - b) / c; }); },

    // ---------- logic and information ----------
    TRUE: function () { return true; }, FALSE: function () { return false; },
    XOR: function () { let n = 0; for (const v of flat(this, arguments)) { const t = truthy(v); if (isErr(t)) return t; if (t) n++; } return n % 2 === 1; },
    IFNA: { lazy: true, run: function (args, ctx) { const v = this.scalar(this.eval(args[0], ctx)); return isErr(v) && v.e === '#N/A' ? this.eval(args[1], ctx) : v; } },
    IFS: { lazy: true, run: function (args, ctx) { for (let i = 0; i + 1 < args.length; i += 2) { const t = truthy(this.scalar(this.eval(args[i], ctx))); if (isErr(t)) return t; if (t) return this.eval(args[i + 1], ctx); } return ERR('#N/A'); } },
    SWITCH: { lazy: true, run: function (args, ctx) { const x = this.scalar(this.eval(args[0], ctx)); let i = 1; for (; i + 1 < args.length; i += 2) if (compare(x, this.scalar(this.eval(args[i], ctx))) === 0 && typeof x === typeof this.scalar(this.eval(args[i], ctx))) return this.eval(args[i + 1], ctx); return i < args.length ? this.eval(args[i], ctx) : ERR('#N/A'); } },
    ISBLANK: function (v) { return this.lift([v], function (x) { return x == null; }); },
    ISTEXT: function (v) { return this.lift([v], function (x) { return typeof x === 'string'; }); },
    ISNONTEXT: function (v) { return this.lift([v], function (x) { return typeof x !== 'string'; }); },
    ISLOGICAL: function (v) { return this.lift([v], function (x) { return typeof x === 'boolean'; }); },
    ISNA: function (v) { return this.lift([v], function (x) { return isErr(x) && x.e === '#N/A'; }); },
    ISERR: function (v) { return this.lift([v], function (x) { return isErr(x) && x.e !== '#N/A'; }); },
    ISEVEN: one(function (x) { return Math.trunc(x) % 2 === 0; }), ISODD: one(function (x) { return Math.abs(Math.trunc(x)) % 2 === 1; }),
    ISREF: function (v) { return isRg(v); },
    NA: function () { return ERR('#N/A'); },
    'ERROR.TYPE': function (v) { v = this.scalar(v); const t = { '#NULL!': 1, '#DIV/0!': 2, '#VALUE!': 3, '#REF!': 4, '#NAME?': 5, '#NUM!': 6, '#N/A': 7, '#ERROR!': 8 }; return isErr(v) ? t[v.e] || 8 : ERR('#N/A'); },
    TYPE: function (v) { if (isRg(v) && (v.rg.r1 !== v.rg.r2 || v.rg.c1 !== v.rg.c2)) return 64; if (isArr(v)) return 64; v = this.scalar(v); return isErr(v) ? 16 : typeof v === 'boolean' ? 4 : typeof v === 'string' ? 2 : 1; },

    // ---------- text ----------
    LOWER: text1(function (s) { return s.toLowerCase(); }),
    PROPER: text1(function (s) { return s.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }),
    LEN: function (v) { return this.lift([v], function (x) { return isErr(x) ? x : Array.from(str(x)).length; }); },
    TRIM: text1(function (s) { return s.replace(/ +/g, ' ').trim(); }),
    CLEAN: text1(function (s) { return s.replace(/[\x00-\x1f]/g, ''); }),
    RIGHT: function (v, n) { return this.lift([v, n == null ? 1 : n], function (x, k) { if (isErr(x)) return x; k = num(k); if (k < 0) return ERR('#VALUE!'); const s = str(x); return k ? s.slice(-k) : ''; }); },
    MID: function (v, a, n) { return this.lift([v, a, n], function (x, s, k) { if (isErr(x)) return x; s = num(s); k = num(k); if (s < 1 || k < 0) return ERR('#VALUE!'); return str(x).substr(s - 1, k); }); },
    REPT: function (v, n) { return this.lift([v, n], function (x, k) { k = num(k); return k < 0 ? ERR('#VALUE!') : str(x).repeat(Math.floor(k)); }); },
    SUBSTITUTE: function (v, a, b, n) { return this.lift([v, a, b, n == null ? null : n], function (x, from, to, k) { const s = str(x), f = str(from), t = str(to); if (!f) return s; if (k == null) return s.split(f).join(t); k = num(k); let i = -1; for (let c = 0; c < k; c++) { i = s.indexOf(f, i + 1); if (i < 0) return s; } return s.slice(0, i) + t + s.slice(i + f.length); }); },
    REPLACE: function (v, a, n, t) { return this.lift([v, a, n, t], function (x, s, k, y) { x = str(x); s = num(s); k = num(k); if (s < 1 || k < 0) return ERR('#VALUE!'); return x.slice(0, s - 1) + str(y) + x.slice(s - 1 + k); }); },
    FIND: function (f, w, s) { return this.lift([f, w, s == null ? 1 : s], function (a, b, st) { st = num(st); const i = str(b).indexOf(str(a), st - 1); return st < 1 || i < 0 ? ERR('#VALUE!') : i + 1; }); },
    EXACT: function (a, b) { return this.lift([a, b], function (x, y) { return str(x) === str(y); }); },
    CONCATENATE: function () { let s = ''; for (const v of flat(this, arguments)) { if (isErr(v)) return v; s += str(v); } return s; },
    CONCAT: function (a, b) { return this.lift([a, b], function (x, y) { return isErr(x) ? x : isErr(y) ? y : str(x) + str(y); }); },
    TEXTJOIN: function (d, skip) { const sep = str(this.scalar(d)), sk = truthy(this.scalar(skip)), parts = []; for (const v of flat(this, Array.prototype.slice.call(arguments, 2))) { if (isErr(v)) return v; if (sk && blank(v)) continue; parts.push(str(v)); } return parts.join(sep); },
    JOIN: function (d) { const sep = str(this.scalar(d)), parts = []; for (const v of flat(this, Array.prototype.slice.call(arguments, 1))) { if (isErr(v)) return v; parts.push(str(v)); } return parts.join(sep); },
    SPLIT: function (v, d, each, empty) { const s = str(this.scalar(v)), sep = str(this.scalar(d)), byEach = each == null || truthy(this.scalar(each)), drop = empty == null || truthy(this.scalar(empty)); let parts = byEach ? s.split(new RegExp('[' + sep.replace(/[\]\\^-]/g, '\\$&') + ']')) : s.split(sep); if (drop) parts = parts.filter(function (p) { return p !== ''; }); return { a: parts.map(function (p) { const n = Number(p); return p.trim() !== '' && !isNaN(n) ? n : p; }) }; },
    VALUE: function (v) { return this.lift([v], function (x) { if (isErr(x)) return x; if (typeof x === 'number') return x; const s = str(x).trim().replace(/[₹$,]/g, ''); if (/%$/.test(s)) { const n = Number(s.slice(0, -1)); return isNaN(n) ? ERR('#VALUE!') : n / 100; } const n = Number(s); if (s !== '' && !isNaN(n)) return n; const d = FN.DATEVALUE.call(this, x); return d; }.bind(this)); },
    T: function (v) { v = this.scalar(v); return typeof v === 'string' ? v : ''; },
    CHAR: one(function (x) { return x < 1 ? ERR('#VALUE!') : String.fromCharCode(Math.floor(x)); }),
    CODE: function (v) { return this.lift([v], function (x) { const s = str(x); return s ? s.charCodeAt(0) : ERR('#VALUE!'); }); },
    UNICHAR: one(function (x) { return x < 1 ? ERR('#VALUE!') : String.fromCodePoint(Math.floor(x)); }),
    UNICODE: function (v) { return this.lift([v], function (x) { const s = str(x); return s ? s.codePointAt(0) : ERR('#VALUE!'); }); },
    FIXED: function (v, d, noCommas) { return this.lift([v, d == null ? 2 : d, noCommas == null ? false : noCommas], function (x, k, nc) { x = num(x); k = num(k); if (isErr(x)) return x; const r = round(x, k), s = Math.max(0, k); return truthy(nc) ? r.toFixed(s) : r.toLocaleString('en-US', { minimumFractionDigits: s, maximumFractionDigits: s }); }); },
    DOLLAR: function (v, d) { return this.lift([v, d == null ? 2 : d], function (x, k) { x = num(x); k = num(k); const r = round(x, k), s = Math.max(0, k); const t = '$' + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: s, maximumFractionDigits: s }); return r < 0 ? '(' + t + ')' : t; }); },
    REGEXMATCH: function (v, re) { const rx = new RegExp(str(this.scalar(re))); return this.lift([v], function (x) { return isErr(x) ? x : rx.test(str(x)); }); },
    REGEXREPLACE: function (v, re, to) { const rx = new RegExp(str(this.scalar(re)), 'g'), t = str(this.scalar(to)).replace(/\$(\d)/g, '$$$1'); return this.lift([v], function (x) { return isErr(x) ? x : str(x).replace(rx, t); }); },
    LEFTB: function (v, n) { return FN.LEFT.call(this, v, n); }, RIGHTB: function (v, n) { return FN.RIGHT.call(this, v, n); }, LENB: function (v) { return FN.LEN.call(this, v); },

    // ---------- lookup and arrays ----------
    VLOOKUP: function (key, range, idx, sortedArg) { return lookup(this, key, range, idx, sortedArg, true); },
    HLOOKUP: function (key, range, idx, sortedArg) { return lookup(this, key, range, idx, sortedArg, false); },
    XLOOKUP: function (key, look, ret, missing) {
      const k = this.scalar(key), list = this.values(look), out = this.values(ret);
      for (let i = 0; i < list.length; i++) if (!blank(list[i]) && compare(list[i], k) === 0) return out[i] === undefined ? ERR('#N/A') : out[i];
      return missing === undefined || missing === null ? ERR('#N/A') : this.scalar(missing);
    },
    LOOKUP: function (key, look, ret) { const k = this.scalar(key), list = this.values(look), out = ret ? this.values(ret) : list; let at = -1; for (let i = 0; i < list.length; i++) { if (blank(list[i])) continue; if (compare(list[i], k) <= 0) at = i; else break; } return at < 0 ? ERR('#N/A') : out[at]; },
    CHOOSE: { lazy: true, run: function (args, ctx) { const i = num(this.scalar(this.eval(args[0], ctx))); if (isErr(i)) return i; return i >= 1 && i < args.length ? this.eval(args[Math.floor(i)], ctx) : ERR('#VALUE!'); } },
    ROW: { lazy: true, run: function (args, ctx) { if (!args.length) return ctx.r; const v = this.eval(args[0], ctx); return isRg(v) ? v.rg.r1 : ERR('#VALUE!'); } },
    COLUMN: { lazy: true, run: function (args, ctx) { if (!args.length) return ctx.c; const v = this.eval(args[0], ctx); return isRg(v) ? v.rg.c1 : ERR('#VALUE!'); } },
    ROWS: function (v) { return dims(v).rows; }, COLUMNS: function (v) { return dims(v).cols; },
    ADDRESS: function (r, c, abs, a1, tab) {
      r = num(this.scalar(r)); c = num(this.scalar(c)); const m = abs == null ? 1 : num(this.scalar(abs));
      const colL = function (n) { let s = ''; while (n > 0) { const x = (n - 1) % 26; s = String.fromCharCode(65 + x) + s; n = Math.floor((n - 1) / 26); } return s; };
      const ref = (m === 1 || m === 3 ? '$' : '') + colL(c) + (m === 1 || m === 2 ? '$' : '') + r;
      const t = tab == null ? '' : str(this.scalar(tab));
      return t ? (/^[A-Za-z0-9_]+$/.test(t) ? t : "'" + t + "'") + '!' + ref : ref;
    },
    FILTER: function (range) { const vals = this.values(range), conds = Array.prototype.slice.call(arguments, 1).map(function (c) { return this.values(c); }, this); const out = vals.filter(function (_, i) { return conds.every(function (c) { return truthy(c[i]) === true; }); }); return out.length ? { a: out } : ERR('#N/A'); },
    UNIQUE: function (range) { const seen = new Set(), out = []; for (const v of this.values(range)) { const k = typeof v === 'string' ? 's:' + v.toLowerCase() : typeof v + ':' + v; if (!seen.has(k)) { seen.add(k); out.push(v); } } return { a: out }; },
    SORT: function (range, col, asc) { const up = asc == null || truthy(this.scalar(asc)); const out = this.values(range).filter(function (v) { return !blank(v); }); out.sort(function (a, b) { return up ? compare(a, b) : compare(b, a); }); return { a: out }; },
    TRANSPOSE: function (range) { return { a: this.values(range) }; },
    FLATTEN: function () { return { a: flat(this, arguments).filter(function (v) { return !blank(v); }) }; },
    SEQUENCE: function (rows, cols, start, step) { const r = num(this.scalar(rows)), c = cols == null ? 1 : num(this.scalar(cols)), s = start == null ? 1 : num(this.scalar(start)), d = step == null ? 1 : num(this.scalar(step)); const out = []; for (let i = 0; i < r * c; i++) out.push(s + i * d); return { a: out }; },
    XMATCH: function (key, look) { const k = this.scalar(key), list = this.values(look); for (let i = 0; i < list.length; i++) if (!blank(list[i]) && compare(list[i], k) === 0) return i + 1; return ERR('#N/A'); },

    // ---------- dates and times ----------
    DAY: one(function (x) { return fromSerial(x).d; }),
    WEEKDAY: function (v, t) { return this.lift([v, t == null ? 1 : t], function (x, type) { x = num(x); type = num(type); if (isErr(x)) return x; const w = weekday1(x); if (type === 1) return w; if (type === 2) return ((w + 5) % 7) + 1; if (type === 3) return (w + 5) % 7; return ERR('#NUM!'); }); },
    WEEKNUM: function (v, t) { return this.lift([v, t == null ? 1 : t], function (x, type) { x = num(x); type = num(type); if (isErr(x)) return x; const d = fromSerial(x), jan1 = toSerial(d.y, 0, 1), startDay = type === 2 ? 2 : 1, w1 = weekday1(jan1); const offset = ((w1 - startDay) + 7) % 7; return Math.floor((Math.floor(x) - jan1 + offset) / 7) + 1; }); },
    ISOWEEKNUM: one(function (x) { const d = fromSerial(x), t = new Date(Date.UTC(d.y, d.m, d.d)), dn = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dn + 3); const fy = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - fy) / 864e5 - 3 + ((fy.getUTCDay() + 6) % 7)) / 7); }),
    HOUR: one(function (x) { return Math.floor(((x % 1) + 1e-9) * 24) % 24; }),
    MINUTE: one(function (x) { return Math.floor(((x % 1) * 1440) + 1e-6) % 60; }),
    SECOND: one(function (x) { return Math.round((x % 1) * 86400) % 60; }),
    TIME: function (hh, mm, ss) { return this.lift([hh, mm, ss], function (a, b, c) { a = num(a); b = num(b); c = num(c); const t = (a * 3600 + b * 60 + c) / 86400; return t < 0 ? ERR('#NUM!') : t - Math.floor(t); }); },
    NOW: function () { const d = new Date(); return toSerial(d.getFullYear(), d.getMonth(), d.getDate()) + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; },
    DATEVALUE: function (v) { return this.lift([v], function (x) { if (isErr(x)) return x; const s = str(x).trim(); let m;
      if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return DATE(+m[1], +m[2], +m[3]);
      if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return DATE(+m[3], +m[1], +m[2]);
      if ((m = /^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-,]*(\d{4})$/.exec(s))) { const i = h.MONTHS.findIndex(function (n) { return n.toLowerCase().startsWith(m[2].toLowerCase().slice(0, 3)); }); return i < 0 ? ERR('#VALUE!') : DATE(+m[3], i + 1, +m[1]); }
      if ((m = /^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s))) { const i = h.MONTHS.findIndex(function (n) { return n.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3)); }); return i < 0 ? ERR('#VALUE!') : DATE(+m[3], i + 1, +m[2]); }
      return ERR('#VALUE!'); }); },
    TIMEVALUE: function (v) { return this.lift([v], function (x) { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(str(x).trim()); if (!m) return ERR('#VALUE!'); let hh = +m[1] % (m[4] ? 12 : 24); if (m[4] && m[4].toUpperCase() === 'PM') hh += 12; return (hh * 3600 + +m[2] * 60 + (+m[3] || 0)) / 86400; }); },
    DAYS: two(function (e, s) { return Math.floor(e) - Math.floor(s); }),
    DAYS360: two(function (s, e) { const a = fromSerial(s), b = fromSerial(e); const d1 = Math.min(a.d, 30), d2 = b.d === 31 && d1 >= 30 ? 30 : b.d; return (b.y - a.y) * 360 + (b.m - a.m) * 30 + d2 - d1; }),
    DATEDIF: function (s, e, u) { return this.lift([s, e, u], function (a, b, unit) { a = num(a); b = num(b); if (isErr(a) || isErr(b)) return ERR('#VALUE!'); if (a > b) return ERR('#NUM!'); const x = fromSerial(a), y = fromSerial(b), U = str(unit).toUpperCase();
      const months = (y.y - x.y) * 12 + (y.m - x.m) - (y.d < x.d ? 1 : 0);
      if (U === 'D') return Math.floor(b) - Math.floor(a);
      if (U === 'M') return months; if (U === 'Y') return Math.floor(months / 12); if (U === 'YM') return months % 12;
      if (U === 'MD') { let d = y.d - x.d; if (d < 0) d += new Date(Date.UTC(y.y, y.m, 0)).getUTCDate(); return d; }
      if (U === 'YD') { let start = toSerial(y.y, x.m, x.d); if (start > Math.floor(b)) start = toSerial(y.y - 1, x.m, x.d); return Math.floor(b) - start; }
      return ERR('#NUM!'); }); },
    NETWORKDAYS: function (s, e, hol) { const a = Math.floor(num(this.scalar(s))), b = Math.floor(num(this.scalar(e))), off = new Set(hol == null ? [] : this.values(hol).filter(function (x) { return typeof x === 'number'; }).map(Math.floor)); const lo = Math.min(a, b), hi = Math.max(a, b); let n = 0; for (let d = lo; d <= hi; d++) { const w = weekday1(d); if (w !== 1 && w !== 7 && !off.has(d)) n++; } return a <= b ? n : -n; },
    WORKDAY: function (s, k, hol) { let d = Math.floor(num(this.scalar(s))); let left = Math.trunc(num(this.scalar(k))); const off = new Set(hol == null ? [] : this.values(hol).filter(function (x) { return typeof x === 'number'; }).map(Math.floor)); const step = left < 0 ? -1 : 1; while (left !== 0) { d += step; const w = weekday1(d); if (w !== 1 && w !== 7 && !off.has(d)) left -= step; } return d; },
    YEARFRAC: function (s, e, b) { return this.lift([s, e, b == null ? 0 : b], function (a, c, basis) { a = num(a); c = num(c); basis = num(basis); if (a > c) { const t = a; a = c; c = t; } if (basis === 0) return FN.DAYS360.call(this, a, c) / 360; if (basis === 2) return (c - a) / 360; if (basis === 3) return (c - a) / 365; if (basis === 1) { const y1 = fromSerial(a).y, y2 = fromSerial(c).y; let days = 0; for (let y = y1; y <= y2; y++) days += (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365; return (c - a) / (days / (y2 - y1 + 1)); } return ERR('#NUM!'); }.bind(this)); },

    // ---------- finance ----------
    PMT: function (rate, n, pv, fv, type) { return finance(this, [rate, n, pv, fv, type], function (r, k, p, f, t) { if (k === 0) return ERR('#NUM!'); if (r === 0) return -(p + f) / k; const q = Math.pow(1 + r, k); return -(r * (p * q + f)) / ((1 + r * t) * (q - 1)); }); },
    FV: function (rate, n, pmt, pv, type) { return finance(this, [rate, n, pmt, pv, type], function (r, k, m, p, t) { if (r === 0) return -(p + m * k); const q = Math.pow(1 + r, k); return -(p * q + m * (1 + r * t) * (q - 1) / r); }); },
    PV: function (rate, n, pmt, fv, type) { return finance(this, [rate, n, pmt, fv, type], function (r, k, m, f, t) { if (r === 0) return -(f + m * k); const q = Math.pow(1 + r, k); return -(f + m * (1 + r * t) * (q - 1) / r) / q; }); },
    NPER: function (rate, pmt, pv, fv, type) { return finance(this, [rate, pmt, pv, fv, type], function (r, m, p, f, t) { if (r === 0) return m === 0 ? ERR('#NUM!') : -(p + f) / m; const z = m * (1 + r * t) / r; const v = (z - f) / (p + z); return v <= 0 ? ERR('#NUM!') : Math.log(v) / Math.log(1 + r); }); },
    NPV: function (rate) { const r = num(this.scalar(rate)), a = numbers(this, Array.prototype.slice.call(arguments, 1)); if (isErr(a)) return a; return a.reduce(function (s, x, i) { return s + x / Math.pow(1 + r, i + 1); }, 0); },
    IRR: function (vals, guess) { const a = numbers(this, [vals]); if (isErr(a)) return a; let r = guess == null ? 0.1 : num(this.scalar(guess)); for (let i = 0; i < 100; i++) { let f = 0, d = 0; a.forEach(function (x, j) { f += x / Math.pow(1 + r, j); d -= j * x / Math.pow(1 + r, j + 1); }); if (d === 0) break; const n = r - f / d; if (Math.abs(n - r) < 1e-10) return n; r = n; } return ERR('#NUM!'); },
    RATE: function (n, pmt, pv, fv, type, guess) { const k = num(this.scalar(n)), m = num(this.scalar(pmt)), p = num(this.scalar(pv)), f = fv == null ? 0 : num(this.scalar(fv)), t = type == null ? 0 : num(this.scalar(type)); let r = guess == null ? 0.1 : num(this.scalar(guess)); const F = function (x) { return x === 0 ? p + m * k + f : p * Math.pow(1 + x, k) + m * (1 + x * t) * (Math.pow(1 + x, k) - 1) / x + f; }; for (let i = 0; i < 100; i++) { const y = F(r), d = (F(r + 1e-7) - y) / 1e-7; if (d === 0) break; const nx = r - y / d; if (Math.abs(nx - r) < 1e-10) return nx; r = nx; } return ERR('#NUM!'); },
    EFFECT: two(function (r, n) { n = Math.floor(n); return r <= 0 || n < 1 ? ERR('#NUM!') : Math.pow(1 + r / n, n) - 1; }),
    NOMINAL: two(function (r, n) { n = Math.floor(n); return r <= 0 || n < 1 ? ERR('#NUM!') : n * (Math.pow(1 + r, 1 / n) - 1); }),
    SLN: function (c, s, l) { return this.lift([c, s, l], function (a, b, d) { a = num(a); b = num(b); d = num(d); return d === 0 ? ERR('#DIV/0!') : (a - b) / d; }); }
  });
  FN['STDEV.S'] = FN.STDEV; FN['STDEV.P'] = FN.STDEVP; FN['VAR.S'] = FN.VAR; FN['VAR.P'] = FN.VARP; FN['MODE.SNGL'] = FN.MODE; FN['RANK.EQ'] = FN.RANK;
  installMore(h, { numbers: numbers });
  installExtra(h, { numbers: numbers });
  FN['PERCENTILE.INC'] = FN.PERCENTILE; FN['QUARTILE.INC'] = FN.QUARTILE; FN['COVARIANCE.P'] = FN.COVAR; FN.PEARSON = FN.CORREL; FN.CEILING_MATH = FN['CEILING.MATH'];

  // Pairs of number lists for CORREL / SLOPE…: only positions where both are numbers.
  function pair(wb, a, b, f) { const x = wb.values(a), y = wb.values(b); if (x.length !== y.length) return ERR('#N/A'); const xs = [], ys = []; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'number' && typeof y[i] === 'number') { xs.push(x[i]); ys.push(y[i]); } return xs.length ? f(xs, ys) : ERR('#DIV/0!'); }
  function finance(wb, args, f) { const v = args.map(function (a) { return a == null ? 0 : num(wb.scalar(a)); }); for (const x of v) if (isErr(x)) return x; const out = f.apply(null, v); return typeof out === 'number' ? fin(out) : out; }
  // VLOOKUP / HLOOKUP: exact (sorted = FALSE) or the last key not above the one asked for (sorted, the default).
  function lookup(wb, key, range, idx, sortedArg, vertical) {
    if (!isRg(range)) return ERR('#REF!');
    const g = range.rg, k = wb.scalar(key), i = num(wb.scalar(idx)), approx = sortedArg == null || truthy(wb.scalar(sortedArg));
    if (isErr(i)) return i;
    const span = vertical ? g.c2 - g.c1 + 1 : g.r2 - g.r1 + 1, len = vertical ? g.r2 - g.r1 + 1 : g.c2 - g.c1 + 1;
    if (i < 1 || i > span) return ERR('#REF!');
    const at = function (n) { return vertical ? wb.cell(g.t, g.r1 + n, g.c1) : wb.cell(g.t, g.r1, g.c1 + n); };
    const pick = function (n) { return vertical ? wb.cell(g.t, g.r1 + n, g.c1 + i - 1) : wb.cell(g.t, g.r1 + i - 1, g.c1 + n); };
    let hit = -1;
    for (let n = 0; n < len; n++) {
      const v = at(n);
      if (blank(v)) continue;
      if (!approx) { if (typeof v === typeof k && compare(v, k) === 0) { hit = n; break; } if (typeof k === 'string' && typeof v === 'string' && /[*?]/.test(k) && criterion(k)(v)) { hit = n; break; } }
      else { if (typeof v !== typeof k) continue; if (compare(v, k) <= 0) hit = n; else break; }
    }
    return hit < 0 ? ERR('#N/A') : pick(hit);
  }
}
