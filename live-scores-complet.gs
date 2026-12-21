/**
 * ezWinner — scores en direct automatiques (ESPN, gratuit sans clé)
 *
 * Source : API publique ESPN (site.api.espn.com), NON officielle,
 * gratuite et sans clé. Elle remplace API-Football (compte suspendu
 * le 2026-12-21 malgré 0/100 requêtes utilisées). Couverture plus
 * étroite qu'API-Football : les ligues mineures/exotiques peuvent
 * être absentes. Secours : si ESPN ne trouve pas un match cherché,
 * Highlightly (plan gratuit BASIC, 100 requêtes/jour) est interrogé
 * une fois par date, clé lue dans la propriété de script
 * HIGHLIGHTLY_KEY (absente = secours inactif). Si les deux sources
 * échouent, la ligne est laissée intacte — jamais de faux règlement.
 *
 * Installation :
 * 1. Remplacer le contenu de LiveScores.gs par ce fichier.
 * 2. Le déclencheur existant (toutes les 15 minutes) continue de
 *    fonctionner ; sinon exécuter installLiveScoresTrigger() une fois.
 * Aucune clé requise pour ESPN ; HIGHLIGHTLY_KEY optionnelle (secours).
 *
 * updateLiveScores() tourne toutes les 15 minutes entre 7h et minuit
 * (heure d'Haïti) : il lit les lignes du jour et de la veille non
 * terminées, cherche les matchs chez ESPN (d'abord le flux « all »,
 * puis les ligues une à une seulement si des matchs restent
 * introuvables, arrêt dès que tous sont trouvés), met à jour
 * score1..score4 et le statut (En cours / Gagné / Perdu).
 *
 * Phase 5 BIG TIKETS : traite aussi l'onglet « BIG TIKETS » du même
 * classeur (match1..match8, score1..score8). La date de chaque match
 * est dateN si renseignée, sinon la date de la ligne — un combiné de
 * week-end ou LDC peut donc s'étaler sur plusieurs jours. L'onglet
 * montante DOIT rester le premier onglet du classeur. Si l'onglet
 * BIG TIKETS n'existe pas encore, il est simplement ignoré.
 *
 * Phase 5b NBA + Correct score : traite aussi les onglets « NBA » et
 * « Correct score » (mêmes en-têtes que la montante, 4 matchs).
 * NBA : scores via l'endpoint public ESPN basketball/nba (même hôte
 * site.web.api.espn.com que le foot, gratuit sans clé, non officiel).
 * Pronos reconnus : V1/V2 (vainqueur), handicap (ex. « Pick: V1 -5,5 »,
 * « Handicap V2 +3,5 »), total de points (« Plus de 224,5 points »,
 * « Over 224.5 », « Moins de ... », « Under ... »). Égalité sur un
 * handicap/total entier = remboursé (↩️), jamais compté gagné/perdu.
 * Correct score : score exact (ex. « Pick: 2-1 ») comparé au score
 * final ; perdu dès qu'une équipe dépasse le score annoncé.
 * Onglet absent = ignoré, comme BIG TIKETS.
 */

var ESPN_BASE = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer';
var TZ = 'America/Port-au-Prince';

// Slugs de ligues ESPN vérifiés le 2026-12-21 (HTTP 200, structure
// valide). Ordre = probabilité dans les tickets, pour arrêter tôt.
var ESPN_LEAGUES = [
  'eng.1', 'eng.2', 'eng.3', 'eng.4', 'eng.5', 'eng.fa',
  'eng.league_cup', 'por.1', 'esp.1', 'esp.2', 'ita.1', 'ita.2',
  'ger.1', 'ger.2', 'fra.1', 'fra.2', 'ned.1', 'bel.1', 'sco.1',
  'sco.2', 'tur.1', 'ksa.1', 'nga.1', 'uefa.champions',
  'uefa.europa', 'uefa.europa.conf', 'esp.copa_del_rey',
  'ita.coppa_italia', 'ger.dfb_pokal', 'fra.coupe_de_france',
  'aut.1', 'sui.1', 'gre.1', 'cze.1', 'den.1', 'nor.1', 'swe.1',
  'rus.1', 'bra.1', 'arg.1', 'uru.1', 'col.1', 'per.1', 'ecu.1',
  'par.1', 'bol.1', 'ven.1', 'mex.1', 'usa.1', 'crc.1', 'hon.1',
  'jam.1', 'jpn.1', 'aus.1', 'rsa.1', 'gha.1', 'ind.1', 'tha.1',
  'chi.1'
];

function installLiveScoresTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'updateLiveScores') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('updateLiveScores').timeBased().everyMinutes(15).create();
}

