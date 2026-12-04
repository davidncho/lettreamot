// Mot à Mot — Le duel des lettres : serveur de jeu (HTTP + WebSocket).
// Le serveur fait autorité sur le mot secret, les tours, le chronomètre, les vies et les points.
// Les appareils ne reçoivent que ce qui est visible sur le plateau.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const TEST = process.env.MOTAMOT_TEST === '1';
const DUREE_TOUR = Number(process.env.DUREE_TOUR || 30000);
const MANCHES = 3, VIES = 7;
const GAIN = { snipe: 12, complete: 9, lettre: 9, technique: 7 };

const MOTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'banque', 'mots.json'), 'utf8'));
const RAPPORT = JSON.parse(fs.readFileSync(path.join(__dirname, 'banque', 'rapport.json'), 'utf8'));
const THEMES = {}; for (const m of MOTS) THEMES[m.theme] = m.categorie;
const DIFFS = { 1: 'Facile', 2: 'Moyen', 3: 'Difficile' };
const DISPO = {};
for (const t of ['tous', ...Object.keys(THEMES)]) for (const d of ['toutes', '1', '2', '3']) DISPO[t + '|' + d] = MOTS.filter((m) => (t === 'tous' || m.theme === t) && (d === 'toutes' || String(m.difficulte) === d)).length;
console.log(`Banque : ${MOTS.length} mots utilisables.`);

// forme de comparaison : majuscules sans accents (É È Ê Ë → E, Ç → C…)
const normaliser = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

