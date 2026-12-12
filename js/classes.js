// js/classes.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';
import { fetchDisplayNames } from './auth.js';
import { updateUrlParams, showView, switchDashboardSubView, captureReturnContext, applyReturnButtonLabel } from './router.js';
import { sortByRecentUsage } from './recentTracker.js';
import { renderUniversalDeckCard } from './universalCards.js';

let cachedClasses = [];
let availableClassCandidateDecks = [];
let selectedClassDeckIds = new Set();
let isClassAddPickerOpen = false;

export async function getUserClasses() {
  if (!state.currentUser) return [];
  const { data: memberships } = await supabaseClient
    .from('class_members')
    .select('class_id, role, classes(*)')
    .eq('user_id', state.currentUser.id);
  if (!memberships) return [];
  return memberships
    .filter(m => m.classes)
    .map(m => ({ ...m.classes, myRole: m.role }));
}

export function renderLibraryClassesList() {
  const listEl = document.getElementById('classes-list');
  if (!listEl) return;
  const sortMode = document.getElementById('lib-classes-sort')?.value || 'recent';
  const keyword = (document.getElementById('library-search-input')?.value || '').trim().toLowerCase();

  let filtered = keyword
    ? cachedClasses.filter(c =>
        (c.name || '').toLowerCase().includes(keyword) ||
        (c.description || '').toLowerCase().includes(keyword) ||
        (c.invite_code || '').toLowerCase().includes(keyword)
      )
    : [...cachedClasses];

  if (sortMode === 'name') {
    filtered.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ja'));
  } else {
    filtered = sortByRecentUsage(filtered, 'classes');
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<p class="col-span-full text-slate-500 text-sm bg-white p-6 rounded-2xl border border-slate-200/80 text-center">${
      keyword
        ? '一致するクラスが見つかりません。'
        : 'まだ参加しているクラスはありません。上のフォームから新しいクラスを作成するか、招待コードで参加しましょう。'
    }</p>`;
    return;
  }

  listEl.innerHTML = filtered.map(cls => `
    <div onclick="window.openClassPage('${cls.id}')" class="sc-item-card sc-item-card-class cursor-pointer">
      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
            cls.myRole === 'owner'
              ? 'bg-teal-600 text-white'
              : 'bg-teal-50 text-teal-800 border border-teal-200/80'
          }">
            ${cls.myRole === 'owner' ? '👑 管理者' : '🎓 メンバー'}
          </span>
          <span class="text-[11px] font-mono text-slate-400">ID: ${escapeHtml(cls.invite_code)}</span>
        </div>
        <div class="space-y-1">
          <h3 class="sc-card-title text-[15px] font-extrabold truncate">${escapeHtml(cls.name)}</h3>
          <p class="text-xs text-slate-500 line-clamp-1">${cls.description ? escapeHtml(cls.description) : 'クラス共有スペース'}</p>
        </div>
      </div>
      <div class="pt-3 border-t border-teal-100/80 flex items-center justify-between">
        <span class="text-[11px] font-semibold text-teal-800/70">🏫 共有スペース</span>
        <span class="sc-card-arrow text-xs font-extrabold text-teal-700">入る →</span>
      </div>
    </div>
  `).join('');
}

export async function loadMyClasses() {
  if (!state.currentUser) return;
  const listEl = document.getElementById('classes-list');
  if (listEl) listEl.innerHTML = '<p class="text-slate-500 text-sm">読み込み中...</p>';
  cachedClasses = await getUserClasses();
  renderLibraryClassesList();
}

export async function openClassPage(classId, skipPushState = false, isBackNav = false) {
  if (!isBackNav) {
    captureReturnContext({ type: 'class', id: classId });
  }
  const { data: cls, error } = await supabaseClient.from('classes').select('*').eq('id', classId).single();
  if (error || !cls) {
    alert('クラスが見つからないか、参加メンバーではありません');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }

  state.currentClass = cls;
  isClassAddPickerOpen = false;

  if (!skipPushState) updateUrlParams({ class: cls.id });
  applyReturnButtonLabel('class-back-btn', '← ライブラリ（クラス）に戻る');
  showView('class');

  document.getElementById('class-detail-name').textContent = cls.name;
  document.getElementById('class-detail-desc').textContent = cls.description || '説明なし';
  document.getElementById('class-invite-code').textContent = cls.invite_code;

  const inviteUrl = new URL(window.location.href);
  inviteUrl.search = `?join=${cls.invite_code}`;
  document.getElementById('class-invite-url-input').value = inviteUrl.toString();

  const isOwner = state.currentUser && cls.owner_id === state.currentUser.id;
  const actionsEl = document.getElementById('class-owner-actions');
  if (isOwner) {
    actionsEl.innerHTML = `<button type="button" onclick="window.deleteCurrentClass()" class="text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold px-3 py-2 rounded-lg transition">クラスを削除</button>`;
  } else {
    actionsEl.innerHTML = `<button type="button" onclick="window.leaveCurrentClass()" class="text-xs bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 font-bold px-3 py-2 rounded-lg transition">クラスを退会</button>`;
  }

  await loadClassDecksAndMembers(cls.id);
}

function renderClassMultiSelectPicker() {
  const selectEl = document.getElementById('class-add-deck-select');
  const addBtn = document.getElementById('class-add-deck-btn');
  if (!selectEl || !addBtn) return;

  const wrapper = selectEl.parentElement;
  selectEl.classList.add('hidden');

  let pickerEl = document.getElementById('class-multi-deck-picker');
  if (!pickerEl) {
    pickerEl = document.createElement('div');
    pickerEl.id = 'class-multi-deck-picker';
    pickerEl.className = 'w-full space-y-2.5';
    wrapper.insertBefore(pickerEl, selectEl);
  }

  // 閉じているときはコンパクトな開閉ボタンのみ表示
  if (!isClassAddPickerOpen) {
    addBtn.classList.add('hidden');
    const remainCount = availableClassCandidateDecks.length;
    pickerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <button type="button" id="open-class-deck-picker-btn"
          class="inline-flex items-center gap-2 text-xs font-extrabold px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 transition">
          <span>＋ マイ単語帳をクラスに共有する</span>
          ${remainCount > 0 ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-indigo-600">${remainCount}件追加可</span>` : ''}
        </button>
      </div>
    `;
    pickerEl.querySelector('#open-class-deck-picker-btn')?.addEventListener('click', () => {
      isClassAddPickerOpen = true;
      renderClassMultiSelectPicker();
    });
    return;
  }

  // 開いているときの表示
  addBtn.classList.remove('hidden');

  if (availableClassCandidateDecks.length === 0) {
    pickerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
        <p class="text-xs text-slate-500">追加できるマイ単語帳がありません（すべてこのクラスに共有済みです）</p>
        <button type="button" id="close-class-deck-picker-btn" class="text-xs font-bold text-slate-500 hover:text-slate-800 shrink-0">▲ 閉じる</button>
      </div>
    `;
    pickerEl.querySelector('#close-class-deck-picker-btn')?.addEventListener('click', () => {
      isClassAddPickerOpen = false;
      renderClassMultiSelectPicker();
    });
    addBtn.classList.add('hidden');
    return;
  }

  const existingSearch = document.getElementById('class-multi-deck-search')?.value || '';
  pickerEl.innerHTML = `
    <div class="flex items-center justify-between pb-1">
      <span class="text-xs font-extrabold text-slate-700">共有するマイ単語帳を選択</span>
      <button type="button" id="close-class-deck-picker-btn"
        class="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition">
        ▲ 閉じる
      </button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <input type="text" id="class-multi-deck-search" value="${escapeHtml(existingSearch)}"
        placeholder="🔍 タイトル・教科書名で絞り込み..."
        class="flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-2 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
      <button type="button" id="class-multi-select-all-btn"
        class="text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 transition">
        表示中をすべて選択
      </button>
      <button type="button" id="class-multi-clear-btn"
        class="text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition">
        選択解除
      </button>
    </div>
    <div id="class-multi-deck-checklist" class="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50"></div>
  `;

  const renderChecklist = () => {
    const kw = (document.getElementById('class-multi-deck-search')?.value || '').trim().toLowerCase();
    const listContainer = document.getElementById('class-multi-deck-checklist');
    if (!listContainer) return;

    const filtered = kw
      ? availableClassCandidateDecks.filter(d =>
          (d.title || '').toLowerCase().includes(kw) ||
          (d.textbook_name || '').toLowerCase().includes(kw)
        )
      : availableClassCandidateDecks;

    if (filtered.length === 0) {
      listContainer.innerHTML = `<p class="p-3 text-xs text-slate-400 text-center">一致する単語帳がありません</p>`;
    } else {
      listContainer.innerHTML = filtered.map(d => {
        const checked = selectedClassDeckIds.has(d.id);
        return `
          <label class="flex items-center gap-2.5 px-3 py-2.5 cursor-pointer hover:bg-indigo-50/60 transition select-none ${checked ? 'bg-indigo-50/80' : ''}">
            <input type="checkbox" value="${d.id}" ${checked ? 'checked' : ''} class="class-deck-checkbox w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(d.title)}</p>
              ${d.textbook_name ? `<p class="text-[11px] text-indigo-600 truncate">${escapeHtml(d.textbook_name)}</p>` : ''}
            </div>
          </label>
        `;
      }).join('');
    }

    const count = selectedClassDeckIds.size;
    addBtn.disabled = count === 0;
    if (count > 0) {
      addBtn.textContent = `選択した ${count} 件をクラスに追加`;
      addBtn.className = 'bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold px-5 py-2.5 rounded-xl shadow-xs transition cursor-pointer';
    } else {
      addBtn.textContent = '追加するセットを選択してください';
      addBtn.className = 'bg-slate-200 text-slate-500 text-xs font-bold px-5 py-2.5 rounded-xl cursor-not-allowed';
    }
  };

  pickerEl.querySelector('#close-class-deck-picker-btn')?.addEventListener('click', () => {
    isClassAddPickerOpen = false;
    renderClassMultiSelectPicker();
  });
  pickerEl.querySelector('#class-multi-deck-search')?.addEventListener('input', renderChecklist);
  pickerEl.querySelector('#class-multi-select-all-btn')?.addEventListener('click', () => {
    const kw = (document.getElementById('class-multi-deck-search')?.value || '').trim().toLowerCase();
    const filtered = kw
      ? availableClassCandidateDecks.filter(d =>
          (d.title || '').toLowerCase().includes(kw) ||
          (d.textbook_name || '').toLowerCase().includes(kw)
        )
      : availableClassCandidateDecks;
    filtered.forEach(d => selectedClassDeckIds.add(d.id));
    renderChecklist();
  });
  pickerEl.querySelector('#class-multi-clear-btn')?.addEventListener('click', () => {
    selectedClassDeckIds.clear();
    renderChecklist();
  });
  pickerEl.querySelector('#class-multi-deck-checklist')?.addEventListener('change', (e) => {
    const cb = e.target.closest('.class-deck-checkbox');
    if (!cb) return;
    if (cb.checked) selectedClassDeckIds.add(cb.value);
    else selectedClassDeckIds.delete(cb.value);
    renderChecklist();
  });

  renderChecklist();
}

