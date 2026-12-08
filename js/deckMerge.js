// js/deckMerge.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { openDeck } from './deckDetail.js';
import { invalidateGlobalSearchCache } from './globalSearch.js';
import { extractCardPlainText } from './globalSearch.js';

let availableDecks = [];
let selectedDeckIds = []; // 選択順＝統合時の結合順になる
let modalSearchQuery = '';
let sourceFilter = 'all'; // 'all' | 'mine' | 'saved'

function getCardDedupKey(card) {
  const plain = extractCardPlainText(card).replace(/\s+/g, ' ').trim().toLowerCase();
  return `${card.card_type}::${plain}`;
}

async function fetchMergeableDecks() {
  if (!state.currentUser) return [];

  const [{ data: myDecks }, { data: savedRows }, { data: folderRows }] = await Promise.all([
    supabaseClient
      .from('decks')
      .select('id, title, textbook_name, user_id, created_at')
      .eq('user_id', state.currentUser.id)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('saved_decks')
      .select('deck_id, decks(id, title, textbook_name, user_id, created_at)')
      .eq('user_id', state.currentUser.id),
    supabaseClient
      .from('folders')
      .select('id, title, folder_decks(deck_id)')
      .eq('user_id', state.currentUser.id)
      .order('created_at', { ascending: false })
  ]);

  const deckMap = new Map();
  (myDecks || []).forEach(d => {
    deckMap.set(d.id, { ...d, _source: 'mine', _folderNames: [] });
  });
  (savedRows || []).forEach(r => {
    const d = r.decks;
    if (d && !deckMap.has(d.id)) {
      deckMap.set(d.id, { ...d, _source: 'saved', _folderNames: [] });
    }
  });

  // フォルダ所属情報も付与（検索や確認用）
  (folderRows || []).forEach(f => {
    (f.folder_decks || []).forEach(fd => {
      const target = deckMap.get(fd.deck_id);
      if (target) target._folderNames.push(f.title);
    });
  });

  const allIds = [...deckMap.keys()];
  if (allIds.length > 0) {
    const { data: cardRows } = await supabaseClient
      .from('cards')
      .select('deck_id')
      .in('deck_id', allIds);
    const counts = {};
    (cardRows || []).forEach(c => {
      counts[c.deck_id] = (counts[c.deck_id] || 0) + 1;
    });
    deckMap.forEach((d, id) => {
      d._cardCount = counts[id] || 0;
    });
  }

  return [...deckMap.values()];
}

function renderSelectedOrderList() {
  const box = document.getElementById('merge-selected-order-box');
  const listEl = document.getElementById('merge-selected-order-list');
  const summaryEl = document.getElementById('merge-selected-summary');
  const execBtn = document.getElementById('execute-merge-decks-btn');
  if (!box || !listEl || !summaryEl || !execBtn) return;

  const deckMap = new Map(availableDecks.map(d => [d.id, d]));
  const selectedDecks = selectedDeckIds.map(id => deckMap.get(id)).filter(Boolean);
  const totalCards = selectedDecks.reduce((sum, d) => sum + (d._cardCount || 0), 0);

  summaryEl.textContent = `${selectedDecks.length}セット選択中（合計 ${totalCards}枚）`;
  execBtn.disabled = selectedDecks.length < 2;

  if (selectedDecks.length === 0) {
    box.classList.add('hidden');
    return;
  }

  box.classList.remove('hidden');
  listEl.innerHTML = selectedDecks.map((d, idx) => `
    <div class="flex items-center justify-between gap-2 bg-indigo-50/70 border border-indigo-200 px-3 py-1.5 rounded-xl">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-[11px] font-extrabold text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200 shrink-0">${idx + 1}番目</span>
        <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(d.title)}</span>
        <span class="text-[11px] text-slate-500 shrink-0">(${d._cardCount || 0}枚)</span>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" data-merge-move="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}
          class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-30">↑</button>
        <button type="button" data-merge-move="down" data-idx="${idx}" ${idx === selectedDecks.length - 1 ? 'disabled' : ''}
          class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-30">↓</button>
        <button type="button" data-merge-remove="${d.id}"
          class="px-1.5 py-0.5 rounded bg-white border border-rose-200 text-[11px] font-bold text-rose-500 hover:bg-rose-50 ml-0.5">✕</button>
      </div>
    </div>
  `).join('');
}

