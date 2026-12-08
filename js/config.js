export const SUPABASE_URL = 'https://wiglfddygldrnebqfhpn.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_cGuWmJFqG7OlKC7ZG5hz0w_wuYot0tY';
export const GOOGLE_CLIENT_ID = '942822476346-d2id6fce4kloetj4ardjogl6g6lefmdf.apps.googleusercontent.com';


export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
export const GOOGLE_CLIENT_ID = '';

async function ipadSafeFetch(url, options) {
  const cleanOptions = Object.assign({}, options || {});
  delete cleanOptions.keepalive;

  let lastError;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetch(url, cleanOptions);
    } catch (err) {
      lastError = err;
      await new Promise(function (resolve) {
        setTimeout(resolve, 350 * (attempt + 1));
      });
    }
  }

  throw lastError;
}

export const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  { global: { fetch: ipadSafeFetch } }
);

export function escapeHtml(str) {
  if (typeof str !== 'string') return '';

  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
