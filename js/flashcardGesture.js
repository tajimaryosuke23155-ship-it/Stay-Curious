// js/flashcardGesture.js
let activeCleanupFn = null;
let fcStyleInjected = false;

function ensureFlashcardStyles() {
  if (fcStyleInjected || typeof document === 'undefined') return;
  fcStyleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    #flashcard-gesture-mount {
      flex: 1 1 0%;
      min-height: 0;
      display: flex;
      flex-direction: column;
      touch-action: none !important;
      overscroll-behavior: none !important;
    }
    #flashcard-gesture-mount * {
      touch-action: none !important;
      -webkit-user-select: none !important;
      user-select: none !important;
      -webkit-touch-callout: none !important;
    }
    #flashcard-gesture-mount .fc-scene {
      flex: 1 1 0%;
      min-height: 0;
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      perspective: 1200px;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper {
      position: relative;
      flex: 1 1 0%;
      min-height: 0;
      height: 100% !important;
      max-height: 100% !important;
      width: 100%;
      border-radius: 1.5rem;
      cursor: grab;
      will-change: transform;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper:active {
      cursor: grabbing;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-right {
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.85), 0 18px 36px -10px rgba(16, 185, 129, 0.3);
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-left {
      box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.85), 0 18px 36px -10px rgba(244, 63, 94, 0.3);
    }
    #flashcard-gesture-mount .fc-card-inner {
      position: relative;
      width: 100%;
      height: 100% !important;
      min-height: 0 !important;
      transform-style: preserve-3d;
      transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #flashcard-gesture-mount .fc-card-inner.is-flipped {
      transform: rotateY(180deg);
    }
    #flashcard-gesture-mount .fc-face {
      position: absolute;
      inset: 0;
      height: 100% !important;
      min-height: 0 !important;
      padding: 1.5rem 1.5rem 2.5rem !important;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      overflow: hidden !important;
      overscroll-behavior: none !important;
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
      transform: rotateY(180deg);
      background: linear-gradient(180deg, #fdfcf9 0%, #f0fdf4 100%) !important;
      border: 1.5px solid rgba(167, 243, 208, 0.95) !important;
      box-shadow: 0 10px 28px -10px rgba(16, 185, 129, 0.1), inset 0 4px 0 0 #10b981 !important;
    }
    #flashcard-gesture-mount .fc-tint-overlay {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: flex;
      align-items: flex-start;
      padding: 1.25rem;
      opacity: 0;
      border-radius: 1.5rem !important;
      pointer-events: none;
    }
    #flashcard-gesture-mount .fc-tint-right {
      justify-content: flex-start;
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.18) 0%, rgba(16, 185, 129, 0.03) 70%);
    }
    #flashcard-gesture-mount .fc-tint-left {
      justify-content: flex-end;
      background: linear-gradient(225deg, rgba(244, 63, 94, 0.18) 0%, rgba(244, 63, 94, 0.03) 70%);
    }
    #flashcard-gesture-mount .fc-tint-badge {
      transition: transform 0.15s ease-out;
    }
    #flashcard-gesture-mount .fc-tint-badge.is-ready {
      transform: scale(1.1);
    }
  `;
  document.head.appendChild(style);
}

export function cleanupFlashcardGestures() {
  if (typeof activeCleanupFn === 'function') {
    activeCleanupFn();
    activeCleanupFn = null;
  }
}

export function mountInteractiveFlashcard(container, { frontHtml, backHtml, onKnow, onDontKnow, onUndo, undoFromDirection = null }) {
  cleanupFlashcardGestures();
  ensureFlashcardStyles();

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

  // ネイティブドラッグ抑止
  wrapper.addEventListener('dragstart', (e) => e.preventDefault());

  // iPadOS Safariが上下スワイプをスクロール扱いするのを物理的に遮断
  const preventTouchScroll = (e) => {
    if (e.target.closest('[data-no-flip], button, a, input')) return;
    if (e.cancelable) e.preventDefault();
  };
  wrapper.addEventListener('touchmove', preventTouchScroll, { passive: false });

  // 「1つ戻る」で戻ってきたときの登場アニメーション
  if (undoFromDirection === 'right' || undoFromDirection === 'left') {
    const isFromRight = undoFromDirection === 'right';
    wrapper.style.transition = 'none';
    wrapper.style.transform = isFromRight
      ? 'translate3d(115%, -18px, 0) rotate(12deg)'
      : 'translate3d(-115%, -18px, 0) rotate(-12deg)';
    wrapper.style.opacity = '0.25';

    if (isFromRight) tintRight.style.opacity = '0.85';
    else tintLeft.style.opacity = '0.85';

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        wrapper.style.transition = 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.26s ease';
        tintRight.style.transition = 'opacity 0.32s ease';
        tintLeft.style.transition = 'opacity 0.32s ease';

        wrapper.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg)';
        wrapper.style.opacity = '1';
        tintRight.style.opacity = '0';
        tintLeft.style.opacity = '0';

        setTimeout(() => {
          wrapper.style.transition = 'none';
          wrapper.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg)';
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

  function resetVisualIndicators() {
    wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
    badgeRight?.classList.remove('is-ready');
    badgeLeft?.classList.remove('is-ready');
    tintRight.style.opacity = '0';
    tintLeft.style.opacity = '0';
  }

  function snapBackToCenter() {
    resetVisualIndicators();
    wrapper.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)';
    wrapper.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg)';
  }

  function triggerSwipeResult(direction, exitDy = 0) {
    if (isAnimatingOut) return;
    isAnimatingOut = true;
    cleanupFlashcardGestures();

    const clampedDy = Math.max(-220, Math.min(220, exitDy * 1.1));
    wrapper.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease';

    if (direction === 'right') {
      wrapper.classList.add('fc-glow-right');
      wrapper.classList.remove('fc-glow-left');
      tintRight.style.opacity = '1';
      tintLeft.style.opacity = '0';
      wrapper.style.transform = `translate3d(120%, ${clampedDy}px, 0) rotate(13deg)`;
      wrapper.style.opacity = '0';
      setTimeout(() => onKnow(), 230);
    } else {
      wrapper.classList.add('fc-glow-left');
      wrapper.classList.remove('fc-glow-right');
      tintLeft.style.opacity = '1';
      tintRight.style.opacity = '0';
      wrapper.style.transform = `translate3d(-120%, ${clampedDy}px, 0) rotate(-13deg)`;
      wrapper.style.opacity = '0';
      setTimeout(() => onDontKnow(), 230);
    }
  }

  // --- シンプルな単一ポインター追跡 ---
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let dx = 0;
  let dy = 0;
  let maxDist = 0;

  // 最初に触れた位置からの横しきい値（この範囲内で離せばキャンセルして中央へ戻る）
  const SWIPE_THRESHOLD = 40;
  // 素早いフリック時の緩和しきい値
  const FLICK_THRESHOLD = 24;
  const FLICK_MAX_MS = 260;

  const onPointerDown = (e) => {
    if (isAnimatingOut) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('[data-no-flip], button, a, input')) return;

    // すでに別の指で操作中なら無視
    if (activePointerId !== null) return;

    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    dx = 0;
    dy = 0;
    maxDist = 0;

    // 戻りアニメーション途中でも即座に追従を再開できるよう transition を切る
    wrapper.style.transition = 'none';

    try {
      wrapper.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onPointerMove = (e) => {
    if (activePointerId !== e.pointerId || isAnimatingOut) return;

    dx = e.clientX - startX;
    dy = e.clientY - startY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) maxDist = dist;

    // 指を離すまでは、ただひたすら指の位置に1:1で追従する
    const rotateDeg = dx * 0.035;
    wrapper.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${rotateDeg}deg)`;

    if (dx > SWIPE_THRESHOLD) {
      tintRight.style.opacity = '1';
      tintLeft.style.opacity = '0';
      wrapper.classList.add('fc-glow-right');
      wrapper.classList.remove('fc-glow-left');
      badgeRight?.classList.add('is-ready');
      badgeLeft?.classList.remove('is-ready');
    } else if (dx < -SWIPE_THRESHOLD) {
      tintLeft.style.opacity = '1';
      tintRight.style.opacity = '0';
      wrapper.classList.add('fc-glow-left');
      wrapper.classList.remove('fc-glow-right');
      badgeLeft?.classList.add('is-ready');
      badgeRight?.classList.remove('is-ready');
    } else {
      wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
      badgeRight?.classList.remove('is-ready');
      badgeLeft?.classList.remove('is-ready');
      if (dx > 8) {
        tintRight.style.opacity = String(((dx - 8) / (SWIPE_THRESHOLD - 8)) * 0.6);
        tintLeft.style.opacity = '0';
      } else if (dx < -8) {
        tintLeft.style.opacity = String(((Math.abs(dx) - 8) / (SWIPE_THRESHOLD - 8)) * 0.6);
        tintRight.style.opacity = '0';
      } else {
        tintRight.style.opacity = '0';
        tintLeft.style.opacity = '0';
      }
    }
  };

  const releasePointer = (e, wasCancelled = false) => {
    if (activePointerId !== e.pointerId) return;
    activePointerId = null;

    try {
      if (wrapper.hasPointerCapture(e.pointerId)) {
        wrapper.releasePointerCapture(e.pointerId);
      }
    } catch {}

    if (isAnimatingOut) return;

    if (wasCancelled) {
      snapBackToCenter();
      return;
    }

    // ほとんど動かずに離した場合はタップとしてカードを裏返す
    if (maxDist < 10) {
      resetVisualIndicators();
      wrapper.style.transition = 'none';
      wrapper.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg)';
      toggleFlip();
      return;
    }

    const elapsed = performance.now() - startTime;
    const isQuickFlick = elapsed <= FLICK_MAX_MS;

    // 離した瞬間の最終座標で判定
    if (dx > SWIPE_THRESHOLD || (isQuickFlick && dx > FLICK_THRESHOLD)) {
      triggerSwipeResult('right', dy);
    } else if (dx < -SWIPE_THRESHOLD || (isQuickFlick && dx < -FLICK_THRESHOLD)) {
      triggerSwipeResult('left', dy);
    } else {
      snapBackToCenter();
    }
  };

  const onPointerUp = (e) => releasePointer(e, false);
  const onPointerCancel = (e) => releasePointer(e, true);

  wrapper.addEventListener('pointerdown', onPointerDown);
  wrapper.addEventListener('pointermove', onPointerMove);
  wrapper.addEventListener('pointerup', onPointerUp);
  wrapper.addEventListener('pointercancel', onPointerCancel);

  // キーボードショートカット
  const onKeyDown = (e) => {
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

  window.addEventListener('keydown', onKeyDown);

  activeCleanupFn = () => {
    wrapper.removeEventListener('touchmove', preventTouchScroll);
    wrapper.removeEventListener('pointerdown', onPointerDown);
    wrapper.removeEventListener('pointermove', onPointerMove);
    wrapper.removeEventListener('pointerup', onPointerUp);
    wrapper.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown);
  };

  return {
    flip: toggleFlip,
    swipeRight: () => triggerSwipeResult('right'),
    swipeLeft: () => triggerSwipeResult('left')
  };
}
