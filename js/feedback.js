/**
 * js/feedback.js
 * Stay Curious! ユーザー向けフィードバック・機能リクエスト投票・不適切通報モジュール
 */
(function () {
  'use strict';

  const CATEGORY_META = {
    feature: { label: '💡 機能リクエスト', badgeClass: 'bg-indigo-100 text-indigo-700', placeholderTitle: '例：英単語の音声読み上げスピードを変えたい' },
    bug:     { label: '🐛 バグ・不具合',   badgeClass: 'bg-amber-100 text-amber-800',   placeholderTitle: '例：テスト画面で次へボタンを押すと固まる' },
    report:  { label: '🚨 不適切通報',     badgeClass: 'bg-rose-100 text-rose-700',     placeholderTitle: '例：不適切な表現・スパムが含まれている' },
    other:   { label: '💬 その他・感想',   badgeClass: 'bg-slate-100 text-slate-700',   placeholderTitle: '例：使いやすくて助かっています！' }
  };

  const STATUS_META = {
    open:        { label: '受付中',     badgeClass: 'bg-slate-100 text-slate-600' },
    in_progress: { label: '🔥 対応中',   badgeClass: 'bg-amber-100 text-amber-800' },
    resolved:    { label: '✅ 実装・解決済', badgeClass: 'bg-emerald-100 text-emerald-700' },
    closed:      { label: 'クローズ',   badgeClass: 'bg-gray-100 text-gray-500' }
  };

  let state = {
    publicRequests: [],
    myFeedbacks: [],
    myVotedIds: new Set(),
    sortBy: 'votes', // 'votes' | 'newest'
    filterStatus: 'all', // 'all' | 'open' | 'resolved'
    modalContext: {
      category: 'feature',
      targetType: null,
      targetId: null,
      targetLabel: null
    }
  };

  function getSupabase() {
    return window.supabaseClient || window.supabase;
  }

  async function getCurrentUser() {
    const sb = getSupabase();
    if (!sb) return null;
    const { data } = await sb.auth.getUser();
    return data?.user || null;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"')
      .replace(/'/g, ''');
  }

  function collectDeviceInfo() {
    const ua = navigator.userAgent || '';
    const lang = navigator.language || '';
    const screenRes = `${window.screen?.width || 0}x${window.screen?.height || 0}`;
    const viewport = `${window.innerWidth}x${window.innerHeight}`;
    return `Viewport:${viewport} / Screen:${screenRes} / Lang:${lang} / UA:${ua}`;
  }

  // ==========================================================================
  // 1. フィードバック・通報モーダルの生成と制御
  // ==========================================================================
  function ensureFeedbackModal() {
    if (document.getElementById('sc-feedback-modal')) return;

    const modalHtml = `
      <div id="sc-feedback-modal" class="fixed inset-0 z-[9990] hidden items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200 animate-fade-in">
          <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
            <h3 class="text-lg font-bold text-slate-800 flex items-center gap-2">
              <span>📮</span>
              <span id="sc-fb-modal-heading">ご意見・バグ報告・通報</span>
            </h3>
            <button type="button" id="sc-fb-close-btn" class="text-slate-400 hover:text-slate-600 p-1 rounded-lg text-xl leading-none">×</button>
          </div>

          <form id="sc-fb-form" class="p-5 space-y-4">
            <!-- 通報ターゲット表示バナー（文脈付き通報時のみ表示） -->
            <div id="sc-fb-target-banner" class="hidden rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
              <div class="font-bold flex items-center gap-1.5">
                <span>🚩 通報対象:</span>
                <span id="sc-fb-target-label" class="underline"></span>
              </div>
              <p class="mt-1 text-rose-600">対象IDは自動的に開発者へ送信されます。</p>
            </div>

            <!-- カテゴリー選択 -->
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1.5">カテゴリー</label>
              <div class="grid grid-cols-2 gap-2" id="sc-fb-category-grid">
                <button type="button" data-cat="feature" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">💡 機能リクエスト</button>
                <button type="button" data-cat="bug" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">🐛 バグ・不具合</button>
                <button type="button" data-cat="report" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">🚨 不適切通報</button>
                <button type="button" data-cat="other" class="sc-fb-cat-btn px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition">💬 その他・感想</button>
              </div>
            </div>

            <!-- 件名 -->
            <div>
              <label for="sc-fb-title" class="block text-xs font-bold text-slate-600 mb-1">タイトル（ひとことで）<span class="text-rose-500">*</span></label>
              <input id="sc-fb-title" type="text" required maxlength="80"
                class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                placeholder="例：英単語の音声読み上げスピードを変えたい">
            </div>

            <!-- 詳細 -->
            <div>
              <label for="sc-fb-body" class="block text-xs font-bold text-slate-600 mb-1">詳しい内容 <span class="text-rose-500">*</span></label>
              <textarea id="sc-fb-body" rows="4" required maxlength="1500"
                class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                placeholder="具体的な状況や、どうなると嬉しいかを教えてください！"></textarea>
            </div>

            <!-- 公開リクエストボード掲載チェック（feature時のみ表示） -->
            <div id="sc-fb-public-wrap" class="rounded-xl bg-indigo-50/70 border border-indigo-100 p-3">
              <label class="flex items-start gap-2.5 cursor-pointer">
                <input id="sc-fb-is-public" type="checkbox" checked class="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500">
                <span class="text-xs text-slate-700 leading-relaxed">
                  <strong class="text-indigo-900">みんなのリクエストボードに公開して投票を募る</strong><br>
                  他のユーザーから「👍 ほしい！」が集まると、優先的に実装されやすくなります。（ユーザー名は公開されません）
                </span>
              </label>
            </div>

            <!-- バグ時の自動情報注記 -->
            <p id="sc-fb-device-note" class="hidden text-[11px] text-slate-400">
              ※原因調査のため、使用中の画面サイズ・ブラウザ情報が自動添付されます。
            </p>

            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" id="sc-fb-cancel-btn" class="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">キャンセル</button>
              <button type="submit" id="sc-fb-submit-btn" class="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm transition">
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
      btn.addEventListener('click', () => {
        selectModalCategory(btn.dataset.cat);
      });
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
    const sb = getSupabase();
    const user = await getCurrentUser();
    if (!sb || !user) {
      alert('送信するにはログインが必要です。');
      return;
    }

    const submitBtn = document.getElementById('sc-fb-submit-btn');
    const title = document.getElementById('sc-fb-title').value.trim();
    const body = document.getElementById('sc-fb-body').value.trim();
    const cat = state.modalContext.category;
    const isPublic = cat === 'feature' && document.getElementById('sc-fb-is-public').checked;

    if (!title || !body) return;

    submitBtn.disabled = true;
    submitBtn.textContent = '送信中...';

    try {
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

      const { error } = await sb.from('feedbacks').insert(payload);
      if (error) throw error;

      const modal = document.getElementById('sc-feedback-modal');
      modal.classList.add('hidden');
      modal.classList.remove('flex');

      if (window.showToast) {
        window.showToast('送信しました！ご協力ありがとうございます🦉', 'success');
      } else {
        alert('送信しました！ご協力ありがとうございます🦉');
      }

      if (document.getElementById('sc-feedback-view-container')) {
        await window.refreshFeedbackView();
      }
    } catch (err) {
      console.error('Feedback submit error:', err);
      alert('送信に失敗しました: ' + (err.message || err));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '送信する';
    }
  }

  // ==========================================================================
  // 2. 独立ビュー（#view-feedback）：みんなのリクエスト投票ボード & 送信履歴
  // ==========================================================================
  window.refreshFeedbackView = async function () {
    const container = document.getElementById('sc-feedback-view-container');
    if (!container) return;

    const sb = getSupabase();
    const user = await getCurrentUser();
    if (!sb) return;

    container.innerHTML = `<div class="py-12 text-center text-sm text-slate-400">読み込み中...</div>`;

    try {
      // 1. 公開リクエスト取得
      const { data: pubData, error: pubErr } = await sb
        .from('feedbacks')
        .select('*')
        .eq('is_public_request', true)
        .order('created_at', { ascending: false });
      if (pubErr) throw pubErr;

      // 2. 投票一覧取得
      const { data: votesData, error: voteErr } = await sb
        .from('feedback_votes')
        .select('feedback_id, user_id');
      if (voteErr) throw voteErr;

      // 3. 自分の送信履歴取得
      let myData = [];
      if (user) {
        const { data: mine } = await sb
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
  };

  function renderFeedbackView(container) {
    let list = [...state.publicRequests];

    if (state.filterStatus !== 'all') {
      list = list.filter((item) => item.status === state.filterStatus);
    }

    if (state.sortBy === 'votes') {
      list.sort((a, b) => b.voteCount - a.voteCount || new Date(b.created_at) - new Date(a.created_at));
    } else {
      list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    const requestCardsHtml = list.length === 0
      ? `<div class="text-center py-10 bg-white rounded-2xl border border-slate-200 text-sm text-slate-400">まだ該当するリクエストがありません。最初のリクエストを送ってみましょう！</div>`
      : list.map((item) => {
          const voted = state.myVotes.has(item.id);
          const st = STATUS_META[item.status] || STATUS_META.open;
          const dateStr = new Date(item.created_at).toLocaleDateString('ja-JP');
          return `
            <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-start gap-3.5 transition hover:border-indigo-200">
              <button type="button" data-vote-id="${item.id}"
                class="sc-vote-btn shrink-0 flex flex-col items-center justify-center w-14 py-2 rounded-xl border transition ${
                  voted
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300'
                }">
                <span class="text-sm leading-none">👍</span>
                <span class="text-xs font-extrabold mt-1">${item.voteCount}</span>
              </button>

              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2 mb-1">
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${st.badgeClass}">${st.label}</span>
                  <span class="text-[11px] text-slate-400">${dateStr}</span>
                </div>
                <h4 class="text-sm font-bold text-slate-800 break-words">${escapeHtml(item.title)}</h4>
                <p class="text-xs text-slate-600 mt-1 whitespace-pre-wrap break-words">${escapeHtml(item.body)}</p>
                ${item.admin_reply ? `
                  <div class="mt-2.5 rounded-xl bg-indigo-50/80 border border-indigo-100 px-3 py-2 text-xs text-indigo-950">
                    <span class="font-bold text-indigo-700">🦉 開発者より:</span> ${escapeHtml(item.admin_reply)}
                  </div>
                ` : ''}
              </div>
            </div>
          `;
        }).join('');

    const myHistoryHtml = state.myFeedbacks.length === 0
      ? `<p class="text-xs text-slate-400">送信した履歴はまだありません。</p>`
      : state.myFeedbacks.map((item) => {
          const cat = CATEGORY_META[item.category] || CATEGORY_META.other;
          const st = STATUS_META[item.status] || STATUS_META.open;
          return `
            <div class="bg-white rounded-xl border border-slate-200 p-3.5 text-xs">
              <div class="flex items-center justify-between gap-2 mb-1">
                <div class="flex items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded-full font-bold ${cat.badgeClass}">${cat.label}</span>
                  <span class="px-2 py-0.5 rounded-full font-bold ${st.badgeClass}">${st.label}</span>
                </div>
                <span class="text-[11px] text-slate-400">${new Date(item.created_at).toLocaleDateString('ja-JP')}</span>
              </div>
              <div class="font-bold text-slate-800 text-sm mt-1">${escapeHtml(item.title)}</div>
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
      <div class="max-w-4xl mx-auto space-y-6 pb-12">
        <!-- ヘッダーカード -->
        <div class="bg-gradient-to-r from-indigo-600 to-violet-600 rounded-2xl p-6 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 class="text-xl font-extrabold flex items-center gap-2">
              <span>💡</span>
              <span>ご意見・機能リクエスト</span>
            </h2>
            <p class="text-xs sm:text-sm text-indigo-100 mt-1">
              「こんな機能がほしい」「バグを見つけた」など、あなたの声で Stay Curious! が進化します。
            </p>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0">
            <button type="button" onclick="window.openFeedbackModal({ category: 'feature' })"
              class="px-4 py-2.5 rounded-xl bg-white text-indigo-700 font-bold text-xs shadow-xs hover:bg-indigo-50 transition">
              ＋ 要望・バグを送る
            </button>
          </div>
        </div>

        <!-- みんなの機能リクエストボード -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-base font-extrabold text-slate-800 flex items-center gap-1.5">
              <span>🗳️</span>
              <span>みんなの機能リクエスト（投票ボード）</span>
            </h3>
            <div class="flex items-center gap-2 text-xs">
              <select id="sc-fb-filter-status" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700">
                <option value="all" ${state.filterStatus === 'all' ? 'selected' : ''}>すべて表示</option>
                <option value="open" ${state.filterStatus === 'open' ? 'selected' : ''}>受付中のみ</option>
                <option value="resolved" ${state.filterStatus === 'resolved' ? 'selected' : ''}>✅ 実装済み</option>
              </select>
              <select id="sc-fb-sort" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700">
                <option value="votes" ${state.sortBy === 'votes' ? 'selected' : ''}>👍 人気順</option>
                <option value="newest" ${state.sortBy === 'newest' ? 'selected' : ''}>🕒 新着順</option>
              </select>
            </div>
          </div>

          <div class="space-y-2.5">
            ${requestCardsHtml}
          </div>
        </section>

        <!-- 自分が送った履歴 -->
        <section class="space-y-3 pt-4 border-t border-slate-200">
          <h3 class="text-sm font-extrabold text-slate-700">📬 あなたが送信したフィードバック・報告履歴</h3>
          <div class="space-y-2">
            ${myHistoryHtml}
          </div>
        </section>
      </div>
    `;

    document.getElementById('sc-fb-filter-status')?.addEventListener('change', (e) => {
      state.filterStatus = e.target.value;
      renderFeedbackView(container);
    });

    document.getElementById('sc-fb-sort')?.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderFeedbackView(container);
    });

    document.querySelectorAll('.sc-vote-btn').forEach((btn) => {
      btn.addEventListener('click', () => toggleVote(btn.dataset.voteId));
    });
  }

  async function toggleVote(feedbackId) {
    const sb = getSupabase();
    const user = await getCurrentUser();
    if (!sb || !user) {
      alert('投票するにはログインが必要です。');
      return;
    }

    const alreadyVoted = state.myVotes.has(feedbackId);
    try {
      if (alreadyVoted) {
        const { error } = await sb
          .from('feedback_votes')
          .delete()
          .eq('feedback_id', feedbackId)
          .eq('user_id', user.id);
        if (error) throw error;
      } else {
        const { error } = await sb
          .from('feedback_votes')
          .insert({ feedback_id: feedbackId, user_id: user.id });
        if (error) throw error;
      }
      await window.refreshFeedbackView();
    } catch (err) {
      console.error('Vote toggle error:', err);
    }
  }

  // 初期ロード時にモーダルDOMを準備
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureFeedbackModal);
  } else {
    ensureFeedbackModal();
  }
})();
