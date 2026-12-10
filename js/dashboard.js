import { supabaseClient as supabase, escapeHtml } from './config.js';
import { state } from './state.js';

// JSTの今日の日付 (YYYY-MM-DD) を返すヘルパー
function getTodayJST() {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

// 数値やnullが渡されても安全にエスケープするラッパー
function safeEscape(val) {
  if (val == null) return '';
  return escapeHtml(String(val));
}

function showScreen(screenId) {
  if (typeof window.showScreen === 'function') {
    window.showScreen(screenId);
    return;
  }
  document.querySelectorAll('[data-screen]').forEach((el) => {
    el.classList.toggle('hidden', el.dataset.screen !== screenId);
  });
}

async function resolveUserId() {
  if (state.currentUser?.id) return state.currentUser.id;
  const { data: authData } = await supabase.auth.getUser();
  if (authData?.user?.id) {
    state.currentUser = authData.user;
    return authData.user.id;
  }
  return null;
}

let currentDashboardSubview = 'home'; // 'home' | 'library' | 'stats' | 'calendar' | 'feedback'
let currentLibraryTab = 'sets';       // 'sets' | 'folders' | 'classes'
let currentSetFilter = 'mine';        // 'mine' | 'saved' | 'public'
let currentCalCatFilter = 'all';      // 'all' | 'exam' | 'mock_exam' | 'assignment' | 'personal'
let selectedCalendarDate = getTodayJST();
let currentCalMonthDate = new Date();

// 運営ピックアップキャッシュ
let cachedFeaturedItems = [];

// ==========================================
// 1. 画面（サブビュー）切り替え＆ドロワー制御
// ==========================================
export function switchDashboardSubview(subview, options = {}) {
  currentDashboardSubview = subview || 'home';

  const subviews = ['home', 'library', 'stats', 'calendar', 'feedback'];
  subviews.forEach((sv) => {
    const el = document.getElementById(`dash-subview-${sv}`);
    if (el) el.classList.toggle('hidden', sv !== currentDashboardSubview);
  });

  // ドロワー内のアクティブ表示を更新
  document.querySelectorAll('.nav-drawer-item').forEach((btn) => {
    const isActive = btn.dataset.navTarget === currentDashboardSubview;
    btn.classList.toggle('bg-indigo-50', isActive);
    btn.classList.toggle('text-indigo-700', isActive);
    btn.classList.toggle('font-extrabold', isActive);
    btn.classList.toggle('text-slate-600', !isActive);
    btn.classList.toggle('hover:bg-slate-100', !isActive);
  });

  if (currentDashboardSubview === 'library') {
    if (options.libTab) switchLibraryTab(options.libTab);
    if (options.setFilter) switchLibrarySetFilter(options.setFilter);
    renderLibraryView();
  } else if (currentDashboardSubview === 'stats') {
    renderStatsReportView();
  } else if (currentDashboardSubview === 'calendar') {
    renderCalendarView();
  } else if (currentDashboardSubview === 'feedback') {
    window.renderFeedbackView?.('sc-feedback-view-container');
  } else {
    renderHomeView();
  }
}

export function switchLibraryTab(tab) {
  currentLibraryTab = tab || 'sets';
  document.querySelectorAll('.lib-main-tab').forEach((btn) => {
    const active = btn.dataset.libTab === currentLibraryTab;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-indigo-700', active);
    btn.classList.toggle('shadow-2xs', active);
    btn.classList.toggle('font-extrabold', active);
    btn.classList.toggle('text-slate-600', !active);
  });
  document.querySelectorAll('.lib-pane').forEach((pane) => {
    pane.classList.toggle('hidden', pane.id !== `lib-pane-${currentLibraryTab}`);
  });
  renderLibraryView();
}

export function switchLibrarySetFilter(filter) {
  currentSetFilter = filter || 'mine';
  document.querySelectorAll('.lib-set-filter-btn').forEach((btn) => {
    const active = btn.dataset.setFilter === currentSetFilter;
    btn.classList.toggle('bg-indigo-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('font-extrabold', active);
    btn.classList.toggle('bg-slate-100', !active);
    btn.classList.toggle('text-slate-600', !active);
  });
  renderLibrarySets();
}

export function closeNavDrawer() {
  const panel = document.getElementById('nav-drawer-panel');
  const backdrop = document.getElementById('nav-drawer-backdrop');
  const notifPop = document.getElementById('notif-popover');
  if (panel) panel.classList.add('-translate-x-full');
  if (backdrop) backdrop.classList.add('hidden');
  if (notifPop) notifPop.classList.add('hidden');
}

export function openNavDrawer() {
  const panel = document.getElementById('nav-drawer-panel');
  const backdrop = document.getElementById('nav-drawer-backdrop');
  if (panel) panel.classList.remove('-translate-x-full');
  if (backdrop) backdrop.classList.remove('hidden');
}

// ==========================================
// 2. 個別データローダー（auth.js 等から呼ばれるエクスポート関数群）
// ==========================================
export async function loadDecks() {
  const uid = await resolveUserId();
  if (!uid) return [];
  const { data } = await supabase
    .from('decks')
    .select('*, cards(count)')
    .eq('user_id', uid)
    .order('updated_at', { ascending: false });
  state.myDecks = data || [];
  if (currentDashboardSubview === 'library' && currentLibraryTab === 'sets' && currentSetFilter === 'mine') {
    renderLibrarySets();
  }
  return state.myDecks;
}

export async function loadSavedDecks() {
  const uid = await resolveUserId();
  if (!uid) return [];
  const { data: savedRows } = await supabase
    .from('saved_decks')
    .select('deck_id, created_at, decks(*, cards(count))')
    .eq('user_id', uid);
  state.savedDecks = (savedRows || []).map((r) => r.decks).filter(Boolean);
  if (currentDashboardSubview === 'library' && currentLibraryTab === 'sets' && currentSetFilter === 'saved') {
    renderLibrarySets();
  }
  return state.savedDecks;
}

export async function loadPublicDecks() {
  const { data: publicDecks } = await supabase
    .from('decks')
    .select('*, cards(count)')
    .eq('visibility', 'public')
    .order('updated_at', { ascending: false })
    .limit(100);
  state.publicDecks = publicDecks || [];

  // 運営ピックアップも同時に取得・補完
  const { data: featuredRows } = await supabase
    .from('featured_contents')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  cachedFeaturedItems = await hydrateFeaturedItems(
    featuredRows || [],
    state.myDecks || [],
    state.savedDecks || [],
    state.publicDecks,
    state.myFolders || []
  );
  state.featuredItems = cachedFeaturedItems;

  if (currentDashboardSubview === 'home') {
    renderHomeFeaturedSection();
  } else if (currentDashboardSubview === 'library' && currentLibraryTab === 'sets' && currentSetFilter === 'public') {
    renderLibrarySets();
  }
  return state.publicDecks;
}

export async function loadLearningStats() {
  const uid = await resolveUserId();
  if (!uid) return [];
  const { data: logs } = await supabase
    .from('study_logs')
    .select('*')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .limit(1000);
  state.studyLogs = logs || [];

  // カレンダー予定もあわせて最新化
  const classes = state.myClasses || [];
  const classIds = classes.map((c) => c.id).filter(Boolean);
  let evQuery = supabase
    .from('calendar_events')
    .select('*')
    .order('start_date', { ascending: true });

  if (classIds.length > 0) {
    evQuery = evQuery.or(`user_id.eq.${uid},visibility.eq.public,class_id.in.(${classIds.join(',')})`);
  } else {
    evQuery = evQuery.or(`user_id.eq.${uid},visibility.eq.public`);
  }
  const { data: calEvents } = await evQuery;
  state.calendarEvents = calEvents || [];

  return state.studyLogs;
}

export async function renderHomeCompactSummaries(logsOverride) {
  if (Array.isArray(logsOverride)) {
    state.studyLogs = logsOverride;
  }
  renderHomeView();
  if (currentDashboardSubview === 'stats') {
    renderStatsReportView();
  } else if (currentDashboardSubview === 'calendar') {
    renderCalendarView();
  }
}

export async function loadDashboardData() {
  const uid = await resolveUserId();
  if (!uid) return;

  try {
    const safeLogs = await loadLearningStats();
    await Promise.all([
      loadDecks(),
      loadSavedDecks(),
      loadPublicDecks(),
      (async () => {
        const { data: folders } = await supabase
          .from('folders')
          .select('*, folder_decks(deck_id)')
          .eq('user_id', uid)
          .order('updated_at', { ascending: false });
        state.myFolders = folders || [];
      })(),
      (async () => {
        const { data: memberRows } = await supabase
          .from('class_members')
          .select('class_id, classes(*)')
          .eq('user_id', uid);
        state.myClasses = (memberRows || []).map((r) => r.classes).filter(Boolean);
      })(),
    ]);

    await renderHomeCompactSummaries(safeLogs);
    switchDashboardSubview(currentDashboardSubview);
  } catch (err) {
    console.error('loadDashboardData error:', err);
  }
}

// 運営ピックアップの実体データ（タイトル・説明・カード数など）を補完する
async function hydrateFeaturedItems(rows, myDecks, savedDecks, publicDecks, myFolders) {
  if (!rows || rows.length === 0) return [];

  const allKnownDecks = new Map();
  [...myDecks, ...savedDecks, ...publicDecks].forEach((d) => {
    if (d && d.id) allKnownDecks.set(d.id, d);
  });

  const missingDeckIds = rows
    .filter((r) => r.target_type === 'deck' && !allKnownDecks.has(r.target_id))
    .map((r) => r.target_id);

  if (missingDeckIds.length > 0) {
    const { data: extraDecks } = await supabase
      .from('decks')
      .select('*, cards(count)')
      .in('id', missingDeckIds);
    (extraDecks || []).forEach((d) => allKnownDecks.set(d.id, d));
  }

  const allKnownFolders = new Map();
  myFolders.forEach((f) => {
    if (f && f.id) allKnownFolders.set(f.id, f);
  });

  const missingFolderIds = rows
    .filter((r) => r.target_type === 'folder' && !allKnownFolders.has(r.target_id))
    .map((r) => r.target_id);

  if (missingFolderIds.length > 0) {
    const { data: extraFolders } = await supabase
      .from('folders')
      .select('*, folder_decks(deck_id)')
      .in('id', missingFolderIds);
    (extraFolders || []).forEach((f) => allKnownFolders.set(f.id, f));
  }

  // 作成者名を取得
  const userIds = new Set();
  rows.forEach((r) => {
    const d = allKnownDecks.get(r.target_id);
    const f = allKnownFolders.get(r.target_id);
    if (d?.user_id) userIds.add(d.user_id);
    if (f?.user_id) userIds.add(f.user_id);
  });

  const profileMap = new Map();
  if (userIds.size > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_emoji')
      .in('id', Array.from(userIds));
    (profs || []).forEach((p) => profileMap.set(p.id, p));
  }

  return rows
    .map((r) => {
      if (r.target_type === 'deck') {
        const deck = allKnownDecks.get(r.target_id);
        if (!deck) return null;
        return {
          ...r,
          item: deck,
          creator: profileMap.get(deck.user_id) || null,
        };
      }
      if (r.target_type === 'folder') {
        const folder = allKnownFolders.get(r.target_id);
        if (!folder) return null;
        return {
          ...r,
          item: folder,
          creator: profileMap.get(folder.user_id) || null,
        };
      }
      return null;
    })
    .filter(Boolean);
}

// ==========================================
// 3. 🏠 ホーム画面の描画（運営ピックアップ含む）
// ==========================================
export function renderHomeView() {
  renderHomeCountdown();
  renderHomeMotivationStats();
  renderHomeFeaturedSection();
  renderHomeRecentContents();
  renderHomeClasses();
}

function renderHomeCountdown() {
  const events = state.calendarEvents || [];
  const today = getTodayJST();
  const upcoming = events
    .filter((e) => (e.end_date || e.start_date) >= today)
    .sort((a, b) => {
      if (Boolean(a.pin_home) !== Boolean(b.pin_home)) return a.pin_home ? -1 : 1;
      return (a.start_date || '').localeCompare(b.start_date || '');
    });

  const titleEl = document.getElementById('home-countdown-title');
  const dateEl = document.getElementById('home-countdown-date');
  const badgeEl = document.getElementById('home-countdown-badge');
  const daysEl = document.getElementById('home-countdown-days');
  const prefixEl = document.getElementById('home-countdown-prefix');
  const unitEl = document.getElementById('home-countdown-unit');

  if (!titleEl || !daysEl) return;

  if (upcoming.length === 0) {
    titleEl.textContent = '次のテスト・予定を登録しよう';
    if (dateEl) dateEl.textContent = 'タップしてカレンダーを開く';
    if (badgeEl) badgeEl.textContent = '📅 カレンダー予定';
    if (prefixEl) prefixEl.textContent = 'あと';
    daysEl.textContent = '--';
    if (unitEl) unitEl.textContent = '日';
    return;
  }

  const target = upcoming[0];
  const targetDate = new Date(`${target.start_date}T00:00:00+09:00`);
  const todayDate = new Date(`${today}T00:00:00+09:00`);
  const diffDays = Math.round((targetDate - todayDate) / (1000 * 60 * 60 * 24));

  titleEl.textContent = target.title || '予定';
  if (dateEl) dateEl.textContent = target.start_date.replace(/-/g, '/');
  if (badgeEl) {
    badgeEl.textContent = target.pin_home ? '📌 固定中の予定' : '📅 直近の予定';
  }

  if (diffDays <= 0) {
    if (prefixEl) prefixEl.textContent = '';
    daysEl.textContent = '当日';
    if (unitEl) unitEl.textContent = '！';
  } else {
    if (prefixEl) prefixEl.textContent = 'あと';
    daysEl.textContent = String(diffDays);
    if (unitEl) unitEl.textContent = '日';
  }
}

function renderHomeMotivationStats() {
  const logs = state.studyLogs || [];
  const today = getTodayJST();
  const dailyGoal = Number(state.userProfile?.daily_goal || 20);

  // 今日の回答数
  const todayLogs = logs.filter((l) => (l.created_at || '').slice(0, 10) === today);
  const todayCount = todayLogs.length;
  const pct = Math.min(100, Math.round((todayCount / Math.max(1, dailyGoal)) * 100));

  const goalTextEl = document.getElementById('home-daily-goal-text');
  const goalSubEl = document.getElementById('home-daily-goal-sub');
  const goalBarEl = document.getElementById('home-daily-goal-bar');
  const goalRingEl = document.getElementById('home-daily-goal-ring');
  const goalPctEl = document.getElementById('home-daily-goal-pct');

  if (goalTextEl) goalTextEl.textContent = `${todayCount} / ${dailyGoal}問`;
  if (goalSubEl) {
    const rem = Math.max(0, dailyGoal - todayCount);
    goalSubEl.textContent = rem === 0 ? '🎉 今日の目標達成おめでとう！' : `あと ${rem}問 で目標達成！`;
  }
  if (goalBarEl) goalBarEl.style.width = `${pct}%`;
  if (goalPctEl) goalPctEl.textContent = `${pct}%`;
  if (goalRingEl) {
    const circumference = 201.06;
    goalRingEl.style.strokeDashoffset = String(circumference - (circumference * pct) / 100);
  }

  // 累計・正答率
  const totalLogsEl = document.getElementById('home-total-logs');
  const accEl = document.getElementById('home-accuracy');
  if (totalLogsEl) totalLogsEl.textContent = String(logs.length);
  if (accEl) {
    if (logs.length === 0) {
      accEl.textContent = '--%';
    } else {
      const correct = logs.filter((l) => l.is_correct).length;
      accEl.textContent = `${Math.round((correct / logs.length) * 100)}%`;
    }
  }

  // 連続学習日数 & 直近7日間ドット
  const dateSet = new Set(logs.map((l) => (l.created_at || '').slice(0, 10)));
  let streak = 0;
  const cursor = new Date(`${today}T00:00:00+09:00`);
  if (!dateSet.has(today)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const ds = cursor.toISOString().slice(0, 10);
    if (dateSet.has(ds)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  const streakEl = document.getElementById('home-streak-days');
  const streakBadgeEl = document.getElementById('home-streak-badge');
  if (streakEl) streakEl.textContent = String(streak);
  if (streakBadgeEl) {
    streakBadgeEl.textContent = streak >= 7 ? '🔥 絶好調！' : streak >= 3 ? '⚡ 継続中' : '🌱 スタート';
  }

  const weekDotsEl = document.getElementById('home-week-dots');
  if (weekDotsEl) {
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    const dotsHtml = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(`${today}T00:00:00+09:00`);
      d.setDate(d.getDate() - i);
      const ds = d.toISOString().slice(0, 10);
      const done = dateSet.has(ds);
      dotsHtml.push(`
        <div class="flex flex-col items-center gap-1">
          <span class="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
            done
              ? 'bg-orange-500 text-white shadow-2xs'
              : 'bg-slate-100 text-slate-400 border border-slate-200/70'
          }">${done ? '✓' : dayNames[d.getDay()]}</span>
        </div>
      `);
    }
    weekDotsEl.innerHTML = dotsHtml.join('');
  }
}

// 🌟 ホーム画面「運営ピックアップ」セクション描画
function renderHomeFeaturedSection() {
  const section = document.getElementById('home-featured-decks-section');
  const listEl = document.getElementById('home-featured-decks-list');
  if (!section || !listEl) return;

  const items = cachedFeaturedItems || [];
  if (items.length === 0) {
    section.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  section.classList.remove('hidden');
  listEl.innerHTML = items.map((entry) => buildFeaturedCardHtml(entry)).join('');
}

function buildFeaturedCardHtml(entry) {
  const isDeck = entry.target_type === 'deck';
  const item = entry.item;
  const badgeText = safeEscape(entry.badge_label || '🌟 運営ピックアップ');
  const title = safeEscape(item.title || '無題');
  const subText = isDeck
    ? safeEscape(item.textbook_name || 'おすすめ単語帳')
    : safeEscape(item.description || 'おすすめフォルダ');
  const countLabel = isDeck
    ? `${item.cards?.[0]?.count ?? 0}枚`
    : `${item.folder_decks?.length ?? 0}セット`;
  const rawName = entry.creator?.display_name || entry.creator?.username;
  const creatorName = rawName ? safeEscape(rawName) : '公式・運営';
  const creatorEmoji = entry.creator?.avatar_emoji || '🦉';
  const actionAttr = isDeck
    ? `data-open-deck-id="${safeEscape(item.id)}"`
    : `data-open-folder-id="${safeEscape(item.id)}"`;

  return `
    <div ${actionAttr} role="button" tabindex="0"
      class="bg-white hover:bg-amber-50/40 rounded-2xl border-2 border-amber-300/80 hover:border-amber-400 p-4 shadow-2xs hover:shadow-md cursor-pointer transition flex flex-col justify-between gap-3 group">
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-white shadow-2xs truncate">
            ${badgeText}
          </span>
          <span class="text-[11px] font-extrabold text-slate-500 shrink-0">${isDeck ? '🃏' : '📁'} ${countLabel}</span>
        </div>
        <h3 class="text-sm font-extrabold text-slate-900 group-hover:text-indigo-700 line-clamp-2 leading-snug">
          ${title}
        </h3>
        <p class="text-[11px] text-slate-500 truncate">${subText}</p>
      </div>
      <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
        <span class="truncate">${creatorEmoji} ${creatorName}</span>
        <span class="font-extrabold text-indigo-600 group-hover:translate-x-0.5 transition-transform shrink-0">開く →</span>
      </div>
    </div>
  `;
}

function renderHomeRecentContents() {
  const container = document.getElementById('home-recent-contents-list');
  if (!container) return;

  const decks = [...(state.myDecks || []), ...(state.savedDecks || [])];
  const uniqueDecks = Array.from(new Map(decks.map((d) => [d.id, d])).values());
  const folders = state.myFolders || [];

  const merged = [
    ...uniqueDecks.map((d) => ({ type: 'deck', updatedAt: d.updated_at || d.created_at || '', data: d })),
    ...folders.map((f) => ({ type: 'folder', updatedAt: f.updated_at || f.created_at || '', data: f })),
  ]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 8);

  if (merged.length === 0) {
    container.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
        まだ単語帳やフォルダがありません。右上の「＋」ボタンから最初のセットを作成してみましょう！
      </div>
    `;
    return;
  }

  container.innerHTML = merged
    .map((entry) => {
      if (entry.type === 'folder') {
        const f = entry.data;
        const cnt = f.folder_decks?.length ?? 0;
        return `
          <div data-open-folder-id="${safeEscape(f.id)}" role="button" tabindex="0"
            class="bg-white hover:bg-amber-50/40 rounded-2xl border border-slate-200/90 hover:border-amber-300 p-4 shadow-2xs cursor-pointer transition flex flex-col justify-between gap-2.5">
            <div class="space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-100 text-amber-800">📁 フォルダ</span>
                <span class="text-[11px] font-bold text-slate-400">${cnt}セット</span>
              </div>
              <h3 class="text-sm font-extrabold text-slate-900 line-clamp-1">${safeEscape(f.title || '無題のフォルダ')}</h3>
              <p class="text-[11px] text-slate-500 line-clamp-1">${safeEscape(f.description || 'セットまとめ')}</p>
            </div>
            <div class="text-[11px] font-bold text-amber-700 text-right">開く →</div>
          </div>
        `;
      }
      const d = entry.data;
      const cardCount = d.cards?.[0]?.count ?? 0;
      return `
        <div data-open-deck-id="${safeEscape(d.id)}" role="button" tabindex="0"
          class="bg-white hover:bg-indigo-50/40 rounded-2xl border border-slate-200/90 hover:border-indigo-300 p-4 shadow-2xs cursor-pointer transition flex flex-col justify-between gap-2.5">
          <div class="space-y-1">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-extrabold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">🃏 セット</span>
              <span class="text-[11px] font-bold text-slate-400">${cardCount}枚</span>
            </div>
            <h3 class="text-sm font-extrabold text-slate-900 line-clamp-1">${safeEscape(d.title || '無題のセット')}</h3>
            <p class="text-[11px] text-slate-500 line-clamp-1">${safeEscape(d.textbook_name || 'マイ単語帳')}</p>
          </div>
          <div class="text-[11px] font-bold text-indigo-600 text-right">学習する →</div>
        </div>
      `;
    })
    .join('');
}

function renderHomeClasses() {
  const container = document.getElementById('home-classes-list');
  if (!container) return;

  const classes = (state.myClasses || []).slice(0, 4);
  if (classes.length === 0) {
    container.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
        参加中のクラスはまだありません。ライブラリからクラスを作成・参加できます。
      </div>
    `;
    return;
  }

  container.innerHTML = classes
    .map(
      (c) => `
      <div data-open-class-id="${safeEscape(c.id)}" role="button" tabindex="0"
        class="bg-white hover:bg-indigo-50/40 rounded-2xl border border-slate-200/90 hover:border-indigo-300 p-4 shadow-2xs cursor-pointer transition flex items-center justify-between gap-3">
        <div class="min-w-0">
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded bg-indigo-100 text-indigo-700">🏫 クラス</span>
          <h3 class="text-sm font-extrabold text-slate-900 truncate mt-1">${safeEscape(c.name || 'クラス')}</h3>
          <p class="text-[11px] text-slate-500 truncate">${safeEscape(c.description || '共有クラス')}</p>
        </div>
        <span class="text-xs font-extrabold text-indigo-600 shrink-0">開く →</span>
      </div>
    `
    )
    .join('');
}

// ==========================================
// 4. 📚 統合ライブラリの描画（全体公開タブのピックアップ強調含む）
// ==========================================
export function renderLibraryView() {
  if (currentLibraryTab === 'sets') {
    renderLibrarySets();
  } else if (currentLibraryTab === 'folders') {
    renderLibraryFolders();
  } else if (currentLibraryTab === 'classes') {
    renderLibraryClasses();
  }
}

export function renderLibrarySets() {
  const grid = document.getElementById('library-sets-grid');
  if (!grid) return;

  const query = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();
  const sortMode = document.getElementById('lib-sets-sort')?.value || 'last_studied';

  let list = [];
  if (currentSetFilter === 'mine') {
    list = [...(state.myDecks || [])];
  } else if (currentSetFilter === 'saved') {
    list = [...(state.savedDecks || [])];
  } else {
    list = [...(state.publicDecks || [])];
  }

  // ピックアップ対象IDマップを作成（順番とラベルを保持）
  const featuredDeckMap = new Map();
  (cachedFeaturedItems || []).forEach((f, idx) => {
    if (f.target_type === 'deck' && f.item?.id) {
      featuredDeckMap.set(f.item.id, {
        order: idx,
        label: f.badge_label || '🌟 運営ピックアップ',
      });
      if (currentSetFilter === 'public' && !list.some((d) => d.id === f.item.id)) {
        list.unshift(f.item);
      }
    }
  });

  if (query) {
    list = list.filter(
      (d) =>
        (d.title || '').toLowerCase().includes(query) ||
        (d.textbook_name || '').toLowerCase().includes(query)
    );
  }

  // 最終学習日時マップ
  const lastStudiedMap = new Map();
  (state.studyLogs || []).forEach((l) => {
    if (l.deck_id && !lastStudiedMap.has(l.deck_id)) {
      lastStudiedMap.set(l.deck_id, l.created_at || '');
    }
  });

  list.sort((a, b) => {
    // 全体公開タブでは「運営ピックアップ」を最上部に優先固定
    if (currentSetFilter === 'public') {
      const fa = featuredDeckMap.get(a.id);
      const fb = featuredDeckMap.get(b.id);
      if (fa && !fb) return -1;
      if (!fa && fb) return 1;
      if (fa && fb) return fa.order - fb.order;
    }

    if (sortMode === 'name') {
      return (a.title || '').localeCompare(b.title || '', 'ja');
    }
    if (sortMode === 'last_studied') {
      const la = lastStudiedMap.get(a.id) || '';
      const lb = lastStudiedMap.get(b.id) || '';
      if (la !== lb) return lb.localeCompare(la);
    }
    return (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || '');
  });

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
        該当する単語帳セットが見つかりませんでした。
      </div>
    `;
    return;
  }

  grid.innerHTML = list
    .map((d) => {
      const cardCount = d.cards?.[0]?.count ?? 0;
      const featuredInfo = featuredDeckMap.get(d.id);
      const isFeaturedPublic = currentSetFilter === 'public' && Boolean(featuredInfo);

      const borderClass = isFeaturedPublic
        ? 'border-2 border-amber-300 bg-gradient-to-br from-amber-50/60 via-white to-white hover:border-amber-400'
        : 'border border-slate-200/90 bg-white hover:border-indigo-300';

      const badgeHtml = isFeaturedPublic
        ? `<span class="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-white shadow-2xs">${safeEscape(featuredInfo.label)}</span>`
        : d.visibility === 'public'
        ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">🌐 全体公開</span>`
        : d.visibility === 'link'
        ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-50 text-sky-700">🔗 リンク共有</span>`
        : `<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600">🔒 非公開</span>`;

      return `
        <div data-open-deck-id="${safeEscape(d.id)}" role="button" tabindex="0"
          class="${borderClass} rounded-2xl p-5 shadow-2xs hover:shadow-md cursor-pointer transition flex flex-col justify-between gap-3">
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              ${badgeHtml}
              <span class="text-xs font-extrabold text-slate-500">🃏 ${cardCount}枚</span>
            </div>
            <h3 class="text-base font-extrabold text-slate-900 line-clamp-1">${safeEscape(d.title || '無題のセット')}</h3>
            <p class="text-xs text-slate-500 line-clamp-1">${safeEscape(d.textbook_name || 'カテゴリ未設定')}</p>
          </div>
          <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span class="text-slate-400 font-semibold">${(d.updated_at || d.created_at || '').slice(0, 10)}</span>
            <span class="font-extrabold text-indigo-600">セットを開く →</span>
          </div>
        </div>
      `;
    })
    .join('');
}

export function renderLibraryFolders() {
  const listEl = document.getElementById('folders-list');
  if (!listEl) return;

  const query = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();
  const sortMode = document.getElementById('lib-folders-sort')?.value || 'recent';

  let folders = [...(state.myFolders || [])];
  if (query) {
    folders = folders.filter(
      (f) =>
        (f.title || '').toLowerCase().includes(query) ||
        (f.description || '').toLowerCase().includes(query)
    );
  }

  folders.sort((a, b) => {
    if (sortMode === 'name') return (a.title || '').localeCompare(b.title || '', 'ja');
    return (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || '');
  });

  if (folders.length === 0) {
    listEl.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
        フォルダがまだありません。上のフォームから作成できます。
      </div>
    `;
    return;
  }

  listEl.innerHTML = folders
    .map(
      (f) => `
      <div data-open-folder-id="${safeEscape(f.id)}" role="button" tabindex="0"
        class="bg-white hover:bg-amber-50/40 rounded-2xl border border-slate-200/90 hover:border-amber-300 p-5 shadow-2xs cursor-pointer transition flex flex-col justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold px-2.5 py-0.5 rounded bg-amber-100 text-amber-800">📁 フォルダ</span>
            <span class="text-xs font-bold text-slate-500">${f.folder_decks?.length ?? 0}セット</span>
          </div>
          <h3 class="text-base font-extrabold text-slate-900 line-clamp-1">${safeEscape(f.title || '無題のフォルダ')}</h3>
          <p class="text-xs text-slate-500 line-clamp-1">${safeEscape(f.description || '説明なし')}</p>
        </div>
        <div class="text-xs font-extrabold text-amber-700 text-right">フォルダを開く →</div>
      </div>
    `
    )
    .join('');
}

export function renderLibraryClasses() {
  const listEl = document.getElementById('classes-list');
  if (!listEl) return;

  const query = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();
  const sortMode = document.getElementById('lib-classes-sort')?.value || 'recent';

  let classes = [...(state.myClasses || [])];
  if (query) {
    classes = classes.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(query) ||
        (c.description || '').toLowerCase().includes(query)
    );
  }

  classes.sort((a, b) => {
    if (sortMode === 'name') return (a.name || '').localeCompare(b.name || '', 'ja');
    return (b.created_at || '').localeCompare(a.created_at || '');
  });

  if (classes.length === 0) {
    listEl.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
        参加中のクラスがまだありません。上のフォームから作成または招待コードで参加できます。
      </div>
    `;
    return;
  }

  listEl.innerHTML = classes
    .map(
      (c) => `
      <div data-open-class-id="${safeEscape(c.id)}" role="button" tabindex="0"
        class="bg-white hover:bg-indigo-50/40 rounded-2xl border border-slate-200/90 hover:border-indigo-300 p-5 shadow-2xs cursor-pointer transition flex flex-col justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold px-2.5 py-0.5 rounded bg-indigo-100 text-indigo-700">🏫 クラス</span>
            <code class="text-[11px] font-mono font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">${safeEscape(c.invite_code || '')}</code>
          </div>
          <h3 class="text-base font-extrabold text-slate-900 line-clamp-1">${safeEscape(c.name || 'クラス')}</h3>
          <p class="text-xs text-slate-500 line-clamp-1">${safeEscape(c.description || '説明なし')}</p>
        </div>
        <div class="text-xs font-extrabold text-indigo-600 text-right">クラスを開く →</div>
      </div>
    `
    )
    .join('');
}

// ==========================================
// 5. 📊 学習レポートの描画
// ==========================================
export function renderStatsReportView() {
  const logs = state.studyLogs || [];
  const myDecks = state.myDecks || [];
  const today = getTodayJST();
  const dailyGoal = Number(state.userProfile?.daily_goal || 20);

  const todayCount = logs.filter((l) => (l.created_at || '').slice(0, 10) === today).length;
  const pct = Math.min(100, Math.round((todayCount / Math.max(1, dailyGoal)) * 100));

  const goalLabel = document.getElementById('stats-daily-goal-label');
  const goalBar = document.getElementById('stats-daily-goal-bar');
  if (goalLabel) goalLabel.textContent = `${todayCount} / ${dailyGoal}問 (${pct}%)`;
  if (goalBar) goalBar.style.width = `${pct}%`;

  const createdEl = document.getElementById('stat-created-decks');
  const studiedEl = document.getElementById('stat-studied-decks');
  const totalEl = document.getElementById('stat-total-logs');
  const accEl = document.getElementById('stat-overall-accuracy');

  if (createdEl) createdEl.textContent = String(myDecks.length);
  if (studiedEl) studiedEl.textContent = String(new Set(logs.map((l) => l.deck_id).filter(Boolean)).size);
  if (totalEl) totalEl.textContent = String(logs.length);
  if (accEl) {
    if (logs.length === 0) {
      accEl.textContent = '正答率 --%';
    } else {
      const ok = logs.filter((l) => l.is_correct).length;
      accEl.textContent = `正答率 ${Math.round((ok / logs.length) * 100)}%`;
    }
  }

  // 連続日数
  const dateSet = new Set(logs.map((l) => (l.created_at || '').slice(0, 10)));
  let streak = 0;
  const cursor = new Date(`${today}T00:00:00+09:00`);
  if (!dateSet.has(today)) cursor.setDate(cursor.getDate() - 1);
  while (dateSet.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const streakDaysEl = document.getElementById('stat-streak-days');
  const streakWeeksEl = document.getElementById('stat-streak-weeks');
  const streakBadgeEl = document.getElementById('streak-status-badge');
  if (streakDaysEl) streakDaysEl.textContent = String(streak);
  if (streakWeeksEl) streakWeeksEl.textContent = `（${Math.floor(streak / 7)}週連続）`;
  if (streakBadgeEl) streakBadgeEl.textContent = streak > 0 ? `🔥 ${streak}日連続学習中` : '🌱 今日から始めよう';

  // 直近14日間グラフ
  const chart14El = document.getElementById('stats-14days-chart');
  if (chart14El) {
    const counts = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(`${today}T00:00:00+09:00`);
      d.setDate(d.getDate() - i);
      const ds = d.toISOString().slice(0, 10);
      const c = logs.filter((l) => (l.created_at || '').slice(0, 10) === ds).length;
      counts.push({ ds, c });
    }
    const maxC = Math.max(1, ...counts.map((x) => x.c));
    const sum14 = counts.reduce((s, x) => s + x.c, 0);
    const total14El = document.getElementById('stats-14days-total');
    const avg14El = document.getElementById('stats-14days-avg');
    if (total14El) total14El.textContent = `14日間合計: ${sum14}問`;
    if (avg14El) avg14El.textContent = `1日平均: ${Math.round(sum14 / 14)}問`;

    chart14El.innerHTML = counts
      .map((x) => {
        const h = Math.max(6, Math.round((x.c / maxC) * 100));
        return `
          <div class="flex flex-col items-center justify-end h-full gap-1" title="${x.ds}: ${x.c}問">
            <div class="w-full rounded-t bg-indigo-500 hover:bg-indigo-600 transition-all" style="height:${h}%"></div>
            <span class="text-[9px] text-slate-400 font-bold">${x.ds.slice(8)}</span>
          </div>
        `;
      })
      .join('');
  }
}

// ==========================================
// 6. 📅 カレンダーの描画
// ==========================================
export function renderCalendarView() {
  const year = currentCalMonthDate.getFullYear();
  const month = currentCalMonthDate.getMonth();
  const labelEl = document.getElementById('calendar-month-label');
  if (labelEl) labelEl.textContent = `${year}年 ${month + 1}月`;

  const gridEl = document.getElementById('calendar-days-grid');
  if (!gridEl) return;

  const events = (state.calendarEvents || []).filter((e) =>
    currentCalCatFilter === 'all' ? true : e.category === currentCalCatFilter
  );

  const firstDay = new Date(year, month, 1);
  const startDow = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = getTodayJST();

  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, ds });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  gridEl.innerHTML = weeks
    .map(
      (week) => `
      <div class="grid grid-cols-7 divide-x divide-slate-100">
        ${week
          .map((cell) => {
            if (!cell) return `<div class="min-h-[76px] bg-slate-50/40"></div>`;
            const dayEvents = events.filter(
              (e) => e.start_date <= cell.ds && (e.end_date || e.start_date) >= cell.ds
            );
            const isSelected = cell.ds === selectedCalendarDate;
            const isToday = cell.ds === today;
            return `
              <div data-select-cal-date="${cell.ds}" role="button" tabindex="0"
                class="min-h-[76px] p-1.5 cursor-pointer transition ${
                  isSelected ? 'bg-indigo-50/80 ring-2 ring-inset ring-indigo-500' : 'hover:bg-slate-50'
                }">
                <div class="flex items-center justify-between mb-1">
                  <span class="text-xs font-extrabold px-1.5 py-0.5 rounded-full ${
                    isToday ? 'bg-indigo-600 text-white' : 'text-slate-700'
                  }">${cell.day}</span>
                </div>
                <div class="space-y-0.5">
                  ${dayEvents
                    .slice(0, 2)
                    .map(
                      (ev) =>
                        `<div class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 truncate">${safeEscape(
                          ev.title
                        )}</div>`
                    )
                    .join('')}
                  ${
                    dayEvents.length > 2
                      ? `<div class="text-[9px] font-bold text-slate-400 pl-1">+${dayEvents.length - 2}件</div>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `
    )
    .join('');

  renderSelectedCalendarEvents();
}

