// js/testLeaderboard.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';

export function formatRaceTime(ms = 0) {
  const safeMs = Math.max(0, Math.round(Number(ms) || 0));
  const totalSec = safeMs / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(2)}秒`;
  }
  const mins = Math.floor(totalSec / 60);
  const remSec = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${mins}分${remSec}秒`;
}

function getFormatLabel(format) {
  if (format === 'choice') return '🔘 選択式';
  if (format === 'written') return '⌨️ 記述中心';
  if (format === 'mixed') return '🎲 ミックス';
  return format;
}

function getCurrentUserLabel() {
  const meta = state.currentUser?.user_metadata || {};
  return (
    state.userProfile?.display_name ||
    meta.display_name ||
    meta.full_name ||
    meta.name ||
    (state.currentUser?.email ? state.currentUser.email.split('@')[0] : '学習者')
  );
}

/**
 * テスト完了時の自己ベスト判定＆保存、および同条件のランキング取得
 * ※正答率80%以上を公式タイムとして記録（連打による不正タイム防止）
 */
export async function submitAndFetchTestRecord({
  targetType = 'deck',
  targetId,
  format = 'choice',
  questionCount,
  isReverse = false,
  totalTimeMs,
  correctCount,
  totalCount
}) {
  if (!state.currentUser || !targetId || !totalTimeMs || totalTimeMs <= 0 || totalCount <= 0) {
    return null;
  }

  const uid = state.currentUser.id;
  const accuracyPct = Math.round((correctCount / totalCount) * 100);
  const isQualified = accuracyPct >= 80; // 80%以上で公式記録登録

  // 1. 既存の自己ベスト取得
  const { data: existingRows } = await supabaseClient
    .from('test_records')
    .select('*')
    .eq('user_id', uid)
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .eq('format', format)
    .eq('question_count', questionCount)
    .eq('is_reverse', Boolean(isReverse))
    .limit(1);

  const prevRecord = existingRows?.[0] || null;
  let isNewBest = false;
  let diffMs = null;

  if (isQualified) {
    if (!prevRecord) {
      isNewBest = true;
      await supabaseClient.from('test_records').insert([{
        user_id: uid,
        target_type: targetType,
        target_id: targetId,
        format,
        question_count: questionCount,
        is_reverse: Boolean(isReverse),
        best_time_ms: Math.round(totalTimeMs),
        accuracy_pct: accuracyPct,
        correct_count: correctCount,
        user_display_name: getCurrentUserLabel(),
        updated_at: new Date().toISOString()
      }]);
    } else if (totalTimeMs < prevRecord.best_time_ms) {
      isNewBest = true;
      diffMs = prevRecord.best_time_ms - Math.round(totalTimeMs);
      await supabaseClient
        .from('test_records')
        .update({
          best_time_ms: Math.round(totalTimeMs),
          accuracy_pct: accuracyPct,
          correct_count: correctCount,
          user_display_name: getCurrentUserLabel(),
          updated_at: new Date().toISOString()
        })
        .eq('id', prevRecord.id);
    } else {
      diffMs = Math.round(totalTimeMs) - prevRecord.best_time_ms;
    }
  }

  // 2. 同じ条件（デッキ/フォルダ × 出題形式 × 出題数 × 表裏反転）の全ユーザー記録を取得
  const { data: leaderboardRows } = await supabaseClient
    .from('test_records')
    .select('user_id, best_time_ms, accuracy_pct, correct_count, user_display_name, updated_at')
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .eq('format', format)
    .eq('question_count', questionCount)
    .eq('is_reverse', Boolean(isReverse))
    .order('best_time_ms', { ascending: true })
    .limit(50);

  const ranking = leaderboardRows || [];
  const myRankIndex = ranking.findIndex(r => r.user_id === uid);
  const myRank = myRankIndex >= 0 ? myRankIndex + 1 : null;
  const effectiveBestMs = isNewBest
    ? Math.round(totalTimeMs)
    : (prevRecord ? prevRecord.best_time_ms : null);

  return {
    categoryLabel: `${getFormatLabel(format)} ・ ${questionCount}問${isReverse ? ' ・ ⇄反転' : ''}`,
    isQualified,
    accuracyPct,
    currentTimeMs: Math.round(totalTimeMs),
    isNewBest,
    prevBestMs: prevRecord ? prevRecord.best_time_ms : null,
    effectiveBestMs,
    diffMs,
    myRank,
    totalPlayers: ranking.length,
    topEntries: ranking.slice(0, 5),
    currentUserId: uid
  };
}

/**
 * リザルト画面内の指定コンテナに自己ベスト＆ランキング比較カードを非同期描画する
 */
