/* eslint-disable -- ported as-is from the prototype (checked cell for cell against Google Sheets); lint rules would change it */
// @ts-nocheck
// Ported from the Sunrooof CRM prototype's shared/sheet.js (7 Dec 2026), unchanged apart from being a module.
// It ran all 2,988 formula cells of the Pipeline Grip Tracker to Google's own values.
// A small spreadsheet calculator: runs the Google Sheet's own formulas (as exported to .xlsx) on cells the CRM
// fills, so the Sheet page shows the same numbers the sheet would. Values: number, string, boolean, null (blank),
// {e:'#N/A'} (error), {a:[...]} (a column of values, for ARRAYFORMULA / SUMPRODUCT), {rg:{t,r1,c1,r2,c2}} (a range).
// Functions: the ones the Pipeline Grip Tracker uses (see FN), plus Google Sheets' others (sheet-functions.js).
// Formatting: Sheet.format(value, numberFormat).
import { install } from './sheet-functions.js';
  const ERR = function (e) { return { e: e }; }, isErr = function (v) { return v && typeof v === 'object' && 'e' in v; };
  const isArr = function (v) { return v && typeof v === 'object' && 'a' in v; }, isRg = function (v) { return v && typeof v === 'object' && 'rg' in v; };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const EPOCH = Date.UTC(1899, 11, 30);
  const toSerial = function (y, m, d) { return Math.round((Date.UTC(y, m, d) - EPOCH) / 864e5); };
  const fromSerial = function (n) { const d = new Date(EPOCH + Math.floor(n) * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
  const col2n = function (s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const n2col = function (n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

  // ---------- parsing ----------
  function tokenize(src) {
    const out = []; let i = 0;
    const REF = /^(?:'((?:[^']|'')+)'!|([A-Za-z_][A-Za-z0-9_ ]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?/;
    while (i < src.length) {
      const ch = src[i], rest = src.slice(i);
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') { let j = i + 1, s = ''; while (j < src.length) { if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } break; } s += src[j++]; } out.push({ t: 'str', v: s }); i = j + 1; continue; }
      let m;
      if ((m = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(rest))) { out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      // A reference never runs straight into more of a name: BIN2DEC( is a function, not the cell BIN2.
      if ((m = REF.exec(rest)) && !/[(A-Za-z0-9_.]/.test(src[i + m[0].length] || '')) { out.push({ t: 'ref', tab: m[1] ? m[1].replace(/''/g, "'") : m[2] || null, a: m[3], b: m[4] || null }); i += m[0].length; continue; }
      if ((m = /^(TRUE|FALSE)\b/i.exec(rest)) && !/^(TRUE|FALSE)\(/i.test(rest)) { out.push({ t: 'bool', v: m[1].toUpperCase() === 'TRUE' }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest))) {
        const name = m[0]; i += name.length;
        if (src[i] === '(') out.push({ t: 'fn', v: name.toUpperCase().replace(/^_*XLUDF\./, '').replace(/^_*XLFN\./, '') }); else out.push({ t: 'name', v: name.toLowerCase() });
        continue;
      }
      if ((m = /^(<>|>=|<=)/.exec(rest))) { out.push({ t: 'op', v: m[0] }); i += 2; continue; }
      if ('+-*/^&=<>%'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue; }
      if ('(),{};:'.includes(ch)) { out.push({ t: ch }); i++; continue; }
      throw new Error('Cannot read formula at: ' + rest.slice(0, 20));
    }
    return out;
  }
  function parse(src) {
    const tk = tokenize(src); let p = 0;
    const peek = function () { return tk[p]; }, take = function () { return tk[p++]; };
    const expect = function (t) { const x = take(); if (!x || x.t !== t) throw new Error('Expected ' + t); return x; };
    const PREC = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };
    function binary(minP) {
      let left = unary();
      for (;;) {
        const t = peek();
        if (!t || t.t !== 'op' || !(t.v in PREC) || PREC[t.v] < minP) return left;
        take(); const right = binary(PREC[t.v] + (t.v === '^' ? 0 : 1));
        left = { k: 'bin', op: t.v, l: left, r: right };
      }
    }
    function unary() {
      const t = peek();
      if (t && t.t === 'op' && (t.v === '-' || t.v === '+')) { take(); const x = unary(); return t.v === '-' ? { k: 'neg', x: x } : x; }
      let x = primary();
      while (peek() && peek().t === 'op' && peek().v === '%') { take(); x = { k: 'bin', op: '/', l: x, r: { k: 'lit', v: 100 } }; }
      return x;
    }
    function primary() {
      const t = take();
      if (!t) throw new Error('Formula ends early');
      if (t.t === 'num' || t.t === 'str' || t.t === 'bool') return { k: 'lit', v: t.v };
      if (t.t === 'ref') return { k: 'ref', tab: t.tab, a: t.a, b: t.b };
      if (t.t === 'name') return { k: 'name', v: t.v };
      if (t.t === '(') { const x = binary(1); expect(')'); return x; }
      if (t.t === '{') { const items = []; if (peek().t !== '}') { do { items.push(binary(1)); } while (peek() && (peek().t === ',' || peek().t === ';') && take()); } expect('}'); return { k: 'arr', items: items }; }
      if (t.t === 'fn') {
        take(); const args = [];
        if (peek().t !== ')') { do { args.push(peek().t === ',' || peek().t === ')' ? { k: 'lit', v: null } : binary(1)); } while (peek() && peek().t === ',' && take()); }
        expect(')');
        let node = { k: 'fn', name: t.v, args: args };
        // LAMBDA(x, x*2)(4): a function called straight away
        while (peek() && peek().t === '(') { take(); const more = []; if (peek().t !== ')') { do { more.push(binary(1)); } while (peek() && peek().t === ',' && take()); } expect(')'); node = { k: 'call', f: node, args: more }; }
        return node;
      }
      throw new Error('Unexpected ' + (t.v || t.t));
    }
    const ast = binary(1);
    if (p < tk.length) throw new Error('Extra text in formula');
    return ast;
  }

  // ---------- the workbook ----------
  function Workbook(tabs) {
    this.tabs = {}; this.memo = {}; this.cache = {};
    const self = this;
    tabs.forEach(function (t) { self.tabs[t.name] = t; });
  }
  const parseRef = function (s) { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(s); return m ? { c: col2n(m[1]), r: +m[2], absC: s[0] === '$', absR: /\$\d/.test(s) } : null; };
  Workbook.prototype.ast = function (src) { return this.cache[src] || (this.cache[src] = parse(src)); };
  Workbook.prototype.lastRow = function (tab) { const t = this.tabs[tab]; return t ? t.lastRow || 1 : 1; };
  Workbook.prototype.cell = function (tab, r, c) {
    const t = this.tabs[tab]; if (!t) return ERR('#REF!');
    const key = tab + '!' + r + ',' + c;
    if (key in this.memo) return this.memo[key] === undefined ? ERR('#REF!') : this.memo[key];
    const cell = t.cells[n2col(c) + r];
    if (!cell) return null;
    if (cell.f == null || cell.input) return cell.v === undefined ? null : cell.v;
    this.memo[key] = undefined; // guards against a loop
    let v;
    try { v = this.eval(this.ast(cell.f), { tab: tab, r: r, c: c, vars: {} }); }
    catch (e) { v = cell.v !== undefined ? cell.v : ERR('#ERROR!'); }
    if (isRg(v)) v = this.rangeFirst(v);
    if (isArr(v)) v = v.a.length ? v.a[0] : null;
    this.memo[key] = v;
    return v;
  };
  Workbook.prototype.rangeFirst = function (v) { return this.cell(v.rg.t, v.rg.r1, v.rg.c1); };
  Workbook.prototype.values = function (v) {
    if (isRg(v)) { const g = v.rg, out = []; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) out.push(this.cell(g.t, r, c)); return out; }
    if (isArr(v)) return v.a;
    return [v];
  };
  Workbook.prototype.recalc = function () { this.memo = {}; };

  // ---------- evaluation ----------
  const num = function (v) {
    if (isErr(v)) return v; if (v == null || v === '') return 0; if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return v; const n = Number(String(v).replace(/,/g, '')); return isNaN(n) ? ERR('#VALUE!') : n;
  };
  const str = function (v) { if (v == null) return ''; if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; if (typeof v === 'number') return String(Math.round(v * 1e10) / 1e10); return String(v); };
  const truthy = function (v) { if (isErr(v)) return v; if (typeof v === 'string') return v !== '' && v.toUpperCase() !== 'FALSE'; return !!num(v); };
  function compare(a, b) {
    if (a == null) a = typeof b === 'number' ? 0 : typeof b === 'boolean' ? false : '';
    if (b == null) b = typeof a === 'number' ? 0 : typeof a === 'boolean' ? false : '';
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (typeof a === 'string' && typeof b === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
    const rank = function (v) { return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2; };
    return rank(a) - rank(b);
  }
  function binop(op, a, b) {
    if (isErr(a)) return a; if (isErr(b)) return b;
    switch (op) {
      case '&': return str(a) + str(b);
      case '=': return compare(a, b) === 0; case '<>': return compare(a, b) !== 0;
      case '<': return compare(a, b) < 0; case '>': return compare(a, b) > 0; case '<=': return compare(a, b) <= 0; case '>=': return compare(a, b) >= 0;
    }
    const x = num(a), y = num(b); if (isErr(x)) return x; if (isErr(y)) return y;
    switch (op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': return y === 0 ? ERR('#DIV/0!') : x / y; case '^': return Math.pow(x, y); }
    return ERR('#VALUE!');
  }
  // Apply fn to scalars, or element by element when any argument is a column (ARRAYFORMULA behaviour).
  Workbook.prototype.lift = function (args, fn) {
    const self = this, vals = args.map(function (v) { return isRg(v) ? (v.rg.r1 === v.rg.r2 && v.rg.c1 === v.rg.c2 ? self.rangeFirst(v) : { a: self.values(v) }) : v; });
    const n = vals.reduce(function (m, v) { return isArr(v) ? Math.max(m, v.a.length) : m; }, 0);
    if (!n) return fn.apply(null, vals);
    const out = [];
    for (let i = 0; i < n; i++) out.push(fn.apply(null, vals.map(function (v) { return isArr(v) ? (i < v.a.length ? v.a[i] : ERR('#N/A')) : v; })));
    return { a: out };
  };
  Workbook.prototype.resolveRef = function (node, ctx) {
    const tab = node.tab || ctx.tab, a = parseRef(node.a);
    const shift = function (x) { return { r: x.r + (x.absR ? 0 : ctx.dr || 0), c: x.c + (x.absC ? 0 : ctx.dc || 0) }; };
    const A = shift(a);
    if (!node.b) return { rg: { t: tab, r1: A.r, c1: A.c, r2: A.r, c2: A.c } };
    const B = shift(parseRef(node.b));
    return { rg: { t: tab, r1: Math.min(A.r, B.r), c1: Math.min(A.c, B.c), r2: Math.max(A.r, B.r), c2: Math.max(A.c, B.c) } };
  };
  Workbook.prototype.eval = function (n, ctx) {
    const self = this;
    switch (n.k) {
      case 'lit': return n.v;
      case 'ref': return this.resolveRef(n, ctx);
      case 'name': return n.v in ctx.vars ? ctx.vars[n.v] : ERR('#NAME?');
      case 'arr': return { a: n.items.map(function (x) { return self.scalar(self.eval(x, ctx)); }) };
      case 'neg': return this.lift([this.eval(n.x, ctx)], function (v) { const x = num(v); return isErr(x) ? x : -x; });
      case 'bin': return this.lift([this.eval(n.l, ctx), this.eval(n.r, ctx)], function (a, b) { return binop(n.op, a, b); });
      case 'call': { const f = this.eval(n.f, ctx); return f && f.lam ? FN.__call(this, f, n.args.map(function (a) { return self.eval(a, ctx); })) : ERR('#VALUE!'); }
      case 'fn': {
        const f = FN[n.name];
        if (!f) {
          // A LAMBDA given a name with LET is called by that name: LET(double, LAMBDA(x, x*2), double(4)).
          const named = ctx.vars[n.name.toLowerCase()];
          return named && named.lam ? FN.__call(this, named, n.args.map(function (a) { return self.eval(a, ctx); })) : ERR('#NAME?');
        }
        return f.lazy ? f.run.call(this, n.args, ctx) : f.apply(this, n.args.map(function (a) { return self.eval(a, ctx); }));
      }
    }
    return ERR('#VALUE!');
  };
  Workbook.prototype.scalar = function (v) { if (isRg(v)) return this.rangeFirst(v); if (isArr(v)) return v.a[0]; return v; };
  // A range written as text (INDIRECT): "'Agha Faize'!F31:F" — an open end runs to the tab's last row.
  Workbook.prototype.textRange = function (s, here) {
    const m = /^(?:'((?:[^']|'')+)'!|([^!]+)!)?\$?([A-Z]{1,3})\$?(\d+)?(?::\$?([A-Z]{1,3})\$?(\d+)?)?$/.exec(String(s).trim());
    if (!m) return ERR('#REF!');
    const tab = m[1] ? m[1].replace(/''/g, "'") : m[2] || here, last = this.lastRow(tab);
    const r1 = m[4] ? +m[4] : 1, c1 = col2n(m[3]), c2 = m[5] ? col2n(m[5]) : c1, r2 = m[5] ? (m[6] ? Math.min(+m[6], Math.max(last, r1)) : Math.max(last, r1)) : r1;
    if (!this.tabs[tab]) return ERR('#REF!');
    return { rg: { t: tab, r1: r1, c1: c1, r2: Math.max(r1, r2), c2: c2 } };
  };

  // Criteria of SUMIFS / COUNTIFS: "Closed", ">=46327", "<>x", "*(November)*" (wildcards), numbers.
  function criterion(c) {
    if (typeof c === 'number' || typeof c === 'boolean') return function (v) { return compare(v, c) === 0; };
    const s = str(c), m = /^(>=|<=|<>|>|<|=)?([\s\S]*)$/.exec(s), op = m[1] || '=', rhs = m[2];
    const n = rhs !== '' && !isNaN(Number(rhs)) ? Number(rhs) : null;
    if (op === '=' || op === '<>') {
      let test;
      if (n != null) test = function (v) { return typeof v === 'number' ? v === n : str(v) === rhs; };
      else if (/[*?]/.test(rhs)) { const re = new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '.') + '$', 'i'); test = function (v) { return re.test(str(v)); }; }
      else if (rhs === '') test = function (v) { return v == null || v === ''; };
      else test = function (v) { return str(v).toLowerCase() === rhs.toLowerCase(); };
      return op === '=' ? test : function (v) { return !test(v); };
    }
    return function (v) {
      if (n != null) { if (typeof v !== 'number') return false; return op === '>' ? v > n : op === '<' ? v < n : op === '>=' ? v >= n : v <= n; }
      const k = compare(v, rhs); return op === '>' ? k > 0 : op === '<' ? k < 0 : op === '>=' ? k >= 0 : k <= 0;
    };
  }
  function multi(wb, pairs) {
    const lists = pairs.map(function (p) { return { vals: wb.values(p[0]), ok: criterion(wb.scalar(p[1])) }; });
    const n = lists.length ? lists[0].vals.length : 0, out = [];
    for (let i = 0; i < n; i++) out.push(lists.every(function (l) { return i < l.vals.length && l.ok(l.vals[i]); }));
    return out;
  }
  const DATE = function (y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return toSerial(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()); };
  function textFmt(v, f) {
    if (typeof v !== 'number') return str(v);
    const s = String(f);
    if (/^m+$|^[dmy\s,/-]+$/i.test(s) && /m|d|y/i.test(s)) {
      const x = fromSerial(v);
      return s.replace(/mmmm|mmm|mm|m|yyyy|yy|dddd|ddd|dd|d/gi, function (t) {
        switch (t.toLowerCase()) { case 'mmmm': return MONTHS[x.m]; case 'mmm': return MONTHS[x.m].slice(0, 3); case 'mm': return String(x.m + 1).padStart(2, '0'); case 'm': return String(x.m + 1);
          case 'yyyy': return String(x.y); case 'yy': return String(x.y).slice(2); case 'dd': return String(x.d).padStart(2, '0'); case 'd': return String(x.d); }
        return t;
      });
    }
    return format(v, s);
  }

  const FN = {
    // In ranges only numbers add up; a typed argument counts as given ("3" is 3, TRUE is 1), as in Google.
    SUM: function () { const self = this; let s = 0; for (const a of arguments) { if (isRg(a) || isArr(a)) { for (const v of self.values(a)) { if (isErr(v)) return v; if (typeof v === 'number') s += v; } } else if (a != null) { const n = num(a); if (isErr(n)) return n; s += n; } } return s; },
    SUMPRODUCT: function () {
      const self = this, cols = Array.prototype.map.call(arguments, function (a) { return self.values(a); }), n = cols[0].length; let s = 0;
      for (let i = 0; i < n; i++) { let p = 1; for (const c of cols) { const v = c[i]; if (isErr(v)) return v; p *= typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : 0; } s += p; }
      return s;
    },
    SUMIFS: function (sumR) { const pairs = []; for (let i = 1; i < arguments.length; i += 2) pairs.push([arguments[i], arguments[i + 1]]); const ok = multi(this, pairs), vals = this.values(sumR); let s = 0; ok.forEach(function (y, i) { if (y && typeof vals[i] === 'number') s += vals[i]; }); return s; },
    COUNTIFS: function () { const pairs = []; for (let i = 0; i < arguments.length; i += 2) pairs.push([arguments[i], arguments[i + 1]]); return multi(this, pairs).filter(Boolean).length; },
    COUNTIF: function (r, c) { return multi(this, [[r, c]]).filter(Boolean).length; },
    IF: { lazy: true, run: function (args, ctx) {
      const self = this, cond = this.eval(args[0], ctx);
      const pick = function (c) { const t = truthy(c); if (isErr(t)) return t; return t ? (args[1] ? self.eval(args[1], ctx) : true) : (args[2] ? self.eval(args[2], ctx) : false); };
      if (isArr(cond) || (isRg(cond) && (cond.rg.r1 !== cond.rg.r2))) { const a = self.values(cond); const yes = args[1] ? self.eval(args[1], ctx) : true, no = args[2] ? self.eval(args[2], ctx) : false; return this.lift([{ a: a }, yes, no], function (c, y, n) { const t = truthy(c); return isErr(t) ? t : t ? y : n; }); }
      return pick(this.scalar(cond));
    } },
    IFERROR: { lazy: true, run: function (args, ctx) {
      let v; try { v = this.eval(args[0], ctx); } catch (e) { v = ERR('#ERROR!'); }
      const alt = function () { return args[1] ? this.eval(args[1], ctx) : ''; }.bind(this);
      if (isArr(v) || (isRg(v) && v.rg.r1 !== v.rg.r2)) { const a = alt(); return this.lift([{ a: this.values(v) }, a], function (x, y) { return isErr(x) ? y : x; }); }
      const s = this.scalar(v); return isErr(s) ? alt() : v;
    } },
    LET: { lazy: true, run: function (args, ctx) {
      const vars = Object.assign({}, ctx.vars), c2 = Object.assign({}, ctx, { vars: vars });
      for (let i = 0; i + 1 < args.length; i += 2) vars[args[i].v] = this.eval(args[i + 1], c2);
      return this.eval(args[args.length - 1], c2);
    } },
    ARRAYFORMULA: function (x) { return x; },
    DUMMYFUNCTION: function (src) { return this.eval(this.ast(str(src)), { tab: this._tab, r: 0, c: 0, vars: {} }); },
    AND: function () { const self = this; for (const a of arguments) for (const v of self.values(a)) { const t = truthy(v); if (isErr(t)) return t; if (!t) return false; } return true; },
    OR: function () { const self = this; for (const a of arguments) for (const v of self.values(a)) { const t = truthy(v); if (isErr(t)) return t; if (t) return true; } return false; },
    NOT: function (v) { return this.lift([v], function (x) { const t = truthy(x); return isErr(t) ? t : !t; }); },
    ISNUMBER: function (v) { return this.lift([v], function (x) { return typeof x === 'number'; }); },
    ISERROR: function (v) { return this.lift([v], function (x) { return isErr(x); }); },
    N: function (v) { v = this.scalar(v); return typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : 0; },
    MOD: function (a, b) { return this.lift([a, b], function (x, y) { x = num(x); y = num(y); if (isErr(x)) return x; if (isErr(y)) return y; return y === 0 ? ERR('#DIV/0!') : x - y * Math.floor(x / y); }); },
    UPPER: function (v) { return this.lift([v], function (x) { return isErr(x) ? x : str(x).toUpperCase(); }); },
    LEFT: function (v, n) { return this.lift([v, n == null ? 1 : n], function (x, k) { return isErr(x) ? x : str(x).slice(0, num(k)); }); },
    SEARCH: function (find, within) { return this.lift([find, within], function (f, w) { const i = str(w).toLowerCase().indexOf(str(f).toLowerCase()); return i < 0 ? ERR('#VALUE!') : i + 1; }); },
    REGEXEXTRACT: function (v, re) { const rx = new RegExp(str(this.scalar(re))); return this.lift([v], function (x) { if (isErr(x)) return x; const m = rx.exec(str(x)); return m ? (m.length > 1 ? m[1] : m[0]) : ERR('#N/A'); }); },
    // MATCH(key, range, type): 0 exact (wildcards in text), 1 the last value not above the key (the default; the list
    // sorted up), -1 the last value not below it (the list sorted down), as Google does.
    MATCH: function (look, range, type) {
      const list = this.values(range), t = type == null ? 1 : num(this.scalar(type));
      return this.lift([look], function (x) {
        if (isErr(x)) return x;
        if (t === 0) {
          const wild = typeof x === 'string' && /[*?]/.test(x) ? criterion(x) : null;
          for (let i = 0; i < list.length; i++) {
            if (list[i] == null) continue;
            if (wild ? typeof list[i] === 'string' && wild(list[i]) : compare(list[i], x) === 0 && (typeof list[i] === 'string') === (typeof x === 'string')) return i + 1;
          }
          return ERR('#N/A');
        }
        let at = -1;
        for (let i = 0; i < list.length; i++) {
          if (list[i] == null || typeof list[i] !== typeof x) continue;
          const k = compare(list[i], x);
          if (t > 0 ? k <= 0 : k >= 0) at = i; else break;
        }
        return at < 0 ? ERR('#N/A') : at + 1;
      });
    },
    INDEX: function (range, r, c) {
      if (!isRg(range)) { const a = this.values(range); const i = num(this.scalar(r)); return a[i - 1] === undefined ? ERR('#REF!') : a[i - 1]; }
      const g = range.rg, rr = num(this.scalar(r)) || 1, cc = c == null ? 1 : num(this.scalar(c)) || 1;
      if (isErr(rr)) return rr; if (isErr(cc)) return cc;
      if (g.r1 + rr - 1 > g.r2 || g.c1 + cc - 1 > g.c2) return ERR('#REF!');
      return this.cell(g.t, g.r1 + rr - 1, g.c1 + cc - 1);
    },
    OFFSET: function (ref, rows, cols, h, w) {
      if (!isRg(ref)) return ERR('#REF!');
      const g = ref.rg, dr = num(this.scalar(rows)), dc = num(this.scalar(cols));
      if (isErr(dr)) return dr; if (isErr(dc)) return dc;
      const H = h == null ? g.r2 - g.r1 + 1 : num(this.scalar(h)), W = w == null ? g.c2 - g.c1 + 1 : num(this.scalar(w));
      if (isErr(H)) return H; if (isErr(W)) return W; if (H < 1 || W < 1) return ERR('#REF!');
      return { rg: { t: g.t, r1: g.r1 + dr, c1: g.c1 + dc, r2: g.r1 + dr + H - 1, c2: g.c1 + dc + W - 1 } };
    },
    INDIRECT: { lazy: true, run: function (args, ctx) { return this.textRange(str(this.scalar(this.eval(args[0], ctx))), ctx.tab); } },
    TODAY: function () { const d = new Date(); return toSerial(d.getFullYear(), d.getMonth(), d.getDate()); },
    DATE: function (y, m, d) { return this.lift([y, m, d], function (a, b, c) { a = num(a); b = num(b); c = num(c); return isErr(a) ? a : isErr(b) ? b : isErr(c) ? c : DATE(a, b, c); }); },
    YEAR: function (v) { return this.lift([v], function (x) { x = num(x); return isErr(x) ? x : fromSerial(x).y; }); },
    MONTH: function (v) { return this.lift([v], function (x) { x = num(x); return isErr(x) ? x : fromSerial(x).m + 1; }); },
    EOMONTH: function (v, k) { return this.lift([v, k], function (x, n) { x = num(x); n = num(n); if (isErr(x)) return x; const d = fromSerial(x); return DATE(d.y, d.m + 1 + n + 1, 0); }); },
    // EDATE keeps the day, or the month's last day when the new month is shorter (31 Jan + 1 month = 28 Feb).
    EDATE: function (v, k) { return this.lift([v, k], function (x, n) { x = num(x); n = num(n); if (isErr(x)) return x; const d = fromSerial(x), end = fromSerial(DATE(d.y, d.m + 2 + Math.trunc(n), 0)).d; return DATE(d.y, d.m + 1 + Math.trunc(n), Math.min(d.d, end)); }); },
    TEXT: function (v, f) { return this.lift([v, f], function (x, y) { return isErr(x) ? x : textFmt(x, str(y)); }); }
  };
  // The rest of Google Sheets' functions (maths, statistics, text, logic, lookup, dates, finance): sheet-functions.js.
  install({ FN: FN, ERR: ERR, isErr: isErr, isArr: isArr, isRg: isRg, num: num, str: str, truthy: truthy, compare: compare, criterion: criterion, multi: multi,
            DATE: DATE, toSerial: toSerial, fromSerial: fromSerial, textFmt: textFmt, format: function (v, f) { return format(v, f); }, MONTHS: MONTHS });
  // __xludf.DUMMYFUNCTION("…") wraps formulas Excel can't hold (ARRAYFORMULA, LET…): run the text inside.
  FN.DUMMYFUNCTION = function (src) { const ctx = this._ctx || { tab: '', r: 0, c: 0, vars: {} }; return this.eval(this.ast(str(src)), ctx); };
  const evalBase = Workbook.prototype.eval;
  Workbook.prototype.eval = function (n, ctx) { if (n.k === 'fn' && n.name === 'DUMMYFUNCTION') this._ctx = ctx; return evalBase.call(this, n, ctx); };

  // Evaluate a formula as if written at (r, c) of tab, shifted by (dr, dc) — for colour rules over a range.
  Workbook.prototype.at = function (src, tab, dr, dc) { const v = this.eval(this.ast(src), { tab: tab, r: 0, c: 0, vars: {}, dr: dr, dc: dc }); return this.scalar(v); };

  // ---------- number formats ----------
  function indian(n) { const s = String(Math.round(Math.abs(n))), last = s.slice(-3), rest = s.slice(0, -3); return (n < 0 ? '-' : '') + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last : last); }
  function format(v, f) {
    if (v == null) return '';
    if (isErr(v)) return v.e;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v !== 'number') return String(v);
    f = f || 'General';
    if (f.indexOf('₹') >= 0) return '₹' + indian(v);
    if (/%/.test(f)) { const d = (/\.(0+)%/.exec(f) || ['', ''])[1].length; return (v * 100).toFixed(d) + '%'; }
    if (/[dmy]/i.test(f) && !/#|0/.test(f)) return textFmt(v, f.replace(/\\/g, ''));
    if (/#,##0\.00/.test(f)) return v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (/#,##0/.test(f)) return Math.round(v).toLocaleString('en-IN');
    if (f === '0') return String(Math.round(v));
    if (f === '0.00') return v.toFixed(2);
    return String(Math.round(v * 1e9) / 1e9);
  }

export const Sheet = { Workbook: Workbook, format: format, col2n: col2n, n2col: n2col, toSerial: toSerial, fromSerial: fromSerial, isErr: isErr, parse: parse, MONTHS: MONTHS };
