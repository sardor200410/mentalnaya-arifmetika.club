/**
 * Mental Arifmetika — Mathematically Verified Engine
 * Supports:
 *   1. Exact Soroban digit-transition classification (Direct, Small Friends 5, Big Friends 10, Family/Combined)
 *   2. Addition / Subtraction (Anzan / Flash) with integer-scaled decimals (zero floating-point errors)
 *   3. Multiplication (configurable digits + optional decimals)
 *   4. Division (exact integer division or with remainder)
 *   5. Abacus (Soroban) Flashcard generation
 *
 * Works in both Browser (window.MA.Engine) and Node.js (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof root !== 'undefined') {
    root.MA = root.MA || {};
    root.MA.Engine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const LEVEL_ORDER = {
    direct: 0,
    small: 1,
    big: 2,
    family: 3,
    free: 4,
  };

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function pow10(exp) {
    let r = 1;
    for (let i = 0; i < exp; i++) r *= 10;
    return r;
  }

  /**
   * Formats an integer-scaled value with `decimals` decimal places (no floating point drift).
   * e.g. formatScaled(1234, 2) => "12.34", formatScaled(-50, 1) => "-5.0"
   */
  function formatScaled(scaledInt, decimals) {
    if (!decimals || decimals <= 0) {
      return String(scaledInt);
    }
    const neg = scaledInt < 0;
    const abs = Math.abs(scaledInt);
    const factor = pow10(decimals);
    const whole = Math.floor(abs / factor);
    const frac = String(abs % factor).padStart(decimals, '0');
    return `${neg ? '-' : ''}${whole}.${frac}`;
  }

  /**
   * Splits an integer value into base-10 digits (least significant first).
   */
  function toDigits(n, minLen) {
    const abs = Math.abs(n);
    const out = [];
    if (abs === 0) {
      out.push(0);
    } else {
      let x = abs;
      while (x > 0) {
        out.push(x % 10);
        x = Math.floor(x / 10);
      }
    }
    while (out.length < (minLen || 0)) out.push(0);
    return out;
  }

  /**
   * Classifies a single-column Soroban bead transition for adding `delta` (+1..+9 or -1..-9)
   * onto current column digit `d` (0..9).
   *
   * Returns:
   *  {
   *    type: 'direct' | 'small' | 'big' | 'family' | 'zero',
   *    carry: -1 | 0 | 1,   // carry to next column (+1 for +10, -1 for -10)
   *    nextDigit: 0..9,
   *    friendKey: string | null // e.g. '+4', '-3' etc.
   *  }
   */
  function classifyColumnOp(d, delta) {
    if (delta === 0) {
      return { type: 'zero', carry: 0, nextDigit: d, friendKey: null };
    }

    const heaven = d >= 5 ? 1 : 0;
    const earth = d % 5;

    if (delta > 0) {
      const k = delta; // 1..9
      const addH = k >= 5 ? 1 : 0;
      const addE = k % 5;

      // Direct: enough inactive heaven bead and earth beads
      if (heaven + addH <= 1 && earth + addE <= 4) {
        return { type: 'direct', carry: 0, nextDigit: d + k, friendKey: null };
      }

      // Small Friend (5): no carry (d + k <= 9), uses +5 - (5 - k)
      // Specifically: k in 1..4, heaven is 0, earth + k >= 5 (so earth >= 5-k)
      if (k >= 1 && k <= 4 && heaven === 0 && earth + k >= 5) {
        return { type: 'small', carry: 0, nextDigit: d + k, friendKey: `+${k}` };
      }

      // Carry is needed (d + k >= 10): Big Friend or Family (Combined)
      // Subtract comp = 10 - k from d:
      const comp = 10 - k;
      const subH = comp >= 5 ? 1 : 0;
      const subE = comp % 5;

      // Can we subtract `comp` directly from current digit `d`?
      if (heaven >= subH && earth >= subE) {
        return { type: 'big', carry: 1, nextDigit: d + k - 10, friendKey: `+${k}` };
      }

      // Otherwise, subtracting `comp` requires Small Friend (+5 / -5):
      // This is the Family / Combined formula: +10 - 5 + (k - 5) for k in 6..9
      return { type: 'family', carry: 1, nextDigit: d + k - 10, friendKey: `+${k}` };
    } else {
      const k = -delta; // 1..9
      const subH = k >= 5 ? 1 : 0;
      const subE = k % 5;

      // Direct subtraction: enough active heaven and earth beads
      if (heaven >= subH && earth >= subE) {
        return { type: 'direct', carry: 0, nextDigit: d - k, friendKey: null };
      }

      // Small Friend (5): no borrow (d - k >= 0), k in 1..4, heaven is 1, earth < k
      if (k >= 1 && k <= 4 && heaven === 1 && earth < k) {
        return { type: 'small', carry: 0, nextDigit: d - k, friendKey: `-${k}` };
      }

      // Borrow is needed (d - k < 0): Big Friend or Family (Combined)
      // Add comp = 10 - k to d:
      const comp = 10 - k;
      const addH = comp >= 5 ? 1 : 0;
      const addE = comp % 5;

      // Can we add `comp` directly to current digit `d`?
      if (heaven + addH <= 1 && earth + addE <= 4) {
        return { type: 'big', carry: -1, nextDigit: d - k + 10, friendKey: `-${k}` };
      }

      // Otherwise, adding `comp` requires Small Friend (+5 - (5 - comp)):
      // This is Family / Combined formula: -10 + 5 - (k - 5) for k in 6..9
      return { type: 'family', carry: -1, nextDigit: d - k + 10, friendKey: `-${k}` };
    }
  }

  /**
   * Simulates applying signed integer `step` onto non-negative integer `current`
   * on a Soroban, column by column (including carry/borrow cascade).
   *
   * Returns {
   *   valid: boolean,
   *   next: number,
   *   maxLevel: number, // LEVEL_ORDER index
   *   types: string[],  // all non-zero transition types used
   *   friends: string[] // formula friendKeys used
   * }
   */
  function analyzeTransition(current, step) {
    const next = current + step;
    if (next < 0) {
      return { valid: false, next, maxLevel: 99, types: [], friends: [] };
    }
    if (current < 0) {
      // Negative running totals are only analyzed in "free" mode using magnitudes
      return {
        valid: true,
        next,
        maxLevel: LEVEL_ORDER.free,
        types: ['free'],
        friends: [],
      };
    }

    const sign = step >= 0 ? 1 : -1;
    const stepAbs = Math.abs(step);
    const maxCols = Math.max(toDigits(current).length, toDigits(stepAbs).length, toDigits(next).length) + 1;
    const curDigits = toDigits(current, maxCols);
    const stepDigits = toDigits(stepAbs, maxCols);

    let carry = 0;
    let maxLevel = 0;
    const types = [];
    const friends = [];

    for (let i = 0; i < maxCols; i++) {
      // Apply the step digit first, then any incoming carry from lower column
      let d = curDigits[i];
      let outgoingCarry = 0;

      const stepDelta = sign * stepDigits[i];
      if (stepDelta !== 0) {
        const res = classifyColumnOp(d, stepDelta);
        d = res.nextDigit;
        outgoingCarry += res.carry;
        if (res.type !== 'zero') {
          types.push(res.type);
          maxLevel = Math.max(maxLevel, LEVEL_ORDER[res.type]);
          if (res.friendKey) friends.push(`${res.type}:${res.friendKey}`);
        }
      }

      if (carry !== 0) {
        const resC = classifyColumnOp(d, carry);
        d = resC.nextDigit;
        outgoingCarry += resC.carry;
        if (resC.type !== 'zero') {
          types.push(resC.type);
          maxLevel = Math.max(maxLevel, LEVEL_ORDER[resC.type]);
          if (resC.friendKey) friends.push(`${resC.type}:${resC.friendKey}`);
        }
      }

      curDigits[i] = d;
      carry = outgoingCarry;
    }

    // Reconstruct value and sanity-check exact arithmetic
    let reconstructed = 0;
    for (let i = maxCols - 1; i >= 0; i--) {
      reconstructed = reconstructed * 10 + curDigits[i];
    }
    if (carry !== 0) {
      reconstructed += carry * pow10(maxCols);
    }

    const valid = reconstructed === next;
    return { valid, next, maxLevel, types, friends };
  }

  /**
   * Lists valid single-column next delta values for current digit `d` (0..9)
   * under the given `mode` ('direct' | 'small' | 'big' | 'family' | 'free'),
   * plus optional `focus` filter (e.g. '4' for ±4 formulas).
   */
  function getColumnCandidates(d, mode, focus) {
    const allowedMax = LEVEL_ORDER[mode] !== undefined ? LEVEL_ORDER[mode] : LEVEL_ORDER.free;
    const all = [];
    const target = [];
    for (let delta = -9; delta <= 9; delta++) {
      if (delta === 0) continue;
      if (d + delta < 0 && allowedMax < LEVEL_ORDER.big) continue;
      const res = classifyColumnOp(d, delta);
      if (LEVEL_ORDER[res.type] <= allowedMax) {
        all.push({ delta, type: res.type, carry: res.carry, friendKey: res.friendKey });
        if (res.type === mode) {
          if (!focus || focus === 'all' || String(Math.abs(delta)) === String(focus)) {
            target.push({ delta, type: res.type, carry: res.carry, friendKey: res.friendKey });
          }
        }
      }
    }
    return { all, target };
  }

  /**
   * Generates a valid scaled integer step matching the requested Soroban rules.
   */
  function buildCandidateStep(current, opts) {
    const {
      digits,
      decimals,
      mode,
      focus,
      allowNegatives,
      maxAllowed,
      operationType, // 'both' | 'add' | 'sub'
      isFirst,
      prevStep,
      allowConsecutiveSame,
    } = opts;

    const totalLen = digits + decimals;
    const minAbs = totalLen === 1 ? 1 : (decimals > 0 ? 1 : pow10(digits - 1));
    const maxAbs = pow10(totalLen) - 1;

    if (isFirst) {
      // First number is always positive (non-zero)
      let val = randInt(minAbs, maxAbs);
      // For decimals ensure it's not trivially a whole multiple too often, still allow any non-zero
      if (decimals > 0 && val === 0) val = 1;
      return val;
    }

    const allowedMaxLevel = LEVEL_ORDER[mode] !== undefined ? LEVEL_ORDER[mode] : LEVEL_ORDER.free;

    // Fast path for free mode or negative-allowed mode
    if (mode === 'free' || allowNegatives) {
      for (let attempt = 0; attempt < 120; attempt++) {
        let sign;
        if (operationType === 'add') {
          sign = 1;
        } else if (operationType === 'sub') {
          sign = -1;
        } else {
          if (!allowNegatives && current < minAbs) sign = 1;
          else sign = Math.random() < 0.5 ? 1 : -1;
        }

        let mag = randInt(minAbs, maxAbs);
        let step = sign * mag;

        if (!allowNegatives && current + step < 0) continue;
        if (operationType === 'sub' && !allowNegatives && current + step < 0) continue;
        if (Math.abs(current + step) > maxAllowed) continue;
        if (!allowConsecutiveSame && step === prevStep) continue;
        return step;
      }
      return null;
    }

    // Structured Soroban rule generation (direct / small / big / family)
    for (let attempt = 0; attempt < 160; attempt++) {
      let sign = 1;
      if (operationType === 'add') {
        sign = 1;
      } else if (operationType === 'sub') {
        sign = -1;
      } else {
        if (current < minAbs) sign = 1;
        else if (current + minAbs > maxAllowed) sign = -1;
        else sign = Math.random() < 0.5 ? 1 : -1;
      }

      // Build column-by-column digits matching rule constraints
      const curDigits = toDigits(current, totalLen + 2);
      let stepAbs = 0;
      let validBuild = true;
      let hitTarget = false;
      let carry = 0;

      for (let col = 0; col < totalLen; col++) {
        const d = curDigits[col];
        // Pre-check if incoming carry can be applied first (simplified: build magnitude, validate exact transition below)
        const cands = getColumnCandidates(d, mode, focus);
        const wantSignMatch = (c) => (sign > 0 ? c.delta > 0 : c.delta < 0);
        const isLeading = col === totalLen - 1 && decimals === 0 && totalLen > 1;

        let targetPool = cands.target.filter((c) => wantSignMatch(c) && (!isLeading || Math.abs(c.delta) >= 1));
        let allPool = cands.all.filter((c) => wantSignMatch(c) && (!isLeading || Math.abs(c.delta) >= 1));

        // Allow 0 on non-leading columns (only if it won't make total 0)
        if (!isLeading) {
          // Small chance to put 0 in inner column so numbers look natural
          if (Math.random() < 0.12 && (totalLen > 1)) {
            allPool.push({ delta: 0, type: 'zero' });
          }
        }

        let chosen = null;
        if (targetPool.length > 0 && Math.random() < 0.72) {
          chosen = pick(targetPool);
          hitTarget = true;
        } else if (allPool.length > 0) {
          chosen = pick(allPool);
        } else {
          // No valid digit for this column with requested sign; allow 0 if not leading
          if (!isLeading) {
            chosen = { delta: 0, type: 'zero' };
          } else {
            validBuild = false;
            break;
          }
        }

        const colMag = Math.abs(chosen.delta);
        if (col === totalLen - 1 && decimals === 0 && totalLen > 1 && colMag === 0) {
          validBuild = false;
          break;
        }
        stepAbs += colMag * pow10(col);
        carry = chosen.carry || 0;
        if (carry !== 0 && allowedMaxLevel < LEVEL_ORDER.big) {
          validBuild = false;
          break;
        }
      }

      if (!validBuild) continue;
      if (stepAbs === 0 || stepAbs < minAbs || stepAbs > maxAbs) continue;
      const step = sign * stepAbs;
      if (!allowConsecutiveSame && step === prevStep) continue;
      if (current + step < 0) continue;
      if (current + step > maxAllowed) continue;

      // Exact full-number Soroban audit!
      const audit = analyzeTransition(current, step);
      if (!audit.valid) continue;
      if (audit.maxLevel > allowedMaxLevel) continue;

      // Slightly bias towards steps that actually use the target mode when requested
      if (mode !== 'direct' && focus && focus !== 'all') {
        const expectedKey = `${mode}:${sign > 0 ? '+' : '-'}${focus}`;
        const expectedAnySign = `${mode}:`;
        const matchesFocus = audit.friends.some((f) => f === expectedKey || (operationType === 'both' && f.startsWith(expectedAnySign) && f.endsWith(focus)));
        if (!matchesFocus && attempt < 90) continue;
      } else if (mode !== 'direct' && !hitTarget && attempt < 45) {
        continue;
      }

      return step;
    }

    // Fallback: brute-force sample with exact analyzeTransition audit
    for (let attempt = 0; attempt < 200; attempt++) {
      const sign = operationType === 'add' ? 1 : (operationType === 'sub' ? -1 : (current < minAbs ? 1 : (Math.random() < 0.5 ? 1 : -1)));
      const mag = randInt(minAbs, maxAbs);
      const step = sign * mag;
      if (!allowConsecutiveSame && step === prevStep) continue;
      if (current + step < 0 || current + step > maxAllowed) continue;
      const audit = analyzeTransition(current, step);
      if (audit.valid && audit.maxLevel <= allowedMaxLevel) {
        return step;
      }
    }

    return null;
  }

  /**
   * Generates a verified Addition/Subtraction (Anzan) sequence.
   *
   * Options:
   *  - digits: 1..5 (integer part digits)
   *  - decimals: 0..2
   *  - count: 2..100 (number of terms)
   *  - mode: 'direct' | 'small' | 'big' | 'family' | 'free'
   *  - focus: 'all' | '1'..'9'
   *  - operationType: 'both' | 'add' | 'sub'
   *  - allowNegatives: boolean
   *  - allowConsecutiveSame: boolean
   */
  function generateAddSub(rawOpts) {
    const opts = Object.assign(
      {
        digits: 1,
        decimals: 0,
        count: 5,
        mode: 'direct',
        focus: 'all',
        operationType: 'both',
        allowNegatives: false,
        allowConsecutiveSame: true,
      },
      rawOpts || {}
    );

    opts.digits = Math.max(1, Math.min(5, Math.floor(opts.digits)));
    opts.decimals = Math.max(0, Math.min(2, Math.floor(opts.decimals)));
    opts.count = Math.max(2, Math.min(100, Math.floor(opts.count)));
    if (opts.operationType === 'sub' && opts.mode === 'direct') {
      // Allow subtraction-only by picking a large enough starting value
    }

    const totalLen = opts.digits + opts.decimals;
    const maxTerm = pow10(totalLen) - 1;
    // Allow carry room for big/family/free, keep exact column width for direct/small
    const maxAllowed =
      opts.mode === 'direct' || opts.mode === 'small'
        ? maxTerm
        : Math.max(maxTerm * 5, pow10(totalLen + 1) - 1);

    const allowedMaxLevel = LEVEL_ORDER[opts.mode] !== undefined ? LEVEL_ORDER[opts.mode] : LEVEL_ORDER.free;

    // Retry whole sequence if a step gets stuck (e.g. strict subtraction ran out of headroom)
    for (let seqAttempt = 0; seqAttempt < 40; seqAttempt++) {
      const steps = [];
      const trace = [];
      let current = 0;
      let ok = true;

      for (let i = 0; i < opts.count; i++) {
        let step;
        if (i === 0 && opts.operationType === 'sub' && !opts.allowNegatives) {
          // Ensure first number is big enough to subtract subsequent numbers
          const floor = opts.digits === 1 ? Math.min(9, Math.max(5, opts.count + 2)) : Math.floor(maxTerm * 0.75);
          step = randInt(floor, maxTerm);
        } else {
          step = buildCandidateStep(current, {
            digits: opts.digits,
            decimals: opts.decimals,
            mode: opts.mode,
            focus: opts.focus,
            allowNegatives: opts.allowNegatives,
            maxAllowed,
            operationType: opts.operationType,
            isFirst: i === 0,
            prevStep: i > 0 ? steps[i - 1] : null,
            allowConsecutiveSame: opts.allowConsecutiveSame,
          });
        }

        if (step === null || step === 0) {
          ok = false;
          break;
        }

        const before = current;
        const audit = i === 0
          ? { valid: true, next: step, maxLevel: 0, types: ['start'], friends: [] }
          : analyzeTransition(before, step);

        if (!audit.valid) {
          ok = false;
          break;
        }
        if (i > 0 && !opts.allowNegatives && audit.maxLevel > allowedMaxLevel) {
          ok = false;
          break;
        }
        if (i > 0 && !opts.allowNegatives && audit.next < 0) {
          ok = false;
          break;
        }

        current = audit.next;
        steps.push(step);
        trace.push({
          index: i,
          before,
          step,
          after: current,
          formattedStep: (step >= 0 ? (i === 0 ? '' : '+') : '') + formatScaled(step, opts.decimals),
          formattedRaw: formatScaled(Math.abs(step), opts.decimals),
          sign: step >= 0 ? 1 : -1,
          formattedAfter: formatScaled(current, opts.decimals),
          types: audit.types,
          friends: audit.friends,
        });
      }

      if (!ok) continue;

      // Final exact integer verification
      const sumCheck = steps.reduce((acc, v) => acc + v, 0);
      if (sumCheck !== current) continue;

      // If non-direct mode was chosen and we got zero target transitions across the whole sequence, retry a few times
      if (opts.mode !== 'direct' && opts.mode !== 'free' && seqAttempt < 20) {
        const hasMode = trace.slice(1).some((t) => t.types.includes(opts.mode));
        if (!hasMode) continue;
      }

      return {
        kind: 'addsub',
        steps,
        trace,
        answerScaled: current,
        answerText: formatScaled(current, opts.decimals),
        decimals: opts.decimals,
        mode: opts.mode,
        digits: opts.digits,
        count: opts.count,
      };
    }

    // Guaranteed safe fallback (direct/free valid sequence that can never fail)
    const fallbackSteps = [];
    const fallbackTrace = [];
    let cur = 0;
    const minVal = opts.digits === 1 ? 1 : pow10(totalLen - 1);
    const maxVal = maxTerm;
    for (let i = 0; i < opts.count; i++) {
      let s;
      if (i === 0) {
        s = randInt(minVal, maxVal);
      } else {
        const canSub = opts.allowNegatives || cur >= minVal;
        const useSub = opts.operationType === 'sub' ? canSub : (opts.operationType === 'both' && canSub && Math.random() < 0.5);
        if (useSub) {
          const upper = opts.allowNegatives ? maxVal : Math.min(maxVal, cur);
          s = -randInt(minVal, Math.max(minVal, upper));
        } else {
          s = randInt(minVal, maxVal);
        }
      }
      const before = cur;
      cur += s;
      fallbackSteps.push(s);
      fallbackTrace.push({
        index: i,
        before,
        step: s,
        after: cur,
        formattedStep: (s >= 0 ? (i === 0 ? '' : '+') : '') + formatScaled(s, opts.decimals),
        formattedRaw: formatScaled(Math.abs(s), opts.decimals),
        sign: s >= 0 ? 1 : -1,
        formattedAfter: formatScaled(cur, opts.decimals),
        types: i === 0 ? ['start'] : ['free'],
        friends: [],
      });
    }
    return {
      kind: 'addsub',
      steps: fallbackSteps,
      trace: fallbackTrace,
      answerScaled: cur,
      answerText: formatScaled(cur, opts.decimals),
      decimals: opts.decimals,
      mode: 'free',
      digits: opts.digits,
      count: opts.count,
    };
  }

  /**
   * Generates a verified Multiplication problem.
   * Options:
   *  - digitsA: 1..5
   *  - digitsB: 1..4
   *  - avoidTrivial: boolean (avoid multiplying by 1 or 0)
   *  - decimals: 0 | 1 (applies to operand A only for clean mental calculation)
   */
  function generateMultiplication(rawOpts) {
    const opts = Object.assign(
      {
        digitsA: 2,
        digitsB: 1,
        avoidTrivial: true,
        decimals: 0,
      },
      rawOpts || {}
    );

    const dA = Math.max(1, Math.min(5, Math.floor(opts.digitsA)));
    const dB = Math.max(1, Math.min(4, Math.floor(opts.digitsB)));
    const dec = Math.max(0, Math.min(1, Math.floor(opts.decimals)));

    const minA = dA === 1 ? (opts.avoidTrivial ? 2 : 1) : pow10(dA - 1);
    const maxA = pow10(dA) - 1;
    const minB = dB === 1 ? (opts.avoidTrivial ? 2 : 1) : pow10(dB - 1);
    const maxB = pow10(dB) - 1;

    const aScaled = randInt(minA, maxA);
    const b = randInt(minB, maxB);
    const prodScaled = aScaled * b;

    const aText = formatScaled(aScaled, dec);
    const bText = String(b);
    const answerText = formatScaled(prodScaled, dec);

    return {
      kind: 'mul',
      operator: '×',
      aScaled,
      bScaled: b,
      aText,
      bText,
      decimals: dec,
      answerScaled: prodScaled,
      answerText,
      display: `${aText} × ${bText}`,
    };
  }

  /**
   * Generates a verified Division problem.
   * Options:
   *  - dividendDigits: 2..6
   *  - divisorDigits: 1..3
   *  - allowRemainder: boolean (default false — exact integer division guaranteed)
   */
  function generateDivision(rawOpts) {
    const opts = Object.assign(
      {
        dividendDigits: 3,
        divisorDigits: 1,
        allowRemainder: false,
      },
      rawOpts || {}
    );

    const dDiv = Math.max(2, Math.min(6, Math.floor(opts.dividendDigits)));
    let dSor = Math.max(1, Math.min(3, Math.floor(opts.divisorDigits)));
    if (dSor >= dDiv) dSor = dDiv - 1;

    const minDividend = pow10(dDiv - 1);
    const maxDividend = pow10(dDiv) - 1;
    const minDivisor = dSor === 1 ? 2 : pow10(dSor - 1);
    const maxDivisor = pow10(dSor) - 1;

    for (let attempt = 0; attempt < 200; attempt++) {
      const divisor = randInt(minDivisor, maxDivisor);
      const minQ = Math.max(2, Math.ceil(minDividend / divisor));
      const maxQ = Math.floor(maxDividend / divisor);
      if (minQ > maxQ) continue;

      const quotient = randInt(minQ, maxQ);
      let remainder = 0;
      if (opts.allowRemainder) {
        const maxRem = Math.min(divisor - 1, maxDividend - quotient * divisor);
        if (maxRem >= 1) {
          remainder = randInt(1, maxRem);
        }
      }

      const dividend = quotient * divisor + remainder;
      if (dividend < minDividend || dividend > maxDividend) continue;

      return {
        kind: 'div',
        operator: '÷',
        aScaled: dividend,
        bScaled: divisor,
        aText: String(dividend),
        bText: String(divisor),
        decimals: 0,
        quotient,
        remainder,
        allowRemainder: opts.allowRemainder,
        answerScaled: quotient,
        answerText: opts.allowRemainder && remainder > 0 ? `${quotient} (${remainder})` : String(quotient),
        display: `${dividend} ÷ ${divisor}`,
      };
    }

    // Guaranteed exact fallback
    const divisor = Math.max(2, minDivisor);
    const quotient = Math.max(2, Math.ceil(minDividend / divisor));
    const dividend = quotient * divisor;
    return {
      kind: 'div',
      operator: '÷',
      aScaled: dividend,
      bScaled: divisor,
      aText: String(dividend),
      bText: String(divisor),
      decimals: 0,
      quotient,
      remainder: 0,
      allowRemainder: false,
      answerScaled: quotient,
      answerText: String(quotient),
      display: `${dividend} ÷ ${divisor}`,
    };
  }

  /**
   * Generates a Soroban flashcard value.
   */
  function generateFlashcard(rawOpts) {
    const opts = Object.assign(
      {
        digits: 3,
        prevValue: null,
        includeZero: false,
      },
      rawOpts || {}
    );
    const d = Math.max(1, Math.min(7, Math.floor(opts.digits)));
    const min = d === 1 ? (opts.includeZero ? 0 : 1) : pow10(d - 1);
    const max = pow10(d) - 1;

    let value = randInt(min, max);
    if (opts.prevValue !== null && max > min) {
      let guard = 0;
      while (value === opts.prevValue && guard < 20) {
        value = randInt(min, max);
        guard++;
      }
    }

    return {
      kind: 'flashcard',
      value,
      digits: d,
      answerText: String(value),
    };
  }

  /**
   * Strictly parses a user numeric answer string supporting comma or dot decimals.
   * Returns scaled integer if valid, else null.
   */
  function parseScaledAnswer(raw, decimals) {
    if (typeof raw !== 'string') raw = String(raw ?? '');
    const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
    if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;

    const neg = cleaned.startsWith('-');
    const unsigned = neg ? cleaned.slice(1) : cleaned;
    const parts = unsigned.split('.');
    const intPart = parts[0];
    const fracPart = parts[1] || '';

    const dec = decimals || 0;
    if (fracPart.length > dec) {
      // Allow trailing zeros beyond precision (e.g. "5.00" when dec=1)
      const extra = fracPart.slice(dec);
      if (!/^0+$/.test(extra)) return null;
    }

    const paddedFrac = fracPart.slice(0, dec).padEnd(dec, '0');
    const magnitude = parseInt(intPart + paddedFrac, 10);
    if (!Number.isSafeInteger(magnitude)) return null;
    return neg ? -magnitude : magnitude;
  }

  return {
    LEVEL_ORDER,
    formatScaled,
    toDigits,
    classifyColumnOp,
    analyzeTransition,
    generateAddSub,
    generateMultiplication,
    generateDivision,
    generateFlashcard,
    parseScaledAnswer,
  };
});
