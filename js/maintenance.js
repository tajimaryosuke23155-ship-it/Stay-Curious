/**
 * js/maintenance.js
 * Stay Curious! メンテナンス制御・事前予告バナー・開発者バイパス・管理モーダル
 */
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';

// ==========================================================================
// ★ 開発者設定
// ==========================================================================
const ADMIN_USER_IDS = [
  '7c2012af-f28b-4d59-9050-39c4f0defd85'
];

// ログアウト状態やテストアカウントでも入れる合言葉（URLに ?dev_key=〇〇 を付けてアクセス）
const DEV_BYPASS_KEY = 'sc_admin_2026';
const DEV_SESSION_STORAGE_KEY = 'sc_dev_bypass_active';

// ==========================================================================
// 内部状態
// ==========================================================================
let currentConfig = {
  is_maintenance: false,
  scheduled_start: null,
  scheduled_end: null,
  reason: ''
};
let tickTimer = null;
let realtimeChannel = null;
let visibilityBound = false;

// URLパラメータ ?dev_key=... をチェックしてブラウザセッションに記憶
function checkAndStoreDevKey() {
  try {
    const params = new URLSearchParams(window.location.search);
    const key = params.get('dev_key');
    if (key && key === DEV_BYPASS_KEY) {
      sessionStorage.setItem(DEV_SESSION_STORAGE_KEY, '1');
      params.delete('dev_key');
      const newQuery = params.toString();
      const cleanUrl = window.location.pathname + (newQuery ? `?${newQuery}` : '') + window.location.hash;
      window.history.replaceState({}, '', cleanUrl);
    }
  } catch (_) {}
}

function isDeveloperBypass() {
  if (sessionStorage.getItem(DEV_SESSION_STORAGE_KEY) === '1') return true;
  const uid = state.currentUser?.id;
  if (uid && ADMIN_USER_IDS.includes(uid)) return true;
  return false;
}

function isAdminUser() {
  const uid = state.currentUser?.id;
  return Boolean(uid && ADMIN_USER_IDS.includes(uid));
}

