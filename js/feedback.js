/**
 * js/feedback.js
 * Stay Curious! ユーザー向けフィードバック・機能リクエスト投票・不適切通報モジュール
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
  throw new Error('Supabaseクライアントが見つかりませんでした');
}

const CATEGORY_META = {
  feature: { label: '💡 機能リクエスト', badgeClass: 'bg-indigo-100 text-indigo-700', placeholderTitle: '例：英単語の音声読み上げスピードを変えたい' },
  bug:     { label: '🐛 バグ・不具合',   badgeClass: 'bg-amber-100 text-amber-800',   placeholderTitle: '例：テスト画面で次へボタンを押すと固まる' },
  report:  { label: '🚨 不適切通報',     badgeClass: 'bg-rose-100 text-rose-700',     placeholderTitle: '例：不適切な表現・スパムが含まれている' },
  other:   { label: '💬 その他・感想',   badgeClass: 'bg-slate-100 text-slate-700',   placeholderTitle: '例：使いやすくて助かっています！' }
};

const STATUS_META = {
  open:        { label: '受付中',         badgeClass: 'bg-slate-100 text-slate-600' },
  in_progress: { label: '🔥 対応中',       badgeClass: 'bg-amber-100 text-amber-800' },
  resolved:    { label: '✅ 実装・解決済', badgeClass: 'bg-emerald-100 text-emerald-700' },
  closed:      { label: 'クローズ',       badgeClass: 'bg-gray-100 text-gray-500' }
};

const state = {
  publicRequests: [],
  myFeedbacks: [],
  myVotes: new Set(),
  sortBy: 'votes',
  showResolvedList: false,
  modalContext: {
    category: 'feature',
    targetType: null,
    targetId: null,
    targetLabel: null
  }
};

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML.replace(/"/g, '"');
}

function collectDeviceInfo() {
  const ua = navigator.userAgent || '';
  const lang = navigator.language || '';
  const screenRes = `${window.screen?.width || 0}x${window.screen?.height || 0}`;
  const viewport = `${window.innerWidth}x${window.innerHeight}`;
  return `Viewport:${viewport} / Screen:${screenRes} / Lang:${lang} / UA:${ua}`;
}

// ==========================================================================
// 1. フィードバック・通報モーダル
// ==========================================================================
function ensureFeedbackModal() {
  if (document.getElementById('sc-feedback-modal')) return;
  const modalHtml = `
    <div id="sc-feedback-modal" class="fixed inset-0 z-[9990] hidden items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
        <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h3 class="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <span>📮</span>
            <span>ご意見・バグ報告・通報</span>
          </h3>
          <button type="button" id="sc-fb-close-btn" class="text-slate-400 hover:text-slate-700 p-1 rounded-lg text-lg font-bold leading-none">✕</button>
        </div>
        <form id="sc-fb-form" class="p-5 space-y-4">
          <div id="sc-fb-target-banner" class="hidden rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            <div class="font-bold flex items-center gap-1.5">
              <span>🚩 通報対象:</span>
              <span id="sc-fb-target-label" class="underline"></span>
            </div>
            <p class="mt-1 text-rose-600">対象IDは自動的に開発者へ送信されます。</p>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1.5">カテゴリー</label>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-cat="feature" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">💡 機能リクエスト</button>
              <button type="button" data-cat="bug" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">🐛 バグ・不具合</button>
              <button type="button" data-cat="report" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">🚨 不適切通報</button>
              <button type="button" data-cat="other" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">💬 その他・感想</button>
            </div>
          </div>
          <div>
            <label for="sc-fb-title" class="block text-xs font-bold text-slate-600 mb-1">タイトル（ひとことで）<span class="text-rose-500">*</span></label>
            <input id="sc-fb-title" type="text" required maxlength="80"
              class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              placeholder="例：英単語の音声読み上げスピードを変えたい">
          </div>
          <div>
            <label for="sc-fb-body" class="block text-xs font-bold text-slate-600 mb-1">詳しい内容 <span class="text-rose-500">*</span></label>
            <textarea id="sc-fb-body" rows="4" required maxlength="1500"
              class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              placeholder="具体的な状況や、どうなると嬉しいかを教えてください！"></textarea>
          </div>
          <div id="sc-fb-public-wrap" class="rounded-xl bg-indigo-50/70 border border-indigo-100 p-3">
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input id="sc-fb-is-public" type="checkbox" checked class="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500">
              <span class="text-xs text-slate-700 leading-relaxed">
                <strong class="text-indigo-900">みんなのリクエストボードに公開して投票を募る</strong><br>
                他のユーザーから「👍 ほしい！」が集まると、優先的に実装されやすくなります。（ユーザー名は公開されません）
              </span>
            </label>
          </div>
          <p id="sc-fb-device-note" class="hidden text-[11px] text-slate-400">
            ※原因調査のため、使用中の画面サイズ・ブラウザ情報が自動添付されます。
          </p>
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" id="sc-fb-cancel-btn" class="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">キャンセル</button>
            <button type="submit" id="sc-fb-submit-btn" class="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition">
              送信する
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHtml);
  const modal = document.getElementById('sc-feedback-modal');
  const closeModal = () => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  };
  document.getElementById('sc-fb-close-btn').addEventListener('click', closeModal);
  document.getElementById('sc-fb-cancel-btn').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  document.querySelectorAll('.sc-fb-cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectModalCategory(btn.dataset.cat));
  });
  document.getElementById('sc-fb-form').addEventListener('submit', handleFeedbackSubmit);
}

function selectModalCategory(cat) {
  state.modalContext.category = cat;
  const titleInput = document.getElementById('sc-fb-title');
  const publicWrap = document.getElementById('sc-fb-public-wrap');
  const deviceNote = document.getElementById('sc-fb-device-note');
  document.querySelectorAll('.sc-fb-cat-btn').forEach((btn) => {
    const active = btn.dataset.cat === cat;
    btn.className = active
      ? 'sc-fb-cat-btn px-3 py-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-indigo-900 text-left text-xs font-bold transition'
      : 'sc-fb-cat-btn px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-left text-xs font-bold transition';
  });
  if (CATEGORY_META[cat]) {
    titleInput.placeholder = CATEGORY_META[cat].placeholderTitle;
  }
  publicWrap.classList.toggle('hidden', cat !== 'feature');
  deviceNote.classList.toggle('hidden', cat !== 'bug');
}

window.openFeedbackModal = function (opts = {}) {
  ensureFeedbackModal();
  const category = opts.category || 'feature';
  state.modalContext = {
    category,
    targetType: opts.targetType || null,
    targetId: opts.targetId || null,
    targetLabel: opts.targetLabel || null
  };
  const banner = document.getElementById('sc-fb-target-banner');
  const labelEl = document.getElementById('sc-fb-target-label');
  if (opts.targetId && opts.targetLabel) {
    banner.classList.remove('hidden');
    labelEl.textContent = opts.targetLabel;
  } else {
    banner.classList.add('hidden');
    labelEl.textContent = '';
  }
  document.getElementById('sc-fb-title').value = opts.presetTitle || '';
  document.getElementById('sc-fb-body').value = opts.presetBody || '';
  document.getElementById('sc-fb-is-public').checked = category === 'feature';
  selectModalCategory(category);
  const modal = document.getElementById('sc-feedback-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
};

async function handleFeedbackSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('sc-fb-submit-btn');
  const title = document.getElementById('sc-fb-title').value.trim();
  const body = document.getElementById('sc-fb-body').value.trim();
  const cat = state.modalContext.category;
  const isPublic = cat === 'feature' && document.getElementById('sc-fb-is-public').checked;
  if (!title || !body) return;

  submitBtn.disabled = true;
  submitBtn.textContent = '送信中...';
  try {
    const supabase = await resolveSupabase();
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) {
      alert('送信するにはログインが必要です。');
      return;
    }
    const payload = {
      user_id: user.id,
      category: cat,
      title,
      body,
      target_type: state.modalContext.targetType,
      target_id: state.modalContext.targetId ? String(state.modalContext.targetId) : null,
      target_label: state.modalContext.targetLabel,
      page_url: window.location.href,
      device_info: (cat === 'bug' || state.modalContext.targetType === 'system') ? collectDeviceInfo() : null,
      is_public_request: isPublic
    };
    const { error } = await supabase.from('feedbacks').insert(payload);
    if (error) throw error;

    const modal = document.getElementById('sc-feedback-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    alert('送信しました！ご協力ありがとうございます🦉');
    await refreshFeedbackView();
  } catch (err) {
    console.error('Feedback submit error:', err);
    alert('送信に失敗しました: ' + (err.message || err));
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '送信する';
  }
}

// ==========================================================================
// 2. サブビュー（#dash-subview-feedback）の描画＆投票処理
// ==========================================================================
export async function refreshFeedbackView() {
  const container = document.getElementById('sc-feedback-view-container');
  if (!container) return;

  container.innerHTML = `<div class="py-12 text-center text-sm text-slate-400">読み込み中...</div>`;

  try {
    const supabase = await resolveSupabase();
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user || null;

    const { data: pubData, error: pubErr } = await supabase
      .from('feedbacks')
      .select('*')
      .eq('is_public_request', true)
      .order('created_at', { ascending: false });
    if (pubErr) throw pubErr;

    const { data: votesData, error: voteErr } = await supabase
      .from('feedback_votes')
      .select('feedback_id, user_id');
    if (voteErr) throw voteErr;

    let myData = [];
    if (user) {
      const { data: mine } = await supabase
        .from('feedbacks')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      myData = mine || [];
    }

    const voteCounts = {};
    const myVotes = new Set();
    (votesData || []).forEach((v) => {
      voteCounts[v.feedback_id] = (voteCounts[v.feedback_id] || 0) + 1;
      if (user && v.user_id === user.id) {
        myVotes.add(v.feedback_id);
      }
    });

    state.publicRequests = (pubData || []).map((item) => ({
      ...item,
      voteCount: voteCounts[item.id] || 0
    }));
    state.myVotes = myVotes;
    state.myFeedbacks = myData;

    renderFeedbackView(container);
  } catch (err) {
    console.error('Failed to load feedback board:', err);
    container.innerHTML = `<div class="p-6 rounded-2xl bg-rose-50 text-rose-700 text-sm">読み込みに失敗しました: ${escapeHtml(err.message)}</div>`;
  }
}

window.refreshFeedbackView = refreshFeedbackView;

function renderRequestCardHtml(item, { isResolved = false } = {}) {
  const voted = state.myVotes.has(item.id);
  const st = STATUS_META[item.status] || STATUS_META.open;
  const dateStr = new Date(item.created_at).toLocaleDateString('ja-JP');

  const leftColumnHtml = isResolved
    ? `
      <div class="shrink-0 flex flex-col items-center justify-center w-14 py-2 rounded-xl border border-emerald-200 bg-emerald-50/80 text-emerald-700">
        <span class="text-sm leading-none">✅</span>
        <span class="text-[11px] font-extrabold mt-1">${item.voteCount}票</span>
      </div>
    `
    : `
      <button type="button" data-vote-id="${item.id}"
        class="sc-vote-btn shrink-0 flex flex-col items-center justify-center w-14 py-2 rounded-xl border transition ${
          voted
            ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300'
        }">
        <span class="text-sm leading-none">👍</span>
        <span class="text-xs font-extrabold mt-1">${item.voteCount}</span>
      </button>
    `;

  return `
    <div class="rounded-2xl border p-4 shadow-2xs flex items-start gap-3.5 transition ${
      isResolved
        ? 'bg-slate-50/70 border-slate-200/80'
        : 'bg-white border-slate-200/80 hover:border-indigo-200'
    }">
      ${leftColumnHtml}

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2 mb-1">
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${st.badgeClass}">${st.label}</span>
          <span class="text-[11px] text-slate-400">${dateStr}</span>
        </div>
        <h4 class="text-sm font-extrabold ${isResolved ? 'text-slate-700' : 'text-slate-800'} break-words">${escapeHtml(item.title)}</h4>
        <p class="text-xs text-slate-600 mt-1 whitespace-pre-wrap break-words">${escapeHtml(item.body)}</p>
        ${item.admin_reply ? `
          <div class="mt-2.5 rounded-xl bg-indigo-50/80 border border-indigo-100 px-3 py-2 text-xs text-indigo-950">
            <span class="font-bold text-indigo-700">🦉 開発者より:</span> ${escapeHtml(item.admin_reply)}
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderFeedbackView(container) {
  const sortFn = (a, b) => {
    if (state.sortBy === 'votes') {
      return b.voteCount - a.voteCount || new Date(b.created_at) - new Date(a.created_at);
    }
    return new Date(b.created_at) - new Date(a.created_at);
  };

  // 解決済み（status === 'resolved'）を投票ボードから除外し、別一覧に分離
  const activeRequests = state.publicRequests
    .filter((item) => item.status !== 'resolved')
    .sort(sortFn);

  const resolvedRequests = state.publicRequests
    .filter((item) => item.status === 'resolved')
    .sort(sortFn);

  const activeCardsHtml = activeRequests.length === 0
    ? `<div class="text-center py-10 bg-white rounded-2xl border border-slate-200/80 text-xs text-slate-400">現在受付中のリクエストはありません。最初のリクエストを送ってみましょう！</div>`
    : activeRequests.map((item) => renderRequestCardHtml(item, { isResolved: false })).join('');

  const resolvedCardsHtml = resolvedRequests.map((item) => renderRequestCardHtml(item, { isResolved: true })).join('');

  const resolvedSectionHtml = resolvedRequests.length === 0
    ? ''
    : `
      <div class="pt-2">
        <button type="button" id="sc-toggle-resolved-btn"
          class="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-800 text-xs font-extrabold transition">
          <span>${state.showResolvedList ? '▲ 解決済みを隠す' : `✅ 解決済みを表示する（${resolvedRequests.length}件）`}</span>
        </button>

        <div id="sc-resolved-requests-list" class="${state.showResolvedList ? '' : 'hidden'} mt-3 space-y-2.5">
          <div class="flex items-center gap-2 px-1">
            <span class="text-xs font-extrabold text-emerald-700">🎉 実装・解決済みのリクエスト一覧（${resolvedRequests.length}件）</span>
          </div>
          ${resolvedCardsHtml}
        </div>
      </div>
    `;

  const myHistoryHtml = state.myFeedbacks.length === 0
    ? `<p class="text-xs text-slate-400">送信した履歴はまだありません。</p>`
    : state.myFeedbacks.map((item) => {
        const cat = CATEGORY_META[item.category] || CATEGORY_META.other;
        const st = STATUS_META[item.status] || STATUS_META.open;
        return `
          <div class="bg-white rounded-xl border border-slate-200/80 p-3.5 text-xs">
            <div class="flex items-center justify-between gap-2 mb-1">
              <div class="flex items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-full font-bold ${cat.badgeClass}">${cat.label}</span>
                <span class="px-2 py-0.5 rounded-full font-bold ${st.badgeClass}">${st.label}</span>
              </div>
              <span class="text-[11px] text-slate-400">${new Date(item.created_at).toLocaleDateString('ja-JP')}</span>
            </div>
            <div class="font-extrabold text-slate-800 text-sm mt-1">${escapeHtml(item.title)}</div>
            <div class="text-slate-600 mt-1 whitespace-pre-wrap">${escapeHtml(item.body)}</div>
            ${item.admin_reply ? `
              <div class="mt-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-950">
                <span class="font-bold text-emerald-700">🦉 開発者からの返信:</span> ${escapeHtml(item.admin_reply)}
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

  container.innerHTML = `
    <div class="space-y-6">
      <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 class="text-xl font-extrabold text-slate-900">💡 ご意見・機能リクエスト</h2>
          <p class="text-xs text-slate-500 mt-0.5">ほしい機能の提案やバグ報告、みんなで投票できる機能リクエストボードです</p>
        </div>
        <button type="button" id="sc-open-new-fb-btn"
          class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold px-4 py-2.5 rounded-xl shadow-xs transition">
          ＋ 要望・バグ・通報を送る
        </button>
      </div>

      <section class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h3 class="text-base font-extrabold text-slate-800">🗳️ みんなの機能リクエスト（投票ボード）</h3>
            <span class="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">${activeRequests.length}件</span>
          </div>
          <div class="flex items-center gap-2 text-xs">
            <select id="sc-fb-sort" class="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-700">
              <option value="votes" ${state.sortBy === 'votes' ? 'selected' : ''}>👍 人気順</option>
              <option value="newest" ${state.sortBy === 'newest' ? 'selected' : ''}>🕒 新着順</option>
            </select>
          </div>
        </div>

        <div class="space-y-2.5">
          ${activeCardsHtml}
        </div>

        ${resolvedSectionHtml}
      </section>

      <section class="space-y-3 pt-4 border-t border-slate-200">
        <h3 class="text-sm font-extrabold text-slate-700">📬 あなたが送信したフィードバック・報告履歴</h3>
        <div class="space-y-2">
          ${myHistoryHtml}
        </div>
      </section>
    </div>
  `;

  document.getElementById('sc-open-new-fb-btn')?.addEventListener('click', () => {
    window.openFeedbackModal({ category: 'feature' });
  });

  document.getElementById('sc-fb-sort')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderFeedbackView(container);
  });

  document.getElementById('sc-toggle-resolved-btn')?.addEventListener('click', () => {
    state.showResolvedList = !state.showResolvedList;
    renderFeedbackView(container);
  });

  document.querySelectorAll('.sc-vote-btn').forEach((btn) => {
    btn.addEventListener('click', () => toggleVote(btn.dataset.voteId));
  });
}

async function toggleVote(feedbackId) {
  try {
    const supabase = await resolveSupabase();
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) {
      alert('投票するにはログインが必要です。');
      return;
    }

    const alreadyVoted = state.myVotes.has(feedbackId);
    if (alreadyVoted) {
      const { error } = await supabase
        .from('feedback_votes')
        .delete()
        .eq('feedback_id', feedbackId)
        .eq('user_id', user.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('feedback_votes')
        .insert({ feedback_id: feedbackId, user_id: user.id });
      if (error) throw error;
    }
    await refreshFeedbackView();
  } catch (err) {
    console.error('Vote toggle error:', err);
  }
}

// ==========================================================================
// 3. ナビゲーション連動＆サブビュー表示
// ==========================================================================
function setupFeedbackModule() {
  ensureFeedbackModal();
  // index.html側のボタンに nav-drawer-item や data-nav-target="feedback" が
  // 付いていない場合でも、dashboard.js / router.js の正規ルートに合流させる
  const fbBtn = document.getElementById('drawer-feedback-btn');
  if (fbBtn && !fbBtn.classList.contains('nav-drawer-item')) {
    fbBtn.dataset.navTarget = 'feedback';
    fbBtn.classList.add('nav-drawer-item');
    fbBtn.addEventListener('click', async () => {
      document.getElementById('nav-drawer-panel')?.classList.add('-translate-x-full');
      document.getElementById('nav-drawer-backdrop')?.classList.add('hidden');
      const { switchDashboardSubView, showView } = await import('./router.js');
      switchDashboardSubView('feedback', true);
      showView('dashboard');
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupFeedbackModule);
} else {
  setupFeedbackModule();
}
```[cite: 2]
