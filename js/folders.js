// js/folders.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames } from './auth.js';
import { updateUrlParams, showView, switchDashboardSubView, captureReturnContext, applyReturnButtonLabel } from './router.js';
import { startQuizSession } from './study.js';
import { loadUserStarredCards, openStudySetupModal } from './studyOptions.js';
import { sortByRecentUsage } from './recentTracker.js';
import { renderUniversalDeckCard } from './universalCards.js';

let cachedFolders = [];
let availableFolderCandidateDecks = [];
let selectedFolderDeckIds = new Set();
let folderCandidateSourceFilter = 'all'; // 'all' | 'mine' | 'saved'
let isFolderAddPickerOpen = false;

export async function getUserFolders() {
  if (!state.currentUser) return [];
  const { data } = await supabaseClient
    .from('folders')
    .select('*, folder_decks(deck_id)')
    .eq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false });
  return data || [];
}

export function renderLibraryFoldersList() {
  const listEl = document.getElementById('folders-list');
  if (!listEl) return;
  const sortMode = document.getElementById('lib-folders-sort')?.value || 'recent';
  const keyword = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();

  let filtered = keyword
    ? cachedFolders.filter(f =>
        (f.title || '').toLowerCase().includes(keyword) ||
        (f.description || '').toLowerCase().includes(keyword)
      )
    : [...cachedFolders];

  if (sortMode === 'name') {
    filtered.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ja'));
  } else {
    filtered = sortByRecentUsage(filtered, 'folders');
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<p class="col-span-full text-slate-500 text-sm bg-white p-6 rounded-2xl border border-slate-200/80 text-center">${
      keyword
        ? '一致するフォルダが見つかりません。'
        : 'まだフォルダはありません。上のフォームや「＋ 作成」から科目やテスト範囲ごとにセットをまとめられます。'
    }</p>`;
    return;
  }

  listEl.innerHTML = filtered.map(folder => {
    const count = (folder.folder_decks || []).length;
    return `
      <div onclick="window.openFolderPage('${folder.id}')" class="sc-item-card sc-item-card-folder cursor-pointer">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100/90 text-amber-900 border border-amber-200/80">📁 フォルダ</span>
            <span class="text-[11px] font-bold text-amber-800/80 tabular-nums">${count} セット</span>
          </div>
          <div class="space-y-1">
            <h3 class="sc-card-title text-[15px] font-extrabold truncate">${escapeHtml(folder.title)}</h3>
            <p class="text-xs text-slate-500 line-clamp-1">${folder.description ? escapeHtml(folder.description) : 'セットまとめフォルダ'}</p>
          </div>
        </div>
        <div class="pt-3 border-t border-amber-100/80 flex items-center justify-between">
          <span class="text-[11px] font-semibold text-amber-800/70">マイフォルダ</span>
          <span class="sc-card-arrow text-xs font-extrabold text-amber-700">開く →</span>
        </div>
      </div>
    `;
  }).join('');
}

export async function loadMyFolders() {
  if (!state.currentUser) return;
  const listEl = document.getElementById('folders-list');
  if (listEl) listEl.innerHTML = '<p class="text-gray-500 text-sm">読み込み中...</p>';
  cachedFolders = await getUserFolders();
  renderLibraryFoldersList();
}

export async function openFolderPage(folderId, skipPushState = false, isBackNav = false) {
  if (!isBackNav) {
    captureReturnContext({ type: 'folder', id: folderId });
  }
  const { data: folder, error } = await supabaseClient
    .from('folders')
    .select('*')
    .eq('id', folderId)
    .single();

  if (error || !folder) {
    alert('フォルダが見つかりません');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }

  state.currentFolder = folder;
  isFolderAddPickerOpen = false;

  if (!skipPushState) updateUrlParams({ folder: folder.id });
  applyReturnButtonLabel('folder-back-btn', '← ライブラリ（フォルダ）に戻る');
  showView('folder');

  document.getElementById('folder-detail-title').textContent = folder.title;
  document.getElementById('folder-detail-desc').textContent = folder.description || '説明なし';

  await loadFolderDecksAndSelector(folder.id);
}

function getFilteredFolderCandidates() {
  const kw = (document.getElementById('folder-multi-deck-search')?.value || '').trim().toLowerCase();
  return availableFolderCandidateDecks.filter(d => {
    if (folderCandidateSourceFilter === 'mine' && d.sourceType !== 'mine') return false;
    if (folderCandidateSourceFilter === 'saved' && d.sourceType !== 'saved') return false;
    if (!kw) return true;
    return (
      (d.title || '').toLowerCase().includes(kw) ||
      (d.textbook_name || '').toLowerCase().includes(kw)
    );
  });
}

function renderFolderMultiSelectPicker() {
  const selectEl = document.getElementById('folder-add-deck-select');
  const addBtn = document.getElementById('folder-add-deck-btn');
  if (!selectEl || !addBtn) return;

  const wrapper = selectEl.parentElement;
  selectEl.classList.add('hidden');

  let pickerEl = document.getElementById('folder-multi-deck-picker');
  if (!pickerEl) {
    pickerEl = document.createElement('div');
    pickerEl.id = 'folder-multi-deck-picker';
    pickerEl.className = 'w-full space-y-2.5';
    wrapper.insertBefore(pickerEl, selectEl);
  }

  // 閉じているときはコンパクトな開閉ボタンのみ表示
  if (!isFolderAddPickerOpen) {
    addBtn.classList.add('hidden');
    const remainCount = availableFolderCandidateDecks.length;
    pickerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <button type="button" id="open-folder-deck-picker-btn"
          class="inline-flex items-center gap-2 text-xs font-extrabold px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 transition">
          <span>＋ フォルダにセットを追加する</span>
          ${remainCount > 0 ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-amber-700">${remainCount}件追加可</span>` : ''}
        </button>
      </div>
    `;
    pickerEl.querySelector('#open-folder-deck-picker-btn')?.addEventListener('click', () => {
      isFolderAddPickerOpen = true;
      renderFolderMultiSelectPicker();
    });
    return;
  }

  // 開いているときの表示
  addBtn.classList.remove('hidden');

  if (availableFolderCandidateDecks.length === 0) {
    pickerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
        <p class="text-xs text-slate-500">追加できるセットがありません（マイ単語帳・保存ライブラリはすべて追加済みです）</p>
        <button type="button" id="close-folder-deck-picker-btn" class="text-xs font-bold text-slate-500 hover:text-slate-800 shrink-0">▲ 閉じる</button>
      </div>
    `;
    pickerEl.querySelector('#close-folder-deck-picker-btn')?.addEventListener('click', () => {
      isFolderAddPickerOpen = false;
      renderFolderMultiSelectPicker();
    });
    addBtn.classList.add('hidden');
    return;
  }

  const existingSearch = document.getElementById('folder-multi-deck-search')?.value || '';
  pickerEl.innerHTML = `
    <div class="flex items-center justify-between pb-1">
      <span class="text-xs font-extrabold text-slate-700">フォルダに追加するセットを選択</span>
      <button type="button" id="close-folder-deck-picker-btn"
        class="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition">
        ▲ 閉じる
      </button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
        <button type="button" data-folder-src="all" class="folder-src-tab px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition">すべて</button>
        <button type="button" data-folder-src="mine" class="folder-src-tab px-2.5 py-1 rounded-lg text-[11px] font-bold transition">📚 マイ単語帳</button>
        <button type="button" data-folder-src="saved" class="folder-src-tab px-2.5 py-1 rounded-lg text-[11px] font-bold transition">⭐ 保存済み</button>
      </div>
      <input type="text" id="folder-multi-deck-search" value="${escapeHtml(existingSearch)}"
        placeholder="🔍 タイトル・教科書名で絞り込み..."
        class="flex-1 min-w-[160px] border border-slate-300 rounded-xl px-3 py-2 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500">
      <button type="button" id="folder-multi-select-all-btn"
        class="text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-800 transition">
        表示中をすべて選択
      </button>
      <button type="button" id="folder-multi-clear-btn"
        class="text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition">
        選択解除
      </button>
    </div>
    <div id="folder-multi-deck-checklist" class="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50"></div>
  `;

  const updateSourceTabsUI = () => {
    pickerEl.querySelectorAll('.folder-src-tab').forEach(btn => {
      const active = btn.dataset.folderSrc === folderCandidateSourceFilter;
      btn.className = active
        ? 'folder-src-tab px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-white text-amber-800 shadow-2xs transition'
        : 'folder-src-tab px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:text-slate-900 transition';
    });
  };

  const renderChecklist = () => {
    updateSourceTabsUI();
    const listContainer = document.getElementById('folder-multi-deck-checklist');
    if (!listContainer) return;

    const filtered = getFilteredFolderCandidates();
    if (filtered.length === 0) {
      listContainer.innerHTML = `<p class="p-3 text-xs text-slate-400 text-center">一致するセットがありません</p>`;
    } else {
      listContainer.innerHTML = filtered.map(d => {
        const checked = selectedFolderDeckIds.has(d.id);
        const isMine = d.sourceType === 'mine';
        return `
          <label class="flex items-center gap-2.5 px-3 py-2.5 cursor-pointer hover:bg-amber-50/60 transition select-none ${checked ? 'bg-amber-50/80' : ''}">
            <input type="checkbox" value="${d.id}" ${checked ? 'checked' : ''} class="folder-deck-checkbox w-4 h-4 rounded text-amber-500 focus:ring-amber-500">
            <span class="text-[10px] font-bold px-2 py-0.5 rounded shrink-0 ${isMine ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-100 text-amber-800'}">
              ${isMine ? '📚 マイ' : '⭐ 保存'}
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(d.title)}</p>
              ${d.textbook_name ? `<p class="text-[11px] text-indigo-600 truncate">${escapeHtml(d.textbook_name)}</p>` : ''}
            </div>
          </label>
        `;
      }).join('');
    }

    const count = selectedFolderDeckIds.size;
    addBtn.disabled = count === 0;
    if (count > 0) {
      addBtn.textContent = `選択した ${count} 件をフォルダに追加`;
      addBtn.className = 'bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold px-5 py-2.5 rounded-xl shadow-xs transition cursor-pointer';
    } else {
      addBtn.textContent = '追加するセットを選択してください';
      addBtn.className = 'bg-slate-200 text-slate-500 text-xs font-bold px-5 py-2.5 rounded-xl cursor-not-allowed';
    }
  };

  pickerEl.querySelector('#close-folder-deck-picker-btn')?.addEventListener('click', () => {
    isFolderAddPickerOpen = false;
    renderFolderMultiSelectPicker();
  });
  pickerEl.querySelectorAll('.folder-src-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      folderCandidateSourceFilter = btn.dataset.folderSrc;
      renderChecklist();
    });
  });
  pickerEl.querySelector('#folder-multi-deck-search')?.addEventListener('input', renderChecklist);
  pickerEl.querySelector('#folder-multi-select-all-btn')?.addEventListener('click', () => {
    getFilteredFolderCandidates().forEach(d => selectedFolderDeckIds.add(d.id));
    renderChecklist();
  });
  pickerEl.querySelector('#folder-multi-clear-btn')?.addEventListener('click', () => {
    selectedFolderDeckIds.clear();
    renderChecklist();
  });
  pickerEl.querySelector('#folder-multi-deck-checklist')?.addEventListener('change', (e) => {
    const cb = e.target.closest('.folder-deck-checkbox');
    if (!cb) return;
    if (cb.checked) selectedFolderDeckIds.add(cb.value);
    else selectedFolderDeckIds.delete(cb.value);
    renderChecklist();
  });

  renderChecklist();
}

