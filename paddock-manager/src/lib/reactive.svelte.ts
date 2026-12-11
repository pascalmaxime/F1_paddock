// Rend un objet profondément réactif (proxy Svelte 5) : toute mutation faite par le moteur
// ou le monde (c.round++, c.weekend.done.push(...)) met l'interface à jour toute seule.
export function deepReactive<T extends object>(v: T): T {
  const s = $state(v);
  return s;
}
