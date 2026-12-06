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

const INACTIVE_DAYS_LIMIT = 45; // 45日（約1.5か月）ぶりのログインでOTPを要求
const PENDING_ROUTE_KEY = 'stay_curious_pending_route';
const PENDING_SIGNUP_NAME_KEY = 'stay_curious_pending_signup_name';

let otpFlowState = {
  mode: null, // 'signup' | 'recovery' | 'inactive_login'
  email: '',
  pendingUsername: ''
};
let isGateChecking = false;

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

function translateAuthError(msg = '') {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'メールアドレスまたはパスワードが正しくありません。';
  if (m.includes('email not confirmed')) return 'メールアドレスの認証が完了していません。届いた6桁コードで認証してください。';
  if (m.includes('user already registered')) return 'このメールアドレスはすでに登録されています。ログイン画面からログインしてください。';
  if (m.includes('token has expired') || m.includes('invalid token') || m.includes('otp')) return '認証コードが正しくないか、有効期限が切れています。再送信をお試しください。';
  if (m.includes('rate limit') || m.includes('too many requests')) return '短時間にリクエストが集中しています。少し時間をおいて再度お試しください。';
  if (m.includes('password should be at least')) return 'パスワードは6文字以上で入力してください。';
  return msg;
}

function showAuthFeedback(message, type = 'error') {
  const el = document.getElementById('auth-feedback-banner');
  if (!el) return;
  if (!message) {
    el.classList.add('hidden');
    return;
  }
  el.textContent = message;
  el.className = type === 'success'
    ? 'text-xs p-3 rounded-xl mb-4 font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200'
    : 'text-xs p-3 rounded-xl mb-4 font-semibold bg-rose-50 text-rose-800 border border-rose-200';
  el.classList.remove('hidden');
}

function switchAuthSubView(viewName) {
  showAuthFeedback('');
  const views = ['login', 'signup', 'otp', 'forgot', 'reset-pw'];
  views.forEach(v => {
    document.getElementById(`auth-view-${v}`)?.classList.toggle('hidden', v !== viewName);
  });

  const heading = document.getElementById('auth-heading');
  const sub = document.getElementById('auth-subheading');
  if (!heading || !sub) return;

  if (viewName === 'login') {
    heading.textContent = 'Stay Curious! にログイン';
    sub.textContent = 'すべての学習機能を完全無料で利用できます';
  } else if (viewName === 'signup') {
    heading.textContent = '新規アカウント登録';
    sub.textContent = '登録メールアドレスに6桁の確認コードをお送りします';
  } else if (viewName === 'otp') {
    heading.textContent = 'ワンタイムパスコード認証';
    sub.textContent = 'メールに届いた6桁の数字を入力してください';
  } else if (viewName === 'forgot') {
    heading.textContent = 'パスワードの再設定';
    sub.textContent = '本人確認用の6桁コードをメールで送信します';
  } else if (viewName === 'reset-pw') {
    heading.textContent = '新しいパスワードの設定';
    sub.textContent = '次回から使用するパスワードを入力してください';
  }
}

function capturePendingDeepLinkIfNeeded() {
  const route = getInitialRouteFromUrl();
  if (route.shareId || route.deckId || route.creatorId || route.classId || route.joinCode || route.folderId) {
    try {
      sessionStorage.setItem(PENDING_ROUTE_KEY, JSON.stringify(route));
    } catch {}
    return true;
  }
  try {
    return Boolean(sessionStorage.getItem(PENDING_ROUTE_KEY));
  } catch {
    return false;
  }
}

