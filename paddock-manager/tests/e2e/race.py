# Écran de course refondu : grille, tour de formation, feux, dossier d'incident, accident, rapport.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-race'
DIFF = sys.argv[3] if len(sys.argv) > 3 else 'Facile'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1536, 'height': 900}, locale='fr-FR')
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        shot = lambda n: pg.screenshot(path=f'{OUT}/{n}.png')
        await pg.goto(URL + '?debug')
        await pg.click('text=Directeur de course')
        await pg.click('button.year:has-text("2026")')
        await pg.click('text=Suivant')
        await pg.click(f'button.diff:has-text("{DIFF}")')
        await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max')
        await pg.fill('input[autocomplete="family-name"]', 'Trois')
        await pg.click('text=Prendre mes fonctions')
        await pg.click('text=Aller au week-end')
        for _ in range(5):
            if not await pg.locator('li.next button:has-text("Simuler")').count(): break
            nxt = (await pg.locator('li.next').first.inner_text())
            if 'Course' in nxt and 'Sprint' not in nxt: break
            await pg.click('li.next button:has-text("Simuler")')
            await pg.wait_for_timeout(400)
            if await pg.locator('.sv').count():
                await pg.click('text=Simuler la fin'); await pg.click('text=Continuer'); await pg.wait_for_timeout(200)
        await pg.click('li.next button:has-text("Jouer")')
        await pg.wait_for_selector('.sv')
        await pg.wait_for_timeout(1800)
        await shot('01-grid')
        await pg.click('button:has-text("Lancer le tour de formation")')
        await pg.wait_for_timeout(2500)
        await shot('02-formation')
        # forcer une voiture calée pour voir la question (rapide)
        for _ in range(80):
            await pg.wait_for_timeout(400)
            ph = await pg.evaluate('window.__session.startPhase')
            if await pg.locator('text=a calé sur la grille').count():
                await shot('03-abort'); await pg.click('button:has-text("Interrompre le départ")'); continue
            if ph == 'lights':
                await pg.wait_for_timeout(2600); await shot('04-lights'); break
        await pg.wait_for_selector('text=C’EST PARTI', timeout=15000)
        await pg.wait_for_timeout(300)
        await shot('05-go')
        await pg.wait_for_timeout(2500)
        await shot('06-racing')
        await pg.click('button.sp:has-text("x16")')
        got_inc = got_crash = False
        for i in range(140):
            await pg.wait_for_timeout(500)
            if await pg.locator('text=Rapport des commissaires').count(): break
            if await pg.locator('.dossier').count():
                is_crash = await pg.locator('.dossier >> text=Neutraliser selon le danger').count()
                if is_crash:
                    if not got_crash: await shot('09-crash-dossier')
                    btn = pg.locator('.dossier tr.match button')
                    if await btn.count() and await btn.first.is_enabled(): await btn.first.click()
                    elif await pg.locator('.dossier tbody button:enabled').count(): await pg.locator('.dossier tbody button:enabled').first.click()
                    if await pg.locator('.dossier button:has-text("Envoyer les commissaires")').count():
                        await pg.click('.dossier button:has-text("Envoyer les commissaires")')
                    await pg.wait_for_timeout(300)
                    if not got_crash: await shot('10-crash-marshals')
                    got_crash = True
                    if await pg.locator('.dossier').count(): await pg.click('.dossier button:has-text("Fermer")')
                else:
                    if not got_inc:
                        await pg.wait_for_timeout(1500); await shot('07-dossier')
                        if await pg.locator('.dossier .pill:has-text("Télémétrie")').count():
                            await pg.click('.dossier .pill:has-text("Télémétrie")'); await pg.wait_for_timeout(300)
                            await shot('07b-dossier-telemetry')
                    await pg.locator('.dossier .who-b').first.click()
                    if await pg.locator('.dossier .pen-b').count():
                        await pg.locator('.dossier .pen-b').first.click()
                    if not got_inc: await shot('08-dossier-decide')
                    await pg.locator('.dossier .decide button.btn-primary').click()
                    got_inc = True
                    await pg.wait_for_timeout(200)
                    if await pg.locator('.dossier').count() and not await pg.locator('.dossier .decide').count():
                        await pg.click('.dossier button:has-text("Fermer")')
            if await pg.locator('.toast button:has-text("Ouvrir le dossier")').count():
                await pg.click('.toast button:has-text("Ouvrir le dossier")')
            if got_inc and not got_crash and i % 8 == 0:
                await pg.evaluate("(() => { const s = window.__session; const car = s.order().find(c => c.status === 'run'); s.crash(car); })()")
            if await pg.locator('.slowed button').count(): await pg.click('.slowed button')
            if await pg.locator('.reco button:has-text("Déclencher")').count(): await pg.click('.reco button:has-text("Déclencher")')
            if await pg.locator('.nbtn.g:enabled').count() and await pg.evaluate("window.__session.interventions().length === 0 && window.__session.flag !== 'green'"):
                await pg.click('.nbtn.g')
            if await pg.locator('button.sp.on').count() == 0: await pg.click('button.sp:has-text("x64")')
            if i % 20 == 0: print(i, 'inc', got_inc, 'crash', got_crash, 'dossier', await pg.locator('.dossier').count(), await pg.evaluate("[window.__session.flag, window.__session.interventions().length, window.__session.pendingIncidents().length, window.__session.currentLap()].join(' ')"))
            if got_inc and got_crash and i > 40:
                if await pg.locator('.dossier').count(): await pg.click('.dossier button:has-text("Fermer")')
                await shot('98-before-sim')
                await pg.click('text=Simuler la fin'); break
        await pg.click('button.sp:has-text("x1")') if await pg.locator('.dossier').count() == 0 and not await pg.locator('.modal').count() else None
        await pg.wait_for_selector('text=Rapport des commissaires', timeout=30000)
        await pg.wait_for_timeout(400)
        await shot('11-report')
        print('incident jugé :', got_inc, '| accident :', got_crash)
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

async def safe():
    try:
        await main()
    except Exception as e:
        print('ÉCHEC :', str(e)[:300])

asyncio.run(safe())