function updateLiveScores() {
  var now = new Date();
  var hour = Number(Utilities.formatDate(now, TZ, 'H'));
  // 2h-7h : rien ne se joue, on économise le quota. 0h-2h : on tourne
  // pour la fin des matchs NBA de la côte ouest (Highlightly, lui,
  // n'est interrogé qu'à partir de 7h pour préserver son quota).
  if (hour >= 2 && hour < 7) return;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dates = {
    today: Utilities.formatDate(now, TZ, 'yyyy-MM-dd'),
    yesterday: Utilities.formatDate(new Date(now.getTime() - 86400000), TZ, 'yyyy-MM-dd'),
    tomorrow: Utilities.formatDate(new Date(now.getTime() + 86400000), TZ, 'yyyy-MM-dd')
  };
  // Montante : premier onglet, 4 matchs foot. BIG TIKETS : onglet
  // nommé, 8 matchs foot. Correct score : 4 matchs foot, score exact.
  // NBA : 4 matchs basket. Onglet absent = ignoré.
  updateLiveScoresSheet_(ss.getSheets()[0], 4, hour, dates, 'soccer');
  var big = ss.getSheetByName('BIG TIKETS');
  if (big) updateLiveScoresSheet_(big, 8, hour, dates, 'soccer');
  var cs = ss.getSheetByName('Correct score');
  if (cs) updateLiveScoresSheet_(cs, 4, hour, dates, 'correct');
  var nba = ss.getSheetByName('NBA');
  if (nba) updateLiveScoresSheet_(nba, 4, hour, dates, 'nba');
}

function updateLiveScoresSheet_(sheet, maxMatches, hour, dates, mode) {
  if (!sheet) return;
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;
  var header = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var col = {};
  header.forEach(function (h, i) { col[h] = i; });
  if (col['date'] === undefined || col['match1'] === undefined) return;

  function matchDate(row, n) {
    var d = col['date' + n] === undefined ? '' : formatCellDate_(values[row][col['date' + n]]);
    return d || formatCellDate_(values[row][col['date']]);
  }

  // Lignes à traiter : au moins un match hier/aujourd'hui non terminé,
  // ou demain tant qu'un score n'a pas encore son heure de coup d'envoi.
  var pending = [];
  for (var r = 1; r < values.length; r++) {
    var matches = [];
    for (var n = 1; n <= maxMatches; n++) {
      var name = col['match' + n] === undefined ? '' :
        String(values[r][col['match' + n]] || '').trim();
      if (name) matches.push(n);
    }
    if (!matches.length) continue;
    var relevant = matches.some(function (n) {
      var d = matchDate(r, n);
      if (d === dates.today || d === dates.yesterday) {
        var s = col['score' + n] === undefined ? '' :
          String(values[r][col['score' + n]] || '');
        return !/^FT/.test(s) && !/^2UP/.test(s);
      }
      if (d === dates.tomorrow) {
        var s2 = col['score' + n] === undefined ? '' :
          String(values[r][col['score' + n]] || '').trim();
        return s2 === '' || s2 === 'Not started';
      }
      return false;
    });
    // Une ligne déjà perdue/gagnée mais avec des matchs restants non FT
    // continue d'être suivie pour afficher les scores finaux.
    if (relevant) pending.push({ row: r, matches: matches });
  }
  if (!pending.length) return;

  // Fixtures par date de match (un BIG TIKET peut couvrir 2 jours).
  var wantedByDate = {};
  pending.forEach(function (p) {
    p.matches.forEach(function (n) {
      var d = matchDate(p.row, n);
      if (d !== dates.today && d !== dates.yesterday && d !== dates.tomorrow) return;
      if (d === dates.yesterday && hour >= 12) return;
      (wantedByDate[d] = wantedByDate[d] || []).push(
        String(values[p.row][col['match' + n]]));
    });
  });
  var fixturesByDate = {};
  Object.keys(wantedByDate).forEach(function (d) {
    fixturesByDate[d] = mode === 'nba'
      ? fetchNbaFixtures_(d)
      : fetchFixturesEspn_(d, wantedByDate[d], hour);
  });
  // NBA : un match du soir (heure US) peut être rangé par ESPN sous la
  // date de la veille ou du lendemain selon le fuseau. On prépare les
  // dates voisines en secours, utilisées seulement si la date exacte
  // ne donne rien (évite de confondre deux matchs des mêmes équipes
  // deux jours de suite).
  var nbaAdjacentByDate = {};
  if (mode === 'nba') {
    Object.keys(wantedByDate).forEach(function (d) {
      var base = new Date(d + 'T12:00:00Z').getTime();
      nbaAdjacentByDate[d] = fetchNbaFixtures_(
        Utilities.formatDate(new Date(base - 86400000), 'UTC', 'yyyy-MM-dd')
      ).concat(fetchNbaFixtures_(
        Utilities.formatDate(new Date(base + 86400000), 'UTC', 'yyyy-MM-dd')));
    });
  }

  pending.forEach(function (p) {
    var results = []; // 'won' | 'lost' | 'pending' par match
    var anyFixture = false;
    p.matches.forEach(function (n) {
      var d = matchDate(p.row, n);
      var fixtures = fixturesByDate[d] || [];
      var matchName = String(values[p.row][col['match' + n]]);
      var pick = col['prono' + n] === undefined ? '' :
        String(values[p.row][col['prono' + n]] || '');
      var oldScore = col['score' + n] === undefined ? '' :
        String(values[p.row][col['score' + n]] || '');
      // Match hors fenêtre hier/demain ou déjà tranché définitivement :
      // on déduit le résultat du score existant, sans appel API.
      if (!fixtures.length) {
        if (/🟢/.test(oldScore)) results.push('won');
        else if (/🔴/.test(oldScore)) results.push('lost');
        else results.push('pending');
        return;
      }
      var fx = mode === 'nba'
        ? findNbaFixture_(fixtures, matchName) ||
          findNbaFixture_(nbaAdjacentByDate[d] || [], matchName)
        : findFixture_(fixtures, matchName);
      if (fx) anyFixture = true;
      var info = mode === 'nba' ? nbaScoreInfo_(fx, pick, oldScore)
        : mode === 'correct' ? correctScoreInfo_(fx, pick, oldScore)
        : scoreInfo_(fx, pick, oldScore);
      if (info.text && info.text !== oldScore && col['score' + n] !== undefined) {
        sheet.getRange(p.row + 1, col['score' + n] + 1).setValue(info.text);
      }
      results.push(info.result);
    });
    // Aucun match trouvé et aucun score déjà tranché : ligne intacte,
    // jamais de faux règlement.
    if (!anyFixture && results.every(function (x) { return x === 'pending'; })) return;
    var statut = null;
    if (results.indexOf('lost') >= 0) statut = 'Perdu';
    else if (results.length &&
        results.every(function (x) { return x === 'won' || x === 'push'; }) &&
        results.indexOf('won') >= 0) statut = 'Gagné';
    else statut = 'En cours'; // tout remboursé = reste « En cours »
    if (col['statut'] !== undefined &&
        String(values[p.row][col['statut']]) !== statut) {
      sheet.getRange(p.row + 1, col['statut'] + 1).setValue(statut);
    }
  });
}

