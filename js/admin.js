/**
 * js/admin.js
 * Stay Curious! 開発者専用管理コンソール ロジック
 * （フィードバック管理 ＋ フルスクリーンお知らせ配信 ＋ 運営ピックアップ ＋ サービス全体統計）
 */
const CANDIDATE_FILES = ['./auth.js', './supabaseClient.js', './config.js', './state.js', './utils.js'];

async function resolveSupabase() {
  if (window.supabaseClient) return window.supabaseClient;
  for (const path of CANDIDATE_FILES) {
    try {
      const mod = await import(path);
      const client = mod.supabase || mod.supabaseClient || mod.default;
      if (client && typeof client.from === 'function') {
        window.supabaseClient = client;
        return client;
      }
    } catch (_) {}
  }
  throw new Error('Supabaseクライアントの読み込みに失敗しました');
}

const CATEGORY_META = {
  report:  { label: '🚨 不適切通報',     badgeClass: 'bg-rose-100 text-rose-800 border-rose-200' },
  bug:     { label: '🐛 バグ・不具合',   badgeClass: 'bg-amber-100 text-amber-800 border-amber-200' },
  feature: { label: '💡 機能リクエスト', badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  other:   { label: '💬 その他・感想',   badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' }
};

const ANNOUNCEMENT_TEMPLATES = {
  newyear: {
    title: '🎍 Happy New Year! 新年のご挨拶',
    html: `<div class="bg-gradient-to-br from-rose-600 via-amber-500 to-yellow-400 text-white p-8 sm:p-10 text-center space-y-4">
  <div class="text-6xl animate-bounce">🎍🌅🐍</div>
  <p class="inline-block px-3 py-1 rounded-full bg-white/20 text-xs font-extrabold tracking-widest uppercase">
    HAPPY NEW YEAR!
  </p>
  <h2 class="text-3xl sm:text-4xl font-black tracking-tight drop-shadow-xs">
    あけましておめでとうございます！
  </h2>
  <p class="text-sm sm:text-base text-white/95 font-medium max-w-md mx-auto leading-relaxed">
    今年も Stay Curious! と一緒に、毎日の積み重ねで目標を達成しましょう！<br>
    新しい1年もあなたの学びを全力で応援します🦉✨
  </p>
</div>`
  },
  celebration: {
    title: '🎉 季節イベント・お祝いメッセージ',
    html: `<div class="bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-500 text-white p-8 sm:p-10 text-center space-y-4">
  <div class="text-6xl">🎉✨🎊</div>
  <h2 class="text-2xl sm:text-3xl font-black tracking-tight">
    いつも学習お疲れさまです！
  </h2>
  <p class="text-sm sm:text-base text-indigo-100 max-w-md mx-auto leading-relaxed">
    テスト期間や受験シーズンに向けて、今日解いた1問が必ず力になります。<br>
    まずは今日のノルマ達成を目指してスタートしよう！🔥
  </p>
</div>`
  },
  feature: {
    title: '🚀 新機能アップデートのお知らせ',
    html: `<div class="p-7 sm:p-9 space-y-5 text-left">
  <div class="flex items-center gap-3">
    <span class="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center text-2xl">🚀</span>
    <div>
      <span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-indigo-600 text-white">NEW UPDATE</span>
      <h2 class="text-xl sm:text-2xl font-black text-slate-900 mt-1">新機能がリリースされました！</h2>
    </div>
  </div>
  <p class="text-sm text-slate-600 leading-relaxed">
    いつも Stay Curious! をご利用いただきありがとうございます。より快適に学習を進められる新機能を追加しました！
  </p>
  <div class="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 text-xs text-slate-700">
    <p class="font-extrabold text-slate-900">✨ アップデート内容</p>
    <ul class="list-disc list-inside space-y-1">
      <li>運営イチオシの「🌟 ピックアップ単語帳」をライブラリでチェック可能に</li>
      <li>学習レポートのグラフと獲得バッジコレクションを大幅強化</li>
    </ul>
  </div>
</div>`
  },
  notice: {
    title: '📢 運営からのお知らせ',
    html: `<div class="p-8 text-center space-y-4">
  <div class="w-14 h-14 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center text-3xl mx-auto">🦉</div>
  <h2 class="text-2xl font-black text-slate-900">運営からのお知らせ</h2>
  <p class="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
    ここに伝えたいメッセージを入力してください。<br>
    Tailwind CSSのクラスを使って自由に装飾できます。
  </p>
</div>`
  }
};

let supabase = null;
let allFeedbacks = [];
let voteCounts = {};
let profilesMap = {};
let totalProfilesCount = 0;
let catFilter = 'all';
let statusFilter = 'unfinished';
let sortBy = 'newest';
let allAnnouncements = [];
let publicDecksList = [];

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

function sanitizeAnnouncementHtml(rawHtml) {
  if (window.DOMPurify) {
    return window.DOMPurify.sanitize(rawHtml || '', {
      ALLOWED_TAGS: ['div', 'span', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'img', 'hr'],
      ALLOWED_ATTR: ['class', 'href', 'target', 'rel', 'src', 'alt', 'style']
    });
  }
  return rawHtml || '';
}

function toLocalDatetimeInputValue(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getLocalDateStr(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ==========================================================================
// 1. 管理者権限チェック
// ==========================================================================
async function initAdminConsole() {
  const guardMsg = document.getElementById('admin-guard-msg');
  try {
    supabase = await resolveSupabase();
    const { data: authData } = await supabase.auth.getUser();
    const user = authData?.user;

    if (!user) {
      guardMsg.textContent = 'ログインが必要です。トップページへ移動します...';
      setTimeout(() => { window.location.href = './index.html'; }, 1200);
      return;
    }

    const { data: profile, error } = await supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', user.id)
      .single();

    if (error || !profile?.is_admin) {
      guardMsg.textContent = 'アクセス権限がありません。トップページへ戻ります...';
      setTimeout(() => { window.location.href = './index.html'; }, 1200);
      return;
    }

    document.getElementById('admin-guard-screen').classList.add('hidden');
    document.getElementById('admin-app').classList.remove('hidden');

    bindEvents();
    resetAnnouncementForm();
    await refreshEverything();
  } catch (err) {
    console.error(err);
    guardMsg.textContent = 'エラー: ' + err.message;
  }
}

async function refreshEverything() {
  await loadAllData();
  await Promise.all([
    loadAnnouncements(),
    loadPublicDecksForFeatured(),
    loadServiceAnalytics()
  ]);
}

function bindEvents() {
  document.getElementById('admin-refresh-btn').addEventListener('click', refreshEverything);

  // メインセクション切り替え（4タブ）
  document.querySelectorAll('.admin-main-section-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.adminSection;
      document.querySelectorAll('.admin-main-section-tab').forEach((b) => {
        const active = b.dataset.adminSection === target;
        b.className = active
          ? 'admin-main-section-tab py-2.5 px-3 rounded-xl text-xs font-extrabold bg-slate-900 text-white transition'
          : 'admin-main-section-tab py-2.5 px-3 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition';
      });
      ['feedback', 'announcements', 'featured', 'analytics'].forEach((sec) => {
        document.getElementById(`admin-pane-${sec}`)?.classList.toggle('hidden', sec !== target);
      });
    });
  });

  // フィードバックフィルター
  document.querySelectorAll('.admin-cat-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      catFilter = btn.dataset.catFilter;
      document.querySelectorAll('.admin-cat-tab').forEach((b) => {
        const active = b.dataset.catFilter === catFilter;
        b.className = active
          ? 'admin-cat-tab px-3 py-1.5 rounded-xl text-xs font-extrabold bg-slate-900 text-white'
          : 'admin-cat-tab px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200';
      });
      renderList();
    });
  });

  document.getElementById('admin-status-filter').addEventListener('change', (e) => {
    statusFilter = e.target.value;
    renderList();
  });

  document.getElementById('admin-sort-select').addEventListener('change', (e) => {
    sortBy = e.target.value;
    renderList();
  });

  // お知らせスタジオ
  document.querySelectorAll('.ann-tpl-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = ANNOUNCEMENT_TEMPLATES[btn.dataset.annTpl];
      if (!tpl) return;
      const titleInput = document.getElementById('ann-title-input');
      if (!titleInput.value.trim()) titleInput.value = tpl.title;
      document.getElementById('ann-html-input').value = tpl.html;
      updateAnnouncementLivePreview();
    });
  });

  document.getElementById('ann-html-input').addEventListener('input', updateAnnouncementLivePreview);

  document.getElementById('ann-fullscreen-test-btn').addEventListener('click', () => {
    const rawHtml = document.getElementById('ann-html-input').value;
    document.getElementById('admin-ann-test-body').innerHTML = sanitizeAnnouncementHtml(rawHtml);
    document.getElementById('admin-ann-test-modal').classList.remove('hidden');
  });
  document.getElementById('close-admin-ann-test-btn').addEventListener('click', () => {
    document.getElementById('admin-ann-test-modal').classList.add('hidden');
  });

  document.getElementById('ann-reset-form-btn').addEventListener('click', resetAnnouncementForm);
  document.getElementById('ann-save-btn').addEventListener('click', saveAnnouncement);

  // ピックアップ管理検索
  document.getElementById('admin-featured-search-input')?.addEventListener('input', renderFeaturedManager);
}

