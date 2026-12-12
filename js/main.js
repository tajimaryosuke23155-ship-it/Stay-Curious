// js/main.js
import { registerRouteHandlers, initRouterEvents } from './router.js';
import { initAuthEvents, initAuthSession } from './auth.js';
import { initDashboardEvents } from './dashboard.js';
import { openDeck, openDeckByShareId, initDeckDetailEvents } from './deckDetail.js';
import { initStudyEvents } from './study.js';
import { openCreatorPage, initCreatorEvents } from './creator.js';
import { openClassPage, initClassEvents } from './classes.js';
import { openFolderPage, initFolderEvents } from './folders.js';
import { initStudyOptionEvents } from './studyOptions.js';
import { initTestModeEvents } from './testMode.js';
import { initCalendarEvents, refreshCalendar } from './calendar.js';
import { initNotificationEvents, startNotificationService } from './notifications.js';
import { initMaintenanceGuard, refreshMaintenanceRole } from './maintenance.js';
import { initQrEvents } from './qrShare.js';

registerRouteHandlers({
  openDeck,
  openDeckByShareId,
  openCreatorPage,
  openClassPage,
  openFolderPage
});

initRouterEvents();
initAuthEvents();
initDashboardEvents();
initDeckDetailEvents();
initStudyEvents();
initCreatorEvents();
initClassEvents();
initFolderEvents();
initStudyOptionEvents();
initTestModeEvents();
initCalendarEvents({ openDeck });
initNotificationEvents({ openDeck, refreshCalendar });
initQrEvents();

window.openDeckByShareId = openDeckByShareId;
window.refreshCalendar = refreshCalendar;
window.startNotificationService = startNotificationService;
window.refreshMaintenanceRole = refreshMaintenanceRole;

// 1. 起動直後にメンテナンス状態をチェック＆監視開始
initMaintenanceGuard();

// 2. セッション復元後に開発者権限を再判定（開発者ならロック解除＆管理ボタン表示）
Promise.resolve(initAuthSession()).finally(() => {
  refreshMaintenanceRole();
});