function fetchEspnScoreboard_(slug, date) {
  var url = ESPN_BASE + '/' + slug + '/scoreboard?dates=' +
    date.replace(/-/g, '');
  try {
    var resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        'Accept': 'application/json',
        'Referer': 'https://www.espn.com/'
      }
    });
    if (resp.getResponseCode() !== 200) {
      Logger.log('ESPN ' + slug + ' ' + resp.getResponseCode());
      return [];
    }
    var data = JSON.parse(resp.getContentText());
    return (data.events || []).map(espnEventToFixture_).filter(Boolean);
  } catch (e) {
    Logger.log('ESPN ' + slug + ' erreur ' + e);
    return [];
  }
}

function fetchFixturesEspn_(date, wantedNames, hour) {
  var seen = {};
  var fixtures = [];
  function add(list) {
    list.forEach(function (fx) {
      if (!seen[fx.id]) { seen[fx.id] = true; fixtures.push(fx); }
    });
  }
  function allFound() {
    return wantedNames.every(function (name) {
      return !!findFixture_(fixtures, name);
    });
  }
  add(fetchEspnScoreboard_('all', date));
  for (var i = 0; i < ESPN_LEAGUES.length && !allFound(); i++) {
    add(fetchEspnScoreboard_(ESPN_LEAGUES[i], date));
  }
  if (!allFound() && (hour === undefined || hour >= 7)) {
    // Secours Highlightly : un appel par date (pagination plafonnée),
    // seulement pour les matchs qu'ESPN n'a pas trouvés, et jamais la
    // nuit (quota 100 req/jour à préserver pour la journée).
    add(fetchHighlightlyFixtures_(date, function () { return allFound(); }));
  }
  return fixtures;
}


/* ---------- Secours Highlightly (gratuit, clé en propriété) ---------- */

// Structure confirmée dans la documentation publique Highlightly
// (2026-12-21) : { data: [ { id, date, homeTeam:{name},
// awayTeam:{name}, state:{ description, clock,
// score:{ current:"3 - 1", penalties } } } ],
// pagination:{ totalCount, offset, limit } }.
// Le parsing reste défensif sur les variantes de score.
function fetchHighlightlyFixtures_(date, allFoundFn) {
  var key = '';
  try {
    key = PropertiesService.getScriptProperties()
      .getProperty('HIGHLIGHTLY_KEY') || '';
  } catch (e) { key = ''; }
  if (!key) return []; // secours inactif sans clé
  var fixtures = [];
  var offset = 0;
  var maxPages = 3; // plafond : 300 matchs/date, quota 100 req/jour
  for (var page = 0; page < maxPages; page++) {
    if (page > 0) Utilities.sleep(1100); // limite 1 req/sec
    var url = 'https://soccer.highlightly.net/matches?date=' + date +
      '&timezone=' + encodeURIComponent(TZ) +
      '&limit=100&offset=' + offset;
    var data;
    try {
      var resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { 'x-rapidapi-key': key, 'Accept': 'application/json' }
      });
      if (resp.getResponseCode() !== 200) {
        Logger.log('Highlightly ' + resp.getResponseCode());
        return fixtures;
      }
      data = JSON.parse(resp.getContentText());
    } catch (e) {
      Logger.log('Highlightly erreur ' + e);
      return fixtures;
    }
    var list = (data && data.data) || [];
    list.forEach(function (m) {
      var fx = highlightlyMatchToFixture_(m);
      if (fx) fixtures.push(fx);
    });
    var total = data && data.pagination &&
      Number(data.pagination.totalCount);
    offset += list.length;
    if (!list.length || (total && offset >= total)) break;
    // Arrêt dès que les matchs cherchés sont couverts par l'ensemble
    // ESPN + Highlightly déjà récupéré (vérifié par l'appelant via
    // allFoundFn après ajout — ici on ne peut pas le savoir, donc on
    // continue jusqu'au plafond seulement si la page était pleine).
    if (list.length < 100) break;
  }
  return fixtures;
}