// ==========================================================================
// 2. 🌟 運営ピックアップ単語帳管理
// ==========================================================================
async function loadPublicDecksForFeatured() {
  const { data, error } = await supabase
    .from('decks')
    .select('id, title, textbook_name, user_id, visibility, is_featured, featured_order, created_at')
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    console.warn('ピックアップ単語帳の取得エラー:', error.message);
    return;
  }
  publicDecksList = data || [];
  renderFeaturedManager();
}

function renderFeaturedManager() {
  const activeListEl = document.getElementById('admin-featured-active-list');
  const catalogEl = document.getElementById('admin-public-decks-catalog');
  const badgeEl = document.getElementById('featured-count-badge');
  if (!activeListEl || !catalogEl) return;

  const featuredDecks = publicDecksList
    .filter((d) => d.is_featured)
    .sort((a, b) => (b.featured_order || 0) - (a.featured_order || 0));

  if (badgeEl) badgeEl.textContent = featuredDecks.length;

  if (featuredDecks.length === 0) {
    activeListEl.innerHTML = `<p class="col-span-full text-xs text-amber-800/80 bg-white/80 p-3.5 rounded-xl border border-amber-200/70">現在ピックアップ指定されている単語帳はありません。下の一覧から「🌟 ピックアップON」を押して追加できます。</p>`;
  } else {
    activeListEl.innerHTML = featuredDecks.map((d) => {
      const author = profilesMap[d.user_id] || 'ユーザー';
      return `
        <div class="bg-white p-3.5 rounded-xl border border-amber-300 shadow-2xs flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-extrabold text-slate-900 truncate">🌟 ${escapeHtml(d.title)}</p>
            <p class="text-[11px] text-slate-500 mt-0.5">作成: ${escapeHtml(author)} / 優先度: <strong>${d.featured_order || 0}</strong></p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-feat-order-id="${d.id}" data-feat-cur-order="${d.featured_order || 0}"
              class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">
              順位変更
            </button>
            <button type="button" data-feat-toggle-id="${d.id}" data-feat-next="false"
              class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-600">
              解除
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  const kw = (document.getElementById('admin-featured-search-input')?.value || '').trim().toLowerCase();
  const filteredCatalog = kw
    ? publicDecksList.filter((d) =>
        (d.title || '').toLowerCase().includes(kw) ||
        (d.textbook_name || '').toLowerCase().includes(kw) ||
        (profilesMap[d.user_id] || '').toLowerCase().includes(kw)
      )
    : publicDecksList;

  if (filteredCatalog.length === 0) {
    catalogEl.innerHTML = `<p class="text-xs text-slate-400 p-6 text-center">該当する全体公開単語帳が見つかりません</p>`;
  } else {
    catalogEl.innerHTML = filteredCatalog.map((d) => {
      const author = profilesMap[d.user_id] || 'ユーザー';
      const isFeat = Boolean(d.is_featured);
      return `
        <div class="p-3.5 rounded-xl border ${isFeat ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-slate-50/50'} flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              ${isFeat ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500 text-white">🌟 ピックアップ中</span>` : ''}
              <p class="text-sm font-extrabold text-slate-900 truncate">${escapeHtml(d.title)}</p>
            </div>
            <p class="text-xs text-slate-500 mt-0.5">
              教科書: ${escapeHtml(d.textbook_name || '未指定')} ・ 作成者: ${escapeHtml(author)} ・ 作成日: ${new Date(d.created_at).toLocaleDateString('ja-JP')}
            </p>
          </div>
          <button type="button" data-feat-toggle-id="${d.id}" data-feat-next="${!isFeat}"
            class="px-3.5 py-2 rounded-xl text-xs font-extrabold transition shrink-0 ${
              isFeat
                ? 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                : 'bg-amber-500 hover:bg-amber-600 text-white shadow-2xs'
            }">
            ${isFeat ? '解除する' : '🌟 ピックアップON'}
          </button>
        </div>
      `;
    }).join('');
  }

  // イベント紐付け
  document.querySelectorAll('[data-feat-toggle-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deckId = btn.dataset.featToggleId;
      const nextVal = btn.dataset.featNext === 'true';
      await setDeckFeaturedStatus(deckId, nextVal, nextVal ? 10 : 0);
    });
  });

  document.querySelectorAll('[data-feat-order-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deckId = btn.dataset.featOrderId;
      const cur = btn.dataset.featCurOrder || '0';
      const input = prompt('表示優先度を入力してください（数字が大きいほど先頭に表示されます）:', cur);
      if (input === null) return;
      const num = parseInt(input, 10) || 0;
      await setDeckFeaturedStatus(deckId, true, num);
    });
  });
}

