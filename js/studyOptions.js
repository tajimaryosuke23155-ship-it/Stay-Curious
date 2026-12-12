// js/studyOptions.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { stripHtmlToText } from './richText.js';
import { getTimerPrefs, setPerQuestionTimer, setWholeSessionTimer } from './studyTimer.js';
import { mountTestLeaderboardPanel } from './testLeaderboard.js';

export function formatDurationJa(totalMs = 0) {
  const safeMs = Math.max(0, Math.round(Number(totalMs) || 0));
  if (safeMs < 1000) return '1秒未満';
  const totalSec = Math.round(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}時間${mins}分`;
  if (mins > 0) return `${mins}分${secs}秒`;
  return `${secs}秒`;
}

export function formatAvgSpeedSec(totalMs = 0, count = 0) {
  if (!count || count <= 0 || !totalMs || totalMs <= 0) return '--秒';
  const sec = totalMs / count / 1000;
  return `${sec >= 10 ? sec.toFixed(0) : sec.toFixed(1)}秒`;
}

export async function loadUserStarredCards() {
  if (!state.currentUser) {
    state.starredCardIds = new Set();
    return state.starredCardIds;
  }
  const { data, error } = await supabaseClient
    .from('starred_cards')
    .select('card_id')
    .eq('user_id', state.currentUser.id);
  if (!error && data) {
    state.starredCardIds = new Set(data.map(row => row.card_id));
  }
  return state.starredCardIds;
}

export async function toggleStarCard(cardId) {
  if (!state.currentUser) return false;
  const currentlyStarred = state.starredCardIds.has(cardId);
  if (currentlyStarred) {
    const { error } = await supabaseClient
      .from('starred_cards')
      .delete()
      .eq('user_id', state.currentUser.id)
      .eq('card_id', cardId);
    if (!error) state.starredCardIds.delete(cardId);
  } else {
    const { error } = await supabaseClient
      .from('starred_cards')
      .insert([{ user_id: state.currentUser.id, card_id: cardId }]);
    if (!error) state.starredCardIds.add(cardId);
  }
  const nowStarred = state.starredCardIds.has(cardId);
  syncStarButtonsUI(cardId, nowStarred);
  updateDeckStarCountUI();
  return nowStarred;
}

export function syncStarButtonsUI(cardId, isStarred) {
  document.querySelectorAll(`[data-star-card-id="${cardId}"]`).forEach(btn => {
    btn.textContent = isStarred ? '★' : '☆';
    btn.title = isStarred ? '星マークを外す' : '星マークをつける';
    if (isStarred) {
      btn.classList.remove('text-slate-300', 'hover:text-amber-400');
      btn.classList.add('text-amber-400', 'hover:text-amber-500');
    } else {
      btn.classList.remove('text-amber-400', 'hover:text-amber-500');
      btn.classList.add('text-slate-300', 'hover:text-amber-400');
    }
  });
}

export function updateDeckStarCountUI() {
  const countEl = document.getElementById('starred-cards-count');
  const btnEl = document.getElementById('start-starred-study-btn');
  if (!countEl || !btnEl || !state.currentCards) return;
  const starredInDeck = state.currentCards.filter(c => state.starredCardIds.has(c.id));
  countEl.textContent = starredInDeck.length;
  btnEl.disabled = starredInDeck.length === 0;
}

export function parseTagsInput(rawStr = '') {
  if (Array.isArray(rawStr)) {
    return [...new Set(rawStr.map(s => String(s || '').trim()).filter(Boolean))];
  }
  return [
    ...new Set(
      String(rawStr || '')
        .split(/[,、，\s]+/)
        .map(s => s.trim())
        .filter(Boolean)
    )
  ];
}

export function collectUniqueTags(cards = []) {
  const seen = new Set();
  const list = [];
  (cards || []).forEach(c => {
    const tags = Array.isArray(c.tags) ? c.tags : [];
    tags.forEach(t => {
      const clean = String(t || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    });
  });
  return list;
}

export function filterCardsByRangeAndTags(cards = [], filters = {}) {
  const {
    pageFrom = null,
    pageTo = null,
    questionQuery = '',
    selectedTags = []
  } = filters;

  const hasPageFrom = pageFrom !== null && pageFrom !== '' && !Number.isNaN(Number(pageFrom));
  const hasPageTo = pageTo !== null && pageTo !== '' && !Number.isNaN(Number(pageTo));
  const fromNum = hasPageFrom ? Number(pageFrom) : null;
  const toNum = hasPageTo ? Number(pageTo) : null;

  const qTokens = String(questionQuery || '')
    .split(/[,、，]+/)
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  const tagSet = new Set((selectedTags || []).map(t => String(t).trim()).filter(Boolean));

  return (cards || []).filter(card => {
    if (fromNum !== null || toNum !== null) {
      if (card.page_number === null || card.page_number === undefined || card.page_number === '') {
        return false;
      }
      const p = Number(card.page_number);
      if (fromNum !== null && p < fromNum) return false;
      if (toNum !== null && p > toNum) return false;
    }
    if (qTokens.length > 0) {
      const qVal = String(card.question_number || '').toLowerCase();
      if (!qVal || !qTokens.some(tok => qVal.includes(tok))) {
        return false;
      }
    }
    if (tagSet.size > 0) {
      const cardTags = Array.isArray(card.tags) ? card.tags : [];
      if (!cardTags.some(t => tagSet.has(t))) {
        return false;
      }
    }
    return true;
  });
}

export function getThreeWayLabels(cards) {
  const sample = (cards || []).find(c => c.card_type === 'three_way');
  const labels = sample?.content?.labels || {};
  return {
    a: (labels.a || '').trim() || '要素A',
    b: (labels.b || '').trim() || '要素B',
    c: (labels.c || '').trim() || '要素C'
  };
}

export function resolveThreeWayCard(card, options = {}) {
  const { reverse = false, threeWayPair = 'ab' } = options;
  const c = card.content || {};
  const labels = {
    a: (c.labels?.a || '').trim() || '要素A',
    b: (c.labels?.b || '').trim() || '要素B',
    c: (c.labels?.c || '').trim() || '要素C'
  };

  let qKey = 'a';
  let aKey = 'b';
  let extraKey = 'c';

  if (threeWayPair === 'ac') {
    qKey = 'a';
    aKey = 'c';
    extraKey = 'b';
  } else if (threeWayPair === 'bc') {
    qKey = 'b';
    aKey = 'c';
    extraKey = 'a';
  }

  if (reverse) {
    [qKey, aKey] = [aKey, qKey];
  }

  return {
    ...card,
    card_type: 'basic',
    _originalCardType: 'three_way',
    _isReversed: reverse,
    _threeWayMeta: {
      questionLabel: labels[qKey],
      answerLabel: labels[aKey],
      extraLabel: labels[extraKey],
      extraHtml: c[extraKey] || '',
      extraImage: c[`${extraKey}Image`] || null
    },
    content: {
      ...c,
      front: c[qKey] || '',
      back: c[aKey] || '',
      frontImage: c[`${qKey}Image`] || null,
      backImage: c[`${aKey}Image`] || null
    }
  };
}

export function prepareCardsForStudy(cards, options = {}) {
  const { shuffle = false, reverse = false, threeWayPair = 'ab' } = options;
  let result = cards.map(card => {
    if (card.card_type === 'three_way') {
      return resolveThreeWayCard(card, { reverse, threeWayPair });
    }
    if (reverse && card.card_type === 'basic') {
      return {
        ...card,
        content: {
          ...card.content,
          front: card.content.back,
          back: card.content.front,
          frontImage: card.content.backImage || null,
          backImage: card.content.frontImage || null
        },
        _isReversed: true
      };
    }
    return { ...card, _isReversed: false };
  });

  if (shuffle) {
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
  }
  return result;
}

export function openStudySetupModal({ allCards, weakCards = [], title = '学習オプション', onStart }) {
  if (!allCards || allCards.length === 0) {
    return alert('学習するカードがまだありません。');
  }

  let modal = document.getElementById('study-setup-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'study-setup-modal';
    modal.className = 'fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto';
    document.body.appendChild(modal);
  }

  const weakIdSet = new Set((weakCards || []).map(c => c.id));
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
  let draftQAction = timerPrefs.perQuestionAction;
  let draftWMin = timerPrefs.wholeSessionMin;

  const rangeSectionHtml = hasAnyRangeMeta ? `
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold text-slate-700">🎯 出題範囲を絞り込む（任意）</span>
        <button type="button" id="setup-reset-range-btn" class="text-[11px] font-bold text-indigo-600 hover:underline">条件をリセット</button>
      </div>
      ${(hasAnyPage || hasAnyQNum) ? `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${hasAnyPage ? `
            <div>
              <label class="block text-[11px] font-bold text-slate-500 mb-1">📖 ページ範囲</label>
              <div class="flex items-center gap-1.5">
                <input type="number" id="setup-page-from" placeholder="${minPagePlaceholder}"
                  class="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                <span class="text-xs font-bold text-slate-400">〜</span>
                <input type="number" id="setup-page-to" placeholder="${maxPagePlaceholder}"
                  class="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
              </div>
            </div>
          ` : ''}
          ${hasAnyQNum ? `
            <div>
              <label class="block text-[11px] font-bold text-slate-500 mb-1">🔢 問題番号（カンマ区切り可）</label>
              <input type="text" id="setup-qnum-input" placeholder="例: 問1, 問3"
                class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
            </div>
          ` : ''}
        </div>
      ` : ''}
      ${availableTags.length > 0 ? `
        <div>
          <label class="block text-[11px] font-bold text-slate-500 mb-1.5">🏷️ 区切り・タグで絞り込み（複数選択可）</label>
          <div id="setup-tags-chip-list" class="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            ${availableTags.map(tag => `
              <button type="button" data-setup-tag="${escapeHtml(tag)}"
                class="setup-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-indigo-400 transition">
                #${escapeHtml(tag)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  ` : '';

  const threeWaySectionHtml = hasThreeWay ? `
    <div class="pt-2 border-t border-slate-100">
      <label class="block text-xs font-bold text-teal-700 mb-2">🔄 3面カードの出題組み合わせ（反転と組み合わせて全6通り）</label>
      <div class="grid grid-cols-3 gap-2">
        <label class="cursor-pointer">
          <input type="radio" name="setup-three-way-pair" value="ab" ${currentPair === 'ab' ? 'checked' : ''} class="peer hidden">
          <div class="text-center py-2 px-1.5 rounded-xl border-2 border-slate-200 peer-checked:border-teal-600 peer-checked:bg-teal-50 peer-checked:text-teal-800 font-bold text-xs transition truncate" title="${escapeHtml(labels.a)} → ${escapeHtml(labels.b)}">
            ${escapeHtml(labels.a)} → ${escapeHtml(labels.b)}
          </div>
        </label>
        <label class="cursor-pointer">
          <input type="radio" name="setup-three-way-pair" value="ac" ${currentPair === 'ac' ? 'checked' : ''} class="peer hidden">
          <div class="text-center py-2 px-1.5 rounded-xl border-2 border-slate-200 peer-checked:border-teal-600 peer-checked:bg-teal-50 peer-checked:text-teal-800 font-bold text-xs transition truncate" title="${escapeHtml(labels.a)} → ${escapeHtml(labels.c)}">
            ${escapeHtml(labels.a)} → ${escapeHtml(labels.c)}
          </div>
        </label>
        <label class="cursor-pointer">
          <input type="radio" name="setup-three-way-pair" value="bc" ${currentPair === 'bc' ? 'checked' : ''} class="peer hidden">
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
          <span>▶ ${escapeHtml(title)}</span>
        </h3>
        <button type="button" id="close-study-setup-btn" class="text-slate-400 hover:text-slate-700 text-xl font-bold px-2">✕</button>
      </div>

      <div class="space-y-4">
        ${rangeSectionHtml}

        <div>
          <label class="block text-xs font-bold text-slate-600 mb-2">出題対象を選択</label>
          <div class="space-y-2">
            <label id="setup-scope-label-all" class="flex items-center justify-between p-3 rounded-xl border-2 border-slate-200 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2.5">
                <input type="radio" name="study-setup-scope" value="all" checked class="text-indigo-600 focus:ring-indigo-500">
                <span class="text-sm font-bold text-slate-800">📚 範囲内のすべて</span>
              </div>
              <span id="setup-count-all" class="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">${allCards.length}枚</span>
            </label>

            <label id="setup-scope-label-starred" class="flex items-center justify-between p-3 rounded-xl border-2 border-slate-200 has-[:checked]:border-amber-500 has-[:checked]:bg-amber-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2.5">
                <input type="radio" name="study-setup-scope" value="starred" class="text-amber-500 focus:ring-amber-500">
                <span class="text-sm font-bold text-slate-800">⭐ 星付きだけ</span>
              </div>
              <span id="setup-count-starred" class="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">0枚</span>
            </label>

            <label id="setup-scope-label-weak" class="flex items-center justify-between p-3 rounded-xl border-2 border-slate-200 has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50/60 cursor-pointer transition">
              <div class="flex items-center gap-2.5">
                <input type="radio" name="study-setup-scope" value="weak" class="text-rose-500 focus:ring-rose-500">
                <span class="text-sm font-bold text-slate-800">🔥 苦手だけ</span>
              </div>
              <span id="setup-count-weak" class="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800">0枚</span>
            </label>
          </div>
        </div>

        ${threeWaySectionHtml}

        <div class="pt-2 border-t border-slate-100">
          <label class="block text-xs font-bold text-slate-600 mb-2">出題オプション（学習中も右上の⚙️から変更できます）</label>
          <div class="grid grid-cols-2 gap-2.5">
            <label class="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer select-none">
              <input type="checkbox" id="setup-opt-shuffle" ${state.studyOptions.shuffle ? 'checked' : ''} class="rounded text-indigo-600 focus:ring-indigo-500">
              <span class="text-xs font-bold text-slate-700">🔀 シャッフル</span>
            </label>
            <label class="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer select-none">
              <input type="checkbox" id="setup-opt-reverse" ${state.studyOptions.reverse ? 'checked' : ''} class="rounded text-indigo-600 focus:ring-indigo-500">
              <span class="text-xs font-bold text-slate-700">⇄ 表裏反転</span>
            </label>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-100 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold text-slate-700">⏱ 制限時間タイマー（任意・併用可）</span>
            <span class="text-[10px] text-slate-400">0または空欄でOFF</span>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-extrabold text-teal-800">1問ごとの制限時間（秒）</span>
              <select id="setup-timer-q-action" class="border border-slate-200 rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-600 bg-white">
                <option value="wrong" ${draftQAction === 'wrong' ? 'selected' : ''}>切れたら不正解</option>
                <option value="flip" ${draftQAction === 'flip' ? 'selected' : ''}>切れたらめくる</option>
              </select>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              ${[0, 5, 10, 15, 30].map(sec => `
                <button type="button" data-setup-q-preset="${sec}"
                  class="setup-q-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border transition">
                  ${sec === 0 ? 'OFF' : `${sec}秒`}
                </button>
              `).join('')}
              <div class="flex items-center gap-1 ml-auto">
                <input type="number" id="setup-timer-q-input" min="0" max="600" placeholder="自由入力"
                  value="${draftQSec > 0 ? draftQSec : ''}"
                  class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500">
                <span class="text-[11px] font-bold text-slate-500">秒</span>
              </div>
            </div>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <span class="block text-[11px] font-extrabold text-indigo-800">全問（全体）の制限時間（分）</span>
            <div class="flex flex-wrap items-center gap-1.5">
              ${[0, 3, 5, 10, 15].map(min => `
                <button type="button" data-setup-w-preset="${min}"
                  class="setup-w-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border transition">
                  ${min === 0 ? 'OFF' : `${min}分`}
                </button>
              `).join('')}
              <div class="flex items-center gap-1 ml-auto">
                <input type="number" id="setup-timer-w-input" min="0" max="180" placeholder="自由入力"
                  value="${draftWMin > 0 ? draftWMin : ''}"
                  class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                <span class="text-[11px] font-bold text-slate-500">分</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="flex gap-2 pt-1">
        <button type="button" id="cancel-study-setup-btn" class="w-1/3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">キャンセル</button>
        <button type="button" id="confirm-study-setup-btn" class="w-2/3 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold shadow transition">
          学習スタート →
        </button>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');

  const qInputEl = document.getElementById('setup-timer-q-input');
  const wInputEl = document.getElementById('setup-timer-w-input');
  const qActionEl = document.getElementById('setup-timer-q-action');

  function syncSetupTimerButtons() {
    modal.querySelectorAll('.setup-q-preset').forEach(btn => {
      const sec = Number(btn.dataset.setupQPreset || 0);
      const active = draftQSec === sec;
      btn.className = active
        ? 'setup-q-preset px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-teal-600 bg-teal-50 text-teal-800 transition'
        : 'setup-q-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition';
    });
    modal.querySelectorAll('.setup-w-preset').forEach(btn => {
      const min = Number(btn.dataset.setupWPreset || 0);
      const active = draftWMin === min;
      btn.className = active
        ? 'setup-w-preset px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-indigo-600 bg-indigo-50 text-indigo-800 transition'
        : 'setup-w-preset px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition';
    });
  }
  syncSetupTimerButtons();

  modal.querySelectorAll('.setup-q-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      draftQSec = Number(btn.dataset.setupQPreset || 0);
      if (qInputEl) qInputEl.value = draftQSec > 0 ? String(draftQSec) : '';
      syncSetupTimerButtons();
    });
  });
  qInputEl?.addEventListener('input', () => {
    draftQSec = Math.max(0, Math.min(600, Math.floor(Number(qInputEl.value) || 0)));
    syncSetupTimerButtons();
  });
  qActionEl?.addEventListener('change', () => {
    draftQAction = qActionEl.value === 'flip' ? 'flip' : 'wrong';
  });

  modal.querySelectorAll('.setup-w-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      draftWMin = Number(btn.dataset.setupWPreset || 0);
      if (wInputEl) wInputEl.value = draftWMin > 0 ? String(draftWMin) : '';
      syncSetupTimerButtons();
    });
  });
  wInputEl?.addEventListener('input', () => {
    draftWMin = Math.max(0, Math.min(180, Math.floor(Number(wInputEl.value) || 0)));
    syncSetupTimerButtons();
  });

  const selectedTagsSet = new Set();

  function getFilteredPools() {
    const pageFrom = document.getElementById('setup-page-from')?.value ?? '';
    const pageTo = document.getElementById('setup-page-to')?.value ?? '';
    const questionQuery = document.getElementById('setup-qnum-input')?.value ?? '';
    const baseCards = filterCardsByRangeAndTags(allCards, {
      pageFrom,
      pageTo,
      questionQuery,
      selectedTags: [...selectedTagsSet]
    });
    const starred = baseCards.filter(c => state.starredCardIds.has(c.id));
    const weak = baseCards.filter(c => weakIdSet.has(c.id));
    return { baseCards, starred, weak };
  }

  function refreshModalCounts() {
    const { baseCards, starred, weak } = getFilteredPools();
    const countAllEl = document.getElementById('setup-count-all');
    const countStarredEl = document.getElementById('setup-count-starred');
    const countWeakEl = document.getElementById('setup-count-weak');
    if (countAllEl) countAllEl.textContent = `${baseCards.length}枚`;
    if (countStarredEl) countStarredEl.textContent = `${starred.length}枚`;
    if (countWeakEl) countWeakEl.textContent = `${weak.length}枚`;

    const allRadio = modal.querySelector('input[name="study-setup-scope"][value="all"]');
    const starredRadio = modal.querySelector('input[name="study-setup-scope"][value="starred"]');
    const weakRadio = modal.querySelector('input[name="study-setup-scope"][value="weak"]');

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

    toggleRowState(allRadio, 'setup-scope-label-all', baseCards.length);
    toggleRowState(starredRadio, 'setup-scope-label-starred', starred.length);
    toggleRowState(weakRadio, 'setup-scope-label-weak', weak.length);

    const confirmBtn = document.getElementById('confirm-study-setup-btn');
    if (confirmBtn) confirmBtn.disabled = baseCards.length === 0;
  }

  modal.querySelectorAll('.setup-tag-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.setupTag;
      if (!tag) return;
      if (selectedTagsSet.has(tag)) {
        selectedTagsSet.delete(tag);
        chip.className = 'setup-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-indigo-400 transition';
      } else {
        selectedTagsSet.add(tag);
        chip.className = 'setup-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-indigo-600 bg-indigo-600 text-white shadow-2xs transition';
      }
      refreshModalCounts();
    });
  });

  document.getElementById('setup-page-from')?.addEventListener('input', refreshModalCounts);
  document.getElementById('setup-page-to')?.addEventListener('input', refreshModalCounts);
  document.getElementById('setup-qnum-input')?.addEventListener('input', refreshModalCounts);

  document.getElementById('setup-reset-range-btn')?.addEventListener('click', () => {
    const pf = document.getElementById('setup-page-from');
    const pt = document.getElementById('setup-page-to');
    const qi = document.getElementById('setup-qnum-input');
    if (pf) pf.value = '';
    if (pt) pt.value = '';
    if (qi) qi.value = '';
    selectedTagsSet.clear();
    modal.querySelectorAll('.setup-tag-chip').forEach(chip => {
      chip.className = 'setup-tag-chip text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-indigo-400 transition';
    });
    refreshModalCounts();
  });

  refreshModalCounts();

  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('close-study-setup-btn').onclick = closeModal;
  document.getElementById('cancel-study-setup-btn').onclick = closeModal;
  document.getElementById('confirm-study-setup-btn').onclick = () => {
    const scope = modal.querySelector('input[name="study-setup-scope"]:checked')?.value || 'all';
    const shuffle = document.getElementById('setup-opt-shuffle').checked;
    const reverse = document.getElementById('setup-opt-reverse').checked;
    const pairRadio = modal.querySelector('input[name="setup-three-way-pair"]:checked');
    const threeWayPair = pairRadio ? pairRadio.value : (state.studyOptions.threeWayPair || 'ab');

    state.studyOptions.shuffle = shuffle;
    state.studyOptions.reverse = reverse;
    state.studyOptions.threeWayPair = threeWayPair;

    setPerQuestionTimer(draftQSec, draftQAction);
    setWholeSessionTimer(draftWMin);

    const { baseCards, starred, weak } = getFilteredPools();
    let selectedCards = baseCards;
    if (scope === 'starred') selectedCards = starred;
    else if (scope === 'weak') selectedCards = weak;

    if (selectedCards.length === 0) {
      return alert('指定した条件に該当するカードがありません。');
    }

    const pf = document.getElementById('setup-page-from')?.value?.trim();
    const pt = document.getElementById('setup-page-to')?.value?.trim();
    const qi = document.getElementById('setup-qnum-input')?.value?.trim();
    const rangeParts = [];
    if (pf || pt) rangeParts.push(`P.${pf || ''}〜${pt || ''}`);
    if (qi) rangeParts.push(qi);
    if (selectedTagsSet.size > 0) rangeParts.push([...selectedTagsSet].map(t => `#${t}`).join(' '));

    closeModal();
    onStart({
      scope,
      selectedCards,
      shuffle,
      reverse,
      threeWayPair,
      rangeSummary: rangeParts.join(' / ')
    });
  };
}

