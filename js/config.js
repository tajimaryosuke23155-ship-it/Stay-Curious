export const SUPABASE_URL = 'https://wiglfddygldrnebqfhpn.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_cGuWmJFqG7OlKC7ZG5hz0w_wuYot0tY';
export const GOOGLE_CLIENT_ID = '942822476346-d2id6fce4kloetj4ardjogl6g6lefmdf.apps.googleusercontent.com';

// iPad (WebKit / Chrome・Safari共通) 特有の "TypeError: Load failed" を防ぐ通信ラッパー
const ipadSafeFetch = async (url, options = {}) => {
  const cleanOptions = { ...options };
  // WebKitで更新系リクエスト(PATCH/POST)が接続リセットされる要因になる keepalive を除外
  if ('keepalive' in cleanOptions) {
    delete cleanOptions.keepalive;
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetch(url, cleanOptions);
    } catch (err) {
      lastError = err;
      // HTTP/3やTLSセッション再利用時の瞬断対策として少し待ってから再送
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  throw lastError;
};

export const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: {
    fetch: ipadSafeFetch
  }
});

export function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&',
    '<': '<',
    '>': '>',
    '"': '"',
    "'": '''
  }[m]));
}
