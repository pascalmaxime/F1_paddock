# Mode Manager : création, hub, développement, essais (réglages), qualifs à élimination, stratégie, course, commissaires.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-mgr'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await (await b.new_context(viewport={'width': 1536, 'height': 960}, locale='fr-FR')).new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        shot = lambda n, full=False: pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
        await pg.goto(URL + '?debug')
        await pg.click('button.mode:has-text("Manager")')
        await pg.click('button.year:has-text("2026")'); await pg.click('text=Suivant')
        await pg.wait_for_timeout(300)
        await pg.click('button.teamc:has-text("McLaren")')
        await shot('01-team')
        await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")'); await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max'); await pg.fill('input[autocomplete="family-name"]', 'Trois')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_timeout(700)
        await shot('02-hub')
        await pg.click('nav.side >> text=Voiture'); await pg.wait_for_timeout(300)
        await pg.click('button.pc:has-text("Fond plat")')
        await pg.click('button:has-text("Lancer le projet")'); await pg.wait_for_timeout(300)
        await shot('03-car')
        await pg.click('nav.side >> text=Finances'); await pg.wait_for_timeout(300); await shot('04-finances')
        await pg.click('nav.side >> text=Pilotes'); await pg.wait_for_timeout(300); await shot('05-drivers')
        await pg.click('nav.side >> text=Commissaires'); await pg.wait_for_timeout(300); await shot('06-stewards')
        await pg.click('nav.side >> text=Accueil')
        await pg.click('text=Aller au week-end'); await pg.wait_for_timeout(400)
        await shot('07-weekend')
        # EL1 en direct : deux sorties
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ms'); await pg.wait_for_timeout(1200)
        btns = pg.locator('.dp button:has-text("Envoyer en piste")')
        for i in range(await btns.count()): await btns.nth(0).click(); await pg.wait_for_timeout(150)
        await pg.click('button.sp:has-text("x64")')
        for _ in range(60):
            await pg.wait_for_timeout(500)
            if await pg.locator('.dp button:has-text("Envoyer en piste")').count() >= 2: break
        await shot('08-fp1')
        await pg.locator('.dp button:has-text("Réglages")').first.click(); await pg.wait_for_timeout(300)
        await shot('09-setup')
        await pg.click('.setup button:has-text("Placer au centre")')
        await pg.locator('.setup .pill').nth(1).click(); await pg.click('.setup button:has-text("Placer au centre")')
        await pg.click('.setup button:has-text("Fermer")')
        await pg.click('text=Simuler la fin')
        await pg.wait_for_selector('.modal .endcard', timeout=60000)
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(400)
        # EL2, EL3 simulées
        for _ in range(2):
            await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(500)
        await shot('10-weekend-setup')
        # qualifs en direct
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ms'); await pg.wait_for_timeout(800)
        await pg.click('button.sp:has-text("x16")')
        await pg.wait_for_timeout(2500)
        btns = pg.locator('.dp button:has-text("Envoyer en piste")')
        for i in range(await btns.count()): await btns.nth(0).click(); await pg.wait_for_timeout(150)
        await pg.click('button.sp:has-text("x64")')
        await pg.wait_for_timeout(6000)
        await shot('11-quali')
        await pg.click('text=Simuler la fin')
        await pg.wait_for_selector('.modal .endcard', timeout=60000)
        await shot('12-quali-end')
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(400)
        # course
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ms'); await pg.wait_for_timeout(1500)
        await shot('13-strategy')
        await pg.click('button:has-text("Valider et lancer")')
        await pg.wait_for_selector('text=C’EST PARTI', timeout=40000)
        await pg.wait_for_timeout(3000)
        await shot('14-race')
        # incident provoqué entre notre voiture et la suivante, pour voir le dossier
        await pg.evaluate("""(() => { const s = window.__session; const o = s.order(); const i = o.findIndex(c => c.managed); const a = o[i + 1] ?? o[i - 1]; s['collision'](a, o[i]); })()""")
        await pg.wait_for_timeout(600)
        if await pg.locator('.toast button:has-text("Voir le dossier")').count():
            await pg.click('.toast button:has-text("Voir le dossier")')
        else:
            await pg.locator('.qitem').first.click()
        await pg.wait_for_timeout(1200)
        await shot('15-stewards-dossier')
        if await pg.locator('.sd button.arg').count():
            await pg.locator('.sd button.arg').first.click(); await pg.wait_for_timeout(300)
            await shot('16-plea-pick')
            await pg.click('.sd button:has-text("Envoyer l’argument")')
        await pg.click('.sd button:has-text("Fermer")')
        await pg.locator('.dp button:has-text("Max")').first.click()
        await pg.locator('.dp button:has-text("Box ce tour")').first.click()
        await pg.click('button.sp:has-text("x16")')
        await pg.wait_for_timeout(4000)
        await shot('17-race-later')
        await pg.click('text=Simuler la fin')
        await pg.wait_for_selector('.modal .endcard', timeout=60000)
        await shot('18-race-end')
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(500)
        await shot('19-weekend-after', True)
        if await pg.locator('button:has-text("Demander une révision")').count():
            await pg.locator('button:has-text("Demander une révision")').first.click(); await pg.wait_for_timeout(300)
            await shot('20-appeal', True)
        await pg.click('text=Retour au hub'); await pg.wait_for_timeout(700)
        await shot('21-hub-after')
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

async def safe():
    try:
        await main()
    except Exception as e:
        print('ÉCHEC :', str(e)[:400])

asyncio.run(safe())
