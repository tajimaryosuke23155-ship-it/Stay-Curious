// js/richText.js
import { escapeHtml } from './config.js';

export const FONT_OPTIONS = [
  { id: 'sans', label: '標準ゴシック', className: 'font-sans' },
  { id: 'serif', label: '明朝体（古文・国語）', className: 'font-serif' },
  { id: 'mono', label: '等幅（英語・コード）', className: 'font-mono' }
];

export const COLOR_OPTIONS = [
  { label: '標準（黒）', color: '', dot: '#1e293b' },
  { label: '赤（重要）', color: '#e11d48', dot: '#e11d48' },
  { label: '青（ポイント）', color: '#2563eb', dot: '#2563eb' },
  { label: '緑（補足）', color: '#059669', dot: '#059669' },
  { label: 'オレンジ', color: '#d97706', dot: '#d97706' },
  { label: '紫', color: '#7c3aed', dot: '#7c3aed' }
];

/**
 * RGB / HEX 色文字列を比較用の小文字HEX（例: "#e11d48"）へ正規化
 */
function normalizeCssColor(colorStr) {
  if (!colorStr) return '';
  const s = String(colorStr).trim().toLowerCase();
  if (s.startsWith('#')) {
    if (s.length === 4) {
      return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    }
    return s.slice(0, 7);
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return s;
  const toHex = (n) => Number(n).toString(16).padStart(2, '0');
  return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
}

/**
 * 指定エディタのツールバーボタンのアクティブ表示を現在のカーソル状態に同期する
 */
export function updateRichToolbarState(editorId) {
  const editor = document.getElementById(editorId);
  if (!editor) return;
  const wrapper = editor.closest('.rich-editor-wrapper');
  if (!wrapper) return;

  const sel = window.getSelection();
  const isFocused =
    document.activeElement === editor ||
    (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode));

  // 1. 太字・斜体・下線
  ['bold', 'italic', 'underline'].forEach((cmd) => {
    const btn = wrapper.querySelector(`.rich-tool-btn[data-cmd="${cmd}"]`);
    if (!btn) return;
    let active = false;
    if (isFocused) {
      try {
        active = document.queryCommandState(cmd);
      } catch {}
    }
    btn.classList.toggle('bg-indigo-100', active);
    btn.classList.toggle('text-indigo-700', active);
    btn.classList.toggle('ring-1', active);
    btn.classList.toggle('ring-indigo-300', active);
    btn.classList.toggle('text-slate-700', !active);
    btn.setAttribute('aria-pressed', String(active));
  });

  // 2. 文字色（6色パレット）
  let currentForeHex = '';
  if (isFocused) {
    try {
      currentForeHex = normalizeCssColor(document.queryCommandValue('foreColor'));
    } catch {}
  }

  const foreBtns = [...wrapper.querySelectorAll('.rich-tool-btn[data-cmd="foreColor"]')];
  const matchedColoredBtn = isFocused
    ? foreBtns.find((b) => b.dataset.val && normalizeCssColor(b.dataset.val) === currentForeHex)
    : null;

  foreBtns.forEach((btn) => {
    const val = btn.dataset.val || '';
    const isActive = isFocused && (matchedColoredBtn ? btn === matchedColoredBtn : val === '');
    btn.classList.toggle('ring-2', isActive);
    btn.classList.toggle('ring-indigo-500', isActive);
    btn.classList.toggle('ring-offset-1', isActive);
    btn.classList.toggle('scale-110', isActive);
    btn.classList.toggle('bg-indigo-50', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // 3. 黄色マーカー
  const hiliteBtn = wrapper.querySelector('.rich-tool-btn[data-cmd="hiliteColor"]');
  if (hiliteBtn) {
    let isHiliteActive = false;
    if (isFocused) {
      try {
        const rawBg = document.queryCommandValue('hiliteColor') || document.queryCommandValue('backColor');
        if (rawBg && !rawBg.includes('0, 0, 0, 0') && rawBg !== 'transparent') {
          isHiliteActive = normalizeCssColor(rawBg) === '#fef08a';
        }
      } catch {}
    }
    hiliteBtn.classList.toggle('bg-yellow-300', isHiliteActive);
    hiliteBtn.classList.toggle('ring-2', isHiliteActive);
    hiliteBtn.classList.toggle('ring-amber-500', isHiliteActive);
    hiliteBtn.classList.toggle('bg-yellow-200', !isHiliteActive);
    hiliteBtn.setAttribute('aria-pressed', String(isHiliteActive));
  }
}

let isGlobalSelectionListenerBound = false;
function ensureGlobalSelectionListener() {
  if (isGlobalSelectionListenerBound) return;
  isGlobalSelectionListenerBound = true;
  document.addEventListener('selectionchange', () => {
    const activeEl = document.activeElement;
    if (activeEl && activeEl.classList.contains('rich-editable-area') && activeEl.id) {
      updateRichToolbarState(activeEl.id);
    }
  });
}

/**
 * 許可された安全な装飾タグ（b, strong, i, em, u, span[style]）だけを残し、スクリプト等は完全除去する
 */
export function sanitizeRichHtml(rawHtml) {
  if (typeof rawHtml !== 'string') return '';
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  function cleanNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtml(node.textContent);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const childrenHtml = [...node.childNodes].map(cleanNode).join('');

    if (tag === 'br') return '<br>';
    if (tag === 'div' || tag === 'p') {
      return childrenHtml ? `${childrenHtml}<br>` : '';
    }
    if (tag === 'b' || tag === 'strong') return `<strong>${childrenHtml}</strong>`;
    if (tag === 'i' || tag === 'em') return `<em>${childrenHtml}</em>`;
    if (tag === 'u') return `<u>${childrenHtml}</u>`;

    if (tag === 'span' || tag === 'font') {
      const safeStyles = [];
      const color = node.style?.color || node.getAttribute('color') || '';
      const bg = node.style?.backgroundColor || '';
      const fontWeight = node.style?.fontWeight || '';
      const fontStyle = node.style?.fontStyle || '';
      const textDeco = node.style?.textDecoration || node.style?.textDecorationLine || '';

      if (/^(#[0-9a-fA-F]{3,6}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/.test(color.trim())) {
        safeStyles.push(`color:${color.trim()}`);
      }
      if (/^(#[0-9a-fA-F]{3,6}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/.test(bg.trim())) {
        safeStyles.push(`background-color:${bg.trim()};padding:0 3px;border-radius:3px`);
      }
      if (fontWeight === 'bold' || parseInt(fontWeight, 10) >= 600) {
        safeStyles.push('font-weight:bold');
      }
      if (fontStyle === 'italic') {
        safeStyles.push('font-style:italic');
      }
      if (textDeco.includes('underline')) {
        safeStyles.push('text-decoration:underline');
      }

      if (safeStyles.length > 0) {
        return `<span style="${safeStyles.join(';')}">${childrenHtml}</span>`;
      }
      return childrenHtml;
    }

    return childrenHtml;
  }

  let result = [...doc.body.childNodes].map(cleanNode).join('');
  result = result.replace(/(<br>\s*)+$/, '');
  return result;
}

/**
 * HTMLタグを取り除いた純粋なプレーンテキストを返す（採点・比較・CSV用）
 */
export function stripHtmlToText(htmlStr) {
  if (typeof htmlStr !== 'string') return '';
  const doc = new DOMParser().parseFromString(htmlStr.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  return (doc.body.textContent || '').trim();
}

/**
 * フォントIDに対応するTailwindフォントクラスを返す
 */
export function getFontClass(fontId) {
  const found = FONT_OPTIONS.find(f => f.id === fontId);
  return found ? found.className : 'font-sans';
}

/**
 * 装飾可能なリッチテキスト入力欄のHTMLを生成する
 */
export function renderRichEditorHtml({ id, initialHtml = '', placeholder = '', minHeightClass = 'min-h-[72px]' }) {
  return `
    <div class="rich-editor-wrapper border border-slate-300 rounded-lg bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500 focus-within:border-indigo-500">
      <div class="flex flex-wrap items-center gap-1 px-2 py-1.5 bg-slate-50 border-b border-slate-200 select-none">
        <button type="button" data-rich-target="${id}" data-cmd="bold"
          class="rich-tool-btn px-2 py-0.5 rounded text-xs font-extrabold text-slate-700 hover:bg-slate-200 transition" title="太字 (Ctrl+B)">B</button>
        <button type="button" data-rich-target="${id}" data-cmd="italic"
          class="rich-tool-btn px-2 py-0.5 rounded text-xs italic font-serif font-bold text-slate-700 hover:bg-slate-200 transition" title="斜体 (Ctrl+I)">I</button>
        <button type="button" data-rich-target="${id}" data-cmd="underline"
          class="rich-tool-btn px-2 py-0.5 rounded text-xs underline font-bold text-slate-700 hover:bg-slate-200 transition" title="下線 (Ctrl+U)">U</button>
        <span class="h-4 w-px bg-slate-300 mx-1"></span>
        ${COLOR_OPTIONS.map(c => `
          <button type="button" data-rich-target="${id}" data-cmd="foreColor" data-val="${c.color}"
            class="rich-tool-btn w-5 h-5 rounded-full border border-slate-300 flex items-center justify-center hover:scale-110 transition"
            title="文字色: ${c.label}">
            <span class="w-3.5 h-3.5 rounded-full" style="background-color:${c.dot};"></span>
          </button>
        `).join('')}
        <span class="h-4 w-px bg-slate-300 mx-1"></span>
        <button type="button" data-rich-target="${id}" data-cmd="hiliteColor" data-val="#fef08a"
          class="rich-tool-btn px-1.5 py-0.5 rounded text-[11px] font-bold bg-yellow-200 text-slate-800 hover:bg-yellow-300 transition" title="黄色マーカー">マーカー</button>
        <button type="button" data-rich-target="${id}" data-cmd="removeFormat"
          class="rich-tool-btn ml-auto px-1.5 py-0.5 rounded text-[11px] text-slate-500 hover:bg-slate-200 transition" title="選択部分の装飾を解除">クリア</button>
      </div>
      <div id="${id}" contenteditable="true" data-placeholder="${escapeHtml(placeholder)}"
        class="rich-editable-area p-2.5 text-sm text-slate-800 ${minHeightClass} focus:outline-none whitespace-pre-wrap leading-relaxed">${sanitizeRichHtml(initialHtml)}</div>
    </div>
  `;
}

/**
 * 描画されたリッチテキストエディタにツールバー操作イベントを紐づける
 */
export function bindRichEditors(rootEl = document) {
  ensureGlobalSelectionListener();

  rootEl.querySelectorAll('.rich-tool-btn').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('mousedown', (e) => {
      // 選択範囲が外れないように mousedown で preventDefault する
      e.preventDefault();
      const targetId = btn.dataset.richTarget;
      const editor = document.getElementById(targetId);
      if (!editor) return;
      editor.focus();

      const cmd = btn.dataset.cmd;
      const val = btn.dataset.val || null;
      document.execCommand('styleWithCSS', false, true);
      if (cmd === 'foreColor' && !val) {
        document.execCommand('foreColor', false, '#1e293b');
      } else {
        document.execCommand(cmd, false, val);
      }

      requestAnimationFrame(() => updateRichToolbarState(targetId));
    });
  });

  rootEl.querySelectorAll('.rich-editable-area').forEach(area => {
    if (!area.dataset.stateBound) {
      area.dataset.stateBound = '1';
      ['focus', 'keyup', 'mouseup', 'input'].forEach(evt => {
        area.addEventListener(evt, () => {
          if (area.id) updateRichToolbarState(area.id);
        });
      });
      area.addEventListener('blur', () => {
        setTimeout(() => {
          if (area.id) updateRichToolbarState(area.id);
        }, 80);
      });
    }

    // 外部からリッチテキストをペーストしたとき、危険なスタイルを除去してクリーンに貼り付ける
    if (!area.dataset.pasteBound) {
      area.dataset.pasteBound = '1';
      area.addEventListener('paste', (e) => {
        e.preventDefault();
        const plain = (e.clipboardData || window.clipboardData).getData('text/plain');
        document.execCommand('insertText', false, plain);
        if (area.id) requestAnimationFrame(() => updateRichToolbarState(area.id));
      });
    }
  });
}

/**
 * エディタからサニタイズ済みHTMLとプレーンテキストの両方を取得する
 */
export function getRichEditorValue(id) {
  const el = document.getElementById(id);
  if (!el) return { html: '', text: '' };
  const html = sanitizeRichHtml(el.innerHTML);
  const text = stripHtmlToText(html);
  return { html, text };
}
