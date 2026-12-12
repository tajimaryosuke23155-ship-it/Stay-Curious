// js/study.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { updateUrlParams, showView } from './router.js';
import { loadCardsAndStats } from './deckDetail.js';
import { loadFolderDecksAndSelector } from './folders.js';
import { prepareCardsForStudy, renderStudyResultScreen, openStudySetupModal, getThreeWayLabels } from './studyOptions.js';
import { mountInteractiveFlashcard, cleanupFlashcardGestures } from './flashcardGesture.js';
import { sanitizeRichHtml, stripHtmlToText, getFontClass } from './richText.js';
import { renderCardImageHtml } from './imageUpload.js';
import { applyLiveTestSettings } from './testMode.js';
import { triggerSessionCompleteEffect, ensureSoundToggleInStudyPopover } from './studyEffects.js';
import {
  startWholeSessionTimer,
  startPerQuestionTimer,
  stopAllStudyTimers,
  stopQuestionTimerOnly,
  ensureTimerControlsInPopover
} from './studyTimer.js';

const MAX_RESPONSE_TIME_MS = 120000; // 放置対策：1問あたり最大2分(120,000ms)で上限キャップ
let currentQuestionStartedAt = 0;

export function beginQuestionResponseTimer() {
  currentQuestionStartedAt = performance.now();
}

export function consumeQuestionResponseTimeMs() {
  if (!currentQuestionStartedAt || currentQuestionStartedAt <= 0) return null;
  const elapsed = Math.round(performance.now() - currentQuestionStartedAt);
  currentQuestionStartedAt = 0;
  return Math.max(100, Math.min(MAX_RESPONSE_TIME_MS, elapsed));
}

function getContextPoolCards() {
  if (state.studyContext === 'folder') {
    return {
      all: state.folderAllCards || [],
      weak: state.folderWeakCards || []
    };
  }
  return {
    all: state.currentCards || [],
    weak: state.weakCards || []
  };
}

function getScopeLabel(scope, context) {
  const prefix = context === 'folder' && state.currentFolder ? `📁 ${state.currentFolder.title}・` : '';
  if (scope === 'starred') return `${prefix}⭐ 星付き`;
  if (scope === 'weak') return `${prefix}🔥 苦手`;
  return `${prefix}全問学習`;
}

function getDynamicCardFontSize(htmlContent, hasImage = false, isBack = false) {
  const plainLen = stripHtmlToText(htmlContent || '').trim().length;
  if (hasImage) {
    if (plainLen <= 15) return 'text-xl sm:text-3xl md:text-4xl';
    if (plainLen <= 50) return 'text-lg sm:text-2xl md:text-3xl';
    return 'text-base sm:text-xl md:text-2xl';
  }
  if (!isBack) {
    if (plainLen <= 12) return 'text-3xl sm:text-5xl md:text-6xl';
    if (plainLen <= 35) return 'text-2xl sm:text-4xl md:text-5xl';
    if (plainLen <= 80) return 'text-xl sm:text-3xl md:text-4xl';
    return 'text-lg sm:text-xl md:text-2xl';
  } else {
    if (plainLen <= 15) return 'text-3xl sm:text-4xl md:text-5xl';
    if (plainLen <= 45) return 'text-xl sm:text-3xl md:text-4xl';
    if (plainLen <= 90) return 'text-lg sm:text-2xl md:text-3xl';
    return 'text-base sm:text-lg md:text-xl';
  }
}

function computeSlowCorrectCards(timings = [], answeredCount = 0) {
  const correctTimings = timings.filter(t => t.isCorrect && t.timeMs > 0);
  if (correctTimings.length < 2) return [];
  const avgMs = correctTimings.reduce((acc, t) => acc + t.timeMs, 0) / correctTimings.length;
  const thresholdMs = Math.max(5000, avgMs * 1.5);
  return correctTimings
    .filter(t => t.timeMs >= thresholdMs)
    .sort((a, b) => b.timeMs - a.timeMs);
}

