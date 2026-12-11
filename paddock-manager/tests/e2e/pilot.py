# Mode Pilote : création (F1, Williams), hub (accueil, équipe et votes, pilote, carrière, FIA),
# week-end en direct : essais (sorties, réglages), qualifs (trafic, dernier tour), course (départ, duels, arrêts…).
import asyncio, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/pm-pilot'
SERIES = sys.argv[3] if len(sys.argv) > 3 else 'F1'
os.makedirs(OUT, exist_ok=True)

GET = "(() => { let c; window.__pm.career.subscribe((v) => (c = v))(); return c; })()"

async def answer_moments(pg, shot, seconds, tag, seen, send=False):
    """répond aux moments clés pendant `seconds` secondes (choix varié), capture le premier de chaque type ;
    en qualifs (send=True), renvoie la voiture en piste dès qu'elle est au garage"""
    t0 = asyncio.get_event_loop().time()
    n = 0
    while asyncio.get_event_loop().time() - t0 < seconds:
        if send and not await pg.locator('.mocard').count():
            b = pg.locator('.dp button:has-text("Envoyer en piste")')
            if await b.count() and await b.is_enabled(): await b.click()
        if await pg.locator('.mocard').count():
            kind = await pg.evaluate("window.__session?.moment?.kind ?? ''")
            if kind and kind not in seen:
                seen.add(kind)
                await shot(f'{tag}-moment-{kind}')
            btns = pg.locator('.mocard button.choice')
            k = await btns.count()
            await btns.nth(n % max(1, k)).click()
            n += 1
            await pg.wait_for_timeout(250)
        else:
            if await pg.locator('.modal .endcard').count():
                break
            await pg.wait_for_timeout(300)
    return n

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await (await b.new_context(viewport={'width': 1536, 'height': 960}, locale='fr-FR')).new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and 'favicon' not in m.text else None)
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        shot = lambda n, full=False: pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
        await pg.goto(URL + '?debug')
        await pg.wait_for_selector('button.mode')
        await shot('00-menu')
        await pg.click('button.mode:has-text("Débute en F3")')
        await pg.click('button.year:has-text("2026")'); await pg.click('text=Suivant')
        await pg.wait_for_timeout(300)
        await pg.click(f'button.ser:has-text("{SERIES}")'); await pg.wait_for_timeout(300)
        if SERIES == 'F1':
            await pg.click('button.teamc:has-text("Williams")')
        else:
            await pg.locator('button.teamc').nth(4).click()
        await pg.wait_for_timeout(200)
        await shot('01-seat')
        await pg.click('text=Suivant')
        await pg.click('button.diff:has-text("Moyen")'); await pg.click('text=Suivant')
        await pg.fill('input[autocomplete="given-name"]', 'Léa'); await pg.fill('input[autocomplete="family-name"]', 'Volant')
        await pg.click('button.bg:has-text("Combattant")'); await pg.wait_for_timeout(150)
        await shot('02-driver')
        await pg.click('text=Monter dans la voiture')
        await pg.wait_for_timeout(900)
        await shot('03-home', True)
        mode = await pg.evaluate(GET + ".mode")
        assert mode == 'pilot', f'mode inattendu : {mode}'
        # semaine : journée à l'usine
        await pg.click('button.act:has-text("usine")'); await pg.wait_for_timeout(150)
        # équipe : vote des consignes, convaincre, trancher
        await pg.click('nav.side >> text=Équipe'); await pg.wait_for_timeout(400)
        await shot('04-team', True)
        if await pg.locator('.vote').count():
            await pg.locator('.vote .opt button').last.click(); await pg.wait_for_timeout(200)
            conv = pg.locator('.vote button:has-text("Convaincre")')
            if await conv.count(): await conv.first.click(); await pg.wait_for_timeout(300)
            await shot('05-vote')
            await pg.click('.vote button:has-text("Trancher")'); await pg.wait_for_timeout(300)
        await pg.click('nav.side >> text=Pilote'); await pg.wait_for_timeout(300); await shot('06-profile', True)
        await pg.click('nav.side >> text=Carrière'); await pg.wait_for_timeout(300); await shot('07-market', True)
        await pg.click('nav.side >> text=FIA'); await pg.wait_for_timeout(300); await shot('08-fia', True)
        await pg.click('nav.side >> text=Classements'); await pg.wait_for_timeout(300); await shot('09-standings')
        await pg.click('nav.side >> text=Accueil')
        # week-end
        await pg.click('text=Aller au week-end'); await pg.wait_for_timeout(600)
        await shot('10-weekend', True)
        seen = set()
        # essais 1 en direct : une sortie, retour pilote, réglages
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ps'); await pg.wait_for_timeout(1200)
        await pg.click('.dp button:has-text("Envoyer en piste")'); await pg.click('button.sp:has-text("x64")'); await pg.wait_for_timeout(6000)
        await shot('11-practice')
        await pg.click('.dp button:has-text("Réglages")'); await pg.wait_for_timeout(300)
        await shot('12-setup')
        cen = pg.locator('.setup button:has-text("Placer au centre")')
        if await cen.count() and await cen.is_enabled(): await cen.click(); await pg.wait_for_timeout(150)
        await pg.click('.setup button:has-text("Fermer")'); await pg.wait_for_timeout(200)
        await pg.click('text=Simuler la fin'); await pg.wait_for_selector('.modal .endcard', timeout=60000)
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(500)
        # essais suivants simulés, jusqu'aux qualifs
        for _ in range(4):
            nxt = pg.locator('li.next')
            if await nxt.locator('text=Qualifications').count() or await nxt.locator('text=Course').count(): break
            await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(900)
        # qualifs en direct : deux sorties par partie, moments de trafic et de dernier tour
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ps'); await pg.wait_for_timeout(1000)
        await pg.click('button.sp:has-text("x16")')
        await answer_moments(pg, shot, 75, 'q', seen, send=True)
        await shot('13-quali')
        if not await pg.locator('.modal .endcard').count():
            await pg.click('text=Simuler la fin'); await pg.wait_for_selector('.modal .endcard', timeout=60000)
        await shot('14-quali-end')
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(600)
        # course en direct
        await pg.click('li.next button:has-text("Jouer")'); await pg.wait_for_selector('.ps'); await pg.wait_for_timeout(1500)
        await shot('15-grid')
        await pg.click('button:has-text("Valider et lancer")')
        await pg.wait_for_timeout(500)
        if await pg.locator('button.sp:has-text("x16")').count(): await pg.click('button.sp:has-text("x16")')
        try:
            await pg.wait_for_selector('.mocard', timeout=90000)
            await shot('16-start-moment')
            await pg.click('.mocard button.choice:has-text("attaque")'); await pg.wait_for_timeout(2500)
        except Exception:
            # piste détrempée : départ lancé derrière la voiture de sécurité, pas de choix de départ
            print('départ sans feux (voiture de sécurité)')
        await pg.click('button.sp:has-text("x16")')
        n = await answer_moments(pg, shot, 70, 'r', seen)
        await shot('17-race')
        await pg.click('.tabs button:has-text("Voiture")') if await pg.locator('.tabs button:has-text("Voiture")').is_visible() else None
        if not await pg.locator('.modal .endcard').count():
            await pg.click('text=Simuler la fin'); await pg.wait_for_selector('.modal .endcard', timeout=90000)
        await shot('18-race-end')
        await pg.click('.modal button:has-text("Continuer")'); await pg.wait_for_timeout(800)
        # F2 / F3 : il reste la course principale → simulée
        for _ in range(4):
            if await pg.locator('button:has-text("Retour au hub")').count(): break
            await pg.click('li.next button:has-text("Simuler")'); await pg.wait_for_timeout(2500)
        await shot('19-weekend-done', True)
        # diagnostic : la dernière séance simulée, vue de la voiture du joueur
        diag = await pg.evaluate('''(() => { const s = window.__lastSim; let c; window.__pm.career.subscribe((v) => (c = v))(); if (!s) return null;
          const pid = c.pilot.driverId; const car = s.carOf(pid); const lead = s.order()[0];
          return { kind: s.cfg.kind, series: s.cfg.series, lap: car.lap, leadLap: lead.lap, status: car.status, grid: car.gridPos + 1, stops: car.stops, tyre: car.tyre, wear: Math.round(car.wear * 10) / 10,
            perf: car.perfOffset, managed: car.managed, pen: car.penaltyTime, feed: s.feed.filter((f) => JSON.stringify(f.params || {}).includes(car.code)).map((f) => f.key + ' ' + JSON.stringify(f.params)).slice(0, 12),
            incs: s.incidents.filter((i) => i.a === pid || i.b === pid).map((i) => i.type + '/' + (i.decision ? i.decision.penalty : '-')) }; })()''')
        print('dernière simulation :', diag)
        await pg.click('button:has-text("Retour au hub")'); await pg.wait_for_timeout(1500)
        await shot('20-home-after', True)
        await pg.click('nav.side >> text=Pilote'); await pg.wait_for_timeout(300); await shot('21-profile-after', True)
        st = await pg.evaluate(GET + ".pilot.season")
        print('moments vus :', sorted(seen), '· réponses :', n, '· saison :', st)
        # sauvegarde → menu → continuer : la carrière de pilote revient intacte
        before = await pg.evaluate(GET + ".pilot.xpTotal")
        await pg.click('button:has-text("Sauvegarder")'); await pg.wait_for_timeout(500)
        await pg.click('button:has-text("Quitter")'); await pg.wait_for_selector('button.mode')
        await pg.click('button:has-text("Continuer")'); await pg.wait_for_timeout(1500)
        mode2 = await pg.evaluate(GET + ".mode"); after = await pg.evaluate(GET + ".pilot.xpTotal")
        assert mode2 == 'pilot' and after == before, f'rechargement : {mode2} {before} → {after}'
        await shot('22-reloaded')
        print('rechargement OK')
        await b.close()
    print('\n'.join(errors) if errors else 'AUCUNE ERREUR JS')

asyncio.run(main())
