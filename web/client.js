// Live site → production API (real OTPs). Vercel previews → QA API (OTP is always 1234).
const LIVE_HOSTS = ["bhojaa.in", "www.bhojaa.in", "bhojaa.vercel.app"];
const QA_API = "";
const API = location.hostname === "localhost" || location.hostname === "127.0.0.1"
  ? "http://localhost:4000"
  : !LIVE_HOSTS.includes(location.hostname) && QA_API
    ? QA_API
    : "https://bhojaa-production.up.railway.app";

const SP = {
  apiUrl: API,
  token() { return localStorage.getItem("sp_token") || ""; },
  claims() {
    const part = (this.token().split(".")[1] || "").replace(/-/g, "+").replace(/_/g, "/");
    if (!part) return null;
    try {
      const pad = part + "=".repeat((4 - part.length % 4) % 4);
      const p = JSON.parse(atob(pad));
      if (p.exp && p.exp * 1000 <= Date.now()) return null;
      return p;
    } catch { return null; }
  },
  user() { try { return JSON.parse(localStorage.getItem("sp_user") || "null"); } catch { return null; } },
  setSession(token, user) {
    if (token) localStorage.setItem("sp_token", token);
    let place = null;
    try { place = JSON.parse(localStorage.getItem("sp_place") || "null"); } catch {}
    const u = { ...(user || {}) };
    delete u.token;
    localStorage.setItem("sp_user", JSON.stringify(this.mergePlace(u, place)));
    // The account's saved language wins, so a change made on another device shows up here too.
    if (u.lang && u.lang !== trLang() && !this.keepLang) {
      trSetLang(u.lang);
      location.reload();
    }
  },
  clearSession() {
    localStorage.removeItem("sp_token");
    localStorage.removeItem("sp_user");
    localStorage.removeItem("sp_place");
    try { sessionStorage.clear(); } catch {}
  },
  pin(lat, lng) {
    return {
      lat: Math.round(Number(lat) * 10000) / 10000,
      lng: Math.round(Number(lng) * 10000) / 10000
    };
  },
  thinAddr(s) {
    const t = String(s || "").trim().toLowerCase();
    return !t || t === "koramangala, bengaluru";
  },
  mergePlace(user, pos) {
    if (!user) user = {};
    if (!pos) return user;
    const u = { ...user };
    if (Number.isFinite(Number(pos.lat))) u.lat = pos.lat;
    if (Number.isFinite(Number(pos.lng))) u.lng = pos.lng;
    if (pos.city) u.city = pos.city;
    if (pos.state) u.state = pos.state;
    if (pos.country) u.country = pos.country;
    if (pos.address && this.thinAddr(u.address)) u.address = pos.address;
    return u;
  },
  async placeOf(lat, lng) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    try {
      const r = await fetch(
        "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude="
          + lat + "&longitude=" + lng + "&localityLanguage=en",
        { signal: ctrl.signal }
      );
      const d = await r.json();
      const city = d.city || d.locality || "";
      const state = d.principalSubdivision || "";
      const country = d.countryName || "";
      const adm = ((d.localityInfo || {}).administrative || [])
        .slice()
        .sort((a, b) => (b.adminLevel || 0) - (a.adminLevel || 0));
      const area = (adm.map((a) => a && a.name).find((n) => n && n !== city && n !== state && n !== country)) || "";
      return { city, state, country, address: area || city };
    } catch {
      return {};
    } finally {
      clearTimeout(t);
    }
  },
  locate() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        async (p) => {
          const pos = this.pin(p.coords.latitude, p.coords.longitude);
          const out = { ...pos, ...(await this.placeOf(pos.lat, pos.lng)) };
          try { localStorage.setItem("sp_place", JSON.stringify(out)); } catch {}
          resolve(out);
        },
        () => resolve(null),
        { timeout: 8000, maximumAge: 0, enableHighAccuracy: true }
      );
    });
  },
  async logout() {
    await Push.detach();
    try { await this.api("/api/logout", { body: {}, allow401: true }); } catch {}
    this.clearSession();
    location.href = "login.html";
  },
  async api(path, opts = {}) {
    const headers = {};
    if (this.token()) headers.Authorization = "Bearer " + this.token();
    if (opts.body) headers["Content-Type"] = "application/json";
    const res = await fetch(this.apiUrl + path, {
      method: opts.method || (opts.body ? "POST" : "GET"),
      headers,
      cache: "no-store",
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !opts.allow401) {
      this.clearSession();
      location.href = "login.html";
      throw new Error(tr("Login required"));
    }
    if (!res.ok) throw new Error(data.error || tr("Request failed"));
    return data;
  },
  qs(name) { return new URLSearchParams(location.search).get(name); },
  left(min) {
    if (min <= 0) return tr("Expired");
    if (min < 60) return tr("{n} min left", { n: min });
    return tr("{n} hr left", { n: Math.round(min / 60) });
  },
  when(t) {
    if (t == null || t === "") return "—";
    const d = new Date(typeof t === "number" && t < 1e12 ? t * 1000 : t);
    if (!Number.isFinite(d.getTime())) return "—";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    let h = d.getHours();
    const min = String(d.getMinutes()).padStart(2, "0");
    const ap = tr(h >= 12 ? "PM" : "AM");
    h = h % 12 || 12;
    return dd + "-" + mm + "-" + d.getFullYear() + " " + String(h).padStart(2, "0") + ":" + min + ap;
  },
  // New accounts are saved as "Neighbor" until people set a name.
  person(name) {
    return !name || name === "Neighbor" ? tr("Neighbor") : name;
  },
  who(name, phone) {
    const n = SP.person(name);
    return phone ? n + " · " + phone : n;
  },
  statusLabel(s) {
    const label = ({ requested: "Waiting", accepted: "Accepted", collected: "Collected", declined: "Declined", open: "Open", reserved: "Reserved", done: "Done", matched: "Matched", expired: "Expired" })[s];
    return label ? tr(label) : s;
  }
};

function role() {
  return (SP.user() || {}).role || "";
}

function home() {
  return role() === "giver" ? "provider.html" : "app.html";
}

const PAGE = 10;
function takeMore(rows, n) {
  const all = rows || [];
  const take = Math.min(Math.max(PAGE, n || PAGE), all.length);
  return { rows: all.slice(0, take), shown: take, total: all.length, more: take < all.length };
}
function moreBar(key, shown, total) {
  if (!total || shown >= total) return "";
  return `<p class="muted pager-meta" data-more="${key}">${tr("{shown} of {total}", { shown, total })}</p>`;
}
function watchMore(root, onMore) {
  (root.querySelectorAll("[data-more]") || []).forEach((el) => {
    const io = new IntersectionObserver((entries) => {
      if (entries[0] && entries[0].isIntersecting) {
        io.disconnect();
        onMore(el.dataset.more);
      }
    }, { rootMargin: "180px" });
    io.observe(el);
  });
}

function bindWhenPicker(rootId, hiddenId, btnId) {
  const root = document.getElementById(rootId);
  const hidden = document.getElementById(hiddenId);
  const btn = document.getElementById(btnId);
  if (!root || !hidden || !btn) return;
  const pop = root.querySelector(".when-pop");
  const cal = root.querySelector(".when-cal");
  const times = root.querySelector(".when-times");
  const names = ["January","February","March","April","May","June","July","August","September","October","November","December"].map((m) => tr(m));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tom = new Date(today);
  tom.setDate(tom.getDate() + 1);
  let view = new Date(today.getFullYear(), today.getMonth(), 1);
  let selected = new Date(Date.now() + 60 * 60 * 1000);
  selected.setSeconds(0, 0);
  if (selected.getMinutes() > 30) { selected.setHours(selected.getHours() + 1); selected.setMinutes(0); }
  else if (selected.getMinutes() > 0) selected.setMinutes(30);
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function label() {
    const t = selected.toLocaleTimeString(trLocale(), { hour: "numeric", minute: "2-digit" });
    const d = sameDay(selected, today) ? tr("Today") : sameDay(selected, tom) ? tr("Tomorrow") : selected.toLocaleDateString(trLocale());
    return d + ", " + t;
  }
  function apply() {
    hidden.value = selected.toISOString();
    btn.textContent = label();
  }
  function draw() {
    const y = view.getFullYear(), m = view.getMonth();
    const first = new Date(y, m, 1);
    const start = (first.getDay() + 6) % 7;
    const dim = new Date(y, m + 1, 0).getDate();
    const thisMonth = today.getFullYear() === y && today.getMonth() === m;
    let days = "";
    for (let i = 0; i < start; i++) days += "<span></span>";
    for (let d = 1; d <= dim; d++) {
      const dt = new Date(y, m, d);
      const ok = dt.getTime() >= today.getTime();
      const on = sameDay(dt, selected) ? " on" : "";
      days += `<button type="button" data-day="${d}" class="${on}" ${ok ? "" : "disabled"}>${d}</button>`;
    }
    cal.innerHTML = `<h4><button type="button" class="when-nav" id="prev-m" ${thisMonth ? "disabled" : ""}>‹</button>${names[m]} ${y}<button type="button" class="when-nav" id="next-m">›</button></h4><div class="when-week">${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => `<span>${tr(w)}</span>`).join("")}</div><div class="when-days">${days}</div>`;
    const prev = cal.querySelector("#prev-m");
    const next = cal.querySelector("#next-m");
    if (prev) prev.onclick = (e) => { e.stopPropagation(); view.setMonth(view.getMonth() - 1); draw(); };
    if (next) next.onclick = (e) => { e.stopPropagation(); view.setMonth(view.getMonth() + 1); draw(); };
    cal.querySelectorAll("[data-day]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        selected.setFullYear(y, m, Number(b.dataset.day));
        if (selected.getTime() <= Date.now()) {
          const n = new Date(Date.now() + 30 * 60 * 1000);
          selected.setHours(n.getHours(), n.getMinutes() >= 30 ? 30 : 0, 0, 0);
          if (selected.getTime() <= Date.now()) selected.setMinutes(selected.getMinutes() + 30);
        }
        apply();
        draw();
      };
    });
    let slots = "";
    for (let h = 6; h <= 23; h++) {
      for (const min of [0, 30]) {
        if (h === 23 && min === 30) continue;
        const slot = new Date(selected);
        slot.setHours(h, min, 0, 0);
        const past = slot.getTime() <= Date.now();
        const on = slot.getHours() === selected.getHours() && slot.getMinutes() === selected.getMinutes() && !past;
        const txt = slot.toLocaleTimeString(trLocale(), { hour: "numeric", minute: "2-digit" });
        slots += `<button type="button" data-h="${h}" data-m="${min}" class="${on ? "on" : ""}" ${past ? "disabled" : ""}>${txt}</button>`;
      }
    }
    times.innerHTML = slots;
    times.querySelectorAll("button[data-h]").forEach((b) => {
      if (b.disabled) return;
      b.onclick = (e) => {
        e.stopPropagation();
        selected.setHours(Number(b.dataset.h), Number(b.dataset.m), 0, 0);
        apply();
        draw();
      };
    });
    const focus = times.querySelector("button.on") || times.querySelector("button:not([disabled])");
    if (focus) times.scrollTop = Math.max(0, focus.offsetTop - 24);
  }
  // The page behind an open picker is dimmed so it reads as a popup.
  function show(on) {
    pop.classList.toggle("hide", !on);
    document.body.classList.toggle("picking", on);
  }
  apply();
  const applyBtn = root.querySelector(".when-apply");
  if (applyBtn) applyBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    apply();
    show(false);
  };
  btn.onclick = (e) => {
    e.stopPropagation();
    if (pop.classList.contains("hide")) {
      show(true);
      draw();
    } else show(false);
  };
  document.addEventListener("click", (e) => {
    if (!root.contains(e.target) && !pop.classList.contains("hide")) show(false);
  });
}

