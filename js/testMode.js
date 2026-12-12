// js/testMode.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { showView } from './router.js';
import {
  recordLearningLog,
  exitStudyToOrigin,
  syncLiveStudySettingsUI,
  beginQuestionResponseTimer,
  consumeQuestionResponseTimeMs
} from './study.js';
import {
  prepareCardsForStudy,
  renderStudyResultScreen,
  getThreeWayLabels,
  resolveThreeWayCard,
  collectUniqueTags,
  filterCardsByRangeAndTags
} from './studyOptions.js';
import { cleanupFlashcardGestures } from './flashcardGesture.js';
import { sanitizeRichHtml, stripHtmlToText, getFontClass } from './richText.js';
import { renderCardImageHtml } from './imageUpload.js';
import { triggerTestCorrectEffect, triggerSessionCompleteEffect } from './studyEffects.js';
import {
  getTimerPrefs,
  setPerQuestionTimer,
  setWholeSessionTimer,
  startWholeSessionTimer,
  startPerQuestionTimer,
  stopAllStudyTimers,
  stopQuestionTimerOnly
} from './studyTimer.js';
import { formatRaceTime } from './testLeaderboard.js';
import {
  playCorrectSound,
  playWrongSound,
  isSoundEnabled,
  toggleSoundEnabled
} from './soundEffects.js';

const WRONG_PENALTY_MS = 5000; // 不正解1回あたりのペナルティー（+5.0秒）

let testState = {
  questions: [],
  currentIndex: 0,
  correctCount: 0,
  streakCount: 0,
  wrongCards: [],
  totalTimeMs: 0,
  penaltyTimeMs: 0,
  answeredCount: 0,
  timings: [],
  modeLabel: '📝 テスト',
  format: 'choice',
  limitVal: 'all',
  context: 'deck',
  allPoolCards: [],
  rangeFilter: null,
  rangeSummary: '',
  isRetryWrong: false,
  personalBestMs: null
};

let activeTestKeyHandler = null;
let testStopwatchInterval = null;
let testQuestionStartedAt = null;

function formatStopwatchDisplay(ms = 0) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getCurrentStopwatchMs() {
  const base = testState.totalTimeMs || 0;
  const running = testQuestionStartedAt ? Math.max(0, performance.now() - testQuestionStartedAt) : 0;
  return base + running;
}

function updateTestStopwatchUI() {
  const el = document.getElementById('test-stopwatch-value');
  if (!el) return;
  const currentMs = getCurrentStopwatchMs();
  el.textContent = formatStopwatchDisplay(currentMs);

  // 自己ベストがある場合はペースに応じて文字色を変更（ベスト以内=エメラルド / 超過=アンバー）
  if (testState.personalBestMs && testState.personalBestMs > 0) {
    if (currentMs <= testState.personalBestMs) {
      el.className = 'text-base sm:text-lg font-black font-mono tabular-nums tracking-tight text-emerald-300';
    } else {
      el.className = 'text-base sm:text-lg font-black font-mono tabular-nums tracking-tight text-amber-300';
    }
  }
}

function triggerStopwatchPenaltyFlash(penaltyMs = WRONG_PENALTY_MS) {
  const badge = document.getElementById('test-stopwatch-badge');
  const penaltyEl = document.getElementById('test-stopwatch-penalty-pop');
  if (badge) {
    badge.classList.add('ring-2', 'ring-rose-500', 'bg-rose-950');
    setTimeout(() => {
      badge.classList.remove('ring-2', 'ring-rose-500', 'bg-rose-950');
    }, 900);
  }
  if (penaltyEl) {
    penaltyEl.textContent = `+${(penaltyMs / 1000).toFixed(1)}s`;
    penaltyEl.classList.remove('hidden');
    setTimeout(() => {
      penaltyEl.classList.add('hidden');
    }, 1600);
  }
}

function setStopwatchRunningVisual(isRunning) {
  const dot = document.getElementById('test-stopwatch-dot');
  const pausedTag = document.getElementById('test-stopwatch-paused');
  if (dot) {
    dot.className = isRunning
      ? 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0'
      : 'w-2 h-2 rounded-full bg-slate-500 shrink-0';
  }
  if (pausedTag) {
    pausedTag.classList.toggle('hidden', isRunning);
  }
}

function startTestStopwatch() {
  stopTestStopwatch();
  testQuestionStartedAt = performance.now();
  setStopwatchRunningVisual(true);
  updateTestStopwatchUI();
  testStopwatchInterval = setInterval(updateTestStopwatchUI, 100);
}

function pauseTestStopwatch() {
  if (testStopwatchInterval) {
    clearInterval(testStopwatchInterval);
    testStopwatchInterval = null;
  }
  testQuestionStartedAt = null;
  setStopwatchRunningVisual(false);
  updateTestStopwatchUI();
}

function stopTestStopwatch() {
  if (testStopwatchInterval) {
    clearInterval(testStopwatchInterval);
    testStopwatchInterval = null;
  }
  testQuestionStartedAt = null;
}

function cleanupTestKeyHandler() {
  if (activeTestKeyHandler) {
    document.removeEventListener('keydown', activeTestKeyHandler);
    activeTestKeyHandler = null;
  }
}

async function fetchPersonalBestForCurrentTest(targetType, targetId, format, questionCount, isReverse) {
  if (!state.currentUser || !targetId) return;
  try {
    const { data } = await supabaseClient
      .from('test_records')
      .select('best_time_ms')
      .eq('user_id', state.currentUser.id)
      .eq('target_type', targetType)
      .eq('target_id', targetId)
      .eq('format', format)
      .eq('question_count', questionCount)
      .eq('is_reverse', Boolean(isReverse))
      .limit(1);

    if (data && data[0]?.best_time_ms) {
      testState.personalBestMs = data[0].best_time_ms;
      const bestEl = document.getElementById('test-stopwatch-best');
      if (bestEl) {
        bestEl.textContent = `BEST ${formatRaceTime(testState.personalBestMs)}`;
        bestEl.classList.remove('hidden');
      }
      updateTestStopwatchUI();
    }
  } catch (err) {
    console.error('Failed to fetch personal best:', err);
  }
}