function finishStudySessionEarlyByTimeout() {
  stopAllStudyTimers();
  cleanupFlashcardGestures();
  const container = document.getElementById('study-card-container');
  const total = state.studyQueue.length;
  const stats = state.studySessionStats;
  updateStudyProgressUI(state.currentStudyIndex, total, 'bg-amber-500');
  container.classList.remove('overflow-hidden');
  container.classList.add('overflow-y-auto');
  renderStudyResultScreen(
    container,
    {
      totalCount: total,
      correctCount: stats.correctCount,
      wrongCards: stats.wrongCards,
      modeLabel: `${state.studyModeLabel}（時間終了）`,
      totalTimeMs: stats.totalTimeMs || 0,
      answeredCount: stats.answeredCount || 0,
      slowCorrectCards: computeSlowCorrectCards(stats.timings, stats.answeredCount)
    },
    {
      onRetryWrong: () => {
        startQuizSession(stats.wrongCards, {
          isWeakMode: true,
          scope: 'weak',
          modeLabel: '間違えた問題の復習',
          context: state.studyContext,
          skipPushState: true
        });
      },
      onRetryAll: () => {
        startQuizSession(state.studySourceCards, {
          isWeakMode: state.isWeakReviewMode,
          scope: state.studyScope,
          modeLabel: state.studyModeLabel,
          context: state.studyContext,
          skipPushState: true
        });
      },
      onBack: () => exitStudyToOrigin()
    }
  );
  triggerSessionCompleteEffect(container, {
    totalCount: total,
    correctCount: stats.correctCount
  });
}

export function syncLiveStudySettingsUI() {
  const isTest = state.studyActivityType === 'test';
  ensureTimerControlsInPopover({
    hideActionSelect: isTest,
    onTimerChanged: (kind) => {
      if (kind === 'whole') {
        if (isTest) {
          applyLiveTestSettings(state.studyScope);
        } else {
          startWholeSessionTimer({ onWholeTimeout: finishStudySessionEarlyByTimeout });
        }
      } else if (kind === 'question') {
        if (isTest) {
          applyLiveTestSettings(state.studyScope);
        } else {
          renderCurrentQuestion();
        }
      }
    }
  });
  ensureSoundToggleInStudyPopover();

  const shuffleChk = document.getElementById('live-opt-shuffle');
  const reverseChk = document.getElementById('live-opt-reverse');
  if (shuffleChk) shuffleChk.checked = Boolean(state.studyOptions.shuffle);
  if (reverseChk) reverseChk.checked = Boolean(state.studyOptions.reverse);

  const pools = getContextPoolCards();
  const starredCount = pools.all.filter(c => state.starredCardIds.has(c.id)).length;
  const weakCount = pools.weak.length;

  document.querySelectorAll('.live-scope-btn').forEach(btn => {
    const scope = btn.dataset.liveScope;
    const isActive = state.studyScope === scope;
    let isDisabled = false;
    if (scope === 'starred' && starredCount === 0) isDisabled = true;
    if (scope === 'weak' && weakCount === 0) isDisabled = true;

    btn.disabled = isDisabled;
    if (isDisabled) {
      btn.className = 'live-scope-btn py-2 px-2 rounded-xl text-xs font-bold border border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed text-center';
    } else if (isActive) {
      btn.className = 'live-scope-btn py-2 px-2 rounded-xl text-xs font-extrabold border-2 border-indigo-600 bg-indigo-50 text-indigo-700 text-center transition';
    } else {
      btn.className = 'live-scope-btn py-2 px-2 rounded-xl text-xs font-bold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-center transition';
    }
  });

  const threeWayGroup = document.getElementById('live-three-way-group');
  const hasThreeWay = pools.all.some(c => c.card_type === 'three_way');
  if (threeWayGroup) {
    threeWayGroup.classList.toggle('hidden', !hasThreeWay);
    if (hasThreeWay) {
      const labels = getThreeWayLabels(pools.all);
      const currentPair = state.studyOptions.threeWayPair || 'ab';
      const pairTextMap = {
        ab: `${labels.a}→${labels.b}`,
        ac: `${labels.a}→${labels.c}`,
        bc: `${labels.b}→${labels.c}`
      };
      document.querySelectorAll('.live-pair-btn').forEach(btn => {
        const pair = btn.dataset.livePair;
        btn.textContent = pairTextMap[pair] || pair;
        btn.title = pairTextMap[pair] || pair;
        const active = pair === currentPair;
        btn.className = active
          ? 'live-pair-btn py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold border-2 border-teal-600 bg-teal-50 text-teal-800 text-center truncate transition'
          : 'live-pair-btn py-1.5 px-1.5 rounded-xl text-[11px] font-bold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-center truncate transition';
      });
    }
  }
}

