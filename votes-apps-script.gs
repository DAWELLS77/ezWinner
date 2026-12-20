/**
 * Compteurs de votes ezWinner — Google Apps Script
 *
 * Déploiement : Extensions > Apps Script dans le Google Sheets des votes,
 * coller ce fichier, puis Déployer > Application web
 * (exécuter en tant que : moi, accès : tout le monde).
 * Coller l'URL obtenue dans VOTE_URL dans index.html.
 *
 * Protections :
 * - seules les variations -1, 0, +1 sont acceptées ; up et down ensemble
 *   uniquement en sens inverse (-1/+1 ou +1/-1), cas du changement de vote
 * - identifiant de ticket limité en longueur et en caractères
 * - verrou LockService : pas d'écritures simultanées qui écrasent les compteurs
 * - les compteurs ne descendent jamais sous 0
 */

var SHEET_NAME = 'votes';
var MAX_ID_LENGTH = 200;

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
}

function readCounts_(sh) {
  var values = sh.getDataRange().getValues();
  var counts = {};
  for (var i = 0; i < values.length; i++) {
    var id = String(values[i][0] || '');
    if (id) counts[id] = { up: Number(values[i][1]) || 0, down: Number(values[i][2]) || 0, row: i + 1 };
  }
  return counts;
}

function doGet() {
  var counts = readCounts_(sheet_());
  var out = {};
  Object.keys(counts).forEach(function (id) {
    out[id] = { up: counts[id].up, down: counts[id].down };
  });
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var id = String(body.id || '');
    var up = Number(body.up) || 0;
    var down = Number(body.down) || 0;

    var validDelta = function (n) { return n === -1 || n === 0 || n === 1; };
    if (!id || id.length > MAX_ID_LENGTH || /[\u0000-\u001f]/.test(id) ||
        !validDelta(up) || !validDelta(down) || (up !== 0 && up === down)) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'invalid' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var sh = sheet_();
    var counts = readCounts_(sh);
    var cur = counts[id] || { up: 0, down: 0, row: sh.getLastRow() + 1 };
    var nextUp = Math.max(0, cur.up + up);
    var nextDown = Math.max(0, cur.down + down);
    sh.getRange(cur.row, 1, 1, 3).setValues([[id, nextUp, nextDown]]);

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, up: nextUp, down: nextDown }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
