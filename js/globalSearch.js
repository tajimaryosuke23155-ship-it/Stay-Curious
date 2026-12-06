// js/globalSearch.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';

let searchCache = {
  loadedAt: 0,
  decks: [],
  folders: [],
  classes: [],
  cards: []
};

function stripHtml(html) {
  if (!html) return '';
  const tmp = document.createElement('div');
  tmp.innerHTML = String(html);
  return (tmp.textContent || tmp.innerText || '').trim();
}

export function extractCardPlainText(card) {
  const c = card?.content || {};
  if (card.card_type === 'basic') {
    return `${stripHtml(c.front)} / ${stripHtml(c.back)}`;
  }
  if (card.card_type === 'three_way') {
    return `${stripHtml(c.a)} / ${stripHtml(c.b)} / ${stripHtml(c.c)}`;
  }
  if (card.card_type === 'order') {
    return `${stripHtml(c.prompt)} (${(c.items || []).join(' → ')})`;
  }
  if (card.card_type === 'multi_element') {
    return `${stripHtml(c.prompt)} (${(c.answers || []).join(' / ')})`;
  }
  if (card.card_type === 'cloze') {
    return stripHtml(c.text).replace(/\{\{(.+?)\}\}/g, '[$1]');
  }
  return '';
}

export function invalidateGlobalSearchCache() {
  searchCache.loadedAt = 0;
}

async function ensureSearchCache() {
  if (!state.currentUser) return;
  const now = Date.now();
  // 30秒間はメモリキャッシュを再利用して爆速化
  if (now - searchCache.loadedAt < 30000 && searchCache.loadedAt > 0) return;

  const [
    { data: myDecks },
    { data: savedRows },
    { data: publicDecks },
    { data: folders },
    { data: memberships },
    { data: cards }
  ] = await Promise.all([
    supabaseClient.from('decks').select('id, title, textbook_name, user_id, visibility').eq('user_id', state.currentUser.id),
    supabaseClient.from('saved_decks').select('decks(id, title, textbook_name, user_id, visibility)').eq('user_id', state.currentUser.id),
    supabaseClient.from('decks').select('id, title, textbook_name, user_id, visibility').eq('visibility', 'public').neq('user_id', state.currentUser.id).limit(50),
    supabaseClient.from('folders').select('id, title, description').eq('user_id', state.currentUser.id),
    supabaseClient.from('class_members').select('classes(id, name, description)').eq('user_id', state.currentUser.id),
    supabaseClient.from('cards').select('id, deck_id, card_type, content, page_number, question_number').limit(2000)
  ]);

  const deckMap = new Map();
  (myDecks || []).forEach(d => deckMap.set(d.id, { ...d, _source: 'マイ単語帳' }));
  (savedRows || []).map(r => r.decks).filter(Boolean).forEach(d => {
    if (!deckMap.has(d.id)) deckMap.set(d.id, { ...d, _source: '保存済み' });
  });
  (publicDecks || []).forEach(d => {
    if (!deckMap.has(d.id)) deckMap.set(d.id, { ...d, _source: '公開単語帳' });
  });

  const indexedCards = (cards || [])
    .filter(c => deckMap.has(c.deck_id))
    .map(c => ({
      ...c,
      _deckTitle: deckMap.get(c.deck_id)?.title || '単語帳',
      _plainText: extractCardPlainText(c)
    }));

  searchCache = {
    loadedAt: now,
    decks: Array.from(deckMap.values()),
    folders: folders || [],
    classes: (memberships || []).map(m => m.classes).filter(Boolean),
    cards: indexedCards
  };
}

