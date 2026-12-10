// js/dashboard.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames, getCurrentUserProfileData } from './auth.js';
import { openDeck } from './deckDetail.js';
import { showView, switchDashboardSubView, getInitialRouteFromUrl, updateUrlParams } from './router.js';
import { sortByRecentUsage, getRecentDeckIdsFromStorage } from './recentTracker.js';
import { initGlobalSearchEvents, invalidateGlobalSearchCache } from './globalSearch.js';
import { evaluateAllBadgesWithDates, renderBadgesCollectionHtml } from './achievements.js';
import { loadMyClasses, openClassPage, renderLibraryClassesList } from './classes.js';
import { loadMyFolders, openFolderPage, renderLibraryFoldersList } from './folders.js';
import { initDeckMergeEvents } from './deckMerge.js';
import { getPinnedHomeEventId } from './calendar.js';

let cachedMyDecks = [];
let cachedSavedDecks = [];
let cachedPublicDecks = [];
let cachedDeckLogTimes = {};
let cachedFeaturedItems = [];

// ライブラリ内の現在状態
let currentLibraryTab = 'sets';       // 'sets' | 'folders' | 'classes'
let currentSetFilter = 'mine';        // 'mine' | 'saved' | 'public'
let currentSetSort = 'last_studied';  // 'last_studied' | 'created_or_edited' | 'name'

// バッジコレクションの現在フィルター状態
let cachedEvaluatedBadges = [];
let currentBadgeFilterGroup = 'all';
let currentBadgeOnlyUnlocked = false;

const visBadgeMap = {
  private: { text: '🔒 非公開', cls: 'bg-slate-100 text-slate-600' },
  link: { text: '🔗 限定公開', cls: 'bg-amber-100 text-amber-800' },
  public: { text: '🌐 全体公開', cls: 'bg-emerald-100 text-emerald-700' }
};

function getLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function renderDeckCardHtml(deck, options = {}) {
  const { isSaved = false, isPublic = false, badgeLabel = null, isFeatured = false } = options;
  const vb = visBadgeMap[deck.visibility || 'private'];
  const badgeHtml = badgeLabel
    ? `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-white shadow-2xs shrink-0">${escapeHtml(badgeLabel)}</span>`
    : isSaved
      ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">⭐ 保存済み</span>`
      : isPublic
        ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 shrink-0">🌐 公開</span>`
        : `<span class="text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${vb.cls}">${vb.text}</span>`;

  const creatorName = state.profileCache[deck.user_id] || '作成者';
  const lastStudiedTs = cachedDeckLogTimes[deck.id];
  const dateInfo = lastStudiedTs
    ? `最終学習: ${new Date(lastStudiedTs).toLocaleDateString('ja-JP')}`
    : `作成日: ${new Date(deck.created_at).toLocaleDateString('ja-JP')}`;

  const footerLeft = (isSaved || isPublic)
    ? `<button type="button" onclick="event.stopPropagation(); window.openCreatorPage('${deck.user_id}')" class="text-xs text-slate-600 hover:text-indigo-600 hover:underline font-medium flex items-center gap-1">👤 ${escapeHtml(creatorName)}</button>`
    : `<span class="text-xs text-slate-400">${dateInfo}</span>`;

  const cardSurfaceCls = isFeatured
    ? 'bg-gradient-to-br from-amber-50/70 via-white to-white border-2 border-amber-300 hover:border-amber-400'
    : 'bg-white border border-slate-200/80 hover:border-indigo-300';

  return `
    <div onclick="window.openDeck('${deck.id}')" class="${cardSurfaceCls} p-4 md:p-5 rounded-2xl shadow-2xs hover:shadow-md cursor-pointer transition flex flex-col justify-between">
      <div>
        <div class="flex justify-between items-start gap-2">
          <h3 class="text-base font-extrabold text-slate-800 line-clamp-1">${escapeHtml(deck.title)}</h3>
          ${badgeHtml}
        </div>
        <p class="text-xs text-indigo-600 font-semibold mt-1 line-clamp-1">${deck.textbook_name ? escapeHtml(deck.textbook_name) : '教科書未指定'}</p>
      </div>
      <div class="flex justify-between items-center mt-4 pt-2.5 border-t border-slate-100">
        ${footerLeft}
        <span class="text-xs text-indigo-600 font-bold">開く →</span>
      </div>
    </div>
  `;
}

/**
 * セット一覧の並び替えロジック
 */
function sortDecksList(decks, sortMode) {
  const arr = [...decks];
  if (sortMode === 'name') {
    return arr.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ja'));
  }
  if (sortMode === 'created_or_edited') {
    return arr.sort((a, b) => {
      const ta = new Date(a.updated_at || a.created_at || 0).getTime();
      const tb = new Date(b.updated_at || b.created_at || 0).getTime();
      return tb - ta;
    });
  }
  return sortByRecentUsage(arr, 'decks', cachedDeckLogTimes);
}

/**
 * ライブラリ「セット」タブの描画
 */
export function renderLibrarySetsGrid() {
  const gridEl = document.getElementById('library-sets-grid');
  if (!gridEl) return;

  const keyword = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();
  let sourceList = [];
  let emptyText = '';
  let renderOpts = {};

  // 運営ピックアップの対象デッキマップ
  const featuredDeckMap = new Map();
  cachedFeaturedItems.forEach((f, idx) => {
    if (f.target_type === 'deck' && f.item?.id) {
      featuredDeckMap.set(f.item.id, {
        order: idx,
        label: f.badge_label || '🌟 運営ピックアップ',
        item: f.item
      });
    }
  });

  if (currentSetFilter === 'mine') {
    sourceList = cachedMyDecks;
    emptyText = keyword
      ? '検索条件に一致するマイセットが見つかりません。'
      : 'まだ作成したセットがありません。右上の「＋」から作成しましょう！';
    renderOpts = {};
  } else if (currentSetFilter === 'saved') {
    sourceList = cachedSavedDecks;
    emptyText = keyword
      ? '検索条件に一致する保存済みセットがありません。'
      : 'まだ保存したセットはありません。「全体公開」から気に入ったセットを保存できます！';
    renderOpts = { isSaved: true };
  } else {
    sourceList = [...cachedPublicDecks];
    // 自分の公開セットやピックアップ対象が未含有なら補完
    featuredDeckMap.forEach((info, deckId) => {
      if (!sourceList.some(d => d.id === deckId) && info.item?.visibility === 'public') {
        sourceList.unshift(info.item);
      }
    });
    emptyText = keyword
      ? '検索条件に一致する全体公開セットがありません。'
      : '現在公開されている他のユーザーのセットはありません。';
    renderOpts = { isPublic: true };
  }

  const filtered = keyword
    ? sourceList.filter(d =>
        (d.title || '').toLowerCase().includes(keyword) ||
        (d.textbook_name || '').toLowerCase().includes(keyword) ||
        (state.profileCache[d.user_id] || '').toLowerCase().includes(keyword)
      )
    : sourceList;

  let sorted = sortDecksList(filtered, currentSetSort);

  // 全体公開タブでは「運営ピックアップ」を最上部に固定表示
  if (currentSetFilter === 'public' && featuredDeckMap.size > 0) {
    sorted.sort((a, b) => {
      const fa = featuredDeckMap.get(a.id);
      const fb = featuredDeckMap.get(b.id);
      if (fa && !fb) return -1;
      if (!fa && fb) return 1;
      if (fa && fb) return fa.order - fb.order;
      return 0;
    });
  }

  if (sorted.length === 0) {
    gridEl.innerHTML = `<p class="col-span-full text-slate-500 text-sm bg-white p-5 rounded-2xl border border-slate-200/80">${emptyText}</p>`;
    return;
  }

  gridEl.innerHTML = sorted.map(d => {
    const fInfo = currentSetFilter === 'public' ? featuredDeckMap.get(d.id) : null;
    if (fInfo) {
      return renderDeckCardHtml(d, {
        ...renderOpts,
        isFeatured: true,
        badgeLabel: fInfo.label
      });
    }
    return renderDeckCardHtml(d, renderOpts);
  }).join('');
}

