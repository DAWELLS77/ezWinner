/**
 * ezWinner — Historique de performance du modèle xG — Google Apps Script
 *
 * À installer comme NOUVEAU fichier « XgHistory.gs » dans le projet
 * Apps Script existant (votes + LiveScores + XgAnalyser). Ne remplace rien.
 * Réutilise xgCompute_(), xgFetch_() et XG_LEAGUE_PATTERNS de XgAnalyser.gs.
 * Aucune clé dans ce fichier (PITCHAPI_KEY reste en propriété de script).
 *
 * Branchement dans Code.gs : dans doGet(e), ajouter AVANT le retour votes :
 *   if (e && e.parameter && e.parameter.action === 'xghistory')
 *     return xgHistoryResponse_();
 * puis redéployer le déploiement EXISTANT en nouvelle version (même URL).
 *
 * Activation (une seule fois) : exécuter manuellement xgHistorySetup()
 * dans l'éditeur. Elle crée la feuille d'historique et un déclencheur
 * quotidien (6 h–7 h, heure du projet) qui :
 *   1. enregistre les prédictions des matchs à venir (horodatées,
 *      uniquement si le coup d'envoi est dans plus de 2 h : jamais
 *      d'enregistrement après le début du match) ;
 *   2. règle les prédictions passées avec les scores PitchAPI.
 *
 * Stockage : onglet « xG Historique » du classeur actif si le projet est
 * lié à un classeur, sinon classeur créé « ezWinner xG Historique »
 * (son ID est gardé en propriété de script XG_HISTORY_SHEET_ID).
 *
 * Quota PitchAPI : l'enregistrement réutilise xgCompute_() (cache 6 h
 * partagé avec l'onglet Analyser) ; le règlement ajoute au plus
 * 1 catalogue + 1 appel matchs par ligue retenue, une fois par jour.
 */

var XG_HISTORY_TAB = 'xG Historique';
var XG_HISTORY_HEADERS = ['key', 'recorded_at', 'match_date', 'league',
  'home', 'away', 'favored', 'edge', 'prob_fav',
  'score_home', 'score_away', 'fav_won'];

function xgHistorySheet_() {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var id = props.getProperty('XG_HISTORY_SHEET_ID');
    if (id) {
      try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
    }
    if (!ss) {
      ss = SpreadsheetApp.create('ezWinner xG Historique');
      props.setProperty('XG_HISTORY_SHEET_ID', ss.getId());
    }
  }
  var sheet = ss.getSheetByName(XG_HISTORY_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(XG_HISTORY_TAB);
    sheet.appendRow(XG_HISTORY_HEADERS);
  }
  return sheet;
}

// Même modèle que le client (Poisson multiplicatif prudent, plafonné
// 8 %–92 %) pour que la probabilité enregistrée soit celle affichée.
function xgHistoryProbFav_(m) {
  var h = m.homeStats && m.homeStats.last20;
  var a = m.awayStats && m.awayStats.last20;
  if (!h || !a) return null;
  var AVG = 1.35, SHRINK = 0.85, RHO = -0.08;
  var lh = SHRINK * (h.xgf * a.xga / AVG) + (1 - SHRINK) * AVG;
  var la = SHRINK * (a.xgf * h.xga / AVG) + (1 - SHRINK) * AVG;
  function pois(l, k) {
    var p = Math.exp(-l);
    for (var i = 1; i <= k; i++) p *= l / i;
    return p;
  }
  var ph = 0, pd = 0, pa = 0;
  for (var i = 0; i <= 10; i++) {
    for (var k = 0; k <= 10; k++) {
      var p = pois(lh, i) * pois(la, k);
      if (i === 0 && k === 0) p *= 1 - lh * la * RHO;
      else if (i === 0 && k === 1) p *= 1 + lh * RHO;
      else if (i === 1 && k === 0) p *= 1 + la * RHO;
      else if (i === 1 && k === 1) p *= 1 - RHO;
      if (i > k) ph += p; else if (i === k) pd += p; else pa += p;
    }
  }
  var fav = (m.favored === m.home ? ph : pa) / (ph + pd + pa);
  return Math.round(Math.min(0.92, Math.max(0.08, fav)) * 1000) / 1000;
}

