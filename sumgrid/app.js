(function () {
  'use strict';
  var S = window.Sumgrid;
  var SITE = 'https://twinlanternworks-bit.github.io/sumgrid/';
  var STORE = 'sumgrid-web-v1';
  var HINTS = 3;
  var OP_CLASS = { '+': 'add', '-': 'sub', '×': 'mul', '÷': 'div', '=': 'eq' };
  var OP_NAME = { '+': 'plus', '-': 'minus', '×': 'times', '÷': 'divided by', '=': 'equals' };

  var el = {};
  ['date', 'clock', 'play', 'left', 'correct', 'wrong', 'bar', 'board', 'tip', 'undo', 'erase', 'hint', 'hints', 'keys',
    'controls', 'result', 'result-title', 'result-stats', 'share', 'share-box', 'next', 'new-day'].forEach(function (id) { el[id] = document.getElementById(id); });

  var game, seconds, started, message, cells = {}, keys = [], typed = '', typedTimer = null;

  // ---------- saving: one record, for the current day only ----------

  function save() {
    // An untouched tab, or one left open from yesterday, must not overwrite today's progress.
    if (!started || game.puzzle.date !== S.dateKey(new Date())) return;
    try {
      localStorage.setItem(STORE, JSON.stringify({
        date: game.puzzle.date, placed: game.placed, used: game.used, locked: game.locked, hintsLeft: game.hintsLeft,
        hintsUsed: game.hintsUsed, mistakes: game.mistakes, solved: game.solved, seconds: seconds, started: started
      }));
    } catch (e) { /* private mode or storage full: the puzzle still works, it just isn't remembered */ }
  }

  function load(date) {
    try {
      var d = JSON.parse(localStorage.getItem(STORE));
      return d && d.date === date ? d : null;
    } catch (e) { return null; }
  }

  // ---------- text helpers ----------

  function clock(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function longDate() {
    var p = game.puzzle.date.split('-');
    return new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function statsText() {
    return (game.hintsUsed ? plural(game.hintsUsed, 'hint') : 'no hints') + ', ' + (game.mistakes ? plural(game.mistakes, 'mistake') : 'no mistakes');
  }

  // ---------- building the page once per puzzle ----------

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function buildBoard() {
    var p = game.puzzle, size = 2 * p.k - 1;
    el.board.textContent = ''; cells = {};
    for (var R = 0; R < size; R++) for (var C = 0; C < size; C++) {
      if (R % 2 && C % 2) { el.board.appendChild(make('span')); continue; }
      if (R % 2 || C % 2) {
        var at = (R % 2 ? R : C) >> 1;
        var sym = at === p.k - 2 ? '=' : R % 2 ? p.colOps[C / 2][at] : p.rowOps[R / 2][at];
        var op = make('span', 'op ' + OP_CLASS[sym], sym === '-' ? '−' : sym);
        op.setAttribute('role', 'img');
        op.setAttribute('aria-label', OP_NAME[sym]);
        el.board.appendChild(op);
        continue;
      }
      var i = R / 2, j = C / 2, blank = p.blanks[i][j];
      var tile = make(blank ? 'button' : 'span', 'tile');
      tile.style.setProperty('--d', (R + C) * 30 + 'ms');
      if (blank) { tile.type = 'button'; tile.addEventListener('click', onCell(i, j)); }
      cells[i + '-' + j] = tile;
      el.board.appendChild(tile);
    }
  }

  function onCell(i, j) { return function () { act(function (s) { return S.select(s, [i, j]); }); }; }

  function buildKeys() {
    el.keys.textContent = '';
    keys = game.puzzle.bank.filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (v) {
      var b = make('button', 'key', v), count = make('span', 'count');
      b.type = 'button';
      b.appendChild(count);
      b.addEventListener('click', function () { place(v); });
      el.keys.appendChild(b);
      return { value: v, button: b, count: count };
    });
  }

  // ---------- drawing the current state ----------

  function draw(popped) {
    var p = game.puzzle, k = p.k, lines = S.lineStates(game), sel = game.selected;
    Object.keys(cells).forEach(function (id) {
      var i = +id[0], j = +id[2], v = S.valueAt(game, i, j), t = cells[id], blank = p.blanks[i][j];
      var ends = [j === k - 1 ? lines[i] : 'open', i === k - 1 ? lines[k + j] : 'open'];
      var bad = ends.indexOf('bad') >= 0, ok = !bad && ends.indexOf('ok') >= 0;
      var isSel = !!sel && sel[0] === i && sel[1] === j, wrong = S.isWrong(game, i, j);
      var cls = ['tile', !blank ? 'given' : v === null ? 'empty' : wrong ? 'miss' : game.locked[i][j] ? 'mine hinted' : 'mine'];
      if (sel && (sel[0] === i || sel[1] === j)) cls.push('inline');
      if (isSel) cls.push('sel');
      if (ok) cls.push('ok');
      if (bad) cls.push('bad');
      if (popped === id) cls.push('pop');
      if (game.solved) cls.push('wave');
      t.className = cls.join(' ');
      t.textContent = v === null ? '' : v;
      if (blank) {
        t.disabled = game.solved;
        t.setAttribute('aria-pressed', String(isSel));
        t.setAttribute('aria-label', 'Row ' + (i + 1) + ', column ' + (j + 1) + ', ' + (v === null ? 'empty' : v + (wrong ? ', does not fit' : game.locked[i][j] ? ', from a hint' : '')));
      }
    });

    var blanks = S.blankCells(p), filled = blanks.filter(function (c) { return game.placed[c[0]][c[1]] !== null; }).length;
    var right = lines.filter(function (x) { return x === 'ok'; }).length, off = lines.filter(function (x) { return x === 'bad'; }).length;
    var left = blanks.length - filled;
    el.left.textContent = left ? (left === 1 ? '1 box left' : left + ' boxes left') : 'All boxes filled';
    el.correct.textContent = right + ' of ' + lines.length + ' lines correct';
    el.wrong.hidden = !off;
    el.wrong.textContent = off + ' to check';
    el.bar.style.transform = 'scaleX(' + filled / blanks.length + ')';

    keys.forEach(function (key) {
      var n = p.bank.filter(function (v, t) { return v === key.value && !game.used[t]; }).length;
      key.button.disabled = n === 0;
      key.count.textContent = n > 1 ? '×' + n : '';
      key.button.setAttribute('aria-label', n ? 'Place ' + key.value + (n > 1 ? ', ' + n + ' left' : '') : key.value + ', all used');
    });
    el.undo.disabled = !game.history.length;
    el.erase.disabled = !sel || game.placed[sel[0]][sel[1]] === null;
    el.hint.disabled = game.hintsLeft === 0;
    el.hints.textContent = game.hintsLeft;
    el.hint.setAttribute('aria-label', 'Hint, ' + game.hintsLeft + ' left');
    el.clock.textContent = clock(seconds);

    var tip = message || (started ? '' : 'Fill the boxes so every row and column is correct. × and ÷ go before + and −.');
    if (el.tip.textContent !== tip) el.tip.textContent = tip;
    el.tip.className = 'tip' + (message ? ' alert' : '');

    el.controls.hidden = game.solved;
    el.result.hidden = !game.solved;
    el.play.classList.toggle('done', game.solved);
    if (game.solved) {
      el['result-title'].textContent = 'Solved in ' + clock(seconds);
      var stats = statsText();
      el['result-stats'].textContent = stats[0].toUpperCase() + stats.slice(1) + '.';
      drawCountdown();
    }
  }

  function drawCountdown() {
    var now = new Date(), fresh = S.dateKey(now) !== game.puzzle.date;
    var mins = Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 60000);
    el.next.hidden = fresh;
    el['new-day'].hidden = !fresh;
    el.next.textContent = 'Next puzzle in ' + (mins >= 60 ? Math.floor(mins / 60) + 'h ' : '') + mins % 60 + 'm';
  }

  // ---------- moves ----------

  function act(move) {
    var before = game;
    game = move(game);
    if (game === before) return;
    started = true; message = '';
    var popped = null, at = before.selected;
    if (at && game.placed !== before.placed && game.placed[at[0]][at[1]] !== null && game.history.length > before.history.length) {
      popped = at.join('-');
      if (S.isWrong(game, at[0], at[1])) message = explain(at);
    }
    save();
    draw(popped);
    if (game.solved && !before.solved) el.result.focus({ preventScroll: false });
  }

  /** Says why a red number is wrong, including when its own line seems to work. */
  function explain(at) {
    var p = game.puzzle, v = S.valueAt(game, at[0], at[1]);
    var addsUp = [0, 1].some(function (isCol) {
      var vals = p.numbers.map(function (_, n) { return isCol ? S.valueAt(game, n, at[1]) : S.valueAt(game, at[0], n); });
      var ops = isCol ? p.colOps[at[1]] : p.rowOps[at[0]];
      return vals.indexOf(null) < 0 && S.evaluate(vals.slice(0, -1), ops) === vals[vals.length - 1];
    });
    return addsUp ? 'That line works, but ' + v + ' is needed in another box. Try a different number.' : v + ' doesn’t fit here. Try another number.';
  }

  function place(v) { act(function (s) { return S.place(s, v); }); }

  // ---------- keyboard: type a number, arrows to move, Backspace to erase ----------

  function commitTyped() {
    clearTimeout(typedTimer);
    var v = +typed;
    typed = '';
    place(v);
  }

  function typeDigit(d) {
    clearTimeout(typedTimer);
    var open = keys.filter(function (k) { return !k.button.disabled; }).map(function (k) { return String(k.value); });
    var starts = function (t) { return open.filter(function (v) { return v.indexOf(t) === 0; }); };
    typed = starts(typed + d).length ? typed + d : d;
    var match = starts(typed);
    if (!match.length) typed = '';
    else if (match.length === 1 && match[0] === typed) commitTyped();
    else if (match.indexOf(typed) >= 0) typedTimer = setTimeout(commitTyped, 700);
  }

  function moveSelection(dr, dc) {
    var from = game.selected;
    var best = S.blankCells(game.puzzle).filter(function (c) {
      return !game.locked[c[0]][c[1]] && (dr ? (c[0] - from[0]) * dr > 0 : (c[1] - from[1]) * dc > 0);
    }).sort(function (a, b) {
      var far = function (c) { return dr ? Math.abs(c[0] - from[0]) + 3 * Math.abs(c[1] - from[1]) : Math.abs(c[1] - from[1]) + 3 * Math.abs(c[0] - from[0]); };
      return far(a) - far(b);
    })[0];
    if (!best) return;
    act(function (s) { return S.select(s, best); });
    cells[best.join('-')].focus();
  }

  document.addEventListener('keydown', function (e) {
    if (game.solved) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); act(S.undo); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (/^[0-9]$/.test(e.key)) typeDigit(e.key);
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); act(S.erase); }
    else if (arrows[e.key] && game.selected && el.board.contains(document.activeElement)) { e.preventDefault(); moveSelection(arrows[e.key][0], arrows[e.key][1]); }
  });

  // ---------- sharing ----------

  function shareText() {
    return 'Sumgrid daily math crossword, ' + longDate().split(' ').slice(1).join(' ') + '\nSolved in ' + clock(seconds) + ', ' + statsText() +
      '\n' + (location.protocol === 'https:' ? location.origin + location.pathname : SITE);
  }

  function share() {
    var text = shareText();
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      navigator.share({ text: text }).catch(function (e) { if (e.name !== 'AbortError') copyText(text); });
    } else copyText(text);
  }

  function copyText(text) {
    var done = function () {
      el.share.textContent = 'Copied, ready to paste';
      setTimeout(function () { el.share.textContent = 'Share my result'; }, 2500);
    };
    var byHand = function () {
      el['share-box'].hidden = false;
      el['share-box'].value = text;
      el['share-box'].select();
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, byHand); else byHand();
  }

  // ---------- start ----------

  function open(date) {
    var saved = load(date);
    game = S.newGame(S.dailyPuzzle(date), HINTS);
    seconds = 0; started = false; message = '';
    if (saved) {
      ['placed', 'used', 'locked', 'hintsLeft', 'hintsUsed', 'mistakes', 'solved'].forEach(function (key) { game[key] = saved[key]; });
      seconds = saved.seconds; started = saved.started;
      game.selected = game.solved ? null : S.blankCells(game.puzzle).find(function (c) { return game.placed[c[0]][c[1]] === null || S.isWrong(game, c[0], c[1]); });
    }
    el.date.textContent = longDate();
    buildBoard(); buildKeys(); draw();
  }

  el.undo.addEventListener('click', function () { act(S.undo); });
  el.erase.addEventListener('click', function () { act(S.erase); });
  el.hint.addEventListener('click', function () { act(S.hint); });
  el.share.addEventListener('click', share);
  el['new-day'].addEventListener('click', function () { open(S.dateKey(new Date())); scrollTo(0, 0); });
  addEventListener('pagehide', save);

  setInterval(function () {
    if (document.hidden) return;
    if (game.solved) { drawCountdown(); return; }
    if (!started) { var today = S.dateKey(new Date()); if (today !== game.puzzle.date) open(today); return; }
    seconds++;
    el.clock.textContent = clock(seconds);
    if (seconds % 5 === 0) save();
  }, 1000);

  open(S.dateKey(new Date()));
})();
