// js/qrShare.js
import { state } from './state.js';

let scannerStream = null;
let scannerAnimationId = null;
let isScanning = false;

/**
 * QRコード表示モーダルを開く
 * @param {Object} opts
 * @param {string} opts.payload - QRコードに埋め込む文字列
 * @param {string} opts.title - 表示タイトル
 * @param {string} opts.subtitle - サブタイトル
 * @param {string} opts.badge - バッジ文言
 * @param {string|null} opts.inviteCode - クラス招待コード（表示用）
 */
export function openQrDisplayModal({ payload, title, subtitle = 'カメラで読み取るとすぐに開けます', badge = '📱 QRコード', inviteCode = null }) {
  const modal = document.getElementById('qr-display-modal');
  const canvasBox = document.getElementById('qr-display-canvas-box');
  if (!modal || !canvasBox) return;

  document.getElementById('qr-display-badge').textContent = badge;
  document.getElementById('qr-display-title').textContent = title || 'QRコード';
  document.getElementById('qr-display-subtitle').textContent = subtitle;

  const codeBox = document.getElementById('qr-display-code-box');
  const codeText = document.getElementById('qr-display-code-text');
  if (inviteCode) {
    codeBox.classList.remove('hidden');
    codeText.textContent = inviteCode;
  } else {
    codeBox.classList.add('hidden');
  }

  canvasBox.innerHTML = '';
  if (window.QRCode) {
    new window.QRCode(canvasBox, {
      text: payload,
      width: 210,
      height: 210,
      colorDark: '#0f172a',
      colorLight: '#ffffff',
      correctLevel: window.QRCode.CorrectLevel.M
    });
  } else {
    canvasBox.innerHTML = `<p class="text-xs text-rose-500 font-bold">QRライブラリの読み込みに失敗しました</p>`;
  }

  modal.dataset.downloadFilename = `StayCurious_QR_${(title || 'code').replace(/[\\/:*?"<>|]/g, '_')}.png`;
  modal.classList.remove('hidden');
}

export function closeQrDisplayModal() {
  document.getElementById('qr-display-modal')?.classList.add('hidden');
}

/**
 * 読み取ったQRコードの文字列を解析して遷移する
 */
async function handleDecodedQrText(rawText) {
  const text = (rawText || '').trim();
  if (!text) return false;

  // 1. アプリ独自形式: SC_CLASS:XXXXXXXX
  if (text.startsWith('SC_CLASS:')) {
    const code = text.slice('SC_CLASS:'.length).trim().toUpperCase();
    if (code && window.joinClassByCode) {
      closeQrScannerModal();
      await window.joinClassByCode(code);
      return true;
    }
  }

  // 2. アプリ独自形式: SC_DECK:shareId
  if (text.startsWith('SC_DECK:')) {
    const shareId = text.slice('SC_DECK:'.length).trim();
    if (shareId && window.openDeckByShareId) {
      closeQrScannerModal();
      await window.openDeckByShareId(shareId);
      return true;
    }
  }

  // 3. URL形式（?share=... または ?deck=...）
  try {
    const url = new URL(text);
    const shareId = url.searchParams.get('share');
    const deckId = url.searchParams.get('deck');
    if (shareId && window.openDeckByShareId) {
      closeQrScannerModal();
      await window.openDeckByShareId(shareId);
      return true;
    }
    if (deckId && window.openDeck) {
      closeQrScannerModal();
      await window.openDeck(deckId);
      return true;
    }
  } catch {
    // URLではない場合は招待コード単体として判定
  }

  // 4. 8桁の英数字コード単体ならクラス招待コードとして扱う
  if (/^[A-Za-z0-9]{6,12}$/.test(text) && window.joinClassByCode) {
    closeQrScannerModal();
    await window.joinClassByCode(text.toUpperCase());
    return true;
  }

  return false;
}

/**
 * アプリ内カメラQRリーダーを起動
 */
