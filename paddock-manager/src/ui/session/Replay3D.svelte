<script lang="ts">
  // Replay 3D d'un incident : le scénario est tiré des preuves (chevauchement, freinage, espace),
  // avec des repères au point de corde (rétroviseurs du défenseur, train avant de l'attaquant).
  import { onMount, untrack } from 'svelte';
  import * as THREE from 'three';
  import type { Incident } from '../../types';
  import type { Track } from '../../engine/track';
  import { buildScenario, DURATION, APEX_T, type CarState } from '../../engine/scenario';
  import { buildWorld, makeCar, makeLabel, frameAt, insideSign, yawOf, disposeScene, PIT_OFFSET, CAR_LEN } from '../three/world';
  import { t as tr } from '../../i18n';

  let { incident, track, colorA, colorB, codeA, codeB, fill = false }: { incident: Incident; track: Track; colorA: string; colorB: string; codeA: string; codeB: string; fill?: boolean } = $props();

  type Cam = 'tv' | 'heli' | 'onboardA' | 'onboardB' | 'rear';
  let cam: Cam = $state('tv');
  let playing = $state(true);
  let rate = $state(0.5);
  let time = $state(0);
  let hud = $state({ speedA: 0, speedB: 0, overlap: null as number | null, contact: false, nearApex: false });
  let host: HTMLDivElement = $state()!;

  // le point de corde : le virage le plus proche de l'endroit de l'incident
  // (le composant est recréé pour chaque incident : on fige les valeurs initiales)
  const { apexFrac, inside, scenario } = untrack(() => {
    const pos = incident.pos ?? 0;
    const dist = (c: number) => Math.min(Math.abs(c - pos), 1 - Math.abs(c - pos));
    const nearest = track.corners.reduce((best, c) => (dist(c) < dist(best) ? c : best), track.corners[0] ?? pos);
    const apexFrac = dist(nearest) * track.lengthM < 250 ? nearest : pos;
    const inside = insideSign(track, apexFrac);
    return { apexFrac, inside, scenario: buildScenario(incident, apexFrac * track.lengthM, inside) };
  });
  const isPit = scenario.kind === 'pit';

  onMount(() => {
    const size = () => {
      const w = host.clientWidth || 360;
      return [w, fill ? Math.max(240, host.clientHeight || Math.round(w * 0.6)) : Math.round(w * 0.6)];
    };
    const [W, H] = size();
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(W, H);
    host.appendChild(renderer.domElement);
    const { scene } = buildWorld(track);
    scene.fog = new THREE.Fog('#5d7690', 150, 700);
    const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 3000);

    const carA = makeCar(colorA), carB = makeCar(colorB);
    carA.add(makeLabel(codeA));
    const lb = makeLabel(codeB);
    lb.position.y = 3.9;
    carB.add(lb);
    scene.add(carA);
    if (incident.b) scene.add(carB);

    // repères du point de corde
    const pole = (color: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
      m.position.y = 1.3;
      return m;
    };
    const mirror = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(16, 1.6).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#F5D90A', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    plane.position.y = 0.8;
    mirror.add(pole('#F5D90A'), plane);
    const axle = pole('#3EE0FF');
    scene.add(mirror, axle);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffb020', transparent: true, opacity: 0.85 }));
    scene.add(spark);

    const place = (obj: THREE.Object3D, st: CarState) => {
      const f = frameAt(track, st.s / track.lengthM, isPit ? PIT_OFFSET + st.lat : st.lat);
      obj.position.set(f.x, 0, f.z);
      obj.rotation.y = yawOf(f.tx, f.tz) + st.yaw;
      obj.visible = st.visible;
      return f;
    };

    let raf = 0;
    let last = performance.now();
    const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
    let firstFrame = true;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing) time = (time + dt * rate) % DURATION;
      const fr = scenario.at(time);
      const fa = place(carA, fr.a);
      const fb = fr.b ? place(carB, fr.b) : fa;
      hud = { speedA: Math.round(fr.a.speed), speedB: Math.round(fr.b?.speed ?? 0), overlap: fr.overlap, contact: fr.contact, nearApex: Math.abs(time - APEX_T) < 0.9 };

      // repères : rétroviseurs de B (milieu de la voiture) et train avant de A
      const show = scenario.kind === 'corner' && Boolean(incident.b) && (incident.type === 'collision' || incident.type === 'forcing') && hud.nearApex;
      mirror.visible = axle.visible = show;
      const def = scenario.defender === 'a' ? carA : carB, att = scenario.defender === 'a' ? carB : carA;
      axle.visible = show && !((cam === 'onboardA' && att === carA) || (cam === 'onboardB' && att === carB));
      if (show && fr.b) {
        mirror.position.copy(def.position);
        mirror.rotation.y = def.rotation.y;
        const ax = new THREE.Vector3(2.8, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), att.rotation.y);
        axle.position.set(att.position.x + ax.x, 1.3, att.position.z + ax.z);
      }
      spark.visible = fr.contact;
      if (fr.contact && fr.b) {
        spark.position.set((carA.position.x + carB.position.x) / 2, 0.8, (carA.position.z + carB.position.z) / 2);
        spark.scale.setScalar(0.6 + Math.random() * 0.8);
      }

      // caméras
      const mid = new THREE.Vector3((carA.position.x + (fr.b ? carB.position.x : carA.position.x)) / 2, 0, (carA.position.z + (fr.b ? carB.position.z : carA.position.z)) / 2);
      const apex = frameAt(track, apexFrac, 0);
      let p: THREE.Vector3, l: THREE.Vector3;
      if (cam === 'heli') {
        p = mid.clone().add(new THREE.Vector3(-fa.tx * 4, 24, -fa.tz * 4)); l = mid.clone();
      } else if (cam === 'onboardA' || cam === 'onboardB') {
        const c = cam === 'onboardA' ? carA : carB;
        const f = cam === 'onboardA' ? fa : fb;
        const dir = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), c.rotation.y);
        p = c.position.clone().add(dir.clone().multiplyScalar(-0.15)).add(new THREE.Vector3(0, 1.42, 0));
        l = c.position.clone().add(dir.multiplyScalar(30)).add(new THREE.Vector3(0, 0.6, 0));
        void f;
      } else if (cam === 'rear') {
        p = mid.clone().add(new THREE.Vector3(-fa.tx * 20, 6, -fa.tz * 20)); l = mid.clone().add(new THREE.Vector3(fa.tx * 10, 0, fa.tz * 10));
      } else {
        // caméra TV à l'extérieur du virage, en hauteur
        p = new THREE.Vector3(apex.x - inside * apex.nx * 24 - apex.tx * 14, 8, apex.z - inside * apex.nz * 24 - apex.tz * 14); l = mid.clone();
      }
      if (firstFrame || cam === 'onboardA' || cam === 'onboardB') { camPos.copy(p); camLook.copy(l); firstFrame = false; }
      else { camPos.lerp(p, 0.15); camLook.lerp(l, 0.25); }
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      // zoom de caméra TV : garder les voitures cadrées quelle que soit la distance
      const fov = cam === 'tv' ? Math.max(6, Math.min(48, (2 * Math.atan(11 / camPos.distanceTo(camLook)) * 180) / Math.PI)) : cam === 'onboardA' || cam === 'onboardB' ? 62 : 42;
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * 0.2; camera.updateProjectionMatrix(); }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => {
      const [w, h] = size();
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    ro.observe(host);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  });

  const CAMS: Cam[] = ['tv', 'heli', 'onboardA', 'onboardB', 'rear'];
  const camLabel = (c: Cam) => $tr(`race.cam.${c}`, { a: codeA, b: codeB });
  void CAR_LEN;