function consumePendingRoute() {
  try {
    const raw = sessionStorage.getItem(PENDING_ROUTE_KEY);
    if (raw) {
      sessionStorage.removeItem(PENDING_ROUTE_KEY);
      return JSON.parse(raw);
    }
  } catch {}
  return getInitialRouteFromUrl();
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
  if (!state.currentUser) return null;
  let pendingSignupName = '';
  try {
    pendingSignupName = sessionStorage.getItem(PENDING_SIGNUP_NAME_KEY) || '';
    if (pendingSignupName) sessionStorage.removeItem(PENDING_SIGNUP_NAME_KEY);
  } catch {}

  const metaName = state.currentUser.user_metadata?.full_name || state.currentUser.user_metadata?.display_name || '';
  const fallbackName = pendingSignupName || metaName || (state.currentUser.email ? state.currentUser.email.split('@')[0] : 'ユーザー');

  const { data } = await supabaseClient
    .from('profiles')
    .select('display_name, avatar_emoji, avatar_color, status_tag, bio, daily_goal, last_verified_login_at')
    .eq('id', state.currentUser.id)
    .maybeSingle();

  if (data && data.display_name) {
    currentUserProfileData = {
      display_name: pendingSignupName || data.display_name,
      avatar_emoji: data.avatar_emoji || '🦉',
      avatar_color: data.avatar_color || 'indigo',
      status_tag: data.status_tag || '',
      bio: data.bio || '',
      daily_goal: Number(data.daily_goal) > 0 ? Number(data.daily_goal) : 20,
      last_verified_login_at: data.last_verified_login_at || null
    };
    if (pendingSignupName) {
      await supabaseClient.from('profiles').update({ display_name: pendingSignupName }).eq('id', state.currentUser.id);
    }
  } else {
    const nowIso = new Date().toISOString();
    currentUserProfileData = {
      display_name: fallbackName,
      avatar_emoji: '🦉',
      avatar_color: 'indigo',
      status_tag: '',
      bio: '',
      daily_goal: 20,
      last_verified_login_at: nowIso
    };
    await supabaseClient.from('profiles').upsert([{
      id: state.currentUser.id,
      ...currentUserProfileData
    }]);
  }

  state.profileCache[state.currentUser.id] = currentUserProfileData.display_name;
  applyHeaderProfileUI(currentUserProfileData);
  return currentUserProfileData;
}

async function touchVerifiedLoginTimestamp() {
  if (!state.currentUser) return;
  const nowIso = new Date().toISOString();
  currentUserProfileData.last_verified_login_at = nowIso;
  await supabaseClient
    .from('profiles')
    .update({ last_verified_login_at: nowIso })
    .eq('id', state.currentUser.id);
}

