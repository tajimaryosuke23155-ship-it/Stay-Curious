// js/auth.js
import { supabaseClient } from './config.js';
import { state } from './state.js';
import { getInitialRouteFromUrl, updateUrlParams, showView, switchDashboardSubView } from './router.js';
import { loadDecks, loadSavedDecks, loadPublicDecks, loadLearningStats, renderHomeCompactSummaries } from './dashboard.js';
import { openDeck, openDeckByShareId } from './deckDetail.js';
import { openCreatorPage } from './creator.js';
import { loadMyClasses, openClassPage, joinClassByCode } from './classes.js';
import { loadMyFolders, openFolderPage } from './folders.js';
import { AVATAR_EMOJIS, AVATAR_COLORS, getAvatarStyle } from './achievements.js';

let currentUserProfileData = {
  display_name: 'ユーザー',
  avatar_emoji: '🦉',
  avatar_color: 'indigo',
  status_tag: '',
  bio: '',
  daily_goal: 20
};

export function getCurrentUserProfileData() {
  return currentUserProfileData;
}

export async function fetchDisplayNames(userIds) {
  const uniqueMissing = [...new Set(userIds.filter(id => id && !state.profileCache[id]))];
  if (uniqueMissing.length === 0) return;

  const { data } = await supabaseClient
    .from('profiles')
    .select('id, display_name, avatar_emoji')
    .in('id', uniqueMissing);

  (data || []).forEach(p => {
    state.profileCache[p.id] = p.display_name || 'ユーザー';
  });
  uniqueMissing.forEach(id => {
    if (!state.profileCache[id]) state.profileCache[id] = 'ユーザー';
  });
}

function applyHeaderProfileUI(prof) {
  const nameEl = document.getElementById('user-display-name');
  const badgeEl = document.getElementById('header-avatar-badge');
  if (nameEl) nameEl.textContent = prof.display_name || 'ユーザー';
  if (badgeEl) {
    const st = getAvatarStyle(prof.avatar_color);
    badgeEl.textContent = prof.avatar_emoji || '🦉';
    badgeEl.className = `w-6 h-6 rounded-lg ${st.bg} ${st.text} flex items-center justify-center text-sm`;
  }
}

export async function loadCurrentUserProfile() {
  if (!state.currentUser) return;
  const fallbackName = state.currentUser.email ? state.currentUser.email.split('@')[0] : 'ユーザー';

  const { data } = await supabaseClient
    .from('profiles')
    .select('display_name, avatar_emoji, avatar_color, status_tag, bio, daily_goal')
    .eq('id', state.currentUser.id)
    .maybeSingle();

  if (data && data.display_name) {
    currentUserProfileData = {
      display_name: data.display_name,
      avatar_emoji: data.avatar_emoji || '🦉',
      avatar_color: data.avatar_color || 'indigo',
      status_tag: data.status_tag || '',
      bio: data.bio || '',
      daily_goal: Number(data.daily_goal) > 0 ? Number(data.daily_goal) : 20
    };
  } else {
    currentUserProfileData = {
      display_name: fallbackName,
      avatar_emoji: '🦉',
      avatar_color: 'indigo',
      status_tag: '',
      bio: '',
      daily_goal: 20
    };
    await supabaseClient.from('profiles').upsert([{
      id: state.currentUser.id,
      ...currentUserProfileData
    }]);
  }

  state.profileCache[state.currentUser.id] = currentUserProfileData.display_name;
  applyHeaderProfileUI(currentUserProfileData);
}