export async function mountTestLeaderboardPanel(mountEl, params) {
  if (!mountEl) return;
  mountEl.innerHTML = `
    <div class="max-w-2xl mx-auto p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-400 animate-pulse">
      🏆 自己ベスト＆ランキング記録を集計中...
    </div>
  `;

  try {
    const result = await submitAndFetchTestRecord(params);
    if (!result) {
      mountEl.innerHTML = '';
      return;
    }

    const {
      categoryLabel,
      isQualified,
      currentTimeMs,
      isNewBest,
      prevBestMs,
      effectiveBestMs,
      diffMs,
      myRank,
      totalPlayers,
      topEntries,
      currentUserId
    } = result;

    let personalBannerHtml = '';
    if (!isQualified) {
      personalBannerHtml = `
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-left flex items-center justify-between gap-3">
          <div>
            <p class="text-xs font-extrabold text-amber-900">⚠️ 正答率80%以上でタイム記録が登録されます</p>
            <p class="text-[11px] text-amber-700 mt-0.5">
              今回のタイム: <strong class="tabular-nums">${formatRaceTime(currentTimeMs)}</strong>
              ${effectiveBestMs ? ` / 現在の自己ベスト: <strong class="tabular-nums">${formatRaceTime(effectiveBestMs)}</strong>` : ''}
            </p>
          </div>
        </div>
      `;
    } else if (isNewBest) {
      personalBannerHtml = `
        <div class="p-3.5 rounded-xl bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-50 border-2 border-amber-400 text-left flex items-center justify-between gap-3 shadow-2xs">
          <div>
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-black px-2 py-0.5 rounded-full bg-amber-500 text-white">🎉 NEW RECORD! 自己ベスト更新</span>
            </div>
            <p class="text-sm font-extrabold text-slate-900 mt-1 tabular-nums">
              公式タイム: <span class="text-lg text-amber-700">${formatRaceTime(currentTimeMs)}</span>
              ${prevBestMs ? `<span class="text-xs font-bold text-emerald-600 ml-1.5">（前回比 -${formatRaceTime(diffMs)} 短縮！）</span>` : '<span class="text-xs font-bold text-indigo-600 ml-1.5">（初記録達成！）</span>'}
            </p>
          </div>
          ${myRank ? `
            <div class="text-right shrink-0 bg-white/90 px-3 py-1.5 rounded-xl border border-amber-200">
              <p class="text-[10px] font-bold text-slate-400">部門順位</p>
              <p class="text-base font-black text-amber-700 tabular-nums">${myRank}位 <span class="text-[11px] font-bold text-slate-400">/ ${totalPlayers}人</span></p>
            </div>
          ` : ''}
        </div>
      `;
    } else {
      personalBannerHtml = `
        <div class="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-left flex items-center justify-between gap-3">
          <div>
            <p class="text-xs font-extrabold text-indigo-950 tabular-nums">
              🏅 自己ベスト: <span class="text-base text-indigo-700">${formatRaceTime(effectiveBestMs)}</span>
            </p>
            <p class="text-[11px] text-slate-600 mt-0.5 tabular-nums">
              今回のタイム: ${formatRaceTime(currentTimeMs)}（自己ベストまであと +${formatRaceTime(diffMs)}）
            </p>
          </div>
          ${myRank ? `
            <div class="text-right shrink-0 bg-white px-3 py-1.5 rounded-xl border border-indigo-200">
              <p class="text-[10px] font-bold text-slate-400">部門順位</p>
              <p class="text-base font-black text-indigo-700 tabular-nums">${myRank}位 <span class="text-[11px] font-bold text-slate-400">/ ${totalPlayers}人</span></p>
            </div>
          ` : ''}
        </div>
      `;
    }

    const rankingListHtml = topEntries.length > 0 ? `
      <div class="space-y-1.5 pt-2">
        <div class="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1">
          <span>🏆 同じ条件のタイムランキング（上位${topEntries.length}名）</span>
          <span>参加者 ${totalPlayers}人</span>
        </div>
        <div class="divide-y divide-slate-100 bg-white rounded-xl border border-slate-200/80 overflow-hidden">
          ${topEntries.map((entry, idx) => {
            const rank = idx + 1;
            const isMe = entry.user_id === currentUserId;
            const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}位`;
            const displayName = isMe ? `${entry.user_display_name || 'あなた'}（あなた）` : (entry.user_display_name || '学習者');
            const crown = entry.accuracy_pct === 100 ? ' 👑' : '';
            return `
              <div class="flex items-center justify-between px-3 py-2 text-xs ${isMe ? 'bg-indigo-50/80 font-extrabold' : 'font-semibold'}">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-7 text-center shrink-0 font-extrabold ${rank <= 3 ? 'text-sm' : 'text-slate-400'}">${medal}</span>
                  <span class="truncate ${isMe ? 'text-indigo-900' : 'text-slate-700'}">${escapeHtml(displayName)}${crown}</span>
                </div>
                <div class="flex items-center gap-2.5 shrink-0 tabular-nums">
                  <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${entry.accuracy_pct === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                    正答率${entry.accuracy_pct}%
                  </span>
                  <span class="font-extrabold ${isMe ? 'text-indigo-700' : 'text-slate-900'}">${formatRaceTime(entry.best_time_ms)}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    mountEl.innerHTML = `
      <div class="max-w-2xl mx-auto p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 space-y-3 text-left">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
          <span class="text-xs font-extrabold text-slate-800">⏱ タイムアタック記録＆比較</span>
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-violet-100 text-violet-800">${escapeHtml(categoryLabel)}</span>
        </div>
        ${personalBannerHtml}
        ${rankingListHtml}
      </div>
    `;
  } catch (err) {
    console.error('Leaderboard error:', err);
    mountEl.innerHTML = '';
  }
}
