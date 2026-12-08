/* eslint-disable -- written in the engine's own style (sheet-engine.js), which lint rules would change */
// @ts-nocheck
// More of Google Sheets' functions (8 Dec 2026, owner: "add them"): engineering, database, probability distributions,
// QUERY, the operator functions and the web ones. Same rules as sheet-functions.js; each is tested in
// src/lib/__tests__/sheet-functions.test.ts against the result Google gives. The web functions (GOOGLEFINANCE,
// IMPORTRANGE…) need the internet, which the CRM's sheet does not reach: they answer #N/A with a reason.
export function installMore(h, helpers) {
  const { FN, ERR, isErr, isArr, isRg, num, str, truthy, compare, criterion, fromSerial, toSerial } = h;
  const { numbers } = helpers;
  const one = function (f) { return function (v) { return this.lift([v], function (x) { if (isErr(x)) return x; const n = num(x); return isErr(n) ? n : f(n); }); }; };
  const blank = function (v) { return v == null || v === ''; };
  const sumOf = function (a) { return a.reduce(function (s, x) { return s + x; }, 0); };

  // ---------- special functions ----------
  function erf(x) {
    const ax = Math.abs(x);
    if (ax < 3) { let sum = 0, term = x, n = 0; while (Math.abs(term) > 1e-17 * Math.abs(sum) || n < 3) { sum += term / (2 * n + 1); n++; term *= -x * x / n; if (n > 200) break; } return 2 / Math.sqrt(Math.PI) * sum; }
    return x > 0 ? 1 - erfcLarge(ax) : erfcLarge(ax) - 1;
  }
  function erfcLarge(x) { // continued fraction, x >= 3
    let f = 0; for (let n = 60; n >= 1; n--) f = n / 2 / (x + f);
    return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
  }
  const erfc = function (x) { return x >= 3 ? erfcLarge(x) : 1 - erf(x); };
  const normCdf = function (z) { return z < -3 ? erfcLarge(-z / Math.SQRT2) / 2 : 0.5 * (1 + erf(z / Math.SQRT2)); };
  const normPdf = function (z) { return Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI); };
  function normInv(p) { // Acklam's rational approximation, then one Halley step: ~1e-15
    if (p <= 0 || p >= 1) return NaN;
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    let x;
    if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p > 1 - 0.02425) { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    const e = normCdf(x) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
  }
  function gammaln(x) { // Lanczos (g = 7, n = 9)
    const g = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - gammaln(1 - x);
    x -= 1; let a = g[0]; const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += g[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  const gamma = function (x) { if (Number.isInteger(x) && x > 0 && x < 171) { let r = 1; for (let i = 2; i < x; i++) r *= i; return r; } const s = x < 0.5 ? Math.sign(Math.sin(Math.PI * x)) : 1; return s * Math.exp(gammaln(x)); };
  const lnComb = function (n, k) { return gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1); };
  const bool = function (v) { return truthy(v) === true; };

  // ---------- engineering: number bases (10 digits, two's complement for negatives, as Google) ----------
  function fromBase(s, base, bits) {
    s = str(s).trim().toUpperCase();
    if (!s) return 0;
    const digits = '0123456789ABCDEF'.slice(0, base);
    if (s.length > 10 || [...s].some(function (ch) { return !digits.includes(ch); })) return ERR('#NUM!');
    const n = parseInt(s, base);
    return s.length === 10 && n >= Math.pow(2, bits - 1) ? n - Math.pow(2, bits) : n;
  }
  function toBase(n, base, places, bits) {
    if (isErr(n)) return n;
    n = Math.trunc(num(n));
    const lim = Math.pow(2, bits - 1);
    if (n < -lim || n >= lim) return ERR('#NUM!');
    if (n < 0) return (Math.pow(2, bits) + n).toString(base).toUpperCase();
    const s = n.toString(base).toUpperCase();
    if (places == null) return s;
    const p = Math.trunc(num(places));
    return p < s.length ? ERR('#NUM!') : s.padStart(p, '0');
  }
  const BITS = { 2: 10, 8: 30, 16: 40 };
  const conv = function (from, to) {
    return function (v, places) { const self = this; return this.lift([v, places == null ? null : places], function (x, p) { const n = from === 10 ? num(x) : fromBase(x, from, BITS[from]); return isErr(n) ? n : toBase(n, to, p == null ? null : p, BITS[to] || 40); }); };
  };
  const toDec = function (base) { return function (v) { return this.lift([v], function (x) { return isErr(x) ? x : fromBase(x, base, BITS[base]); }); }; };

  // CONVERT: the common units by kind (length, mass, time, volume, area, speed, energy, pressure, temperature).
  const UNITS = {
    m: ['len', 1], km: ['len', 1000], cm: ['len', 0.01], mm: ['len', 0.001], in: ['len', 0.0254], ft: ['len', 0.3048], yd: ['len', 0.9144], mi: ['len', 1609.344], Nmi: ['len', 1852],
    g: ['mass', 1], kg: ['mass', 1000], mg: ['mass', 0.001], lbm: ['mass', 453.59237], ozm: ['mass', 28.349523125], ton: ['mass', 907184.74], t: ['mass', 1e6],
    sec: ['time', 1], s: ['time', 1], mn: ['time', 60], min: ['time', 60], hr: ['time', 3600], day: ['time', 86400], d: ['time', 86400], yr: ['time', 31557600],
    l: ['vol', 1], L: ['vol', 1], lt: ['vol', 1], ml: ['vol', 0.001], gal: ['vol', 3.785411784], qt: ['vol', 0.946352946], pt: ['vol', 0.473176473], cup: ['vol', 0.2365882365], oz: ['vol', 0.0295735295625], m3: ['vol', 1000],
    m2: ['area', 1], ft2: ['area', 0.09290304], in2: ['area', 0.00064516], km2: ['area', 1e6], ha: ['area', 1e4], uk_acre: ['area', 4046.8564224], us_acre: ['area', 4046.87261],
    'm/s': ['speed', 1], 'm/h': ['speed', 1 / 3600], mph: ['speed', 0.44704], kn: ['speed', 1852 / 3600],
    J: ['energy', 1], kJ: ['energy', 1000], cal: ['energy', 4.1868], kcal: ['energy', 4186.8], Wh: ['energy', 3600], kWh: ['energy', 3.6e6],
    Pa: ['press', 1], atm: ['press', 101325], mmHg: ['press', 133.322], psi: ['press', 6894.757293168], bar: ['press', 1e5],
    W: ['power', 1], kW: ['power', 1000], HP: ['power', 745.69987158227], h: ['power', 745.69987158227]
  };
  const TEMP = { C: function (x) { return x; }, cel: function (x) { return x; }, F: function (x) { return (x - 32) * 5 / 9; }, fah: function (x) { return (x - 32) * 5 / 9; }, K: function (x) { return x - 273.15; }, kel: function (x) { return x - 273.15; } };
  const FROM_C = { C: function (x) { return x; }, cel: function (x) { return x; }, F: function (x) { return x * 9 / 5 + 32; }, fah: function (x) { return x * 9 / 5 + 32; }, K: function (x) { return x + 273.15; }, kel: function (x) { return x + 273.15; } };

  // ---------- database functions: a table with a header row, a field (its title or number), criteria rows ----------
  function dbRows(wb, table, field, crit) {
    if (!isRg(table) || !isRg(crit)) return ERR('#VALUE!');
    const t = table.rg, c = crit.rg;
    const heads = []; for (let x = t.c1; x <= t.c2; x++) heads.push(str(wb.cell(t.t, t.r1, x)).toLowerCase());
    let col = null;
    if (field != null) { const f = wb.scalar(field); col = typeof f === 'number' ? f - 1 : heads.indexOf(str(f).toLowerCase()); if (col < 0 || col >= heads.length) return ERR('#VALUE!'); }
    const cheads = []; for (let x = c.c1; x <= c.c2; x++) cheads.push(heads.indexOf(str(wb.cell(c.t, c.r1, x)).toLowerCase()));
    const tests = [];
    for (let r = c.r1 + 1; r <= c.r2; r++) { const row = []; for (let x = c.c1; x <= c.c2; x++) { const v = wb.cell(c.t, r, x); if (!blank(v) && cheads[x - c.c1] >= 0) row.push([cheads[x - c.c1], criterion(v)]); } tests.push(row); }
    const out = [];
    for (let r = t.r1 + 1; r <= t.r2; r++) {
      const vals = []; for (let x = t.c1; x <= t.c2; x++) vals.push(wb.cell(t.t, r, x));
      if (!tests.length || tests.some(function (row) { return row.every(function (p) { return p[1](vals[p[0]]); }); })) out.push(col == null ? vals : vals[col]);
    }
    return out;
  }
  const dbNum = function (f) { return function (table, field, crit) { const v = dbRows(this, table, field, crit); if (isErr(v)) return v; return f(v.filter(function (x) { return typeof x === 'number'; }), v); }; };
  const varOf = function (a, sample) { if (a.length < (sample ? 2 : 1)) return ERR('#DIV/0!'); const m = sumOf(a) / a.length; return sumOf(a.map(function (x) { return (x - m) * (x - m); })) / (a.length - (sample ? 1 : 0)); };

  // ---------- QUERY: Google's query language on a range (select, where, order by, limit; sum/avg/count/max/min) ----------
  function query(wb, range, q, headersArg) {
    if (!isRg(range)) return ERR('#VALUE!');
    const g = range.rg, W = g.c2 - g.c1 + 1;
    const all = []; for (let r = g.r1; r <= g.r2; r++) { const row = []; for (let c = g.c1; c <= g.c2; c++) row.push(wb.cell(g.t, r, c)); all.push(row); }
    let hdr = headersArg == null ? (all.length > 1 && all[0].every(function (v) { return typeof v === 'string'; }) && all[1].some(function (v) { return typeof v !== 'string'; }) ? 1 : 0) : num(wb.scalar(headersArg));
    const heads = hdr ? all[0].map(str) : all[0].map(function () { return ''; });
    let rows = all.slice(hdr).filter(function (r) { return r.some(function (v) { return !blank(v); }); });
    const letters = []; for (let c = g.c1; c <= g.c2; c++) { let n = c, s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } letters.push(s); }
    const colOf = function (name) { const i = letters.indexOf(name.trim().toUpperCase()); if (i < 0) throw new Error('no column ' + name); return i; };
    const text = str(wb.scalar(q)).trim();
    const m = /^select\s+(.+?)(?:\s+where\s+(.+?))?(?:\s+order\s+by\s+(.+?))?(?:\s+limit\s+(\d+))?\s*$/i.exec(text);
    if (!m) return ERR('#VALUE!');
    try {
      if (m[2]) {
        const cond = m[2];
        const test = function (row) {
          // OR of ANDs; each part: COL op value | COL contains 'x' | COL starts with 'x' | COL is (not) null
          return cond.split(/\s+or\s+/i).some(function (part) { return part.split(/\s+and\s+/i).every(function (p) {
            let x;
            if ((x = /^\s*([A-Z]+)\s+is\s+(not\s+)?null\s*$/i.exec(p))) { const b = blank(row[colOf(x[1])]); return x[2] ? !b : b; }
            if ((x = /^\s*([A-Z]+)\s+(contains|starts with|ends with)\s+'([^']*)'\s*$/i.exec(p))) { const v = str(row[colOf(x[1])]), w = x[3], k = x[2].toLowerCase(); return k === 'contains' ? v.includes(w) : k === 'starts with' ? v.startsWith(w) : v.endsWith(w); }
            if ((x = /^\s*([A-Z]+)\s*(=|!=|<>|<=|>=|<|>)\s*(?:'([^']*)'|"([^"]*)"|(-?[\d.]+)|(true|false))\s*$/i.exec(p))) {
              const v = row[colOf(x[1])], rhs = x[3] != null ? x[3] : x[4] != null ? x[4] : x[5] != null ? Number(x[5]) : x[6].toLowerCase() === 'true';
              const k = typeof v === typeof rhs ? (typeof v === 'string' ? (v < rhs ? -1 : v > rhs ? 1 : 0) : compare(v, rhs)) : NaN;
              switch (x[2]) { case '=': return k === 0; case '!=': case '<>': return k !== 0; case '<': return k < 0; case '>': return k > 0; case '<=': return k <= 0; case '>=': return k >= 0; }
            }
            throw new Error('cannot read ' + p);
          }); });
        };
        rows = rows.filter(test);
      }
      if (m[3]) {
        const keys = m[3].split(',').map(function (s) { const y = /^\s*([A-Z]+)(?:\s+(asc|desc))?\s*$/i.exec(s); return { c: colOf(y[1]), d: y[2] && y[2].toLowerCase() === 'desc' ? -1 : 1 }; });
        rows = rows.slice().sort(function (a, b) { for (const k of keys) { const z = compare(a[k.c], b[k.c]); if (z) return z * k.d; } return 0; });
      }
      if (m[4]) rows = rows.slice(0, +m[4]);
      const cols = m[1].trim() === '*' ? letters.map(function (l) { return { col: letters.indexOf(l) }; }) : m[1].split(',').map(function (s) {
        const y = /^\s*(sum|avg|count|max|min)\s*\(\s*([A-Z]+)\s*\)\s*$/i.exec(s);
        return y ? { agg: y[1].toLowerCase(), col: colOf(y[2]) } : { col: colOf(s) };
      });
      const out = [];
      const aggs = cols.some(function (c) { return c.agg; });
      if (hdr || aggs) cols.forEach(function (c) { out.push(c.agg ? c.agg + ' ' + (heads[c.col] || letters[c.col]) : heads[c.col]); });
      if (aggs) {
        cols.forEach(function (c) {
          const vals = rows.map(function (r) { return r[c.col]; }), ns = vals.filter(function (v) { return typeof v === 'number'; });
          out.push(c.agg === 'sum' ? sumOf(ns) : c.agg === 'avg' ? (ns.length ? sumOf(ns) / ns.length : null) : c.agg === 'count' ? vals.filter(function (v) { return !blank(v); }).length : c.agg === 'max' ? (ns.length ? Math.max.apply(null, ns) : null) : (ns.length ? Math.min.apply(null, ns) : null));
        });
      } else rows.forEach(function (r) { cols.forEach(function (c) { out.push(r[c.col]); }); });
      return out.length ? { a: out } : ERR('#N/A');
    } catch (e) { return ERR('#VALUE!'); }
  }

  const web = function (name) { return function () { return ERR('#N/A'); }; }; // needs the internet; the CRM's sheet works offline

  Object.assign(FN, {
    // ---------- engineering ----------
    BIN2DEC: toDec(2), OCT2DEC: toDec(8), HEX2DEC: toDec(16),
    DEC2BIN: conv(10, 2), DEC2OCT: conv(10, 8), DEC2HEX: conv(10, 16),
    BIN2OCT: conv(2, 8), BIN2HEX: conv(2, 16), OCT2BIN: conv(8, 2), OCT2HEX: conv(8, 16), HEX2BIN: conv(16, 2), HEX2OCT: conv(16, 8),
    BITAND: function (a, b) { return this.lift([a, b], function (x, y) { return Number(BigInt(Math.trunc(num(x))) & BigInt(Math.trunc(num(y)))); }); },
    BITOR: function (a, b) { return this.lift([a, b], function (x, y) { return Number(BigInt(Math.trunc(num(x))) | BigInt(Math.trunc(num(y)))); }); },
    BITXOR: function (a, b) { return this.lift([a, b], function (x, y) { return Number(BigInt(Math.trunc(num(x))) ^ BigInt(Math.trunc(num(y)))); }); },
    BITLSHIFT: function (a, b) { return this.lift([a, b], function (x, y) { return Math.trunc(num(x)) * Math.pow(2, Math.trunc(num(y))); }); },
    BITRSHIFT: function (a, b) { return this.lift([a, b], function (x, y) { return Math.floor(Math.trunc(num(x)) / Math.pow(2, Math.trunc(num(y)))); }); },
    DELTA: function (a, b) { return this.lift([a, b == null ? 0 : b], function (x, y) { return num(x) === num(y) ? 1 : 0; }); },
    GESTEP: function (a, b) { return this.lift([a, b == null ? 0 : b], function (x, y) { return num(x) >= num(y) ? 1 : 0; }); },
    ERF: function (lo, hi) { return this.lift([lo, hi == null ? null : hi], function (a, b) { a = num(a); return b == null ? erf(a) : erf(num(b)) - erf(a); }); },
    ERFC: one(erfc), 'ERF.PRECISE': one(erf), 'ERFC.PRECISE': one(erfc),
    CONVERT: function (v, from, to) { return this.lift([v, from, to], function (x, f, t) {
      x = num(x); f = str(f); t = str(t); if (isErr(x)) return x;
      if (TEMP[f] && FROM_C[t]) return FROM_C[t](TEMP[f](x));
      const a = UNITS[f], b = UNITS[t];
      return a && b && a[0] === b[0] ? x * a[1] / b[1] : ERR('#N/A');
    }); },

    // ---------- database ----------
    DSUM: dbNum(function (a) { return sumOf(a); }),
    DAVERAGE: dbNum(function (a) { return a.length ? sumOf(a) / a.length : ERR('#DIV/0!'); }),
    DCOUNT: dbNum(function (a) { return a.length; }),
    DCOUNTA: dbNum(function (a, all) { return all.filter(function (v) { return !blank(v); }).length; }),
    DMAX: dbNum(function (a) { return a.length ? Math.max.apply(null, a) : 0; }),
    DMIN: dbNum(function (a) { return a.length ? Math.min.apply(null, a) : 0; }),
    DPRODUCT: dbNum(function (a) { return a.length ? a.reduce(function (p, x) { return p * x; }, 1) : 0; }),
    DSTDEV: dbNum(function (a) { const v = varOf(a, true); return isErr(v) ? v : Math.sqrt(v); }),
    DSTDEVP: dbNum(function (a) { const v = varOf(a, false); return isErr(v) ? v : Math.sqrt(v); }),
    DVAR: dbNum(function (a) { return varOf(a, true); }),
    DVARP: dbNum(function (a) { return varOf(a, false); }),
    DGET: function (table, field, crit) { const v = dbRows(this, table, field, crit); if (isErr(v)) return v; return v.length === 1 ? v[0] : v.length ? ERR('#NUM!') : ERR('#VALUE!'); },

    // ---------- distributions ----------
    'NORM.S.DIST': function (z, cum) { return this.lift([z, cum == null ? true : cum], function (x, c) { x = num(x); return bool(c) ? normCdf(x) : normPdf(x); }); },
    'NORM.DIST': function (x, m, s, cum) { return this.lift([x, m, s, cum], function (a, mu, sd, c) { a = num(a); mu = num(mu); sd = num(sd); if (sd <= 0) return ERR('#NUM!'); const z = (a - mu) / sd; return bool(c) ? normCdf(z) : normPdf(z) / sd; }); },
    'NORM.S.INV': one(function (p) { return p <= 0 || p >= 1 ? ERR('#NUM!') : normInv(p); }),
    'NORM.INV': function (p, m, s) { return this.lift([p, m, s], function (a, mu, sd) { a = num(a); mu = num(mu); sd = num(sd); return a <= 0 || a >= 1 || sd <= 0 ? ERR('#NUM!') : mu + sd * normInv(a); }); },
    'LOGNORM.DIST': function (x, m, s, cum) { return this.lift([x, m, s, cum == null ? true : cum], function (a, mu, sd, c) { a = num(a); mu = num(mu); sd = num(sd); if (a <= 0 || sd <= 0) return ERR('#NUM!'); const z = (Math.log(a) - mu) / sd; return bool(c) ? normCdf(z) : normPdf(z) / (a * sd); }); },
    'LOGNORM.INV': function (p, m, s) { return this.lift([p, m, s], function (a, mu, sd) { a = num(a); return a <= 0 || a >= 1 || num(sd) <= 0 ? ERR('#NUM!') : Math.exp(num(mu) + num(sd) * normInv(a)); }); },
    'EXPON.DIST': function (x, l, cum) { return this.lift([x, l, cum], function (a, lam, c) { a = num(a); lam = num(lam); if (a < 0 || lam <= 0) return ERR('#NUM!'); return bool(c) ? 1 - Math.exp(-lam * a) : lam * Math.exp(-lam * a); }); },
    'POISSON.DIST': function (x, m, cum) { return this.lift([x, m, cum], function (a, mu, c) { a = Math.floor(num(a)); mu = num(mu); if (a < 0 || mu < 0) return ERR('#NUM!'); const pmf = function (k) { return Math.exp(k * Math.log(mu) - mu - gammaln(k + 1)); }; if (!bool(c)) return pmf(a); let s = 0; for (let k = 0; k <= a; k++) s += pmf(k); return s; }); },
    'BINOM.DIST': function (k, n, p, cum) { return this.lift([k, n, p, cum], function (a, b, q, c) { a = Math.floor(num(a)); b = Math.floor(num(b)); q = num(q); if (a < 0 || a > b || q < 0 || q > 1) return ERR('#NUM!'); const pmf = function (i) { return q === 0 ? (i === 0 ? 1 : 0) : q === 1 ? (i === b ? 1 : 0) : Math.exp(lnComb(b, i) + i * Math.log(q) + (b - i) * Math.log(1 - q)); }; if (!bool(c)) return pmf(a); let s = 0; for (let i = 0; i <= a; i++) s += pmf(i); return s; }); },
    'WEIBULL.DIST': function (x, a, b, cum) { return this.lift([x, a, b, cum], function (v, k, l, c) { v = num(v); k = num(k); l = num(l); if (v < 0 || k <= 0 || l <= 0) return ERR('#NUM!'); return bool(c) ? 1 - Math.exp(-Math.pow(v / l, k)) : k / l * Math.pow(v / l, k - 1) * Math.exp(-Math.pow(v / l, k)); }); },
    GAMMA: one(function (x) { return x <= 0 && Number.isInteger(x) ? ERR('#NUM!') : gamma(x); }),
    GAMMALN: one(function (x) { return x <= 0 ? ERR('#NUM!') : gammaln(x); }),
    'GAMMALN.PRECISE': one(function (x) { return x <= 0 ? ERR('#NUM!') : gammaln(x); }),
    'CONFIDENCE.NORM': function (a, s, n) { return this.lift([a, s, n], function (al, sd, k) { al = num(al); sd = num(sd); k = Math.floor(num(k)); if (al <= 0 || al >= 1 || sd <= 0 || k < 1) return ERR('#NUM!'); return normInv(1 - al / 2) * sd / Math.sqrt(k); }); },
    PHI: one(normPdf),
    'Z.TEST': function (r, x, s) { const a = numbers(this, [r]); if (isErr(a)) return a; const mu = num(this.scalar(x)), n = a.length, m = sumOf(a) / n; const sd = s == null ? Math.sqrt(varOf(a, true)) : num(this.scalar(s)); return 1 - normCdf((m - mu) / (sd / Math.sqrt(n))); },
    KURT: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const n = a.length; if (n < 4) return ERR('#DIV/0!'); const m = sumOf(a) / n, s = Math.sqrt(varOf(a, true)); const k = sumOf(a.map(function (x) { return Math.pow((x - m) / s, 4); })); return n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * k - 3 * (n - 1) * (n - 1) / ((n - 2) * (n - 3)); },
    SKEW: function () { const a = numbers(this, arguments); if (isErr(a)) return a; const n = a.length; if (n < 3) return ERR('#DIV/0!'); const m = sumOf(a) / n, s = Math.sqrt(varOf(a, true)); return n / ((n - 1) * (n - 2)) * sumOf(a.map(function (x) { return Math.pow((x - m) / s, 3); })); },
    SUBTOTAL: function (code) { const k = num(this.scalar(code)) % 100, map = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEVP', 9: 'SUM', 10: 'VAR', 11: 'VARP' }; return map[k] ? FN[map[k]].apply(this, Array.prototype.slice.call(arguments, 1)) : ERR('#VALUE!'); },

    // ---------- QUERY ----------
    QUERY: function (range, q, headers) { return query(this, range, q, headers); },

    // ---------- operators as functions, and conversions ----------
    ADD: function (a, b) { return this.lift([a, b], function (x, y) { x = num(x); y = num(y); return isErr(x) ? x : isErr(y) ? y : x + y; }); },
    MINUS: function (a, b) { return this.lift([a, b], function (x, y) { x = num(x); y = num(y); return isErr(x) ? x : isErr(y) ? y : x - y; }); },
    MULTIPLY: function (a, b) { return this.lift([a, b], function (x, y) { x = num(x); y = num(y); return isErr(x) ? x : isErr(y) ? y : x * y; }); },
    DIVIDE: function (a, b) { return this.lift([a, b], function (x, y) { x = num(x); y = num(y); return isErr(x) ? x : isErr(y) ? y : y === 0 ? ERR('#DIV/0!') : x / y; }); },
    POW: function (a, b) { return FN.POWER.call(this, a, b); },
    UMINUS: one(function (x) { return -x; }), UPLUS: function (v) { return this.scalar(v); }, UNARY_PERCENT: one(function (x) { return x / 100; }),
    EQ: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) === 0; }); }, NE: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) !== 0; }); },
    GT: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) > 0; }); }, GTE: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) >= 0; }); },
    LT: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) < 0; }); }, LTE: function (a, b) { return this.lift([a, b], function (x, y) { return compare(x, y) <= 0; }); },
    ISBETWEEN: function (v, lo, hi, inLo, inHi) { return this.lift([v, lo, hi, inLo == null ? true : inLo, inHi == null ? true : inHi], function (x, a, b, il, ih) { const k1 = compare(x, a), k2 = compare(x, b); return (bool(il) ? k1 >= 0 : k1 > 0) && (bool(ih) ? k2 <= 0 : k2 < 0); }); },
    ISURL: function (v) { return this.lift([v], function (x) { return typeof x === 'string' && /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(x.trim()); }); },
    ISEMAIL: function (v) { return this.lift([v], function (x) { return typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(x.trim()); }); },
    ENCODEURL: function (v) { return this.lift([v], function (x) { return encodeURIComponent(str(x)).replace(/[!'()*]/g, function (ch) { return '%' + ch.charCodeAt(0).toString(16).toUpperCase(); }); }); },
    TO_TEXT: function (v) { return this.lift([v], function (x) { return isErr(x) ? x : str(x); }); },
    TO_DATE: function (v) { return this.scalar(v); }, TO_DOLLARS: function (v) { return this.scalar(v); }, TO_PERCENT: function (v) { return this.scalar(v); },
    TO_PURE_NUMBER: function (v) { return this.lift([v], function (x) { if (typeof x === 'number') return x; const s = str(x).trim(); if (/%$/.test(s)) return Number(s.slice(0, -1)) / 100; const n = Number(s.replace(/[₹$,]/g, '')); return isNaN(n) ? ERR('#VALUE!') : n; }); },
    EPOCHTODATE: function (v, unit) { return this.lift([v, unit == null ? 1 : unit], function (x, u) { x = num(x); u = num(u); const sec = u === 2 ? x / 1000 : u === 3 ? x / 1e6 : x; return 25569 + sec / 86400; }); },
    ARRAY_CONSTRAIN: function (range, rows, cols) { const a = this.values(range), n = num(this.scalar(rows)); return { a: a.slice(0, Math.max(0, n)) }; },
    HYPERLINK: function (url, label) { return label == null ? str(this.scalar(url)) : this.scalar(label); },
    IMAGE: function () { return ''; }, SPARKLINE: function () { return ''; },
    // Need the internet (Google's own servers); the CRM's sheet answers #N/A for these.
    GOOGLEFINANCE: web(), GOOGLETRANSLATE: web(), DETECTLANGUAGE: web(), IMPORTRANGE: web(), IMPORTHTML: web(), IMPORTXML: web(), IMPORTDATA: web(), IMPORTFEED: web()
  });
  FN.NORMSDIST = function (z) { return FN['NORM.S.DIST'].call(this, z, true); };
  FN.NORMDIST = FN['NORM.DIST']; FN.NORMINV = FN['NORM.INV']; FN.NORMSINV = FN['NORM.S.INV']; FN.LOGNORMDIST = function (x, m, s) { return FN['LOGNORM.DIST'].call(this, x, m, s, true); };
  FN.LOGINV = FN['LOGNORM.INV']; FN.EXPONDIST = FN['EXPON.DIST']; FN.POISSON = FN['POISSON.DIST']; FN.BINOMDIST = FN['BINOM.DIST']; FN.WEIBULL = FN['WEIBULL.DIST'];
  FN.CONFIDENCE = FN['CONFIDENCE.NORM']; FN.ZTEST = FN['Z.TEST'];
}
