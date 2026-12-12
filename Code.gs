var SPREADSHEET_ID = "1QoFCw_nVuc7q-8SrChMsfYJ44bmhe8T6kZc81NuRMQM";
var UDHAAR_SHEET_NAME = "Udhaar_Khata";

var MONTH_NAMES_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

function getTargetSpreadsheet_() {
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var action = String(params.action || "").trim();
  if (!action || (action !== "getInitialBundle" && action !== "getDashboardData" && action !== "getUdhaarEntries")) {
    try {
      var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
      var dayKey = "cb_next_tab_chk_" + Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
      if (!cbCacheGet_(dayKey)) {
        ensureNextMonthTabIfDue_();
        cbCachePut_(dayKey, 1, 86400);
      }
    } catch (eTab) {}
  }
  var bridged = handleBridgeRequest_(e);
  if (bridged) return bridged;
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("My Cashbook — Smart Money & Udhaar Ledger")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function monthKeyToTabName_(monthKey) {
  var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
  var mk = String(monthKey || Utilities.formatDate(new Date(), tz, "yyyy-MM")).trim();
  var parts = mk.split("-");
  if (parts.length >= 2) {
    var yr = parts[0];
    var mIdx = parseInt(parts[1], 10) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      return MONTH_NAMES_FULL[mIdx] + "-" + yr;
    }
  }
  return mk;
}

function getPreviousMonthKey_(monthKey) {
  var parts = String(monthKey || "").split("-");
  if (parts.length < 2) return "";
  var y = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10) - 1;
  var prevDate = new Date(y, m - 1, 1);
  return prevDate.getFullYear() + "-" + String(prevDate.getMonth() + 1).padStart(2, "0");
}

function getNextMonthKey_(monthKey) {
  var parts = String(monthKey || "").split("-");
  if (parts.length < 2) return "";
  var y = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10) - 1;
  var nextDate = new Date(y, m + 1, 1);
  return nextDate.getFullYear() + "-" + String(nextDate.getMonth() + 1).padStart(2, "0");
}

function parseMoney_(val) {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  var cleaned = String(val || "0").replace(/[^0-9.-]/g, "");
  var num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function findHeaderRow_(sh) {
  var maxScan = Math.min(sh.getLastRow(), 10);
  if (maxScan < 1) return 5;
  var topVals = sh.getRange(1, 1, maxScan, Math.max(1, Math.min(sh.getLastColumn(), 8))).getValues();
  for (var r = 0; r < topVals.length; r++) {
    var rowJoined = topVals[r].join(" ").toLowerCase();
    if (rowJoined.indexOf("description") !== -1 && (rowJoined.indexOf("credit") !== -1 || rowJoined.indexOf("debit") !== -1)) {
      return r + 1;
    }
  }
  return 5;
}

/**
 * Finds November-2026 (or any November tab) to use as the exact visual design template
 */
function findNovemberTemplateSheet_(ss) {
  var exactNov = ss.getSheetByName("November-2026");
  if (exactNov) return exactNov;

  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    if (name !== UDHAAR_SHEET_NAME && name.toLowerCase().indexOf("nov") !== -1) {
      return sheets[i];
    }
  }
  for (var j = 0; j < sheets.length; j++) {
    var n = sheets[j].getName();
    if (n !== UDHAAR_SHEET_NAME && /^[A-Za-z]+-\d{4}$/.test(n)) {
      return sheets[j];
    }
  }
  return null;
}

function getMonthClosingBalance_(ss, monthKey) {
  var tabName = monthKeyToTabName_(monthKey);
  var sh = ss.getSheetByName(tabName);
  if (!sh) return 0;
  var headerRow = findHeaderRow_(sh);
  var dataStart = headerRow + 1;
  var lastRow = sh.getLastRow();
  if (lastRow < dataStart) return 0;
  var rows = sh.getRange(dataStart, 1, lastRow - dataStart + 1, Math.max(sh.getLastColumn(), 6)).getValues();
  var bal = 0;
  for (var i = 0; i < rows.length; i++) {
    var desc = String(rows[i][2] || "").trim();
    var cr = parseMoney_(rows[i][3]);
    var dr = parseMoney_(rows[i][4]);
    if (!desc && cr === 0 && dr === 0) continue;
    bal += (cr - dr);
  }
  return bal;
}

function getOrCreateMonthSheet_(ss, monthKey) {
  var tabName = monthKeyToTabName_(monthKey);
  var sh = ss.getSheetByName(tabName);
  if (sh) return sh;

  var allSh = ss.getSheets();
  for (var k = allSh.length - 1; k >= 0; k--) {
    var nm = allSh[k].getName();
    if (nm.indexOf("Copy of " + tabName) === 0 || nm.indexOf(tabName + "_conflict") === 0) {
      try { ss.deleteSheet(allSh[k]); } catch (eDel) {}
    }
  }

  var templateSh = findNovemberTemplateSheet_(ss);
  var headerRow = 5;

  if (templateSh) {
    sh = templateSh.copyTo(ss);
    sh.setName(tabName);
    headerRow = findHeaderRow_(sh);

    // Update top banner title with the new month-year name while keeping exact November-2026 styling
    sh.getRange("A1").setValue("MY CASHBOOK — FINANCIAL LEDGER & PERFORMANCE (" + tabName.toUpperCase() + ")");

    // Clear old entries below header row (row 6 onwards) while preserving formatting
    var maxRows = sh.getMaxRows();
    var maxCols = Math.max(sh.getLastColumn(), 8);
    if (maxRows > headerRow) {
      sh.getRange(headerRow + 1, 1, maxRows - headerRow, maxCols).clearContent();
    }
    if (headerRow === 5) {
      sh.getRange("A3").setValue(0);
      sh.getRange("C3").setValue(0);
      sh.getRange("E3").setValue(0);
      sh.getRange("G3").setValue(0);
    }
  } else {
    sh = ss.insertSheet(tabName);
    sh.getRange("A1:H1").merge().setValue("MY CASHBOOK — FINANCIAL LEDGER & PERFORMANCE (" + tabName.toUpperCase() + ")")
      .setBackground("#062873").setFontColor("#ffffff").setFontWeight("bold").setFontSize(12).setHorizontalAlignment("center");
    sh.getRange("A2:B2").merge().setValue("TOTAL CREDIT (+)").setHorizontalAlignment("center");
    sh.getRange("C2:D2").merge().setValue("TOTAL DEBIT (-)").setHorizontalAlignment("center");
    sh.getRange("E2:F2").merge().setValue("CASH BALANCE").setHorizontalAlignment("center");
    sh.getRange("G2:H2").merge().setValue("TOTAL ENTRIES").setHorizontalAlignment("center");
    sh.getRange("A2:H3").setBackground("#eef4fc").setFontWeight("bold");
    sh.getRange("A3:B3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setFontColor("#15803d").setFontSize(12);
    sh.getRange("C3:D3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setFontColor("#dc2626").setFontSize(12);
    sh.getRange("E3:F3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setFontColor("#0b49b8").setFontSize(12);
    sh.getRange("G3:H3").merge().setHorizontalAlignment("center").setFontSize(12);

    sh.getRange(5, 1, 1, 8).setValues([[
      "S.NO.", "Date", "Description", "Credit (+)", "Debit (-)", "Cash Balance", "Category", "Type"
    ]]).setBackground("#0b2349").setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
    sh.setFrozenRows(5);
  }

  var prevKey = getPreviousMonthKey_(monthKey);
  var prevTabName = monthKeyToTabName_(prevKey);
  var prevClosing = getMonthClosingBalance_(ss, prevKey);
  if (prevClosing !== 0) {
    var firstDayDate = new Date(monthKey + "-01T00:00:00");
    if (isNaN(firstDayDate.getTime())) firstDayDate = new Date();
    var firstDataRow = headerRow + 1;
    sh.getRange(firstDataRow, 1, 1, 8).setValues([[
      1,
      firstDayDate,
      "Opening Balance (Carried from " + prevTabName + ")",
      prevClosing > 0 ? prevClosing : 0,
      prevClosing < 0 ? Math.abs(prevClosing) : 0,
      prevClosing,
      "Opening Balance",
      "🔄 CARRY FWD"
    ]]);
    recalculateMonthSheet_(sh, headerRow);
  }
  return sh;
}

function ensureNextMonthTabIfDue_() {
  try {
    var ss = getTargetSpreadsheet_();
    var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
    var now = new Date();
    var curMonthKey = Utilities.formatDate(now, tz, "yyyy-MM");
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    var isLastDayOfMonth = tomorrow.getMonth() !== now.getMonth();

    getOrCreateMonthSheet_(ss, curMonthKey);
    if (isLastDayOfMonth) {
      getOrCreateMonthSheet_(ss, getNextMonthKey_(curMonthKey));
    }
    ensureUdhaarSheet_(ss);
  } catch (err) {}
}

function parseDateTimeInput_(rawStr, zone) {
  var tz = zone || getTargetSpreadsheet_().getSpreadsheetTimeZone() || "Asia/Kolkata";
  if (rawStr instanceof Date) rawStr = Utilities.formatDate(rawStr, tz, "yyyy-MM-dd HH:mm:ss");
  var fallback = new Date();
  if (!rawStr) {
    return {
      dateObj: fallback,
      displayStr: Utilities.formatDate(fallback, tz, "dd/MM/yyyy hh:mm a"),
      isoLocal: Utilities.formatDate(fallback, tz, "yyyy-MM-dd'T'HH:mm")
    };
  }
  var s = String(rawStr).trim();

  // Case 1: ISO local "YYYY-MM-DDTHH:mm" or "YYYY-MM-DD HH:mm(:ss)"
  var mIsoDt = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (mIsoDt) {
    var hr = parseInt(mIsoDt[4], 10);
    var mi = parseInt(mIsoDt[5], 10);
    var se = parseInt(mIsoDt[6] || "0", 10);
    // Construct in script timezone via formatted/offset-safe date
    var dt = Utilities.parseDate(mIsoDt[1]+"-"+mIsoDt[2]+"-"+mIsoDt[3]+" "+String(hr).padStart(2,"0")+":"+String(mi).padStart(2,"0")+":"+String(se).padStart(2,"0"), tz, "yyyy-MM-dd HH:mm:ss");
    var isoLocalOut = mIsoDt[1] + "-" + mIsoDt[2] + "-" + mIsoDt[3] + "T" +
      String(hr).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
    var ampm = hr >= 12 ? "PM" : "AM";
    var hr12 = hr % 12 || 12;
    var dispOut = mIsoDt[3] + "/" + mIsoDt[2] + "/" + mIsoDt[1] + " " +
      String(hr12).padStart(2, "0") + ":" + String(mi).padStart(2, "0") + " " + ampm;
    return { dateObj: dt, displayStr: dispOut, isoLocal: isoLocalOut };
  }

  // Case 2: Display format "DD/MM/YYYY hh:mm AM/PM" or "DD/MM/YYYY HH:mm"
  var mDisp = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?:\s*(AM|PM|am|pm))?)?/);
  if (mDisp) {
    var dDay = String(mDisp[1]).padStart(2, "0");
    var dMon = String(mDisp[2]).padStart(2, "0");
    var dYr = mDisp[3];
    var hVal = parseInt(mDisp[4] || "0", 10);
    var minVal = String(mDisp[5] || "00").padStart(2, "0");
    var mer = (mDisp[6] || "").toUpperCase();
    if (mer === "PM" && hVal < 12) hVal += 12;
    if (mer === "AM" && hVal === 12) hVal = 0;
    var dt2 = Utilities.parseDate(dYr+"-"+dMon+"-"+dDay+" "+String(hVal).padStart(2,"0")+":"+minVal, tz, "yyyy-MM-dd HH:mm");
    var iso2 = dYr + "-" + dMon + "-" + dDay + "T" + String(hVal).padStart(2, "0") + ":" + minVal;
    var ampm2 = hVal >= 12 ? "PM" : "AM";
    var hr12_2 = hVal % 12 || 12;
    var disp2 = dDay + "/" + dMon + "/" + dYr + " " + String(hr12_2).padStart(2, "0") + ":" + minVal + " " + ampm2;
    return { dateObj: dt2, displayStr: disp2, isoLocal: iso2 };
  }

  // Case 3: Date object or fallback string
  var dt3 = new Date(s);
  if (isNaN(dt3.getTime())) dt3 = fallback;
  return {
    dateObj: dt3,
    displayStr: Utilities.formatDate(dt3, tz, "dd/MM/yyyy hh:mm a"),
    isoLocal: Utilities.formatDate(dt3, tz, "yyyy-MM-dd'T'HH:mm")
  };
}