// ---------- salons ----------
const salons = new Map();
const LETTRES_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maintenant = () => Date.now();
function nouveauCode() { let c; do c = Array.from({ length: 5 }, () => LETTRES_CODE[crypto.randomInt(LETTRES_CODE.length)]).join(''); while (salons.has(c)); return c; }
function envoyer(ws, m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
const connectes = (s) => [...s.joueurs.values()].filter((j) => j.connecte);
function melanger(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function creerSalon() {
  const s = { code: nouveauCode(), joueurs: new Map(), hote: null, etat: 'attente', reglages: { theme: 'tous', difficulte: 'toutes' },
    partie: null, dejaJoues: new Set(), videDepuis: 0, motsForces: [], ordreForce: null };
  salons.set(s.code, s); return s;
}
function nouveauJoueur(s, pseudo) {
  const j = { id: crypto.randomBytes(6).toString('hex'), jeton: crypto.randomBytes(16).toString('hex'), pseudo, ws: null, connecte: false, partiA: 0 };
  s.joueurs.set(j.id, j); if (!s.hote) s.hote = j.id; return j;
}
function validerPseudo(s, p) {
  p = String(p || '').replace(/\s+/g, ' ').trim();
  if (p.length < 2 || p.length > 16) return { erreur: 'Choisis un pseudo de 2 à 16 caractères.' };
  for (const j of s.joueurs.values()) if (j.pseudo.toLowerCase() === p.toLowerCase()) return { erreur: 'Ce pseudo est déjà pris dans ce salon.' };
  return { pseudo: p };
}

// ---------- vue envoyée à chaque appareil ----------
function vue(s, pourId) {
  const P = s.partie, M = P && P.m;
  const base = { t: 'etat', code: s.code, vous: pourId, hote: s.hote, etat: s.etat, reglages: s.reglages, themes: THEMES, difficultes: DIFFS, dispo: DISPO,
    joueurs: [...s.joueurs.values()].map((j) => ({ id: j.id, pseudo: j.pseudo, connecte: j.connecte, score: P && P.scores[j.id] ? P.scores[j.id].total : 0 })) };
  if (!P) return base;
  const fin = s.etat !== 'jeu';
  base.partie = {
    manche: P.manche, totalManches: MANCHES, ordre: P.ordre, depart: P.depart,
    categorie: M.mot.categorie, longueur: M.mot.longueur,
    cases: M.cases.map((c, i) => (c || fin ? M.lettres[i] : null)),
    essayees: [...M.essayees].map((l) => ({ l, present: M.forme.includes(l) })),
    vies: M.vies, enLice: M.enLice, gains: M.gains,
    joueurActif: fin ? null : M.ordre[M.tour], prochain: fin ? null : prochainApres(M, M.tour),
    numero: M.numero, duree: DUREE_TOUR, resteTour: fin ? null : Math.max(0, M.finTour - maintenant()),
    derniere: !fin && cachees(M).size === 1, // une seule lettre distincte à découvrir : « Compléter le mot · 9 pts »
    dernier: M.dernier,
    resultat: fin ? P.historique[P.historique.length - 1] : null,
    historique: P.historique.map((h) => ({ manche: h.manche, gagnant: h.gagnant, mode: h.mode, gain: h.gain })),
    final: s.etat === 'final' ? P.final : null,
  };
  return base;
}
function publier(s) { for (const j of s.joueurs.values()) envoyer(j.ws, vue(s, j.id)); }

// ---------- mécanique ----------
function cachees(M) { const r = new Set(); M.cases.forEach((c, i) => { if (!c) r.add(M.forme[i]); }); return r; }
function prochainApres(M, idx) {
  for (let k = 1; k <= M.ordre.length; k++) { const i = (idx + k) % M.ordre.length; if (M.enLice.includes(M.ordre[i])) return M.ordre[i]; }
  return null;
}

function tirerMot(s) {
  if (TEST && s.motsForces.length) { const f = normaliser(s.motsForces.shift()); const m = MOTS.find((x) => x.forme === f); if (m) return m; }
  const { theme, difficulte } = s.reglages;
  const pool = MOTS.filter((m) => (theme === 'tous' || m.theme === theme) && (difficulte === 'toutes' || String(m.difficulte) === difficulte));
  if (!pool.length) return null;
  const neufs = pool.filter((m) => !s.dejaJoues.has(m.id));
  const choix = neufs.length ? neufs : pool; // un mot ne revient que lorsque tous ceux des filtres ont été vus
  return choix[crypto.randomInt(choix.length)];
}

function nouvellePartie(s) {
  const presents = connectes(s).map((j) => j.id);
  if (presents.length < 2) return 'Il faut au moins 2 joueurs connectés.';
  let ordre = melanger(presents.slice());
  if (TEST && s.ordreForce) { const o = s.ordreForce.map((ps) => [...s.joueurs.values()].find((j) => j.pseudo === ps)).filter(Boolean).map((j) => j.id); if (o.length === presents.length) ordre = o; s.ordreForce = null; }
  s.partie = { ordre, depart: 0, manche: 0, scores: {}, historique: [], m: null, final: null };
  return nouvelleManche(s);
}

function nouvelleManche(s) {
  const P = s.partie;
  // les joueurs arrivés en cours de partie entrent à la manche suivante, en fin d'ordre
  for (const j of connectes(s)) if (!P.ordre.includes(j.id)) P.ordre.push(j.id);
  P.ordre = P.ordre.filter((id) => s.joueurs.has(id));
  if (P.ordre.length < 2) { s.partie = null; s.etat = 'attente'; publier(s); return 'Il faut au moins 2 joueurs.'; }
  const mot = tirerMot(s); if (!mot) return 'Aucun mot ne correspond à ces réglages.';
  s.dejaJoues.add(mot.id);
  P.manche++;
  P.depart = (P.manche - 1) % P.ordre.length; // le joueur suivant ouvre chaque nouvelle manche
  for (const id of P.ordre) if (!P.scores[id]) P.scores[id] = { total: 0, manches: Array(P.manche - 1).fill(null) }; // arrivé en cours de partie : manches précédentes vides
  const lettres = [...mot.mot];
  const vies = {}, gains = {}; for (const id of P.ordre) { vies[id] = VIES; gains[id] = 0; }
  P.m = { mot, lettres, forme: normaliser(mot.mot), cases: lettres.map(() => false), essayees: new Set(), ordre: P.ordre.slice(), enLice: P.ordre.slice(),
    vies, gains, tour: P.depart, numero: 1, finTour: maintenant() + DUREE_TOUR, dernier: { type: 'debut' } };
  s.etat = 'jeu';
  publier(s);
  return null;
}

function passerLaMain(s) {
  const M = s.partie.m;
  const suivant = prochainApres(M, M.tour);
  M.tour = M.ordre.indexOf(suivant);
  M.numero++; M.finTour = maintenant() + DUREE_TOUR;
}

function finManche(s, gagnant, mode) {
  const P = s.partie, M = P.m;
  M.cases = M.cases.map(() => true);
  const gain = GAIN[mode];
  const lignes = M.ordre.map((id) => {
    const lettres = M.gains[id], victoire = id === gagnant ? gain : 0, total = lettres + victoire;
    const sc = P.scores[id]; sc.manches.push({ lettres, victoire, total }); sc.total += total;
    return { id, lettres, victoire, total, cumul: sc.total };
  });
  P.historique.push({ manche: P.manche, gagnant, mode, gain, mot: M.mot.mot, definition: M.mot.definition, lignes });
  if (P.manche >= MANCHES) {
    const classement = Object.entries(P.scores).filter(([id]) => s.joueurs.has(id))
      .map(([id, sc]) => ({ id, total: sc.total, manches: sc.manches.map((x) => (x ? x.total : null)), manchesGagnees: P.historique.filter((h) => h.gagnant === id).length }))
      .sort((a, b) => b.total - a.total);
    const meilleur = classement.length ? classement[0].total : 0;
    P.final = { classement, gagnants: classement.filter((c) => c.total === meilleur).map((c) => c.id) }; // égalité au meilleur score : ex æquo
    s.etat = 'final';
  } else s.etat = 'inter';
}

function perdreVie(s, j) {
  const M = s.partie.m;
  M.vies[j.id] = Math.max(0, M.vies[j.id] - 1);
  if (M.vies[j.id] > 0) return false;
  M.enLice = M.enLice.filter((id) => id !== j.id);
  M.dernier.elimine = true;
  if (M.enLice.length === 1) { finManche(s, M.enLice[0], 'technique'); return true; } // dernier joueur en lice : victoire technique
  return false;
}

function peutAgir(s, j, m) {
  const M = s.partie && s.partie.m;
  if (s.etat !== 'jeu' || !M) return 'La manche est terminée.';
  if (M.ordre[M.tour] !== j.id) return "Ce n'est pas ton tour.";
  if (m.numero !== M.numero) return 'Action ignorée : le tour a déjà changé.'; // double appui ou message en retard
  if (maintenant() > M.finTour) return 'Temps écoulé : ton action a été ignorée.';
  return null;
}

function jouerLettre(s, j, m) {
  const e = peutAgir(s, j, m); if (e) return envoyer(j.ws, { t: 'refus', message: e });
  const M = s.partie.m;
  const L = normaliser(m.lettre); if (L.length !== 1) return;
  if (M.essayees.has(L)) return envoyer(j.ws, { t: 'refus', message: 'Cette lettre a déjà été jouée.' });
  const avant = cachees(M);
  M.essayees.add(L);
  let n = 0; [...M.forme].forEach((c, i) => { if (c === L && !M.cases[i]) { M.cases[i] = true; n++; } });
  if (n && avant.size === 1) { M.dernier = { type: 'lettre', joueur: j.id, lettre: L, trouvees: n, gain: GAIN.lettre }; finManche(s, j.id, 'lettre'); }
  else if (n) { M.gains[j.id] += n; M.dernier = { type: 'lettre', joueur: j.id, lettre: L, trouvees: n, gain: n }; passerLaMain(s); }
  else { M.dernier = { type: 'lettre', joueur: j.id, lettre: L, trouvees: 0, gain: 0, vie: true }; if (!perdreVie(s, j)) passerLaMain(s); }
  publier(s);
}

function tenterMot(s, j, m) {
  const e = peutAgir(s, j, m); if (e) return envoyer(j.ws, { t: 'refus', message: e });
  const M = s.partie.m;
  const essai = normaliser(m.mot); if (!essai) return envoyer(j.ws, { t: 'refus', message: 'Écris un mot avant de valider.' });
  if (essai === M.forme) {
    const mode = cachees(M).size >= 2 ? 'snipe' : 'complete';
    M.dernier = { type: 'mot-juste', joueur: j.id, gain: GAIN[mode] }; finManche(s, j.id, mode);
  } else {
    // la proposition fausse n'est jamais diffusée
    M.dernier = { type: 'mot-faux', joueur: j.id, vie: true };
    envoyer(j.ws, { t: 'rate', message: 'Ce n’est pas le bon mot : tu perds 1 vie. Ta proposition reste secrète.' });
    if (!perdreVie(s, j)) passerLaMain(s);
  }
  publier(s);
}

function retirerDeLaManche(s, id) {
  const M = s.partie && s.partie.m; if (!M || s.etat !== 'jeu') return;
  const etaitActif = M.ordre[M.tour] === id;
  M.enLice = M.enLice.filter((x) => x !== id);
  if (M.enLice.length === 1) return finManche(s, M.enLice[0], 'technique');
  if (M.enLice.length === 0) { s.etat = 'attente'; s.partie = null; return; }
  if (etaitActif) passerLaMain(s);
}

// chronomètre : à 0, le joueur actif passe son tour sans perdre de vie ni de points
setInterval(() => {
  const t = maintenant();
  for (const s of salons.values()) {
    if (s.etat === 'jeu' && s.partie && t > s.partie.m.finTour) {
      const M = s.partie.m; M.dernier = { type: 'temps', joueur: M.ordre[M.tour] }; passerLaMain(s); publier(s);
    }
  }
}, 100);

setInterval(() => {
  const t = maintenant();
  for (const s of salons.values()) {
    if (!connectes(s).length) { if (!s.videDepuis) s.videDepuis = t; if (t - s.videDepuis > 30 * 60000) salons.delete(s.code); continue; }
    s.videDepuis = 0;
    const h = s.joueurs.get(s.hote);
    if (h && !h.connecte && h.partiA && t - h.partiA > 15000) { const c = connectes(s)[0]; if (c) { s.hote = c.id; publier(s); } }
    if (s.etat === 'attente') for (const j of s.joueurs.values()) if (!j.connecte && j.partiA && t - j.partiA > 60000) { s.joueurs.delete(j.id); publier(s); }
  }
}, 1000);

function rattacher(s, j, ws) {
  if (j.ws && j.ws !== ws) { try { j.ws.close(4001, 'remplace'); } catch (e) {} }
  j.ws = ws; j.connecte = true; j.partiA = 0; ws.salon = s; ws.joueur = j;
  envoyer(ws, { t: 'bienvenue', code: s.code, id: j.id, jeton: j.jeton, pseudo: j.pseudo });
  publier(s);
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
function json(res, c, o) { res.writeHead(c, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  if (p === '/sante') return json(res, 200, { ok: true, mots: MOTS.length });
  if (p === '/api/resume') return json(res, 200, { mots: MOTS.length, themes: THEMES, rapport: { par_theme: RAPPORT.par_theme, par_difficulte: RAPPORT.par_difficulte } });
  if (TEST && p === '/api/test/forcer') {
    const s = salons.get(url.searchParams.get('code')); if (!s) return json(res, 404, {});
    if (url.searchParams.get('mots')) s.motsForces = url.searchParams.get('mots').split(',');
    if (url.searchParams.get('ordre')) s.ordreForce = url.searchParams.get('ordre').split(',');
    return json(res, 200, { ok: true });
  }
  const f = p === '/' ? '/index.html' : p;
  let fichier; try { fichier = path.normalize(path.join(PUBLIC, decodeURIComponent(f))); } catch (e) { res.writeHead(400); return res.end(); }
  if (!fichier.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(fichier, (err, data) => { if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Page introuvable'); } res.writeHead(200, { 'content-type': MIME[path.extname(fichier)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(data); });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  ws.vivant = true; ws.on('pong', () => (ws.vivant = true));
  ws.on('message', (brut) => {
    let m; try { m = JSON.parse(brut); } catch (e) { return; }
    const s = ws.salon, j = ws.joueur;
    if (m.t === 'creer') { if (s) return; const n = creerSalon(); const v = validerPseudo(n, m.pseudo); if (v.erreur) { salons.delete(n.code); return envoyer(ws, { t: 'erreur', code: 'pseudo', message: v.erreur }); } return rattacher(n, nouveauJoueur(n, v.pseudo), ws); }
    if (m.t === 'rejoindre') {
      if (s) return;
      const c = salons.get(String(m.code || '').toUpperCase());
      if (!c) return envoyer(ws, { t: 'erreur', code: 'introuvable', message: "Ce salon n'existe pas ou a expiré. Demande un nouveau lien." });
      if (m.jeton) { const k = [...c.joueurs.values()].find((x) => x.jeton === m.jeton); if (k && (!k.connecte || m.forcer)) return rattacher(c, k, ws); if (k) return envoyer(ws, { t: 'erreur', code: 'deja-ouvert', message: 'Tu es déjà connecté à ce salon dans un autre onglet.' }); }
      if (!m.pseudo) return envoyer(ws, { t: 'pseudo-requis', code: c.code, nb: c.joueurs.size });
      if (c.joueurs.size >= 8) return envoyer(ws, { t: 'erreur', code: 'complet', message: 'Ce salon est complet (8 joueurs au maximum).' });
      const v = validerPseudo(c, m.pseudo); if (v.erreur) return envoyer(ws, { t: 'erreur', code: 'pseudo', message: v.erreur });
      return rattacher(c, nouveauJoueur(c, v.pseudo), ws);
    }
    if (!s || !j) return;
    switch (m.t) {
      case 'reglages': if (s.hote !== j.id || s.etat === 'jeu') return; if (m.theme === 'tous' || THEMES[m.theme]) s.reglages.theme = m.theme; if (m.difficulte === 'toutes' || DIFFS[m.difficulte]) s.reglages.difficulte = String(m.difficulte); return publier(s);
      case 'lancer': { if (s.hote !== j.id || s.etat !== 'attente') return; const e = nouvellePartie(s); if (e) envoyer(ws, { t: 'erreur', code: 'lancer', message: e }); return; }
      case 'suivante': { // manche suivante : l'organisateur, ou n'importe qui s'il est absent
        const h = s.joueurs.get(s.hote); if (s.etat !== 'inter' || (s.hote !== j.id && h && h.connecte)) return;
        const e = nouvelleManche(s); if (e) envoyer(ws, { t: 'erreur', code: 'lancer', message: e }); return;
      }
      case 'revanche': { if (s.etat !== 'final') return; const e = nouvellePartie(s); if (e) envoyer(ws, { t: 'erreur', code: 'lancer', message: e }); return; }
      case 'lettre': return jouerLettre(s, j, m);
      case 'tenter': return tenterMot(s, j, m);
      case 'quitter':
        retirerDeLaManche(s, j.id);
        s.joueurs.delete(j.id);
        if (s.partie) s.partie.ordre = s.partie.ordre.filter((x) => x !== j.id);
        if (s.hote === j.id) { const c = connectes(s)[0]; s.hote = c ? c.id : null; }
        ws.salon = null; ws.joueur = null; return publier(s);
    }
  });
  ws.on('close', () => { const s = ws.salon, j = ws.joueur; if (!s || !j || j.ws !== ws) return; j.connecte = false; j.ws = null; j.partiA = maintenant(); publier(s); });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.vivant) { ws.terminate(); continue; } ws.vivant = false; ws.ping(); } }, 10000);
server.listen(PORT, () => console.log(`Mot à Mot sur http://localhost:${PORT}`));