async function loadClassDecksAndMembers(classId) {
  const decksListEl = document.getElementById('class-decks-list');
  const membersListEl = document.getElementById('class-members-list');
  decksListEl.innerHTML = '<p class="text-slate-500 text-sm">読み込み中...</p>';

  const [
    { data: classDeckRows },
    { data: memberRows },
    { data: myDecks }
  ] = await Promise.all([
    supabaseClient.from('class_decks').select('deck_id, added_by, added_at, decks(*)').eq('class_id', classId).order('added_at', { ascending: false }),
    supabaseClient.from('class_members').select('user_id, role').eq('class_id', classId),
    supabaseClient.from('decks').select('id, title, textbook_name').eq('user_id', state.currentUser.id).order('created_at', { ascending: false })
  ]);

  const sharedDeckIds = new Set((classDeckRows || []).map(r => r.deck_id));
  availableClassCandidateDecks = (myDecks || []).filter(d => !sharedDeckIds.has(d.id));
  selectedClassDeckIds = new Set([...selectedClassDeckIds].filter(id => availableClassCandidateDecks.some(d => d.id === id)));
  renderClassMultiSelectPicker();

  const allUserIds = [
    ...(memberRows || []).map(m => m.user_id),
    ...(classDeckRows || []).filter(r => r.decks).map(r => r.decks.user_id)
  ];
  await fetchDisplayNames(allUserIds);

  const members = memberRows || [];
  document.getElementById('class-members-count').textContent = members.length;
  membersListEl.innerHTML = members.map(m => {
    const name = state.profileCache[m.user_id] || 'メンバー';
    return `
      <button type="button" onclick="window.openCreatorPage('${m.user_id}')" class="inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 px-3 py-1.5 rounded-full font-medium transition">
        <span>${m.role === 'owner' ? '👑' : '👤'}</span>
        <span>${escapeHtml(name)}</span>
      </button>
    `;
  }).join('');

  const validDeckRows = (classDeckRows || []).filter(r => r.decks);
  document.getElementById('class-decks-count').textContent = validDeckRows.length;

  if (validDeckRows.length === 0) {
    decksListEl.innerHTML = '<p class="col-span-full text-slate-500 text-sm bg-white p-5 rounded-2xl border border-slate-200/80 text-center">このクラスにはまだ単語帳が共有されていません。「＋ マイ単語帳をクラスに共有する」から追加しましょう！</p>';
    return;
  }

  decksListEl.innerHTML = validDeckRows.map(row => {
    const deck = row.decks;
    const creatorName = state.profileCache[deck.user_id] || '作成者';
    const canRemove = state.currentUser && (
      deck.user_id === state.currentUser.id ||
      row.added_by === state.currentUser.id ||
      state.currentClass.owner_id === state.currentUser.id
    );
    return renderUniversalDeckCard(deck, {
      variant: 'class',
      creatorName,
      showCreator: true,
      actionLabel: '開く →',
      removeAction: canRemove
        ? { label: '共有解除', onClick: `window.removeDeckFromClass('${classId}', '${deck.id}')` }
        : null
    });
  }).join('');
}