function highlightlyMatchToFixture_(m) {
  if (!m || !m.homeTeam || !m.awayTeam) return null;
  var homeName = m.homeTeam.name || m.homeTeam.displayName || '';
  var awayName = m.awayTeam.name || m.awayTeam.displayName || '';
  if (!homeName || !awayName) return null;
  var state = m.state || {};
  var desc = String(state.description || '').toLowerCase();
  var short;
  if (desc.indexOf('not started') >= 0 ||
      desc.indexOf('to be announced') >= 0) short = 'NS';
  else if (desc.indexOf('first half') >= 0) short = '1H';
  else if (desc.indexOf('half time') >= 0) short = 'HT';
  else if (desc.indexOf('second half') >= 0) short = '2H';
  else if (desc.indexOf('extra time') >= 0) short = 'ET';
  else if (desc.indexOf('break time') >= 0) short = 'BT';
  else if (desc.indexOf('penalties') >= 0 &&
           desc.indexOf('finished') < 0) short = 'P';
  else if (desc.indexOf('finished after extra') >= 0) short = 'AET';
  else if (desc.indexOf('finished after penalties') >= 0) short = 'PEN';
  else if (desc.indexOf('finished') >= 0 ||
           desc.indexOf('awarded') >= 0) short = 'FT';
  else if (desc.indexOf('postponed') >= 0) short = 'PST';
  else if (desc.indexOf('cancel') >= 0) short = 'CANC';
  else if (desc.indexOf('abandon') >= 0) short = 'ABD';
  else if (desc.indexOf('suspended') >= 0 ||
           desc.indexOf('interrupted') >= 0) short = 'INT';
  else if (desc.indexOf('in progress') >= 0) short = 'LIVE';
  else short = 'NS';
  var goals = parseHighlightlyScore_(state.score);
  if (short === 'NS') goals = { home: null, away: null };
  var elapsed = parseInt(state.clock, 10);
  return {
    id: 'hl-' + String(m.id),
    teams: { home: { name: homeName }, away: { name: awayName } },
    goals: goals,
    fixture: {
      date: m.date || null,
      status: { short: short, elapsed: isNaN(elapsed) ? null : elapsed }
    }
  };
}

function parseHighlightlyScore_(score) {
  // Forme documentée : { current: "3 - 1", penalties: "6 - 4" }.
  // Défensif : chaîne "3 - 1", { home: 3, away: 1 }, [3, 1].
  var text = null;
  if (typeof score === 'string') text = score;
  else if (score && typeof score.current === 'string') text = score.current;
  if (text) {
    var m = text.match(/(\d+)\s*[-:]\s*(\d+)/);
    if (m) return { home: Number(m[1]), away: Number(m[2]) };
    return { home: null, away: null };
  }
  if (score && score.home !== undefined && score.away !== undefined) {
    var h = parseInt(score.home, 10), a = parseInt(score.away, 10);
    return { home: isNaN(h) ? null : h, away: isNaN(a) ? null : a };
  }
  if (score && score.length === 2) {
    var h2 = parseInt(score[0], 10), a2 = parseInt(score[1], 10);
    return { home: isNaN(h2) ? null : h2, away: isNaN(a2) ? null : a2 };
  }
  return { home: null, away: null };
}