function requireAuth() {
  if (!SP.token() || !SP.claims()) {
    SP.clearSession();
    location.href = "login.html";
    return false;
  }
  return true;
}

function paintNav() {
  const nav = document.querySelector(".nav");
  const r = role();
  const page = document.body.dataset.page;
  const top = document.querySelector(".top");
  if (top) {
    const box = top.querySelector(".mode-toggle");
    if (box) box.remove();
  }
  const logo = document.querySelector(".logo");
  if (logo && !logo.querySelector(".mode")) {
    const chip = document.createElement("a");
    chip.className = "badge mode";
    chip.href = "role.html";
    chip.textContent = r === "giver" ? tr("Give") : r === "seeker" ? tr("Need") : "";
    if (chip.textContent) logo.appendChild(chip);
  } else if (logo) {
    const chip = logo.querySelector(".mode");
    if (chip) chip.textContent = r === "giver" ? tr("Give") : r === "seeker" ? tr("Need") : "";
  }
  if (!nav) return;
  if (r === "giver") {
    nav.innerHTML = `<a class="${page === "give" ? "on" : ""}" href="provider.html">${tr("Give")}</a><a class="${page === "mine" || page === "listing" || page === "order" ? "on" : ""}" href="mine.html">${tr("Mine")}</a><a class="${page === "profile" ? "on" : ""}" href="profile.html">${tr("Account")}</a><a class="${page === "help" ? "on" : ""}" href="help.html">${tr("Help")}</a>`;
  } else {
    nav.innerHTML = `<a class="${page === "nearby" || page === "listing" ? "on" : ""}" href="app.html">${tr("Nearby")}</a><a class="${page === "need" ? "on" : ""}" href="need.html">${tr("Need")}</a><a class="${page === "mine" || page === "order" ? "on" : ""}" href="mine.html">${tr("Mine")}</a><a class="${page === "profile" ? "on" : ""}" href="profile.html">${tr("Account")}</a><a class="${page === "help" ? "on" : ""}" href="help.html">${tr("Help")}</a>`;
  }
}

// Phone alerts (web push). They stay off until the server has its keys and the person allows notifications.
const Push = {
  ok: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  state() { return this.ok ? Notification.permission : "unsupported"; },
  async key() {
    try {
      const k = sessionStorage.getItem("sp_push_key");
      if (k) return k;
    } catch {}
    let key = "";
    try { key = (await SP.api("/api/push/key", { allow401: true })).key || ""; } catch { return ""; }
    // An empty answer is not kept, so alerts can start as soon as the server has its key.
    try { if (key) sessionStorage.setItem("sp_push_key", key); } catch {}
    return key;
  },
  bytes(key) {
    const b = atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  },
  text(buf) {
    return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  // Just after the browser starts, a first subscribe can hang without ever failing, while a later one works.
  // So each try gets a time limit, and it is tried again.
  async subscribe(reg, key) {
    for (let i = 0; i < 3; i++) {
      const sub = await Promise.race([
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this.bytes(key) }),
        new Promise((done) => setTimeout(() => done(null), 8000))
      ]);
      if (sub) return sub;
    }
    throw new Error("Could not subscribe to alerts");
  },
  // Saves this device's subscription against the account that is logged in, or against nobody before login.
  async sync() {
    if (this.state() !== "granted") return false;
    const key = await this.key();
    if (!key) return false;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with older server keys cannot be used any more.
    if (sub && sub.options.applicationServerKey && this.text(sub.options.applicationServerKey) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) sub = await this.subscribe(reg, key);
    const mark = sub.endpoint.slice(-16) + "|" + SP.token().slice(-16) + "|" + trLang();
    try { if (sessionStorage.getItem("sp_push_sync") === mark) return true; } catch {}
    await SP.api("/api/push/subscribe", { body: { subscription: sub.toJSON(), lang: trLang() }, allow401: true });
    try { sessionStorage.setItem("sp_push_sync", mark); } catch {}
    return true;
  },
  // Shows the browser's permission prompt. Returns "granted", "denied", "default" or "error".
  async enable() {
    if (!this.ok) return "denied";
    const state = await Notification.requestPermission();
    if (state !== "granted") return state;
    this.why = "";
    try {
      if (await this.sync()) return "granted";
      this.why = "no key";
    } catch (e) {
      // Kept so the screen can show why it failed (which step, and which push service the phone uses).
      let host = "";
      try {
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) host = new URL(sub.endpoint).hostname;
      } catch {}
      this.why = String((e && e.message) || e) + (host ? " [" + host + "]" : "");
    }
    return "error";
  },
  // On logout this device stops getting the account's alerts.
  async detach() {
    if (!this.ok) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) await SP.api("/api/push/detach", { body: { endpoint: sub.endpoint }, allow401: true });
      sessionStorage.removeItem("sp_push_sync");
    } catch {}
  }
};

const BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0112 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 004 0"/></svg>';

// The "turn on alerts" box. Resolves to null when there is nothing to ask:
// alerts are already on, not possible on this device, or not set up on the server.
async function pushBox(where) {
  if (!Push.ok || Push.state() === "granted" || !(await Push.key())) return null;
  const box = document.createElement("div");
  box.className = "push-card";
  const blocked = `<p class="muted">${tr("Alerts are blocked. Allow notifications for Bhojaa in your phone or browser settings.")}</p>`;
  const small = where === "bell" || where === "settings";
  if (Push.state() === "denied") {
    if (!small) return null;
    box.innerHTML = blocked;
    return box;
  }
  const why = where === "login"
    ? tr("Know when free food is shared near you, even when Bhojaa is closed.")
    : tr("Know right away when someone requests your food or accepts your request, even when Bhojaa is closed.");
  box.innerHTML = `<span class="push-ico">${BELL_SVG}</span>
    <div class="push-body"><b>${tr("Get alerts on your phone")}</b><p class="muted">${why}</p></div>
    <div class="push-actions">
      <button class="btn" type="button" data-on>${tr("Turn on")}</button>
      ${small ? "" : `<button class="ghost" type="button" data-later>${tr("Not now")}</button>`}
    </div>`;
  box.querySelector("[data-on]").onclick = async (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = tr("Turning on…");
    const state = await Push.enable();
    btn.disabled = false;
    btn.textContent = label;
    box.querySelectorAll(".push-fail").forEach((n) => n.remove());
    if (state === "error") {
      const p = document.createElement("p");
      p.className = "muted push-fail";
      p.textContent = tr("Could not turn on alerts. Please try again.") + (Push.why ? " (" + Push.why + ")" : "");
      box.querySelector(".push-body").appendChild(p);
    }
    if (state === "granted") {
      box.innerHTML = `<p class="ok">${tr("Alerts are on for this device.")}</p>`;
      if (!small) setTimeout(() => box.remove(), 4000);
    } else if (state === "denied") box.innerHTML = blocked;
  };
  const later = box.querySelector("[data-later]");
  if (later) later.onclick = () => {
    try { localStorage.setItem("sp_push_later", String(Date.now())); } catch {}
    box.remove();
  };
  return box;
}

// Shows the box under the page header. After "Not now" it stays away for a week.
async function pushCard(where) {
  if (document.querySelector(".wrap > .push-card")) return;
  let later = 0;
  try { later = Number(localStorage.getItem("sp_push_later")) || 0; } catch {}
  if (Date.now() - later < 7 * 24 * 3600 * 1000) return;
  const anchor = document.querySelector(".top, .entry-head");
  const box = anchor && await pushBox(where);
  if (box) anchor.insertAdjacentElement("afterend", box);
}

// In the installed app (Play Store or home screen) alerts are asked for once, on first open, the way
// other apps do. In a browser tab people use the "Turn on" button instead. Returns true when it asked.
function autoAskPush() {
  const inApp = matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
  if (!inApp || !Push.ok || Push.state() !== "default") return false;
  try {
    if (localStorage.getItem("sp_push_auto2")) return false;
  } catch { return false; }
  // The one automatic ask is used up only when the popup can really be shown.
  Push.key().then((key) => {
    if (!key) return;
    try { localStorage.setItem("sp_push_auto2", "1"); } catch {}
    Push.enable();
  }).catch(() => {});
  return true;
}

// Called just before the redirect that follows posting or requesting food: the next page offers alerts.
function askPushSoon() {
  try { sessionStorage.setItem("sp_ask_push", "1"); } catch {}
}

const escHtml = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// One notification as a sentence in the reader's language. The same English keys are used for push messages on the server.
function bellText(n) {
  const p = { name: n.name || tr("Neighbor"), food: n.food || "" };
  if (n.type === "request") return tr("{name} requested your {food}", p);
  if (n.type === "accepted") return tr("{name} accepted your request for {food}. The pickup address is ready.", p);
  if (n.type === "declined") return tr("Your request for {food} was not accepted. It went to someone else.", p);
  if (n.type === "collected") return tr("{name} marked {food} as collected", p);
  if (n.type === "offer") return tr("{name} has food for your request: {food}. The pickup address is ready.", p);
  if (n.type === "nearby") return tr("{name} posted {food} near you", p);
  if (n.type === "support") return tr("Support replied to your question");
  return "";
}

