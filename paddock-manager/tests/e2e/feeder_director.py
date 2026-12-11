# Mode Directeur avec F2 / F3 : programme des courses support, week-end en parallèle, séance F3 dirigée, adjoint.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-feeder-dir'
os.makedirs(OUT, exist_ok=True)

PG = {}
async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await (await b.new_context(viewport={'width': 1536, 'height': 960}, locale='fr-FR')).new_page()
        PG['pg'] = pg
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        shot = lambda n, full=False: pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
        await pg.goto(URL + '?debug')
        await pg.click('text=Directeur de course')
        await pg.click('button.year:has-text("2026")'); await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")'); await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max'); await pg.fill('input[autocomplete="family-name"]', 'Support')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_selector('text=Aller au week-end')
        await pg.wait_for_timeout(400)
        await shot('01-hub')
        assert await pg.locator('text=Valider le programme F2 / F3').count(), 'tâche programme F2/F3 absente'
        # programme F2 / F3 de la saison (avant la première manche)
        await pg.click('nav.side button:has-text("Calendrier")'); await pg.wait_for_timeout(400)
        await shot('02-calendar', True)
        f3_on = pg.locator('.sup .tg.on:has-text("F3")')
        n_before = await f3_on.count()
        await f3_on.last.click(); await pg.wait_for_timeout(200)
        assert await pg.locator('.sup .tg.on:has-text("F3")').count() == n_before - 1, 'bascule F3 sans effet'
        # limite : impossible de dépasser le maximum de la F3
        for i in range(await pg.locator('.sup .tg:not(.on):has-text("F3")').count()):
            await pg.locator('.sup .tg:not(.on):has-text("F3")').first.click(); await pg.wait_for_timeout(60)
        await shot('03-calendar-max', True)
        n_f3 = await pg.locator('.sup .tg.on:has-text("F3")').count()
        assert n_f3 <= 10, f'F3 au-delà de la limite : {n_f3}'
        await pg.click('.sup button:has-text("Proposer")'); await pg.wait_for_timeout(200)
        await pg.click('button:has-text("Valider le programme")'); await pg.wait_for_timeout(400)
        await shot('04-calendar-validated', True)
        await pg.click('nav.side button:has-text("Classements")'); await pg.wait_for_timeout(300)
        await pg.click('button.pill.ser:has-text("F2")'); await pg.wait_for_timeout(200)
        await shot('05-standings-f2')
        await pg.click('nav.side button:has-text("Accueil")'); await pg.wait_for_timeout(200)
        # premier week-end
        await pg.click('text=Aller au week-end'); await pg.wait_for_timeout(500)
        await shot('06-weekend', True)
        assert await pg.locator('text=Vendredi').count(), 'programme par jour absent'
        # F3 essais : confiés à l'adjoint ; F2 : délégation automatique
        await pg.click('li.next button:has-text("Confier à l’adjoint")'); await pg.wait_for_timeout(600)
        await pg.locator('.deleg label:has-text("F2")').click(); await pg.wait_for_timeout(1500)
        await shot('07-weekend-delegated', True)
        # EL1 F1 simulée
        for _ in range(2):
            nxt = pg.locator('li.next')
            txt = await nxt.inner_text()
            if 'F1' in txt and 'Simuler' in txt:
                await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(800)
                if await pg.locator('.sv').count():
                    await pg.click('text=Simuler la fin'); await pg.click('text=Continuer'); await pg.wait_for_timeout(400)
        # qualifs F3 dirigées en direct
        nxt = pg.locator('li.next')
        txt = await nxt.inner_text()
        print('prochaine séance :', txt.replace('\n', ' | ')[:120])
        if 'Diriger' in txt:
            await pg.click('li.next button:has-text("Diriger")'); await pg.wait_for_selector('.sv')
            await pg.click('button.sp:has-text("x16")'); await pg.wait_for_timeout(5000)
            await shot('08-f3-quali-live')
            await pg.click('text=Simuler la fin'); await pg.wait_for_selector('text=Continuer')
            await shot('09-f3-quali-end')
            await pg.click('text=Continuer'); await pg.wait_for_timeout(400)
        # le reste : jouer la course sprint F3 en direct (décisions), puis tout simuler
        nxt = pg.locator('li.next'); txt = await nxt.inner_text()
        if 'Diriger' in txt:
            await pg.click('li.next button:has-text("Diriger")'); await pg.wait_for_selector('.sv')
            await pg.wait_for_timeout(800)
            if await pg.locator('button:has-text("Départ arrêté")').count():
                await pg.click('button:has-text("Départ arrêté")')
            await pg.click('button.sp:has-text("x64")')
            decided = 0
            for i in range(40):
                await pg.wait_for_timeout(800)
                if await pg.locator('text=terminée').count(): break
                if await pg.locator('button:has-text("Valider")').count():
                    if decided == 0: await shot('10-f3-incident')
                    await pg.click('button:has-text("Valider")'); decided += 1
                if await pg.locator('.reco button:has-text("Déclencher")').count():
                    await pg.click('.reco button:has-text("Déclencher")')
                if i == 5: await shot('11-f3-sprint-live')
            if not await pg.locator('text=terminée').count(): await pg.click('text=Simuler la fin')
            await pg.wait_for_selector('text=Continuer'); await pg.click('text=Continuer'); await pg.wait_for_timeout(400)
            print('décisions F3 :', decided)
        for _ in range(30):
            nxt = pg.locator('li.next')
            if not await nxt.count(): break
            if await pg.locator('li.next button:has-text("Confier à l’adjoint")').count():
                await pg.click('li.next button:has-text("Confier à l’adjoint")')
            elif await pg.locator('li.next button:has-text("Simuler")').count():
                await pg.click('li.next button:has-text("Simuler")')
            else:
                await pg.wait_for_timeout(500)   # l'adjoint est en train de diriger
                continue
            await pg.wait_for_timeout(900)
            if await pg.locator('.sv').count():
                await pg.click('text=Simuler la fin'); await pg.wait_for_selector('text=Continuer'); await pg.click('text=Continuer'); await pg.wait_for_timeout(400)
        await shot('12-weekend-done', True)
        print('séances restantes :', await pg.locator('li.next').count(), (await pg.locator('li.next').inner_text())[:200] if await pg.locator('li.next').count() else '')
        await pg.click('text=Retour au hub'); await pg.wait_for_timeout(800)
        await pg.click('nav.side button:has-text("Classements")'); await pg.wait_for_timeout(300)
        await pg.click('button.pill.ser:has-text("F3")'); await pg.wait_for_timeout(200)
        await shot('13-standings-f3')
        await pg.click('nav.side button:has-text("Accueil")'); await pg.wait_for_timeout(300)
        await shot('14-hub-after')
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

async def safe():
    try:
        await main()
    except Exception as e:
        print('ÉCHEC :', str(e)[:500])
        try:
            await PG['pg'].screenshot(path=f'{OUT}/zz-fail.png')
        except Exception:
            pass

asyncio.run(safe())