async function setDeckFeaturedStatus(deckId, isFeatured, featuredOrder) {
  try {
    const { error } = await supabase.rpc('admin_set_deck_featured', {
      p_deck_id: deckId,
      p_is_featured: isFeatured,
      p_featured_order: featuredOrder
    });
    if (error) throw error;
    await Promise.all([loadPublicDecksForFeatured(), loadServiceAnalytics()]);
  } catch (err) {
    alert('ピックアップ更新エラー: ' + err.message + '\n（SQLで admin_set_deck_featured 関数を作成したか確認してください）');
  }
}

// ==========================================================================
// 3. 📊 サービス全体統計（アナリティクス）
// ==========================================================================
async function loadServiceAnalytics() {
  const chartEl = document.getElementById('stat-svc-14d-chart');
  const topDecksEl = document.getElementById('stat-svc-top-decks');
  if (!chartEl || !topDecksEl) return;

  try {
    const since14 = new Date();
    since14.setDate(since14.getDate() - 13);
    since14.setHours(0, 0, 0, 0);

    const [
      { count: totalLogsCount },
      { data: recentLogs },
      { data: allDecksMeta }
    ] = await Promise.all([
      supabase.from('learning_logs').select('*', { count: 'exact', head: true }),
      supabase.from('learning_logs')
        .select('user_id, reviewed_at, cards(deck_id)')
        .gte('reviewed_at', since14.toISOString())
        .limit(50000),
      supabase.from('decks').select('id, title, user_id, visibility, is_featured')
    ]);

    const logsArr = recentLogs || [];
    const decksMap = {};
    let publicCount = 0;
    (allDecksMeta || []).forEach((d) => {
      decksMap[d.id] = d;
      if (d.visibility === 'public') publicCount++;
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = getLocalDateStr(today);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 6);

    const dauUsers = new Set();
    const wauUsers = new Set();
    const dailyCounts = {};
    const dailyUsers = {};
    const deckUsageCounts = {};

    logsArr.forEach((l) => {
      if (!l.reviewed_at) return;
      const dt = new Date(l.reviewed_at);
      const dStr = getLocalDateStr(dt);
      dailyCounts[dStr] = (dailyCounts[dStr] || 0) + 1;
      if (!dailyUsers[dStr]) dailyUsers[dStr] = new Set();
      if (l.user_id) dailyUsers[dStr].add(l.user_id);

      if (dStr === todayStr && l.user_id) dauUsers.add(l.user_id);
      if (dt >= weekAgo && l.user_id) wauUsers.add(l.user_id);

      const deckId = l.cards?.deck_id;
      if (deckId) {
        deckUsageCounts[deckId] = (deckUsageCounts[deckId] || 0) + 1;
      }
    });

    document.getElementById('stat-svc-users').textContent = totalProfilesCount.toLocaleString();
    document.getElementById('stat-svc-dau').textContent = dauUsers.size.toLocaleString();
    document.getElementById('stat-svc-wau').textContent = wauUsers.size.toLocaleString();
    document.getElementById('stat-svc-public-decks').textContent = publicCount.toLocaleString();
    document.getElementById('stat-svc-total-logs').textContent = (totalLogsCount ?? logsArr.length).toLocaleString();

    // 直近14日間グラフ描画
    const days14 = [];
    let sum14 = 0;
    for (let offset = -13; offset <= 0; offset++) {
      const d = new Date(today);
      d.setDate(d.getDate() + offset);
      const dStr = getLocalDateStr(d);
      const cnt = dailyCounts[dStr] || 0;
      const uCnt = dailyUsers[dStr]?.size || 0;
      sum14 += cnt;
      days14.push({ date: d, dStr, cnt, uCnt, isToday: offset === 0 });
    }

    document.getElementById('stat-svc-14d-summary').textContent = `14日間合計: ${sum14.toLocaleString()}問`;
    const max14 = Math.max(1, ...days14.map((x) => x.cnt));
    chartEl.style.gridTemplateColumns = 'repeat(14, minmax(0, 1fr))';
    chartEl.innerHTML = days14.map((item) => {
      const hPct = item.cnt === 0 ? 5 : Math.max(12, Math.round((item.cnt / max14) * 100));
      const barCls = item.isToday ? 'bg-indigo-600' : item.cnt > 0 ? 'bg-emerald-500' : 'bg-slate-200';
      return `
        <div class="flex flex-col items-center justify-end h-full gap-1" title="${item.dStr}: ${item.cnt}問 (${item.uCnt}人)">
          <span class="text-[9px] font-extrabold text-slate-600 leading-none">${item.cnt > 0 ? item.cnt : ''}</span>
          <div class="w-full max-w-[24px] rounded-t-md ${barCls} transition-all" style="height: ${hPct}%"></div>
          <span class="text-[9px] font-bold ${item.isToday ? 'text-indigo-600' : 'text-slate-400'}">${item.date.getDate()}日</span>
          <span class="text-[8px] font-semibold text-slate-400 leading-none">${item.uCnt > 0 ? `${item.uCnt}人` : '-'}</span>
        </div>
      `;
    }).join('');

    // 人気単語帳 TOP10
    const rankedDecks = Object.entries(deckUsageCounts)
      .map(([deckId, count]) => ({ deckId, count, deck: decksMap[deckId] }))
      .filter((x) => x.deck)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    if (rankedDecks.length === 0) {
      topDecksEl.innerHTML = `<p class="text-xs text-slate-400 p-4 text-center">直近14日間の学習データがありません</p>`;
    } else {
      topDecksEl.innerHTML = rankedDecks.map((item, idx) => {
        const d = item.deck;
        const author = profilesMap[d.user_id] || 'ユーザー';
        const isPublic = d.visibility === 'public';
        const isFeat = Boolean(d.is_featured);
        return `
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0 flex-1">
              <span class="w-7 h-7 rounded-lg ${idx < 3 ? 'bg-amber-500 text-white' : 'bg-slate-200 text-slate-700'} font-black text-xs flex items-center justify-center shrink-0">
                ${idx + 1}
              </span>
              <div class="min-w-0">
                <p class="text-sm font-extrabold text-slate-900 truncate">${escapeHtml(d.title)}</p>
                <p class="text-xs text-slate-500">
                  作成者: ${escapeHtml(author)} ・ ${isPublic ? '🌐 全体公開' : '🔒 非公開/限定'}
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700">
                ${item.count.toLocaleString()} 問演習
              </span>
              ${isPublic ? `
                <button type="button" data-rank-feat-id="${d.id}" data-rank-feat-next="${!isFeat}"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    isFeat ? 'bg-amber-100 text-amber-800' : 'bg-white border border-slate-300 hover:bg-amber-50 text-slate-700'
                  }">
                  ${isFeat ? '🌟 ピックアップ中' : '＋ ピックアップ'}
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');

      topDecksEl.querySelectorAll('[data-rank-feat-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.rankFeatId;
          const next = btn.dataset.rankFeatNext === 'true';
          await setDeckFeaturedStatus(id, next, next ? 10 : 0);
        });
      });
    }
  } catch (err) {
    console.warn('サービス全体統計の取得エラー:', err);
  }
}

