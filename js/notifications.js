// js/notifications.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { showView, switchDashboardSubView } from './router.js';

const NOTIF_PREFS_KEY = 'sc_notif_prefs_v1';
const LOCAL_READ_IDS_KEY = 'sc_notif_read_ids_v1';

export function getNotificationPrefs() {
  try {
    return {
      browserPush: false,
      studyNudge: true,
      publicEventAlert: true,
      defaultRemindMinutes: 1440,
      ...JSON.parse(localStorage.getItem(NOTIF_PREFS_KEY) || '{}')
    };
  } catch {
    return { browserPush: false, studyNudge: true, publicEventAlert: true, defaultRemindMinutes: 1440 };
  }
}

export function saveNotificationPrefs(prefs) {
  localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
}

function getLocalReadIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(LOCAL_READ_IDS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function addLocalReadIds(ids) {
  if (!ids || ids.length === 0) return;
  try {
    const set = getLocalReadIds();
    ids.forEach(id => { if (id) set.add(String(id)); });
    const trimmed = [...set].slice(-300);
    localStorage.setItem(LOCAL_READ_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

let cachedNotifications = [];
let currentNotifFilter = 'all';
let realtimeChannel = null;
let reminderCheckTimer = null;
let isCheckingReminders = false;
let isNotifEventsInitialized = false;
const processedReminderIds = new Set();

/**
 * 画面右下にトースト通知を表示する
 */
export function showToastNotification(title, body = '', onClick = null) {
  let container = document.getElementById('sc-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'sc-toast-container';
    container.className = 'fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'pointer-events-auto bg-slate-900 text-white p-3.5 rounded-2xl shadow-2xl border border-slate-700/80 flex items-start gap-3 transition-all duration-300 translate-y-2 opacity-0 cursor-pointer hover:bg-slate-800';
  toast.innerHTML = `
    <span class="text-lg shrink-0 mt-0.5">🔔</span>
    <div class="min-w-0 flex-1">
      <p class="text-xs font-extrabold text-white leading-snug">${escapeHtml(title)}</p>
      ${body ? `<p class="text-[11px] text-slate-300 mt-0.5 line-clamp-2">${escapeHtml(body)}</p>` : ''}
    </div>
    <button type="button" class="text-slate-400 hover:text-white text-xs font-bold px-1">✕</button>
  `;

  toast.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') {
      toast.remove();
      return;
    }
    if (onClick) onClick();
    toast.remove();
  });

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 6000);
}

/**
 * ブラウザのデスクトップ/スマホ通知を送る（許可済みの場合）
 */
function triggerBrowserNotification(title, body) {
  const prefs = getNotificationPrefs();
  if (!prefs.browserPush || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    new Notification(title, { body, icon: '🦉' });
  }
}

/**
 * 未発火のリマインドをチェックし、時刻を過ぎていれば通知を生成する（多重実行防止付き）
 */
export async function checkDueReminders() {
  if (!state.currentUser || isCheckingReminders) return;
  isCheckingReminders = true;

  try {
    const nowIso = new Date().toISOString();

    const { data: dueReminders, error } = await supabaseClient
      .from('event_reminders')
      .select(`
        id, remind_before_minutes, remind_at,
        calendar_events ( id, title, start_date, start_time, category, linked_deck_id )
      `)
      .eq('user_id', state.currentUser.id)
      .eq('is_triggered', false)
      .lte('remind_at', nowIso);

    if (error || !dueReminders || dueReminders.length === 0) return;

    let createdAny = false;

    for (const rem of dueReminders) {
      if (processedReminderIds.has(rem.id)) continue;
      processedReminderIds.add(rem.id);

      const ev = rem.calendar_events;
      if (!ev) continue;

      // 先に event_reminders を triggered=true に更新（1件だけ成功させることで重複insertを防止）
      const { data: updatedRem, error: updErr } = await supabaseClient
        .from('event_reminders')
        .update({ is_triggered: true })
        .eq('id', rem.id)
        .eq('is_triggered', false)
        .select('id')
        .maybeSingle();

      if (updErr || !updatedRem) {
        continue;
      }

      const labelMap = {
        0: 'まもなく開始',
        60: '1時間前',
        180: '3時間前',
        1440: '明日（1日前）',
        4320: 'あと3日',
        10080: 'あと1週間'
      };
      const timingLabel = labelMap[rem.remind_before_minutes] || 'リマインド';
      const title = `⏰ 【${timingLabel}】${ev.title}`;
      const body = `${ev.start_date}${ev.start_time ? ' ' + ev.start_time.slice(0, 5) : ''} の予定です。`;

      await supabaseClient.from('notifications').insert({
        user_id: state.currentUser.id,
        type: 'reminder',
        title,
        body,
        link_type: ev.linked_deck_id ? 'deck' : 'calendar',
        link_id: ev.linked_deck_id || ev.id,
        event_date: ev.start_date
      });

      createdAny = true;
      showToastNotification(title, body);
      triggerBrowserNotification(title, body);
    }

    if (createdAny) {
      await refreshNotifications();
    }
  } finally {
    isCheckingReminders = false;
  }
}

/**
 * 学習リマインド（3日以上学習が空いている場合、1日1回だけ通知）
 */
async function checkStudyNudge() {
  if (!state.currentUser) return;
  const prefs = getNotificationPrefs();
  if (!prefs.studyNudge) return;

  const todayKey = `sc_nudge_checked_${state.currentUser.id}_${new Date().toISOString().slice(0, 10)}`;
  if (localStorage.getItem(todayKey)) return;
  localStorage.setItem(todayKey, '1');

  const { data: logs } = await supabaseClient
    .from('learning_logs')
    .select('reviewed_at')
    .eq('user_id', state.currentUser.id)
    .order('reviewed_at', { ascending: false })
    .limit(1);

  if (!logs || logs.length === 0) return;
  const lastDate = new Date(logs[0].reviewed_at);
  const diffDays = Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays >= 3) {
    await supabaseClient.from('notifications').insert({
      user_id: state.currentUser.id,
      type: 'study_nudge',
      title: `🔥 前回の学習から${diffDays}日が経過しました`,
      body: '1日5問だけでも復習すると記憶が定着しやすくなります！',
      link_type: 'stats',
      link_id: ''
    });
  }
}

