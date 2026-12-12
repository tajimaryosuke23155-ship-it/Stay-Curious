// js/testLeaderboard.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { triggerNewRecordEffect } from './studyEffects.js';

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
  const isQualified = accuracyPct >= 80;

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

    // 自己ベスト更新時はゴールドの紙吹雪エフェクトを発火！
    if (isNewBest) {
      triggerNewRecordEffect(mountEl);
    }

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

/**
 * デッキ詳細画面（またはフォルダ詳細画面）に自分の自己ベスト＆1位記録一覧を描画する
 */
export async function renderTargetBestRecordsPanel(mountEl, { targetType = 'deck', targetId }) {
  if (!mountEl || !targetId || !state.currentUser) {
    if (mountEl) mountEl.innerHTML = '';
    return;
  }

  try {
    const uid = state.currentUser.id;
    const { data: rows, error } = await supabaseClient
      .from('test_records')
      .select('user_id, format, question_count, is_reverse, best_time_ms, accuracy_pct, user_display_name')
      .eq('target_type', targetType)
      .eq('target_id', targetId)
      .order('best_time_ms', { ascending: true });

    if (error || !rows || rows.length === 0) {
      mountEl.innerHTML = '';
      return;
    }

    // カテゴリ（format × question_count × is_reverse）ごとに集計
    const categoryMap = new Map();
    rows.forEach(row => {
      const key = `${row.format}__${row.question_count}__${row.is_reverse ? '1' : '0'}`;
      if (!categoryMap.has(key)) {
        categoryMap.set(key, {
          format: row.format,
          questionCount: row.question_count,
          isReverse: Boolean(row.is_reverse),
          entries: []
        });
      }
      categoryMap.get(key).entries.push(row);
    });

    const categories = [...categoryMap.values()];
    if (categories.length === 0) {
      mountEl.innerHTML = '';
      return;
    }

    mountEl.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
            <span>🏆 テストタイム記録（自己ベスト・部門別）</span>
          </h4>
          <span class="text-[11px] text-slate-400">正答率80%以上の公式記録</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          ${categories.map(cat => {
            const topEntry = cat.entries[0];
            const myIndex = cat.entries.findIndex(e => e.user_id === uid);
            const myEntry = myIndex >= 0 ? cat.entries[myIndex] : null;
            const myRank = myIndex >= 0 ? myIndex + 1 : null;
            const totalPlayers = cat.entries.length;
            const catTitle = `${getFormatLabel(cat.format)} ・ ${cat.questionCount}問${cat.isReverse ? ' ・ ⇄反転' : ''}`;

            return `
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between gap-1.5">
                <div class="flex items-center justify-between gap-1">
                  <span class="text-[11px] font-bold text-violet-800 bg-violet-100/80 px-2 py-0.5 rounded-md truncate">
                    ${escapeHtml(catTitle)}
                  </span>
                  ${myRank ? `<span class="text-[10px] font-extrabold text-slate-500 shrink-0">${myRank}位/${totalPlayers}人</span>` : `<span class="text-[10px] text-slate-400 shrink-0">${totalPlayers}人参加</span>`}
                </div>
                ${myEntry ? `
                  <div class="flex items-baseline justify-between">
                    <span class="text-[11px] font-bold text-slate-500">自己ベスト</span>
                    <div class="flex items-center gap-1.5 tabular-nums">
                      <span class="text-sm font-black text-slate-900">${formatRaceTime(myEntry.best_time_ms)}</span>
                      <span class="text-[10px] font-bold px-1.5 py-0.2 rounded ${myEntry.accuracy_pct === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200/70 text-slate-600'}">
                        ${myEntry.accuracy_pct === 100 ? '👑100%' : `${myEntry.accuracy_pct}%`}
                      </span>
                    </div>
                  </div>
                ` : `
                  <div class="flex items-baseline justify-between">
                    <span class="text-[11px] text-slate-400">あなたの記録</span>
                    <span class="text-xs font-bold text-slate-400">未挑戦</span>
                  </div>
                `}
                ${topEntry && (!myEntry || topEntry.user_id !== uid) ? `
                  <div class="text-[10px] text-amber-800 bg-amber-50/90 border border-amber-200/60 px-2 py-0.5 rounded flex justify-between items-center tabular-nums">
                    <span class="truncate">🥇 ${escapeHtml(topEntry.user_display_name || '1位')}</span>
                    <span class="font-extrabold ml-1 shrink-0">${formatRaceTime(topEntry.best_time_ms)}</span>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  } catch (err) {
    console.error('Failed to render target best records:', err);
    mountEl.innerHTML = '';
  }
}
