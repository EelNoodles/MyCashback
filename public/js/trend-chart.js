/* Single-series line chart (inline SVG, no dependencies).
 * TrendChart.render(el, [{ date: 'YYYY-MM-DD', value }], { label, format })
 * Drag / hover or use the arrow keys for a crosshair readout; the same
 * numbers are in the table underneath. */
(function () {
  'use strict';
  const F = window.App.fmt;
  const NS = 'http://www.w3.org/2000/svg';
  const H = 190;
  const PAD = { top: 12, right: 12, bottom: 24 };
  const state = new WeakMap();

  function svgEl(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /** Round tick values covering [min, max] in about three steps. */
  function ticks(min, max) {
    // A level that swings a lot reads from zero; small moves on a big
    // balance need a closer look, or the line would just be flat.
    let lo = min >= 0 && min < max * 0.4 ? 0 : min;
    let hi = max;
    if (hi === lo) { const d = Math.max(1, Math.abs(hi) * 0.05); hi += d; lo = lo >= 0 ? Math.max(0, lo - d) : lo - d; }
    const raw = (hi - lo) / 3;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = [];
    for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Math.round(i * step * 1e6) / 1e6);
    return out;
  }

  function draw(root) {
    const s = state.get(root);
    const { items, format, label } = s;
    const W = s.plot.clientWidth;
    if (!W) return; // hidden; the resize observer calls again once shown
    s.width = W;
    s.plot.replaceChildren();

    const values = items.map((d) => d.value);
    const ys = ticks(Math.min(...values), Math.max(...values));
    const compact = Math.max(...ys.map(Math.abs)) >= 100000;
    const tickText = (v) => (compact ? `${F.num(v / 10000, 2)}萬` : F.num(v));
    const left = Math.max(...ys.map((v) => [...tickText(v)].reduce((w, c) => w + (c === '萬' ? 11 : 6.6), 0))) + 8;
    const t = items.map((d) => new Date(`${d.date}T00:00:00Z`).getTime());
    const x = (i) => left + ((t[i] - t[0]) / (t[t.length - 1] - t[0])) * (W - left - PAD.right);
    const lo = ys[0];
    const hi = ys[ys.length - 1];
    const y = (v) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);

    const svg = svgEl('svg', {
      width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0,
      class: 'block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500', style: 'touch-action: pan-y',
      'aria-label': `${label}：${F.date(items[0].date, { year: true })} ${format(values[0])}，到 ${F.date(items[items.length - 1].date, { year: true })} ${format(values[values.length - 1])}`
    });
    const inkCls = 'fill-slate-500 dark:fill-slate-400';
    for (const v of ys) {
      svg.append(
        svgEl('line', { x1: left, x2: W - PAD.right, y1: y(v), y2: y(v), class: 'stroke-slate-200 dark:stroke-slate-800', 'stroke-width': 1 }),
        svgEl('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, class: inkCls, style: 'font-variant-numeric: tabular-nums' }, tickText(v))
      );
    }
    const last = items.length - 1;
    const mid = Math.round(last / 2);
    [[0, 'start'], ...(mid > 0 && mid < last && W > 300 ? [[mid, 'middle']] : []), [last, 'end']].forEach(([i, anchor]) => {
      svg.append(svgEl('text', { x: x(i), y: H - 6, 'text-anchor': anchor, 'font-size': 11, class: inkCls }, F.date(items[i].date)));
    });
    svg.append(svgEl('path', {
      d: items.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`).join(''),
      fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'stroke-brand-600 dark:stroke-brand-400', 'data-line': ''
    }));
    const cross = svgEl('line', { y1: PAD.top, y2: H - PAD.bottom, class: 'stroke-slate-400 dark:stroke-slate-500', 'stroke-width': 1, visibility: 'hidden' });
    const dot = svgEl('circle', { r: 4.5, cx: x(last), cy: y(values[last]), 'stroke-width': 2, class: 'fill-brand-600 stroke-white dark:fill-brand-400 dark:stroke-slate-900' });
    svg.append(cross, dot);
    s.plot.append(svg);

    let at = last;
    function show(i) {
      at = i;
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i));
      dot.setAttribute('cy', y(values[i]));
      readout(i);
    }
    function reset() {
      at = last;
      cross.setAttribute('visibility', 'hidden');
      dot.setAttribute('cx', x(last));
      dot.setAttribute('cy', y(values[last]));
      readout(null);
    }
    function readout(i) {
      const d = items[i == null ? last : i];
      const diff = Math.round((values[i == null ? last : i] - values[0]) * 100) / 100;
      s.value.textContent = format(d.value);
      s.meta.textContent = `${F.date(d.date, { year: true })}・較 ${F.date(items[0].date)} ${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${F.num(Math.abs(diff))}`;
    }
    const nearest = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      let best = 0;
      for (let i = 1; i <= last; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
      return best;
    };
    svg.addEventListener('pointerdown', (e) => show(nearest(e)));
    svg.addEventListener('pointermove', (e) => show(nearest(e)));
    svg.addEventListener('pointerleave', reset);
    svg.addEventListener('pointercancel', reset);
    svg.addEventListener('blur', reset);
    svg.addEventListener('keydown', (e) => {
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[e.key];
      if (to == null) return;
      e.preventDefault();
      show(Math.max(0, Math.min(last, to)));
    });
    reset();
  }

  function table({ items, format }) {
    const details = el('details', 'mt-2 text-[13px]');
    details.append(el('summary', 'cursor-pointer muted', '看數字'));
    const box = el('div', 'mt-2 max-h-56 overflow-y-auto');
    const tb = el('table', 'w-full');
    // Only the days something changed, newest first.
    items.filter((d, i) => i === 0 || d.value !== items[i - 1].value).reverse().forEach((d) => {
      const tr = el('tr', 'border-t border-slate-100 dark:border-slate-800');
      tr.append(el('td', 'py-1.5 muted', F.date(d.date, { year: true })), el('td', 'py-1.5 text-right font-medium money', format(d.value)));
      tb.append(tr);
    });
    box.append(tb);
    details.append(box);
    return details;
  }

  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const root = target.parentElement;
      const s = root && state.get(root);
      if (s && s.plot === target && target.clientWidth !== s.width) draw(root);
    }
  });

  function render(root, items, { label = '趨勢', format = (n) => F.num(n) } = {}) {
    const old = state.get(root);
    if (old) observer.unobserve(old.plot);
    state.delete(root);
    root.replaceChildren();
    if (items.length < 2) {
      root.append(el('p', 'py-6 text-center text-sm muted', items.length ? '紀錄滿兩天後就會畫出趨勢' : '還沒有紀錄'));
      return;
    }
    const s = { items, label, format, value: el('span', 'text-lg font-bold'), meta: el('span', 'text-[12px] muted'), plot: el('div', 'mt-1') };
    const head = el('div', 'flex flex-wrap items-baseline justify-between gap-x-3');
    head.append(s.value, s.meta);
    root.append(head, s.plot, table(s));
    state.set(root, s);
    draw(root);
    observer.observe(s.plot);
  }

  window.TrendChart = { render };
})();
