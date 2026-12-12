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
      transition: box-shadow 0.18s ease;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-right {
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.75), 0 18px 36px -10px rgba(16, 185, 129, 0.28);
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-left {
      box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.75), 0 18px 36px -10px rgba(244, 63, 94, 0.28);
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
        <!-- 右スワイプ時の緑色オーバーレイ -->
        <div id="fc-tint-right" class="fc-tint-overlay fc-tint-right">
          <span id="fc-badge-right" class="fc-tint-badge px-4 py-1.5 rounded-xl bg-emerald-600 text-white font-extrabold text-sm sm:text-base tracking-wider shadow-md">
            覚えた！ ✓
          </span>
        </div>
        <!-- 左スワイプ時の赤色オーバーレイ -->
        <div id="fc-tint-left" class="fc-tint-overlay fc-tint-left">
          <span id="fc-badge-left" class="fc-tint-badge px-4 py-1.5 rounded-xl bg-rose-600 text-white font-extrabold text-sm sm:text-base tracking-wider shadow-md">
            もう一度 ↺
          </span>
        </div>

        <!-- 3D回転するカード本体 -->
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

      <!-- 操作ヒントバー（PCのみ表示） -->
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

    // 速すぎず心地よく飛んでいく余韻のあるトランジション
    wrapper.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease';
    const clampedDy = Math.max(-130, Math.min(130, exitDy * 1.35));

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
  let startTime = 0;
  let currentX = 0;
  let currentY = 0;
  let isPointerDown = false;
  let hasMoved = false;
  let lastThresholdState = 0; // -1: left ready, 0: neutral, 1: right ready

  // スワイプ判定をより大きく・軽く（48px移動、素早いフリックなら32pxで確定）
  const SWIPE_THRESHOLD = 48;
  const FLICK_MIN_DISTANCE = 32;
  const FLICK_MAX_DURATION = 320;

  function triggerHapticPulse() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(12); } catch {}
    }
  }

  wrapper.addEventListener('pointerdown', (e) => {
    if (isAnimatingOut) return;
    if (e.target.closest('[data-no-flip], button, a, input')) return;

    isPointerDown = true;
    hasMoved = false;
    lastThresholdState = 0;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    currentX = 0;
    currentY = 0;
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

    currentX = dx;
    currentY = dy;

    // 斜めスワイプにも自然に追従
    const followY = dy * 0.4;
    const rotateDeg = dx * 0.042;
    wrapper.style.transform = `translate(${dx}px, ${followY}px) rotate(${rotateDeg}deg)`;

    const ratio = Math.min(Math.abs(dx) / SWIPE_THRESHOLD, 1);
    if (dx > 4) {
      tintRight.style.opacity = String(ratio);
      tintLeft.style.opacity = '0';
    } else if (dx < -4) {
      tintLeft.style.opacity = String(ratio);
      tintRight.style.opacity = '0';
    } else {
      tintRight.style.opacity = '0';
      tintLeft.style.opacity = '0';
    }

    // 判定ライン到達時のハプティクス（微振動）＆枠線発光フィードバック
    const nextThresholdState = dx >= SWIPE_THRESHOLD ? 1 : dx <= -SWIPE_THRESHOLD ? -1 : 0;
    if (nextThresholdState !== lastThresholdState) {
      if (nextThresholdState !== 0) triggerHapticPulse();
      lastThresholdState = nextThresholdState;
    }
    wrapper.classList.toggle('fc-glow-right', nextThresholdState === 1);
    wrapper.classList.toggle('fc-glow-left', nextThresholdState === -1);
    badgeRight?.classList.toggle('is-ready', nextThresholdState === 1);
    badgeLeft?.classList.toggle('is-ready', nextThresholdState === -1);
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

    const elapsed = performance.now() - startTime;
    // 斜め方向でも横成分がある程度（縦の0.65倍以上）あれば素早いフリックとして認定
    const isDiagonalOrHorizontal = Math.abs(currentX) >= Math.abs(currentY) * 0.65;
    const isQuickFlick = elapsed <= FLICK_MAX_DURATION && Math.abs(currentX) >= FLICK_MIN_DISTANCE && isDiagonalOrHorizontal;

    if (currentX >= SWIPE_THRESHOLD || (isQuickFlick && currentX > 0)) {
      triggerSwipeResult('right', currentY * 0.4);
    } else if (currentX <= -SWIPE_THRESHOLD || (isQuickFlick && currentX < 0)) {
      triggerSwipeResult('left', currentY * 0.4);
    } else {
      wrapper.style.transition = 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)';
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