export async function loadFolderDecksAndSelector(folderId) {
  const listEl = document.getElementById('folder-decks-list');
  listEl.innerHTML = '<p class="text-slate-500 text-sm">読み込み中...</p>';

  const [
    { data: folderRows },
    { data: myDecks },
    { data: savedRows }
  ] = await Promise.all([
    supabaseClient.from('folder_decks').select('deck_id, added_at, decks(*)').eq('folder_id', folderId).order('added_at', { ascending: false }),
    supabaseClient.from('decks').select('id, title, textbook_name, user_id').eq('user_id', state.currentUser.id).order('created_at', { ascending: false }),
    supabaseClient.from('saved_decks').select('deck_id, decks(id, title, textbook_name, user_id)').eq('user_id', state.currentUser.id)
  ]);

  const inFolderIds = new Set((folderRows || []).map(r => r.deck_id));
  const candidateMap = new Map();

  (myDecks || []).forEach(d => {
    if (!inFolderIds.has(d.id)) {
      candidateMap.set(d.id, { ...d, source: 'マイ単語帳', sourceType: 'mine' });
    }
  });

  (savedRows || []).forEach(r => {
    if (r.decks && !inFolderIds.has(r.decks.id) && !candidateMap.has(r.decks.id)) {
      candidateMap.set(r.decks.id, { ...r.decks, source: '保存ライブラリ', sourceType: 'saved' });
    }
  });

  availableFolderCandidateDecks = [...candidateMap.values()];
  selectedFolderDeckIds = new Set(
    [...selectedFolderDeckIds].filter(id => availableFolderCandidateDecks.some(d => d.id === id))
  );
  renderFolderMultiSelectPicker();

  const validRows = (folderRows || []).filter(r => r.decks);
  document.getElementById('folder-decks-count').textContent = validRows.length;

  await loadFolderStudyStats(validRows.map(r => r.decks.id));

  if (validRows.length === 0) {
    listEl.innerHTML = '<p class="col-span-full text-slate-500 text-sm bg-white p-5 rounded-2xl border border-slate-200/80 text-center">このフォルダにはまだセットが入っていません。「＋ フォルダにセットを追加する」から追加しましょう！</p>';
    return;
  }

  await fetchDisplayNames(validRows.map(r => r.decks.user_id));

  listEl.innerHTML = validRows.map(row => {
    const deck = row.decks;
    const isMine = deck.user_id === state.currentUser.id;
    const creatorName = state.profileCache[deck.user_id] || '作成者';
    return renderUniversalDeckCard(deck, {
      variant: isMine ? 'mine' : 'saved',
      creatorName,
      showCreator: true,
      actionLabel: '開く →',
      removeAction: {
        label: 'フォルダから外す',
        onClick: `window.removeDeckFromFolder('${folderId}', '${deck.id}')`
      }
    });
  }).join('');
}

