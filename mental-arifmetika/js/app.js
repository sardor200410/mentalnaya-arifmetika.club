/**
 * Mental Arifmetika — Main Application Controller
 * Zero external dependencies, works fully offline (even over file://).
 */
(function () {
  'use strict';

  const { Engine, I18n, Audio, Storage, Soroban } = window.MA;
  const $ = (id) => document.getElementById(id);

  // ==================== STATE ====================
  const prefs = Storage.getPrefs();
  let activeTab = 'addsub';

  // Add/Sub runtime
  const asState = {
    phase: 'idle', // idle | countdown | running | paused | answer | reviewed
    problem: null,
    stepIndex: 0,
    timerId: null,
    gapTimerId: null,
    stepStartedAt: 0,
    stepRemainingMs: 0,
    inGap: false,
    streak: 0,
    altBeep: false,
    startedAt: 0,
  };

  // Mul/Div runtime
  const mdState = {
    active: false,
    problem: null,
    seriesTotal: 10,
    index: 0,
    correct: 0,
    streak: 0,
    records: [],
    startedAt: 0,
    seriesStartedAt: 0,
    timerRaf: null,
  };

  // Flashcards runtime
  const fcState = {
    active: false,
    problem: null,
    prevValue: null,
    soroban: null,
    timerId: null,
    total: 0,
    correct: 0,
    streak: 0,
    startedAt: 0,
    answered: false,
  };

  // Interactive Abacus runtime
  const abState = {
    mode: 'free', // free | challenge
    soroban: null,
    target: 0,
    solvedThisTarget: false,
  };

  // Group mode runtime
  const grState = {
    players: [], // { name, score, problem, stageEl, valEl, footEl }
    timerId: null,
    gapTimerId: null,
    running: false,
    revealed: false,
    stepIndex: 0,
    maxSteps: 0,
    altBeep: false,
  };

  // ==================== HELPERS ====================
  function t(key) { return I18n.t(key); }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function applyTheme(theme) {
    prefs.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', prefs.theme);
    $('themeEmoji').textContent = prefs.theme === 'dark' ? '☀️' : '🌙';
    Storage.savePrefs(prefs);
  }

  function applyLang(lang) {
    I18n.setLang(lang);
    prefs.lang = I18n.getLang();
    document.documentElement.setAttribute('lang', prefs.lang);
    $('btnLang').textContent = t('langToggle');

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (k) el.textContent = t(k);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const k = el.getAttribute('data-i18n-placeholder');
      if (k) el.setAttribute('placeholder', t(k));
    });

    // Dynamic labels refresh
    populateFocusOptions();
    updateAsBadges();
    updateMdBadges();
    updateFcLabels();
    updateSpeechUi();
    if (grState.players.length > 0 && !grState.running) {
      buildGroupCards(true);
    }
    if (activeTab === 'stats') {
      renderStats();
    }
    Storage.savePrefs(prefs);
  }

  function modeLabel(mode) {
    const map = {
      direct: t('modeDirect'),
      small: t('modeSmall'),
      big: t('modeBig'),
      family: t('modeFamily'),
      free: t('modeFree'),
    };
    return map[mode] || mode;
  }

  function formatSec(ms) {
    return (ms / 1000).toFixed(1) + 's';
  }

  function switchTab(tabId) {
    activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isAct = btn.dataset.tab === tabId;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-' + tabId);
    });

    // Cleanly stop timers when leaving a flashing tab
    if (tabId !== 'addsub' && (asState.phase === 'running' || asState.phase === 'countdown')) {
      stopAddSub();
    }
    if (tabId !== 'group' && grState.running) {
      stopGroupTimers();
    }
    if (tabId === 'stats') {
      renderStats();
    }
    if (tabId === 'abacus' && !abState.soroban) {
      mountInteractiveAbacus();
    }
    if (tabId === 'flashcards' && !fcState.soroban) {
      mountFlashcardBoard(0);
    }
  }

  // ==================== HEADER CONTROLS ====================
  function initHeader() {
    applyTheme(prefs.theme || 'light');

    $('btnSound').classList.toggle('active', prefs.sound !== false);
    $('btnSound').setAttribute('aria-pressed', prefs.sound !== false ? 'true' : 'false');
    $('btnSound').querySelector('.btn-emoji').textContent = prefs.sound !== false ? '🔊' : '🔇';

    $('btnSound').addEventListener('click', () => {
      prefs.sound = !prefs.sound;
      $('btnSound').classList.toggle('active', prefs.sound);
      $('btnSound').setAttribute('aria-pressed', prefs.sound ? 'true' : 'false');
      $('btnSound').querySelector('.btn-emoji').textContent = prefs.sound ? '🔊' : '🔇';
      if (!prefs.sound) Audio.stopSpeech();
      Storage.savePrefs(prefs);
    });

    $('btnLang').addEventListener('click', () => {
      applyLang(I18n.getLang() === 'uz' ? 'ru' : 'uz');
    });

    $('btnTheme').addEventListener('click', () => {
      applyTheme(prefs.theme === 'dark' ? 'light' : 'dark');
    });

    $('btnFullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
  }

  // ==================== TAB 1: ADD / SUB ====================
  function populateFocusOptions() {
    const mode = $('asMode').value;
    const wrap = $('asFocusWrap');
    const sel = $('asFocus');
    const prev = prefs.addsub.focus || 'all';

    if (mode === 'small' || mode === 'big') {
      wrap.classList.remove('hidden');
      const max = mode === 'small' ? 4 : 9;
      sel.innerHTML = `<option value="all">${escapeHtml(t('focusAll'))}</option>`;
      for (let i = 1; i <= max; i++) {
        sel.innerHTML += `<option value="${i}">±${i}</option>`;
      }
      sel.value = Array.from(sel.options).some((o) => o.value === prev) ? prev : 'all';
    } else {
      wrap.classList.add('hidden');
    }
  }

  function updateSpeechUi() {
    $('asSpeechIcon').textContent = prefs.speech ? '🗣️' : '🔇';
    $('asToggleSpeech').classList.toggle('active', !!prefs.speech);
    const notice = $('asSpeechNotice');
    if (prefs.speech && !Audio.hasVoiceFor(I18n.getLang()) && I18n.getLang() === 'uz') {
      notice.textContent = t('speechNoUz');
      notice.classList.remove('hidden');
    } else {
      notice.classList.add('hidden');
    }
  }

  function updateAsBadges() {
    const p = prefs.addsub;
    $('asBadgeMode').textContent = modeLabel(p.mode);
    const cur = asState.phase === 'running' || asState.phase === 'paused'
      ? Math.min(asState.stepIndex + 1, p.count)
      : (asState.phase === 'answer' || asState.phase === 'reviewed' ? asState.problem?.steps.length || 0 : 0);
    $('asBadgeProgress').textContent = `${cur} / ${p.count}`;

    const stPill = $('asStreakPill');
    if (asState.streak > 0) {
      stPill.textContent = `🔥 ${asState.streak}`;
      stPill.classList.remove('hidden');
    } else {
      stPill.classList.add('hidden');
    }
  }

  function applyAsFontSize(size) {
    prefs.addsub.fontSize = size;
    const el = $('asDisplay');
    el.classList.remove('size-md', 'size-lg', 'size-xl');
    el.classList.add('size-' + size);
    document.querySelectorAll('#asFontSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.size === size);
    });
    Storage.savePrefs(prefs);
  }

  function initAddSub() {
    const p = prefs.addsub;
    $('asMode').value = p.mode;
    $('asDigits').value = String(p.digits);
    $('asDecimals').value = String(p.decimals);
    $('asCount').value = String(p.count);
    $('asCountVal').textContent = p.count;
    $('asSpeed').value = String(p.speed);
    $('asSpeedVal').textContent = Number(p.speed).toFixed(1) + 's';
    $('asOp').value = p.operationType;
    $('asBlankGap').checked = p.blankGap !== false;
    $('asColorSigns').checked = p.colorSigns !== false;
    $('asCountdown').checked = p.countdown !== false;
    $('asAllowSame').checked = p.allowConsecutiveSame !== false;
    $('asAllowNeg').checked = !!p.allowNegatives;
    applyAsFontSize(p.fontSize || 'lg');

    const sync = () => {
      p.mode = $('asMode').value;
      p.focus = $('asFocus').value || 'all';
      p.digits = parseInt($('asDigits').value, 10);
      p.decimals = parseInt($('asDecimals').value, 10);
      p.count = parseInt($('asCount').value, 10);
      p.speed = parseFloat($('asSpeed').value);
      p.operationType = $('asOp').value;
      p.blankGap = $('asBlankGap').checked;
      p.colorSigns = $('asColorSigns').checked;
      p.countdown = $('asCountdown').checked;
      p.allowConsecutiveSame = $('asAllowSame').checked;
      p.allowNegatives = $('asAllowNeg').checked;

      $('asCountVal').textContent = p.count;
      $('asSpeedVal').textContent = p.speed.toFixed(1) + 's';
      populateFocusOptions();
      updateAsBadges();
      Storage.savePrefs(prefs);
    };

    ['asMode', 'asFocus', 'asDigits', 'asDecimals', 'asCount', 'asSpeed', 'asOp',
     'asBlankGap', 'asColorSigns', 'asCountdown', 'asAllowSame', 'asAllowNeg'].forEach((id) => {
      $(id).addEventListener('input', sync);
      $(id).addEventListener('change', sync);
    });

    document.querySelectorAll('#asFontSeg button').forEach((btn) => {
      btn.addEventListener('click', () => applyAsFontSize(btn.dataset.size));
    });

    $('asToggleSpeech').addEventListener('click', () => {
      prefs.speech = !prefs.speech;
      updateSpeechUi();
      Storage.savePrefs(prefs);
    });

    $('asToggleSettings').addEventListener('click', () => {
      $('asSettingsPanel').classList.toggle('mobile-collapsed');
    });

    $('asBtnStart').addEventListener('click', () => startAddSub(false));
    $('asBtnPause').addEventListener('click', togglePauseAddSub);
    $('asBtnStop').addEventListener('click', stopAddSub);
    $('asBtnRepeat').addEventListener('click', () => startAddSub(true));
    $('asAnswerForm').addEventListener('submit', onAddSubSubmit);
    $('asBtnToggleSteps').addEventListener('click', () => {
      const panel = $('asStepsPanel');
      const hidden = panel.classList.toggle('hidden');
      $('asBtnToggleSteps').textContent = hidden ? t('showSteps') : t('hideSteps');
    });

    // Listen for async voice loading
    if ('speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = updateSpeechUi;
    }

    populateFocusOptions();
    updateAsBadges();
  }

  function clearAsTimers() {
    clearTimeout(asState.timerId);
    clearTimeout(asState.gapTimerId);
    asState.timerId = null;
    asState.gapTimerId = null;
  }

  function setAsButtons(phase) {
    asState.phase = phase;
    $('asBtnStart').classList.toggle('hidden', phase === 'countdown' || phase === 'running' || phase === 'paused');
    $('asBtnPause').classList.toggle('hidden', !(phase === 'running' || phase === 'paused'));
    $('asBtnStop').classList.toggle('hidden', !(phase === 'countdown' || phase === 'running' || phase === 'paused'));
    $('asBtnPause').textContent = phase === 'paused' ? t('resume') : t('pause');
    $('asBtnStart').textContent = phase === 'reviewed' ? t('next') : t('start');
    $('asAnswerForm').classList.toggle('hidden', phase !== 'answer');
  }

  function startAddSub(repeat) {
    clearAsTimers();
    Audio.stopSpeech();

    const p = prefs.addsub;
    if (!repeat || !asState.problem) {
      asState.problem = Engine.generateAddSub({
        digits: p.digits,
        decimals: p.decimals,
        count: p.count,
        mode: p.mode,
        focus: p.focus,
        operationType: p.operationType,
        allowNegatives: p.allowNegatives,
        allowConsecutiveSame: p.allowConsecutiveSame,
      });
    }

    $('asResultBox').classList.add('hidden');
    $('asReviewWrap').classList.add('hidden');
    $('asStepsPanel').classList.add('hidden');
    $('asBtnToggleSteps').textContent = t('showSteps');
    $('asAnswerInput').value = '';
    $('asProgressBar').style.width = '0%';
    asState.stepIndex = 0;
    asState.altBeep = false;
    asState.inGap = false;

    if (p.countdown) {
      setAsButtons('countdown');
      runCountdown(3, () => beginAsSequence());
    } else {
      beginAsSequence();
    }
  }

  function runCountdown(n, done) {
    const disp = $('asDisplay');
    disp.classList.remove('is-idle', 'is-pos', 'is-neg', 'is-blank');
    disp.classList.add('is-countdown');
    if (n <= 0) {
      if (prefs.sound) Audio.countdownBeep(true);
      disp.classList.remove('is-countdown');
      done();
      return;
    }
    disp.textContent = String(n);
    if (prefs.sound) Audio.countdownBeep(false);
    asState.timerId = setTimeout(() => runCountdown(n - 1, done), 620);
  }

  function beginAsSequence() {
    setAsButtons('running');
    asState.startedAt = performance.now();
    showAsStep();
  }

  function showAsStep() {
    if (asState.phase !== 'running') return;
    const prob = asState.problem;
    if (asState.stepIndex >= prob.steps.length) {
      finishAsSequence();
      return;
    }

    const p = prefs.addsub;
    const tr = prob.trace[asState.stepIndex];
    const disp = $('asDisplay');

    disp.classList.remove('is-idle', 'is-countdown', 'is-blank', 'is-pos', 'is-neg');
    disp.textContent = tr.formattedStep;

    if (p.colorSigns && asState.stepIndex > 0) {
      disp.classList.add(tr.sign < 0 ? 'is-neg' : 'is-pos');
    }

    // Alternate pitch on repeated identical step for crisp audio distinction
    const isSame = asState.stepIndex > 0 && tr.step === prob.trace[asState.stepIndex - 1].step;
    if (isSame) asState.altBeep = !asState.altBeep;

    if (prefs.sound) {
      let spoke = false;
      if (prefs.speech && p.speed >= 0.6) {
        const rate = Math.max(0.95, Math.min(1.8, 1.15 / Math.max(0.6, p.speed)));
        spoke = Audio.speakNumber(tr.formattedStep, I18n.getLang(), rate);
      }
      if (!spoke) {
        Audio.tick(asState.altBeep);
      }
    }

    const pct = ((asState.stepIndex + 1) / prob.steps.length) * 100;
    $('asProgressBar').style.width = pct + '%';
    updateAsBadges();

    const durationMs = Math.max(100, Math.round(p.speed * 1000));
    const useGap = p.blankGap && durationMs >= 160;
    const gapMs = useGap ? Math.min(110, Math.round(durationMs * 0.16)) : 0;
    const visibleMs = durationMs - gapMs;

    asState.stepStartedAt = performance.now();
    asState.stepRemainingMs = visibleMs;
    asState.inGap = false;

    asState.timerId = setTimeout(() => {
      if (asState.phase !== 'running') return;
      if (gapMs > 0) {
        asState.inGap = true;
        disp.classList.add('is-blank');
        asState.gapTimerId = setTimeout(() => {
          asState.stepIndex++;
          showAsStep();
        }, gapMs);
      } else {
        asState.stepIndex++;
        showAsStep();
      }
    }, visibleMs);
  }

  function togglePauseAddSub() {
    if (asState.phase === 'running') {
      clearAsTimers();
      Audio.stopSpeech();
      const elapsed = performance.now() - asState.stepStartedAt;
      asState.stepRemainingMs = Math.max(50, asState.stepRemainingMs - elapsed);
      setAsButtons('paused');
    } else if (asState.phase === 'paused') {
      setAsButtons('running');
      asState.stepStartedAt = performance.now();
      asState.timerId = setTimeout(() => {
        asState.stepIndex++;
        showAsStep();
      }, asState.stepRemainingMs);
    }
  }

  function stopAddSub() {
    clearAsTimers();
    Audio.stopSpeech();
    setAsButtons('idle');
    const disp = $('asDisplay');
    disp.classList.remove('is-pos', 'is-neg', 'is-countdown', 'is-blank');
    disp.classList.add('is-idle');
    disp.textContent = t('ready');
    $('asProgressBar').style.width = '0%';
    updateAsBadges();
  }

  function finishAsSequence() {
    clearAsTimers();
    setAsButtons('answer');
    const disp = $('asDisplay');
    disp.classList.remove('is-pos', 'is-neg', 'is-countdown', 'is-blank');
    disp.classList.add('is-idle');
    disp.textContent = '?';
    updateAsBadges();
    setTimeout(() => $('asAnswerInput').focus(), 20);
  }

  function onAddSubSubmit(e) {
    e.preventDefault();
    if (!asState.problem) return;

    const prob = asState.problem;
    const raw = $('asAnswerInput').value;
    const userVal = Engine.parseScaledAnswer(raw, prob.decimals);
    if (userVal === null) {
      $('asAnswerInput').focus();
      return;
    }

    const isCorrect = userVal === prob.answerScaled;
    const elapsedMs = Math.round(performance.now() - asState.startedAt);

    if (isCorrect) {
      asState.streak++;
      if (prefs.sound) Audio.success();
    } else {
      asState.streak = 0;
      if (prefs.sound) Audio.wrong();
    }

    Storage.addHistory({
      mode: 'addsub',
      detail: `${modeLabel(prob.mode)} · ${prob.digits}x${prob.count}`,
      correct: isCorrect,
      userAnswer: raw.trim(),
      correctAnswer: prob.answerText,
      durationMs: elapsedMs,
    });

    const box = $('asResultBox');
    box.classList.remove('hidden', 'correct', 'wrong');
    box.classList.add(isCorrect ? 'correct' : 'wrong');
    box.innerHTML = isCorrect
      ? `<div>✅ ${escapeHtml(t('correct'))} <span style="opacity:.85">(${escapeHtml(prob.answerText)})</span></div>`
      : `<div>❌ ${escapeHtml(t('wrong'))}</div>
         <div class="result-detail">${escapeHtml(t('yourAnswer'))}: <strong>${escapeHtml(raw.trim())}</strong> · ${escapeHtml(t('correctAnswer'))}: <strong>${escapeHtml(prob.answerText)}</strong></div>`;

    const disp = $('asDisplay');
    disp.classList.remove('is-idle', 'is-pos', 'is-neg');
    disp.classList.add(isCorrect ? 'is-pos' : 'is-neg');
    disp.textContent = prob.answerText;

    renderAsStepsTable(prob);
    $('asReviewWrap').classList.remove('hidden');
    setAsButtons('reviewed');
    updateAsBadges();
  }

  function renderAsStepsTable(prob) {
    const legend = t('formulaLegend');
    const canShowAbacus = prob.decimals === 0;
    let html = `<table class="steps-table"><thead><tr>
      <th>#</th><th>${escapeHtml(t('value'))}</th><th>${escapeHtml(t('runningTotal'))}</th><th>${escapeHtml(t('formula'))}</th>${canShowAbacus ? '<th></th>' : ''}
    </tr></thead><tbody>`;

    prob.trace.forEach((tr) => {
      const uniq = Array.from(new Set(tr.types));
      const badges = uniq.map((tp) => `<span class="badge-formula ${tp}">${escapeHtml(legend[tp] || tp)}</span>`).join('');
      html += `<tr>
        <td>${tr.index + 1}</td>
        <td><strong>${escapeHtml(tr.formattedStep)}</strong></td>
        <td>${escapeHtml(tr.formattedAfter)}</td>
        <td>${badges}</td>
        ${canShowAbacus ? `<td><button type="button" class="ghost-btn sm js-step-abacus" data-val="${tr.after}" data-step="${tr.index + 1}">${escapeHtml(t('viewAbacusStep'))}</button></td>` : ''}
      </tr>`;
    });
    html += '</tbody></table>';
    const panel = $('asStepsPanel');
    panel.innerHTML = html;

    panel.querySelectorAll('.js-step-abacus').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = parseInt(btn.dataset.val, 10);
        if (val < 0) return;
        openSorobanModal(`${t('step')} #${btn.dataset.step}: ${val}`, val);
      });
    });
  }

  function openSorobanModal(title, value) {
    $('modalTitle').textContent = title;
    const rods = Math.max(3, String(Math.abs(value)).length + 1);
    Soroban.createSoroban($('modalSoroban'), { rods, value: Math.max(0, value), showDigits: true });
    $('sorobanModal').classList.remove('hidden');
  }

  // ==================== TAB 2: MUL / DIV ====================
  function updateMdBadges() {
    const p = prefs.muldiv;
    $('mdBadgeMode').textContent = p.mdMode === 'mul' ? '×' : (p.mdMode === 'div' ? '÷' : '× / ÷');
    $('mdBadgeProgress').textContent = p.seriesCount > 0 ? `${mdState.index} / ${p.seriesCount}` : `${mdState.index}`;
    const sp = $('mdStreakPill');
    if (mdState.streak > 0) {
      sp.textContent = `🔥 ${mdState.streak}`;
      sp.classList.remove('hidden');
    } else {
      sp.classList.add('hidden');
    }
  }

  function syncMdVisibility() {
    const m = $('mdMode').value;
    $('mdMulSettings').classList.toggle('hidden', m === 'div');
    $('mdDivSettings').classList.toggle('hidden', m === 'mul');
  }

  function initMulDiv() {
    const p = prefs.muldiv;
    $('mdMode').value = p.mdMode;
    $('mdDigitsA').value = String(p.digitsA);
    $('mdDigitsB').value = String(p.digitsB);
    $('mdAvoidTrivial').checked = p.avoidTrivial !== false;
    $('mdDivDigits').value = String(p.dividendDigits);
    $('mdSorDigits').value = String(p.divisorDigits);
    $('mdAllowRemainder').checked = !!p.allowRemainder;
    $('mdSeriesCount').value = String(p.seriesCount);
    syncMdVisibility();

    const sync = () => {
      p.mdMode = $('mdMode').value;
      p.digitsA = parseInt($('mdDigitsA').value, 10);
      p.digitsB = parseInt($('mdDigitsB').value, 10);
      p.avoidTrivial = $('mdAvoidTrivial').checked;
      p.dividendDigits = parseInt($('mdDivDigits').value, 10);
      p.divisorDigits = parseInt($('mdSorDigits').value, 10);
      p.allowRemainder = $('mdAllowRemainder').checked;
      p.seriesCount = parseInt($('mdSeriesCount').value, 10);
      syncMdVisibility();
      updateMdBadges();
      Storage.savePrefs(prefs);
    };

    ['mdMode', 'mdDigitsA', 'mdDigitsB', 'mdAvoidTrivial', 'mdDivDigits', 'mdSorDigits', 'mdAllowRemainder', 'mdSeriesCount'].forEach((id) => {
      $(id).addEventListener('change', sync);
    });

    $('mdBtnStart').addEventListener('click', startMdSeries);
    $('mdBtnStop').addEventListener('click', stopMdSeries);
    $('mdAnswerForm').addEventListener('submit', onMdSubmit);
    updateMdBadges();
  }

  function startMdTimer() {
    cancelAnimationFrame(mdState.timerRaf);
    const tick = () => {
      if (!mdState.active) return;
      $('mdTimerPill').textContent = formatSec(performance.now() - mdState.seriesStartedAt);
      mdState.timerRaf = requestAnimationFrame(tick);
    };
    mdState.timerRaf = requestAnimationFrame(tick);
  }

  function startMdSeries() {
    mdState.active = true;
    mdState.index = 0;
    mdState.correct = 0;
    mdState.streak = 0;
    mdState.records = [];
    mdState.seriesTotal = prefs.muldiv.seriesCount;
    mdState.seriesStartedAt = performance.now();

    $('mdStartWrap').classList.add('hidden');
    $('mdAnswerForm').classList.remove('hidden');
    $('mdResultBox').classList.add('hidden');
    $('mdSeriesSummary').classList.add('hidden');
    nextMdProblem();
    startMdTimer();
  }

  function nextMdProblem() {
    const p = prefs.muldiv;
    const pickDiv = p.mdMode === 'div' || (p.mdMode === 'mixed' && Math.random() < 0.5);
    mdState.problem = pickDiv
      ? Engine.generateDivision({
          dividendDigits: p.dividendDigits,
          divisorDigits: p.divisorDigits,
          allowRemainder: p.allowRemainder,
        })
      : Engine.generateMultiplication({
          digitsA: p.digitsA,
          digitsB: p.digitsB,
          avoidTrivial: p.avoidTrivial,
        });

    mdState.startedAt = performance.now();
    const disp = $('mdDisplay');
    disp.classList.remove('is-idle');
    disp.textContent = mdState.problem.display;

    const showRem = mdState.problem.kind === 'div' && mdState.problem.allowRemainder;
    $('mdRemainderInput').classList.toggle('hidden', !showRem);
    $('mdAnswerInput').placeholder = showRem ? t('quotientPlaceholder') : t('enterAnswer');
    $('mdAnswerInput').value = '';
    $('mdRemainderInput').value = '';
    updateMdBadges();
    $('mdAnswerInput').focus();
  }

  function onMdSubmit(e) {
    e.preventDefault();
    if (!mdState.active || !mdState.problem) return;

    const prob = mdState.problem;
    const rawQ = $('mdAnswerInput').value.trim();
    const userQ = Engine.parseScaledAnswer(rawQ, prob.decimals || 0);
    if (userQ === null) {
      $('mdAnswerInput').focus();
      return;
    }

    let isCorrect = false;
    let userStr = rawQ;
    if (prob.kind === 'div' && prob.allowRemainder) {
      const rawR = $('mdRemainderInput').value.trim() || '0';
      const userR = Engine.parseScaledAnswer(rawR, 0);
      if (userR === null) {
        $('mdRemainderInput').focus();
        return;
      }
      isCorrect = userQ === prob.quotient && userR === prob.remainder;
      userStr = `${userQ} (${userR})`;
    } else {
      isCorrect = userQ === prob.answerScaled;
    }

    const durMs = Math.round(performance.now() - mdState.startedAt);
    mdState.index++;
    if (isCorrect) {
      mdState.correct++;
      mdState.streak++;
      if (prefs.sound) Audio.success();
    } else {
      mdState.streak = 0;
      if (prefs.sound) Audio.wrong();
    }

    mdState.records.push({
      expr: prob.display,
      user: userStr,
      answer: prob.answerText,
      correct: isCorrect,
      durMs,
    });

    Storage.addHistory({
      mode: prob.kind,
      detail: prob.display,
      correct: isCorrect,
      userAnswer: userStr,
      correctAnswer: prob.answerText,
      durationMs: durMs,
    });

    const box = $('mdResultBox');
    box.classList.remove('hidden', 'correct', 'wrong');
    box.classList.add(isCorrect ? 'correct' : 'wrong');
    box.innerHTML = isCorrect
      ? `✅ ${escapeHtml(t('correct'))} (${escapeHtml(prob.display)} = ${escapeHtml(prob.answerText)})`
      : `❌ ${escapeHtml(t('wrong'))} — ${escapeHtml(prob.display)} = <strong>${escapeHtml(prob.answerText)}</strong> (${escapeHtml(t('yourAnswer'))}: ${escapeHtml(userStr)})`;

    if (mdState.seriesTotal > 0 && mdState.index >= mdState.seriesTotal) {
      finishMdSeries();
    } else {
      nextMdProblem();
    }
  }

  function finishMdSeries() {
    mdState.active = false;
    cancelAnimationFrame(mdState.timerRaf);
    $('mdAnswerForm').classList.add('hidden');
    $('mdStartWrap').classList.remove('hidden');
    $('mdDisplay').textContent = t('seriesDone');
    $('mdDisplay').classList.add('is-idle');

    const totalMs = Math.round(performance.now() - mdState.seriesStartedAt);
    const acc = mdState.index > 0 ? Math.round((mdState.correct / mdState.index) * 100) : 0;
    const avgMs = mdState.index > 0 ? Math.round(totalMs / mdState.index) : 0;

    let rows = mdState.records.map((r, i) => `<tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(r.expr)}</td>
      <td>${escapeHtml(r.user)}</td>
      <td><strong>${escapeHtml(r.answer)}</strong></td>
      <td>${r.correct ? '✅' : '❌'}</td>
      <td>${formatSec(r.durMs)}</td>
    </tr>`).join('');

    const sum = $('mdSeriesSummary');
    sum.innerHTML = `
      <h3>${escapeHtml(t('seriesDone'))}</h3>
      <div class="series-metrics">
        <span class="pill pill-success">${escapeHtml(t('solved'))}: ${mdState.correct} / ${mdState.index}</span>
        <span class="pill">${escapeHtml(t('accuracy'))}: ${acc}%</span>
        <span class="pill pill-info">${escapeHtml(t('totalTime'))}: ${formatSec(totalMs)}</span>
        <span class="pill pill-muted">${escapeHtml(t('avgTime'))}: ${formatSec(avgMs)}</span>
      </div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>#</th><th>${escapeHtml(t('value'))}</th><th>${escapeHtml(t('yourAnswer'))}</th><th>${escapeHtml(t('correctAnswer'))}</th><th></th><th>${escapeHtml(t('stTime'))}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    `;
    sum.classList.remove('hidden');
    updateMdBadges();
  }

  function stopMdSeries() {
    if (mdState.records.length > 0) {
      finishMdSeries();
    } else {
      mdState.active = false;
      cancelAnimationFrame(mdState.timerRaf);
      $('mdAnswerForm').classList.add('hidden');
      $('mdStartWrap').classList.remove('hidden');
      $('mdDisplay').classList.add('is-idle');
      $('mdDisplay').textContent = t('ready');
    }
  }

  // ==================== TAB 3: ABACUS FLASHCARDS ====================
  function updateFcLabels() {
    const p = prefs.flashcards;
    $('fcDigitsVal').textContent = p.digits;
    $('fcBadgeDigits').textContent = `${p.digits} ${I18n.getLang() === 'ru' ? 'спиц' : 'ustun'}`;
    if (p.showTime === 0) {
      $('fcShowTimeVal').textContent = t('fcManual');
      $('fcManualNote').textContent = '';
    } else {
      $('fcShowTimeVal').textContent = p.showTime.toFixed(1) + 's';
      $('fcManualNote').textContent = '';
    }
    $('fcBadgeScore').textContent = `${fcState.correct} / ${fcState.total}`;
    const sp = $('fcStreakPill');
    if (fcState.streak > 0) {
      sp.textContent = `🔥 ${fcState.streak}`;
      sp.classList.remove('hidden');
    } else {
      sp.classList.add('hidden');
    }
  }

  function mountFlashcardBoard(val) {
    fcState.soroban = Soroban.createSoroban($('fcBoard'), {
      rods: prefs.flashcards.digits,
      value: val || 0,
      showDigits: false,
      interactive: false,
    });
  }

  function initFlashcards() {
    const p = prefs.flashcards;
    $('fcDigits').value = String(p.digits);
    $('fcShowTime').value = String(p.showTime);
    $('fcAutoNext').checked = p.autoNext !== false;
    updateFcLabels();

    $('fcDigits').addEventListener('input', () => {
      p.digits = parseInt($('fcDigits').value, 10);
      mountFlashcardBoard(0);
      updateFcLabels();
      Storage.savePrefs(prefs);
    });
    $('fcShowTime').addEventListener('input', () => {
      p.showTime = parseFloat($('fcShowTime').value);
      updateFcLabels();
      Storage.savePrefs(prefs);
    });
    $('fcAutoNext').addEventListener('change', () => {
      p.autoNext = $('fcAutoNext').checked;
      Storage.savePrefs(prefs);
    });

    $('fcBtnStart').addEventListener('click', () => {
      fcState.active = true;
      $('fcStartWrap').classList.add('hidden');
      $('fcAnswerForm').classList.remove('hidden');
      nextFlashcard();
    });
    $('fcBtnPeek').addEventListener('click', flashBoardBriefly);
    $('fcBtnNext').addEventListener('click', nextFlashcard);
    $('fcAnswerForm').addEventListener('submit', onFlashcardSubmit);
  }

  function flashBoardBriefly() {
    clearTimeout(fcState.timerId);
    const board = $('fcBoard');
    const cover = $('fcCover');
    board.classList.remove('hidden');
    cover.classList.add('hidden');

    const dur = prefs.flashcards.showTime;
    if (dur > 0) {
      $('fcHint').textContent = t('fcFlashHint');
      fcState.timerId = setTimeout(() => {
        board.classList.add('hidden');
        cover.classList.remove('hidden');
        $('fcHint').textContent = t('fcPlaceholderHint');
      }, Math.round(dur * 1000));
    } else {
      $('fcHint').textContent = t('fcPlaceholderHint');
    }
  }

  function nextFlashcard() {
    clearTimeout(fcState.timerId);
    fcState.answered = false;
    fcState.problem = Engine.generateFlashcard({
      digits: prefs.flashcards.digits,
      prevValue: fcState.prevValue,
    });
    fcState.prevValue = fcState.problem.value;

    if (!fcState.soroban || fcState.soroban.rods !== prefs.flashcards.digits) {
      mountFlashcardBoard(fcState.problem.value);
    } else {
      fcState.soroban.setValue(fcState.problem.value);
    }

    $('fcResultBox').classList.add('hidden');
    $('fcAnswerInput').value = '';
    fcState.startedAt = performance.now();
    flashBoardBriefly();
    $('fcAnswerInput').focus();
  }

  function onFlashcardSubmit(e) {
    e.preventDefault();
    if (!fcState.problem) return;
    if (fcState.answered) {
      nextFlashcard();
      return;
    }

    const raw = $('fcAnswerInput').value.trim();
    const userVal = Engine.parseScaledAnswer(raw, 0);
    if (userVal === null) {
      $('fcAnswerInput').focus();
      return;
    }

    clearTimeout(fcState.timerId);
    $('fcBoard').classList.remove('hidden');
    $('fcCover').classList.add('hidden');

    const isCorrect = userVal === fcState.problem.value;
    const durMs = Math.round(performance.now() - fcState.startedAt);
    fcState.answered = true;
    fcState.total++;
    if (isCorrect) {
      fcState.correct++;
      fcState.streak++;
      if (prefs.sound) Audio.success();
    } else {
      fcState.streak = 0;
      if (prefs.sound) Audio.wrong();
    }

    Storage.addHistory({
      mode: 'flashcard',
      detail: `${prefs.flashcards.digits} · ${prefs.flashcards.showTime > 0 ? prefs.flashcards.showTime.toFixed(1) + 's' : 'manual'}`,
      correct: isCorrect,
      userAnswer: String(userVal),
      correctAnswer: String(fcState.problem.value),
      durationMs: durMs,
    });

    const box = $('fcResultBox');
    box.classList.remove('hidden', 'correct', 'wrong');
    box.classList.add(isCorrect ? 'correct' : 'wrong');
    box.innerHTML = isCorrect
      ? `✅ ${escapeHtml(t('correct'))} (${fcState.problem.value})`
      : `❌ ${escapeHtml(t('wrong'))} — ${escapeHtml(t('yourAnswer'))}: ${userVal} · ${escapeHtml(t('correctAnswer'))}: <strong>${fcState.problem.value}</strong>`;

    updateFcLabels();

    if (isCorrect && prefs.flashcards.autoNext) {
      fcState.timerId = setTimeout(nextFlashcard, 750);
    }
  }

  // ==================== TAB 4: INTERACTIVE ABACUS ====================
  function mountInteractiveAbacus() {
    const rods = prefs.abacus.rods || 5;
    const showDigits = prefs.abacus.showDigits !== false;
    abState.soroban = Soroban.createSoroban($('abInteractiveBoard'), {
      rods,
      value: 0,
      interactive: true,
      showDigits,
      onBeadMove: () => { if (prefs.sound) Audio.beadClick(); },
      onChange: (val) => {
        $('abCurrentVal').textContent = String(val);
        checkAbacusChallenge(val);
      },
    });
    $('abCurrentVal').textContent = '0';
  }

  function newAbacusTarget() {
    const rods = prefs.abacus.rods || 5;
    const maxDigits = Math.min(rods, 5);
    const d = Math.floor(Math.random() * maxDigits) + 1;
    const min = d === 1 ? 1 : Math.pow(10, d - 1);
    const max = Math.pow(10, d) - 1;
    abState.target = Math.floor(Math.random() * (max - min + 1)) + min;
    abState.solvedThisTarget = false;
    $('abTargetVal').textContent = String(abState.target);
    $('abChallengeResult').classList.add('hidden');
    if (abState.soroban) {
      abState.soroban.setValue(0);
      $('abCurrentVal').textContent = '0';
    }
  }

  function checkAbacusChallenge(val) {
    if (abState.mode !== 'challenge' || abState.solvedThisTarget) return;
    if (val === abState.target) {
      abState.solvedThisTarget = true;
      if (prefs.sound) Audio.success();
      Storage.addHistory({
        mode: 'abacus',
        detail: `${abState.target}`,
        correct: true,
        userAnswer: String(val),
        correctAnswer: String(abState.target),
        durationMs: 0,
      });
      const box = $('abChallengeResult');
      box.classList.remove('hidden', 'wrong');
      box.classList.add('correct');
      box.textContent = `✅ ${t('correct')} (${abState.target})`;
      setTimeout(newAbacusTarget, 1100);
    }
  }

  function initAbacus() {
    $('abRods').value = String(prefs.abacus.rods || 5);
    $('abShowDigits').checked = prefs.abacus.showDigits !== false;

    $('abRods').addEventListener('change', () => {
      prefs.abacus.rods = parseInt($('abRods').value, 10);
      mountInteractiveAbacus();
      if (abState.mode === 'challenge') newAbacusTarget();
      Storage.savePrefs(prefs);
    });

    $('abShowDigits').addEventListener('change', () => {
      prefs.abacus.showDigits = $('abShowDigits').checked;
      const curVal = abState.soroban ? abState.soroban.getValue() : 0;
      mountInteractiveAbacus();
      abState.soroban.setValue(curVal);
      $('abCurrentVal').textContent = String(curVal);
      Storage.savePrefs(prefs);
    });

    $('abBtnClear').addEventListener('click', () => {
      if (abState.soroban) {
        abState.soroban.setValue(0);
        $('abCurrentVal').textContent = '0';
        if (prefs.sound) Audio.beadClick();
      }
    });

    $('abBtnNewTarget').addEventListener('click', newAbacusTarget);

    document.querySelectorAll('#abModeSeg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        abState.mode = btn.dataset.mode;
        document.querySelectorAll('#abModeSeg button').forEach((b) => b.classList.toggle('active', b === btn));
        $('abTargetBox').classList.toggle('hidden', abState.mode !== 'challenge');
        $('abChallengeResult').classList.add('hidden');
        if (abState.mode === 'challenge') newAbacusTarget();
      });
    });
  }

  // ==================== TAB 5: GROUP / SPLIT-SCREEN ====================
  function stopGroupTimers() {
    clearTimeout(grState.timerId);
    clearTimeout(grState.gapTimerId);
    grState.running = false;
  }

  function buildGroupCards(keepScores) {
    const count = prefs.group.players || 2;
    const grid = $('grGrid');
    grid.className = `group-grid players-${count}`;
    grid.innerHTML = '';

    const oldPlayers = grState.players;
    grState.players = [];

    for (let i = 0; i < count; i++) {
      const prev = keepScores && oldPlayers[i] ? oldPlayers[i] : null;
      const name = prev ? prev.name : `${t('grPlayerLabel')} ${i + 1}`;
      const score = prev ? prev.score : 0;

      const card = document.createElement('div');
      card.className = 'card player-card';
      card.innerHTML = `
        <div class="player-head">
          <input class="player-name" type="text" value="${escapeHtml(name)}" />
          <span class="pill pill-success">${escapeHtml(t('grScore'))}: <strong class="js-score">${score}</strong></span>
        </div>
        <div class="player-stage js-stage">${escapeHtml(t('ready'))}</div>
        <form class="player-answer-form hidden js-ans-form" autocomplete="off">
          <input class="answer-input player-answer-input js-ans-input" type="text" inputmode="decimal" placeholder="${escapeHtml(t('enterAnswer'))}" />
          <button type="submit" class="btn btn-primary js-ans-btn">${escapeHtml(t('check'))}</button>
        </form>
        <div class="player-result hidden js-result"></div>
        <div class="player-foot hidden js-foot">
          <button type="button" class="btn btn-success js-ok">${escapeHtml(t('grCorrectBtn'))}</button>
          <button type="button" class="btn btn-danger js-no">${escapeHtml(t('grWrongBtn'))}</button>
        </div>
      `;

      const pObj = {
        name,
        score,
        problem: null,
        answered: false,
        stageEl: card.querySelector('.js-stage'),
        scoreEl: card.querySelector('.js-score'),
        ansFormEl: card.querySelector('.js-ans-form'),
        ansInputEl: card.querySelector('.js-ans-input'),
        resultEl: card.querySelector('.js-result'),
        footEl: card.querySelector('.js-foot'),
      };

      card.querySelector('.player-name').addEventListener('input', (e) => { pObj.name = e.target.value; });
      pObj.ansFormEl.addEventListener('submit', (e) => {
        e.preventDefault();
        submitGroupPlayerAnswer(pObj);
      });
      card.querySelector('.js-ok').addEventListener('click', () => {
        if (pObj.answered) return;
        pObj.answered = true;
        pObj.score++;
        pObj.scoreEl.textContent = String(pObj.score);
        pObj.footEl.classList.add('hidden');
        pObj.ansFormEl.classList.add('hidden');
        if (prefs.sound) Audio.success();
      });
      card.querySelector('.js-no').addEventListener('click', () => {
        if (pObj.answered) return;
        pObj.answered = true;
        pObj.footEl.classList.add('hidden');
        pObj.ansFormEl.classList.add('hidden');
        if (prefs.sound) Audio.wrong();
      });

      grid.appendChild(card);
      grState.players.push(pObj);
    }
  }

  function initGroup() {
    const p = prefs.group;
    $('grPlayers').value = String(p.players);
    $('grMode').value = p.mode;
    $('grDigits').value = String(p.digits);
    $('grCount').value = String(p.count);
    $('grCountVal').textContent = p.count;
    $('grSpeed').value = String(p.speed);
    $('grSpeedVal').textContent = Number(p.speed).toFixed(1) + 's';
    $('grSameExample').checked = p.sameExample !== false;

    const sync = (rebuild) => {
      p.players = parseInt($('grPlayers').value, 10);
      p.mode = $('grMode').value;
      p.digits = parseInt($('grDigits').value, 10);
      p.count = parseInt($('grCount').value, 10);
      p.speed = parseFloat($('grSpeed').value);
      p.sameExample = $('grSameExample').checked;
      $('grCountVal').textContent = p.count;
      $('grSpeedVal').textContent = p.speed.toFixed(1) + 's';
      if (rebuild) buildGroupCards(true);
      Storage.savePrefs(prefs);
    };

    $('grPlayers').addEventListener('change', () => sync(true));
    ['grMode', 'grDigits', 'grCount', 'grSpeed', 'grSameExample'].forEach((id) => {
      $(id).addEventListener('input', () => sync(false));
      $(id).addEventListener('change', () => sync(false));
    });

    $('grBtnStart').addEventListener('click', startGroupRound);
    $('grBtnReveal').addEventListener('click', revealGroupAnswers);
    $('grBtnReset').addEventListener('click', () => {
      grState.players.forEach((pl) => {
        pl.score = 0;
        pl.scoreEl.textContent = '0';
      });
    });

    buildGroupCards(false);
  }

  function submitGroupPlayerAnswer(pl) {
    if (!pl.problem || pl.answered) return;
    const raw = pl.ansInputEl.value.trim();
    const userVal = Engine.parseScaledAnswer(raw, pl.problem.decimals || 0);
    if (userVal === null) {
      pl.ansInputEl.focus();
      return;
    }

    pl.answered = true;
    const isCorrect = userVal === pl.problem.answerScaled;
    if (isCorrect) {
      pl.score++;
      pl.scoreEl.textContent = String(pl.score);
      if (prefs.sound) Audio.success();
    } else {
      if (prefs.sound) Audio.wrong();
    }

    pl.ansFormEl.classList.add('hidden');
    pl.footEl.classList.add('hidden');
    pl.stageEl.className = 'player-stage js-stage ' + (isCorrect ? 'is-pos' : 'is-neg');
    pl.stageEl.textContent = pl.problem.answerText;

    pl.resultEl.classList.remove('hidden', 'correct', 'wrong');
    pl.resultEl.classList.add(isCorrect ? 'correct' : 'wrong');
    pl.resultEl.innerHTML = isCorrect
      ? `✅ ${escapeHtml(t('correct'))} (${escapeHtml(raw)})`
      : `❌ ${escapeHtml(t('wrong'))} — ${escapeHtml(t('yourAnswer'))}: <strong>${escapeHtml(raw)}</strong> · ${escapeHtml(t('correctAnswer'))}: <strong>${escapeHtml(pl.problem.answerText)}</strong>`;

    // Hide reveal button if everyone has answered
    if (grState.players.every((p) => p.answered)) {
      $('grBtnReveal').classList.add('hidden');
    }
  }

  function startGroupRound() {
    stopGroupTimers();
    const p = prefs.group;
    const sharedProb = p.sameExample
      ? Engine.generateAddSub({ digits: p.digits, decimals: 0, count: p.count, mode: p.mode, allowNegatives: false })
      : null;

    grState.players.forEach((pl) => {
      pl.problem = sharedProb || Engine.generateAddSub({ digits: p.digits, decimals: 0, count: p.count, mode: p.mode, allowNegatives: false });
      pl.answered = false;
      pl.stageEl.className = 'player-stage js-stage';
      pl.stageEl.textContent = '...';
      pl.ansInputEl.value = '';
      pl.ansFormEl.classList.add('hidden');
      pl.resultEl.classList.add('hidden');
      pl.footEl.classList.add('hidden');
    });

    grState.stepIndex = 0;
    grState.maxSteps = p.count;
    grState.running = true;
    grState.revealed = false;
    $('grBtnReveal').classList.add('hidden');
    showGroupStep();
  }

  function showGroupStep() {
    if (!grState.running) return;
    if (grState.stepIndex >= grState.maxSteps) {
      grState.running = false;
      grState.players.forEach((pl) => {
        pl.stageEl.className = 'player-stage js-stage';
        pl.stageEl.textContent = '?';
        pl.ansInputEl.value = '';
        pl.ansFormEl.classList.remove('hidden');
      });
      $('grBtnReveal').classList.remove('hidden');
      if (grState.players[0]) {
        setTimeout(() => grState.players[0].ansInputEl.focus(), 30);
      }
      return;
    }

    grState.players.forEach((pl) => {
      const tr = pl.problem.trace[grState.stepIndex];
      pl.stageEl.className = 'player-stage js-stage ' + (grState.stepIndex > 0 ? (tr.sign < 0 ? 'is-neg' : 'is-pos') : '');
      pl.stageEl.textContent = tr.formattedStep;
    });

    if (prefs.sound) Audio.tick((grState.altBeep = !grState.altBeep));

    const dur = Math.max(200, Math.round(prefs.group.speed * 1000));
    const gap = Math.min(100, Math.round(dur * 0.16));

    grState.timerId = setTimeout(() => {
      grState.players.forEach((pl) => pl.stageEl.classList.add('is-blank'));
      grState.gapTimerId = setTimeout(() => {
        grState.stepIndex++;
        showGroupStep();
      }, gap);
    }, dur - gap);
  }

  function revealGroupAnswers() {
    grState.revealed = true;
    $('grBtnReveal').classList.add('hidden');
    grState.players.forEach((pl) => {
      if (!pl.answered) {
        pl.stageEl.className = 'player-stage js-stage is-answer';
        pl.stageEl.textContent = pl.problem ? pl.problem.answerText : '-';
        pl.ansFormEl.classList.add('hidden');
        pl.footEl.classList.remove('hidden');
      }
    });
  }

  // ==================== TAB 6: STATISTICS ====================
  function modeDisplayName(mode) {
    const map = {
      addsub: t('tabAddSub'),
      mul: t('mdMul'),
      div: t('mdDiv'),
      flashcard: t('tabFlashcards'),
      abacus: t('tabAbacus'),
    };
    return map[mode] || mode;
  }

  function renderStats() {
    const all = Storage.getHistory();
    const filter = $('stFilter').value;
    const list = filter === 'all' ? all : all.filter((item) => item.mode === filter);

    const total = all.length;
    const correct = all.filter((x) => x.correct).length;
    const wrong = total - correct;
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;

    $('stTotal').textContent = String(total);
    $('stCorrect').textContent = String(correct);
    $('stWrong').textContent = String(wrong);
    $('stAcc').textContent = acc + '%';

    // Bars per mode
    const modes = ['addsub', 'mul', 'div', 'flashcard', 'abacus'];
    const barsHtml = modes.map((m) => {
      const items = all.filter((x) => x.mode === m);
      if (items.length === 0) return '';
      const ok = items.filter((x) => x.correct).length;
      const pct = Math.round((ok / items.length) * 100);
      return `<div class="bar-row">
        <span>${escapeHtml(modeDisplayName(m))}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        <span>${pct}% (${ok}/${items.length})</span>
      </div>`;
    }).filter(Boolean).join('');

    $('stBars').innerHTML = barsHtml || `<div class="empty-state">${escapeHtml(t('stEmpty'))}</div>`;

    if (list.length === 0) {
      $('stTableWrap').innerHTML = `<div class="empty-state">${escapeHtml(t('stEmpty'))}</div>`;
      return;
    }

    const rows = list.slice(0, 120).map((item) => {
      const dt = new Date(item.ts);
      const dateStr = isNaN(dt.getTime()) ? '' : dt.toLocaleString(I18n.getLang() === 'ru' ? 'ru-RU' : 'uz-UZ', {
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      });
      return `<tr>
        <td>${escapeHtml(dateStr)}</td>
        <td>${escapeHtml(modeDisplayName(item.mode))}</td>
        <td>${escapeHtml(item.detail || '')}</td>
        <td>${item.correct ? '✅' : '❌'} ${escapeHtml(item.userAnswer)} / <strong>${escapeHtml(item.correctAnswer)}</strong></td>
        <td>${item.durationMs > 0 ? formatSec(item.durationMs) : '—'}</td>
      </tr>`;
    }).join('');

    $('stTableWrap').innerHTML = `<table class="data-table">
      <thead><tr>
        <th>${escapeHtml(t('stDate'))}</th>
        <th>${escapeHtml(t('stMode'))}</th>
        <th>${escapeHtml(t('stDetails'))}</th>
        <th>${escapeHtml(t('stResult'))}</th>
        <th>${escapeHtml(t('stTime'))}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  function exportCsv() {
    const list = Storage.getHistory();
    if (!list.length) return;
    const header = ['date', 'mode', 'detail', 'correct', 'userAnswer', 'correctAnswer', 'durationMs'];
    const lines = [header.join(',')];
    list.forEach((item) => {
      const row = header.map((k) => `"${String(item[k] ?? '').replace(/"/g, '""')}"`);
      lines.push(row.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mental-arifmetika-stats-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function initStats() {
    $('stFilter').addEventListener('change', renderStats);
    $('stBtnExport').addEventListener('click', exportCsv);
    $('stBtnClear').addEventListener('click', () => {
      if (confirm(t('stConfirmClear'))) {
        Storage.clearHistory();
        renderStats();
      }
    });
  }

  // ==================== MODAL & SHORTCUTS ====================
  function initModalAndKeys() {
    const closeModal = () => $('sorobanModal').classList.add('hidden');
    $('modalClose').addEventListener('click', closeModal);
    $('modalBackdrop').addEventListener('click', closeModal);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (activeTab === 'addsub' && !inInput) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (asState.phase === 'idle' || asState.phase === 'reviewed') startAddSub(false);
          else if (asState.phase === 'running' || asState.phase === 'paused') togglePauseAddSub();
        } else if (e.key === 'r' || e.key === 'R') {
          if (asState.problem && (asState.phase === 'answer' || asState.phase === 'reviewed')) {
            startAddSub(true);
          }
        }
      }
      if (activeTab === 'group' && !inInput && e.code === 'Space') {
        e.preventDefault();
        if (!grState.running) startGroupRound();
      }
    });
  }

  // ==================== BOOT ====================
  function boot() {
    initHeader();
    initAddSub();
    initMulDiv();
    initFlashcards();
    initAbacus();
    initGroup();
    initStats();
    initModalAndKeys();
    applyLang(prefs.lang || 'uz');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
