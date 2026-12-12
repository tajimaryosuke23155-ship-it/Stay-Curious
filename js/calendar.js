// js/calendar.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { getNotificationPrefs, checkDueReminders, showToastNotification } from './notifications.js';

let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth(); // 0-11
let selectedDateStr = getLocalDateStr(new Date());
let calendarEvents = [];
let userRemindersMap = new Map(); // event_id -> reminder object
let userClasses = [];
let userDecks = [];
let studyCountByDate = {}; // 'YYYY-MM-DD' -> solved count
let deckProgressCache = new Map(); // deckId -> { totalCards, weakOrUnstudiedCount }
let activeCategoryFilter = 'all';

const CATEGORY_META = {
  exam: {
    label: '📝 定期テスト',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    bar: 'bg-rose-500 text-white border-rose-600',
    dot: 'bg-rose-500'
  },
  mock_exam: {
    label: '📊 模試',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    bar: 'bg-amber-500 text-white border-amber-600',
    dot: 'bg-amber-500'
  },
  assignment: {
    label: '📌 課題・提出物',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    bar: 'bg-violet-600 text-white border-violet-700',
    dot: 'bg-violet-500'
  },
  event: {
    label: '🏫 学校行事',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    bar: 'bg-emerald-600 text-white border-emerald-700',
    dot: 'bg-emerald-500'
  },
  personal: {
    label: '📘 個人予定',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    bar: 'bg-sky-600 text-white border-sky-700',
    dot: 'bg-sky-500'
  }
};

const VISIBILITY_META = {
  private: { label: '🔒 自分専用', class: 'bg-slate-100 text-slate-700' },
  class: { label: '🏫 クラス公開', class: 'bg-emerald-100 text-emerald-800' },
  public: { label: '🌐 学校全体公開', class: 'bg-indigo-100 text-indigo-800' }
};

function getLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPinStorageKey() {
  const uid = state.currentUser?.id || 'guest';
  return `sc_pinned_countdown_event_${uid}`;
}

export function getPinnedHomeEventId() {
  try {
    return localStorage.getItem(getPinStorageKey()) || null;
  } catch {
    return null;
  }
}

export function setPinnedHomeEventId(eventId) {
  try {
    if (eventId) localStorage.setItem(getPinStorageKey(), String(eventId));
    else localStorage.removeItem(getPinStorageKey());
  } catch {
    // ignore storage errors
  }
}

function computeRemindAtIso(startDateStr, startTimeStr, minutesBefore) {
  const timePart = startTimeStr ? `${startTimeStr.slice(0, 5)}:00` : '08:00:00';
  const target = new Date(`${startDateStr}T${timePart}`);
  target.setMinutes(target.getMinutes() - Number(minutesBefore));
  return target.toISOString();
}

function getFilteredEvents() {
  if (activeCategoryFilter === 'all') return calendarEvents;
  return calendarEvents.filter(e => e.category === activeCategoryFilter);
}

/**
 * 紐づけ単語帳の進捗（全枚数・未習熟枚数）を取得して逆算ペースを計算
 */
async function ensureLinkedDeckProgress(deckIds) {
  const uniqueIds = [...new Set((deckIds || []).filter(Boolean))].filter(id => !deckProgressCache.has(id));
  if (uniqueIds.length === 0 || !state.currentUser) return;

  const { data: cards } = await supabaseClient
    .from('cards')
    .select('id, deck_id')
    .in('deck_id', uniqueIds);

  const cardsList = cards || [];
  const cardIds = cardsList.map(c => c.id);

  let logsList = [];
  if (cardIds.length > 0) {
    const { data: logs } = await supabaseClient
      .from('learning_logs')
      .select('card_id, is_correct, reviewed_at')
      .eq('user_id', state.currentUser.id)
      .in('card_id', cardIds)
      .order('reviewed_at', { ascending: false });
    logsList = logs || [];
  }

  const latestByCard = new Map();
  logsList.forEach(l => {
    if (!latestByCard.has(l.card_id)) latestByCard.set(l.card_id, l.is_correct);
  });

  uniqueIds.forEach(dId => {
    const dCards = cardsList.filter(c => c.deck_id === dId);
    const totalCards = dCards.length;
    const unmastered = dCards.filter(c => latestByCard.get(c.id) !== true).length;
    deckProgressCache.set(dId, { totalCards, unmastered });
  });
}

