/**
 * ezWinner — Analyser xG (PitchAPI) — Google Apps Script
 *
 * À installer comme NOUVEAU fichier « XgAnalyser.gs » dans le projet
 * Apps Script existant (votes + LiveScores). Ne remplace rien.
 *
 * Clé : propriété de script PITCHAPI_KEY (jamais dans le code, jamais
 * dans le chat). Clé gratuite PitchAPI : 15 000 req/jour, sans carte.
 *
 * Branchement dans Code.gs : remplacer `function doGet() {` par
 * `function doGet(e) { if (e && e.parameter && e.parameter.action === 'xg')
 * return xgAnalyserResponse_();` puis redéployer le déploiement
 * EXISTANT en nouvelle version (même URL).
 *
 * Quota : résultat mis en cache 6 h. Un calcul = 1 catalogue +
 * 2 saisons × ligues retenues + tirs des matchs nécessaires
 * (plafonné à 600). Pire cas ~630 requêtes par calcul, 4 calculs/jour
 * max = ~2 520/jour, très loin des 15 000 gratuits.
 */

var XG_CACHE_KEY = 'ezw_xg_v1';
var XG_CACHE_SECONDS = 6 * 60 * 60;
var XG_MAX_SHOT_CALLS = 600;
var XG_UPCOMING_DAYS = 10;
// Ligues retenues par nom/pays (le catalogue PitchAPI fait foi :
// une ligue absente du catalogue est simplement ignorée et listée
// dans "leaguesMissing" du JSON).
// Patterns ancrés/durcis (2026-12-21) : /bundesliga/i avait matché
// « 2. Bundesliga ». Chaque pattern exclut les divisions inférieures
// et variantes (Serie B, Ligue 2, LaLiga 2/Hypermotion, Championship…).
// Noms réels confirmés en production : Liga Portugal, Saudi Pro League,
// Premier League, LaLiga, Serie A, Ligue 1, Eredivisie,
// Champions League, Europa League.
var XG_LEAGUE_PATTERNS = [
  /primeira|liga portugal/i, /saudi pro/i,
  /premier league/i, /la ?liga/i, /serie a/i, /bundesliga/i, /ligue 1/i,
  /eredivisie/i, /champions league/i, /europa league/i
];
// Divisions inférieures / homonymes à ne jamais retenir, même si un
// pattern ci-dessus les attrape (2. Bundesliga, Serie B, Ligue 2,
// LaLiga 2/Hypermotion, EFL Championship, Segunda Liga…).
var XG_LEAGUE_EXCLUDE =
  /(^|\s)(2\.|3\.)\s|serie b|ligue 2|la ?liga 2|hypermotion|championship|segunda|league (one|two)|eerste divisie/i;

