// js/deckDetail.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames } from './auth.js';
import { updateUrlParams, showView } from './router.js';
import { getUserClasses } from './classes.js';
import { startQuizSession } from './study.js';
import { getUserFolders } from './folders.js';
import {
  loadUserStarredCards,
  updateDeckStarCountUI,
  parseTagsInput,
  collectUniqueTags
} from './studyOptions.js';
import { initImportExportEvents } from './importExport.js';
import {
  renderRichEditorHtml,
  bindRichEditors,
  getRichEditorValue,
  sanitizeRichHtml,
  getFontClass,
  FONT_OPTIONS
} from './richText.js';
import {
  renderImagePickerHtml,
  bindImagePickers,
  getPickedImageUrl,
  renderCardImageHtml
} from './imageUpload.js';
import { trackRecentAccess } from './recentTracker.js';
import { extractCardPlainText, invalidateGlobalSearchCache } from './globalSearch.js';
import { openDeckEditMode, exitDeckEditMode } from './deckEditor.js';
import { updateUrlParams, showView, captureReturnContext, applyReturnButtonLabel } from './router.js';

let latestStatsByCard = {};
let activeCardFilterMode = 'all';
let isCurrentDeckLiked = false;
let currentDeckLikesCount = 0;

function updateLikeButtonUI() {
  const btn = document.getElementById('toggle-like-deck-btn');
  const icon = document.getElementById('like-deck-icon');
  const countEl = document.getElementById('like-deck-count');
  if (!btn || !icon || !countEl) return;

  icon.textContent = isCurrentDeckLiked ? '❤️' : '🤍';
  countEl.textContent = String(currentDeckLikesCount);
  btn.title = isCurrentDeckLiked ? '高評価を取り消す' : 'この単語帳に高評価する';
  btn.className = isCurrentDeckLiked
    ? 'border-2 border-rose-400 bg-rose-100 hover:bg-rose-200 text-rose-800 px-3 py-2 rounded-xl font-extrabold text-xs shadow-2xs transition flex items-center gap-1'
    : 'border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 px-3 py-2 rounded-xl font-bold text-xs shadow-2xs transition flex items-center gap-1';
}