function updateTestProgressUI(currentIndex, total, accentColorClass = 'bg-violet-500') {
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

function computeTestSlowCorrectCards() {
  const correctTimings = (testState.timings || []).filter(t => t.isCorrect && t.timeMs > 0);
  if (correctTimings.length < 2) return [];
  const avgMs = correctTimings.reduce((acc, t) => acc + t.timeMs, 0) / correctTimings.length;
  const thresholdMs = Math.max(5000, avgMs * 1.5);
  return correctTimings
    .filter(t => t.timeMs >= thresholdMs)
    .sort((a, b) => b.timeMs - a.timeMs);
}

function hasActiveRangeFilter(filter) {
  if (!filter) return false;
  return Boolean(
    String(filter.pageFrom || '').trim() ||
    String(filter.pageTo || '').trim() ||
    String(filter.questionQuery || '').trim() ||
    (Array.isArray(filter.selectedTags) && filter.selectedTags.length > 0)
  );
}

function finishTestEarlyByWholeTimeout() {
  stopAllStudyTimers();
  stopTestStopwatch();
  cleanupTestKeyHandler();
  playWrongSound();
  const container = document.getElementById('study-card-container');
  const total = testState.questions.length;
  updateTestProgressUI(testState.currentIndex, total, 'bg-amber-500');
  container.classList.remove('overflow-hidden');
  container.classList.add('overflow-y-auto');
  renderStudyResultScreen(
    container,
    {
      totalCount: total,
      correctCount: testState.correctCount,
      wrongCards: testState.wrongCards,
      modeLabel: `${testState.modeLabel}（時間終了）`,
      totalTimeMs: testState.totalTimeMs || 0,
      penaltyTimeMs: testState.penaltyTimeMs || 0,
      answeredCount: testState.answeredCount || 0,
      slowCorrectCards: computeTestSlowCorrectCards(),
      leaderboardParams: null
    },
    {
      onRetryWrong: () => {
        startTestSession(shuffleArray(testState.wrongCards), testState.format, {
          context: testState.context,
          allPoolCards: testState.allPoolCards,
          rangeFilter: testState.rangeFilter,
          rangeSummary: testState.rangeSummary,
          isRetryWrong: true
        });
      },
      onRetryAll: () => {
        startTestSession(shuffleArray(testState.questions.map(q => q.card)), testState.format, {
          context: testState.context,
          allPoolCards: testState.allPoolCards,
          limitVal: testState.limitVal,
          scope: state.studyScope,
          rangeFilter: testState.rangeFilter,
          rangeSummary: testState.rangeSummary
        });
      },
      onBack: () => exitStudyToOrigin()
    }
  );
  triggerSessionCompleteEffect(container, {
    totalCount: total,
    correctCount: testState.correctCount
  });
}

function handleTestAnswerOutcome(card, isCorrect, container, elapsedMs = null) {
  const safeMs = typeof elapsedMs === 'number' && elapsedMs > 0 ? elapsedMs : 0;
  const penaltyMs = isCorrect ? 0 : WRONG_PENALTY_MS;

  testState.totalTimeMs = (testState.totalTimeMs || 0) + safeMs + penaltyMs;
  testState.penaltyTimeMs = (testState.penaltyTimeMs || 0) + penaltyMs;
  testState.answeredCount = (testState.answeredCount || 0) + 1;
  testState.timings.push({ card, isCorrect, timeMs: safeMs });
  pauseTestStopwatch();

  if (isCorrect) {
    testState.correctCount++;
    testState.streakCount = (testState.streakCount || 0) + 1;
    playCorrectSound(testState.streakCount);
    triggerTestCorrectEffect(container, testState.streakCount);
  } else {
    testState.streakCount = 0;
    testState.wrongCards.push(card);
    playWrongSound();
    triggerStopwatchPenaltyFlash(penaltyMs);
  }
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getAnswerPayload(card) {
  const text = stripHtmlToText(card.content?.back || '').trim();
  const image = card.content?.backImage || null;
  const key = `${text}__${image || ''}`;
  return { text, image, key, hasAnswer: Boolean(text || image) };
}

function generateChoices(targetCard, allCards) {
  const isReversed = Boolean(targetCard._isReversed);
  const threeWayPair = state.studyOptions.threeWayPair || 'ab';
  const correct = getAnswerPayload(targetCard);
  const poolMap = new Map();

  allCards.forEach(rawCard => {
    if (rawCard.id === targetCard.id) return;

    let resolved = rawCard;
    if (rawCard.card_type === 'three_way') {
      resolved = resolveThreeWayCard(rawCard, { reverse: isReversed, threeWayPair });
    } else if (rawCard.card_type === 'basic' && isReversed) {
      resolved = {
        ...rawCard,
        content: {
          ...rawCard.content,
          back: rawCard.content.front,
          backImage: rawCard.content.frontImage || null
        }
      };
    } else if (rawCard.card_type !== 'basic') {
      return;
    }

    const text = stripHtmlToText(resolved.content?.back).trim();
    const image = resolved.content?.backImage || null;
    if (!text && !image) return;
    const key = `${text}__${image || ''}`;
    if (key === correct.key) return;
    if (!poolMap.has(key)) {
      poolMap.set(key, { text, image, key, isCorrect: false });
    }
  });

  const uniqueDistractors = shuffleArray([...poolMap.values()]).slice(0, 3);
  const correctChoice = { ...correct, isCorrect: true };

  return {
    correct,
    choices: shuffleArray([correctChoice, ...uniqueDistractors])
  };
}

export function openTestSetupModal(context = 'deck') {
  const isFolder = context === 'folder';
  const allCards = isFolder ? (state.folderAllCards || []) : (state.currentCards || []);
  const weakCards = isFolder ? (state.folderWeakCards || []) : (state.weakCards || []);

  if (!allCards || allCards.length === 0) {
    return alert('テストするカードがまだありません。');
  }

  let modal = document.getElementById('test-setup-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'test-setup-modal';
    modal.className = 'fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto';
    document.body.appendChild(modal);
  }

  const weakIdSet = new Set(weakCards.map(c => c.id));
  const availableTags = collectUniqueTags(allCards);
  const hasAnyPage = allCards.some(c => c.page_number !== null && c.page_number !== undefined && c.page_number !== '');
  const hasAnyQNum = allCards.some(c => Boolean(c.question_number));
  const hasAnyRangeMeta = hasAnyPage || hasAnyQNum || availableTags.length > 0;

  const pageNums = allCards
    .map(c => c.page_number)
    .filter(p => p !== null && p !== undefined && p !== '' && !Number.isNaN(Number(p)))
    .map(Number);
  const minPagePlaceholder = pageNums.length > 0 ? `例: ${Math.min(...pageNums)}` : '開始P';
  const maxPagePlaceholder = pageNums.length > 0 ? `例: ${Math.max(...pageNums)}` : '終了P';

  const hasThreeWay = allCards.some(c => c.card_type === 'three_way');
  const labels = getThreeWayLabels(allCards);
  const currentPair = state.studyOptions.threeWayPair || 'ab';

  const timerPrefs = getTimerPrefs();
  let draftQSec = timerPrefs.perQuestionSec;
  let draftWMin = timerPrefs.wholeSessionMin;

  const rangeSectionHtml = hasAnyRangeMeta ? `
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold text-slate-700">🎯 出題範囲を絞り込む（任意）</span>
        <button type="button" id="test-reset-range-btn" class="text-[11px] font-bold text-violet-600 hover:underline">条件をリセット</button>
      </div>
      ${(hasAnyPage || hasAnyQNum) ? `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${hasAnyPage ? `
            <div>
              <label class="block text-[11px] font-bold text-slate-500 mb-1">📖 ページ範囲</label>
              <div class="flex items-center gap-1.5">
                <input type="number" id="test-page-from" placeholder="${minPagePlaceholder}"
                  class="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-violet-500">
                <span class="text-xs font-bold text-slate-400">〜</span>
                <input type="number" id="test-page-to" placeholder="${maxPagePlaceholder}"
                  class="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-violet-500">
              </div>
            </div>
          ` : ''}
          ${hasAnyQNum ? `
            <div>
              <label class="block text-[11px] font-bold text-slate-500 mb-1">🔢 問題番号（カンマ区切り可）</label>
              <input type="text" id="test-qnum-input" placeholder="例: 問1, 問3"
                class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-violet-500">
            </div>
          ` : ''}
        </div>
      ` : ''}
      ${availableTags.length > 0 ? `
        <div>
          <label class="block text-[11px] font-bold text-slate-500 mb-1.5">🏷️ 区切り・タグで絞り込み（複数選択可）</label>
          <div class="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            ${availableTags.map(tag => `
              <button type="button" data-test-tag="${escapeHtml(tag)}"
                class="test-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-violet-400 transition">
                #${escapeHtml(tag)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  ` : '';

  const threeWayHtml = hasThreeWay ? `
    <div>
      <label class="block text-xs font-bold text-teal-700 mb-1.5">🔄 3面カードの出題組み合わせ</label>
      <div class="grid grid-cols-3 gap-2">
        <label class="cursor-pointer">
          <input type="radio" name="test-three-way-pair" value="ab" ${currentPair === 'ab' ? 'checked' : ''} class="peer hidden">
          <div class="text-center py-2 px-1.5 rounded-xl border-2 border-slate-200 peer-checked:border-teal-600 peer-checked:bg-teal-50 peer-checked:text-teal-800 font-bold text-xs transition truncate" title="${escapeHtml(labels.a)} → ${escapeHtml(labels.b)}">
            ${escapeHtml(labels.a)} → ${escapeHtml(labels.b)}
          </div>
        </label>
        <label class="cursor-pointer">
          <input type="radio" name="test-three-way-pair" value="ac" ${currentPair === 'ac' ? 'checked' : ''} class="peer hidden">
          <div class="text-center py-2 px-1.5 rounded-xl border-2 border-slate-200 peer-checked:border-teal-600 peer-checked:bg-teal-50 peer-checked:text-teal-800 font-bold text-xs transition truncate" title="${escapeHtml(labels.a)} → ${escapeHtml(labels.c)}">
            ${escapeHtml(labels.a)} → ${escapeHtml(labels.c)}
          </div>
        </label>
        <label class="cursor-pointer">
          <input type="radio" name="test-three-way-pair" value="bc" ${currentPair === 'bc' ? 'checked' : ''} class="peer hidden">
          <div class="text-center py-2 px-1.5 rounded-xl border-2 border-slate-200 peer-checked:border-teal-600 peer-checked:bg-teal-50 peer-checked:text-teal-800 font-bold text-xs transition truncate" title="${escapeHtml(labels.b)} → ${escapeHtml(labels.c)}">
            ${escapeHtml(labels.b)} → ${escapeHtml(labels.c)}
          </div>
        </label>
      </div>
    </div>
  ` : '';

  modal.innerHTML = `
    <div class="bg-white rounded-2xl shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4 border border-slate-100 my-auto max-h-[92vh] overflow-y-auto">
      <div class="flex justify-between items-center border-b border-slate-100 pb-3">
        <h3 class="text-lg font-extrabold text-slate-800 flex items-center gap-2">
          <span>📝 テスト設定</span>
        </h3>
        <button type="button" id="close-test-modal-btn" class="text-slate-400 hover:text-slate-700 text-xl font-bold px-2">✕</button>
      </div>

      <div class="space-y-4 text-sm">
        ${rangeSectionHtml}

        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1.5">1. 出題対象を選択</label>
          <div class="space-y-1.5">
            <label id="test-scope-label-all" class="flex items-center justify-between p-2.5 rounded-xl border-2 border-slate-200 has-[:checked]:border-violet-600 has-[:checked]:bg-violet-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2">
                <input type="radio" name="test-scope" value="all" checked class="text-violet-600 focus:ring-violet-500">
                <span class="text-xs font-bold text-slate-800">📚 範囲内のすべて</span>
              </div>
              <span id="test-count-all" class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${allCards.length}枚</span>
            </label>
            <label id="test-scope-label-starred" class="flex items-center justify-between p-2.5 rounded-xl border-2 border-slate-200 has-[:checked]:border-amber-500 has-[:checked]:bg-amber-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2">
                <input type="radio" name="test-scope" value="starred" class="text-amber-500 focus:ring-amber-500">
                <span class="text-xs font-bold text-slate-800">⭐ 星付きだけ</span>
              </div>
              <span id="test-count-starred" class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">0枚</span>
            </label>
            <label id="test-scope-label-weak" class="flex items-center justify-between p-2.5 rounded-xl border-2 border-slate-200 has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2">
                <input type="radio" name="test-scope" value="weak" class="text-rose-500 focus:ring-rose-500">
                <span class="text-xs font-bold text-slate-800">🔥 苦手だけ</span>
              </div>
              <span id="test-count-weak" class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">0枚</span>
            </label>
          </div>
        </div>

        ${threeWayHtml}

        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1.5">2. 出題形式</label>
          <div class="grid grid-cols-3 gap-2">
            <label class="cursor-pointer">
              <input type="radio" name="test-format" value="choice" checked class="peer hidden">
              <div class="text-center py-2.5 px-2 rounded-xl border-2 border-slate-200 peer-checked:border-violet-600 peer-checked:bg-violet-50 peer-checked:text-violet-800 font-bold text-xs transition">
                🔘 選択式
              </div>
            </label>
            <label class="cursor-pointer">
              <input type="radio" name="test-format" value="written" class="peer hidden">
              <div class="text-center py-2.5 px-2 rounded-xl border-2 border-slate-200 peer-checked:border-violet-600 peer-checked:bg-violet-50 peer-checked:text-violet-800 font-bold text-xs transition">
                ⌨️ 記述中心
              </div>
            </label>
            <label class="cursor-pointer">
              <input type="radio" name="test-format" value="mixed" class="peer hidden">
              <div class="text-center py-2.5 px-2 rounded-xl border-2 border-slate-200 peer-checked:border-violet-600 peer-checked:bg-violet-50 peer-checked:text-violet-800 font-bold text-xs transition">
                🎲 ミックス
              </div>
            </label>
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1.5">3. 出題数</label>
          <div class="grid grid-cols-4 gap-2">
            ${[
              { val: 'all', label: '全問' },
              { val: '10', label: '10問' },
              { val: '20', label: '20問' },
              { val: '30', label: '30問' }
            ].map((opt, idx) => `
              <label class="cursor-pointer">
                <input type="radio" name="test-limit" value="${opt.val}" ${idx === 0 ? 'checked' : ''} class="peer hidden">
                <div class="text-center py-2 rounded-lg border border-slate-200 peer-checked:border-violet-600 peer-checked:bg-violet-600 peer-checked:text-white font-bold text-xs transition">
                  ${opt.label}
                </div>
              </label>
            `).join('')}
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2 pt-1">
          <label class="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer select-none">
            <input type="checkbox" id="test-shuffle-chk" checked class="rounded text-violet-600 focus:ring-violet-500">
            <span class="text-xs font-bold text-slate-700">🔀 シャッフル</span>
          </label>
          <label class="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer select-none">
            <input type="checkbox" id="test-reverse-chk" ${state.studyOptions.reverse ? 'checked' : ''} class="rounded text-violet-600 focus:ring-violet-500">
            <span class="text-xs font-bold text-slate-700">⇄ 表裏反転</span>
          </label>
        </div>

        <div class="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-[11px] text-amber-900 flex items-center justify-between gap-2">
          <span>🏆 タイムアタック公式ルール</span>
          <span class="font-bold">正答率80%以上で登録 / 不正解は <strong>+5.0秒</strong> 加算</span>
        </div>

        <div class="pt-2 border-t border-slate-100 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold text-slate-700">⏱ 制限時間タイマー（任意・併用可）</span>
            <span class="text-[10px] text-slate-400">0または空欄でOFF</span>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <span class="block text-[11px] font-extrabold text-amber-800">1問ごとの制限時間（秒）</span>
            <div class="flex flex-wrap items-center gap-1.5">
              ${[0, 5, 10, 15, 30].map(sec => `
                <button type="button" data-test-q-preset="${sec}"
                  class="test-q-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border transition">
                  ${sec === 0 ? 'OFF' : `${sec}秒`}
                </button>
              `).join('')}
              <div class="flex items-center gap-1 ml-auto">
                <input type="number" id="test-timer-q-input" min="0" max="600" placeholder="自由入力"
                  value="${draftQSec > 0 ? draftQSec : ''}"
                  class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500">
                <span class="text-[11px] font-bold text-slate-500">秒</span>
              </div>
            </div>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <span class="block text-[11px] font-extrabold text-violet-800">全問（全体）の制限時間（分）</span>
            <div class="flex flex-wrap items-center gap-1.5">
              ${[0, 3, 5, 10, 15].map(min => `
                <button type="button" data-test-w-preset="${min}"
                  class="test-w-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border transition">
                  ${min === 0 ? 'OFF' : `${min}分`}
                </button>
              `).join('')}
              <div class="flex items-center gap-1 ml-auto">
                <input type="number" id="test-timer-w-input" min="0" max="180" placeholder="自由入力"
                  value="${draftWMin > 0 ? draftWMin : ''}"
                  class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-violet-500">
                <span class="text-[11px] font-bold text-slate-500">分</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="flex gap-2 pt-2">
        <button type="button" id="cancel-test-modal-btn" class="w-1/3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">キャンセル</button>
        <button type="button" id="confirm-start-test-btn" class="w-2/3 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 text-white text-xs font-bold shadow transition">
          ▶ テストを開始する
        </button>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');

  const qInputEl = document.getElementById('test-timer-q-input');
  const wInputEl = document.getElementById('test-timer-w-input');

  function syncTestModalTimerButtons() {
    modal.querySelectorAll('.test-q-preset').forEach(btn => {
      const sec = Number(btn.dataset.testQPreset || 0);
      const active = draftQSec === sec;
      btn.className = active
        ? 'test-q-preset px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-amber-500 bg-amber-50 text-amber-800 transition'
        : 'test-q-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition';
    });
    modal.querySelectorAll('.test-w-preset').forEach(btn => {
      const min = Number(btn.dataset.testWPreset || 0);
      const active = draftWMin === min;
      btn.className = active
        ? 'test-w-preset px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-violet-600 bg-violet-50 text-violet-800 transition'
        : 'test-w-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition';
    });
  }
  syncTestModalTimerButtons();

  modal.querySelectorAll('.test-q-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      draftQSec = Number(btn.dataset.testQPreset || 0);
      if (qInputEl) qInputEl.value = draftQSec > 0 ? String(draftQSec) : '';
      syncTestModalTimerButtons();
    });
  });
  qInputEl?.addEventListener('input', () => {
    draftQSec = Math.max(0, Math.min(600, Math.floor(Number(qInputEl.value) || 0)));
    syncTestModalTimerButtons();
  });

  modal.querySelectorAll('.test-w-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      draftWMin = Number(btn.dataset.testWPreset || 0);
      if (wInputEl) wInputEl.value = draftWMin > 0 ? String(draftWMin) : '';
      syncTestModalTimerButtons();
    });
  });
  wInputEl?.addEventListener('input', () => {
    draftWMin = Math.max(0, Math.min(180, Math.floor(Number(wInputEl.value) || 0)));
    syncTestModalTimerButtons();
  });

  const selectedTagsSet = new Set();

  function getCurrentFilterParams() {
    return {
      pageFrom: document.getElementById('test-page-from')?.value ?? '',
      pageTo: document.getElementById('test-page-to')?.value ?? '',
      questionQuery: document.getElementById('test-qnum-input')?.value ?? '',
      selectedTags: [...selectedTagsSet]
    };
  }

  function getFilteredPools() {
    const baseCards = filterCardsByRangeAndTags(allCards, getCurrentFilterParams());
    const starred = baseCards.filter(c => state.starredCardIds.has(c.id));
    const weak = baseCards.filter(c => weakIdSet.has(c.id));
    return { baseCards, starred, weak };
  }

  function refreshTestModalCounts() {
    const { baseCards, starred, weak } = getFilteredPools();
    const countAllEl = document.getElementById('test-count-all');
    const countStarredEl = document.getElementById('test-count-starred');
    const countWeakEl = document.getElementById('test-count-weak');
    if (countAllEl) countAllEl.textContent = `${baseCards.length}枚`;
    if (countStarredEl) countStarredEl.textContent = `${starred.length}枚`;
    if (countWeakEl) countWeakEl.textContent = `${weak.length}枚`;

    const allRadio = modal.querySelector('input[name="test-scope"][value="all"]');
    const starredRadio = modal.querySelector('input[name="test-scope"][value="starred"]');
    const weakRadio = modal.querySelector('input[name="test-scope"][value="weak"]');

    const toggleRowState = (radio, labelId, count) => {
      const label = document.getElementById(labelId);
      if (!radio || !label) return;
      radio.disabled = count === 0;
      label.classList.toggle('opacity-45', count === 0);
      label.classList.toggle('cursor-not-allowed', count === 0);
      label.classList.toggle('cursor-pointer', count > 0);
      if (count === 0 && radio.checked && allRadio && baseCards.length > 0) {
        allRadio.checked = true;
      }
    };

    toggleRowState(allRadio, 'test-scope-label-all', baseCards.length);
    toggleRowState(starredRadio, 'test-scope-label-starred', starred.length);
    toggleRowState(weakRadio, 'test-scope-label-weak', weak.length);

    const confirmBtn = document.getElementById('confirm-start-test-btn');
    if (confirmBtn) confirmBtn.disabled = baseCards.length === 0;
  }

  modal.querySelectorAll('.test-tag-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.testTag;
      if (!tag) return;
      if (selectedTagsSet.has(tag)) {
        selectedTagsSet.delete(tag);
        chip.className = 'test-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-violet-400 transition';
      } else {
        selectedTagsSet.add(tag);
        chip.className = 'test-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-violet-600 bg-violet-600 text-white shadow-2xs transition';
      }
      refreshTestModalCounts();
    });
  });

  document.getElementById('test-page-from')?.addEventListener('input', refreshTestModalCounts);
  document.getElementById('test-page-to')?.addEventListener('input', refreshTestModalCounts);
  document.getElementById('test-qnum-input')?.addEventListener('input', refreshTestModalCounts);

  document.getElementById('test-reset-range-btn')?.addEventListener('click', () => {
    const pf = document.getElementById('test-page-from');
    const pt = document.getElementById('test-page-to');
    const qi = document.getElementById('test-qnum-input');
    if (pf) pf.value = '';
    if (pt) pt.value = '';
    if (qi) qi.value = '';
    selectedTagsSet.clear();
    modal.querySelectorAll('.test-tag-chip').forEach(chip => {
      chip.className = 'test-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-violet-400 transition';
    });
    refreshTestModalCounts();
  });

  refreshTestModalCounts();

  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('close-test-modal-btn').onclick = closeModal;
  document.getElementById('cancel-test-modal-btn').onclick = closeModal;
  document.getElementById('confirm-start-test-btn').onclick = () => {
    const format = modal.querySelector('input[name="test-format"]:checked').value;
    const scope = modal.querySelector('input[name="test-scope"]:checked').value;
    const limitVal = modal.querySelector('input[name="test-limit"]:checked').value;
    const shuffle = document.getElementById('test-shuffle-chk').checked;
    const reverse = document.getElementById('test-reverse-chk').checked;
    const pairRadio = modal.querySelector('input[name="test-three-way-pair"]:checked');
    const threeWayPair = pairRadio ? pairRadio.value : (state.studyOptions.threeWayPair || 'ab');

    state.studyOptions.shuffle = shuffle;
    state.studyOptions.reverse = reverse;
    state.studyOptions.threeWayPair = threeWayPair;
    state.studyScope = scope;

    setPerQuestionTimer(draftQSec);
    setWholeSessionTimer(draftWMin);

    const filterParams = getCurrentFilterParams();
    const { baseCards, starred, weak } = getFilteredPools();
    let targetPool = baseCards;
    if (scope === 'weak') targetPool = weak;
    else if (scope === 'starred') targetPool = starred;

    if (targetPool.length === 0) return alert('指定した条件に該当するカードがありません。');

    const pf = filterParams.pageFrom.trim();
    const pt = filterParams.pageTo.trim();
    const qi = filterParams.questionQuery.trim();
    const rangeParts = [];
    if (pf || pt) rangeParts.push(`P.${pf || ''}〜${pt || ''}`);
    if (qi) rangeParts.push(qi);
    if (selectedTagsSet.size > 0) rangeParts.push([...selectedTagsSet].map(t => `#${t}`).join(' '));
    const rangeSummary = rangeParts.join(' / ');

    const prepared = prepareCardsForStudy(targetPool, { shuffle, reverse, threeWayPair });
    const limit = limitVal === 'all' ? prepared.length : Math.min(parseInt(limitVal, 10), prepared.length);
    const selectedCards = prepared.slice(0, limit);

    closeModal();
    startTestSession(selectedCards, format, {
      context,
      allPoolCards: allCards,
      limitVal,
      scope,
      rangeFilter: filterParams,
      rangeSummary
    });
  };
}

export function applyLiveTestSettings(newScope = state.studyScope) {
  const isFolder = testState.context === 'folder';
  const allCards = isFolder ? (state.folderAllCards || []) : (state.currentCards || []);
  const weakCards = isFolder ? (state.folderWeakCards || []) : (state.weakCards || []);
  const weakIdSet = new Set(weakCards.map(c => c.id));

  const baseCards = hasActiveRangeFilter(testState.rangeFilter)
    ? filterCardsByRangeAndTags(allCards, testState.rangeFilter)
    : [...allCards];

  let targetPool = baseCards;
  if (newScope === 'weak') targetPool = baseCards.filter(c => weakIdSet.has(c.id));
  else if (newScope === 'starred') targetPool = baseCards.filter(c => state.starredCardIds.has(c.id));

  if (targetPool.length === 0) {
    alert('選択した条件に該当するカードがありません。');
    return;
  }

  state.studyScope = newScope;
  const prepared = prepareCardsForStudy(targetPool, {
    shuffle: state.studyOptions.shuffle,
    reverse: state.studyOptions.reverse,
    threeWayPair: state.studyOptions.threeWayPair || 'ab'
  });
  const limit = testState.limitVal === 'all' ? prepared.length : Math.min(parseInt(testState.limitVal, 10), prepared.length);

  startTestSession(prepared.slice(0, limit), testState.format, {
    context: testState.context,
    allPoolCards: allCards,
    limitVal: testState.limitVal,
    scope: newScope,
    rangeFilter: testState.rangeFilter,
    rangeSummary: testState.rangeSummary
  });
}

function startTestSession(cards, format, meta = {}) {
  cleanupFlashcardGestures();
  cleanupTestKeyHandler();
  stopAllStudyTimers();
  stopTestStopwatch();

  const context = meta.context || state.studyContext || 'deck';
  const allPoolCards = meta.allPoolCards || (context === 'folder' ? state.folderAllCards : state.currentCards) || [];

  state.studyContext = context;
  state.studyActivityType = 'test';
  if (meta.scope) state.studyScope = meta.scope;

  const basicLikeCards = allPoolCards.filter(c => c.card_type === 'basic' || c.card_type === 'three_way');

  const questions = cards.map(card => {
    let qMode = 'written';
    if (card.card_type === 'basic') {
      const ans = getAnswerPayload(card);
      const canChoice = basicLikeCards.length >= 2 && ans.hasAnswer;
      if (format === 'choice' && canChoice) {
        qMode = 'choice';
      } else if (format === 'mixed' && canChoice) {
        qMode = Math.random() < 0.6 ? 'choice' : 'written';
      } else {
        qMode = 'written';
      }
      if (qMode === 'written' && !ans.text && ans.image) {
        qMode = 'image_self';
      }
    } else {
      qMode = card.card_type;
    }
    return { card, qMode };
  });

  const modeLabel = meta.rangeSummary ? `📝 テスト (${meta.rangeSummary})` : '📝 テスト';

  testState = {
    questions,
    currentIndex: 0,
    correctCount: 0,
    streakCount: 0,
    wrongCards: [],
    totalTimeMs: 0,
    penaltyTimeMs: 0,
    answeredCount: 0,
    timings: [],
    modeLabel,
    format,
    limitVal: meta.limitVal || 'all',
    context,
    allPoolCards,
    rangeFilter: meta.rangeFilter || null,
    rangeSummary: meta.rangeSummary || '',
    isRetryWrong: Boolean(meta.isRetryWrong),
    personalBestMs: null
  };

  const targetId = context === 'folder' ? state.currentFolder?.id : state.currentDeck?.id;
  const isStandardCategory =
    Boolean(targetId) &&
    !testState.isRetryWrong &&
    !hasActiveRangeFilter(testState.rangeFilter) &&
    state.studyScope === 'all';

  if (isStandardCategory && questions.length > 0) {
    fetchPersonalBestForCurrentTest(
      context,
      targetId,
      format,
      questions.length,
      Boolean(state.studyOptions.reverse)
    );
  }

  const modeBadge = document.getElementById('study-mode-badge');
  modeBadge.textContent = testState.modeLabel;
  modeBadge.className = 'hidden sm:inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-violet-100 text-violet-700 truncate';

  document.body.classList.add('is-studying-mode');
  syncLiveStudySettingsUI();
  showView('study');
  startWholeSessionTimer({ onWholeTimeout: finishTestEarlyByWholeTimeout });
  renderTestQuestion();
}

function renderThreeWayExtraFeedback(card, fontClass) {
  const tw = card._threeWayMeta;
  if (!tw || (!tw.extraHtml && !tw.extraImage)) return '';
  return `
    <div class="mt-2 pt-2 border-t border-slate-200/70 text-xs text-slate-600">
      <span class="font-bold">📌 ${escapeHtml(tw.extraLabel)}:</span>
      <span class="${fontClass}">${sanitizeRichHtml(tw.extraHtml)}</span>
      ${renderCardImageHtml(tw.extraImage, 'max-h-24')}
    </div>
  `;
}

function bindSoundToggleButton() {
  const btn = document.getElementById('test-sound-toggle-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const enabled = toggleSoundEnabled();
    btn.textContent = enabled ? '🔊' : '🔇';
    btn.title = enabled ? '効果音ON（クリックでミュート）' : '効果音OFF（クリックでON）';
  });
}

