<script lang="ts">
  // Vue 3D en direct de la séance : vraies formes de circuit, voitures aux couleurs des écuries,
  // caméras TV (libre), suivi d'une voiture et hélico.
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
  import type { Session } from '../../engine/session';
  import { buildWorld, makeCar, makeLabel, frameAt, yawOf, disposeScene, HALF_W, PIT_OFFSET } from '../three/world';
  import { t as tr } from '../../i18n';

  let { session, focus = null, highlight = [] as string[] }: { session: Session; focus?: string | null; highlight?: string[] } = $props();
  type Cam = 'tv' | 'follow' | 'heli';
  let cam: Cam = $state('follow');
  let host: HTMLDivElement;

  onMount(() => {
    const track = session.track;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    const { scene, center, size } = buildWorld(track);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.5, size * 6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.enableDamping = true;
    camera.position.set(center.x, size * 0.75, center.z + size * 0.65);

    const cars = new Map<string, { g: THREE.Group; lat: number; label: THREE.Sprite }>();
    for (const c of session.cars) {
      const g = makeCar(c.color);
      const label = makeLabel(c.code);
      g.add(label);
      scene.add(g);
      cars.set(c.driverId, { g, lat: c.gridPos % 2 === 0 ? -2.4 : 2.4, label });
    }
    // voiture de sécurité (orange, rampe lumineuse) — visible quand elle est en piste
    const sc = makeCar('#F5A524');
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 1.3), new THREE.MeshBasicMaterial({ color: '#ffcf33' }));
    bar.position.set(-0.2, 1.25, 0);
    sc.add(bar);
    const scLabel = makeLabel('SC', '#F5D90A');
    sc.add(scLabel);
    sc.visible = false;
    scene.add(sc);

    const resize = () => {
      const w = host.clientWidth || 600;
      const h = host.clientHeight || Math.round(w * 0.62);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const camPos = new THREE.Vector3().copy(camera.position);
    const camLook = new THREE.Vector3().copy(center);
    let raf = 0;
    let lastCam: Cam = cam;
    const loop = () => {
      const order = session.order();
      const timed = session.isTimed();
      // écartement latéral quand deux voitures sont proches (sinon elles se superposent)
      let prevS = Infinity, prevLat = 0;
      for (const car of order) {
        const e = cars.get(car.driverId);
        if (!e) continue;
        const inPit = car.hold > 0 && car.inPitLane;
        const hidden = car.status === 'dsq' || car.recovered || (timed && car.phase === 'garage' && inPit);
        e.g.visible = !hidden;
        if (hidden) continue;
        const s = car.dist * track.lengthM;
        let targetLat = 0;
        const phase = session.startPhase;
        if (car.status === 'out') targetLat = HALF_W + 3;
        else if (inPit) targetLat = PIT_OFFSET;
        // grille en quinconce ; tour de formation : les pilotes zigzaguent pour chauffer les pneus
        else if (phase === 'grid' || phase === 'lights' || (phase === 'formation' && car.formDone)) targetLat = car.gridPos % 2 === 0 ? -2.4 : 2.4;
        else if (phase === 'formation') targetLat = Math.sin(performance.now() / 380 + car.gridPos) * 2.6;
        else if (session.t - session.racingSince < 6 && session.startMode === 'standing') targetLat = car.gridPos % 2 === 0 ? -2.4 : 2.4;
        else if (prevS - s < 9) targetLat = prevLat > 0 ? -2.2 : 2.2;
        e.lat += (targetLat - e.lat) * (car.status === 'out' ? 1 : 0.08);
        const f = frameAt(track, car.dist, e.lat);
        e.g.position.set(f.x, 0, f.z);
        e.g.rotation.y = yawOf(f.tx, f.tz) + (car.status === 'out' ? 0.7 : 0);
        e.label.visible = highlight.includes(car.driverId) || car.driverId === focus || cam === 'tv';
        // en vue d'ensemble, étiquettes à taille fixe à l'écran pour repérer les voitures
        const far = cam === 'tv';
        if (e.label.material.sizeAttenuation === far) {
          e.label.material.sizeAttenuation = !far;
          e.label.material.needsUpdate = true;
          if (far) e.label.scale.set(0.075, 0.023, 1); else e.label.scale.set(4.2, 1.3, 1);
        }
        if (car.status === 'run' && !inPit) { prevS = s; prevLat = e.lat; }
      }
      if (session.scDist !== null) {
        const f = frameAt(track, session.scDist, 0);
        sc.visible = true;
        sc.position.set(f.x, 0, f.z);
        sc.rotation.y = yawOf(f.tx, f.tz);
        bar.material.color.set(Math.floor(performance.now() / 250) % 2 ? '#ffcf33' : '#ff8a00');
        const far = cam === 'tv';
        if (scLabel.material.sizeAttenuation === far) {
          scLabel.material.sizeAttenuation = !far;
          scLabel.material.needsUpdate = true;
          if (far) scLabel.scale.set(0.075, 0.023, 1); else scLabel.scale.set(4.2, 1.3, 1);
        }
      } else sc.visible = false;
      // cible de la caméra : voiture suivie, sinon voiture de l'incident, sinon le leader
      const targetId = focus ?? highlight[0] ?? order.find((c) => c.status === 'run' && !(timed && c.phase === 'garage'))?.driverId;
      const target = targetId ? cars.get(targetId)?.g : undefined;
      if (cam !== lastCam) {
        controls.enabled = cam === 'tv';
        if (cam === 'tv') {
          // vue d'ensemble du circuit
          camera.position.set(center.x, size * 0.75, center.z + size * 0.65);
          controls.target.copy(center);
        }
        lastCam = cam;
      }
      if (cam === 'tv' || !target || !target.visible) {
        controls.enabled = true;
        controls.update();
      } else {
        const dir = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), target.rotation.y);
        const p = cam === 'follow'
          ? target.position.clone().add(dir.clone().multiplyScalar(-14)).add(new THREE.Vector3(0, 5, 0))
          : target.position.clone().add(dir.clone().multiplyScalar(-25)).add(new THREE.Vector3(0, 70, 0));
        const l = target.position.clone().add(dir.multiplyScalar(cam === 'follow' ? 12 : 20));
        camPos.lerp(p, 0.12);
        camLook.lerp(l, 0.2);
        camera.position.copy(camPos);
        camera.lookAt(camLook);
        controls.target.copy(camLook);
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  });
</script>

<div class="t3d" bind:this={host}>
  <div class="cams" role="group" aria-label={$tr('race.view')}>
    {#each ['follow', 'heli', 'tv'] as c}
      <button class="pill" class:on={cam === c} onclick={() => (cam = c as Cam)}>{$tr(`race.cam.${c}`)}</button>
    {/each}
  </div>
</div>

<style>
  .t3d { position: relative; width: 100%; height: 100%; min-height: 280px; border-radius: 8px; overflow: hidden; }
  .t3d :global(canvas) { display: block; }
  .cams { position: absolute; top: 34px; right: 8px; display: flex; gap: 6px; z-index: 2; }
</style>
