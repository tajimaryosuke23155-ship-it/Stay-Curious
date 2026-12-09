// js/deckEditor.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { updateUrlParams } from './router.js';
import {
  renderRichEditorHtml,
  bindRichEditors,
  getRichEditorValue,
  FONT_OPTIONS
} from './richText.js';
import {
  renderImagePickerHtml,
  bindImagePickers,
  getPickedImageUrl
} from './imageUpload.js';
import { invalidateGlobalSearchCache } from './globalSearch.js';
import { trackRecentAccess } from './recentTracker.js';
import { parseTagsInput, collectUniqueTags } from './studyOptions.js';

let draftCards = [];
let deletedCardIds = [];
let draggingIndex = null;
let onSavedCallback = null;
let onCancelCallback = null;

function createTempId() {
  return 'new_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
}

function buildDefaultContent(cardType) {
  if (cardType === 'basic') return { front: '', back: '', frontImage: null, backImage: null, font: 'sans' };
  if (cardType === 'three_way') {
    return {
      a: '', b: '', c: '',
      aImage: null, bImage: null, cImage: null,
      labels: { a: '要素A', b: '要素B', c: '要素C' },
      font: 'sans'
    };
  }
  if (cardType === 'order') return { prompt: '', items: ['', ''], image: null, font: 'sans' };
  if (cardType === 'multi_element') return { prompt: '', answers: ['', ''], image: null, font: 'sans' };
  if (cardType === 'cloze') return { text: '', image: null, font: 'sans' };
  return { front: '', back: '', font: 'sans' };
}

/**
 * 編集画面上の現在の入力値を draftCards 配列に同期
 */
function syncDraftFromDom() {
  const listEl = document.getElementById('deck-editor-cards-list');
  if (!listEl) return;

  draftCards.forEach((card, idx) => {
    const itemEl = listEl.querySelector(`[data-editor-idx="${idx}"]`);
    if (!itemEl) return;
    const uid = card._uid;
    const font = document.getElementById(`ed-font-${uid}`)?.value || card.content?.font || 'sans';
    const pageStr = document.getElementById(`ed-page-${uid}`)?.value ?? '';
    const qNumStr = document.getElementById(`ed-qnum-${uid}`)?.value ?? '';
    const tagsStr = document.getElementById(`ed-tags-${uid}`)?.value ?? '';

    card.page_number = pageStr !== '' ? parseInt(pageStr, 10) : null;
    card.question_number = qNumStr.trim() || null;
    card.tags = parseTagsInput(tagsStr);

    if (card.card_type === 'basic') {
      const frontObj = getRichEditorValue(`ed-front-${uid}`);
      const backObj = getRichEditorValue(`ed-back-${uid}`);
      card.content = {
        front: frontObj.html,
        back: backObj.html,
        frontImage: getPickedImageUrl(`ed-front-img-${uid}`) || null,
        backImage: getPickedImageUrl(`ed-back-img-${uid}`) || null,
        font
      };
    } else if (card.card_type === 'three_way') {
      const aObj = getRichEditorValue(`ed-3way-a-${uid}`);
      const bObj = getRichEditorValue(`ed-3way-b-${uid}`);
      const cObj = getRichEditorValue(`ed-3way-c-${uid}`);
      card.content = {
        a: aObj.html,
        b: bObj.html,
        c: cObj.html,
        aImage: getPickedImageUrl(`ed-3way-a-img-${uid}`) || null,
        bImage: getPickedImageUrl(`ed-3way-b-img-${uid}`) || null,
        cImage: getPickedImageUrl(`ed-3way-c-img-${uid}`) || null,
        labels: {
          a: document.getElementById(`ed-3way-la-${uid}`)?.value.trim() || '要素A',
          b: document.getElementById(`ed-3way-lb-${uid}`)?.value.trim() || '要素B',
          c: document.getElementById(`ed-3way-lc-${uid}`)?.value.trim() || '要素C'
        },
        font
      };
    } else if (card.card_type === 'order') {
      const promptObj = getRichEditorValue(`ed-prompt-${uid}`);
      const rawLines = document.getElementById(`ed-items-${uid}`)?.value || '';
      card.content = {
        prompt: promptObj.html,
        items: rawLines.split('\n').map(s => s.trim()),
        image: getPickedImageUrl(`ed-img-${uid}`) || null,
        font
      };
    } else if (card.card_type === 'multi_element') {
      const promptObj = getRichEditorValue(`ed-prompt-${uid}`);
      const rawLines = document.getElementById(`ed-answers-${uid}`)?.value || '';
      card.content = {
        prompt: promptObj.html,
        answers: rawLines.split('\n').map(s => s.trim()),
        image: getPickedImageUrl(`ed-img-${uid}`) || null,
        font
      };
    } else if (card.card_type === 'cloze') {
      const clozeObj = getRichEditorValue(`ed-cloze-${uid}`);
      card.content = {
        text: clozeObj.html,
        image: getPickedImageUrl(`ed-img-${uid}`) || null,
        font
      };
    }
  });
}

