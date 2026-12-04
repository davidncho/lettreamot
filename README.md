# Mot à Mot — Le duel des lettres

Jeu de mot caché multijoueur en français, au tour par tour, de 2 à 8 joueurs, sans compte. On crée un salon, on partage le lien, et chacun joue depuis son téléphone ou son ordinateur.

## Règles

Une partie se joue en **3 manches**. Au lancement, le serveur tire au sort l'ordre de passage ; il le garde pour toute la partie et fait commencer le joueur suivant à chaque nouvelle manche. Chaque manche a son propre mot secret. Tout le monde voit le même plateau : catégorie, une case par lettre, lettres essayées, vies et scores de chacun, ordre de passage et chronomètre. La définition est dévoilée en fin de manche.

À son tour, le joueur actif a **30 secondes** pour une seule action, puis la main passe au joueur suivant encore en lice, même si sa lettre était juste.

**Choisir une lettre.** Chaque case révélée rapporte 1 point tant que le mot reste incomplet (le O de CROCODILE révèle deux cases : 2 points). Une lettre absente coûte 1 vie. Une lettre jouée devient indisponible pour tout le salon.

**Tenter le mot.** La proposition est tapée en privé, pendant que le chronomètre continue, et peut être corrigée jusqu'à « Valider ». Une proposition fausse coûte 1 vie, met fin au tour et n'est jamais montrée aux autres.

| Résultat | Points |
|---|---:|
| Lettre qui révèle des cases, mot encore incomplet | +1 par case |
| Dernière lettre distincte choisie (mot complété) | +9 au total |
| Mot entier saisi quand il ne reste qu'une lettre distincte | +9 au total |
| Mot entier trouvé quand il reste au moins deux lettres distinctes | +12 au total |
| Victoire technique | +7 |

Dès qu'il ne reste qu'une lettre distincte, le bouton « Tenter le mot · 12 pts » devient « Compléter le mot · 9 pts ». Plusieurs cases portant la même lettre (ou E et É) comptent pour une seule lettre distincte.

Si le chronomètre arrive à zéro, le joueur passe son tour sans perdre de vie ni de points.

**Vies.** Chaque joueur commence chaque manche avec **7 vies** ; lettres absentes et tentatives fausses alimentent le même compteur. À la dernière vie, le joueur voit « Dernière vie — toute erreur t'élimine de la manche. »

- En duel, le joueur qui tombe à zéro vie donne la manche à son adversaire, qui gagne 7 points (victoire technique).
- À partir de trois joueurs, le joueur éliminé regarde la fin de la manche ; les autres continuent avec le même mot. Si l'élimination ne laisse qu'un joueur en lice, celui-ci gagne 7 points.
- Tous les joueurs, éliminés compris, retrouvent leurs 7 vies à la manche suivante.

**Fin de manche.** L'écran présente :

- le mot et sa définition ;
- le gagnant et sa façon de gagner ;
- pour chaque joueur : points de lettres, points de victoire, total de la manche et score cumulé.

L'organisateur lance la manche suivante. S'il est absent, n'importe quel joueur peut la lancer.

**Fin de partie.** Après la troisième manche, le meilleur total gagne, même si un autre joueur a remporté plus de manches. En cas d'égalité au meilleur score, les joueurs sont déclarés ex æquo. « Revanche » relance une partie dans le même salon, avec un nouvel ordre tiré au sort et les scores remis à zéro. Un joueur qui arrive en cours de partie entre à la manche suivante.

Accents : E révèle aussi É, È, Ê, Ë et C révèle Ç (de même pour À, Â, Î, Ï, Ô, Ù, Û, Ü). Les cases affichent l'orthographe exacte, et une proposition est acceptée sans accents ni majuscules (« ecureuil » pour ÉCUREUIL).

## Jouer en ligne

Le serveur garde le mot secret et fait autorité sur les tours, le chronomètre, les vies et les points. Les appareils ne reçoivent que ce qui est visible sur le plateau.

- **Double appui :** il ne compte qu'une fois.
- **Validation tardive :** une saisie validée après la fin du chronomètre est ignorée.
- **Actualisation :** recharger la page rend au joueur son identité, son score, ses vies et le temps réellement restant.
- **Joueur déconnecté :** si c'est son tour, son chronomètre continue, puis la main passe. Il reprend sa place en rouvrant le lien.

## Lancer en local

Il faut Node.js 18 ou plus récent.

```
npm install
npm start
```

