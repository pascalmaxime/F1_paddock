// Prépare le dossier à copier sur le NUC : release/paddock/ (+ release/paddock.zip si « zip » est dispo).
// À lancer via « npm run portail » (build Vite inclus).
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const OUT = 'release/paddock';
if (!existsSync('dist/index.html')) throw new Error('dist/ absent : lancer « vite build » avant.');
if (!existsSync('dist/data/index.json')) {
  console.warn('⚠️  dist/data/index.json absent : lance « npm run data » avant, sinon le jeu affichera « données manquantes ».');
}
rmSync('release', { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('dist', OUT, { recursive: true });
renameSync(join(OUT, 'index.html'), join(OUT, 'app.html'));
cpSync('portail/index.php', join(OUT, 'index.php'));
cpSync('portail/api', join(OUT, 'api'), { recursive: true });
cpSync('portail/sql', join(OUT, 'sql'), { recursive: true });
try {
  execSync('zip -qr paddock.zip paddock', { cwd: 'release', stdio: 'inherit' });
  console.log('✅ release/paddock.zip prêt');
} catch {
  console.log('✅ release/paddock/ prêt (zip non disponible)');
}
console.log('Contenu :', readdirSync(OUT).join(', '));
