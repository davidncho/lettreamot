"""Test de bout en bout de Mot à Mot : sessions de navigateur indépendantes (ordinateur, téléphone émulé, 3e joueur).
Serveur lancé avec :  MOTAMOT_TEST=1 DUREE_TOUR=8000 PORT=8096 node server.js
Puis :                 python3 tests/e2e.py http://localhost:8096
DUREE_TOUR raccourcit le chronomètre (30 s en vrai) pour tester l'expiration sans attendre."""
import sys, time, json, os, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8096'
OUT = os.path.join(os.path.dirname(__file__), 'captures'); os.makedirs(OUT, exist_ok=True)
res = []
def ok(n, c, d=''):
    res.append((n, bool(c), str(d))); print(('OK    ' if c else 'ÉCHEC ') + n + (f'  [{d}]' if d != '' else ''), flush=True); return c
def forcer(code, **kw):
    with urllib.request.urlopen(BASE + '/api/test/forcer?' + urllib.parse.urlencode({'code': code, **kw})) as r: return json.loads(r.read())
def attendre(f, t=10, pas=.05):
    t0 = time.time()
    while time.time() - t0 < t:
        try: v = f()
        except Exception: v = None
        if v: return v
        time.sleep(pas)
    return None
def S(pg): return pg.evaluate('() => window.__mam.s')
def P(pg): return S(pg)['partie']
def ids(pg): return {j['pseudo']: j['id'] for j in S(pg)['joueurs']}
def cases(pg, sel='#motCache'): return pg.evaluate(f'() => [...document.querySelectorAll("{sel} .case")].map(c => c.textContent || "_").join(" ")')
def msg(pg): return pg.inner_text('#message').replace('\n', ' ')
def actif(pg):
    s = S(pg); a = s['partie']['joueurActif']; return next((j['pseudo'] for j in s['joueurs'] if j['id'] == a), None)
def vies(pg): i = {v: k for k, v in ids(pg).items()}; return {i[k]: v for k, v in P(pg)['vies'].items()}
def score(pg, qui):  # score affiché = manches terminées + points de lettres de la manche en cours
    s = S(pg); j = next(x for x in s['joueurs'] if x['pseudo'] == qui); g = s['partie']['gains'].get(j['id'], 0) if s['etat'] == 'jeu' else 0
    return j['score'] + g
def change(pg, n0, etat0='jeu'): return attendre(lambda: (lambda s: s['etat'] != etat0 or s['partie']['numero'] != n0)(S(pg)))
def act(pg, qui, t, v, obs):
    """action brute (rapide) envoyée par le joueur actif, attendue sur l'écran d'un autre joueur"""
    attendre(lambda: actif(pg) == qui and actif(obs) == qui)
    n0 = P(obs)['numero']; cle = 'lettre' if t == 'lettre' else 'mot'
    pg.evaluate('([t, c, v, n]) => window.__mam.ws.send(JSON.stringify({t, [c]: v, numero: n}))', [t, cle, v, n0])
    change(obs, n0); time.sleep(.08)

