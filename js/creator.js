// js/creator.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { updateUrlParams, showView, switchDashboardSubView, captureReturnContext, applyReturnButtonLabel } from './router.js';
import { getAvatarStyle, evaluateAchievements } from './achievements.js';

function getLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function openCreatorPage(creatorId, skipPushState = false, isBackNav = false) {
  if (!isBackNav) {
    captureReturnContext({ type: 'creator', id: creatorId });
  }
  applyReturnButtonLabel('creator-back-btn', '← ホームに戻る');

  if (!skipPushState) updateUrlParams({ creator: creatorId });
  showView('creator');

  const nameEl = document.getElementById('creator-page-name');
  const summaryEl = document.getElementById('creator-page-summary');
  const listEl = document.getElementById('creator-decks-list');
  const avatarBox = document.getElementById('creator-avatar-box');
  const tagEl = document.getElementById('creator-status-tag');
  const bioEl = document.getElementById('creator-bio-text');
  const myActionsEl = document.getElementById('creator-my-actions');
  const badgesBoxEl = document.getElementById('creator-badges-box');
  const badgesListEl = document.getElementById('creator-badges-list');

  nameEl.textContent = '読み込み中...';
  summaryEl.textContent = '';
  bioEl.textContent = '';
  tagEl.classList.add('hidden');
  listEl.innerHTML = '<p class="text-slate-500 text-sm">単語帳一覧を取得中...</p>';

  const isMe = state.currentUser && creatorId === state.currentUser.id;
  if (myActionsEl) myActionsEl.classList.toggle('hidden', !isMe);

  // プロフィール詳細取得
  const { data: prof } = await supabaseClient
    .from('profiles')
    .select('display_name, avatar_emoji, avatar_color, status_tag, bio')
    .eq('id', creatorId)
    .maybeSingle();

  const creatorName = prof?.display_name || state.profileCache[creatorId] || 'ユーザー';
  state.profileCache[creatorId] = creatorName;
  nameEl.textContent = isMe ? `${creatorName}（あなた）` : creatorName;

  const st = getAvatarStyle(prof?.avatar_color || 'indigo');
  if (avatarBox) {
    avatarBox.textContent = prof?.avatar_emoji || '🦉';
    avatarBox.className = `w-16 h-16 rounded-2xl ${st.bg} ${st.text} flex items-center justify-center text-3xl font-bold shrink-0 shadow-2xs`;
  }
  if (tagEl) {
    if (prof?.status_tag) {
      tagEl.textContent = prof.status_tag;
      tagEl.classList.remove('hidden');
    } else {
      tagEl.classList.add('hidden');
    }
  }
  if (bioEl) {
    bioEl.textContent = prof?.bio || (isMe ? '「✎ プロフィールを編集」から自己紹介や目標を設定できます。' : '');
  }

  let query = supabaseClient.from('decks').select('*').eq('user_id', creatorId).order('created_at', { ascending: false });
  if (!isMe) query = query.eq('visibility', 'public');

  const { data: decks, error } = await query;
  if (error) {
    listEl.innerHTML = `<p class="text-rose-500 text-sm">読み込みエラー: ${escapeHtml(error.message)}</p>`;
    return;
  }

  const safeDecks = decks || [];
  const deckIds = safeDecks.map(d => d.id);

  // 総カード数・獲得スター数を集計
  let totalCardsCount = 0;
  let totalStarsCount = 0;
  if (deckIds.length > 0) {
    const [{ count: cardCnt }, { count: starCnt }] = await Promise.all([
      supabaseClient.from('cards').select('*', { count: 'exact', head: true }).in('deck_id', deckIds),
      supabaseClient.from('saved_decks').select('*', { count: 'exact', head: true }).in('deck_id', deckIds)
    ]);
    totalCardsCount = cardCnt || 0;
    totalStarsCount = starCnt || 0;
  }

  const publicCount = safeDecks.filter(d => d.visibility === 'public').length;
  document.getElementById('creator-stat-decks').textContent = isMe ? `${safeDecks.length} (公開${publicCount})` : `${safeDecks.length}`;
  document.getElementById('creator-stat-cards').textContent = `${totalCardsCount.toLocaleString()}枚`;
  document.getElementById('creator-stat-stars').textContent = `${totalStarsCount}`;

  // バッジ表示（自分のページまたは公開データから算出）
  if (badgesBoxEl && badgesListEl) {
    if (isMe) {
      const [{ data: logs }, { data: classShared }] = await Promise.all([
        supabaseClient.from('learning_logs').select('reviewed_at').eq('user_id', creatorId).limit(25000),
        supabaseClient.from('class_decks').select('deck_id').eq('added_by', creatorId)
      ]);
      const safeLogs = logs || [];
      const activeDates = new Set(safeLogs.filter(l => l.reviewed_at).map(l => getLocalDateStr(new Date(l.reviewed_at))));
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      let streak = 0;
      let cursor = activeDates.has(getLocalDateStr(today)) ? new Date(today) : activeDates.has(getLocalDateStr(yesterday)) ? new Date(yesterday) : null;
      if (cursor) {
        while (activeDates.has(getLocalDateStr(cursor))) {
          streak++;
          cursor.setDate(cursor.getDate() - 1);
        }
      }
      const sharedSet = new Set([
        ...safeDecks.filter(d => d.visibility === 'public').map(d => d.id),
        ...(classShared || []).map(r => r.deck_id)
      ]);

      const evaluated = evaluateAchievements({
        streak,
        solved: safeLogs.length,
        decks: safeDecks.length,
        cards: totalCardsCount,
        shared: sharedSet.size
      });
      const unlocked = evaluated.filter(e => e.level > 0);
      badgesBoxEl.classList.remove('hidden');
      badgesListEl.innerHTML = unlocked.length > 0
        ? unlocked.map(b => `
            <span class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border ${b.tierMeta.border} ${b.tierMeta.bg} text-slate-800">
              <span>${b.tierMeta.icon}</span>
              <span>${escapeHtml(b.activeTitle)}</span>
            </span>
          `).join('')
        : '<span class="text-xs text-slate-400">まだ獲得したバッジはありません（学習レポートから目標を確認できます）</span>';
    } else {
      // 他ユーザーの場合は公開作成数・公開カード数から判定できるクリエイターバッジを表示
      const evaluated = evaluateAchievements({
        streak: 0,
        solved: 0,
        decks: safeDecks.length,
        cards: totalCardsCount,
        shared: safeDecks.length
      }).filter(e => e.level > 0);
      if (evaluated.length > 0) {
        badgesBoxEl.classList.remove('hidden');
        badgesListEl.innerHTML = evaluated.map(b => `
          <span class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border ${b.tierMeta.border} ${b.tierMeta.bg} text-slate-800">
            <span>${b.tierMeta.icon}</span>
            <span>${escapeHtml(b.activeTitle)}</span>
          </span>
        `).join('');
      } else {
        badgesBoxEl.classList.add('hidden');
      }
    }
  }

  if (safeDecks.length === 0) {
    summaryEl.textContent = '公開されている単語帳はまだありません';
    listEl.innerHTML = '<p class="text-slate-500 text-sm bg-white p-4 rounded-xl border border-slate-200/80">このユーザーが公開している単語帳はまだありません。</p>';
    return;
  }

  summaryEl.textContent = `${safeDecks.length}個の単語帳セット`;
  listEl.innerHTML = safeDecks.map(deck => {
    const isPublic = deck.visibility === 'public';
    const accentCls = isPublic ? 'sc-item-card-public' : 'sc-item-card-deck';
    const visBadge = isMe
      ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-md ${
          isPublic
            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
            : deck.visibility === 'link'
              ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
              : 'sc-pill'
        }">${isPublic ? '🌐 全体公開' : deck.visibility === 'link' ? '🔗 限定公開' : '🔒 非公開'}</span>`
      : `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80">🌐 全体公開</span>`;

    return `
      <div onclick="window.openDeck('${deck.id}')" class="sc-item-card ${accentCls} cursor-pointer">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            ${visBadge}
            <span class="text-[11px] font-medium text-slate-400 tabular-nums">作成 ${new Date(deck.created_at).toLocaleDateString('ja-JP')}</span>
          </div>
          <div class="space-y-1">
            <h3 class="sc-card-title text-[15px] font-extrabold line-clamp-1">${escapeHtml(deck.title)}</h3>
            <p class="text-xs text-indigo-600/90 font-semibold line-clamp-1">${deck.textbook_name ? escapeHtml(deck.textbook_name) : '教科書未指定'}</p>
          </div>
        </div>
        <div class="pt-3 border-t border-slate-100 flex items-center justify-between">
          <span class="text-[11px] font-semibold text-slate-400">単語帳セット</span>
          <span class="sc-card-arrow text-xs font-extrabold text-indigo-600">開く →</span>
        </div>
      </div>
    `;
  }).join('');
}

export function initCreatorEvents() {
  window.openCreatorPage = openCreatorPage;
  document.getElementById('creator-open-stats-btn')?.addEventListener('click', () => {
    switchDashboardSubView('stats', true);
    showView('dashboard');
    if (window.refreshDashboard) window.refreshDashboard();
  });
}
