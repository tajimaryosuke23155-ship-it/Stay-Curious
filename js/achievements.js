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

export const TIER_META = [
  { level: 0, name: '未獲得', icon: '🔒', border: 'border-slate-200', bg: 'bg-slate-50/80', pill: 'bg-slate-200 text-slate-600' },
  { level: 1, name: 'ブロンズ', icon: '🥉', border: 'border-amber-300', bg: 'bg-gradient-to-br from-amber-50/90 to-orange-50/70', pill: 'bg-amber-700 text-white' },
  { level: 2, name: 'シルバー', icon: '🥈', border: 'border-slate-300', bg: 'bg-gradient-to-br from-slate-100 to-indigo-50/60', pill: 'bg-slate-600 text-white' },
  { level: 3, name: 'ゴールド', icon: '🥇', border: 'border-yellow-400', bg: 'bg-gradient-to-br from-yellow-50 via-amber-50 to-orange-50', pill: 'bg-amber-500 text-white' },
  { level: 4, name: 'プラチナ', icon: '💎', border: 'border-indigo-400', bg: 'bg-gradient-to-br from-indigo-50 via-purple-50 to-emerald-50', pill: 'bg-gradient-to-r from-indigo-600 via-purple-600 to-emerald-600 text-white' }
];

export const ACHIEVEMENT_CATEGORIES = [
  {
    id: 'streak',
    title: '連続学習ストリーク',
    emoji: '🔥',
    unit: '日',
    thresholds: [3, 14, 60, 365],
    tierTitles: ['3日連続の芽生え', '2週間の習慣', '60日の鉄人', '365日レジェンド']
  },
  {
    id: 'solved',
    title: '累計解答マスター',
    emoji: '📖',
    unit: '問',
    thresholds: [100, 1000, 5000, 20000],
    tierTitles: ['100問突破', '1,000問チャレンジャー', '5,000問エキスパート', '20,000問グランドマスター']
  },
  {
    id: 'decks',
    title: '単語帳ビルダー',
    emoji: '📚',
    unit: 'セット',
    thresholds: [1, 10, 30, 100],
    tierTitles: ['はじめての単語帳', '10セット作成', '30セットライブラリ', '100セットアーキテクト']
  },
  {
    id: 'cards',
    title: 'カード職人',
    emoji: '🃏',
    unit: '枚',
    thresholds: [30, 300, 1500, 5000],
    tierTitles: ['30枚コレクション', '300枚クラフト', '1,500枚マイスター', '5,000枚アルケミスト']
  },
  {
    id: 'shared',
    title: '知識のシェア貢献',
    emoji: '🌐',
    unit: 'セット',
    thresholds: [1, 5, 20, 50],
    tierTitles: ['はじめての共有', '5セットシェア', '20セットコントリビューター', '50セットアンバサダー']
  }
];

export function evaluateAchievements(metrics) {
  return ACHIEVEMENT_CATEGORIES.map(cat => {
    const currentVal = Number(metrics[cat.id] || 0);
    let level = 0;
    cat.thresholds.forEach((th, idx) => {
      if (currentVal >= th) level = idx + 1;
    });

    const isMax = level >= 4;
    const nextThreshold = isMax ? cat.thresholds[3] : cat.thresholds[level];
    const prevThreshold = level === 0 ? 0 : cat.thresholds[level - 1];
    const progressPct = isMax
      ? 100
      : Math.min(100, Math.max(0, Math.round(((currentVal - prevThreshold) / (nextThreshold - prevThreshold)) * 100)));

    return {
      ...cat,
      currentVal,
      level,
      tierMeta: TIER_META[level],
      activeTitle: level > 0 ? cat.tierTitles[level - 1] : `目標: ${cat.thresholds[0].toLocaleString()}${cat.unit}`,
      isMax,
      nextThreshold,
      remaining: isMax ? 0 : Math.max(0, nextThreshold - currentVal),
      progressPct
    };
  });
}

export function renderAchievementCardsHtml(evaluatedList) {
  return evaluatedList.map(item => {
    const tm = item.tierMeta;
    const isLocked = item.level === 0;
    const subHistory = [1, 2, 3, 4].map(lv => {
      const done = item.level >= lv;
      const icons = ['🥉', '🥈', '🥇', '💎'];
      return `<span class="text-xs ${done ? 'opacity-100' : 'opacity-25 grayscale'}" title="Lv.${lv}: ${item.thresholds[lv - 1].toLocaleString()}${item.unit}">${icons[lv - 1]}</span>`;
    }).join('');

    return `
      <div class="p-4 rounded-2xl border ${tm.border} ${tm.bg} flex flex-col justify-between gap-3 transition">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-10 h-10 rounded-xl bg-white/90 border border-slate-200/80 flex items-center justify-center text-xl shadow-2xs ${isLocked ? 'grayscale opacity-60' : ''}">
              ${item.emoji}
            </div>
            <div>
              <p class="text-xs font-extrabold text-slate-800">${escapeHtml(item.title)}</p>
              <p class="text-[11px] font-bold ${isLocked ? 'text-slate-400' : 'text-indigo-700'} mt-0.5">${escapeHtml(item.activeTitle)}</p>
            </div>
          </div>
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${tm.pill}">
            ${tm.icon} ${isLocked ? 'Lv.0' : `Lv.${item.level}${tm.name}`}
          </span>
        </div>

        <div class="space-y-1.5">
          <div class="flex justify-between items-center text-[11px] font-bold">
            <span class="text-slate-600">現在: ${item.currentVal.toLocaleString()}${item.unit}</span>
            <span class="text-slate-500">${item.isMax ? '👑 最高ランク到達！' : `次まであと ${item.remaining.toLocaleString()}${item.unit}`}</span>
          </div>
          <div class="w-full h-2 bg-white/80 rounded-full overflow-hidden border border-slate-200/70">
            <div class="h-full rounded-full transition-all duration-500 ${item.level === 4 ? 'bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-500' : 'bg-indigo-600'}" style="width: ${item.progressPct}%"></div>
          </div>
          <div class="flex justify-between items-center pt-0.5">
            <div class="flex items-center gap-1">${subHistory}</div>
            <span class="text-[10px] text-slate-400 font-semibold">${item.isMax ? 'MAX' : `目標 ${item.nextThreshold.toLocaleString()}${item.unit}`}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}
