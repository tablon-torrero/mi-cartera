/**
 * Puente entre la hoja "Cartera" y la app Mi Cartera.
 *
 * Instalación (una vez):
 *  1. En la hoja: Extensiones > Apps Script. Crea un archivo, pega este código y pon tu clave en TOKEN.
 *  2. Servicios (+) > Google Sheets API > Añadir (lee toda la hoja de una vez; sin él tarda minutos).
 *  3. Implementar > Nueva implementación > Aplicación web.
 *     Ejecutar como: yo · Quién tiene acceso: cualquier usuario. Autoriza el acceso.
 *  4. La dirección /exec y la clave van cifradas dentro del enlace privado de la app.
 * Solo responde a quien conozca TOKEN.
 *
 * Bloques que escribe en cada pestaña de empresa (desde la fila 7):
 *   op  = B:G  Operación, Fecha, Acciones, Precio, Comisión, Cambio
 *   div = P:Q  Fecha, Dividendo
 *   opt = S:U  Fecha, Prima, Cambio
 * Nunca toca las columnas con fórmulas.
 */
var TOKEN = '__TOKEN__';
var FIRST_ROW = 7;
var LAST_ROW = 1000;
var BLOCKS = { op: { col: 2, width: 6, a1: 'B7:G' }, div: { col: 16, width: 2, a1: 'P7:Q' }, opt: { col: 19, width: 3, a1: 'S7:U' } };
var SPECIAL = { Dashboard: 'A1:T12', Cartera: 'A1:K80', Ventas: 'A1:I1000', Rent: 'A1:B2000' };

function doGet(e) {
  return handle_(e, function () {
    return readAll_();
  });
}

function doPost(e) {
  return handle_(e, function (body) {
    var ops = body.ops || [];
    if (!ops.length) return readAll_();
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var result = {};
      ops.forEach(function (op) {
        result = applyOp_(op) || result;
      });
      SpreadsheetApp.flush();
      var data = readAll_();
      data.result = result;
      return data;
    } finally {
      lock.releaseLock();
    }
  });
}

