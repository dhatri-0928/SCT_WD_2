'use strict';

/* ═══════════════════════════════════════════════════════
   █  STATE
═══════════════════════════════════════════════════════ */
let display    = '0';     // String shown in main display
let prevVal    = null;    // First operand (number | null)
let pendingOp  = null;    // Queued operator string | null
let waitNext   = false;   // Next digit press starts a fresh number
let justCalc   = false;   // We just hit = and showed a result
let isErr      = false;   // Error state
let expr       = '';      // Content of the top expression line

let history    = [];      // [{ expr, result, ts }, ...] newest first

const MAX_DIGITS  = 12;   // Hard cap on input length
const MAX_HISTORY = 50;   // Cap stored history entries
const HISTORY_KEY = 'calc_history_v1';

/* ═══════════════════════════════════════════════════════
   █  DOM REFS
═══════════════════════════════════════════════════════ */
const displayEl = document.getElementById('display');
const valueEl   = document.getElementById('valueNum');
const exprEl    = document.getElementById('exprLine');
const acBtn     = document.getElementById('btnAC');
const delBtn    = document.getElementById('delBtn');

const historyToggle  = document.getElementById('historyToggle');
const historyBadge   = document.getElementById('historyBadge');
const historyOverlay = document.getElementById('historyOverlay');
const historyPanel   = document.getElementById('historyPanel');
const historyList    = document.getElementById('historyList');
const historyEmpty   = document.getElementById('historyEmpty');
const historyClear   = document.getElementById('historyClear');
const historyClose   = document.getElementById('historyClose');

/* ═══════════════════════════════════════════════════════
   █  CORE ARITHMETIC
   Returns null for division-by-zero (triggers error).
═══════════════════════════════════════════════════════ */
function compute(a, b, op) {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? null : a / b;
    default:  return b;
  }
}

/* ═══════════════════════════════════════════════════════
   █  FORMATTING HELPERS
═══════════════════════════════════════════════════════ */
/** Format a numeric result into a clean string for display */
function fmtResult(n) {
  if (!isFinite(n)) return 'Error';
  // Clamp floating-point noise (e.g. 0.1+0.2 → 0.3)
  let clean = parseFloat(n.toPrecision(10));
  let s = clean.toString();
  // Too long for display → scientific notation
  if (s.replace(/[-.]/, '').length > MAX_DIGITS) {
    s = clean.toExponential(4);
  }
  return s;
}

/** Operator symbol for display */
function opSym(op) {
  return { '+': '+', '-': '−', '*': '×', '/': '÷' }[op] ?? op;
}

/** Adjust font size to prevent overflow */
function fitFont(len) {
  if (len <= 9)  return '3.2rem';
  if (len <= 11) return '2.3rem';
  return '1.7rem';
}

/* ═══════════════════════════════════════════════════════
   █  DISPLAY UPDATE  (the single source of truth render)
═══════════════════════════════════════════════════════ */
function render() {
  valueEl.textContent      = display;
  valueEl.style.fontSize   = fitFont(display.length);
  exprEl.textContent       = expr;
  acBtn.textContent        = (display !== '0' || expr) ? 'C' : 'AC';
  displayEl.classList.toggle('is-err', isErr);
}

/** Momentarily add a class → triggers CSS animation → auto-removes */
function pulse(cls, ms = 380) {
  displayEl.classList.remove(cls);
  void displayEl.offsetWidth; // force reflow so animation restarts
  displayEl.classList.add(cls);
  setTimeout(() => displayEl.classList.remove(cls), ms);
}

/* ═══════════════════════════════════════════════════════
   █  OPERATOR BUTTON HIGHLIGHT
   The active (pending) operator button turns solid green.
═══════════════════════════════════════════════════════ */
function hilightOp(op) {
  document.querySelectorAll('.btn-op').forEach(b => {
    b.classList.toggle('is-active', b.dataset.val === op);
  });
}

/* ═══════════════════════════════════════════════════════
   █  INPUT HANDLERS
═══════════════════════════════════════════════════════ */

