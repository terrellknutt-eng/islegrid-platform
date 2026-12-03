import {
  type BBox,
  type LonLat,
  easeInOutCubic,
  fitBBox,
  gridSpacing,
  mapIndices,
  project,
} from './geometry';
import type { Territory } from './caribbean';

export interface MatrixView {
  bbox: BBox;
  /** Territory to emphasise, or null for an even rendering. */
  activeId: string | null;
  /** Focus views dim neighbouring territories more strongly. */
  focus: boolean;
}

export interface MatrixOptions {
  territories: readonly Territory[];
  reducedMotion: boolean;
  /** Dot colour as "r, g, b". */
  rgb?: string;
  /** Padding around the view in grid cells. */
  padding?: number;
  /** Multiplier on the default dot density. */
  density?: number;
  onHover?: (id: string | null) => void;
  onLayout?: () => void;
}

interface Targets {
  count: number;
  x: Float32Array;
  y: Float32Array;
  cov: Float32Array;
  unit: Int16Array;
}

const MORPH_MS = 1100;
const MORPH_STAGGER_MS = 520;
const FADE_MS = 420;
const HIGHLIGHT_MS = 620;
const HIGHLIGHT_STAGGER_MS = 760;
const BUCKETS = 20;
const COVERAGE_THRESHOLD = 0.1;

