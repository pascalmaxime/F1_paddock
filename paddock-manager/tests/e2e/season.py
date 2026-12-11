# Saison complète simulée via l'interface → bilan → première saison fictive. Puis sauvegarde / chargement / anglais.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-season'
os.makedirs(OUT, exist_ok=True)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='fr-FR')
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' else None)
        pg.on('response', lambda r: errors.append(f'HTTP {r.status}: {r.url}') if r.status >= 400 else None)
        shot = lambda n: pg.screenshot(path=f'{OUT}/{n}.png')
        await pg.goto(URL)
        await pg.click('text=Directeur de course')
        await pg.click('button.year:has-text("2026")')
        await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Exploration")')
        await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max')
        await pg.fill('input[autocomplete="family-name"]', 'Saison')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_selector('text=Aller au week-end')
        rounds = 0
        for _ in range(40):
            if await pg.locator('text=Bilan de la saison').count() or await pg.locator('h1:has-text("Saison")').count():
                break
            await pg.click('text=Aller au week-end')
            await pg.wait_for_timeout(150)
            if await pg.locator('text=Bilan de la saison').count():
                break
            # courses support : confiées à l'adjoint (le choix reste mémorisé)
            for cb in await pg.locator('.deleg input[type=checkbox]').all():
                if not await cb.is_checked():
                    await cb.click(); await pg.wait_for_timeout(800)
            for _ in range(16):
                if await pg.locator('text=Retour au hub').count():
                    break
                nxt = pg.locator('li.next button:has-text("Simuler")')
                if not await nxt.count():
                    await pg.wait_for_timeout(400)   # l'adjoint dirige une séance support
                    continue
                await nxt.click()
                await pg.wait_for_timeout(250)
                if await pg.locator('.sv').count():
                    if await pg.locator('.dossier button:has-text("Fermer")').count():
                        await pg.locator('.dossier button:has-text("Fermer")').first.click()
                    await pg.click('text=Simuler la fin')
                    await pg.click('text=Continuer')
                    await pg.wait_for_timeout(150)
            await pg.click('text=Retour au hub')
            await pg.wait_for_timeout(250)
            rounds += 1
            # répondre aux mails à choix pour faire vivre le monde
            if await pg.locator('text=Bilan de la saison').count():
                break
        print('manches jouées :', rounds)
        await pg.wait_for_timeout(300)
        await shot('01-season-end')
        nextBtn = pg.locator('button:has-text("Passer à")')
        fiaBtn = pg.locator('button:has-text("Laisser la FIA")')
        if await nextBtn.count():
            await nextBtn.click()
            await pg.wait_for_selector('text=Aller au week-end')
        elif await fiaBtn.count():
            await fiaBtn.click()
            await pg.wait_for_selector('text=Aller au week-end')
        await shot('02-hub-2027')
        for sec in ['Calendrier', 'Classements', 'Règlement', 'Mails']:
            await pg.click(f'nav.side button:has-text("{sec}")')
            await pg.wait_for_timeout(250)
            await shot(f'03-{sec}')
        await pg.click('nav.side button:has-text("Classements")')
        if await pg.locator('button:has-text("Relève")').count():
            await pg.click('button:has-text("Relève")')
            await pg.wait_for_timeout(200)
            await shot('04-juniors')
        # sauvegarde, quitter, continuer
        await pg.click('nav.side button:has-text("Sauvegarder")')
        await pg.wait_for_timeout(300)
        await pg.click('nav.side button:has-text("Quitter")')
        await pg.wait_for_selector('text=Continuer')
        await shot('05-menu-continue')
        await pg.click('text=Charger')
        await pg.wait_for_timeout(300)
        await shot('06-load')
        await pg.click('text=← Retour')
        await pg.click('text=Continuer')
        await pg.wait_for_selector('text=Aller au week-end')
        # anglais
        await pg.click('nav.side button[aria-label="Options"]')
        await pg.click('button:has-text("English")')
        await pg.wait_for_timeout(200)
        await shot('07-options-en')
        await pg.click('text=← Back')
        await pg.wait_for_timeout(300)
        await shot('08-hub-en')
        await pg.click('text=Go to the weekend')
        await pg.click('li.next button:has-text("Play")')
        await pg.wait_for_selector('.sv')
        await pg.click('button.sp:has-text("x64")')
        await pg.wait_for_timeout(4000)
        await shot('09-session-en')
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

asyncio.run(main())