function renderSelectedCalendarEvents() {
  const labelEl = document.getElementById('calendar-selected-date-label');
  const listEl = document.getElementById('calendar-selected-events-list');
  if (labelEl) labelEl.textContent = `${selectedCalendarDate.replace(/-/g, '/')} の予定`;
  if (!listEl) return;

  const dayEvents = (state.calendarEvents || []).filter(
    (e) => e.start_date <= selectedCalendarDate && (e.end_date || e.start_date) >= selectedCalendarDate
  );

  if (dayEvents.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-slate-400 py-3 text-center">この日の予定はありません。</p>`;
    return;
  }

  listEl.innerHTML = dayEvents
    .map(
      (ev) => `
      <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
        <div>
          <p class="text-sm font-extrabold text-slate-900">${safeEscape(ev.title)}</p>
          ${ev.description ? `<p class="text-xs text-slate-500 mt-0.5">${safeEscape(ev.description)}</p>` : ''}
        </div>
        ${
          ev.linked_deck_id
            ? `<button type="button" data-open-deck-id="${safeEscape(
                ev.linked_deck_id
              )}" class="text-xs font-extrabold px-3 py-1.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 shrink-0">対策セットを開く →</button>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

// ==========================================
// 7. イベントリスナーの初期化
// ==========================================
export function initDashboardEvents() {
  // ドロワー開閉
  document.getElementById('open-nav-drawer-btn')?.addEventListener('click', openNavDrawer);
  document.getElementById('close-nav-drawer-btn')?.addEventListener('click', closeNavDrawer);
  document.getElementById('nav-drawer-backdrop')?.addEventListener('click', closeNavDrawer);

  // ドロワー内ナビゲーション
  document.querySelectorAll('.nav-drawer-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.navTarget;
      closeNavDrawer();
      showScreen('dashboard');
      switchDashboardSubview(target);
    });
  });

  // フッター内ナビゲーション
  document.querySelectorAll('[data-footer-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.footerNav;
      showScreen('dashboard');
      switchDashboardSubview(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // ホーム内サブビュー誘導
  document.querySelectorAll('[data-go-subview]').forEach((el) => {
    el.addEventListener('click', () => {
      switchDashboardSubview(el.dataset.goSubview);
    });
  });

  // ホーム内ライブラリタブ誘導
  document.querySelectorAll('[data-go-library-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchDashboardSubview('library', { libTab: btn.dataset.goLibraryTab });
    });
  });

  // 🌟 ホームの運営ピックアップ右上「全体公開セットを見る →」
  document.getElementById('home-go-public-library-btn')?.addEventListener('click', () => {
    switchDashboardSubview('library', { libTab: 'sets', setFilter: 'public' });
  });

  // ライブラリメインタブ
  document.querySelectorAll('.lib-main-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchLibraryTab(btn.dataset.libTab));
  });

  // ライブラリセットフィルター
  document.querySelectorAll('.lib-set-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchLibrarySetFilter(btn.dataset.setFilter));
  });

  // ライブラリ検索・並び替え
  document.getElementById('library-search-input')?.addEventListener('input', renderLibraryView);
  document.getElementById('lib-sets-sort')?.addEventListener('change', renderLibrarySets);
  document.getElementById('lib-folders-sort')?.addEventListener('change', renderLibraryFolders);
  document.getElementById('lib-classes-sort')?.addEventListener('change', renderLibraryClasses);

  // カレンダー月移動・日付選択
  document.getElementById('cal-prev-month-btn')?.addEventListener('click', () => {
    currentCalMonthDate = new Date(currentCalMonthDate.getFullYear(), currentCalMonthDate.getMonth() - 1, 1);
    renderCalendarView();
  });
  document.getElementById('cal-next-month-btn')?.addEventListener('click', () => {
    currentCalMonthDate = new Date(currentCalMonthDate.getFullYear(), currentCalMonthDate.getMonth() + 1, 1);
    renderCalendarView();
  });
  document.getElementById('cal-today-btn')?.addEventListener('click', () => {
    currentCalMonthDate = new Date();
    selectedCalendarDate = getTodayJST();
    renderCalendarView();
  });

  document.querySelectorAll('.cal-cat-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCalCatFilter = btn.dataset.calCatFilter || 'all';
      renderCalendarView();
    });
  });

  // 動的生成カード（デッキ・フォルダ・クラス・カレンダー日付）のクリック委譲
  document.addEventListener('click', (e) => {
    const deckCard = e.target.closest('[data-open-deck-id]');
    if (deckCard) {
      const deckId = deckCard.dataset.openDeckId;
      if (deckId && typeof window.openDeckDetail === 'function') {
        window.openDeckDetail(deckId);
      }
      return;
    }

    const folderCard = e.target.closest('[data-open-folder-id]');
    if (folderCard) {
      const folderId = folderCard.dataset.openFolderId;
      if (folderId && typeof window.openFolderDetail === 'function') {
        window.openFolderDetail(folderId);
      }
      return;
    }

    const classCard = e.target.closest('[data-open-class-id]');
    if (classCard) {
      const classId = classCard.dataset.openClassId;
      if (classId && typeof window.openClassDetail === 'function') {
        window.openClassDetail(classId);
      }
      return;
    }

    const calCell = e.target.closest('[data-select-cal-date]');
    if (calCell) {
      selectedCalendarDate = calCell.dataset.selectCalDate;
      renderCalendarView();
    }
  });
}
