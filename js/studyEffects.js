// js/studyEffects.js

const SOUND_STORAGE_KEY = 'sc_study_sound_enabled';
let audioCtx = null;
let styleInjected = false;

export function isStudySoundEnabled() {
  const saved = localStorage.getItem(SOUND_STORAGE_KEY);
  return saved === null ? true : saved === 'true';
}

export function setStudySoundEnabled(enabled) {
  localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, startOffset, duration, gainVal = 0.08, type = 'sine') {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function ensureEffectStyles() {
  if (styleInjected || typeof document === 'undefined') return;
  styleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    @keyframes scCorrectPop {
      0%   { opacity: 0; transform: translate(-50%, 10px) scale(0.82); }
      22%  { opacity: 1; transform: translate(-50%, -6px) scale(1.05); }
      75%  { opacity: 1; transform: translate(-50%, -14px) scale(1); }
      100% { opacity: 0; transform: translate(-50%, -24px) scale(0.96); }
    }
    @keyframes scRingPulse {
      0%   { opacity: 0.75; transform: scale(0.985); }
      100% { opacity: 0; transform: scale(1.025); }
    }
    @keyframes scConfettiFall {
      0%   { opacity: 1; transform: translate3d(0, 0, 0) rotate(0deg) scale(1); }
      80%  { opacity: 1; }
      100% { opacity: 0; transform: translate3d(var(--tx, 0px), var(--ty, 180px), 0) rotate(var(--rot, 360deg)) scale(0.75); }
    }
    @keyframes scResultEnter {
      0%   { opacity: 0; transform: translateY(14px) scale(0.97); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    .sc-correct-toast {
      animation: scCorrectPop 0.85s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .sc-correct-ring {
      animation: scRingPulse 0.55s ease-out forwards;
    }
    .sc-confetti-piece {
      animation: scConfettiFall var(--dur, 1.4s) cubic-bezier(0.16, 0.84, 0.32, 1) forwards;
    }
    .sc-result-enter {
      animation: scResultEnter 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
  `;
  document.head.appendChild(style);
}

/**
 * テストモード正解時の軽快なフィードバック演出
 */
export function triggerTestCorrectEffect(targetEl, streak = 1) {
  ensureEffectStyles();

  // 1. 軽やかな上昇チャイム（コンボ時は少しピッチが上がる）
  if (isStudySoundEnabled()) {
    const semitoneBoost = Math.min(streak - 1, 5);
    const ratio = Math.pow(2, semitoneBoost / 12);
    playTone(587.33 * ratio, 0, 0.14, 0.07, 'triangle');      // D5
    playTone(880.0 * ratio, 0.075, 0.22, 0.08, 'triangle');   // A5
  }

  const host = targetEl || document.getElementById('study-card-container');
  if (!host) return;

  // ホスト要素に相対配置を保証
  if (getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }

  // 2. エメラルドのリングパルス
  const ring = document.createElement('div');
  ring.className = 'sc-correct-ring pointer-events-none absolute inset-0 rounded-2xl border-2 border-emerald-400/80 z-20';
  host.appendChild(ring);
  setTimeout(() => ring.remove(), 600);

  // 3. フローティング正解ピル（2連続以上ならコンボ表示）
  const toast = document.createElement('div');
  const isStreak = streak >= 2;
  toast.className = `sc-correct-toast pointer-events-none fixed left-1/2 top-20 z-50 px-4 py-1.5 rounded-full shadow-lg font-extrabold text-sm flex items-center gap-1.5 border ${
    isStreak
      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-300'
      : 'bg-emerald-600 text-white border-emerald-400'
  }`;
  toast.innerHTML = isStreak
    ? `<span>✨ 正解！</span><span class="text-xs bg-white/20 px-2 py-0.5 rounded-full">🔥 ${streak}連続</span>`
    : `<span>✓ 正解！</span>`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 900);
}

/**
 * フラッシュカード・テスト終了時の達成演出（紙吹雪＋チャイム）
 */
export function triggerSessionCompleteEffect(containerEl, { totalCount = 0, correctCount = 0 } = {}) {
  ensureEffectStyles();

  const rate = totalCount > 0 ? correctCount / totalCount : 1;
  const isPerfect = totalCount > 0 && correctCount === totalCount;
  const isHigh = rate >= 0.75;

  // 1. 完了チャイム（パーフェクトは4音アルペジオ、通常は3音和音）
  if (isStudySoundEnabled()) {
    if (isPerfect) {
      playTone(523.25, 0, 0.16, 0.075, 'triangle');      // C5
      playTone(659.25, 0.08, 0.16, 0.075, 'triangle');   // E5
      playTone(783.99, 0.16, 0.18, 0.08, 'triangle');    // G5
      playTone(1046.5, 0.25, 0.38, 0.09, 'triangle');    // C6
    } else if (isHigh) {
      playTone(523.25, 0, 0.16, 0.07, 'triangle');
      playTone(659.25, 0.09, 0.16, 0.07, 'triangle');
      playTone(783.99, 0.18, 0.30, 0.08, 'triangle');
    } else {
      playTone(440.0, 0, 0.18, 0.06, 'sine');
      playTone(523.25, 0.11, 0.26, 0.065, 'sine');
    }
  }

  // 2. 完了画面の入場アニメーション
  if (containerEl && containerEl.firstElementChild) {
    containerEl.firstElementChild.classList.add('sc-result-enter');
  }

  // 3. 上品な紙吹雪バースト（画面上部中央からふわっと広がる）
  const palette = isPerfect
    ? ['#10b981', '#f59e0b', '#6366f1', '#14b8a6', '#fbbf24']
    : isHigh
      ? ['#10b981', '#6366f1', '#14b8a6', '#38bdf8']
      : ['#6366f1', '#38bdf8', '#a5b4fc', '#94a3b8'];

  const pieceCount = isPerfect ? 34 : isHigh ? 22 : 12;
  const layer = document.createElement('div');
  layer.className = 'pointer-events-none fixed inset-0 overflow-hidden z-50';
  document.body.appendChild(layer);

  for (let i = 0; i < pieceCount; i++) {
    const piece = document.createElement('span');
    const color = palette[i % palette.length];
    const startX = 25 + Math.random() * 50; // 画面中央寄り 25%〜75%
    const startY = 14 + Math.random() * 14;
    const tx = (Math.random() - 0.5) * 260;
    const ty = 140 + Math.random() * 200;
    const rot = (Math.random() > 0.5 ? 1 : -1) * (240 + Math.random() * 360);
    const dur = 1.05 + Math.random() * 0.55;
    const isCircle = i % 3 === 0;

    piece.className = 'sc-confetti-piece absolute block';
    piece.style.left = `${startX}%`;
    piece.style.top = `${startY}%`;
    piece.style.width = isCircle ? '7px' : '8px';
    piece.style.height = isCircle ? '7px' : '5px';
    piece.style.borderRadius = isCircle ? '9999px' : '2px';
    piece.style.backgroundColor = color;
    piece.style.setProperty('--tx', `${tx.toFixed(0)}px`);
    piece.style.setProperty('--ty', `${ty.toFixed(0)}px`);
    piece.style.setProperty('--rot', `${rot.toFixed(0)}deg`);
    piece.style.setProperty('--dur', `${dur.toFixed(2)}s`);
    layer.appendChild(piece);
  }

  setTimeout(() => layer.remove(), 1750);
}

/**
 * 学習設定ポップオーバー内に「効果音 ON/OFF」トグルを自動注入する
 */
export function ensureSoundToggleInStudyPopover() {
  const popover = document.getElementById('study-settings-popover');
  if (!popover || document.getElementById('live-opt-sound')) return;

  const row = document.createElement('div');
  row.className = 'pt-2.5 mt-2.5 border-t border-slate-100';
  row.innerHTML = `
    <label class="flex items-center justify-between px-1 py-1 cursor-pointer select-none">
      <span class="text-xs font-bold text-slate-700">🔔 正解・完了の効果音</span>
      <input type="checkbox" id="live-opt-sound" ${isStudySoundEnabled() ? 'checked' : ''}
        class="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500">
    </label>
  `;
  popover.appendChild(row);

  row.querySelector('#live-opt-sound')?.addEventListener('change', (e) => {
    setStudySoundEnabled(e.target.checked);
    const testBtn = document.getElementById('test-sound-toggle-btn');
    if (testBtn) testBtn.textContent = e.target.checked ? '🔊' : '🔇';
    if (e.target.checked) {
      playTone(659.25, 0, 0.14, 0.07, 'triangle');
    }
  });
}

// js/studyEffects.js の末尾に追加
export function triggerNewRecordEffect(containerEl) {
  if (!containerEl) return;

  const colors = ['#f59e0b', '#fbbf24', '#fcd34d', '#10b981', '#8b5cf6', '#f43f5e'];
  const overlay = document.createElement('div');
  overlay.className = 'pointer-events-none fixed inset-0 z-50 overflow-hidden';
  document.body.appendChild(overlay);

  // ゴールド中心の紙吹雪を60枚生成
  for (let i = 0; i < 60; i++) {
    const piece = document.createElement('div');
    const color = colors[i % colors.length];
    const left = Math.random() * 100;
    const size = 6 + Math.random() * 7;
    const duration = 1800 + Math.random() * 1400;
    const delay = Math.random() * 450;
    const drift = (Math.random() - 0.5) * 160;
    const rotateEnd = 360 + Math.random() * 720;

    piece.style.cssText = `
      position: absolute;
      top: -16px;
      left: ${left}%;
      width: ${size}px;
      height: ${size * 0.6}px;
      background-color: ${color};
      border-radius: 2px;
      opacity: 0.95;
      transform: translate3d(0, 0, 0) rotate(0deg);
      transition: transform ${duration}ms cubic-bezier(0.22, 0.61, 0.36, 1) ${delay}ms,
                  opacity ${duration * 0.35}ms ease-out ${delay + duration * 0.65}ms;
    `;
    overlay.appendChild(piece);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        piece.style.transform = `translate3d(${drift}px, ${window.innerHeight + 40}px, 0) rotate(${rotateEnd}deg)`;
        piece.style.opacity = '0';
      });
    });
  }

  setTimeout(() => {
    overlay.remove();
  }, 3800);
}
