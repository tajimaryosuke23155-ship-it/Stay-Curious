// js/calendar.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { getNotificationPrefs, checkDueReminders, showToastNotification } from './notifications.js';

let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth(); // 0-11
let selectedDateStr = new Date().toISOString().slice(0, 10);
let calendarEvents = [];
let userRemindersMap = new Map(); // event_id -> reminder object
let userClasses = [];
let userDecks = [];

const CATEGORY_META = {
  exam: { label: '📝 定期テスト', badge: 'bg-rose-100 text-rose-800 border-rose-200', dot: 'bg-rose-500' },
  mock_exam: { label: '📊 模試', badge: 'bg-amber-100 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
  assignment: { label: '📌 課題・提出物', badge: 'bg-violet-100 text-violet-800 border-violet-200', dot: 'bg-violet-500' },
  event: { label: '🏫 学校行事', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' },
  personal: { label: '📘 個人予定', badge: 'bg-sky-100 text-sky-800 border-sky-200', dot: 'bg-sky-500' }
};

const VISIBILITY_META = {
  private: { label: '🔒 自分専用', class: 'bg-slate-100 text-slate-700' },
  class: { label: '🏫 クラス公開', class: 'bg-emerald-100 text-emerald-800' },
  public: { label: '🌐 学校全体公開', class: 'bg-indigo-100 text-indigo-800' }
};

function computeRemindAtIso(startDateStr, startTimeStr, minutesBefore) {
  // 時刻未指定（終日予定）の場合は当日朝8:00を基準にする
  const timePart = startTimeStr ? `${startTimeStr.slice(0, 5)}:00` : '08:00:00';
  const target = new Date(`${startDateStr}T${timePart}`);
  target.setMinutes(target.getMinutes() - Number(minutesBefore));
  return target.toISOString();
}

/**
 * カレンダーデータと関連マスタを取得して描画
 */
export async function refreshCalendar(jumpToDateStr = null) {
  if (!state.currentUser) return;

  if (jumpToDateStr) {
    selectedDateStr = jumpToDateStr;
    const d = new Date(jumpToDateStr);
    if (!isNaN(d)) {
      currentYear = d.getFullYear();
      currentMonth = d.getMonth();
    }
  }

  const [evRes, remRes, clsRes, deckRes] = await Promise.all([
    supabaseClient.from('calendar_events').select('*').order('start_date', { ascending: true }),
    supabaseClient.from('event_reminders').select('*').eq('user_id', state.currentUser.id),
    supabaseClient.from('class_members').select('class_id, classes(id, name)').eq('user_id', state.currentUser.id),
    supabaseClient.from('decks').select('id, title').eq('user_id', state.currentUser.id).order('created_at', { ascending: false })
  ]);

  calendarEvents = evRes.data || [];
  userRemindersMap = new Map((remRes.data || []).map(r => [r.event_id, r]));
  userClasses = (clsRes.data || []).map(m => m.classes).filter(Boolean);
  userDecks = deckRes.data || [];

  renderUpcomingCountdown();
  renderCalendarGrid();
  renderSelectedDayEvents();
}

/**
 * 直近の重要予定（模試・定期テストなど）カウントダウン表示
 */
function renderUpcomingCountdown() {
  const box = document.getElementById('calendar-upcoming-banner');
  if (!box) return;

  const todayStr = new Date().toISOString().slice(0, 10);
  const upcoming = calendarEvents
    .filter(e => e.end_date >= todayStr && (e.category === 'exam' || e.category === 'mock_exam' || e.visibility !== 'private'))
    .slice(0, 3);

  if (upcoming.length === 0) {
    box.innerHTML = `<p class="text-xs text-slate-400">直近の公開予定・テスト日程はまだ登録されていません。</p>`;
    return;
  }

  box.innerHTML = upcoming.map(ev => {
    const diffDays = Math.ceil((new Date(ev.start_date) - new Date(todayStr)) / (1000 * 60 * 60 * 24));
    const badgeText = diffDays <= 0 ? '本日開催！' : `あと ${diffDays} 日`;
    const meta = CATEGORY_META[ev.category] || CATEGORY_META.personal;
    return `
      <div data-jump-date="${ev.start_date}" class="cursor-pointer bg-white hover:bg-indigo-50/50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 transition">
        <div class="min-w-0">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}">${meta.label}</span>
          <p class="text-xs font-extrabold text-slate-900 truncate mt-1">${escapeHtml(ev.title)}</p>
          <p class="text-[11px] text-slate-500">${ev.start_date}${ev.end_date !== ev.start_date ? ` 〜 ${ev.end_date}` : ''}</p>
        </div>
        <span class="shrink-0 text-xs font-extrabold px-2.5 py-1 rounded-lg bg-indigo-600 text-white">${badgeText}</span>
      </div>
    `;
  }).join('');
}

/**
 * 月間カレンダーグリッド描画
 */
function renderCalendarGrid() {
  const titleEl = document.getElementById('calendar-month-label');
  const gridEl = document.getElementById('calendar-days-grid');
  if (!titleEl || !gridEl) return;

  titleEl.textContent = `${currentYear}年 ${currentMonth + 1}月`;

  const firstDayOfWeek = new Date(currentYear, currentMonth, 1).getDay();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const todayStr = new Date().toISOString().slice(0, 10);

  let html = '';
  for (let i = 0; i < firstDayOfWeek; i++) {
    html += `<div class="min-h-[78px] md:min-h-[92px] bg-slate-50/60 border-b border-r border-slate-100"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = dateStr === todayStr;
    const isSelected = dateStr === selectedDateStr;
    const dayEvents = calendarEvents.filter(e => e.start_date <= dateStr && e.end_date >= dateStr);

    const pills = dayEvents.slice(0, 2).map(ev => {
      const meta = CATEGORY_META[ev.category] || CATEGORY_META.personal;
      return `<div class="text-[10px] font-bold px-1.5 py-0.5 rounded truncate border ${meta.badge}">${escapeHtml(ev.title)}</div>`;
    }).join('');
    const more = dayEvents.length > 2 ? `<div class="text-[10px] text-slate-400 font-bold pl-1">+他${dayEvents.length - 2}件</div>` : '';

    html += `
      <button type="button" data-cal-date="${dateStr}"
        class="cal-day-cell min-h-[78px] md:min-h-[92px] p-1.5 border-b border-r border-slate-100 text-left flex flex-col gap-1 transition hover:bg-indigo-50/40 ${
          isSelected ? 'bg-indigo-50/80 ring-2 ring-inset ring-indigo-500' : 'bg-white'
        }">
        <span class="w-6 h-6 rounded-full text-xs font-extrabold flex items-center justify-center ${
          isToday ? 'bg-indigo-600 text-white' : 'text-slate-700'
        }">${day}</span>
        <div class="w-full space-y-0.5 overflow-hidden">${pills}${more}</div>
      </button>
    `;
  }

  gridEl.innerHTML = html;
}

/**
 * 選択中の日付の予定詳細リスト描画
 */
function renderSelectedDayEvents() {
  const headerEl = document.getElementById('calendar-selected-date-label');
  const listEl = document.getElementById('calendar-selected-events-list');
  if (!headerEl || !listEl) return;

  headerEl.textContent = `${selectedDateStr} の予定`;
  const dayEvents = calendarEvents.filter(e => e.start_date <= selectedDateStr && e.end_date >= selectedDateStr);

  if (dayEvents.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">この日の予定はありません。「＋ 予定を追加」から登録できます。</p>`;
    return;
  }

  listEl.innerHTML = dayEvents.map(ev => {
    const cat = CATEGORY_META[ev.category] || CATEGORY_META.personal;
    const vis = VISIBILITY_META[ev.visibility] || VISIBILITY_META.private;
    const isOwner = ev.creator_id === state.currentUser?.id;
    const reminder = userRemindersMap.get(ev.id);

    return `
      <div class="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full border ${cat.badge}">${cat.label}</span>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${vis.class}">${vis.label}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" data-toggle-remind="${ev.id}"
              class="text-xs font-bold px-2.5 py-1 rounded-lg border transition ${
                reminder
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-amber-50'
              }">
              ${reminder ? '🔔 リマインドON' : '🔕 リマインド設定'}
            </button>
            ${isOwner ? `
              <button type="button" data-delete-event="${ev.id}" class="text-xs font-bold text-rose-500 hover:bg-rose-50 px-2 py-1 rounded-lg transition">削除</button>
            ` : ''}
          </div>
        </div>
        <div>
          <h4 class="text-sm font-extrabold text-slate-900">${escapeHtml(ev.title)}</h4>
          <p class="text-xs text-slate-500 mt-0.5">
            🗓️ ${ev.start_date}${ev.end_date !== ev.start_date ? ` 〜 ${ev.end_date}` : ''}
            ${ev.start_time ? ` ・ ⏰ ${ev.start_time.slice(0, 5)}〜` : ' ・ 終日'}
          </p>
          ${ev.description ? `<p class="text-xs text-slate-600 mt-1.5 bg-slate-50 p-2.5 rounded-xl">${escapeHtml(ev.description)}</p>` : ''}
        </div>
        ${ev.linked_deck_id ? `
          <div class="pt-1">
            <button type="button" data-open-linked-deck="${ev.linked_deck_id}" class="text-xs font-bold text-indigo-600 hover:underline">
              📚 紐づけられた単語帳を開いて対策する →
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

/**
 * 予定追加モーダルを開く
 */
function openEventModal(defaultDate = selectedDateStr) {
  const modal = document.getElementById('calendar-event-modal');
  if (!modal) return;

  document.getElementById('cal-ev-title').value = '';
  document.getElementById('cal-ev-desc').value = '';
  document.getElementById('cal-ev-category').value = 'personal';
  document.getElementById('cal-ev-visibility').value = 'private';
  document.getElementById('cal-ev-class-wrap').classList.add('hidden');
  document.getElementById('cal-ev-start-date').value = defaultDate;
  document.getElementById('cal-ev-end-date').value = defaultDate;
  document.getElementById('cal-ev-start-time').value = '';

  const prefs = getNotificationPrefs();
  document.getElementById('cal-ev-remind').value = String(prefs.defaultRemindMinutes);

  // クラス選択肢
  const classSel = document.getElementById('cal-ev-class-id');
  classSel.innerHTML = userClasses.length > 0
    ? userClasses.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')
    : `<option value="">参加中のクラスがありません</option>`;

  // 単語帳リンク選択肢
  const deckSel = document.getElementById('cal-ev-linked-deck');
  deckSel.innerHTML = `<option value="">紐づけない</option>` +
    userDecks.map(d => `<option value="${d.id}">${escapeHtml(d.title)}</option>`).join('');

  modal.classList.remove('hidden');
}

/**
 * 公開予定・クラス予定作成時に他のメンバーへ新着通知を配る
 */
async function broadcastNewSharedEvent(eventRow) {
  let targetUserIds = [];

  if (eventRow.visibility === 'class' && eventRow.class_id) {
    const { data } = await supabaseClient
      .from('class_members')
      .select('user_id')
      .eq('class_id', eventRow.class_id);
    targetUserIds = (data || []).map(r => r.user_id).filter(id => id !== state.currentUser.id);
  } else if (eventRow.visibility === 'public') {
    const { data } = await supabaseClient
      .from('profiles')
      .select('id')
      .limit(500);
    targetUserIds = (data || []).map(r => r.id).filter(id => id !== state.currentUser.id);
  }

  if (targetUserIds.length === 0) return;

  const isPublic = eventRow.visibility === 'public';
  const rows = targetUserIds.map(uid => ({
    user_id: uid,
    type: isPublic ? 'public_event' : 'class_event',
    title: isPublic ? '🏫 学校全体の新しい予定が追加されました' : '🏫 クラスの新しい予定が追加されました',
    body: `「${eventRow.title}」（${eventRow.start_date}）`,
    link_type: 'calendar',
    link_id: eventRow.id,
    event_date: eventRow.start_date
  }));

  await supabaseClient.from('notifications').insert(rows);
}

/**
 * カレンダーイベントの初期化
 */
export function initCalendarEvents(handlers = {}) {
  document.getElementById('cal-prev-month-btn')?.addEventListener('click', () => {
    currentMonth--;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    renderCalendarGrid();
  });

  document.getElementById('cal-next-month-btn')?.addEventListener('click', () => {
    currentMonth++;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    renderCalendarGrid();
  });

  document.getElementById('cal-today-btn')?.addEventListener('click', () => {
    const now = new Date();
    currentYear = now.getFullYear();
    currentMonth = now.getMonth();
    selectedDateStr = now.toISOString().slice(0, 10);
    renderCalendarGrid();
    renderSelectedDayEvents();
  });

  document.getElementById('open-add-event-modal-btn')?.addEventListener('click', () => {
    openEventModal(selectedDateStr);
  });

  document.getElementById('close-cal-event-modal-btn')?.addEventListener('click', () => {
    document.getElementById('calendar-event-modal')?.classList.add('hidden');
  });

  // 公開範囲「クラス限定」選択時のみクラス選択欄を表示
  document.getElementById('cal-ev-visibility')?.addEventListener('change', (e) => {
    document.getElementById('cal-ev-class-wrap')?.classList.toggle('hidden', e.target.value !== 'class');
  });

  // 開始日変更時に終了日が前なら自動で合わせる
  document.getElementById('cal-ev-start-date')?.addEventListener('change', (e) => {
    const endInput = document.getElementById('cal-ev-end-date');
    if (endInput && endInput.value < e.target.value) {
      endInput.value = e.target.value;
    }
  });

  // 予定の保存処理
  document.getElementById('save-cal-event-btn')?.addEventListener('click', async () => {
    if (!state.currentUser) return;
    const title = document.getElementById('cal-ev-title').value.trim();
    const description = document.getElementById('cal-ev-desc').value.trim();
    const category = document.getElementById('cal-ev-category').value;
    const visibility = document.getElementById('cal-ev-visibility').value;
    const classId = visibility === 'class' ? document.getElementById('cal-ev-class-id').value : null;
    const startDate = document.getElementById('cal-ev-start-date').value;
    const endDate = document.getElementById('cal-ev-end-date').value || startDate;
    const startTime = document.getElementById('cal-ev-start-time').value || null;
    const remindVal = document.getElementById('cal-ev-remind').value;
    const linkedDeckId = document.getElementById('cal-ev-linked-deck').value || null;

    if (!title || !startDate) {
      return alert('タイトルと開始日を入力してください。');
    }
    if (visibility === 'class' && !classId) {
      return alert('公開先のクラスを選択してください。');
    }

    const { data: created, error } = await supabaseClient
      .from('calendar_events')
      .insert({
        creator_id: state.currentUser.id,
        title,
        description: description || null,
        category,
        visibility,
        class_id: classId,
        start_date: startDate,
        end_date: endDate < startDate ? startDate : endDate,
        start_time: startTime,
        is_all_day: !startTime,
        linked_deck_id: linkedDeckId
      })
      .select()
      .single();

    if (error) {
      return alert(`予定の保存に失敗しました: ${error.message}`);
    }

    // リマインド登録
    if (remindVal !== 'none') {
      const mins = Number(remindVal);
      await supabaseClient.from('event_reminders').insert({
        event_id: created.id,
        user_id: state.currentUser.id,
        remind_before_minutes: mins,
        remind_at: computeRemindAtIso(created.start_date, created.start_time, mins)
      });
    }

    // 公開予定なら関係者へ通知配信
    if (visibility === 'public' || visibility === 'class') {
      await broadcastNewSharedEvent(created);
    }

    document.getElementById('calendar-event-modal').classList.add('hidden');
    showToastNotification('📅 予定をカレンダーに登録しました！');
    await refreshCalendar(created.start_date);
    await checkDueReminders();
  });

  // 日付セルクリック
  document.getElementById('calendar-days-grid')?.addEventListener('click', (e) => {
    const cell = e.target.closest('.cal-day-cell');
    if (!cell) return;
    selectedDateStr = cell.dataset.calDate;
    renderCalendarGrid();
    renderSelectedDayEvents();
  });

  // 直近カウントダウンクリックでその日にジャンプ
  document.getElementById('calendar-upcoming-banner')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-jump-date]');
    if (!card) return;
    refreshCalendar(card.dataset.jumpDate);
  });

  // 予定詳細リスト内のアクション（リマインドON/OFF・削除・単語帳を開く）
  document.getElementById('calendar-selected-events-list')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-delete-event]');
    if (delBtn) {
      if (!confirm('この予定を削除しますか？')) return;
      await supabaseClient.from('calendar_events').delete().eq('id', delBtn.dataset.deleteEvent);
      await refreshCalendar();
      return;
    }

    const remBtn = e.target.closest('[data-toggle-remind]');
    if (remBtn) {
      const eventId = remBtn.dataset.toggleRemind;
      const existing = userRemindersMap.get(eventId);
      if (existing) {
        await supabaseClient.from('event_reminders').delete().eq('id', existing.id);
        showToastNotification('🔕 リマインドを解除しました');
      } else {
        const ev = calendarEvents.find(x => x.id === eventId);
        if (!ev) return;
        const mins = getNotificationPrefs().defaultRemindMinutes;
        await supabaseClient.from('event_reminders').insert({
          event_id: eventId,
          user_id: state.currentUser.id,
          remind_before_minutes: mins,
          remind_at: computeRemindAtIso(ev.start_date, ev.start_time, mins)
        });
        showToastNotification('🔔 リマインドを設定しました！');
      }
      await refreshCalendar();
      await checkDueReminders();
      return;
    }

    const deckBtn = e.target.closest('[data-open-linked-deck]');
    if (deckBtn && handlers.openDeck) {
      await handlers.openDeck(deckBtn.dataset.openLinkedDeck);
    }
  });
}
