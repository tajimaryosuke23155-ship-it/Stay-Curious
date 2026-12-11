// js/router.js
import { state } from './state.js';

let routeHandlers = {
  openDeck: null,
  openDeckByShareId: null,
  openCreatorPage: null,
  openClassPage: null,
  joinClassByCode: null,
  openFolderPage: null
};

// 直前の遷移元コンテキスト（詳細画面の「← 〇〇に戻る」用）
let returnContext = null;

export function registerRouteHandlers(handlers) {
  routeHandlers = { ...routeHandlers, ...handlers };
}

export function getInitialRouteFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    tab: params.get('tab'),
    libTab: params.get('libTab'),
    deckId: params.get('deck'),
    shareId: params.get('share'),
    mode: params.get('mode'),
    creatorId: params.get('creator'),
    classId: params.get('class'),
    joinCode: params.get('join'),
    folderId: params.get('folder')
  };
}

export function updateUrlParams(paramsObj, replace = false) {
  const url = new URL(window.location.href);
  url.search = '';
  Object.entries(paramsObj).forEach(([key, val]) => {
    if (val !== null && val !== undefined && val !== '') {
      url.searchParams.set(key, val);
    }
  });
  if (replace) window.history.replaceState({}, '', url);
  else window.history.pushState({}, '', url);
}

/**
 * 現在表示中の画面から「次に開く詳細画面の戻り先コンテキスト」を自動生成して保存する
 * 詳細画面を開く直前（openDeck / openClassPage / openFolderPage / openCreatorPage）に呼ぶ
 */
export function captureReturnContext(nextTarget = {}) {
  const isShown = (id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  };

  // 1. クラス詳細から別の画面（単語帳や作成者ページなど）へ移動する場合
  if (isShown('class-detail-section') && state.currentClass && nextTarget.type !== 'class') {
    returnContext = {
      type: 'class',
      id: state.currentClass.id,
      label: `← 「${state.currentClass.name}」に戻る`
    };
    return;
  }

  // 2. フォルダ詳細から別の画面（単語帳や作成者ページなど）へ移動する場合
  if (isShown('folder-detail-section') && state.currentFolder && nextTarget.type !== 'folder') {
    returnContext = {
      type: 'folder',
      id: state.currentFolder.id,
      label: `← 「${state.currentFolder.title}」に戻る`
    };
    return;
  }

  // 3. 単語帳詳細から作成者ページへ移動する場合
  if (isShown('deck-detail-section') && state.currentDeck && nextTarget.type !== 'deck') {
    returnContext = {
      type: 'deck',
      id: state.currentDeck.id,
      label: `← 「${state.currentDeck.title}」に戻る`
    };
    return;
  }

  // 4. 作成者ページから単語帳詳細へ移動する場合
  if (isShown('creator-section') && nextTarget.type !== 'creator') {
    const creatorId = new URLSearchParams(window.location.search).get('creator');
    const creatorName = document.getElementById('creator-page-name')?.textContent?.trim();
    if (creatorId) {
      returnContext = {
        type: 'creator',
        id: creatorId,
        label: creatorName ? `← ${creatorName}さんのページに戻る` : '← 作成者ページに戻る'
      };
      return;
    }
  }

  // 5. ダッシュボード（ホーム / ライブラリ / カレンダー / レポート）から開く場合
  if (isShown('dashboard-section')) {
    if (isShown('dash-subview-home')) {
      returnContext = { type: 'home', label: '← ホームに戻る' };
      return;
    }
    if (isShown('dash-subview-calendar')) {
      returnContext = { type: 'subview', subView: 'calendar', label: '← カレンダーに戻る' };
      return;
    }
    if (isShown('dash-subview-stats')) {
      returnContext = { type: 'subview', subView: 'stats', label: '← 学習レポートに戻る' };
      return;
    }
    if (isShown('dash-subview-library')) {
      if (isShown('lib-pane-folders')) {
        returnContext = { type: 'library', libTab: 'folders', label: '← ライブラリ（フォルダ）に戻る' };
      } else if (isShown('lib-pane-classes')) {
        returnContext = { type: 'library', libTab: 'classes', label: '← ライブラリ（クラス）に戻る' };
      } else {
        returnContext = { type: 'library', libTab: 'sets', label: '← ライブラリ（セット）に戻る' };
      }
      return;
    }
  }

  // URL直リンクなどで前画面がない場合はリセット（各画面のデフォルト戻り先を使う）
  returnContext = null;
}

