// js/soundEffects.js
const SOUND_PREF_KEY = 'flashcard_sound_enabled';

let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundEnabled() {
  try {
    const val = localStorage.getItem(SOUND_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function toggleSoundEnabled() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  if (next) {
    playTone(587.33, 0.08, 'sine', 0.12, 0); // D5
    playTone(880, 0.12, 'sine', 0.12, 0.06);   // A5
  }
  return next;
}

function playTone(freq, durationSec, type = 'sine', peakGain = 0.15, delaySec = 0) {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * 正解時の効果音（連続正解数に応じて少しだけ心地よく変化・集中の邪魔をしない短さ）
 */
export function playCorrectSound(streak = 1) {
  if (!isSoundEnabled()) return;

  if (streak >= 5) {
    // 5連続以上：澄んだ3音アルペジオ（C6 -> E6 -> G6）
    playTone(1046.5, 0.09, 'sine', 0.13, 0);
    playTone(1318.5, 0.09, 'sine', 0.13, 0.055);
    playTone(1567.98, 0.18, 'triangle', 0.14, 0.11);
  } else if (streak >= 3) {
    // 3〜4連続：少し高め（A5 -> E6）
    playTone(880, 0.08, 'sine', 0.13, 0);
    playTone(1318.5, 0.16, 'sine', 0.14, 0.055);
  } else {
    // 通常正解：軽やかなピンポン（G5 -> C6）
    playTone(783.99, 0.08, 'sine', 0.13, 0);
    playTone(1046.5, 0.15, 'sine', 0.14, 0.055);
  }
}

/**
 * 不正解・時間切れ時の効果音（耳障りなブザーではなく、柔らかい低音2音）
 */
export function playWrongSound() {
  if (!isSoundEnabled()) return;
  // E4 -> C4 の柔らかい下降音（三角波＋サイン波で角を丸く）
  playTone(329.63, 0.11, 'triangle', 0.14, 0);
  playTone(261.63, 0.18, 'sine', 0.15, 0.09);
}

/**
 * セッション完了・自己ベスト更新時の効果音
 */
export function playCompleteSound(isNewRecord = false) {
  if (!isSoundEnabled()) return;
  if (isNewRecord) {
    // 自己ベスト更新：華やかな4音
    playTone(523.25, 0.1, 'triangle', 0.15, 0);
    playTone(659.25, 0.1, 'triangle', 0.15, 0.08);
    playTone(783.99, 0.1, 'triangle', 0.15, 0.16);
    playTone(1046.5, 0.32, 'triangle', 0.18, 0.24);
  } else {
    // 通常完了：穏やかな3音
    playTone(523.25, 0.11, 'sine', 0.13, 0);
    playTone(659.25, 0.11, 'sine', 0.13, 0.09);
    playTone(783.99, 0.24, 'sine', 0.14, 0.18);
  }
}
