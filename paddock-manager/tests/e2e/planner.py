# Trêve hivernale : planification du calendrier de la saison fictive suivante.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-plan'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1536, 'height': 960}, locale='fr-FR')).new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        shot = lambda n: pg.screenshot(path=f'{OUT}/{n}.png', full_page=True)
        await pg.goto(URL + '?debug')
        await pg.click('text=Directeur de course'); await pg.click('button.year:has-text("2026")'); await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")'); await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max'); await pg.fill('input[autocomplete="family-name"]', 'Trois')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_timeout(500)
        await pg.evaluate("""(async () => {
          const pm = window.__pm; let c; pm.career.subscribe((v) => (c = v))();
          while (!pm.seasonOver(c)) { c.calendar[c.round].status = 'done'; await pm.afterRace(c); }
          pm.career.set(c); pm.screen.set('seasonEnd');
        })()""")
        await pg.wait_for_timeout(600)
        await shot('01-season-end')
        await pg.click('button:has-text("Préparer le calendrier")')
        await pg.wait_for_timeout(800)
        await shot('02-planner')
        # ordre absurde : on fait remonter la dernière manche en tête
        for _ in range(6):
            btns = pg.locator('.olist li:last-child button[aria-label="Monter"]')
            for _ in range(3): await btns.click()
        await pg.wait_for_timeout(300)
        await shot('03-planner-bad')
        await pg.click('button:has-text("Ordre conseillé")')
        await pg.wait_for_timeout(300)
        await shot('04-planner-suggested')
        await pg.click('button:has-text("Valider le calendrier")')
        await pg.wait_for_timeout(1200)
        await shot('05-hub-after')
        await pg.click('nav >> text=Règlement')
        await pg.wait_for_timeout(500)
        await shot('06-regulation')
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

asyncio.run(main())
