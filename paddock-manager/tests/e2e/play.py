# Partie complète dans Chrome headless (données de test) : capture les erreurs JS et des captures d'écran.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-shots'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='fr-FR')
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('response', lambda r: errors.append(f'HTTP {r.status}: {r.url}') if r.status >= 400 else None)
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text} @ {m.location}') if m.type in ('error', 'warning') else None)
        async def shot(name):
            await pg.screenshot(path=f'{OUT}/{name}.png')
        await pg.goto(URL)
        await pg.wait_for_selector('text=Paddock Manager')
        await shot('01-menu')
        await pg.click('text=Directeur de course')
        await pg.wait_for_selector('text=Ta prise de fonction')
        await pg.click('button.year:has-text("2026")')
        await pg.wait_for_timeout(300)
        await shot('02-year')
        await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")')
        await shot('03-difficulty')
        await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Maxime')
        await pg.fill('input[autocomplete="family-name"]', 'Test')
        await shot('04-character')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_selector('text=Aller au week-end')
        await pg.wait_for_timeout(300)
        await shot('05-hub')
        for sec in ['Mails', 'Calendrier', 'Classements', 'Règlement', 'Plaintes', 'Carrière']:
            await pg.click(f'nav.side button:has-text("{sec}")')
            await pg.wait_for_timeout(250)
            await shot(f'06-hub-{sec}')
        await pg.click('nav.side button:has-text("Accueil")')
        await pg.click('text=Aller au week-end')
        await pg.wait_for_selector('text=Essais libres 1')
        # courses support (F2 / F3) confiées à l'adjoint : ce scénario se concentre sur la F1
        for lab in await pg.locator('.deleg label').all():
            await lab.click(); await pg.wait_for_timeout(1500)
        await shot('07-weekend')
        # EL1, EL2, EL3 simulés
        for _ in range(3):
            await pg.click('li.next button:has-text("Simuler")')
            await pg.wait_for_timeout(1500)
            if await pg.locator('.sv').count():
                # incident grave pendant la simulation : le dossier s'ouvre, on le ferme puis on finit la séance
                if await pg.locator('.dossier button:has-text("Fermer")').count():
                    await pg.locator('.dossier button:has-text("Fermer")').first.click()
                await pg.click('text=Simuler la fin')
                await pg.click('text=Continuer')
                await pg.wait_for_timeout(1500)
        await shot('08-after-fp')
        # qualifs jouées en direct
        await pg.click('li.next button:has-text("Jouer")')
        await pg.wait_for_selector('.sv')
        await pg.click('button.sp:has-text("x16")')
        await pg.wait_for_timeout(5000)
        await shot('09-quali-live')
        await pg.click('text=Simuler la fin')
        await pg.wait_for_selector('text=Continuer')
        await shot('10-quali-end')
        await pg.click('text=Continuer')
        # course jouée en direct
        await pg.click('li.next button:has-text("Jouer")')
        await pg.wait_for_selector('.sv')
        await pg.wait_for_timeout(800)
        if await pg.locator('button:has-text("Lancer le tour de formation")').count():
            await pg.click('button:has-text("Lancer le tour de formation")')
        await pg.click('button.sp:has-text("x64")')
        decided = 0
        for i in range(60):
            await pg.wait_for_timeout(1000)
            if await pg.locator('text=terminée').count():
                break
            # un incident à juger ?
            if await pg.locator('button:has-text("Valider")').count():
                if decided == 0:
                    await pg.click('.pills >> text=Télémétrie')
                    await pg.wait_for_timeout(200)
                    await shot('11-incident')
                await pg.click('button:has-text("Valider")')
                decided += 1
            if await pg.locator('.reco button:has-text("Déclencher")').count():
                await pg.click('.reco button:has-text("Déclencher")')
            if i == 8:
                await shot('12-race-live')
        if not await pg.locator('text=terminée').count():
            await pg.click('text=Simuler la fin')
        await pg.wait_for_selector('text=Continuer')
        await shot('13-race-end')
        await pg.click('text=Continuer')
        await pg.wait_for_selector('text=Résultat de la course')
        await shot('14-result')
        await pg.click('text=Retour au hub')
        await pg.wait_for_selector('text=Aller au week-end')
        await pg.click('nav.side button:has-text("Plaintes")')
        await pg.wait_for_timeout(300)
        await shot('15-complaints')
        await pg.click('nav.side button:has-text("Mails")')
        await pg.wait_for_timeout(300)
        await shot('16-mails-after')
        # vue téléphone
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.wait_for_timeout(300)
        await shot('17-phone-hub')
        await pg.click('nav.bottom button:has-text("Accueil")')
        await pg.click('text=Aller au week-end')
        await pg.click('li.next button:has-text("Jouer")')
        await pg.wait_for_selector('.sv')
        await pg.wait_for_timeout(1500)
        await shot('18-phone-session')
        # options EN
        await pg.set_viewport_size({'width': 1440, 'height': 900})
        print('decisions prises :', decided)
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

asyncio.run(main())