/**
 * カレンダーデータと関連マスタを取得して描画
 */
export async function refreshCalendar(jumpToDateStr = null) {
  if (!state.currentUser) return;
  if (jumpToDateStr) {
    selectedDateStr = jumpToDateStr;
    const d = new Date(`${jumpToDateStr}T00:00:00`);
    if (!isNaN(d)) {
      currentYear = d.getFullYear();
      currentMonth = d.getMonth();
    }
  }

  // 直近180日分の学習ログも取得し、カレンダーの日付セルに学習数を反映
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - 180);

  const [evRes, remRes, clsRes, deckRes, logsRes] = await Promise.all([
    supabaseClient.from('calendar_events').select('*').order('start_date', { ascending: true }),
    supabaseClient.from('event_reminders').select('*').eq('user_id', state.currentUser.id),
    supabaseClient.from('class_members').select('class_id, classes(id, name)').eq('user_id', state.currentUser.id),
    supabaseClient.from('decks').select('id, title').eq('user_id', state.currentUser.id).order('created_at', { ascending: false }),
    supabaseClient.from('learning_logs').select('reviewed_at').eq('user_id', state.currentUser.id).gte('reviewed_at', sinceDate.toISOString())
  ]);

  calendarEvents = evRes.data || [];
  userRemindersMap = new Map((remRes.data || []).map(r => [r.event_id, r]));
  userClasses = (clsRes.data || []).map(m => m.classes).filter(Boolean);
  userDecks = deckRes.data || [];

  const counts = {};
  (logsRes.data || []).forEach(row => {
    if (!row.reviewed_at) return;
    const dStr = getLocalDateStr(new Date(row.reviewed_at));
    counts[dStr] = (counts[dStr] || 0) + 1;
  });
  studyCountByDate = counts;

  deckProgressCache.clear();
  const linkedIds = calendarEvents.map(e => e.linked_deck_id).filter(Boolean);
  await ensureLinkedDeckProgress(linkedIds);

  renderUpcomingCountdown();
  renderCalendarGrid();
  renderSelectedDayEvents();
}

/**
 * 直近の重要予定（ホーム固定予定を最優先＋模試・定期テストなど）カウントダウン表示
 */
