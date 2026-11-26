const config = require("../config");

// The language a signed-in user picked in the app; English when unset or unsupported.
function langOf(user) {
  const l = user && user.lang;
  return config.langs.includes(l) ? l : config.langs[0];
}

// A category or food name in `lang`, falling back to the English `name`.
function named(row, lang) {
  if (!row) return "";
  const t = lang && row.names && String(row.names[lang] || "").trim();
  return t || row.name || "";
}

// Only keeps translations for supported non-English languages.
function namesOf(input) {
  const out = {};
  config.langs.slice(1).forEach((l) => {
    const v = String((input && input[l]) || "").trim();
    if (v) out[l] = v;
  });
  return out;
}

module.exports = { langOf, named, namesOf };