Ouvrez ensuite http://localhost:8080. Pour tester à plusieurs sur le même Wi-Fi, remplacez `localhost` par l'adresse IP de l'ordinateur.

## Mettre en ligne gratuitement sur Render

1. Créez un dépôt GitHub et envoyez-y le contenu de ce dossier (sans `node_modules`).
2. Sur https://render.com, connectez-vous avec GitHub, puis cliquez sur **New → Blueprint** et choisissez le dépôt. Le fichier `render.yaml` configure tout seul le service (`npm install`, `npm start`, vérification sur `/sante`).
3. Après le déploiement, Render vous donne une adresse du type `https://mot-a-mot-xxxx.onrender.com`. C'est le lien à partager.

Sur l'offre gratuite, le service s'endort après 15 minutes sans visite ; le premier chargement suivant prend environ 30 secondes. Les salons sont gardés en mémoire : un redéploiement les efface.

Un `Dockerfile` est aussi fourni pour Railway, Fly.io ou tout hébergeur compatible Docker. Le jeu utilise une seule adresse pour les pages et le WebSocket (`/ws`), il n'y a rien d'autre à configurer.

Variable facultative : `DUREE_TOUR` (en millisecondes, 30000 par défaut), la durée d'un tour.

## La banque de mots

Le fichier `banque/mots.json` contient **2 660 mots validés** (objectif 10 000 : il en reste 7 340 à ajouter). Chaque entrée stocke le mot avec ses accents, sa forme sans accents, sa catégorie, sa difficulté (1 facile, 2 moyen, 3 difficile) et une définition courte.

| Thème | Mots |
|---|---|
| Animaux | 395 |
| Cuisine | 368 |
| Objets | 332 |
| Vie quotidienne | 307 |
| Sciences | 291 |
| Nature | 284 |
| Métiers | 269 |
| Arts | 153 |
| Sports | 133 |
| Transports | 128 |

Par difficulté : 1 135 faciles, 1 220 moyens, 305 difficiles. La difficulté est calculée à partir de la fréquence du mot en français (wordfreq) et de sa longueur.

Le script de validation rejette automatiquement :

- les mots sans définition ;
- ceux qui contiennent œ ou æ, un espace, un trait d'union ou une apostrophe ;
- ceux de moins de 4 ou plus de 14 lettres ;
- ceux que le dictionnaire Hunspell français ne reconnaît pas ;
- les pluriels ;
- les variantes d'un mot déjà présent (féminins de métiers, etc.) ;
- les doublons après suppression des accents.

Le détail figure dans `banque/rapport.json`.

Dans un même salon, un mot déjà joué ne revient pas tant qu'il reste des mots jamais vus pour le thème et la difficulté choisis.

### Ajouter des mots

1. Créez un fichier texte dans `banque/themes/`, nommé d'après le thème avec un numéro, par exemple `sports3.txt`. Les thèmes possibles sont : animaux, cuisine, nature, metiers, objets, sports, arts, sciences, transports, quotidien.
2. Écrivez un mot par ligne, au singulier et avec ses accents, suivi de deux-points et d'une définition courte. Par exemple :
   ```
   badminton:Sport de raquette qui se joue avec un volant
   rameur:Appareil de musculation qui imite le mouvement de l'aviron
   ```
3. Installez les outils de validation, une seule fois :
   ```
   npm install dictionary-fr
   pip install spylls wordfreq
   ```
4. Reconstruisez la banque :
   ```
   python3 banque/construire.py node_modules/dictionary-fr/index.dic
   ```
   Le script affiche le nombre de mots utilisables et liste les rejets avec leur raison dans `banque/rapport.json`.
5. Redémarrez le serveur, ou poussez sur GitHub pour que Render redéploie.

## Tests

`tests/e2e.py` fait jouer deux parties complètes avec trois sessions de navigateur indépendantes : un ordinateur, un téléphone Pixel 7 émulé, puis un troisième joueur qui arrive en cours de route. Le test fait 51 vérifications, du lien d'invitation jusqu'au classement final. Le test lance Playwright avec Chrome installé dans `/usr/bin/google-chrome` ; modifiez ce chemin dans le script si besoin. Pour le lancer :

```
MOTAMOT_TEST=1 DUREE_TOUR=8000 PORT=8096 node server.js
python3 tests/e2e.py http://localhost:8096
```

`DUREE_TOUR=8000` raccourcit le chronomètre pour tester son expiration sans attendre 30 secondes. `MOTAMOT_TEST=1` active une adresse réservée aux tests qui impose les mots et l'ordre de passage. Ne la mettez jamais en production.
