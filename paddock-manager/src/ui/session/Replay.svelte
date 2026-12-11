<script lang="ts">
  import { onMount } from 'svelte';
  import type { Incident } from '../../types';

  let { incident, colorA, colorB, codeA, codeB }: { incident: Incident; colorA: string; colorB: string; codeA: string; codeB: string } = $props();
  let canvas: HTMLCanvasElement;
  let playing = $state(true);
  let tNorm = $state(0);
  let raf = 0;

  onMount(() => {
    let last = performance.now();
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (playing) tNorm = (tNorm + dt / 3.2) % 1;
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  // virage générique : l'attaquant (A) à l'intérieur, le défenseur (B) à l'extérieur
  function path(t: number, lane: number): [number, number] {
    const a = Math.PI * (0.05 + 0.9 * t);
    const R = 120 + lane * 22;
    return [40 + 260 - Math.cos(a) * R, 170 - Math.sin(a) * R * 0.85];
  }

  function draw() {
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = 340, H = 180;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#262D36';
    ctx.lineWidth = 60;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) { const [x, y] = path(i / 40, 0.5); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    const ev = incident.evidence;
    const overlap = Math.max(0, Math.min(100, ev.overlap)) / 100;
    const space = Math.max(0, Math.min(1.5, ev.spaceLeft));
    const contact = 0.55;
    const isPair = Boolean(incident.b);
    const trail = (lane: number, lead: number, color: string, code: string) => {
      for (let k = 6; k >= 0; k--) {
        const tt = Math.max(0, tNorm - k * 0.05) + lead;
        const [x, y] = path(Math.min(1, tt), lane);
        ctx.globalAlpha = k === 0 ? 1 : 0.15 + (6 - k) * 0.08;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, k === 0 ? 8 : 5, 0, Math.PI * 2);
        ctx.fill();
        if (k === 0) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#E6EAF0';
          ctx.font = "700 11px 'JetBrains Mono', monospace";
          ctx.fillText(code, x + 10, y - 8);
        }
      }
      ctx.globalAlpha = 1;
    };
    // A plus ou moins à hauteur de B selon le chevauchement ; B laisse plus ou moins d'espace
    const laneB = 0.4 + space * 0.6;
    trail(0, -(1 - overlap) * 0.08, colorA, codeA);
    if (isPair) trail(laneB, 0, colorB, codeB);
    if (isPair && tNorm > contact - 0.03 && tNorm < contact + 0.12) {
      const [x, y] = path(contact, laneB / 2);
      ctx.strokeStyle = '#E5484D';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
</script>

<div class="replay">
  <canvas bind:this={canvas} width="340" height="180" aria-hidden="true"></canvas>
  <div class="row">
    <button class="btn btn-sm" onclick={() => (playing = !playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
    <input type="range" min="0" max="1" step="0.01" bind:value={tNorm} oninput={() => (playing = false)} aria-label="Timeline" />
    <span class="mono dim small">{(-5 + tNorm * 5).toFixed(1)} s</span>
  </div>
</div>

<style>
  .replay { display: flex; flex-direction: column; gap: 6px; }
  canvas { width: 100%; max-width: 340px; height: auto; background: var(--bg); border-radius: 8px; }
  input[type='range'] { flex: 1; min-height: 0; padding: 0; }
  .small { font-size: 12px; }
</style>
