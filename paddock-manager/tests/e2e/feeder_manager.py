# Mode Manager en F3 : création, atelier, pilotes, marché (candidature, chasseur de têtes, négociation, signature),
# week-end F3 (séances de la série du joueur, le reste en arrière-plan), changement d'écurie et de catégorie.
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-feeder-mgr'
os.makedirs(OUT, exist_ok=True)
PG = {}

GET = "(() => { let c; window.__pm.career.subscribe((v) => (c = v))(); return c; })()"

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await (await b.new_context(viewport={'width': 1536, 'height': 960}, locale='fr-FR')).new_page()
        PG['pg'] = pg
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        shot = lambda n, full=False: pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
        await pg.goto(URL + '?debug')
        await pg.click('button.mode:has-text("Manager")')
        await pg.click('button.year:has-text("2026")'); await pg.click('text=Suivant')
        await pg.wait_for_timeout(300)
        await pg.click('button.ser:has-text("F3")'); await pg.wait_for_timeout(300)
        await shot('01-team-f3')
        await pg.locator('button.teamc').nth(7).click(); await pg.wait_for_timeout(200)
        await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")'); await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Max'); await pg.fill('input[autocomplete="family-name"]', 'Junior')
        await pg.click('text=Prendre mes fonctions')
        await pg.wait_for_timeout(800)
        await shot('02-hub')
        series = await pg.evaluate(GET + ".manager.series")
        assert series == 'f3', f'série inattendue : {series}'
        # atelier
        await pg.click('nav.side >> text=Voiture'); await pg.wait_for_timeout(300)
        await pg.click('button.pc:has-text("Simulateur")')
        await pg.click('button:has-text("Lancer le programme")'); await pg.wait_for_timeout(300)
        await shot('03-workshop')
        await pg.click('nav.side >> text=Pilotes'); await pg.wait_for_timeout(300); await shot('04-drivers')
        await pg.click('nav.side >> text=Finances'); await pg.wait_for_timeout(300); await shot('05-finances')
        # marché : candidature spontanée en F2 et chasseur de têtes
        await pg.click('nav.side >> text=Carrière'); await pg.wait_for_timeout(400)
        await shot('06-market', True)
        await pg.click('.pills button:has-text("F2")'); await pg.wait_for_timeout(200)
        await pg.locator('td.acts button').last.click(); await pg.wait_for_timeout(200)
        await shot('07-apply-form')
        await pg.click('button:has-text("Envoyer la candidature")'); await pg.wait_for_timeout(300)
        await pg.select_option('.hh select', 'best:f2'); await pg.wait_for_timeout(100)
        await pg.click('.hh button:has-text("Engager le chasseur")'); await pg.wait_for_timeout(300)
        await shot('08-market-after', True)
        # week-end : séances de la F3 seulement
        await pg.click('nav.side >> text=Accueil')
        await pg.click('text=Aller au week-end'); await pg.wait_for_timeout(500)
        await shot('09-weekend', True)
        if await pg.locator('text=Pas de course').count():
            await pg.click('button:has-text("Passer au week-end suivant")'); await pg.wait_for_timeout(1500)
        else:
            # essais F3 en direct : sorties avec la seule gomme de la série
            await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ms'); await pg.wait_for_timeout(1200)
            btns = pg.locator('.dp button:has-text("Envoyer en piste")')
            for i in range(await btns.count()): await btns.nth(0).click(); await pg.wait_for_timeout(150)
            await pg.click('button.sp:has-text("x64")'); await pg.wait_for_timeout(4000)
            await shot('10-f3-practice')
            await pg.click('text=Simuler la fin'); await pg.wait_for_selector('.modal .endcard', timeout=60000)
            await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(400)
            await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(800)
            # course sprint F3 en direct : panneau sans hybride, pas d'arrêt
            await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ms'); await pg.wait_for_timeout(1500)
            await shot('11-f3-strategy')
            await pg.click('button:has-text("Valider et lancer")')
            await pg.wait_for_selector('text=C’EST PARTI', timeout=40000); await pg.wait_for_timeout(2500)
            await shot('12-f3-sprint')
            assert await pg.locator('.dp:has-text("Batterie")').count() == 0, 'batterie affichée en F3'
            await pg.click('text=Simuler la fin'); await pg.wait_for_selector('.modal .endcard', timeout=60000)
            await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(400)
            await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(1200)
            await shot('13-weekend-done', True)
            await pg.click('text=Retour au hub'); await pg.wait_for_timeout(1500)
        await shot('14-hub-after')
        # une écurie de F2 limoge son directeur et te propose le poste immédiatement
        await pg.evaluate(GET + """ && (() => {
          const c = """ + GET + """;
          c.manager.cote = 62;
          const f2 = Object.values(c.teams).filter((t) => t.series === 'f2' && t.active).sort((a, b) => a.prestige - b.prestige)[3];
          c.jobs.push({ id: 'e2e', teamId: f2.id, year: c.year, round: c.round, start: 'now', reason: 'sacked', status: 'open' });
          window.__target = f2.id;
        })()""")
        await pg.click('nav.side >> text=Carrière'); await pg.wait_for_timeout(300)
        await pg.click('.pills button:has-text("F2")'); await pg.wait_for_timeout(200)
        target = await pg.evaluate("window.__target")
        name = await pg.evaluate(GET + f".teams['{target}'].name")
        row = pg.locator(f'tr:has-text("{name}")').first
        await row.locator('button').click(); await pg.wait_for_timeout(200)
        await pg.click('button:has-text("Envoyer la candidature")'); await pg.wait_for_timeout(200)
        await pg.evaluate(GET + ".manager.applications.forEach((a) => (a.answerRound = 0))")
        # manche suivante : la réponse tombe
        await pg.click('nav.side >> text=Accueil')
        await pg.click('text=Aller au week-end'); await pg.wait_for_timeout(400)
        if await pg.locator('text=Pas de course').count():
            await pg.click('button:has-text("Passer au week-end suivant")'); await pg.wait_for_timeout(2000)
        else:
            for _ in range(8):
                if not await pg.locator('li.next').count(): break
                await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(900)
            await pg.click('text=Retour au hub'); await pg.wait_for_timeout(2000)
        await pg.click('nav.side >> text=Carrière'); await pg.wait_for_timeout(400)
        await shot('15-offers', True)
        offer = pg.locator(f'.offer:has-text("{name}")').first
        if await offer.count():
            if await offer.locator('button:has-text("Négocier")').count():
                await offer.locator('button:has-text("Négocier")').click(); await pg.wait_for_timeout(200)
                await shot('16-negotiate')
                await offer.locator('button:has-text("Envoyer la contre-proposition")').click(); await pg.wait_for_timeout(400)
                await shot('17-after-counter', True)
            if await offer.locator('button:has-text("Signer")').count():
                await offer.locator('button:has-text("Signer")').first.click(); await pg.wait_for_timeout(800)
            team = await pg.evaluate(GET + ".manager.teamId")
            print('écurie après signature :', team, '(visée :', target, ')')
            await shot('18-signed', True)
            await pg.click('nav.side >> text=Accueil'); await pg.wait_for_timeout(400)
            await shot('19-hub-f2')
        else:
            print('pas d’offre de', name, '— candidatures :', await pg.evaluate(GET + ".manager.applications.map((a) => a.status + ':' + (a.reason || ''))"))
        await pg.click('nav.side >> text=Classements'); await pg.wait_for_timeout(300)
        await shot('20-standings')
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