function xgHistoryRecord_() {
  var sheet = xgHistorySheet_();
  var last = sheet.getLastRow();
  var known = {};
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
      known[r[0]] = true;
    });
  }
  var data = xgCompute_();
  if (!data || data.error || !data.matches) return 0;
  var now = Date.now();
  var rows = [];
  data.matches.forEach(function (m) {
    var t = Date.parse(m.date);
    // Uniquement avant le match, avec marge : prédiction honnête.
    if (!(t > now + 2 * 3600 * 1000)) return;
    var key = m.date + '|' + m.home + '|' + m.away;
    if (known[key]) return;
    rows.push([key, new Date().toISOString(), m.date, m.league,
      m.home, m.away, m.favored, m.edge, xgHistoryProbFav_(m), '', '', '']);
  });
  if (rows.length) {
    sheet.getRange(last + 1, 1, rows.length, XG_HISTORY_HEADERS.length)
      .setValues(rows);
  }
  return rows.length;
}

function xgHistorySettle_() {
  var sheet = xgHistorySheet_();
  var last = sheet.getLastRow();
  if (last <= 1) return 0;
  var values = sheet.getRange(2, 1, last - 1, XG_HISTORY_HEADERS.length)
    .getValues();
  var now = Date.now();
  var pending = values.some(function (r) {
    return r[11] === '' && Date.parse(r[2]) < now - 3 * 3600 * 1000;
  });
  if (!pending) return 0;

  var key = PropertiesService.getScriptProperties()
    .getProperty('PITCHAPI_KEY');
  if (!key) return 0;
  var catalogue = xgFetch_('/v1/leagues', key);
  if (!catalogue) return 0;
  var leagues = Array.isArray(catalogue) ? catalogue
    : (catalogue.leagues || []);

  // Scores finaux par clé date|domicile|extérieur (même format que
  // l'enregistrement : time_utc PitchAPI + noms d'équipes PitchAPI).
  var scores = {};
  XG_LEAGUE_PATTERNS.forEach(function (re) {
    var hits = leagues.filter(function (l) {
      return re.test(l.name || '') && !XG_LEAGUE_EXCLUDE.test(l.name || '');
    });
    hits.sort(function (a, b) {
      return (a.name || '').length - (b.name || '').length;
    });
    var league = hits[0];
    if (!league) return;
    var seasons = (league.seasons || []).slice(-1);
    var path = '/v1/leagues/' + league.id + '/matches?status=all' +
      (seasons.length ? '&season=' + encodeURIComponent(seasons[0]) : '');
    var data = xgFetch_(path, key);
    ((data && data.matches) || []).forEach(function (m) {
      if (m.score_home == null || m.score_away == null) return;
      if (!m.home_team || !m.away_team) return;
      scores[m.time_utc + '|' + m.home_team.name + '|' + m.away_team.name] =
        [m.score_home, m.score_away];
    });
  });

  var settled = 0;
  values.forEach(function (r, idx) {
    if (r[11] !== '') return;
    var s = scores[r[0]];
    if (!s) return;
    var favWon = (r[6] === r[4] && s[0] > s[1]) ||
                 (r[6] === r[5] && s[1] > s[0]);
    sheet.getRange(idx + 2, 10, 1, 3).setValues([[s[0], s[1], favWon]]);
    settled++;
  });
  return settled;
}

// Déclencheur quotidien + exécutable manuellement pour tester.
function xgHistoryDaily() {
  var recorded = xgHistoryRecord_();
  var settled = xgHistorySettle_();
  Logger.log('xG historique : ' + recorded + ' prédiction(s) enregistrée(s), ' +
    settled + ' réglée(s).');
}

// À exécuter UNE fois manuellement dans l'éditeur après installation.
function xgHistorySetup() {
  xgHistorySheet_();
  var exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'xgHistoryDaily';
  });
  if (!exists) {
    ScriptApp.newTrigger('xgHistoryDaily')
      .timeBased().everyDays(1).atHour(6).create();
  }
  xgHistoryDaily();
  Logger.log('xG historique activé : déclencheur quotidien 6 h–7 h.');
}

function xgHistoryResponse_() {
  var sheet = xgHistorySheet_();
  var last = sheet.getLastRow();
  var settled = [], pending = 0;
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, XG_HISTORY_HEADERS.length).getValues()
      .forEach(function (r) {
        if (r[11] === '') { pending++; return; }
        settled.push({
          date: r[2], league: r[3], home: r[4], away: r[5],
          favored: r[6], edge: Number(r[7]), probFav: Number(r[8]),
          scoreHome: r[9], scoreAway: r[10], favWon: r[11] === true
        });
      });
  }
  settled.sort(function (a, b) {
    return Date.parse(a.date) - Date.parse(b.date);
  });
  return ContentService.createTextOutput(JSON.stringify({
    updated: new Date().toISOString(),
    pending: pending,
    settled: settled
  })).setMimeType(ContentService.MimeType.JSON);
}