/**
 * 各詳細画面の戻るボタンのラベルを現在の returnContext に合わせて更新する
 */
export function applyReturnButtonLabel(btnId, fallbackLabel) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.textContent = (returnContext && returnContext.label) ? returnContext.label : fallbackLabel;
}

/**
 * 記録された戻り先コンテキストに従って元の画面へ戻る（なければ指定のフォールバックタブへ）
 */
export async function navigateBackSmart(fallbackLibTab = 'sets') {
  if (!state.currentUser) return;
  const ctx = returnContext;
  returnContext = null; // 1回戻ったらクリア

  if (ctx) {
    if (ctx.type === 'class' && ctx.id && routeHandlers.openClassPage) {
      await routeHandlers.openClassPage(ctx.id, false, true);
      return;
    }
    if (ctx.type === 'folder' && ctx.id && routeHandlers.openFolderPage) {
      await routeHandlers.openFolderPage(ctx.id, false, true);
      return;
    }
    if (ctx.type === 'deck' && ctx.id && routeHandlers.openDeck) {
      await routeHandlers.openDeck(ctx.id, null, false, null, true);
      return;
    }
    if (ctx.type === 'creator' && ctx.id && routeHandlers.openCreatorPage) {
      await routeHandlers.openCreatorPage(ctx.id, false, true);
      return;
    }
    if (ctx.type === 'home') {
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView('home', true);
      showView('dashboard');
      if (window.refreshDashboard) await window.refreshDashboard();
      return;
    }
    if (ctx.type === 'subview' && ctx.subView) {
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView(ctx.subView, true);
      showView('dashboard');
      return;
    }
    if (ctx.type === 'library') {
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView('library', true, false, { libTab: ctx.libTab || fallbackLibTab });
      showView('dashboard');
      if (window.refreshDashboard) await window.refreshDashboard();
      return;
    }
  }

  // フォールバック：指定のライブラリタブ（またはホーム）へ
  state.currentDeck = null;
  state.currentClass = null;
  state.currentFolder = null;
  if (fallbackLibTab === 'home') {
    switchDashboardSubView('home', true);
  } else {
    switchDashboardSubView('library', true, false, { libTab: fallbackLibTab });
  }
  showView('dashboard');
  if (window.refreshDashboard) await window.refreshDashboard();
}

export function switchDashboardSubView(subView = 'home', syncUrl = false, replace = false, extraParams = {}) {
  // 旧URLの classes / explore も自動的に統合ライブラリへ誘導
  let target = subView || 'home';
  if (target === 'classes') {
    target = 'library';
    extraParams = { libTab: 'classes', ...extraParams };
  } else if (target === 'explore') {
    target = 'library';
    extraParams = { libTab: 'sets', setFilter: 'public', ...extraParams };
  }

  const validViews = ['home', 'library', 'stats', 'calendar', 'feedback'];
  if (!validViews.includes(target)) target = 'home';

  validViews.forEach(name => {
    const el = document.getElementById(`dash-subview-${name}`);
    if (el) el.classList.toggle('hidden', name !== target);
  });

  document.querySelectorAll('.nav-drawer-item').forEach(btn => {
    const isActive = btn.dataset.navTarget === target;
    const alignClass = btn.dataset.navTarget === 'calendar' ? 'justify-between' : 'gap-3';
    btn.className = isActive
      ? `nav-drawer-item w-full flex items-center ${alignClass} px-3.5 py-2.5 rounded-xl text-left transition bg-indigo-50 text-indigo-700 font-extrabold`
      : `nav-drawer-item w-full flex items-center ${alignClass} px-3.5 py-2.5 rounded-xl text-left transition text-slate-600 hover:bg-slate-100 hover:text-slate-900`;
  });

  if (target === 'library' && window.switchLibraryTab) {
    window.switchLibraryTab(extraParams.libTab || 'sets', extraParams.setFilter || null);
  }
  if (target === 'calendar' && window.refreshCalendar) {
    window.refreshCalendar();
  }
  if (target === 'feedback' && window.refreshFeedbackView) {
    window.refreshFeedbackView();
  }

  if (syncUrl) {
    if (target === 'home') {
      updateUrlParams({}, replace);
    } else if (target === 'library' && extraParams.libTab && extraParams.libTab !== 'sets') {
      updateUrlParams({ tab: 'library', libTab: extraParams.libTab }, replace);
    } else {
      updateUrlParams({ tab: target }, replace);
    }
  }
}

