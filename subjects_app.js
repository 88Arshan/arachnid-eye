/* Arachnid Eye subject notes: topics by subject, each with its written note (tables, timelines, key points) and all
   its checked facts. Shared by the app (gkengine/webapp: data loaded and decrypted per subject) and the laptop's
   reports/subject_notes.html (everything embedded). Everything from the data goes in with textContent: never parsed
   as HTML. Routes: #<prefix><subject> and #<prefix><subject>/<topic>. */
(function () {
  "use strict";
  var IDX, OPTS, PREFIX = "", DOCS = {}, LOADING = {}, mounted = false;
  var S = { subject: null, topic: null, q: "", written: false, anki: false };
  var el = {};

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
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function norm(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " "); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? parseInt(m[3], 10) + " " + MON[parseInt(m[2], 10) - 1] + " " + m[1] : "";
  }

  /* ---------------------------------------------------------------- routes */
  function route() {
    var hs = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    if (PREFIX && hs.indexOf(PREFIX) !== 0 && hs !== PREFIX.replace(/\/$/, "")) return null;
    var parts = hs.slice(PREFIX.length).split("/").filter(Boolean);
    return { subject: parts[0] || null, topic: parts[1] || null };
  }
  function link(subject, topic) { return "#" + PREFIX + (subject || "") + (topic ? "/" + topic : ""); }
  function go(subject, topic) {
    var want = link(subject, topic);
    if (location.hash !== want) location.hash = want;
    else render();
  }
  function subjectInfo(key) { return (IDX.subjects || []).filter(function (s) { return s.key === key; })[0]; }

  /* ---------------------------------------------------------------- data */
  function load(key) {
    if (DOCS[key]) return Promise.resolve(DOCS[key]);
    if (!LOADING[key]) {
      LOADING[key] = Promise.resolve(OPTS.load(key)).then(function (doc) {
        DOCS[key] = doc;
        return doc;
      }, function (err) { delete LOADING[key]; throw err; });
    }
    return LOADING[key];
  }
  function factsById(topic) {
    var m = {};
    (topic.facts || []).forEach(function (f) { m[f.id] = f; });
    (topic.const || []).forEach(function (f) { m[f.id] = f; });
    return m;
  }
  function factHay(f) { return norm((f.q || "") + " " + (f.a || "") + " " + (f.head || "") + " " + (f.no || "") + " " + (f.quote || "")); }
  function matches(topic) {                     /* facts of a topic that match the search ([] = none, null = no search) */
    if (!S.q) return null;
    var q = norm(S.q), out = [];
    (topic.const || []).concat(topic.facts || []).forEach(function (f) { if (factHay(f).indexOf(q) >= 0) out.push(f.id); });
    return out;
  }

  /* ---------------------------------------------------------------- the source of an entry */
  function sourceBox(f) {
    var box = h("div", "sn-src");
    if (!f) return add(box, h("p", "quote", "Source not found."));
    add(box, h("p", "quote", f.quote || (f.q + " " + f.a)));
    var where = f.book + (f.page ? ", page " + f.page : "");
    add(box, h("p", "sn-where", where));
    return box;
  }
  function revealer(btn, holder, make) {        /* a button that shows/hides the source under it */
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") === "true";
      if (open) { holder.textContent = ""; holder.hidden = true; }
      else { holder.textContent = ""; add(holder, make()); holder.hidden = false; }
      btn.setAttribute("aria-expanded", open ? "false" : "true");
    });
  }

  /* ---------------------------------------------------------------- the written note */
  function blockTable(b, byId) {
    var wrap = add(h("section", "sn-block"), h("h3", "sn-bt", b.title));
    var t = h("table", "sn-table"), thead = h("thead"), hr = h("tr"), tb = h("tbody");
    b.cols.forEach(function (c) { add(hr, h("th", null, c)); });
    add(thead, hr);
    b.rows.forEach(function (r) {
      var tr = h("tr", "sn-row"), src = h("tr", "sn-srcrow"), td = h("td");
      td.colSpan = b.cols.length;
      src.hidden = true;
      add(src, td);
      r.c.forEach(function (cell, i) {
        var c = h("td", i === 0 ? "k" : null);
        c.setAttribute("data-l", b.cols[i] || "");
        if (cell) {
          var v = h("button", "v", cell);           /* its click reaches the row: one toggle */
          v.type = "button";
          v.title = "Show the source";
          add(c, v);
        } else {
          c.className = (c.className ? c.className + " " : "") + "empty";
          add(c, h("span", "none", "–"));
        }
        add(tr, c);
      });
      tr.addEventListener("click", function () {
        var open = !src.hidden;
        src.hidden = open;
        td.textContent = "";
        if (!open) r.f.forEach(function (id) { add(td, sourceBox(byId[id])); });
        tr.classList.toggle("open", !open);
      });
      add(tb, tr, src);
    });
    add(t, thead, tb);
    return add(wrap, add(h("div", "sn-tw"), t));
  }
  function blockTimeline(b, byId) {
    var wrap = add(h("section", "sn-block"), h("h3", "sn-bt", b.title));
    var ol = h("ol", "sn-tl");
    b.items.forEach(function (it) {
      var li = h("li"), btn = h("button", "sn-tli"), holder = h("div", "sn-hold");
      btn.type = "button";
      holder.hidden = true;
      add(btn, h("span", "when", it.when), h("span", "what", it.what));
      revealer(btn, holder, function () { return sourceBox(byId[it.f]); });
      add(ol, add(li, btn, holder));
    });
    return add(wrap, ol);
  }
  function blockPoints(b, byId) {
    var wrap = add(h("section", "sn-block"), h("h3", "sn-bt", b.title));
    var ul = h("ul", "sn-points");
    b.items.forEach(function (it) {
      var f = byId[it.f], li = h("li"), btn = h("button", "sn-pt"), holder = h("div", "sn-hold");
      btn.type = "button";
      holder.hidden = true;
      if (it.t) btn.textContent = it.t;
      else if (f) add(btn, h("span", "q", f.q), h("span", "a", f.a));
      revealer(btn, holder, function () { return sourceBox(f); });
      add(ul, add(li, btn, holder));
    });
    return add(wrap, ul);
  }
  function noteView(topic, byId) {
    var n = topic.note, box = h("section", "sn-note");
    box.setAttribute("aria-label", "Revision note");
    var head = add(h("div", "sn-note-h"), h("h2", null, "Revision note"),
                   h("p", null, "Written " + fmtDay(n.written) + (n.model ? " by " + n.model : "") +
                     " from the facts below. Tap any entry to see the book's sentence."));
    add(box, head);
    n.blocks.forEach(function (b) {
      if (b.type === "table") add(box, blockTable(b, byId));
      else if (b.type === "timeline") add(box, blockTimeline(b, byId));
      else add(box, blockPoints(b, byId));
    });
    return box;
  }

  /* ---------------------------------------------------------------- Articles (Constitution index facts) */
  var KIND = { part: "Part", article: "Article", schedule: "Schedule" };
  function constView(topic, only) {
    var rows = topic.const.filter(function (c) { return !only || only.indexOf(c.id) >= 0; })
                          .filter(function (c) { return !S.anki || !c.anki; });
    if (!rows.length) return null;
    var wrap = add(h("section", "sn-block sn-const"), h("h3", "sn-bt", "In the Constitution"));
    add(wrap, h("p", "sn-hint", "Marked rows are the ones exams ask most. Tap a row for the Constitution's own words."));
    var t = h("table", "sn-table"), thead = h("thead"), hr = h("tr"), tb = h("tbody");
    add(hr, h("th", null, "Number"), h("th", null, "What it covers"));
    add(thead, hr);
    rows.forEach(function (c) {
      var tr = h("tr", "sn-row" + (c.top ? " top" : "")), src = h("tr", "sn-srcrow"), td = h("td");
      td.colSpan = 2;
      src.hidden = true;
      add(src, td);
      var no = h("td", "k num");
      no.setAttribute("data-l", "Number");
      var b = h("button", "v", KIND[c.kind] + " " + c.no);
      b.type = "button";
      add(no, b);
      var hd = h("td", null, c.head);
      hd.setAttribute("data-l", "What it covers");
      add(tr, no, hd);
      tr.addEventListener("click", function () {
        var open = !src.hidden;
        src.hidden = open;
        td.textContent = "";
        if (!open) add(td, sourceBox(c));
        tr.classList.toggle("open", !open);
      });
      add(tb, tr, src);
    });
    add(t, thead, tb);
    return add(wrap, add(h("div", "sn-tw"), t));
  }

  /* ---------------------------------------------------------------- the fact list */
  function factItem(f) {
    var li = h("li", "sn-fact" + (f.top ? " top" : "")), btn = h("button", "sn-qa"), holder = h("div", "sn-hold");
    btn.type = "button";
    holder.hidden = true;
    add(btn, h("span", "q", f.q), h("span", "a", f.a));
    var tags = h("span", "sn-tags");
    if (f.top) add(tags, h("span", "sn-tag top", "Most asked"));
    if (!f.anki) add(tags, h("span", "sn-tag out", "Not in Anki yet"));
    if (tags.childNodes.length) add(btn, tags);
    revealer(btn, holder, function () { return sourceBox(f); });
    return add(li, btn, holder);
  }
  function factsView(topic, only) {
    var list = (topic.facts || []).filter(function (f) { return (!only || only.indexOf(f.id) >= 0) && (!S.anki || !f.anki); });
    if (!list.length) return null;
    var label = only ? plural(list.length, "matching fact", "matching facts") :
      (topic.note ? "All " + plural(list.length, "fact", "facts") + " on this topic" : plural(list.length, "fact", "facts"));
    var box = h("details", "sn-all");
    box.open = !topic.note || !!only || S.anki;
    var sum = h("summary", null, label);
    add(box, sum);
    var ol = h("ol", "sn-facts");
    list.forEach(function (f) { add(ol, factItem(f)); });
    return add(box, ol);
  }

  /* ---------------------------------------------------------------- pages */
  function stats(text) {
    el.stats.textContent = "";
    if (text) add(el.stats, h("p", null, text));
  }
  function chips() {
    el.chips.textContent = "";
    (IDX.subjects || []).forEach(function (s) {
      if (!s.topics) return;
      var b = add(h("button", "chip-btn", s.label), h("span", "n", String(s.facts)));
      b.type = "button";
      b.setAttribute("aria-pressed", S.subject === s.key ? "true" : "false");
      b.addEventListener("click", function () { go(s.key, null); });
      add(el.chips, b);
    });
    el.written.setAttribute("aria-pressed", S.written ? "true" : "false");
    el.anki.setAttribute("aria-pressed", S.anki ? "true" : "false");
  }
  function emptyState(title, text, action, fn) {
    var e = add(h("div", "empty-state"), h("h2", null, title), h("p", null, text));
    if (action) {
      var b = h("button", "tog", action);
      b.type = "button";
      b.style.marginTop = "12px";
      b.addEventListener("click", fn);
      add(e, b);
    }
    return e;
  }
  function clearSearch() { S.q = ""; el.search.value = ""; render(); }

  function home(doc) {
    var info = subjectInfo(S.subject);
    var shown = doc.topics.filter(function (t) {
      if (S.written && !t.note) return false;
      if (S.anki && !t.out) return false;
      var m = matches(t);
      return !m || m.length || norm(t.title).indexOf(norm(S.q)) >= 0;
    });
    stats(info.label + ": " + plural(info.topics, "topic", "topics") + ", " + plural(info.facts, "checked fact", "checked facts") +
          ", " + plural(info.notes, "written note", "written notes") + ".");
    var main = el.main;
    main.textContent = "";
    if (!shown.length) {
      add(main, S.q ? emptyState("No topic matches", "Nothing in " + info.label.toLowerCase() + " matches \u201c" + S.q + "\u201d.",
                                 "Clear the search", clearSearch)
                    : emptyState("Nothing to show", S.written ? "No " + info.label.toLowerCase() +
                                 " topic has its written note yet; they are written night by night." :
                                 "Every fact here is already in Anki.", null, null));
      return;
    }
    var grid = h("div", "sn-topics");
    shown.forEach(function (t) {
      var a = h("a", "sn-tile" + (t.note ? " has-note" : ""));
      a.href = link(S.subject, t.key);
      var m = matches(t);
      var meta = h("span", "sn-tm");
      if (m) add(meta, h("b", null, plural(m.length, "match", "matches")), h("span", null, " of " + t.n));
      else if (S.anki) add(meta, h("b", null, String(t.out)), h("span", null, " not in Anki yet"));
      else add(meta, h("b", null, String(t.n)), h("span", null, t.n === 1 ? " fact" : " facts"),
               t.top ? h("span", "sn-tt", t.top + " most asked") : null);
      add(a, h("span", "sn-tn", t.title), meta);
      if (t.note) add(a, h("span", "sn-badge", "Written note"));
      add(grid, a);
    });
    add(main, grid);
  }

  function topicPage(doc) {
    var topics = doc.topics, i = -1;
    for (var k = 0; k < topics.length; k++) if (topics[k].key === S.topic) i = k;
    var main = el.main;
    main.textContent = "";
    if (i < 0) { go(S.subject, null); return; }
    var t = topics[i], byId = factsById(t), only = matches(t), info = subjectInfo(S.subject);
    stats(null);
    var back = h("a", "sn-back", "All " + info.label.toLowerCase() + " topics");
    back.href = link(S.subject, null);
    var meta = [plural(t.n, "fact", "facts")];
    if (t.top) meta.push(t.top + " most asked");
    if (t.out) meta.push(t.out + " not in Anki yet");
    var head = add(h("header", "sn-head"), back, h("h2", "sn-title", t.title), h("p", "sn-meta", meta.join(", ")),
                   t.books.length ? h("p", "sn-books", "From " + t.books.join("; ")) : null);
    add(main, head);
    if (only) {
      var note = add(h("p", "sn-filter", "Showing " + plural(only.length, "fact", "facts") + " that match \u201c" + S.q + "\u201d. "));
      var all = h("button", "linkish", "Show the whole topic");
      all.type = "button";
      all.addEventListener("click", clearSearch);
      add(main, add(note, all));
    }
    if (t.note && !only && !S.anki) add(main, noteView(t, byId));
    var c = (t.const || []).length ? constView(t, only) : null;
    if (c) add(main, c);
    var f = factsView(t, only);
    if (f) add(main, f);
    if (!c && !f && (only || S.anki)) add(main, emptyState("Nothing here", only ? "No fact on this topic matches." :
                                                            "Every fact on this topic is already in Anki.", null, null));
    var pager = h("nav", "pager");
    pager.setAttribute("aria-label", "Other topics");
    function btn(cls, kk, tt) {
      var b = add(h("a", cls), h("span", "k", kk), h("span", "r", tt.title));
      b.href = link(S.subject, tt.key);
      return b;
    }
    if (i > 0) add(pager, btn("older", "Previous topic", topics[i - 1]));
    if (i < topics.length - 1) add(pager, btn("newer", "Next topic", topics[i + 1]));
    add(main, pager);
  }

  function render() {
    var r = route();
    if (!r) return;
    var first = (IDX.subjects || []).filter(function (s) { return s.topics; })[0];
    S.subject = r.subject && subjectInfo(r.subject) ? r.subject : (first ? first.key : null);
    S.topic = r.topic;
    chips();
    if (!S.subject) {
      el.main.textContent = "";
      add(el.main, emptyState("No subject notes yet", "They appear after the laptop's next nightly run.", null, null));
      return;
    }
    var want = S.subject;
    if (!DOCS[want]) {
      el.main.textContent = "";
      add(el.main, h("p", "loading", "Loading " + subjectInfo(want).label.toLowerCase() + "…"));
    }
    load(want).then(function (doc) {
      if (S.subject !== want) return;
      if (S.topic) topicPage(doc); else home(doc);
    }, function () {
      if (S.subject !== want) return;
      el.main.textContent = "";
      add(el.main, emptyState("Can't load this subject", "You're offline and it hasn't been saved on this device yet.", null, null));
    });
  }

  function mount(index, opts) {
    if (mounted) return;
    mounted = true;
    IDX = index || { subjects: [] };
    OPTS = opts || {};
    PREFIX = OPTS.prefix || "";
    ["main", "chips", "search", "written", "anki", "stats"].forEach(function (k) {
      el[k] = document.getElementById("subj-" + k);
    });
    var timer = null;
    el.search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { S.q = el.search.value.trim(); render(); }, 160);
    });
    el.written.addEventListener("click", function () { S.written = !S.written; render(); });
    el.anki.addEventListener("click", function () { S.anki = !S.anki; render(); });
    window.addEventListener("hashchange", render);
    if (!PREFIX && !location.hash) location.replace("#" + ((IDX.subjects || []).filter(function (s) { return s.topics; })[0] || {}).key);
    render();
  }

  window.ArachnidSubjects = { mount: mount };
  var node = document.getElementById("subjects-data");
  if (node) {
    var all = JSON.parse(node.textContent || "{}");
    mount(all.index, { load: function (k) { return all.subjects[k]; } });
  }
})();