// The bell in the header: an unread count that refreshes on its own, and the list when opened.
function paintBell() {
  const top = document.querySelector(".top");
  if (!top || top.querySelector(".bell-wrap")) return;
  const wrap = document.createElement("div");
  wrap.className = "bell-wrap";
  wrap.innerHTML = `<button class="bell-btn" type="button" aria-label="${tr("Notifications")}" aria-haspopup="true" aria-expanded="false">
      ${BELL_SVG}
      <span class="bell-count hide"></span>
    </button>
    <div class="bell-panel hide" role="dialog" aria-label="${tr("Notifications")}">
      <div class="bell-head">${tr("Notifications")}</div>
      <div class="bell-push"></div>
      <div class="bell-list"></div>
    </div>`;
  top.insertBefore(wrap, top.querySelector(".lang-wrap, [data-lang-pick]"));
  const btn = wrap.querySelector(".bell-btn");
  const panel = wrap.querySelector(".bell-panel");
  const list = wrap.querySelector(".bell-list");
  const count = wrap.querySelector(".bell-count");
  const isOpen = () => !panel.classList.contains("hide");

  function setCount(n) {
    count.textContent = n > 9 ? "9+" : String(n);
    count.classList.toggle("hide", !n);
  }
  async function refresh() {
    if (document.hidden || isOpen() || !SP.token()) return;
    try { setCount((await SP.api("/api/notifications/unread", { allow401: true })).count || 0); } catch {}
  }
  async function load() {
    pushBox("bell").then((box) => wrap.querySelector(".bell-push").replaceChildren(...(box ? [box] : []))).catch(() => {});
    list.innerHTML = `<p class="bell-empty muted">…</p>`;
    try {
      const data = await SP.api("/api/notifications");
      // A message from the Bhojaa team carries its own title and text; the rest are built from their type.
      const rows = (data.items || [])
        .map((n) => ({ n, html: n.type === "admin" ? `<b class="bell-title">${escHtml(n.title)}</b>${escHtml(n.body)}` : escHtml(bellText(n)) }))
        .filter((x) => x.html);
      list.innerHTML = rows.length
        ? rows.map(({ n, html }) => `<a class="bell-item${n.read ? "" : " is-new"}" href="${escHtml(n.link)}"${n.type === "admin" ? ` data-open="${escHtml(n.id)}"` : ""}>
            <span class="bell-text">${html}</span>
            <span class="bell-when">${escHtml(whenLine(n.at))}</span>
          </a>`).join("")
        : `<div class="bell-empty"><b>${tr("No notifications yet")}</b><p class="muted">${tr("Pickup requests and updates will show here.")}</p></div>`;
      // Seeing the list counts as reading it; new ones stay highlighted until it is closed.
      if (data.unread) SP.api("/api/notifications/read", { body: {} }).catch(() => {});
      setCount(0);
    } catch (e) {
      list.innerHTML = `<p class="bell-empty err">${escHtml(e.message)}</p>`;
    }
  }
  function open(on) {
    panel.classList.toggle("hide", !on);
    btn.setAttribute("aria-expanded", on ? "true" : "false");
    if (on) load();
  }
  btn.addEventListener("click", (e) => { e.stopPropagation(); open(!isOpen()); });
  // Tells the server a team message was opened. keepalive lets the request finish while the page changes.
  list.addEventListener("click", (e) => {
    const item = e.target.closest("[data-open]");
    if (!item) return;
    fetch(SP.apiUrl + "/api/notifications/open", {
      method: "POST",
      keepalive: true,
      headers: { Authorization: "Bearer " + SP.token(), "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.dataset.open })
    }).catch(() => {});
  });
  document.addEventListener("click", (e) => { if (isOpen() && !wrap.contains(e.target)) open(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { open(false); btn.focus(); } });
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 30000);
  refresh();
  let ask = false;
  try { ask = sessionStorage.getItem("sp_ask_push") === "1"; sessionStorage.removeItem("sp_ask_push"); } catch {}
  if (ask) pushCard("app");
}

function requireMode(need) {
  if (!requireAuth()) return false;
  const r = role();
  if (r !== "seeker" && r !== "giver") {
    location.href = "role.html";
    return false;
  }
  if (need && r !== need) {
    location.href = home();
    return false;
  }
  paintNav();
  paintBell();
  return true;
}

async function pickRole(next) {
  const user = await SP.api("/api/me", { body: { role: next } });
  SP.setSession(user.token || SP.token(), user);
  location.href = next === "giver" ? "provider.html" : "app.html";
}

async function pageLogin() {
  // Already logged in on this device: skip the form and continue where the user left off.
  if (SP.token() && SP.claims()) {
    const want = SP.qs("want");
    if (want === "seeker" || want === "giver") {
      try { await pickRole(want); return; } catch {}
      if (!SP.token()) return;
    }
    const r = role();
    location.replace(r === "seeker" || r === "giver" ? home() : "role.html");
    return;
  }
  const msg = document.getElementById("msg");
  const phone = document.getElementById("phone");
  const otp = document.getElementById("otp");
  const box = document.getElementById("otp-box");
  const go = document.getElementById("go");
  const resend = document.getElementById("resend");
  const timer = document.getElementById("timer");
  let step = "phone";
  let tick = null;
  function countdown(sec) {
    resend.classList.add("hide");
    let left = sec;
    timer.textContent = tr("Resend OTP in {n}s", { n: left });
    clearInterval(tick);
    tick = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(tick);
        timer.textContent = "";
        resend.classList.remove("hide");
      } else timer.textContent = tr("Resend OTP in {n}s", { n: left });
    }, 1000);
  }
  function phoneError(v) {
    const abroad = document.getElementById("google-box") && !document.getElementById("google-box").classList.contains("hide")
      ? " " + tr("Outside India? Continue with Google below.") : "";
    if (v && !/^[6-9]/.test(v)) return tr("Indian mobile numbers start with 6, 7, 8 or 9.") + abroad;
    if (v.length !== 10) return tr("Enter a 10-digit Indian mobile number.") + abroad;
    if (/^(\d)\1{9}$/.test(v)) return tr("That doesn’t look like a real mobile number. Check it and try again.");
    return "";
  }
  function showPhoneError(text) {
    phone.classList.toggle("field-err", !!text);
    phone.setAttribute("aria-invalid", text ? "true" : "false");
    msg.className = text ? "err" : "muted";
    msg.textContent = text;
  }
  async function requestOtp() {
    const bad = phoneError(phone.value);
    if (bad) {
      showPhoneError(bad);
      phone.focus();
      return false;
    }
    msg.className = "muted";
    try {
      const data = await SP.api("/api/otp", { body: { phone: phone.value }, allow401: true });
      msg.textContent = data.message;
      box.classList.remove("hide");
      go.textContent = tr("Verify");
      step = "otp";
      otp.value = "";
      otp.focus();
      countdown(data.resendIn || 30);
      return true;
    } catch (e) {
      msg.className = "err";
      msg.textContent = e.message;
      return false;
    }
  }
  phone.addEventListener("input", () => {
    let d = phone.value.replace(/\D/g, "");
    if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
    else if (d.length > 10 && d.startsWith("0")) d = d.slice(1);
    phone.value = d.slice(0, 10);
    const early = phone.value.length && !/^[6-9]/.test(phone.value);
    showPhoneError(early || phone.value.length === 10 ? phoneError(phone.value) : "");
    if (step === "otp") {
      step = "phone";
      box.classList.add("hide");
      go.textContent = tr("Send OTP");
      msg.textContent = "";
      clearInterval(tick);
      timer.textContent = "";
      resend.classList.add("hide");
    }
  });
  otp.addEventListener("input", () => {
    otp.value = otp.value.replace(/\D/g, "").slice(0, 4);
  });
  resend.onclick = () => requestOtp();
  go.onclick = async () => {
    if (step === "phone") return requestOtp();
    if (otp.value.length !== 4) {
      msg.className = "err";
      msg.textContent = tr("Enter the 4-digit OTP");
      return;
    }
    msg.className = "muted";
    try {
      const pos = (await SP.locate()) || {};
      const data = await SP.api("/api/login", { body: { phone: phone.value, otp: otp.value, ...pos }, allow401: true });
      await afterLogin(data);
    } catch (e) { msg.className = "err"; msg.textContent = e.message; }
  };
  setupGoogle().catch(() => {});
}

async function afterLogin(data) {
  let picked = false;
  try { picked = sessionStorage.getItem("sp_lang_pick") === "1"; } catch {}
  try { sessionStorage.clear(); } catch {}
  SP.keepLang = true;
  SP.setSession(data.token, data.user);
  await syncLang(data.user, picked);
  SP.keepLang = false;
  const want = SP.qs("want");
  if (want === "seeker" || want === "giver") {
    await pickRole(want);
    return;
  }
  location.href = "role.html";
}

// At login the account's saved language is used, unless the person just picked one on the
// login screen or the account has none yet; then this device's language is saved to the account.
async function syncLang(user, picked) {
  const saved = (user && user.lang) || "";
  if (saved && !picked) {
    if (saved !== trLang()) trSetLang(saved);
    return;
  }
  if (trChosen() && saved !== trLang()) {
    try { SP.setSession(SP.token(), await SP.api("/api/me", { body: { lang: trLang() } })); } catch {}
  }
}

function bindLangPicker() {
  document.querySelectorAll("[data-lang-pick]").forEach((btn) => {
    trPicker(btn, async (code) => {
      btn.disabled = true;
      trSetLang(code);
      if (SP.token() && SP.claims()) {
        try { SP.setSession(SP.token(), await SP.api("/api/me", { body: { lang: code }, allow401: true })); } catch {}
      } else {
        try { sessionStorage.setItem("sp_lang_pick", "1"); } catch {}
      }
      location.reload();
    });
  });
}

// Every page header gets the language button at its right end.
function addLangButton() {
  const top = document.querySelector(".top");
  if (!top || top.querySelector("[data-lang-pick], .lang-wrap")) return;
  const btn = document.createElement("button");
  btn.setAttribute("data-lang-pick", "");
  top.appendChild(btn);
}

// A language picked where the app script doesn't run (landing and info pages) is saved to the account here.
function pushPickedLang() {
  let picked = false;
  try { picked = sessionStorage.getItem("sp_lang_pick") === "1"; } catch {}
  if (!picked || !SP.token() || !SP.claims() || document.body.dataset.page === "login") return false;
  try { sessionStorage.removeItem("sp_lang_pick"); } catch {}
  SP.keepLang = true;
  SP.api("/api/me", { body: { lang: trLang() }, allow401: true })
    .then((me) => { SP.keepLang = false; if (me && me.lang) SP.setSession(SP.token(), me); })
    .catch(() => { SP.keepLang = false; });
  return true;
}

// Picks up a language saved on another device: once per visit, then at most every 10 minutes.
function refreshLang() {
  if (!SP.token() || !SP.claims() || document.body.dataset.page === "login") return;
  let last = 0;
  try { last = Number(sessionStorage.getItem("sp_lang_at")) || 0; } catch {}
  if (Date.now() - last < 10 * 60 * 1000) return;
  try { sessionStorage.setItem("sp_lang_at", String(Date.now())); } catch {}
  SP.api("/api/me", { allow401: true }).then((me) => { if (me && me.lang) SP.setSession(SP.token(), me); }).catch(() => {});
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.onload = resolve;
    el.onerror = reject;
    document.head.appendChild(el);
  });
}

// Google sign-in for people outside India (no Indian mobile number for OTP).
async function setupGoogle() {
  const box = document.getElementById("google-box");
  const slot = document.getElementById("google-btn");
  const gmsg = document.getElementById("google-msg");
  if (!box || !slot) return;
  const cfg = await SP.api("/api/auth/config", { allow401: true });
  if (!cfg.googleClientId) return;
  await loadScript("https://accounts.google.com/gsi/client");
  google.accounts.id.initialize({
    client_id: cfg.googleClientId,
    // FedCM lets Chrome on Android offer the phone's Google accounts in a one-tap sheet,
    // which matters inside the Play Store app (a Trusted Web Activity).
    use_fedcm_for_prompt: true,
    use_fedcm_for_button: true,
    callback: async (r) => {
      gmsg.className = "muted";
      gmsg.textContent = tr("Signing you in…");
      try {
        const pos = (await SP.locate()) || {};
        const data = await SP.api("/api/login/google", { body: { credential: r.credential, ...pos }, allow401: true });
        await afterLogin(data);
      } catch (e) {
        gmsg.className = "err";
        gmsg.textContent = e.message;
      }
    }
  });
  box.classList.remove("hide");
  google.accounts.id.renderButton(slot, {
    theme: "outline", size: "large", shape: "pill", text: "continue_with",
    width: Math.min(360, slot.clientWidth || 320)
  });
  google.accounts.id.prompt();
}