export function renderStudyResultScreen(containerEl, summary, callbacks) {
  const {
    totalCount,
    correctCount,
    wrongCards,
    modeLabel,
    totalTimeMs = 0,
    answeredCount = totalCount,
    slowCorrectCards = [],
    leaderboardParams = null
  } = summary;

  const wrongCount = totalCount - correctCount;
  const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const hasTiming = totalTimeMs > 0 && answeredCount > 0;
  const totalTimeLabel = formatDurationJa(totalTimeMs);
  const avgSpeedLabel = formatAvgSpeedSec(totalTimeMs, answeredCount);

  let message = 'お疲れさまでした！';
  let badgeColor = 'bg-indigo-100 text-indigo-700';

  if (accuracyPct === 100) {
    message = 'パーフェクト！全問正解です！🎉';
    badgeColor = 'bg-emerald-100 text-emerald-700';
  } else if (accuracyPct >= 80) {
    message = '素晴らしい成績です！あと少しで完璧です！✨';
    badgeColor = 'bg-emerald-100 text-emerald-700';
  } else if (accuracyPct >= 50) {
    message = 'ナイスファイト！間違えた問題を復習して定着させましょう 💪';
    badgeColor = 'bg-amber-100 text-amber-800';
  } else {
    message = 'まずは間違えた問題に星をつけて繰り返し覚えましょう 🌱';
    badgeColor = 'bg-rose-100 text-rose-700';
  }

  const timingBoxesHtml = hasTiming ? `
    <div class="bg-indigo-50 border border-indigo-200 px-4 py-2.5 rounded-xl flex items-center justify-between gap-4">
      <div class="flex items-center gap-2">
        <span class="text-sm leading-none">⏱</span>
        <span class="text-xs font-bold text-indigo-900">学習時間</span>
      </div>
      <span class="text-base font-extrabold text-indigo-700 tabular-nums">${totalTimeLabel}</span>
    </div>
    <div class="bg-sky-50 border border-sky-200 px-4 py-2.5 rounded-xl flex items-center justify-between gap-4">
      <div class="flex items-center gap-2">
        <span class="text-sm leading-none">⚡</span>
        <span class="text-xs font-bold text-sky-900">平均スピード</span>
      </div>
      <span class="text-base font-extrabold text-sky-700 tabular-nums">${avgSpeedLabel}<span class="text-xs font-bold">/問</span></span>
    </div>
  ` : '';

  const slowCardsHtml = (slowCorrectCards && slowCorrectCards.length > 0) ? `
    <div class="text-left space-y-2 pt-3 border-t border-slate-100 max-w-2xl mx-auto">
      <div class="flex items-center justify-between gap-2">
        <h4 class="text-xs sm:text-sm font-bold text-amber-800">🐢 正解したけど時間がかかった問題 (${slowCorrectCards.length}問)</h4>
        <span class="text-[11px] text-slate-400">反射で答えられるまで復習すると効果的！</span>
      </div>
      <div class="space-y-1.5 max-h-40 overflow-y-auto pr-1">
        ${slowCorrectCards.slice(0, 5).map(({ card, timeMs }) => {
          const isStarred = state.starredCardIds.has(card.id);
          const secStr = (timeMs / 1000).toFixed(1);
          return `
            <div class="flex items-center justify-between gap-3 bg-amber-50/70 border border-amber-200/80 p-2.5 rounded-xl">
              <div class="min-w-0 flex-1">
                <p class="text-xs sm:text-sm font-bold text-slate-800 truncate">${escapeHtml(getCardPreviewFront(card))}</p>
                <p class="text-[11px] text-slate-600 truncate">答: ${escapeHtml(getCardPreviewBack(card))}</p>
              </div>
              <span class="shrink-0 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 tabular-nums">⏱ ${secStr}秒</span>
              <button type="button" data-star-card-id="${card.id}" onclick="window.handleToggleStar('${card.id}')"
                class="text-lg leading-none p-1 rounded-lg transition ${isStarred ? 'text-amber-400 hover:text-amber-500' : 'text-slate-300 hover:text-amber-400'}"
                title="${isStarred ? '星マークを外す' : '星マークをつける'}">
                ${isStarred ? '★' : '☆'}
              </button>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  const wrongListHtml = wrongCards.length > 0
    ? `
      <div class="text-left space-y-2.5 pt-4 border-t border-slate-100 max-w-2xl mx-auto">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <h4 class="text-sm font-bold text-slate-700">❌ 間違えた問題 (${wrongCards.length}問)</h4>
          <button type="button" id="result-star-all-wrong-btn" class="text-xs bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold px-3 py-1 rounded-full transition">
            ★ 間違えた問題すべてに星をつける
          </button>
        </div>
        <div class="space-y-2 max-h-64 overflow-y-auto pr-1">
          ${wrongCards.map(card => {
            const isStarred = state.starredCardIds.has(card.id);
            const frontText = getCardPreviewFront(card);
            const backText = getCardPreviewBack(card);
            return `
              <div class="flex items-center justify-between gap-3 bg-rose-50/60 border border-rose-100 p-3 rounded-xl">
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(frontText)}</p>
                  <p class="text-xs text-slate-600 truncate mt-0.5">答: ${escapeHtml(backText)}</p>
                </div>
                <button type="button" data-star-card-id="${card.id}" onclick="window.handleToggleStar('${card.id}')"
                  class="text-xl leading-none p-1.5 rounded-lg transition ${isStarred ? 'text-amber-400 hover:text-amber-500' : 'text-slate-300 hover:text-amber-400'}"
                  title="${isStarred ? '星マークを外す' : '星マークをつける'}">
                  ${isStarred ? '★' : '☆'}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : `
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-800 font-semibold max-w-xl mx-auto">
        間違えた問題はありませんでした！この調子で次のセットも進めましょう。
      </div>
    `;

  containerEl.innerHTML = `
    <div class="text-center space-y-6 py-4 my-auto">
      <div>
        <span class="text-xs font-bold px-3 py-1 rounded-full ${badgeColor}">${escapeHtml(modeLabel)} 完了</span>
        <h3 class="text-xl md:text-2xl font-extrabold text-slate-800 mt-2">${message}</h3>
      </div>

      <div class="flex flex-col md:flex-row items-center justify-center gap-6 md:gap-10 py-2">
        <div class="relative w-44 h-44 flex items-center justify-center shrink-0">
          <div id="result-donut-chart"
            class="w-full h-full rounded-full transition-all duration-700 ease-out shadow-inner"
            style="background: conic-gradient(#10b981 0% 0%, #f43f5e 0% 100%);">
          </div>
          <div class="absolute inset-4 bg-white rounded-full flex flex-col items-center justify-center shadow-sm">
            <span class="text-xs font-bold text-slate-400">正答率</span>
            <span id="result-accuracy-number" class="text-3xl font-extrabold text-slate-800">0%</span>
            <span class="text-xs font-semibold text-slate-500 mt-0.5">${correctCount} / ${totalCount} 問</span>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-left w-full max-w-sm">
          <div class="bg-emerald-50 border border-emerald-200 px-4 py-2.5 rounded-xl flex items-center justify-between gap-4">
            <div class="flex items-center gap-2">
              <span class="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
              <span class="text-xs font-bold text-emerald-900">正解</span>
            </div>
            <span class="text-base font-extrabold text-emerald-700 tabular-nums">${correctCount}問</span>
          </div>
          <div class="bg-rose-50 border border-rose-200 px-4 py-2.5 rounded-xl flex items-center justify-between gap-4">
            <div class="flex items-center gap-2">
              <span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span>
              <span class="text-xs font-bold text-rose-900">不正解</span>
            </div>
            <span class="text-base font-extrabold text-rose-700 tabular-nums">${wrongCount}問</span>
          </div>
          ${timingBoxesHtml}
        </div>
      </div>

      <div id="result-test-leaderboard-slot"></div>

      ${slowCardsHtml}
      ${wrongListHtml}

      <div class="flex flex-wrap justify-center gap-3 pt-2">
        ${wrongCards.length > 0 ? `
          <button type="button" id="result-retry-wrong-btn" class="bg-rose-500 hover:bg-rose-600 text-white font-bold px-5 py-3 rounded-xl shadow transition">
            🔥 間違えた${wrongCards.length}問だけ解き直す
          </button>
        ` : ''}
        <button type="button" id="result-retry-all-btn" class="bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-bold px-5 py-3 rounded-xl transition">
          ↻ もう一度最初から学習
        </button>
        <button type="button" id="result-back-btn" class="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-6 py-3 rounded-xl shadow transition">
          元の画面に戻る
        </button>
      </div>
    </div>
  `;

  if (leaderboardParams) {
    mountTestLeaderboardPanel(document.getElementById('result-test-leaderboard-slot'), leaderboardParams);
  }

  requestAnimationFrame(() => {
    setTimeout(() => {
      const chartEl = document.getElementById('result-donut-chart');
      const numEl = document.getElementById('result-accuracy-number');
      if (chartEl) {
        chartEl.style.background = `conic-gradient(#10b981 0% ${accuracyPct}%, #f43f5e ${accuracyPct}% 100%)`;
      }
      if (numEl) {
        numEl.textContent = `${accuracyPct}%`;
      }
    }, 60);
  });

  const starAllBtn = document.getElementById('result-star-all-wrong-btn');
  if (starAllBtn && state.currentUser) {
    starAllBtn.addEventListener('click', async () => {
      const toInsert = wrongCards
        .filter(c => !state.starredCardIds.has(c.id))
        .map(c => ({ user_id: state.currentUser.id, card_id: c.id }));
      if (toInsert.length > 0) {
        await supabaseClient.from('starred_cards').insert(toInsert);
        toInsert.forEach(row => {
          state.starredCardIds.add(row.card_id);
          syncStarButtonsUI(row.card_id, true);
        });
        updateDeckStarCountUI();
      }
      starAllBtn.textContent = '✓ すべてに星をつけました';
      starAllBtn.disabled = true;
    });
  }

  const retryWrongBtn = document.getElementById('result-retry-wrong-btn');
  if (retryWrongBtn && callbacks.onRetryWrong) {
    retryWrongBtn.addEventListener('click', callbacks.onRetryWrong);
  }
  const retryAllBtn = document.getElementById('result-retry-all-btn');
  if (retryAllBtn && callbacks.onRetryAll) {
    retryAllBtn.addEventListener('click', callbacks.onRetryAll);
  }
  const backBtn = document.getElementById('result-back-btn');
  if (backBtn && callbacks.onBack) {
    backBtn.addEventListener('click', callbacks.onBack);
  }
}

