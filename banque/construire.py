#!/usr/bin/env python3
"""Construit banque/mots.json à partir des fichiers de thèmes (mot:définition), avec contrôle de chaque entrée.

Une entrée est retenue seulement si :
  - le mot figure tel quel (accents compris, en minuscules) comme entrée du dictionnaire orthographique
    français Hunspell (paquet npm « dictionary-fr ») : cela écarte fautes, noms propres et formes fléchies ;
  - il s'écrit en un seul bloc de 4 à 14 lettres (pas de trait d'union, d'espace, d'apostrophe ni de ligature œ/æ) ;
  - sa forme normalisée (majuscules, sans accents) n'est pas déjà dans la banque ;
  - ce n'est pas un simple féminin ou pluriel d'un mot déjà retenu ;
  - il a une définition.
La difficulté combine la fréquence d'usage (wordfreq, échelle Zipf) et la longueur du mot.
Usage : python3 banque/construire.py [chemin/vers/index.dic]
"""
import json, os, sys, unicodedata, glob
from wordfreq import zipf_frequency
from spylls.hunspell import Dictionary

ICI = os.path.dirname(os.path.abspath(__file__))
DIC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ICI, '..', 'node_modules', 'dictionary-fr', 'index.dic')
THEMES = {
    'animaux': 'Animaux', 'cuisine': 'Cuisine', 'nature': 'Nature', 'metiers': 'Métiers', 'objets': 'Objets',
    'sports': 'Sports', 'arts': 'Arts', 'sciences': 'Sciences', 'transports': 'Transports', 'quotidien': 'Vie quotidienne',
}

def forme(mot):
    """Forme de vérification : majuscules sans accents."""
    s = unicodedata.normalize('NFD', mot)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return s.upper()

lemmes = set()
with open(DIC, encoding='utf-8') as f:
    next(f)
    for ligne in f:
        m = ligne.split('/')[0].strip()
        if m and m == m.lower():
            lemmes.add(m)

HUN = Dictionary.from_files(DIC[:-4])
def orthographe_ok(mot):
    # entrée directe du dictionnaire, ou forme correcte qui n'est pas le pluriel d'un autre mot valide
    if mot in lemmes: return True
    if not HUN.lookup(mot): return False
    if mot[-1] in 'sx' and HUN.lookup(mot[:-1]): return False
    return True

def difficulte(mot, zipf):
    n = len(mot)
    if zipf >= 3.3 and n <= 8: return 1
    if zipf >= 2.3 and n <= 11: return 2
    return 3

retenus, rejets, vus = [], [], {}
for chemin in sorted(glob.glob(os.path.join(ICI, 'themes', '*.txt'))):
    theme = os.path.splitext(os.path.basename(chemin))[0].rstrip('0123456789')
    for num, ligne in enumerate(open(chemin, encoding='utf-8'), 1):
        ligne = ligne.strip()
        if not ligne or ligne.startswith('#'): continue
        if ':' not in ligne:
            rejets.append({'theme': theme, 'mot': ligne, 'raison': 'définition manquante'}); continue
        mot, definition = [x.strip() for x in ligne.split(':', 1)]
        mot = mot.lower()
        raison = None
        f = forme(mot)
        if not definition: raison = 'définition manquante'
        elif any(c in mot for c in 'œæ'): raison = 'ligature œ/æ (pas de touche dédiée)'
        elif not f.isalpha() or not f.isascii(): raison = 'pas un seul bloc de lettres'
        elif not 4 <= len(f) <= 14: raison = f'{len(f)} lettres (4 à 14 attendues)'
        elif not orthographe_ok(mot): raison = 'refusé par le dictionnaire (orthographe, nom propre ou pluriel)'
        elif f in vus: raison = f'doublon de « {vus[f]} »'
        if raison:
            rejets.append({'theme': theme, 'mot': mot, 'raison': raison}); continue
        vus[f] = mot
        retenus.append({'mot': mot, 'theme': theme, 'definition': definition})

# variantes : féminins et pluriels d'un mot déjà retenu
formes = {forme(e['mot']) for e in retenus}
def base_possible(f, theme):
    c = []
    if f.endswith('EUSE'): c.append(f[:-4] + 'EUR')
    if f.endswith('IERE'): c.append(f[:-4] + 'IER')
    if f.endswith('ERE'): c.append(f[:-3] + 'ER')
    if f.endswith('TRICE'): c.append(f[:-5] + 'TEUR')
    if f.endswith('ENNE'): c.append(f[:-4] + 'EN')
    if f.endswith('E') and theme in ('metiers', 'quotidien'): c.append(f[:-1])  # avocate, mariée…
    if f.endswith('S') or f.endswith('X'): c.append(f[:-1])
    return [x for x in c if x in formes and x != f]
finaux = []
for e in retenus:
    b = base_possible(forme(e['mot']), e['theme'])
    if b:
        rejets.append({'theme': e['theme'], 'mot': e['mot'], 'raison': f'variante de « {b[0].lower()} »'}); continue
    finaux.append(e)

mots = []
for i, e in enumerate(sorted(finaux, key=lambda x: (x['theme'], forme(x['mot']))), 1):
    z = round(zipf_frequency(e['mot'], 'fr'), 2)
    mots.append({'id': i, 'mot': e['mot'].upper(), 'forme': forme(e['mot']), 'longueur': len(forme(e['mot'])),
                 'categorie': THEMES[e['theme']], 'theme': e['theme'], 'difficulte': difficulte(e['mot'], z), 'zipf': z, 'definition': e['definition']})

rapport = {
    'mots_utilisables': len(mots),
    'objectif': 10000,
    'restant': max(0, 10000 - len(mots)),
    'par_theme': {THEMES[t]: sum(1 for m in mots if m['theme'] == t) for t in THEMES},
    'par_difficulte': {d: sum(1 for m in mots if m['difficulte'] == k) for k, d in [(1, 'facile'), (2, 'moyen'), (3, 'difficile')]},
    'rejets': len(rejets), 'detail_rejets': rejets,
}
json.dump(mots, open(os.path.join(ICI, 'mots.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump(rapport, open(os.path.join(ICI, 'rapport.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"Mots utilisables : {len(mots)} — rejetés : {len(rejets)}")
print('Par thème :', rapport['par_theme'])
print('Par difficulté :', rapport['par_difficulte'])
from collections import Counter
print('Raisons de rejet :', Counter(r['raison'].split(' «')[0].split(' (')[0] for r in rejets).most_common())