export async function handleInitialRouting() {
  const route = getInitialRouteFromUrl();
  if (route.joinCode) {
    await joinClassByCode(route.joinCode, true);
  } else if (route.classId) {
    await openClassPage(route.classId, true);
  } else if (route.folderId) {
    await openFolderPage(route.folderId, true);
  } else if (route.shareId) {
    await openDeckByShareId(route.shareId, route.mode);
  } else if (route.deckId) {
    await openDeck(route.deckId, route.mode, true);
  } else if (route.creatorId) {
    await openCreatorPage(route.creatorId, true);
  } else {
    switchDashboardSubView(route.tab || 'home', false);
    showView('dashboard');
    if (window.refreshDashboard) {
      await window.refreshDashboard();
    } else {
      const safeLogs = await loadLearningStats();
      await Promise.all([
        loadDecks(),
        loadMyFolders(),
        loadMyClasses(),
        loadSavedDecks(),
        loadPublicDecks()
      ]);
      await renderHomeCompactSummaries(safeLogs);
    }
  }
}

export function initAuthEvents() {
  document.getElementById('login-btn').addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    if (!email || !password) return alert('メールアドレスとパスワードを入力してください');

    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) alert(`ログイン失敗: ${error.message}`);
  });

  document.getElementById('signup-btn').addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    if (!email || !password) return alert('メールアドレスとパスワードを入力してください');

    const { error } = await supabaseClient.auth.signUp({ email, password });
    if (error) alert(`登録エラー: ${error.message}`);
    else alert('新規登録が完了しました！（確認メールが届いている場合は認証してください）');
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    updateUrlParams({}, true);
  });

  // ヘッダー＆ドロワーの「マイプロフィール」導線
  const goMyProfile = () => {
    if (!state.currentUser) return;
    openCreatorPage(state.currentUser.id);
  };
  document.getElementById('header-my-profile-btn')?.addEventListener('click', goMyProfile);
  document.getElementById('drawer-my-profile-btn')?.addEventListener('click', () => {
    document.getElementById('close-nav-drawer-btn')?.click();
    goMyProfile();
  });

  // リッチ・プロフィール編集モーダル制御
  const profModal = document.getElementById('profile-edit-modal');
  let draftEmoji = '🦉';
  let draftColor = 'indigo';

  const updateProfilePreview = () => {
    const nameVal = document.getElementById('prof-input-name').value.trim() || 'ユーザー名';
    const tagVal = document.getElementById('prof-input-tag').value.trim();
    const bioVal = document.getElementById('prof-input-bio').value.trim();

    const st = getAvatarStyle(draftColor);
    const avEl = document.getElementById('prof-preview-avatar');
    avEl.textContent = draftEmoji;
    avEl.className = `w-14 h-14 rounded-2xl ${st.bg} ${st.text} flex items-center justify-center text-3xl shrink-0 shadow-2xs`;

    document.getElementById('prof-preview-name').textContent = nameVal;
    const tagEl = document.getElementById('prof-preview-tag');
    if (tagVal) {
      tagEl.textContent = tagVal;
      tagEl.classList.remove('hidden');
    } else {
      tagEl.classList.add('hidden');
    }
    document.getElementById('prof-preview-bio').textContent = bioVal || '自己紹介文がここに表示されます';

    document.querySelectorAll('.prof-emoji-btn').forEach(btn => {
      const active = btn.dataset.emoji === draftEmoji;
      btn.className = `prof-emoji-btn text-xl p-1.5 rounded-xl border transition ${active ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200' : 'bg-white border-slate-200 hover:bg-slate-50'}`;
    });
    document.querySelectorAll('.prof-color-btn').forEach(btn => {
      const active = btn.dataset.color === draftColor;
      const cObj = getAvatarStyle(btn.dataset.color);
      btn.className = `prof-color-btn px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${active ? `${cObj.bg} ${cObj.text} border-current ring-2 ${cObj.ring}` : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`;
    });
  };

  const emojiPickerEl = document.getElementById('prof-emoji-picker');
  if (emojiPickerEl) {
    emojiPickerEl.innerHTML = AVATAR_EMOJIS.map(em =>
      `<button type="button" data-emoji="${em}" class="prof-emoji-btn text-xl p-1.5 rounded-xl border">${em}</button>`
    ).join('');
    emojiPickerEl.querySelectorAll('.prof-emoji-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        draftEmoji = btn.dataset.emoji;
        updateProfilePreview();
      });
    });
  }

  const colorPickerEl = document.getElementById('prof-color-picker');
  if (colorPickerEl) {
    colorPickerEl.innerHTML = AVATAR_COLORS.map(c =>
      `<button type="button" data-color="${c.id}" class="prof-color-btn"><span class="w-2.5 h-2.5 rounded-full ${c.badge}"></span><span>${c.label}</span></button>`
    ).join('');
    colorPickerEl.querySelectorAll('.prof-color-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        draftColor = btn.dataset.color;
        updateProfilePreview();
      });
    });
  }

  ['prof-input-name', 'prof-input-tag', 'prof-input-bio'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', updateProfilePreview);
  });

  document.querySelectorAll('.prof-goal-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('prof-input-goal').value = btn.dataset.goalPreset;
    });
  });

  const openProfileEditModal = () => {
    if (!state.currentUser) return;
    draftEmoji = currentUserProfileData.avatar_emoji || '🦉';
    draftColor = currentUserProfileData.avatar_color || 'indigo';
    document.getElementById('prof-input-name').value = currentUserProfileData.display_name || '';
    document.getElementById('prof-input-tag').value = currentUserProfileData.status_tag || '';
    document.getElementById('prof-input-bio').value = currentUserProfileData.bio || '';
    document.getElementById('prof-input-goal').value = currentUserProfileData.daily_goal || 20;
    updateProfilePreview();
    profModal.classList.remove('hidden');
  };

  document.getElementById('edit-profile-btn')?.addEventListener('click', openProfileEditModal);
  document.getElementById('creator-open-edit-btn')?.addEventListener('click', openProfileEditModal);
  document.getElementById('close-profile-modal-btn')?.addEventListener('click', () => profModal.classList.add('hidden'));
  document.getElementById('cancel-profile-modal-btn')?.addEventListener('click', () => profModal.classList.add('hidden'));

  document.getElementById('save-profile-modal-btn')?.addEventListener('click', async () => {
    if (!state.currentUser) return;
    const trimmedName = document.getElementById('prof-input-name').value.trim();
    if (!trimmedName) return alert('ユーザー名を入力してください');

    const statusTag = document.getElementById('prof-input-tag').value.trim();
    const bio = document.getElementById('prof-input-bio').value.trim();
    const goalNum = Math.max(1, Math.min(500, parseInt(document.getElementById('prof-input-goal').value, 10) || 20));

    const payload = {
      id: state.currentUser.id,
      display_name: trimmedName,
      avatar_emoji: draftEmoji,
      avatar_color: draftColor,
      status_tag: statusTag,
      bio,
      daily_goal: goalNum,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabaseClient.from('profiles').upsert([payload]);
    if (error) {
      alert(`プロフィールの更新に失敗しました: ${error.message}`);
      return;
    }

    currentUserProfileData = { ...payload };
    state.profileCache[state.currentUser.id] = trimmedName;
    applyHeaderProfileUI(currentUserProfileData);
    profModal.classList.add('hidden');

    if (window.refreshDashboard) await window.refreshDashboard();
    const creatorSection = document.getElementById('creator-section');
    if (creatorSection && !creatorSection.classList.contains('hidden')) {
      await openCreatorPage(state.currentUser.id, true);
    }
  });
}

export function initAuthSession() {
  supabaseClient.auth.onAuthStateChange(async (event, session) => {
    state.currentUser = session ? session.user : null;
    const userStatusEl = document.getElementById('user-status');
    const shareNoticeEl = document.getElementById('share-login-notice');

    if (state.currentUser) {
      userStatusEl.classList.remove('hidden');
      await loadCurrentUserProfile();
      await handleInitialRouting();
    } else {
      userStatusEl.classList.add('hidden');
      showView('auth');
      const route = getInitialRouteFromUrl();
      if (route.shareId || route.deckId || route.creatorId || route.classId || route.joinCode || route.folderId) {
        shareNoticeEl.classList.remove('hidden');
      } else {
        shareNoticeEl.classList.add('hidden');
      }
    }
  });
}
