// js/googleSheetsSync.js
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly';

let accessToken = null;
let tokenClient = null;

/**
 * Google OAuth トークンを取得（初回のみポップアップ）
 */
function ensureGoogleAuth() {
  return new Promise((resolve, reject) => {
    if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.includes('ここに')) {
      reject(new Error('js/config.js に GOOGLE_CLIENT_ID が設定されていません。'));
      return;
    }
    if (typeof google === 'undefined' || !google.accounts) {
      reject(new Error('Google認証ライブラリの読み込み中です。数秒待ってから再度お試しください。'));
      return;
    }

    if (accessToken) {
      resolve(accessToken);
      return;
    }

    if (!tokenClient) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: SCOPES,
        callback: (res) => {
          if (res.error) {
            reject(new Error(res.error_description || res.error));
            return;
          }
          accessToken = res.access_token;
          const statusEl = document.getElementById('gsheet-auth-status');
          if (statusEl) statusEl.textContent = '✅ Google連携済み';
          resolve(accessToken);
        }
      });
    }

    tokenClient.requestAccessToken({ prompt: '' });
  });
}

/**
 * カード配列をスプレッドシート用の2次元配列（ヘッダー＋全4形式データ）に変換
 */
function cardsToSheetRows(cards) {
  const header = ['形式 (basic/order/multi/cloze)', '問題 / 表面 / 穴埋め文', '答え / 順番(->区切り) / 複数要素(/区切り)', 'タグ (カンマ区切り)', 'メモ・補足'];
  const rows = [header];

  (cards || []).forEach(card => {
    const type = card.type || 'basic';
    let col2 = '';
    let col3 = '';

    if (type === 'order') {
      col2 = card.question || card.front || '';
      col3 = Array.isArray(card.items) ? card.items.join(' -> ') : (card.back || '');
    } else if (type === 'multi') {
      col2 = card.question || card.front || '';
      col3 = Array.isArray(card.answers) ? card.answers.join(' / ') : (card.back || '');
    } else if (type === 'cloze') {
      col2 = card.text || card.front || '';
      col3 = card.back || '';
    } else {
      col2 = card.front || card.question || '';
      col3 = card.back || '';
    }

    const tags = Array.isArray(card.tags) ? card.tags.join(', ') : (card.tags || '');
    const note = card.note || '';
    rows.push([type, col2, col3, tags, note]);
  });

  // 空デッキでも書き方がすぐ分かるようにサンプル行を1行入れる
  if (rows.length === 1) {
    rows.push(['basic', 'apple', 'りんご', '英単語, 食べ物', 'サンプル行（自由に編集・追加してください）']);
  }

  return rows;
}

/**
 * スプレッドシートの2次元配列をStay Curiousのカードオブジェクト配列にパース
 */
export function sheetRowsToCards(rows) {
  if (!rows || rows.length === 0) return [];
  const cards = [];

  rows.forEach((row, idx) => {
    if (!row || row.length === 0) return;
    const rawType = (row[0] || '').trim().toLowerCase();
    const col2 = (row[1] || '').trim();
    const col3 = (row[2] || '').trim();
    const rawTags = (row[3] || '').trim();
    const note = (row[4] || '').trim();

    // 1行目がヘッダー行ならスキップ
    if (idx === 0 && (rawType.includes('形式') || rawType === 'type' || col2.includes('問題'))) {
      return;
    }
    if (!col2 && !col3) return;

    const tags = rawTags ? rawTags.split(/[,、]/).map(t => t.trim()).filter(Boolean) : [];
    const type = ['basic', 'order', 'multi', 'cloze'].includes(rawType) ? rawType : 'basic';

    if (type === 'order') {
      const items = col3.split(/\s*->\s*|\s*→\s*|\n/).map(s => s.trim()).filter(Boolean);
      cards.push({ type: 'order', question: col2, front: col2, items, back: items.join(' -> '), tags, note });
    } else if (type === 'multi') {
      const answers = col3.split(/\s*\/\s*|\s*／\s*|\n/).map(s => s.trim()).filter(Boolean);
      cards.push({ type: 'multi', question: col2, front: col2, answers, back: answers.join(' / '), tags, note });
    } else if (type === 'cloze') {
      cards.push({ type: 'cloze', text: col2, front: col2, back: col3, tags, note });
    } else {
      cards.push({ type: 'basic', front: col2, back: col3, tags, note });
    }
  });

  return cards;
}

/**
 * 自分のGoogleドライブにスプレッドシートを直接新規作成してデータを書き込む
 */
export async function createSpreadsheetInDrive(deckTitle, cards) {
  const token = await ensureGoogleAuth();
  const title = `StayCurious_${deckTitle || 'デッキ'}_${new Date().toLocaleDateString('ja-JP')}`;
  const rows = cardsToSheetRows(cards);

  // 1. スプレッドシート本体を作成
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: 'Cards', gridProperties: { frozenRowCount: 1 } } }]
    })
  });

  const sheetData = await createRes.json();
  if (!createRes.ok) {
    if (createRes.status === 401) accessToken = null;
    throw new Error(sheetData.error?.message || 'スプレッドシートの作成に失敗しました');
  }

  const spreadsheetId = sheetData.spreadsheetId;
  const sheetId = sheetData.sheets[0].properties.sheetId;

  // 2. カードデータを一括書き込み
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Cards!A1?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ values: rows })
  });

  // 3. ヘッダー装飾＆列幅自動調整（見やすく整形）
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.06, green: 0.72, blue: 0.5 },
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true }
              }
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)'
          }
        },
        {
          autoResizeDimensions: {
            dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 5 }
          }
        }
      ]
    })
  });

  return {
    spreadsheetId,
    spreadsheetUrl: sheetData.spreadsheetUrl,
    title
  };
}