function formatJpDateTime(iso) {
  if (!iso) return '未定';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未定';
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const w = weekdays[d.getDay()];
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}月${day}日(${w}) ${hh}:${mm}`;
}

function formatRemainingText(endIso) {
  if (!endIso) return '';
  const diffMs = new Date(endIso).getTime() - Date.now();
  if (diffMs <= 0) return 'まもなく終了予定';
  const totalMin = Math.ceil(diffMs / 60000);
  if (totalMin < 60) return `あと約 ${totalMin} 分`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `あと約 ${h}時間${m}分` : `あと約 ${h}時間`;
}

function toLocalDatetimeInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function safeToIsoString(localVal) {
  if (!localVal) return null;
  const normalized = String(localVal).trim().replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

// ==========================================================================
// 状態判定＆UI描画
// ==========================================================================
function evaluateAndRender() {
  const now = Date.now();
  const startMs = currentConfig.scheduled_start ? new Date(currentConfig.scheduled_start).getTime() : null;
  const endMs = currentConfig.scheduled_end ? new Date(currentConfig.scheduled_end).getTime() : null;

  // 1. メンテナンス中かどうか（手動ON、または予約時刻の範囲内）
  const inScheduledWindow = Boolean(startMs && now >= startMs && (!endMs || now < endMs));
  const isLocked = Boolean(currentConfig.is_maintenance || inScheduledWindow);

  // 2. 事前予告中かどうか（開始予定時刻が未来にある）
  const isAnnounced = Boolean(!isLocked && startMs && now < startMs);

  const isDev = isDeveloperBypass();

  renderNoticeBanner({ isAnnounced, isLocked, isDev });
  renderLockScreen({ isLocked: isLocked && !isDev });
  renderAdminFloatingTrigger();
}

// 画面上部の予告バナー（＆開発者バイパス中のバッジ）
function renderNoticeBanner({ isAnnounced, isLocked, isDev }) {
  let banner = document.getElementById('sc-maint-banner');

  if (!isAnnounced && !(isLocked && isDev)) {
    if (banner) banner.remove();
    return;
  }

  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'sc-maint-banner';
    banner.className = 'sticky top-0 z-[9995] w-full px-4 py-2.5 text-xs shadow-md';
    document.body.prepend(banner);
  }

  const startStr = formatJpDateTime(currentConfig.scheduled_start);
  const endStr = currentConfig.scheduled_end ? formatJpDateTime(currentConfig.scheduled_end) : '未定';
  const reasonText = currentConfig.reason ? `（作業内容：${escapeHtml(currentConfig.reason)}）` : '';

  if (isLocked && isDev) {
    banner.className = 'sticky top-0 z-[9995] w-full px-4 py-2 text-xs shadow-md bg-rose-600 text-white flex flex-wrap items-center justify-center gap-2 text-center';
    banner.innerHTML = `
      <span class="font-extrabold">🚧 【開発者モード】現在一般ユーザーはメンテナンスロック中です</span>
      <span class="opacity-90">終了予定: ${endStr} ${reasonText}</span>
      ${isAdminUser() ? `<button type="button" id="sc-banner-open-maint-btn" class="ml-1 px-2.5 py-0.5 rounded-lg bg-white text-rose-700 font-extrabold hover:bg-rose-50 transition">設定を開く</button>` : ''}
    `;
  } else if (isAnnounced) {
    banner.className = 'sticky top-0 z-[9995] w-full px-4 py-2.5 text-xs shadow-md bg-amber-500 text-slate-950 flex flex-wrap items-center justify-center gap-2 text-center';
    banner.innerHTML = `
      <span class="font-extrabold">⚠️ メンテナンス予告：</span>
      <span class="font-bold">${startStr} 〜 ${endStr} の間、システムが利用できなくなります。</span>
      <span class="text-slate-900 font-medium">${reasonText}</span>
    `;
  }

  document.getElementById('sc-banner-open-maint-btn')?.addEventListener('click', openMaintenanceAdminModal);
}

// 一般ユーザー向けの完全ロック画面
function renderLockScreen({ isLocked }) {
  let overlay = document.getElementById('sc-maint-lock-overlay');

  if (!isLocked) {
    if (overlay) {
      overlay.remove();
      document.body.style.overflow = '';
    }
    return;
  }

  const startStr = currentConfig.scheduled_start ? formatJpDateTime(currentConfig.scheduled_start) : null;
  const endStr = currentConfig.scheduled_end ? formatJpDateTime(currentConfig.scheduled_end) : '未定（作業完了次第再開）';
  const remaining = formatRemainingText(currentConfig.scheduled_end);
  const reason = currentConfig.reason || 'システムのアップデート・不具合修正を行っています。';

  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'sc-maint-lock-overlay';
    overlay.className = 'fixed inset-0 z-[99999] bg-slate-900/95 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto';
    document.body.appendChild(overlay);
  }
  document.body.style.overflow = 'hidden';

  overlay.innerHTML = `
    <div class="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-slate-200 text-center space-y-5">
      <div class="w-16 h-16 mx-auto rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center text-3xl shadow-inner">
        🚧
      </div>

      <div class="space-y-1.5">
        <span class="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-extrabold tracking-wide">
          MAINTENANCE
        </span>
        <h2 class="text-xl font-extrabold text-slate-900">ただいまメンテナンス中です</h2>
        <p class="text-xs text-slate-500 leading-relaxed">
          いつも Stay Curious! をご利用いただきありがとうございます。<br>
          現在システムメンテナンスのため、一時的にサービスを停止しております。
        </p>
      </div>

      <div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 text-left space-y-3 text-xs">
        ${startStr ? `
          <div>
            <div class="text-[11px] font-bold text-slate-400">メンテナンス期間</div>
            <div class="font-extrabold text-slate-800 mt-0.5">${startStr} 〜 ${endStr}</div>
          </div>
        ` : ''}
        <div>
          <div class="text-[11px] font-bold text-slate-400">終了予定時刻</div>
          <div class="font-extrabold text-indigo-700 text-sm mt-0.5 flex items-center justify-between gap-2">
            <span>${endStr}</span>
            ${remaining ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">${remaining}</span>` : ''}
          </div>
        </div>
        <div class="pt-2 border-t border-slate-200/70">
          <div class="text-[11px] font-bold text-slate-400">作業内容</div>
          <div class="font-bold text-slate-700 mt-0.5 whitespace-pre-wrap">${escapeHtml(reason)}</div>
        </div>
      </div>

      <div class="space-y-2 pt-1">
        <button type="button" id="sc-maint-reload-btn"
          class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition">
          🔄 最新の状態を確認する（再読み込み）
        </button>
        <p class="text-[11px] text-slate-400">
          ※メンテナンスが終了すると自動的に画面が切り替わります。
        </p>
      </div>
    </div>
  `;

  document.getElementById('sc-maint-reload-btn')?.addEventListener('click', () => {
    window.location.reload();
  });
}

// ==========================================================================
// 開発者専用：メンテナンス管理ボタン＆モーダル
// ==========================================================================
function renderAdminFloatingTrigger() {
  const existing = document.getElementById('sc-admin-maint-fab');
  if (!isAdminUser()) {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const btn = document.createElement('button');
  btn.id = 'sc-admin-maint-fab';
  btn.type = 'button';
  btn.title = 'メンテナンス管理（開発者専用）';
  btn.className = 'fixed bottom-4 left-4 z-[9990] px-3 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-extrabold shadow-lg border border-slate-700 flex items-center gap-1.5 transition';
  btn.innerHTML = `<span>🚧</span><span>メンテ管理</span>`;
  btn.addEventListener('click', openMaintenanceAdminModal);
  document.body.appendChild(btn);
}

export function openMaintenanceAdminModal() {
  if (!isAdminUser()) return;

  let modal = document.getElementById('sc-maint-admin-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'sc-maint-admin-modal';
    modal.className = 'fixed inset-0 z-[9998] hidden items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
      <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100">
        <h3 class="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <span>🚧</span><span>メンテナンス・事前予告管理</span>
        </h3>
        <button type="button" id="sc-maint-modal-close" class="text-slate-400 hover:text-slate-700 text-lg font-bold">✕</button>
      </div>

      <form id="sc-maint-admin-form" class="p-5 space-y-4 text-xs">
        <div class="rounded-xl p-3.5 border ${currentConfig.is_maintenance ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}">
          <label class="flex items-center justify-between cursor-pointer">
            <div>
              <div class="font-extrabold text-sm ${currentConfig.is_maintenance ? 'text-rose-800' : 'text-slate-800'}">
                🚨 今すぐ完全ロック（緊急メンテナンス）
              </div>
              <div class="text-[11px] text-slate-500 mt-0.5">ONにすると開始時刻に関係なく即座に一般ユーザーをロックします</div>
            </div>
            <input id="sc-maint-input-lock" type="checkbox" ${currentConfig.is_maintenance ? 'checked' : ''}
              class="w-5 h-5 rounded text-rose-600 focus:ring-rose-500">
          </label>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block font-bold text-slate-600 mb-1">開始予定日時（予告用）</label>
            <input id="sc-maint-input-start" type="datetime-local" value="${toLocalDatetimeInputValue(currentConfig.scheduled_start)}"
              class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
          </div>
          <div>
            <label class="block font-bold text-slate-600 mb-1">終了予定日時</label>
            <input id="sc-maint-input-end" type="datetime-local" value="${toLocalDatetimeInputValue(currentConfig.scheduled_end)}"
              class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
          </div>
        </div>

        <div>
          <label class="block font-bold text-slate-600 mb-1">作業内容（メンテ画面・予告に表示）</label>
          <input id="sc-maint-input-reason" type="text" maxlength="120" value="${escapeHtml(currentConfig.reason || '')}"
            placeholder="例：新機能の追加とデータ整理を行います"
            class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs">
        </div>

        <div class="rounded-xl bg-indigo-50/70 border border-indigo-200/80 p-3.5 space-y-1.5">
          <label class="block font-extrabold text-indigo-900">
            🔔 解除時の完了お知らせ（任意・ベルマークに通知）
          </label>
          <textarea id="sc-maint-release-note" rows="2" maxlength="200"
            placeholder="例：音声読み上げ機能を追加しました！ぜひ試してみてください。（※空欄のまま解除すると通知は送りません）"
            class="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-400"></textarea>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <button type="button" id="sc-maint-clear-btn"
            class="px-3.5 py-2.5 rounded-xl font-extrabold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 transition">
            ✅ すべて解除（通常稼働に戻す）
          </button>
          <button type="submit" id="sc-maint-save-btn"
            class="px-4 py-2.5 rounded-xl font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition">
            設定を反映する
          </button>
        </div>
      </form>
    </div>
  `;

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const closeModal = () => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  };

  document.getElementById('sc-maint-modal-close')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  // すべて解除ボタン（メッセージ入力時のみ全ユーザーのベルマークに通知）
  document.getElementById('sc-maint-clear-btn')?.addEventListener('click', async () => {
    const releaseNote = document.getElementById('sc-maint-release-note')?.value.trim() || '';

    const saved = await saveMaintenanceSettings({
      is_maintenance: false,
      scheduled_start: null,
      scheduled_end: null,
      reason: ''
    }, { silentAlert: Boolean(releaseNote) });

    if (!saved) return;

    if (releaseNote) {
      const { data: sentCount, error } = await supabaseClient.rpc('broadcast_maintenance_notice', {
        p_title: '🎉 メンテナンスが完了しました',
        p_body: releaseNote
      });
      if (error) {
        alert('解除は完了しましたが、通知の送信に失敗しました: ' + error.message);
      } else {
        alert(`メンテナンスを解除し、${sentCount ?? ''}人のベルマークに完了通知を送りました！`);
      }
    }

    closeModal();
  });

  // 保存ボタン
  document.getElementById('sc-maint-admin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const isLock = document.getElementById('sc-maint-input-lock').checked;
    const startVal = document.getElementById('sc-maint-input-start').value;
    const endVal = document.getElementById('sc-maint-input-end').value;
    const reasonVal = document.getElementById('sc-maint-input-reason').value.trim();

    const saved = await saveMaintenanceSettings({
      is_maintenance: isLock,
      scheduled_start: safeToIsoString(startVal),
      scheduled_end: safeToIsoString(endVal),
      reason: reasonVal
    });

    if (saved) closeModal();
  });
}

