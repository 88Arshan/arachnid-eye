/* Arachnid Eye app: the lock, tabs, data, the News tab, offline and install. The notes are drawn by notes_app.js,
   the subject notes by subjects_app.js.
   Everything from a source goes in with textContent: never parsed as HTML.
   The app is private: every data file is encrypted on the laptop (AES-256-GCM, gzip inside; the key comes from your
   passphrase through PBKDF2-SHA256, as in gkengine/webapp/lock.py). Nothing is loaded until it is unlocked; the key
   stays on this device as a CryptoKey that can be used but never read out, until Lock. */
(function () {
  "use strict";
  var TABS = ["notes", "news", "subjects"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var TITLES = { notes: "Arachnid Eye", news: "Arachnid Eye: News", subjects: "Arachnid Eye: Subject notes" };

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : null; }
  function fmtStamp(iso) {                      /* "2027-01-05T22:41" -> "5 Jan 2027, 22:41" */
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || "");
    return m ? parseInt(m[3], 10) + " " + MON[parseInt(m[2], 10) - 1] + " " + m[1] + ", " + m[4] + ":" + m[5] : "";
  }

  /* ---------------------------------------------------------------- tabs */
  function tabOf(hash) {
    var t = (hash || "").replace(/^#/, "").split("/")[0];
    return TABS.indexOf(t) >= 0 ? t : "notes";
  }
  function show(tab, scroll) {
    TABS.forEach(function (t) {
      var v = document.getElementById("view-" + t);
      if (v) v.hidden = t !== tab;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (a) {
      if (a.getAttribute("data-tab") === tab) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title = TITLES[tab];
    if (scroll) window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", function () {
    var f = focusOf(location.hash);            /* a phone alert's link while the app is already open */
    show(tabOf(location.hash), !f);
    if (f) { FOCUS = f; if (NEWS) focusStory(); }
  });
  show(tabOf(location.hash), false);

  /* ---------------------------------------------------------------- the lock */
  var enc = new TextEncoder(), KEY = null, PARAMS = null, body = document.body;
  var lockView = document.getElementById("lock"), lockForm = document.getElementById("lock-form");
  var passIn = document.getElementById("lock-pass"), keepIn = document.getElementById("lock-keep");
  var unlockBtn = document.getElementById("lock-btn"), lockErr = document.getElementById("lock-err");
  var lockSub = document.getElementById("lock-sub");

  function bytes64(s) {
    var bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function norm(p) { return String(p).normalize("NFC").trim().split(/\s+/).join(" "); }   /* as lock.normalize */
  function netError(why) { var e = new Error(why); e.net = true; return e; }
  function fetchBytes(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw netError("HTTP " + r.status);
      return r.arrayBuffer();
    }, function () { throw netError("offline"); });
  }
  function openData(url) {                      /* "data/notes-2026-12.bin?v=..." -> its JSON, decrypted */
    var path = url.split("?")[0];
    return fetchBytes(url).then(function (buf) {
      var u = new Uint8Array(buf);
      if (u.length < 32 || u[0] !== 65 || u[1] !== 69 || u[2] !== 118 || u[3] !== 49) throw new Error("not an app file");
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(4, 16), additionalData: enc.encode(path) },
                                   KEY, u.subarray(16));
    }).then(function (gz) {
      return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    }).then(JSON.parse);
  }
  function deriveKey(pass) {
    return crypto.subtle.importKey("raw", enc.encode(norm(pass)), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", salt: bytes64(PARAMS.salt), iterations: PARAMS.iter, hash: "SHA-256" },
                                     base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    });
  }
  function keyStore(mode, fn) {                 /* IndexedDB "arachnid-eye" / "keys" */
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error("no IndexedDB")); return; }
      var open = indexedDB.open("arachnid-eye", 1);
      open.onupgradeneeded = function () { open.result.createObjectStore("keys"); };
      open.onerror = function () { reject(open.error); };
      open.onsuccess = function () {
        var db = open.result, tx, req;
        try { tx = db.transaction("keys", mode); req = fn(tx.objectStore("keys")); } catch (e) { db.close(); reject(e); return; }
        tx.oncomplete = function () { db.close(); resolve(req ? req.result : undefined); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      };
    });
  }
  function savedKey() { return keyStore("readonly", function (s) { return s.get("main"); }).catch(function () { return null; }); }
  function keepKey() {
    return keyStore("readwrite", function (s) { return s.put({ key: KEY, salt: PARAMS.salt, iter: PARAMS.iter }, "main"); })
      .catch(function () {});
  }
  function forgetKey() { return keyStore("readwrite", function (s) { return s.delete("main"); }).catch(function () {}); }

  function showLock(message, noForm) {
    body.classList.add("locked");
    lockView.hidden = false;
    if (message) lockSub.textContent = message;
    lockForm.hidden = !!noForm;
    if (!noForm) setTimeout(function () { try { passIn.focus(); } catch (e) { /* not focusable yet */ } }, 60);
  }
  function busy(on) {
    unlockBtn.disabled = on;
    passIn.disabled = on;
    unlockBtn.textContent = on ? "Unlocking…" : "Unlock";
  }
  lockForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!PARAMS || !passIn.value) return;
    lockErr.hidden = true;
    busy(true);
    deriveKey(passIn.value).then(function (k) {
      KEY = k;
      return openData("data/index.bin");
    }).then(function (idx) {
      passIn.value = "";
      busy(false);
      if (keepIn.checked) keepKey();
      unlocked(idx);
    }).catch(function (err) {
      KEY = null;
      busy(false);
      lockErr.textContent = err && err.net ? "Can't reach the app's data. Check the connection and try again." :
        "That passphrase doesn't open it. Check it and try again.";
      lockErr.hidden = false;
      try { passIn.select(); } catch (e2) { /* nothing to select */ }
    });
  });
  document.getElementById("lockbtn").addEventListener("click", function () {
    KEY = null;
    forgetKey().then(function () { location.reload(); });
  });

  function start() {
    if (!window.crypto || !crypto.subtle || typeof DecompressionStream === "undefined" || !window.TextEncoder) {
      showLock("This browser can't open the app. Use an up-to-date Chrome, Edge, Firefox or Safari.", true);
      return;
    }
    fetchBytes("data/lock.json").then(function (buf) {
      PARAMS = JSON.parse(new TextDecoder().decode(buf));
      return savedKey();
    }).then(function (rec) {
      if (!rec || !rec.key || rec.salt !== PARAMS.salt || rec.iter !== PARAMS.iter) { showLock(); return; }
      KEY = rec.key;
      return openData("data/index.bin").then(unlocked, function (err) {
        KEY = null;
        if (err && err.net) {
          showLock("You're offline and the notes aren't saved on this device yet. Open the app once while online.", true);
          return;
        }
        forgetKey();
        showLock("The passphrase was changed on the laptop. Enter the new one.");
      });
    }).catch(function () {
      showLock("You're offline and the app hasn't been opened on this device yet. Open it once while online.", true);
    });
  }

  function unlocked(idx) {
    body.classList.remove("locked");
    lockView.hidden = true;
    show(tabOf(location.hash), false);
    mountNotes(idx);
    loadNews();
    loadSubjects();
  }

  /* ---------------------------------------------------------------- CA notes */
  var INDEX = null;
  function monthFile(ym) {
    var m = (INDEX.months || []).filter(function (x) { return x.ym === ym; })[0];
    return m ? m.file + "?v=" + (m.hash || "") : null;
  }
  function warmOffline() {                     /* every month saved for offline use, one at a time, in the background */
    var files = (INDEX.months || []).map(function (m) { return m.file + "?v=" + (m.hash || ""); });
    (function next(i) {
      if (i >= files.length) return;
      fetch(files[i], { cache: "no-cache" }).catch(function () {}).then(function () { setTimeout(function () { next(i + 1); }, 400); });
    })(0);
  }
  function mountNotes(idx) {
    INDEX = idx;
    var p = document.getElementById("published");
    if (p && idx.published) p.textContent = "Published " + fmtStamp(idx.published);
    window.ArachnidNotes.mount({ months: idx.months, sections: idx.sections, templates: idx.templates, notes: [],
                                 skipped: [], compare: idx.compare, approved: idx.approved },
                               { loadMonth: function (ym) { return openData(monthFile(ym)); } });
    setTimeout(warmOffline, 2500);
  }

  /* ---------------------------------------------------------------- Subject notes */
  var SUBJ = null;
  function subjectFile(key) {
    var s = (SUBJ.subjects || []).filter(function (x) { return x.key === key; })[0];
    return s && s.file ? s.file + "?v=" + (s.hash || "") : null;
  }
  function loadSubjects() {
    openData("data/subjects.bin").then(function (idx) {
      SUBJ = idx;
      window.ArachnidSubjects.mount(idx, { prefix: "subjects/", load: function (k) {
        var f = subjectFile(k);
        return f ? openData(f) : Promise.reject(new Error("no such subject"));
      } });
      setTimeout(function () {                 /* every subject saved for offline use, in the background */
        var files = (SUBJ.subjects || []).map(function (s) { return subjectFile(s.key); }).filter(Boolean);
        (function next(i) {
          if (i >= files.length) return;
          fetch(files[i], { cache: "no-cache" }).catch(function () {}).then(function () { setTimeout(function () { next(i + 1); }, 400); });
        })(0);
      }, 6000);
    }).catch(function (err) {
      var main = document.getElementById("subj-main");
      main.textContent = "";
      var e = h("div", "empty-state");
      var missing = err && /HTTP 404/.test(err.message || "");
      add(e, h("h2", null, missing ? "Subject notes come with the next publish" : "Can't load the subject notes"),
          h("p", null, missing ? "The laptop adds them in its next nightly run." :
            "You're offline and they haven't been saved on this device yet."));
      add(main, e);
    });
  }

  /* ---------------------------------------------------------------- News */
  var NEWS = null, LEVEL = "important";        /* opens on Alarm + Buzz; Tingle never pings, it is one tap away */
  var FOCUS = focusOf(location.hash);          /* the story a phone alert was tapped for (gkengine/eye/notify.py) */
  var DAY = null;                              /* one day at a time (null = all days), newest first */
  function wants(x) { return LEVEL === "all" || (LEVEL === "important" ? x.level !== "tingle" : x.level === LEVEL); }
  var VERDICT = {
    "CARDED": ["In your cards", "good"], "CARD TONIGHT": ["Card tonight", "good"],
    "NO CARD": ["No card: nothing checkable in the source", ""], "ALERT ONLY": ["Alert only", ""],
    "NOT EXAM": ["Marked not exam", ""]
  };
  var THREAT_COLOUR = ["#8E9AB6", "#AEB6C8", "#D9A441", "#F07A82", "#F07A82"];

  function verdictChip(v) {
    var key = /^WAITING/.test(v) ? null : v;
    var d = key ? VERDICT[key] : ["Waiting for a second outlet", "wait"];
    return h("span", "verdict" + (d && d[1] ? " " + d[1] : ""), d ? d[0] : v);
  }
  function dateBlock(day) {
    var d = h("div", "date");
    var y = parseInt(day.slice(0, 4), 10), m = parseInt(day.slice(5, 7), 10), dd = parseInt(day.slice(8, 10), 10);
    add(d, h("b", null, String(dd)), h("span", "m", MON[m - 1]), h("span", "wd", WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]));
    return d;
  }
  function brief(b, items) {
    var box = document.getElementById("news-brief");
    box.textContent = "";
    var card = h("section", "brief");
    card.setAttribute("aria-label", "The last 24 hours");
    var meter = h("div", "meter");
    meter.style.setProperty("--meter", THREAT_COLOUR[Math.max(0, Math.min(4, (b.level || 1) - 1))]);
    for (var i = 1; i <= 5; i++) add(meter, h("i", i <= (b.level || 0) ? "on" : null));
    var txt = add(h("div"), h("p", "brief-label", b.label), h("p", "brief-text", b.text));
    var carded = items.filter(function (x) { return x.verdict === "CARDED"; }).length;
    var counts = h("dl", "brief-counts");
    [["Alarm", "alarm", b.counts.alarm], ["Buzz", "buzz", b.counts.buzz], ["Tingle", "tingle", b.counts.tingle],
     ["In your cards", "carded", carded]].forEach(function (c) {
      add(counts, add(h("div", c[1]), h("dt", null, c[0]), h("dd", null, String(c[2] || 0))));
    });
    add(card, meter, txt, counts, h("p", "brief-window", "The last 24 hours: " + b.window));
    add(box, card);
  }
  function levelChips() {
    var box = document.getElementById("news-levels");
    box.textContent = "";
    [["important", "Important"], ["alarm", "Alarm"], ["buzz", "Buzz"], ["tingle", "Tingle"], ["all", "All"]].forEach(function (l) {
      var keep = LEVEL;
      LEVEL = l[0];
      var n = NEWS.items.filter(wants).length;
      LEVEL = keep;
      if (!n && l[0] !== "important" && l[0] !== "all") return;
      var b = add(h("button", "chip-btn", l[1]), h("span", "n", String(n)));
      b.type = "button";
      b.setAttribute("aria-pressed", LEVEL === l[0] ? "true" : "false");
      b.addEventListener("click", function () { LEVEL = l[0]; if (DAY && !dayCounts()[DAY]) DAY = newestDay(); renderNews(); });
      add(box, b);
    });
  }
  function dayCounts() {
    var c = {};
    NEWS.items.filter(wants).forEach(function (x) { c[x.day] = (c[x.day] || 0) + 1; });
    return c;
  }
  function allDays() {                         /* every day of the window, newest first, even a quiet one */
    var out = [], d = new Date(NEWS.generated.slice(0, 10) + "T00:00:00Z");
    for (var i = 0; i < NEWS.days; i++) {
      out.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() - 1);
    }
    return out;
  }
  function newestDay() {
    var c = dayCounts(), days = allDays();
    for (var i = 0; i < days.length; i++) if (c[days[i]]) return days[i];
    return null;
  }
  function dayLabel(day) {
    var y = parseInt(day.slice(0, 4), 10), m = parseInt(day.slice(5, 7), 10), dd = parseInt(day.slice(8, 10), 10);
    return WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()] + " " + dd + " " + MON[m - 1];
  }
  function pickDay(day) {
    DAY = day;
    renderNews();
    var strip = document.getElementById("news-days"), feed = document.getElementById("news-feed");
    var y = feed.getBoundingClientRect().top + window.pageYOffset - strip.offsetHeight;   /* the strip is sticky */
    if (window.pageYOffset > y) window.scrollTo(0, y);
  }
  function dayStrip() {
    var box = document.getElementById("news-days-in");
    box.textContent = "";
    var c = dayCounts(), total = 0;
    Object.keys(c).forEach(function (k) { total += c[k]; });
    function tab(cls, range, n, key) {
      var b = h("button", "wk" + cls);
      b.type = "button";
      add(b, h("span", "r", range), h("span", "c", n ? n + (n === 1 ? " alert" : " alerts") : "No alerts"));
      b.setAttribute("aria-pressed", DAY === key ? "true" : "false");
      if (!n && DAY !== key) b.disabled = true;
      b.addEventListener("click", function () { pickDay(key); });
      return b;
    }
    add(box, tab(" all", "All " + NEWS.days + " days", total, null));
    allDays().forEach(function (d) { add(box, tab("", dayLabel(d), c[d] || 0, d)); });
  }
  function dayPager(feed) {
    if (!DAY) return;
    var c = dayCounts(), days = allDays(), i = days.indexOf(DAY), older = null, newer = null, k;
    for (k = i + 1; k < days.length; k++) if (c[days[k]]) { older = days[k]; break; }
    for (k = i - 1; k >= 0; k--) if (c[days[k]]) { newer = days[k]; break; }
    if (!older && !newer) return;
    var nav = h("nav", "pager");
    nav.setAttribute("aria-label", "Other days");
    function btn(cls, kk, d) {
      var b = add(h("button", cls), h("span", "k", kk), h("span", "r", dayLabel(d)));
      b.type = "button";
      b.addEventListener("click", function () { pickDay(d); });
      return b;
    }
    if (older) add(nav, btn("older", "Older day", older));
    if (newer) add(nav, btn("newer", "Newer day", newer));
    add(feed, nav);
  }
  function renderNews() {
    levelChips();
    dayStrip();
    var feed = document.getElementById("news-feed");
    feed.textContent = "";
    var items = NEWS.items.filter(function (x) { return wants(x) && (!DAY || x.day === DAY); });
    if (!items.length) {
      var e = h("div", "empty-state");
      add(e, h("h2", null, "Quiet days"), h("p", null, LEVEL === "important" && NEWS.items.length ?
          "No Alarm or Buzz alerts in the last " + NEWS.days + " days; Tingle has the smaller stories." :
          "No alerts of this kind in the last " + NEWS.days + " days."));
      add(feed, e);
      return;
    }
    var days = {}, order = [];
    items.forEach(function (x) {
      if (!days[x.day]) { days[x.day] = []; order.push(x.day); }
      days[x.day].push(x);
    });
    order.sort().reverse();
    order.forEach(function (d) {
      var sec = h("section", "nday"), list = h("div", "nlist");
      days[d].forEach(function (x) {
        var row = h("article", "ni" + (x.not_exam ? " dim" : ""));
        row.id = "story-" + x.id;
        var meta = add(h("p", "ni-meta"), h("span", "lvl " + x.level, x.level.charAt(0).toUpperCase() + x.level.slice(1)),
                       h("span", "tier " + (x.tier === "official" ? "official" : "reported"),
                         x.tier === "official" ? "Official" : "Reported"), h("span", null, x.outlet));
        var title = h("h3", "ni-title"), url = safeUrl(x.url);
        if (url) {
          var a = h("a", null, x.title);
          a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
          add(title, a);
        } else title.textContent = x.title;
        var body = add(h("div"), meta, title, add(h("p", "ni-foot"), verdictChip(x.verdict)));
        add(row, h("div", "ni-time", x.time), body);
        add(list, row);
      });
      add(sec, dateBlock(d), list);
      add(feed, sec);
    });
    dayPager(feed);
  }
  /* A tapped alert: #news/<story id>?t=title&o=outlet&u=source&d=day&h=time&l=level&r=tier. The story is shown
     in its day with a glow; one the app doesn't have yet (alerts come all day, the News data with the 22:00
     publish) is shown from the link itself, above the list, until it is closed. */
  function focusOf(hash) {
    var m = /^#?news\/(\d+)(?:\?(.*))?$/.exec(hash || "");
    if (!m) return null;
    var p = {};
    try { new URLSearchParams(m[2] || "").forEach(function (v, k) { p[k] = v; }); } catch (e) { /* no details */ }
    return { id: parseInt(m[1], 10), t: (p.t || "").slice(0, 300), o: (p.o || "").slice(0, 80), u: p.u || "",
             d: /^\d{4}-\d{2}-\d{2}$/.test(p.d || "") ? p.d : "", h: /^\d{2}:\d{2}$/.test(p.h || "") ? p.h : "",
             l: /^(alarm|buzz|tingle)$/.test(p.l || "") ? p.l : "", r: p.r === "official" ? "official" : "reported" };
  }
  function reduced() { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function glow(el) {                          /* bring it to the middle of the screen, then let it shine */
    el.classList.remove("focus");
    el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
    setTimeout(function () { void el.offsetWidth; el.classList.add("focus"); }, reduced() ? 0 : 280);
  }
  function justIn(f) {
    var box = document.getElementById("news-focus");
    box.textContent = "";
    var card = h("section", "just-in");
    card.setAttribute("aria-label", "The story from your alert");
    var head = add(h("div", "ji-head"), h("p", "ji-label", "From your alert"));
    var close = h("button", "ji-x", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", function () {
      card.classList.add("gone");
      setTimeout(function () { box.textContent = ""; }, reduced() ? 0 : 220);
    });
    add(head, close);
    var row = h("article", "ni");
    var lv = f.l || "buzz";
    var meta = add(h("p", "ni-meta"), h("span", "lvl " + lv, lv.charAt(0).toUpperCase() + lv.slice(1)),
                   h("span", "tier " + f.r, f.r === "official" ? "Official" : "Reported"), f.o ? h("span", null, f.o) : null,
                   f.d ? h("span", null, dayLabel(f.d)) : null);
    var title = h("h3", "ni-title"), url = safeUrl(f.u);
    if (url) {
      var a = h("a", null, f.t);
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      add(title, a);
    } else title.textContent = f.t;
    var foot = add(h("p", "ni-foot"), h("span", "verdict wait", "In the News list after tonight's publish"));
    add(row, h("div", "ni-time", f.h || ""), add(h("div"), meta, title, foot));
    add(card, head, add(h("div", "nlist"), row));
    add(box, card);
    glow(row);
  }
  function focusStory() {
    var f = FOCUS;
    FOCUS = null;
    if (!f || !NEWS) return;
    try { history.replaceState(null, "", location.pathname + location.search + "#news"); } catch (e) { /* kept */ }
    var box = document.getElementById("news-focus");
    if (box) box.textContent = "";
    var item = NEWS.items.filter(function (x) { return x.id === f.id; })[0];
    if (item) {
      if (!wants(item)) LEVEL = "all";
      DAY = item.day;
      renderNews();
      var el = document.getElementById("story-" + item.id);
      if (el) glow(el);
      return;
    }
    if (f.t && box) { justIn(f); return; }
    if (box) {
      var e = add(h("div", "empty-state"), h("h2", null, "That story isn't in the app yet"),
                  h("p", null, "It comes with tonight's publish. The alert itself has its link."));
      add(box, e);
    }
  }
  function loadNews() {
    openData("data/news.bin").then(function (n) {
      NEWS = n;
      document.getElementById("news-sub").textContent = "Arachnid Eye's alerts of the last " + n.days +
        " days, as the laptop saw them at " + fmtStamp(n.generated) + ".";
      brief(n.brief, n.items.filter(function (x) { return !x.not_exam; }));
      DAY = newestDay();
      /* the nightly publish runs after midnight: today then holds only a few hours, so open on the last full day */
      var gen = n.generated || "", c = dayCounts(), days = allDays();
      if (DAY === gen.slice(0, 10) && parseInt(gen.slice(11, 13), 10) < 12 && c[days[1]]) DAY = days[1];
      renderNews();
      if (FOCUS) focusStory();
    }).catch(function () {
      var feed = document.getElementById("news-feed");
      feed.textContent = "";
      var e = h("div", "empty-state");
      add(e, h("h2", null, "Can't load the news"), h("p", null, "You're offline and the news hasn't been saved on this device yet."));
      add(feed, e);
    });
  }

  /* ---------------------------------------------------------------- offline + install */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
  var deferred = null, btn = document.getElementById("install");
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  btn.addEventListener("click", function () {
    if (!deferred) return;
    deferred.prompt();
    deferred.userChoice.then(function () { deferred = null; btn.hidden = true; }, function () { btn.hidden = true; });
  });
  window.addEventListener("appinstalled", function () { btn.hidden = true; });

  start();
})();