function renderCardEditorFields(card) {
  const uid = card._uid;
  const c = card.content || {};

  if (card.card_type === 'basic') {
    return `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">表面（問題・単語）</label>
          ${renderRichEditorHtml({ id: `ed-front-${uid}`, initialHtml: c.front || '', placeholder: '表面を入力...', minHeightClass: 'min-h-[60px]' })}
          ${renderImagePickerHtml({ id: `ed-front-img-${uid}`, initialUrl: c.frontImage || '', label: '表面画像' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">裏面（答え・意味）</label>
          ${renderRichEditorHtml({ id: `ed-back-${uid}`, initialHtml: c.back || '', placeholder: '裏面を入力...', minHeightClass: 'min-h-[60px]' })}
          ${renderImagePickerHtml({ id: `ed-back-img-${uid}`, initialUrl: c.backImage || '', label: '裏面画像' })}
        </div>
      </div>
    `;
  }

  if (card.card_type === 'three_way') {
    const lb = c.labels || {};
    return `
      <div class="space-y-2.5">
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名A</label>
            <input type="text" id="ed-3way-la-${uid}" value="${escapeHtml(lb.a || '要素A')}" class="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名B</label>
            <input type="text" id="ed-3way-lb-${uid}" value="${escapeHtml(lb.b || '要素B')}" class="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-500 mb-0.5">項目名C</label>
            <input type="text" id="ed-3way-lc-${uid}" value="${escapeHtml(lb.c || '要素C')}" class="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white">
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div>
            <label class="block text-xs font-bold text-teal-700 mb-1">要素A</label>
            ${renderRichEditorHtml({ id: `ed-3way-a-${uid}`, initialHtml: c.a || '', minHeightClass: 'min-h-[54px]' })}
            ${renderImagePickerHtml({ id: `ed-3way-a-img-${uid}`, initialUrl: c.aImage || '', label: '画像A' })}
          </div>
          <div>
            <label class="block text-xs font-bold text-teal-700 mb-1">要素B</label>
            ${renderRichEditorHtml({ id: `ed-3way-b-${uid}`, initialHtml: c.b || '', minHeightClass: 'min-h-[54px]' })}
            ${renderImagePickerHtml({ id: `ed-3way-b-img-${uid}`, initialUrl: c.bImage || '', label: '画像B' })}
          </div>
          <div>
            <label class="block text-xs font-bold text-teal-700 mb-1">要素C</label>
            ${renderRichEditorHtml({ id: `ed-3way-c-${uid}`, initialHtml: c.c || '', minHeightClass: 'min-h-[54px]' })}
            ${renderImagePickerHtml({ id: `ed-3way-c-img-${uid}`, initialUrl: c.cImage || '', label: '画像C' })}
          </div>
        </div>
      </div>
    `;
  }

  if (card.card_type === 'order') {
    const itemsText = Array.isArray(c.items) ? c.items.join('\n') : '';
    return `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">問題文</label>
          ${renderRichEditorHtml({ id: `ed-prompt-${uid}`, initialHtml: c.prompt || '', minHeightClass: 'min-h-[54px]' })}
          ${renderImagePickerHtml({ id: `ed-img-${uid}`, initialUrl: c.image || '', label: '問題画像' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">正解順（1行に1つずつ上から順に入力）</label>
          <textarea id="ed-items-${uid}" rows="4" class="w-full border border-slate-300 rounded-xl p-2 text-xs bg-white" placeholder="要素1
要素2
要素3">${escapeHtml(itemsText)}</textarea>
        </div>
      </div>
    `;
  }

  if (card.card_type === 'multi_element') {
    const ansText = Array.isArray(c.answers) ? c.answers.join('\n') : '';
    return `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">問題文</label>
          ${renderRichEditorHtml({ id: `ed-prompt-${uid}`, initialHtml: c.prompt || '', minHeightClass: 'min-h-[54px]' })}
          ${renderImagePickerHtml({ id: `ed-img-${uid}`, initialUrl: c.image || '', label: '問題画像' })}
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">正解要素（1行に1つずつ・順不同で完答）</label>
          <textarea id="ed-answers-${uid}" rows="4" class="w-full border border-slate-300 rounded-xl p-2 text-xs bg-white" placeholder="答え1
答え2">${escapeHtml(ansText)}</textarea>
        </div>
      </div>
    `;
  }

  if (card.card_type === 'cloze') {
    return `
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">穴埋め文章（空欄部分を <code class="bg-slate-100 px-1 rounded text-indigo-600">{{答え}}</code> で囲む）</label>
        ${renderRichEditorHtml({ id: `ed-cloze-${uid}`, initialHtml: c.text || '', minHeightClass: 'min-h-[68px]' })}
        ${renderImagePickerHtml({ id: `ed-img-${uid}`, initialUrl: c.image || '', label: '図表・参考画像' })}
      </div>
    `;
  }

  return '';
}

