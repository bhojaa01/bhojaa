const fs = require("fs");
const path = require("path");
const vm = require("vm");
const config = require("../config");

let dict = null;

// The app's translations live in web/i18n.js. The server reads the same file so push messages match the app's wording.
function load() {
  if (dict) return dict;
  try {
    const code = fs.readFileSync(path.join(config.webDir, "i18n.js"), "utf8").replace(/\(function trPage[\s\S]*$/, "");
    const box = { localStorage: { getItem: () => null, setItem() {} }, document: null };
    vm.runInNewContext(code + "\nthis.TR_LANGS = TR_LANGS; this.TR_TEXT = TR_TEXT;", box);
    dict = { langs: box.TR_LANGS.map(([code]) => code), text: box.TR_TEXT };
  } catch (e) {
    console.log("i18n", e.message);
    dict = { langs: ["en"], text: {} };
  }
  return dict;
}

// `key` is the English text; other languages fall back to it when a translation is missing.
function tr(key, lang, params) {
  const { langs, text } = load();
  const row = text[key];
  const i = langs.indexOf(lang) - 1;
  const s = (i >= 0 && row && row[i]) || key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params && params[k] != null ? String(params[k]) : ""));
}

function has(key) {
  return !!load().text[key];
}

module.exports = { tr, has };
