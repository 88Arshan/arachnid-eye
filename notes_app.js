/* Arachnid Eye notes renderer: draws the notes a week at a time. Shared by the preview page (all notes in
   <script id="notes-data">, mounted at once) and the app (ArachnidNotes.mount(index, {loadMonth}): each month is
   fetched when opened). Everything from a source goes in with textContent: never parsed as HTML.
   Weeks are the month's own: 1-7, 8-14, 15-21, 22-28, 29-end (a note dated outside its month goes in the nearest). */
(function () {
  "use strict";
  var DATA, NOTES, MONTHS, SECTIONS, SKIPPED, SEC, OPTS, LOADED, mounted = false;
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var ALL = "all";
  var S = { month: "", week: ALL, section: "", q: "", core: true, useful: true,
            notAnki: false, firsts: false, weekBeforeSearch: null };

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
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function isDay(d) { return /^\d{4}-\d{2}-\d{2}/.test(d || ""); }
  function fmtDay(d) {
    if (!isDay(d)) return "";
    return String(parseInt(d.slice(8, 10), 10)) + " " + MON[parseInt(d.slice(5, 7), 10) - 1] + " " + d.slice(0, 4);
  }

  /* ---------------------------------------------------------------- weeks of a month */
  function daysIn(ym) {
    var y = parseInt(ym.slice(0, 4), 10), m = parseInt(ym.slice(5, 7), 10);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function weeksOf(ym) {                       /* [{i, from, to, label}] */
    if (!/^\d{4}-\d{2}$/.test(ym || "")) return [];
    var last = daysIn(ym), mon = MON[parseInt(ym.slice(5, 7), 10) - 1], out = [];
    for (var from = 1, i = 0; from <= last; from += 7, i++) {
      var to = Math.min(from + 6, last);
      out.push({ i: i, from: from, to: to, label: (from === to ? from : from + "–" + to) + " " + mon });
    }
    return out;
  }
  function weekOf(n) {
    var ws = weeksOf(n.month);
    if (!ws.length) return 0;
    if (!isDay(n.day)) return ws.length - 1;
    var ym = n.day.slice(0, 7);
    if (ym < n.month) return 0;
    if (ym > n.month) return ws.length - 1;
    return Math.min(Math.floor((parseInt(n.day.slice(8, 10), 10) - 1) / 7), ws.length - 1);
  }

  /* ---------------------------------------------------------------- note parts */
  function valueButton(f) {
    var b = h("button", "v", f.v), q = h("p", "quote", f.q);
    b.type = "button";
    b.setAttribute("aria-expanded", "false");
    b.title = "Show the source sentence";
    q.hidden = true;
    b.addEventListener("click", function () {
      q.hidden = !q.hidden;
      b.setAttribute("aria-expanded", q.hidden ? "false" : "true");
    });
    return [b, q];
  }

  function fieldList(fields) {
    var dl = h("dl", "fields");
    fields.forEach(function (f) {
      var dd;
      if (f.v) {
        var bq = valueButton(f);
        dd = add(h("dd"), bq[0], bq[1]);
      } else {
        dd = h("dd", "none", "–");
        dd.title = "The source does not state it";
      }
      add(dl, h("dt", null, f.l), dd);
    });
    return dl;
  }

  function sourceBits(n) {
    var src = h("span", "src");
    add(src, h("span", "tier " + (n.tier === "official" ? "official" : "reported"),
               n.tier === "official" ? "Official" : (n.level === "B" ? "Two outlets" : "Reported")));
    var url = safeUrl(n.url);
    if (url) {
      var a = h("a", null, n.outlet || "Source");
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      add(src, a);
    } else add(src, h("span", null, n.outlet));
    var ak = n.anki || { "in": 0 };
    var anki = h("span", "anki " + (ak["in"] ? "in" : "out"),
                 ak["in"] ? "In Anki: " + plural(ak["in"], "card", "cards") : "Not in Anki yet");
    if (ak.q && ak.q.length) anki.title = ak.q.join("\n");
    return [src, anki];
  }

  function card(n) {
    var art = h("article", "note" + (n.replaced_by ? " gone" : ""));
    art.id = "note-" + n.id;
    var inner = h("div", "note-in");
    add(inner, h("p", "kind", n.tlabel || "Core note"), h("h2", "title", n.title));
    if (n.headline && n.headline !== n.title) add(inner, h("p", "headline", n.headline));
    add(inner, fieldList(n.fields || []));
    if (n.angle && n.angle.length) {
      var box = h("section", "angle"), ol = h("ol");
      add(box, h("h3", null, "Likely asked"), ol);
      n.angle.forEach(function (a) { add(ol, add(h("li", null, a.q), h("span", "a", a.a))); });
      add(inner, box);
    }
    if (n.static && n.static.length) {
      var st = h("section", "static");
      add(st, h("h3", null, "Static link"));
      n.static.forEach(function (s) {
        add(st, add(h("p"), h("b", null, s.ref + ": "), document.createTextNode(s.text)));
      });
      add(inner, st);
    }
    var tags = h("div", "tags");
    if (n.superlative) {
      var first = h("span", "tag first", "First / record");
      first.title = n.superlative;
      add(tags, first);
    }
    if (SEC[n.section]) add(tags, h("span", "tag", SEC[n.section][2]));
    (n.places || []).forEach(function (p) { add(tags, h("span", "tag", p)); });
    if (n.ministry) add(tags, h("span", "tag", n.ministry));
    if (tags.childNodes.length) add(inner, tags);
    if (DATA.compare && n.dropped && n.dropped.length) {
      add(inner, h("p", "dropped", "Left out (not checkable): " + n.dropped.map(function (d) {
        return d.k + " “" + d.v + "” (" + d.why + ")";
      }).join("; ")));
    }
    var foot = h("footer", "foot"), sb = sourceBits(n);
    add(foot, sb[0], sb[1]);
    if (n.replaced_by) add(foot, h("span", "replaced", "Replaced by " + n.replaced_by.title + " (" +
                                   fmtDay(n.replaced_by.day) + ")"));
    add(art, inner, foot);
    if (n.compare) {
      var det = h("details", "compare");
      add(det, h("summary", null, "Local AI's mini note for the same story"), fieldList(n.compare.fields || []));
      add(art, det);
    }
    return art;
  }

  function miniRow(n) {
    var row = h("article", "mini" + (n.replaced_by ? " gone" : ""));
    row.id = "note-" + n.id;
    add(row, h("h3", "mini-t", n.title));
    var dl = h("dl", "mini-f");
    (n.fields || []).forEach(function (f) {
      if (!f.v) return;
      var bq = valueButton(f), pair = h("div");
      add(pair, h("dt", null, f.l), add(h("dd"), bq[0]));
      add(dl, pair, bq[1]);
    });
    if (dl.childNodes.length) add(row, dl);
    var x = h("div", "mini-x"), sb = sourceBits(n);
    add(x, sb[0], sb[1]);
    if (n.superlative) add(x, h("span", null, "First / record"));
    if (n.replaced_by) add(x, h("span", null, "Replaced by " + n.replaced_by.title));
    add(row, x);
    return row;
  }

  /* ---------------------------------------------------------------- filters */
  function hay(n) {
    var parts = [n.title, n.headline, n.tlabel, n.outlet, n.ministry].concat(n.places || [], n.people || []);
    (n.fields || []).forEach(function (f) { parts.push(f.v); });
    return parts.join(" ").toLowerCase();
  }
  function addNotes(list) {
    (list || []).forEach(function (n) { n._hay = hay(n); n._week = weekOf(n); NOTES.push(n); });
  }

  /* skip: "section" and/or "week" left out (for the counts on those buttons) */
  function pass(n, skip) {
    skip = skip || {};
    if (S.month && n.month !== S.month) return false;
    if (!skip.week && S.week !== ALL && n._week !== S.week) return false;
    if (!skip.section && S.section && n.section !== S.section) return false;
    if (n.core && !S.core) return false;
    if (!n.core && !S.useful) return false;
    if (S.notAnki && n.anki && n.anki["in"]) return false;
    if (S.firsts && !n.superlative) return false;
    if (S.q) {
      var words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
      for (var i = 0; i < words.length; i++) if (n._hay.indexOf(words[i]) < 0) return false;
    }
    return true;
  }
  function weekCounts() {
    var c = {};
    NOTES.forEach(function (n) { if (pass(n, { week: true })) c[n._week] = (c[n._week] || 0) + 1; });
    return c;
  }
  function newestWeek() {                       /* the latest week with notes (search left out) */
    var q = S.q, c;
    S.q = "";
    c = weekCounts();
    S.q = q;
    var ws = weeksOf(S.month);
    for (var i = ws.length - 1; i >= 0; i--) if (c[i]) return i;
    return ALL;
  }
  function weekLabel(i) {
    var w = weeksOf(S.month)[i];
    return w ? w.label : "";
  }

  /* ---------------------------------------------------------------- page */
  function dateBlock(day) {
    var d = h("div", "date");
    if (!isDay(day)) return add(d, h("b", null, "?"));
    var y = parseInt(day.slice(0, 4), 10), m = parseInt(day.slice(5, 7), 10), dd = parseInt(day.slice(8, 10), 10);
    add(d, h("b", null, String(dd)), h("span", "m", MON[m - 1]),
        h("span", "wd", WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]));
    d.setAttribute("aria-label", fmtDay(day));
    return d;
  }

  function statsLine() {
    var el = document.getElementById("stats");
    el.textContent = "";
    var m = MONTHS.filter(function (x) { return x.ym === S.month; })[0];
    if (!m) return;
    var s = m.stats;
    add(el, add(h("p"), document.createTextNode(m.label + ": "),
        h("strong", null, plural(s.events, "story", "stories")), document.createTextNode(" checked, "),
        h("strong", null, String(s.r3)), document.createTextNode(" rated core, "),
        h("strong", null, String(s.r2)), document.createTextNode(" useful, " + (s.r1 + s.r0) +
          " weak or not exam material" + (s.dups ? ", " + plural(s.dups, "repeat", "repeats") : "") + ". "),
        h("strong", null, s.full + " of " + s.quota), document.createTextNode(
          " core notes written (" + (s.quota < 45 ? "this month's share so far; 45 when the month is over" :
                                     "45 a month") + "), "),
        h("strong", null, String(s.mini)), document.createTextNode(" mini notes.")));
  }

  function sectionChips() {
    var box = document.getElementById("sections");
    box.textContent = "";
    var counts = {};
    NOTES.forEach(function (n) { if (pass(n, { section: true })) counts[n.section] = (counts[n.section] || 0) + 1; });
    var all = h("button", "chip-btn", "All");
    all.type = "button";
    all.setAttribute("aria-pressed", S.section ? "false" : "true");
    all.addEventListener("click", function () { S.section = ""; render(); });
    add(box, all);
    SECTIONS.forEach(function (s) {
      if (!counts[s[0]] && S.section !== s[0]) return;
      var b = h("button", "chip-btn", s[2]);
      b.type = "button";
      add(b, h("span", "n", String(counts[s[0]] || 0)));
      b.setAttribute("aria-pressed", S.section === s[0] ? "true" : "false");
      b.addEventListener("click", function () { S.section = S.section === s[0] ? "" : s[0]; render(); });
      add(box, b);
    });
  }

  function weekStrip() {
    var box = document.getElementById("weeks-in");
    box.textContent = "";
    var c = weekCounts(), total = 0;
    Object.keys(c).forEach(function (k) { total += c[k]; });
    function tab(cls, range, n, key) {
      var b = h("button", "wk" + cls);
      b.type = "button";
      add(b, h("span", "r", range), h("span", "c", n ? plural(n, "note", "notes") : "No notes"));
      b.setAttribute("aria-pressed", S.week === key ? "true" : "false");
      if (!n && S.week !== key) b.disabled = true;
      b.addEventListener("click", function () { pickWeek(key); });
      return b;
    }
    add(box, tab(" all", "Whole month", total, ALL));
    weeksOf(S.month).forEach(function (w) { add(box, tab("", w.label, c[w.i] || 0, w.i)); });
    var on = box.querySelector("[aria-pressed=true]");             /* phone: the chosen week in the middle */
    if (on && box.scrollWidth > box.clientWidth) {
      box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
    }
  }

  function pickWeek(key, scroll) {
    S.week = key;
    if (S.q) S.weekBeforeSearch = key;            /* a week picked while searching stays after the search */
    render();
    if (scroll !== false) {                      /* back to the week's first day if we were further down */
      var strip = document.getElementById("weeks"), feed = document.getElementById("feed");
      var y = feed.getBoundingClientRect().top + window.pageYOffset - strip.offsetHeight;  /* the strip is sticky: */
      if (window.pageYOffset > y) window.scrollTo(0, y);                                     /* measure the feed */
    }
  }

  function pager(main) {
    if (S.week === ALL) return;
    var c = weekCounts(), ws = weeksOf(S.month), older = null, newer = null, i;
    for (i = S.week - 1; i >= 0; i--) if (c[i]) { older = i; break; }
    for (i = S.week + 1; i < ws.length; i++) if (c[i]) { newer = i; break; }
    if (older === null && newer === null) return;
    var nav = h("nav", "pager");
    nav.setAttribute("aria-label", "Other weeks");
    function btn(cls, k, w) {
      var b = h("button", cls);
      b.type = "button";
      add(b, h("span", "k", k), h("span", "r", weekLabel(w)));
      b.addEventListener("click", function () { pickWeek(w); });
      return b;
    }
    if (older !== null) add(nav, btn("older", "Older week", older));
    if (newer !== null) add(nav, btn("newer", "Newer week", newer));
    add(main, nav);
  }

  function render() {
    statsLine();
    sectionChips();
    weekStrip();
    var main = document.getElementById("feed");
    main.textContent = "";
    if (OPTS.loadMonth && S.month && !LOADED[S.month]) {
      add(main, h("p", "loading", "Loading " + monthLabel(S.month) + "…"));
      return;
    }
    var shown = NOTES.filter(function (n) { return pass(n); });
    if (!shown.length) {
      var e = h("div", "empty-state");
      var other = S.week !== ALL && Object.keys(weekCounts()).length;
      add(e, h("h2", null, !NOTES.length ? "No notes yet" : other ? "Nothing in " + weekLabel(S.week) : "No notes match"),
          h("p", null, !NOTES.length ? "Notes appear here after the 22:00 run has rated this month's stories and " +
            "written the first ones." : other ? "Pick another week above, or turn a filter back on." :
            "Clear the search or turn a filter back on."));
      add(main, e);
      pager(main);
      return;
    }
    var days = {}, order = [];
    shown.forEach(function (n) {
      var d = n.day || "";
      if (!days[d]) { days[d] = []; order.push(d); }
      days[d].push(n);
    });
    order.sort().reverse();
    order.forEach(function (d) {
      var sec = h("section", "day"), body = h("div", "day-body");
      sec.setAttribute("aria-label", fmtDay(d) || "Undated");
      var notes = days[d].sort(function (a, b) { return b.id - a.id; });
      var cores = notes.filter(function (n) { return n.core; });
      var minis = notes.filter(function (n) { return !n.core; });
      if (cores.length) {
        var g = h("div", "cores");
        cores.forEach(function (n) { add(g, card(n)); });
        add(body, g);
      }
      if (minis.length) {
        var box = h("div", "minis"), list = h("div", "minis-list" + (minis.length === 1 ? " one" : ""));
        add(box, add(h("h3", "minis-h", "Mini notes"), h("span", null, String(minis.length))), list);
        minis.forEach(function (n) { add(list, miniRow(n)); });
        add(body, box);
      }
      add(sec, dateBlock(d), body);
      add(main, sec);
    });
    pager(main);
  }

  function toggle(id, key) {
    var b = document.getElementById(id);
    if (!b) return;
    b.setAttribute("aria-pressed", S[key] ? "true" : "false");
    b.addEventListener("click", function () {
      S[key] = !S[key];
      b.setAttribute("aria-pressed", S[key] ? "true" : "false");
      render();
    });
  }

  function monthLabel(ym) {
    var m = MONTHS.filter(function (x) { return x.ym === ym; })[0];
    return m ? m.label : ym;
  }

  function skippedList() {
    var sk = document.getElementById("skipped");
    if (!sk) return;
    sk.textContent = "";
    var list = SKIPPED.filter(function (s) { return !s.month || s.month === S.month; });
    if (!list.length) return;
    var det = h("details"), ul = h("ul");
    add(det, h("summary", null, plural(list.length, "story", "stories") + " got no note (why, for each)"), ul);
    list.forEach(function (s) {
      add(ul, add(h("li", null, s.headline || s.title),
                  h("span", "why", " — " + (s.kind === "mini" ? "mini note: " : "") + (s.why || s.state))));
    });
    add(sk, det);
  }

  function ensureMonth(ym) {                     /* the app fetches a month the first time it is opened */
    if (!OPTS.loadMonth || !ym || LOADED[ym]) return Promise.resolve();
    return Promise.resolve(OPTS.loadMonth(ym)).then(function (part) {
      if (LOADED[ym]) return;
      addNotes((part && part.notes) || []);
      SKIPPED = SKIPPED.concat((part && part.skipped) || []);
      LOADED[ym] = true;
    });
  }

  function openMonth(ym, keepSearch) {
    S.month = ym; S.section = "";
    render();
    return ensureMonth(ym).then(function () {
      if (S.month !== ym) return;
      S.week = S.q && keepSearch ? ALL : newestWeek();
      S.weekBeforeSearch = S.q ? newestWeek() : null;
      render();
      skippedList();
    }, function () {
      var main = document.getElementById("feed");
      main.textContent = "";
      var e = h("div", "empty-state");
      add(e, h("h2", null, "Can't load " + monthLabel(ym)), h("p", null, "You're offline and this month hasn't been " +
        "saved on this device yet. It opens once you're back online."));
      add(main, e);
    });
  }

  function mount(data, opts) {
    if (mounted) return;
    mounted = true;
    DATA = data || {};
    OPTS = opts || {};
    NOTES = [];
    LOADED = {};
    MONTHS = DATA.months || [];
    SECTIONS = DATA.sections || [];
    SKIPPED = (DATA.skipped || []).slice();
    SEC = {};
    SECTIONS.forEach(function (s) { SEC[s[0]] = s; });
    S.month = MONTHS.length ? MONTHS[0].ym : "";
    addNotes(DATA.notes);
    if (!OPTS.loadMonth) MONTHS.forEach(function (m) { LOADED[m.ym] = true; });
    var sel = document.getElementById("month");
    MONTHS.forEach(function (m) {
      var o = h("option", null, m.label);
      o.value = m.ym;
      add(sel, o);
    });
    sel.value = S.month;
    sel.addEventListener("change", function () { openMonth(sel.value, true); });
    var q = document.getElementById("search");
    q.addEventListener("input", function () {
      var was = S.q;
      S.q = q.value.trim();
      if (S.q && !was) { S.weekBeforeSearch = S.week; S.week = ALL; }   /* a search looks through the whole month */
      else if (!S.q && was) { S.week = S.weekBeforeSearch === null ? newestWeek() : S.weekBeforeSearch; }
      render();
    });
    toggle("t-core", "core");
    toggle("t-useful", "useful");
    toggle("t-anki", "notAnki");
    toggle("t-first", "firsts");
    var banner = document.getElementById("sample");
    if (banner) banner.hidden = !DATA.compare;
    if (!MONTHS.length) { render(); return; }
    openMonth(S.month);
  }

  window.ArachnidNotes = { mount: mount };
  var node = document.getElementById("notes-data");
  if (node) mount(JSON.parse(node.textContent || "{}"));
})();
