// js/googleSheetsSync.js
import { GOOGLE_CLIENT_ID, escapeHtml } from './config.js';
import { state } from './state.js';
import { serializeCards } from './importExport.js';

const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly';

let accessToken = null;
let tokenClient = null;

/**
 * Google OAuth アクセストークン取得
 */
function ensureGoogleAuth() {
  return new Promise((resolve, reject) => {
    if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.includes('ここに')) {
      reject(new Error('js/config.js に GOOGLE_CLIENT_ID が設定されていません。'));
      return;
    }
    if (typeof google === 'undefined' || !google.accounts) {
      reject(new Error('Google認証ライブラリの読み込み中です。少し待ってから再度お試しください。'));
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
          const badge = document.getElementById('gsheet-auth-status');
          if (badge) {
            badge.textContent = '✅ Google連携済み';
            badge.className = 'text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
          }
          resolve(accessToken);
        }
      });
    }

    tokenClient.requestAccessToken({ prompt: '' });
  });
}

/**
 * Stay Curious のカードをスプレッドシート書き込み用の2次元配列に変換
 */
function buildSheetValues(cards) {
  // 既存の serializeCards と同じ4列構成にする（再インポートと完全互換）
  const tsv = serializeCards(cards, '\t');
  const rows = tsv.split('\n').map(line => line.split('\t'));

  // カードが0枚の場合は全4形式のサンプル行を自動挿入
  if (rows.length <= 1) {
    rows.push(
      ['achieve', '〜を達成する', '12', 'No.1'],
      ['[並べ替え] 以下の出来事を古い順に並べ替えよ', '大化の改新 | 平城京遷都 | 平安京遷都', '45', '問3'],
      ['[複数] 日本国憲法の三大原理を3つ挙げよ', '国民主権 | 基本的人権の尊重 | 平和主義', '88', '4'],
      ['[穴埋め] 光合成は植物の{{葉緑体}}で行われ、{{デンプン}}と酸素をつくる。', '', '50', '2']
    );
  }
  return rows;
}

/**
 * 自分のGoogleドライブにスプレッドシートを直接作成してデータを書き込む
 */
export async function createSpreadsheetInDrive() {
  const token = await ensureGoogleAuth();
  const deckTitle = state.currentDeck?.title || 'StayCurious_Deck';
  const dateStr = new Date().toLocaleDateString('ja-JP');
  const title = `StayCurious_${deckTitle}_${dateStr}`;
  const values = buildSheetValues(state.currentCards || []);

  // 1. スプレッドシート本体を新規作成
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

  // 2. 全カードデータを書き込み
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Cards!A1?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ values })
  });

  // 3. ヘッダー装飾＆列幅自動調整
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
            dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 4 }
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
 * マイドライブ内のスプレッドシート一覧を取得（更新日順・最新20件）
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
 * 指定したスプレッドシートから全行を取得してTSV文字列に変換
 */
export async function fetchSpreadsheetAsTsv(spreadsheetId) {
  const token = await ensureGoogleAuth();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:D1000`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) accessToken = null;
    throw new Error(data.error?.message || 'シートの読み込みに失敗しました');
  }

  const rows = data.values || [];
  return rows.map(row => {
    const cells = [row[0] || '', row[1] || '', row[2] || '', row[3] || ''];
    return cells.map(cell => {
      const str = String(cell);
      return (str.includes('\t') || str.includes('"') || str.includes('\n'))
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    }).join('\t');
  }).join('\n');
}

/**
 * UIボタンとGoogleスプレッドシート連携イベントを初期化
 */
export function initGoogleSheetsDirectEvents(onTsvLoaded) {
  const btnCreate = document.getElementById('gsheet-create-btn');
  const btnList = document.getElementById('gsheet-list-btn');
  const linkArea = document.getElementById('gsheet-created-link-area');
  const listArea = document.getElementById('gsheet-file-list-area');
  const listContainer = document.getElementById('gsheet-file-list');

  if (btnCreate) {
    btnCreate.addEventListener('click', async () => {
      if (!state.currentDeck) return alert('単語帳が開かれていません');

      const origText = btnCreate.textContent;
      btnCreate.disabled = true;
      btnCreate.textContent = '⏳ ドライブに作成中...';
      if (linkArea) linkArea.innerHTML = '';

      try {
        const result = await createSpreadsheetInDrive();
        if (linkArea) {
          linkArea.innerHTML = `
            <div class="mt-2 p-2.5 rounded-lg bg-white border border-emerald-200 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs text-emerald-800 font-medium">✅ <strong>${escapeHtml(result.title)}</strong> を作成しました</span>
              <a href="${result.spreadsheetUrl}" target="_blank" rel="noopener" class="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">
                📄 シートを開く ↗
              </a>
            </div>
          `;
        }
        window.open(result.spreadsheetUrl, '_blank', 'noopener');
      } catch (err) {
        alert(`作成エラー: ${err.message}`);
      } finally {
        btnCreate.disabled = false;
        btnCreate.textContent = origText;
      }
    });
  }

  if (btnList) {
    btnList.addEventListener('click', async () => {
      const origText = btnList.textContent;
      btnList.disabled = true;
      btnList.textContent = '⏳ 一覧を取得中...';

      try {
        const files = await listDriveSpreadsheets();
        if (!listArea || !listContainer) return;

        listArea.classList.remove('hidden');
        if (files.length === 0) {
          listContainer.innerHTML = '<p class="text-xs text-slate-500 py-2">マイドライブにスプレッドシートが見つかりませんでした。</p>';
          return;
        }

        listContainer.innerHTML = '';
        files.forEach(file => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'w-full text-left px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 flex items-center justify-between gap-2 transition';
          const dateStr = new Date(file.modifiedTime).toLocaleDateString('ja-JP');
          item.innerHTML = `
            <span class="text-xs font-bold text-slate-800 truncate">📄 ${escapeHtml(file.name)}</span>
            <span class="text-[11px] text-slate-400 whitespace-nowrap">更新: ${dateStr}</span>
          `;

          item.addEventListener('click', async () => {
            item.disabled = true;
            item.innerHTML = `<span class="text-xs font-bold text-emerald-700">⏳ ${escapeHtml(file.name)} を読み込み中...</span>`;
            try {
              const tsv = await fetchSpreadsheetAsTsv(file.id);
              onTsvLoaded(tsv, file.name);
              listArea.classList.add('hidden');
            } catch (e) {
              alert(`読み込みエラー: ${e.message}`);
            } finally {
              item.disabled = false;
            }
          });

          listContainer.appendChild(item);
        });
      } catch (err) {
        alert(`ドライブ取得エラー: ${err.message}`);
      } finally {
        btnList.disabled = false;
        btnList.textContent = origText;
      }
    });
  }
}