function ensureUdhaarSheet_(ss) {
  var sh = ss.getSheetByName(UDHAAR_SHEET_NAME);
  var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
  if (!sh) {
    sh = ss.insertSheet(UDHAAR_SHEET_NAME);
  }

  var r5 = sh.getRange(5, 1, 1, 9).getValues()[0];
  var isV2Style = String(r5[4] || "").toLowerCase().indexOf("lena") !== -1 &&
                  String(r5[7] || "").toLowerCase().indexOf("settled") !== -1;

  if (isV2Style) return sh; // Existing schema: no formatting or writes on reads.

  if (!isV2Style && sh.getLastRow() >= 1) {
    var migrated = [];
    var startScan = 1;
    var r1a = String(sh.getRange(1, 1).getValue() || "").toLowerCase();
    var r5a = String(r5[0] || "").toLowerCase();
    if (r5a.indexOf("s.no") !== -1 || String(r5[2] || "").toLowerCase().indexOf("party") !== -1) {
      startScan = 6;
    } else if (r1a === "id" || r1a.indexOf("s.no") !== -1) {
      startScan = 2;
    }

    if (sh.getLastRow() >= startScan) {
      var raw = sh.getRange(startScan, 1, sh.getLastRow() - startScan + 1, Math.min(sh.getLastColumn(), 9)).getValues();
      for (var i = 0; i < raw.length; i++) {
        var row = raw[i];
        var party = String(row[2] || "").trim();
        var col4Num = parseMoney_(row[4]);
        var col5Num = parseMoney_(row[5]);
        if (!party && col4Num === 0 && col5Num === 0) continue;

        var rawCol0 = String(row[0] || "").trim();
        var rawCol8 = String(row[8] || "").trim();
        var idVal = rawCol0.indexOf("UDH-") === 0 ? rawCol0 : (rawCol8.indexOf("UDH-") === 0 ? rawCol8 : ("UDH-" + (Date.now() + i)));

        var dtParsed = parseDateTimeInput_(row[1], ss.getSpreadsheetTimeZone());
        var typeLow = String(row[3] || "").trim().toLowerCase();
        var isDena = false;
        var amtVal = 0;
        var noteVal = "";
        var statusVal = "⏳ PENDING";
        var settledDtVal = "";

        if (String(r5[4] || "").toLowerCase().indexOf("lena") !== -1) {
          noteVal = String(row[3] || "").trim();
          isDena = col5Num > 0 && col4Num === 0;
          amtVal = isDena ? col5Num : col4Num;
          var stLow = String(row[6] || "").trim().toLowerCase();
          if (stLow.indexOf("settled") !== -1) {
            statusVal = "✅ SETTLED";
            settledDtVal = String(row[7] || "");
          }
        } else {
          isDena = (typeLow === "taken" || typeLow === "dena");
          amtVal = col4Num;
          noteVal = String(row[5] || "").trim();
          var sLow = String(row[6] || "").trim().toLowerCase();
          if (row[6] === true || sLow.indexOf("settled") !== -1 || sLow === "true" || sLow === "yes") {
            statusVal = "✅ SETTLED";
            settledDtVal = String(row[7] || "");
          }
        }

        migrated.push([
          migrated.length + 1,
          dtParsed.displayStr,
          party,
          noteVal,
          isDena ? 0 : amtVal,
          isDena ? amtVal : 0,
          statusVal,
          settledDtVal,
          idVal
        ]);
      }
    }
    sh.clear();
    if (migrated.length > 0) {
      sh.getRange(6, 1, migrated.length, 9).setValues(migrated);
    }
  }

  sh.getRange("A1:I1").merge()
    .setValue("MY CASHBOOK — UDHAAR KHATA LEDGER & PERFORMANCE (UDHAAR_KHATA)")
    .setBackground("#062873").setFontColor("#ffffff").setFontWeight("bold").setFontSize(12)
    .setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.setRowHeight(1, 36);

  sh.getRange("A2:B2").merge().setValue("LENA HAI / GIVEN (+)").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.getRange("C2:D2").merge().setValue("DENA HAI / TAKEN (-)").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.getRange("E2:G2").merge().setValue("NET PENDING UDHAAR").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.getRange("H2:I2").merge().setValue("TOTAL ENTRIES").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.getRange("A2:I2").setBackground("#dbeafe").setFontColor("#0b2349").setFontWeight("bold").setFontSize(10);
  sh.setRowHeight(2, 24);

  sh.getRange("A3:B3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setVerticalAlignment("middle")
    .setFontColor("#15803d").setFontWeight("bold").setFontSize(13).setBackground("#effdf5");
  sh.getRange("C3:D3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setVerticalAlignment("middle")
    .setFontColor("#dc2626").setFontWeight("bold").setFontSize(13).setBackground("#fff1f2");
  sh.getRange("E3:G3").merge().setNumberFormat("₹#,##0.00").setHorizontalAlignment("center").setVerticalAlignment("middle")
    .setFontColor("#0b49b8").setFontWeight("bold").setFontSize(13).setBackground("#eff6ff");
  sh.getRange("H3:I3").merge().setHorizontalAlignment("center").setVerticalAlignment("middle")
    .setFontColor("#0f172a").setFontWeight("bold").setFontSize(13).setBackground("#f1f5f9");
  sh.setRowHeight(3, 32);
  sh.getRange("A2:I3").setBorder(true, true, true, true, true, true, "#cbd5e1", SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange(5, 1, 1, 9).setValues([[
    "S.NO.", "Date & Time", "Party Name", "Note / Description", "Lena Hai (+)", "Dena Hai (-)", "Status", "Settled / Recovered Date & Time", "Entry ID"
  ]]).setBackground("#0b2349").setFontColor("#ffffff").setFontWeight("bold").setFontSize(10)
    .setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.setRowHeight(5, 30);

  sh.setFrozenRows(5);
  sh.setColumnWidth(1, 68);
  sh.setColumnWidth(2, 155);
  sh.setColumnWidth(3, 175);
  sh.setColumnWidth(4, 210);
  sh.setColumnWidth(5, 130);
  sh.setColumnWidth(6, 130);
  sh.setColumnWidth(7, 125);
  sh.setColumnWidth(8, 165);
  sh.setColumnWidth(9, 175);

  formatUdhaarSheetRows_(sh);
  return sh;
}

function formatUdhaarSheetRows_(sh, changedRow) {
  var n = sh.getLastRow() - 5, lena = 0, dena = 0, count = 0;
  if (n > 0) {
    var range = sh.getRange(6, 1, n, 9), rows = range.getValues();
    var serial = [], amounts = [], backgrounds = [], colors = [], weights = [];
    rows.forEach(function(r, i) {
      var a = parseMoney_(r[4]), b = parseMoney_(r[5]);
      var valid = !!String(r[2] || "").trim() || a !== 0 || b !== 0;
      var settled = String(r[6] || "").toLowerCase().indexOf("settled") !== -1;
      if (valid) { count++; if (!settled) { lena += a; dena += b; } }
      serial.push([valid ? count : r[0]]);
      amounts.push(valid ? [a,b,settled ? "✅ SETTLED" : "⏳ PENDING"] : [r[4],r[5],r[6]]);
      backgrounds.push(Array(9).fill(settled ? "#f1f5f9" : (i % 2 ? "#f8fafc" : "#ffffff")));
      colors.push(["#334155","#334155","#0f172a","#1e293b",a>0?"#15803d":"#94a3b8",b>0?"#dc2626":"#94a3b8",settled?"#475569":"#b45309",settled?"#15803d":"#64748b","#64748b"]);
      weights.push(["bold","normal","bold","normal",a>0?"bold":"normal",b>0?"bold":"normal","bold",settled?"bold":"normal","normal"]);
    });
    if (changedRow && changedRow >= 6 && changedRow < 6+n) {
      var j = changedRow-6;
      sh.getRange(changedRow,1).setValue(serial[j][0]).setHorizontalAlignment("center");
      sh.getRange(changedRow,5,1,3).setValues([amounts[j]]);
      sh.getRange(changedRow,1,1,9).setBackgrounds([backgrounds[j]]).setFontColors([colors[j]]).setFontWeights([weights[j]]).setVerticalAlignment("middle");
      sh.getRange(changedRow,5,1,2).setNumberFormat("₹#,##0.00");
      sh.setRowHeight(changedRow,26);
    } else {
    sh.getRange(6,1,n,1).setValues(serial).setHorizontalAlignment("center");
    sh.getRange(6,5,n,3).setValues(amounts);
    range.setBackgrounds(backgrounds).setFontColors(colors).setFontWeights(weights).setVerticalAlignment("middle").setBorder(true,true,true,true,true,true,"#e2e8f0",SpreadsheetApp.BorderStyle.SOLID);
    sh.setRowHeights(6,n,26);
    sh.getRange(6,5,n,2).setNumberFormat("₹#,##0.00").setHorizontalAlignment("right");
    sh.getRange(6,2,n,1).setHorizontalAlignment("center");
    sh.getRange(6,7,n,2).setHorizontalAlignment("center");
    sh.getRange(6,9,n,1).setFontSize(9);
    }
  }
  sh.getRange("A3").setValue(lena);
  sh.getRange("C3").setValue(dena);
  sh.getRange("E3").setValue(lena-dena);
  sh.getRange("H3").setValue(count);
}

function syncUdhaarSettlementToCashbook_(ss, udhaarId, party, note, typeCode, amount, isSettled, settledDateObj) {
  var tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";
  var dtObj = settledDateObj && !isNaN(settledDateObj.getTime()) ? settledDateObj : new Date();
  var monthKey = Utilities.formatDate(dtObj, tz, "yyyy-MM");
  var tagMarker = "[UDH_SETTLE:" + udhaarId + "]";
  // Locate the exact settlement ID across existing monthly ledgers, not a parsed date.
  ss.getSheets().forEach(function(tab) {
    if (!/^(January|February|March|April|May|June|July|August|September|October|November|December)-\d{4}$/i.test(tab.getName())) return;
    var h = findHeaderRow_(tab), last = tab.getLastRow(), changed = false;
    if (last <= h) return;
    var rows = tab.getRange(h+1, 3, last-h, 1).getValues();
    for (var i=rows.length-1;i>=0;i--) {
      if (String(rows[i][0] || "").indexOf(tagMarker) !== -1) { tab.deleteRow(h+1+i); changed=true; }
    }
    if (changed) {
      recalculateMonthSheet_(tab,h);
      var parts=tab.getName().split("-");
      var mi=MONTH_NAMES_FULL.indexOf(parts[0]);
      if(mi>=0) cbCacheBustAll_(parts[1]+"-"+("0"+(mi+1)).slice(-2));
    }
  });
  if (!isSettled) return;
  var sh = getOrCreateMonthSheet_(ss, monthKey);
  var headerRow = findHeaderRow_(sh);

  if (isSettled && amount > 0) {
    var isLena = (typeCode === "LENA");
    var cr = isLena ? amount : 0;
    var dr = isLena ? 0 : amount;
    var desc = "Udhaar Settled (" + (isLena ? "Received from " : "Paid to ") + party + (note ? " - " + note : "") + ") " + tagMarker;
    var typeTag = isLena ? "📈 CREDIT" : "📉 DEBIT";
    var nextRow = Math.max(headerRow + 1, sh.getLastRow() + 1);
    var nextSerial = nextRow - headerRow;
    sh.getRange(nextRow, 1, 1, 8).setValues([[nextSerial, dtObj, desc, cr, dr, 0, "Udhaar Settlement", typeTag]]);
  }

  recalculateMonthSheet_(sh, headerRow);
  try {
    if (typeof cbCacheBustAll_ === "function") cbCacheBustAll_(monthKey);
  } catch (eCache) {}
}

function normalizeRawDate_(val, tz) {
  tz = tz || Session.getScriptTimeZone() || "Asia/Kolkata";
  if (!val) return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz, "yyyy-MM-dd");
  }
  var s = String(val).trim();
  var mIso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (mIso) return mIso[1];
  var mDmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (mDmy) {
    var dd = mDmy[1].length === 1 ? "0" + mDmy[1] : mDmy[1];
    var mm = mDmy[2].length === 1 ? "0" + mDmy[2] : mDmy[2];
    return mDmy[3] + "-" + mm + "-" + dd;
  }
  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, tz, "yyyy-MM-dd");
  }
  return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
}