export function initGlobalSearchEvents() {
  const inputEl = document.getElementById('home-global-search-input');
  const clearBtn = document.getElementById('home-global-search-clear');
  const resultsEl = document.getElementById('home-global-search-results');
  if (!inputEl || !resultsEl) return;

  let debounceTimer = null;

  const runSearch = async () => {
    const raw = inputEl.value.trim();
    clearBtn.classList.toggle('hidden', raw.length === 0);

    if (!raw) {
      resultsEl.classList.add('hidden');
      resultsEl.innerHTML = '';
      return;
    }

    resultsEl.classList.remove('hidden');
    resultsEl.innerHTML = '<p class="text-xs text-slate-400">検索中...</p>';

    await ensureSearchCache();
    const q = raw.toLowerCase();

    const hitDecks = searchCache.decks.filter(d =>
      (d.title || '').toLowerCase().includes(q) || (d.textbook_name || '').toLowerCase().includes(q)
    ).slice(0, 6);

    const hitFolders = searchCache.folders.filter(f =>
      (f.title || '').toLowerCase().includes(q) || (f.description || '').toLowerCase().includes(q)
    ).slice(0, 4);

    const hitClasses = searchCache.classes.filter(c =>
      (c.name || '').toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q)
    ).slice(0, 4);

    const hitCards = searchCache.cards.filter(c =>
      c._plainText.toLowerCase().includes(q) || (c.question_number || '').toLowerCase().includes(q)
    ).slice(0, 8);

    const totalHits = hitDecks.length + hitFolders.length + hitClasses.length + hitCards.length;

    if (totalHits === 0) {
      resultsEl.innerHTML = `<p class="text-xs text-slate-500 text-center py-3">「<strong>${escapeHtml(raw)}</strong>」に一致するセットやカードは見つかりませんでした。</p>`;
      return;
    }

    const sections = [];

    if (hitDecks.length > 0) {
      sections.push(`
        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-400">📚 単語帳セット (${hitDecks.length}件)</p>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
            ${hitDecks.map(d => `
              <button type="button" onclick="window.openDeck('${d.id}')" class="text-left p-2.5 rounded-xl border border-slate-200/80 hover:border-indigo-400 hover:bg-indigo-50/40 transition flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-xs font-extrabold text-slate-800 truncate">${escapeHtml(d.title)}</p>
                  <p class="text-[11px] text-slate-500 truncate">${escapeHtml(d._source)}${d.textbook_name ? ` ・ ${escapeHtml(d.textbook_name)}` : ''}</p>
                </div>
                <span class="text-xs font-bold text-indigo-600 shrink-0">開く →</span>
              </button>
            `).join('')}
          </div>
        </div>
      `);
    }

    if (hitFolders.length > 0 || hitClasses.length > 0) {
      sections.push(`
        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-400">📁 フォルダ・🏫 クラス</p>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
            ${hitFolders.map(f => `
              <button type="button" onclick="window.openFolderPage('${f.id}')" class="text-left p-2.5 rounded-xl border border-slate-200/80 hover:border-amber-400 hover:bg-amber-50/40 transition flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-slate-800 truncate">📁 ${escapeHtml(f.title)}</span>
                <span class="text-xs font-bold text-amber-600 shrink-0">開く →</span>
              </button>
            `).join('')}
            ${hitClasses.map(c => `
              <button type="button" onclick="window.openClassPage('${c.id}')" class="text-left p-2.5 rounded-xl border border-slate-200/80 hover:border-indigo-400 hover:bg-indigo-50/40 transition flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-slate-800 truncate">🏫 ${escapeHtml(c.name)}</span>
                <span class="text-xs font-bold text-indigo-600 shrink-0">入る →</span>
              </button>
            `).join('')}
          </div>
        </div>
      `);
    }

    if (hitCards.length > 0) {
      sections.push(`
        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-400">🃏 ヒットしたカード (${hitCards.length}件)</p>
          <div class="space-y-1.5">
            ${hitCards.map(c => `
              <button type="button" onclick="window.openDeck('${c.deck_id}')" class="w-full text-left p-2.5 rounded-xl border border-slate-200/80 hover:border-indigo-400 hover:bg-slate-50 transition flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(c._plainText)}</p>
                  <p class="text-[11px] text-indigo-600 font-semibold truncate">📚 ${escapeHtml(c._deckTitle)}</p>
                </div>
                <span class="text-[11px] font-bold text-slate-500 shrink-0">セットへ →</span>
              </button>
            `).join('')}
          </div>
        </div>
      `);
    }

    resultsEl.innerHTML = sections.join('');
  };

  inputEl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSearch, 180);
  });

  clearBtn.addEventListener('click', () => {
    inputEl.value = '';
    clearBtn.classList.add('hidden');
    resultsEl.classList.add('hidden');
    resultsEl.innerHTML = '';
    inputEl.focus();
  });
}
