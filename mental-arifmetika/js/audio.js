/**
 * Audio & Speech Engine
 * Uses Web Audio API for crisp, zero-latency ticks, bead clicks, and chimes.
 * Uses Web Speech API (speechSynthesis) with safe fallback if language voice unavailable.
 */
(function (root) {
  'use strict';

  let ctx = null;

  function ensureCtx() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration, type, gainPeak, whenOffset) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime + (whenOffset || 0);
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak || 0.14, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function tick(isAlternate) {
    playTone(isAlternate ? 980 : 760, 0.055, 'triangle', 0.11);
  }

  function countdownBeep(isFinal) {
    playTone(isFinal ? 1046 : 587, isFinal ? 0.16 : 0.08, 'sine', 0.14);
  }

  function beadClick() {
    playTone(420, 0.032, 'triangle', 0.08);
    playTone(1200, 0.015, 'sine', 0.04);
  }

  function success() {
    playTone(523.25, 0.11, 'sine', 0.12, 0);
    playTone(659.25, 0.11, 'sine', 0.12, 0.09);
    playTone(783.99, 0.22, 'sine', 0.14, 0.18);
  }

  function wrong() {
    playTone(260, 0.16, 'sawtooth', 0.07, 0);
    playTone(210, 0.22, 'sawtooth', 0.07, 0.12);
  }

  function hasVoiceFor(lang) {
    if (!('speechSynthesis' in window)) return false;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return false;
    const prefix = lang === 'ru' ? 'ru' : 'uz';
    return voices.some((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
  }

  function speakNumber(text, lang, rate) {
    if (!('speechSynthesis' in window)) return false;
    if (!hasVoiceFor(lang)) return false;
    try {
      window.speechSynthesis.cancel();
      const prefix = lang === 'ru' ? 'ru' : 'uz';
      let spoken = String(text);
      if (lang === 'ru') {
        spoken = spoken.replace(/^-/, 'минус ').replace(/^\+/, 'плюс ').replace('.', ' целых ');
      } else {
        spoken = spoken.replace(/^-/, 'minus ').replace(/^\+/, 'plyus ').replace('.', ' butun ');
      }
      const utter = new SpeechSynthesisUtterance(spoken);
      utter.lang = prefix === 'ru' ? 'ru-RU' : 'uz-UZ';
      utter.rate = Math.max(0.8, Math.min(2.0, rate || 1.2));
      const voice = (window.speechSynthesis.getVoices() || []).find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
      if (voice) utter.voice = voice;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  function stopSpeech() {
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  root.MA = root.MA || {};
  root.MA.Audio = {
    tick,
    countdownBeep,
    beadClick,
    success,
    wrong,
    hasVoiceFor,
    speakNumber,
    stopSpeech,
  };
})(window);