function formatDisplayDate_(val, tz) {
  tz = tz || Session.getScriptTimeZone() || "Asia/Kolkata";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    var hhmm = Utilities.formatDate(val, tz, "HH:mm");
    if (hhmm === "00:00") return Utilities.formatDate(val, tz, "dd/MM/yyyy");
    return Utilities.formatDate(val, tz, "dd/MM/yyyy hh:mm a");
  }
  var s = String(val || "").trim();
  var mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (mIso) {
    var base = mIso[3] + "/" + mIso[2] + "/" + mIso[1];
    if (mIso[4] && !(mIso[4] === "0" && mIso[5] === "00") && !(mIso[4] === "00" && mIso[5] === "00")) {
      return base + " " + mIso[4] + ":" + mIso[5];
    }
    return base;
  }
  return s;
}

function recalculateMonthSheet_(sh, headerRow) {
  var lastRow = sh.getLastRow();
  var dataStart = headerRow + 1;
  if (lastRow < dataStart) {
    if (headerRow === 5) {
      sh.getRange("A3:G3").setValues([[0, "", 0, "", 0, "", 0]]);
    }
    return;
  }
  var numRows = lastRow - dataStart + 1;
  var numCols = 6;
  var rows = sh.getRange(dataStart, 1, numRows, numCols).getValues();
  var running = 0;
  var totCr = 0;
  var totDr = 0;
  var validCount = 0;
  var snoCol = [];
  var balCol = [];

  for (var i = 0; i < rows.length; i++) {
    var desc = String(rows[i][2] || "").trim();
    var cr = parseMoney_(rows[i][3]);
    var dr = parseMoney_(rows[i][4]);
    if (!desc && cr === 0 && dr === 0) {
      snoCol.push([rows[i][0] || ""]);
      balCol.push([rows[i][5] || 0]);
      continue;
    }
    validCount++;
    running += (cr - dr);
    totCr += cr;
    totDr += dr;
    snoCol.push([validCount]);
    balCol.push([running]);
  }

  if (numRows > 0) {
    sh.getRange(dataStart, 1, numRows, 1).setValues(snoCol);
    sh.getRange(dataStart, 6, numRows, 1).setValues(balCol);
  }

  if (headerRow === 5) {
    sh.getRange("A3:G3").setValues([[totCr, "", totDr, "", running, "", validCount]]);
  }
}


