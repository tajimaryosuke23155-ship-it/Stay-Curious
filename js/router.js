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
    const route = getInitialRouteFromUrl();
    if (route.joinCode && routeHandlers.joinClassByCode) {
      await routeHandlers.joinClassByCode(route.joinCode, true);
    } else if (route.classId && routeHandlers.openClassPage) {
      await routeHandlers.openClassPage(route.classId, true);
    } else if (route.folderId && routeHandlers.openFolderPage) {
      await routeHandlers.openFolderPage(route.folderId, true);
    } else if (route.shareId && routeHandlers.openDeckByShareId) {
      await routeHandlers.openDeckByShareId(route.shareId, route.mode);
    } else if (route.deckId && routeHandlers.openDeck) {
      await routeHandlers.openDeck(route.deckId, route.mode, true);
    } else if (route.creatorId && routeHandlers.openCreatorPage) {
      await routeHandlers.openCreatorPage(route.creatorId, true);
    } else {
      switchDashboardSubView(route.tab || 'home', false, false, { libTab: route.libTab || 'sets' });
      showView('dashboard');
    }
  });

 const goHome = async () => {
    if (!state.currentUser) return;
    state.currentDeck = null;
    state.currentClass = null;
    state.currentFolder = null;
    switchDashboardSubView('home', true);
    showView('dashboard');
    if (window.refreshDashboard) await window.refreshDashboard();
  };

  const goLibrary = async (libTab = 'sets') => {
    if (!state.currentUser) return;
    state.currentDeck = null;
    state.currentClass = null;
    state.currentFolder = null;
    switchDashboardSubView('library', true, false, { libTab });
    showView('dashboard');
    if (window.refreshDashboard) await window.refreshDashboard();
  };

  document.getElementById('home-logo')?.addEventListener('click', goHome);
  document.getElementById('creator-back-btn')?.addEventListener('click', goHome);
  document.getElementById('back-to-dashboard-btn')?.addEventListener('click', () => goLibrary('sets'));
  document.getElementById('class-back-btn')?.addEventListener('click', () => goLibrary('classes'));
  document.getElementById('folder-back-btn')?.addEventListener('click', () => goLibrary('folders'));

  // フッター内のナビゲーションリンク
  document.querySelectorAll('[data-footer-nav]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!state.currentUser) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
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