// ❤️ 高評価トグル（ファイル読み込み直後にグローバル登録）
window.handleToggleLikeDeck = async function() {
  if (!state.currentUser) {
    alert('ログインが必要です');
    return;
  }
  if (!state.currentDeck) return;

  const btn = document.getElementById('toggle-like-deck-btn');
  if (btn) btn.disabled = true;

  try {
    const { data, error } = await supabaseClient.rpc('toggle_deck_like', {
      p_deck_id: state.currentDeck.id
    });
    if (error) throw error;
    if (data) {
      isCurrentDeckLiked = Boolean(data.liked);
      currentDeckLikesCount = Number(data.likes_count || 0);
      state.currentDeck.likes_count = currentDeckLikesCount;
      updateLikeButtonUI();
    }
  } catch (err) {
    console.error('Like error:', err);
    alert('高評価の更新に失敗しました: ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
};

// 📋 複製して自分用にする（ファイル読み込み直後にグローバル登録）
window.handleDuplicateDeck = async function() {
  if (!state.currentUser) {
    alert('ログインが必要です');
    return;
  }
  if (!state.currentDeck) return;

  const defaultTitle = `${state.currentDeck.title}（コピー）`;
  const newTitle = prompt('自分の単語帳として複製します。新しいタイトルを入力してください:', defaultTitle);
  if (newTitle === null) return;

  const btn = document.getElementById('duplicate-deck-btn');
  const origText = btn ? btn.textContent : '📋 複製';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '複製中...';
  }
  try {
    const { data: newDeckId, error } = await supabaseClient.rpc('duplicate_deck', {
      p_source_deck_id: state.currentDeck.id,
      p_new_title: newTitle.trim() || defaultTitle
    });
    if (error) throw error;
    invalidateGlobalSearchCache();
    alert('自分の単語帳として複製しました！編集画面を開きます。');
    await openDeck(newDeckId, 'edit', false);
  } catch (err) {
    console.error('Duplicate error:', err);
    alert('複製に失敗しました: ' + (err.message || err));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }
};

function setDeckToolsDrawerState(isOpen, targetTab = null) {
  const drawer = document.getElementById('deck-tools-drawer');
  const toggleBtn = document.getElementById('toggle-deck-tools-btn');
  const chevron = document.getElementById('deck-tools-chevron');
  if (!drawer) return;
  if (isOpen) {
    drawer.classList.remove('hidden');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
    if (chevron) chevron.textContent = '▲';
    switchDeckToolTab(targetTab);
  } else {
    drawer.classList.add('hidden');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    if (chevron) chevron.textContent = '▼';
    switchDeckToolTab(null);
  }
}

function switchDeckToolTab(tabId) {
  const panesWrapper = document.getElementById('deck-tool-panes-wrapper');
  document.querySelectorAll('.deck-tool-tab').forEach(btn => {
    const active = tabId && btn.dataset.toolTab === tabId;
    btn.className = active
      ? 'deck-tool-tab text-xs font-extrabold px-3.5 py-2 rounded-xl bg-indigo-600 text-white shadow-2xs transition'
      : 'deck-tool-tab text-xs font-extrabold px-3.5 py-2 rounded-xl bg-white text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 shadow-2xs transition';
  });
  document.querySelectorAll('.deck-tool-pane').forEach(pane => {
    pane.classList.toggle('hidden', !tabId || pane.id !== `tool-pane-${tabId}`);
  });
  if (panesWrapper) {
    panesWrapper.classList.toggle('hidden', !tabId);
  }
}

export async function openDeck(deckId, autoStudyMode = null, skipPushState = false, initialToolTab = null, isBackNav = false) {
  if (!isBackNav) {
    captureReturnContext({ type: 'deck', id: deckId });
  }
  const { data: deck, error } = await supabaseClient.from('decks').select('*').eq('id', deckId).single();
  if (error || !deck) {
    alert('単語帳が見つからないか、アクセス権限がありません');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }
  applyReturnButtonLabel('back-to-dashboard-btn', '← ライブラリ（セット）に戻る');
  await setupAndRenderDeck(deck, autoStudyMode, skipPushState, initialToolTab);
}

export async function openDeckByShareId(shareId, autoStudyMode = null) {
  const { data: deck, error } = await supabaseClient.from('decks').select('*').eq('share_id', shareId).single();
  if (error || !deck) {
    alert('共有リンクが無効か、非公開に設定されています');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }
  await setupAndRenderDeck(deck, autoStudyMode, true, null);
}

function enterEditModeFromDetail(skipPushState = false) {
  if (!state.currentDeck || !state.isDeckOwner) return;
  setDeckToolsDrawerState(false);
  openDeckEditMode(state.currentDeck, state.currentCards, {
    skipPushState,
    onSaved: async () => {
      await openDeck(state.currentDeck.id, null, false);
    },
    onCancel: () => {
      updateUrlParams({ deck: state.currentDeck.id });
    }
  });
}

export async function setupAndRenderDeck(deck, autoStudyMode = null, skipPushState = false, initialToolTab = null) {
  state.currentDeck = deck;
  trackRecentAccess('decks', deck.id);
  state.isDeckOwner = state.currentUser && deck.user_id === state.currentUser.id;
  activeCardFilterMode = 'all';
  exitDeckEditMode(true);

  const searchInput = document.getElementById('deck-card-search-input');
  const searchClear = document.getElementById('deck-card-search-clear');
  if (searchInput) searchInput.value = '';
  if (searchClear) searchClear.classList.add('hidden');
  updateFilterChipUI();

  if (!skipPushState) {
    const params = deck.share_id && !state.isDeckOwner ? { share: deck.share_id } : { deck: deck.id };
    if (autoStudyMode) params.mode = autoStudyMode;
    updateUrlParams(params);
  }

  document.getElementById('detail-deck-title').textContent = deck.title;
  document.getElementById('detail-deck-textbook').textContent = deck.textbook_name ? `教科書: ${deck.textbook_name}` : '教科書未指定';
  await fetchDisplayNames([deck.user_id]);
  document.getElementById('detail-creator-name').textContent = state.profileCache[deck.user_id] || '作成者';
  document.getElementById('detail-creator-btn').onclick = () => window.openCreatorPage(deck.user_id);

  const sharedDeckBadge = document.getElementById('shared-deck-badge');
  const shareSettingsPanel = document.getElementById('share-settings-panel');
  const bulkImportOwnerBox = document.getElementById('bulk-import-owner-box');
  const enterEditBtn = document.getElementById('enter-deck-edit-mode-btn');

  if (state.isDeckOwner) {
    sharedDeckBadge.classList.add('hidden');
    shareSettingsPanel.classList.remove('hidden');
    if (bulkImportOwnerBox) bulkImportOwnerBox.classList.remove('hidden');
    if (enterEditBtn) enterEditBtn.classList.remove('hidden');
    document.getElementById('deck-visibility-select').value = deck.visibility || 'private';
    updateShareLinkBox(deck);
    await renderDeckClassShareToggles(deck.id);
  } else {
    sharedDeckBadge.classList.remove('hidden');
    shareSettingsPanel.classList.add('hidden');
    if (bulkImportOwnerBox) bulkImportOwnerBox.classList.add('hidden');
    if (enterEditBtn) enterEditBtn.classList.add('hidden');
  }

  await Promise.all([
    checkAndRenderLikeButton(deck),
    checkAndRenderSaveButton(deck.id),
    renderDeckFolderToggles(deck.id)
  ]);

  if (initialToolTab && state.isDeckOwner) {
    setDeckToolsDrawerState(true, initialToolTab);
  } else {
    setDeckToolsDrawerState(false, null);
  }

  await loadCardsAndStats(deck.id);

  if (autoStudyMode === 'edit' && state.isDeckOwner) {
    showView('detail');
    enterEditModeFromDetail(true);
  } else if (autoStudyMode === 'study' && state.currentCards.length > 0) {
    startQuizSession(state.currentCards, { isWeakMode: false, modeLabel: '全問学習', context: 'deck', skipPushState: true });
  } else if (autoStudyMode === 'weak' && state.weakCards.length > 0) {
    startQuizSession(state.weakCards, { isWeakMode: true, modeLabel: '🔥 苦手だけ復習', context: 'deck', skipPushState: true });
  } else {
    showView('detail');
  }
}

async function checkAndRenderLikeButton(deck) {
  const btn = document.getElementById('toggle-like-deck-btn');
  if (!btn) return;
  currentDeckLikesCount = Number(deck.likes_count || 0);
  isCurrentDeckLiked = false;

  if (state.currentUser) {
    const { data } = await supabaseClient
      .from('deck_likes')
      .select('deck_id')
      .eq('deck_id', deck.id)
      .eq('user_id', state.currentUser.id)
      .maybeSingle();
    isCurrentDeckLiked = Boolean(data);
  }
  updateLikeButtonUI();
}

function updateFilterChipUI() {
  document.querySelectorAll('.card-filter-chip').forEach(btn => {
    const isActive = btn.dataset.cardFilter === activeCardFilterMode;
    btn.className = isActive
      ? 'card-filter-chip text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-600 text-white transition'
      : 'card-filter-chip text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 transition';
  });
}

function updateShareLinkBox(deck) {
  const box = document.getElementById('share-link-box');
  if (deck.visibility === 'link' || deck.visibility === 'public') {
    box.classList.remove('hidden');
    const shareUrl = new URL(window.location.href);
    shareUrl.search = `?share=${deck.share_id}`;
    document.getElementById('share-url-input').value = shareUrl.toString();
  } else {
    box.classList.add('hidden');
  }
}

async function checkAndRenderSaveButton(deckId) {
  const btn = document.getElementById('toggle-save-deck-btn');
  if (!state.currentUser || state.isDeckOwner) {
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  const { data } = await supabaseClient.from('saved_decks').select('deck_id').eq('user_id', state.currentUser.id).eq('deck_id', deckId).maybeSingle();
  state.isCurrentDeckSaved = Boolean(data);
  updateSaveButtonUI();
}

function updateSaveButtonUI() {
  const btn = document.getElementById('toggle-save-deck-btn');
  if (state.isCurrentDeckSaved) {
    btn.textContent = '⭐ ライブラリ保存済み';
    btn.className = 'border-2 border-amber-500 bg-amber-400 hover:bg-amber-500 text-slate-900 px-3.5 py-2 rounded-xl font-bold text-xs shadow-2xs transition';
  } else {
    btn.textContent = '☆ ライブラリに保存';
    btn.className = 'border-2 border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-800 px-3.5 py-2 rounded-xl font-bold text-xs shadow-2xs transition';
  }
}

async function renderDeckClassShareToggles(deckId) {
  const box = document.getElementById('deck-class-share-box');
  const toggles = document.getElementById('deck-class-toggles');
  const userClasses = await getUserClasses();
  if (userClasses.length === 0) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  const { data: sharedRows } = await supabaseClient.from('class_decks').select('class_id').eq('deck_id', deckId);
  const sharedSet = new Set((sharedRows || []).map(r => r.class_id));
  toggles.innerHTML = userClasses.map(cls => {
    const isShared = sharedSet.has(cls.id);
    return `
      <button type="button" onclick="window.toggleDeckClassShare('${deckId}','${cls.id}', ${isShared})"
        class="text-xs px-2.5 py-1 rounded-full font-semibold border transition ${isShared ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'}">
        ${isShared ? '✓' : '+'}${escapeHtml(cls.name)}
      </button>
    `;
  }).join('');
}

async function renderDeckFolderToggles(deckId) {
  const box = document.getElementById('deck-folder-share-box');
  const toggles = document.getElementById('deck-folder-toggles');
  if (!box || !toggles || !state.currentUser) return;
  const folders = await getUserFolders();
  if (folders.length === 0) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  toggles.innerHTML = folders.map(folder => {
    const inFolder = (folder.folder_decks || []).some(fd => fd.deck_id === deckId);
    return `
      <button type="button" onclick="window.toggleDeckFolder('${deckId}','${folder.id}', ${inFolder})"
        class="text-xs px-2.5 py-1 rounded-full font-semibold border transition ${inFolder ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-600 border-slate-300 hover:border-amber-400'}">
        ${inFolder ? '✓📁' : '+📁'}${escapeHtml(folder.title)}
      </button>
    `;
  }).join('');
}

export async function loadCardsAndStats(deckId) {
  const cardsListEl = document.getElementById('cards-list');
  cardsListEl.innerHTML = '<p class="text-slate-500 text-sm">カードと学習履歴を読み込み中...</p>';
  await loadUserStarredCards();
  let { data: cards, error } = await supabaseClient
    .from('cards')
    .select('*')
    .eq('deck_id', deckId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  if (error && String(error.message || '').includes('position')) {
    const fallback = await supabaseClient
      .from('cards')
      .select('*')
      .eq('deck_id', deckId)
      .order('created_at', { ascending: true });
    cards = fallback.data;
    error = fallback.error;
  }
  if (error) {
    cardsListEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.currentCards = (cards || []).map(c => ({
    ...c,
    tags: Array.isArray(c.tags) ? c.tags : []
  }));
  document.getElementById('cards-count').textContent = state.currentCards.length;
  document.getElementById('stat-total-cards').textContent = `${state.currentCards.length}枚`;
  updateDeckStarCountUI();
  if (state.currentCards.length === 0) {
    state.weakCards = [];
    latestStatsByCard = {};
    updateStatsUI(0, 0, 0);
    cardsListEl.innerHTML = `
      <div class="bg-white p-6 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
        <p class="text-sm font-bold text-slate-600">まだカードがありません</p>
        ${state.isDeckOwner ? `<button type="button" id="empty-deck-open-edit-btn" class="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2 rounded-xl transition">✎ 編集モードでカードを追加する</button>` : ''}
      </div>
    `;
    document.getElementById('empty-deck-open-edit-btn')?.addEventListener('click', () => enterEditModeFromDetail(false));
    return;
  }
  const cardIds = state.currentCards.map(c => c.id);
  const { data: logs } = await supabaseClient
    .from('learning_logs')
    .select('card_id, is_correct, reviewed_at')
    .eq('user_id', state.currentUser.id)
    .in('card_id', cardIds)
    .order('reviewed_at', { ascending: false });
  const statsByCard = {};
  let totalAttempts = 0;
  let totalCorrect = 0;
  (logs || []).forEach(log => {
    totalAttempts++;
    if (log.is_correct) totalCorrect++;
    if (!statsByCard[log.card_id]) statsByCard[log.card_id] = { attempts: 0, correct: 0, lastResult: log.is_correct };
    statsByCard[log.card_id].attempts++;
    if (log.is_correct) statsByCard[log.card_id].correct++;
  });
  latestStatsByCard = statsByCard;
  state.weakCards = state.currentCards.filter(card => {
    const st = statsByCard[card.id];
    if (!st || st.attempts === 0) return false;
    return st.lastResult === false || (st.correct / st.attempts) < 0.7;
  });
  updateStatsUI(totalAttempts, totalCorrect, state.weakCards.length);
  renderFilteredCardsList();
}

export function renderFilteredCardsList() {
  const cardsListEl = document.getElementById('cards-list');
  if (!cardsListEl) return;
  const rawQuery = document.getElementById('deck-card-search-input')?.value.trim().toLowerCase() || '';
  const filteredCards = state.currentCards.filter(card => {
    const isWeak = state.weakCards.some(w => w.id === card.id);
    const isStarred = state.starredCardIds.has(card.id);
    if (activeCardFilterMode === 'weak' && !isWeak) return false;
    if (activeCardFilterMode === 'starred' && !isStarred) return false;
    if (rawQuery) {
      const plain = extractCardPlainText(card).toLowerCase();
      const meta = `${card.page_number !== null && card.page_number !== undefined ? `p.${card.page_number} ${card.page_number}` : ''} ${card.question_number || ''}`.toLowerCase();
      const tagsText = (card.tags || []).map(t => `#${t} ${t}`).join(' ').toLowerCase();
      if (!plain.includes(rawQuery) && !meta.includes(rawQuery) && !tagsText.includes(rawQuery)) return false;
    }
    return true;
  });
  if (filteredCards.length === 0) {
    cardsListEl.innerHTML = '<p class="text-slate-500 text-xs bg-white p-4 rounded-xl border border-slate-200/80 text-center">条件に一致するカードがありません。</p>';
    return;
  }
  const typeBadgeMap = {
    basic: { label: '一問一答', color: 'bg-blue-100 text-blue-700' },
    three_way: { label: '3面カード', color: 'bg-teal-100 text-teal-800' },
    order: { label: '並べ替え', color: 'bg-amber-100 text-amber-700' },
    multi_element: { label: '複数要素', color: 'bg-purple-100 text-purple-700' },
    cloze: { label: '穴埋め', color: 'bg-emerald-100 text-emerald-700' }
  };
  cardsListEl.innerHTML = filteredCards.map((card, idx) => {
    const badge = typeBadgeMap[card.card_type] || { label: card.card_type, color: 'bg-slate-100 text-slate-700' };
    const st = latestStatsByCard[card.id];
    const isWeak = state.weakCards.some(w => w.id === card.id);
    const isStarred = state.starredCardIds.has(card.id);
    const fontClass = getFontClass(card.content?.font);
    let accuracyHtml = '<span class="text-xs text-slate-400">未学習</span>';
    if (st && st.attempts > 0) {
      const pct = Math.round((st.correct / st.attempts) * 100);
      const rateColor = pct >= 80 ? 'text-emerald-600' : pct >= 50 ? 'text-amber-600' : 'text-rose-600';
      accuracyHtml = `<span class="text-xs font-semibold ${rateColor}">正答率 ${pct}%(${st.correct}/${st.attempts})</span>`;
    }
    let summaryHtml = '';
    if (card.card_type === 'basic') {
      summaryHtml = `
        <div class="font-bold text-slate-800 ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-28')}
        <div class="text-sm text-slate-600 mt-1 ${fontClass}">答: ${sanitizeRichHtml(card.content.back)}</div>
        ${renderCardImageHtml(card.content.backImage, 'max-h-28')}
      `;
    } else if (card.card_type === 'three_way') {
      const lb = card.content.labels || {};
      const la = escapeHtml((lb.a || '').trim() || 'A');
      const lbb = escapeHtml((lb.b || '').trim() || 'B');
      const lc = escapeHtml((lb.c || '').trim() || 'C');
      summaryHtml = `
        <div class="space-y-1.5">
          <div class="flex items-start gap-2">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 shrink-0">${la}</span>
            <div class="font-bold text-slate-800 ${fontClass}">${sanitizeRichHtml(card.content.a)}</div>
          </div>
          ${renderCardImageHtml(card.content.aImage, 'max-h-24')}
          <div class="flex items-start gap-2">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">${lbb}</span>
            <div class="text-sm text-slate-700 ${fontClass}">${sanitizeRichHtml(card.content.b)}</div>
          </div>
          ${renderCardImageHtml(card.content.bImage, 'max-h-24')}
          <div class="flex items-start gap-2">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">${lc}</span>
            <div class="text-sm text-slate-600 ${fontClass}">${sanitizeRichHtml(card.content.c)}</div>
          </div>
          ${renderCardImageHtml(card.content.cImage, 'max-h-24')}
        </div>
      `;
    } else if (card.card_type === 'order') {
      summaryHtml = `
        <div class="font-bold text-slate-800 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
        <p class="text-xs text-slate-600 mt-1">正解順: ${card.content.items.map(escapeHtml).join(' → ')}</p>
      `;
    } else if (card.card_type === 'multi_element') {
      summaryHtml = `
        <div class="font-bold text-slate-800 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
        <p class="text-xs text-slate-600 mt-1">要素(${card.content.answers.length}個): ${card.content.answers.map(escapeHtml).join(' / ')}</p>
      `;
    } else if (card.card_type === 'cloze') {
      const formatted = sanitizeRichHtml(card.content.text).replace(/\{\{(.+?)\}\}/g, '<span class="font-bold text-emerald-700 underline">[$1]</span>');
      summaryHtml = `
        <div class="text-slate-800 ${fontClass}">${formatted}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
      `;
    }
    const metaText = [
      card.page_number !== null && card.page_number !== undefined ? `P.${card.page_number}` : '',
      card.question_number || ''
    ].filter(Boolean).join(' / ');
    const tagsHtml = (card.tags || []).map(t =>
      `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80">#${escapeHtml(t)}</span>`
    ).join('');
    return `
      <div id="card-item-${card.id}" class="bg-white p-4 rounded-xl shadow-2xs border ${isWeak ? 'border-rose-200' : 'border-slate-200/80'} space-y-3">
        <div class="flex justify-between items-start gap-3">
          <div class="space-y-1 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] font-bold text-slate-400">#${idx + 1}</span>
              <span class="text-xs font-semibold px-2 py-0.5 rounded ${badge.color}">${badge.label}</span>
              ${isWeak ? '<span class="text-xs font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-700">🔥 要復習</span>' : ''}
              ${accuracyHtml}
              ${metaText ? `<span class="text-xs text-slate-400">・${escapeHtml(metaText)}</span>` : ''}
              ${tagsHtml}
            </div>
            <div class="pt-1">${summaryHtml}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-star-card-id="${card.id}" onclick="window.handleToggleStar('${card.id}')"
              class="text-xl leading-none p-1 rounded-lg transition ${isStarred ? 'text-amber-400 hover:text-amber-500' : 'text-slate-300 hover:text-amber-400'}"
              title="${isStarred ? '星マークを外す' : '星マークをつける'}">
              ${isStarred ? '★' : '☆'}
            </button>
            ${state.isDeckOwner ? `
              <button type="button" onclick="window.openEditCard('${card.id}')" class="text-xs bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 px-2.5 py-1 rounded font-medium transition">✎ 編集</button>
              <button type="button" onclick="window.deleteCard('${card.id}')" class="text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1 rounded font-medium transition">削除</button>
            ` : ''}
          </div>
        </div>
        <div id="card-edit-form-${card.id}" class="hidden pt-3 border-t border-slate-100 bg-slate-50 p-3.5 rounded-lg space-y-2.5"></div>
      </div>
    `;
  }).join('');
}

function updateStatsUI(totalAttempts, totalCorrect, weakCount) {
  document.getElementById('stat-accuracy-rate').textContent = totalAttempts > 0 ? `${Math.round((totalCorrect / totalAttempts) * 100)}%` : '--%';
  document.getElementById('stat-weak-cards').textContent = `${weakCount}枚`;
  const weakCountEl = document.getElementById('weak-cards-count');
  const weakBtnEl = document.getElementById('start-weak-study-btn');
  if (weakCountEl) weakCountEl.textContent = weakCount;
  if (weakBtnEl) weakBtnEl.disabled = weakCount === 0;
}

export function initDeckDetailEvents() {
  const drawer = document.getElementById('deck-tools-drawer');
  document.getElementById('toggle-deck-tools-btn')?.addEventListener('click', () => {
    const isCurrentlyOpen = drawer && !drawer.classList.contains('hidden');
    setDeckToolsDrawerState(!isCurrentlyOpen, null);
  });
  document.getElementById('close-deck-tools-btn')?.addEventListener('click', () => {
    setDeckToolsDrawerState(false);
  });
  document.querySelectorAll('.deck-tool-tab').forEach(btn => {
    btn.addEventListener('click', () => switchDeckToolTab(btn.dataset.toolTab));
  });
  document.getElementById('enter-deck-edit-mode-btn')?.addEventListener('click', () => {
    enterEditModeFromDetail(false);
  });
  window.openDeckTool = (tabId) => {
    if (tabId === 'edit' || tabId === 'add') {
      enterEditModeFromDetail(false);
    } else {
      setDeckToolsDrawerState(true, tabId);
    }
  };

  const cardSearchInput = document.getElementById('deck-card-search-input');
  const cardSearchClear = document.getElementById('deck-card-search-clear');
  if (cardSearchInput) {
    cardSearchInput.addEventListener('input', () => {
      if (cardSearchClear) cardSearchClear.classList.toggle('hidden', cardSearchInput.value.length === 0);
      renderFilteredCardsList();
    });
  }
  if (cardSearchClear) {
    cardSearchClear.addEventListener('click', () => {
      cardSearchInput.value = '';
      cardSearchClear.classList.add('hidden');
      renderFilteredCardsList();
      cardSearchInput.focus();
    });
  }
  document.querySelectorAll('.card-filter-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCardFilterMode = btn.dataset.cardFilter || 'all';
      updateFilterChipUI();
      renderFilteredCardsList();
    });
  });

  document.getElementById('toggle-save-deck-btn').addEventListener('click', async () => {
    if (!state.currentUser || !state.currentDeck || state.isDeckOwner) return;
    if (state.isCurrentDeckSaved) {
      await supabaseClient.from('saved_decks').delete().eq('user_id', state.currentUser.id).eq('deck_id', state.currentDeck.id);
      state.isCurrentDeckSaved = false;
    } else {
      await supabaseClient.from('saved_decks').insert([{ user_id: state.currentUser.id, deck_id: state.currentDeck.id }]);
      state.isCurrentDeckSaved = true;
    }
    invalidateGlobalSearchCache();
    updateSaveButtonUI();
  });

  document.getElementById('deck-visibility-select').addEventListener('change', async (e) => {
    if (!state.currentDeck || !state.isDeckOwner) return;
    const { data, error } = await supabaseClient.rpc('update_deck_settings', {
      p_deck_id: state.currentDeck.id,
      p_visibility: e.target.value
    });
    if (error) alert(`公開設定の更新に失敗しました: ${error.message}`);
    else if (data) {
      state.currentDeck = data;
      updateShareLinkBox(data);
    }
  });

  document.getElementById('copy-share-url-btn').addEventListener('click', async () => {
    const input = document.getElementById('share-url-input');
    const btn = document.getElementById('copy-share-url-btn');
    try {
      await navigator.clipboard.writeText(input.value);
      const orig = btn.textContent;
      btn.textContent = '✓ コピー完了！';
      setTimeout(() => { btn.textContent = orig; }, 2000);
    } catch {
      input.select();
      document.execCommand('copy');
      alert('共有URLをコピーしました！');
    }
  });

  initImportExportEvents(loadCardsAndStats);
  window.openDeck = openDeck;

  window.toggleDeckClassShare = async function(deckId, classId, currentlyShared) {
    if (!state.currentUser) return;
    if (currentlyShared) {
      await supabaseClient.from('class_decks').delete().eq('class_id', classId).eq('deck_id', deckId);
    } else {
      await supabaseClient.from('class_decks').insert([{ class_id: classId, deck_id: deckId, added_by: state.currentUser.id }]);
    }
    await renderDeckClassShareToggles(deckId);
  };

  window.toggleDeckFolder = async function(deckId, folderId, currentlyInFolder) {
    if (!state.currentUser) return;
    if (currentlyInFolder) {
      await supabaseClient.from('folder_decks').delete().eq('folder_id', folderId).eq('deck_id', deckId);
    } else {
      await supabaseClient.from('folder_decks').insert([{ folder_id: folderId, deck_id: deckId }]);
    }
    await renderDeckFolderToggles(deckId);
  };

  window.deleteCard = async function(cardId) {
    if (!state.isDeckOwner || !confirm('このカードを削除しますか？')) return;
    const { error } = await supabaseClient.from('cards').delete().eq('id', cardId);
    if (error) alert(`削除エラー: ${error.message}`);
    else if (state.currentDeck) {
      invalidateGlobalSearchCache();
      await loadCardsAndStats(state.currentDeck.id);
    }
  };

  window.toggleInlineEditTag = function(cardId, tag) {
    const input = document.getElementById(`edit-tags-${cardId}`);
    if (!input) return;
    const cur = new Set(parseTagsInput(input.value));
    if (cur.has(tag)) cur.delete(tag);
    else cur.add(tag);
    input.value = [...cur].join(', ');
  };

  window.openEditCard = function(cardId) {
    if (!state.isDeckOwner) return;
    const card = state.currentCards.find(c => c.id === cardId);
    const formBox = document.getElementById(`card-edit-form-${cardId}`);
    if (!card || !formBox) return;
    if (!formBox.classList.contains('hidden')) {
      formBox.classList.add('hidden');
      return;
    }
    const currentFont = card.content?.font || 'sans';
    const fontSelectHtml = `
      <div class="flex items-center justify-end gap-2">
        <label class="text-[11px] text-slate-500">フォント:</label>
        <select id="edit-font-${cardId}" class="border rounded px-2 py-1 text-xs bg-white">
          ${FONT_OPTIONS.map(f => `<option value="${f.id}" ${currentFont === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}
        </select>
      </div>
    `;
    let fieldsHtml = '';
    if (card.card_type === 'basic') {
      fieldsHtml = `
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">表面</label>
          ${renderRichEditorHtml({ id: `edit-front-${cardId}`, initialHtml: card.content.front, minHeightClass: 'min-h-[56px]' })}
          ${renderImagePickerHtml({ id: `edit-front-img-${cardId}`, initialUrl: card.content.frontImage || '', label: '表面の画像を添付' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">裏面</label>
          ${renderRichEditorHtml({ id: `edit-back-${cardId}`, initialHtml: card.content.back, minHeightClass: 'min-h-[56px]' })}
          ${renderImagePickerHtml({ id: `edit-back-img-${cardId}`, initialUrl: card.content.backImage || '', label: '裏面の画像を添付' })}
        </div>
      `;
    } else if (card.card_type === 'three_way') {
      const lb = card.content.labels || {};
      fieldsHtml = `
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="block text-[11px] text-slate-500 mb-0.5">項目名A</label>
            <input type="text" id="edit-3way-label-a-${cardId}" value="${escapeHtml(lb.a || '要素A')}" class="w-full border rounded px-2 py-1 text-xs bg-white">
          </div>
          <div>
            <label class="block text-[11px] text-slate-500 mb-0.5">項目名B</label>
            <input type="text" id="edit-3way-label-b-${cardId}" value="${escapeHtml(lb.b || '要素B')}" class="w-full border rounded px-2 py-1 text-xs bg-white">
          </div>
          <div>
            <label class="block text-[11px] text-slate-500 mb-0.5">項目名C</label>
            <input type="text" id="edit-3way-label-c-${cardId}" value="${escapeHtml(lb.c || '要素C')}" class="w-full border rounded px-2 py-1 text-xs bg-white">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-teal-700 mb-1">要素A</label>
          ${renderRichEditorHtml({ id: `edit-3way-a-${cardId}`, initialHtml: card.content.a, minHeightClass: 'min-h-[48px]' })}
          ${renderImagePickerHtml({ id: `edit-3way-a-img-${cardId}`, initialUrl: card.content.aImage || '', label: '要素Aの画像' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-teal-700 mb-1">要素B</label>
          ${renderRichEditorHtml({ id: `edit-3way-b-${cardId}`, initialHtml: card.content.b, minHeightClass: 'min-h-[48px]' })}
          ${renderImagePickerHtml({ id: `edit-3way-b-img-${cardId}`, initialUrl: card.content.bImage || '', label: '要素Bの画像' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-teal-700 mb-1">要素C</label>
          ${renderRichEditorHtml({ id: `edit-3way-c-${cardId}`, initialHtml: card.content.c, minHeightClass: 'min-h-[48px]' })}
          ${renderImagePickerHtml({ id: `edit-3way-c-img-${cardId}`, initialUrl: card.content.cImage || '', label: '要素Cの画像' })}
        </div>
      `;
    } else if (card.card_type === 'order') {
      fieldsHtml = `
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">問題文</label>
          ${renderRichEditorHtml({ id: `edit-prompt-${cardId}`, initialHtml: card.content.prompt, minHeightClass: 'min-h-[44px]' })}
          ${renderImagePickerHtml({ id: `edit-img-${cardId}`, initialUrl: card.content.image || '', label: '問題画像を添付' })}
        </div>
        <div><label class="block text-xs font-bold text-slate-600 mb-1">正解順（1行に1つずつ）</label><textarea id="edit-items-${cardId}" rows="3" class="w-full border rounded p-2 text-sm bg-white">${escapeHtml(card.content.items.join('\n'))}</textarea></div>
      `;
    } else if (card.card_type === 'multi_element') {
      fieldsHtml = `
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">問題文</label>
          ${renderRichEditorHtml({ id: `edit-prompt-${cardId}`, initialHtml: card.content.prompt, minHeightClass: 'min-h-[44px]' })}
          ${renderImagePickerHtml({ id: `edit-img-${cardId}`, initialUrl: card.content.image || '', label: '問題画像を添付' })}
        </div>
        <div><label class="block text-xs font-bold text-slate-600 mb-1">正解要素（1行に1つずつ）</label><textarea id="edit-answers-${cardId}" rows="3" class="w-full border rounded p-2 text-sm bg-white">${escapeHtml(card.content.answers.join('\n'))}</textarea></div>
      `;
    } else if (card.card_type === 'cloze') {
      fieldsHtml = `
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">穴埋め文章（{{語句}} で空欄指定）</label>
          ${renderRichEditorHtml({ id: `edit-cloze-${cardId}`, initialHtml: card.content.text, minHeightClass: 'min-h-[64px]' })}
          ${renderImagePickerHtml({ id: `edit-img-${cardId}`, initialUrl: card.content.image || '', label: '図表・参考画像を添付' })}
        </div>
      `;
    }
    const existingDeckTags = collectUniqueTags(state.currentCards);
    const cardTags = Array.isArray(card.tags) ? card.tags : [];
    const tagQuickChips = existingDeckTags.length > 0
      ? `
        <div class="flex flex-wrap items-center gap-1 mt-1">
          <span class="text-[10px] text-slate-400">既存タグ:</span>
          ${existingDeckTags.map(t => `
            <button type="button" onclick="window.toggleInlineEditTag('${cardId}','${escapeHtml(t)}')"
              class="text-[10px] font-bold px-2 py-0.5 rounded-full border border-slate-300 bg-white text-slate-600 hover:border-indigo-400">
              +${escapeHtml(t)}
            </button>
          `).join('')}
        </div>
      `
      : '';
    formBox.innerHTML = `
      ${fontSelectHtml}
      ${fieldsHtml}
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label class="block text-[11px] text-slate-500 mb-0.5">📖 ページ番号</label>
          <input type="number" id="edit-page-${cardId}" value="${card.page_number !== null && card.page_number !== undefined ? card.page_number : ''}" class="w-full border rounded p-1.5 text-xs bg-white">
        </div>
        <div>
          <label class="block text-[11px] text-slate-500 mb-0.5">🔢 問題番号</label>
          <input type="text" id="edit-qnum-${cardId}" value="${card.question_number ? escapeHtml(card.question_number) : ''}" class="w-full border rounded p-1.5 text-xs bg-white">
        </div>
        <div class="col-span-2">
          <label class="block text-[11px] text-slate-500 mb-0.5">🏷️ 区切り・タグ（カンマ区切り可）</label>
          <input type="text" id="edit-tags-${cardId}" value="${escapeHtml(cardTags.join(', '))}" placeholder="例: 第1章, 重要" class="w-full border rounded p-1.5 text-xs bg-white">
          ${tagQuickChips}
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-1">
        <button type="button" onclick="document.getElementById('card-edit-form-${cardId}').classList.add('hidden')" class="text-xs bg-white border border-slate-300 text-slate-600 px-3 py-1.5 rounded font-semibold">キャンセル</button>
        <button type="button" onclick="window.saveEditedCard('${cardId}')" class="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded font-bold">変更を保存</button>
      </div>
    `;
    formBox.classList.remove('hidden');
    bindRichEditors(formBox);
    bindImagePickers(formBox);
  };

  window.saveEditedCard = async function(cardId) {
    if (!state.isDeckOwner || !state.currentDeck) return;
    const card = state.currentCards.find(c => c.id === cardId);
    if (!card) return;
    const font = document.getElementById(`edit-font-${cardId}`)?.value || 'sans';
    let newContent = null;
    if (card.card_type === 'basic') {
      const frontObj = getRichEditorValue(`edit-front-${cardId}`);
      const backObj = getRichEditorValue(`edit-back-${cardId}`);
      const frontImage = getPickedImageUrl(`edit-front-img-${cardId}`) || null;
      const backImage = getPickedImageUrl(`edit-back-img-${cardId}`) || null;
      if ((!frontObj.text && !frontImage) || (!backObj.text && !backImage)) {
        return alert('表面と裏面の両方に文字または画像を入力してください');
      }
      newContent = { front: frontObj.html, back: backObj.html, frontImage, backImage, font };
    } else if (card.card_type === 'three_way') {
      const aObj = getRichEditorValue(`edit-3way-a-${cardId}`);
      const bObj = getRichEditorValue(`edit-3way-b-${cardId}`);
      const cObj = getRichEditorValue(`edit-3way-c-${cardId}`);
      const aImage = getPickedImageUrl(`edit-3way-a-img-${cardId}`) || null;
      const bImage = getPickedImageUrl(`edit-3way-b-img-${cardId}`) || null;
      const cImage = getPickedImageUrl(`edit-3way-c-img-${cardId}`) || null;
      if ((!aObj.text && !aImage) || (!bObj.text && !bImage) || (!cObj.text && !cImage)) {
        return alert('要素A・要素B・要素Cの3つすべてに文字または画像を入力してください');
      }
      const labelA = document.getElementById(`edit-3way-label-a-${cardId}`)?.value.trim() || '要素A';
      const labelB = document.getElementById(`edit-3way-label-b-${cardId}`)?.value.trim() || '要素B';
      const labelC = document.getElementById(`edit-3way-label-c-${cardId}`)?.value.trim() || '要素C';
      newContent = {
        a: aObj.html,
        b: bObj.html,
        c: cObj.html,
        aImage,
        bImage,
        cImage,
        labels: { a: labelA, b: labelB, c: labelC },
        font
      };
    } else if (card.card_type === 'order') {
      const promptObj = getRichEditorValue(`edit-prompt-${cardId}`);
      const image = getPickedImageUrl(`edit-img-${cardId}`) || null;
      const items = document.getElementById(`edit-items-${cardId}`).value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!promptObj.text || items.length < 2) return alert('問題文と2つ以上の要素を入力してください');
      newContent = { prompt: promptObj.html, items, image, font };
    } else if (card.card_type === 'multi_element') {
      const promptObj = getRichEditorValue(`edit-prompt-${cardId}`);
      const image = getPickedImageUrl(`edit-img-${cardId}`) || null;
      const answers = document.getElementById(`edit-answers-${cardId}`).value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!promptObj.text || answers.length < 2) return alert('問題文と2つ以上の正解要素を入力してください');
      newContent = { prompt: promptObj.html, answers, image, font };
    } else if (card.card_type === 'cloze') {
      const clozeObj = getRichEditorValue(`edit-cloze-${cardId}`);
      const image = getPickedImageUrl(`edit-img-${cardId}`) || null;
      if (!clozeObj.text || [...clozeObj.text.matchAll(/\{\{(.+?)\}\}/g)].length === 0) return alert('空欄部分を {{答え}} で囲んでください');
      newContent = { text: clozeObj.html, image, font };
    }
    const pageStr = document.getElementById(`edit-page-${cardId}`).value;
    const pageVal = pageStr !== '' ? parseInt(pageStr, 10) : null;
    const qNumVal = document.getElementById(`edit-qnum-${cardId}`).value.trim() || null;
    const tagsVal = parseTagsInput(document.getElementById(`edit-tags-${cardId}`)?.value || '');
    const { error } = await supabaseClient.rpc('update_card_item', {
      p_card_id: cardId,
      p_content: newContent,
      p_page_number: pageVal,
      p_question_number: qNumVal,
      p_tags: tagsVal
    });
    if (error) alert(`カード更新エラー: ${error.message}`);
    else {
      trackRecentAccess('decks', state.currentDeck.id);
      invalidateGlobalSearchCache();
      await loadCardsAndStats(state.currentDeck.id);
    }
  };
}