/** Digit (0–9) */
function onDigit(d) {
  if (isErr) return;

  if (waitNext || justCalc) {
    // Start fresh number after operator-press or after "="
    display  = d === '0' ? '0' : d;
    waitNext = false;
    if (justCalc) { expr = ''; justCalc = false; }
  } else {
    if (display === '0' && d !== '0') {
      display = d;           // Replace bare "0"
    } else if (display === '0' && d === '0') {
      return;                // Prevent "000"
    } else if (display.replace(/\D/g, '').length >= MAX_DIGITS) {
      return;                // Hard cap
    } else {
      display += d;
    }
  }
  render();
}

/** Decimal point */
function onDot() {
  if (isErr) return;

  if (waitNext || justCalc) {
    display  = '0.';
    waitNext = false;
    if (justCalc) { expr = ''; justCalc = false; }
  } else if (!display.includes('.')) {
    display += '.';
  }
  render();
}

/** Operator (+, −, ×, ÷) */
function onOperator(op) {
  if (isErr) return;

  // Edge case: user changes operator before entering a second number
  if (waitNext) {
    pendingOp = op;
    expr      = fmtResult(prevVal) + ' ' + opSym(op);
    hilightOp(op);
    render();
    return;
  }

  const cur = parseFloat(display);

  if (prevVal !== null) {
    // Chain: evaluate previous pair first
    const res = compute(prevVal, cur, pendingOp);
    if (res === null) { onError('Div by Zero'); return; }
    const s = fmtResult(res);
    display  = s;
    prevVal  = res;
    expr     = s + ' ' + opSym(op);
  } else {
    // First operator press (or after a just-calculated result)
    prevVal  = cur;
    expr     = fmtResult(cur) + ' ' + opSym(op);
  }

  pendingOp = op;
  waitNext  = true;
  justCalc  = false;
  hilightOp(op);
  render();
}

/** Equals — evaluate the pending expression */
function onEquals() {
  if (isErr || pendingOp === null || prevVal === null || waitNext) return;

  const second    = parseFloat(display);
  const exprPlain = expr + ' ' + display;      // e.g. "12 + 8"   (stored in history)
  const fullExpr  = exprPlain + ' =';          // e.g. "12 + 8 =" (shown on display)
  const result    = compute(prevVal, second, pendingOp);

  if (result === null) { onError('Div by Zero'); return; }

  const resultStr = fmtResult(result);

  addHistoryEntry(exprPlain, resultStr);

  display   = resultStr;
  expr      = fullExpr;
  prevVal   = null;
  pendingOp = null;
  waitNext  = false;
  justCalc  = true;
  hilightOp(null);
  pulse('result-flash', 300);
  render();
}

/** All-Clear / Clear-Entry (AC ↔ C) */
function onClear() {
  // If already at zero with no context, do full reset
  const alreadyZero = display === '0' && !isErr;

  if (!alreadyZero) {
    // C: clear current entry
    display  = '0';
    isErr    = false;
    waitNext = false;
    // If no operator is queued, also reset expression
    if (!pendingOp) { expr = ''; prevVal = null; }
  } else {
    // AC: total reset
    display   = '0';
    prevVal   = null;
    pendingOp = null;
    expr      = '';
    waitNext  = false;
    justCalc  = false;
    isErr     = false;
    hilightOp(null);
  }
  render();
}

/** Toggle sign (+/−) */
function onSign() {
  if (isErr || display === '0') return;
  display = display.startsWith('-') ? display.slice(1) : '-' + display;
  render();
}

/** Percentage */
function onPercent() {
  if (isErr) return;
  const val = parseFloat(display);
  // If a first operand is staged: treat as "x% of prevVal"
  const result = (prevVal !== null && pendingOp)
    ? (prevVal * val) / 100
    : val / 100;
  display  = fmtResult(result);
  justCalc = false;
  render();
}

/** Delete last digit */
function onDelete() {
  if (isErr)    { onClear(); return; }
  if (waitNext || justCalc) return; // Nothing to delete after operator/result

  if (display.length > 1) {
    display = display.slice(0, -1);
    if (display === '-') display = '0'; // Stranded minus → zero
  } else {
    display = '0';
  }
  render();
}