// Convertit un événement ESPN vers la structure interne historique
// (celle d'API-Football) pour conserver correspondance et règlement.
function espnEventToFixture_(ev) {
  var comp = (ev.competitions || [])[0];
  if (!comp || !comp.competitors) return null;
  var home = null, away = null;
  comp.competitors.forEach(function (c) {
    if (c.homeAway === 'home') home = c;
    else if (c.homeAway === 'away') away = c;
  });
  if (!home || !away) return null;
  var type = (ev.status && ev.status.type) || {};
  var name = String(type.name || '');
  var short;
  if (name.indexOf('POSTPONED') >= 0) short = 'PST';
  else if (name.indexOf('CANCEL') >= 0) short = 'CANC';
  else if (name.indexOf('ABANDON') >= 0) short = 'ABD';
  else if (name.indexOf('HALFTIME') >= 0) short = 'HT';
  else if (name.indexOf('FIRST_HALF') >= 0) short = '1H';
  else if (name.indexOf('SECOND_HALF') >= 0) short = '2H';
  else if (name.indexOf('EXTRA_TIME') >= 0 || name.indexOf('OVERTIME') >= 0) short = 'ET';
  else if (name.indexOf('PENALT') >= 0 || name.indexOf('SHOOTOUT') >= 0) short = 'P';
  else if (name.indexOf('FINAL_AET') >= 0) short = 'AET';
  else if (name.indexOf('FINAL_PEN') >= 0) short = 'PEN';
  else if (type.completed || type.state === 'post') short = 'FT';
  else if (type.state === 'in') short = 'LIVE';
  else short = 'NS';
  var clock = String((ev.status && ev.status.displayClock) || '');
  var elapsed = parseInt(clock, 10);
  function goals(c) {
    if (short === 'NS') return null;
    var g = parseInt(c.score, 10);
    return isNaN(g) ? null : g;
  }
  return {
    id: String(ev.id),
    teams: {
      home: { name: home.team.displayName },
      away: { name: away.team.displayName }
    },
    goals: { home: goals(home), away: goals(away) },
    fixture: {
      date: ev.date,
      status: { short: short, elapsed: isNaN(elapsed) ? null : elapsed }
    }
  };
}

function formatCellDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v || '').trim().slice(0, 10);
}

/* ---------- Correspondance des noms d'équipes ---------- */