export async function joinClassByCode(rawCode, skipPushState = false) {
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) return alert('招待コードを入力してください');
  if (!state.currentUser) return;

  const { data: targetClass, error: findErr } = await supabaseClient
    .from('classes')
    .select('*')
    .eq('invite_code', code)
    .maybeSingle();

  if (findErr || !targetClass) {
    alert('招待コードが見つかりません。コードが正しいか確認してください。');
    updateUrlParams({}, true);
    showView('dashboard');
    return;
  }

  const { error: joinErr } = await supabaseClient
    .from('class_members')
    .insert([{ class_id: targetClass.id, user_id: state.currentUser.id, role: 'member' }]);

  if (joinErr && joinErr.code !== '23505') {
    alert(`クラスへの参加に失敗しました: ${joinErr.message}`);
    return;
  }

  await openClassPage(targetClass.id, skipPushState);
}

export function initClassEvents() {
  document.getElementById('create-class-btn').addEventListener('click', async () => {
    const nameEl = document.getElementById('new-class-name');
    const descEl = document.getElementById('new-class-desc');
    const name = nameEl.value.trim();
    const desc = descEl.value.trim();
    if (!name) return alert('クラス名を入力してください');
    if (!state.currentUser) return;

    const { data: created, error } = await supabaseClient
      .from('classes')
      .insert([{ name, description: desc || null, owner_id: state.currentUser.id }])
      .select()
      .single();

    if (error || !created) {
      alert(`クラス作成エラー: ${error ? error.message : '作成に失敗しました'}`);
      return;
    }

    await supabaseClient.from('class_members').insert([{ class_id: created.id, user_id: state.currentUser.id, role: 'owner' }]);
    nameEl.value = '';
    descEl.value = '';
    await openClassPage(created.id);
  });

  document.getElementById('join-class-btn').addEventListener('click', async () => {
    const input = document.getElementById('join-class-code-input');
    await joinClassByCode(input.value);
    input.value = '';
  });

  document.getElementById('copy-class-invite-btn').addEventListener('click', async () => {
    const input = document.getElementById('class-invite-url-input');
    const btn = document.getElementById('copy-class-invite-btn');
    try {
      await navigator.clipboard.writeText(input.value);
      const orig = btn.textContent;
      btn.textContent = '✓ コピー完了！';
      setTimeout(() => { btn.textContent = orig; }, 2000);
    } catch {
      input.select();
      document.execCommand('copy');
      alert('招待URLをコピーしました！');
    }
  });

  document.getElementById('class-add-deck-btn').addEventListener('click', async () => {
    if (!state.currentClass || !state.currentUser) return;
    const deckIds = [...selectedClassDeckIds];
    if (deckIds.length === 0) return alert('追加するマイ単語帳を1つ以上選択してください');

    const btn = document.getElementById('class-add-deck-btn');
    btn.disabled = true;
    btn.textContent = '追加中...';

    const rows = deckIds.map(deckId => ({
      class_id: state.currentClass.id,
      deck_id: deckId,
      added_by: state.currentUser.id
    }));

    const { error } = await supabaseClient
      .from('class_decks')
      .upsert(rows, { onConflict: 'class_id,deck_id', ignoreDuplicates: true });

    if (error) {
      alert(`共有エラー: ${error.message}`);
      btn.disabled = false;
    } else {
      selectedClassDeckIds.clear();
      isClassAddPickerOpen = false;
      await loadClassDecksAndMembers(state.currentClass.id);
    }
  });

  window.openClassPage = openClassPage;

  window.removeDeckFromClass = async function(classId, deckId) {
    if (!confirm('この単語帳のクラス共有を解除しますか？')) return;
    await supabaseClient.from('class_decks').delete().eq('class_id', classId).eq('deck_id', deckId);
    await loadClassDecksAndMembers(classId);
  };

  window.deleteCurrentClass = async function() {
    if (!state.currentClass) return;
    if (!confirm('このクラスを完全に削除しますか？（単語帳自体は削除されません）')) return;
    const { error } = await supabaseClient.from('classes').delete().eq('id', state.currentClass.id);
    if (error) alert(`削除エラー: ${error.message}`);
    else {
      state.currentClass = null;
      switchDashboardSubView('library', true, false, { libTab: 'classes' });
      showView('dashboard');
      if (window.refreshDashboard) await window.refreshDashboard();
    }
  };

  window.leaveCurrentClass = async function() {
    if (!state.currentClass || !state.currentUser) return;
    if (!confirm('このクラスから退会しますか？')) return;
    await supabaseClient.from('class_members').delete().eq('class_id', state.currentClass.id).eq('user_id', state.currentUser.id);
    state.currentClass = null;
    switchDashboardSubView('library', true, false, { libTab: 'classes' });
    showView('dashboard');
    if (window.refreshDashboard) await window.refreshDashboard();
  };
}