async function pageRole() {
  if (!requireAuth()) return;
  const msg = document.getElementById("msg");
  document.getElementById("need").onclick = () => pickRole("seeker").catch((e) => { msg.textContent = e.message; });
  document.getElementById("give").onclick = () => pickRole("giver").catch((e) => { msg.textContent = e.message; });
  const out = document.getElementById("out");
  if (out) out.onclick = () => SP.logout();
}

async function pageNearby() {
  if (!requireMode("seeker")) return;
  const grid = document.getElementById("grid");
  const kmBox = document.getElementById("km");
  const dietBox = document.getElementById("diet");
  const count = document.getElementById("count");
  let km = Number(localStorage.getItem("sp_km") || 1);
  let diet = localStorage.getItem("sp_diet") || "all";
  if (![1, 2, 5, 10].includes(km)) km = 1;
  if (!["all", "veg", "nonveg"].includes(diet)) diet = "all";
  function paint() {
    kmBox.querySelectorAll("[data-km]").forEach((b) => b.classList.toggle("on", Number(b.dataset.km) === km));
    dietBox.querySelectorAll("[data-diet]").forEach((b) => b.classList.toggle("on", b.dataset.diet === diet));
  }
  async function load() {
    try {
      const pos = await SP.locate();
      if (pos) {
        const me = await SP.api("/api/me", { body: pos });
        SP.setSession(SP.token(), me);
      }
      const q = pos ? "&lat=" + pos.lat + "&lng=" + pos.lng : "";
      const data = await SP.api("/api/listings?km=" + km + q);
      let rows = (data.listings || []).filter((l) => l.minLeft > 0 && Number(l.distance) <= km);
      if (diet !== "all") rows = rows.filter((l) => (l.diet || "veg") === diet || l.diet === "all");
      count.textContent = rows.length;
      count.classList.toggle("hide", !rows.length);
      if (!rows.length) {
        const n = data.nearest;
        const extra = n
          ? " " + tr("Nearest is {name} at {km} km.", { name: n.name, km: n.distance }) + " " + tr(n.mine ? "That is your listing." : "Update location in Account.")
          : "";
        const none = diet === "all" ? tr("No food within {km} km.", { km }) : tr("No {diet} food within {km} km.", { km, diet: tr(diet === "veg" ? "Veg" : "Non-veg") });
        grid.innerHTML = `<div class="card"><div class="pad"><p class="muted">${none}${extra}</p></div></div>`;
        return;
      }
      rows.forEach((l) => { try { sessionStorage.setItem("sp_listing_" + l.id, JSON.stringify(l)); } catch {} });
      const qBox = document.getElementById("q");
      let shown = PAGE;
      function filtered() {
        const q = ((qBox && qBox.value) || "").trim().toLowerCase();
        return q ? rows.filter((l) => (l.name || "").toLowerCase().includes(q)) : rows;
      }
      function paintRows() {
        const list = filtered();
        const s = takeMore(list, shown);
        shown = s.shown;
        grid.innerHTML = s.rows.map(extraFoodCard).join("") + moreBar("near", s.shown, s.total);
        watchMore(grid, () => { shown += PAGE; paintRows(); });
      }
      if (qBox) qBox.oninput = () => { shown = PAGE; paintRows(); };
      paintRows();
    } catch (e) {
      count.classList.add("hide");
      grid.innerHTML = `<div class="card"><div class="pad"><p class="err">${e.message}</p></div></div>`;
    }
  }
  kmBox.onclick = (e) => {
    const btn = e.target.closest("[data-km]");
    if (!btn) return;
    km = Number(btn.dataset.km);
    localStorage.setItem("sp_km", String(km));
    paint();
    load();
  };
  dietBox.onclick = (e) => {
    const btn = e.target.closest("[data-diet]");
    if (!btn) return;
    diet = btn.dataset.diet;
    localStorage.setItem("sp_diet", diet);
    paint();
    load();
  };
  paint();
  await load();
}

async function pageListing() {
  if (!requireMode()) return;
  const id = SP.qs("id");
  const root = document.getElementById("root");
  if (!id) { root.innerHTML = `<p>${tr("Missing listing.")}</p>`; return; }
  let data = null;
  try {
    const raw = sessionStorage.getItem("sp_listing_" + id);
    if (raw) data = { listing: JSON.parse(raw), requests: [], orderId: null };
  } catch {}
  try {
    data = await SP.api("/api/listings/" + id);
  } catch (e) {
    if (!data || !data.listing) {
      root.innerHTML = `<p class="muted">${tr("Could not open this listing.")}</p><p><a href="${home()}">← ${tr("Back")}</a></p>`;
      return;
    }
  }
  try {
    const l = data.listing;
    if (!l) throw new Error("missing");
    const giver = role() === "giver";
    let action = "";
    if (giver && l.mine) {
      const reqs = data.requests || [];
      action = reqs.length
        ? reqs.map((o) => `<button class="btn" type="button" data-accept="${o.id}">${tr("Accept pickup request")}</button>`).join("")
        : `<p class="muted">${tr("Waiting for a pickup request.")}</p><p style="margin-top:10px"><a class="btn" href="mine.html">${tr("Open Mine")}</a></p>`;
    } else if (giver) {
      action = `<p class="muted">${tr("You are in Give mode.")}</p><p style="margin-top:10px"><a class="btn" href="role.html">${tr("Switch to Need")}</a></p>`;
    } else if (l.mine) {
      action = `<span class="muted">${tr("This is your listing.")}</span>`;
    } else {
      action = `<button class="btn" id="req" type="button">${tr(data.orderId ? "Open request" : "Request this food")}</button>`;
    }
    root.innerHTML = `
      <a class="back-link" href="${home()}">← ${tr("Back")}</a>
      <div class="card">
        <img class="listing-photo" src="${l.image}" alt="">
        <div class="pad">
          <div class="listing-title"><h1>${l.name}</h1><span class="badge">${dietBadge(l.diet)}</span><span class="badge time">${tr("free pickup")}</span></div>
          <div class="facts">
            <div><span>${tr("Servings")}</span><b>${l.servings}</b></div>
            <div><span>${tr("Category")}</span><b>${l.category}</b></div>
            <div><span>${tr("Distance")}</span><b>${l.distance} km</b></div>
            <div><span>${tr("Pickups done")}</span><b>${l.given || 0}</b></div>
            <div><span>${tr("Waiting")}</span><b>${l.waiting || 0}</b></div>
          </div>
          <p class="meta">${tr("Giver completed {n} · you collected {m}", { n: l.providerGiven || 0, m: l.myCollected || 0 })}</p>
          <p style="margin:12px 0">${l.note || ""}</p>
          <p class="muted">${tr("Exact house number is shown only after the giver accepts.")}</p>
          <p class="row" style="margin-top:16px">${action}</p>
          <p id="msg" class="ok"></p>
        </div>
      </div>`;
    const btn = document.getElementById("req");
    if (btn) btn.onclick = async () => {
      try {
        const r = await SP.api("/api/listings/" + id + "/request", { body: {} });
        askPushSoon();
        location.href = "order.html?id=" + r.orderId;
      } catch (e) {
        document.getElementById("msg").className = "err";
        document.getElementById("msg").textContent = e.message;
      }
    };
    root.querySelectorAll("[data-accept]").forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await SP.api("/api/orders/" + b.dataset.accept + "/accept", { body: {} });
          location.href = "order.html?id=" + r.order.id;
        } catch (e) {
          document.getElementById("msg").className = "err";
          document.getElementById("msg").textContent = e.message;
        }
      };
    });
  } catch (e) {
    root.innerHTML = `<p class="muted">${tr("Could not open this listing.")}</p><p><a href="${home()}">← ${tr("Back")}</a></p>`;
  }
}

function servingsText(n) {
  return tr(Number(n) === 1 ? "{n} serving" : "{n} servings", { n });
}

function dietBadge(d) {
  const v = d || "veg";
  return tr(v === "veg" ? "VEG" : v === "nonveg" ? "NONVEG" : v === "all" ? "ALL" : v.toUpperCase());
}

function extraFoodCard(l) {
  const wait = (l.waiting || 0) > 0;
  const done = l.status === "done" || (l.given || 0) > 0;
  const badge = done ? `<span class="badge">${tr("Collected")}</span>` : wait ? `<span class="badge time">${tr("Waiting")}</span>` : "";
  const order = ((l.history || l.requests || []).find((o) => o && o.id)) || null;
  const cta = done
    ? (order ? `<a class="ghost food-cta" href="order.html?id=${order.id}">${tr("View details")}</a>` : "")
    : `<a class="btn food-cta" href="listing.html?id=${l.id}">${tr("Open extra food")}</a>`;
  return `<article class="food-row">
    <img src="${l.image}" alt="">
    <div class="food-body">
      <span class="food-tag">${tr("Posted extra food")}</span>
      <h3>${l.name}</h3>
      <p class="food-line"><span>${tr("Servings")}</span><b>${l.servings}</b></p>
      <p class="food-line"><span>${tr("Available until")}</span><b>${SP.when(l.until)}</b></p>
      <p class="food-line"><span>${tr("Pickup requests")}</span><b>${(l.waiting || 0) + (l.given || 0)}</b></p>
      ${badge}
      ${cta}
    </div>
  </article>`;
}

function nearbyNeedCard(n) {
  return `<div class="card req-card"><div class="pad">
    <div class="row"><h3>${n.what}</h3><span class="badge">${servingsText(n.servings)}</span></div>
    <p class="req-note muted">${tr("A neighbor nearby needs this. Accept to share your pickup address.")}</p>
    <div class="kv"><span>${tr("Distance")}</span><b>${n.distance} km</b></div>
    <div class="kv"><span>${tr("Posted")}</span><b>${SP.when(n.createdAt)}</b></div>
    <div class="kv"><span>${tr("Needed by")}</span><b>${SP.when(n.until)}</b></div>
    <div class="kv"><span>${tr("Time left")}</span><b>${SP.left(n.minLeft)}</b></div>
    <p class="row" style="margin-top:14px">
      <button class="btn" type="button" data-offer="${n.id}">${tr("Accept")}</button>
    </p>
  </div></div>`;
}

let giveCatalog = [];

function dietKey() {
  return String((document.getElementById("diet") || {}).value || "veg").toLowerCase().replace(/[^a-z]/g, "") || "veg";
}