/**
 * 通知一覧を再取得してバッジとリストを更新（重複排除＆既読保護付き）
 */
export async function refreshNotifications() {
  if (!state.currentUser) return;

  const { data, error } = await supabaseClient
    .from('notifications')
    .select('*')
    .eq('user_id', state.currentUser.id)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    console.error('Failed to fetch notifications:', error);
    return;
  }

  const localReadIds = getLocalReadIds();
  const seenIds = new Set();
  const seenContentBuckets = new Set();
  const deduped = [];

  for (const row of (data || [])) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);

    // 同じタイトル・本文が10分以内に2件以上ある場合は1件に集約
    const timeBucket = Math.floor(new Date(row.created_at).getTime() / (10 * 60 * 1000));
    const contentKey = `${row.type || ''}|${row.title || ''}|${row.body || ''}|${timeBucket}`;
    if (seenContentBuckets.has(contentKey)) continue;
    seenContentBuckets.add(contentKey);

    const isRead = Boolean(row.is_read) || localReadIds.has(String(row.id));
    deduped.push({ ...row, is_read: isRead });
  }

  cachedNotifications = deduped;
  updateUnreadBadge();
  renderNotificationList();
}
function updateUnreadBadge() {
  const unreadCount = cachedNotifications.filter(n => !n.is_read).length;
  const badge = document.getElementById('notif-unread-badge');
  const drawerBadge = document.getElementById('drawer-calendar-badge');
  if (badge) {
    badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    badge.classList.toggle('hidden', unreadCount === 0);
  }
  if (drawerBadge) {
    const reminderUnread = cachedNotifications.filter(n => !n.is_read && (n.type === 'reminder' || n.type === 'public_event' || n.type === 'class_event')).length;
    drawerBadge.textContent = String(reminderUnread);
    drawerBadge.classList.toggle('hidden', reminderUnread === 0);
  }
}

