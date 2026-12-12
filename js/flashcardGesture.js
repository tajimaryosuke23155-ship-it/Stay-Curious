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
      touch-action: none !important;
    }
    #flashcard-gesture-mount .fc-scene {
      flex: 1 1 0%;
      min-height: 0;
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      touch-action: none !important;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper {
      flex: 1 1 0%;
      min-height: 0;
      height: 100% !important;
      max-height: 100% !important;
      width: 100%;
      border-radius: 1.5rem;
      touch-action: none !important;
      user-select: none !important;
      -webkit-user-select: none !important;
      -webkit-touch-callout: none !important;
      will-change: transform;
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-right {
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.85), 0 18px 36px -10px rgba(16, 185, 129, 0.3);
    }
    #flashcard-gesture-mount .fc-swipe-wrapper.fc-glow-left {
      box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.85), 0 18px 36px -10px rgba(244, 63, 94, 0.3);
    }
    #flashcard-gesture-mount .fc-card-inner {
      height: 100% !important;
      min-height: 0 !important;
      touch-action: none !important;
    }
    #flashcard-gesture-mount .fc-face {
      height: 100% !important;
      min-height: 0 !important;
      padding: 1.5rem 1.5rem 2.5rem !important;
      overflow-y: auto;
      touch-action: none !important;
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
      pointer-events: none;
    }
    #flashcard-gesture-mount .fc-tint-badge {
      transition: transform 0.14s ease-out;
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

  wrapper.addEventListener('dragstart', (e) => e.preventDefault());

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

  function snapBackToCenter() {
    wrapper.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
    wrapper.style.transform = 'translate(0px, 0px) rotate(0deg)';
    wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
    badgeRight?.classList.remove('is-ready');
    badgeLeft?.classList.remove('is-ready');
    tintRight.style.opacity = '0';
    tintLeft.style.opacity = '0';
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

  // 最初にタップ・クリックした基準座標 A (startX, startY) と最終位置 (currentX, currentY) のみで判定
  let isDragging = false;
  let activeTouchId = null;
  let activeMouse = false;
  let startX = 0; // 点AのX座標
  let startY = 0; // 点AのY座標
  let currentX = 0; // 点AからのX差分
  let currentY = 0; // 点AからのY差分
  let maxDistanceFromA = 0; // 一度でも点Aからどれだけ離れたか（タップかドラッグかの判別用）

  // 点Aからの横方向しきい値（この範囲内ならキャンセル、超えたら右/左へ飛ぶ）
  const DEADZONE_X = 32;

  function beginDragAt(clientX, clientY) {
    if (isAnimatingOut) return;
    isDragging = true;
    startX = clientX;
    startY = clientY;
    currentX = 0;
    currentY = 0;
    maxDistanceFromA = 0;
    wrapper.style.transition = 'none';
    wrapper.classList.add('is-dragging');
  }

  function updateDragAt(clientX, clientY) {
    if (!isDragging || isAnimatingOut) return;

    const dx = clientX - startX;
    const dy = clientY - startY;
    currentX = dx;
    currentY = dy;

    const dist = Math.hypot(dx, dy);
    if (dist > maxDistanceFromA) maxDistanceFromA = dist;

    // 上下左右すべての方向に、点Aからの差分ぶんだけ100%追従する
    const rotateDeg = dx * 0.04;
    wrapper.style.transform = `translate(${dx}px, ${dy}px) rotate(${rotateDeg}deg)`;

    // 点Aから見た現在の位置関係だけで色と枠線を表示
    if (dx > DEADZONE_X) {
      tintRight.style.opacity = '1';
      tintLeft.style.opacity = '0';
      wrapper.classList.add('fc-glow-right');
      wrapper.classList.remove('fc-glow-left');
      badgeRight?.classList.add('is-ready');
      badgeLeft?.classList.remove('is-ready');
    } else if (dx < -DEADZONE_X) {
      tintLeft.style.opacity = '1';
      tintRight.style.opacity = '0';
      wrapper.classList.add('fc-glow-left');
      wrapper.classList.remove('fc-glow-right');
      badgeLeft?.classList.add('is-ready');
      badgeRight?.classList.remove('is-ready');
    } else {
      // 点Aの近く（キャンセル圏内）：色や枠の光は消して「ここなら戻れる」ことがすぐ分かるようにする
      wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
      badgeRight?.classList.remove('is-ready');
      badgeLeft?.classList.remove('is-ready');
      if (dx > 6) {
        tintRight.style.opacity = String((dx / DEADZONE_X) * 0.55);
        tintLeft.style.opacity = '0';
      } else if (dx < -6) {
        tintLeft.style.opacity = String((Math.abs(dx) / DEADZONE_X) * 0.55);
        tintRight.style.opacity = '0';
      } else {
        tintRight.style.opacity = '0';
        tintLeft.style.opacity = '0';
      }
    }
  }

  function finishDragAt() {
    if (!isDragging) return;
    isDragging = false;
    wrapper.classList.remove('is-dragging');

    // 点Aからほとんど動かずに離した場合はタップとして裏返す
    if (maxDistanceFromA < 10) {
      wrapper.style.transition = '';
      wrapper.style.transform = '';
      wrapper.classList.remove('fc-glow-right', 'fc-glow-left');
      tintRight.style.opacity = '0';
      tintLeft.style.opacity = '0';
      toggleFlip();
      return;
    }

    // 点Aに対して最終的にどの位置で指が離れたかだけで判定
    if (currentX > DEADZONE_X) {
      triggerSwipeResult('right', currentY);
    } else if (currentX < -DEADZONE_X) {
      triggerSwipeResult('left', currentY);
    } else {
      // 点Aの近く（-32px 〜 +32px）で指が離れた場合は動かず元の位置に戻る
      snapBackToCenter();
    }
  }

  // --- タッチ操作（iPad / iPhone / Android）: Safariの縦スクロール横取りを完全に防止 ---
  wrapper.addEventListener('touchstart', (e) => {
    if (isAnimatingOut || activeTouchId !== null) return;
    if (e.target.closest('[data-no-flip], button, a, input')) return;
    if (e.touches.length !== 1) return;

    const t = e.touches[0];
    activeTouchId = t.identifier;
    beginDragAt(t.clientX, t.clientY);
  }, { passive: true });

  wrapper.addEventListener('touchmove', (e) => {
    if (activeTouchId === null || !isDragging) return;
    const t = [...e.touches].find(touch => touch.identifier === activeTouchId);
    if (!t) return;

    // iPadOS Safariが上下スワイプをページスクロールと誤認してキャンセルするのを阻止
    if (e.cancelable) e.preventDefault();
    updateDragAt(t.clientX, t.clientY);
  }, { passive: false });

  wrapper.addEventListener('touchend', (e) => {
    if (activeTouchId === null) return;
    const t = [...e.changedTouches].find(touch => touch.identifier === activeTouchId);
    if (!t) return;

    activeTouchId = null;
    updateDragAt(t.clientX, t.clientY);
    finishDragAt();
  }, { passive: true });

  wrapper.addEventListener('touchcancel', () => {
    if (activeTouchId === null) return;
    activeTouchId = null;
    isDragging = false;
    wrapper.classList.remove('is-dragging');
    snapBackToCenter();
  }, { passive: true });

  // --- マウス・Apple Pencil操作（PC / iPadトラックパッド・ペン） ---
  wrapper.addEventListener('mousedown', (e) => {
    if (isAnimatingOut || activeTouchId !== null) return;
    if (e.button !== 0) return;
    if (e.target.closest('[data-no-flip], button, a, input')) return;

    activeMouse = true;
    beginDragAt(e.clientX, e.clientY);
  });

  window.addEventListener('mousemove', (e) => {
    if (!activeMouse || !isDragging) return;
    updateDragAt(e.clientX, e.clientY);
  });

  window.addEventListener('mouseup', (e) => {
    if (!activeMouse) return;
    activeMouse = false;
    updateDragAt(e.clientX, e.clientY);
    finishDragAt();
  });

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
