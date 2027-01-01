/*
 * Sumgrid puzzle engine, taken from the Sumgrid playtest build.
 * The same date always gives the same puzzle, and every puzzle has exactly one answer.
 * Changing the order of random calls here changes every daily puzzle.
 */
(function (root) {
  'use strict';

  var DAILY = { k: 4, ops: ['+', '-', '×', '÷'], min: 1, max: 9, maxResult: 99, blanks: 8 };
  var WEIGHT = { '+': 4, '-': 3, '×': 2, '÷': 1.4 };

  // ---------- seeded random numbers ----------

  function hashString(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    var a = hashString(seed);
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
  function pick(rng, list) { return list[Math.floor(rng() * list.length)]; }

  function shuffle(rng, list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ---------- arithmetic ----------

  /** × and ÷ before + and −. Returns null when a division is not exact. */
  function evaluate(vals, ops) {
    var terms = [vals[0]], addOps = [];
    for (var i = 0; i < ops.length; i++) {
      var v = vals[i + 1], last = terms.length - 1;
      if (ops[i] === '×') terms[last] *= v;
      else if (ops[i] === '÷') {
        if (v === 0 || terms[last] % v !== 0) return null;
        terms[last] /= v;
      } else { terms.push(v); addOps.push(ops[i]); }
    }
    return addOps.reduce(function (r, op, n) { return op === '+' ? r + terms[n + 1] : r - terms[n + 1]; }, terms[0]);
  }

  // ---------- solver, used to prove there is only one answer ----------

  function equations(k, rowOps, colOps) {
    var eqs = [], i, j, cells;
    for (i = 0; i < k; i++) { cells = []; for (j = 0; j < k; j++) cells.push([i, j]); eqs.push({ cells: cells, ops: rowOps[i] }); }
    for (j = 0; j < k; j++) { cells = []; for (i = 0; i < k; i++) cells.push([i, j]); eqs.push({ cells: cells, ops: colOps[j] }); }
    return eqs;
  }

  function holds(eq, g) {
    var vals = eq.cells.map(function (c) { return g[c[0]][c[1]]; });
    var lhs = evaluate(vals.slice(0, -1), eq.ops);
    return lhs !== null && lhs === vals[vals.length - 1];
  }

  /** Counts answers up to `limit`. Returns -1 if the search budget runs out. */
  function countSolutions(input, limit, budget) {
    limit = limit || 2; budget = budget || 400000;
    var k = input.k, g = input.grid.map(function (r) { return r.slice(); });
    var eqs = equations(k, input.rowOps, input.colOps), counts = new Map(), blanks = [];
    input.bank.forEach(function (v) { counts.set(v, (counts.get(v) || 0) + 1); });
    var distinct = Array.from(counts.keys()).sort(function (a, b) { return a - b; });
    var open = eqs.map(function (eq) { return eq.cells.filter(function (c) { return g[c[0]][c[1]] === null; }).length; });
    for (var i = 0; i < k; i++) for (var j = 0; j < k; j++) if (g[i][j] === null) blanks.push([i, j]);
    if (blanks.length !== input.bank.length) return 0;
    for (var e = 0; e < eqs.length; e++) if (open[e] === 0 && !holds(eqs[e], g)) return 0;

    var found = 0, nodes = 0, filled = blanks.map(function () { return false; });

    function fits(r, c) {
      return !(open[r] === 0 && !holds(eqs[r], g)) && !(open[k + c] === 0 && !holds(eqs[k + c], g));
    }

    function step(left) {
      if (found >= limit) return true;
      if (++nodes > budget) return false;
      if (left === 0) { found++; return true; }
      var best = -1, bestScore = Infinity;
      for (var n = 0; n < blanks.length; n++) {
        if (filled[n]) continue;
        var a = open[blanks[n][0]], b = open[k + blanks[n][1]], s = Math.min(a, b) * 10 + a + b;
        if (s < bestScore) { bestScore = s; best = n; }
      }
      var r = blanks[best][0], c = blanks[best][1], ok = true;
      filled[best] = true; open[r]--; open[k + c]--;
      for (var d = 0; d < distinct.length && ok && found < limit; d++) {
        var left2 = counts.get(distinct[d]);
        if (left2 === 0) continue;
        counts.set(distinct[d], left2 - 1);
        g[r][c] = distinct[d];
        if (fits(r, c)) ok = step(left - 1);
        counts.set(distinct[d], left2);
        g[r][c] = null;
      }
      filled[best] = false; open[r]++; open[k + c]++;
      return ok;
    }

    return step(blanks.length) ? found : -1;
  }

  // ---------- generator ----------

  function weightedOp(rng, ops) {
    var x = rng() * ops.reduce(function (s, o) { return s + WEIGHT[o]; }, 0);
    for (var i = 0; i < ops.length; i++) { x -= WEIGHT[ops[i]]; if (x <= 0) return ops[i]; }
    return ops[ops.length - 1];
  }

  function opsForLine(rng, vals, cfg) {
    for (var t = 0; t < 60; t++) {
      var ops = [];
      for (var i = 0; i < vals.length - 1; i++) ops.push(weightedOp(rng, cfg.ops));
      var r = evaluate(vals, ops);
      if (r !== null && r >= 0 && r <= cfg.maxResult) return { ops: ops, result: r };
    }
    return null;
  }

  /** Every operator combination for a line, grouped by the result it gives. */
  function allResults(vals, cfg, limit) {
    var out = new Map(), n = vals.length - 1, total = Math.pow(cfg.ops.length, n);
    for (var code = 0; code < total; code++) {
      var ops = [], c = code;
      for (var i = 0; i < n; i++) { ops.push(cfg.ops[c % cfg.ops.length]); c = Math.floor(c / cfg.ops.length); }
      var r = evaluate(vals, ops);
      if (r === null || r < 0 || r > limit) continue;
      if (!out.has(r)) out.set(r, []);
      out.get(r).push(ops);
    }
    return out;
  }

  function buildSolution(rng, cfg) {
    var k = cfg.k, m = k - 1;
    for (var attempt = 0; attempt < 400; attempt++) {
      var numbers = [], rowOps = new Array(k), colOps = new Array(k), ok = true, i, j, line;
      for (i = 0; i < k; i++) numbers.push(new Array(k).fill(0));
      for (i = 0; i < m; i++) for (j = 0; j < m; j++) numbers[i][j] = randInt(rng, cfg.min, cfg.max);
      for (i = 0; i < m && ok; i++) {
        line = opsForLine(rng, numbers[i].slice(0, m), cfg);
        if (line) { rowOps[i] = line.ops; numbers[i][m] = line.result; } else ok = false;
      }
      for (j = 0; j < m && ok; j++) {
        line = opsForLine(rng, numbers.slice(0, m).map(function (r) { return r[j]; }), cfg);
        if (line) { colOps[j] = line.ops; numbers[m][j] = line.result; } else ok = false;
      }
      if (!ok) continue;
      // The results row and the results column must meet at the same corner value.
      var a = allResults(numbers[m].slice(0, m), cfg, cfg.maxResult * 3);
      var b = allResults(numbers.slice(0, m).map(function (r) { return r[m]; }), cfg, cfg.maxResult * 3);
      var shared = Array.from(a.keys()).filter(function (v) { return b.has(v); });
      if (!shared.length) continue;
      var corner = pick(rng, shared);
      rowOps[m] = pick(rng, a.get(corner));
      colOps[m] = pick(rng, b.get(corner));
      numbers[m][m] = corner;
      return { numbers: numbers, rowOps: rowOps, colOps: colOps };
    }
    return null;
  }

  function chooseBlanks(rng, cfg, sol) {
    var k = cfg.k, cells = [];
    for (var i = 0; i < k; i++) for (var j = 0; j < k; j++) cells.push([i, j]);
    for (var attempt = 0; attempt < 30; attempt++) {
      var picked = shuffle(rng, cells).slice(0, cfg.blanks);
      var blanks = sol.numbers.map(function (row) { return row.map(function () { return false; }); });
      picked.forEach(function (c) { blanks[c[0]][c[1]] = true; });
      var bank = picked.map(function (c) { return sol.numbers[c[0]][c[1]]; });
      // A number may appear at most twice among the answers.
      if (bank.some(function (v) { return bank.filter(function (x) { return x === v; }).length > 2; })) continue;
      var grid = sol.numbers.map(function (row, r) { return row.map(function (v, c) { return blanks[r][c] ? null : v; }); });
      if (countSolutions({ k: k, grid: grid, rowOps: sol.rowOps, colOps: sol.colOps, bank: bank }) === 1) return blanks;
    }
    return null;
  }

  /** The puzzle for one date, written YYYY-MM-DD. */
  function dailyPuzzle(date) {
    var rng = makeRng('medium:daily-' + date);
    for (var attempt = 0; attempt < 200; attempt++) {
      var sol = buildSolution(rng, DAILY);
      var blanks = sol && chooseBlanks(rng, DAILY, sol);
      if (!blanks) continue;
      var bank = [];
      sol.numbers.forEach(function (row, i) { row.forEach(function (v, j) { if (blanks[i][j]) bank.push(v); }); });
      bank.sort(function (a, b) { return a - b; });
      return { date: date, k: DAILY.k, numbers: sol.numbers, rowOps: sol.rowOps, colOps: sol.colOps, blanks: blanks, bank: bank };
    }
    throw new Error('Could not build a puzzle for ' + date);
  }

  /** Local calendar date as YYYY-MM-DD. */
  function dateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // ---------- game rules: every move returns a new state ----------

  function grid(k, value) { return Array.from({ length: k }, function () { return new Array(k).fill(value); }); }
  function copy(g) { return g.map(function (r) { return r.slice(); }); }

  function blankCells(p) {
    var out = [];
    p.blanks.forEach(function (row, i) { row.forEach(function (b, j) { if (b) out.push([i, j]); }); });
    return out;
  }

  function newGame(puzzle, hints) {
    return {
      puzzle: puzzle, placed: grid(puzzle.k, null), locked: grid(puzzle.k, false),
      used: puzzle.bank.map(function () { return false; }),
      selected: blankCells(puzzle)[0], history: [], hintsLeft: hints, hintsUsed: 0, mistakes: 0, solved: false
    };
  }

  function valueAt(s, r, c) {
    if (!s.puzzle.blanks[r][c]) return s.puzzle.numbers[r][c];
    return s.placed[r][c] === null ? null : s.puzzle.bank[s.placed[r][c]];
  }

  function isWrong(s, r, c) {
    var v = valueAt(s, r, c);
    return v !== null && v !== s.puzzle.numbers[r][c];
  }

  /** 'open', 'ok' or 'bad' for the 4 rows, then the 4 columns. */
  function lineStates(s) {
    return equations(s.puzzle.k, s.puzzle.rowOps, s.puzzle.colOps).map(function (eq) {
      var vals = eq.cells.map(function (c) { return valueAt(s, c[0], c[1]); });
      if (vals.indexOf(null) >= 0) return 'open';
      if (evaluate(vals.slice(0, -1), eq.ops) !== vals[vals.length - 1]) return 'bad';
      return eq.cells.some(function (c) { return isWrong(s, c[0], c[1]); }) ? 'open' : 'ok';
    });
  }

  function nextEmpty(s, from) {
    var list = blankCells(s.puzzle);
    var start = list.findIndex(function (c) { return c[0] === from[0] && c[1] === from[1]; });
    for (var n = 1; n <= list.length; n++) {
      var c = list[(start + n) % list.length];
      if (s.placed[c[0]][c[1]] === null) return c;
    }
    return null;
  }

  function change(s, patch) { return Object.assign({}, s, patch); }

  // Hints lock their box, so the locks are part of what undo puts back.
  function remember(s) { return s.history.concat([{ placed: s.placed, used: s.used, locked: s.locked }]); }

  function finish(s) {
    var solved = blankCells(s.puzzle).every(function (c) { return s.placed[c[0]][c[1]] !== null && !isWrong(s, c[0], c[1]); });
    return solved ? change(s, { solved: true, selected: null }) : s;
  }

  function select(s, cell) {
    if (s.solved || !s.puzzle.blanks[cell[0]][cell[1]] || s.locked[cell[0]][cell[1]]) return s;
    return change(s, { selected: cell });
  }

  function place(s, value) {
    if (s.solved || !s.selected) return s;
    var r = s.selected[0], c = s.selected[1];
    if (s.locked[r][c] || valueAt(s, r, c) === value) return s;
    var tile = s.puzzle.bank.findIndex(function (v, i) { return v === value && !s.used[i]; });
    if (tile < 0) return s;
    var placed = copy(s.placed), used = s.used.slice(), wrong = value !== s.puzzle.numbers[r][c];
    if (placed[r][c] !== null) used[placed[r][c]] = false;
    placed[r][c] = tile; used[tile] = true;
    var next = change(s, { placed: placed, used: used, history: remember(s), mistakes: s.mistakes + (wrong ? 1 : 0) });
    if (!wrong) next.selected = nextEmpty(next, s.selected) || s.selected;
    return finish(next);
  }

  function erase(s) {
    if (s.solved || !s.selected) return s;
    var r = s.selected[0], c = s.selected[1], tile = s.placed[r][c];
    if (tile === null || s.locked[r][c]) return s;
    var placed = copy(s.placed), used = s.used.slice();
    placed[r][c] = null; used[tile] = false;
    return change(s, { placed: placed, used: used, history: remember(s) });
  }

  function undo(s) {
    if (s.solved || !s.history.length) return s;
    var prev = s.history[s.history.length - 1];
    return change(s, { placed: prev.placed, used: prev.used, locked: prev.locked, history: s.history.slice(0, -1), selected: s.selected || blankCells(s.puzzle)[0] });
  }

  function hint(s) {
    if (s.solved || s.hintsLeft <= 0) return s;
    var open = blankCells(s.puzzle).filter(function (c) { return s.placed[c[0]][c[1]] === null || isWrong(s, c[0], c[1]); });
    if (!open.length) return s;
    var target = open.find(function (c) { return s.selected && c[0] === s.selected[0] && c[1] === s.selected[1]; }) || open[0];
    var r = target[0], c = target[1], want = s.puzzle.numbers[r][c], bank = s.puzzle.bank;
    var placed = copy(s.placed), used = s.used.slice(), locked = copy(s.locked);
    if (placed[r][c] !== null) { used[placed[r][c]] = false; placed[r][c] = null; }
    var tile = bank.findIndex(function (v, i) { return v === want && !used[i]; });
    if (tile < 0) {
      // The right number is sitting in a wrong box, so take it back from there.
      var from = open.find(function (o) { return placed[o[0]][o[1]] !== null && bank[placed[o[0]][o[1]]] === want; });
      tile = placed[from[0]][from[1]];
      placed[from[0]][from[1]] = null;
    }
    placed[r][c] = tile; used[tile] = true; locked[r][c] = true;
    var next = change(s, { placed: placed, used: used, locked: locked, history: remember(s), hintsLeft: s.hintsLeft - 1, hintsUsed: s.hintsUsed + 1 });
    next.selected = nextEmpty(next, target) || open.find(function (o) { return isWrong(next, o[0], o[1]); }) || null;
    return finish(next);
  }

  root.Sumgrid = {
    dailyPuzzle: dailyPuzzle, dateKey: dateKey, evaluate: evaluate, blankCells: blankCells, newGame: newGame,
    valueAt: valueAt, isWrong: isWrong, lineStates: lineStates, select: select, place: place, erase: erase, undo: undo, hint: hint
  };
})(typeof window === 'undefined' ? globalThis : window);
