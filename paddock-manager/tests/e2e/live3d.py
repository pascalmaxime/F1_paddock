# Course jouée en direct avec la vue 3D, replay 3D d'un incident, analyse, intervention sur accident.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-3d'
DIFF = sys.argv[3] if len(sys.argv) > 3 else 'Exploration'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='fr-FR')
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
        for _ in range(4):  # essais + qualifs simulés
            await pg.click('li.next button:has-text("Simuler")')
            await pg.wait_for_timeout(400)
            if await pg.locator('.sv').count():
                await pg.click('text=Simuler la fin'); await pg.click('text=Continuer'); await pg.wait_for_timeout(200)
        await pg.click('li.next button:has-text("Jouer")')
        await pg.wait_for_selector('.sv')
        await pg.wait_for_timeout(2500)
        await shot('01-live-3d-follow')
        await pg.click('.cams button:has-text("TV")')
        await pg.wait_for_timeout(1500)
        await shot('02-live-3d-tv')
        await pg.click('button.sp:has-text("x64")')
        got_incident = got_crash = False
        for i in range(90):
            await pg.wait_for_timeout(700)
            if await pg.locator('text=terminée').count(): break
            slowed = await pg.locator('.slowed').count()
            if not got_incident and await pg.locator('button:has-text("Valider")').count():
                await shot('03-slowed-banner')
                await pg.click('.pills >> text=Replay')
                await pg.wait_for_timeout(300)
                if await pg.locator('button:has-text("Regarder le replay")').count():
                    await pg.click('button:has-text("Regarder le replay")')
                await pg.wait_for_timeout(2200)
                await shot('04-replay-tv')
                await pg.click('.r3d .cams button:has-text("Hélico")'); await pg.wait_for_timeout(1500); await shot('05-replay-heli')
                emb = pg.locator('.r3d .cams button:has-text("Embarquée")').first
                if await emb.count(): await emb.click(); await pg.wait_for_timeout(1500); await shot('06-replay-onboard')
                await pg.locator('.side').screenshot(path=f'{OUT}/07-analysis.png')
                await pg.click('button:has-text("Retour au direct")')
                got_incident = True
            if await pg.locator('button:has-text("Valider")').count():
                try:
                    await pg.locator('button:has-text("Valider")').first.click(timeout=4000)
                except Exception as e:
                    print('CLIC VALIDER IMPOSSIBLE :', str(e).split('Call log')[1][:900] if 'Call log' in str(e) else str(e)[:400])
                    await shot('99-valider-fail')
                    break
            if got_incident and not got_crash and i % 5 == 0 and not await pg.locator('button:has-text("Envoyer les commissaires")').count():
                await pg.evaluate("(() => { const s = window.__session; const car = s.order().find(c => c.status === 'run'); s.crash(car); })()")
                await pg.wait_for_timeout(500)
            if not got_crash and await pg.locator('button:has-text("Envoyer les commissaires")').count():
                await shot('08-crash-intervention')
                if await pg.locator('.reco button:has-text("Déclencher")').count():
                    await pg.click('.reco button:has-text("Déclencher")')
                else:
                    await pg.click('.nbtn:has-text("VSC")')
                await pg.click('button:has-text("Envoyer les commissaires")')
                await pg.wait_for_timeout(600)
                await shot('09-marshals')
                await pg.click('button.sp:has-text("x16")')
                await pg.wait_for_timeout(5000)
                await shot('09b-cleared')
                got_crash = True
            elif await pg.locator('button:has-text("Envoyer les commissaires")').count():
                await pg.click('button:has-text("Envoyer les commissaires")')
            if await pg.locator('.reco button:has-text("Déclencher")').count():
                await pg.click('.reco button:has-text("Déclencher")')
            if slowed and await pg.locator('.slowed button').count():
                await pg.click('.slowed button')
            elif await pg.locator('button.sp.on').count() == 0 or (await pg.locator('button.sp.on').first.inner_text()).strip() in ('▶',):
                await pg.click('button.sp:has-text("x64")')
            if got_incident and got_crash: break
        if await pg.locator('.modal').count():
            await pg.click('text=Continuer')
            print('course terminée avant la fin du test')
        else:
            await pg.click('.viewsw button:has-text("2D")')
        await pg.wait_for_timeout(600)
        await shot('10-live-2d')
        print('incident vu :', got_incident, '| accident géré :', got_crash)
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

asyncio.run(main())