function renderEditorCardsList() {
  const listEl = document.getElementById('deck-editor-cards-list');
  const countEl = document.getElementById('deck-editor-card-count');
  if (countEl) countEl.textContent = `${draftCards.length}枚`;
  if (!listEl) return;

  if (draftCards.length === 0) {
    listEl.innerHTML = `
      <div class="bg-white p-8 rounded-2xl border-2 border-dashed border-slate-300 text-center space-y-2">
        <p class="text-sm font-bold text-slate-600">カードがまだありません</p>
        <p class="text-xs text-slate-400">下の「＋ カードを追加」ボタンから新しいカードを作成できます。</p>
      </div>
    `;
    return;
  }

  const existingDeckTags = collectUniqueTags(draftCards);

  listEl.innerHTML = draftCards.map((card, idx) => {
    const uid = card._uid;
    const currentFont = card.content?.font || 'sans';
    const cardTags = Array.isArray(card.tags) ? card.tags : [];

    // すでにこの単語帳で使われているタグのクイック追加チップ
    const tagSuggestionsHtml = existingDeckTags.length > 0
      ? `
        <div class="flex flex-wrap items-center gap-1 mt-1">
          <span class="text-[10px] text-slate-400">既存タグ:</span>
          ${existingDeckTags.map(t => {
            const hasTag = cardTags.includes(t);
            return `
              <button type="button" data-action="toggle-card-tag" data-idx="${idx}" data-tag="${escapeHtml(t)}"
                class="text-[10px] font-bold px-2 py-0.5 rounded-full border transition ${
                  hasTag
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-400'
                }">
                ${hasTag ? '✓' : '+'}${escapeHtml(t)}
              </button>
            `;
          }).join('')}
        </div>
      `
      : '';

    return `
      <div data-editor-idx="${idx}" data-editor-uid="${uid}"
        class="deck-editor-card-row bg-white rounded-2xl border-2 border-slate-200/90 shadow-2xs transition-all">
        <!-- カード上部バー -->
        <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200/80 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="drag-handle cursor-grab active:cursor-grabbing select-none px-1.5 py-1 rounded-lg hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 font-bold text-sm"
              title="ここをドラッグして順番を入れ替え">⋮⋮</span>
            <span class="text-xs font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
              #${idx + 1}
            </span>
            <select data-action="change-type" data-idx="${idx}"
              class="text-xs font-bold border border-slate-300 rounded-lg px-2 py-1 bg-white text-slate-700">
              <option value="basic" ${card.card_type === 'basic' ? 'selected' : ''}>一問一答</option>
              <option value="three_way" ${card.card_type === 'three_way' ? 'selected' : ''}>3面カード</option>
              <option value="order" ${card.card_type === 'order' ? 'selected' : ''}>並べ替え</option>
              <option value="multi_element" ${card.card_type === 'multi_element' ? 'selected' : ''}>複数要素</option>
              <option value="cloze" ${card.card_type === 'cloze' ? 'selected' : ''}>穴埋め</option>
            </select>
            <select id="ed-font-${uid}" class="text-xs border border-slate-300 rounded-lg px-2 py-1 bg-white text-slate-600">
              ${FONT_OPTIONS.map(f => `<option value="${f.id}" ${currentFont === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}
            </select>
          </div>
          <div class="flex items-center gap-1">
            <button type="button" data-action="move-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}
              class="px-2 py-1 rounded-lg text-xs font-bold border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 text-slate-600" title="1つ上へ">↑</button>
            <button type="button" data-action="move-down" data-idx="${idx}" ${idx === draftCards.length - 1 ? 'disabled' : ''}
              class="px-2 py-1 rounded-lg text-xs font-bold border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 text-slate-600" title="1つ下へ">↓</button>
            <button type="button" data-action="insert-below" data-idx="${idx}"
              class="px-2.5 py-1 rounded-lg text-xs font-bold border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700" title="この下にカードを挿入">＋ 挿入</button>
            <button type="button" data-action="delete" data-idx="${idx}"
              class="px-2.5 py-1 rounded-lg text-xs font-bold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 ml-1" title="このカードを削除">🗑</button>
          </div>
        </div>

        <!-- カード編集フォーム本体 -->
        <div class="p-4 space-y-3">
          ${renderCardEditorFields(card)}

          <!-- ページ番号・問題番号・区切りタグ -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
            <div>
              <label class="block text-[11px] font-semibold text-slate-500 mb-0.5">📖 ページ番号 (任意)</label>
              <input type="number" id="ed-page-${uid}" value="${card.page_number !== null && card.page_number !== undefined ? card.page_number : ''}"
                class="w-full border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white" placeholder="例: 42">
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-500 mb-0.5">🔢 問題番号 (任意)</label>
              <input type="text" id="ed-qnum-${uid}" value="${card.question_number ? escapeHtml(card.question_number) : ''}"
                class="w-full border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white" placeholder="例: 問3-(2)">
            </div>
            <div class="col-span-2">
              <label class="block text-[11px] font-semibold text-slate-500 mb-0.5">🏷️ 区切り・タグ（カンマやスペース区切りで複数可）</label>
              <input type="text" id="ed-tags-${uid}" value="${escapeHtml(cardTags.join(', '))}"
                class="w-full border border-slate-300 rounded-lg px-2.5 py-1 text-xs bg-white" placeholder="例: 第1章, 重要, 中間テスト">
              ${tagSuggestionsHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  bindRichEditors(listEl);
  bindImagePickers(listEl);
  bindDragAndDropEvents(listEl);
}

function bindDragAndDropEvents(listEl) {
  const rows = listEl.querySelectorAll('.deck-editor-card-row');
  rows.forEach((row) => {
    const idx = Number(row.dataset.editorIdx);
    const handle = row.querySelector('.drag-handle');

    if (handle) {
      handle.addEventListener('pointerdown', () => {
        row.setAttribute('draggable', 'true');
      });
    }

    row.addEventListener('dragstart', (e) => {
      draggingIndex = idx;
      row.classList.add('opacity-50', 'border-indigo-500');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      }
    });

    row.addEventListener('dragend', () => {
      row.removeAttribute('draggable');
      row.classList.remove('opacity-50', 'border-indigo-500');
      listEl.querySelectorAll('.deck-editor-card-row').forEach(r => {
        r.classList.remove('ring-2', 'ring-indigo-500');
      });
      draggingIndex = null;
    });

    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (draggingIndex === null || draggingIndex === idx) return;
      row.classList.add('ring-2', 'ring-indigo-500');
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('ring-2', 'ring-indigo-500');
    });

    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('ring-2', 'ring-indigo-500');
      if (draggingIndex === null || draggingIndex === idx) return;
      syncDraftFromDom();
      const [moved] = draftCards.splice(draggingIndex, 1);
      draftCards.splice(idx, 0, moved);
      draggingIndex = null;
      renderEditorCardsList();
    });
  });
}