export async function openQrScannerModal() {
  const modal = document.getElementById('qr-scanner-modal');
  const video = document.getElementById('qr-scanner-video');
  const canvas = document.getElementById('qr-scanner-canvas');
  const statusEl = document.getElementById('qr-scanner-status');
  if (!modal || !video || !canvas) return;

  modal.classList.remove('hidden');
  statusEl.textContent = 'カメラを起動中...';
  isScanning = true;

  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    video.srcObject = scannerStream;
    await video.play();
    statusEl.textContent = 'QRコードを枠内に合わせてください';

    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const scanLoop = async () => {
      if (!isScanning) return;
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        if (window.jsQR) {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = window.jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert'
          });
          if (code && code.data) {
            statusEl.textContent = '✓ QRコードを検出しました！';
            const handled = await handleDecodedQrText(code.data);
            if (handled) return;
            statusEl.textContent = '対象外のQRコードです。別のQRをかざしてください';
          }
        }
      }
      scannerAnimationId = requestAnimationFrame(scanLoop);
    };

    scannerAnimationId = requestAnimationFrame(scanLoop);
  } catch (err) {
    console.warn('Camera access failed:', err);
    statusEl.textContent = 'カメラを起動できませんでした。「画像から読み取る」をお試しください';
  }
}

export function closeQrScannerModal() {
  isScanning = false;
  if (scannerAnimationId) {
    cancelAnimationFrame(scannerAnimationId);
    scannerAnimationId = null;
  }
  if (scannerStream) {
    scannerStream.getTracks().forEach(track => track.stop());
    scannerStream = null;
  }
  const video = document.getElementById('qr-scanner-video');
  if (video) video.srcObject = null;
  document.getElementById('qr-scanner-modal')?.classList.add('hidden');
}

export function initQrEvents() {
  // QR表示モーダル閉じる系
  document.getElementById('close-qr-display-modal-btn')?.addEventListener('click', closeQrDisplayModal);
  document.getElementById('close-qr-display-footer-btn')?.addEventListener('click', closeQrDisplayModal);
  document.getElementById('qr-display-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'qr-display-modal') closeQrDisplayModal();
  });

  // QR画像ダウンロード
  document.getElementById('download-qr-image-btn')?.addEventListener('click', () => {
    const canvasBox = document.getElementById('qr-display-canvas-box');
    const modal = document.getElementById('qr-display-modal');
    const canvas = canvasBox?.querySelector('canvas');
    const img = canvasBox?.querySelector('img');
    const dataUrl = canvas ? canvas.toDataURL('image/png') : img?.src;
    if (!dataUrl) return alert('QR画像を保存できませんでした');

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = modal?.dataset.downloadFilename || 'StayCurious_QR.png';
    a.click();
  });

  // クラス招待QR表示ボタン
  document.getElementById('show-class-qr-btn')?.addEventListener('click', () => {
    if (!state.currentClass) return;
    const code = (state.currentClass.invite_code || '').toUpperCase();
    openQrDisplayModal({
      payload: `SC_CLASS:${code}`,
      title: state.currentClass.name,
      subtitle: 'クラス参加画面の「QR読み取り」でスキャンしてください',
      badge: '🏫 クラス招待QRコード',
      inviteCode: code
    });
  });

  // 単語帳共有QR表示ボタン
  document.getElementById('show-deck-qr-btn')?.addEventListener('click', () => {
    if (!state.currentDeck) return;
    const shareUrl = document.getElementById('share-url-input')?.value?.trim();
    if (!shareUrl) return alert('先に公開設定を「リンクを知っている人のみ」または「全体公開」にしてください');
    openQrDisplayModal({
      payload: shareUrl,
      title: state.currentDeck.title,
      subtitle: 'QRコードを読み取るとこの単語帳をすぐに開けます',
      badge: '🃏 単語帳共有QRコード',
      inviteCode: null
    });
  });

  // カメラQRリーダー起動ボタン（クラス画面・ライブラリ画面）
  document.getElementById('open-qr-scanner-class-btn')?.addEventListener('click', openQrScannerModal);
  document.getElementById('open-qr-scanner-lib-btn')?.addEventListener('click', openQrScannerModal);

  // スキャナー閉じる
  document.getElementById('close-qr-scanner-btn')?.addEventListener('click', closeQrScannerModal);
  document.getElementById('cancel-qr-scanner-btn')?.addEventListener('click', closeQrScannerModal);

  // スクリーンショット等の画像ファイルからQR読み取り
  document.getElementById('qr-scanner-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file || !window.jsQR) return;
    const statusEl = document.getElementById('qr-scanner-status');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = window.jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          const handled = await handleDecodedQrText(code.data);
          if (!handled && statusEl) statusEl.textContent = 'このアプリ用のQRコードではありませんでした';
        } else if (statusEl) {
          statusEl.textContent = '画像からQRコードを読み取れませんでした';
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });
}