</script>

{#if scenario.kind === 'none'}
  <p class="muted small">{$tr('replay.noImages')}</p>
{:else}
  <div class="r3d" class:fill>
    <div class="view" bind:this={host}>
      <div class="hud mono">
        <span style="color: {colorA}">{codeA} {hud.speedA} km/h</span>
        {#if incident.b}<span style="color: {colorB}">{codeB} {hud.speedB} km/h</span>{/if}
        {#if hud.overlap !== null && (incident.type === 'collision' || incident.type === 'forcing')}
          <span>{$tr('replay.overlapNow')} {hud.overlap} %</span>
          {#if scenario.apexOverlap !== null}<span class="apex">{$tr('replay.apex')} : {scenario.apexOverlap} %</span>{/if}
        {/if}
        {#if hud.contact}<span class="contact">{$tr('replay.contact')}</span>{/if}
      </div>
      {#if hud.nearApex && incident.b && (incident.type === 'collision' || incident.type === 'forcing')}
        <div class="legend small"><span class="sw y"></span>{$tr('replay.mirror', { b: scenario.defender === 'a' ? codeA : codeB })} <span class="sw c"></span>{$tr('replay.axle', { a: scenario.defender === 'a' ? codeB : codeA })}</div>
      {/if}
    </div>
    <div class="row wrap cams">
      {#each CAMS.filter((c) => incident.b || (c !== 'onboardB' && c !== 'rear')) as c}
        <button class="pill" class:on={cam === c} onclick={() => (cam = c)}>{camLabel(c)}</button>
      {/each}
    </div>
    <div class="row ctrl">
      <button class="btn btn-sm" onclick={() => (playing = !playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
      <input type="range" min="0" max={DURATION} step="0.01" bind:value={time} oninput={() => (playing = false)} aria-label="Timeline" />
      <span class="mono dim small">{(time - APEX_T).toFixed(1)} s</span>
      <select bind:value={rate} aria-label={$tr('replay.speed')}>
        <option value={1}>x1</option><option value={0.5}>x0.5</option><option value={0.25}>x0.25</option>
      </select>
    </div>
  </div>
{/if}

<style>
  .r3d { display: flex; flex-direction: column; gap: 6px; }
  .r3d.fill { height: 100%; }
  .r3d.fill .view { flex: 1; min-height: 0; }
  .r3d.fill .view :global(canvas) { height: 100% !important; }
  .view { position: relative; width: 100%; border-radius: 8px; overflow: hidden; background: #0f1a14; min-height: 160px; }
  .view :global(canvas) { display: block; width: 100% !important; height: auto !important; }
  .hud { position: absolute; top: 6px; left: 8px; right: 130px; display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; font-weight: 700; text-shadow: 0 1px 3px #000; pointer-events: none; }
  .hud span { background: rgba(14, 17, 22, 0.78); padding: 3px 7px; border-radius: 5px; }
  .hud .apex { color: #F5D90A; }
  .hud .contact { color: #ff6b3d; }
  .legend { position: absolute; bottom: 6px; left: 8px; background: rgba(14, 17, 22, 0.78); padding: 3px 8px; border-radius: 5px; display: flex; gap: 6px; align-items: center; color: #e6eaf0; text-shadow: 0 1px 3px #000; pointer-events: none; }
  .sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
  .sw.y { background: #F5D90A; } .sw.c { background: #3EE0FF; margin-left: 6px; }
  .cams { gap: 6px; }
  .ctrl { gap: 8px; }
  input[type='range'] { flex: 1; min-height: 0; padding: 0; }
  select { min-height: 32px; }
  .small { font-size: 12px; }
</style>
