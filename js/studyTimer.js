// js/studyTimer.js

const TIMER_STORAGE_KEY = 'sc_study_timer_prefs';

let timerPrefs = loadTimerPrefs();
let perQuestionInterval = null;
let wholeSessionInterval = null;
let wholeRemainingSec = 0;
let wholeTotalSec = 0;
let perQRemainingMs = 0;
let perQTotalMs = 0;
let activeCallbacks = {
  onQuestionTimeout: null,
  onWholeTimeout: null
};

function loadTimerPrefs() {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        perQuestionSec: Math.max(0, Number(parsed.perQuestionSec) || 0),
        wholeSessionMin: Math.max(0, Number(parsed.wholeSessionMin) || 0),
        perQuestionAction: parsed.perQuestionAction === 'flip' ? 'flip' : 'wrong' // 'wrong' | 'flip'
      };
    }
  } catch {}
  return { perQuestionSec: 0, wholeSessionMin: 0, perQuestionAction: 'wrong' };
}

function saveTimerPrefs() {
  try {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timerPrefs));
  } catch {}
}

export function getTimerPrefs() {
  return { ...timerPrefs };
}

export function setPerQuestionTimer(seconds, action = timerPrefs.perQuestionAction) {
  timerPrefs.perQuestionSec = Math.max(0, Math.min(600, Math.floor(Number(seconds) || 0)));
  timerPrefs.perQuestionAction = action === 'flip' ? 'flip' : 'wrong';
  saveTimerPrefs();
}

export function setWholeSessionTimer(minutes) {
  timerPrefs.wholeSessionMin = Math.max(0, Math.min(180, Math.floor(Number(minutes) || 0)));
  saveTimerPrefs();
}

export function stopAllStudyTimers() {
  if (perQuestionInterval) {
    clearInterval(perQuestionInterval);
    perQuestionInterval = null;
  }
  if (wholeSessionInterval) {
    clearInterval(wholeSessionInterval);
    wholeSessionInterval = null;
  }
  const wholeBadge = document.getElementById('study-whole-timer-badge');
  if (wholeBadge) wholeBadge.classList.add('hidden');
  const qBarWrap = document.getElementById('study-question-timer-wrap');
  if (qBarWrap) qBarWrap.classList.add('hidden');
}

export function stopQuestionTimerOnly() {
  if (perQuestionInterval) {
    clearInterval(perQuestionInterval);
    perQuestionInterval = null;
  }
}