async function loadFolderStudyStats(deckIds) {
  await loadUserStarredCards();
  if (!deckIds || deckIds.length === 0) {
    state.folderAllCards = [];
    state.folderWeakCards = [];
    updateFolderStudyButtonsUI(0, 0, 0);
    return;
  }

  let { data: cards, error } = await supabaseClient
    .from('cards')
    .select('*')
    .in('deck_id', deckIds)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });

  if (error && String(error.message || '').includes('position')) {
    const fallback = await supabaseClient
      .from('cards')
      .select('*')
      .in('deck_id', deckIds)
      .order('created_at', { ascending: true });
    cards = fallback.data;
  }

  state.folderAllCards = (cards || []).map(c => ({
    ...c,
    tags: Array.isArray(c.tags) ? c.tags : []
  }));

  if (state.folderAllCards.length === 0) {
    state.folderWeakCards = [];
    updateFolderStudyButtonsUI(0, 0, 0);
    return;
  }

  const cardIds = state.folderAllCards.map(c => c.id);
  const { data: logs } = await supabaseClient
    .from('learning_logs')
    .select('card_id, is_correct, reviewed_at')
    .eq('user_id', state.currentUser.id)
    .in('card_id', cardIds)
    .order('reviewed_at', { ascending: false });

  const statsByCard = {};
  (logs || []).forEach(log => {
    if (!statsByCard[log.card_id]) statsByCard[log.card_id] = { attempts: 0, correct: 0, lastResult: log.is_correct };
    statsByCard[log.card_id].attempts++;
    if (log.is_correct) statsByCard[log.card_id].correct++;
  });

  state.folderWeakCards = state.folderAllCards.filter(card => {
    const st = statsByCard[card.id];
    if (!st || st.attempts === 0) return false;
    return st.lastResult === false || (st.correct / st.attempts) < 0.7;
  });

  const starredCount = state.folderAllCards.filter(c => state.starredCardIds.has(c.id)).length;
  updateFolderStudyButtonsUI(state.folderAllCards.length, state.folderWeakCards.length, starredCount);
}

