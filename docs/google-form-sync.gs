/**
 * Zenflo: send every "Service Request Form-Zenflo" response to the platform.
 *
 * Install (once), in the Google Sheet that receives the form responses:
 *   1. Extensions > Apps Script. Paste this file.
 *   2. Project Settings > Script properties, add:
 *        ZENFLO_URL     https://<your-app-domain>/api/integrations/service-form
 *        ZENFLO_SECRET  the same value as SERVICE_FORM_WEBHOOK_SECRET in the app
 *   3. Triggers > Add trigger: function onFormSubmit, event source "From spreadsheet",
 *      event type "On form submit".
 *
 * The platform ignores a response it has already received, so resyncAll()
 * can be run at any time to push anything that was missed.
 */
var RESPONSE_SHEET = 'Form Responses 1';
var TIME_ZONE = 'Asia/Kolkata';

function onFormSubmit(e) {
  var sheet = e.range.getSheet();
  if (sheet.getName() !== RESPONSE_SHEET) return;
  sendRow_(sheet, e.range.getRow());
}

function resyncAll() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(RESPONSE_SHEET);
  for (var r = 2; r <= sheet.getLastRow(); r++) sendRow_(sheet, r);
}

function sendRow_(sheet, rowNumber) {
  var props = PropertiesService.getScriptProperties();
  var width = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0];
  var values = sheet.getRange(rowNumber, 1, 1, width).getValues()[0];
  if (!values[0]) return; // no Timestamp = not a response row

  var row = {};
  for (var i = 0; i < headers.length; i++) {
    var key = String(headers[i]).replace(/\s+/g, ' ').trim();
    var value = values[i];
    if (!key || value === '' || value === null) continue;
    if (value instanceof Date) {
      value = Utilities.formatDate(value, TIME_ZONE, key === 'Timestamp' ? "yyyy-MM-dd'T'HH:mm:ss.SSS" : 'yyyy-MM-dd');
    }
    row[key] = value;
  }

  var response = UrlFetchApp.fetch(props.getProperty('ZENFLO_URL'), {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-zenflo-secret': props.getProperty('ZENFLO_SECRET') },
    payload: JSON.stringify({ row: row }),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() >= 400) {
    console.error('Zenflo sync failed for row ' + rowNumber + ': ' + response.getResponseCode() + ' ' + response.getContentText());
  }
}