with sync_playwright() as p:
    exe = '/usr/bin/google-chrome'
    nav = [p.chromium.launch(executable_path=exe, args=['--no-sandbox']) for _ in range(3)]
    A = nav[0].new_context(viewport={'width': 1280, 'height': 860}, locale='fr-FR').new_page()
    B = nav[1].new_context(**p.devices['Pixel 7'], locale='fr-FR').new_page()
    C = nav[2].new_context(viewport={'width': 900, 'height': 860}, locale='fr-FR').new_page()
    errs, trames = [], {'A': [], 'B': [], 'C': []}
    for pg, n in ((A, 'A'), (B, 'B'), (C, 'C')):
        pg.on('pageerror', lambda e, n=n: errs.append(f'{n}: {e}'))
        pg.on('websocket', lambda ws, n=n: ws.on('framereceived', lambda f, n=n: trames[n].append(f if isinstance(f, str) else str(f))))
    def recu(n, texte): return any(texte in f for f in trames[n])

    # ================= Salon =================
    A.goto(BASE); A.fill('#pseudoAccueil', 'Aïcha'); A.click('text=Créer un salon')
    A.wait_for_selector('#salon:not(.cache)'); A.wait_for_function("document.getElementById('lienInvitation').value.includes('?salon=')")
    lien = A.input_value('#lienInvitation'); code = lien.split('=')[-1]
    ok('« Créer un salon » donne un lien d’invitation', '?salon=' in lien, lien)
    B.goto(lien); B.wait_for_selector('#formRejoindre:not(.cache)')
    B.fill('#pseudoRejoindre', 'David'); B.tap('#btnRejoindre'); B.wait_for_selector('#salon:not(.cache)')
    ok('David rejoint par le lien, sans compte', attendre(lambda: '2/8' in A.inner_text('#nbJoueurs')))
    ok('Organisateur : « Tous les thèmes » et « Tous les niveaux »', 'Tous les thèmes' in A.inner_text('#selTheme') and 'Tous les niveaux' in A.inner_text('#selDiff') and not B.is_visible('#selTheme'))
    A.screenshot(path=f'{OUT}/01_salon.png')

    # ================= PARTIE 1 : les trois scénarios BANANE =================
    forcer(code, mots='BANANE,BANANE,BANANE', ordre='Aïcha,David')
    A.click('#btnLancer'); A.wait_for_selector('#jeu:not(.cache)'); B.wait_for_selector('#jeu:not(.cache)')
    ok('« Manche 1 sur 3 » affiché', A.inner_text('#infoManche') == 'Manche 1 sur 3' == B.inner_text('#infoManche'))
    ok('Plateau identique : catégorie + 6 cases', 'Cuisine · 6 lettres' == A.inner_text('#infoCategorie') == B.inner_text('#infoCategorie') and cases(A) == cases(B) == '_ _ _ _ _ _', A.inner_text('#infoCategorie'))
    ok('7 vies chacun, scores à 0, ordre visible', vies(A) == {'Aïcha': 7, 'David': 7} and '♥ 7' in B.inner_text('#ordre') and '0 pt' in B.inner_text('#ordre'), B.inner_text('#ordre').replace('\n', ' '))
    t1 = B.inner_text('#chronoTexte'); time.sleep(1.1); t2 = B.inner_text('#chronoTexte')
    ok('Chronomètre visible par tout le salon et qui défile', t1.endswith(' s') and int(t2[:-2]) < int(t1[:-2]), f'{t1} → {t2}')
    ok('Prochain joueur annoncé (« Tu joues ensuite »)', 'Aïcha réfléchit… Tu joues ensuite.' in msg(B), msg(B))
    vis = B.evaluate('() => ["motCache","chronoTexte","ordre","clavier","btnTenter"].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })')
    ok('Téléphone : mot, chrono, vies/scores, clavier et bouton visibles sans défiler', all(vis), vis)
    B.screenshot(path=f'{OUT}/02_debut_mobile.png')

    n0 = P(A)['numero']; A.dblclick('#clavier button[data-l="B"]'); change(B, n0); time.sleep(.2)
    ok('Double clic sur B : une seule action, +1 point', len(P(A)['essayees']) == 1 and score(A, 'Aïcha') == 1 and cases(B) == 'B _ _ _ _ _', cases(B))
    ok('Lettre juste → la main passe quand même à David', actif(A) == 'David')
    n0 = P(B)['numero']; B.tap('#clavier button[data-l="A"]'); change(A, n0); time.sleep(.2)
    ok('A révèle ses 2 cases : B A _ A _ _ et +2 points', cases(A) == 'B A _ A _ _' and score(A, 'David') == 2, cases(A))
    B.reload(); B.wait_for_selector('#jeu:not(.cache)'); time.sleep(.3)
    ra, rb = A.evaluate('() => { const s = window.__mam.s; return s.partie.resteTour - (Date.now() - s.recu); }'), B.evaluate('() => { const s = window.__mam.s; return s.partie.resteTour - (Date.now() - s.recu); }')
    ok('Actualisation : identité, score, vies et temps réellement restant retrouvés', S(B)['vous'] == ids(A)['David'] and score(B, 'David') == 2 and vies(B)['David'] == 7 and abs(ra - rb) < 800 and cases(B) == 'B A _ A _ _', f'temps A={ra:.0f} ms, B={rb:.0f} ms')
    ok('Bouton « Tenter le mot · 12 pts » (N et E restent cachés)', A.inner_text('#btnTenter') == 'Tenter le mot · 12 pts')
    ok('Le mot secret n’est jamais envoyé pendant la manche', not recu('A', 'BANANE') and not recu('B', 'BANANE'))
    # Scénario 1 : Aïcha saisit BANANE → snipe 12 points
    A.click('#btnTenter'); A.keyboard.type('BANANA'); A.keyboard.press('Backspace'); A.keyboard.type('E')
    ok('Saisie privée corrigeable, lettres révélées visibles pendant la saisie', A.evaluate('() => window.__mam.saisie') == 'BANANE' and A.is_visible('#motCache') and not recu('B', 'BANANA'))
    A.screenshot(path=f'{OUT}/03_saisie.png'); A.click('#btnValider')
    A.wait_for_selector('#fin:not(.cache)'); B.wait_for_selector('#fin:not(.cache)')
    h = P(A)['resultat']
    ok('SCÉNARIO 1 — Aïcha snipe BANANE sur B A _ A _ _ : +12', h['mode'] == 'snipe' and h['gain'] == 12 and '+12' in B.inner_text('#finTitre'), B.inner_text('#finTitre').replace('\n', ' '))
    l = {x['id']: x for x in h['lignes']}; I = ids(A)
    ok('Bilan de manche : lettres / victoire / manche / cumul', (l[I['Aïcha']]['lettres'], l[I['Aïcha']]['victoire'], l[I['Aïcha']]['total'], l[I['Aïcha']]['cumul']) == (1, 12, 13, 13) and (l[I['David']]['lettres'], l[I['David']]['total']) == (2, 2), B.inner_text('#finScores').replace('\n', ' | ').replace('\t', ' '))
    ok('Mot et définition dévoilés en fin de manche', cases(B, '#finMot') == 'B A N A N E' and 'Fruit' in B.inner_text('#finDefinition') or len(B.inner_text('#finDefinition')) > 10, B.inner_text('#finDefinition'))
    A.screenshot(path=f'{OUT}/04_fin_manche1.png'); B.screenshot(path=f'{OUT}/05_fin_manche1_mobile.png')

    # Manche 2 : David commence. Snipe raté, puis scénario 2 (N par Aïcha, E par David)
    A.click('#btnSuivante'); attendre(lambda: P(B)['manche'] == 2 and S(B)['etat'] == 'jeu' and P(A)['manche'] == 2)
    ok('Manche 2 sur 3 : le joueur suivant (David) commence, vies remises à 7', actif(A) == 'David' and B.inner_text('#infoManche') == 'Manche 2 sur 3' and vies(A) == {'Aïcha': 7, 'David': 7})
    act(B, 'David', 'lettre', 'B', A); act(A, 'Aïcha', 'lettre', 'A', B)
    n0 = P(A)['numero']; B.tap('#btnTenter')
    for x in 'BANANA': B.tap(f'#clavierTentative button[data-l="{x}"]')
    B.tap('#btnValider'); change(A, n0); time.sleep(.2)
    ok('Snipe raté : −1 vie, aucun point, la main passe', vies(A)['David'] == 6 and score(A, 'David') == 1 + 2 and actif(A) == 'Aïcha' and 'raté (−1 vie)' in msg(A), msg(A))
    ok('Proposition fausse jamais transmise à l’adversaire', not recu('A', 'BANANA'))
    act(A, 'Aïcha', 'lettre', 'N', B); time.sleep(.2)
    ok('SCÉNARIO 2 — Aïcha choisit N : 2 cases, +2, David voit B A N A N _', cases(B) == 'B A N A N _' and P(B)['gains'][I['Aïcha']] == 4 and actif(B) == 'David', cases(B))
    ok('Une seule lettre distincte restante → « Compléter le mot · 9 pts »', B.inner_text('#btnTenter') == 'Compléter le mot · 9 pts', B.inner_text('#btnTenter'))
    B.screenshot(path=f'{OUT}/06_completer_mobile.png')
    B.tap('#clavier button[data-l="E"]'); A.wait_for_selector('#fin:not(.cache)')
    h = P(A)['resultat']; l = {x['id']: x for x in h['lignes']}
    ok('SCÉNARIO 2 — David choisit E : exactement 9 points au total', h['mode'] == 'lettre' and h['gain'] == 9 and l[I['David']]['victoire'] == 9 and l[I['David']]['total'] == 1 + 9, f"David manche={l[I['David']]['total']} (1 lettre + 9)")

    # Manche 3 : Aïcha commence. Scénario 3 (E par Aïcha, David saisit BANANE)
    A.click('#btnSuivante'); attendre(lambda: P(B)['manche'] == 3 and S(B)['etat'] == 'jeu')
    ok('Manche 3 sur 3 : Aïcha recommence', attendre(lambda: actif(B) == 'Aïcha' and A.inner_text('#infoManche') == 'Manche 3 sur 3', 3))
    act(A, 'Aïcha', 'lettre', 'B', B); act(B, 'David', 'lettre', 'A', A); act(A, 'Aïcha', 'lettre', 'E', B); time.sleep(.2)
    ok('SCÉNARIO 3 — Aïcha choisit E : +1, David voit B A _ A _ E', cases(B) == 'B A _ A _ E' and P(B)['gains'][I['Aïcha']] == 2, cases(B))
    ok('Deux cases cachées mais une seule lettre (N) → « Compléter le mot · 9 pts »', B.inner_text('#btnTenter') == 'Compléter le mot · 9 pts')
    B.tap('#btnTenter')
    for x in 'BANANE': B.tap(f'#clavierTentative button[data-l="{x}"]')
    B.tap('#btnValider'); A.wait_for_selector('#fin:not(.cache)'); B.wait_for_selector('#fin:not(.cache)')
    h = P(A)['resultat']
    ok('SCÉNARIO 3 — David saisit BANANE : exactement 9 points', h['mode'] == 'complete' and h['gain'] == 9)
    F = P(A)['final']; cl = {c['id']: c for c in F['classement']}
    ok('Classement final : somme des 3 manches (Aïcha 13+4+2=19, David 2+10+11=23)', cl[I['Aïcha']]['manches'] == [13, 4, 2] and cl[I['Aïcha']]['total'] == 19 and cl[I['David']]['manches'] == [2, 10, 11] and cl[I['David']]['total'] == 23)
    ok('Meilleur total → David remporte la partie', F['gagnants'] == [I['David']] and 'Tu remportes la partie' in B.inner_text('#finTitre') and 'David remporte la partie' in A.inner_text('#finTitre'))
    A.screenshot(path=f'{OUT}/07_classement_final.png'); B.screenshot(path=f'{OUT}/08_classement_final_mobile.png')

    # ================= PARTIE 2 : revanche, chronomètre, vies, éliminations =================
    forcer(code, mots='BANANE,CROCODILE,ECUREUIL', ordre='Aïcha,David')
    B.tap('#btnSuivante'); attendre(lambda: S(A)['etat'] == 'jeu' and P(A)['manche'] == 1)
    ok('Revanche : même salon, nouvelle partie, scores remis à zéro', S(A)['code'] == code and score(A, 'Aïcha') == 0 and score(A, 'David') == 0 and A.inner_text('#infoManche') == 'Manche 1 sur 3')

    act(A, 'Aïcha', 'lettre', 'Z', B)
    ok('Lettre absente : −1 vie', vies(B)['Aïcha'] == 6 and 'absente (−1 vie)' in msg(B), msg(B))
    # David ouvre sa saisie, tape BANANE mais laisse le temps s'écouler
    attendre(lambda: actif(B) == 'David'); n_david = P(B)['numero']
    B.tap('#btnTenter')
    for x in 'BANANE': B.tap(f'#clavierTentative button[data-l="{x}"]')
    attendre(lambda: P(A)['numero'] != n_david, 14)
    ok('Chrono écoulé : tour passé sans perte de vie ni de points', vies(A)['David'] == 7 and score(A, 'David') == 0 and actif(A) == 'Aïcha' and 'Temps écoulé pour David' in msg(A), msg(A))
    B.evaluate(f"() => window.__mam.ws.send(JSON.stringify({{t:'tenter', mot:'BANANE', numero:{n_david}}}))"); time.sleep(.4)
    ok('Saisie validée après l’expiration : ignorée', S(A)['etat'] == 'jeu' and actif(A) == 'Aïcha' and not B.is_visible('#zoneTentative'))
    act(A, 'Aïcha', 'lettre', 'Y', B); act(B, 'David', 'lettre', 'Q', A)
    act(A, 'Aïcha', 'lettre', 'X', B); act(B, 'David', 'lettre', 'K', A)
    act(A, 'Aïcha', 'lettre', 'W', B); act(B, 'David', 'lettre', 'J', A)
    act(A, 'Aïcha', 'tenter', 'BANDEAU', B); act(B, 'David', 'lettre', 'H', A)
    act(A, 'Aïcha', 'tenter', 'BALANCE', B)
    ok('4 lettres absentes + 2 snipes ratés → il reste 1 vie', vies(A)['Aïcha'] == 1, vies(A))
    act(B, 'David', 'lettre', 'G', A); attendre(lambda: actif(A) == 'Aïcha')
    ok('Message « Dernière vie — toute erreur t’élimine de la manche. »', A.is_visible('#alerteVie') and 'Dernière vie — toute erreur t’élimine de la manche.' in A.inner_text('#alerteVie') and not B.is_visible('#alerteVie'))
    A.screenshot(path=f'{OUT}/09_derniere_vie.png')
    act(A, 'Aïcha', 'lettre', 'V', B); B.wait_for_selector('#fin:not(.cache)')
    h = P(B)['resultat']; I = ids(A)
    ok('7e erreur en duel → victoire technique, +7 pour l’adversaire', h['mode'] == 'technique' and h['gagnant'] == I['David'] and h['gain'] == 7 and 'David l’emporte par victoire technique' in A.inner_text('#finTitre'), A.inner_text('#finTitre').replace('\n', ' '))
    B.screenshot(path=f'{OUT}/10_victoire_technique_mobile.png')

    # Moussa rejoint entre deux manches : il entre à la manche 2
    C.goto(lien); C.wait_for_selector('#formRejoindre:not(.cache)'); C.fill('#pseudoRejoindre', 'Moussa'); C.click('#btnRejoindre')
    attendre(lambda: len(S(A)['joueurs']) == 3)
    A.click('#btnSuivante'); attendre(lambda: S(C)['etat'] == 'jeu' and P(C)['manche'] == 2)
    ok('Manche 2 à trois joueurs (Moussa ajouté en fin d’ordre), David commence, 7 vies chacun', actif(C) == 'David' and vies(C) == {'Aïcha': 7, 'David': 7, 'Moussa': 7}, P(C)['ordre'])
    # Moussa rate 7 tentatives ; David et Aïcha jouent des lettres puis ratent aussi des mots
    plan = [('lettre', 'C'), ('lettre', 'R'), ('lettre', 'O'), ('lettre', 'D'), ('lettre', 'I'), ('lettre', 'L'), ('tenter', 'CORNICHON'), ('tenter', 'CROCUS'), ('tenter', 'COCORICO'), ('tenter', 'CORDILLE'), ('tenter', 'CROQUETTE'), ('tenter', 'COLOCASE'), ('tenter', 'CODICILLE'), ('tenter', 'CORIDOLE')]
    k = 0
    for tour in range(7):
        act(B, 'David', plan[k][0], plan[k][1], C); k += 1
        if tour == 6: attendre(lambda: actif(C) == 'Moussa'); C.screenshot(path=f'{OUT}/11_moussa_derniere_vie.png')
        act(C, 'Moussa', 'tenter', 'CROCO' + 'ABCDEFG'[tour], A)
        act(A, 'Aïcha', plan[k][0], plan[k][1], C); k += 1
    time.sleep(.3)
    I = ids(A)
    ok('À 3 joueurs : Moussa éliminé, la manche continue sans victoire technique', S(A)['etat'] == 'jeu' and len(P(A)['enLice']) == 2)
    ok('Spectateur : plus de vie, plus d’actions possibles', I['Moussa'] not in P(C)['enLice'] and vies(C)['Moussa'] == 0 and not C.is_visible('#btnTenter') and 'Tu regardes la fin de la manche' in msg(C), msg(C))
    ok('Élimination avec 2 joueurs encore en lice : aucun bonus', S(A)['etat'] == 'jeu' and sorted(P(A)['enLice']) == sorted([I['Aïcha'], I['David']]) and P(A)['gains'][I['David']] == 5 and P(A)['gains'][I['Aïcha']] == 3)
    ok('Même mot, lettres déjà révélées conservées : C R O C O D I L _', cases(C) == 'C R O C O D I L _', cases(C))
    C.screenshot(path=f'{OUT}/12_spectateur.png')
    act(B, 'David', 'lettre', 'E', A); C.wait_for_selector('#fin:not(.cache)')
    h = P(C)['resultat']
    ok('David termine avec la dernière lettre : +9', h['gagnant'] == I['David'] and h['mode'] == 'lettre' and h['gain'] == 9)

    # Manche 3 : Moussa revient avec 7 vies et commence
    A.click('#btnSuivante'); attendre(lambda: S(C)['etat'] == 'jeu' and P(C)['manche'] == 3)
    ok('Retour de l’éliminé : Moussa en lice avec 7 vies à la manche 3', attendre(lambda: P(A)['manche'] == 3 and I['Moussa'] in P(A)['enLice'] and vies(A)['Moussa'] == 7 and C.is_visible('#btnTenter'), 3))
    ok('Manche 3 : Moussa ouvre (ordre conservé, joueur suivant)', actif(A) == 'Moussa')
    n0 = P(A)['numero']; C.click('#clavier button[data-l="E"]'); change(A, n0); time.sleep(.2)
    ok('E révèle É et E : É _ _ _ E _ _ _ (+2)', cases(A) == 'É _ _ _ E _ _ _' == cases(C) and P(A)['gains'][I['Moussa']] == 2, cases(A))
    A.click('#btnTenter'); A.keyboard.type('ecureuil'); A.click('#btnValider')
    A.wait_for_selector('#fin:not(.cache)'); C.wait_for_selector('#fin:not(.cache)')
    h = P(A)['resultat']
    ok('« ecureuil » sans accents ni majuscules accepté pour ÉCUREUIL : snipe +12', h['gagnant'] == I['Aïcha'] and h['mode'] == 'snipe' and h['gain'] == 12 and cases(C, '#finMot') == 'É C U R E U I L')
    F = P(A)['final']; cl = {c['id']: c for c in F['classement']}
    ok('Classement final à trois joueurs (David 7+14+0, Aïcha 0+3+12, Moussa 0+0+2)', [cl[I[x]]['total'] for x in ('David', 'Aïcha', 'Moussa')] == [21, 15, 2], {x: cl[I[x]]['manches'] for x in I})
    ok('Écran final : vainqueur, tableau par manche (– pour la manche manquée de Moussa)', 'David remporte la partie' in C.inner_text('#finTitre') and 'M3' in C.inner_text('#finTete') and cl[I['Moussa']]['manches'] == [None, 0, 2], cl[I['Moussa']]['manches'])
    C.screenshot(path=f'{OUT}/13_final_trois.png')

    ok('Aucune erreur JavaScript', not errs, errs)
    for n in nav: n.close()

nok = sum(1 for r in res if r[1]); print(f'\n{nok}/{len(res)} vérifications réussies')
json.dump([{'test': n, 'ok': c, 'detail': d} for n, c, d in res], open(os.path.join(OUT, 'resultats.json'), 'w'), ensure_ascii=False, indent=1)
sys.exit(0 if nok == len(res) else 1)