function stripHtml(html = '') {
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent || '').trim();
}

function validateCardBeforeSave(card, indexNum) {
  const c = card.content || {};
  if (card.card_type === 'basic') {
    if ((!stripHtml(c.front) && !c.frontImage) || (!stripHtml(c.back) && !c.backImage)) {
      return `カード #${indexNum}（一問一答）：表面と裏面の両方に文字または画像を入力してください。`;
    }
  } else if (card.card_type === 'three_way') {
    if ((!stripHtml(c.a) && !c.aImage) || (!stripHtml(c.b) && !c.bImage) || (!stripHtml(c.c) && !c.cImage)) {
      return `カード #${indexNum}（3面カード）：要素A・B・Cすべてに文字または画像を入力してください。`;
    }
  } else if (card.card_type === 'order') {
    const items = (c.items || []).filter(Boolean);
    if (!stripHtml(c.prompt) || items.length < 2) {
      return `カード #${indexNum}（並べ替え）：問題文と2つ以上の並べ替え要素を入力してください。`;
    }
    card.content.items = items;
  } else if (card.card_type === 'multi_element') {
    const answers = (c.answers || []).filter(Boolean);
    if (!stripHtml(c.prompt) || answers.length < 2) {
      return `カード #${indexNum}（複数要素）：問題文と2つ以上の正解要素を入力してください。`;
    }
    card.content.answers = answers;
  } else if (card.card_type === 'cloze') {
    const plain = stripHtml(c.text);
    if (!plain || [...plain.matchAll(/\{\{(.+?)\}\}/g)].length === 0) {
      return `カード #${indexNum}（穴埋め）：空欄にしたい部分を {{答え}} で囲んでください。`;
    }
  }
  return null;
}