function xgFetch_(path, key) {
  var res = UrlFetchApp.fetch('https://api.pitchapi.dev' + path, {
    headers: { 'X-API-KEY': key }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return null;
  try { return JSON.parse(res.getContentText()).data; } catch (e) { return null; }
}

function xgFetchAll_(paths, key) {
  var out = {};
  for (var i = 0; i < paths.length; i += 50) {
    var reqs = paths.slice(i, i + 50).map(function (p) {
      return { url: 'https://api.pitchapi.dev' + p,
               headers: { 'X-API-KEY': key }, muteHttpExceptions: true };
    });
    UrlFetchApp.fetchAll(reqs).forEach(function (res, j) {
      if (res.getResponseCode() !== 200) return;
      try { out[paths[i + j]] = JSON.parse(res.getContentText()).data; } catch (e) {}
    });
  }
  return out;
}

function xgRound_(n) { return Math.round(n * 100) / 100; }

// Statistiques d'une équipe sur ses derniers matchs dans un lieu donné.
// history : [{date, gf, ga, xgf, xga, big}] triés du plus récent au plus ancien.
function xgStats_(history) {
  function agg(list) {
    if (!list.length) return null;
    var s = { n: list.length, xgf: 0, xga: 0, gf: 0, ga: 0, big: 0 };
    list.forEach(function (m) {
      s.xgf += m.xgf; s.xga += m.xga; s.gf += m.gf; s.ga += m.ga; s.big += m.big;
    });
    return { n: s.n, xgf: xgRound_(s.xgf / s.n), xga: xgRound_(s.xga / s.n),
             diff: xgRound_((s.xgf - s.xga) / s.n),
             gf: xgRound_(s.gf / s.n), ga: xgRound_(s.ga / s.n),
             big: xgRound_(s.big / s.n) };
  }
  return { last10: agg(history.slice(0, 10)), last20: agg(history.slice(0, 20)) };
}

function xgForm_(history) {
  return history.slice(0, 5).map(function (m) {
    return m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'N';
  }).join('');
}

function xgCompute_() {
  var key = PropertiesService.getScriptProperties().getProperty('PITCHAPI_KEY');
  if (!key) return { error: 'PITCHAPI_KEY manquante dans les propriétés du script' };

  var catalogue = xgFetch_('/v1/leagues', key);
  if (!catalogue) return { error: 'Catalogue PitchAPI injoignable' };
  var leagues = Array.isArray(catalogue) ? catalogue : (catalogue.leagues || []);
  var chosen = [], missing = [];
  XG_LEAGUE_PATTERNS.forEach(function (re) {
    var hits = leagues.filter(function (l) {
      var name = l.name || '';
      return re.test(name) && !XG_LEAGUE_EXCLUDE.test(name) &&
        !chosen.some(function (c) { return c.id === l.id; });
    });
    // Préférer le nom exact (« Bundesliga ») à un nom composé.
    hits.sort(function (a, b) {
      var ea = re.test(a.name) && a.name.replace(re, '').trim() === '' ? 0 : 1;
      var eb = re.test(b.name) && b.name.replace(re, '').trim() === '' ? 0 : 1;
      return ea - eb || a.name.length - b.name.length;
    });
    if (hits[0]) chosen.push(hits[0]); else missing.push(String(re));
  });

  var now = Date.now(), horizon = now + XG_UPCOMING_DAYS * 864e5;
  var upcoming = [], playedByTeam = {}; // teamId -> [{...match, venue}]

  chosen.forEach(function (league) {
    var seasons = (league.seasons || []).slice(-2);
    if (!seasons.length) seasons = [null];
    seasons.forEach(function (season) {
      var path = '/v1/leagues/' + league.id + '/matches?status=all' +
        (season ? '&season=' + encodeURIComponent(season) : '');
      var data = xgFetch_(path, key);
      var matches = data && data.matches ? data.matches : [];
      matches.forEach(function (m) {
        var t = m.time_utc ? Date.parse(m.time_utc) : NaN;
        var played = m.score_home != null && m.score_away != null && t < now;
        if (!played && t >= now && t <= horizon) {
          upcoming.push({ id: m.id, league: league.name, date: m.time_utc,
                          home: m.home_team, away: m.away_team });
        } else if (played) {
          [[m.home_team, 'home', m.score_home, m.score_away],
           [m.away_team, 'away', m.score_away, m.score_home]].forEach(function (x) {
            var team = x[0]; if (!team || !team.id) return;
            (playedByTeam[team.id] = playedByTeam[team.id] || []).push({
              matchId: m.id, date: t, venue: x[1], gf: x[2], ga: x[3],
              homeId: m.home_team.id, awayId: m.away_team.id
            });
          });
        }
      });
    });
  });

  // Matchs dont il faut les tirs : 20 derniers domicile de chaque hôte
  // à venir + 20 derniers extérieur de chaque visiteur.
  var needed = {};
  upcoming.forEach(function (u) {
    [[u.home, 'home'], [u.away, 'away']].forEach(function (x) {
      (playedByTeam[x[0].id] || [])
        .filter(function (m) { return m.venue === x[1]; })
        .sort(function (a, b) { return b.date - a.date; })
        .slice(0, 20)
        .forEach(function (m) { needed[m.matchId] = m; });
    });
  });
  var neededIds = Object.keys(needed).slice(0, XG_MAX_SHOT_CALLS);
  var shotsByPath = xgFetchAll_(
    neededIds.map(function (id) { return '/v1/matches/' + id + '/shots'; }), key);

  var xgByMatch = {}; // matchId -> {teamId: {xg, big}}
  neededIds.forEach(function (id) {
    var data = shotsByPath['/v1/matches/' + id + '/shots'];
    var per = {};
    ((data && data.periods) || []).forEach(function (p) {
      (p.shots || []).forEach(function (s) {
        var t = per[s.team_id] = per[s.team_id] || { xg: 0, big: 0 };
        t.xg += Number(s.expected_goals) || 0;
        if ((Number(s.expected_goals) || 0) >= 0.30) t.big++;
      });
    });
    xgByMatch[id] = per;
  });

  function history(teamId, venue) {
    return (playedByTeam[teamId] || [])
      .filter(function (m) { return m.venue === venue && xgByMatch[m.matchId]; })
      .sort(function (a, b) { return b.date - a.date; })
      .slice(0, 20)
      .map(function (m) {
        var mine = xgByMatch[m.matchId][teamId] || { xg: 0, big: 0 };
        var oppId = m.homeId === teamId ? m.awayId : m.homeId;
        var opp = xgByMatch[m.matchId][oppId] || { xg: 0, big: 0 };
        return { gf: m.gf, ga: m.ga, xgf: mine.xg, xga: opp.xg, big: mine.big };
      });
  }
  function formHistory(teamId) {
    return (playedByTeam[teamId] || [])
      .sort(function (a, b) { return b.date - a.date; }).slice(0, 5);
  }

  var out = upcoming.map(function (u) {
    var hh = history(u.home.id, 'home'), ah = history(u.away.id, 'away');
    var hs = xgStats_(hh), as = xgStats_(ah);
    if (!hs.last20 || !as.last20) return null;
    var edge = xgRound_(hs.last20.diff - as.last20.diff);
    return {
      league: u.league, date: u.date,
      home: u.home.name, away: u.away.name,
      edge: edge, favored: edge >= 0 ? u.home.name : u.away.name,
      homeStats: hs, awayStats: as,
      homeForm: xgForm_(formHistory(u.home.id)),
      awayForm: xgForm_(formHistory(u.away.id))
    };
  }).filter(Boolean);
  out.sort(function (a, b) { return Math.abs(b.edge) - Math.abs(a.edge); });

  return {
    updated: new Date().toISOString(),
    source: 'PitchAPI (xG par tir)',
    leagues: chosen.map(function (l) { return l.name; }),
    leaguesMissing: missing,
    matches: out
  };
}

function xgAnalyserResponse_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(XG_CACHE_KEY);
  if (!hit) {
    hit = JSON.stringify(xgCompute_());
    try { cache.put(XG_CACHE_KEY, hit, XG_CACHE_SECONDS); } catch (e) {}
  }
  return ContentService.createTextOutput(hit)
    .setMimeType(ContentService.MimeType.JSON);
}