function hash(i: number): number {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

type NumericArray = Float32Array | Int16Array;

/**
 * Canvas 2D dot-matrix renderer. Rasterises territory polygons onto a coarse
 * grid (one pixel per cell, so anti-aliasing yields per-cell coverage), then
 * animates particles between layouts. Rendering stops whenever nothing moves,
 * the canvas is off-screen or the page is hidden.
 */
export class DotMatrixEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly options: MatrixOptions;
  private readonly rgb: string;
  private readonly coarse: boolean;
  private readonly unitIndex = new Map<string, number>();

  private view: MatrixView | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private spacing = 6;
  private cols = 0;
  private rows = 0;
  private originX = 0;
  private originY = 0;
  private fit = { scale: 1, offsetX: 0, offsetY: 0, minX: 0, maxY: 0 };
  private owner = new Int16Array(0);

  // Particle state (structure of arrays). Indices < targetCount are live;
  // the remainder are fading out after a morph.
  private count = 0;
  private targetCount = 0;
  private capacity = 0;
  private x0 = new Float32Array(0);
  private y0 = new Float32Array(0);
  private a0 = new Float32Array(0);
  private r0 = new Float32Array(0);
  private x1 = new Float32Array(0);
  private y1 = new Float32Array(0);
  private a1 = new Float32Array(0);
  private r1 = new Float32Array(0);
  private cx = new Float32Array(0);
  private cy = new Float32Array(0);
  private ca = new Float32Array(0);
  private cr = new Float32Array(0);
  private cov = new Float32Array(0);
  private delay = new Float32Array(0);
  private dur = new Float32Array(0);
  private unit = new Int16Array(0);
  private drawX = new Float32Array(0);
  private drawY = new Float32Array(0);
  private drawR = new Float32Array(0);
  private bucketOf = new Uint8Array(0);
  private order = new Int32Array(0);

  private animStart = 0;
  private animEnd = 0;
  private animating = false;

  private pointerX = -1e4;
  private pointerY = -1e4;
  private pointerInside = false;
  private pointerStrength = 0;
  private hovered: string | null = null;

  private visible = true;
  private pageVisible = true;
  private frame = 0;
  private lastFrame = 0;
  private destroyed = false;
  private resizeTimer = 0;

  private readonly resizeObserver: ResizeObserver;
  private readonly intersectionObserver: IntersectionObserver;

  constructor(canvas: HTMLCanvasElement, options: MatrixOptions) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this.options = options;
    this.rgb = options.rgb ?? '255, 255, 255';
    this.coarse = window.matchMedia('(pointer: coarse)').matches;
    options.territories.forEach((t, i) => this.unitIndex.set(t.id, i));

    this.resizeObserver = new ResizeObserver(() => {
      window.clearTimeout(this.resizeTimer);
      if (this.width === 0) this.measure();
      else this.resizeTimer = window.setTimeout(() => this.measure(), 140);
    });
    this.resizeObserver.observe(canvas);

    this.intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        this.visible = entry?.isIntersecting ?? true;
        if (this.visible) this.request();
      },
      { rootMargin: '80px' },
    );
    this.intersectionObserver.observe(canvas);

    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('pointercancel', this.onPointerLeave);
  }

  setView(view: MatrixView): void {
    const previous = this.view;
    if (
      previous &&
      previous.activeId === view.activeId &&
      previous.focus === view.focus &&
      previous.bbox.join() === view.bbox.join()
    ) {
      return;
    }
    this.view = view;
    if (this.width === 0) return; // measure() lays out once sized.
    const sameLayout =
      previous !== null &&
      previous.bbox.join() === view.bbox.join() &&
      previous.focus === view.focus;
    if (sameLayout) this.retint();
    else this.layout(true);
  }

  /** Projects a coordinate to CSS pixels relative to the canvas. */
  project(point: LonLat): [number, number] {
    const [gx, gy] = project(point, this.fit);
    return [
      this.originX + (gx - 0.5) * this.spacing,
      this.originY + (gy - 0.5) * this.spacing,
    ];
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /** Territory id under a viewport point, if any. */
  hitTest(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.ownerAt(clientX - rect.left, clientY - rect.top);
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.resizeTimer);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('pointercancel', this.onPointerLeave);
  }

  // ---------------------------------------------------------------- layout

  private measure(): void {
    if (this.destroyed) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width === 0 || height === 0) return;
    if (width === this.width && height === this.height) return;
    const first = this.width === 0;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.layout(first);
  }

  private layout(animate: boolean): void {
    if (!this.view || this.width === 0) return;
    const density = this.options.density ?? 1;
    this.spacing = gridSpacing(this.width, this.height, this.coarse) / density;
    this.cols = Math.max(4, Math.floor(this.width / this.spacing));
    this.rows = Math.max(4, Math.floor(this.height / this.spacing));
    this.originX = (this.width - (this.cols - 1) * this.spacing) / 2;
    this.originY = (this.height - (this.rows - 1) * this.spacing) / 2;
    this.fit = fitBBox(
      this.view.bbox,
      this.cols,
      this.rows,
      this.options.padding ?? 2,
    );
    const targets = this.rasterize();
    this.morphTo(targets, animate && !this.options.reducedMotion);
    this.options.onLayout?.();
  }

  private rasterize(): Targets {
    const { cols, rows } = this;
    const territories = this.options.territories;
    const owner = new Int16Array(cols * rows).fill(-1);
    const coverage = new Float32Array(cols * rows);
    const surface =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(cols, rows)
        : Object.assign(document.createElement('canvas'), {
            width: cols,
            height: rows,
          });
    const ctx = surface.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

    if (ctx) {
      ctx.fillStyle = '#fff';
      territories.forEach((territory, index) => {
        const [left, bottom] = project(
          [territory.bbox[0], territory.bbox[1]],
          this.fit,
        );
        const [right, top] = project(
          [territory.bbox[2], territory.bbox[3]],
          this.fit,
        );
        const bx = Math.max(0, Math.floor(left) - 1);
        const by = Math.max(0, Math.floor(top) - 1);
        const bw = Math.min(cols, Math.ceil(right) + 1) - bx;
        const bh = Math.min(rows, Math.ceil(bottom) + 1) - by;
        if (bw <= 0 || bh <= 0) return;

        ctx.clearRect(bx, by, bw, bh);
        ctx.beginPath();
        for (const ring of territory.rings) {
          ring.forEach((point, i) => {
            const [px, py] = project(point, this.fit);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
        }
        ctx.fill('evenodd');
        const pixels = ctx.getImageData(bx, by, bw, bh).data;
        let placed = false;
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            const alpha = (pixels[(y * bw + x) * 4 + 3] ?? 0) / 255;
            if (alpha < COVERAGE_THRESHOLD) continue;
            const cell = (by + y) * cols + bx + x;
            if (alpha > (coverage[cell] ?? 0)) {
              coverage[cell] = alpha;
              owner[cell] = index;
              placed = true;
            }
          }
        }
        ctx.clearRect(bx, by, bw, bh);
        // Keep islands smaller than one cell visible as a single dot.
        if (!placed) {
          const [px, py] = project(territory.centroid, this.fit);
          const gx = Math.floor(px);
          const gy = Math.floor(py);
          if (gx >= 0 && gy >= 0 && gx < cols && gy < rows) {
            const cell = gy * cols + gx;
            if ((owner[cell] ?? -1) < 0) {
              owner[cell] = index;
              coverage[cell] = 0.45;
            }
          }
        }
      });
    }

    this.owner = owner;
    let count = 0;
    for (let i = 0; i < owner.length; i++) if ((owner[i] ?? -1) >= 0) count++;
    const targets: Targets = {
      count,
      x: new Float32Array(count),
      y: new Float32Array(count),
      cov: new Float32Array(count),
      unit: new Int16Array(count),
    };
    // Column-major traversal keeps targets sorted by x for morph mapping.
    let n = 0;
    for (let gx = 0; gx < cols; gx++) {
      for (let gy = 0; gy < rows; gy++) {
        const cell = gy * cols + gx;
        const u = owner[cell] ?? -1;
        if (u < 0) continue;
        targets.x[n] = this.originX + gx * this.spacing;
        targets.y[n] = this.originY + gy * this.spacing;
        targets.cov[n] = coverage[cell] ?? 0;
        targets.unit[n] = u;
        n++;
      }
    }
    return targets;
  }

  // ------------------------------------------------------------ particles

  private ensureCapacity(size: number): void {
    if (size <= this.capacity) return;
    const capacity = Math.ceil(size * 1.25);
    const keep = this.count;
    const grow = <T extends NumericArray>(
      array: T,
      Ctor: new (n: number) => T,
    ): T => {
      const next = new Ctor(capacity);
      next.set(array.subarray(0, keep) as never);
      return next;
    };
    this.x0 = grow(this.x0, Float32Array);
    this.y0 = grow(this.y0, Float32Array);
    this.a0 = grow(this.a0, Float32Array);
    this.r0 = grow(this.r0, Float32Array);
    this.x1 = grow(this.x1, Float32Array);
    this.y1 = grow(this.y1, Float32Array);
    this.a1 = grow(this.a1, Float32Array);
    this.r1 = grow(this.r1, Float32Array);
    this.cx = grow(this.cx, Float32Array);
    this.cy = grow(this.cy, Float32Array);
    this.ca = grow(this.ca, Float32Array);
    this.cr = grow(this.cr, Float32Array);
    this.cov = grow(this.cov, Float32Array);
    this.delay = grow(this.delay, Float32Array);
    this.dur = grow(this.dur, Float32Array);
    this.unit = grow(this.unit, Int16Array);
    this.drawX = new Float32Array(capacity);
    this.drawY = new Float32Array(capacity);
    this.drawR = new Float32Array(capacity);
    this.bucketOf = new Uint8Array(capacity);
    this.order = new Int32Array(capacity);
    this.capacity = capacity;
  }

  /** Target alpha and radius for a dot. */
  private style(unitIdx: number, coverage: number): [number, number] {
    const view = this.view;
    const activeIdx = view?.activeId
      ? (this.unitIndex.get(view.activeId) ?? -2)
      : -1;
    const c = Math.min(1, coverage * 1.4);
    let radius = this.spacing * 0.27 * (0.5 + 0.5 * c);
    let alpha: number;
    if (activeIdx === -1) alpha = 0.62;
    else if (unitIdx === activeIdx) {
      alpha = 1;
      radius *= 1.12;
    } else alpha = view?.focus ? 0.16 : 0.3;
    return [alpha * (0.55 + 0.45 * c), radius];
  }

  private morphTo(targets: Targets, animate: boolean): void {
    // Snapshot current live positions, sorted by x, as morph sources.
    const prev = this.targetCount;
    const sorted = Array.from({ length: prev }, (_, i) => i).sort(
      (a, b) =>
        (this.cx[a] ?? 0) - (this.cx[b] ?? 0) ||
        (this.cy[a] ?? 0) - (this.cy[b] ?? 0),
    );
    const sx = Float32Array.from(sorted, (i) => this.cx[i] ?? 0);
    const sy = Float32Array.from(sorted, (i) => this.cy[i] ?? 0);
    const sa = Float32Array.from(sorted, (i) => this.ca[i] ?? 0);
    const sr = Float32Array.from(sorted, (i) => this.cr[i] ?? 0);
    const mapping = mapIndices(prev, targets.count);
    const used = new Uint8Array(prev);
    for (const m of mapping) if (m >= 0) used[m] = 1;
    let leftovers = 0;
    if (animate) for (let i = 0; i < prev; i++) if (!used[i]) leftovers++;

    this.count = 0;
    this.ensureCapacity(targets.count + leftovers);

    for (let i = 0; i < targets.count; i++) {
      const coverage = targets.cov[i] ?? 0;
      const [alpha, radius] = this.style(targets.unit[i] ?? 0, coverage);
      const tx = targets.x[i] ?? 0;
      const ty = targets.y[i] ?? 0;
      const src = mapping[i] ?? -1;
      this.x1[i] = tx;
      this.y1[i] = ty;
      this.a1[i] = alpha;
      this.r1[i] = radius;
      this.cov[i] = coverage;
      this.unit[i] = targets.unit[i] ?? 0;
      if (animate && src >= 0) {
        this.x0[i] = sx[src] ?? tx;
        this.y0[i] = sy[src] ?? ty;
        this.a0[i] = sa[src] ?? 0;
        this.r0[i] = sr[src] ?? radius;
      } else if (animate && prev > 0) {
        // Morphing into a denser shape: spawn from a spatially corresponding dot in the previous shape.
        const fallback = Math.min(
          prev - 1,
          Math.floor((i / Math.max(1, targets.count)) * prev),
        );
        this.x0[i] = sx[fallback] ?? tx;
        this.y0[i] = sy[fallback] ?? ty;
        this.a0[i] = (sa[fallback] ?? 0.4) * 0.7;
        this.r0[i] = (sr[fallback] ?? radius) * 0.75;
      } else if (animate) {
        // First appearance: dots condense in place.
        this.x0[i] = tx;
        this.y0[i] = ty;
        this.a0[i] = 0;
        this.r0[i] = radius * 0.2;
      } else {
        this.x0[i] = tx;
        this.y0[i] = ty;
        this.a0[i] = alpha;
        this.r0[i] = radius;
      }
      this.delay[i] = animate
        ? (tx / this.width) * MORPH_STAGGER_MS + hash(i) * 140
        : 0;
      this.dur[i] = animate ? MORPH_MS : 0;
      this.cx[i] = this.x0[i] ?? tx;
      this.cy[i] = this.y0[i] ?? ty;
      this.ca[i] = this.a0[i] ?? alpha;
      this.cr[i] = this.r0[i] ?? radius;
    }

    let n = targets.count;
    if (animate) {
      for (let i = 0; i < prev; i++) {
        if (used[i]) continue;
        this.x0[n] = this.x1[n] = this.cx[n] = sx[i] ?? 0;
        this.y0[n] = this.y1[n] = this.cy[n] = sy[i] ?? 0;
        this.r0[n] = this.r1[n] = this.cr[n] = sr[i] ?? 0;
        this.a0[n] = this.ca[n] = sa[i] ?? 0;
        this.a1[n] = 0;
        this.unit[n] = -1;
        this.delay[n] = hash(n) * 320;
        this.dur[n] = FADE_MS;
        n++;
      }
    }
    this.count = n;
    this.targetCount = targets.count;
    this.startAnimation(animate ? MORPH_STAGGER_MS + 140 + MORPH_MS : 0);
  }

  /** Same layout, new emphasis: brightness ripples out from the territory. */
  private retint(): void {
    const view = this.view;
    if (!view) return;
    const animate = !this.options.reducedMotion;
    const territory = view.activeId
      ? this.options.territories[this.unitIndex.get(view.activeId) ?? -1]
      : undefined;
    const [ox, oy] = territory
      ? this.project(territory.centroid)
      : [this.width / 2, this.height / 2];
    const maxDist = Math.hypot(this.width, this.height) || 1;
    this.count = this.targetCount; // drop any dots still fading out
    for (let i = 0; i < this.count; i++) {
      const [alpha, radius] = this.style(this.unit[i] ?? 0, this.cov[i] ?? 0);
      const x1 = this.x1[i] ?? 0;
      const y1 = this.y1[i] ?? 0;
      this.x0[i] = animate ? (this.cx[i] ?? x1) : x1;
      this.y0[i] = animate ? (this.cy[i] ?? y1) : y1;
      this.a0[i] = animate ? (this.ca[i] ?? alpha) : alpha;
      this.r0[i] = animate ? (this.cr[i] ?? radius) : radius;
      this.a1[i] = alpha;
      this.r1[i] = radius;
      this.delay[i] = animate
        ? (Math.hypot(x1 - ox, y1 - oy) / maxDist) * HIGHLIGHT_STAGGER_MS
        : 0;
      this.dur[i] = animate ? HIGHLIGHT_MS : 0;
    }
    this.startAnimation(animate ? HIGHLIGHT_STAGGER_MS + HIGHLIGHT_MS : 0);
  }

  private startAnimation(total: number): void {
    this.animStart = performance.now();
    this.animEnd = this.animStart + total;
    this.animating = total > 0;
    if (!this.animating) this.count = this.targetCount;
    this.request();
  }

  // ------------------------------------------------------------- render

  private get ambient(): boolean {
    return !this.options.reducedMotion && !this.coarse;
  }

  private request(): void {
    if (this.frame || this.destroyed) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.destroyed || !this.visible || !this.pageVisible) return;
    const interactive = this.pointerInside || this.pointerStrength > 0.002;
    // Ambient-only frames are throttled to ~30 fps.
    if (!this.animating && !interactive && now - this.lastFrame < 32) {
      this.request();
      return;
    }
    this.lastFrame = now;
    if (this.animating && now >= this.animEnd) {
      this.animating = false;
      this.count = this.targetCount;
    }
    this.draw(now);
    if (
      this.animating ||
      this.pointerInside ||
      this.pointerStrength > 0.002 ||
      this.ambient
    ) {
      this.request();
    }
  };

  private draw(now: number): void {
    const { ctx, count } = this;
    const reduced = this.options.reducedMotion;
    const elapsed = now - this.animStart;
    const target = this.pointerInside ? 1 : 0;
    this.pointerStrength +=
      (target - this.pointerStrength) * (reduced ? 1 : 0.14);
    if (this.pointerStrength < 0.002) this.pointerStrength = 0;
    const strength = this.pointerStrength;
    const reach = this.coarse ? 90 : 140;
    const push = reduced ? 0 : this.spacing * 0.9;
    const px = this.pointerX;
    const py = this.pointerY;
    const t = now * 0.001;
    const ambient = this.ambient;
    const animating = this.animating;
    const counts = new Uint32Array(BUCKETS + 1);

    for (let i = 0; i < count; i++) {
      const x0 = this.x0[i] ?? 0;
      const y0 = this.y0[i] ?? 0;
      const a0 = this.a0[i] ?? 0;
      const r0 = this.r0[i] ?? 0;
      let x = this.x1[i] ?? 0;
      let y = this.y1[i] ?? 0;
      let a = this.a1[i] ?? 0;
      let r = this.r1[i] ?? 0;
      if (animating) {
        const d = this.dur[i] ?? 0;
        let p = d > 0 ? (elapsed - (this.delay[i] ?? 0)) / d : 1;
        p = p <= 0 ? 0 : p >= 1 ? 1 : easeInOutCubic(p);
        x = x0 + (x - x0) * p;
        y = y0 + (y - y0) * p;
        a = a0 + (a - a0) * p;
        r = r0 + (r - r0) * p;
      }
      this.cx[i] = x;
      this.cy[i] = y;
      this.ca[i] = a;
      this.cr[i] = r;

      if (ambient) {
        a *=
          0.87 +
          0.13 *
            Math.sin(
              t * 0.9 +
                x * 0.012 -
                y * 0.018 +
                Math.sin(t * 0.4 + y * 0.005) * 2,
            );
      }
      if (strength > 0) {
        const dx = x - px;
        const dy = y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < reach * reach) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / reach) ** 2 * strength;
          a = Math.min(1, a + f * 0.5);
          r *= 1 + f * 0.5;
          x += (dx / d) * f * push;
          y += (dy / d) * f * push;
        }
      }
      this.drawX[i] = x;
      this.drawY[i] = y;
      this.drawR[i] = r;
      const b = Math.min(BUCKETS, Math.max(0, Math.round(a * BUCKETS)));
      this.bucketOf[i] = b;
      counts[b] = (counts[b] ?? 0) + 1;
    }

    // Counting sort into alpha buckets so each bucket is a single fill().
    const starts = new Uint32Array(BUCKETS + 2);
    for (let b = 0; b <= BUCKETS; b++)
      starts[b + 1] = (starts[b] ?? 0) + (counts[b] ?? 0);
    const cursor = starts.slice();
    for (let i = 0; i < count; i++) {
      const b = this.bucketOf[i] ?? 0;
      const slot = cursor[b] ?? 0;
      this.order[slot] = i;
      cursor[b] = slot + 1;
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = `rgb(${this.rgb})`;
    for (let b = 1; b <= BUCKETS; b++) {
      const start = starts[b] ?? 0;
      const end = starts[b + 1] ?? 0;
      if (start === end) continue;
      ctx.globalAlpha = b / BUCKETS;
      ctx.beginPath();
      for (let k = start; k < end; k++) {
        const i = this.order[k] ?? 0;
        const r = this.drawR[i] ?? 0;
        if (r < 0.3) continue;
        const x = this.drawX[i] ?? 0;
        const y = this.drawY[i] ?? 0;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------- input

  private ownerAt(x: number, y: number): string | null {
    if (this.cols === 0) return null;
    const gx = Math.round((x - this.originX) / this.spacing);
    const gy = Math.round((y - this.originY) / this.spacing);
    let best = -1;
    let bestDist = Infinity;
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const cxi = gx + ox;
        const cyi = gy + oy;
        if (cxi < 0 || cyi < 0 || cxi >= this.cols || cyi >= this.rows)
          continue;
        const u = this.owner[cyi * this.cols + cxi] ?? -1;
        if (u < 0) continue;
        const d = ox * ox + oy * oy;
        if (d < bestDist) {
          bestDist = d;
          best = u;
        }
      }
    }
    const territory = best >= 0 ? this.options.territories[best] : undefined;
    return territory && !territory.context ? territory.id : null;
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = event.clientX - rect.left;
    this.pointerY = event.clientY - rect.top;
    this.pointerInside = true;
    const id = this.ownerAt(this.pointerX, this.pointerY);
    if (id !== this.hovered) {
      this.hovered = id;
      this.options.onHover?.(id);
    }
    this.request();
  };

  private readonly onPointerLeave = () => {
    this.pointerInside = false;
    if (this.hovered !== null) {
      this.hovered = null;
      this.options.onHover?.(null);
    }
    this.request();
  };

  private readonly onVisibility = () => {
    this.pageVisible = document.visibilityState === 'visible';
    if (this.pageVisible) this.request();
  };
}