function formatRelativeTime(iso) {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'たった今';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}時間前`;
  return `${Math.floor(diffSec / 86400)}日前`;
}

function renderNotificationList() {
  const listEl = document.getElementById('notif-list-container');
  if (!listEl) return;

  const filtered = cachedNotifications.filter(n => {
    if (currentNotifFilter === 'calendar') return ['reminder', 'public_event', 'class_event'].includes(n.type);
    if (currentNotifFilter === 'study') return ['class_deck', 'study_nudge'].includes(n.type);
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="py-10 text-center text-xs text-slate-400">表示する通知はありません</div>`;
    return;
  }

  listEl.innerHTML = filtered.map(n => `
    <div data-notif-id="${n.id}" class="notif-item p-3 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
      n.is_read ? 'bg-white border-slate-100 opacity-75 hover:opacity-100' : 'bg-indigo-50/60 border-indigo-200 hover:bg-indigo-50'
    }">
      <div class="w-2 h-2 rounded-full mt-1.5 shrink-0 ${n.is_read ? 'bg-transparent' : 'bg-indigo-600'}"></div>
      <div class="min-w-0 flex-1">
        <div class="flex justify-between items-start gap-2">
          <p class="text-xs font-extrabold text-slate-900 leading-snug">${escapeHtml(n.title)}</p>
          <span class="text-[10px] text-slate-400 shrink-0">${formatRelativeTime(n.created_at)}</span>
        </div>
        ${n.body ? `<p class="text-[11px] text-slate-600 mt-0.5 leading-relaxed">${escapeHtml(n.body)}</p>` : ''}
      </div>
      <button type="button" data-delete-notif="${n.id}" title="削除" class="text-slate-300 hover:text-rose-500 text-xs font-bold px-1 shrink-0">✕</button>
    </div>
  `).join('');
}

/**
 * リアルタイム購読＆定期リマインド監視の開始（ログイン後に呼ぶ）
 */
export async function startNotificationService() {
  if (!state.currentUser) return;

  await checkDueReminders();
  await checkStudyNudge();
  await refreshNotifications();

  if (reminderCheckTimer) clearInterval(reminderCheckTimer);
  reminderCheckTimer = setInterval(checkDueReminders, 60 * 1000);

  if (realtimeChannel) {
    supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  realtimeChannel = supabaseClient
    .channel(`notif_${state.currentUser.id}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${state.currentUser.id}` },
      (payload) => {
        const n = payload.new;
        if (!n) return;
        // すでにキャッシュにあるIDは重複追加しない
        if (cachedNotifications.some(existing => existing.id === n.id)) {
          return;
        }
        const localReadIds = getLocalReadIds();
        const item = { ...n, is_read: Boolean(n.is_read) || localReadIds.has(String(n.id)) };
        cachedNotifications.unshift(item);
        updateUnreadBadge();
        renderNotificationList();
        showToastNotification(item.title, item.body);
        triggerBrowserNotification(item.title, item.body);
      }
    )
    .subscribe();
}

/**
 * 通知UIイベント初期化
 */
