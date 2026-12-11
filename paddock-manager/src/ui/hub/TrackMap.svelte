<script lang="ts">
  // Plan du circuit (vrai tracé quand il existe) avec numéros de virages et ligne de départ.
  import { buildTrack, pointAt } from '../../engine/track';

  let { circuitId, height = 190 }: { circuitId: string; height?: number } = $props();
  const tr = $derived(buildTrack(circuitId));
  const box = $derived.by(() => {
    const xs = tr.pts.map((p) => p[0]), ys = tr.pts.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 0.06;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  });
  const d = $derived(tr.pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('') + 'Z');
  const start = $derived(pointAt(tr, 0));
  const corners = $derived(tr.corners.map((cf, i) => ({ n: i + 1, p: pointAt(tr, cf, -0.035) })));
  const k = $derived(Math.max(box.w, box.h));
</script>

<svg viewBox="{box.x} {box.y} {box.w} {box.h}" style="height: {height}px" role="img" aria-label={circuitId}>
  <path {d} fill="none" stroke="#2a3340" stroke-width={k * 0.035} stroke-linejoin="round" />
  <path {d} fill="none" stroke="#e6eaf0" stroke-width={k * 0.009} stroke-linejoin="round" />
  <circle cx={start[0]} cy={start[1]} r={k * 0.022} fill="var(--accent)" />
  {#each corners as c}
    <text x={c.p[0]} y={c.p[1]} font-size={k * 0.055} fill="#7d8896" text-anchor="middle" dominant-baseline="middle">{c.n}</text>
  {/each}
</svg>

<style>
  svg { width: 100%; display: block; }
  text { font-family: var(--mono); font-weight: 700; }
</style>