function catsForDiet() {
  const diet = dietKey();
  return giveCatalog.filter((c) => {
    const d = String(c.diet || "all").toLowerCase();
    if (diet === "all") return true;
    return d === "all" || d === diet;
  });
}

function fillCategories(selected) {
  const catSel = document.getElementById("category");
  if (!catSel) return;
  const rows = catsForDiet();
  catSel.innerHTML = [`<option value="">${tr("Select category")}</option>`]
    .concat(rows.map((c) => `<option value="${c.slug}">${c.name}</option>`)).join("");
  if (selected && rows.some((c) => c.slug === selected)) catSel.value = selected;
}

function applyNeedFood(what) {
  const q = String(what || "").trim().toLowerCase();
  if (!q) return;
  const hit = giveCatalog.find((c) => c.slug === q || String(c.en || "").toLowerCase() === q || c.name.toLowerCase() === q);
  if (hit) fillCategories(hit.slug);
}

function openGiveForm(need) {
  const box = document.getElementById("give-box");
  if (!box) {
    location.href = "provider.html" + (need && need.id ? "?need=" + need.id : "");
    return;
  }
  if (need) {
    const servings = document.getElementById("servings");
    if (servings) servings.value = need.servings || 1;
    applyNeedFood(need.what);
  }
  box.classList.remove("hide");
  const sub = document.getElementById("give-sub");
  if (sub) sub.textContent = tr("Tell neighbors what you have and when they can pick it up.");
  const list = document.getElementById("give-list");
  if (list) list.classList.add("hide");
  const openBtn = document.getElementById("open-give");
  if (openBtn) openBtn.classList.add("hide");
  window.scrollTo(0, 0);
}

function bindNeedOffers(root, msg, needs) {
  root.querySelectorAll("[data-offer]").forEach((b) => {
    b.onclick = async () => {
      try {
        const address = (document.getElementById("address") || {}).value || (SP.user() || {}).address || "";
        if (!address) {
          location.href = "provider.html?need=" + b.dataset.offer;
          return;
        }
        const r = await SP.api("/api/needs/" + b.dataset.offer + "/offer", { body: { address } });
        askPushSoon();
        location.href = "order.html?id=" + r.orderId;
      } catch (e) {
        if (msg) { msg.className = "err"; msg.textContent = e.message; }
        else alert(e.message);
      }
    };
  });
  root.querySelectorAll("[data-give]").forEach((b) => {
    b.onclick = () => {
      const need = (needs || []).find((n) => n.id === b.dataset.give);
      openGiveForm(need || { id: b.dataset.give });
    };
  });
}

async function pageNeed() {
  if (!requireMode("seeker")) return;
  bindWhenPicker("when-picker", "when", "when-btn");
  const msg = document.getElementById("msg");
  document.getElementById("post").onclick = async () => {
    msg.className = "ok";
    try {
      const pos = (await SP.locate()) || {};
      await SP.api("/api/needs", { body: {
        what: document.getElementById("what").value,
        servings: document.getElementById("servings").value,
        untilAt: document.getElementById("when").value,
        ...pos
      }});
      askPushSoon();
      location.href = "mine.html";
    } catch (e) { msg.className = "err"; msg.textContent = e.message; }
  };
}

async function pageGive() {
  if (!requireMode("giver")) return;
  const msg = document.getElementById("msg");
  const needsBox = document.getElementById("needs");
  const pos = await SP.locate();
  if (pos) {
    try {
      const updated = await SP.api("/api/me", { body: pos });
      SP.setSession(SP.token(), updated);
    } catch {}
  }
  const me = SP.user() || {};
  if (me.address) document.getElementById("address").value = me.address;
  try {
    const data = await SP.api("/api/categories");
    giveCatalog = (data.categories || []).filter((c) => c.image);
  } catch { giveCatalog = []; }
  fillCategories();
  const dietSel = document.getElementById("diet");
  if (dietSel) dietSel.onchange = () => fillCategories();
  bindWhenPicker("until-picker", "until", "until-btn");
  const giveBox = document.getElementById("give-box");
  const openGive = document.getElementById("open-give");
  const closeGive = document.getElementById("close-give");
  if (openGive) openGive.onclick = () => openGiveForm();
  if (closeGive) closeGive.onclick = () => {
    if (giveBox) giveBox.classList.add("hide");
    const sub = document.getElementById("give-sub");
    if (sub) sub.textContent = tr("Post a listing in a minute. Neighbors nearby can request a free pickup.");
    const list = document.getElementById("give-list");
    if (list) list.classList.remove("hide");
    if (openGive) openGive.classList.remove("hide");
  };
  document.getElementById("save").onclick = async () => {
    msg.className = "ok";
    try {
      const pos = (await SP.locate()) || {};
      const catSel = document.getElementById("category");
      const cat = catsForDiet().find((c) => c.slug === catSel.value) || giveCatalog.find((c) => c.slug === catSel.value);
      await SP.api("/api/listings", { body: {
        name: cat ? cat.en || cat.name : catSel.value,
        category: catSel.value,
        diet: document.getElementById("diet").value,
        servings: document.getElementById("servings").value,
        untilAt: document.getElementById("until").value,
        note: document.getElementById("note").value,
        address: document.getElementById("address").value,
        ...pos
      }});
      askPushSoon();
      location.href = "provider.html";
    } catch (e) { msg.className = "err"; msg.textContent = e.message; }
  };
  const posted = document.getElementById("posted");
  if (posted) {
    try {
      const mine = await SP.api("/api/mine");
      const list = (mine.listings || []).filter((l) => l.status !== "done" && l.status !== "expired" && l.status !== "inactive" && !(l.given > 0));
      const qBox = document.getElementById("q");
      const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      // Nothing to search until there is at least one listing.
      if (qBox && qBox.parentElement) qBox.parentElement.classList.toggle("hide", !list.length);
      setText("stat-live", list.length);
      setText("stat-wait", list.reduce((n, l) => n + (l.waiting || 0), 0));
      let shown = PAGE;
      function filtered() {
        const q = ((qBox && qBox.value) || "").trim().toLowerCase();
        return q ? list.filter((l) => (l.name || "").toLowerCase().includes(q)) : list;
      }
      function paintPosted() {
        const rows = filtered();
        setText("posted-count", rows.length);
        if (!rows.length) {
          posted.innerHTML = list.length
            ? `<div class="give-empty"><b>${tr("No matches")}</b><p class="muted">${tr("Try a different food name.")}</p></div>`
            : `<div class="give-empty">
                <span class="give-empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10h16c0 5-3.5 9-8 9s-8-4-8-9z"/><path d="M8 10V8a4 4 0 018 0v2"/></svg></span>
                <b>${tr("No extra food posted yet")}</b>
                <p class="muted">${tr("Cooked too much or have packed food to spare? Post it and a neighbor can pick it up.")}</p>
                <button class="ghost" type="button" data-open-give>${tr("Post your first listing")}</button>
              </div>`;
          const first = posted.querySelector("[data-open-give]");
          if (first) first.onclick = () => openGiveForm();
          return;
        }
        const s = takeMore(rows, shown);
        shown = s.shown;
        posted.innerHTML = s.rows.map(extraFoodCard).join("") + moreBar("posted", s.shown, s.total);
        watchMore(posted, () => { shown += PAGE; paintPosted(); });
      }
      if (qBox) qBox.oninput = () => { shown = PAGE; paintPosted(); };
      paintPosted();
    } catch (e) {
      posted.innerHTML = `<p class="err">${e.message}</p>`;
    }
  }
  const needId = SP.qs("need");
  try {
    const q = pos ? "?lat=" + pos.lat + "&lng=" + pos.lng + "&km=10" : "?km=10";
    const data = await SP.api("/api/needs" + q);
    const open = (data.needs || []).filter((n) => !n.mine && n.status === "open");
    const needsHead = document.getElementById("needs-head");
    if (needsHead) needsHead.classList.toggle("hide", !open.length);
    const needsCount = document.getElementById("needs-count");
    if (needsCount) needsCount.textContent = open.length;
    if (!open.length) {
      needsBox.innerHTML = "";
    } else {
      let shown = PAGE;
      function paintNeeds() {
        const s = takeMore(open, shown);
        shown = s.shown;
        needsBox.innerHTML = s.rows.map(nearbyNeedCard).join("") + moreBar("give-needs", s.shown, s.total);
        bindNeedOffers(needsBox, msg, open);
        watchMore(needsBox, () => { shown += PAGE; paintNeeds(); });
      }
      paintNeeds();
    }
    if (needId) {
      const hit = open.find((n) => n.id === needId) || { id: needId };
      openGiveForm(hit);
    }
  } catch (e) {
    needsBox.innerHTML = `<p class="err">${e.message}</p>`;
  }
}