async function ensureFreshSession() {
  const { data: sessionRes } = await supabaseClient.auth.getSession();
  if (sessionRes?.session) {
    // 残り有効期限が短い場合やiPadスリープ復帰後でも確実に通るようリフレッシュを試行
    const { data: refreshed } = await supabaseClient.auth.refreshSession();
    if (refreshed?.session?.user) {
      state.currentUser = refreshed.session.user;
      return true;
    }
    if (sessionRes.session.user) {
      state.currentUser = sessionRes.session.user;
      return true;
    }
  }
  return false;
}

async function saveMaintenanceSettings(nextValues, { silentAlert = false } = {}) {
  const hasSession = await ensureFreshSession();
  if (!hasSession) {
    alert('ログインの有効期限が切れています。一度再読み込みしてログインし直してください。');
    return false;
  }

  // iPad(WebKit)のPATCH通信エラー(Load failed)を回避するため、POST通信になるRPC経由で更新する
  const { data, error } = await supabaseClient.rpc('update_maintenance_settings', {
    p_is_maintenance: Boolean(nextValues.is_maintenance),
    p_scheduled_start: nextValues.scheduled_start ?? null,
    p_scheduled_end: nextValues.scheduled_end ?? null,
    p_reason: nextValues.reason ?? ''
  });

  if (error) {
    alert('保存に失敗しました: ' + error.message);
    return false;
  }
  if (data) {
    currentConfig = data;
    evaluateAndRender();
    if (!silentAlert) {
      alert('メンテナンス設定を更新しました！');
    }
  }
  return true;
}