function handle_(e, fn) {
  var out;
  try {
    var body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    var token = body.token || (e && e.parameter && e.parameter.token);
    if (token !== TOKEN) throw new Error('Acceso denegado');
    out = { ok: true, data: fn(body) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- lectura
// Cada llamada a SpreadsheetApp tarda ~0,5-1 s en esta hoja, así que se lee todo
// con la API de Sheets en dos peticiones. Las fechas llegan como número de serie.

function meta_() {
  var id = SpreadsheetApp.getActive().getId();
  var info = Sheets.Spreadsheets.get(id, { fields: 'properties.timeZone,spreadsheetUrl,sheets.properties(sheetId,title)' });
  return {
    id: id,
    tz: info.properties.timeZone,
    url: info.spreadsheetUrl,
    sheets: info.sheets.map(function (s) {
      return { id: s.properties.sheetId, name: s.properties.title };
    }),
  };
}

function q_(name) {
  return "'" + String(name).replace(/'/g, "''") + "'";
}

function batch_(id, ranges) {
  if (!ranges.length) return [];
  var r = Sheets.Spreadsheets.Values.batchGet(id, { ranges: ranges, valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
  return r.valueRanges.map(function (v) {
    return v.values || [];
  });
}

function trim_(rows, keyCols) {
  var last = rows.length;
  while (last > 0) {
    var r = rows[last - 1] || [];
    var used = keyCols.some(function (c) {
      return r[c] !== '' && r[c] !== null && r[c] !== undefined;
    });
    if (used) break;
    last--;
  }
  return rows.slice(0, last);
}

/** Cabeceras (A1:U7) de las pestañas normales; marca las de empresa y las libres */
function heads_(m) {
  var others = m.sheets.filter(function (s) {
    return !SPECIAL[s.name];
  });
  var heads = batch_(
    m.id,
    others.map(function (s) {
      return q_(s.name) + '!A1:U7';
    }),
  );
  return others.map(function (s, i) {
    var h = heads[i];
    var cell = function (r, c) {
      return h[r] && h[r][c] !== undefined ? String(h[r][c]).trim() : '';
    };
    return { id: s.id, name: s.name, rows: h, asset: cell(5, 1) === 'Operación', ticker: cell(2, 1), firstOp: cell(6, 1) };
  });
}

function readAll_() {
  var m = meta_();
  var heads = heads_(m);
  var assets = heads.filter(function (h) {
    return h.asset && h.ticker;
  });
  var specials = m.sheets.filter(function (s) {
    return SPECIAL[s.name];
  });
  var ranges = specials.map(function (s) {
    return q_(s.name) + '!' + SPECIAL[s.name];
  });
  assets.forEach(function (h) {
    ['op', 'div', 'opt'].forEach(function (k) {
      ranges.push(q_(h.name) + '!' + BLOCKS[k].a1 + LAST_ROW);
    });
  });
  var vals = batch_(m.id, ranges);
  var sheets = [];
  specials.forEach(function (s, i) {
    var rows = vals[i];
    if (s.name === 'Ventas') rows = trim_(rows, [1, 4]);
    if (s.name === 'Rent') rows = trim_(rows, [0]);
    sheets.push({ id: s.id, name: s.name, rows: rows });
  });
  assets.forEach(function (h, j) {
    var base = specials.length + j * 3;
    var rows = h.rows.slice(0, 6);
    ['op', 'div', 'opt'].forEach(function (k, n) {
      var b = BLOCKS[k];
      vals[base + n].forEach(function (r, i) {
        var row = rows[FIRST_ROW - 1 + i] || (rows[FIRST_ROW - 1 + i] = []);
        for (var c = 0; c < b.width; c++) row[b.col - 1 + c] = r[c] === undefined ? '' : r[c];
      });
    });
    for (var i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ id: h.id, name: h.name, rows: rows });
  });
  return { tz: m.tz, updated: new Date().toISOString(), url: m.url, sheets: sheets };
}

// ---------------------------------------------------------------- escritura

function sheetById_(m, id) {
  var s = m.sheets.filter(function (x) {
    return x.id === Number(id);
  })[0];
  if (!s) throw new Error('No se encuentra la pestaña de esa empresa en la hoja');
  return SpreadsheetApp.getActive().getSheetByName(s.name);
}

function toDate_(isoDate, tz) {
  return Utilities.parseDate(String(isoDate), tz, 'yyyy-MM-dd');
}

function readBlock_(sheet, b) {
  var rows = sheet.getRange(FIRST_ROW, b.col, LAST_ROW - FIRST_ROW + 1, b.width).getValues();
  return trim_(rows, [0]);
}

/** Reescribe el bloque ordenado por fecha (las fórmulas de la hoja calculan fila a fila). */
function writeBlock_(sheet, b, rows, old, dateCol) {
  // quitar huecos vacíos y ordenar por fecha (orden estable para el mismo día)
  rows = rows
    .filter(function (r) {
      return r[0] !== '' && r[0] !== null;
    })
    .map(function (r, i) {
      return { r: r, i: i };
    });
  rows.sort(function (x, y) {
    return x.r[dateCol] - y.r[dateCol] || x.i - y.i;
  });
  rows = rows.map(function (x) {
    return x.r;
  });
  if (rows.length) sheet.getRange(FIRST_ROW, b.col, rows.length, b.width).setValues(rows);
  if (old > rows.length) sheet.getRange(FIRST_ROW + rows.length, b.col, old - rows.length, b.width).clearContent();
}

function rowValues_(block, t, tz) {
  var d = toDate_(t.date, tz);
  if (block === 'op') return [t.label, d, t.shares, t.price === undefined ? '' : t.price, t.fee || '', t.fx === undefined ? '' : t.fx];
  if (block === 'div') return [d, t.amount];
  return [d, t.amount, t.fx === undefined ? 1 : t.fx];
}

function applyOp_(op) {
  var m = meta_();
  if (op.type === 'addTx' || op.type === 'updateTx' || op.type === 'deleteTx') {
    var sheet = sheetById_(m, op.sheetId);
    var b = BLOCKS[op.block];
    if (!b) throw new Error('Tipo de movimiento no válido');
    var rows = readBlock_(sheet, b);
    var old = rows.length;
    if (op.type !== 'addTx') {
      var i = Number(op.row) - FIRST_ROW;
      if (i < 0 || i >= rows.length) throw new Error('El movimiento ya no está en la hoja. Sincroniza la app.');
      rows.splice(i, 1);
    }
    if (op.type !== 'deleteTx') rows.push(rowValues_(op.block, op.tx, m.tz));
    writeBlock_(sheet, b, rows, old, op.block === 'op' ? 1 : 0);
    return null;
  }
  if (op.type === 'addAsset') {
    var slot = heads_(m).filter(function (h) {
      return h.asset && !h.ticker && !h.firstOp;
    })[0];
    if (!slot) throw new Error('No quedan pestañas libres en la hoja para una empresa nueva');
    setAsset_(m, SpreadsheetApp.getActive().getSheetByName(slot.name), op.asset);
    return { sheetId: slot.id };
  }
  if (op.type === 'updateAsset') {
    setAsset_(m, sheetById_(m, op.sheetId), op.asset);
    return null;
  }
  if (op.type === 'deleteAsset') {
    var sh = sheetById_(m, op.sheetId);
    sh.getRangeList(['B7:G1000', 'P7:Q1000', 'S7:U1000', 'B3', 'C3', 'E3', 'F3']).clearContent();
    sh.setName(freeSlotName_(m));
    return null;
  }
  if (op.type === 'updateSettings') {
    var dash = SpreadsheetApp.getActive().getSheetByName('Dashboard');
    if ('liquidity' in op.settings) dash.getRange('D5').setValue(op.settings.liquidity || '');
    if ('costOfLiving' in op.settings) dash.getRange('F5').setValue(op.settings.costOfLiving || '');
    if ('investGoal' in op.settings) dash.getRange('K8').setValue(op.settings.investGoal || '');
    return null;
  }
  throw new Error('Operación desconocida: ' + op.type);
}

function setAsset_(m, sheet, a) {
  sheet.getRange('B3:C3').setValues([[a.ticker, a.currency]]);
  sheet.getRange('E3:F3').setValues([[a.country || '', a.sector || '']]);
  var name = String(a.name || a.ticker).replace(/[\[\]*?:\/\\']/g, '').slice(0, 40).trim();
  if (name && name !== sheet.getName()) {
    var taken = m.sheets.some(function (s) {
      return s.name === name && s.id !== sheet.getSheetId();
    });
    if (taken) name = name + ' (' + a.ticker.split(':').pop() + ')';
    sheet.setName(name);
  }
}

function freeSlotName_(m) {
  var names = m.sheets.map(function (s) {
    return s.name;
  });
  var n = 100;
  while (names.indexOf(String(n)) >= 0) n++;
  return String(n);
}
