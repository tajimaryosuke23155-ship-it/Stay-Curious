// js/achievements.js
import { escapeHtml } from './config.js';

export const AVATAR_EMOJIS = [
  '🦉', '🦊', '🐱', '🐶', '🐼', '🦁', '🐧', '🦄',
  '🚀', '📚', '🎓', '🔥', '⚡', '🌟', '🍀', '🎯'
];

export const AVATAR_COLORS = [
  { id: 'indigo', label: 'インディゴ', bg: 'bg-indigo-100', text: 'text-indigo-700', ring: 'ring-indigo-400', badge: 'bg-indigo-600' },
  { id: 'emerald', label: 'エメラルド', bg: 'bg-emerald-100', text: 'text-emerald-700', ring: 'ring-emerald-400', badge: 'bg-emerald-600' },
  { id: 'amber', label: 'アンバー', bg: 'bg-amber-100', text: 'text-amber-700', ring: 'ring-amber-400', badge: 'bg-amber-500' },
  { id: 'rose', label: 'ローズ', bg: 'bg-rose-100', text: 'text-rose-700', ring: 'ring-rose-400', badge: 'bg-rose-600' },
  { id: 'violet', label: 'バイオレット', bg: 'bg-violet-100', text: 'text-violet-700', ring: 'ring-violet-400', badge: 'bg-violet-600' },
  { id: 'sky', label: 'スカイ', bg: 'bg-sky-100', text: 'text-sky-700', ring: 'ring-sky-400', badge: 'bg-sky-600' }
];

export function getAvatarStyle(colorId) {
  return AVATAR_COLORS.find(c => c.id === colorId) || AVATAR_COLORS[0];
}

// ==========================================
// 段階定義（ブロンズ等なし・純粋な数値ステップ）
// ==========================================
const STREAK_DAYS_STEPS = [3, 5, 7, 10, 14, 21, 30, 45, 60, 75, 90, 100, 120, 150, 180, 200, 250, 300, 365, 500, 730, 1000];
const STREAK_WEEKS_STEPS = [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 30, 36, 40, 48, 52, 65, 78, 90, 104];

const SOLVED_STEPS = [10, 30, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000];
const CREATED_CARDS_STEPS = [10, 30, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000, 50000];
const DECK_COUNT_STEPS = [1, 3, 5, 10, 15, 20, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500, 1000];

