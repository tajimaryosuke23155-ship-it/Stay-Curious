import { registerRouteHandlers, initRouterEvents } from './router.js';
import { initAuthEvents, initAuthSession } from './auth.js';
import { initDashboardEvents } from './dashboard.js';
import { openDeck, openDeckByShareId, initDeckDetailEvents } from './deckDetail.js';
import { initStudyEvents } from './study.js';
import { openCreatorPage, initCreatorEvents } from './creator.js';
import { openClassPage, joinClassByCode, initClassEvents } from './classes.js';
import { openFolderPage, initFolderEvents } from './folders.js';
import { initStudyOptionEvents } from './studyOptions.js';
import { initTestModeEvents } from './testMode.js';
import { initCalendarEvents, refreshCalendar } from './calendar.js';
import { initNotificationEvents, startNotificationService } from './notifications.js';
import { initMaintenanceGuard, refreshMaintenanceRole } from './maintenance.js';

registerRouteHandlers({
  openDeck,
  openDeckByShareId,
  openCreatorPage,
  openClassPage,
  joinClassByCode,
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

window.refreshCalendar = refreshCalendar;
window.startNotificationService = startNotificationService;

initAuthSession();
