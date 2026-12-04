// js/imageUpload.js
import { supabaseClient, escapeHtml } from './config.js';
import { state } from './state.js';

const BUCKET_NAME = 'card-images';

/**
 * 画像ファイルをCanvasで自動リサイズ＆JPEG圧縮する（1枚あたり約80〜150KBに軽量化）
 */
async function compressImageFile(file, maxWidth = 1000, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      return reject(new Error('画像ファイルを選択してください'));
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error('画像の圧縮に失敗しました'));
          resolve(blob);
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('画像の読み込みに失敗しました'));
    };

    img.src = objectUrl;
  });
}

/**
 * 圧縮した画像を Supabase Storage にアップロードし、公開URLを返す
 */
export async function uploadCardImage(file) {
  if (!state.currentUser) throw new Error('ログインが必要です');

  const compressedBlob = await compressImageFile(file);
  const filePath = `${state.currentUser.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;

  const { error } = await supabaseClient.storage
    .from(BUCKET_NAME)
    .upload(filePath, compressedBlob, {
      contentType: 'image/jpeg',
      upsert: false
    });

  if (error) throw error;

  const { data } = supabaseClient.storage.from(BUCKET_NAME).getPublicUrl(filePath);
  return data.publicUrl;
}

/**
 * 画像添付＋プレビューUIのHTMLを返す
 */
export function renderImagePickerHtml({ id, initialUrl = '', label = '画像を添付 (任意)' }) {
  const hasImg = Boolean(initialUrl);
  return `
    <div class="image-picker-box mt-1.5" data-picker-id="${id}">
      <input type="hidden" id="${id}-url" value="${escapeHtml(initialUrl)}">
      <div class="flex flex-wrap items-center gap-2">
        <label class="cursor-pointer inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-300 font-semibold px-2.5 py-1.5 rounded-lg transition">
          <span>🖼️ ${escapeHtml(label)}</span>
          <input type="file" id="${id}-file" accept="image/*" class="hidden">
        </label>
        <span id="${id}-status" class="text-[11px] text-slate-400"></span>
        <button type="button" id="${id}-remove" class="${hasImg ? '' : 'hidden'} text-[11px] text-rose-500 hover:underline font-semibold">
          ✕ 画像を削除
        </button>
      </div>
      <div id="${id}-preview-wrap" class="${hasImg ? '' : 'hidden'} mt-2">
        <img id="${id}-preview" src="${escapeHtml(initialUrl)}" alt="添付画像" class="max-h-36 rounded-lg border border-slate-200 object-contain bg-slate-50 p-1">
      </div>
    </div>
  `;
}

/**
 * 描画された画像ピッカーにアップロード＆削除イベントを紐づける
 */
export function bindImagePickers(rootEl = document) {
  rootEl.querySelectorAll('.image-picker-box').forEach(box => {
    if (box.dataset.bound) return;
    box.dataset.bound = '1';

    const id = box.dataset.pickerId;
    const fileInput = document.getElementById(`${id}-file`);
    const urlInput = document.getElementById(`${id}-url`);
    const statusEl = document.getElementById(`${id}-status`);
    const removeBtn = document.getElementById(`${id}-remove`);
    const previewWrap = document.getElementById(`${id}-preview-wrap`);
    const previewImg = document.getElementById(`${id}-preview`);

    if (!fileInput) return;

    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      try {
        statusEl.textContent = '⏳ 圧縮＆アップロード中...';
        statusEl.className = 'text-[11px] text-indigo-600 font-semibold';
        fileInput.disabled = true;

        const publicUrl = await uploadCardImage(file);
        urlInput.value = publicUrl;
        previewImg.src = publicUrl;
        previewWrap.classList.remove('hidden');
        removeBtn.classList.remove('hidden');
        statusEl.textContent = '✓ 添付完了';
        statusEl.className = 'text-[11px] text-emerald-600 font-semibold';
      } catch (err) {
        alert(`画像アップロードエラー: ${err.message}`);
        statusEl.textContent = '❌ 失敗しました';
        statusEl.className = 'text-[11px] text-rose-600 font-semibold';
      } finally {
        fileInput.disabled = false;
        fileInput.value = '';
      }
    });

    removeBtn.addEventListener('click', () => {
      urlInput.value = '';
      previewImg.src = '';
      previewWrap.classList.add('hidden');
      removeBtn.classList.add('hidden');
      statusEl.textContent = '';
    });
  });
}

/**
 * 保存された画像URLを取得する
 */
export function getPickedImageUrl(id) {
  const el = document.getElementById(`${id}-url`);
  return el ? el.value.trim() : '';
}

/**
 * カード表示用の安全でレスポンシブな画像HTMLを生成する
 */
export function renderCardImageHtml(imageUrl, sizeClass = 'max-h-44') {
  if (!imageUrl || typeof imageUrl !== 'string') return '';
  if (!/^https:\/\/.+\/storage\/v1\/object\/public\/card-images\//.test(imageUrl)) return '';
  return `
    <div class="my-2 flex justify-center">
      <img src="${escapeHtml(imageUrl)}" alt="カード画像" loading="lazy"
        class="${sizeClass} max-w-full rounded-xl border border-slate-200 object-contain shadow-xs bg-white">
    </div>
  `;
}
