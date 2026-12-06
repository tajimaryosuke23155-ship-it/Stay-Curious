// js/deckDetail.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames } from './auth.js';
import { updateUrlParams, showView } from './router.js';
import { getUserClasses } from './classes.js';
import { startQuizSession } from './study.js';
import { getUserFolders } from './folders.js';
import { loadUserStarredCards, updateDeckStarCountUI, getThreeWayLabels } from './studyOptions.js';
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

let latestStatsByCard = {};
let activeCardFilterMode = 'all';

function setDeckToolsDrawerState(isOpen, targetTab = null) {
  const drawer = document.getElementById('deck-tools-drawer');
  const toggleBtn = document.getElementById('toggle-deck-tools-btn');
  const chevron = document.getElementById('deck-tools-chevron');
  if (!drawer) return;
  if (isOpen) {
    drawer.classList.remove('hidden');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
    if (chevron) chevron.textContent = '▲';
    if (targetTab) switchDeckToolTab(targetTab);
  } else {
    drawer.classList.add('hidden');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    if (chevron) chevron.textContent = '▼';
  }
}

function switchDeckToolTab(tabId) {
  document.querySelectorAll('.deck-tool-tab').forEach(btn => {
    const active = btn.dataset.toolTab === tabId;
    btn.className = active
      ? 'deck-tool-tab text-xs font-extrabold px-3 py-1.5 rounded-lg bg-indigo-600 text-white transition'
      : 'deck-tool-tab text-xs font-extrabold px-3 py-1.5 rounded-lg bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 transition';
  });
  document.querySelectorAll('.deck-tool-pane').forEach(pane => {
    pane.classList.toggle('hidden', pane.id !== `tool-pane-${tabId}`);
  });
  if (tabId === 'add') {
    setTimeout(() => {
      const firstEditor = document.getElementById('dynamic-card-fields')?.querySelector('.rich-editable-area');
      if (firstEditor) firstEditor.focus();
    }, 30);
  }
}

