<script lang="ts">
  import { onMount } from 'svelte';
  import type { Session } from '../../engine/session';
  import { pointAt } from '../../engine/track';

  let { session, frame, highlight = [] as string[] }: { session: Session; frame: number; highlight?: string[] } = $props();
  let canvas: HTMLCanvasElement;
  let wrap: HTMLDivElement;
  let size = $state(500);

  onMount(() => {
    const ro = new ResizeObserver(() => {
      size = Math.max(200, Math.min(wrap.clientWidth, wrap.clientHeight || wrap.clientWidth));
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  });

  $effect(() => {
    void frame;
    draw();
  });

  function draw() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const W = size;
    canvas.width = W * dpr;
    canvas.height = W * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${W}px`;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, W);
    const tr = session.track;
    const P = (x: number, y: number): [number, number] => [x * W, y * W];
    // piste
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    tr.pts.forEach((p, i) => { const [x, y] = P(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
    const flag = session.flag;
    ctx.strokeStyle = flag === 'sc' || flag === 'vsc' ? '#3a3410' : flag === 'red' ? '#3a1414' : '#262D36';
    ctx.lineWidth = Math.max(8, W * (tr.real ? 0.022 : 0.032));
    ctx.stroke();
    ctx.strokeStyle = '#3A4350';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 9]);
    ctx.stroke();
    ctx.setLineDash([]);
    // voie des stands
    ctx.beginPath();
    for (let f = -0.04; f <= 0.04; f += 0.004) {
      const [x, y] = pointAt(tr, f, 0.03);
      f === -0.04 ? ctx.moveTo(x * W, y * W) : ctx.lineTo(x * W, y * W);
    }
    ctx.strokeStyle = '#2f3742';
    ctx.lineWidth = 4;
    ctx.stroke();
    // ligne de départ
    const [sx, sy] = pointAt(tr, 0);
    ctx.fillStyle = '#E6EAF0';
    ctx.fillRect(sx * W - 2, sy * W - 9, 4, 18);
    // virages
    ctx.font = `${Math.max(9, W * 0.02)}px Inter, sans-serif`;
    ctx.fillStyle = '#5a6472';
    tr.corners.forEach((cf, i) => {
      const [x, y] = pointAt(tr, cf, -0.045);
      ctx.fillText(String(i + 1), x * W - 4, y * W + 4);
    });
    // voitures
    const r = Math.max(4, W * 0.011);
    const order = session.order();
    const placed: [number, number, number, number][] = [];
    const labels: { X: number; Y: number; code: string }[] = [];
    for (let i = order.length - 1; i >= 0; i--) {
      const car = order[i];
      const inPit = car.hold > 0 && car.inPitLane;
      const [x, y] = pointAt(tr, car.dist, inPit ? 0.03 : 0);
      const X = x * W, Y = y * W;
      if (car.recovered) continue;
      if (car.status === 'out') {
        ctx.strokeStyle = '#E5484D';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(X - r, Y - r); ctx.lineTo(X + r, Y + r);
        ctx.moveTo(X + r, Y - r); ctx.lineTo(X - r, Y + r);
        ctx.stroke();
        continue;
      }
      if (car.status === 'dsq') continue;
      if (session.isTimed() && car.phase === 'garage') continue;
      const hl = highlight.includes(car.driverId);
      ctx.beginPath();
      ctx.arc(X, Y, hl ? r * 1.5 : r, 0, Math.PI * 2);
      ctx.fillStyle = car.color;
      ctx.fill();
      ctx.lineWidth = hl ? 3 : 1.5;
      ctx.strokeStyle = hl ? '#ffffff' : '#0E1116';
      ctx.stroke();
      if (hl || i < 3) labels.push({ X, Y, code: car.code });
    }
    // voiture de sécurité
    if (session.scDist !== null) {
      const [x, y] = pointAt(tr, session.scDist, 0);
      const X = x * W, Y = y * W;
      ctx.beginPath();
      ctx.moveTo(X, Y - r * 1.7); ctx.lineTo(X + r * 1.5, Y + r); ctx.lineTo(X - r * 1.5, Y + r); ctx.closePath();
      ctx.fillStyle = '#F5A524';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0E1116';
      ctx.stroke();
      labels.unshift({ X, Y, code: 'SC' });
    }
    // étiquettes sans chevauchement : on essaie plusieurs positions autour du point
    const fs = Math.max(10, W * 0.022);
    ctx.font = `700 ${fs}px 'JetBrains Mono', monospace`;
    for (const l of labels) {
      const w = ctx.measureText(l.code).width + 4, h = fs + 2;
      const cands: [number, number][] = [[r + 3, -r - h], [r + 3, r], [-r - 3 - w, -r - h], [-r - 3 - w, r], [-w / 2, -r - h - 6], [-w / 2, r + 6]];
      let pick = cands[0];
      for (const [dx, dy] of cands) {
        const box: [number, number, number, number] = [l.X + dx, l.Y + dy, w, h];
        if (!placed.some((p) => box[0] < p[0] + p[2] && box[0] + box[2] > p[0] && box[1] < p[1] + p[3] && box[1] + box[3] > p[1])) { pick = [dx, dy]; break; }
      }
      placed.push([l.X + pick[0], l.Y + pick[1], w, h]);
      ctx.fillStyle = 'rgba(14,17,22,0.75)';
      ctx.fillRect(l.X + pick[0], l.Y + pick[1], w, h);
      ctx.fillStyle = '#E6EAF0';
      ctx.fillText(l.code, l.X + pick[0] + 2, l.Y + pick[1] + fs - 1);
    }
    // bandeau de neutralisation
    if (flag === 'sc' || flag === 'vsc' || flag === 'red' || flag === 'yellow') {
      const label = flag === 'sc' ? 'SAFETY CAR' : flag === 'vsc' ? 'VIRTUAL SAFETY CAR' : flag === 'red' ? 'DRAPEAU ROUGE · RED FLAG' : '';
      if (label) {
        ctx.fillStyle = flag === 'red' ? 'rgba(229,72,77,0.9)' : 'rgba(245,217,10,0.92)';
        ctx.fillRect(0, 0, W, 26);
        ctx.fillStyle = '#0E1116';
        ctx.font = `700 13px Inter, sans-serif`;
        ctx.fillText(label, 10, 18);
      }
    }
  }
</script>

<div class="trackwrap" bind:this={wrap}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
  .trackwrap { width: 100%; height: 100%; min-height: 240px; display: flex; align-items: center; justify-content: center; }
  canvas { display: block; }
</style>