export async function handleInitialRouting() {
  const route = consumePendingRoute();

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
  // パスワード表示/非表示トグル
  document.querySelectorAll('.pw-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.togglePw);
      if (!target) return;
      const isHidden = target.type === 'password';
      target.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? '🙈' : '👁️';
    });
  });

  // 画面切り替えボタン
  document.getElementById('goto-signup-btn')?.addEventListener('click', () => switchAuthSubView('signup'));
  document.getElementById('goto-forgot-btn')?.addEventListener('click', () => {
    const loginEmail = document.getElementById('auth-email')?.value.trim();
    if (loginEmail) document.getElementById('forgot-email').value = loginEmail;
    switchAuthSubView('forgot');
  });
  document.querySelectorAll('.back-to-login-btn').forEach(btn => {
    btn.addEventListener('click', () => switchAuthSubView('login'));
  });

  // 1. Googleアカウントでログイン
  document.getElementById('google-login-btn')?.addEventListener('click', async () => {
    capturePendingDeepLinkIfNeeded();
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + window.location.pathname
      }
    });
    if (error) showAuthFeedback(`Googleログインエラー: ${translateAuthError(error.message)}`);
  });

  // 2. メール＋パスワードでログイン
  document.getElementById('auth-login-form')?.addEventListener('submit', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    if (!email || !password) return showAuthFeedback('メールアドレスとパスワードを入力してください。');

    capturePendingDeepLinkIfNeeded();
    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    btn.textContent = 'ログイン確認中...';

    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = 'ログイン';

    if (error) {
      if (error.message.toLowerCase().includes('email not confirmed')) {
        otpFlowState = { mode: 'signup', email, pendingUsername: '' };
        document.getElementById('otp-target-email').textContent = email;
        document.getElementById('otp-purpose-text').textContent = 'メールアドレスの未認証アカウントです。6桁の確認コードを入力してください。';
        await supabaseClient.auth.resend({ type: 'signup', email });
        switchAuthSubView('otp');
        showAuthFeedback('確認コードを再送信しました。メールをご確認ください。', 'success');
      } else {
        showAuthFeedback(translateAuthError(error.message));
      }
    }
  });

  // 3. 新規登録（ユーザー名・メール・パスワード2回 → 6桁OTP画面へ）
  document.getElementById('auth-signup-form')?.addEventListener('submit', async () => {
    const username = document.getElementById('signup-username').value.trim();
    const email = document.getElementById('signup-email').value.trim();
    const pw1 = document.getElementById('signup-password').value;
    const pw2 = document.getElementById('signup-password-confirm').value;

    if (!username) return showAuthFeedback('ユーザー名を入力してください。');
    if (!email) return showAuthFeedback('メールアドレスを入力してください。');
    if (pw1.length < 6) return showAuthFeedback('パスワードは6文字以上で入力してください。');
    if (pw1 !== pw2) return showAuthFeedback('確認用パスワードが一致していません。もう一度ご確認ください。');

    capturePendingDeepLinkIfNeeded();
    const btn = document.getElementById('signup-submit-btn');
    btn.disabled = true;
    btn.textContent = '確認コードを送信中...';

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password: pw1,
      options: {
        data: { display_name: username }
      }
    });

    btn.disabled = false;
    btn.textContent = '確認コードを送信して登録する';

    if (error) {
      showAuthFeedback(translateAuthError(error.message));
      return;
    }

    // すでに登録済みメールの場合、identitiesが空で返ることがある
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      showAuthFeedback('このメールアドレスはすでに登録されています。ログイン画面からログインしてください。');
      return;
    }

    try {
      sessionStorage.setItem(PENDING_SIGNUP_NAME_KEY, username);
    } catch {}

    otpFlowState = { mode: 'signup', email, pendingUsername: username };
    document.getElementById('otp-target-email').textContent = email;
    document.getElementById('otp-purpose-text').textContent = '新規登録の本人確認：メールに届いた6桁のコードを入力してください。';
    document.getElementById('otp-code-input').value = '';
    switchAuthSubView('otp');
    showAuthFeedback('6桁の確認コードをメールで送信しました！', 'success');
  });

  // 4. パスワード忘れた場合 → 6桁リセットコード送信
  document.getElementById('auth-forgot-form')?.addEventListener('submit', async () => {
    const email = document.getElementById('forgot-email').value.trim();
    if (!email) return showAuthFeedback('メールアドレスを入力してください。');

    const btn = document.getElementById('send-reset-otp-btn');
    btn.disabled = true;
    btn.textContent = '送信中...';

    const { error } = await supabaseClient.auth.resetPasswordForEmail(email);
    btn.disabled = false;
    btn.textContent = '再設定コードを送信する';

    if (error) {
      showAuthFeedback(translateAuthError(error.message));
      return;
    }

    otpFlowState = { mode: 'recovery', email, pendingUsername: '' };
    document.getElementById('otp-target-email').textContent = email;
    document.getElementById('otp-purpose-text').textContent = 'パスワード再設定の本人確認：届いた6桁コードを入力してください。';
    document.getElementById('otp-code-input').value = '';
    switchAuthSubView('otp');
    showAuthFeedback('再設定用の6桁コードを送信しました！', 'success');
  });

  // 5. ワンタイムパスコード（OTP）の検証（6〜8桁対応）
  document.getElementById('auth-otp-form')?.addEventListener('submit', async () => {
    const token = document.getElementById('otp-code-input').value.trim().replace(/\s+/g, '');
    if (token.length < 6 || token.length > 8) return showAuthFeedback('メールに届いた8桁の数字を入力してください。');

    const btn = document.getElementById('verify-otp-btn');
    btn.disabled = true;
    btn.textContent = 'コードを照合中...';

    const verifyType = otpFlowState.mode === 'recovery'
      ? 'recovery'
      : otpFlowState.mode === 'inactive_login'
        ? 'email'
        : 'signup';

    const { error } = await supabaseClient.auth.verifyOtp({
      email: otpFlowState.email,
      token,
      type: verifyType
    });

    btn.disabled = false;
    btn.textContent = '認証して進む';

    if (error) {
      showAuthFeedback(translateAuthError(error.message));
      return;
    }

    if (otpFlowState.mode === 'recovery') {
      // パスワード再設定フローなら新しいパスワード入力画面へ
      switchAuthSubView('reset-pw');
      return;
    }

    // 新規登録 or 久しぶりログイン認証完了 → 日時更新してホーム/共有先へ
    otpFlowState.mode = null;
    if (state.currentUser) {
      await loadCurrentUserProfile();
      await touchVerifiedLoginTimestamp();
      document.getElementById('user-status')?.classList.remove('hidden');
      await handleInitialRouting();
    }
  });

  // OTP再送信＆キャンセル
  document.getElementById('resend-otp-btn')?.addEventListener('click', async () => {
    if (!otpFlowState.email) return;
    let res;
    if (otpFlowState.mode === 'recovery') {
      res = await supabaseClient.auth.resetPasswordForEmail(otpFlowState.email);
    } else if (otpFlowState.mode === 'inactive_login') {
      res = await supabaseClient.auth.signInWithOtp({ email: otpFlowState.email, options: { shouldCreateUser: false } });
    } else {
      res = await supabaseClient.auth.resend({ type: 'signup', email: otpFlowState.email });
    }
    if (res?.error) showAuthFeedback(translateAuthError(res.error.message));
    else showAuthFeedback('新しい6桁コードを再送信しました！', 'success');
  });

  document.getElementById('cancel-otp-btn')?.addEventListener('click', async () => {
    if (otpFlowState.mode === 'inactive_login') {
      await supabaseClient.auth.signOut();
    }
    otpFlowState = { mode: null, email: '', pendingUsername: '' };
    switchAuthSubView('login');
  });

  // 6. パスワード再設定後の新パスワード保存
  document.getElementById('auth-reset-pw-form')?.addEventListener('submit', async () => {
    const pw1 = document.getElementById('reset-new-password').value;
    const pw2 = document.getElementById('reset-new-password-confirm').value;
    if (pw1.length < 6) return showAuthFeedback('パスワードは6文字以上で入力してください。');
    if (pw1 !== pw2) return showAuthFeedback('確認用パスワードが一致していません。');

    const btn = document.getElementById('save-new-password-btn');
    btn.disabled = true;
    btn.textContent = '更新中...';

    const { error } = await supabaseClient.auth.updateUser({ password: pw1 });
    btn.disabled = false;
    btn.textContent = '新しいパスワードを保存してログイン';

    if (error) {
      showAuthFeedback(translateAuthError(error.message));
      return;
    }

    otpFlowState = { mode: null, email: '', pendingUsername: '' };
    await loadCurrentUserProfile();
    await touchVerifiedLoginTimestamp();
    document.getElementById('user-status')?.classList.remove('hidden');
    await handleInitialRouting();
  });

  // ログアウト
  document.getElementById('logout-btn').addEventListener('click', async () => {
    otpFlowState = { mode: null, email: '', pendingUsername: '' };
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

    currentUserProfileData = { ...currentUserProfileData, ...payload };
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
    if (isGateChecking) return;
    state.currentUser = session ? session.user : null;
    const userStatusEl = document.getElementById('user-status');
    const shareNoticeEl = document.getElementById('share-login-notice');

    if (state.currentUser) {
      // パスワード再設定OTP直後は新パスワード入力画面のままにする
      if (otpFlowState.mode === 'recovery') {
        userStatusEl?.classList.add('hidden');
        showView('auth');
        switchAuthSubView('reset-pw');
        return;
      }

      isGateChecking = true;
      try {
        const prof = await loadCurrentUserProfile();

        // 45日（約1.5か月）以上ログインがなかった場合は追加で6桁OTP本人確認を要求
        if (event === 'SIGNED_IN' && prof?.last_verified_login_at && otpFlowState.mode !== 'signup') {
          const lastMs = new Date(prof.last_verified_login_at).getTime();
          const diffDays = (Date.now() - lastMs) / (1000 * 60 * 60 * 24);
          if (!Number.isNaN(diffDays) && diffDays >= INACTIVE_DAYS_LIMIT && state.currentUser.email) {
            otpFlowState = { mode: 'inactive_login', email: state.currentUser.email, pendingUsername: '' };
            userStatusEl?.classList.add('hidden');
            showView('auth');
            document.getElementById('otp-target-email').textContent = state.currentUser.email;
            document.getElementById('otp-purpose-text').textContent = `お久しぶりです（${Math.floor(diffDays)}日ぶりのログイン）！セキュリティ保護のため、登録メール宛に6桁の確認コードを送信しました。`;
            document.getElementById('otp-code-input').value = '';
            switchAuthSubView('otp');

            const { error: otpErr } = await supabaseClient.auth.signInWithOtp({
              email: state.currentUser.email,
              options: { shouldCreateUser: false }
            });
            if (otpErr) {
              showAuthFeedback(`確認コード送信エラー: ${translateAuthError(otpErr.message)}`);
            } else {
              showAuthFeedback('6桁の確認コードを送信しました。メールをご確認ください。', 'success');
            }
            return;
          }
        }

        await touchVerifiedLoginTimestamp();
        userStatusEl?.classList.remove('hidden');
        await handleInitialRouting();
      } finally {
        isGateChecking = false;
      }
    } else {
      userStatusEl?.classList.add('hidden');
      showView('auth');
      if (!otpFlowState.mode) {
        switchAuthSubView('login');
      }
      const hasPending = capturePendingDeepLinkIfNeeded();
      if (hasPending) {
        shareNoticeEl?.classList.remove('hidden');
      } else {
        shareNoticeEl?.classList.add('hidden');
      }
    }
  });
}
