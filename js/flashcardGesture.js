// js/flashcardGesture.js
let activeKeyHandler = null;
let fcMaximizeStyleInjected = false;

function ensureMaximizeCardStyles() {
  if (fcMaximizeStyleInjected || typeof document === 'undefined') return;
  fcMaximizeStyleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    #flashcard-gesture-mount {
      flex: 1 1 0%;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    #flashcard-gesture-mount .fc-scene {
      flex: 1 1 0%;
      min-height: 0;
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper {
      flex: 1 1 0%;
      min-height: 0;
      height: 100% !important;
      max-height: 100% !important;
      width: 100%;
      border-radius: 1.5rem;
      touch-action: none;
      user-select: none;
      transition: box-shadow 0.18s ease;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-right {
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.8), 0 18px 36px -10px rgba(16, 185, 129, 0.3);
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-left {
      box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.8), 0 18px 36px -10px rgba(244, 63, 94, 0.3);
    }
    #flashcard-gesture-mount .fc-card-inner {
      height: 100% !important;
      min-height: 0 !important;
    }
    #flashcard-gesture-mount .fc-face {
      height: 100% !important;
      min-height: 0 !important;
      padding: 1.5rem 1.5rem 2.5rem !important;
      overflow-y: auto;
      border-radius: 1.5rem !important;
    }
    #flashcard-gesture-mount .fc-face-front {
      background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%) !important;
      border: 1.5px solid rgba(203, 213, 225, 0.9) !important;
      box-shadow: 0 10px 28px -10px rgba(15, 23, 42, 0.08), inset 0 4px 0 0 #6366f1 !important;
    }
    #flashcard-gesture-mount .fc-face-front::after {
      content: '';
      position: absolute;
      right: 0;
      bottom: 0;
      width: 26px;
      height: 26px;
      background: linear-gradient(135deg, transparent 50%, rgba(99, 102, 241, 0.12) 50%);
      border-top-left-radius: 8px;
      pointer-events: none;
    }
    #flashcard-gesture-mount .fc-face-back {
      background: linear-gradient(180deg, #fdfcf9 0%, #f0fdf4 100%) !important;
      border: 1.5px solid rgba(167, 243, 208, 0.95) !important;
      box-shadow: 0 10px 28px -10px rgba(16, 185, 129, 0.1), inset 0 4px 0 0 #10b981 !important;
    }
    #flashcard-gesture-mount .fc-tint-overlay {
      border-radius: 1.5rem !important;
    }
    #flashcard-gesture-mount .fc-tint-badge {
      transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #flashcard-gesture-mount .fc-tint-badge.is-ready {
      transform: scale(1.12);
    }
  `;
  document.head.appendChild(style);
}

export function cleanupFlashcardGestures() {
  if (activeKeyHandler) {
    window.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
}

export function mountInteractiveFlashcard(container, { frontHtml, backHtml, onKnow, onDontKnow, onUndo, undoFromDirection = null }) {
  cleanupFlashcardGestures();
  ensureMaximizeCardStyles();

  let isFlipped = false;
  let isAnimatingOut = false;

  container.innerHTML = `
    <div class="fc-scene w-full mx-auto">
      <div id="fc-swipe-wrapper" class="fc-swipe-wrapper">
        <div id="fc-tint-right" class="fc-tint-overlay fc-tint-right">
          <span id="fc-badge-right" class="fc-tint-badge px-4 py-1.5 rounded-xl bg-emerald-600 text-white font-extrabold text-sm sm:text-base tracking-wider shadow-md">
            覚えた！ ✓
          </span>
        </div>
        <div id="fc-tint-left" class="fc-tint-overlay fc-tint-left">
          <span id="fc-badge-left" class="fc-tint-badge px-4 py-1.5 rounded-xl bg-rose-600 text-white font-extrabold text-sm sm:text-base tracking-wider shadow-md">
            もう一度 ↺
          </span>
        </div>

        <div id="fc-card-inner" class="fc-card-inner">
          <div class="fc-face fc-face-front">
            ${frontHtml}
            <span class="absolute bottom-2.5 text-[11px] text-slate-400 font-medium pointer-events-none">
              タップまたは Space で答えを見る
            </span>
          </div>
          <div class="fc-face fc-face-back">
            ${backHtml}
            <span class="absolute bottom-2.5 text-[11px] text-emerald-700/60 font-medium pointer-events-none">
              左右にスワイプ、または ← / → キーで判定
            </span>
          </div>
        </div>
      </div>

      <div class="hidden md:flex flex-wrap justify-center items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-400 shrink-0">
        <span><kbd class="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-mono">Space</kbd> 裏返す</span>
        <span><kbd class="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-mono">←</kbd> もう一度</span>
        <span><kbd class="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-mono">→</kbd> 覚えた</span>
        ${onUndo ? `<span><kbd class="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-mono">Z</kbd> 1つ戻る</span>` : ''}
      </div>
    </div>
  `;

  const wrapper = container.querySelector('#fc-swipe-wrapper');
  const inner = container.querySelector('#fc-card-inner');
  const tintRight = container.querySelector('#fc-tint-right');
  const tintLeft = container.querySelector('#fc-tint-left');
  const badgeRight = container.querySelector('#fc-badge-right');
  const badgeLeft = container.querySelector('#fc-badge-left');

  if (undoFromDirection === 'right' || undoFromDirection === 'left') {
    const isFromRight = undoFromDirection === 'right';
    wrapper.style.transition = 'none';
    wrapper.style.transform = isFromRight
      ? 'translate(115%, -18px) rotate(13deg)'
      : 'translate(-115%, -18px) rotate(-13deg)';
    wrapper.style.opacity = '0.25';

    if (isFromRight) tintRight.style.opacity = '0.9';
    else tintLeft.style.opacity = '0.9';

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        wrapper.style.transition = 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.26s ease';
        tintRight.style.transition = 'opacity 0.32s ease';
        tintLeft.style.transition = 'opacity 0.32s ease';

        wrapper.style.transform = 'translate(0px, 0px) rotate(0deg)';
        wrapper.style.opacity = '1';
        tintRight.style.opacity = '0';
        tintLeft.style.opacity = '0';

        setTimeout(() => {
          wrapper.style.transition = '';
          wrapper.style.transform = '';
          wrapper.style.opacity = '';
          tintRight.style.transition = '';
          tintLeft.style.transition = '';
        }, 360);
      });
    });
  }

  function toggleFlip() {
    if (isAnimatingOut) return;
    isFlipped = !isFlipped;
    inner.classList.toggle('is-flipped', isFlipped);
  }

  function triggerSwipeResult(direction, exitDy = 0) {
    if (isAnimatingOut) return;
    isAnimatingOut = true;
    cleanupFlashcardGestures();

    wrapper.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease';
    const clampedDy = Math.max(-220, Math.min(220, exitDy * 1.15));

    if (direction === 'right') {
      wrapper.classList.add('fc-glow-right');
      tintRight.style.opacity = '1';
      tintLeft.style.opacity = '0';
      wrapper.style.transform = `translate(118%, ${clampedDy}px) rotate(13deg)`;
      wrapper.style.opacity = '0';
      setTimeout(() => onKnow(), 240);
    } else {
      wrapper.classList.add('fc-glow-left');
      tintLeft.style.opacity = '1';
      tintRight.style.opacity = '0';
      wrapper.style.transform = `translate(-118%, ${clampedDy}px) rotate(-13deg)`;
      wrapper.style.opacity = '0';
      setTimeout(() => onDontKnow(), 240);
    }
  }

  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let currentY = 0;
  // 折り返し地点（最も左に行ったX、最も右に行ったX）と直前の進行方向を記録
  let minSwipeX = 0;
  let maxSwipeX = 0;
  let lastMoveX = 0;
  let lastIntent = 0; // 1: 右, -1: 左, 0: なし
  let isPointerDown = false;
  let hasMoved = false;
  let lastThresholdState = 0;

  const SWIPE_THRESHOLD = 34;
  const REVERSAL_THRESHOLD = 28; // 一度逆方向に動かした後、切り返したとみなす距離

  function triggerHapticPulse() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(12); } catch {}
    }
  }

  /**
   * 現在のX座標と折り返し履歴から「今の意図（右・左・未確定）」と進捗率を算出する
   */
  function evaluateSwipeIntent() {
    const reboundFromLeft = currentX - minSwipeX;   // 最左端からどれだけ右へ戻したか
    const reboundFromRight = maxSwipeX - currentX;  // 最右端からどれだけ左へ戻したか

    // 左に深く引いた状態から右へ切り返した場合（startXより左にいても即座に右意図に切り替える）
    if (minSwipeX <= -20 && reboundFromLeft >= REVERSAL_THRESHOLD && currentX >= lastMoveX - 2) {
      const ratio = Math.min(reboundFromLeft / (REVERSAL_THRESHOLD + 16), 1);
      return { intent: 1, ratio };
    }

    // 右に深く引いた状態から左へ切り返した場合（startXより右にいても即座に左意図に切り替える）
    if (maxSwipeX >= 20 && reboundFromRight >= REVERSAL_THRESHOLD && currentX <= lastMoveX + 2) {
      const ratio = Math.min(reboundFromRight / (REVERSAL_THRESHOLD + 16), 1);
      return { intent: -1, ratio };
    }

    // 通常の中心基準判定
    if (currentX >= SWIPE_THRESHOLD) {
      return { intent: 1, ratio: 1 };
    }
    if (currentX <= -SWIPE_THRESHOLD) {
      return { intent: -1, ratio: 1 };
    }

    // 閾値未満のドラッグ中のビジュアル表示（切り返し途中ならそちらの色を優先）
    if (minSwipeX <= -20 && reboundFromLeft > 12) {
      return { intent: 0, visualDir: 1, ratio: Math.min(reboundFromLeft / REVERSAL_THRESHOLD, 0.9) };
    }
    if (maxSwipeX >= 20 && reboundFromRight > 12) {
      return { intent: 0, visualDir: -1, ratio: Math.min(reboundFromRight / REVERSAL_THRESHOLD, 0.9) };
    }

    if (currentX > 3) {
      return { intent: 0, visualDir: 1, ratio: Math.min(currentX / SWIPE_THRESHOLD, 1) };
    }
    if (currentX < -3) {
      return { intent: 0, visualDir: -1, ratio: Math.min(Math.abs(currentX) / SWIPE_THRESHOLD, 1) };
    }
    return { intent: 0, visualDir: 0, ratio: 0 };
  }

  wrapper.addEventListener('pointerdown', (e) => {
    if (isAnimatingOut) return;
    if (e.target.closest('[data-no-flip], button, a, input')) return;

    isPointerDown = true;
    hasMoved = false;
    lastThresholdState = 0;
    startX = e.clientX;
    startY = e.clientY;
    currentX = 0;
    currentY = 0;
    minSwipeX = 0;
    maxSwipeX = 0;
    lastMoveX = 0;
    lastIntent = 0;
    wrapper.style.transition = 'none';
    wrapper.classList.add('is-dragging');
    wrapper.setPointerCapture(e.pointerId);
  });

  wrapper.addEventListener('pointermove', (e) => {
    if (!isPointerDown || isAnimatingOut) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      hasMoved = true;
    }

    lastMoveX = currentX;
    currentX = dx;
    currentY = dy;
    if (dx < minSwipeX) minSwipeX = dx;
    if (dx > maxSwipeX) maxSwipeX = dx;

    const rotateDeg = dx * 0.04;
    wrapper.style.transform = `translate(${dx}px, ${dy}px) rotate(${rotateDeg}deg)`;

    const state = evaluateSwipeIntent();
    lastIntent = state.intent;
    const dir = state.intent !== 0 ? state.intent : (state.visualDir || 0);

    if (dir === 1) {
      tintRight.style.opacity = String(state.ratio);
      tintLeft.style.opacity = '0';
    } else if (dir === -1) {
      tintLeft.style.opacity = String(state.ratio);
      tintRight.style.opacity = '0';
    } else {
      tintRight.style.opacity = '0';
      tintLeft.style.opacity = '0';
    }

    if (state.intent !== lastThresholdState) {
      if (state.intent !== 0) triggerHapticPulse();
      lastThresholdState = state.intent;
    }
    wrapper.classList.toggle('fc-glow-right', state.intent === 1);
    wrapper.classList.toggle('fc-glow-left', state.intent === -1);
    badgeRight?.classList.toggle('is-ready', state.intent === 1);
    badgeLeft?.classList.toggle('is-ready', state.intent === -1);
  });

  function endPointer(e) {
    if (!isPointerDown) return;
    isPointerDown = false;
    wrapper.classList.remove('is-dragging');
    if (wrapper.hasPointerCapture(e.pointerId)) {
      wrapper.releasePointerCapture(e.pointerId);
    }

    if (!hasMoved && Math.abs(currentX) < 10 && Math.abs(currentY) < 10) {
      wrapper.style.transition = '';
      wrapper.style.transform = '';
      wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
      tintRight.style.opacity = '0';
      tintLeft.style.opacity = '0';
      toggleFlip();
      return;
    }

    const finalState = evaluateSwipeIntent();
    const resolvedIntent = finalState.intent !== 0 ? finalState.intent : lastIntent;

    if (resolvedIntent === 1) {
      triggerSwipeResult('right', currentY);
    } else if (resolvedIntent === -1) {
      triggerSwipeResult('left', currentY);
    } else {
      wrapper.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      wrapper.style.transform = '';
      wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
      badgeRight?.classList.remove('is-ready');
      badgeLeft?.classList.remove('is-ready');
      tintRight.style.opacity = '0';
      tintLeft.style.opacity = '0';
    }
  }

  wrapper.addEventListener('pointerup', endPointer);
  wrapper.addEventListener('pointercancel', endPointer);

  activeKeyHandler = (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (isAnimatingOut) return;

    if (e.code === 'Space' || e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      toggleFlip();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      triggerSwipeResult('right');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      triggerSwipeResult('left');
    } else if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && onUndo) {
      e.preventDefault();
      cleanupFlashcardGestures();
      onUndo();
    }
  };

  window.addEventListener('keydown', activeKeyHandler);

  return {
    flip: toggleFlip,
    swipeRight: () => triggerSwipeResult('right'),
    swipeLeft: () => triggerSwipeResult('left')
  };
}