async function pageMine() {
  if (!requireMode()) return;
  const root = document.getElementById("root");
  try {
    const dataP = SP.api("/api/mine");
    const posP = SP.locate();
    const data = await dataP;
    const pos = await posP;
    if (pos) {
      try {
        const me = await SP.api("/api/me", { body: pos });
        SP.setSession(SP.token(), me);
      } catch {}
    }
    const incomingAll = data.listings.flatMap((l) => l.requests.filter((r) => r.status === "requested"));
    const givenAll = data.listings || [];
    const extraGiveAll = (data.orders || []).filter((o) => o.mineGive && !givenAll.some((l) => l.id === o.listingId));
    givenAll.sort((a, b) => {
      function rank(x) {
        if (x.status === "done" || (x.given || 0) > 0) return 1;
        if (x.status === "expired" || x.minLeft <= 0 || x.status === "inactive") return 2;
        return 0;
      }
      const d = rank(a) - rank(b);
      return d || (b.createdAt || 0) - (a.createdAt || 0);
    });
    const needRowsAll = [];
    {
      const needs = data.needs || [];
      const got = (data.orders || []).filter((o) => o.mineRequest);
      const seen = new Set();
      needs.forEach((n) => {
        const o = got.find((x) => String(x.needId) === String(n.id)) || null;
        if (o) seen.add(o.id);
        needRowsAll.push({ n, o });
      });
      got.forEach((o) => { if (!seen.has(o.id)) needRowsAll.push({ n: null, o }); });
    }
    let shown = { incoming: PAGE, gave: PAGE, req: PAGE };
    let mineFilter = "all";
    function bindMine() {
      bindNeedOffers(root);
      root.querySelectorAll("[data-accept]").forEach((b) => {
        b.onclick = async () => {
          try {
            await SP.api("/api/orders/" + b.dataset.accept + "/accept", { body: {} });
            location.reload();
          } catch (e) { alert(e.message); }
        };
      });
      root.querySelectorAll("[data-del-need]").forEach((b) => {
        b.onclick = async () => {
          try {
            await SP.api("/api/needs/" + b.dataset.delNeed + "/delete", { body: {} });
            location.reload();
          } catch (e) { alert(e.message); }
        };
      });
      root.querySelectorAll("[data-inactive]").forEach((b) => {
        b.onclick = async () => {
          try {
            await SP.api("/api/listings/" + b.dataset.inactive + "/inactive", { body: {} });
            location.reload();
          } catch (e) { alert(e.message); }
        };
      });
      watchMore(root, (key) => {
        shown[key] = (shown[key] || PAGE) + PAGE;
        paintMine();
      });
      root.querySelectorAll("[data-filter]").forEach((b) => {
        b.onclick = () => { mineFilter = b.dataset.filter; paintMine(); };
      });
    }
    function paintMine() {
    const parts = [];
    const icoBowl = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10h16c0 5-3.5 9-8 9s-8-4-8-9z"/><path d="M8 10V8a4 4 0 018 0v2"/></svg>';
    const kindLabel = { pending: tr("Pending"), ready: tr("Ready for pickup"), collected: tr("Collected"), cancelled: tr("Cancelled") };
    const dayOf = (t) => (whenLine(t) || "").split(" · ")[0];
    const mineCard = (x) => `<article class="mine-card">
      <div class="mine-main">
        ${x.image ? `<img class="mine-ico" src="${x.image}" alt="">` : `<span class="mine-ico">${icoBowl}</span>`}
        <div>
          <div class="mine-title-row"><h3>${x.title}</h3><span class="st st-${x.kind}">${kindLabel[x.kind]}</span></div>
          <p class="mine-sub">${servingsText(x.servings)}${x.place ? " · " + x.place : ""}</p>
        </div>
      </div>
      <div class="mine-foot">
        <div class="mine-who">${x.who || tr("Waiting")}<small>${x.when || ""}</small></div>
        ${x.accept ? `<button class="btn" type="button" data-accept="${x.accept}">${tr("Accept")}</button>` : x.oid ? `<a class="mine-link" href="order.html?id=${x.oid}">${tr("View details")} ›</a>` : x.inactive ? `<button class="btn-danger" type="button" data-inactive="${x.inactive}">${tr("Set inactive")}</button>` : ""}
      </div>
    </article>`;
    if (role() === "giver") {
      const incoming = takeMore(incomingAll, shown.incoming);
      parts.push(`<div class="page-head"><h1 class="page-title">${tr("Mine")}</h1><p class="page-sub">${tr("Track food you listed and pickups.")}</p></div>`);
      parts.push(`<h2 class="section-title">${tr("Pickup requests")}</h2>`);
      parts.push(`<p class="section-lead">${tr("Accept a request to share your pickup address.")}</p>`);
      if (!incoming.total) parts.push(`<div class="card"><div class="pad"><p class="muted">${tr("No requests yet. Wait for someone in Need mode.")}</p></div></div>`);
      incoming.rows.forEach((o) => {
        parts.push(mineCard({
          title: o.name,
          kind: "pending",
          servings: o.servings || 1,
          place: o.address || (SP.user() || {}).address || "",
          oid: o.id,
          image: o.image || "",
          who: SP.person(o.seekerName),
          when: dayOf(o.createdAt),
          accept: o.id
        }));
      });
      parts.push(moreBar("incoming", incoming.shown, incoming.total));
      parts.push(`<h2 class="section-title">${tr("Food you gave")}</h2>`);
      const pills = [["all", "All"], ["pending", "Pending"], ["ready", "Ready for pickup"], ["collected", "Collected"], ["cancelled", "Cancelled"]].map(([k, l]) => [k, tr(l)]);
      parts.push('<div class="pills">' + pills.map(([k, l]) => `<button type="button" data-filter="${k}" class="${mineFilter === k ? "on" : ""}">${l}</button>`).join("") + "</div>");
      const givenItems = [];
      givenAll.forEach((l) => {
        const done = l.status === "done" || (l.given || 0) > 0;
        const off = l.status === "inactive";
        const expired = !done && !off && (l.status === "expired" || l.minLeft <= 0);
        const kind = done ? "collected" : off || expired ? "cancelled" : (l.waiting || 0) ? "pending" : l.status === "reserved" ? "ready" : "pending";
        const folks = (l.history || l.requests || []);
        const person = folks[0];
        givenItems.push({
          title: l.name,
          kind,
          servings: l.servings || 1,
          place: l.address || (SP.user() || {}).address || "",
          oid: person && person.id,
          image: l.image || "",
          who: person ? SP.person(person.seekerName) : tr("No one yet"),
          when: dayOf((person && (person.collectedAt || person.acceptedAt || person.createdAt)) || l.createdAt),
          inactive: expired ? l.id : ""
        });
      });
      extraGiveAll.forEach((o) => {
        const kind = o.status === "collected" ? "collected" : o.status === "accepted" ? "ready" : o.status === "declined" ? "cancelled" : "pending";
        givenItems.push({
          title: o.name,
          kind,
          servings: o.servings || 1,
          place: o.address || "",
          oid: o.id,
          image: o.image || "",
          who: SP.person(o.seekerName),
          when: dayOf(o.collectedAt || o.acceptedAt || o.createdAt)
        });
      });
      const filteredGive = mineFilter === "all" ? givenItems : givenItems.filter((x) => x.kind === mineFilter);
      if (!filteredGive.length) parts.push(`<div class="card"><div class="pad"><p class="muted">${tr("No food in this list. Publish from")} <a href="provider.html">${tr("Give")}</a>.</p></div></div>`);
      const gave = takeMore(filteredGive, shown.gave);
      gave.rows.forEach((x) => parts.push(mineCard(x)));
      parts.push(moreBar("gave", gave.shown, gave.total));
    } else {
      const icoBowl = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10h16c0 5-3.5 9-8 9s-8-4-8-9z"/><path d="M8 10V8a4 4 0 018 0v2"/></svg>';
      const kindOf = (status, expired) => {
        if (expired || status === "expired" || status === "declined" || status === "inactive") return "cancelled";
        if (status === "collected") return "collected";
        if (status === "accepted") return "ready";
        return "pending";
      };
      const kindLabel = { pending: tr("Pending"), ready: tr("Ready for pickup"), collected: tr("Collected"), cancelled: tr("Cancelled") };
      const labeled = needRowsAll.map((row) => {
        const n = row.n;
        const o = row.o;
        const status = (o && o.status) || (n && n.status) || "open";
        const expired = !o && n && (n.status === "expired" || n.minLeft <= 0);
        return { ...row, kind: kindOf(status, expired) };
      });
      const filtered = mineFilter === "all" ? labeled : labeled.filter((r) => r.kind === mineFilter);
      const rows = takeMore(filtered, shown.req);
      const pills = [["all", "All"], ["pending", "Pending"], ["ready", "Ready for pickup"], ["collected", "Collected"], ["cancelled", "Cancelled"]].map(([k, l]) => [k, tr(l)]);
      parts.push(`<div class="page-head"><h1 class="page-title">${tr("My requests")}</h1><p class="page-sub">${tr("Track your food requests and pickups.")}</p></div>`);
      parts.push('<div class="pills">' + pills.map(([k, l]) => `<button type="button" data-filter="${k}" class="${mineFilter === k ? "on" : ""}">${l}</button>`).join("") + "</div>");
      if (!rows.total) parts.push(`<div class="card"><div class="pad"><p class="muted">${tr("No requests in this list.")}</p></div></div>`);
      rows.rows.forEach((row) => {
        const n = row.n;
        const o = row.o;
        const title = (n && n.what) || (o && o.name) || tr("Request");
        const servings = (n && n.servings) || (o && o.servings) || 1;
        const place = (o && o.address) || (SP.user() || {}).address || "";
        const giverName = (o && o.giverName) || (n && n.giverName);
        const giver = giverName ? SP.person(giverName) : tr(row.kind === "pending" ? "Waiting" : "No one yet");
        const when = whenLine((o && (o.collectedAt || o.acceptedAt || o.createdAt)) || (n && n.createdAt)).split(" · ")[0];
        const oid = (o && o.id) || "";
        const img = (o && o.image) || "";
        parts.push(`<article class="mine-card">
          <div class="mine-main">
            ${img ? `<img class="mine-ico" src="${img}" alt="">` : `<span class="mine-ico">${icoBowl}</span>`}
            <div>
              <div class="mine-title-row"><h3>${title}</h3><span class="st st-${row.kind}">${kindLabel[row.kind]}</span></div>
              <p class="mine-sub">${servingsText(servings)}${place ? " · " + place : ""}</p>
            </div>
          </div>
          <div class="mine-foot">
            <div class="mine-who">${giver}<small>${when}</small></div>
            ${oid ? `<a class="mine-link" href="order.html?id=${oid}">${tr("View details")} ›</a>` : ""}
          </div>
        </article>`);
      });
      parts.push(moreBar("req", rows.shown, rows.total));
    }
    root.innerHTML = parts.join("");
    bindMine();
    }
    paintMine();
  } catch (e) {
    root.innerHTML = `<p class="err">${e.message}</p>`;
  }
}

function whenLine(t) {
  if (t == null || t === "") return "";
  const d = new Date(typeof t === "number" && t < 1e12 ? t * 1000 : t);
  if (!Number.isFinite(d.getTime())) return "";
  const mon = tr(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]);
  let h = d.getHours();
  const ap = tr(h >= 12 ? "PM" : "AM");
  h = h % 12 || 12;
  return String(d.getDate()).padStart(2, "0") + " " + mon + " " + d.getFullYear() + " · " + String(h).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + " " + ap;
}

function starsHtml(n, clickable) {
  let s = "";
  for (let i = 1; i <= 5; i++) s += clickable
    ? `<button type="button" data-star="${i}" class="${i <= n ? "on" : ""}">★</button>`
    : `<span class="${i <= n ? "on" : ""}">★</span>`;
  return s;
}