// ==========================================================================
// 4. フルスクリーンお知らせ配信スタジオ ロジック
// ==========================================================================
function updateAnnouncementLivePreview() {
  const rawHtml = document.getElementById('ann-html-input').value;
  document.getElementById('ann-live-preview-body').innerHTML = sanitizeAnnouncementHtml(rawHtml);
}

function resetAnnouncementForm() {
  document.getElementById('ann-edit-id').value = '';
  document.getElementById('ann-form-heading').textContent = '✨ 新しいフルスクリーンお知らせを作成';
  document.getElementById('ann-reset-form-btn').classList.add('hidden');
  document.getElementById('ann-title-input').value = '';
  document.getElementById('ann-html-input').value = ANNOUNCEMENT_TEMPLATES.newyear.html;
  document.getElementById('ann-starts-at').value = toLocalDatetimeInputValue();
  document.getElementById('ann-ends-at').value = '';
  document.getElementById('ann-is-active').checked = true;
  updateAnnouncementLivePreview();
}

async function loadAnnouncements() {
  const listEl = document.getElementById('admin-announcements-list');
  if (!listEl) return;
  const { data, error } = await supabase
    .from('system_announcements')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    listEl.innerHTML = `<p class="text-xs text-rose-600">取得エラー: ${escapeHtml(error.message)}</p>`;
    return;
  }

  allAnnouncements = data || [];
  renderAnnouncementsList();
}

