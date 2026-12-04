// js/dashboard.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames } from './auth.js';
import { openDeck } from './deckDetail.js';
import { loadMyClasses } from './classes.js';
import { loadMyFolders } from './folders.js';
import { showView, switchDashboardSubView, getInitialRouteFromUrl } from './router.js';
import { sortByRecentUsage, getRecentDeckIdsFromStorage } from './recentTracker.js';
import { initGlobalSearchEvents, invalidateGlobalSearchCache } from './globalSearch.js';

let cachedMyDecks = [];
let cachedSavedDecks = [];
let cachedPublicDecks = [];
let cachedDeckLogTimes = {};

const visBadgeMap = {
  private: { text: '🔒 非公開', cls: 'bg-slate-100 text-slate-600' },
  link: { text: '🔗 限定公開', cls: 'bg-amber-100 text-amber-800' },
  public: { text: '🌐 全体公開', cls: 'bg-emerald-100 text-emerald-700' }
};

function renderDeckCardHtml(deck, options = {}) {
  const { isSaved = false, isPublic = false, badgeLabel = null } = options;
  const vb = visBadgeMap[deck.visibility || 'private'];
  const badgeHtml = badgeLabel
    ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 shrink-0">${badgeLabel}</span>`
    : isSaved
      ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">⭐ 保存済み</span>`
      : isPublic
        ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 shrink-0">🌐 公開</span>`
        : `<span class="text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${vb.cls}">${vb.text}</span>`;

  const creatorName = state.profileCache[deck.user_id] || '作成者';
  const footerLeft = (isSaved || isPublic)
    ? `<button type="button" onclick="event.stopPropagation(); window.openCreatorPage('${deck.user_id}')" class="text-xs text-slate-600 hover:text-indigo-600 hover:underline font-medium flex items-center gap-1">👤 ${escapeHtml(creatorName)}</button>`
    : `<span class="text-xs text-slate-400">作成日: ${new Date(deck.created_at).toLocaleDateString('ja-JP')}</span>`;

  return `
    <div onclick="window.openDeck('${deck.id}')" class="bg-white p-4 md:p-5 rounded-2xl shadow-2xs hover:shadow-md cursor-pointer transition border border-slate-200/80 hover:border-indigo-300 flex flex-col justify-between">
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

export async function loadDecks() {
  if (!state.currentUser) return;
  const decksListEl = document.getElementById('decks-list');

  const { data: decks, error } = await supabaseClient
    .from('decks')
    .select('*')
    .eq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false });

  if (error) {
    if (decksListEl) decksListEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }

  cachedMyDecks = decks || [];
  const currentQuery = document.getElementById('library-search-input')?.value || '';
  renderFilteredMyDecks(currentQuery);
}

function renderFilteredMyDecks(keyword = '') {
  const decksListEl = document.getElementById('decks-list');
  if (!decksListEl) return;
  const q = keyword.trim().toLowerCase();
  const sorted = sortByRecentUsage(cachedMyDecks, 'decks', cachedDeckLogTimes);
  const filtered = q
    ? sorted.filter(d => (d.title || '').toLowerCase().includes(q) || (d.textbook_name || '').toLowerCase().includes(q))
    : sorted;

  if (filtered.length === 0) {
    decksListEl.innerHTML = `<p class="text-slate-500 text-sm bg-white p-4 rounded-2xl border border-slate-200/80">${q ? '一致する単語帳が見つかりません。' : 'まだ単語帳がありません。右上の「＋ 新規作成」から作成しましょう！'}</p>`;
    return;
  }
  decksListEl.innerHTML = filtered.map(d => renderDeckCardHtml(d)).join('');
}

export async function loadSavedDecks() {
  if (!state.currentUser) return;
  const savedListEl = document.getElementById('saved-decks-list');

  const { data: rows, error } = await supabaseClient
    .from('saved_decks')
    .select('deck_id, decks(*)')
    .eq('user_id', state.currentUser.id);

  if (error) {
    if (savedListEl) savedListEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }

  cachedSavedDecks = (rows || []).map(r => r.decks).filter(Boolean);
  await fetchDisplayNames(cachedSavedDecks.map(d => d.user_id));

  const currentQuery = document.getElementById('library-search-input')?.value || '';
  renderFilteredSavedDecks(currentQuery);
}

function renderFilteredSavedDecks(keyword = '') {
  const savedListEl = document.getElementById('saved-decks-list');
  if (!savedListEl) return;
  const q = keyword.trim().toLowerCase();
  const sorted = sortByRecentUsage(cachedSavedDecks, 'decks', cachedDeckLogTimes);
  const filtered = q
    ? sorted.filter(d => (d.title || '').toLowerCase().includes(q) || (d.textbook_name || '').toLowerCase().includes(q))
    : sorted;

  if (filtered.length === 0) {
    savedListEl.innerHTML = `<p class="text-slate-500 text-sm bg-white p-4 rounded-2xl border border-slate-200/80">${q ? '一致する保存済みセットがありません。' : 'まだ保存したライブラリはありません。'}</p>`;
    return;
  }
  savedListEl.innerHTML = filtered.map(d => renderDeckCardHtml(d, { isSaved: true })).join('');
}

export async function loadPublicDecks() {
  if (!state.currentUser) return;
  const publicListEl = document.getElementById('public-decks-list');
  const homePublicEl = document.getElementById('home-public-decks-list');

  const { data: decks, error } = await supabaseClient
    .from('decks')
    .select('*')
    .eq('visibility', 'public')
    .neq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    if (publicListEl) publicListEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }

  cachedPublicDecks = decks || [];
  await fetchDisplayNames(cachedPublicDecks.map(d => d.user_id));

  const currentQuery = document.getElementById('explore-search-input')?.value || '';
  renderFilteredPublicDecks(currentQuery);

  if (homePublicEl) {
    if (cachedPublicDecks.length === 0) {
      homePublicEl.innerHTML = '<p class="text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">公開されている単語帳はまだありません。</p>';
    } else {
      homePublicEl.innerHTML = cachedPublicDecks.slice(0, 4).map(deck => `
        <div onclick="window.openDeck('${deck.id}')" class="bg-white p-3.5 rounded-xl border border-slate-200/80 hover:border-emerald-400 cursor-pointer transition flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(deck.title)}</p>
            <p class="text-[11px] text-slate-500 truncate">👤 ${escapeHtml(state.profileCache[deck.user_id] || '作成者')} ${deck.textbook_name ? `・${escapeHtml(deck.textbook_name)}` : ''}</p>
          </div>
          <span class="text-xs font-bold text-emerald-600 shrink-0">🌐 →</span>
        </div>
      `).join('');
    }
  }
}

function renderFilteredPublicDecks(keyword = '') {
  const publicListEl = document.getElementById('public-decks-list');
  if (!publicListEl) return;
  const q = keyword.trim().toLowerCase();
  const filtered = q
    ? cachedPublicDecks.filter(d => (d.title || '').toLowerCase().includes(q) || (d.textbook_name || '').toLowerCase().includes(q))
    : cachedPublicDecks;

  if (filtered.length === 0) {
    publicListEl.innerHTML = `<p class="text-slate-500 text-sm bg-white p-4 rounded-2xl border border-slate-200/80">${q ? '検索条件に一致する公開単語帳がありません。' : '現在公開されている他のユーザーの単語帳はありません。'}</p>`;
    return;
  }
  publicListEl.innerHTML = filtered.map(d => renderDeckCardHtml(d, { isPublic: true })).join('');
}

/**
 * ホーム画面のすべての一覧を「最近使った順」でSupabaseから直接取得して描画する
 */
export async function renderHomeCompactSummaries(safeLogs = []) {
  if (!state.currentUser) return;

  // 1. マイ単語帳（最近使った順・最大4個）
  const homeMyListEl = document.getElementById('home-my-decks-list');
  const homeCountEl = document.getElementById('home-my-decks-count');
  if (homeCountEl) homeCountEl.textContent = `(${cachedMyDecks.length})`;
  if (homeMyListEl) {
    const recentMyDecks = sortByRecentUsage(cachedMyDecks, 'decks', cachedDeckLogTimes).slice(0, 4);
    if (recentMyDecks.length === 0) {
      homeMyListEl.innerHTML = `
        <div class="col-span-full bg-white p-6 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <p class="text-sm font-bold text-slate-600">まだ単語帳がありません</p>
          <button type="button" onclick="document.getElementById('open-quick-create-btn').click()" class="text-xs bg-indigo-600 text-white font-bold px-4 py-2 rounded-xl">＋ 最初の単語帳を作成する</button>
        </div>
      `;
    } else {
      homeMyListEl.innerHTML = recentMyDecks.map(d => renderDeckCardHtml(d)).join('');
    }
  }

  // 2. 保存したライブラリ（最近使った順・最大4個）
  const homeSavedEl = document.getElementById('home-saved-decks-list');
  if (homeSavedEl) {
    const recentSaved = sortByRecentUsage(cachedSavedDecks, 'decks', cachedDeckLogTimes).slice(0, 4);
    if (recentSaved.length === 0) {
      homeSavedEl.innerHTML = '<p class="text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">保存したセットはまだありません。</p>';
    } else {
      homeSavedEl.innerHTML = recentSaved.map(deck => `
        <div onclick="window.openDeck('${deck.id}')" class="bg-white p-3.5 rounded-xl border border-slate-200/80 hover:border-amber-400 cursor-pointer transition flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(deck.title)}</p>
            <p class="text-[11px] text-slate-500 truncate">👤 ${escapeHtml(state.profileCache[deck.user_id] || '作成者')}</p>
          </div>
          <span class="text-xs font-bold text-amber-600 shrink-0">⭐ →</span>
        </div>
      `).join('');
    }
  }

  // 3. フォルダ（直接取得して最近使った順・最大4個）
  const homeFoldersEl = document.getElementById('home-folders-list');
  if (homeFoldersEl) {
    const { data: folders, error: folderErr } = await supabaseClient
      .from('folders')
      .select('id, title, created_at, folder_decks(deck_id)')
      .eq('user_id', state.currentUser.id)
      .order('created_at', { ascending: false });

    if (folderErr || !folders || folders.length === 0) {
      homeFoldersEl.innerHTML = '<p class="text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">フォルダはまだありません。</p>';
    } else {
      const recentFolders = sortByRecentUsage(folders, 'folders').slice(0, 4);
      homeFoldersEl.innerHTML = recentFolders.map(f => {
        const cnt = (f.folder_decks || []).length;
        return `
          <div onclick="window.openFolderPage('${f.id}')" class="bg-white p-3.5 rounded-xl border border-slate-200/80 hover:border-amber-400 cursor-pointer transition flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-bold text-slate-800 truncate">📁 ${escapeHtml(f.title)}</p>
              <p class="text-[11px] text-slate-500">${cnt}セット収録</p>
            </div>
            <span class="text-xs font-bold text-amber-600 shrink-0">開く →</span>
          </div>
        `;
      }).join('');
    }
  }

  // 4. クラス（直接取得して最近使った順・最大4個）
  const homeClassesEl = document.getElementById('home-classes-list');
  if (homeClassesEl) {
    const { data: memberships, error: classErr } = await supabaseClient
      .from('class_members')
      .select('class_id, classes(id, name, description, created_at)')
      .eq('user_id', state.currentUser.id);

    const classes = (memberships || []).map(m => m.classes).filter(Boolean);
    if (classErr || classes.length === 0) {
      homeClassesEl.innerHTML = '<p class="text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">参加中のクラスはまだありません。</p>';
    } else {
      const recentClasses = sortByRecentUsage(classes, 'classes').slice(0, 4);
      homeClassesEl.innerHTML = recentClasses.map(cls => `
        <div onclick="window.openClassPage('${cls.id}')" class="bg-white p-3.5 rounded-xl border border-slate-200/80 hover:border-indigo-400 cursor-pointer transition flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-800 truncate">🏫 ${escapeHtml(cls.name)}</p>
            <p class="text-[11px] text-slate-500 truncate">${cls.description ? escapeHtml(cls.description) : 'クラス共有スペース'}</p>
          </div>
          <span class="text-xs font-bold text-indigo-600 shrink-0">入る →</span>
        </div>
      `).join('');
    }
  }

  // 5. 最近使ったセット（閲覧履歴・学習ログ・所有セットを統合して新しい順・最大6個）
  const homeRecentEl = document.getElementById('home-recent-decks-list');
  if (homeRecentEl) {
    const recentIds = [];
    const seen = new Set();

    getRecentDeckIdsFromStorage().forEach(id => {
      if (!seen.has(id) && recentIds.length < 6) {
        seen.add(id);
        recentIds.push(id);
      }
    });

    (safeLogs || []).forEach(log => {
      const dId = log.cards?.deck_id;
      if (dId && !seen.has(dId) && recentIds.length < 6) {
        seen.add(dId);
        recentIds.push(dId);
      }
    });

    [...cachedMyDecks, ...cachedSavedDecks].forEach(d => {
      if (!seen.has(d.id) && recentIds.length < 6) {
        seen.add(d.id);
        recentIds.push(d.id);
      }
    });

    if (recentIds.length === 0) {
      homeRecentEl.innerHTML = '<p class="col-span-full text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">単語帳を開いたり学習すると、ここに最近のセットが表示されます。</p>';
      return;
    }

    const deckMap = new Map();
    [...cachedMyDecks, ...cachedSavedDecks, ...cachedPublicDecks].forEach(d => deckMap.set(d.id, d));

    const missingIds = recentIds.filter(id => !deckMap.has(id));
    if (missingIds.length > 0) {
      const { data: fetchedDecks } = await supabaseClient.from('decks').select('*').in('id', missingIds);
      (fetchedDecks || []).forEach(d => deckMap.set(d.id, d));
    }

    const recentDecks = recentIds.map(id => deckMap.get(id)).filter(Boolean).slice(0, 6);
    await fetchDisplayNames(recentDecks.map(d => d.user_id));
    homeRecentEl.innerHTML = recentDecks.map(d => {
      const isMine = d.user_id === state.currentUser.id;
      return renderDeckCardHtml(d, { isSaved: !isMine, badgeLabel: '🕒 最近' });
    }).join('');
  }
}

function getLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function loadLearningStats() {
  if (!state.currentUser) return [];
  const [
    { count: createdCount },
    { data: logs }
  ] = await Promise.all([
    supabaseClient.from('decks').select('*', { count: 'exact', head: true }).eq('user_id', state.currentUser.id),
    supabaseClient.from('learning_logs').select('card_id, is_correct, reviewed_at, cards(deck_id)').eq('user_id', state.currentUser.id).order('reviewed_at', { ascending: false }).limit(5000)
  ]);

  document.getElementById('stat-created-decks').textContent = createdCount || 0;
  const safeLogs = logs || [];
  const totalLogs = safeLogs.length;
  const totalCorrect = safeLogs.filter(l => l.is_correct).length;
  const accText = totalLogs > 0 ? `${Math.round((totalCorrect / totalLogs) * 100)}%` : '--%';

  document.getElementById('stat-total-logs').textContent = totalLogs;
  document.getElementById('stat-overall-accuracy').textContent = `正答率 ${accText}`;

  const homeTotalEl = document.getElementById('home-total-logs');
  const homeAccEl = document.getElementById('home-accuracy');
  if (homeTotalEl) homeTotalEl.textContent = totalLogs;
  if (homeAccEl) homeAccEl.textContent = accText;

  const studiedDeckIds = new Set();
  const activeDatesSet = new Set();
  const logsCountByDate = {};
  const latestLogTimeByDeck = {};

  safeLogs.forEach(log => {
    if (log.cards && log.cards.deck_id) {
      studiedDeckIds.add(log.cards.deck_id);
      if (log.reviewed_at) {
        const ts = new Date(log.reviewed_at).getTime();
        if (!latestLogTimeByDeck[log.cards.deck_id] || ts > latestLogTimeByDeck[log.cards.deck_id]) {
          latestLogTimeByDeck[log.cards.deck_id] = ts;
        }
      }
    }
    if (log.reviewed_at) {
      const dateStr = getLocalDateStr(new Date(log.reviewed_at));
      activeDatesSet.add(dateStr);
      logsCountByDate[dateStr] = (logsCountByDate[dateStr] || 0) + 1;
    }
  });

  cachedDeckLogTimes = latestLogTimeByDeck;
  document.getElementById('stat-studied-decks').textContent = studiedDeckIds.size;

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

  document.getElementById('stat-streak-days').textContent = streakDays;
  document.getElementById('stat-streak-weeks').textContent = `（${Math.floor(streakDays / 7)}週連続）`;
  const homeStreakEl = document.getElementById('home-streak-days');
  if (homeStreakEl) homeStreakEl.textContent = streakDays;

  const badgeEl = document.getElementById('streak-status-badge');
  const homeBadgeEl = document.getElementById('home-streak-badge');
  let badgeText = '🌱 今日から連続記録スタート';
  let badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600';

  if (activeDatesSet.has(todayStr)) {
    badgeText = '✨ 今日の学習達成！';
    badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
  } else if (streakDays > 0) {
    badgeText = '⏳ 今日学習して継続！';
    badgeCls = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
  }

  if (badgeEl) {
    badgeEl.textContent = badgeText;
    badgeEl.className = badgeCls;
  }
  if (homeBadgeEl) {
    homeBadgeEl.textContent = badgeText;
    homeBadgeEl.className = badgeCls;
  }

  const calEl = document.getElementById('weekly-activity-calendar');
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
  const cellsHtml = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(today);
    d.setDate(d.getDate() - offset);
    const dStr = getLocalDateStr(d);
    const count = logsCountByDate[dStr] || 0;
    const isToday = offset === 0;
    const dayLabel = dayNames[d.getDay()];
    cellsHtml.push(`
      <div class="p-2 rounded-xl border ${count > 0 ? 'bg-emerald-50 border-emerald-300' : 'bg-slate-50 border-slate-200'} ${isToday ? 'ring-2 ring-indigo-400' : ''}">
        <p class="text-[10px] font-bold ${isToday ? 'text-indigo-600' : 'text-slate-500'}">${isToday ? '今日' : dayLabel}</p>
        <div class="my-1 text-base">${count > 0 ? '🔥' : '・'}</div>
        <p class="text-[10px] font-semibold ${count > 0 ? 'text-emerald-700' : 'text-slate-400'}">${count > 0 ? `${count}問` : '0問'}</p>
      </div>
    `);
  }
  calEl.innerHTML = cellsHtml.join('');

  return safeLogs;
}

export function initDashboardEvents() {
  const drawerPanel = document.getElementById('nav-drawer-panel');
  const drawerBackdrop = document.getElementById('nav-drawer-backdrop');
  const openDrawer = () => {
    drawerBackdrop.classList.remove('hidden');
    drawerPanel.classList.remove('-translate-x-full');
  };
  const closeDrawer = () => {
    drawerPanel.classList.add('-translate-x-full');
    drawerBackdrop.classList.add('hidden');
  };

  document.getElementById('open-nav-drawer-btn').addEventListener('click', openDrawer);
  document.getElementById('close-nav-drawer-btn').addEventListener('click', closeDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);

  document.querySelectorAll('.nav-drawer-item').forEach(btn => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.navTarget;
      closeDrawer();
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView(target, true);
      showView('dashboard');
      if (target === 'home' && window.refreshDashboard) {
        await window.refreshDashboard();
      }
    });
  });

  document.querySelectorAll('[data-go-subview]').forEach(btn => {
    btn.addEventListener('click', () => {
      switchDashboardSubView(btn.dataset.goSubview, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  const quickModal = document.getElementById('quick-create-modal');
  const openQuickModal = () => {
    closeDrawer();
    quickModal.classList.remove('hidden');
    document.getElementById('deck-title').focus();
  };
  const closeQuickModal = () => quickModal.classList.add('hidden');

  document.getElementById('open-quick-create-btn').addEventListener('click', openQuickModal);
  document.getElementById('drawer-quick-create-btn').addEventListener('click', openQuickModal);
  document.getElementById('close-quick-create-btn').addEventListener('click', closeQuickModal);
  document.getElementById('cancel-quick-create-btn').addEventListener('click', closeQuickModal);

  document.getElementById('create-deck-btn').addEventListener('click', async () => {
    const titleInput = document.getElementById('deck-title');
    const textbookInput = document.getElementById('textbook-name');
    const title = titleInput.value.trim();
    const textbookName = textbookInput.value.trim();
    if (!title) return alert('単語帳タイトルを入力してください');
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
    await openDeck(createdDeck.id);
  });

  const libSearch = document.getElementById('library-search-input');
  if (libSearch) {
    libSearch.addEventListener('input', (e) => {
      renderFilteredMyDecks(e.target.value);
      renderFilteredSavedDecks(e.target.value);
    });
  }
  const expSearch = document.getElementById('explore-search-input');
  if (expSearch) {
    expSearch.addEventListener('input', (e) => {
      renderFilteredPublicDecks(e.target.value);
    });
  }

  initGlobalSearchEvents();

  const initialRoute = getInitialRouteFromUrl();
  switchDashboardSubView(initialRoute.tab || 'home', false);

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
  };
}