async function pageOrder() {
  if (!requireMode()) return;
  const id = SP.qs("id");
  const root = document.getElementById("root");
  if (!id) { root.innerHTML = `<p>${tr("Missing pickup.")}</p>`; return; }
  try {
    const data = await SP.api("/api/orders/" + id);
    const o = data.order;
    const ready = o.status === "accepted";
    const done = o.status === "collected";
    const reviewed = done && data.review;
    const canReview = done && o.mineRequest && !data.review;
    const icoUser = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 19c.8-3.2 3-5 6.5-5s5.7 1.8 6.5 5"/></svg>';
    const icoGive = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21s-7-4.6-9.4-8.5C.6 9.2 2.4 5 6.4 5c2 0 3.3 1.1 4.6 2.7C12.3 6.1 13.6 5 15.6 5c4 0 5.8 4.2 3.8 7.5C19 16.4 12 21 12 21z"/></svg>';
    const step = (on, title, t) => `<div class="prog-step${on ? " on" : ""}"><i>${on ? "✓" : ""}</i><div><b>${title}</b>${t ? `<span>${whenLine(t)}</span>` : ""}</div></div>`;
    root.innerHTML = `
      <a class="back-link" href="mine.html">← ${tr("Mine")}</a>
      <h1 class="page-title">${tr("Pickup details")}</h1>
      <p class="pickup-kicker">${tr("Order #{id}", { id: o.id })}</p>
      <div class="card pickup-card"><div class="pad">
        <div class="pickup-top">
          <span class="badge ${ready ? "time" : ""}">${done ? "✓ " : ""}${SP.statusLabel(o.status)}${ready ? " · " + tr("Ready") : ""}</span>
          <span class="pickup-serv">${servingsText(o.servings)}</span>
        </div>
        <h3>${o.name}</h3>
        <div class="who-row"><span class="who-ico">${icoUser}</span><div><small>${tr("Requested by")}</small><b>${SP.person(o.seekerName)}</b><em>${o.seeker || ""}</em></div></div>
        <div class="who-row"><span class="who-ico">${icoGive}</span><div><small>${tr("Food provided by")}</small><b>${SP.person(o.giverName)}</b><em>${o.giver || ""}</em></div></div>
        <div class="prog">
          <h4>${tr("Pickup progress")}</h4>
          ${step(!!o.createdAt, tr("Request submitted"), o.createdAt)}
          ${step(!!o.acceptedAt, tr("Request accepted"), o.acceptedAt)}
          ${step(!!o.collectedAt, tr("Food collected"), o.collectedAt)}
        </div>
        ${o.address ? `<div class="loc-box"><b>${tr("Pickup location")}</b>${o.address}<div class="muted">${tr("Call after you reach the gate.")}</div></div>` : `<p class="muted">${o.hint ? tr(o.hint) : ""}</p>`}
        ${done ? `<div class="done-box"><b>${tr("Pickup completed successfully!")}</b><span class="muted">${tr("Thank you for helping reduce food waste.")}</span></div>` : ""}
        <p class="ok" id="done"></p>
        ${reviewed ? `<div class="rev-head"><h4>${tr(o.mineRequest ? "Your review" : "Review received")}</h4><b>${data.review.rating}/5</b></div><div class="stars">${starsHtml(data.review.rating)}</div>${data.review.comment ? `<div class="fb-box"><small>${tr(o.mineRequest ? "Your feedback" : "Feedback")}</small>${data.review.comment}</div>` : ""}` : ""}
        ${canReview ? `<div class="rev-head"><h4>${tr("Your review")}</h4><b id="rate-n">5/5</b></div>
            <div class="stars" id="stars">${starsHtml(5, true)}</div>
            <input type="hidden" id="rating" value="5">
            <textarea id="comment" rows="3" placeholder="${tr("How was the pickup?")}"></textarea>
            <p id="rev-msg" class="ok"></p>` : ""}
        <p class="row" style="margin-top:14px">
          ${ready && o.mineRequest ? `<button class="btn" id="got" type="button">${tr("I collected it")}</button>` : ""}
          ${o.status === "requested" && o.mineGive ? `<button class="btn" id="ok" type="button">${tr("Accept request")}</button>` : ""}
          ${canReview ? `<button class="btn" id="rev" type="button">${tr("Submit review")}</button>` : ""}
        </p>
        <a class="help-link" href="help.html?order=${encodeURIComponent(o.id)}">${tr("Need help with this pickup?")}</a>
      </div></div>`;
    const got = document.getElementById("got");
    if (got) got.onclick = async () => {
      try {
        await SP.api("/api/orders/" + id + "/collect", { body: {} });
        location.reload();
      } catch (e) { document.getElementById("done").className = "err"; document.getElementById("done").textContent = e.message; }
    };
    const ok = document.getElementById("ok");
    if (ok) ok.onclick = async () => {
      try {
        await SP.api("/api/orders/" + id + "/accept", { body: {} });
        location.reload();
      } catch (e) { document.getElementById("done").className = "err"; document.getElementById("done").textContent = e.message; }
    };
    const stars = document.getElementById("stars");
    if (stars) stars.onclick = (e) => {
      const b = e.target.closest("[data-star]");
      if (!b) return;
      const n = Number(b.dataset.star);
      document.getElementById("rating").value = n;
      const label = document.getElementById("rate-n");
      if (label) label.textContent = n + "/5";
      stars.querySelectorAll("[data-star]").forEach((x) => x.classList.toggle("on", Number(x.dataset.star) <= n));
    };
    const rev = document.getElementById("rev");
    if (rev) rev.onclick = async () => {
      if (rev.disabled) return;
      const msg = document.getElementById("rev-msg");
      msg.className = "ok";
      rev.disabled = true;
      try {
        await SP.api("/api/orders/" + id + "/review", { body: {
          rating: document.getElementById("rating").value,
          comment: document.getElementById("comment").value
        }});
        location.reload();
      } catch (e) {
        rev.disabled = false;
        msg.className = "err";
        msg.textContent = e.message;
      }
    };
  } catch (e) {
    root.innerHTML = `<p class="err">${e.message}</p>`;
  }
}

async function pageProfile() {
  if (!requireAuth()) return;
  paintNav();
  paintBell();
  const view = document.getElementById("view");
  const form = document.getElementById("form");
  const phone = document.getElementById("phone");
  const name = document.getElementById("name");
  const address = document.getElementById("address");
  const contact = document.getElementById("contact");
  const loc = document.getElementById("loc");
  const msg = document.getElementById("msg");
  let me = SP.user() || {};
  let pin = null;
  function locText(u) {
    if (u && Number.isFinite(Number(u.lat)) && Number.isFinite(Number(u.lng))) {
      return Number(u.lat).toFixed(4) + ", " + Number(u.lng).toFixed(4);
    }
    return tr("Not set");
  }
  function placeLine(u) {
    return [u && u.city, u && u.state, u && u.country].filter(Boolean).join(", ");
  }
  function fillForm(u) {
    phone.value = u.phone || "";
    document.getElementById("phone-wrap").classList.toggle("hide", !u.phone);
    document.getElementById("contact-wrap").classList.toggle("hide", !!u.phone);
    contact.value = u.contactPhone || "";
    name.value = u.name || "";
    address.value = u.address || "";
    loc.textContent = tr("Location:") + " " + (placeLine(u) ? placeLine(u) + " · " : "") + locText(u);
  }
  // Notification switches: each one saves as soon as it is changed.
  const switches = { activity: document.getElementById("nt-activity"), news: document.getElementById("nt-news"), silent: document.getElementById("nt-silent") };
  function paintNotify(u) {
    const n = u.notify || {};
    switches.activity.checked = n.activity !== false;
    switches.news.checked = n.news !== false;
    switches.silent.checked = n.silent === true;
  }
  Object.entries(switches).forEach(([key, el]) => {
    el.onchange = async () => {
      const note = document.getElementById("notify-msg");
      note.textContent = "";
      try {
        const out = await SP.api("/api/me", { body: { notify: { [key]: el.checked } } });
        me = { ...me, notify: out.notify };
        SP.setSession(SP.token(), me);
      } catch (e) {
        el.checked = !el.checked;
        note.textContent = e.message;
      }
    };
  });
  // Whether this phone or browser can show alerts at all, with a button to allow them.
  const device = document.getElementById("notify-device");
  pushBox("settings").then((box) => {
    if (box) device.replaceChildren(box);
    else if (Push.state() === "granted") device.innerHTML = `<p class="ok">${tr("Alerts are on for this device.")}</p>`;
  }).catch(() => {});
  function showView(u) {
    me = u;
    document.getElementById("v-name").textContent = SP.person(u.name);
    document.getElementById("name-hint").classList.toggle("hide", !!u.name && u.name !== "Neighbor");
    document.getElementById("acct-title").textContent = tr("Account");
    document.getElementById("acct-sub").textContent = tr("Your details, language and settings.");
    document.getElementById("v-role").textContent = tr(u.role === "giver" ? "Give" : u.role === "seeker" ? "Need" : "Pick mode");
    document.getElementById("v-phone").textContent = u.phone || "—";
    document.getElementById("v-email").textContent = u.email || "";
    document.getElementById("v-email-row").classList.toggle("hide", !u.email);
    document.getElementById("v-phone-row").classList.toggle("hide", !u.phone && !!u.email);
    document.getElementById("v-contact").textContent = u.contactPhone || tr("Not added");
    document.getElementById("v-contact-row").classList.toggle("hide", !!u.phone);
    document.getElementById("v-address").textContent = u.address || "—";
    document.getElementById("v-city").textContent = u.city || "—";
    document.getElementById("v-state").textContent = u.state || "—";
    document.getElementById("v-country").textContent = u.country || "—";
    document.getElementById("v-loc").textContent = locText(u);
    paintNotify(u);
    form.classList.add("hide");
    view.classList.remove("hide");
  }
  function showEdit() {
    pin = null;
    fillForm(me);
    msg.className = "muted";
    msg.textContent = "";
    document.getElementById("acct-title").textContent = tr("Edit account");
    document.getElementById("acct-sub").textContent = tr("Update your name and pickup address.");
    view.classList.add("hide");
    form.classList.remove("hide");
  }
  try {
    const pos = await SP.locate();
    const pinNow = pos || (Number.isFinite(Number(me.lat)) && Number.isFinite(Number(me.lng)) ? { lat: Number(me.lat), lng: Number(me.lng) } : null);
    if (pinNow && !pinNow.city) Object.assign(pinNow, await SP.placeOf(pinNow.lat, pinNow.lng));
    me = pinNow ? await SP.api("/api/me", { body: pinNow }) : await SP.api("/api/me");
    me = SP.mergePlace(me, pinNow);
    SP.setSession(SP.token(), me);
    showView(me);
  } catch (e) {
    msg.className = "err";
    msg.textContent = e.message;
    showEdit();
  }
  SP.api("/api/support/unread").then((r) => {
    const el = document.getElementById("help-new");
    if (el && r.count) {
      el.textContent = tr(r.count === 1 ? "{n} new reply" : "{n} new replies", { n: r.count });
      el.classList.remove("hide");
      document.getElementById("help-row").href = "help.html?view=mine";
    }
  }).catch(() => {});
  document.getElementById("edit").onclick = () => showEdit();
  document.getElementById("cancel").onclick = () => showView(me);
  document.getElementById("gps").onclick = async () => {
    msg.className = "muted";
    msg.textContent = tr("Getting location…");
    pin = await SP.locate();
    if (!pin) {
      msg.className = "err";
      msg.textContent = tr("Location blocked. Allow location and try again.");
      return;
    }
    loc.textContent = tr("Location:") + " " + locText(pin) + " " + tr("(will save on Update)");
    msg.className = "ok";
    msg.textContent = tr("Location ready. Tap Update to save.");
  };
  document.getElementById("save").onclick = async () => {
    msg.className = "ok";
    try {
      const sent = { name: name.value, address: address.value, ...(pin || {}) };
      if (!me.phone) sent.contactPhone = contact.value;
      me = SP.mergePlace(await SP.api("/api/me", { body: sent }), sent);
      SP.setSession(SP.token(), me);
      showView(me);
    } catch (e) { msg.className = "err"; msg.textContent = e.message; }
  };
  document.getElementById("out").onclick = () => SP.logout();
  document.getElementById("delete-account").onclick = async () => {
    if (!confirm(tr("Delete your Bhojaa account? Your profile, listings, requests, chats and history will be permanently removed. This can't be undone."))) return;
    try {
      await SP.api("/api/me/delete", { body: { confirm: true } });
      SP.clearSession();
      location.href = "delete-account.html?done=1";
    } catch (e) { alert(e.message); }
  };
}