async function saveAllEdits() {
  if (!state.currentDeck || !state.isDeckOwner) return;
  const titleInput = document.getElementById('deck-editor-title-input');
  const textbookInput = document.getElementById('deck-editor-textbook-input');
  const newTitle = titleInput?.value.trim() || '';
  const newTextbook = textbookInput?.value.trim() || null;

  if (!newTitle) {
    alert('単語帳のタイトルを入力してください。');
    titleInput?.focus();
    return;
  }

  syncDraftFromDom();
  for (let i = 0; i < draftCards.length; i++) {
    const errMsg = validateCardBeforeSave(draftCards[i], i + 1);
    if (errMsg) {
      alert(errMsg);
      return;
    }
  }

  const saveBtns = document.querySelectorAll('.deck-editor-save-btn');
  saveBtns.forEach(b => {
    b.disabled = true;
    b.textContent = '保存中...';
  });

  try {
    const cardsPayload = draftCards.map(card => ({
      id: card.id || null,
      card_type: card.card_type,
      content: card.content,
      page_number: card.page_number ?? null,
      question_number: card.question_number ?? null,
      tags: Array.isArray(card.tags) ? card.tags : []
    }));

    // iPad(WebKit)のPATCH通信エラー回避＆高速化のため、RPC(POST)で一括保存
    const { error } = await supabaseClient.rpc('save_deck_edits_batch', {
      p_deck_id: state.currentDeck.id,
      p_title: newTitle,
      p_textbook_name: newTextbook,
      p_deleted_ids: deletedCardIds,
      p_cards: cardsPayload
    });

    if (error) throw error;

    trackRecentAccess('decks', state.currentDeck.id);
    invalidateGlobalSearchCache();
    exitDeckEditMode(true);
    if (onSavedCallback) await onSavedCallback();
  } catch (err) {
    console.error('Save deck edits failed:', err);
    alert('保存中にエラーが発生しました: ' + (err.message || JSON.stringify(err)));
  } finally {
    saveBtns.forEach(b => {
      b.disabled = false;
      b.textContent = '✓ 保存して完了';
    });
  }
}

