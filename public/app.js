// Mot à Mot — client navigateur. Le mot secret n'arrive jamais ici : seulement les lettres révélées.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ECRANS = ['accueil', 'rejoindre', 'salon', 'jeu'];
  const RANGEES = ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN'];
  const MODES = { snipe: 'a trouvé le mot entier', complete: 'a complété le mot', lettre: 'a trouvé la dernière lettre', technique: 'par victoire technique' };
  const E = (window.__mam = { ws: null, code: null, id: null, s: null, ecran: 'accueil', mode: 'lettres', saisie: '', envoye: null, essais: 0, perdu: false, casesAvant: null, cleManche: null });

  // ---------- outils ----------
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normaliser = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
  const pts = (n) => `${n} pt${Math.abs(n) > 1 ? 's' : ''}`;
  function afficher(nom) { if (E.ecran !== nom) window.scrollTo(0, 0); E.ecran = nom; for (const e of ECRANS) $(e).classList.toggle('cache', e !== nom); }
  let tm = 0; function toast(m, ms = 2800) { const t = $('toast'); t.textContent = m; t.classList.remove('cache'); clearTimeout(tm); tm = setTimeout(() => t.classList.add('cache'), ms); }
  function bandeau(m) { const b = $('bandeau'); if (m) { b.textContent = m; b.classList.remove('cache'); } else b.classList.add('cache'); }
  const st = {
    get: (k) => { try { return sessionStorage.getItem(k) || localStorage.getItem(k); } catch (e) { return null; } },
    sess: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); localStorage.setItem(k, v); } catch (e) {} },
    del: (k) => { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) {} },
  };

  // ---------- connexion ----------
  const urlWs = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  function envoyer(m) { if (E.ws && E.ws.readyState === 1) { E.ws.send(JSON.stringify(m)); return true; } toast('Connexion en cours…'); return false; }
  function connecter(apres) {
    const ws = new WebSocket(urlWs()); E.ws = ws;
    ws.onopen = () => {
      E.essais = 0; if (E.perdu) { E.perdu = false; bandeau(null); toast('Reconnecté !'); }
      if (apres) apres();
      else if (E.code) { const js = st.sess('mam_' + E.code); envoyer({ t: 'rejoindre', code: E.code, jeton: js || st.get('mam_' + E.code), forcer: !!js }); }
    };
    ws.onmessage = (e) => recevoir(JSON.parse(e.data));
    ws.onclose = (e) => {
      if (E.ws !== ws) return;
      if (e.code === 4001) return bandeau('Ce salon est maintenant ouvert dans un autre onglet.');
      if (!E.code || !E.id) return;
      E.perdu = true; bandeau('Connexion perdue — reconnexion en cours…');
      setTimeout(() => connecter(), Math.min(5000, 500 * 2 ** E.essais++));
    };
  }

  function recevoir(m) {
    switch (m.t) {
      case 'bienvenue':
        E.code = m.code; E.id = m.id; st.set('mam_' + m.code, m.jeton); st.set('mam_pseudo', m.pseudo);
        if (new URLSearchParams(location.search).get('salon') !== m.code) history.replaceState(null, '', location.pathname + '?salon=' + m.code);
        break;
      case 'pseudo-requis':
        afficher('rejoindre'); $('codeRejoindre').textContent = m.code; $('formRejoindre').classList.remove('cache');
        $('nbRejoindre').textContent = m.nb ? `${m.nb} joueur${m.nb > 1 ? 's' : ''} déjà présent${m.nb > 1 ? 's' : ''}` : 'Salon vide';
        $('pseudoRejoindre').value ||= st.get('mam_pseudo') || ''; break;
      case 'etat': m.recu = Date.now(); majEtat(m); break;
      case 'rate': E.envoye = null; sortirTentative(); toast(m.message, 3500); break;
      case 'refus': E.envoye = null; toast(m.message); if (E.s) majEtat(E.s); break;
      case 'erreur': erreur(m); break;
    }
  }
  function erreur(m) {
    if (m.code === 'introuvable') { st.del('mam_' + E.code); E.code = null; E.id = null; history.replaceState(null, '', location.pathname); afficher('accueil'); $('erreurAccueil').textContent = m.message; return; }
    if (m.code === 'deja-ouvert') { afficher('rejoindre'); $('codeRejoindre').textContent = E.code; $('formRejoindre').classList.remove('cache'); $('erreurRejoindre').textContent = m.message + ' Pour jouer aussi ici, choisis un autre pseudo.'; return; }
    if (E.ecran === 'rejoindre') $('erreurRejoindre').textContent = m.message;
    else if (E.ecran === 'accueil') $('erreurAccueil').textContent = m.message;
    else toast(m.message, 3500);
  }

  // ---------- état ----------
  const joueur = (id) => (E.s && E.s.joueurs.find((x) => x.id === id)) || null;
  const nom = (id) => { const j = joueur(id); return j ? j.pseudo : 'Un joueur'; };
  function majEtat(s) {
    E.s = s;
    if (s.etat === 'attente' || !s.partie) { $('fin').classList.add('cache'); sortirTentative(); majSalon(s); afficher('salon'); return; }
    afficher('jeu'); majJeu(s);
  }

  function majSalon(s) {
    const hote = s.hote === E.id;
    $('codeSalon').textContent = s.code; $('nbJoueurs').textContent = `${s.joueurs.length}/8 joueurs`;
    const lien = location.origin + location.pathname + '?salon=' + s.code; $('lienInvitation').value = lien;
    $('btnWhatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(`Viens jouer à Mot à Mot avec moi ! Salon ${s.code} : ${lien}`);
    $('listeJoueurs').innerHTML = s.joueurs.map((j) => `<li class="${j.id === E.id ? 'moi' : ''} ${j.connecte ? '' : 'absent'}"><span class="initiale">${esc(j.pseudo[0].toUpperCase())}</span><span class="nom">${esc(j.pseudo)}</span><span class="role">${j.id === s.hote ? 'Organisateur' : !j.connecte ? 'Reconnexion…' : j.id === E.id ? 'Toi' : ''}</span></li>`).join('');
    $('reglagesHote').classList.toggle('cache', !hote); $('attenteInvite').classList.toggle('cache', hote);
    const r = s.reglages;
    const opt = (liste, val, cle) => liste.map(([k, lib]) => { const n = s.dispo[cle(k)]; return `<option value="${k}" ${k === val ? 'selected' : ''} ${n ? '' : 'disabled'}>${esc(lib)} (${n.toLocaleString('fr-FR')})</option>`; }).join('');
    $('selTheme').innerHTML = opt([['tous', 'Tous les thèmes'], ...Object.entries(s.themes).sort((a, b) => a[1].localeCompare(b[1], 'fr'))], r.theme, (k) => k + '|' + r.difficulte);
    $('selDiff').innerHTML = opt([['toutes', 'Tous les niveaux'], ...Object.entries(s.difficultes)], r.difficulte, (k) => r.theme + '|' + k);
    const n = s.dispo[r.theme + '|' + r.difficulte];
    $('infoReglages').textContent = `${n.toLocaleString('fr-FR')} mots possibles. Partie en 3 manches, 30 secondes par tour, 7 vies par manche.`;
    const co = s.joueurs.filter((j) => j.connecte).length;
    $('btnLancer').disabled = co < 2 || !n;
    $('aideLancer').textContent = co < 2 ? 'Il faut au moins 2 joueurs connectés : partage le lien.' : `${co} joueurs prêts. L'ordre de passage sera tiré au sort.`;
    $('resumeReglages').textContent = `${r.theme === 'tous' ? 'Tous les thèmes' : s.themes[r.theme]} · ${r.difficulte === 'toutes' ? 'tous les niveaux' : s.difficultes[r.difficulte]} · 3 manches`;
  }

  function cases(el, lettres, nouvelles) {
    el.style.setProperty('--n', Math.max(lettres.length, 7));
    el.innerHTML = lettres.map((l, i) => `<span class="case ${l ? '' : 'vide'} ${nouvelles && nouvelles[i] ? 'nouvelle' : ''}">${l ? esc(l) : ''}</span>`).join('');
  }

  function majJeu(s) {
    const p = s.partie, enCours = s.etat === 'jeu';
    if (E.cleManche !== p.manche || p.numero < (E.dernierNumero || 0)) { E.cleManche = p.manche; E.casesAvant = null; }
    E.dernierNumero = p.numero;
    if (E.envoye !== null && E.envoye !== p.numero) E.envoye = null;
    const actif = p.joueurActif, aMoi = enCours && actif === E.id;
    if (!aMoi) sortirTentative();

    $('infoManche').textContent = `Manche ${p.manche} sur ${p.totalManches}`;
    $('infoCategorie').textContent = `${p.categorie} · ${p.longueur} lettres`;
    $('ordre').innerHTML = p.ordre.map((id) => {
      const j = joueur(id) || { pseudo: '?', score: 0, connecte: false };
      const v = p.vies[id] != null ? p.vies[id] : 0, elim = !p.enLice.includes(id);
      const total = (j.score || 0) + (enCours ? p.gains[id] || 0 : 0);
      return `<li class="${id === actif ? 'actif' : ''} ${id === E.id ? 'moi' : ''} ${elim ? 'elimine' : ''} ${j.connecte ? '' : 'absent'}" data-id="${id}">
        <span class="ligne1">${esc(j.pseudo)}${j.connecte ? '' : ' <span class="deco">(déconnecté)</span>'}</span>
        <span class="ligne2"><span class="coeurs" title="Vies">${elim ? 'éliminé' : '♥ ' + v}</span><span class="pts" title="Score">${pts(total)}</span></span></li>`;
    }).join('');
    const nouv = E.casesAvant && E.casesAvant.length === p.cases.length ? p.cases.map((c, i) => c && !E.casesAvant[i]) : null;
    cases($('motCache'), p.cases, nouv); E.casesAvant = p.cases.slice();

    $('essayees').innerHTML = p.essayees.length ? 'Lettres essayées : ' + p.essayees.map((x) => `<b class="${x.present ? 'ok' : ''}">${x.l}</b>`).join(' ') : '';
    majClavier(p, aMoi);
    const enLice = p.enLice.includes(E.id);
    $('btnTenter').textContent = p.derniere ? 'Compléter le mot · 9 pts' : 'Tenter le mot · 12 pts';
    $('btnTenter').disabled = !aMoi || E.envoye !== null;
    $('btnTenter').classList.toggle('cache', !enLice);
    $('alerteVie').classList.toggle('cache', !(enCours && enLice && p.vies[E.id] === 1));

    majMessage(); majChrono();
    if (enCours) $('fin').classList.add('cache'); else afficherFin(s);
  }

  function majMessage() {
    const s = E.s; if (!s || !s.partie || s.etat !== 'jeu') return;
    const p = s.partie, d = p.dernier || {}, actif = p.joueurActif, aMoi = actif === E.id;
    const qui = (id) => (id === E.id ? 'Tu' : esc(nom(id)));
    const verbe = (id, tu, il) => (id === E.id ? tu : il);
    let avant = '';
    if (d.type === 'lettre') avant = d.trouvees
      ? `${qui(d.joueur)} ${verbe(d.joueur, 'as', 'a')} choisi <strong>${d.lettre}</strong> : ${d.trouvees} case${d.trouvees > 1 ? 's' : ''} révélée${d.trouvees > 1 ? 's' : ''} (+${pts(d.gain)}).`
      : `${qui(d.joueur)} ${verbe(d.joueur, 'as', 'a')} choisi <strong>${d.lettre}</strong> : absente (−1 vie).`;
    else if (d.type === 'mot-faux') avant = `${qui(d.joueur)} ${verbe(d.joueur, 'as', 'a')} tenté le mot : raté (−1 vie).`;
    else if (d.type === 'temps') avant = `Temps écoulé pour ${d.joueur === E.id ? 'toi' : esc(nom(d.joueur))} : tour passé.`;
    else if (d.type === 'debut') avant = `Manche ${p.manche} : nouveau mot !`;
    if (d.elimine) avant += d.joueur === E.id ? ' Tu n’as plus de vie : tu es éliminé de cette manche.' : ` ${esc(nom(d.joueur))} n’a plus de vie et quitte la manche.`;
    const deco = joueur(actif) && !joueur(actif).connecte ? ' (déconnecté)' : '';
    let apres;
    if (!p.ordre.includes(E.id)) apres = `${esc(nom(actif))} joue${deco}. Tu entreras dans la partie à la prochaine manche.`;
    else if (aMoi) apres = `À toi de jouer, ${esc(nom(E.id))} !`;
    else if (!p.enLice.includes(E.id)) apres = `Tu regardes la fin de la manche. ${esc(nom(actif))} joue${deco}.`;
    else apres = `${esc(nom(actif))} réfléchit…${deco}` + (p.prochain === E.id ? ' <strong>Tu joues ensuite.</strong>' : ` Prochain : ${esc(nom(p.prochain))}.`);
    const el = $('message'); el.innerHTML = (avant ? avant + '<br>' : '') + apres; el.classList.toggle('a-moi', aMoi);
  }

  // ---------- chronomètre (temps donné par le serveur) ----------
  function resteMs() { const s = E.s; if (!s || !s.partie || s.etat !== 'jeu' || s.partie.resteTour == null) return null; return Math.max(0, s.partie.resteTour - (Date.now() - s.recu)); }
  function majChrono() {
    const r = resteMs(), s = E.s;
    if (r === null) { $('chronoTexte').textContent = ''; $('chronoBarre').firstElementChild.style.transform = 'scaleX(0)'; return; }
    const sec = Math.ceil(r / 1000), urgent = r <= 10000;
    $('chronoTexte').textContent = `${sec} s`; $('chronoTexte').classList.toggle('urgent', urgent);
    $('chronoBarre').classList.toggle('urgent', urgent);
    $('chronoBarre').firstElementChild.style.transform = `scaleX(${r / s.partie.duree})`;
    if (r === 0 && s.partie.joueurActif === E.id) { for (const b of document.querySelectorAll('#clavier button')) b.disabled = true; $('btnTenter').disabled = true; $('btnValider').disabled = true; }
  }
  setInterval(() => { if (E.ecran === 'jeu') majChrono(); }, 100);

  // ---------- claviers ----------
  function construireClavier(el, retour) {
    el.innerHTML = RANGEES.map((r, i) => `<div class="rangee">${[...r].map((l) => `<button type="button" data-l="${l}">${l}</button>`).join('')}${retour && i === 2 ? '<button type="button" class="large" data-l="⌫" aria-label="Effacer">⌫</button>' : ''}</div>`).join('');
  }
  construireClavier($('clavier'), false); construireClavier($('clavierTentative'), true);
  function majClavier(p, aMoi) {
    const etat = {}; for (const x of p.essayees) etat[x.l] = x.present ? 'present' : 'absente';
    $('clavier').classList.toggle('attente', !aMoi);
    for (const b of $('clavier').querySelectorAll('button')) { const e = etat[b.dataset.l]; b.className = e || ''; b.disabled = !!e || !aMoi || E.envoye !== null; }
  }
  $('clavier').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || b.disabled) return;
    const p = E.s && E.s.partie; if (!p || p.joueurActif !== E.id || E.envoye !== null || resteMs() === 0) return;
    E.envoye = p.numero; // une seule action par tour, même en cas de double appui
    for (const x of $('clavier').querySelectorAll('button')) x.disabled = true; $('btnTenter').disabled = true;
    envoyer({ t: 'lettre', lettre: b.dataset.l, numero: p.numero });
  });

  // ---------- tentative privée ----------
  function ouvrirTentative() {
    const p = E.s && E.s.partie; if (!p || p.joueurActif !== E.id || E.envoye !== null) return;
    E.mode = 'tentative'; E.saisie = '';
    $('btnValider').textContent = p.derniere ? 'Valider · 9 pts' : 'Valider · 12 pts';
    $('zoneLettres').classList.add('cache'); $('zoneTentative').classList.remove('cache'); majSaisie(); $('saisie').focus({ preventScroll: true });
  }
  function sortirTentative() { E.mode = 'lettres'; E.saisie = ''; $('zoneTentative').classList.add('cache'); $('zoneLettres').classList.remove('cache'); }
  function majSaisie() {
    const n = E.s && E.s.partie ? E.s.partie.longueur : 0, t = [...E.saisie];
    $('saisie').innerHTML = t.map((l) => `<span>${esc(l)}</span>`).join('') + (t.length < 20 ? '<i class="curseur"></i>' : '') + (t.length ? '' : `<em class="indice">Tape ton mot (${n} lettres)</em>`);
    $('btnValider').disabled = !normaliser(E.saisie) || E.envoye !== null || resteMs() === 0;
  }
  function taper(l) { if (E.mode !== 'tentative') return; if (l === '⌫') E.saisie = [...E.saisie].slice(0, -1).join(''); else if ([...E.saisie].length < 20) E.saisie += l; majSaisie(); }
  function valider() {
    const p = E.s && E.s.partie; if (E.mode !== 'tentative' || !p || p.joueurActif !== E.id || E.envoye !== null || !normaliser(E.saisie)) return;
    E.envoye = p.numero; $('btnValider').disabled = true;
    envoyer({ t: 'tenter', mot: E.saisie, numero: p.numero });
  }
  $('btnTenter').onclick = ouvrirTentative;
  $('btnRetour').onclick = sortirTentative;
  $('btnValider').onclick = valider;
  $('clavierTentative').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) taper(b.dataset.l); });
  document.addEventListener('keydown', (ev) => {
    if (E.mode !== 'tentative' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'Enter') { ev.preventDefault(); return valider(); }
    if (ev.key === 'Backspace') { ev.preventDefault(); return taper('⌫'); }
    if (ev.key === 'Escape') return sortirTentative();
    if (ev.key.length === 1 && /\p{L}/u.test(ev.key)) { ev.preventDefault(); taper(ev.key.toUpperCase()); }
  });

  // ---------- fin de manche et fin de partie ----------
  function afficherFin(s) {
    const p = s.partie, r = p.resultat; if (!r) return;
    const final = s.etat === 'final' && p.final;
    const moi = r.gagnant === E.id;
    $('finMot').classList.remove('cache');
    cases($('finMot'), [...r.mot], null);
    $('finDefinition').textContent = `${r.mot.charAt(0)}${r.mot.slice(1).toLowerCase()} — ${r.definition}`;
    const ligneManche = (r.mode === 'technique' ? `${moi ? 'Tu l’emportes' : esc(nom(r.gagnant)) + ' l’emporte'} par victoire technique` : `${moi ? 'Tu' : esc(nom(r.gagnant))} ${moi ? MODES[r.mode].replace(/^a /, 'as ') : MODES[r.mode]}`) + ` · <strong>+${r.gain} pts</strong>`;
    if (!final) {
      $('finEtape').textContent = `Manche ${r.manche} sur ${p.totalManches} terminée`;
      $('finTitre').innerHTML = `🏆 ${moi ? '<span class="gagnant">Tu gagnes</span> la manche !' : `<span class="gagnant">${esc(nom(r.gagnant))}</span> gagne la manche !`}<br><small class="discret">${ligneManche}</small>`;
      $('finTete').innerHTML = '<tr><th>Joueur</th><th>Lettres</th><th>Victoire</th><th>Manche</th><th>Cumul</th></tr>';
      const lignes = r.lignes.slice().sort((a, b) => b.cumul - a.cumul);
      $('finScores').innerHTML = lignes.map((l) => `<tr class="${l.id === r.gagnant ? 'gagne' : ''}"><td>${esc(nom(l.id))}${l.id === E.id ? ' (toi)' : ''}</td><td>${l.lettres}</td><td>${l.victoire}</td><td>${l.total}</td><td class="cumul">${l.cumul}</td></tr>`).join('');
      const hote = joueur(s.hote), peut = s.hote === E.id || !hote || !hote.connecte;
      const premier = p.ordre[r.manche % p.ordre.length];
      $('btnSuivante').textContent = `Manche ${r.manche + 1} sur ${p.totalManches}`;
      $('btnSuivante').classList.toggle('cache', !peut); $('btnSuivante').disabled = false;
      $('finAide').textContent = (peut ? '' : 'L’organisateur va lancer la manche suivante. ') + `${premier === E.id ? 'Tu commences' : nom(premier) + ' commence'} la prochaine manche.`;
    } else {
      const g = p.final.gagnants;
      $('finEtape').innerHTML = `Partie terminée · Manche ${r.manche} : ${ligneManche}`;
      $('finTitre').innerHTML = g.length > 1
        ? `🤝 Ex æquo : <span class="gagnant">${g.map((id) => esc(nom(id))).join(' et ')}</span> !`
        : `🏆 ${g[0] === E.id ? '<span class="gagnant">Tu remportes la partie !</span>' : `<span class="gagnant">${esc(nom(g[0]))}</span> remporte la partie !`}`;
      $('finTete').innerHTML = `<tr><th>Joueur</th>${[1, 2, 3].map((k) => `<th>M${k}</th>`).join('')}<th>Total</th></tr>`;
      $('finScores').innerHTML = p.final.classement.map((c) => `<tr class="${g.includes(c.id) ? 'premier' : ''}"><td>${g.includes(c.id) ? '🏆 ' : ''}${esc(nom(c.id))}${c.id === E.id ? ' (toi)' : ''}</td>${[0, 1, 2].map((k) => `<td>${c.manches[k] != null ? c.manches[k] : '–'}</td>`).join('')}<td class="cumul">${c.total}</td></tr>`).join('');
      $('btnSuivante').textContent = 'Revanche'; $('btnSuivante').classList.remove('cache');
      const co = s.joueurs.filter((j) => j.connecte).length;
      $('btnSuivante').disabled = co < 2;
      $('finAide').textContent = co < 2 ? 'Il faut au moins 2 joueurs connectés.' : 'Nouvelle partie dans ce salon, scores remis à zéro.';
    }
    $('fin').classList.remove('cache');
  }
  $('btnSuivante').onclick = () => {
    $('btnSuivante').disabled = true;
    envoyer({ t: E.s && E.s.etat === 'final' ? 'revanche' : 'suivante' });
    setTimeout(() => { if (E.s && E.s.etat !== 'jeu') $('btnSuivante').disabled = false; }, 1500);
  };

  // ---------- accueil / salon ----------
  $('btnCreer').onclick = () => {
    const pseudo = $('pseudoAccueil').value.trim(); $('erreurAccueil').textContent = '';
    if (pseudo.length < 2) { $('erreurAccueil').textContent = 'Choisis un pseudo de 2 à 16 caractères.'; return; }
    st.set('mam_pseudo', pseudo);
    const go = () => envoyer({ t: 'creer', pseudo });
    if (E.ws && E.ws.readyState === 1) go(); else connecter(go);
  };
  $('pseudoAccueil').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnCreer').click(); });
  $('btnRejoindre').onclick = () => {
    const pseudo = $('pseudoRejoindre').value.trim(); $('erreurRejoindre').textContent = '';
    if (pseudo.length < 2) { $('erreurRejoindre').textContent = 'Choisis un pseudo de 2 à 16 caractères.'; return; }
    const go = () => envoyer({ t: 'rejoindre', code: E.code, pseudo });
    if (E.ws && E.ws.readyState === 1) go(); else connecter(go);
  };
  $('pseudoRejoindre').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnRejoindre').click(); });
  $('btnCopier').onclick = async () => { const v = $('lienInvitation').value; try { await navigator.clipboard.writeText(v); } catch (e) { $('lienInvitation').select(); document.execCommand('copy'); } toast('Lien copié !'); };
  $('selTheme').onchange = () => envoyer({ t: 'reglages', theme: $('selTheme').value });
  $('selDiff').onchange = () => envoyer({ t: 'reglages', difficulte: $('selDiff').value });
  $('btnLancer').onclick = () => { $('btnLancer').disabled = true; envoyer({ t: 'lancer' }); };
  $('btnQuitter').onclick = () => { if (!confirm('Quitter ce salon ?')) return; envoyer({ t: 'quitter' }); st.del('mam_' + E.code); E.code = null; E.id = null; location.href = location.pathname; };

  // ---------- démarrage ----------
  $('pseudoAccueil').value = st.get('mam_pseudo') || '';
  const code = (new URLSearchParams(location.search).get('salon') || '').toUpperCase();
  if (code) { E.code = code; afficher('rejoindre'); $('codeRejoindre').textContent = code; $('formRejoindre').classList.add('cache'); connecter(); }
  else afficher('accueil');
})();
