/**
 * js/admin.js
 * Stay Curious! 開発者専用管理コンソール ロジック（完全修正版）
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

let supabase = null;
let allFeedbacks = [];
let voteCounts = {};
let profilesMap = {};
let catFilter = 'all';
let statusFilter = 'unfinished';
let sortBy = 'newest';

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

// ==========================================================================
// 1. 管理者権限チェック（is_admin = true 以外は即座に index.html へ弾く）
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

    // 認証成功：管理画面を表示
    document.getElementById('admin-guard-screen').classList.add('hidden');
    document.getElementById('admin-app').classList.remove('hidden');

    bindEvents();
    await loadAllData();
  } catch (err) {
    console.error(err);
    guardMsg.textContent = 'エラー: ' + err.message;
  }
}

function bindEvents() {
  document.getElementById('admin-refresh-btn').addEventListener('click', loadAllData);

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
}

// ==========================================================================
// 2. データ取得（フィードバック全件・投票数・送信者名）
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

// ==========================================================================
// 3. 一覧描画＆アクション（ステータス更新・返信・単語帳の強制非公開化）
// ==========================================================================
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

        <!-- 開発者返信フォーム（保存すると相手の通知ベルへ自動通知） -->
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

  // イベント紐付け
  document.querySelectorAll('.admin-status-select').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const id = sel.dataset.statusId;
      const newStatus = e.target.value;
      await updateFeedback(id, { status: newStatus });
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