export async function openDeck(deckId, autoStudyMode = null, skipPushState = false, initialToolTab = null) {
  const { data: deck, error } = await supabaseClient.from('decks').select('*').eq('id', deckId).single();
  if (error || !deck) {
    alert('単語帳が見つからないか、アクセス権限がありません');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }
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

export async function setupAndRenderDeck(deck, autoStudyMode = null, skipPushState = false, initialToolTab = null) {
  state.currentDeck = deck;
  trackRecentAccess('decks', deck.id);
  state.isDeckOwner = state.currentUser && deck.user_id === state.currentUser.id;
  activeCardFilterMode = 'all';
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
  document.getElementById('edit-deck-title-input').value = deck.title || '';
  document.getElementById('edit-deck-textbook-input').value = deck.textbook_name || '';

  const sharedDeckBadge = document.getElementById('shared-deck-badge');
  const shareSettingsPanel = document.getElementById('share-settings-panel');
  const createCardContainer = document.getElementById('create-card-container');
  const bulkImportOwnerBox = document.getElementById('bulk-import-owner-box');
  const addTabBtn = document.getElementById('tool-tab-btn-add');
  const editTabBtn = document.getElementById('tool-tab-btn-edit');
  if (state.isDeckOwner) {
    sharedDeckBadge.classList.add('hidden');
    shareSettingsPanel.classList.remove('hidden');
    createCardContainer.classList.remove('hidden');
    if (bulkImportOwnerBox) bulkImportOwnerBox.classList.remove('hidden');
    if (addTabBtn) addTabBtn.classList.remove('hidden');
    if (editTabBtn) editTabBtn.classList.remove('hidden');
    document.getElementById('deck-visibility-select').value = deck.visibility || 'private';
    updateShareLinkBox(deck);
    await renderDeckClassShareToggles(deck.id);
  } else {
    sharedDeckBadge.classList.remove('hidden');
    shareSettingsPanel.classList.add('hidden');
    createCardContainer.classList.add('hidden');
    if (bulkImportOwnerBox) bulkImportOwnerBox.classList.add('hidden');
    if (addTabBtn) addTabBtn.classList.add('hidden');
    if (editTabBtn) editTabBtn.classList.add('hidden');
  }
  await checkAndRenderSaveButton(deck.id);
  await renderDeckFolderToggles(deck.id);
  renderCardFormFields(state.selectedCardType);

  if (initialToolTab && state.isDeckOwner) {
    setDeckToolsDrawerState(true, initialToolTab);
  } else {
    setDeckToolsDrawerState(false, state.isDeckOwner ? 'add' : 'share');
  }
  await loadCardsAndStats(deck.id);
  if (autoStudyMode === 'study' && state.currentCards.length > 0) {
    startQuizSession(state.currentCards, { isWeakMode: false, modeLabel: '全問学習', context: 'deck', skipPushState: true });
  } else if (autoStudyMode === 'weak' && state.weakCards.length > 0) {
    startQuizSession(state.weakCards, { isWeakMode: true, modeLabel: '🔥 苦手だけ復習', context: 'deck', skipPushState: true });
  } else {
    showView('detail');
  }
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
        ${isShared ? '✓ ' : '+ '}${escapeHtml(cls.name)}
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
        ${inFolder ? '✓ 📁 ' : '+ 📁 '}${escapeHtml(folder.title)}
      </button>
    `;
  }).join('');
}

export function renderCardFormFields(type, customLabels = null) {
  const container = document.getElementById('dynamic-card-fields');
  const fontSelectorHtml = `
    <div class="flex items-center justify-end gap-2">
      <label class="text-xs font-semibold text-slate-500">フォント:</label>
      <select id="input-card-font" class="border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white font-medium">
        ${FONT_OPTIONS.map(f => `<option value="${f.id}">${f.label}</option>`).join('')}
      </select>
    </div>
  `;
  if (type === 'basic') {
    container.innerHTML = `
      ${fontSelectorHtml}
      <div>
        <label class="block text-sm font-medium mb-1">表面（問題・英単語など）</label>
        ${renderRichEditorHtml({ id: 'input-basic-front', placeholder: '例: achieve（文字を選択して太字・斜体・下線・色変更できます）' })}
        ${renderImagePickerHtml({ id: 'input-basic-front-img', label: '表面の画像を添付' })}
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">裏面（答え・意味）</label>
        ${renderRichEditorHtml({ id: 'input-basic-back', placeholder: '例: 〜を達成する' })}
        ${renderImagePickerHtml({ id: 'input-basic-back-img', label: '裏面の画像を添付' })}
      </div>
    `;
  } else if (type === 'three_way') {
    const existingLabels = customLabels || getThreeWayLabels(state.currentCards);
    const labelA = existingLabels.a !== '要素A' ? existingLabels.a : '';
    const labelB = existingLabels.b !== '要素B' ? existingLabels.b : '';
    const labelC = existingLabels.c !== '要素C' ? existingLabels.c : '';
    container.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 bg-teal-50/70 border border-teal-200 px-3 py-2 rounded-xl">
        <span class="text-xs font-bold text-teal-800">🔄 3つの要素を入力（学習時に A→B / A→C / B→C の3通り＋反転で演習できます）</span>
        <div class="flex items-center gap-2">
          <label class="text-xs font-semibold text-slate-500">フォント:</label>
          <select id="input-card-font" class="border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white font-medium">
            ${FONT_OPTIONS.map(f => `<option value="${f.id}">${f.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名A（任意）</label>
          <input type="text" id="input-3way-label-a" value="${escapeHtml(labelA)}" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" placeholder="例: 白文">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名B（任意）</label>
          <input type="text" id="input-3way-label-b" value="${escapeHtml(labelB)}" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" placeholder="例: 書き下し文">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名C（任意）</label>
          <input type="text" id="input-3way-label-c" value="${escapeHtml(labelC)}" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" placeholder="例: 現代語訳">
        </div>
      </div>
      <div>
        <label class="block text-sm font-bold text-teal-800 mb-1">要素A</label>
        ${renderRichEditorHtml({ id: 'input-3way-a', placeholder: '例: 学而時習之', minHeightClass: 'min-h-[54px]' })}
        ${renderImagePickerHtml({ id: 'input-3way-a-img', label: '要素Aの画像を添付' })}
      </div>
      <div>
        <label class="block text-sm font-bold text-teal-800 mb-1">要素B</label>
        ${renderRichEditorHtml({ id: 'input-3way-b', placeholder: '例: 学びて時に之を習ふ', minHeightClass: 'min-h-[54px]' })}
        ${renderImagePickerHtml({ id: 'input-3way-b-img', label: '要素Bの画像を添付' })}
      </div>
      <div>
        <label class="block text-sm font-bold text-teal-800 mb-1">要素C</label>
        ${renderRichEditorHtml({ id: 'input-3way-c', placeholder: '例: 学んだことを機会あるごとに復習する', minHeightClass: 'min-h-[54px]' })}
        ${renderImagePickerHtml({ id: 'input-3way-c-img', label: '要素Cの画像を添付' })}
      </div>
    `;
  } else if (type === 'order') {
    container.innerHTML = `
      ${fontSelectorHtml}
      <div>
        <label class="block text-sm font-medium mb-1">問題文（何を並べ替えるか）</label>
        ${renderRichEditorHtml({ id: 'input-order-prompt', placeholder: '例: 以下の出来事を古い順に並べ替えよ', minHeightClass: 'min-h-[48px]' })}
        ${renderImagePickerHtml({ id: 'input-order-img', label: '問題画像を添付' })}
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">正しい順番の要素（1行に1つずつ、上から正解順に入力）</label>
        <textarea id="input-order-items" rows="4" class="w-full border rounded p-2" placeholder="大化の改新\n平城京遷都\n平安京遷都"></textarea>
      </div>
    `;
  } else if (type === 'multi_element') {
    container.innerHTML = `
      ${fontSelectorHtml}
      <div>
        <label class="block text-sm font-medium mb-1">問題文</label>
        ${renderRichEditorHtml({ id: 'input-multi-prompt', placeholder: '例: 日本国憲法の三原則をすべて挙げよ', minHeightClass: 'min-h-[48px]' })}
        ${renderImagePickerHtml({ id: 'input-multi-img', label: '問題画像を添付' })}
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">正解となる要素（1行に1つずつ入力・順不同で完答判定）</label>
        <textarea id="input-multi-answers" rows="4" class="w-full border rounded p-2" placeholder="国民主権\n基本的人権の尊重\n平和主義"></textarea>
      </div>
    `;
  } else if (type === 'cloze') {
    container.innerHTML = `
      ${fontSelectorHtml}
      <div>
        <label class="block text-sm font-medium mb-1">穴埋め文章（空欄にしたい語句を <code class="bg-slate-100 px-1 rounded text-indigo-600">{{語句}}</code> で囲む）</label>
        ${renderRichEditorHtml({ id: 'input-cloze-text', placeholder: '例: 光合成は植物の{{葉緑体}}で行われ、二酸化炭素と水から{{デンプン}}と酸素をつくる。', minHeightClass: 'min-h-[84px]' })}
        ${renderImagePickerHtml({ id: 'input-cloze-img', label: '図表・参考画像を添付' })}
      </div>
    `;
  }
  bindRichEditors(container);
  bindImagePickers(container);
}

export async function loadCardsAndStats(deckId) {
  const cardsListEl = document.getElementById('cards-list');
  cardsListEl.innerHTML = '<p class="text-slate-500 text-sm">カードと学習履歴を読み込み中...</p>';
  await loadUserStarredCards();
  const { data: cards, error } = await supabaseClient
    .from('cards')
    .select('*')
    .eq('deck_id', deckId)
    .order('created_at', { ascending: true });
  if (error) {
    cardsListEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.currentCards = cards || [];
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
        ${state.isDeckOwner ? `<button type="button" onclick="window.openDeckTool('add')" class="text-xs bg-indigo-600 text-white font-bold px-4 py-2 rounded-xl">＋ カードを追加する</button>` : ''}
      </div>
    `;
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
      const meta = `${card.page_number !== null ? `p.${card.page_number} ${card.page_number}` : ''} ${card.question_number || ''}`.toLowerCase();
      if (!plain.includes(rawQuery) && !meta.includes(rawQuery)) return false;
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
  cardsListEl.innerHTML = filteredCards.map(card => {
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
    const metaText = [card.page_number !== null ? `P.${card.page_number}` : '', card.question_number || ''].filter(Boolean).join(' / ');
    return `
      <div id="card-item-${card.id}" class="bg-white p-4 rounded-xl shadow-2xs border ${isWeak ? 'border-rose-200' : 'border-slate-200/80'} space-y-3">
        <div class="flex justify-between items-start gap-3">
          <div class="space-y-1 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-semibold px-2 py-0.5 rounded ${badge.color}">${badge.label}</span>
              ${isWeak ? '<span class="text-xs font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-700">🔥 要復習</span>' : ''}
              ${accuracyHtml}
              ${metaText ? `<span class="text-xs text-slate-400">・${escapeHtml(metaText)}</span>` : ''}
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
    setDeckToolsDrawerState(!isCurrentlyOpen);
  });
  document.getElementById('close-deck-tools-btn')?.addEventListener('click', () => {
    setDeckToolsDrawerState(false);
  });
  document.querySelectorAll('.deck-tool-tab').forEach(btn => {
    btn.addEventListener('click', () => switchDeckToolTab(btn.dataset.toolTab));
  });
  window.openDeckTool = (tabId) => setDeckToolsDrawerState(true, tabId);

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

  document.getElementById('save-deck-meta-btn').addEventListener('click', async () => {
    if (!state.currentDeck || !state.isDeckOwner) return;
    const newTitle = document.getElementById('edit-deck-title-input').value.trim();
    const newTextbook = document.getElementById('edit-deck-textbook-input').value.trim();
    if (!newTitle) return alert('タイトルを入力してください');
    const { data: updated, error } = await supabaseClient
      .from('decks')
      .update({ title: newTitle, textbook_name: newTextbook || null })
      .eq('id', state.currentDeck.id)
      .select()
      .single();
    if (error) alert(`更新エラー: ${error.message}`);
    else if (updated) {
      state.currentDeck = updated;
      invalidateGlobalSearchCache();
      document.getElementById('detail-deck-title').textContent = updated.title;
      document.getElementById('detail-deck-textbook').textContent = updated.textbook_name ? `教科書: ${updated.textbook_name}` : '教科書未指定';
      const btn = document.getElementById('save-deck-meta-btn');
      const orig = btn.textContent;
      btn.textContent = '✓ 保存しました！';
      setTimeout(() => { btn.textContent = orig; }, 1800);
    }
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
    const { data, error } = await supabaseClient.from('decks').update({ visibility: e.target.value }).eq('id', state.currentDeck.id).select().single();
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

  const cardTypeTabs = document.querySelectorAll('.card-type-tab');
  cardTypeTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      state.selectedCardType = tab.dataset.cardType;
      cardTypeTabs.forEach(t => {
        t.classList.remove('bg-indigo-600', 'text-white');
        t.classList.add('bg-slate-100', 'text-slate-700');
      });
      tab.classList.remove('bg-slate-100', 'text-slate-700');
      tab.classList.add('bg-indigo-600', 'text-white');
      renderCardFormFields(state.selectedCardType);
    });
  });

  document.getElementById('create-card-btn').addEventListener('click', async () => {
    if (!state.currentDeck || !state.isDeckOwner) return;
    let content = null;
    let preservedLabels = null;
    const type = state.selectedCardType;
    const font = document.getElementById('input-card-font')?.value || 'sans';
    if (type === 'basic') {
      const frontObj = getRichEditorValue('input-basic-front');
      const backObj = getRichEditorValue('input-basic-back');
      const frontImage = getPickedImageUrl('input-basic-front-img') || null;
      const backImage = getPickedImageUrl('input-basic-back-img') || null;
      if ((!frontObj.text && !frontImage) || (!backObj.text && !backImage)) {
        return alert('表面と裏面の両方に文字または画像を入力してください');
      }
      content = { front: frontObj.html, back: backObj.html, frontImage, backImage, font };
    } else if (type === 'three_way') {
      const aObj = getRichEditorValue('input-3way-a');
      const bObj = getRichEditorValue('input-3way-b');
      const cObj = getRichEditorValue('input-3way-c');
      const aImage = getPickedImageUrl('input-3way-a-img') || null;
      const bImage = getPickedImageUrl('input-3way-b-img') || null;
      const cImage = getPickedImageUrl('input-3way-c-img') || null;
      if ((!aObj.text && !aImage) || (!bObj.text && !bImage) || (!cObj.text && !cImage)) {
        return alert('要素A・要素B・要素Cの3つすべてに文字または画像を入力してください');
      }
      const labelA = document.getElementById('input-3way-label-a')?.value.trim() || '要素A';
      const labelB = document.getElementById('input-3way-label-b')?.value.trim() || '要素B';
      const labelC = document.getElementById('input-3way-label-c')?.value.trim() || '要素C';
      preservedLabels = { a: labelA, b: labelB, c: labelC };
      content = {
        a: aObj.html,
        b: bObj.html,
        c: cObj.html,
        aImage,
        bImage,
        cImage,
        labels: preservedLabels,
        font
      };
    } else if (type === 'order') {
      const promptObj = getRichEditorValue('input-order-prompt');
      const image = getPickedImageUrl('input-order-img') || null;
      const items = document.getElementById('input-order-items').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!promptObj.text || items.length < 2) return alert('問題文と、2つ以上の並べ替え要素を入力してください');
      content = { prompt: promptObj.html, items, image, font };
    } else if (type === 'multi_element') {
      const promptObj = getRichEditorValue('input-multi-prompt');
      const image = getPickedImageUrl('input-multi-img') || null;
      const answers = document.getElementById('input-multi-answers').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!promptObj.text || answers.length < 2) return alert('問題文と、2つ以上の正解要素を入力してください');
      content = { prompt: promptObj.html, answers, image, font };
    } else if (type === 'cloze') {
      const clozeObj = getRichEditorValue('input-cloze-text');
      const image = getPickedImageUrl('input-cloze-img') || null;
      if (!clozeObj.text || [...clozeObj.text.matchAll(/\{\{(.+?)\}\}/g)].length === 0) {
        return alert('空欄にしたい部分を {{答え}} のように二重波括弧で囲んでください');
      }
      content = { text: clozeObj.html, image, font };
    }
    const pageInput = document.getElementById('card-page-number');
    const qNumInput = document.getElementById('card-question-number');
    const pageVal = pageInput.value ? parseInt(pageInput.value, 10) : null;
    const qNumVal = qNumInput.value.trim() || null;
    const { error } = await supabaseClient.from('cards').insert([{
      deck_id: state.currentDeck.id,
      card_type: type,
      page_number: pageVal,
      question_number: qNumVal,
      content
    }]);
    if (error) {
      alert(`カード追加エラー: ${error.message}`);
    } else {
      trackRecentAccess('decks', state.currentDeck.id);
      invalidateGlobalSearchCache();
      renderCardFormFields(type, preservedLabels);
      const fontSelect = document.getElementById('input-card-font');
      if (fontSelect) fontSelect.value = font;
      qNumInput.value = '';
      await loadCardsAndStats(state.currentDeck.id);
      const nextEditor = document.getElementById('dynamic-card-fields').querySelector('.rich-editable-area');
      if (nextEditor) nextEditor.focus();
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
  window.openEditCard = function(cardId) {
    if (!state.isDeckOwner) return;
    const card = state.currentCards.find(c => c.id === cardId);
    const formBox = document.getElementById(`card-edit-form-${cardId}`);
    if (!card || !formBox) return;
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
    formBox.innerHTML = `
      ${fontSelectHtml}
      ${fieldsHtml}
      <div class="grid grid-cols-2 gap-2">
        <div><label class="block text-[11px] text-slate-500 mb-0.5">ページ番号</label><input type="number" id="edit-page-${cardId}" value="${card.page_number !== null ? card.page_number : ''}" class="w-full border rounded p-1.5 text-xs bg-white"></div>
        <div><label class="block text-[11px] text-slate-500 mb-0.5">問題番号</label><input type="text" id="edit-qnum-${cardId}" value="${card.question_number ? escapeHtml(card.question_number) : ''}" class="w-full border rounded p-1.5 text-xs bg-white"></div>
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
    const { error } = await supabaseClient.from('cards').update({ content: newContent, page_number: pageVal, question_number: qNumVal }).eq('id', cardId);
    if (error) alert(`カード更新エラー: ${error.message}`);
    else {
      trackRecentAccess('decks', state.currentDeck.id);
      invalidateGlobalSearchCache();
      await loadCardsAndStats(state.currentDeck.id);
    }
  };
}
