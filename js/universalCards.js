// js/universalCards.js
import { escapeHtml } from './config.js';
import { sanitizeRichHtml, getFontClass } from './richText.js';
import { renderCardImageHtml } from './imageUpload.js';

const VISIBILITY_BADGE_MAP = {
  private: { text: '🔒 非公開', cls: 'sc-pill' },
  link: {
    text: '🔗 限定公開',
    cls: 'text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80'
  },
  public: {
    text: '🌐 全体公開',
    cls: 'text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80'
  }
};

/**
 * 単語帳セット用ユニバーサルカード（ホーム・ライブラリ・クラス詳細・フォルダ詳細で完全統一）
 */
export function renderUniversalDeckCard(deck, options = {}) {
  const {
    variant = 'auto', // 'auto' | 'mine' | 'saved' | 'public' | 'featured' | 'class' | 'folder'
    creatorName = '作成者',
    lastStudiedTs = null,
    badgeLabel = null,
    showCreator = false,
    actionLabel = '開く →',
    removeAction = null // { label: '共有解除' | 'フォルダから外す', onClick: '...' }
  } = options;

  const isFeatured = variant === 'featured' || Boolean(options.isFeatured);
  const isSaved = variant === 'saved' || Boolean(options.isSaved);
  const isPublic = variant === 'public' || Boolean(options.isPublic);
  const isMine = variant === 'mine' || Boolean(options.isMine);

  // 上部左バッジ
  let badgeHtml = '';
  if (badgeLabel) {
    badgeHtml = `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300/80 truncate">${escapeHtml(badgeLabel)}</span>`;
  } else if (isSaved) {
    badgeHtml = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 shrink-0">⭐ 保存済み</span>`;
  } else if (isPublic) {
    badgeHtml = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80 shrink-0">🌐 全体公開</span>`;
  } else if (isMine) {
    badgeHtml = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/80 shrink-0">📚 マイセット</span>`;
  } else if (variant === 'class') {
    badgeHtml = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 shrink-0">🏫 クラス共有</span>`;
  } else {
    const vb = VISIBILITY_BADGE_MAP[deck.visibility || 'private'] || VISIBILITY_BADGE_MAP.private;
    badgeHtml = `<span class="${vb.cls} shrink-0">${vb.text}</span>`;
  }

  // 上部右メタ（いいね数 ＋ 解除ボタンがあれば表示）
  const likesCount = Number(deck.likes_count || 0);
  const likesHtml = (isPublic || isFeatured || likesCount > 0)
    ? `<span class="text-[11px] font-bold text-rose-500 tabular-nums shrink-0">♥ ${likesCount}</span>`
    : '';

  const removeBtnHtml = removeAction
    ? `<button type="button" onclick="event.stopPropagation(); ${removeAction.onClick}"
        class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200/80 hover:border-rose-200 transition shrink-0">
        ${escapeHtml(removeAction.label)}
      </button>`
    : '';

  // 下部左（作成者ボタン または 日付情報）
  const shouldShowCreator = showCreator || isSaved || isPublic || isFeatured || variant === 'class' || variant === 'folder';
  const dateInfo = lastStudiedTs
    ? `最終学習 ${new Date(lastStudiedTs).toLocaleDateString('ja-JP')}`
    : deck.created_at
      ? `作成 ${new Date(deck.created_at).toLocaleDateString('ja-JP')}`
      : '単語帳セット';

  const footerLeftHtml = shouldShowCreator
    ? `<button type="button" onclick="event.stopPropagation(); window.openCreatorPage('${deck.user_id}')"
        class="text-xs text-slate-600 hover:text-indigo-600 font-medium flex items-center gap-1.5 min-w-0 truncate transition">
        <span class="w-4 h-4 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[9px] shrink-0">👤</span>
        <span class="truncate">${escapeHtml(creatorName)}</span>
      </button>`
    : `<span class="text-[11px] font-medium text-slate-400 tabular-nums truncate">${dateInfo}</span>`;

  // カード外枠アクセントクラス
  const accentCls = (isFeatured || isSaved)
    ? 'sc-item-card-saved'
    : isPublic
      ? 'sc-item-card-public'
      : variant === 'class'
        ? 'sc-item-card-class'
        : 'sc-item-card-deck';

  const arrowColorCls = variant === 'class'
    ? 'text-teal-700'
    : (isFeatured || isSaved)
      ? 'text-amber-700'
      : 'text-indigo-600';

  return `
    <div onclick="window.openDeck('${deck.id}')" class="sc-item-card ${accentCls} cursor-pointer">
      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            ${badgeHtml}
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${likesHtml}
            ${removeBtnHtml}
          </div>
        </div>
        <div class="space-y-1">
          <h3 class="sc-card-title text-[15px] font-extrabold line-clamp-1 leading-snug">${escapeHtml(deck.title)}</h3>
          <p class="text-xs text-indigo-600/90 font-semibold line-clamp-1">${deck.textbook_name ? escapeHtml(deck.textbook_name) : '教科書未指定'}</p>
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
        ${footerLeftHtml}
        <span class="sc-card-arrow text-xs font-extrabold ${arrowColorCls} shrink-0">${escapeHtml(actionLabel)}</span>
      </div>
    </div>
  `;
}

