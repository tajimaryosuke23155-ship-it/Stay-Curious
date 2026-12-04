// js/recentTracker.js
const STORAGE_KEY = 'stay_curious_recent_usage_v1';

function readUsageMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { decks: {}, folders: {}, classes: {} };
  } catch {
    return { decks: {}, folders: {}, classes: {} };
  }
}

function writeUsageMap(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ストレージ制限時は無視
  }
}

/**
 * 単語帳・フォルダ・クラスを開いたときにアクセス時刻を記録する
 * @param {'decks'|'folders'|'classes'} category
 * @param {string} id
 */
export function trackRecentAccess(category, id) {
  if (!id) return;
  const map = readUsageMap();
  if (!map[category]) map[category] = {};
  map[category][id] = Date.now();
  writeUsageMap(map);
}

/**
 * アイテム配列を「最近使った順（アクセス時刻 ＞ 学習ログ時刻 ＞ 作成日時）」でソートする
 */
export function sortByRecentUsage(items, category, extraTimestamps = {}) {
  const usage = readUsageMap()[category] || {};
  return [...(items || [])].sort((a, b) => {
    const timeA = Math.max(
      usage[a.id] || 0,
      extraTimestamps[a.id] || 0,
      a.created_at ? new Date(a.created_at).getTime() : 0
    );
    const timeB = Math.max(
      usage[b.id] || 0,
      extraTimestamps[b.id] || 0,
      b.created_at ? new Date(b.created_at).getTime() : 0
    );
    return timeB - timeA;
  });
}

/**
 * 記録されている全単語帳IDを新しい順に返す
 */
export function getRecentDeckIdsFromStorage() {
  const decksUsage = readUsageMap().decks || {};
  return Object.entries(decksUsage)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}
