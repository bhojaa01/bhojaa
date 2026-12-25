const { User, Token, Admin } = require("../models");
const { json, tokenOf } = require("../utils/http");

function requireAuth(req, res, next) {
  const t = tokenOf(req);
  const p = Token.claims(t);
  const id = p && p.kind === "user" ? p.sub : null;
  const user = id ? User.findById(id) : null;
  if (!user || !User.hasToken(user, t)) return json(res, 401, { error: "Login required" });
  User.touch(user);
  const role = p.role === "seeker" || p.role === "giver" ? p.role : user.role;
  req.user = Object.assign({}, user, { role });
  next();
}

// For routes that work with or without a login: sets req.user when the token is good.
function optionalAuth(req, res, next) {
  const t = tokenOf(req);
  const p = Token.claims(t);
  const user = p && p.kind === "user" && p.sub ? User.findById(p.sub) : null;
  if (user && User.hasToken(user, t)) req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const t = tokenOf(req);
  const p = Token.claims(t);
  const row = p && p.kind === "admin" && p.sub ? Admin.findById(p.sub) : null;
  if (!row || !Token.same(row.token, t)) return json(res, 401, { error: "Admin login required" });
  req.admin = row;
  next();
}

// Admin login plus access to one admin menu section ("read" or "write"), or "super" for super admins only.
function requirePerm(section, level) {
  return (req, res, next) => requireAdmin(req, res, () => {
    const ok = section === "super" ? Admin.roleOf(req.admin) === "super" : Admin.can(req.admin, section, level);
    if (!ok) return json(res, 403, { error: "You don’t have access to this. Ask a super admin." });
    next();
  });
}

module.exports = { requireAuth, optionalAuth, requireAdmin, requirePerm };