function getDashboardDataUncached_(monthKey) {
  try {
    var ss = getTargetSpreadsheet_();
    var tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";
    var targetMonth = String(monthKey || Utilities.formatDate(new Date(), tz, "yyyy-MM")).trim();
    var tabName = monthKeyToTabName_(targetMonth);
    var sh = ss.getSheetByName(tabName);

    if (!sh) {
      return {
        ok: true,
        month: targetMonth,
        sheetName: tabName,
        totalCredit: 0,
        totalDebit: 0,
        totalBalance: 0,
        categoryTotals: {},
        dailyTrend: {},
        entries: []
      };
    }

    var headerRow = findHeaderRow_(sh);
    var dataStart = headerRow + 1;
    var lastRow = sh.getLastRow();
    if (lastRow < dataStart) {
      return {
        ok: true,
        month: targetMonth,
        sheetName: tabName,
        totalCredit: 0,
        totalDebit: 0,
        totalBalance: 0,
        categoryTotals: {},
        dailyTrend: {},
        entries: []
      };
    }

    var numCols = 7; // Dashboard reads only columns A:G.
    var values = sh.getRange(dataStart, 1, lastRow - dataStart + 1, numCols).getValues();
    var runningBalance = 0;
    var totalCredit = 0;
    var totalDebit = 0;
    var categoryTotals = {};
    var dailyTrend = {};
    var entries = [];

    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var sheetRowNum = dataStart + i;
      var dateCell = r[1];
      var desc = String(r[2] || "").trim();
      var cr = parseMoney_(r[3]);
      var dr = parseMoney_(r[4]);
      var cat = String(r[6] || "").trim() || "General";
      var rawD = normalizeRawDate_(dateCell, tz);

      if (!desc && cr === 0 && dr === 0) continue;

      runningBalance += (cr - dr);
      totalCredit += cr;
      totalDebit += dr;

      if (dr > 0) {
        categoryTotals[cat] = (Number(categoryTotals[cat]) || 0) + dr;
      }
      if (!dailyTrend[rawD]) dailyTrend[rawD] = { credit: 0, debit: 0 };
      dailyTrend[rawD].credit += cr;
      dailyTrend[rawD].debit += dr;

      entries.push({
        rowIndex: sheetRowNum,
        date: formatDisplayDate_(dateCell, tz),
        rawDate: rawD,
        description: desc,
        category: cat,
        credit: cr,
        debit: dr,
        balance: runningBalance
      });
    }

    return {
      ok: true,
      month: targetMonth,
      sheetName: tabName,
      totalCredit: totalCredit,
      totalDebit: totalDebit,
      totalBalance: runningBalance,
      categoryTotals: categoryTotals,
      dailyTrend: dailyTrend,
      entries: entries
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}
function getDashboardData(monthKey) {
  var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
  var mk = String(monthKey || Utilities.formatDate(new Date(), tz, "yyyy-MM")).trim();
  var cacheKey = "cb_dash_v17_" + mk;
  var cached = cbCacheGetLarge_(cacheKey);
  if (cached && cached.ok) return cached;

  var fresh = getDashboardDataUncached_(mk);
  if (fresh && fresh.ok) cbCachePutLarge_(cacheKey, fresh, 45);
  return fresh;
}

function saveTransaction(payload) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var ss = getTargetSpreadsheet_();
    var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
    var rawDateStr = (payload && payload.date) ? String(payload.date).trim() : Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    var monthKey = rawDateStr.slice(0, 7);
    var sh = getOrCreateMonthSheet_(ss, monthKey);
    var headerRow = findHeaderRow_(sh);

    var rowIndex = payload && payload.rowIndex ? Number(payload.rowIndex) : 0;
    var nowTimePart = Utilities.formatDate(new Date(), tz, "HH:mm:ss");
    var dateObj = new Date(rawDateStr + "T" + nowTimePart);
    if (isNaN(dateObj.getTime())) dateObj = new Date();

    var desc = String((payload && payload.description) || "").trim();
    var cat = String((payload && payload.category) || "General").trim() || "General";
    var cr = parseFloat(payload && payload.credit);
    var dr = parseFloat(payload && payload.debit);
    cr = isNaN(cr) || cr < 0 ? 0 : cr;
    dr = isNaN(dr) || dr < 0 ? 0 : dr;
    var typeTag = cr > 0 ? "📈 CREDIT" : "📉 DEBIT";

    var requestId = String(payload && payload.cb80Id || "");
    if (requestId && !rowIndex) {
      if (!/^CB80-[a-zA-Z0-9-]{10,80}$/.test(requestId)) throw Error("Invalid request ID");
      if (sh.getMaxColumns() < 9) sh.insertColumnsAfter(sh.getMaxColumns(), 9-sh.getMaxColumns());
      var marker = sh.getRange(headerRow,9);
      if (marker.getValue() !== "CB Sync ID") {
        if (sh.getLastColumn() >= 9) throw Error("Column I is occupied; sync ID cannot be stored safely");
        marker.setValue("CB Sync ID");
      }
      var found = cb80Find_(sh,headerRow+1,9,requestId);
      if (found) { recalculateMonthSheet_(sh,headerRow); cbCacheBustAll_(monthKey); return {ok:true,rowIndex:found,monthKey:monthKey}; }
    }
    var savedRowIndex = rowIndex;
    if (rowIndex > headerRow && rowIndex <= sh.getLastRow()) {
      sh.getRange(rowIndex, 2, 1, 7).setValues([[dateObj, desc, cr, dr, 0, cat, typeTag]]);
      savedRowIndex = rowIndex;
    } else {
      var nextRow = Math.max(headerRow + 1, sh.getLastRow() + 1);
      var nextSerial = nextRow - headerRow;
      if (requestId) sh.getRange(nextRow, 1, 1, 9).setValues([[nextSerial, dateObj, desc, cr, dr, 0, cat, typeTag, requestId]]);
      else sh.getRange(nextRow, 1, 1, 8).setValues([[nextSerial, dateObj, desc, cr, dr, 0, cat, typeTag]]);
      savedRowIndex = nextRow;
    }

    recalculateMonthSheet_(sh, headerRow);
    try { SpreadsheetApp.flush(); } catch (eFlush) {}
    try { cbCacheBustAll_(monthKey); } catch (eCache) {}
    return { ok: true, rowIndex: savedRowIndex, monthKey: monthKey };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  } finally { if (lock.hasLock()) lock.releaseLock(); }
}