function renderUpcomingCountdown() {
  const box = document.getElementById('calendar-upcoming-banner');
  if (!box) return;
  const todayStr = getLocalDateStr(new Date());
  const pinnedId = getPinnedHomeEventId();
  const futureEvents = calendarEvents.filter(e => e.end_date >= todayStr);

  const pinnedEv = pinnedId ? futureEvents.find(e => e.id === pinnedId) : null;
  const others = futureEvents
    .filter(e => e.id !== pinnedEv?.id && (e.category === 'exam' || e.category === 'mock_exam' || e.visibility !== 'private'))
    .slice(0, pinnedEv ? 2 : 3);
  const upcoming = pinnedEv ? [pinnedEv, ...others] : others;

  if (upcoming.length === 0) {
    box.innerHTML = `<p class="col-span-full text-xs text-slate-400 bg-white p-4 rounded-2xl border border-slate-200/80">直近の公開予定・テスト日程はまだ登録されていません。「＋ 予定を追加する」からテスト日を設定するとカウントダウンが表示されます。</p>`;
    return;
  }

  box.innerHTML = upcoming.map(ev => {
    const isPinned = ev.id === pinnedId;
    const diffDays = Math.ceil((new Date(`${ev.start_date}T00:00:00`) - new Date(`${todayStr}T00:00:00`)) / (1000 * 60 * 60 * 24));
    const badgeText = diffDays <= 0 ? '開催中・当日！' : `あと ${diffDays} 日`;
    const meta = CATEGORY_META[ev.category] || CATEGORY_META.personal;

    // 紐づけ単語帳がある場合の逆算ペースヒント
    let paceHintHtml = '';
    if (ev.linked_deck_id && deckProgressCache.has(ev.linked_deck_id)) {
      const prog = deckProgressCache.get(ev.linked_deck_id);
      if (prog.totalCards > 0) {
        if (prog.unmastered === 0) {
          paceHintHtml = `<p class="text-[11px] font-bold text-emerald-600 mt-1">✨ 紐づけ単語帳 全${prog.totalCards}枚マスター済み！</p>`;
        } else {
          const daysLeft = Math.max(1, diffDays);
          const perDay = Math.ceil(prog.unmastered / daysLeft);
          paceHintHtml = `<p class="text-[11px] font-bold text-indigo-600 mt-1 tabular-nums">🎯 残り${prog.unmastered}枚 → 1日${perDay}枚ペース</p>`;
        }
      }
    }

    return `
      <div data-jump-date="${ev.start_date}" class="cursor-pointer bg-white hover:bg-indigo-50/40 active:scale-[0.99] border ${isPinned ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-200/80'} rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 shadow-2xs transition">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${isPinned ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-600 text-white">📌 ホーム固定中</span>` : ''}
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}">${meta.label}</span>
          </div>
          <p class="text-xs sm:text-sm font-extrabold text-slate-900 truncate mt-1.5">${escapeHtml(ev.title)}</p>
          <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">${ev.start_date}${ev.end_date !== ev.start_date ? ` 〜 ${ev.end_date}` : ''}</p>
          ${paceHintHtml}
        </div>
        <span class="shrink-0 text-xs font-black px-3 py-2 rounded-xl tabular-nums ${isPinned ? 'bg-indigo-600 text-white' : diffDays <= 3 ? 'bg-rose-600 text-white' : 'bg-slate-800 text-white'}">${badgeText}</span>
      </div>
    `;
  }).join('');
}

/**
 * 週ごとのスパンバー（複数日予定を一続きの帯で描画）＋日別学習数バッジ対応の月間カレンダー描画
 */
function renderCalendarGrid() {
  const titleEl = document.getElementById('calendar-month-label');
  const gridEl = document.getElementById('calendar-days-grid');
  if (!titleEl || !gridEl) return;

  titleEl.textContent = `${currentYear}年 ${currentMonth + 1}月`;

  const firstDay = new Date(currentYear, currentMonth, 1);
  const firstDayOfWeek = firstDay.getDay();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const todayStr = getLocalDateStr(new Date());
  const pinnedId = getPinnedHomeEventId();
  const visibleEvents = getFilteredEvents();

  const totalSlots = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;
  const weeks = [];
  for (let slot = 0; slot < totalSlots; slot += 7) {
    const weekDays = [];
    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const dayNum = slot + dIdx - firstDayOfWeek + 1;
      const dateObj = new Date(currentYear, currentMonth, dayNum);
      weekDays.push({
        dateStr: getLocalDateStr(dateObj),
        dayNum: dateObj.getDate(),
        isCurrentMonth: dateObj.getMonth() === currentMonth,
        weekday: dIdx
      });
    }
    weeks.push(weekDays);
  }

  const MAX_LANES = 3;
  const weeksHtml = weeks.map(week => {
    const weekStartStr = week[0].dateStr;
    const weekEndStr = week[6].dateStr;

    const weekEvents = visibleEvents
      .filter(ev => ev.start_date <= weekEndStr && ev.end_date >= weekStartStr)
      .sort((a, b) => {
        if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
        const durA = new Date(a.end_date) - new Date(a.start_date);
        const durB = new Date(b.end_date) - new Date(b.start_date);
        return durB - durA;
      });

    const lanes = [];
    const placedSegments = [];
    const overflowCountByCol = [0, 0, 0, 0, 0, 0, 0];

    weekEvents.forEach(ev => {
      let startCol = 0;
      let endCol = 6;
      for (let c = 0; c < 7; c++) {
        if (week[c].dateStr <= ev.start_date) startCol = c;
        if (week[c].dateStr <= ev.end_date) endCol = c;
      }

      let assignedLane = -1;
      for (let l = 0; l < lanes.length; l++) {
        if (lanes[l] < startCol) {
          assignedLane = l;
          lanes[l] = endCol;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = lanes.length;
        lanes.push(endCol);
      }

      if (assignedLane < MAX_LANES) {
        placedSegments.push({
          ev,
          startCol,
          endCol,
          span: endCol - startCol + 1,
          lane: assignedLane,
          continuesLeft: ev.start_date < weekStartStr,
          continuesRight: ev.end_date > weekEndStr
        });
      } else {
        for (let c = startCol; c <= endCol; c++) {
          overflowCountByCol[c]++;
        }
      }
    });

    const usedLanesCount = Math.min(lanes.length, MAX_LANES);

    // 1. 背景の7日分セル（クリック選択・日付バッジ・その日の学習数）
    const bgCellsHtml = week.map(day => {
      const isToday = day.dateStr === todayStr;
      const isSelected = day.dateStr === selectedDateStr;
      const solvedCnt = studyCountByDate[day.dateStr] || 0;
      const dayTextColor = !day.isCurrentMonth
        ? 'text-slate-300'
        : day.weekday === 0
          ? 'text-rose-500'
          : day.weekday === 6
            ? 'text-indigo-600'
            : 'text-slate-700';

      const studyPill = solvedCnt > 0
        ? `<span class="text-[9px] sm:text-[10px] font-extrabold px-1 sm:px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70 tabular-nums leading-tight" title="この日の学習数: ${solvedCnt}問">${solvedCnt}<span class="hidden sm:inline">問</span></span>`
        : '';

      return `
        <button type="button" data-cal-date="${day.dateStr}"
          class="cal-day-cell min-h-[84px] sm:min-h-[96px] md:min-h-[110px] p-1 sm:p-1.5 border-r last:border-r-0 border-slate-100 text-left flex flex-col justify-between transition focus:outline-none ${
            isSelected
              ? 'bg-indigo-50/75 ring-2 ring-inset ring-indigo-500'
              : day.isCurrentMonth
                ? 'bg-white hover:bg-slate-50/90'
                : 'bg-slate-50/50 hover:bg-slate-100/60'
          }">
          <div class="w-full flex items-center justify-between gap-0.5">
            <span class="w-5 h-5 sm:w-6 sm:h-6 rounded-full text-[11px] sm:text-xs font-extrabold flex items-center justify-center shrink-0 ${
              isToday ? 'bg-indigo-600 text-white shadow-2xs' : dayTextColor
            }">${day.dayNum}</span>
            ${studyPill}
          </div>
          <span class="text-[9px] sm:text-[10px] font-bold text-slate-400 pl-0.5 h-3.5 truncate">
            ${overflowCountByCol[day.weekday] > 0 ? `+${overflowCountByCol[day.weekday]}件` : ''}
          </span>
        </button>
      `;
    }).join('');

    // 2. 前面のスパンバーレイヤー（複数日を1本の帯として連結描画）
    const barsHtml = placedSegments.map(seg => {
      const { ev, startCol, span, lane, continuesLeft, continuesRight } = seg;
      const meta = CATEGORY_META[ev.category] || CATEGORY_META.personal;
      const isPinned = ev.id === pinnedId;
      const isMultiDay = ev.start_date !== ev.end_date;

      const leftPct = (startCol / 7) * 100;
      const widthPct = (span / 7) * 100;
      const topPx = 28 + lane * 21;

      const radiusCls = `${continuesLeft ? 'rounded-l-none ml-0' : 'rounded-l-md ml-0.5 sm:ml-1'} ${continuesRight ? 'rounded-r-none mr-0' : 'rounded-r-md mr-0.5 sm:mr-1'}`;
      const barStyleCls = isMultiDay
        ? `${meta.bar} shadow-2xs`
        : `${meta.badge} border`;

      return `
        <div data-bar-date="${ev.start_date < weekStartStr ? weekStartStr : ev.start_date}"
          style="left: ${leftPct}%; width: ${widthPct}%; top: ${topPx}px;"
          title="${escapeHtml(ev.title)}（${ev.start_date}〜${ev.end_date}）"
          class="cal-span-bar absolute h-[18px] sm:h-[19px] px-1 sm:px-1.5 text-[9px] sm:text-[10px] font-extrabold leading-[18px] sm:leading-[19px] truncate cursor-pointer pointer-events-auto transition hover:brightness-95 ${radiusCls} ${barStyleCls}">
          ${isPinned ? '📌' : ''}${escapeHtml(ev.title)}
        </div>
      `;
    }).join('');

    const extraMinHeight = usedLanesCount >= 3 ? 'min-h-[104px] md:min-h-[114px]' : '';

    return `
      <div class="relative ${extraMinHeight}">
        <div class="grid grid-cols-7">${bgCellsHtml}</div>
        <div class="absolute inset-x-0 top-0 pointer-events-none">${barsHtml}</div>
      </div>
    `;
  }).join('');

  gridEl.innerHTML = weeksHtml;
}

/**
 * 選択中の日付の予定詳細＋その日の学習実績＋逆算ペースガイド描画
 */
function renderSelectedDayEvents() {
  const headerEl = document.getElementById('calendar-selected-date-label');
  const listEl = document.getElementById('calendar-selected-events-list');
  if (!headerEl || !listEl) return;

  const dObj = new Date(`${selectedDateStr}T00:00:00`);
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
  const solvedCnt = studyCountByDate[selectedDateStr] || 0;
  const formattedLabel = !isNaN(dObj)
    ? `${dObj.getFullYear()}年${dObj.getMonth() + 1}月${dObj.getDate()}日（${dayNames[dObj.getDay()]}）`
    : selectedDateStr;

  headerEl.innerHTML = `
    <span class="inline-flex flex-wrap items-center gap-2">
      <span>${formattedLabel} の予定</span>
      ${solvedCnt > 0
        ? `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">✅ この日の学習: ${solvedCnt}問</span>`
        : ''}
    </span>
  `;

  const dayEvents = getFilteredEvents().filter(e => e.start_date <= selectedDateStr && e.end_date >= selectedDateStr);
  const pinnedId = getPinnedHomeEventId();
  const todayStr = getLocalDateStr(new Date());

  if (dayEvents.length === 0) {
    listEl.innerHTML = `
      <div class="py-7 text-center space-y-2 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
        <p class="text-xs font-bold text-slate-400">この日の予定はまだ登録されていません</p>
        <button type="button" onclick="document.getElementById('cal-quick-add-selected-btn').click()"
          class="text-xs font-extrabold text-indigo-600 hover:underline py-1 px-3">
          ＋ この日に予定を登録する
        </button>
      </div>
    `;
    return;
  }

  listEl.innerHTML = dayEvents.map(ev => {
    const cat = CATEGORY_META[ev.category] || CATEGORY_META.personal;
    const vis = VISIBILITY_META[ev.visibility] || VISIBILITY_META.private;
    const isOwner = ev.creator_id === state.currentUser?.id;
    const reminder = userRemindersMap.get(ev.id);
    const isPinned = ev.id === pinnedId;

    // 紐づけ単語帳の対策ガイド＆逆算ペース
    let linkedDeckBoxHtml = '';
    if (ev.linked_deck_id) {
      const prog = deckProgressCache.get(ev.linked_deck_id);
      const diffDays = Math.ceil((new Date(`${ev.start_date}T00:00:00`) - new Date(`${todayStr}T00:00:00`)) / (1000 * 60 * 60 * 24));
      let paceText = '';
      if (prog && prog.totalCards > 0) {
        if (prog.unmastered === 0) {
          paceText = `全${prog.totalCards}枚を習得済みです！仕上げの総復習をしましょう。`;
        } else if (diffDays > 0) {
          const perDay = Math.ceil(prog.unmastered / diffDays);
          paceText = `本番まであと${diffDays}日 ・ 未習得 ${prog.unmastered}/${prog.totalCards}枚 → 1日 ${perDay}枚 ペースで完了！`;
        } else {
          paceText = `未習得 ${prog.unmastered}/${prog.totalCards}枚 を直前チェック！`;
        }
      }

      linkedDeckBoxHtml = `
        <div class="mt-2.5 p-3 rounded-xl bg-indigo-50/80 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="space-y-0.5 min-w-0">
            <p class="text-xs font-extrabold text-indigo-950">📚 対策単語帳が紐づけられています</p>
            ${paceText ? `<p class="text-[11px] font-bold text-indigo-700">${paceText}</p>` : ''}
          </div>
          <button type="button" data-open-linked-deck="${ev.linked_deck_id}"
            class="shrink-0 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-extrabold px-4 py-2 rounded-xl shadow-2xs transition text-center">
            今すぐ対策する →
          </button>
        </div>
      `;
    }

    return `
      <div class="p-4 rounded-2xl border ${isPinned ? 'border-indigo-300 bg-indigo-50/20' : 'border-slate-200 bg-white'} space-y-2.5 shadow-2xs">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            ${isPinned ? `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-indigo-600 text-white">📌 ホーム固定中</span>` : ''}
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full border ${cat.badge}">${cat.label}</span>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${vis.class}">${vis.label}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-toggle-pin="${ev.id}"
              class="text-xs font-bold px-2.5 py-1.5 rounded-lg border transition ${
                isPinned
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
              }">
              ${isPinned ? '📌 固定解除' : '📌 ホーム固定'}
            </button>
            <button type="button" data-toggle-remind="${ev.id}"
              class="text-xs font-bold px-2.5 py-1.5 rounded-lg border transition ${
                reminder
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-amber-50'
              }">
              ${reminder ? '🔔 リマインドON' : '🔕 リマインド'}
            </button>
            ${isOwner ? `
              <button type="button" data-edit-event="${ev.id}" class="text-xs font-bold text-slate-600 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition">編集</button>
              <button type="button" data-delete-event="${ev.id}" class="text-xs font-bold text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg transition">削除</button>
            ` : ''}
          </div>
        </div>
        <div>
          <h4 class="text-sm sm:text-base font-extrabold text-slate-900">${escapeHtml(ev.title)}</h4>
          <p class="text-xs text-slate-500 mt-0.5 tabular-nums">
            🗓️ ${ev.start_date}${ev.end_date !== ev.start_date ? ` 〜 ${ev.end_date}` : ''}
            ${ev.start_time ? ` ・ ⏰ ${ev.start_time.slice(0, 5)}〜` : ' ・ 終日'}
          </p>
          ${ev.description ? `<p class="text-xs text-slate-600 mt-2 bg-slate-50 p-3 rounded-xl leading-relaxed">${escapeHtml(ev.description)}</p>` : ''}
        </div>
        ${linkedDeckBoxHtml}
      </div>
    `;
  }).join('');
}

/**
 * 予定追加・編集モーダルを開く
 */
function openEventModal(defaultDate = selectedDateStr, editEventObj = null) {
  const modal = document.getElementById('calendar-event-modal');
  if (!modal) return;

  const modalTitle = document.getElementById('cal-ev-modal-title');
  const saveBtn = document.getElementById('save-cal-event-btn');
  const editIdInput = document.getElementById('cal-ev-edit-id');
  const pinCheckbox = document.getElementById('cal-ev-pin-home');

  const classSel = document.getElementById('cal-ev-class-id');
  classSel.innerHTML = userClasses.length > 0
    ? userClasses.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')
    : `<option value="">参加中のクラスがありません</option>`;

  const deckSel = document.getElementById('cal-ev-linked-deck');
  deckSel.innerHTML = `<option value="">紐づけない</option>` +
    userDecks.map(d => `<option value="${d.id}">${escapeHtml(d.title)}</option>`).join('');

  if (editEventObj) {
    if (modalTitle) modalTitle.textContent = '✏️ 予定を編集';
    if (saveBtn) saveBtn.textContent = '変更を保存する';
    if (editIdInput) editIdInput.value = editEventObj.id;

    document.getElementById('cal-ev-title').value = editEventObj.title || '';
    document.getElementById('cal-ev-desc').value = editEventObj.description || '';
    document.getElementById('cal-ev-category').value = editEventObj.category || 'personal';
    document.getElementById('cal-ev-visibility').value = editEventObj.visibility || 'private';
    document.getElementById('cal-ev-class-wrap').classList.toggle('hidden', editEventObj.visibility !== 'class');
    if (editEventObj.class_id) classSel.value = editEventObj.class_id;

    document.getElementById('cal-ev-start-date').value = editEventObj.start_date;
    document.getElementById('cal-ev-end-date').value = editEventObj.end_date || editEventObj.start_date;
    document.getElementById('cal-ev-start-time').value = editEventObj.start_time ? editEventObj.start_time.slice(0, 5) : '';
    deckSel.value = editEventObj.linked_deck_id || '';

    const rem = userRemindersMap.get(editEventObj.id);
    document.getElementById('cal-ev-remind').value = rem ? String(rem.remind_before_minutes) : 'none';
    if (pinCheckbox) pinCheckbox.checked = getPinnedHomeEventId() === editEventObj.id;
  } else {
    if (modalTitle) modalTitle.textContent = '📅 新しい予定を登録';
    if (saveBtn) saveBtn.textContent = '予定を登録する';
    if (editIdInput) editIdInput.value = '';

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
    if (pinCheckbox) pinCheckbox.checked = false;
  }

  modal.classList.remove('hidden');
}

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
    selectedDateStr = getLocalDateStr(now);
    renderCalendarGrid();
    renderSelectedDayEvents();
  });

  document.getElementById('open-add-event-modal-btn')?.addEventListener('click', () => {
    openEventModal(selectedDateStr, null);
  });

  document.getElementById('cal-quick-add-selected-btn')?.addEventListener('click', () => {
    openEventModal(selectedDateStr, null);
  });

  document.getElementById('close-cal-event-modal-btn')?.addEventListener('click', () => {
    document.getElementById('calendar-event-modal')?.classList.add('hidden');
  });

  document.querySelectorAll('.cal-cat-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCategoryFilter = btn.dataset.calCatFilter || 'all';
      document.querySelectorAll('.cal-cat-filter-btn').forEach(b => {
        const active = b.dataset.calCatFilter === activeCategoryFilter;
        b.className = active
          ? 'cal-cat-filter-btn px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-slate-900 text-white transition'
          : 'cal-cat-filter-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 transition';
      });
      renderCalendarGrid();
      renderSelectedDayEvents();
    });
  });

  document.getElementById('cal-ev-visibility')?.addEventListener('change', (e) => {
    document.getElementById('cal-ev-class-wrap')?.classList.toggle('hidden', e.target.value !== 'class');
  });

  document.getElementById('cal-ev-start-date')?.addEventListener('change', (e) => {
    const endInput = document.getElementById('cal-ev-end-date');
    if (endInput && endInput.value < e.target.value) {
      endInput.value = e.target.value;
    }
  });

  document.getElementById('save-cal-event-btn')?.addEventListener('click', async () => {
    if (!state.currentUser) return;
    const editId = document.getElementById('cal-ev-edit-id')?.value || '';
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
    const pinToHome = Boolean(document.getElementById('cal-ev-pin-home')?.checked);

    if (!title || !startDate) {
      return alert('タイトルと開始日を入力してください。');
    }
    if (visibility === 'class' && !classId) {
      return alert('公開先のクラスを選択してください。');
    }

    const payload = {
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
    };

    let savedEvent = null;
    if (editId) {
      const { data, error } = await supabaseClient
        .from('calendar_events')
        .update(payload)
        .eq('id', editId)
        .select()
        .single();
      if (error) return alert(`予定の更新に失敗しました: ${error.message}`);
      savedEvent = data;
    } else {
      const { data, error } = await supabaseClient
        .from('calendar_events')
        .insert({ ...payload, creator_id: state.currentUser.id })
        .select()
        .single();
      if (error) return alert(`予定の保存に失敗しました: ${error.message}`);
      savedEvent = data;
    }

    if (pinToHome) {
      setPinnedHomeEventId(savedEvent.id);
    } else if (getPinnedHomeEventId() === savedEvent.id) {
      setPinnedHomeEventId(null);
    }

    const existingRem = userRemindersMap.get(savedEvent.id);
    if (remindVal === 'none') {
      if (existingRem) {
        await supabaseClient.from('event_reminders').delete().eq('id', existingRem.id);
      }
    } else {
      const mins = Number(remindVal);
      const remindPayload = {
        event_id: savedEvent.id,
        user_id: state.currentUser.id,
        remind_before_minutes: mins,
        remind_at: computeRemindAtIso(savedEvent.start_date, savedEvent.start_time, mins)
      };
      if (existingRem) {
        await supabaseClient.from('event_reminders').update(remindPayload).eq('id', existingRem.id);
      } else {
        await supabaseClient.from('event_reminders').insert(remindPayload);
      }
    }

    if (!editId && (visibility === 'public' || visibility === 'class')) {
      await broadcastNewSharedEvent(savedEvent);
    }

    document.getElementById('calendar-event-modal').classList.add('hidden');
    showToastNotification(editId ? '✏️ 予定を更新しました！' : '📅 予定をカレンダーに登録しました！');
    await refreshCalendar(savedEvent.start_date);
    await checkDueReminders();
  });

  document.getElementById('calendar-days-grid')?.addEventListener('click', (e) => {
    const bar = e.target.closest('.cal-span-bar');
    if (bar && bar.dataset.barDate) {
      selectedDateStr = bar.dataset.barDate;
      renderCalendarGrid();
      renderSelectedDayEvents();
      return;
    }
    const cell = e.target.closest('.cal-day-cell');
    if (!cell) return;
    selectedDateStr = cell.dataset.calDate;
    renderCalendarGrid();
    renderSelectedDayEvents();
  });

  document.getElementById('calendar-upcoming-banner')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-jump-date]');
    if (!card) return;
    refreshCalendar(card.dataset.jumpDate);
  });

  document.getElementById('calendar-selected-events-list')?.addEventListener('click', async (e) => {
    const pinBtn = e.target.closest('[data-toggle-pin]');
    if (pinBtn) {
      const eventId = pinBtn.dataset.togglePin;
      if (getPinnedHomeEventId() === eventId) {
        setPinnedHomeEventId(null);
        showToastNotification('📌 ホーム画面のカウントダウン固定を解除しました');
      } else {
        setPinnedHomeEventId(eventId);
        showToastNotification('📌 この予定をホーム画面のカウントダウンに固定しました！');
      }
      renderUpcomingCountdown();
      renderCalendarGrid();
      renderSelectedDayEvents();
      return;
    }

    const editBtn = e.target.closest('[data-edit-event]');
    if (editBtn) {
      const ev = calendarEvents.find(x => x.id === editBtn.dataset.editEvent);
      if (ev) openEventModal(ev.start_date, ev);
      return;
    }

    const delBtn = e.target.closest('[data-delete-event]');
    if (delBtn) {
      const targetId = delBtn.dataset.deleteEvent;
      if (!confirm('この予定を削除しますか？')) return;
      await supabaseClient.from('calendar_events').delete().eq('id', targetId);
      if (getPinnedHomeEventId() === targetId) setPinnedHomeEventId(null);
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