export function startQuizSession(cardsList, config = {}) {
  const {
    isWeakMode = false,
    scope = isWeakMode ? 'weak' : 'all',
    modeLabel = getScopeLabel(scope, config.context || 'deck'),
    context = 'deck',
    skipPushState = false
  } = typeof config === 'boolean'
    ? { isWeakMode: config, skipPushState: arguments[2] || false }
    : config;

  if (!cardsList || cardsList.length === 0) return;

  cleanupFlashcardGestures();
  stopAllStudyTimers();

  state.studyContext = context;
  state.studyActivityType = 'study';
  state.studyScope = scope;
  state.isWeakReviewMode = scope === 'weak' || isWeakMode;
  state.studyModeLabel = modeLabel;
  state.studySourceCards = [...cardsList];
  state.studyQueue = prepareCardsForStudy(cardsList, state.studyOptions);
  state.currentStudyIndex = 0;
  state.studyHistory = [];
  state.studySessionStats = {
    correctCount: 0,
    wrongCards: [],
    totalTimeMs: 0,
    answeredCount: 0,
    timings: []
  };

  if (!skipPushState) {
    if (context === 'folder' && state.currentFolder) {
      updateUrlParams({ folder: state.currentFolder.id, mode: state.isWeakReviewMode ? 'weak' : 'study' });
    } else if (state.currentDeck) {
      const base = state.currentDeck.share_id && !state.isDeckOwner
        ? { share: state.currentDeck.share_id }
        : { deck: state.currentDeck.id };
      updateUrlParams({ ...base, mode: state.isWeakReviewMode ? 'weak' : 'study' });
    }
  }

  const modeBadge = document.getElementById('study-mode-badge');
  modeBadge.textContent = modeLabel;
  modeBadge.className = scope === 'weak'
    ? 'hidden sm:inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 truncate'
    : scope === 'starred'
      ? 'hidden sm:inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 truncate'
      : 'hidden sm:inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 truncate';

  document.body.classList.add('is-studying-mode');
  syncLiveStudySettingsUI();
  showView('study');
  startWholeSessionTimer({ onWholeTimeout: finishStudySessionEarlyByTimeout });
  renderCurrentQuestion();
}

export async function recordLearningLog(cardId, isCorrect, responseTimeMs = null) {
  if (!state.currentUser) return;
  const row = {
    user_id: state.currentUser.id,
    card_id: cardId,
    is_correct: isCorrect
  };
  if (typeof responseTimeMs === 'number' && responseTimeMs > 0) {
    row.response_time_ms = Math.round(responseTimeMs);
  }
  await supabaseClient.from('learning_logs').insert([row]);
}

function recordSessionQuestionTiming(card, isCorrect, timeMs) {
  if (!state.studySessionStats) return;
  const safeMs = typeof timeMs === 'number' && timeMs > 0 ? timeMs : 0;
  state.studySessionStats.totalTimeMs = (state.studySessionStats.totalTimeMs || 0) + safeMs;
  state.studySessionStats.answeredCount = (state.studySessionStats.answeredCount || 0) + 1;
  if (!Array.isArray(state.studySessionStats.timings)) {
    state.studySessionStats.timings = [];
  }
  state.studySessionStats.timings.push({ card, isCorrect, timeMs: safeMs });
}

function renderCardStarButton(cardId) {
  const isStarred = state.starredCardIds.has(cardId);
  return `
    <button type="button" data-no-flip data-star-card-id="${cardId}" onclick="window.handleToggleStar('${cardId}')"
      class="text-2xl leading-none p-1 rounded-lg transition ${isStarred ? 'text-amber-400 hover:text-amber-500' : 'text-slate-300 hover:text-amber-400'}"
      title="${isStarred ? '星マークを外す' : '星マークをつける'}">
      ${isStarred ? '★' : '☆'}
    </button>
  `;
}

function undoLastFlashcard() {
  if (!state.studyHistory || state.studyHistory.length === 0) return;
  stopQuestionTimerOnly();
  const last = state.studyHistory.pop();
  if (last.wasCorrect) {
    state.studySessionStats.correctCount = Math.max(0, state.studySessionStats.correctCount - 1);
  } else {
    state.studySessionStats.wrongCards.pop();
  }
  if (last.timeMs) {
    state.studySessionStats.totalTimeMs = Math.max(0, (state.studySessionStats.totalTimeMs || 0) - last.timeMs);
  }
  state.studySessionStats.answeredCount = Math.max(0, (state.studySessionStats.answeredCount || 0) - 1);
  if (Array.isArray(state.studySessionStats.timings)) {
    state.studySessionStats.timings.pop();
  }
  state.lastUndoDirection = last.wasCorrect ? 'right' : 'left';
  state.currentStudyIndex = Math.max(0, state.currentStudyIndex - 1);
  renderCurrentQuestion();
}

function updateStudyProgressUI(currentIndex, total, accentColorClass = 'bg-indigo-500') {
  const textEl = document.getElementById('study-progress');
  const barEl = document.getElementById('study-progress-bar');
  if (textEl) {
    textEl.textContent = currentIndex >= total ? `${total} / ${total}` : `${currentIndex + 1} / ${total}`;
  }
  if (barEl) {
    const pct = total > 0 ? Math.min(100, Math.round((currentIndex / total) * 100)) : 0;
    barEl.className = `h-full ${accentColorClass} rounded-full transition-all duration-300 ease-out`;
    barEl.style.width = `${pct}%`;
  }
}

