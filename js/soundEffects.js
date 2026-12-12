// js/soundEffects.js
import { isStudySoundEnabled, setStudySoundEnabled } from './studyEffects.js';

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
  return isStudySoundEnabled();
}

export function setSoundEnabled(enabled) {
  setStudySoundEnabled(enabled);
  const popoverCheckbox = document.getElementById('live-opt-sound');
  if (popoverCheckbox) {
    popoverCheckbox.checked = Boolean(enabled);
  }
}

export function toggleSoundEnabled() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  if (next) {
    playTone(587.33, 0.08, 'sine', 0.12, 0);
    playTone(880, 0.12, 'sine', 0.12, 0.06);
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
 * 正解時の効果音（studyEffects側のチャイムとケンカしない上品なハーモニー音）
 */
export function playCorrectSound(streak = 1) {
  if (!isSoundEnabled()) return;

  if (streak >= 5) {
    playTone(1046.5, 0.09, 'sine', 0.10, 0);
    playTone(1318.5, 0.09, 'sine', 0.10, 0.055);
    playTone(1567.98, 0.18, 'triangle', 0.11, 0.11);
  } else if (streak >= 3) {
    playTone(880, 0.08, 'sine', 0.10, 0);
    playTone(1318.5, 0.16, 'sine', 0.11, 0.055);
  } else {
    playTone(783.99, 0.08, 'sine', 0.10, 0);
    playTone(1046.5, 0.15, 'sine', 0.11, 0.055);
  }
}

/**
 * 不正解・時間切れ時の効果音
 */
export function playWrongSound() {
  if (!isSoundEnabled()) return;
  playTone(329.63, 0.11, 'triangle', 0.14, 0);
  playTone(261.63, 0.18, 'sine', 0.15, 0.09);
}

/**
 * 自己ベスト更新時のファンファーレ
 */
export function playCompleteSound(isNewRecord = false) {
  if (!isSoundEnabled()) return;
  if (isNewRecord) {
    playTone(523.25, 0.1, 'triangle', 0.14, 0);
    playTone(659.25, 0.1, 'triangle', 0.14, 0.08);
    playTone(783.99, 0.1, 'triangle', 0.14, 0.16);
    playTone(1046.5, 0.32, 'triangle', 0.16, 0.24);
  } else {
    playTone(523.25, 0.11, 'sine', 0.11, 0);
    playTone(659.25, 0.11, 'sine', 0.11, 0.09);
    playTone(783.99, 0.24, 'sine', 0.12, 0.18);
  }
}