/** Error state */
function onError(msg) {
  display   = msg;
  expr      = '';
  isErr     = true;
  prevVal   = null;
  pendingOp = null;
  waitNext  = false;
  justCalc  = false;
  hilightOp(null);
  render();
  pulse('shake', 400);
}

/* ═══════════════════════════════════════════════════════
   █  EVENT LISTENERS — Button Grid (click / touch)
   Uses event delegation on the grid container for performance.
═══════════════════════════════════════════════════════ */
document.querySelector('.btn-grid').addEventListener('click', e => {
  const btn = e.target.closest('.btn');
  if (!btn) return;

  const { act, val } = btn.dataset;
  dispatch(act, val);
});

delBtn.addEventListener('click', onDelete);

/* Dispatch helper — shared by click and keyboard */
function dispatch(act, val) {
  switch (act) {
    case 'dig':   onDigit(val);    break;
    case 'dot':   onDot();         break;
    case 'op':    onOperator(val); break;
    case 'eq':    onEquals();      break;
    case 'clear': onClear();       break;
    case 'sign':  onSign();        break;
    case 'pct':   onPercent();     break;
  }
}

/* ═══════════════════════════════════════════════════════
   █  HISTORY — persistence, rendering, interactions
   Stored in localStorage so past calculations survive a
   page refresh (this is a standalone downloaded file, not
   a hosted session, so local persistence is appropriate).
═══════════════════════════════════════════════════════ */

/** Load saved history from localStorage (fails safely) */
function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    history = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(history)) history = [];
  } catch (e) {
    history = []; // Corrupt or inaccessible storage → start fresh
  }
}

/** Persist current history array to localStorage */
function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (e) {
    // Storage full or unavailable (e.g. private browsing) — fail silently
  }
}

/** Escape text before injecting into innerHTML */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Add a new entry to the top of history after a successful "=" */
function addHistoryEntry(exprText, resultText) {
  history.unshift({ expr: exprText, result: resultText, ts: Date.now() });
  if (history.length > MAX_HISTORY) history.length = MAX_HISTORY;
  saveHistory();
  renderHistory();
}

/** Wipe all history entries */
function clearAllHistory() {
  if (history.length === 0) return;
  history = [];
  saveHistory();
  renderHistory();
}

/** Remove a single history entry by index */
function removeHistoryEntry(idx) {
  history.splice(idx, 1);
  saveHistory();
  renderHistory();
}

/** Rebuild the badge count + list markup from current state */
function renderHistory() {
  const count = history.length;

  historyBadge.hidden = count === 0;
  historyBadge.textContent = count > 99 ? '99+' : String(count);
  historyClear.disabled = count === 0;
  historyEmpty.classList.toggle('show', count === 0);

  if (count === 0) {
    historyList.innerHTML = '';
    return;
  }

  historyList.innerHTML = history.map((h, i) => `
    <div class="hist-item" data-idx="${i}" style="animation-delay:${Math.min(i, 8) * 0.03}s" role="button" tabindex="0" aria-label="Reuse result ${escapeHtml(h.result)}">
      <div class="hist-text">
        <div class="hist-expr">${escapeHtml(h.expr)}</div>
        <div class="hist-result">= ${escapeHtml(h.result)}</div>
      </div>
      <button class="hist-del" data-idx="${i}" aria-label="Delete this entry" title="Delete">✕</button>
    </div>
  `).join('');
}

/** Open the history side panel */
function openHistory() {
  historyOverlay.classList.add('open');
  historyPanel.classList.add('open');
  historyPanel.setAttribute('aria-hidden', 'false');
}

/** Close the history side panel */
function closeHistory() {
  historyOverlay.classList.remove('open');
  historyPanel.classList.remove('open');
  historyPanel.setAttribute('aria-hidden', 'true');
}

function isHistoryOpen() {
  return historyPanel.classList.contains('open');
}

