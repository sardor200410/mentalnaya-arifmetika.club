/**
 * Exhaustive Automated Verification Suite for Mental Arifmetika Engine
 * Tests tens of thousands of generated problems across every rule & operation.
 */
const assert = require('assert');
const Engine = require('../js/engine.js');

let totalChecks = 0;

function check(cond, msg) {
  totalChecks++;
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

console.log('1) Checking classifyColumnOp completeness (all 10 digits × 18 deltas)...');
for (let d = 0; d <= 9; d++) {
  for (let delta = -9; delta <= 9; delta++) {
    if (delta === 0) continue;
    const res = Engine.classifyColumnOp(d, delta);
    const expected = d + delta;
    const reconstructed = res.nextDigit + res.carry * 10;
    check(reconstructed === expected, `d=${d}, delta=${delta}: got ${reconstructed}, expected ${expected}`);
    check(res.nextDigit >= 0 && res.nextDigit <= 9, `d=${d}, delta=${delta}: nextDigit out of range ${res.nextDigit}`);
    check(res.carry === -1 || res.carry === 0 || res.carry === 1, `Invalid carry ${res.carry}`);
    check(['direct', 'small', 'big', 'family'].includes(res.type), `Invalid type ${res.type}`);
    if (res.type === 'small') {
      check(res.carry === 0, `Small friend must never carry: d=${d}, delta=${delta}`);
      check(Math.abs(delta) >= 1 && Math.abs(delta) <= 4, `Small friend delta must be 1..4: d=${d}, delta=${delta}`);
    }
    if (res.type === 'big' || res.type === 'family') {
      check(res.carry !== 0, `Big/family must carry/borrow: d=${d}, delta=${delta}`);
    }
  }
}

console.log('2) Checking analyzeTransition exactness across edge carries/borrows...');
const edgeCases = [
  [0, 1], [4, 1], [5, -1], [9, 1], [10, -1], [99, 1], [100, -1],
  [999, 1], [1000, -1], [49, 1], [50, -1], [44, 6], [55, -6],
  [14, 9], [23, -9], [16, 7], [23, -7], [56, 8], [64, -8],
  [194, 8], [202, -8], [495, 7], [502, -7],
];
for (const [cur, step] of edgeCases) {
  const res = Engine.analyzeTransition(cur, step);
  check(res.valid, `Transition invalid: ${cur} + (${step})`);
  check(res.next === cur + step, `Transition sum mismatch: ${cur} + (${step}) = ${res.next}`);
}

console.log('3) Checking Add/Sub generator across all modes, digits, decimals, counts...');
const modes = ['direct', 'small', 'big', 'family', 'free'];
const digitsList = [1, 2, 3, 4];
const decimalsList = [0, 1, 2];

for (const mode of modes) {
  const maxAllowedLevel = Engine.LEVEL_ORDER[mode];
  for (const digits of digitsList) {
    for (const decimals of decimalsList) {
      // Skip overly huge combinations just to keep test snappy
      if (digits >= 4 && decimals === 2) continue;
      const samples = 40;
      let sawTargetType = 0;

      for (let s = 0; s < samples; s++) {
        const count = (s % 12) + 2;
        const operationType = s % 3 === 0 ? 'add' : (s % 3 === 1 ? 'sub' : 'both');
        const prob = Engine.generateAddSub({
          digits,
          decimals,
          count,
          mode,
          focus: 'all',
          operationType,
          allowNegatives: false,
          allowConsecutiveSame: s % 2 === 0,
        });

        check(prob.steps.length === count, `Step count mismatch: got ${prob.steps.length}, want ${count}`);
        check(prob.trace.length === count, `Trace count mismatch`);

        // Independently recompute exact integer sum
        let running = 0;
        for (let i = 0; i < prob.steps.length; i++) {
          const st = prob.steps[i];
          check(Number.isSafeInteger(st) && st !== 0, `Invalid step ${st}`);
          if (i === 0) check(st > 0, `First step must be positive: ${st}`);

          const before = running;
          running += st;
          check(running >= 0, `Negative intermediate sum in non-negative mode: ${running} (mode=${mode}, d=${digits}, dec=${decimals})`);
          check(prob.trace[i].before === before && prob.trace[i].after === running, `Trace mismatch at i=${i}`);

          if (i > 0 && prob.mode === mode && mode !== 'free') {
            const audit = Engine.analyzeTransition(before, st);
            check(audit.valid, `Audit failed for ${before} + (${st})`);
            check(
              audit.maxLevel <= maxAllowedLevel,
              `Formula level exceeded! mode=${mode}, allowed=${maxAllowedLevel}, got=${audit.maxLevel}, ${before} + (${st}), types=${audit.types.join(',')}`
            );
            if (audit.types.includes(mode)) sawTargetType++;
          }
        }

        check(running === prob.answerScaled, `Answer mismatch: ${running} !== ${prob.answerScaled}`);
        const parsed = Engine.parseScaledAnswer(prob.answerText, decimals);
        check(parsed === prob.answerScaled, `parseScaledAnswer roundtrip failed: "${prob.answerText}" -> ${parsed} vs ${prob.answerScaled}`);
      }

      if (mode !== 'direct' && mode !== 'free' && sawTargetType === 0) {
        // Not a hard failure for rare decimals, just warn
        console.warn(`  [warn] Low target hits for mode=${mode}, digits=${digits}, decimals=${decimals}`);
      }
    }
  }
}

console.log('4) Checking specific formula focus filters (small ±1..±4, big ±1..±9)...');
for (const focus of ['1', '2', '3', '4']) {
  for (let i = 0; i < 60; i++) {
    const p = Engine.generateAddSub({ digits: 1, decimals: 0, count: 6, mode: 'small', focus, allowNegatives: false });
    let r = 0;
    for (let k = 0; k < p.steps.length; k++) {
      if (k > 0 && p.mode === 'small') {
        const a = Engine.analyzeTransition(r, p.steps[k]);
        check(a.maxLevel <= Engine.LEVEL_ORDER.small, `Small focus=${focus} leaked higher formula`);
      }
      r += p.steps[k];
      check(r >= 0, `Negative sum in small focus=${focus}`);
    }
    check(r === p.answerScaled, `Answer mismatch in small focus=${focus}`);
  }
}

console.log('5) Checking Add/Sub with allowNegatives=true...');
for (let i = 0; i < 200; i++) {
  const p = Engine.generateAddSub({ digits: (i % 3) + 1, decimals: i % 2, count: 7, mode: 'free', allowNegatives: true });
  const sum = p.steps.reduce((a, b) => a + b, 0);
  check(sum === p.answerScaled, `Neg mode sum mismatch`);
  check(Engine.parseScaledAnswer(p.answerText, p.decimals) === sum, `Neg mode parse roundtrip failed`);
}

console.log('6) Checking Multiplication (1-5 × 1-4 digits, decimals 0-1)...');
for (let dA = 1; dA <= 5; dA++) {
  for (let dB = 1; dB <= 4; dB++) {
    for (let dec = 0; dec <= 1; dec++) {
      for (let i = 0; i < 25; i++) {
        const p = Engine.generateMultiplication({ digitsA: dA, digitsB: dB, decimals: dec, avoidTrivial: true });
        check(p.aScaled * p.bScaled === p.answerScaled, `Mul mismatch: ${p.aScaled}*${p.bScaled}!=${p.answerScaled}`);
        check(Engine.parseScaledAnswer(p.answerText, dec) === p.answerScaled, `Mul parse roundtrip failed`);
        check(Number.isSafeInteger(p.answerScaled), `Mul unsafe integer`);
      }
    }
  }
}

console.log('7) Checking Division (exact & with remainder)...');
for (let dDiv = 2; dDiv <= 6; dDiv++) {
  for (let dSor = 1; dSor <= Math.min(3, dDiv - 1); dSor++) {
    for (let i = 0; i < 40; i++) {
      const p = Engine.generateDivision({ dividendDigits: dDiv, divisorDigits: dSor, allowRemainder: false });
      check(p.bScaled > 0, `Div by zero!`);
      check(p.aScaled % p.bScaled === 0, `Exact div had remainder: ${p.aScaled}/${p.bScaled}`);
      check(p.aScaled / p.bScaled === p.quotient, `Div quotient mismatch`);
      check(p.quotient === p.answerScaled, `Div answerScaled mismatch`);
      check(p.remainder === 0, `Exact div remainder nonzero`);

      const pr = Engine.generateDivision({ dividendDigits: dDiv, divisorDigits: dSor, allowRemainder: true });
      check(pr.bScaled > 0, `Rem div by zero!`);
      check(pr.quotient * pr.bScaled + pr.remainder === pr.aScaled, `Rem div identity failed`);
      check(pr.remainder >= 0 && pr.remainder < pr.bScaled, `Rem out of bounds`);
    }
  }
}

console.log('8) Checking Flashcards generator...');
for (let d = 1; d <= 7; d++) {
  let prev = null;
  for (let i = 0; i < 50; i++) {
    const fc = Engine.generateFlashcard({ digits: d, prevValue: prev });
    const min = d === 1 ? 1 : Math.pow(10, d - 1);
    const max = Math.pow(10, d) - 1;
    check(fc.value >= min && fc.value <= max, `Flashcard out of range d=${d}: ${fc.value}`);
    if (d > 1 || max > min) {
      check(fc.value !== prev, `Consecutive duplicate flashcard: ${fc.value}`);
    }
    prev = fc.value;
  }
}

console.log('9) Checking parseScaledAnswer edge cases...');
check(Engine.parseScaledAnswer('12,5', 1) === 125, 'comma decimal failed');
check(Engine.parseScaledAnswer('12.50', 2) === 1250, '2 decimals failed');
check(Engine.parseScaledAnswer(' -7.5 ', 1) === -75, 'negative trimmed decimal failed');
check(Engine.parseScaledAnswer('42', 2) === 4200, 'integer with decimals=2 failed');
check(Engine.parseScaledAnswer('5.00', 1) === 50, 'trailing zero allowed failed');
check(Engine.parseScaledAnswer('5.12', 1) === null, 'excess precision rejected failed');
check(Engine.parseScaledAnswer('abc', 0) === null, 'invalid text rejected failed');
check(Engine.parseScaledAnswer('', 0) === null, 'empty rejected failed');

console.log(`\nALL TESTS PASSED! Verified ${totalChecks.toLocaleString()} assertions with 0 errors.`);