function getCardPreviewFront(card) {
  if (card.card_type === 'basic') return stripHtmlToText(card.content.front) || '（画像問題）';
  if (card.card_type === 'three_way') return stripHtmlToText(card.content.a) || '（3面カード）';
  if (card.card_type === 'order') return stripHtmlToText(card.content.prompt);
  if (card.card_type === 'multi_element') return stripHtmlToText(card.content.prompt);
  if (card.card_type === 'cloze') return stripHtmlToText(card.content.text).replace(/\{\{(.+?)\}\}/g, '（ $1 ）');
  return '';
}

function getCardPreviewBack(card) {
  if (card.card_type === 'basic') return stripHtmlToText(card.content.back) || '（画像解答）';
  if (card.card_type === 'three_way') {
    return [stripHtmlToText(card.content.b), stripHtmlToText(card.content.c)].filter(Boolean).join(' / ');
  }
  if (card.card_type === 'order') return card.content.items.join(' → ');
  if (card.card_type === 'multi_element') return card.content.answers.join(' / ');
  if (card.card_type === 'cloze') {
    return [...stripHtmlToText(card.content.text).matchAll(/\{\{(.+?)\}\}/g)].map(m => m[1]).join(' / ');
  }
  return '';
}

export function initStudyOptionEvents() {
  window.handleToggleStar = async function(cardId) {
    await toggleStarCard(cardId);
  };
}