/**
 * ライブラリ内のメインタブ（セット / フォルダ / クラス）切り替え
 */
export function switchLibraryTab(tabName = 'sets', setFilterOverride = null) {
  const validTabs = ['sets', 'folders', 'classes'];
  currentLibraryTab = validTabs.includes(tabName) ? tabName : 'sets';

  document.querySelectorAll('.lib-main-tab').forEach(btn => {
    const active = btn.dataset.libTab === currentLibraryTab;
    btn.className = active
      ? 'lib-main-tab py-2.5 px-3 rounded-xl text-xs md:text-sm font-extrabold bg-white text-indigo-700 shadow-2xs transition'
      : 'lib-main-tab py-2.5 px-3 rounded-xl text-xs md:text-sm font-bold text-slate-600 hover:text-slate-900 transition';
  });

  document.querySelectorAll('.lib-pane').forEach(pane => {
    pane.classList.toggle('hidden', pane.id !== `lib-pane-${currentLibraryTab}`);
  });

  if (setFilterOverride && ['mine', 'saved', 'public'].includes(setFilterOverride)) {
    setLibrarySetFilter(setFilterOverride);
  } else if (currentLibraryTab === 'sets') {
    renderLibrarySetsGrid();
  } else if (currentLibraryTab === 'folders') {
    renderLibraryFoldersList();
  } else if (currentLibraryTab === 'classes') {
    renderLibraryClassesList();
  }
}

function setLibrarySetFilter(filterMode) {
  currentSetFilter = filterMode;
  document.querySelectorAll('.lib-set-filter-btn').forEach(btn => {
    const mode = btn.dataset.setFilter;
    const active = mode === currentSetFilter;
    if (active) {
      const colorCls = mode === 'saved'
        ? 'bg-amber-500 text-white'
        : mode === 'public'
          ? 'bg-emerald-600 text-white'
          : 'bg-indigo-600 text-white';
      btn.className = `lib-set-filter-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${colorCls} transition`;
    } else {
      btn.className = 'lib-set-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 transition';
    }
  });
  renderLibrarySetsGrid();
}

export async function loadDecks() {
  if (!state.currentUser) return;
  const { data: decks, error } = await supabaseClient
    .from('decks')
    .select('*')
    .eq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false });

  if (error) {
    const gridEl = document.getElementById('library-sets-grid');
    if (gridEl && currentSetFilter === 'mine') {
      gridEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    }
    return;
  }

  cachedMyDecks = decks || [];
  if (currentLibraryTab === 'sets' && currentSetFilter === 'mine') {
    renderLibrarySetsGrid();
  }
}

export async function loadSavedDecks() {
  if (!state.currentUser) return;
  const { data: rows, error } = await supabaseClient
    .from('saved_decks')
    .select('deck_id, decks(*)')
    .eq('user_id', state.currentUser.id);

  if (error) return;
  cachedSavedDecks = (rows || []).map(r => r.decks).filter(Boolean);
  await fetchDisplayNames(cachedSavedDecks.map(d => d.user_id));

  if (currentLibraryTab === 'sets' && currentSetFilter === 'saved') {
    renderLibrarySetsGrid();
  }
}

export async function loadPublicDecks() {
  if (!state.currentUser) return;
  const { data: decks, error } = await supabaseClient
    .from('decks')
    .select('*')
    .eq('visibility', 'public')
    .neq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false })
    .limit(60);

  if (!error) {
    cachedPublicDecks = decks || [];
    await fetchDisplayNames(cachedPublicDecks.map(d => d.user_id));
  }

  // 🌟 運営ピックアップ（featured_contents）の読み込み
  await loadFeaturedContents();

  if (currentLibraryTab === 'sets' && currentSetFilter === 'public') {
    renderLibrarySetsGrid();
  }
}

async function loadFeaturedContents() {
  try {
    const { data: rows, error } = await supabaseClient
      .from('featured_contents')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (error || !rows || rows.length === 0) {
      cachedFeaturedItems = [];
      renderHomeFeaturedSection();
      return;
    }

    const deckMap = new Map();
    [...cachedMyDecks, ...cachedSavedDecks, ...cachedPublicDecks].forEach(d => {
      if (d?.id) deckMap.set(d.id, d);
    });

    const missingDeckIds = rows
      .filter(r => r.target_type === 'deck' && !deckMap.has(r.target_id))
      .map(r => r.target_id);

    if (missingDeckIds.length > 0) {
      const { data: extraDecks } = await supabaseClient
        .from('decks')
        .select('*')
        .in('id', missingDeckIds);
      (extraDecks || []).forEach(d => deckMap.set(d.id, d));
    }

    const folderIds = rows
      .filter(r => r.target_type === 'folder')
      .map(r => r.target_id);

    const folderMap = new Map();
    if (folderIds.length > 0) {
      const { data: folders } = await supabaseClient
        .from('folders')
        .select('id, user_id, title, description, created_at, folder_decks(deck_id)')
        .in('id', folderIds);
      (folders || []).forEach(f => folderMap.set(f.id, f));
    }

    const creatorIds = [];
    rows.forEach(r => {
      const target = r.target_type === 'deck' ? deckMap.get(r.target_id) : folderMap.get(r.target_id);
      if (target?.user_id) creatorIds.push(target.user_id);
    });
    if (creatorIds.length > 0) {
      await fetchDisplayNames(creatorIds);
    }

    cachedFeaturedItems = rows
      .map(r => {
        if (r.target_type === 'deck') {
          const item = deckMap.get(r.target_id);
          return item ? { ...r, item } : null;
        }
        if (r.target_type === 'folder') {
          const item = folderMap.get(r.target_id);
          return item ? { ...r, item } : null;
        }
        return null;
      })
      .filter(Boolean);
  } catch {
    cachedFeaturedItems = [];
  }

  renderHomeFeaturedSection();
}