const CARD_TYPE_BADGE_MAP = {
  basic: { label: '一問一答', color: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' },
  three_way: { label: '3面カード', color: 'bg-teal-50 text-teal-800 border-teal-200/80' },
  order: { label: '並べ替え', color: 'bg-amber-50 text-amber-800 border-amber-200/80' },
  multi_element: { label: '複数要素', color: 'bg-purple-50 text-purple-700 border-purple-200/80' },
  cloze: { label: '穴埋め', color: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' }
};

/**
 * 単語帳詳細画面内の問題カード用ユニバーサルカード
 */
export function renderUniversalFlashcardItem(card, idx, options = {}) {
  const {
    stat = null,
    isWeak = false,
    isStarred = false,
    isOwner = false
  } = options;

  const badge = CARD_TYPE_BADGE_MAP[card.card_type] || {
    label: card.card_type,
    color: 'bg-slate-100 text-slate-700 border-slate-200'
  };
  const fontClass = getFontClass(card.content?.font);

  let accuracyHtml = '<span class="text-[11px] font-medium text-slate-400">未学習</span>';
  if (stat && stat.attempts > 0) {
    const pct = Math.round((stat.correct / stat.attempts) * 100);
    const rateColor = pct >= 80
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
      : pct >= 50
        ? 'bg-amber-50 text-amber-700 border-amber-200/80'
        : 'bg-rose-50 text-rose-700 border-rose-200/80';
    accuracyHtml = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-md border tabular-nums ${rateColor}">正答率 ${pct}% (${stat.correct}/${stat.attempts})</span>`;
  }

  let summaryHtml = '';
  if (card.card_type === 'basic') {
    summaryHtml = `
      <div class="space-y-1.5">
        <div class="text-[15px] font-extrabold text-slate-900 leading-snug ${fontClass}">${sanitizeRichHtml(card.content.front)}</div>
        ${renderCardImageHtml(card.content.frontImage, 'max-h-28')}
        <div class="pt-1.5 border-t border-slate-100 text-sm text-slate-600 leading-relaxed ${fontClass}">
          <span class="inline-block text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 mr-1.5 align-middle">答</span>${sanitizeRichHtml(card.content.back)}
        </div>
        ${renderCardImageHtml(card.content.backImage, 'max-h-28')}
      </div>
    `;
  } else if (card.card_type === 'three_way') {
    const lb = card.content.labels || {};
    const la = escapeHtml((lb.a || '').trim() || 'A');
    const lbb = escapeHtml((lb.b || '').trim() || 'B');
    const lc = escapeHtml((lb.c || '').trim() || 'C');
    summaryHtml = `
      <div class="space-y-1.5">
        <div class="flex items-start gap-2">
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 shrink-0 mt-0.5">${la}</span>
          <div class="text-[15px] font-extrabold text-slate-900 ${fontClass}">${sanitizeRichHtml(card.content.a)}</div>
        </div>
        ${renderCardImageHtml(card.content.aImage, 'max-h-24')}
        <div class="flex items-start gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 shrink-0 mt-0.5">${lbb}</span>
          <div class="text-sm text-slate-700 ${fontClass}">${sanitizeRichHtml(card.content.b)}</div>
        </div>
        ${renderCardImageHtml(card.content.bImage, 'max-h-24')}
        <div class="flex items-start gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 shrink-0 mt-0.5">${lc}</span>
          <div class="text-sm text-slate-600 ${fontClass}">${sanitizeRichHtml(card.content.c)}</div>
        </div>
        ${renderCardImageHtml(card.content.cImage, 'max-h-24')}
      </div>
    `;
  } else if (card.card_type === 'order') {
    summaryHtml = `
      <div class="space-y-1.5">
        <div class="text-[15px] font-extrabold text-slate-900 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
        <p class="text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/70">
          <span class="font-bold text-slate-500">正解順:</span> ${card.content.items.map(escapeHtml).join(' → ')}
        </p>
      </div>
    `;
  } else if (card.card_type === 'multi_element') {
    summaryHtml = `
      <div class="space-y-1.5">
        <div class="text-[15px] font-extrabold text-slate-900 ${fontClass}">${sanitizeRichHtml(card.content.prompt)}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
        <p class="text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/70">
          <span class="font-bold text-slate-500">要素(${card.content.answers.length}個):</span> ${card.content.answers.map(escapeHtml).join(' / ')}
        </p>
      </div>
    `;
  } else if (card.card_type === 'cloze') {
    const formatted = sanitizeRichHtml(card.content.text).replace(
      /\{\{(.+?)\}\}/g,
      '<span class="font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80">$1</span>'
    );
    summaryHtml = `
      <div class="space-y-1.5">
        <div class="text-[15px] font-medium text-slate-900 leading-relaxed ${fontClass}">${formatted}</div>
        ${renderCardImageHtml(card.content.image, 'max-h-28')}
      </div>
    `;
  }

  const metaText = [
    card.page_number !== null && card.page_number !== undefined ? `P.${card.page_number}` : '',
    card.question_number || ''
  ].filter(Boolean).join(' / ');

  const tagsHtml = (card.tags || []).map(t =>
    `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50/80 text-indigo-700 border border-indigo-200/70">#${escapeHtml(t)}</span>`
  ).join('');

  return `
    <div id="card-item-${card.id}" class="bg-white p-4 sm:p-5 rounded-2xl shadow-2xs border ${isWeak ? 'border-rose-200/90 bg-rose-50/10' : 'border-slate-200/80'} hover:border-indigo-200 transition space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          <span class="text-[11px] font-extrabold text-slate-400 tabular-nums">#${idx + 1}</span>
          <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${badge.color}">${badge.label}</span>
          ${isWeak ? '<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200/80">🔥 要復習</span>' : ''}
          ${accuracyHtml}
          ${metaText ? `<span class="text-[11px] font-medium text-slate-400">・${escapeHtml(metaText)}</span>` : ''}
          ${tagsHtml}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-star-card-id="${card.id}" onclick="window.handleToggleStar('${card.id}')"
            class="text-lg leading-none p-1.5 rounded-lg hover:bg-amber-50 transition ${isStarred ? 'text-amber-400 hover:text-amber-500' : 'text-slate-300 hover:text-amber-400'}"
            title="${isStarred ? '星マークを外す' : '星マークをつける'}">
            ${isStarred ? '★' : '☆'}
          </button>
          ${isOwner ? `
            <button type="button" onclick="window.openEditCard('${card.id}')"
              class="text-xs bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 px-2.5 py-1 rounded-lg font-bold transition">
              ✎ 編集
            </button>
            <button type="button" onclick="window.deleteCard('${card.id}')"
              class="text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1 rounded-lg font-bold transition">
              削除
            </button>
          ` : ''}
        </div>
      </div>

      <div>${summaryHtml}</div>

      <div id="card-edit-form-${card.id}" class="hidden pt-3 border-t border-slate-100 bg-slate-50 p-3.5 rounded-xl space-y-2.5"></div>
    </div>
  `;
}