/** Load a past result back into the live display (tap-to-reuse) */
function reuseHistoryResult(idx) {
  const h = history[idx];
  if (!h) return;

  display   = h.result;
  expr      = '';
  prevVal   = null;
  pendingOp = null;
  waitNext  = false;
  justCalc  = true;
  isErr     = false;
  hilightOp(null);
  pulse('result-flash', 280);
  render();
  closeHistory();
}

/* ── History event wiring ── */
historyToggle.addEventListener('click', () => isHistoryOpen() ? closeHistory() : openHistory());
historyOverlay.addEventListener('click', closeHistory);
historyClose.addEventListener('click', closeHistory);
historyClear.addEventListener('click', clearAllHistory);

/* Event delegation: clicking an entry reuses it, clicking ✕ deletes it */
historyList.addEventListener('click', e => {
  const delBtn2 = e.target.closest('.hist-del');
  if (delBtn2) {
    e.stopPropagation();
    removeHistoryEntry(Number(delBtn2.dataset.idx));
    return;
  }
  const item = e.target.closest('.hist-item');
  if (item) reuseHistoryResult(Number(item.dataset.idx));
});

/* Keyboard accessibility: Enter/Space activates a focused history row */
historyList.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const item = e.target.closest('.hist-item');
  if (!item) return;
  e.preventDefault();
  reuseHistoryResult(Number(item.dataset.idx));
});

/* ═══════════════════════════════════════════════════════
   █  EVENT LISTENERS — Keyboard
   Maps physical keys → calculator actions + visual flash.
═══════════════════════════════════════════════════════ */
const KEYMAP = {
  '0': ['dig', '0'],  '1': ['dig', '1'],  '2': ['dig', '2'],
  '3': ['dig', '3'],  '4': ['dig', '4'],  '5': ['dig', '5'],
  '6': ['dig', '6'],  '7': ['dig', '7'],  '8': ['dig', '8'],
  '9': ['dig', '9'],
  '.':       ['dot', null],
  ',':       ['dot', null],       // Some keyboards use comma for decimal
  '+':       ['op',  '+'],
  '-':       ['op',  '-'],
  '*':       ['op',  '*'],
  'x':       ['op',  '*'],        // Convenience: x key = multiply
  'X':       ['op',  '*'],
  '/':       ['op',  '/'],
  'Enter':   ['eq',  null],
  '=':       ['eq',  null],
  'Escape':  ['clear', null],
  '%':       ['pct', null],
  'n':       ['sign', null],      // n = negate
  'N':       ['sign', null],
};

/** Flash the on-screen button that corresponds to a key press */
function flashBtn(act, val) {
  let btn;
  if (act === 'dig') {
    btn = document.querySelector(`.btn[data-act="dig"][data-val="${val}"]`);
  } else if (act === 'op') {
    btn = document.querySelector(`.btn[data-act="op"][data-val="${val}"]`);
  } else {
    btn = document.querySelector(`.btn[data-act="${act}"]`);
  }
  if (!btn) return;
  btn.classList.add('kb-lit');
  setTimeout(() => btn.classList.remove('kb-lit'), 160);
}

document.addEventListener('keydown', e => {
  // Let browser shortcuts through
  if (e.ctrlKey || e.altKey || e.metaKey) return;

  // Escape closes the history panel first, if it's open
  if (e.key === 'Escape' && isHistoryOpen()) {
    e.preventDefault();
    closeHistory();
    return;
  }

  // 'h' toggles the history panel
  if ((e.key === 'h' || e.key === 'H') && !isHistoryOpen()) {
    e.preventDefault();
    openHistory();
    return;
  }

  if (e.key === 'Backspace') {
    e.preventDefault();
    delBtn.classList.add('kb-lit');
    setTimeout(() => delBtn.classList.remove('kb-lit'), 160);
    onDelete();
    return;
  }

  const mapping = KEYMAP[e.key];
  if (!mapping) return;
  e.preventDefault();

  const [act, val] = mapping;
  flashBtn(act, val);
  dispatch(act, val);
});

/* ═══════════════════════════════════════════════════════
   █  INIT
═══════════════════════════════════════════════════════ */
loadHistory();
renderHistory();
render();