export function showView(viewName) {
  const sections = [
    'auth-section',
    'dashboard-section',
    'deck-detail-section',
    'study-section',
    'creator-section',
    'class-detail-section',
    'folder-detail-section'
  ];
  sections.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  const targetMap = {
    auth: 'auth-section',
    dashboard: 'dashboard-section',
    detail: 'deck-detail-section',
    study: 'study-section',
    creator: 'creator-section',
    class: 'class-detail-section',
    folder: 'folder-detail-section'
  };
  const targetEl = document.getElementById(targetMap[viewName]);
  if (targetEl) targetEl.classList.remove('hidden');

  const drawerBtn = document.getElementById('open-nav-drawer-btn');
  if (drawerBtn) {
    drawerBtn.classList.toggle('hidden', viewName === 'auth');
  }
}

export function initRouterEvents() {
  window.addEventListener('popstate', async () => {
    if (!state.currentUser) return;
    returnContext = null;
    const route = getInitialRouteFromUrl();
    if (route.joinCode && routeHandlers.joinClassByCode) {
      await routeHandlers.joinClassByCode(route.joinCode, true);
    } else if (route.classId && routeHandlers.openClassPage) {
      await routeHandlers.openClassPage(route.classId, true, true);
    } else if (route.folderId && routeHandlers.openFolderPage) {
      await routeHandlers.openFolderPage(route.folderId, true, true);
    } else if (route.shareId && routeHandlers.openDeckByShareId) {
      await routeHandlers.openDeckByShareId(route.shareId, route.mode);
    } else if (route.deckId && routeHandlers.openDeck) {
      await routeHandlers.openDeck(route.deckId, route.mode, true, null, true);
    } else if (route.creatorId && routeHandlers.openCreatorPage) {
      await routeHandlers.openCreatorPage(route.creatorId, true, true);
    } else {
      switchDashboardSubView(route.tab || 'home', false, false, { libTab: route.libTab || 'sets' });
      showView('dashboard');
    }
  });

  const goHome = async () => {
    if (!state.currentUser) return;
    returnContext = null;
    state.currentDeck = null;
    state.currentClass = null;
    state.currentFolder = null;
    switchDashboardSubView('home', true);
    showView('dashboard');
    if (window.refreshDashboard) await window.refreshDashboard();
  };

  document.getElementById('home-logo')?.addEventListener('click', goHome);
  document.getElementById('back-to-dashboard-btn')?.addEventListener('click', () => navigateBackSmart('sets'));
  document.getElementById('class-back-btn')?.addEventListener('click', () => navigateBackSmart('classes'));
  document.getElementById('folder-back-btn')?.addEventListener('click', () => navigateBackSmart('folders'));
  document.getElementById('creator-back-btn')?.addEventListener('click', () => navigateBackSmart('home'));

  // フッター内のナビゲーションリンク
  document.querySelectorAll('[data-footer-nav]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!state.currentUser) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      returnContext = null;
      const target = btn.dataset.footerNav;
      state.currentDeck = null;
      state.currentClass = null;
      state.currentFolder = null;
      switchDashboardSubView(target, true);
      showView('dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if ((target === 'home' || target === 'stats') && window.refreshDashboard) {
        await window.refreshDashboard();
      }
    });
  });
}