function deleteTransaction(rowIndex, monthKey) {
  try {
    var ss = getTargetSpreadsheet_();
    var sh = ss.getSheetByName(monthKeyToTabName_(monthKey));
    if (!sh) return { ok: false, error: "Month sheet not found." };
    var headerRow = findHeaderRow_(sh);
    var rIdx = Number(rowIndex);
    if (rIdx > headerRow && rIdx <= sh.getLastRow()) {
      sh.deleteRow(rIdx);
      recalculateMonthSheet_(sh, headerRow);
    }
    try { cbCacheBustAll_(monthKey); } catch (eCache) {}
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function clearMonthEntries(monthKey) {
  try {
    var ss = getTargetSpreadsheet_();
    var sh = ss.getSheetByName(monthKeyToTabName_(monthKey));
    if (!sh) return { ok: true, message: "No sheet found for this month." };
    var headerRow = findHeaderRow_(sh);
    var lastRow = sh.getLastRow();
    var count = 0;
    if (lastRow > headerRow) {
      count = lastRow - headerRow;
      sh.deleteRows(headerRow + 1, count);
      recalculateMonthSheet_(sh, headerRow);
    }
    cbCacheBustAll_(monthKey);
    return { ok: true, message: "Cleared " + count + " entries!" };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function getUdhaarEntries(monthKey) {
  try {
    var cachedUdh = cbCacheGetLarge_("cb_udh_v17_all");
    if (cachedUdh && cachedUdh.ok && Array.isArray(cachedUdh.entries)) {
      return cachedUdh;
    }
    var ss = getTargetSpreadsheet_();
    var sh = ensureUdhaarSheet_(ss);
    if (sh.getLastRow() < 6) return { ok: true, entries: [] };

    var rows = sh.getRange(6, 1, sh.getLastRow() - 5, 9).getValues();
    var list = [];

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var partyVal = String(r[2] || "").trim();
      var lenaAmt = parseMoney_(r[4]);
      var denaAmt = parseMoney_(r[5]);
      if (!partyVal && lenaAmt === 0 && denaAmt === 0) continue;

      var dtRawStr = r[1] instanceof Date ? Utilities.formatDate(r[1], ss.getSpreadsheetTimeZone() || "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss") : String(r[1] || "").trim();
      var isoMonth = "";
      var mIso = dtRawStr.match(/^(\d{4}-\d{2})/);
      var mDmy = dtRawStr.match(/^\d{1,2}\/(\d{1,2})\/(\d{4})/);
      if (mIso) isoMonth = mIso[1];
      else if (mDmy) isoMonth = mDmy[2] + "-" + (mDmy[1].length === 1 ? "0" + mDmy[1] : mDmy[1]);

      var isDena = denaAmt > 0 && lenaAmt === 0;
      var statusLow = String(r[6] || "").trim().toLowerCase();
      var isSettled = (statusLow.indexOf("settled") !== -1);
      var dtInfo = parseDateTimeInput_(dtRawStr, ss.getSpreadsheetTimeZone());
      if (!isoMonth) isoMonth = dtInfo.isoLocal.slice(0, 7);

      list.push({
        id: String(r[8] || ("UDH-" + (i + 1))).trim(),
        dateTime: dtInfo.displayStr,
        dateTimeInput: dtInfo.isoLocal,
        month: isoMonth,
        party: partyVal,
        type: isDena ? "DENA" : "LENA",
        amount: isDena ? denaAmt : lenaAmt,
        note: String(r[3] || "").trim(),
        settled: isSettled,
        settledDate: isSettled ? String(r[7] instanceof Date ? Utilities.formatDate(r[7], ss.getSpreadsheetTimeZone() || "Asia/Kolkata", "dd/MM/yyyy hh:mm a") : r[7] || "").trim() : "",
        recoveredDate: !isSettled ? String(r[7] instanceof Date ? Utilities.formatDate(r[7], ss.getSpreadsheetTimeZone() || "Asia/Kolkata", "dd/MM/yyyy hh:mm a") : r[7] || "").trim() : "",
        _origOrder: i
      });
    }

    // Newest entries first (reverse sheet append order so latest added entry appears at top)
    list.reverse();
    var udhRes = { ok: true, entries: list };
    cbCachePutLarge_("cb_udh_v17_all", udhRes, 60);
    return udhRes;
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function saveUdhaarEntry(item) {
  try {
    var ss = getTargetSpreadsheet_();
    var sh = ensureUdhaarSheet_(ss);
    var targetId = String((item && item.id) || "").trim();
    var isDena = (item && item.type === "DENA");
    var amtNum = Number(item && item.amount) || 0;
    var lenaVal = isDena ? 0 : amtNum;
    var denaVal = isDena ? amtNum : 0;
    var partyStr = String((item && item.party) || "").trim();
    var noteStr = String((item && item.note) || "").trim();
    var dtInfo = parseDateTimeInput_((item && (item.dateTimeInput || item.dateTime || item.month)) || "", ss.getSpreadsheetTimeZone());

    var updated = false, changedRow = 0;
    if (targetId && sh.getLastRow() >= 6) {
      var dataRows = sh.getRange(6, 1, sh.getLastRow() - 5, 9).getValues();
      for (var i = 0; i < dataRows.length; i++) {
        var rowId = String(dataRows[i][8] || "").trim();
        if (rowId && rowId === targetId) {
          sh.getRange(6 + i, 2, 1, 5).setValues([[dtInfo.displayStr, partyStr, noteStr, lenaVal, denaVal]]);
          updated = true; changedRow = 6+i;
          break;
        }
      }
    }

    if (!updated) {
      var nextRow = Math.max(6, sh.getLastRow() + 1);
      changedRow = nextRow;
      var serial = nextRow - 5;
      var newId = targetId || ("UDH-" + Date.now() + "-" + Math.floor(Math.random() * 1000));
      sh.getRange(nextRow, 1, 1, 9).setValues([[
        serial, dtInfo.displayStr, partyStr, noteStr, lenaVal, denaVal, "⏳ PENDING", "", newId
      ]]);
    }

    formatUdhaarSheetRows_(sh, changedRow);
    try { cbCacheBustAll_(""); } catch (eCb) {}
    return { ok: true, updated: updated, dateTime: dtInfo.displayStr, dateTimeInput: dtInfo.isoLocal };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function settleUdhaarEntry(id, settledBool, settledDateStr) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var ss = getTargetSpreadsheet_();
    var sh = ensureUdhaarSheet_(ss);
    var tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";
    var nowDt = new Date();
    var settledDisplay = settledBool
      ? Utilities.formatDate(nowDt, tz, "dd/MM/yyyy hh:mm a")
      : "";

    var found = false, changedRow = 0;
    var party = "";
    var note = "";
    var typeCode = "LENA";
    var amount = 0;

    if (sh.getLastRow() >= 6) {
      var rows = sh.getRange(6, 1, sh.getLastRow() - 5, 9).getValues();
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i][8] || "").trim() === String(id).trim()) {
          found = true; changedRow = 6+i;
          if (settledBool && String(rows[i][6]).toLowerCase().indexOf("settled") !== -1) return { ok: true, settledDate: String(rows[i][7] || "") };
          if (!settledBool && String(rows[i][6]).toLowerCase().indexOf("settled") === -1) { syncUdhaarSettlementToCashbook_(ss, id, "", "", "LENA", 0, false, new Date()); return {ok:true, recoveredDate: rows[i][7] instanceof Date ? Utilities.formatDate(rows[i][7], tz, "dd/MM/yyyy hh:mm a") : String(rows[i][7] || "")}; }
          if (!settledBool && rows[i][7]) nowDt = parseDateTimeInput_(rows[i][7], tz).dateObj;
          party = String(rows[i][2] || "").trim();
          note = String(rows[i][3] || "").trim();
          var lenaAmt = parseMoney_(rows[i][4]);
          var denaAmt = parseMoney_(rows[i][5]);
          typeCode = (denaAmt > 0 && lenaAmt === 0) ? "DENA" : "LENA";
          amount = (typeCode === "DENA") ? denaAmt : lenaAmt;


          break;
        }
      }
    }

    if (!found) return { ok: false, error: "Udhaar entry not found." };
    syncUdhaarSettlementToCashbook_(ss, id, party, note, typeCode, amount, Boolean(settledBool), nowDt);
    var recoveredDisplay = settledBool ? "" : Utilities.formatDate(new Date(), tz, "dd/MM/yyyy hh:mm a");
    sh.getRange(changedRow, 7, 1, 2).setValues([[settledBool ? "✅ SETTLED" : "⏳ PENDING", settledBool ? settledDisplay : recoveredDisplay]]);
    formatUdhaarSheetRows_(sh, changedRow);
    try { cbCacheBustAll_(""); } catch (eCb) {}
    return { ok: true, settledDate: settledDisplay, recoveredDate: recoveredDisplay };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  } finally { if (lock.hasLock()) lock.releaseLock(); }
}

function deleteUdhaarEntryOnSheet(id) {
  try {
    var ss = getTargetSpreadsheet_();
    var sh = ensureUdhaarSheet_(ss);
    if (sh.getLastRow() >= 6) {
      var rows = sh.getRange(6, 1, sh.getLastRow() - 5, 9).getValues();
      for (var i = rows.length - 1; i >= 0; i--) {
        if (String(rows[i][8] || "").trim() === String(id).trim()) {
          sh.deleteRow(6 + i);
          break;
        }
      }
    }
    syncUdhaarSettlementToCashbook_(ss, id, "", "", "LENA", 0, false, new Date());
    formatUdhaarSheetRows_(sh);
    try { cbCacheBustAll_(""); } catch (eCb) {}
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function getExcelExportInfo(monthKey) {
  try {
    var ss = getTargetSpreadsheet_();
    var tabName = monthKeyToTabName_(monthKey);
    var sh = ss.getSheetByName(tabName) || ss.getSheets()[0];
    var url = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export?format=xlsx&gid=" + sh.getSheetId();
    return { ok: true, url: url, sheetName: tabName, tempSheetName: "" };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

var USERS_SHEET_NAME = "Users_Profile";
var OTP_STORE_PREFIX = "CB_OTP_V1_";

function getUsersSheet_(ss) {
  var sh = ss.getSheetByName(USERS_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(USERS_SHEET_NAME);
    sh.getRange(1, 1, 1, 9).setValues([[
      "User_ID", "Full_Name", "Email", "Phone", "Role_Or_Business",
      "City_Address", "Password_Hash", "Avatar_Data_Uri", "Updated_At"
    ]]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, 9)
      .setBackground("#0b2349")
      .setFontColor("#ffffff")
      .setFontWeight("bold");
  }
  return sh;
}

function hashPasswordServer_(passStr) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(passStr || "") + "|MyCashbookProSalt2026",
    Utilities.Charset.UTF_8
  );
  return bytes.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? "0" + v : v;
  }).join("");
}

function findUserRowByEmail_(sh, email) {
  var target = String(email || "").trim().toLowerCase();
  if (!target || sh.getLastRow() < 2) return -1;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][2] || "").trim().toLowerCase() === target) {
      return 2 + i;
    }
  }
  return -1;
}