function normalize_(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(fc|cf|sc|ac|as|cd|ud|sd|rc|club|de|the|utd)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Mots qui distinguent deux clubs d'une même ville / famille :
// Manchester City ≠ Manchester United, Real Madrid ≠ Atlético Madrid.
// Ils ne comptent pas comme point commun, et s'ils diffèrent des deux
// côtés, ce n'est pas la même équipe.
var QUALIFIERS_ = ['city', 'united', 'rovers', 'wanderers', 'albion',
                   'athletic', 'atletico', 'real'];

// Orthographes différentes selon les sources : Neftchi/Neftci,
// Bakou/Baku, Gabala/Qabala... Deux mots longs à 1 lettre près
// comptent comme le même mot.
function editDist1_(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  var i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

function tokenSimilar_(a, b) {
  return a === b || (a.length >= 5 && b.length >= 5 && editDist1_(a, b));
}

function teamScore_(a, b) {
  var na = normalize_(a), nb = normalize_(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  var ta = na.split(' '), tb = nb.split(' ');
  var qa = ta.filter(function (t) { return QUALIFIERS_.indexOf(t) >= 0; });
  var qb = tb.filter(function (t) { return QUALIFIERS_.indexOf(t) >= 0; });
  if (qa.length && qb.length &&
      !qa.some(function (t) { return qb.indexOf(t) >= 0; })) return 0;
  if (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0) return 80;
  var common = ta.filter(function (t) {
    return t.length > 2 && QUALIFIERS_.indexOf(t) < 0 &&
      tb.some(function (u) { return tokenSimilar_(t, u); });
  }).length;
  if (!common) return 0;
  return 40 + 20 * common;
}

function findFixture_(fixtures, matchName) {
  var parts = matchName.split(/\s+-\s+/);
  if (parts.length < 2) return null;
  var home = parts[0], away = parts.slice(1).join(' - ');
  var best = null, bestScore = 0;
  fixtures.forEach(function (fx) {
    var s = teamScore_(home, fx.teams.home.name) + teamScore_(away, fx.teams.away.name);
    if (s > bestScore) { bestScore = s; best = fx; }
  });
  return bestScore >= 120 ? best : null;
}

/* ---------- Score + évaluation du prono ---------- */

function parsePick_(pick) {
  var p = String(pick || '').toUpperCase();
  var twoUp = p.indexOf('2UP') >= 0;
  var m = p.match(/(?:PICK\s*:?\s*)?(1X|X2|12|V1|V2|X|1|2)\b/);
  var code = m ? m[1] : null;
  if (code === 'V1') code = '1';
  if (code === 'V2') code = '2';
  var over = p.match(/PLUS DE\s*([0-9]+[.,][0-9]+)/);
  var under = p.match(/MOINS DE\s*([0-9]+[.,][0-9]+)/);
  var btts = /BTTS|LES DEUX.*MARQU/.test(p);
  return {
    code: code, twoUp: twoUp,
    over: over ? Number(over[1].replace(',', '.')) : null,
    under: under ? Number(under[1].replace(',', '.')) : null,
    btts: btts
  };
}

function pickWonAt_(pick, home, away) {
  // true / false si tranché à ce score, null si inconnu (prono non reconnu)
  if (pick.over !== null) return home + away > pick.over;
  if (pick.under !== null) return home + away < pick.under;
  if (pick.btts) return home > 0 && away > 0;
  switch (pick.code) {
    case '1': return home > away;
    case '2': return away > home;
    case 'X': return home === away;
    case '1X': return home >= away;
    case 'X2': return away >= home;
    case '12': return home !== away;
  }
  return null;
}

function scoreInfo_(fx, pickText, oldScore) {
  var st = fx.fixture.status.short;
  var elapsed = fx.fixture.status.elapsed;
  var home = fx.goals.home, away = fx.goals.away;
  var pick = parsePick_(pickText);
  var finished = ['FT', 'AET', 'PEN'].indexOf(st) >= 0;
  var live = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT'].indexOf(st) >= 0;

  // 2UP déjà acquis lors d'un passage précédent : il reste acquis.
  if (pick.twoUp && /2UP/.test(oldScore)) {
    return { text: oldScore, result: 'won' };
  }
  if (st === 'NS' || st === 'TBD') {
    // Pas encore commencé : on affiche l'heure du coup d'envoi
    // (heure d'Haïti) à la place de « Not started », dans la même
    // petite case score du ticket.
    var kickoff = fx.fixture.date
      ? Utilities.formatDate(new Date(fx.fixture.date), TZ, "H'h'mm")
      : '';
    return { text: kickoff ? '🕐 ' + kickoff : 'Not started', result: 'pending' };
  }
  if (['PST', 'CANC', 'ABD', 'WO', 'AWD'].indexOf(st) >= 0) {
    return { text: st, result: 'pending' };
  }
  if (home === null || away === null) return { text: oldScore, result: 'pending' };

  // 2UP : avance de 2 buts de l'équipe choisie = gagné immédiatement.
  if (pick.twoUp && live) {
    var diff = pick.code === '1' ? home - away : pick.code === '2' ? away - home : 0;
    if (diff >= 2) {
      return { text: '2UP ' + home + ' - ' + away + ' 🟢', result: 'won' };
    }
  }

  if (finished) {
    var won = pickWonAt_(pick, home, away);
    var emoji = won === null ? '' : won ? ' 🟢' : ' 🔴';
    return {
      text: 'FT ' + home + ' - ' + away + emoji,
      result: won === null ? 'pending' : won ? 'won' : 'lost'
    };
  }
  if (live) {
    var label = st === 'HT' ? 'HT' : (elapsed ? elapsed + "'" : st);
    var text = label + ' ' + home + ' - ' + away;
    // Pronos déjà tranchés en plein match : plus de buts, plus de
    // suspense. (Le 1X2, lui, peut toujours basculer.)
    if (pick.over !== null && home + away > pick.over) {
      return { text: text + ' 🟢', result: 'won' };
    }
    if (pick.under !== null && home + away > pick.under) {
      return { text: text + ' 🔴', result: 'lost' };
    }
    if (pick.btts && home > 0 && away > 0) {
      return { text: text + ' 🟢', result: 'won' };
    }
    return { text: text, result: 'pending' };
  }
  return { text: oldScore, result: 'pending' };
}

/* ---------- NBA (ESPN basketball, gratuit sans clé) ---------- */

// Endpoint public ESPN, même hôte que le foot (site.web.api.espn.com,
// qui contourne le 403 vu depuis Apps Script sur site.api.espn.com).
// Non officiel : peut changer sans préavis. Aucune clé, aucune carte.
// Structure d'événement identique au foot : competitions[0].competitors
// (homeAway, team.displayName, score), status.type (name/state/completed),
// status.period (quart-temps), status.displayClock (temps restant).
var ESPN_NBA_URL =
  'https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';

function fetchNbaFixtures_(date) {
  try {
    var resp = UrlFetchApp.fetch(
      ESPN_NBA_URL + '?dates=' + date.replace(/-/g, ''), {
        muteHttpExceptions: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          'Accept': 'application/json',
          'Referer': 'https://www.espn.com/'
        }
      });
    if (resp.getResponseCode() !== 200) {
      Logger.log('ESPN NBA ' + resp.getResponseCode());
      return [];
    }
    var data = JSON.parse(resp.getContentText());
    return (data.events || []).map(espnNbaEventToFixture_).filter(Boolean);
  } catch (e) {
    Logger.log('ESPN NBA erreur ' + e);
    return [];
  }
}

function espnNbaEventToFixture_(ev) {
  var comp = (ev.competitions || [])[0];
  if (!comp || !comp.competitors) return null;
  var home = null, away = null;
  comp.competitors.forEach(function (c) {
    if (c.homeAway === 'home') home = c;
    else if (c.homeAway === 'away') away = c;
  });
  if (!home || !away || !home.team || !away.team) return null;
  var status = ev.status || {};
  var type = status.type || {};
  var name = String(type.name || '');
  var short;
  if (name.indexOf('POSTPONED') >= 0) short = 'PST';
  else if (name.indexOf('CANCEL') >= 0) short = 'CANC';
  else if (name.indexOf('HALFTIME') >= 0) short = 'HT';
  else if (type.completed || type.state === 'post' ||
           name.indexOf('FINAL') >= 0) short = 'FT';
  else if (type.state === 'in' || name.indexOf('IN_PROGRESS') >= 0 ||
           name.indexOf('END_PERIOD') >= 0) short = 'LIVE';
  else short = 'NS';
  function points(c) {
    if (short === 'NS') return null;
    var g = parseInt(c.score, 10);
    return isNaN(g) ? null : g;
  }
  return {
    id: 'nba-' + String(ev.id),
    teams: {
      home: { name: home.team.displayName || home.team.name || '' },
      away: { name: away.team.displayName || away.team.name || '' }
    },
    goals: { home: points(home), away: points(away) },
    fixture: { date: ev.date, status: { short: short } },
    period: Number(status.period) || null,
    clock: String(status.displayClock || '')
  };
}

// Surnoms NBA : la correspondance exige le même surnom des deux côtés.
// Sans ça, « Los Angeles Lakers » matcherait « LA Clippers » sur les
// mots communs (los/angeles) — exactement la confusion à éviter.
var NBA_NICKNAMES_ = ['hawks', 'celtics', 'nets', 'hornets', 'bulls',
  'cavaliers', 'mavericks', 'nuggets', 'pistons', 'warriors',
  'rockets', 'pacers', 'clippers', 'lakers', 'grizzlies', 'heat',
  'bucks', 'timberwolves', 'pelicans', 'knicks', 'thunder', 'magic',
  '76ers', 'suns', 'blazers', 'kings', 'spurs', 'raptors', 'jazz',
  'wizards'];
var NBA_ABBREV_ = { atl: 'hawks', bos: 'celtics', bkn: 'nets',
  cha: 'hornets', chi: 'bulls', cle: 'cavaliers', dal: 'mavericks',
  den: 'nuggets', det: 'pistons', gsw: 'warriors', hou: 'rockets',
  ind: 'pacers', lac: 'clippers', lal: 'lakers', mem: 'grizzlies',
  mia: 'heat', mil: 'bucks', min: 'timberwolves', nop: 'pelicans',
  nyk: 'knicks', okc: 'thunder', orl: 'magic', phi: '76ers',
  phx: 'suns', por: 'blazers', sac: 'kings', sas: 'spurs',
  tor: 'raptors', uta: 'jazz', was: 'wizards', wsh: 'wizards' };

function nbaNickname_(name) {
  var tokens = normalize_(name).split(' ');
  for (var i = 0; i < tokens.length; i++) {
    if (NBA_NICKNAMES_.indexOf(tokens[i]) >= 0) return tokens[i];
    if (NBA_ABBREV_[tokens[i]]) return NBA_ABBREV_[tokens[i]];
  }
  return null;
}

function findNbaFixture_(fixtures, matchName) {
  var parts = matchName.split(/\s+-\s+/);
  if (parts.length < 2) return null;
  var homeNick = nbaNickname_(parts[0]);
  var awayNick = nbaNickname_(parts.slice(1).join(' - '));
  if (homeNick && awayNick) {
    for (var i = 0; i < fixtures.length; i++) {
      var fx = fixtures[i];
      if (nbaNickname_(fx.teams.home.name) === homeNick &&
          nbaNickname_(fx.teams.away.name) === awayNick) return fx;
    }
    return null; // surnoms connus mais match absent : pas de devinette
  }
  // Surnom inconnu (nom inhabituel dans la feuille) : correspondance
  // générique mais seuil relevé pour éviter les faux positifs.
  var best = null, bestScore = 0;
  fixtures.forEach(function (fx) {
    var s = teamScore_(parts[0], fx.teams.home.name) +
      teamScore_(parts.slice(1).join(' - '), fx.teams.away.name);
    if (s > bestScore) { bestScore = s; best = fx; }
  });
  return bestScore >= 160 ? best : null;
}

// Pronos NBA reconnus (format libre, tolérant) :
//   V1 / V2 / 1 / 2                  vainqueur du match
//   V1 -5,5 · Handicap V2 +3,5       handicap (points)
//   Plus de 224,5 points · Over 224.5 · Moins de ... · Under ...
// Tout le reste = non reconnu, jamais réglé au hasard.
function parseNbaPick_(pick) {
  var p = String(pick || '').toUpperCase().replace(',', '.');
  var over = p.match(/(?:PLUS DE|OVER|\+)\s*([0-9]{2,3}(?:\.[0-9])?)\s*(?:POINTS|PTS)?/);
  var under = p.match(/(?:MOINS DE|UNDER)\s*([0-9]{2,3}(?:\.[0-9])?)\s*(?:POINTS|PTS)?/);
  if (over && /PLUS DE|OVER|POINTS|PTS/.test(p)) {
    return { type: 'over', line: Number(over[1]) };
  }
  if (under) return { type: 'under', line: Number(under[1]) };
  var side = p.match(/\b(V1|V2|1|2)\b/);
  var code = side ? (side[1] === 'V1' ? '1' : side[1] === 'V2' ? '2' : side[1]) : null;
  if (!code) return { type: null };
  var line = p.match(/([+-]\s*[0-9]+(?:\.[0-9])?)/);
  if (line) {
    return { type: 'handicap', code: code,
             line: Number(line[1].replace(/\s/g, '')) };
  }
  return { type: 'moneyline', code: code };
}

function nbaPickResult_(pick, home, away) {
  // 'won' | 'lost' | 'push' | null (non reconnu)
  if (pick.type === 'over') {
    return home + away > pick.line ? 'won'
      : home + away === pick.line ? 'push' : 'lost';
  }
  if (pick.type === 'under') {
    return home + away < pick.line ? 'won'
      : home + away === pick.line ? 'push' : 'lost';
  }
  if (pick.type === 'handicap') {
    var adj = pick.code === '1' ? home + pick.line - away
                                : away + pick.line - home;
    return adj > 0 ? 'won' : adj === 0 ? 'push' : 'lost';
  }
  if (pick.type === 'moneyline') {
    if (home === away) return 'push'; // impossible en NBA, par prudence
    var homeWon = home > away;
    return (pick.code === '1') === homeWon ? 'won' : 'lost';
  }
  return null;
}

function nbaScoreInfo_(fx, pickText, oldScore) {
  if (!fx) {
    if (/🟢/.test(oldScore)) return { text: oldScore, result: 'won' };
    if (/🔴/.test(oldScore)) return { text: oldScore, result: 'lost' };
    return { text: oldScore, result: 'pending' };
  }
  var st = fx.fixture.status.short;
  var home = fx.goals.home, away = fx.goals.away;
  var pick = parseNbaPick_(pickText);
  if (st === 'NS') {
    var tip = fx.fixture.date
      ? Utilities.formatDate(new Date(fx.fixture.date), TZ, "H'h'mm")
      : '';
    return { text: tip ? '🕐 ' + tip : 'Not started', result: 'pending' };
  }
  if (st === 'PST' || st === 'CANC') return { text: st, result: 'pending' };
  if (home === null || away === null) {
    return { text: oldScore, result: 'pending' };
  }
  if (st === 'FT') {
    var res = nbaPickResult_(pick, home, away);
    var emoji = res === 'won' ? ' 🟢' : res === 'lost' ? ' 🔴'
      : res === 'push' ? ' ↩️' : '';
    return {
      text: 'FT ' + home + ' - ' + away + emoji,
      result: res === null ? 'pending' : res
    };
  }
  // En direct : quart-temps + temps restant + score.
  var label = st === 'HT' ? 'Mi-temps'
    : fx.period > 4 ? 'Prol.' + (fx.period - 4)
    : 'Q' + (fx.period || '?');
  var text = label + (fx.clock && st !== 'HT' ? ' ' + fx.clock : '') +
    ' ' + home + ' - ' + away;
  // Total de points déjà tranché en plein match.
  if (pick.type === 'over' && home + away > pick.line) {
    return { text: text + ' 🟢', result: 'won' };
  }
  if (pick.type === 'under' && home + away > pick.line) {
    return { text: text + ' 🔴', result: 'lost' };
  }
  return { text: text, result: 'pending' };
}

/* ---------- Correct score (score exact foot) ---------- */

// Prono attendu : « Pick: 2-1 » (ou « Score exact 2-1 », « CS 2-1 »).
// Réglé au score final ; perdu dès qu'une équipe dépasse le score
// annoncé, car le score exact devient impossible.
function parseCorrectScorePick_(pick) {
  var m = String(pick || '').match(/(\d{1,2})\s*[-:]\s*(\d{1,2})/);
  if (!m) return null;
  return { home: Number(m[1]), away: Number(m[2]) };
}

function correctScoreInfo_(fx, pickText, oldScore) {
  if (!fx) {
    if (/🟢/.test(oldScore)) return { text: oldScore, result: 'won' };
    if (/🔴/.test(oldScore)) return { text: oldScore, result: 'lost' };
    return { text: oldScore, result: 'pending' };
  }
  var st = fx.fixture.status.short;
  var elapsed = fx.fixture.status.elapsed;
  var home = fx.goals.home, away = fx.goals.away;
  var pick = parseCorrectScorePick_(pickText);
  var finished = ['FT', 'AET', 'PEN'].indexOf(st) >= 0;
  var live = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT']
    .indexOf(st) >= 0;
  if (st === 'NS' || st === 'TBD') {
    var kickoff = fx.fixture.date
      ? Utilities.formatDate(new Date(fx.fixture.date), TZ, "H'h'mm")
      : '';
    return { text: kickoff ? '🕐 ' + kickoff : 'Not started',
             result: 'pending' };
  }
  if (['PST', 'CANC', 'ABD', 'WO', 'AWD'].indexOf(st) >= 0) {
    return { text: st, result: 'pending' };
  }
  if (home === null || away === null) {
    return { text: oldScore, result: 'pending' };
  }
  if (finished) {
    if (!pick) return { text: 'FT ' + home + ' - ' + away,
                         result: 'pending' };
    var won = home === pick.home && away === pick.away;
    return { text: 'FT ' + home + ' - ' + away + (won ? ' 🟢' : ' 🔴'),
             result: won ? 'won' : 'lost' };
  }
  if (live) {
    var label = st === 'HT' ? 'HT' : (elapsed ? elapsed + "'" : st);
    var text = label + ' ' + home + ' - ' + away;
    if (pick && (home > pick.home || away > pick.away)) {
      return { text: text + ' 🔴', result: 'lost' };
    }
    return { text: text, result: 'pending' };
  }
  return { text: oldScore, result: 'pending' };
}