function renderCandidateList() {
  const listEl = document.getElementById('merge-candidate-decks-list');
  if (!listEl) return;

  const q = modalSearchQuery.trim().toLowerCase();
  const filtered = availableDecks.filter(d => {
    if (sourceFilter === 'mine' && d._source !== 'mine') return false;
    if (sourceFilter === 'saved' && d._source !== 'saved') return false;
    if (q) {
      const hay = `${d.title || ''} ${d.textbook_name || ''} ${(d._folderNames || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">該当する単語帳がありません。</p>';
    return;
  }

  const selectedSet = new Set(selectedDeckIds);
  listEl.innerHTML = filtered.map(d => {
    const isChecked = selectedSet.has(d.id);
    const orderIdx = isChecked ? selectedDeckIds.indexOf(d.id) + 1 : null;
    const sourceBadge = d._source === 'mine'
      ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">マイ単語帳</span>'
      : '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">⭐ 保存済み</span>';
    const folderTags = (d._folderNames || []).slice(0, 2).map(fn =>
      `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">📁 ${escapeHtml(fn)}</span>`
    ).join('');

    return `
      <label class="flex items-center justify-between gap-3 p-3 rounded-xl border-2 cursor-pointer transition ${isChecked ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200/80 bg-white hover:border-indigo-300'}">
        <div class="flex items-center gap-3 min-w-0">
          <input type="checkbox" data-merge-deck-id="${d.id}" ${isChecked ? 'checked' : ''}
            class="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 shrink-0">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-xs font-extrabold text-slate-800 truncate">${escapeHtml(d.title)}</span>
              ${sourceBadge}
              ${folderTags}
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 truncate">
              ${d.textbook_name ? escapeHtml(d.textbook_name) + ' ・ ' : ''}${d._cardCount || 0}枚
            </p>
          </div>
        </div>
        ${orderIdx ? `<span class="text-[11px] font-extrabold text-white bg-indigo-600 px-2 py-0.5 rounded-full shrink-0">#${orderIdx}</span>` : ''}
      </label>
    `;
  }).join('');
}

export async function openMergeDecksModal(preselectedIds = [], defaultTitle = '') {
  const modal = document.getElementById('merge-decks-modal');
  if (!modal || !state.currentUser) return;

  modal.classList.remove('hidden');
  selectedDeckIds = [...preselectedIds];
  modalSearchQuery = '';
  sourceFilter = 'all';

  const searchInput = document.getElementById('merge-deck-search-input');
  const titleInput = document.getElementById('merge-new-deck-title');
  const textbookInput = document.getElementById('merge-new-deck-textbook');
  const listEl = document.getElementById('merge-candidate-decks-list');

  if (searchInput) searchInput.value = '';
  if (titleInput) titleInput.value = defaultTitle;
  if (textbookInput) textbookInput.value = '';
  if (listEl) listEl.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">単語帳一覧を読み込み中...</p>';

  document.querySelectorAll('.merge-source-filter-btn').forEach(btn => {
    const active = btn.dataset.sourceFilter === 'all';
    btn.className = active
      ? 'merge-source-filter-btn text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-indigo-600 text-white'
      : 'merge-source-filter-btn text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200';
  });

  availableDecks = await fetchMergeableDecks();
  renderCandidateList();
  renderSelectedOrderList();
}

function closeMergeDecksModal() {
  document.getElementById('merge-decks-modal')?.classList.add('hidden');
}

async function executeMergeDecks() {
  if (!state.currentUser || selectedDeckIds.length < 2) return;

  const titleInput = document.getElementById('merge-new-deck-title');
  const textbookInput = document.getElementById('merge-new-deck-textbook');
  const skipDupCheck = document.getElementById('merge-skip-duplicates-checkbox');
  const execBtn = document.getElementById('execute-merge-decks-btn');

  const deckMap = new Map(availableDecks.map(d => [d.id, d]));
  const orderedDecks = selectedDeckIds.map(id => deckMap.get(id)).filter(Boolean);

  let newTitle = titleInput?.value.trim() || '';
  if (!newTitle) {
    // タイトル未入力なら選択した先頭2つのタイトルから自動生成
    const headNames = orderedDecks.slice(0, 2).map(d => d.title).join(' ＋ ');
    newTitle = orderedDecks.length > 2 ? `${headNames} ほか（統合セット）` : `${headNames}（統合セット）`;
  }
  const newTextbook = textbookInput?.value.trim() || orderedDecks.find(d => d.textbook_name)?.textbook_name || null;
  const shouldDedup = Boolean(skipDupCheck?.checked);

  if (execBtn) {
    execBtn.disabled = true;
    execBtn.textContent = '統合セットを作成中...';
  }

  try {
    // 1. 選択された全単語帳のカードを取得
    let { data: allCards, error: fetchErr } = await supabaseClient
      .from('cards')
      .select('*')
      .in('deck_id', selectedDeckIds)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });

    if (fetchErr && String(fetchErr.message || '').includes('position')) {
      const retry = await supabaseClient
        .from('cards')
        .select('*')
        .in('deck_id', selectedDeckIds)
        .order('created_at', { ascending: true });
      allCards = retry.data;
      fetchErr = retry.error;
    }
    if (fetchErr) throw fetchErr;

    // 2. ユーザーが指定したセット順（selectedDeckIdsの順）にカードを並べる
    const cardsByDeck = new Map();
    selectedDeckIds.forEach(id => cardsByDeck.set(id, []));
    (allCards || []).forEach(c => {
      if (cardsByDeck.has(c.deck_id)) {
        cardsByDeck.get(c.deck_id).push(c);
      }
    });

    const mergedCards = [];
    const seenKeys = new Set();
    let skippedCount = 0;

    selectedDeckIds.forEach(dId => {
      const list = cardsByDeck.get(dId) || [];
      list.forEach(card => {
        if (shouldDedup) {
          const key = getCardDedupKey(card);
          if (seenKeys.has(key)) {
            skippedCount++;
            return;
          }
          seenKeys.add(key);
        }
        mergedCards.push(card);
      });
    });

    if (mergedCards.length === 0) {
      alert('選択された単語帳にカードが1枚もありません。');
      return;
    }

    // 3. 新しい単語帳を作成
    const { data: createdDeck, error: deckErr } = await supabaseClient
      .from('decks')
      .insert([{
        user_id: state.currentUser.id,
        title: newTitle,
        textbook_name: newTextbook
      }])
      .select()
      .single();
    if (deckErr || !createdDeck) throw deckErr || new Error('単語帳の作成に失敗しました');

    // 4. カードを新しい単語帳へ複製（50枚ずつチャンク分割して安全に保存）
    const rowsToInsert = mergedCards.map((c, idx) => ({
      deck_id: createdDeck.id,
      card_type: c.card_type,
      content: JSON.parse(JSON.stringify(c.content || {})),
      page_number: c.page_number ?? null,
      question_number: c.question_number ?? null,
      position: idx
    }));

    const CHUNK_SIZE = 50;
    let usePosition = true;
    for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
      const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
      const payload = usePosition ? chunk : chunk.map(({ position, ...rest }) => rest);
      let { error: insErr } = await supabaseClient.from('cards').insert(payload);

      if (insErr && usePosition && String(insErr.message || '').includes('position')) {
        usePosition = false;
        const fallbackChunk = chunk.map(({ position, ...rest }) => rest);
        const retry = await supabaseClient.from('cards').insert(fallbackChunk);
        insErr = retry.error;
      }
      if (insErr) throw insErr;
    }

    invalidateGlobalSearchCache();
    closeMergeDecksModal();

    const msg = skippedCount > 0
      ? `「${newTitle}」を作成しました！（${mergedCards.length}枚収録・重複 ${skippedCount}枚スキップ）`
      : `「${newTitle}」を作成しました！（計 ${mergedCards.length}枚）`;
    alert(msg);

    await openDeck(createdDeck.id, null, false);
  } catch (err) {
    console.error('Merge decks error:', err);
    alert('統合中にエラーが発生しました: ' + (err.message || err));
  } finally {
    if (execBtn) {
      execBtn.disabled = selectedDeckIds.length < 2;
      execBtn.textContent = '✨ 新しい単語帳として統合する';
    }
  }
}

export function initDeckMergeEvents() {
  document.getElementById('open-merge-decks-modal-btn')?.addEventListener('click', () => {
    openMergeDecksModal();
  });
  document.getElementById('close-merge-decks-modal-btn')?.addEventListener('click', closeMergeDecksModal);
  document.getElementById('cancel-merge-decks-btn')?.addEventListener('click', closeMergeDecksModal);

  document.getElementById('merge-deck-search-input')?.addEventListener('input', (e) => {
    modalSearchQuery = e.target.value;
    renderCandidateList();
  });

  document.querySelectorAll('.merge-source-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sourceFilter = btn.dataset.sourceFilter || 'all';
      document.querySelectorAll('.merge-source-filter-btn').forEach(b => {
        const active = b === btn;
        b.className = active
          ? 'merge-source-filter-btn text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-indigo-600 text-white'
          : 'merge-source-filter-btn text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200';
      });
      renderCandidateList();
    });
  });

  // チェックボックス選択・解除
  document.getElementById('merge-candidate-decks-list')?.addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-merge-deck-id]');
    if (!cb) return;
    const deckId = cb.dataset.mergeDeckId;
    if (cb.checked) {
      if (!selectedDeckIds.includes(deckId)) selectedDeckIds.push(deckId);
    } else {
      selectedDeckIds = selectedDeckIds.filter(id => id !== deckId);
    }
    renderCandidateList();
    renderSelectedOrderList();
  });

  // 結合順の並び替え・解除
  document.getElementById('merge-selected-order-list')?.addEventListener('click', (e) => {
    const moveBtn = e.target.closest('button[data-merge-move]');
    if (moveBtn) {
      const dir = moveBtn.dataset.mergeMove;
      const idx = Number(moveBtn.dataset.idx);
      if (dir === 'up' && idx > 0) {
        [selectedDeckIds[idx - 1], selectedDeckIds[idx]] = [selectedDeckIds[idx], selectedDeckIds[idx - 1]];
      } else if (dir === 'down' && idx < selectedDeckIds.length - 1) {
        [selectedDeckIds[idx], selectedDeckIds[idx + 1]] = [selectedDeckIds[idx + 1], selectedDeckIds[idx]];
      }
      renderCandidateList();
      renderSelectedOrderList();
      return;
    }

    const remBtn = e.target.closest('button[data-merge-remove]');
    if (remBtn) {
      const id = remBtn.dataset.mergeRemove;
      selectedDeckIds = selectedDeckIds.filter(x => x !== id);
      renderCandidateList();
      renderSelectedOrderList();
    }
  });

  document.getElementById('execute-merge-decks-btn')?.addEventListener('click', executeMergeDecks);

  // フォルダ画面など外部から「このセット群を統合する」と呼び出せるように公開
  window.openMergeDecksModal = openMergeDecksModal;
}