export function renderCurrentQuestion() {
  cleanupFlashcardGestures();
  stopQuestionTimerOnly();
  const container = document.getElementById('study-card-container');
  const total = state.studyQueue.length;

  if (state.currentStudyIndex >= total) {
    stopAllStudyTimers();
    updateStudyProgressUI(total, total, 'bg-emerald-500');
    container.classList.remove('overflow-hidden');
    container.classList.add('overflow-y-auto');
    const stats = state.studySessionStats;
    renderStudyResultScreen(
      container,
      {
        totalCount: total,
        correctCount: stats.correctCount,
        wrongCards: stats.wrongCards,
        modeLabel: state.studyModeLabel,
        totalTimeMs: stats.totalTimeMs || 0,
        answeredCount: stats.answeredCount || total,
        slowCorrectCards: computeSlowCorrectCards(stats.timings, stats.answeredCount)
      },
      {
        onRetryWrong: () => {
          startQuizSession(stats.wrongCards, {
            isWeakMode: true,
            scope: 'weak',
            modeLabel: '間違えた問題の復習',
            context: state.studyContext,
            skipPushState: true
          });
        },
        onRetryAll: () => {
          startQuizSession(state.studySourceCards, {
            isWeakMode: state.isWeakReviewMode,
            scope: state.studyScope,
            modeLabel: state.studyModeLabel,
            context: state.studyContext,
            skipPushState: true
          });
        },
        onBack: () => exitStudyToOrigin()
      }
    );
    triggerSessionCompleteEffect(container, {
      totalCount: total,
      correctCount: stats.correctCount
    });
    return;
  }

  container.classList.remove('overflow-y-auto');
  container.classList.add('overflow-hidden');
  updateStudyProgressUI(state.currentStudyIndex, total, 'bg-indigo-500');

  const card = state.studyQueue[state.currentStudyIndex];
  const fontClass = getFontClass(card.content?.font);
  const pools = getContextPoolCards();
  const isWeakCard = pools.weak.some(w => w.id === card.id);
  const weakBadge = isWeakCard
    ? `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/90">🔥 要復習</span>`
    : '';
  const metaBadge = (card.page_number !== null || card.question_number)
    ? `<span class="text-xs font-semibold text-slate-400">${card.page_number !== null ? `P.${card.page_number}` : ''} ${card.question_number ? escapeHtml(card.question_number) : ''}</span>`
    : '';
  const tagsBadges = Array.isArray(card.tags) && card.tags.length > 0
    ? card.tags.map(t => `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80">#${escapeHtml(t)}</span>`).join('')
    : '';
  const threeWayBadge = card._threeWayMeta
    ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">${escapeHtml(card._threeWayMeta.questionLabel)} → ${escapeHtml(card._threeWayMeta.answerLabel)}</span>`
    : '';

  const headerBar = `
    <div class="shrink-0 flex justify-between items-center mb-1.5 sm:mb-2 min-h-[36px]">
      <div class="flex flex-wrap items-center gap-1.5">
        ${weakBadge}
        ${metaBadge}
        ${tagsBadges}
        ${threeWayBadge}
        ${card._isReversed && !card._threeWayMeta ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-600">⇄ 表裏反転</span>' : ''}
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <div id="study-question-timer-wrap" class="hidden inline-flex items-center justify-center"></div>
        ${renderCardStarButton(card.id)}
      </div>
    </div>
  `;

  // 問題表示時刻を記録
  beginQuestionResponseTimer();

  if (card.card_type === 'basic') {
    const canUndo = state.studyHistory && state.studyHistory.length > 0;
    const tw = card._threeWayMeta;
    const frontTag = tw ? escapeHtml(tw.questionLabel) : 'QUESTION';
    const backTag = tw ? escapeHtml(tw.answerLabel) : 'ANSWER';
    const frontSizeClass = getDynamicCardFontSize(card.content.front, Boolean(card.content.frontImage), false);
    const backSizeClass = getDynamicCardFontSize(card.content.back, Boolean(card.content.backImage), true);

    const extraBackHtml = tw && (tw.extraHtml || tw.extraImage)
      ? `
        <div class="mt-4 pt-3 border-t border-emerald-200/70 max-w-3xl w-full text-center">
          <span class="inline-block text-[11px] font-bold px-2 py-0.5 rounded bg-white/80 text-slate-600 border border-slate-200/70 mb-1">📌 ${escapeHtml(tw.extraLabel)}</span>
          ${renderCardImageHtml(tw.extraImage, 'max-h-24')}
          <div class="text-sm md:text-base text-slate-600 whitespace-pre-wrap ${fontClass}">${sanitizeRichHtml(tw.extraHtml)}</div>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="flex-1 min-h-0 flex flex-col">
        ${headerBar}
        <div id="flashcard-gesture-mount" class="flex-1 min-h-0 w-full"></div>
      </div>

      <div class="shrink-0 pt-2.5 sm:pt-3 pb-1 w-full">
        <div class="grid grid-cols-2 gap-2.5 sm:gap-4">
          <button id="judge-wrong-btn" type="button" class="bg-rose-500 hover:bg-rose-600 active:scale-[0.98] text-white font-bold py-3 sm:py-3.5 rounded-2xl shadow-sm transition flex items-center justify-center gap-1.5 text-sm sm:text-base">
            <span>× もう一度</span>
            <span class="hidden sm:inline text-xs opacity-75 font-mono">(←)</span>
          </button>
          <button id="judge-correct-btn" type="button" class="bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold py-3 sm:py-3.5 rounded-2xl shadow-sm transition flex items-center justify-center gap-1.5 text-sm sm:text-base">
            <span>○ 覚えた</span>
            <span class="hidden sm:inline text-xs opacity-75 font-mono">(→)</span>
          </button>
        </div>

        <div class="mt-2 text-center min-h-[34px] flex items-center justify-center">
          ${canUndo ? `
            <button id="flashcard-undo-btn" type="button"
              class="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white hover:bg-slate-100 active:scale-95 text-slate-700 hover:text-slate-900 border border-slate-300 shadow-2xs text-xs font-extrabold transition">
              <span class="text-sm leading-none">↺</span>
              <span>1つ前のカードに戻る</span>
              <span class="hidden sm:inline text-[10px] font-mono px-1.5 py-0.2 bg-slate-100 rounded text-slate-500">Z</span>
            </button>
          ` : `
            <span class="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-slate-100/70 text-slate-300 border border-slate-200/60 text-xs font-bold select-none">
              <span class="text-sm leading-none">↺</span>
              <span>1つ前のカードに戻る</span>
            </span>
          `}
        </div>
      </div>
    `;

    const handleKnow = () => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      state.studySessionStats.correctCount++;
      recordSessionQuestionTiming(card, true, elapsedMs);
      state.studyHistory.push({ card, wasCorrect: true, timeMs: elapsedMs || 0 });
      recordLearningLog(card.id, true, elapsedMs).catch(err => console.error(err));
      state.currentStudyIndex++;
      renderCurrentQuestion();
    };

    const handleDontKnow = () => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      state.studySessionStats.wrongCards.push(card);
      recordSessionQuestionTiming(card, false, elapsedMs);
      state.studyHistory.push({ card, wasCorrect: false, timeMs: elapsedMs || 0 });
      recordLearningLog(card.id, false, elapsedMs).catch(err => console.error(err));
      state.currentStudyIndex++;
      renderCurrentQuestion();
    };

    const undoDir = state.lastUndoDirection || null;
    state.lastUndoDirection = null;

    const mountEl = document.getElementById('flashcard-gesture-mount');
    const gestureCtrl = mountInteractiveFlashcard(mountEl, {
      frontHtml: `
        <span class="text-xs font-extrabold text-indigo-600 uppercase tracking-widest mb-3">${frontTag}</span>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-48 sm:max-h-64')}
        <div class="${frontSizeClass} font-bold text-slate-800 text-center whitespace-pre-wrap leading-snug max-w-4xl ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
      `,
      backHtml: `
        <span class="text-xs font-extrabold text-emerald-700 uppercase tracking-widest mb-3">${backTag}</span>
        ${renderCardImageHtml(card.content.backImage, 'max-h-48 sm:max-h-64')}
        <div class="${backSizeClass} font-bold text-slate-800 text-center whitespace-pre-wrap leading-snug max-w-4xl ${fontClass}">${sanitizeRichHtml(card.content.back)}</div>
        ${extraBackHtml}
      `,
      onKnow: handleKnow,
      onDontKnow: handleDontKnow,
      onUndo: canUndo ? undoLastFlashcard : null,
      undoFromDirection: undoDir
    });

    document.getElementById('judge-wrong-btn').addEventListener('click', () => {
      gestureCtrl.swipeLeft();
    });
    document.getElementById('judge-correct-btn').addEventListener('click', () => {
      gestureCtrl.swipeRight();
    });
    const undoBtn = document.getElementById('flashcard-undo-btn');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        cleanupFlashcardGestures();
        undoLastFlashcard();
      });
    }

    startPerQuestionTimer({
      onQuestionTimeout: (action) => {
        if (action === 'wrong') {
          gestureCtrl.swipeLeft();
        } else {
          gestureCtrl.flip();
        }
      }
    });

  } else if (card.card_type === 'order') {
    const shuffled = shuffleArray(card.content.items);
    let selectedOrder = [];

    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-amber-600 mb-2">並べ替え問題（正しい順番にタップ）</p>
        <div class="text-xl md:text-3xl font-bold text-slate-800 mb-4 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}

        <div class="mb-4 mt-3">
          <p class="text-xs text-slate-500 mb-1">あなたの解答順:</p>
          <div id="order-selected-box" class="min-h-[52px] p-3 bg-white border border-dashed border-slate-300 rounded-xl flex flex-wrap gap-2 items-center">
            <span class="text-xs text-slate-400">下の選択肢をタップしてください</span>
          </div>
        </div>

        <div>
          <p class="text-xs text-slate-500 mb-1">選択肢:</p>
          <div id="order-pool-box" class="flex flex-wrap gap-2"></div>
        </div>

        <div id="order-result-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>

      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto flex gap-3">
        <button id="order-reset-btn" type="button" class="w-1/3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold py-3 rounded-xl transition">リセット</button>
        <button id="order-submit-btn" type="button" class="w-2/3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">解答を確定する</button>
        <button id="order-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    const selectedBox = document.getElementById('order-selected-box');
    const poolBox = document.getElementById('order-pool-box');

    function renderOrderState() {
      selectedBox.innerHTML = selectedOrder.length === 0
        ? '<span class="text-xs text-slate-400">下の選択肢をタップしてください</span>'
        : selectedOrder.map((idx, pos) => `<span class="bg-indigo-600 text-white text-sm font-semibold px-3 py-1 rounded-lg">${pos + 1}. ${escapeHtml(shuffled[idx])}</span>`).join('');

      poolBox.innerHTML = shuffled.map((text, idx) => {
        const used = selectedOrder.includes(idx);
        return `<button type="button" data-idx="${idx}" ${used ? 'disabled' : ''} class="order-choice-btn text-sm font-medium px-3.5 py-2 rounded-xl border transition ${used ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed' : 'bg-white hover:bg-indigo-50 text-slate-800 border-slate-300 shadow-2xs'}">${escapeHtml(text)}</button>`;
      }).join('');

      poolBox.querySelectorAll('.order-choice-btn:not([disabled])').forEach(btn => {
        btn.addEventListener('click', () => {
          selectedOrder.push(parseInt(btn.dataset.idx, 10));
          renderOrderState();
        });
      });
    }

    renderOrderState();

    const finishOrder = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const userAnswers = selectedOrder.map(idx => shuffled[idx]);
      const isCorrect = !forceFail && userAnswers.length === shuffled.length && userAnswers.every((val, i) => val === card.content.items[i]);
      if (isCorrect) state.studySessionStats.correctCount++;
      else state.studySessionStats.wrongCards.push(card);

      recordSessionQuestionTiming(card, isCorrect, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));

      const resultBox = document.getElementById('order-result-box');
      resultBox.classList.remove('hidden');
      resultBox.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      resultBox.innerHTML = `<p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 正解！' : '❌ 不正解…'}</p><p class="text-sm mt-1">正しい順番: ${card.content.items.map(escapeHtml).join(' → ')}</p>`;

      document.getElementById('order-reset-btn').classList.add('hidden');
      document.getElementById('order-submit-btn').classList.add('hidden');
      document.getElementById('order-next-btn').classList.remove('hidden');
    };

    document.getElementById('order-reset-btn').addEventListener('click', () => {
      selectedOrder = [];
      renderOrderState();
    });

    document.getElementById('order-submit-btn').addEventListener('click', () => {
      if (selectedOrder.length !== shuffled.length) return alert('すべての選択肢を並べ替えてから確定してください');
      finishOrder(false);
    });

    document.getElementById('order-next-btn').addEventListener('click', () => {
      state.currentStudyIndex++;
      renderCurrentQuestion();
    });

    startPerQuestionTimer({ onQuestionTimeout: () => finishOrder(true) });

  } else if (card.card_type === 'multi_element') {
    const count = card.content.answers.length;
    const inputsHtml = Array.from({ length: count }, (_, i) => `
      <div class="flex items-center gap-2.5">
        <span class="text-xs font-bold text-slate-400 w-6">${i + 1}.</span>
        <input type="text" class="multi-answer-input w-full border rounded-xl p-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-purple-500" placeholder="要素 ${i + 1} を入力">
      </div>
    `).join('');

    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-purple-600 mb-2">複数要素問題（${count}つすべて完答で正解・順不同）</p>
        <div class="text-xl md:text-3xl font-bold text-slate-800 mb-3 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}
        <div class="space-y-2.5 mt-3">${inputsHtml}</div>
        <div id="multi-result-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>

      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="multi-submit-btn" type="button" class="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 rounded-xl transition">採点する</button>
        <button id="multi-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    const finishMulti = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const userInputs = [...document.querySelectorAll('.multi-answer-input')].map(el => el.value.trim());
      const normalize = s => s.toLowerCase().replace(/\s+/g, '');
      const remainingAnswers = card.content.answers.map(normalize);
      let matchedAll = !forceFail && userInputs.every(v => v !== '');

      if (matchedAll) {
        for (const u of userInputs) {
          const idx = remainingAnswers.indexOf(normalize(u));
          if (idx === -1) { matchedAll = false; break; }
          remainingAnswers.splice(idx, 1);
        }
      }

      const isCorrect = matchedAll && remainingAnswers.length === 0;
      if (isCorrect) state.studySessionStats.correctCount++;
      else state.studySessionStats.wrongCards.push(card);

      recordSessionQuestionTiming(card, isCorrect, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));

      document.querySelectorAll('.multi-answer-input').forEach(el => { el.disabled = true; });
      const resultBox = document.getElementById('multi-result-box');
      resultBox.classList.remove('hidden');
      resultBox.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      resultBox.innerHTML = `<p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 完答・正解！' : '❌ 不正解（すべて一致で正解）'}</p><p class="text-sm mt-1">正解の要素: ${card.content.answers.map(escapeHtml).join(' / ')}</p>`;

      document.getElementById('multi-submit-btn').classList.add('hidden');
      document.getElementById('multi-next-btn').classList.remove('hidden');
    };

    document.getElementById('multi-submit-btn').addEventListener('click', () => {
      const userInputs = [...document.querySelectorAll('.multi-answer-input')].map(el => el.value.trim());
      if (userInputs.some(v => v === '')) return alert(`${count}個すべての欄を入力してください`);
      finishMulti(false);
    });

    document.getElementById('multi-next-btn').addEventListener('click', () => {
      state.currentStudyIndex++;
      renderCurrentQuestion();
    });

    startPerQuestionTimer({ onQuestionTimeout: () => finishMulti(true) });

  } else if (card.card_type === 'cloze') {
    const rawText = card.content.text;
    const answers = [];
    let blankIndex = 0;
    const questionHtml = sanitizeRichHtml(rawText).replace(/\{\{(.+?)\}\}/g, (_, ans) => {
      answers.push(stripHtmlToText(ans));
      blankIndex++;
      return `<input type="text" data-blank-idx="${blankIndex - 1}" class="cloze-blank-input inline-block w-32 md:w-44 mx-1 px-2 py-0.5 border-b-2 border-emerald-600 bg-emerald-50/50 text-center font-bold text-emerald-900 focus:outline-none focus:bg-emerald-100 rounded-t" placeholder="(${blankIndex})">`;
    });

    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-emerald-600 mb-2">穴埋め問題（空欄に入る語句を入力）</p>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}
        <div class="text-xl md:text-3xl leading-relaxed text-slate-800 bg-white p-5 md:p-7 rounded-2xl border border-slate-200 mt-2 ${fontClass}">${questionHtml}</div>
        <div id="cloze-result-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>

      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="cloze-submit-btn" type="button" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl transition">答え合わせをする</button>
        <button id="cloze-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    const finishCloze = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const inputs = [...document.querySelectorAll('.cloze-blank-input')];
      const normalize = s => s.toLowerCase().replace(/\s+/g, '');
      const isCorrect = !forceFail && inputs.every((el, idx) => normalize(el.value) === normalize(answers[idx]));

      if (isCorrect) state.studySessionStats.correctCount++;
      else state.studySessionStats.wrongCards.push(card);

      recordSessionQuestionTiming(card, isCorrect, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));

      inputs.forEach((el, idx) => {
        el.disabled = true;
        const ok = normalize(el.value) === normalize(answers[idx]);
        el.classList.add(ok ? 'bg-emerald-200' : 'bg-rose-200');
      });

      const resultBox = document.getElementById('cloze-result-box');
      resultBox.classList.remove('hidden');
      resultBox.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      resultBox.innerHTML = `<p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 全空欄正解！' : '❌ 不正解'}</p><p class="text-sm mt-1">正解: ${answers.map((a, i) => `(${i + 1}) ${escapeHtml(a)}`).join(' / ')}</p>`;

      document.getElementById('cloze-submit-btn').classList.add('hidden');
      document.getElementById('cloze-next-btn').classList.remove('hidden');
    };

    document.getElementById('cloze-submit-btn').addEventListener('click', () => {
      const inputs = [...document.querySelectorAll('.cloze-blank-input')];
      if (inputs.some(el => el.value.trim() === '')) return alert('すべての空欄を入力してください');
      finishCloze(false);
    });

    document.getElementById('cloze-next-btn').addEventListener('click', () => {
      state.currentStudyIndex++;
      renderCurrentQuestion();
    });

    startPerQuestionTimer({ onQuestionTimeout: () => finishCloze(true) });
  }
}