export function buildAllBadgesCatalog() {
  const list = [];

  // 1. 学習・はじめて＆特別達成（10個）
  const milestones = [
    { id: 'first_study', group: 'learning', subGroup: 'はじめて', emoji: '🌱', numberText: '初学習', title: '最初の学習', desc: '初めてカードを1問解いた' },
    { id: 'first_deck', group: 'learning', subGroup: 'はじめて', emoji: '🃏', numberText: '初セット', title: '最初のセット作成', desc: '初めて単語帳セットを作成した' },
    { id: 'first_test_complete', group: 'learning', subGroup: 'はじめて', emoji: '📝', numberText: '初完走', title: '最初のセット完走・テスト', desc: '1つのセットで5問以上連続演習した' },
    { id: 'first_folder', group: 'learning', subGroup: 'はじめて', emoji: '📁', numberText: '初フォルダ', title: '最初のフォルダ作成', desc: '初めてフォルダを作成した' },
    { id: 'first_class_create', group: 'learning', subGroup: 'はじめて', emoji: '🏫', numberText: '初クラス', title: '最初のクラス作成', desc: '初めてクラスを作成した' },
    { id: 'first_class_join', group: 'learning', subGroup: 'はじめて', emoji: '🤝', numberText: '初参加', title: '最初のクラス参加', desc: '初めて他の人のクラスに参加した' },
    { id: 'first_saved_deck', group: 'learning', subGroup: 'はじめて', emoji: '⭐', numberText: '初保存', title: '最初のセット保存', desc: '初めて公開セットを保存した' },
    { id: 'first_daily_goal', group: 'learning', subGroup: '達成', emoji: '🎯', numberText: '100%', title: '最初のデイリー目標達成', desc: '1日の目標問題数を達成した' },
    { id: 'perfect_session', group: 'learning', subGroup: '達成', emoji: '💯', numberText: '全問正解', title: 'パーフェクト達成', desc: '10問以上のセットで正答率100%を記録' },
    { id: 'early_bird_study', group: 'learning', subGroup: '習慣', emoji: '🌅', numberText: '朝活', title: '朝活学習デビュー', desc: '朝5時〜9時の間に学習した' }
  ];
  list.push(...milestones);

  // 2. 連続学習記録（日数 22個 + 週数 20個）
  STREAK_DAYS_STEPS.forEach(days => {
    list.push({
      id: `streak_days_${days}`,
      group: 'streak',
      subGroup: '連続日数',
      emoji: '🔥',
      numberText: `${days.toLocaleString()}日`,
      title: `${days.toLocaleString()}日連続学習`,
      desc: `${days.toLocaleString()}日間途切れずに学習を継続`,
      metricKey: 'maxStreakDays',
      threshold: days
    });
  });

  STREAK_WEEKS_STEPS.forEach(weeks => {
    list.push({
      id: `streak_weeks_${weeks}`,
      group: 'streak',
      subGroup: '連続週数',
      emoji: '🗓️',
      numberText: `${weeks}週`,
      title: `${weeks}週連続学習`,
      desc: `${weeks}週間（${weeks * 7}日）連続で学習を継続`,
      metricKey: 'maxStreakWeeks',
      threshold: weeks
    });
  });

  // 3. 通算マイルストーン（80個）
  SOLVED_STEPS.forEach(cnt => {
    list.push({
      id: `total_solved_${cnt}`,
      group: 'cumulative',
      subGroup: '解答数',
      emoji: '📖',
      numberText: `${cnt.toLocaleString()}問`,
      title: `累計 ${cnt.toLocaleString()}問 解答`,
      desc: `これまでに合計${cnt.toLocaleString()}問の問題を解いた`,
      metricKey: 'totalSolved',
      threshold: cnt
    });
  });

  CREATED_CARDS_STEPS.forEach(cnt => {
    list.push({
      id: `total_cards_${cnt}`,
      group: 'cumulative',
      subGroup: '作成カード',
      emoji: '✏️',
      numberText: `${cnt.toLocaleString()}枚`,
      title: `カード ${cnt.toLocaleString()}枚 作成`,
      desc: `これまでに合計${cnt.toLocaleString()}枚のカードを作成した`,
      metricKey: 'totalCreatedCards',
      threshold: cnt
    });
  });

  DECK_COUNT_STEPS.forEach(cnt => {
    list.push({
      id: `created_decks_${cnt}`,
      group: 'cumulative',
      subGroup: '作成セット',
      emoji: '📚',
      numberText: `${cnt.toLocaleString()}個`,
      title: `セット ${cnt.toLocaleString()}個 作成`,
      desc: `単語帳セットを合計${cnt.toLocaleString()}個作成した`,
      metricKey: 'totalCreatedDecks',
      threshold: cnt
    });
  });

  DECK_COUNT_STEPS.forEach(cnt => {
    list.push({
      id: `studied_decks_${cnt}`,
      group: 'cumulative',
      subGroup: '学習セット',
      emoji: '🎓',
      numberText: `${cnt.toLocaleString()}個`,
      title: `セット ${cnt.toLocaleString()}個 学習`,
      desc: `合計${cnt.toLocaleString()}種類のセットで学習した`,
      metricKey: 'totalStudiedDecks',
      threshold: cnt
    });
  });

  return list;
}

export const ALL_BADGES_CATALOG = buildAllBadgesCatalog();