function updateFolderStudyButtonsUI(totalCount) {
  const allBtn = document.getElementById('folder-start-all-btn');
  const testBtn = document.getElementById('folder-start-test-btn');
  const totalEl = document.getElementById('folder-total-cards-count');
  if (totalEl) totalEl.textContent = totalCount;
  if (allBtn) allBtn.disabled = totalCount === 0;
  if (testBtn) testBtn.disabled = totalCount === 0;
}

export function initFolderEvents() {
  document.getElementById('create-folder-btn').addEventListener('click', async () => {
    const titleEl = document.getElementById('new-folder-title');
    const descEl = document.getElementById('new-folder-desc');
    const title = titleEl.value.trim();
    const desc = descEl.value.trim();
    if (!title) return alert('フォルダ名を入力してください');
    if (!state.currentUser) return;

    const { data: created, error } = await supabaseClient
      .from('folders')
      .insert([{ user_id: state.currentUser.id, title, description: desc || null }])
      .select()
      .single();

    if (error || !created) {
      alert(`フォルダ作成エラー: ${error ? error.message : '作成に失敗しました'}`);
      return;
    }

    titleEl.value = '';
    descEl.value = '';
    await openFolderPage(created.id);
  });

  document.getElementById('folder-add-deck-btn').addEventListener('click', async () => {
    if (!state.currentFolder || !state.currentUser) return;
    const deckIds = [...selectedFolderDeckIds];
    if (deckIds.length === 0) return alert('追加するセットを1つ以上選択してください');

    const btn = document.getElementById('folder-add-deck-btn');
    btn.disabled = true;
    btn.textContent = '追加中...';

    const rows = deckIds.map(deckId => ({
      folder_id: state.currentFolder.id,
      deck_id: deckId
    }));

    const { error } = await supabaseClient
      .from('folder_decks')
      .upsert(rows, { onConflict: 'folder_id,deck_id', ignoreDuplicates: true });

    if (error) {
      alert(`追加エラー: ${error.message}`);
      btn.disabled = false;
    } else {
      selectedFolderDeckIds.clear();
      isFolderAddPickerOpen = false;
      await loadFolderDecksAndSelector(state.currentFolder.id);
    }
  });

  document.getElementById('folder-start-all-btn')?.addEventListener('click', () => {
    openStudySetupModal({
      allCards: state.folderAllCards,
      weakCards: state.folderWeakCards,
      title: `📁 ${state.currentFolder.title}`,
      onStart: ({ scope, selectedCards, rangeSummary }) => {
        const baseLabel = scope === 'starred'
          ? `📁 ${state.currentFolder.title}・⭐ 星付き`
          : scope === 'weak'
            ? `📁 ${state.currentFolder.title}・🔥 苦手`
            : `📁 ${state.currentFolder.title}・全問学習`;
        const label = rangeSummary ? `${baseLabel} (${rangeSummary})` : baseLabel;
        startQuizSession(selectedCards, {
          isWeakMode: scope === 'weak',
          scope,
          modeLabel: label,
          context: 'folder'
        });
      }
    });
  });

  document.getElementById('edit-folder-btn').addEventListener('click', async () => {
    if (!state.currentFolder) return;
    const newTitle = prompt('新しいフォルダ名:', state.currentFolder.title);
    if (newTitle === null) return;
    const trimmed = newTitle.trim();
    if (!trimmed) return alert('フォルダ名を入力してください');
    const newDesc = prompt('フォルダの説明（任意）:', state.currentFolder.description || '');

    const { data: updated, error } = await supabaseClient
      .from('folders')
      .update({ title: trimmed, description: newDesc !== null ? (newDesc.trim() || null) : state.currentFolder.description })
      .eq('id', state.currentFolder.id)
      .select()
      .single();

    if (error) alert(`更新エラー: ${error.message}`);
    else if (updated) {
      state.currentFolder = updated;
      document.getElementById('folder-detail-title').textContent = updated.title;
      document.getElementById('folder-detail-desc').textContent = updated.description || '説明なし';
    }
  });

  document.getElementById('delete-folder-btn').addEventListener('click', async () => {
    if (!state.currentFolder) return;
    if (!confirm('このフォルダを削除しますか？（中の単語帳セット自体は削除されず、ライブラリに残ります）')) return;
    const { error } = await supabaseClient.from('folders').delete().eq('id', state.currentFolder.id);
    if (error) alert(`削除エラー: ${error.message}`);
    else {
      state.currentFolder = null;
      switchDashboardSubView('library', true, false, { libTab: 'folders' });
      showView('dashboard');
      if (window.refreshDashboard) await window.refreshDashboard();
    }
  });

  window.openFolderPage = openFolderPage;

  window.removeDeckFromFolder = async function(folderId, deckId) {
    await supabaseClient.from('folder_decks').delete().eq('folder_id', folderId).eq('deck_id', deckId);
    await loadFolderDecksAndSelector(folderId);
  };
}