function handleLiveStudyOptionChange(newScope = state.studyScope) {
  if (state.studyActivityType === 'test') {
    applyLiveTestSettings(newScope);
    syncLiveStudySettingsUI();
    return;
  }

  const pools = getContextPoolCards();
  let targetCards = pools.all;
  if (newScope === 'starred') {
    targetCards = pools.all.filter(c => state.starredCardIds.has(c.id));
  } else if (newScope === 'weak') {
    targetCards = pools.weak;
  }

  if (!targetCards || targetCards.length === 0) {
    alert('選択した条件に該当するカードがありません。');
    syncLiveStudySettingsUI();
    return;
  }

  startQuizSession(targetCards, {
    isWeakMode: newScope === 'weak',
    scope: newScope,
    modeLabel: getScopeLabel(newScope, state.studyContext),
    context: state.studyContext,
    skipPushState: true
  });
}

export async function exitStudyToOrigin() {
  cleanupFlashcardGestures();
  stopAllStudyTimers();
  document.body.classList.remove('is-studying-mode');
  const popover = document.getElementById('study-settings-popover');
  if (popover) popover.classList.add('hidden');

  if (state.studyContext === 'folder' && state.currentFolder) {
    updateUrlParams({ folder: state.currentFolder.id });
    showView('folder');
    await loadFolderDecksAndSelector(state.currentFolder.id);
    return;
  }

  if (state.currentDeck) {
    const base = state.currentDeck.share_id && !state.isDeckOwner
      ? { share: state.currentDeck.share_id }
      : { deck: state.currentDeck.id };
    updateUrlParams(base);
    showView('detail');
    await loadCardsAndStats(state.currentDeck.id);
  } else {
    updateUrlParams({});
    showView('dashboard');
  }
}

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function initStudyEvents() {
  document.getElementById('start-study-btn')?.addEventListener('click', () => {
    openStudySetupModal({
      allCards: state.currentCards,
      weakCards: state.weakCards,
      title: '学習設定',
      onStart: ({ scope, selectedCards, rangeSummary }) => {
        const baseLabel = getScopeLabel(scope, 'deck');
        const modeLabel = rangeSummary ? `${baseLabel} (${rangeSummary})` : baseLabel;
        startQuizSession(selectedCards, {
          isWeakMode: scope === 'weak',
          scope,
          modeLabel,
          context: 'deck'
        });
      }
    });
  });

  const settingsBtn = document.getElementById('study-settings-toggle-btn');
  const popover = document.getElementById('study-settings-popover');
  const closePopoverBtn = document.getElementById('close-study-settings-btn');
  if (settingsBtn && popover) {
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = popover.classList.contains('hidden');
      if (willOpen) {
        syncLiveStudySettingsUI();
        popover.classList.remove('hidden');
        settingsBtn.setAttribute('aria-expanded', 'true');
      } else {
        popover.classList.add('hidden');
        settingsBtn.setAttribute('aria-expanded', 'false');
      }
    });
    closePopoverBtn?.addEventListener('click', () => {
      popover.classList.add('hidden');
      settingsBtn.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('click', (e) => {
      if (!popover.classList.contains('hidden') && !popover.contains(e.target) && !settingsBtn.contains(e.target)) {
        popover.classList.add('hidden');
        settingsBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.querySelectorAll('.live-scope-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextScope = btn.dataset.liveScope;
      if (!nextScope) return;
      handleLiveStudyOptionChange(nextScope);
    });
  });

  document.querySelectorAll('.live-pair-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextPair = btn.dataset.livePair;
      if (!nextPair) return;
      state.studyOptions.threeWayPair = nextPair;
      handleLiveStudyOptionChange(state.studyScope);
    });
  });

  document.getElementById('live-opt-shuffle')?.addEventListener('change', (e) => {
    state.studyOptions.shuffle = e.target.checked;
    handleLiveStudyOptionChange(state.studyScope);
  });
  document.getElementById('live-opt-reverse')?.addEventListener('change', (e) => {
    state.studyOptions.reverse = e.target.checked;
    handleLiveStudyOptionChange(state.studyScope);
  });

  document.getElementById('exit-study-btn').addEventListener('click', exitStudyToOrigin);
}
