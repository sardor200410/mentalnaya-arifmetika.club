/**
 * Crisp SVG Soroban (Japanese Abacus) Component
 * Supports:
 *  - Read-only rendering (for flashcards & step-by-step review)
 *  - Interactive mode (click/tap heaven & earth beads with real Soroban snap physics)
 *  - Traditional unit marker dots on the reckoning bar (ones, thousands, millions)
 */
(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  let instanceCounter = 0;

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const k in attrs) {
        node.setAttribute(k, String(attrs[k]));
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  /**
   * Creates a Soroban SVG instance mounted inside `container`.
   * Options:
   *  - rods: number of columns (1..9)
   *  - value: initial non-negative integer
   *  - interactive: boolean (default false)
   *  - showDigits: boolean (default false)
   *  - highlightOnes: boolean (default true)
   *  - onChange: function(newValue)
   *  - onBeadMove: function()
   */
  function createSoroban(container, rawOpts) {
    const opts = Object.assign(
      {
        rods: 5,
        value: 0,
        interactive: false,
        showDigits: false,
        highlightOnes: true,
        onChange: null,
        onBeadMove: null,
      },
      rawOpts || {}
    );

    const rodCount = Math.max(1, Math.min(9, opts.rods));
    // Internal state: array of length rodCount (most significant first, index 0 = leftmost)
    const digits = new Array(rodCount).fill(0);

    // Geometry constants (crisp, balanced Soroban proportions)
    const colW = 72;
    const padX = 28;
    const framePad = 14;
    const width = rodCount * colW + padX * 2;
    const topY = 26;
    const beadH = 26;
    const beadW = 54;
    const beamY = topY + beadH * 2 + 12; // Heaven deck fits 2 bead heights (1 active / 1 inactive)
    const beamH = 14;
    const lowerTopY = beamY + beamH;
    const lowerH = beadH * 5 + 12; // Earth deck fits 5 bead heights (4 beads + 1 gap)
    const bottomY = lowerTopY + lowerH;
    const digitsAreaH = opts.showDigits ? 38 : 0;
    const height = bottomY + framePad + 14 + digitsAreaH;

    const svg = el('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'soroban-svg' + (opts.interactive ? ' soroban-interactive' : ''),
      role: 'img',
      'aria-label': 'Soroban Abacus',
    });

    // Unique per-instance gradient IDs so hidden tabs never break visible SVGs
    const uid = 'sb' + (++instanceCounter);
    const idFrame = `${uid}-frame`;
    const idRod = `${uid}-rod`;
    const idBeadOff = `${uid}-bead-off`;
    const idBeadOn = `${uid}-bead-on`;

    // Reusable subtle gradients for polished tactile look
    const defs = el('defs', {}, svg);

    const frameGrad = el('linearGradient', { id: idFrame, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#3f2e21' }, frameGrad);
    el('stop', { offset: '100%', 'stop-color': '#231810' }, frameGrad);

    const rodGrad = el('linearGradient', { id: idRod, x1: '0', y1: '0', x2: '1', y2: '0' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#9a8c7b' }, rodGrad);
    el('stop', { offset: '45%', 'stop-color': '#ede3d6' }, rodGrad);
    el('stop', { offset: '100%', 'stop-color': '#7f7060' }, rodGrad);

    const beadInactiveGrad = el('linearGradient', { id: idBeadOff, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#e7c18c' }, beadInactiveGrad);
    el('stop', { offset: '48%', 'stop-color': '#c78c49' }, beadInactiveGrad);
    el('stop', { offset: '100%', 'stop-color': '#855320' }, beadInactiveGrad);

    const beadActiveGrad = el('linearGradient', { id: idBeadOn, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#f59e0b' }, beadActiveGrad);
    el('stop', { offset: '50%', 'stop-color': '#d97706' }, beadActiveGrad);
    el('stop', { offset: '100%', 'stop-color': '#92400e' }, beadActiveGrad);

    // Outer frame shadow backing
    el('rect', {
      x: 4,
      y: topY - framePad,
      width: width - 8,
      height: bottomY - topY + framePad * 2,
      rx: 14,
      fill: `url(#${idFrame})`,
      class: 'soroban-frame',
    }, svg);

    // Inner recessed background
    el('rect', {
      x: 18,
      y: topY,
      width: width - 36,
      height: bottomY - topY,
      rx: 6,
      class: 'soroban-inner',
    }, svg);

    // Store bead & digit elements per rod
    const rodEls = [];

    for (let r = 0; r < rodCount; r++) {
      const cx = padX + r * colW + colW / 2;

      // Vertical rod
      el('rect', {
        x: cx - 3.5,
        y: topY,
        width: 7,
        height: bottomY - topY,
        fill: `url(#${idRod})`,
      }, svg);

      // Heaven bead (value 5)
      const hBead = drawBead(svg, cx, beadW, beadH, () => {
        if (!opts.interactive) return;
        const d = digits[r];
        digits[r] = d >= 5 ? d - 5 : d + 5;
        renderState();
        if (opts.onBeadMove) opts.onBeadMove();
        if (opts.onChange) opts.onChange(getValue());
      });

      // 4 Earth beads (value 1 each, index 0 is closest to beam)
      const eBeads = [];
      for (let i = 0; i < 4; i++) {
        const eb = drawBead(svg, cx, beadW, beadH, () => {
          if (!opts.interactive) return;
          const d = digits[r];
          const heaven = d >= 5 ? 5 : 0;
          const earth = d % 5;
          // Standard abacus click rule:
          // If bead i is currently active (i < earth), deactivate it and all below it -> new earth = i
          // If bead i is inactive (i >= earth), activate it and all above it -> new earth = i + 1
          const newEarth = i < earth ? i : i + 1;
          digits[r] = heaven + newEarth;
          renderState();
          if (opts.onBeadMove) opts.onBeadMove();
          if (opts.onChange) opts.onChange(getValue());
        });
        eBeads.push(eb);
      }

      // Optional digit readout below each rod
      let digitText = null;
      if (opts.showDigits) {
        digitText = el('text', {
          x: cx,
          y: bottomY + framePad + 30,
          'text-anchor': 'middle',
          class: 'soroban-digit-label',
        }, svg);
        digitText.textContent = '0';
      }

      rodEls.push({ cx, hBead, eBeads, digitText });
    }

    // Reckoning beam (divider bar) drawn over rod centers
    el('rect', {
      x: 10,
      y: beamY,
      width: width - 20,
      height: beamH,
      rx: 3,
      class: 'soroban-beam',
    }, svg);

    // Traditional white unit marker dots on beam (rightmost rod = 0, then every 3rd rod)
    for (let r = 0; r < rodCount; r++) {
      const fromRight = rodCount - 1 - r;
      if (opts.highlightOnes && fromRight % 3 === 0) {
        const cx = padX + r * colW + colW / 2;
        el('circle', {
          cx,
          cy: beamY + beamH / 2,
          r: 4,
          fill: fromRight === 0 ? '#ffffff' : 'rgba(255,255,255,0.65)',
        }, svg);
      }
    }

    function drawBead(parent, cx, bw, bh, onClick) {
      const g = el('g', {
        class: 'soroban-bead-group' + (opts.interactive ? ' clickable' : ''),
      }, parent);

      const hw = bw / 2;
      const hh = bh / 2;
      const flat = hw * 0.42;

      // Crisp faceted Soroban bi-cone diamond bead shape
      const pts = [
        `${cx - flat},${-hh}`,
        `${cx + flat},${-hh}`,
        `${cx + hw},0`,
        `${cx + flat},${hh}`,
        `${cx - flat},${hh}`,
        `${cx - hw},0`,
      ].join(' ');

      const poly = el('polygon', {
        points: pts,
        fill: `url(#${idBeadOff})`,
        stroke: '#5b3613',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
        class: 'soroban-bead-poly',
      }, g);

      // Subtle top ridge highlight
      el('line', {
        x1: cx - hw + 6,
        y1: -1,
        x2: cx + hw - 6,
        y2: -1,
        stroke: 'rgba(255,255,255,0.45)',
        'stroke-width': '1.5',
        'stroke-linecap': 'round',
      }, g);

      // Larger invisible hit area for effortless touch/click
      if (opts.interactive) {
        el('rect', {
          x: cx - hw - 5,
          y: -hh - 2,
          width: bw + 10,
          height: bh + 4,
          fill: 'transparent',
        }, g);
        g.addEventListener('click', onClick);
      }

      return { g, poly };
    }

    function renderState() {
      const hh = beadH / 2;
      for (let r = 0; r < rodCount; r++) {
        const d = digits[r];
        const heavenActive = d >= 5;
        const earthCount = d % 5;
        const { hBead, eBeads, digitText } = rodEls[r];

        // Heaven bead: active sits right on beam, inactive sits at top
        const hY = heavenActive ? (beamY - hh - 1) : (topY + hh + 3);
        hBead.g.setAttribute('transform', `translate(0, ${hY})`);
        hBead.poly.setAttribute('fill', heavenActive ? `url(#${idBeadOn})` : `url(#${idBeadOff})`);
        hBead.g.classList.toggle('active', heavenActive);

        // Earth beads: active pushed up flush against beam, inactive pushed down flush to bottom
        for (let i = 0; i < 4; i++) {
          const isActive = i < earthCount;
          const eY = isActive
            ? lowerTopY + hh + 1 + i * beadH
            : bottomY - hh - 3 - (3 - i) * beadH;
          eBeads[i].g.setAttribute('transform', `translate(0, ${eY})`);
          eBeads[i].poly.setAttribute('fill', isActive ? `url(#${idBeadOn})` : `url(#${idBeadOff})`);
          eBeads[i].g.classList.toggle('active', isActive);
        }

        if (digitText) {
          digitText.textContent = String(d);
          digitText.classList.toggle('nonzero', d > 0);
        }
      }
    }

    function setValue(val) {
      let x = Math.max(0, Math.floor(Number(val) || 0));
      for (let r = rodCount - 1; r >= 0; r--) {
        digits[r] = x % 10;
        x = Math.floor(x / 10);
      }
      renderState();
    }

    function getValue() {
      let v = 0;
      for (let r = 0; r < rodCount; r++) {
        v = v * 10 + digits[r];
      }
      return v;
    }

    setValue(opts.value);
    container.innerHTML = '';
    container.appendChild(svg);

    return { setValue, getValue, svg, rods: rodCount };
  }

  root.MA = root.MA || {};
  root.MA.Soroban = { createSoroban };
})(window);