/**
 * 編集モード画面を開く（?deck=xxx&mode=edit）
 */
export function openDeckEditMode(deck, cards, { skipPushState = false, onSaved = null, onCancel = null } = {}) {
  if (!deck || !state.isDeckOwner) return;
  onSavedCallback = onSaved;
  onCancelCallback = onCancel;
  deletedCardIds = [];
  draftCards = (cards || []).map((c) => ({
    ...c,
    content: JSON.parse(JSON.stringify(c.content || {})),
    tags: Array.isArray(c.tags) ? [...c.tags] : [],
    _uid: String(c.id)
  }));

  if (!skipPushState) {
    updateUrlParams({ deck: deck.id, mode: 'edit' });
  }

  document.getElementById('deck-view-mode-container')?.classList.add('hidden');
  const editContainer = document.getElementById('deck-edit-mode-container');
  if (!editContainer) return;
  editContainer.classList.remove('hidden');

  editContainer.innerHTML = `
    <!-- 編集モード ヘッダーバー -->
    <div class="sticky top-14 z-20 bg-white/95 backdrop-blur-xs p-4 rounded-2xl shadow-md border-2 border-indigo-200 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2.5">
        <span class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">✎ 編集モード</span>
        <span class="text-xs font-bold text-slate-600">カード数: <strong id="deck-editor-card-count" class="text-slate-900">${draftCards.length}枚</strong></span>
        <span class="hidden sm:inline text-[11px] text-slate-400">※「⋮⋮」をドラッグして順番を変更できます</span>
      </div>
      <div class="flex items-center gap-2">
        <button type="button" id="deck-editor-cancel-btn"
          class="px-4 py-2 rounded-xl text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition">
          キャンセル
        </button>
        <button type="button"
          class="deck-editor-save-btn px-5 py-2 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition">
          ✓ 保存して完了
        </button>
      </div>
    </div>

    <!-- タイトル・教科書名の編集 -->
    <div class="bg-white p-5 rounded-2xl shadow-2xs border border-slate-200/80 space-y-3">
      <h3 class="text-sm font-extrabold text-slate-800">📘 単語帳タイトル・基本情報</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">タイトル <span class="text-rose-500">*</span></label>
          <input type="text" id="deck-editor-title-input" value="${escapeHtml(deck.title || '')}"
            class="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="単語帳のタイトル">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">教科書名・カテゴリ（任意）</label>
          <input type="text" id="deck-editor-textbook-input" value="${escapeHtml(deck.textbook_name || '')}"
            class="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="例: ターゲット1900 / 世界史B">
        </div>
      </div>
    </div>

    <!-- カード一覧（ドラッグ並び替え＆直接編集） -->
    <div id="deck-editor-cards-list" class="space-y-3"></div>

    <!-- 下部アクション（カード追加＆保存） -->
    <div class="bg-white p-4 rounded-2xl border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" data-add-card-type="basic" class="deck-editor-add-btn px-3.5 py-2 rounded-xl text-xs font-extrabold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition">
          ＋ 一問一答を追加
        </button>
        <button type="button" data-add-card-type="three_way" class="deck-editor-add-btn px-3 py-2 rounded-xl text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 transition">
          ＋ 3面カード
        </button>
        <button type="button" data-add-card-type="order" class="deck-editor-add-btn px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition">
          ＋ 並べ替え
        </button>
        <button type="button" data-add-card-type="multi_element" class="deck-editor-add-btn px-3 py-2 rounded-xl text-xs font-bold bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 transition">
          ＋ 複数要素
        </button>
        <button type="button" data-add-card-type="cloze" class="deck-editor-add-btn px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition">
          ＋ 穴埋め
        </button>
      </div>
      <button type="button"
        class="deck-editor-save-btn px-6 py-2.5 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition">
        ✓ 保存して完了
      </button>
    </div>
  `;

  renderEditorCardsList();

  const listEl = document.getElementById('deck-editor-cards-list');
  listEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const idx = Number(btn.dataset.idx);
    syncDraftFromDom();

    if (action === 'move-up' && idx > 0) {
      [draftCards[idx - 1], draftCards[idx]] = [draftCards[idx], draftCards[idx - 1]];
      renderEditorCardsList();
    } else if (action === 'move-down' && idx < draftCards.length - 1) {
      [draftCards[idx], draftCards[idx + 1]] = [draftCards[idx + 1], draftCards[idx]];
      renderEditorCardsList();
    } else if (action === 'insert-below') {
      const prevType = draftCards[idx]?.card_type || 'basic';
      draftCards.splice(idx + 1, 0, {
        id: null,
        _uid: createTempId(),
        card_type: prevType,
        content: buildDefaultContent(prevType),
        page_number: draftCards[idx]?.page_number ?? null,
        question_number: null,
        tags: [...(draftCards[idx]?.tags || [])]
      });
      renderEditorCardsList();
    } else if (action === 'toggle-card-tag') {
      const tag = btn.dataset.tag;
      if (tag && draftCards[idx]) {
        const cur = new Set(draftCards[idx].tags || []);
        if (cur.has(tag)) cur.delete(tag);
        else cur.add(tag);
        draftCards[idx].tags = [...cur];
        renderEditorCardsList();
      }
    } else if (action === 'delete') {
      const target = draftCards[idx];
      if (target?.id) deletedCardIds.push(target.id);
      draftCards.splice(idx, 1);
      renderEditorCardsList();
    }
  });

  listEl?.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-action="change-type"]');
    if (!sel) return;
    const idx = Number(sel.dataset.idx);
    const newType = sel.value;
    syncDraftFromDom();
    draftCards[idx].card_type = newType;
    draftCards[idx].content = buildDefaultContent(newType);
    renderEditorCardsList();
  });

  editContainer.querySelectorAll('.deck-editor-add-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncDraftFromDom();
      const type = btn.dataset.addCardType || 'basic';
      const lastCard = draftCards[draftCards.length - 1];
      draftCards.push({
        id: null,
        _uid: createTempId(),
        card_type: type,
        content: buildDefaultContent(type),
        page_number: null,
        question_number: null,
        tags: lastCard?.tags ? [...lastCard.tags] : []
      });
      renderEditorCardsList();
      const lastEl = document.getElementById('deck-editor-cards-list')?.lastElementChild;
      lastEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  editContainer.querySelectorAll('.deck-editor-save-btn').forEach((btn) => {
    btn.addEventListener('click', saveAllEdits);
  });

  document.getElementById('deck-editor-cancel-btn')?.addEventListener('click', () => {
    if (!confirm('編集中の内容を破棄して閲覧モードに戻りますか？')) return;
    exitDeckEditMode(false);
    if (onCancelCallback) onCancelCallback();
  });
}

/**
 * 編集モードを終了して閲覧モードに戻す
 */
export function exitDeckEditMode(skipPushState = false) {
  const editContainer = document.getElementById('deck-edit-mode-container');
  if (editContainer) {
    editContainer.classList.add('hidden');
    editContainer.innerHTML = '';
  }
  document.getElementById('deck-view-mode-container')?.classList.remove('hidden');
  if (!skipPushState && state.currentDeck) {
    updateUrlParams({ deck: state.currentDeck.id });
  }
}