function renderHomeFeaturedSection() {
  const section = document.getElementById('home-featured-decks-section');
  const listEl = document.getElementById('home-featured-decks-list');
  if (!section || !listEl) return;

  if (!cachedFeaturedItems || cachedFeaturedItems.length === 0) {
    section.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  section.classList.remove('hidden');
  listEl.innerHTML = cachedFeaturedItems.map(entry => {
    const isDeck = entry.target_type === 'deck';
    const item = entry.item;
    const badgeText = escapeHtml(entry.badge_label || '🌟 運営ピックアップ');
    const title = escapeHtml(item.title || '無題');
    const creatorName = escapeHtml(state.profileCache[item.user_id] || '公式・運営');
    const subText = isDeck
      ? (item.textbook_name ? escapeHtml(item.textbook_name) : 'おすすめ単語帳')
      : (item.description ? escapeHtml(item.description) : `${(item.folder_decks || []).length}セット収録`);
    const onclickAttr = isDeck
      ? `onclick="window.openDeck('${item.id}')"`
      : `onclick="window.openFolderPage('${item.id}')"`;

    return `
      <div ${onclickAttr} class="bg-white hover:bg-amber-50/40 rounded-2xl border-2 border-amber-300/80 hover:border-amber-400 p-4 shadow-2xs hover:shadow-md cursor-pointer transition flex flex-col justify-between gap-3 group">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-1.5">
            <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-white shadow-2xs truncate">
              ${badgeText}
            </span>
            <span class="text-[11px] font-extrabold text-slate-400 shrink-0">${isDeck ? '🃏 セット' : '📁 フォルダ'}</span>
          </div>
          <h3 class="text-sm font-extrabold text-slate-900 group-hover:text-indigo-700 line-clamp-2 leading-snug">
            ${title}
          </h3>
          <p class="text-[11px] text-indigo-600 font-semibold truncate">${subText}</p>
        </div>
        <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span class="truncate">👤 ${creatorName}</span>
          <span class="font-extrabold text-indigo-600 shrink-0">開く →</span>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * ホーム画面の「〇〇〇〇まであと〇〇日」カウントダウンカードを更新
 * （カレンダーで「ホーム固定」された予定があれば最優先表示）
 */
async function renderHomeEventCountdown() {
  const titleEl = document.getElementById('home-countdown-title');
  const daysEl = document.getElementById('home-countdown-days');
  const prefixEl = document.getElementById('home-countdown-prefix');
  const unitEl = document.getElementById('home-countdown-unit');
  const dateEl = document.getElementById('home-countdown-date');
  const badgeEl = document.getElementById('home-countdown-badge');
  if (!titleEl || !daysEl || !state.currentUser) return;

  const todayStr = getLocalDateStr(new Date());
  const { data: events } = await supabaseClient
    .from('calendar_events')
    .select('*')
    .gte('end_date', todayStr)
    .order('start_date', { ascending: true })
    .limit(30);

  const list = events || [];
  if (list.length === 0) {
    badgeEl.textContent = '📅 カレンダー予定';
    dateEl.textContent = 'タップしてカレンダーを開く';
    titleEl.textContent = 'テストや目標日を登録しよう';
    prefixEl.textContent = 'あと';
    daysEl.textContent = '--';
    unitEl.textContent = '日';
    return;
  }

  const pinnedId = getPinnedHomeEventId();
  const pinnedEv = pinnedId ? list.find(e => e.id === pinnedId) : null;
  const targetEv = pinnedEv || list.find(e => e.category === 'exam' || e.category === 'mock_exam') || list[0];

  const todayMidnight = new Date(`${todayStr}T00:00:00`);
  const startMidnight = new Date(`${targetEv.start_date}T00:00:00`);
  const diffDays = Math.ceil((startMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

  const catLabels = {
    exam: '📝 定期テスト',
    mock_exam: '📊 模試',
    assignment: '📌 課題・提出物',
    event: '🏫 学校行事',
    personal: '📘 予定'
  };
  const baseLabel = catLabels[targetEv.category] || '📅 カレンダー予定';
  badgeEl.textContent = pinnedEv ? `📌 固定中 ・ ${baseLabel}` : baseLabel;
  dateEl.textContent = targetEv.end_date !== targetEv.start_date
    ? `${targetEv.start_date} 〜 ${targetEv.end_date}`
    : targetEv.start_date;

  if (diffDays <= 0) {
    titleEl.textContent = `${targetEv.title}（期間中・当日！）`;
    prefixEl.textContent = '';
    daysEl.textContent = '当日';
    unitEl.textContent = '';
  } else {
    titleEl.textContent = `${targetEv.title} まで`;
    prefixEl.textContent = 'あと';
    daysEl.textContent = String(diffDays);
    unitEl.textContent = '日';
  }
}

/**
 * ホーム画面のコンパクトサマリー描画
 */
export async function renderHomeCompactSummaries(safeLogs = []) {
  if (!state.currentUser) return;
  await renderHomeEventCountdown();
  renderHomeFeaturedSection();

  const { data: foldersData } = await supabaseClient
    .from('folders')
    .select('id, title, description, created_at, folder_decks(deck_id)')
    .eq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false });

  const folders = foldersData || [];
  const recentDeckIds = [];
  const seenDeckIds = new Set();

  getRecentDeckIdsFromStorage().forEach(id => {
    if (!seenDeckIds.has(id)) {
      seenDeckIds.add(id);
      recentDeckIds.push(id);
    }
  });

  (safeLogs || []).forEach(log => {
    const dId = log.cards?.deck_id;
    if (dId && !seenDeckIds.has(dId)) {
      seenDeckIds.add(dId);
      recentDeckIds.push(dId);
    }
  });

  [...cachedMyDecks, ...cachedSavedDecks].forEach(d => {
    if (!seenDeckIds.has(d.id)) {
      seenDeckIds.add(d.id);
      recentDeckIds.push(d.id);
    }
  });

  const deckMap = new Map();
  [...cachedMyDecks, ...cachedSavedDecks, ...cachedPublicDecks].forEach(d => deckMap.set(d.id, d));
  const missingIds = recentDeckIds.slice(0, 8).filter(id => !deckMap.has(id));
  if (missingIds.length > 0) {
    const { data: fetchedDecks } = await supabaseClient.from('decks').select('*').in('id', missingIds);
    (fetchedDecks || []).forEach(d => deckMap.set(d.id, d));
  }

  const orderedDecks = recentDeckIds.map(id => deckMap.get(id)).filter(Boolean);
  const orderedFolders = sortByRecentUsage(folders, 'folders');

  const combinedItems = [];
  orderedDecks.forEach((deck, idx) => {
    const ts = cachedDeckLogTimes[deck.id] || new Date(deck.created_at || 0).getTime() - idx;
    combinedItems.push({ type: 'deck', ts, data: deck });
  });
  orderedFolders.forEach((folder, idx) => {
    const ts = new Date(folder.created_at || 0).getTime() - idx;
    combinedItems.push({ type: 'folder', ts, data: folder });
  });

  combinedItems.sort((a, b) => b.ts - a.ts);
  const top8Contents = combinedItems.slice(0, 8);

  const recentContentsEl = document.getElementById('home-recent-contents-list');
  if (recentContentsEl) {
    if (top8Contents.length === 0) {
      recentContentsEl.innerHTML = `
        <div class="col-span-full bg-white p-6 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <p class="text-sm font-bold text-slate-600">まだセットやフォルダがありません</p>
          <button type="button" onclick="document.getElementById('open-quick-create-btn').click()" class="text-xs bg-indigo-600 text-white font-bold px-4 py-2 rounded-xl">＋ 最初のセットを作成する</button>
        </div>
      `;
    } else {
      recentContentsEl.innerHTML = top8Contents.map(item => {
        if (item.type === 'folder') {
          const f = item.data;
          const cnt = (f.folder_decks || []).length;
          return `
            <div onclick="window.openFolderPage('${f.id}')" class="bg-white p-4 rounded-2xl border border-amber-200/80 hover:border-amber-400 hover:shadow-md cursor-pointer transition flex flex-col justify-between">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-amber-100 text-amber-800">📁 フォルダ</span>
                  <span class="text-[11px] font-bold text-slate-400">${cnt}セット</span>
                </div>
                <h3 class="text-sm font-extrabold text-slate-800 mt-2 line-clamp-1">${escapeHtml(f.title)}</h3>
                <p class="text-[11px] text-slate-500 mt-0.5 line-clamp-1">${f.description ? escapeHtml(f.description) : 'セットまとめフォルダ'}</p>
              </div>
              <div class="mt-3 pt-2 border-t border-slate-100 flex justify-end">
                <span class="text-xs font-bold text-amber-600">開く →</span>
              </div>
            </div>
          `;
        }
        const d = item.data;
        const isMine = d.user_id === state.currentUser.id;
        return `
          <div onclick="window.openDeck('${d.id}')" class="bg-white p-4 rounded-2xl border border-slate-200/80 hover:border-indigo-400 hover:shadow-md cursor-pointer transition flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-extrabold px-2 py-0.5 rounded ${isMine ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'}">
                  ${isMine ? '🃏 マイセット' : '⭐ 保存済み'}
                </span>
              </div>
              <h3 class="text-sm font-extrabold text-slate-800 mt-2 line-clamp-1">${escapeHtml(d.title)}</h3>
              <p class="text-[11px] text-indigo-600 font-semibold mt-0.5 line-clamp-1">${d.textbook_name ? escapeHtml(d.textbook_name) : '教科書未指定'}</p>
            </div>
            <div class="mt-3 pt-2 border-t border-slate-100 flex justify-end">
              <span class="text-xs font-bold text-indigo-600">学習する →</span>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  const homeClassesEl = document.getElementById('home-classes-list');
  if (homeClassesEl) {
    const { data: memberships, error: classErr } = await supabaseClient
      .from('class_members')
      .select('class_id, classes(id, name, description, created_at)')
      .eq('user_id', state.currentUser.id);

    const classes = (memberships || []).map(m => m.classes).filter(Boolean);
    if (classErr || classes.length === 0) {
      homeClassesEl.innerHTML = '<p class="col-span-full text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">参加中のクラスはまだありません。「＋」またはライブラリから作成・参加できます。</p>';
    } else {
      const recentClasses = sortByRecentUsage(classes, 'classes').slice(0, 4);
      homeClassesEl.innerHTML = recentClasses.map(cls => `
        <div onclick="window.openClassPage('${cls.id}')" class="bg-white p-4 rounded-2xl border border-slate-200/80 hover:border-indigo-400 hover:shadow-md cursor-pointer transition flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 shrink-0">🏫 クラス</span>
              <p class="text-sm font-extrabold text-slate-800 truncate">${escapeHtml(cls.name)}</p>
            </div>
            <p class="text-xs text-slate-500 truncate mt-1">${cls.description ? escapeHtml(cls.description) : 'クラス共有スペース'}</p>
          </div>
          <span class="text-xs font-bold text-indigo-600 shrink-0">入る →</span>
        </div>
      `).join('');
    }
  }
}

function rerenderBadgesCollection() {
  const achGridEl = document.getElementById('stats-achievements-grid');
  if (!achGridEl) return;
  achGridEl.innerHTML = renderBadgesCollectionHtml(
    cachedEvaluatedBadges,
    currentBadgeFilterGroup,
    currentBadgeOnlyUnlocked
  );
}

/**
 * 学習統計・レポート・バッジコレクションの読み込みと描画
 */
export async function loadLearningStats() {
  if (!state.currentUser) return [];
  const uid = state.currentUser.id;

  const [
    { data: myDecksRows },
    { data: logs },
    { data: foldersRows },
    { data: ownedClassesRows },
    { data: joinedClassesRows },
    { data: savedDecksRows }
  ] = await Promise.all([
    supabaseClient.from('decks').select('id, title, visibility, created_at').eq('user_id', uid).order('created_at', { ascending: true }),
    supabaseClient.from('learning_logs').select('card_id, is_correct, reviewed_at, cards(deck_id, decks(title))').eq('user_id', uid).order('reviewed_at', { ascending: false }).limit(25000),
    supabaseClient.from('folders').select('id, created_at').eq('user_id', uid).order('created_at', { ascending: true }),
    supabaseClient.from('classes').select('id, created_at').eq('owner_id', uid).order('created_at', { ascending: true }),
    supabaseClient.from('class_members').select('class_id, joined_at, classes(owner_id, created_at)').eq('user_id', uid),
    supabaseClient.from('saved_decks').select('deck_id, created_at').eq('user_id', uid).order('created_at', { ascending: true })
  ]);

  const myDecksList = myDecksRows || [];
  const createdCount = myDecksList.length;
  const statCreatedEl = document.getElementById('stat-created-decks');
  if (statCreatedEl) statCreatedEl.textContent = createdCount;

  let myCardsAsc = [];
  if (createdCount > 0) {
    const { data: cardsRows } = await supabaseClient
      .from('cards')
      .select('id, created_at')
      .in('deck_id', myDecksList.map(d => d.id))
      .order('created_at', { ascending: true });
    myCardsAsc = cardsRows || [];
  }

  const safeLogs = logs || [];
  const totalLogs = safeLogs.length;
  const totalCorrect = safeLogs.filter(l => l.is_correct).length;
  const accText = totalLogs > 0 ? `${Math.round((totalCorrect / totalLogs) * 100)}%` : '--%';

  const statTotalEl = document.getElementById('stat-total-logs');
  const statAccEl = document.getElementById('stat-overall-accuracy');
  if (statTotalEl) statTotalEl.textContent = totalLogs.toLocaleString();
  if (statAccEl) statAccEl.textContent = `正答率 ${accText}`;

  const homeTotalEl = document.getElementById('home-total-logs');
  const homeAccEl = document.getElementById('home-accuracy');
  if (homeTotalEl) homeTotalEl.textContent = totalLogs.toLocaleString();
  if (homeAccEl) homeAccEl.textContent = accText;

  const studiedDeckIds = new Set();
  const activeDatesSet = new Set();
  const logsCountByDate = {};
  const latestLogTimeByDeck = {};
  const deckStatsMap = {};
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  const timeBandCounts = { morning: 0, afternoon: 0, evening: 0, night: 0 };

  safeLogs.forEach(log => {
    const dId = log.cards?.deck_id;
    const dTitle = log.cards?.decks?.title;
    if (dId) {
      studiedDeckIds.add(dId);
      if (!deckStatsMap[dId]) {
        deckStatsMap[dId] = { id: dId, title: dTitle || '単語帳セット', attempts: 0, correct: 0 };
      }
      deckStatsMap[dId].attempts++;
      if (log.is_correct) deckStatsMap[dId].correct++;

      if (log.reviewed_at) {
        const ts = new Date(log.reviewed_at).getTime();
        if (!latestLogTimeByDeck[dId] || ts > latestLogTimeByDeck[dId]) {
          latestLogTimeByDeck[dId] = ts;
        }
      }
    }

    if (log.reviewed_at) {
      const dt = new Date(log.reviewed_at);
      const dateStr = getLocalDateStr(dt);
      activeDatesSet.add(dateStr);
      logsCountByDate[dateStr] = (logsCountByDate[dateStr] || 0) + 1;
      weekdayCounts[dt.getDay()]++;
      const h = dt.getHours();
      if (h >= 5 && h < 12) timeBandCounts.morning++;
      else if (h >= 12 && h < 17) timeBandCounts.afternoon++;
      else if (h >= 17 && h < 22) timeBandCounts.evening++;
      else timeBandCounts.night++;
    }
  });

  cachedDeckLogTimes = latestLogTimeByDeck;

  const statStudiedEl = document.getElementById('stat-studied-decks');
  if (statStudiedEl) statStudiedEl.textContent = studiedDeckIds.size;

  // 連続ストリーク計算
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const todayStr = getLocalDateStr(today);
  const yesterdayStr = getLocalDateStr(yesterday);

  let streakDays = 0;
  let checkCursor = null;
  if (activeDatesSet.has(todayStr)) checkCursor = new Date(today);
  else if (activeDatesSet.has(yesterdayStr)) checkCursor = new Date(yesterday);

  if (checkCursor) {
    while (activeDatesSet.has(getLocalDateStr(checkCursor))) {
      streakDays++;
      checkCursor.setDate(checkCursor.getDate() - 1);
    }
  }

  const statStreakEl = document.getElementById('stat-streak-days');
  const statWeeksEl = document.getElementById('stat-streak-weeks');
  if (statStreakEl) statStreakEl.textContent = streakDays;
  if (statWeeksEl) statWeeksEl.textContent = `（${Math.floor(streakDays / 7)}週連続）`;

  const homeStreakEl = document.getElementById('home-streak-days');
  if (homeStreakEl) homeStreakEl.textContent = streakDays;

  const userProf = getCurrentUserProfileData();
  const dailyGoal = userProf.daily_goal || 20;
  const todaySolved = logsCountByDate[todayStr] || 0;
  const goalPct = Math.min(100, Math.round((todaySolved / dailyGoal) * 100));

  const homeGoalBar = document.getElementById('home-daily-goal-bar');
  const homeGoalText = document.getElementById('home-daily-goal-text');
  const homeGoalSub = document.getElementById('home-daily-goal-sub');
  const homeGoalPct = document.getElementById('home-daily-goal-pct');
  const homeGoalRing = document.getElementById('home-daily-goal-ring');

  if (homeGoalBar) {
    homeGoalBar.style.width = `${goalPct}%`;
    homeGoalBar.className = goalPct >= 100
      ? 'h-full bg-emerald-500 rounded-full transition-all duration-500'
      : 'h-full bg-indigo-600 rounded-full transition-all duration-500';
  }
  if (homeGoalText) homeGoalText.textContent = `${todaySolved} / ${dailyGoal}問`;
  if (homeGoalPct) homeGoalPct.textContent = `${goalPct}%`;
  if (homeGoalSub) {
    const remain = Math.max(0, dailyGoal - todaySolved);
    homeGoalSub.textContent = remain === 0
      ? '🎉 本日の目標をクリアしました！'
      : `あと ${remain}問 で目標達成！`;
  }
  if (homeGoalRing) {
    const circumference = 201.06;
    const offset = circumference - (goalPct / 100) * circumference;
    homeGoalRing.style.strokeDashoffset = String(offset);
    homeGoalRing.classList.toggle('text-emerald-500', goalPct >= 100);
    homeGoalRing.classList.toggle('text-indigo-600', goalPct < 100);
  }

  // ホーム直近7日間ドット
  const weekDotsEl = document.getElementById('home-week-dots');
  if (weekDotsEl) {
    const dayLabels = ['日', '月', '火', '水', '木', '金', '土'];
    const dotsHtml = [];
    for (let offset = -6; offset <= 0; offset++) {
      const d = new Date(today);
      d.setDate(d.getDate() + offset);
      const dStr = getLocalDateStr(d);
      const done = (logsCountByDate[dStr] || 0) > 0;
      const isToday = offset === 0;
      dotsHtml.push(`
        <div class="flex flex-col items-center gap-1">
          <span class="text-[9px] font-bold ${isToday ? 'text-orange-600' : 'text-slate-400'}">${dayLabels[d.getDay()]}</span>
          <div class="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold transition ${
            done
              ? 'bg-orange-500 text-white shadow-2xs'
              : isToday
                ? 'bg-white border-2 border-dashed border-orange-300 text-orange-400'
                : 'bg-slate-100 text-slate-300'
          }">
            ${done ? '✓' : '・'}
          </div>
        </div>
      `);
    }
    weekDotsEl.innerHTML = dotsHtml.join('');
  }

  const statsGoalBar = document.getElementById('stats-daily-goal-bar');
  const statsGoalLabel = document.getElementById('stats-daily-goal-label');
  if (statsGoalBar) statsGoalBar.style.width = `${goalPct}%`;
  if (statsGoalLabel) statsGoalLabel.textContent = `${todaySolved} / ${dailyGoal}問 (${goalPct}%)`;

  const badgeEl = document.getElementById('streak-status-badge');
  const homeBadgeEl = document.getElementById('home-streak-badge');
  let badgeText = '🌱 今日から連続記録スタート';
  let badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600';
  if (activeDatesSet.has(todayStr)) {
    badgeText = todaySolved >= dailyGoal ? '👑 今日の目標達成！' : '✨ 今日の学習記録あり';
    badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
  } else if (streakDays > 0) {
    badgeText = '⏳ 今日学習して継続！';
    badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
  }
  if (badgeEl) { badgeEl.textContent = badgeText; badgeEl.className = badgeCls; }
  if (homeBadgeEl) { homeBadgeEl.textContent = badgeText; homeBadgeEl.className = badgeCls; }

  // 直近14日間の学習推移グラフ
  const chart14El = document.getElementById('stats-14days-chart');
  if (chart14El) {
    const days14 = [];
    let sum14 = 0;
    for (let offset = -13; offset <= 0; offset++) {
      const d = new Date(today);
      d.setDate(d.getDate() + offset);
      const dStr = getLocalDateStr(d);
      const cnt = logsCountByDate[dStr] || 0;
      sum14 += cnt;
      days14.push({ date: d, dStr, cnt, isToday: offset === 0 });
    }
    const max14 = Math.max(1, ...days14.map(x => x.cnt));
    chart14El.style.gridTemplateColumns = 'repeat(14, minmax(0, 1fr))';
    chart14El.innerHTML = days14.map(item => {
      const hPct = item.cnt === 0 ? 5 : Math.max(12, Math.round((item.cnt / max14) * 100));
      const barColor = item.isToday
        ? 'bg-indigo-600'
        : item.cnt >= dailyGoal
          ? 'bg-emerald-500'
          : item.cnt > 0
            ? 'bg-indigo-400'
            : 'bg-slate-200';
      return `
        <div class="flex flex-col items-center justify-end h-full gap-1" title="${item.dStr}: ${item.cnt}問">
          <span class="text-[9px] font-bold text-slate-500 leading-none">${item.cnt > 0 ? item.cnt : ''}</span>
          <div class="w-full max-w-[18px] rounded-t-md ${barColor} transition-all" style="height: ${hPct}%"></div>
          <span class="text-[9px] font-bold ${item.isToday ? 'text-indigo-600' : 'text-slate-400'}">${item.date.getDate()}</span>
        </div>
      `;
    }).join('');
    const total14El = document.getElementById('stats-14days-total');
    const avg14El = document.getElementById('stats-14days-avg');
    if (total14El) total14El.textContent = `14日間合計: ${sum14.toLocaleString()}問`;
    if (avg14El) avg14El.textContent = `1日平均: ${(sum14 / 14).toFixed(1)}問`;
  }

  // 月別学習カレンダー（直近2ヶ月分：先月・今月）
  const monthlyCalEl = document.getElementById('monthly-activity-calendars');
  if (monthlyCalEl) {
    const dayHeaders = ['日', '月', '火', '水', '木', '金', '土'];
    const monthsHtml = [];
    for (let mOffset = -1; mOffset <= 0; mOffset++) {
      const targetDate = new Date(today.getFullYear(), today.getMonth() + mOffset, 1);
      const year = targetDate.getFullYear();
      const month = targetDate.getMonth();
      const firstWeekday = targetDate.getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      let monthTotalLogs = 0;
      const cells = [];

      for (let blank = 0; blank < firstWeekday; blank++) {
        cells.push(`<div class="h-12 rounded-xl bg-transparent"></div>`);
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const dObj = new Date(year, month, day);
        const dStr = getLocalDateStr(dObj);
        const cnt = logsCountByDate[dStr] || 0;
        monthTotalLogs += cnt;
        const isToday = dStr === todayStr;

        let cardCls = 'bg-slate-50/80 border-slate-200/70 text-slate-400';
        let countTextCls = 'text-slate-300';
        if (cnt >= 25) {
          cardCls = 'bg-emerald-600 border-emerald-700 text-white';
          countTextCls = 'text-emerald-100';
        } else if (cnt >= 10) {
          cardCls = 'bg-emerald-300 border-emerald-400 text-emerald-950';
          countTextCls = 'text-emerald-900';
        } else if (cnt >= 1) {
          cardCls = 'bg-emerald-100 border-emerald-300 text-emerald-900';
          countTextCls = 'text-emerald-700';
        }

        cells.push(`
          <div class="h-12 rounded-xl border p-1 flex flex-col justify-between items-center transition ${cardCls} ${isToday ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}">
            <span class="text-[11px] font-extrabold leading-none">${day}</span>
            <span class="text-[9px] font-bold leading-none ${countTextCls}">${cnt > 0 ? `${cnt}問` : '-'}</span>
          </div>
        `);
      }

      monthsHtml.push(`
        <div class="bg-slate-50/60 border border-slate-200/80 rounded-2xl p-3.5 space-y-2.5">
          <div class="flex justify-between items-center px-1">
            <span class="text-sm font-extrabold text-slate-800">${year}年 ${month + 1}月</span>
            <span class="text-[11px] font-extrabold text-emerald-700 bg-emerald-100/80 px-2.5 py-0.5 rounded-full">計 ${monthTotalLogs}問</span>
          </div>
          <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-extrabold text-slate-400">
            ${dayHeaders.map((h, i) => `<span class="${i === 0 ? 'text-rose-400' : i === 6 ? 'text-sky-400' : ''}">${h}</span>`).join('')}
          </div>
          <div class="grid grid-cols-7 gap-1">
            ${cells.join('')}
          </div>
        </div>
      `);
    }
    monthlyCalEl.innerHTML = monthsHtml.join('');
  }

  // 実績バッジ評価（獲得日付付き・全132個）
  const joinedOtherClasses = (joinedClassesRows || []).filter(r => r.classes?.owner_id !== uid);
  cachedEvaluatedBadges = evaluateAllBadgesWithDates({
    userId: uid,
    logsAsc: [...safeLogs].reverse(),
    myDecksAsc: myDecksList,
    myCardsAsc,
    foldersAsc: foldersRows || [],
    ownedClassesAsc: ownedClassesRows || [],
    joinedClassesAsc: joinedOtherClasses,
    savedDecksAsc: savedDecksRows || [],
    dailyGoal
  });

  const unlockedCount = cachedEvaluatedBadges.filter(b => b.isUnlocked).length;
  const achCountEl = document.getElementById('stats-total-badges-count');
  if (achCountEl) achCountEl.textContent = `獲得 ${unlockedCount} / ${cachedEvaluatedBadges.length}`;
  rerenderBadgesCollection();

  // 今すぐ復習すべき苦手セット TOP3 & よく学習しているセットの習熟度
  const allDeckStatsArr = Object.values(deckStatsMap);
  const weakEl = document.getElementById('stats-weak-decks-list');
  if (weakEl) {
    const weakTop3 = allDeckStatsArr
      .filter(ds => ds.attempts >= 3)
      .map(ds => ({ ...ds, pct: Math.round((ds.correct / ds.attempts) * 100) }))
      .filter(ds => ds.pct < 85)
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 3);

    if (weakTop3.length === 0) {
      weakEl.innerHTML = `<p class="text-xs text-slate-400 bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">現在、正答率85%未満の苦手セットはありません！素晴らしい調子です🎉</p>`;
    } else {
      weakEl.innerHTML = weakTop3.map(ds => `
        <div onclick="window.openDeck('${ds.id}')" class="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80 hover:border-rose-400 cursor-pointer transition flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(ds.title)}</p>
            <p class="text-[11px] font-bold text-rose-600 mt-0.5">正答率 ${ds.pct}%（${ds.attempts}問演習）</p>
          </div>
          <span class="shrink-0 text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-rose-600 text-white">復習する →</span>
        </div>
      `).join('');
    }
  }

  const masteryEl = document.getElementById('stats-deck-mastery-list');
  if (masteryEl) {
    const deckStatsArr = [...allDeckStatsArr].sort((a, b) => b.attempts - a.attempts).slice(0, 5);
    if (deckStatsArr.length === 0) {
      masteryEl.innerHTML = '<p class="text-xs text-slate-400 py-3 text-center">まだ学習履歴がありません。</p>';
    } else {
      masteryEl.innerHTML = deckStatsArr.map(ds => {
        const pct = Math.round((ds.correct / ds.attempts) * 100);
        const barColor = pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500';
        return `
          <div onclick="window.openDeck('${ds.id}')" class="p-3 rounded-xl border border-slate-200/80 hover:border-indigo-300 cursor-pointer transition space-y-1.5">
            <div class="flex justify-between items-center gap-2">
              <p class="text-xs font-extrabold text-slate-800 truncate">${escapeHtml(ds.title)}</p>
              <span class="text-xs font-extrabold text-indigo-600 shrink-0">正答率 ${pct}% <span class="text-[11px] font-medium text-slate-400">(${ds.attempts}問)</span></span>
            </div>
            <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div class="h-full ${barColor} rounded-full" style="width: ${pct}%"></div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // 曜日別・時間帯別の学習リズム
  const weekdayEl = document.getElementById('stats-weekday-chart');
  const timebandEl = document.getElementById('stats-timeband-summary');
  if (weekdayEl) {
    const labels = ['日', '月', '火', '水', '木', '金', '土'];
    const maxCnt = Math.max(1, ...weekdayCounts);
    weekdayEl.innerHTML = weekdayCounts.map((cnt, idx) => {
      const hPct = cnt === 0 ? 6 : Math.max(14, Math.round((cnt / maxCnt) * 100));
      const barCls = cnt > 0 ? 'bg-indigo-500' : 'bg-slate-200';
      return `
        <div class="flex flex-col items-center justify-end h-full gap-1">
          <span class="text-[10px] font-bold text-slate-500">${cnt}</span>
          <div class="w-full max-w-[28px] rounded-t-lg ${barCls} transition-all" style="height: ${hPct}%"></div>
          <span class="text-[11px] font-extrabold text-slate-600">${labels[idx]}</span>
        </div>
      `;
    }).join('');
  }

  if (timebandEl) {
    const bands = [
      { label: '🌅 朝 (5-12時)', count: timeBandCounts.morning },
      { label: '☀️ 昼 (12-17時)', count: timeBandCounts.afternoon },
      { label: '🌆 夜 (17-22時)', count: timeBandCounts.evening },
      { label: '🌙 深夜 (22-5時)', count: timeBandCounts.night }
    ];
    timebandEl.innerHTML = bands.map(b => `
      <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200/70">
        <p class="text-[10px] font-bold text-slate-500">${b.label}</p>
        <p class="text-xs font-extrabold text-slate-800 mt-0.5">${b.count}問</p>
      </div>
    `).join('');
  }

  return safeLogs;
}

export function initDashboardEvents() {
  const drawerPanel = document.getElementById('nav-drawer-panel');
  const drawerBackdrop = document.getElementById('nav-drawer-backdrop');
  const notifPopover = document.getElementById('notif-popover');
  const notifBtn = document.getElementById('open-notif-popover-btn');
  const notifChevron = document.getElementById('drawer-notif-chevron');

  const syncNotifBtnState = () => {
    const isOpen = notifPopover && !notifPopover.classList.contains('hidden');
    if (notifBtn) {
      notifBtn.setAttribute('aria-expanded', String(isOpen));
      notifBtn.className = isOpen
        ? 'w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left bg-indigo-50 text-indigo-700 font-extrabold transition'
        : 'w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition';
    }
    if (notifChevron) notifChevron.textContent = isOpen ? '◀' : '▶';
  };

  const openDrawer = () => {
    drawerBackdrop?.classList.remove('hidden');
    drawerPanel?.classList.remove('-translate-x-full');
  };
  const closeDrawer = () => {
    notifPopover?.classList.add('hidden');
    syncNotifBtnState();
    drawerPanel?.classList.add('-translate-x-full');
    drawerBackdrop?.classList.add('hidden');
  };

  document.getElementById('open-nav-drawer-btn')?.addEventListener('click', openDrawer);
  document.getElementById('close-nav-drawer-btn')?.addEventListener('click', closeDrawer);
  drawerBackdrop?.addEventListener('click', closeDrawer);

  // 通知パネル内の「✕」ボタン
  document.getElementById('close-notif-side-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    notifPopover?.classList.add('hidden');
    syncNotifBtnState();
  });

  // ハンバーガーメニュー内の通知ボタン押下時の状態同期
  const notifBadge = document.getElementById('notif-unread-badge');
  const menuDot = document.getElementById('header-menu-notif-dot');
  notifBtn?.addEventListener('click', () => {
    setTimeout(syncNotifBtnState, 0);
  });

  if (notifBadge && menuDot) {
    const syncMenuDot = () => {
      const hasUnread = !notifBadge.classList.contains('hidden') && Number(notifBadge.textContent || 0) > 0;
      menuDot.classList.toggle('hidden', !hasUnread);
    };
    const obs = new MutationObserver(syncMenuDot);
    obs.observe(notifBadge, { attributes: true, childList: true, characterData: true });
    syncMenuDot();
  }

  // ドロワー各メニュー遷移
  document.querySelectorAll('.nav-drawer-item').forEach(btn => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.navTarget;
      closeDrawer();
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView(target, true);
      showView('dashboard');
      if ((target === 'home' || target === 'stats') && window.refreshDashboard) {
        await window.refreshDashboard();
      }
    });
  });

  // サブビュー直接遷移（カウントダウンカード→カレンダー、学習レポートなど）
  document.querySelectorAll('[data-go-subview]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.goSubview;
      switchDashboardSubView(target, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (target === 'stats' && window.refreshDashboard) {
        await window.refreshDashboard();
      }
    });
  });

  // ホーム「最近のコンテンツ → ライブラリ(セット)」「最近のクラス → ライブラリ(クラス)」
  document.querySelectorAll('[data-go-library-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const libTab = btn.dataset.goLibraryTab || 'sets';
      switchDashboardSubView('library', true, false, { libTab });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // 🌟 ホームの運営ピックアップ右上「全体公開セットを見る →」
  document.getElementById('home-go-public-library-btn')?.addEventListener('click', () => {
    switchDashboardSubView('library', true, false, { libTab: 'sets' });
    setLibrarySetFilter('public');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ライブラリ内のメインタブ切替（セット / フォルダ / クラス）
  document.querySelectorAll('.lib-main-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.libTab;
      switchLibraryTab(tab);
      updateUrlParams(tab === 'sets' ? { tab: 'library' } : { tab: 'library', libTab: tab }, true);
    });
  });

  // ライブラリ「セット」内のフィルター切替（自分が作成 / 自分が保存 / 全体公開）
  document.querySelectorAll('.lib-set-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setLibrarySetFilter(btn.dataset.setFilter);
    });
  });

  // ライブラリ「セット」内の並び替え
  document.getElementById('lib-sets-sort')?.addEventListener('change', (e) => {
    currentSetSort = e.target.value;
    renderLibrarySetsGrid();
  });

  // ライブラリ「フォルダ」「クラス」の並び替え
  document.getElementById('lib-folders-sort')?.addEventListener('change', () => {
    renderLibraryFoldersList();
  });
  document.getElementById('lib-classes-sort')?.addEventListener('change', () => {
    renderLibraryClassesList();
  });

  // ライブラリ上部検索バー
  document.getElementById('library-search-input')?.addEventListener('input', () => {
    if (currentLibraryTab === 'sets') renderLibrarySetsGrid();
    else if (currentLibraryTab === 'folders') renderLibraryFoldersList();
    else if (currentLibraryTab === 'classes') renderLibraryClassesList();
  });

  // バッジコレクションのカテゴリタブ＆獲得済みフィルター
  document.querySelectorAll('.badge-group-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      currentBadgeFilterGroup = btn.dataset.badgeGroup || 'all';
      document.querySelectorAll('.badge-group-tab').forEach(b => {
        const active = b.dataset.badgeGroup === currentBadgeFilterGroup;
        b.className = active
          ? 'badge-group-tab px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-slate-900 text-white transition'
          : 'badge-group-tab px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 transition';
      });
      rerenderBadgesCollection();
    });
  });

  document.getElementById('badges-only-unlocked-toggle')?.addEventListener('change', (e) => {
    currentBadgeOnlyUnlocked = Boolean(e.target.checked);
    rerenderBadgesCollection();
  });

  // クイック新規作成モーダル
  const quickModal = document.getElementById('quick-create-modal');
  const switchQuickCreateTab = (targetTab = 'deck') => {
    document.querySelectorAll('.quick-create-tab').forEach(btn => {
      const active = btn.dataset.quickCreateTab === targetTab;
      btn.className = active
        ? 'quick-create-tab py-2 px-2 rounded-lg text-xs font-extrabold bg-white text-indigo-700 shadow-2xs transition'
        : 'quick-create-tab py-2 px-2 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition';
    });
    document.querySelectorAll('.quick-create-pane').forEach(pane => {
      pane.classList.toggle('hidden', pane.dataset.quickCreatePane !== targetTab);
    });
    setTimeout(() => {
      if (targetTab === 'deck') document.getElementById('deck-title')?.focus();
      else if (targetTab === 'folder') document.getElementById('quick-folder-title')?.focus();
      else if (targetTab === 'class') document.getElementById('quick-class-name')?.focus();
    }, 20);
  };

  document.querySelectorAll('.quick-create-tab').forEach(btn => {
    btn.addEventListener('click', () => switchQuickCreateTab(btn.dataset.quickCreateTab));
  });

  const openQuickModal = (initialTab = 'deck') => {
    closeDrawer();
    quickModal?.classList.remove('hidden');
    switchQuickCreateTab(initialTab);
  };
  const closeQuickModal = () => quickModal?.classList.add('hidden');

  document.getElementById('open-quick-create-btn')?.addEventListener('click', () => openQuickModal('deck'));
  document.getElementById('drawer-quick-create-btn')?.addEventListener('click', () => openQuickModal('deck'));
  document.getElementById('close-quick-create-btn')?.addEventListener('click', closeQuickModal);
  document.querySelectorAll('.cancel-quick-create-btn').forEach(btn => {
    btn.addEventListener('click', closeQuickModal);
  });

  // 1. セット作成
  document.getElementById('create-deck-btn')?.addEventListener('click', async () => {
    const titleInput = document.getElementById('deck-title');
    const textbookInput = document.getElementById('textbook-name');
    const title = titleInput.value.trim();
    const textbookName = textbookInput.value.trim();
    if (!title) return alert('セットタイトルを入力してください');
    if (!state.currentUser) return;

    const { data: createdDeck, error } = await supabaseClient
      .from('decks')
      .insert([{ user_id: state.currentUser.id, title, textbook_name: textbookName || null }])
      .select()
      .single();

    if (error || !createdDeck) {
      alert(`作成エラー: ${error ? error.message : 'データの取得に失敗しました'}`);
      return;
    }

    titleInput.value = '';
    textbookInput.value = '';
    closeQuickModal();
    invalidateGlobalSearchCache();
    await openDeck(createdDeck.id, null, false, 'add');
  });

  // 2. フォルダ作成
  document.getElementById('quick-create-folder-btn')?.addEventListener('click', async () => {
    const titleEl = document.getElementById('quick-folder-title');
    const descEl = document.getElementById('quick-folder-desc');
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
    closeQuickModal();
    invalidateGlobalSearchCache();
    await openFolderPage(created.id);
  });

  // 3. クラス作成
  document.getElementById('quick-create-class-btn')?.addEventListener('click', async () => {
    const nameEl = document.getElementById('quick-class-name');
    const descEl = document.getElementById('quick-class-desc');
    const name = nameEl.value.trim();
    const desc = descEl.value.trim();
    if (!name) return alert('クラス名を入力してください');
    if (!state.currentUser) return;

    const { data: created, error } = await supabaseClient
      .from('classes')
      .insert([{ name, description: desc || null, owner_id: state.currentUser.id }])
      .select()
      .single();

    if (error || !created) {
      alert(`クラス作成エラー: ${error ? error.message : '作成に失敗しました'}`);
      return;
    }

    await supabaseClient.from('class_members').insert([{ class_id: created.id, user_id: state.currentUser.id, role: 'owner' }]);
    nameEl.value = '';
    descEl.value = '';
    closeQuickModal();
    invalidateGlobalSearchCache();
    await openClassPage(created.id);
  });

  initGlobalSearchEvents();
  initDeckMergeEvents();
  window.switchLibraryTab = switchLibraryTab;

  const initialRoute = getInitialRouteFromUrl();
  switchDashboardSubView(initialRoute.tab || 'home', false, false, { libTab: initialRoute.libTab || 'sets' });

  window.refreshDashboard = async function() {
    invalidateGlobalSearchCache();
    const safeLogs = await loadLearningStats();
    await Promise.all([
      loadDecks(),
      loadMyFolders(),
      loadMyClasses(),
      loadSavedDecks(),
      loadPublicDecks()
    ]);
    await renderHomeCompactSummaries(safeLogs);
    renderLibrarySetsGrid();
  };
}