async function pageHelp() {
  if (!requireAuth()) return;
  paintNav();
  paintBell();
  const root = document.getElementById("root");
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const orderId = SP.qs("order") || "";
  const me = SP.user() || {};
  const firstName = String((me.profile && me.profile.name) || me.name || "").split(" ")[0];
  const STATUS = { open: [tr("Waiting for reply"), "st-pending"], answered: [tr("Answered"), "st-collected"], closed: [tr("Closed"), "st-closed"] };
  const avatar = '<span class="chat-ava" aria-hidden="true"><img src="logo.svg" alt=""></span>';
  const sendIco = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="currentColor"/></svg>';
  let topics = [];
  let tickets = [];
  let tab = SP.qs("view") === "mine" ? "mine" : "ask";
  let openId = "";
  let onSend = null;
  let poll = null;

  root.innerHTML = `
    <div class="chat">
      <div class="chat-head">
        <h1 class="page-title">${tr("Help")}</h1>
        <div class="chat-tabs" role="tablist">
          <button type="button" role="tab" data-tab="ask">${tr("Ask")}</button>
          <button type="button" role="tab" data-tab="mine">${tr("My questions")} <span class="chat-dot hide" id="dot"></span></button>
        </div>
      </div>
      <div class="chat-log" id="log" aria-live="polite"></div>
      <div class="chat-chips" id="chips"></div>
      <form class="chat-bar hide" id="bar">
        <textarea id="msg" rows="1" maxlength="1000" placeholder="${tr("Type your message")}"></textarea>
        <button type="submit" class="chat-send" id="send" aria-label="${tr("Send")}">${sendIco}</button>
      </form>
      <p class="err chat-err" id="err"></p>
    </div>`;
  const log = document.getElementById("log");
  const chips = document.getElementById("chips");
  const bar = document.getElementById("bar");
  const box = document.getElementById("msg");
  const err = document.getElementById("err");

  const loadTickets = async () => { tickets = (await SP.api("/api/support/tickets")).tickets || []; paintDot(); };
  const unread = () => tickets.reduce((n, t) => n + (t.unread || 0), 0);
  function paintDot() {
    const n = unread();
    const dot = document.getElementById("dot");
    dot.textContent = n || "";
    dot.classList.toggle("hide", !n);
  }
  function setTab(next) {
    tab = next;
    root.querySelectorAll("[data-tab]").forEach((b) => {
      const on = b.dataset.tab === tab || (tab === "thread" && b.dataset.tab === "mine");
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  function scrollDown() {
    requestAnimationFrame(() => {
      const end = bar.classList.contains("hide") ? chips : bar;
      end.scrollIntoView({ block: "end", behavior: calm ? "auto" : "smooth" });
    });
  }
  function bubble(from, text, meta) {
    const row = document.createElement("div");
    row.className = "chat-row " + from;
    row.innerHTML = (from === "bot" || from === "team" ? avatar : "")
      + `<div class="chat-bub">${meta ? `<small>${esc(meta)}</small>` : ""}<p>${esc(text)}</p></div>`;
    log.appendChild(row);
    scrollDown();
    return row;
  }
  async function bot(text) {
    const row = document.createElement("div");
    row.className = "chat-row bot";
    row.innerHTML = avatar + `<div class="chat-bub typing" aria-label="${tr("Typing")}"><i></i><i></i><i></i></div>`;
    log.appendChild(row);
    scrollDown();
    await new Promise((r) => setTimeout(r, calm ? 0 : 550));
    row.remove();
    return bubble("bot", text);
  }
  function setChips(list) {
    chips.innerHTML = list.map((c, i) => `<button type="button" class="chat-chip${c.kind ? " " + c.kind : ""}" data-chip="${i}">${esc(c.label)}</button>`).join("");
    chips.querySelectorAll("[data-chip]").forEach((b) => {
      b.onclick = () => { setChips([]); list[Number(b.dataset.chip)].run(); };
    });
    scrollDown();
  }
  function composer(on, placeholder, handler) {
    bar.classList.toggle("hide", !on);
    onSend = on ? handler : null;
    err.textContent = "";
    if (on) {
      box.placeholder = placeholder || tr("Type your message");
      box.focus();
      scrollDown();
    }
  }
  box.addEventListener("input", () => {
    box.style.height = "auto";
    box.style.height = Math.min(box.scrollHeight, 140) + "px";
  });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(min-width: 860px)").matches) {
      e.preventDefault();
      bar.requestSubmit();
    }
  });
  bar.onsubmit = async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text || !onSend) return;
    const btn = document.getElementById("send");
    btn.disabled = true;
    err.textContent = "";
    try {
      await onSend(text);
      box.value = "";
      box.style.height = "auto";
    } catch (x) {
      err.textContent = x.message;
    } finally {
      btn.disabled = false;
    }
  };

  // Ask: assistant flow
  function topicChips() {
    return topics.map((t) => ({ label: t.question, kind: t.isOther ? "other" : "", run: () => pick(t) }));
  }
  async function startAsk() {
    setTab("ask");
    openId = "";
    log.innerHTML = "";
    setChips([]);
    composer(false);
    const hi = firstName && firstName !== "Neighbor" ? tr("Hi {name}!", { name: firstName }) : tr("Hi!");
    await bot(hi + " " + tr("What do you need help with?") + (orderId ? " " + tr("I’ll attach order #{id} to anything you send.", { id: orderId }) : ""));
    setChips(topicChips());
  }
  async function pick(t) {
    bubble("me", t.question);
    if (t.isOther) return askDetails(t);
    await bot(t.answer);
    setChips([
      { label: tr("That solved it"), kind: "yes", run: () => solved(t) },
      { label: tr("I still need help"), run: () => { bubble("me", tr("I still need help")); askDetails(t); } }
    ]);
  }
  async function solved(t) {
    bubble("me", tr("That solved it"));
    SP.api("/api/support/topics/" + t.id + "/solved", { body: {} }).catch(() => {});
    await bot(tr("Glad that helped. Anything else?"));
    setChips(topicChips());
  }
  async function askDetails(t) {
    await bot(tr("Tell us what happened. The Bhojaa team will reply here, usually within a day."));
    composer(true, tr("Describe the problem"), async (text) => {
      const sent = await SP.api("/api/support/tickets", { body: { topicId: t.id, message: text, orderId } });
      bubble("me", text);
      composer(false);
      await loadTickets();
      await bot(tr("Sent to the Bhojaa team. You’ll find the reply under My questions."));
      setChips([
        { label: tr("Open this conversation"), kind: "yes", run: () => showThread(sent.id) },
        { label: tr("Ask something else"), run: () => startAsk() }
      ]);
    });
  }

  // My questions: conversation list and threads
  function showList() {
    setTab("mine");
    openId = "";
    setChips([]);
    composer(false);
    log.innerHTML = tickets.length
      ? `<div class="chat-list">${tickets.map((t) => {
          const [label, cls] = STATUS[t.status] || [t.status, ""];
          const last = (t.messages || [])[t.messages.length - 1] || {};
          return `<button type="button" class="chat-item${t.unread ? " is-new" : ""}" data-open="${esc(t.id)}">
            <span class="chat-item-top"><b>${esc(t.question)}</b><span class="st ${cls}">${label}</span></span>
            <span class="chat-item-last">${tr(last.from === "admin" ? "Bhojaa team:" : "You:")} ${esc(last.text || "")}</span>
            <span class="chat-item-meta">${esc(whenLine(t.updatedAt || t.createdAt))}${t.orderId ? " · " + tr("Order #{id}", { id: esc(t.orderId) }) : ""}${t.unread ? ` · <b>${tr("{n} new", { n: t.unread })}</b>` : ""}</span>
          </button>`;
        }).join("")}</div>`
      : `<div class="card"><div class="pad"><p class="muted">${tr("No questions yet. Start one from Ask.")}</p></div></div>`;
    log.querySelectorAll("[data-open]").forEach((b) => { b.onclick = () => showThread(b.dataset.open); });
    window.scrollTo(0, 0);
  }
  function showThread(id) {
    const t = tickets.find((x) => x.id === id);
    if (!t) return showList();
    setTab("thread");
    openId = id;
    setChips([]);
    const [label, cls] = STATUS[t.status] || [t.status, ""];
    log.innerHTML = `
      <div class="chat-thread-head">
        <button type="button" class="link-btn" id="back">← ${tr("All questions")}</button>
        <div><b>${esc(t.question)}</b> <span class="st ${cls}">${label}</span></div>
        ${t.orderId ? `<span class="muted">${tr("Order #{id}", { id: esc(t.orderId) })}${t.orderLabel ? " · " + esc(t.orderLabel) : ""}</span>` : ""}
      </div>`;
    document.getElementById("back").onclick = showList;
    (t.messages || []).forEach((m) => bubble(m.from === "admin" ? "team" : "me", m.text, (m.from === "admin" ? tr("Bhojaa team") + " · " : "") + whenLine(m.at)));
    if (t.status === "open") bubble("bot", tr("Waiting for the Bhojaa team to reply."));
    if (t.status === "closed") {
      bubble("bot", tr("This conversation is closed. Start a new one from Ask if you still need help."));
      composer(false);
    } else {
      composer(true, tr("Add a message"), async (text) => {
        await SP.api("/api/support/tickets/" + id + "/reply", { body: { message: text } });
        await loadTickets();
        showThread(id);
      });
    }
    if (t.unread) {
      t.unread = 0;
      paintDot();
      SP.api("/api/support/seen", { body: {} }).catch(() => {});
    }
  }

  root.querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.tab === "ask") startAsk();
      else loadTickets().then(showList).catch(() => showList());
    };
  });
  poll = setInterval(async () => {
    if (document.hidden || tab === "ask") return;
    const before = JSON.stringify(tickets.map((t) => [t.id, t.messages.length, t.status]));
    try { await loadTickets(); } catch { return; }
    if (JSON.stringify(tickets.map((t) => [t.id, t.messages.length, t.status])) === before) return;
    if (tab === "thread" && openId && !box.value) showThread(openId);
    else if (tab === "mine") showList();
  }, 20000);
  window.addEventListener("pagehide", () => clearInterval(poll));

  try {
    const [t] = await Promise.all([SP.api("/api/support/topics"), loadTickets()]);
    topics = t.topics || [];
    if (tab === "mine") showList();
    else startAsk();
  } catch (e) {
    log.innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

const pages = {
  login: pageLogin,
  role: pageRole,
  nearby: pageNearby,
  listing: pageListing,
  need: pageNeed,
  give: pageGive,
  mine: pageMine,
  order: pageOrder,
  profile: pageProfile,
  help: pageHelp
};
const page = document.body.dataset.page;
addLangButton();
bindLangPicker();
if (!pushPickedLang()) refreshLang();
if (page && pages[page]) pages[page]();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js?api=" + encodeURIComponent(API)).catch(() => {});
const askedPush = autoAskPush();
if (page === "login" && !askedPush) pushCard("login");
Push.sync().catch(() => {});