function formatMMSS(totalSec) {
  const s = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function ensureHeaderTimerSlot() {
  const progressEl = document.getElementById('study-progress');
  if (!progressEl || !progressEl.parentElement) return null;

  let badge = document.getElementById('study-whole-timer-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'study-whole-timer-badge';
    badge.className = 'hidden ml-2 inline-flex items-center gap-1 text-xs font-mono font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 tabular-nums';
    progressEl.parentElement.appendChild(badge);
  }
  return badge;
}

/**
 * セッション全体のタイマーを開始する（設定が0なら何もしない）
 */
export function startWholeSessionTimer({ onWholeTimeout } = {}) {
  if (wholeSessionInterval) {
    clearInterval(wholeSessionInterval);
    wholeSessionInterval = null;
  }
  activeCallbacks.onWholeTimeout = onWholeTimeout || null;

  const badge = ensureHeaderTimerSlot();
  if (!timerPrefs.wholeSessionMin || timerPrefs.wholeSessionMin <= 0) {
    if (badge) badge.classList.add('hidden');
    return;
  }

  wholeTotalSec = timerPrefs.wholeSessionMin * 60;
  wholeRemainingSec = wholeTotalSec;

  const updateBadge = () => {
    if (!badge) return;
    badge.classList.remove('hidden');
    badge.textContent = `⏱ ${formatMMSS(wholeRemainingSec)}`;
    if (wholeRemainingSec <= 15) {
      badge.className = 'ml-2 inline-flex items-center gap-1 text-xs font-mono font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-300 animate-pulse tabular-nums';
    } else if (wholeRemainingSec <= 60) {
      badge.className = 'ml-2 inline-flex items-center gap-1 text-xs font-mono font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 tabular-nums';
    } else {
      badge.className = 'ml-2 inline-flex items-center gap-1 text-xs font-mono font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 tabular-nums';
    }
  };

  updateBadge();
  wholeSessionInterval = setInterval(() => {
    wholeRemainingSec -= 1;
    updateBadge();
    if (wholeRemainingSec <= 0) {
      stopAllStudyTimers();
      if (typeof activeCallbacks.onWholeTimeout === 'function') {
        activeCallbacks.onWholeTimeout();
      }
    }
  }, 1000);
}

/**
 * 1問ごとのタイマーを開始する（カード上端に極細ゲージを描画）
 */
export function startPerQuestionTimer({ onQuestionTimeout } = {}) {
  stopQuestionTimerOnly();
  activeCallbacks.onQuestionTimeout = onQuestionTimeout || null;

  const barWrap = document.getElementById('study-question-timer-wrap');
  const barFill = document.getElementById('study-question-timer-fill');
  const labelEl = document.getElementById('study-question-timer-label');

  if (!timerPrefs.perQuestionSec || timerPrefs.perQuestionSec <= 0) {
    if (barWrap) barWrap.classList.add('hidden');
    return;
  }

  perQTotalMs = timerPrefs.perQuestionSec * 1000;
  perQRemainingMs = perQTotalMs;
  const startTime = performance.now();

  if (barWrap) barWrap.classList.remove('hidden');

  const tick = () => {
    const elapsed = performance.now() - startTime;
    perQRemainingMs = Math.max(0, perQTotalMs - elapsed);
    const ratio = perQTotalMs > 0 ? (perQRemainingMs / perQTotalMs) : 0;
    const secLeft = Math.ceil(perQRemainingMs / 1000);

    if (barFill) {
      barFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      if (secLeft <= 2) {
        barFill.className = 'h-full bg-rose-500 transition-colors duration-150';
      } else if (secLeft <= 4) {
        barFill.className = 'h-full bg-amber-500 transition-colors duration-150';
      } else {
        barFill.className = 'h-full bg-teal-500 transition-colors duration-150';
      }
    }
    if (labelEl) {
      labelEl.textContent = `${secLeft}s`;
      labelEl.className = secLeft <= 2
        ? 'text-[11px] font-mono font-extrabold text-rose-600 tabular-nums'
        : secLeft <= 4
          ? 'text-[11px] font-mono font-extrabold text-amber-600 tabular-nums'
          : 'text-[11px] font-mono font-bold text-teal-700 tabular-nums';
    }

    if (perQRemainingMs <= 0) {
      stopQuestionTimerOnly();
      if (typeof activeCallbacks.onQuestionTimeout === 'function') {
        activeCallbacks.onQuestionTimeout(timerPrefs.perQuestionAction);
      }
    }
  };

  tick();
  perQuestionInterval = setInterval(tick, 50);
}

/**
 * 学習設定ポップオーバー内に「1問タイマー / 全問タイマー（プリセット＋自由入力）」を注入する
 */
export function ensureTimerControlsInPopover({ onTimerChanged } = {}) {
  const popover = document.getElementById('study-settings-popover');
  if (!popover) return;

  let section = document.getElementById('live-timer-settings-section');
  if (!section) {
    section = document.createElement('div');
    section.id = 'live-timer-settings-section';
    section.className = 'pt-2.5 mt-2.5 border-t border-slate-100 space-y-2.5';

    const soundRow = document.getElementById('live-opt-sound')?.closest('div');
    if (soundRow) {
      popover.insertBefore(section, soundRow);
    } else {
      popover.appendChild(section);
    }
  }

  const qSec = timerPrefs.perQuestionSec;
  const wMin = timerPrefs.wholeSessionMin;
  const qAct = timerPrefs.perQuestionAction;

  section.innerHTML = `
    <div>
      <div class="flex items-center justify-between mb-1">
        <span class="text-[11px] font-extrabold text-slate-700">⏱ 1問ごとの制限時間</span>
        <span class="text-[10px] text-slate-400">0でOFF</span>
      </div>
      <div class="flex flex-wrap gap-1 mb-1.5">
        ${[0, 5, 10, 15, 30].map(sec => `
          <button type="button" data-q-preset="${sec}"
            class="timer-q-preset px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
              qSec === sec
                ? 'border-teal-600 bg-teal-50 text-teal-800 font-extrabold'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }">
            ${sec === 0 ? 'OFF' : `${sec}秒`}
          </button>
        `).join('')}
      </div>
      <div class="flex items-center gap-1.5">
        <input type="number" id="live-timer-q-input" min="0" max="600" placeholder="自由入力"
          value="${qSec > 0 ? qSec : ''}"
          class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500">
        <span class="text-[11px] font-bold text-slate-500">秒</span>
        <select id="live-timer-q-action" class="ml-auto border border-slate-200 rounded-lg px-1.5 py-1 text-[11px] font-bold text-slate-600 bg-slate-50">
          <option value="wrong" ${qAct === 'wrong' ? 'selected' : ''}>切れたら不正解</option>
          <option value="flip" ${qAct === 'flip' ? 'selected' : ''}>切れたらめくる</option>
        </select>
      </div>
    </div>

    <div>
      <div class="flex items-center justify-between mb-1">
        <span class="text-[11px] font-extrabold text-slate-700">⏳ 全問（全体）の制限時間</span>
        <span class="text-[10px] text-slate-400">0でOFF</span>
      </div>
      <div class="flex flex-wrap gap-1 mb-1.5">
        ${[0, 3, 5, 10, 15].map(min => `
          <button type="button" data-w-preset="${min}"
            class="timer-w-preset px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
              wMin === min
                ? 'border-indigo-600 bg-indigo-50 text-indigo-800 font-extrabold'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }">
            ${min === 0 ? 'OFF' : `${min}分`}
          </button>
        `).join('')}
      </div>
      <div class="flex items-center gap-1.5">
        <input type="number" id="live-timer-w-input" min="0" max="180" placeholder="自由入力"
          value="${wMin > 0 ? wMin : ''}"
          class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500">
        <span class="text-[11px] font-bold text-slate-500">分（全体）</span>
      </div>
    </div>
  `;

  section.querySelectorAll('.timer-q-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.qPreset || 0);
      setPerQuestionTimer(sec);
      ensureTimerControlsInPopover({ onTimerChanged });
      if (onTimerChanged) onTimerChanged('question');
    });
  });

  const qInput = section.querySelector('#live-timer-q-input');
  qInput?.addEventListener('change', () => {
    setPerQuestionTimer(qInput.value);
    ensureTimerControlsInPopover({ onTimerChanged });
    if (onTimerChanged) onTimerChanged('question');
  });

  const qActionSel = section.querySelector('#live-timer-q-action');
  qActionSel?.addEventListener('change', () => {
    setPerQuestionTimer(timerPrefs.perQuestionSec, qActionSel.value);
  });

  section.querySelectorAll('.timer-w-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const min = Number(btn.dataset.wPreset || 0);
      setWholeSessionTimer(min);
      ensureTimerControlsInPopover({ onTimerChanged });
      if (onTimerChanged) onTimerChanged('whole');
    });
  });

  const wInput = section.querySelector('#live-timer-w-input');
  wInput?.addEventListener('change', () => {
    setWholeSessionTimer(wInput.value);
    ensureTimerControlsInPopover({ onTimerChanged });
    if (onTimerChanged) onTimerChanged('whole');
  });
}