/**
 * マイドライブ内のスプレッドシート一覧を取得（最新20件）
 */
export async function listDriveSpreadsheets() {
  const token = await ensureGoogleAuth();
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=20&fields=files(id,name,modifiedTime)`;

  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) accessToken = null;
    throw new Error(data.error?.message || 'ドライブ一覧の取得に失敗しました');
  }
  return data.files || [];
}

/**
 * 指定したスプレッドシートIDから全行を読み込む
 */
export async function fetchCardsFromSpreadsheet(spreadsheetId) {
  const token = await ensureGoogleAuth();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:E1000`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) accessToken = null;
    throw new Error(data.error?.message || 'スプレッドシートの読み込みに失敗しました');
  }
  return sheetRowsToCards(data.values || []);
}

/**
 * UIボタンとGoogleスプレッドシート連携イベントを紐付ける
 */
export function initGoogleSheetsDirectEvents({ getCurrentDeck, onCardsImported }) {
  const btnCreate = document.getElementById('btn-gsheet-create');
  const btnList = document.getElementById('btn-gsheet-list');
  const linkArea = document.getElementById('gsheet-created-link');
  const listArea = document.getElementById('gsheet-file-list-area');
  const listContainer = document.getElementById('gsheet-file-list');

  if (btnCreate) {
    btnCreate.addEventListener('click', async () => {
      const deck = getCurrentDeck();
      if (!deck) return alert('デッキが開かれていません。');

      const originalText = btnCreate.textContent;
      btnCreate.disabled = true;
      btnCreate.textContent = '⏳ ドライブに作成中...';
      if (linkArea) linkArea.innerHTML = '';

      try {
        const result = await createSpreadsheetInDrive(deck.title || deck.name, deck.cards || []);
        if (linkArea) {
          linkArea.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; background:#fff; padding:8px 12px; border-radius:8px; border:1px solid #86efac; gap:8px; flex-wrap:wrap;">
              <span style="font-size:13px; color:#166534;">✅ <strong>${result.title}</strong> を作成しました！</span>
              <a href="${result.spreadsheetUrl}" target="_blank" rel="noopener" style="background:#059669; color:#fff; padding:6px 12px; border-radius:6px; text-decoration:none; font-size:13px; font-weight:bold;">📄 シートを開く ↗</a>
            </div>
          `;
        }
        window.open(result.spreadsheetUrl, '_blank', 'noopener');
      } catch (err) {
        alert('作成エラー: ' + err.message);
      } finally {
        btnCreate.disabled = false;
        btnCreate.textContent = originalText;
      }
    });
  }

  if (btnList) {
    btnList.addEventListener('click', async () => {
      const originalText = btnList.textContent;
      btnList.disabled = true;
      btnList.textContent = '⏳ 一覧を取得中...';

      try {
        const files = await listDriveSpreadsheets();
        if (!listArea || !listContainer) return;

        listArea.classList.remove('hidden');
        if (files.length === 0) {
          listContainer.innerHTML = '<div style="font-size:13px; color:#64748b;">マイドライブにスプレッドシートが見つかりませんでした。</div>';
          return;
        }

        listContainer.innerHTML = '';
        files.forEach(file => {
          const item = document.createElement('button');
          item.type = 'button';
          item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; width:100%; text-align:left; padding:8px 10px; border:1px solid #e2e8f0; border-radius:6px; background:#f8fafc; cursor:pointer; font-size:13px;';
          const dateStr = new Date(file.modifiedTime).toLocaleDateString('ja-JP');
          item.innerHTML = `<span>📄 <strong>${file.name}</strong></span><span style="color:#64748b; font-size:11px;">更新: ${dateStr}</span>`;

          item.addEventListener('click', async () => {
            item.disabled = true;
            item.innerHTML = `<span>⏳ <strong>${file.name}</strong> を読み込み中...</span>`;
            try {
              const importedCards = await fetchCardsFromSpreadsheet(file.id);
              if (importedCards.length === 0) {
                alert('読み込めるカードデータが見つかりませんでした（2行目以降にデータが入っているか確認してください）。');
              } else {
                onCardsImported(importedCards, file.name);
                listArea.classList.add('hidden');
              }
            } catch (e) {
              alert('読み込みエラー: ' + e.message);
            } finally {
              item.disabled = false;
            }
          });

          listContainer.appendChild(item);
        });
      } catch (err) {
        alert('ドライブ取得エラー: ' + err.message);
      } finally {
        btnList.disabled = false;
        btnList.textContent = originalText;
      }
    });
  }
}