function renderTestQuestion() {
  cleanupTestKeyHandler();
  stopQuestionTimerOnly();
  const container = document.getElementById('study-card-container');
  const total = testState.questions.length;

  if (testState.currentIndex >= total) {
    stopAllStudyTimers();
    stopTestStopwatch();
    updateTestProgressUI(total, total, 'bg-emerald-500');
    container.classList.remove('overflow-hidden');
    container.classList.add('overflow-y-auto');

    const targetId = testState.context === 'folder'
      ? state.currentFolder?.id
      : state.currentDeck?.id;

    const isStandardCategory =
      Boolean(targetId) &&
      !testState.isRetryWrong &&
      !hasActiveRangeFilter(testState.rangeFilter) &&
      state.studyScope === 'all';

    renderStudyResultScreen(
      container,
      {
        totalCount: total,
        correctCount: testState.correctCount,
        wrongCards: testState.wrongCards,
        modeLabel: testState.modeLabel,
        totalTimeMs: testState.totalTimeMs || 0,
        penaltyTimeMs: testState.penaltyTimeMs || 0,
        answeredCount: testState.answeredCount || total,
        slowCorrectCards: computeTestSlowCorrectCards(),
        leaderboardParams: isStandardCategory ? {
          targetType: testState.context,
          targetId,
          format: testState.format,
          questionCount: total,
          isReverse: Boolean(state.studyOptions.reverse),
          totalTimeMs: testState.totalTimeMs || 0,
          correctCount: testState.correctCount,
          totalCount: total
        } : null
      },
      {
        onRetryWrong: () => {
          startTestSession(shuffleArray(testState.wrongCards), testState.format, {
            context: testState.context,
            allPoolCards: testState.allPoolCards,
            rangeFilter: testState.rangeFilter,
            rangeSummary: testState.rangeSummary,
            isRetryWrong: true
          });
        },
        onRetryAll: () => {
          startTestSession(shuffleArray(testState.questions.map(q => q.card)), testState.format, {
            context: testState.context,
            allPoolCards: testState.allPoolCards,
            limitVal: testState.limitVal,
            scope: state.studyScope,
            rangeFilter: testState.rangeFilter,
            rangeSummary: testState.rangeSummary
          });
        },
        onBack: () => exitStudyToOrigin()
      }
    );
    triggerSessionCompleteEffect(container, {
      totalCount: total,
      correctCount: testState.correctCount
    });
    return;
  }

  container.classList.remove('overflow-y-auto');
  container.classList.add('overflow-hidden');
  updateTestProgressUI(testState.currentIndex, total, 'bg-violet-500');

  const { card, qMode } = testState.questions[testState.currentIndex];
  const isStarred = state.starredCardIds.has(card.id);
  const fontClass = getFontClass(card.content?.font);
  const soundOn = isSoundEnabled();

  const metaBadge = (card.page_number !== null || card.question_number)
    ? `<span class="text-xs text-slate-400">${card.page_number !== null ? `P.${card.page_number}` : ''} ${card.question_number ? escapeHtml(card.question_number) : ''}</span>`
    : '<span></span>';
  const tagsBadges = Array.isArray(card.tags) && card.tags.length > 0
    ? card.tags.map(t => `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80">#${escapeHtml(t)}</span>`).join('')
    : '';
  const threeWayBadge = card._threeWayMeta
    ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">${escapeHtml(card._threeWayMeta.questionLabel)} → ${escapeHtml(card._threeWayMeta.answerLabel)}</span>`
    : '';
  const streakBadge = testState.streakCount >= 2
    ? `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">🔥 ${testState.streakCount}連続正解</span>`
    : '';

  const stopwatchHudHtml = `
    <div id="test-stopwatch-badge" title="経過時間ストップウォッチ（不正解1回につき +5.0秒 加算）"
      class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white shadow-sm border border-slate-700/80 select-none transition-colors duration-300">
      <span id="test-stopwatch-dot" class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
      <span id="test-stopwatch-value" class="text-base sm:text-lg font-black font-mono tabular-nums tracking-tight text-white">${formatStopwatchDisplay(testState.totalTimeMs || 0)}</span>
      <span id="test-stopwatch-penalty-pop" class="hidden text-xs font-black px-2 py-0.5 rounded-md bg-rose-500 text-white animate-bounce tabular-nums">+5.0s</span>
      <span id="test-stopwatch-paused" class="hidden text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">PAUSE</span>
      <span id="test-stopwatch-best" class="${testState.personalBestMs ? '' : 'hidden'} text-[11px] font-extrabold text-amber-300 bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 rounded-md tabular-nums">
        ${testState.personalBestMs ? `BEST ${formatRaceTime(testState.personalBestMs)}` : ''}
      </span>
    </div>
  `;

  const headerBar = `
    <div class="shrink-0 flex flex-wrap justify-between items-center gap-2 mb-3 min-h-[42px]">
      <div class="flex flex-wrap items-center gap-1.5 min-w-0">
        ${metaBadge}
        ${tagsBadges}
        ${threeWayBadge}
        ${card._isReversed && !card._threeWayMeta ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded bg-violet-50 text-violet-600">⇄ 表裏反転</span>' : ''}
        ${streakBadge}
      </div>
      <div class="flex items-center gap-2 shrink-0 ml-auto">
        ${stopwatchHudHtml}
        <button type="button" id="test-sound-toggle-btn"
          title="${soundOn ? '効果音ON（クリックでミュート）' : '効果音OFF（クリックでON）'}"
          class="text-base leading-none p-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200/80 transition">
          ${soundOn ? '🔊' : '🔇'}
        </button>
        <div id="study-question-timer-wrap" class="hidden inline-flex items-center justify-center"></div>
        <button type="button" data-star-card-id="${card.id}" onclick="window.handleToggleStar('${card.id}')"
          class="text-2xl leading-none p-1 rounded-lg transition ${isStarred ? 'text-amber-400' : 'text-slate-300 hover:text-amber-400'}">
          ${isStarred ? '★' : '☆'}
        </button>
      </div>
    </div>
  `;

  beginQuestionResponseTimer();

  if (card.card_type === 'basic' && qMode === 'choice') {
    const { correct, choices } = generateChoices(card, testState.allPoolCards);
    const hasImageChoices = choices.some(c => c.image);
    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <div>
          <span class="inline-block text-xs font-bold px-2.5 py-0.5 rounded bg-violet-100 text-violet-700 mb-2.5">${choices.length}択問題</span>
        </div>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-48')}
        <div class="text-2xl md:text-4xl font-bold text-slate-800 whitespace-pre-wrap leading-snug mb-5 ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
        <div id="test-choices-box" class="grid ${hasImageChoices ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-2'} gap-2.5">
          ${choices.map((choice, idx) => `
            <button type="button" data-choice-idx="${idx}" class="test-choice-btn w-full text-left p-3.5 rounded-2xl border-2 border-slate-200 bg-white hover:border-violet-400 hover:bg-violet-50/50 font-semibold text-slate-800 transition flex items-center gap-3 text-base">
              <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 font-mono text-xs font-bold flex items-center justify-center shrink-0">${idx + 1}</span>
              <div class="flex-1 min-w-0 space-y-1">
                ${choice.image ? `<img src="${escapeHtml(choice.image)}" alt="選択肢画像" class="max-h-24 rounded-lg object-contain border border-slate-200 bg-white">` : ''}
                ${choice.text ? `<span class="block whitespace-pre-wrap ${fontClass}">${escapeHtml(choice.text)}</span>` : ''}
              </div>
            </button>
          `).join('')}
        </div>
        <div id="test-feedback-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="test-next-btn" type="button" class="hidden w-full bg-violet-600 hover:bg-violet-700 text-white font-bold py-3.5 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    let answered = false;
    const buttons = [...container.querySelectorAll('.test-choice-btn')];

    const submitChoice = (selectedIdx, isTimeout = false) => {
      if (answered) return;
      answered = true;
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const picked = selectedIdx >= 0 ? choices[selectedIdx] : null;
      const isCorrect = !isTimeout && Boolean(picked && picked.isCorrect);

      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));

      buttons.forEach((btn, idx) => {
        btn.disabled = true;
        if (choices[idx].isCorrect) {
          btn.className = 'w-full text-left p-3.5 rounded-2xl border-2 border-emerald-500 bg-emerald-50 font-bold text-emerald-900 flex items-center gap-3 text-base transition';
        } else if (idx === selectedIdx && !isCorrect) {
          btn.className = 'w-full text-left p-3.5 rounded-2xl border-2 border-rose-500 bg-rose-50 font-bold text-rose-900 flex items-center gap-3 text-base transition';
        } else {
          btn.className = 'w-full text-left p-3.5 rounded-2xl border-2 border-slate-100 bg-slate-50 text-slate-400 flex items-center gap-3 text-base transition';
        }
      });

      const fb = document.getElementById('test-feedback-box');
      fb.classList.remove('hidden');
      fb.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      fb.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-bold text-base">${isTimeout ? '⏱ 時間切れ！' : isCorrect ? '🎉 正解！' : `❌ 不正解…${correct.text ? ` 正解は「${escapeHtml(correct.text)}」` : ' 緑枠が正解です'}`}</p>
          ${!isCorrect ? `<span class="text-xs font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white">⏱ ペナルティー +${(WRONG_PENALTY_MS / 1000).toFixed(1)}秒</span>` : ''}
        </div>
        ${renderCardImageHtml(card.content.backImage, 'max-h-32')}
        ${renderThreeWayExtraFeedback(card, fontClass)}
      `;
      document.getElementById('test-next-btn').classList.remove('hidden');
    };

    buttons.forEach((btn, idx) => btn.addEventListener('click', () => submitChoice(idx, false)));
    document.getElementById('test-next-btn').addEventListener('click', () => {
      testState.currentIndex++;
      renderTestQuestion();
    });

    activeTestKeyHandler = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (!answered) {
        const num = parseInt(e.key, 10);
        if (num >= 1 && num <= choices.length) {
          e.preventDefault();
          submitChoice(num - 1, false);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        testState.currentIndex++;
        renderTestQuestion();
      }
    };
    document.addEventListener('keydown', activeTestKeyHandler);
    startPerQuestionTimer({ onQuestionTimeout: () => submitChoice(-1, true) });
    return;
  }

  if (card.card_type === 'basic' && qMode === 'image_self') {
    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <div>
          <span class="inline-block text-xs font-bold px-2.5 py-0.5 rounded bg-amber-100 text-amber-800 mb-2.5">画像解答（自己採点）</span>
        </div>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-48')}
        <div class="text-2xl md:text-4xl font-bold text-slate-800 whitespace-pre-wrap leading-snug mb-4 ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
        <div id="image-self-answer-area" class="hidden p-4 rounded-2xl bg-white border border-slate-200 space-y-2 text-center">
          <p class="text-xs font-bold text-emerald-700">ANSWER（正解画像）</p>
          ${renderCardImageHtml(card.content.backImage, 'max-h-56')}
          ${renderThreeWayExtraFeedback(card, fontClass)}
        </div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="reveal-image-answer-btn" type="button" class="w-full bg-violet-600 hover:bg-violet-700 text-white font-bold py-3.5 rounded-xl transition">
          👀 答えの画像を表示する
        </button>
        <div id="image-self-judge-btns" class="hidden grid grid-cols-2 gap-3">
          <button id="image-self-wrong-btn" type="button" class="bg-rose-500 hover:bg-rose-600 text-white font-bold py-3.5 rounded-xl transition">× 間違えた (+5秒)</button>
          <button id="image-self-correct-btn" type="button" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 rounded-xl transition">○ 正解した</button>
        </div>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    const revealAnswer = () => {
      stopQuestionTimerOnly();
      document.getElementById('image-self-answer-area').classList.remove('hidden');
      document.getElementById('reveal-image-answer-btn').classList.add('hidden');
      document.getElementById('image-self-judge-btns').classList.remove('hidden');
    };

    document.getElementById('reveal-image-answer-btn').addEventListener('click', revealAnswer);

    const finishSelfJudge = (isCorrect) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));
      testState.currentIndex++;
      renderTestQuestion();
    };

    document.getElementById('image-self-wrong-btn').addEventListener('click', () => finishSelfJudge(false));
    document.getElementById('image-self-correct-btn').addEventListener('click', () => finishSelfJudge(true));
    startPerQuestionTimer({ onQuestionTimeout: revealAnswer });
    return;
  }

  if (card.card_type === 'basic' && qMode === 'written') {
    const plainAnswer = stripHtmlToText(card.content.back);
    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <div>
          <span class="inline-block text-xs font-bold px-2.5 py-0.5 rounded bg-violet-100 text-violet-700 mb-2.5">記述問題</span>
        </div>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-48')}
        <div class="text-2xl md:text-4xl font-bold text-slate-800 whitespace-pre-wrap leading-snug mb-5 ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
        <input type="text" id="test-written-input" autocomplete="off" class="w-full border-2 border-slate-300 bg-white focus:border-violet-600 rounded-2xl p-3.5 text-lg font-bold focus:outline-none" placeholder="答えを入力して Enter または採点ボタン...">
        <div id="test-feedback-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="test-written-submit-btn" type="button" class="w-full bg-violet-600 hover:bg-violet-700 text-white font-bold py-3.5 rounded-xl transition">採点する</button>
        <button id="test-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    const inputEl = document.getElementById('test-written-input');
    inputEl.focus();

    const submitWritten = (isTimeout = false) => {
      if (inputEl.disabled) return;
      const userVal = inputEl.value.trim();
      if (!isTimeout && !userVal) return alert('答えを入力してください');
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();

      const normalize = s => s.toLowerCase().replace(/\s+/g, '');
      const isCorrect = !isTimeout && normalize(userVal) === normalize(plainAnswer);
      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));

      inputEl.disabled = true;
      const fb = document.getElementById('test-feedback-box');
      fb.classList.remove('hidden');
      fb.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      fb.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-bold text-base">${isTimeout ? '⏱ 時間切れ！' : isCorrect ? '🎉 正解！' : '❌ 不正解'}</p>
          ${!isCorrect ? `<span class="text-xs font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white">⏱ ペナルティー +${(WRONG_PENALTY_MS / 1000).toFixed(1)}秒</span>` : ''}
        </div>
        ${plainAnswer ? `<p class="text-sm mt-1">正解: <strong>${escapeHtml(plainAnswer)}</strong></p>` : ''}
        ${renderCardImageHtml(card.content.backImage, 'max-h-32')}
        ${renderThreeWayExtraFeedback(card, fontClass)}
      `;
      document.getElementById('test-written-submit-btn').classList.add('hidden');
      document.getElementById('test-next-btn').classList.remove('hidden');
    };

    document.getElementById('test-written-submit-btn').addEventListener('click', () => submitWritten(false));
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !inputEl.disabled) {
        e.preventDefault();
        submitWritten(false);
      }
    });
    document.getElementById('test-next-btn').addEventListener('click', () => {
      testState.currentIndex++;
      renderTestQuestion();
    });

    activeTestKeyHandler = (e) => {
      if (inputEl.disabled && e.key === 'Enter') {
        e.preventDefault();
        testState.currentIndex++;
        renderTestQuestion();
      }
    };
    document.addEventListener('keydown', activeTestKeyHandler);
    startPerQuestionTimer({ onQuestionTimeout: () => submitWritten(true) });
    return;
  }

  if (card.card_type === 'order') {
    const shuffled = shuffleArray(card.content.items);
    let selectedOrder = [];
    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-amber-600 mb-2">並べ替えテスト（正しい順番にタップ）</p>
        <div class="text-xl md:text-3xl font-bold text-slate-800 mb-3 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}
        <div id="order-selected-box" class="min-h-[52px] p-3 bg-white border border-dashed border-slate-300 rounded-xl flex flex-wrap gap-2 items-center my-3"></div>
        <div id="order-pool-box" class="flex flex-wrap gap-2"></div>
        <div id="test-feedback-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto flex gap-3">
        <button id="order-reset-btn" type="button" class="w-1/3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold py-3 rounded-xl transition">リセット</button>
        <button id="order-submit-btn" type="button" class="w-2/3 bg-violet-600 hover:bg-violet-700 text-white font-bold py-3 rounded-xl transition">解答を確定する</button>
        <button id="test-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    const selectedBox = document.getElementById('order-selected-box');
    const poolBox = document.getElementById('order-pool-box');

    const renderOrder = () => {
      selectedBox.innerHTML = selectedOrder.length === 0
        ? '<span class="text-xs text-slate-400">下の選択肢をタップしてください</span>'
        : selectedOrder.map((idx, pos) => `<span class="bg-violet-600 text-white text-sm font-semibold px-3 py-1 rounded-lg">${pos + 1}. ${escapeHtml(shuffled[idx])}</span>`).join('');
      poolBox.innerHTML = shuffled.map((text, idx) => {
        const used = selectedOrder.includes(idx);
        return `<button type="button" data-idx="${idx}" ${used ? 'disabled' : ''} class="order-choice-btn text-sm font-medium px-3.5 py-2 rounded-xl border transition ${used ? 'bg-slate-100 text-slate-300 border-slate-200' : 'bg-white hover:bg-violet-50 text-slate-800 border-slate-300 shadow-2xs'}">${escapeHtml(text)}</button>`;
      }).join('');
      poolBox.querySelectorAll('.order-choice-btn:not([disabled])').forEach(btn => {
        btn.addEventListener('click', () => {
          selectedOrder.push(parseInt(btn.dataset.idx, 10));
          renderOrder();
        });
      });
    };
    renderOrder();

    const finishOrderTest = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const isCorrect = !forceFail && selectedOrder.length === shuffled.length && selectedOrder.map(idx => shuffled[idx]).every((val, i) => val === card.content.items[i]);
      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));
      const fb = document.getElementById('test-feedback-box');
      fb.classList.remove('hidden');
      fb.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      fb.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 正解！' : '❌ 不正解…'}</p>
          ${!isCorrect ? `<span class="text-xs font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white">⏱ ペナルティー +${(WRONG_PENALTY_MS / 1000).toFixed(1)}秒</span>` : ''}
        </div>
        <p class="text-sm mt-1">正しい順番: ${card.content.items.map(escapeHtml).join(' → ')}</p>
      `;
      document.getElementById('order-reset-btn').classList.add('hidden');
      document.getElementById('order-submit-btn').classList.add('hidden');
      document.getElementById('test-next-btn').classList.remove('hidden');
    };

    document.getElementById('order-reset-btn').addEventListener('click', () => { selectedOrder = []; renderOrder(); });
    document.getElementById('order-submit-btn').addEventListener('click', () => {
      if (selectedOrder.length !== shuffled.length) return alert('すべての選択肢を並べ替えてください');
      finishOrderTest(false);
    });
    document.getElementById('test-next-btn').addEventListener('click', () => { testState.currentIndex++; renderTestQuestion(); });
    startPerQuestionTimer({ onQuestionTimeout: () => finishOrderTest(true) });
    return;
  }

  if (card.card_type === 'multi_element') {
    const count = card.content.answers.length;
    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-purple-600 mb-2">複数要素テスト（${count}つすべて完答で正解）</p>
        <div class="text-xl md:text-3xl font-bold text-slate-800 mb-3 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}
        <div class="space-y-2.5 mt-3">
          ${Array.from({ length: count }, (_, i) => `
            <div class="flex items-center gap-2.5">
              <span class="text-xs font-bold text-slate-400 w-6">${i + 1}.</span>
              <input type="text" class="multi-answer-input w-full border rounded-xl p-2.5 text-base bg-white" placeholder="要素 ${i + 1}">
            </div>
          `).join('')}
        </div>
        <div id="test-feedback-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="multi-submit-btn" type="button" class="w-full bg-violet-600 hover:bg-violet-700 text-white font-bold py-3 rounded-xl transition">採点する</button>
        <button id="test-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    const finishMultiTest = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const userInputs = [...document.querySelectorAll('.multi-answer-input')].map(el => el.value.trim());
      const normalize = s => s.toLowerCase().replace(/\s+/g, '');
      const remaining = card.content.answers.map(normalize);
      let ok = !forceFail && userInputs.every(v => v !== '');
      if (ok) {
        for (const u of userInputs) {
          const idx = remaining.indexOf(normalize(u));
          if (idx === -1) { ok = false; break; }
          remaining.splice(idx, 1);
        }
      }
      const isCorrect = ok && remaining.length === 0;
      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));
      document.querySelectorAll('.multi-answer-input').forEach(el => { el.disabled = true; });
      const fb = document.getElementById('test-feedback-box');
      fb.classList.remove('hidden');
      fb.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      fb.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 完答・正解！' : '❌ 不正解'}</p>
          ${!isCorrect ? `<span class="text-xs font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white">⏱ ペナルティー +${(WRONG_PENALTY_MS / 1000).toFixed(1)}秒</span>` : ''}
        </div>
        <p class="text-sm mt-1">正解: ${card.content.answers.map(escapeHtml).join(' / ')}</p>
      `;
      document.getElementById('multi-submit-btn').classList.add('hidden');
      document.getElementById('test-next-btn').classList.remove('hidden');
    };

    document.getElementById('multi-submit-btn').addEventListener('click', () => {
      const userInputs = [...document.querySelectorAll('.multi-answer-input')].map(el => el.value.trim());
      if (userInputs.some(v => v === '')) return alert(`${count}個すべての欄を入力してください`);
      finishMultiTest(false);
    });
    document.getElementById('test-next-btn').addEventListener('click', () => { testState.currentIndex++; renderTestQuestion(); });
    startPerQuestionTimer({ onQuestionTimeout: () => finishMultiTest(true) });
    return;
  }

  if (card.card_type === 'cloze') {
    const answers = [];
    let blankIndex = 0;
    const questionHtml = sanitizeRichHtml(card.content.text).replace(/\{\{(.+?)\}\}/g, (_, ans) => {
      answers.push(stripHtmlToText(ans));
      blankIndex++;
      return `<input type="text" class="cloze-blank-input inline-block w-32 md:w-44 mx-1 px-2 py-0.5 border-b-2 border-violet-600 bg-violet-50/50 text-center font-bold text-violet-900 rounded-t" placeholder="(${blankIndex})">`;
    });

    container.innerHTML = `
      <div class="max-w-4xl w-full mx-auto flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        ${headerBar}
        <p class="text-xs font-bold text-emerald-600 mb-2">穴埋めテスト</p>
        ${renderCardImageHtml(card.content.image, 'max-h-48')}
        <div class="text-xl md:text-3xl leading-relaxed text-slate-800 bg-white p-5 md:p-7 rounded-2xl border border-slate-200 mt-2 ${fontClass}">${questionHtml}</div>
        <div id="test-feedback-box" class="hidden mt-4 p-3.5 rounded-xl"></div>
      </div>
      <div class="shrink-0 pt-3 max-w-4xl w-full mx-auto">
        <button id="cloze-submit-btn" type="button" class="w-full bg-violet-600 hover:bg-violet-700 text-white font-bold py-3 rounded-xl transition">答え合わせをする</button>
        <button id="test-next-btn" type="button" class="hidden w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition">次の問題へ →</button>
      </div>
    `;

    bindSoundToggleButton();
    startTestStopwatch();

    const finishClozeTest = (forceFail = false) => {
      stopQuestionTimerOnly();
      const elapsedMs = consumeQuestionResponseTimeMs();
      const inputs = [...document.querySelectorAll('.cloze-blank-input')];
      const normalize = s => s.toLowerCase().replace(/\s+/g, '');
      const isCorrect = !forceFail && inputs.every((el, idx) => normalize(el.value) === normalize(answers[idx]));
      handleTestAnswerOutcome(card, isCorrect, container, elapsedMs);
      recordLearningLog(card.id, isCorrect, elapsedMs).catch(err => console.error(err));
      inputs.forEach((el, idx) => {
        el.disabled = true;
        el.classList.add(normalize(el.value) === normalize(answers[idx]) ? 'bg-emerald-200' : 'bg-rose-200');
      });
      const fb = document.getElementById('test-feedback-box');
      fb.classList.remove('hidden');
      fb.className = `mt-4 p-3.5 rounded-xl ${isCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
      fb.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-bold text-base">${forceFail ? '⏱ 時間切れ！' : isCorrect ? '🎉 全空欄正解！' : '❌ 不正解'}</p>
          ${!isCorrect ? `<span class="text-xs font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white">⏱ ペナルティー +${(WRONG_PENALTY_MS / 1000).toFixed(1)}秒</span>` : ''}
        </div>
        <p class="text-sm mt-1">正解: ${answers.map((a, i) => `(${i + 1}) ${escapeHtml(a)}`).join(' / ')}</p>
      `;
      document.getElementById('cloze-submit-btn').classList.add('hidden');
      document.getElementById('test-next-btn').classList.remove('hidden');
    };

    document.getElementById('cloze-submit-btn').addEventListener('click', () => {
      const inputs = [...document.querySelectorAll('.cloze-blank-input')];
      if (inputs.some(el => el.value.trim() === '')) return alert('すべての空欄を入力してください');
      finishClozeTest(false);
    });
    document.getElementById('test-next-btn').addEventListener('click', () => { testState.currentIndex++; renderTestQuestion(); });
    startPerQuestionTimer({ onQuestionTimeout: () => finishClozeTest(true) });
  }
}

export function initTestModeEvents() {
  document.getElementById('start-test-mode-btn')?.addEventListener('click', () => openTestSetupModal('deck'));
  document.getElementById('folder-start-test-btn')?.addEventListener('click', () => openTestSetupModal('folder'));
}