function renderAnnouncementsList() {
  const listEl = document.getElementById('admin-announcements-list');
  if (allAnnouncements.length === 0) {
    listEl.innerHTML = `<div class="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-200">まだ登録されたお知らせはありません</div>`;
    return;
  }

  const now = Date.now();
  listEl.innerHTML = allAnnouncements.map((item) => {
    const startMs = new Date(item.starts_at).getTime();
    const endMs = item.ends_at ? new Date(item.ends_at).getTime() : null;

    let statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800">🟢 公開中</span>`;
    if (!item.is_active) {
      statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-200 text-slate-700">⏸️ 非公開（停止中）</span>`;
    } else if (startMs > now) {
      statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-800">🕒 公開予約中</span>`;
    } else if (endMs && endMs < now) {
      statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-100 text-slate-500">🏁 公開期間終了</span>`;
    }

    const periodText = `${new Date(item.starts_at).toLocaleString('ja-JP')} 〜 ${item.ends_at ? new Date(item.ends_at).toLocaleString('ja-JP') : '無期限'}`;

    return `
      <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
        <div class="space-y-1 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            ${statusBadge}
            <span class="text-sm font-extrabold text-slate-900 truncate">${escapeHtml(item.title)}</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500">配信Ver.${item.reset_version || 1}</span>
          </div>
          <p class="text-xs text-slate-500">期間: ${periodText}</p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 shrink-0">
          <button type="button" data-ann-preview="${item.id}" class="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700">
            👁️ 表示確認
          </button>
          <button type="button" data-ann-edit="${item.id}" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-extrabold">
            ✎ 編集
          </button>
          <button type="button" data-ann-repush="${item.id}" class="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold">
            🔄 全員に再表示
          </button>
          <button type="button" data-ann-toggle="${item.id}" class="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700">
            ${item.is_active ? '⏸️ 停止' : '▶️ 公開'}
          </button>
          <button type="button" data-ann-delete="${item.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold">
            削除
          </button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-ann-preview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = allAnnouncements.find((a) => a.id === btn.dataset.annPreview);
      if (!target) return;
      document.getElementById('admin-ann-test-body').innerHTML = sanitizeAnnouncementHtml(target.html_content);
      document.getElementById('admin-ann-test-modal').classList.remove('hidden');
    });
  });

  listEl.querySelectorAll('[data-ann-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = allAnnouncements.find((a) => a.id === btn.dataset.annEdit);
      if (!target) return;
      document.getElementById('ann-edit-id').value = target.id;
      document.getElementById('ann-form-heading').textContent = `✎ お知らせを編集中: ${target.title}`;
      document.getElementById('ann-reset-form-btn').classList.remove('hidden');
      document.getElementById('ann-title-input').value = target.title;
      document.getElementById('ann-html-input').value = target.html_content;
      document.getElementById('ann-starts-at').value = toLocalDatetimeInputValue(target.starts_at);
      document.getElementById('ann-ends-at').value = target.ends_at ? toLocalDatetimeInputValue(target.ends_at) : '';
      document.getElementById('ann-is-active').checked = Boolean(target.is_active);
      updateAnnouncementLivePreview();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  listEl.querySelectorAll('[data-ann-repush]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = allAnnouncements.find((a) => a.id === btn.dataset.annRepush);
      if (!target) return;
      if (!confirm('すでに「閉じる」を押したユーザーにも、次回アクセス時に再度この画面を表示させますか？')) return;
      const nextVer = (target.reset_version || 1) + 1;
      const { error } = await supabase
        .from('system_announcements')
        .update({ reset_version: nextVer, is_active: true })
        .eq('id', target.id);
      if (error) return alert('更新エラー: ' + error.message);
      alert(`配信バージョンを Ver.${nextVer} に更新しました！`);
      await loadAnnouncements();
    });
  });

  listEl.querySelectorAll('[data-ann-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = allAnnouncements.find((a) => a.id === btn.dataset.annToggle);
      if (!target) return;
      const { error } = await supabase
        .from('system_announcements')
        .update({ is_active: !target.is_active })
        .eq('id', target.id);
      if (error) return alert('切替エラー: ' + error.message);
      await loadAnnouncements();
    });
  });

  listEl.querySelectorAll('[data-ann-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('このお知らせを完全に削除しますか？')) return;
      const { error } = await supabase
        .from('system_announcements')
        .delete()
        .eq('id', btn.dataset.annDelete);
      if (error) return alert('削除エラー: ' + error.message);
      await loadAnnouncements();
    });
  });
}

async function saveAnnouncement() {
  const editId = document.getElementById('ann-edit-id').value.trim();
  const title = document.getElementById('ann-title-input').value.trim();
  const htmlContent = document.getElementById('ann-html-input').value.trim();
  const startsVal = document.getElementById('ann-starts-at').value;
  const endsVal = document.getElementById('ann-ends-at').value;
  const isActive = document.getElementById('ann-is-active').checked;

  if (!title) return alert('管理用タイトルを入力してください');
  if (!htmlContent) return alert('HTMLコードを入力してください');
  if (!startsVal) return alert('公開開始日時を指定してください');

  const payload = {
    title,
    html_content: htmlContent,
    starts_at: new Date(startsVal).toISOString(),
    ends_at: endsVal ? new Date(endsVal).toISOString() : null,
    is_active: isActive
  };

  const btn = document.getElementById('ann-save-btn');
  btn.disabled = true;
  btn.textContent = '保存中...';

  try {
    if (editId) {
      const { error } = await supabase.from('system_announcements').update(payload).eq('id', editId);
      if (error) throw error;
      alert('お知らせを更新しました！');
    } else {
      const { error } = await supabase.from('system_announcements').insert([payload]);
      if (error) throw error;
      alert('新しいお知らせを登録しました！');
    }
    resetAnnouncementForm();
    await loadAnnouncements();
  } catch (err) {
    alert('保存エラー: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 保存して配信設定を反映する';
  }
}

// ==========================================================================
// 5. フィードバックデータ取得＆一覧描画
// ==========================================================================
async function loadAllData() {
  const listEl = document.getElementById('admin-feedback-list');
  listEl.innerHTML = `<div class="py-12 text-center text-sm text-slate-400">データを読み込み中...</div>`;

  try {
    const [{ data: fbs, error: fbErr }, { data: votes }, { data: profs }] = await Promise.all([
      supabase.from('feedbacks').select('*').order('created_at', { ascending: false }),
      supabase.from('feedback_votes').select('feedback_id'),
      supabase.from('profiles').select('*')
    ]);

    if (fbErr) throw fbErr;

    allFeedbacks = fbs || [];
    voteCounts = {};
    (votes || []).forEach((v) => {
      voteCounts[v.feedback_id] = (voteCounts[v.feedback_id] || 0) + 1;
    });

    profilesMap = {};
    totalProfilesCount = (profs || []).length;
    (profs || []).forEach((p) => {
      profilesMap[p.id] = p.display_name || p.username || p.name || 'ユーザー';
    });

    updateKpis();
    renderList();
  } catch (err) {
    listEl.innerHTML = `<div class="p-4 rounded-2xl bg-rose-50 text-rose-700 text-sm">取得エラー: ${escapeHtml(err.message)}</div>`;
  }
}

function updateKpis() {
  const openItems = allFeedbacks.filter((f) => f.status === 'open' || f.status === 'in_progress');
  document.getElementById('kpi-open-total').textContent = openItems.length;
  document.getElementById('kpi-open-reports').textContent = openItems.filter((f) => f.category === 'report').length;
  document.getElementById('kpi-open-bugs').textContent = openItems.filter((f) => f.category === 'bug').length;
  document.getElementById('kpi-resolved-total').textContent = allFeedbacks.filter((f) => f.status === 'resolved').length;
}

function renderList() {
  const listEl = document.getElementById('admin-feedback-list');
  let filtered = [...allFeedbacks];

  if (catFilter !== 'all') {
    filtered = filtered.filter((f) => f.category === catFilter);
  }

  if (statusFilter === 'unfinished') {
    filtered = filtered.filter((f) => f.status === 'open' || f.status === 'in_progress');
  } else if (statusFilter !== 'all') {
    filtered = filtered.filter((f) => f.status === statusFilter);
  }

  if (sortBy === 'votes') {
    filtered.sort((a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0));
  } else {
    filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-400">該当する項目はありません 🎉</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((item) => {
    const cat = CATEGORY_META[item.category] || CATEGORY_META.other;
    const senderName = profilesMap[item.user_id] || item.user_id.slice(0, 8);
    const votes = voteCounts[item.id] || 0;
    const dateStr = new Date(item.created_at).toLocaleString('ja-JP');

    return `
      <article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${cat.badgeClass}">${cat.label}</span>
            ${item.is_public_request ? `<span class="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-indigo-600 text-white">👍 ${votes} 票</span>` : ''}
            <span class="text-xs font-bold text-slate-500">送信者: ${escapeHtml(senderName)}</span>
            <span class="text-xs text-slate-400">${dateStr}</span>
          </div>

          <select data-status-id="${item.id}" class="admin-status-select rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-extrabold bg-slate-50">
            <option value="open" ${item.status === 'open' ? 'selected' : ''}>⏳ 未対応 (open)</option>
            <option value="in_progress" ${item.status === 'in_progress' ? 'selected' : ''}>🔥 対応中 (in_progress)</option>
            <option value="resolved" ${item.status === 'resolved' ? 'selected' : ''}>✅ 解決・実装済み (resolved)</option>
            <option value="closed" ${item.status === 'closed' ? 'selected' : ''}>🔒 クローズ (closed)</option>
          </select>
        </div>

        <div>
          <h3 class="text-base font-extrabold text-slate-900">${escapeHtml(item.title)}</h3>
          <p class="text-sm text-slate-700 mt-1.5 whitespace-pre-wrap leading-relaxed">${escapeHtml(item.body)}</p>
        </div>

        ${item.target_id ? `
          <div class="rounded-xl bg-rose-50 border border-rose-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span class="font-extrabold text-rose-800">🚩 対象 (${escapeHtml(item.target_type || '')}):</span>
              <span class="font-bold text-rose-900 ml-1">${escapeHtml(item.target_label || item.target_id)}</span>
              <code class="ml-1 text-[11px] text-rose-600">(${escapeHtml(item.target_id)})</code>
            </div>
            ${item.target_type === 'deck' ? `
              <button type="button" data-unpublish-deck="${escapeHtml(item.target_id)}"
                class="admin-unpublish-btn px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-extrabold transition">
                🔒 この単語帳を強制非公開にする
              </button>
            ` : ''}
          </div>
        ` : ''}

        ${item.device_info ? `
          <details class="text-xs text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-slate-200">
            <summary class="cursor-pointer font-bold text-slate-600">🖥️ 環境情報・URLを表示</summary>
            <p class="mt-1.5 font-mono text-[11px] break-all">URL: ${escapeHtml(item.page_url || '')}</p>
            <p class="mt-1 font-mono text-[11px] break-all">${escapeHtml(item.device_info)}</p>
          </details>
        ` : ''}

        <div class="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
          <input type="text" id="reply-input-${item.id}" value="${escapeHtml(item.admin_reply || '')}"
            placeholder="送信者への返信コメント（保存すると相手の通知ベルに届きます）"
            class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none">
          <button type="button" data-save-reply-id="${item.id}"
            class="admin-save-reply-btn px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0 transition">
            💬 返信＆ステータス保存
          </button>
        </div>
      </article>
    `;
  }).join('');

  document.querySelectorAll('.admin-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      await updateFeedback(sel.dataset.statusId, { status: sel.value });
    });
  });

  document.querySelectorAll('.admin-save-reply-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.saveReplyId;
      const replyVal = document.getElementById(`reply-input-${id}`).value.trim();
      const statusSel = document.querySelector(`.admin-status-select[data-status-id="${id}"]`);
      await updateFeedback(id, {
        status: statusSel ? statusSel.value : 'resolved',
        admin_reply: replyVal,
        replied_at: new Date().toISOString()
      });
    });
  });

  document.querySelectorAll('.admin-unpublish-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deckId = btn.dataset.unpublishDeck;
      if (!confirm('この単語帳を全体公開から強制的に非公開（private）に変更しますか？')) return;
      try {
        const { error } = await supabase.rpc('admin_unpublish_deck', { p_deck_id: deckId });
        if (error) throw error;
        alert('単語帳を強制非公開にしました。');
      } catch (err) {
        alert('非公開化に失敗しました: ' + err.message);
      }
    });
  });
}

async function updateFeedback(id, patch) {
  try {
    const { error } = await supabase.rpc('admin_update_feedback', {
      p_id: id,
      p_status: patch.status ?? null,
      p_admin_reply: patch.admin_reply ?? null
    });
    if (error) throw error;
    alert('更新しました！（解決済み・返信の場合はユーザーへ自動通知されます）');
    await loadAllData();
  } catch (err) {
    alert('更新エラー: ' + err.message);
  }
}

initAdminConsole();