async function fetchLatestConfig() {
  const { data } = await supabaseClient
    .from('app_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (data) {
    currentConfig = data;
  }
  evaluateAndRender();
}

// ==========================================================================
// 初期化＆リアルタイム監視
// ==========================================================================
export async function initMaintenanceGuard() {
  checkAndStoreDevKey();
  await fetchLatestConfig();

  // 15秒ごとに時刻判定（予告 → 開始時刻到達で自動ロック / 終了時刻到達で自動解除）
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(evaluateAndRender, 15000);

  // iPad Safari等でバックグラウンドから復帰した際に最新状態＆セッションを再確認
  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible') {
        await ensureFreshSession();
        await fetchLatestConfig();
      }
    });
  }

  // Supabase Realtime で管理者がボタンを押した瞬間に全画面へ反映
  if (realtimeChannel) {
    supabaseClient.removeChannel(realtimeChannel);
  }
  realtimeChannel = supabaseClient
    .channel('public_app_settings')
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'app_settings', filter: 'id=eq.1' },
      (payload) => {
        if (payload.new) {
          currentConfig = payload.new;
          evaluateAndRender();
        }
      }
    )
    .subscribe();
}

// ログイン状態が変わった直後にも開発者判定を再評価できるよう公開
export function refreshMaintenanceRole() {
  evaluateAndRender();
}