export function initNotificationEvents(handlers = {}) {
  if (isNotifEventsInitialized) return;
  isNotifEventsInitialized = true;

  const toggleBtn = document.getElementById('open-notif-popover-btn');
  const popover = document.getElementById('notif-popover');
  const settingsPane = document.getElementById('notif-settings-pane');
  const listPane = document.getElementById('notif-list-pane');
  if (!toggleBtn || !popover) return;

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) {
      refreshNotifications();
    }
  });

  document.addEventListener('click', (e) => {
    if (!popover.classList.contains('hidden') && !popover.contains(e.target) && !toggleBtn.contains(e.target)) {
      popover.classList.add('hidden');
    }
  });

  // フィルタタブ
  document.querySelectorAll('.notif-filter-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      currentNotifFilter = btn.dataset.notifFilter;
      document.querySelectorAll('.notif-filter-tab').forEach(b => {
        const active = b === btn;
        b.className = active
          ? 'notif-filter-tab px-3 py-1.5 rounded-xl text-xs font-extrabold bg-indigo-600 text-white'
          : 'notif-filter-tab px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200';
      });
      renderNotificationList();
    });
  });

  // すべて既読にする
  document.getElementById('mark-all-notifs-read-btn')?.addEventListener('click', async () => {
    if (!state.currentUser) return;
    const unreadIds = cachedNotifications.filter(n => !n.is_read).map(n => n.id);
    addLocalReadIds(unreadIds);
    cachedNotifications.forEach(n => { n.is_read = true; });
    updateUnreadBadge();
    renderNotificationList();

    const { error } = await supabaseClient
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', state.currentUser.id)
      .eq('is_read', false);

    if (error) {
      console.error('Mark all read DB error:', error);
    }
  });

  // 通知設定パネル切替
  document.getElementById('toggle-notif-settings-btn')?.addEventListener('click', () => {
    const isOpeningSettings = settingsPane.classList.contains('hidden');
    settingsPane.classList.toggle('hidden', !isOpeningSettings);
    listPane.classList.toggle('hidden', isOpeningSettings);

    if (isOpeningSettings) {
      const prefs = getNotificationPrefs();
      document.getElementById('pref-browser-push').checked = prefs.browserPush && Notification?.permission === 'granted';
      document.getElementById('pref-study-nudge').checked = prefs.studyNudge;
      document.getElementById('pref-public-event-alert').checked = prefs.publicEventAlert;
      document.getElementById('pref-default-remind').value = String(prefs.defaultRemindMinutes);
    }
  });

  // ブラウザ通知許可トグル
  document.getElementById('pref-browser-push')?.addEventListener('change', async (e) => {
    const prefs = getNotificationPrefs();
    if (e.target.checked) {
      if (!('Notification' in window)) {
        alert('お使いのブラウザはデスクトップ通知に対応していません。');
        e.target.checked = false;
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        alert('ブラウザの通知がブロックされています。ブラウザの設定から通知を許可してください。');
        e.target.checked = false;
        prefs.browserPush = false;
      } else {
        prefs.browserPush = true;
        showToastNotification('ブラウザ通知を有効にしました！');
      }
    } else {
      prefs.browserPush = false;
    }
    saveNotificationPrefs(prefs);
  });

  document.getElementById('pref-study-nudge')?.addEventListener('change', (e) => {
    const prefs = getNotificationPrefs();
    prefs.studyNudge = e.target.checked;
    saveNotificationPrefs(prefs);
  });

  document.getElementById('pref-public-event-alert')?.addEventListener('change', (e) => {
    const prefs = getNotificationPrefs();
    prefs.publicEventAlert = e.target.checked;
    saveNotificationPrefs(prefs);
  });

  document.getElementById('pref-default-remind')?.addEventListener('change', (e) => {
    const prefs = getNotificationPrefs();
    prefs.defaultRemindMinutes = Number(e.target.value);
    saveNotificationPrefs(prefs);
  });

  // 通知クリック時の遷移＆削除
  document.getElementById('notif-list-container')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-delete-notif]');
    if (delBtn) {
      e.stopPropagation();
      const id = delBtn.dataset.deleteNotif;
      addLocalReadIds([id]);
      cachedNotifications = cachedNotifications.filter(n => n.id !== id);
      updateUnreadBadge();
      renderNotificationList();
      await supabaseClient.from('notifications').delete().eq('id', id);
      return;
    }

    const item = e.target.closest('.notif-item');
    if (!item) return;
    const notif = cachedNotifications.find(n => n.id === item.dataset.notifId);
    if (!notif) return;

    if (!notif.is_read) {
      notif.is_read = true;
      addLocalReadIds([notif.id]);
      updateUnreadBadge();
      renderNotificationList();
      const { error } = await supabaseClient
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notif.id);
      if (error) {
        console.error('Mark single read DB error:', error);
      }
    }

    popover.classList.add('hidden');

    const isFeedbackNotif =
      notif.link_type === 'feedback' ||
      notif.type === 'feedback' ||
      notif.type === 'feedback_reply' ||
      (notif.title && (notif.title.includes('ご意見') || notif.title.includes('リクエスト') || notif.title.includes('報告') || notif.title.includes('フィードバック')));

    const isCalendarNotif =
      notif.link_type === 'calendar' ||
      ['reminder', 'public_event', 'class_event'].includes(notif.type);

    if (notif.link_type === 'deck' && notif.link_id && handlers.openDeck) {
      await handlers.openDeck(notif.link_id);
    } else if (notif.link_type === 'stats') {
      switchDashboardSubView('stats', true);
      showView('dashboard');
    } else if (isFeedbackNotif) {
      switchDashboardSubView('feedback', true);
      showView('dashboard');
      if (window.refreshFeedbackView) await window.refreshFeedbackView();
    } else if (isCalendarNotif) {
      switchDashboardSubView('calendar', true);
      showView('dashboard');
      if (handlers.refreshCalendar) await handlers.refreshCalendar(notif.event_date);
    }
  });
}