function toYmd(isoOrDate) {
  if (!isoOrDate) return null;
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function loadStoredEarnedDates(userId) {
  try {
    const raw = localStorage.getItem(`sc_badge_earned_dates_${userId || 'guest'}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStoredEarnedDates(userId, mapObj) {
  try {
    localStorage.setItem(`sc_badge_earned_dates_${userId || 'guest'}`, JSON.stringify(mapObj));
  } catch {
    // ignore
  }
}

/**
 * 過去全履歴から各バッジの獲得日（YYYY-MM-DD）を自動算出し、永続保存とマージして返す
 */
export function evaluateAllBadgesWithDates({
  userId,
  logsAsc = [],        // reviewed_at 昇順の学習ログ
  myDecksAsc = [],     // created_at 昇順の自分作成セット
  myCardsAsc = [],     // created_at 昇順の自分作成カード
  foldersAsc = [],     // created_at 昇順の自分作成フォルダ
  ownedClassesAsc = [],// created_at 昇順の自分作成クラス
  joinedClassesAsc = [],// created_at 昇順の他者クラス参加履歴
  savedDecksAsc = [],  // created_at 昇順の保存済みセット
  dailyGoal = 20
}) {
  const storedDates = loadStoredEarnedDates(userId);
  const computedDates = {};
  const todayStr = toYmd(new Date());

  const recordDate = (badgeId, dateStr) => {
    if (!dateStr) return;
    if (!computedDates[badgeId] || dateStr < computedDates[badgeId]) {
      computedDates[badgeId] = dateStr;
    }
  };

  // --- A. 学習ログ（昇順）から獲得日を逆算 ---
  const studiedDeckSet = new Set();
  const dailyCountMap = {};
  const deckSessionStats = {}; // deckId -> { total, correct, lastDate }
  const activeDatesAsc = [];
  const activeDateSeen = new Set();

  logsAsc.forEach((log, idx) => {
    const dStr = toYmd(log.reviewed_at);
    if (!dStr) return;

    // 1. 最初の学習
    if (idx === 0) recordDate('first_study', dStr);

    // 2. 朝活学習（5時〜9時）
    const hour = new Date(log.reviewed_at).getHours();
    if (hour >= 5 && hour < 9) recordDate('early_bird_study', dStr);

    // 3. 累計解答数ステップ
    const solvedSoFar = idx + 1;
    SOLVED_STEPS.forEach(step => {
      if (solvedSoFar === step) recordDate(`total_solved_${step}`, dStr);
    });

    // 4. 学習したセット数ステップ
    const deckId = log.cards?.deck_id;
    if (deckId) {
      if (!studiedDeckSet.has(deckId)) {
        studiedDeckSet.add(deckId);
        const cnt = studiedDeckSet.size;
        DECK_COUNT_STEPS.forEach(step => {
          if (cnt === step) recordDate(`studied_decks_${step}`, dStr);
        });
      }
      if (!deckSessionStats[deckId]) {
        deckSessionStats[deckId] = { total: 0, correct: 0 };
      }
      deckSessionStats[deckId].total++;
      if (log.is_correct) deckSessionStats[deckId].correct++;

      if (deckSessionStats[deckId].total === 5) {
        recordDate('first_test_complete', dStr);
      }
      if (deckSessionStats[deckId].total >= 10 && deckSessionStats[deckId].correct === deckSessionStats[deckId].total) {
        recordDate('perfect_session', dStr);
      }
    }

    // 5. デイリー目標達成
    dailyCountMap[dStr] = (dailyCountMap[dStr] || 0) + 1;
    if (dailyCountMap[dStr] === dailyGoal) {
      recordDate('first_daily_goal', dStr);
    }

    // 6. アクティブ日付収集
    if (!activeDateSeen.has(dStr)) {
      activeDateSeen.add(dStr);
      activeDatesAsc.push(dStr);
    }
  });

  // --- B. 連続学習日数＆週数の過去最高＆到達日を算出 ---
  let maxStreakDays = 0;
  let runningStreak = 0;
  let prevDateObj = null;

  activeDatesAsc.forEach(dStr => {
    const curObj = new Date(`${dStr}T00:00:00`);
    if (prevDateObj) {
      const diff = Math.round((curObj - prevDateObj) / (1000 * 60 * 60 * 24));
      runningStreak = diff === 1 ? runningStreak + 1 : 1;
    } else {
      runningStreak = 1;
    }
    prevDateObj = curObj;
    if (runningStreak > maxStreakDays) maxStreakDays = runningStreak;

    STREAK_DAYS_STEPS.forEach(step => {
      if (runningStreak >= step) recordDate(`streak_days_${step}`, dStr);
    });
    const weeksReached = Math.floor(runningStreak / 7);
    STREAK_WEEKS_STEPS.forEach(wStep => {
      if (weeksReached >= wStep) recordDate(`streak_weeks_${wStep}`, dStr);
    });
  });

  // --- C. 作成系・保存系（昇順）から獲得日を逆算 ---
  myDecksAsc.forEach((d, idx) => {
    const dStr = toYmd(d.created_at) || todayStr;
    if (idx === 0) recordDate('first_deck', dStr);
    const cnt = idx + 1;
    DECK_COUNT_STEPS.forEach(step => {
      if (cnt === step) recordDate(`created_decks_${step}`, dStr);
    });
  });

  myCardsAsc.forEach((c, idx) => {
    const dStr = toYmd(c.created_at) || todayStr;
    const cnt = idx + 1;
    CREATED_CARDS_STEPS.forEach(step => {
      if (cnt === step) recordDate(`total_cards_${step}`, dStr);
    });
  });

  if (foldersAsc.length > 0) {
    recordDate('first_folder', toYmd(foldersAsc[0].created_at) || todayStr);
  }
  if (ownedClassesAsc.length > 0) {
    recordDate('first_class_create', toYmd(ownedClassesAsc[0].created_at) || todayStr);
  }
  if (joinedClassesAsc.length > 0) {
    recordDate('first_class_join', toYmd(joinedClassesAsc[0].joined_at || joinedClassesAsc[0].created_at) || todayStr);
  }
  if (savedDecksAsc.length > 0) {
    recordDate('first_saved_deck', toYmd(savedDecksAsc[0].created_at) || todayStr);
  }

  // 永続保存とマージ（一度獲得した日付は絶対に消さない）
  const mergedDates = { ...computedDates, ...storedDates };
  Object.keys(computedDates).forEach(k => {
    if (!mergedDates[k]) mergedDates[k] = computedDates[k];
  });
  saveStoredEarnedDates(userId, mergedDates);

  const metrics = {
    maxStreakDays,
    maxStreakWeeks: Math.floor(maxStreakDays / 7),
    totalSolved: logsAsc.length,
    totalCreatedCards: myCardsAsc.length,
    totalCreatedDecks: myDecksAsc.length,
    totalStudiedDecks: studiedDeckSet.size
  };

  return ALL_BADGES_CATALOG.map(badge => {
    const earnedDate = mergedDates[badge.id] || null;
    const isUnlocked = Boolean(earnedDate);
    const currentVal = badge.metricKey ? (metrics[badge.metricKey] || 0) : (isUnlocked ? 1 : 0);
    const progressPct = isUnlocked
      ? 100
      : badge.threshold
        ? Math.min(99, Math.round((currentVal / badge.threshold) * 100))
        : 0;

    return {
      ...badge,
      isUnlocked,
      earnedDate,
      currentVal,
      progressPct
    };
  });
}

/**
 * バッジ一覧のHTML描画（獲得日付付き・ブロンズ等なしの数値メダルデザイン）
 */
export function renderBadgesCollectionHtml(evaluatedBadges, filterGroup = 'all', onlyUnlocked = false) {
  const filtered = evaluatedBadges.filter(b => {
    if (filterGroup !== 'all' && b.group !== filterGroup) return false;
    if (onlyUnlocked && !b.isUnlocked) return false;
    return true;
  });

  if (filtered.length === 0) {
    return `<p class="col-span-full text-xs text-slate-400 py-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">条件に一致するバッジがまだありません。学習を進めてバッジを集めよう！</p>`;
  }

  const groupAccentMap = {
    learning: {
      card: 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 border-emerald-300',
      medal: 'bg-emerald-600 text-white',
      datePill: 'bg-emerald-100 text-emerald-800'
    },
    streak: {
      card: 'bg-gradient-to-br from-orange-50/90 via-white to-amber-50/70 border-orange-300',
      medal: 'bg-gradient-to-br from-orange-500 to-amber-500 text-white',
      datePill: 'bg-orange-100 text-orange-800'
    },
    cumulative: {
      card: 'bg-gradient-to-br from-indigo-50/90 via-white to-sky-50/70 border-indigo-300',
      medal: 'bg-indigo-600 text-white',
      datePill: 'bg-indigo-100 text-indigo-800'
    }
  };

  return filtered.map(b => {
    const accent = groupAccentMap[b.group] || groupAccentMap.cumulative;
    if (b.isUnlocked) {
      const formattedDate = b.earnedDate.replace(/-/g, '/');
      return `
        <div class="p-3.5 rounded-2xl border ${accent.card} shadow-2xs flex flex-col justify-between gap-2.5 transition hover:shadow-md">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-11 h-11 rounded-xl ${accent.medal} flex flex-col items-center justify-center shrink-0 shadow-xs px-1">
                <span class="text-sm leading-none">${b.emoji}</span>
                <span class="text-[10px] font-black leading-tight mt-0.5 truncate max-w-full">${escapeHtml(b.numberText)}</span>
              </div>
              <div class="min-w-0">
                <span class="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">${escapeHtml(b.subGroup)}</span>
                <p class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(b.title)}</p>
              </div>
            </div>
          </div>
          <p class="text-[11px] text-slate-600 leading-snug">${escapeHtml(b.desc)}</p>
          <div class="pt-1.5 border-t border-slate-200/60 flex items-center justify-between">
            <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${accent.datePill}">
              📅 ${formattedDate} 獲得
            </span>
            <span class="text-[10px] font-black text-emerald-600">✓ 達成</span>
          </div>
        </div>
      `;
    }

    return `
      <div class="p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 flex flex-col justify-between gap-2.5 opacity-80">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-11 h-11 rounded-xl bg-slate-200/90 text-slate-500 flex flex-col items-center justify-center shrink-0 px-1 grayscale">
            <span class="text-sm leading-none">🔒</span>
            <span class="text-[10px] font-black leading-tight mt-0.5 truncate max-w-full">${escapeHtml(b.numberText)}</span>
          </div>
          <div class="min-w-0">
            <span class="text-[9px] font-bold text-slate-400">${escapeHtml(b.subGroup)}</span>
            <p class="text-xs font-extrabold text-slate-600 truncate">${escapeHtml(b.title)}</p>
          </div>
        </div>
        <p class="text-[11px] text-slate-400 leading-snug">${escapeHtml(b.desc)}</p>
        <div class="space-y-1 pt-1">
          <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div class="h-full bg-slate-400 rounded-full" style="width: ${b.progressPct}%"></div>
          </div>
          <div class="flex justify-between text-[10px] font-bold text-slate-400">
            <span>未獲得</span>
            <span>${b.threshold ? `${b.currentVal.toLocaleString()} / ${b.threshold.toLocaleString()}` : '条件未達成'}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
  // ==========================================
// 作成者プロフィール画面（creator.js）との後方互換用エクスポート
// ==========================================
export function evaluateAchievements(metrics = {}) {
  const streak = Number(metrics.streak || 0);
  const solved = Number(metrics.solved || 0);
  const decks = Number(metrics.decks || 0);
  const cards = Number(metrics.cards || 0);

  return ALL_BADGES_CATALOG.map(b => {
    let isUnlocked = false;
    if (b.id === 'first_study') isUnlocked = solved >= 1;
    else if (b.id === 'first_deck') isUnlocked = decks >= 1;
    else if (b.id === 'first_test_complete') isUnlocked = solved >= 5;
    else if (b.metricKey === 'maxStreakDays') isUnlocked = streak >= b.threshold;
    else if (b.metricKey === 'maxStreakWeeks') isUnlocked = Math.floor(streak / 7) >= b.threshold;
    else if (b.metricKey === 'totalSolved') isUnlocked = solved >= b.threshold;
    else if (b.metricKey === 'totalCreatedCards') isUnlocked = cards >= b.threshold;
    else if (b.metricKey === 'totalCreatedDecks') isUnlocked = decks >= b.threshold;
    else if (b.metricKey === 'totalStudiedDecks') isUnlocked = decks >= b.threshold;

    return {
      ...b,
      level: isUnlocked ? 1 : 0,
      isUnlocked,
      earnedDate: isUnlocked ? '達成済み' : null,
      currentVal: 0,
      progressPct: isUnlocked ? 100 : 0
    };
  });
}

export function renderAchievementCardsHtml(evaluatedList = []) {
  const unlocked = evaluatedList.filter(b => b.isUnlocked);
  if (unlocked.length === 0) {
    return `<p class="col-span-full text-xs text-slate-400 py-4 text-center">まだ獲得しているバッジはありません。</p>`;
  }
  return unlocked.slice(0, 12).map(b => `
    <div class="p-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 flex items-center gap-2.5">
      <div class="w-10 h-10 rounded-xl bg-indigo-600 text-white flex flex-col items-center justify-center shrink-0 px-1">
        <span class="text-sm leading-none">${b.emoji}</span>
        <span class="text-[9px] font-black leading-tight mt-0.5 truncate max-w-full">${escapeHtml(b.numberText)}</span>
      </div>
      <div class="min-w-0">
        <p class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(b.title)}</p>
        <p class="text-[10px] text-slate-500 truncate">${escapeHtml(b.desc)}</p>
      </div>
    </div>
  `).join('');
}
}