function sanitizeUserRecord_(rowVals) {
  return {
    userId: String(rowVals[0] || ""),
    name: String(rowVals[1] || ""),
    email: String(rowVals[2] || ""),
    phone: String(rowVals[3] || ""),
    business: String(rowVals[4] || ""),
    address: String(rowVals[5] || ""),
    avatarUrl: String(rowVals[7] || ""),
    updatedAt: String(rowVals[8] || "")
  };
}

function registerAccountOnSheet(payload) {
  var registrationLock;
  try {
    var p = payload;
    if (typeof p === "string") {
      try { p = JSON.parse(p); } catch (e) { p = {}; }
    }
    p = p || {};
    var name = String(p.name || "").trim();
    var email = String(p.email || "").trim().toLowerCase();
    var phone = String(p.phone || "").trim();
    var business = String(p.business || "").trim();
    var address = String(p.address || "").trim();
    var password = String(p.password || "").trim();
    var avatarUrl = String(p.avatarUrl || "").trim();

    if (!name || !email || !password) {
      return { ok: false, error: "Full Name, Email Address, and Password are required." };
    }
    if (email.indexOf("@") === -1 || email.indexOf(".") === -1) {
      return { ok: false, error: "Please enter a valid email address." };
    }
    if (password.length < 8) {
      return { ok: false, error: "Password must be at least 8 characters long." };
    }

    registrationLock = LockService.getScriptLock();
    if (!registrationLock.tryLock(10000)) return {ok:false,error:"Server busy. Please try again shortly."};
    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var existingRow = findUserRowByEmail_(sh, email);
    if (existingRow !== -1) {
      return { ok: false, error: "An account with this email already exists. Please log in." };
    }

    var userId = "USR-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    var passHash = hashPasswordServer_(password);
    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var rowData = [userId, name, email, phone, business, address, passHash, avatarUrl, nowStr];
    sh.appendRow(rowData);
    SpreadsheetApp.flush();
    return {
      ok: true,
      message: "Account created successfully.",
      user: sanitizeUserRecord_(rowData)
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  } finally {
    if (registrationLock && registrationLock.hasLock()) registrationLock.releaseLock();
  }
}

function loginAccountOnSheet(email, password) {
  try {
    var cleanEmail = String(email || "").trim().toLowerCase();
    var rawPass = String(password || "").trim();
    if (!cleanEmail || !rawPass) {
      return { ok: false, error: "Please enter both Email Address and Password." };
    }
    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var rowIdx = findUserRowByEmail_(sh, cleanEmail);
    if (rowIdx === -1) {
      return { ok: false, error: "Account not found. Please click Create Account first." };
    }
    var vals = sh.getRange(rowIdx, 1, 1, 9).getValues()[0];
    var storedHash = String(vals[6] || "").trim();
    var inputHash = hashPasswordServer_(rawPass);
    if (storedHash !== inputHash && storedHash !== rawPass) {
      return { ok: false, error: "Incorrect password. Please try again or use Forgot Password." };
    }
    return {
      ok: true,
      message: "Signed in successfully.",
      user: sanitizeUserRecord_(vals)
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function verifyGoogleLogin(payload) {
  try {
    var p = payload;
    if (typeof p === "string") {
      try { p = JSON.parse(p); } catch (e) { p = {}; }
    }
    p = p || {};
    var idToken = String(p.idToken || p.credential || "").trim();
    if (!idToken) {
      return { ok: false, error: "Google sign-in token is missing." };
    }
    var resp = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken), {
      muteHttpExceptions: true
    });
    var info = JSON.parse(resp.getContentText() || "{}");
    if (resp.getResponseCode() !== 200 || !info || !info.email || info.aud !== "289553047156-7cbvkp2186bpe9r07huq306jmja7lgis.apps.googleusercontent.com" || String(info.email_verified) !== "true") {
      return { ok: false, error: "Unable to verify Google account. Please try again." };
    }
    var email = String(info.email).trim().toLowerCase();
    var name = String(info.name || email.split("@")[0]).trim();
    var picture = String(info.picture || "").trim();

    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var rowIdx = findUserRowByEmail_(sh, email);
    if (rowIdx === -1) {
      var userId = "USR-" + Utilities.getUuid().slice(0, 8).toUpperCase();
      var rowData = [userId, name, email, "", "", "", "", picture, nowStr];
      sh.appendRow(rowData);
      SpreadsheetApp.flush();
      return { ok: true, user: sanitizeUserRecord_(rowData) };
    }
    var curVals = sh.getRange(rowIdx, 1, 1, 9).getValues()[0];
    if (!curVals[1]) curVals[1] = name;
    if (picture && !curVals[7]) curVals[7] = picture;
    curVals[8] = nowStr;
    sh.getRange(rowIdx, 1, 1, 9).setValues([curVals]);
    return { ok: true, user: sanitizeUserRecord_(curVals) };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function sendPasswordResetOtp(email) {
  try {
    var cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || cleanEmail.indexOf("@") === -1) {
      return { ok: false, error: "Please enter a valid registered email address." };
    }
    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var rowIdx = findUserRowByEmail_(sh, cleanEmail);
    if (rowIdx === -1) {
      return { ok: false, error: "No account found with this email address." };
    }
    var vals = sh.getRange(rowIdx, 1, 1, 9).getValues()[0];
    var userName = String(vals[1] || "User");
    var props = PropertiesService.getScriptProperties();
    var prior = props.getProperty(OTP_STORE_PREFIX + cleanEmail);
    if (prior && Date.now() - Number(JSON.parse(prior).sentAt || 0) < 60000) return { ok: false, error: "Please wait 60 seconds before requesting another OTP." };
    var otp = String(100000 + (parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 8), 16) % 900000));
    props.setProperty(OTP_STORE_PREFIX + cleanEmail, JSON.stringify({
      otp: otp,
      sentAt: Date.now(),
      expiresAt: Date.now() + 10 * 60 * 1000
    }));

    MailApp.sendEmail({
      to: cleanEmail,
      subject: "My Cashbook Pro — Password Reset OTP: " + otp,
      htmlBody:
        "<div style='font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;'>" +
          "<div style='background:#0b49b8;color:#fff;padding:16px 20px;'>" +
            "<h2 style='margin:0;font-size:18px;color:#ffd43b;'>My Cashbook Pro</h2>" +
            "<div style='font-size:12px;opacity:0.9;'>Password Reset Verification</div>" +
          "</div>" +
          "<div style='padding:20px;color:#0f172a;'>" +
            "<p>Hello <strong>" + userName + "</strong>,</p>" +
            "<p>Your 6-digit password reset verification code is below (valid for 10 minutes):</p>" +
            "<div style='font-size:28px;font-weight:800;letter-spacing:6px;background:#eff6ff;color:#0b49b8;padding:12px 16px;border-radius:10px;text-align:center;margin:16px 0;'>" + otp + "</div>" +
            "<p style='font-size:12px;color:#64748b;'>If you did not request this password reset, please ignore this email.</p>" +
          "</div>" +
        "</div>"
    });

    return { ok: true, message: "A 6-digit OTP has been sent to " + cleanEmail + "." };
  } catch (err) {
    return { ok: false, error: "OTP delivery failed: " + (err && err.message ? err.message : String(err)) };
  }
}

function resetPasswordWithOtp(email, otp, newPassword) {
  try {
    var cleanEmail = String(email || "").trim().toLowerCase();
    var cleanOtp = String(otp || "").trim();
    var nextPass = String(newPassword || "").trim();
    if (!cleanEmail || !cleanOtp || nextPass.length < 4) {
      return { ok: false, error: "Please enter Email, 6-digit OTP, and a new password (minimum 4 characters)." };
    }
    var props = PropertiesService.getScriptProperties();
    var rawRecord = props.getProperty(OTP_STORE_PREFIX + cleanEmail);
    if (!rawRecord) {
      return { ok: false, error: "OTP not found or expired. Please click Send OTP again." };
    }
    var rec = JSON.parse(rawRecord);
    if (Date.now() > Number(rec.expiresAt || 0)) {
      props.deleteProperty(OTP_STORE_PREFIX + cleanEmail);
      return { ok: false, error: "OTP has expired. Please request a new OTP." };
    }
    if (String(rec.otp || "") !== cleanOtp) {
      rec.attempts = Number(rec.attempts || 0) + 1;
      if (rec.attempts >= 5) props.deleteProperty(OTP_STORE_PREFIX + cleanEmail);
      else props.setProperty(OTP_STORE_PREFIX + cleanEmail, JSON.stringify(rec));
      return { ok: false, error: "Invalid OTP. Please check your email and enter the 6-digit code." };
    }
    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var rowIdx = findUserRowByEmail_(sh, cleanEmail);
    if (rowIdx === -1) {
      return { ok: false, error: "User record not found." };
    }
    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    sh.getRange(rowIdx, 7).setValue(hashPasswordServer_(nextPass));
    sh.getRange(rowIdx, 9).setValue(nowStr);
    SpreadsheetApp.flush();
    props.deleteProperty(OTP_STORE_PREFIX + cleanEmail);
    return { ok: true, message: "Password updated successfully. Please log in with your new password." };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function updateUserProfileOnSheet(profile) {
  try {
    var p = profile;
    if (typeof p === "string") {
      try { p = JSON.parse(p); } catch (e) { p = {}; }
    }
    p = p || {};
    var email = String(p.email || "").trim().toLowerCase();
    var name = String(p.name || "").trim();
    var phone = String(p.phone || "").trim();
    var business = String(p.business || "").trim();
    var address = String(p.address || "").trim();
    var avatarUrl = String(p.avatarUrl || "").trim();
    if (!email || !name) {
      return { ok: false, error: "Full Name and Email Address are required." };
    }
    var ss = getTargetSpreadsheet_();
    var sh = getUsersSheet_(ss);
    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var rowIdx = findUserRowByEmail_(sh, email);
    if (rowIdx === -1) {
      var userId = "USR-" + Utilities.getUuid().slice(0, 8).toUpperCase();
      var rowData = [userId, name, email, phone, business, address, "", avatarUrl, nowStr];
      sh.appendRow(rowData);
      SpreadsheetApp.flush();
      return { ok: true, user: sanitizeUserRecord_(rowData) };
    }
    var curVals = sh.getRange(rowIdx, 1, 1, 9).getValues()[0];
    curVals[1] = name;
    curVals[3] = phone;
    curVals[4] = business;
    curVals[5] = address;
    if (avatarUrl) curVals[7] = avatarUrl;
    curVals[8] = nowStr;
    sh.getRange(rowIdx, 1, 1, 9).setValues([curVals]);
    SpreadsheetApp.flush();
    return { ok: true, user: sanitizeUserRecord_(curVals) };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function handleBridgeRequest_(e) {
  var params = (e && e.parameter) ? Object.assign({}, e.parameter) : {};
  var action = String(params.action || "").trim();
  if (e && e.postData && e.postData.contents) {
    try {
      var parsedPost = JSON.parse(e.postData.contents);
      if (parsedPost && typeof parsedPost === "object") {
        if (parsedPost.action) action = String(parsedPost.action).trim();
        params = Object.assign({}, params, parsedPost);
      }
    } catch (errPost) {}
  }
  if (!action) return null;

  var result = { ok: false, error: "Unknown action: " + action };
  try {
    if (action === "getInitialBundle") {
      result = getInitialBundle(params.monthKey || params.month || "");
    } else if (action === "getDashboardData") {
      result = getDashboardData(params.monthKey || params.month || "");
    } else if (action === "cb80Confirm") {
      result = cb80Confirm(typeof params.items === "string" ? JSON.parse(params.items) : params.items);
    } else if (action === "saveTransaction") {
      var txPayload = params.payload;
      if (typeof txPayload === "string") {
        try { txPayload = JSON.parse(txPayload); } catch (e1) { txPayload = null; }
      }
      if (!txPayload || typeof txPayload !== "object") {
        txPayload = {
          rowIndex: params.rowIndex || "",
          date: params.date || "",
          description: params.description || "",
          category: params.category || "General",
          credit: params.credit || "",
          debit: params.debit || ""
        };
      }
      result = saveTransaction(txPayload);
    } else if (action === "deleteTransaction") {
      result = deleteTransaction(params.rowIndex, params.monthKey || params.month || "");
    } else if (action === "clearMonthEntries") {
      result = clearMonthEntries(params.monthKey || params.month || "");
    } else if (action === "getUdhaarEntries") {
      result = getUdhaarEntries(params.monthKey || params.month || "");
    } else if (action === "saveUdhaarEntry") {
      var udhItem = params.item;
      if (typeof udhItem === "string") {
        try { udhItem = JSON.parse(udhItem); } catch (e2) { udhItem = null; }
      }
      if (!udhItem || typeof udhItem !== "object") {
        udhItem = {
          id: params.id || "",
          dateTime: params.dateTime || "",
          month: params.month || "",
          party: params.party || "",
          type: params.type || "LENA",
          amount: params.amount || 0,
          note: params.note || ""
        };
      }
      result = saveUdhaarEntry(udhItem);
    } else if (action === "settleUdhaarEntry") {
      var settledBool = (params.settledBool === true || String(params.settledBool).toLowerCase() === "true");
      result = settleUdhaarEntry(params.id, settledBool, params.settledDateStr || "");
    } else if (action === "deleteUdhaarEntryOnSheet") {
      result = deleteUdhaarEntryOnSheet(params.id);
    } else if (action === "getExcelExportInfo") {
      result = getExcelExportInfo(params.monthKey || params.month || "");
    } else if (action === "registerAccountOnSheet") {
      var regP = params.payload;
      if (typeof regP === "string") {
        try { regP = JSON.parse(regP); } catch (er1) { regP = null; }
      }
      if (!regP || typeof regP !== "object") {
        regP = {
          name: params.name || "",
          email: params.email || "",
          phone: params.phone || "",
          business: params.business || "",
          address: params.address || "",
          password: params.password || "",
          avatarUrl: params.avatarUrl || ""
        };
      }
      result = registerAccountOnSheet(regP);
    } else if (action === "loginAccountOnSheet") {
      result = loginAccountOnSheet(params.email || "", params.password || "");
    } else if (action === "verifyGoogleLogin") {
      var gP = params.payload;
      if (typeof gP === "string") {
        try { gP = JSON.parse(gP); } catch (erG) { gP = null; }
      }
      if (!gP || typeof gP !== "object") {
        gP = { idToken: params.idToken || params.credential || "" };
      }
      result = verifyGoogleLogin(gP);
    } else if (action === "sendPasswordResetOtp") {
      result = sendPasswordResetOtp(params.email || "");
    } else if (action === "resetPasswordWithOtp") {
      result = resetPasswordWithOtp(params.email || "", params.otp || "", params.newPassword || "");
    } else if (action === "updateUserProfileOnSheet") {
      var profP = params.profile;
      if (typeof profP === "string") {
        try { profP = JSON.parse(profP); } catch (er2) { profP = null; }
      }
      if (!profP || typeof profP !== "object") {
        profP = {
          name: params.name || "",
          email: params.email || "",
          phone: params.phone || "",
          business: params.business || "",
          address: params.address || "",
          avatarUrl: params.avatarUrl || ""
        };
      }
      result = updateUserProfileOnSheet(profP);
    } else if (action === "sendContactNoteEmail") {
      var noteP = params.payload;
      if (typeof noteP === "string") {
        try { noteP = JSON.parse(noteP); } catch (erNote) { noteP = null; }
      }
      if (!noteP || typeof noteP !== "object") {
        noteP = {
          name: params.name || "",
          email: params.email || "",
          topic: params.topic || "General Support",
          message: params.message || ""
        };
      }
      result = sendContactNoteEmail(noteP);
    }
  } catch (err) {
    result = { ok: false, error: err && err.message ? err.message : String(err) };
  }

  var jsonStr = JSON.stringify(result);
  var callback = String(params.callback || "").replace(/[^A-Za-z0-9_$]/g, "");
  if (callback) {
    return ContentService.createTextOutput(callback + "(" + jsonStr + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(jsonStr)
    .setMimeType(ContentService.MimeType.JSON);
}


function sendContactNoteEmail(payload) {
  try {
    var data = (payload && typeof payload === "object") ? payload : {};
    if (typeof payload === "string") {
      try { data = JSON.parse(payload); } catch (e0) { data = {}; }
    }
    var senderName = String(data.name || "").trim();
    var senderEmail = String(data.email || "").trim();
    var topic = String(data.topic || "General Support").trim();
    var message = String(data.message || "").trim();

    if (!senderName || !senderEmail || !message) {
      return { ok: false, error: "Please fill Name, Email, and Message." };
    }

    var recipient = "kaitsatnam@gmail.com";
    var slaWindow = "within 24 hours (1 business day)";
    var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
    var nowStr = Utilities.formatDate(new Date(), tz, "dd/MM/yyyy HH:mm:ss");
    var subject = "[My Cashbook Pro] " + topic + " — from " + senderName;
    var body =
      "New Quick Support Note received from My Cashbook Pro\n" +
      "--------------------------------------------------\n" +
      "Time       : " + nowStr + "\n" +
      "Name       : " + senderName + "\n" +
      "Email      : " + senderEmail + "\n" +
      "Topic      : " + topic + "\n" +
      "--------------------------------------------------\n" +
      "Message:\n" + message + "\n";

    MailApp.sendEmail({
      to: recipient,
      replyTo: senderEmail,
      subject: subject,
      body: body
    });

    var autoReplySent = false;
    var autoReplyNote = "";
    try {
      var replySubject = "We received your support request — My Cashbook Pro (" + topic + ")";
      var replyBody =
        "Namaste " + senderName + ",\n\n" +
        "Thank you for contacting My Cashbook Pro Support.\n" +
        "We have received your message regarding \"" + topic + "\" on " + nowStr + ".\n\n" +
        "Expected Response Time:\n" +
        "Our support team will review your request and get back to you " + slaWindow + ".\n\n" +
        "Your Submitted Message:\n" +
        "--------------------------------------------------\n" +
        message + "\n" +
        "--------------------------------------------------\n\n" +
        "For urgent updates, you can also visit:\n" +
        "https://officialkaitsatnam.github.io/My-Cashbook-Pro/\n\n" +
        "Warm regards,\n" +
        "My Cashbook Pro Support Team (Satnam Kait)\n" +
        "Support Email: " + recipient;

      MailApp.sendEmail({
        to: senderEmail,
        replyTo: recipient,
        name: "My Cashbook Pro Support",
        subject: replySubject,
        body: replyBody
      });
      autoReplySent = true;
    } catch (arErr) {
      autoReplySent = false;
      autoReplyNote = " (Auto-reply skipped: " + (arErr && arErr.message ? arErr.message : String(arErr)) + ")";
    }

    var finalMsg = autoReplySent
      ? ("Support note sent to " + recipient + "! A confirmation email has also been sent to " + senderEmail + " (response " + slaWindow + ").")
      : ("Support note sent to " + recipient + "!" + autoReplyNote);

    return {
      ok: true,
      autoReplySent: autoReplySent,
      sla: slaWindow,
      message: finalMsg
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function doPost(e) {
  var bridged = handleBridgeRequest_(e);
  if (bridged) return bridged;
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "No action provided." }))
    .setMimeType(ContentService.MimeType.JSON);
}


// --- v16 Fast Cache & Combined Initial Bundle ---
function cbCacheGet_(key) {
  try {
    var raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function cbCachePut_(key, obj, sec) {
  try {
    var str = JSON.stringify(obj);
    if (str && str.length < 95000) {
      CacheService.getScriptCache().put(key, str, sec || 60);
    }
  } catch (e) {}
}

function cbCacheBustAll_(monthKey) {
  try {
    var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
    var curMk = Utilities.formatDate(new Date(), tz, "yyyy-MM");
    var cleanMonth = String(monthKey || "").trim();
    var cache = CacheService.getScriptCache();

    // Remove chunked v17 cache entries, including all their data chunks.
    cbCacheRemoveLarge_("cb_udh_v17_all");
    cbCacheRemoveLarge_("cb_dash_v17_" + curMk);
    if (cleanMonth) cbCacheRemoveLarge_("cb_dash_v17_" + cleanMonth);

    // Also clear legacy v16 keys left by earlier app versions.
    var legacyKeys = ["cb_udh_v16_all", "cb_dash_v16_" + curMk];
    if (cleanMonth) legacyKeys.push("cb_dash_v16_" + cleanMonth);
    cache.removeAll(legacyKeys);
  } catch (e) {}
}

/**
 * Large JSON cache helpers.
 * CacheService limits each value to about 100 KB. Store larger JSON payloads
 * as small chunks and publish the manifest only after all chunks are written.
 */
function cbCacheGetLarge_(key) {
  try {
    var cache = CacheService.getScriptCache();
    var manifest = cache.get(key);
    if (!manifest) return null;
    var match = String(manifest).match(/^CBL1\|(\d+)\|(\d+)$/);
    if (!match) return null;
    var count = Number(match[1]);
    var expectedLength = Number(match[2]);
    if (!count || count > 500) return null;

    var parts = [];
    for (var batchStart = 0; batchStart < count; batchStart += 100) {
      var batchKeys = [];
      var batchEnd = Math.min(batchStart + 100, count);
      for (var k = batchStart; k < batchEnd; k++) batchKeys.push(key + "__" + k);
      var batchValues = cache.getAll(batchKeys);
      for (var j = 0; j < batchKeys.length; j++) {
        var part = batchValues[batchKeys[j]];
        if (part === null || part === undefined) return null;
        parts.push(part);
      }
    }
    var joined = parts.join("");
    if (joined.length !== expectedLength) return null;
    return JSON.parse(joined);
  } catch (e) {
    return null;
  }
}

function cbCachePutLarge_(key, obj, sec) {
  try {
    var cache = CacheService.getScriptCache();
    var serialized = JSON.stringify(obj);
    if (!serialized) return false;
    cbCacheRemoveLarge_(key);

    // 18,000 UTF-16 code units stays comfortably below CacheService's
    // per-value byte limit, including Hindi and other multi-byte text.
    var chunkSize = 18000;
    var parts = [];
    var start = 0;
    while (start < serialized.length) {
      var end = Math.min(start + chunkSize, serialized.length);
      // Never split a UTF-16 surrogate pair (for example, emoji).
      if (end < serialized.length) {
        var lastCode = serialized.charCodeAt(end - 1);
        if (lastCode >= 0xD800 && lastCode <= 0xDBFF) end--;
      }
      parts.push(serialized.slice(start, end));
      start = end;
    }
    var count = parts.length;
    if (!count || count > 500) return false;

    for (var batchStart = 0; batchStart < count; batchStart += 100) {
      var batchValues = {};
      var batchEnd = Math.min(batchStart + 100, count);
      for (var i = batchStart; i < batchEnd; i++) {
        batchValues[key + "__" + i] = parts[i];
      }
      cache.putAll(batchValues, sec || 60);
    }
    // Manifest is written last so incomplete writes are never treated as valid.
    cache.put(key, "CBL1|" + count + "|" + serialized.length, sec || 60);
    return true;
  } catch (e) {
    return false;
  }
}

function cbCacheRemoveLarge_(key) {
  try {
    var cache = CacheService.getScriptCache();
    var manifest = cache.get(key);
    var match = manifest && String(manifest).match(/^CBL1\|(\d+)\|(\d+)$/);
    var keys = [key];
    if (match) {
      var count = Math.min(Number(match[1]) || 0, 500);
      for (var i = 0; i < count; i++) keys.push(key + "__" + i);
    }
    for (var batchStart = 0; batchStart < keys.length; batchStart += 100) {
      cache.removeAll(keys.slice(batchStart, batchStart + 100));
    }
  } catch (e) {}
}

function getInitialBundle(monthKey) {
  try {
    var tz = Session.getScriptTimeZone() || "Asia/Kolkata";
    var mk = String(monthKey || Utilities.formatDate(new Date(), tz, "yyyy-MM")).trim();
    var dash = getDashboardData(mk);
    var udh = getUdhaarEntries(mk);
    return {
      ok: true,
      month: mk,
      dashboard: dash,
      udhaar: udh || { ok: true, entries: [] }
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function cb80Find_(sh,start,col,id) {
  if (!sh || sh.getLastRow()<start || sh.getMaxColumns()<col) return 0;
  var cell=sh.getRange(start,col,sh.getLastRow()-start+1,1).createTextFinder(id).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : 0;
}
function cb80Confirm(items) {
  if (!Array.isArray(items) || items.length>20) return {ok:false,error:"Invalid confirmation batch"};
  var ss=getTargetSpreadsheet_(), confirmed=[], sheets={};
  items.forEach(function(x){
    if (!x || typeof x.id!=="string") return;
    var sh, row=0;
    if(x.kind==="main" && /^CB80-[a-zA-Z0-9-]{10,80}$/.test(x.id) && /^\d{4}-(0[1-9]|1[0-2])$/.test(x.month)) {
      if (!(x.month in sheets)) sheets[x.month]=ss.getSheetByName(monthKeyToTabName_(x.month));
      sh=sheets[x.month]; if(sh && sh.getMaxColumns()>=9 && sh.getRange(findHeaderRow_(sh),9).getValue()==="CB Sync ID") row=cb80Find_(sh,findHeaderRow_(sh)+1,9,x.id);
    } else if(x.kind==="udhaar" && /^UDH-[0-9-]+$/.test(x.id)) { sh=ss.getSheetByName(UDHAAR_SHEET_NAME); row=cb80Find_(sh,6,9,x.id); }
    if(row) confirmed.push(x.id);
  });
  return {ok:true,confirmed:confirmed};
}
