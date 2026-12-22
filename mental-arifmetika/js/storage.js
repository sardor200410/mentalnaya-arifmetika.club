/**
 * Safe LocalStorage Persistence for Settings & History
 */
(function (root) {
  'use strict';

  const KEY_PREFS = 'ma_prefs_v1';
  const KEY_HISTORY = 'ma_history_v1';
  const MAX_HISTORY = 300;

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }

  function getPrefs() {
    return loadJSON(KEY_PREFS, {
      lang: 'uz',
      theme: 'light',
      sound: true,
      speech: false,
      addsub: {
        mode: 'direct',
        focus: 'all',
        digits: 1,
        decimals: 0,
        count: 7,
        speed: 1.0,
        blankGap: true,
        operationType: 'both',
        allowNegatives: false,
        allowConsecutiveSame: true,
        colorSigns: true,
        countdown: true,
        fontSize: 'lg',
      },
      muldiv: {
        mdMode: 'mul',
        digitsA: 2,
        digitsB: 1,
        avoidTrivial: true,
        dividendDigits: 3,
        divisorDigits: 1,
        allowRemainder: false,
        seriesCount: 10,
      },
      flashcards: {
        digits: 3,
        showTime: 1.5,
        autoNext: true,
      },
      abacus: {
        rods: 5,
        showDigits: true,
      },
      group: {
        players: 2,
        sameExample: true,
        mode: 'big',
        digits: 1,
        count: 6,
        speed: 1.0,
      },
    });
  }

  function savePrefs(prefs) {
    saveJSON(KEY_PREFS, prefs);
  }

  function getHistory() {
    const data = loadJSON(KEY_HISTORY, []);
    return Array.isArray(data) ? data : [];
  }

  function addHistory(entry) {
    const list = getHistory();
    list.unshift(Object.assign({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 6), ts: new Date().toISOString() }, entry));
    if (list.length > MAX_HISTORY) list.length = MAX_HISTORY;
    saveJSON(KEY_HISTORY, list);
    return list;
  }

  function clearHistory() {
    saveJSON(KEY_HISTORY, []);
  }

  root.MA = root.MA || {};
  root.MA.Storage = { getPrefs, savePrefs, getHistory, addHistory, clearHistory };
})(window);
