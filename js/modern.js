/* Modern design — an alternative interface over the same decrypted data.
   js/app.js owns unlocking, locking and the classic design, and hands this
   module the data through ModernUI.mount(data, api). Nothing here stores or
   transmits family data; unmount() removes every trace of it from the page. */
(function () {
  "use strict";

  var root = document.getElementById("modern");
  var api = null, DATA = null, sources = {};
  var everyone = {}, home = null;   // the whole archive, and the person it was written for
  var people = {};          // the part of it on screen: relatives of the starting person (DATA.root), in the chosen line
  var lines = [], line = null;   // the starting person's grandparents, and the one whose line is shown (null: all)
  var kids = {};            // personId -> child ids
  var branchOf = {};        // personId -> 0..3 (grandparent line), or -1
  var ancestors = {};       // direct-line ids
  var events = [];
  var view = "tree";
  var panel = null;         // { type, id }
  var ui = {};              // live element references
  var cleanup = [];         // window-level listeners to drop on unmount

  /* =================================================================
     Utilities
     ================================================================= */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(cls, text, onClick, label) {
    var b = el("button", cls, text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function svg(tag, attrs, cls) {
    var n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (cls) n.setAttribute("class", cls);
    return n;
  }
  var ICONS = {
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5",
    close: "M6 6l12 12M18 6L6 18",
    chevron: "M7 10l5 5 5-5",
    right: "M10 7l5 5-5 5",
    layers: "M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    calendar: "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4",
    tree: "M6 5h4v4H6zM14 5h4v4h-4zM10 15h4v4h-4zM8 9v3h8V9M12 12v3",
    person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-3.5 3-6 7-6s7 2.5 7 6",
    path: "M6 6h8a3 3 0 0 1 0 6h-4a3 3 0 0 0 0 6h8",
    print: "M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z",
    swap: "M4 8h14l-3-3M20 16H6l3 3",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14"
  };
  function icon(name) {
    var s = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, "m-icon");
    s.appendChild(svg("path", { d: ICONS[name] }));
    return s;
  }
  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    cleanup.push(function () { target.removeEventListener(type, fn, opts); });
  }
  function plural(n, one, many) { return n.toLocaleString() + " " + (n === 1 ? one : (many || one + "s")); }
  function exists(id) { return !!people[id]; }
  function shortName(p) {
    var n = p.name || {};
    return [n.first, n.last].filter(Boolean).join(" ") || "Unknown";
  }
  function birthSurname(p) { var n = p.name || {}; return n.maidenName || n.last || ""; }
  function birthName(p) { return [(p.name || {}).first, birthSurname(p)].filter(Boolean).join(" "); }
  function possessive(name) { return name + (/s$/.test(name) ? "’" : "’s"); }
  function initials(p) {
    var n = p.name || {};
    return ((n.first || "?").charAt(0) + (n.last || "").charAt(0)).toUpperCase();
  }
  function lifespan(p) { return api.lifespanText(p).replace("–", " – "); }
  function yearNum(evt) {
    var m = evt && evt.date && String(evt.date).match(/^(\d{4})/);
    return m ? parseInt(m[1], 10) : null;
  }
  function birthYear(p) { var y = yearNum(p.birth); return y == null ? yearNum(p.death) : y; }
  function avatar(p, cls) {
    var b = branchOf[p.id];
    var a = el("span", "m-avatar " + (cls || "") + (b >= 0 ? " m-b" + b : ""), initials(p));
    a.setAttribute("aria-hidden", "true");
    return a;
  }

  /* =================================================================
     Starting person
     The archive is written from one person's side. Starting from a brother,
     sister or first cousin keeps only the people related to them, and words
     each relationship from their side.
     ================================================================= */
  var START_STORE = "dengler-start", LINE_STORE = "dengler-line", BLANKS_STORE = "dengler-blanks";
  // Every ancestor of a person: how many steps up, and through which child.
  function climb(id) {
    var up = {}, queue = [id];
    up[id] = { n: 0, via: null };
    while (queue.length) {
      var c = queue.shift();
      (everyone[c].parents || []).forEach(function (pid) {
        if (everyone[pid] && !up[pid]) { up[pid] = { n: up[c].n + 1, via: c }; queue.push(pid); }
      });
    }
    return up;
  }
  // The closest blood tie: steps up to the shared ancestor, then down to `id`.
  function bloodTie(mine, id) {
    var theirs = climb(id), best = null, shared = 0;
    Object.keys(theirs).forEach(function (a) {
      if (!mine[a]) return;
      var up = mine[a].n, down = theirs[a].n, sum = best ? best.up + best.down : Infinity;
      if (up + down < sum) { best = { up: up, down: down, id: a }; shared = 1; }
      else if (up + down === sum) shared++;
    });
    if (!best) return null;
    if (best.up && best.down) {
      best.half = shared === 1 && [mine, theirs].every(function (m) { return everyone[m[best.id].via].parents.length > 1; });
    }
    for (var c = best.id; best.up && mine[c].n > 1;) c = mine[c].via;
    best.side = everyone[c].sex === "F" ? "Maternal " : "Paternal ";
    return best;
  }
  function ordinal(n) { return n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"); }
  function greats(n) { return n < 1 ? "" : (n > 1 ? ordinal(n) + " " : "") + "great-"; }
  function relationName(t, sex) {
    var f = sex === "F", half = t.half ? "half " : "";
    if (!t.up && !t.down) return "Self";
    if (!t.down) return t.up === 1 ? (f ? "Mother" : "Father") : t.side + greats(t.up - 2) + (f ? "grandmother" : "grandfather");
    if (t.up === 1 && t.down === 1) return t.half ? (f ? "Half-sister" : "Half-brother") : f ? "Sister" : "Brother";
    if (t.up < 2) return "Relative";
    if (t.down === 1) return t.side + half + greats(t.up - 3) + (t.up > 2 ? "grand-" : "") + (f ? "aunt" : "uncle");
    var degree = Math.min(t.up, t.down) - 1, gap = Math.abs(t.up - t.down);
    return t.side + half + (["", "first", "second", "third", "fourth", "fifth"][degree] || ordinal(degree)) + " cousin" +
      (gap ? " " + (["", "once", "twice", "three times", "four times", "five times"][gap] || gap + " times") + " removed" : "");
  }
  function scopePeople() {
    if (DATA.root === home) people = everyone;
    else scopeToStart();
    lines = [];
    parentSlots(people[DATA.root]).forEach(function (pid) {
      if (pid) lines = lines.concat(parentSlots(people[pid]).filter(Boolean));
    });
    if (lines.length < 2 || lines.indexOf(line) === -1) line = null;
    if (line) scopeToLine();
  }
  // One grandparent's side: everybody who shares an ancestor with them, plus the
  // people those relatives married. The other grandparents' lines are left out.
  function scopeToLine() {
    var all = people, mine = climb(DATA.root), theirs = climb(line);
    people = {};
    Object.keys(all).forEach(function (id) {
      if (Object.keys(climb(id)).some(function (a) { return theirs[a]; })) people[id] = all[id];
    });
    Object.keys(people).forEach(function (id) {
      (people[id].spouses || []).forEach(function (sp) {
        if (all[sp.personId] && !mine[sp.personId]) people[sp.personId] = all[sp.personId];
      });
    });
  }
  function scopeToStart() {
    var mine = climb(DATA.root);
    people = {};
    function add(id, relation) { people[id] = Object.assign({}, everyone[id], { relation: relation }); }
    Object.keys(everyone).forEach(function (id) {
      var t = bloodTie(mine, id);
      if (t) add(id, relationName(t, everyone[id].sex));
    });
    Object.keys(people).forEach(function (id) {
      (people[id].spouses || []).forEach(function (sp) {
        var other = everyone[sp.personId];
        if (!other || people[other.id]) return;
        // Keep wording such as "Probable second wife".
        var role = /^(.*\b(?:wife|husband)) of /i.exec(other.relation || "");
        add(other.id, (role ? role[1] : other.sex === "F" ? "Wife" : "Husband") + " of " + shortName(people[id]));
      });
    });
  }
  function startGroups() {
    var mine = climb(home), siblings = [], cousins = [];
    Object.keys(everyone).forEach(function (id) {
      var t = bloodTie(mine, id);
      if (t && t.up === 1 && t.down === 1) siblings.push(id);
      if (t && t.up === 2 && t.down === 2) cousins.push(id);
    });
    return [["", [home]], ["Brothers and sisters", siblings], ["First cousins", cousins]];
  }
  function recall(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function remember(key, value) { try { window.localStorage.setItem(key, value || ""); } catch (e) {} }
  function savedStart() {
    var id = recall(START_STORE);
    return startGroups().some(function (g) { return g[1].indexOf(id) !== -1; }) ? id : home;
  }
  function startFrom(id) {
    DATA.root = id;
    redraw("start");
  }
  function showLine(id) {
    line = id;
    redraw("line");
  }
  function redraw(menu) {
    clearScreen();
    scopePeople(); derive(); buildShell(); setView(view);
    remember(START_STORE, DATA.root); remember(LINE_STORE, line);
    ui[menu].focus();
  }

  /* =================================================================
     Derived data
     ================================================================= */
  function derive() {
    kids = {}; branchOf = {}; ancestors = {}; events = [];
    Object.keys(people).forEach(function (id) {
      (people[id].parents || []).forEach(function (pid) { (kids[pid] || (kids[pid] = [])).push(id); });
    });
    Object.keys(kids).forEach(function (id) {
      kids[id].sort(function (a, b) { return (birthYear(people[a]) || 9999) - (birthYear(people[b]) || 9999); });
    });

    function mark(id, b) {
      if (!exists(id) || ancestors[id]) return;
      ancestors[id] = true;
      branchOf[id] = b;
      (people[id].parents || []).forEach(function (pid) { mark(pid, b); });
    }
    ancestors[DATA.root] = true;
    branchOf[DATA.root] = -1;
    parentSlots(people[DATA.root]).forEach(function (pid, side) {
      if (!pid) return;
      ancestors[pid] = true;
      branchOf[pid] = side * 2;
      parentSlots(people[pid]).forEach(function (gid, k) { if (gid) mark(gid, side * 2 + k); });
    });

    var seenMarriage = {};
    Object.keys(people).forEach(function (id) {
      var p = people[id];
      ["birth", "death"].forEach(function (type) {
        var e = p[type];
        if (e && (e.date || e.place)) events.push({ type: type, ids: [id], evt: e, year: yearNum(e), place: e.place || null });
      });
      (p.spouses || []).forEach(function (sp) {
        var m = sp.marriage;
        if (!m || !(m.date || m.place)) return;
        var key = [id, sp.personId].sort().join("+") + "|" + (m.date || "");
        if (seenMarriage[key]) return;
        seenMarriage[key] = 1;
        events.push({ type: "marriage", ids: [id, sp.personId].filter(exists), evt: m, year: yearNum(m), place: m.place || null });
      });
    });
    events.sort(function (a, b) {
      if (a.year == null || b.year == null) return (a.year == null) - (b.year == null);
      return a.year - b.year || String(a.evt.date).localeCompare(String(b.evt.date));
    });
  }

  // [father, mother] — falls back to listed order when sex is not recorded.
  function parentSlots(p) {
    var ids = ((p && p.parents) || []).filter(exists).slice(0, 2);
    if (ids.length === 1) return people[ids[0]].sex === "F" ? [null, ids[0]] : [ids[0], null];
    if (ids.length === 2 && people[ids[0]].sex === "F" && people[ids[1]].sex !== "F") ids.reverse();
    return ids;
  }

  // Every line of descent from an ancestor down to the root person. Cousin
  // marriages mean an early ancestor can be reached more than one way.
  function descentPaths(id) {
    var out = [];
    (function walk(cur, path) {
      if (out.length >= 50 || path.indexOf(cur) !== -1) return;
      var next = path.concat(cur);
      if (cur === DATA.root) { out.push(next); return; }
      (kids[cur] || []).forEach(function (k) { if (ancestors[k]) walk(k, next); });
    })(id, []);
    return out;
  }

  function eventLabel(e, forId) {
    if (e.type === "birth") return "Birth";
    if (e.type === "death") return "Death";
    var other = forId && e.ids.filter(function (i) { return i !== forId; })[0];
    return other ? "Marriage to " + shortName(people[other]) : "Marriage";
  }
  function eventDate(e) { return api.precisionDate(e.evt) || "Date unknown"; }

  /* =================================================================
     Pan / zoom, shared by the fan chart and the map
     view = { x, y, k }: screen = k * point + (x, y)
     ================================================================= */
  function panZoom(target, opts) {
    var v = { x: 0, y: 0, k: 1 }, raf = 0, frame = 0;
    var pts = {}, last = null, moved = false;

    // Never let the content be dragged completely out of sight.
    function commit() {
      window.cancelAnimationFrame(frame);
      frame = 0;
      var b = opts.bounds(), w = target.clientWidth, h = target.clientHeight, m = Math.min(w, h) / 4;
      v.x = Math.max(m - b.x1 * v.k, Math.min(w - m - b.x0 * v.k, v.x));
      v.y = Math.max(m - b.y1 * v.k, Math.min(h - m - b.y0 * v.k, v.y));
      opts.onChange(v);
    }
    // Two fingers report separately and often: draw once per frame, not per report.
    function commitSoon() { if (!frame) frame = window.requestAnimationFrame(commit); }
    function clampK(k) { return Math.max(opts.min(), Math.min(opts.max, k)); }
    function stop() {
      window.cancelAnimationFrame(raf);
      if (frame) commit();
    }
    function zoomAt(cx, cy, k) {
      k = clampK(k);
      v.x = cx - (cx - v.x) * (k / v.k);
      v.y = cy - (cy - v.y) * (k / v.k);
      v.k = k;
      commitSoon();
    }
    function animateTo(to) {
      stop();
      to.k = clampK(to.k);
      if (api.prefersReducedMotion()) { v = to; commit(); return; }
      // Interpolate the point at the centre of the screen so that combined
      // zooms and pans travel in a straight line.
      var w = target.clientWidth / 2, h = target.clientHeight / 2;
      var a = { x: (w - v.x) / v.k, y: (h - v.y) / v.k, k: v.k };
      var b = { x: (w - to.x) / to.k, y: (h - to.y) / to.k, k: to.k };
      var t0 = null;
      raf = window.requestAnimationFrame(function step(t) {
        if (t0 == null) t0 = t;
        var p = Math.min(1, (t - t0) / 520), s = 1 - Math.pow(1 - p, 3);
        var k = a.k * Math.pow(b.k / a.k, s);
        var f = Math.abs(b.k - a.k) < 1e-6 * a.k ? s : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k);
        v = { k: k, x: w - (a.x + (b.x - a.x) * f) * k, y: h - (a.y + (b.y - a.y) * f) * k };
        commit();
        if (p < 1) raf = window.requestAnimationFrame(step);
      });
    }
    function local(e) {
      var r = target.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function gesture() {
      var ids = Object.keys(pts);
      if (!ids.length) return null;
      var a = pts[ids[0]];
      if (ids.length === 1) return { x: a.x, y: a.y, d: 0 };
      var b = pts[ids[1]];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    }

    target.addEventListener("wheel", function (e) {
      e.preventDefault();
      stop();
      var p = local(e);
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(p.x, p.y, v.k * Math.exp(-Math.max(-120, Math.min(120, dy)) * (e.ctrlKey ? 0.01 : 0.0022)));
    }, { passive: false });
    function capture(id) { try { target.setPointerCapture(+id); } catch (err) {} }
    target.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      stop();
      // The first finger of a new touch: forget any whose lift was never reported.
      if (e.isPrimary) { pts = {}; target.classList.remove("is-dragging"); }
      if (!Object.keys(pts).length) moved = false;
      pts[e.pointerId] = local(e);
      last = gesture();
      if (moved) capture(e.pointerId);
    });
    // Safari's own page zoom, unless the page is already zoomed and needs a way out.
    target.addEventListener("gesturestart", function (e) { if (!magnified()) e.preventDefault(); });
    target.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      var before = pts[e.pointerId], now = local(e);
      if (!moved && Object.keys(pts).length === 1 && Math.hypot(now.x - before.x, now.y - before.y) < 5) return;
      if (!moved) {
        moved = true;
        // Capture only once it is a drag, so plain clicks still reach people.
        Object.keys(pts).forEach(capture);
        target.classList.add("is-dragging");
      }
      pts[e.pointerId] = now;
      var g = gesture();
      v.x += g.x - last.x;
      v.y += g.y - last.y;
      if (g.d && last.d) zoomAt(g.x, g.y, v.k * g.d / last.d);
      else commitSoon();
      last = g;
    });
    function end(e) {
      if (!pts[e.pointerId]) return;
      delete pts[e.pointerId];
      last = gesture();
      if (!last) target.classList.remove("is-dragging");
    }
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
    target.addEventListener("pointerleave", function (e) { if (!moved) end(e); });
    // Swallow the click that ends a drag.
    target.addEventListener("click", function (e) {
      if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; }
    }, true);

    return {
      get: function () { return v; },
      set: function (n) { stop(); v = { x: n.x, y: n.y, k: clampK(n.k) }; commit(); },
      to: animateTo,
      by: function (f) {
        var w = target.clientWidth / 2, h = target.clientHeight / 2, k = clampK(v.k * f);
        animateTo({ k: k, x: w - (w - v.x) * (k / v.k), y: h - (h - v.y) * (k / v.k) });
      },
      stop: stop
    };
  }

  function magnified() { return !!window.visualViewport && window.visualViewport.scale > 1.01; }

  // Part of the stage not covered by the open side panel or the control bars.
  function freeArea() {
    var w = ui.stage.clientWidth, h = ui.stage.clientHeight;
    var wide = w > 760, top = wide ? 64 : 112;
    return { x: 0, y: top, w: panel && wide ? w - 440 : w, h: (panel && !wide ? h * 0.42 : h - (w > 1110 ? 76 : 124)) - top };
  }

  /* =================================================================
     Fan chart
     ================================================================= */
  var fan = null;
  var ROOT_R = 92, SPREAD = 210;             // degrees covered by the fan
  // Two layouts: known people only, or every place in the pedigree at an equal
  // size with missing people left blank.
  var blanks = false;
  function ringOuter(g) { return g === 0 ? ROOT_R : ROOT_R + Math.min(g, 2) * 74 + Math.max(0, g - 2) * 128; }
  function polar(r, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  }
  function wedge(r0, r1, a0, a1) {
    var p = [polar(r0, a0), polar(r1, a0), polar(r1, a1), polar(r0, a1)].map(function (q) {
      return q[0].toFixed(2) + " " + q[1].toFixed(2);
    });
    var big = a1 - a0 > 180 ? 1 : 0;
    return "M" + p[0] + "L" + p[1] + "A" + r1 + " " + r1 + " 0 " + big + " 1 " + p[2] +
      "L" + p[3] + "A" + r0 + " " + r0 + " 0 " + big + " 0 " + p[0] + "Z";
  }

  // Build a pedigree of path nodes. The same person may appear in several.
  function pedigree(maxGen) {
    var count = 0, deepest = 0;
    function node(id, gen, branch, line) {
      if (line.indexOf(id) !== -1 || ++count > 6000) return null;
      deepest = Math.max(deepest, gen);
      var n = { id: id, gen: gen, branch: branch, kids: [], leaves: 1 };
      if (gen < maxGen) {
        parentSlots(people[id]).forEach(function (pid, k) {
          if (!pid) return;
          var b = gen === 0 ? k * 2 : gen === 1 ? branch + k : branch;
          var c = node(pid, gen + 1, b, line.concat(id));
          if (c) { c.child = n; c.side = k; n.kids.push(c); }
        });
        if (n.kids.length) n.leaves = n.kids.reduce(function (s, c) { return s + c.leaves; }, 0);
      }
      return n;
    }
    var top = node(DATA.root, 0, -1, []);
    top.deepest = deepest;
    top.base = 0;
    if (blanks) {
      // With one grandparent's line chosen, the grid starts at that grandparent:
      // the other lines are hidden, not missing.
      for (var t = top; line && t; t = t.kids.length === 1 ? t.kids[0] : null) if (t.id === line) { top.base = t.gen; break; }
      (function place(n, a0, a1) {
        n.a0 = a0; n.a1 = a1;
        var mid = (a0 + a1) / 2;
        n.kids.forEach(function (c) {
          if (n.gen < top.base) place(c, a0, a1);
          else place(c, c.side ? mid : a0, c.side ? a1 : mid);
        });
      })(top, -SPREAD / 2, SPREAD / 2);
      return top;
    }
    // Angle follows how much is known: a line with more branches gets more
    // room, so names stay readable even when some lines run very deep.
    (function spread(n, a0, a1) {
      n.a0 = a0; n.a1 = a1;
      if (n.kids.length === 1) spread(n.kids[0], a0, a1);
      if (n.kids.length === 2) {
        var share = n.kids[0].leaves / n.leaves, floor = n.gen < 2 ? 0.28 : 0;
        share = Math.max(floor, Math.min(1 - floor, share));
        var mid = a0 + (a1 - a0) * share;
        spread(n.kids[0], a0, mid);
        spread(n.kids[1], mid, a1);
      }
    })(top, -SPREAD / 2, SPREAD / 2);
    return top;
  }
  function maxGeneration() { return pedigree(99).deepest; }

  function buildFan() {
    var host = el("div", "m-canvas");
    var s = svg("svg", { role: "group", "aria-label": "Fan chart of ancestors. Drag to move, scroll or pinch to zoom, arrow keys to move between people." }, "m-fan");
    var g = svg("g");
    s.appendChild(g);
    host.appendChild(s);
    var tip = el("div", "m-tip");
    tip.hidden = true;
    host.appendChild(tip);
    ui.stage.appendChild(host);

    fan = { host: host, svg: s, g: g, tip: tip, gens: 99, segs: {}, nodes: [], bounds: null };
    fan.limits = {
      min: function () { return fitView().k * 0.6; },
      max: 6,
      bounds: function () { return fan.bounds; },
      onChange: function (v) {
        g.setAttribute("transform", "translate(" + v.x + " " + v.y + ") scale(" + v.k + ")");
        s.classList.toggle("is-far", v.k < 0.3);
        fan.tip.hidden = true;
        showZoom(v.k);
        thinRings(v.k);
      }
    };
    fan.pz = panZoom(host, fan.limits);
    setGenerations(openingGenerations());

    host.addEventListener("pointermove", function (e) {
      var seg = e.target.closest && e.target.closest(".m-seg");
      if (!seg || e.pointerType === "touch" || host.classList.contains("is-dragging")) { tip.hidden = true; return; }
      var r = host.getBoundingClientRect(), p = people[seg.getAttribute("data-id")];
      tip.textContent = api.fullName(p);
      tip.hidden = false;
      tip.style.transform = "translate(" + (e.clientX - r.left) + "px," + (e.clientY - r.top - 16) + "px) translate(-50%,-100%)";
    });
    host.addEventListener("pointerleave", function () { tip.hidden = true; });
    s.addEventListener("click", function (e) {
      var seg = e.target.closest(".m-seg");
      if (seg) openPerson(seg.getAttribute("data-id"));
    });
    s.addEventListener("keydown", fanKeys);
  }

  function drawFan() {
    var top = pedigree(fan.gens), g = fan.g;
    g.textContent = "";
    fan.segs = {}; fan.nodes = []; fan.top = top; fan.rings = []; fan.smallest = 14;
    var defs = svg("defs"), b = { x0: -ROOT_R, x1: ROOT_R, y0: -ROOT_R, y1: ROOT_R };
    g.appendChild(defs);
    function reach(gen, a0, a1, steps) {
      for (var i = 0; i <= steps; i++) {
        var q = polar(ringOuter(gen), a0 + (a1 - a0) * i / steps);
        b.x0 = Math.min(b.x0, q[0]); b.x1 = Math.max(b.x1, q[0]);
        b.y0 = Math.min(b.y0, q[1]); b.y1 = Math.max(b.y1, q[1]);
      }
    }
    if (blanks) {
      for (var r = top.base + 1; r <= top.deepest; r++) drawBlanks(r, Math.pow(2, r - top.base), g);
      if (top.deepest) reach(top.deepest, -SPREAD / 2, SPREAD / 2, 14);
    }
    (function draw(n) {
      drawSegment(n, g, defs);
      fan.nodes.push(n);
      (fan.segs[n.id] || (fan.segs[n.id] = [])).push(n);
      if (n.gen) reach(n.gen, n.a0, n.a1, 8);
      n.kids.forEach(draw);
    })(top);
    fan.bounds = b;
    // Equal places get very narrow far out, so allow enough zoom to read them.
    fan.limits.max = blanks ? Math.max(6, 14 / fan.smallest) : 6;
    top.el.setAttribute("tabindex", "0");
    highlight();
  }

  // One generation of equal, empty places. Known people are drawn on top.
  function drawBlanks(gen, places, g) {
    var r0 = ringOuter(gen - 1), r1 = ringOuter(gen), step = SPREAD / places;
    var arc = step * Math.PI / 180 * (r0 + r1) / 2, ring = svg("g", { "aria-hidden": "true" }, "m-blank");
    ring.style.setProperty("--gap", Math.min(1.2, arc * 0.12).toFixed(3));
    ring.appendChild(svg("path", { d: wedge(r0, r1, -SPREAD / 2, SPREAD / 2) }));
    // Dividers go in short runs so the browser can skip those off screen.
    for (var i = 1; i < places; i += 64) {
      var d = "";
      for (var j = i; j < Math.min(places, i + 64); j++) {
        var a = -SPREAD / 2 + step * j;
        d += "M" + polar(r0, a).map(fixed) + "L" + polar(r1, a).map(fixed);
      }
      ring.appendChild(svg("path", { d: d }, "m-divide"));
    }
    g.appendChild(ring);
    fan.rings.push({ gen: gen, arc: arc, el: ring, thin: null });
  }
  function fixed(x) { return x.toFixed(3); }
  // Places too narrow to tell apart on screen lose their dividers, and the
  // people in them become fine lines that stay visible.
  function thinRings(k) {
    fan.rings.forEach(function (ring) {
      var thin = ring.arc * k < 3;
      if (thin === ring.thin) return;
      ring.thin = thin;
      ring.el.classList.toggle("is-thin", thin);
      fan.nodes.forEach(function (n) { if (n.gen === ring.gen) n.el.classList.toggle("is-thin", thin); });
    });
  }
  // How far to zoom in for one person: at least `k`, and enough to read them.
  function readable(n, k) { return blanks && n.size ? Math.max(k, 13 / n.size) : k; }

  function drawSegment(n, g, defs) {
    var p = people[n.id];
    var seg = svg("g", {
      "data-id": n.id, role: "button", tabindex: "-1",
      "aria-label": api.fullName(p) + ", " + (p.relation || "") + ", " + api.lifespanText(p)
    }, "m-seg" + (n.branch >= 0 ? " m-b" + n.branch : " is-root") + (gradeOf(p) === "lead" ? " is-uncertain" : ""));
    n.el = seg;
    g.appendChild(seg);

    if (n.gen === 0) {
      seg.appendChild(svg("circle", { r: ROOT_R - 4 }, "m-disc"));
      text(seg, initials(p), "m-t-initials", "translate(0 -4)", 40);
      text(seg, shortName(p), "m-t-name", "translate(0 34)", fitFont(shortName(p), ROOT_R * 1.6, 15));
      return;
    }

    var r0 = ringOuter(n.gen - 1), r1 = ringOuter(n.gen), mid = (n.a0 + n.a1) / 2;
    var path = svg("path", { d: wedge(r0, r1, n.a0, n.a1) }, "m-wedge");
    // Fade gently with distance so the near generations anchor the chart.
    path.style.fillOpacity = Math.max(0.42, 1 - (n.gen - 1) * 0.06);
    seg.appendChild(path);

    var arc = (n.a1 - n.a0) * Math.PI / 180 * (r0 + r1) / 2;
    if (blanks) path.style.setProperty("--gap", Math.min(1.2, arc * 0.12).toFixed(3));
    if (n.gen <= 2) {
      var first = (p.name && p.name.first) || shortName(p);
      var size = fitFont(first, arc - 16, 25), r = (r0 + r1) / 2 - size * 0.3, id = "m-arc-" + fan.nodes.length;
      var a = polar(r, n.a0), z = polar(r, n.a1);
      defs.appendChild(svg("path", { id: id, d: "M" + a.join(" ") + "A" + r + " " + r + " 0 " + (n.a1 - n.a0 > 180 ? 1 : 0) + " 1 " + z.join(" ") }));
      var t = svg("text", { "font-size": size }, "m-t-name"), tp = svg("textPath", { href: "#" + id, startOffset: "50%" });
      tp.textContent = first;
      t.appendChild(tp);
      seg.appendChild(t);
      return;
    }
    var c = polar((r0 + r1) / 2, mid), rot = mid < 0 ? mid + 90 : mid - 90, name = (api.crossedOcean(p) ? "⚓\uFE0E " : "") + shortName(p);
    var place = "translate(" + c[0].toFixed(2) + " " + c[1].toFixed(2) + ") rotate(" + rot.toFixed(2) + ")";
    var fs = Math.min(fitFont(name, r1 - r0 - 12, 15), arc * 0.62);
    var two = arc > fs * 2.5;
    n.size = fs;
    fan.smallest = Math.min(fan.smallest, fs);
    text(seg, name, "m-t-name", place + (two ? " translate(0 " + (-fs * 0.42) + ")" : ""), fs);
    if (two) text(seg, lifespan(p), "m-t-dates", place + " translate(0 " + (fs * 0.72) + ")", Math.min(9.5, fs * 0.72));
  }
  function text(parent, str, cls, transform, size) {
    // Browsers handle type below one unit badly, so draw it large and shrink it.
    if (size < 1) { transform += " scale(0.05)"; size *= 20; }
    var t = svg("text", { transform: transform, "font-size": size.toFixed(2) }, cls);
    t.textContent = str;
    parent.appendChild(t);
  }
  function fitFont(str, width, max) { return Math.max(1, Math.min(max, width / (Math.max(1, str.length) * 0.5))); }

  function fitView() {
    var a = freeArea(), b = fan.bounds;
    var k = Math.min((a.w - 48) / (b.x1 - b.x0), (a.h - 16) / (b.y1 - b.y0), 1.6);
    k = Math.max(k, 0.02);
    return { k: k, x: a.x + a.w / 2 - k * (b.x0 + b.x1) / 2, y: a.y + a.h / 2 - k * (b.y0 + b.y1) / 2 };
  }
  function highlight() {
    if (!fan) return;
    var id = panel && panel.type === "person" ? panel.id : null;
    fan.nodes.forEach(function (n) { n.el.classList.toggle("is-active", n.id === id); });
  }
  function centerOnPerson(id) {
    var n = fan.segs[id] && fan.segs[id][0];
    if (!n && ancestors[id]) { setGenerations(99); n = fan.segs[id] && fan.segs[id][0]; }
    if (!n) return;
    var c = n.gen ? polar((ringOuter(n.gen - 1) + ringOuter(n.gen)) / 2, (n.a0 + n.a1) / 2) : [0, 0];
    var a = freeArea(), k = readable(n, Math.min(2, Math.max(fan.pz.get().k, n.gen > 2 ? 1.35 : 0.9)));
    fan.pz.to({ k: k, x: a.x + a.w / 2 - c[0] * k, y: a.y + a.h / 2 - c[1] * k });
  }
  function setGenerations(n) {
    fan.gens = n;
    if (ui.gens) ui.gens.value = String(n);
    drawFan();
  }
  function showBlanks(on) {
    blanks = on;
    remember(BLANKS_STORE, on ? "1" : "");
    Array.prototype.forEach.call(ui.layout.children, function (b, i) { b.setAttribute("aria-pressed", !!i === on ? "true" : "false"); });
    setGenerations(openingGenerations());
    fan.pz.set(fitView());
  }
  // Equal places get tiny far out, so that layout opens on eight generations.
  function openingGenerations() { return blanks && maxGeneration() > 7 ? 7 : 99; }
  // Up = older generation, down = towards the root, left/right = same ring.
  function fanKeys(e) {
    var seg = e.target.closest(".m-seg");
    if (!seg) return;
    var cur = fan.nodes.filter(function (n) { return n.el === seg; })[0], next = null;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPerson(cur.id); return; }
    if (e.key === "ArrowUp") next = cur.kids[0];
    else if (e.key === "ArrowDown") next = cur.child;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      var ring = fan.nodes.filter(function (n) { return n.gen === cur.gen; });
      next = ring[ring.indexOf(cur) + (e.key === "ArrowRight" ? 1 : -1)];
    } else return;
    e.preventDefault();
    if (!next) return;
    seg.setAttribute("tabindex", "-1");
    next.el.setAttribute("tabindex", "0");
    next.el.focus({ preventScroll: true });
    var c = next.gen ? polar((ringOuter(next.gen - 1) + ringOuter(next.gen)) / 2, (next.a0 + next.a1) / 2) : [0, 0];
    var a = freeArea(), k = readable(next, Math.max(fan.pz.get().k, 0.8));
    fan.pz.to({ k: k, x: a.x + a.w / 2 - c[0] * k, y: a.y + a.h / 2 - c[1] * k });
  }

  /* =================================================================
     Timeline
     ================================================================= */
  var timelineMode = "stories";
  function buildTimeline() {
    var page = el("div", "m-page m-timeline");
    var list = el("ol", "m-tl");
    var lastYear = null;
    function row(year, body) {
      var li = el("li", "m-tl-row");
      var label = year == null ? "Undated" : String(year);
      li.appendChild(el("span", "m-tl-year", label === lastYear ? "" : label));
      lastYear = label;
      li.appendChild(body);
      list.appendChild(li);
    }
    if (timelineMode === "stories") {
      Object.keys(people).map(function (id) { return people[id]; })
        .filter(function (p) { return p.story; })
        .sort(function (a, b) { return (birthYear(a) || 9999) - (birthYear(b) || 9999); })
        .forEach(function (p) {
          var body = el("article", "m-tl-story");
          var title = el("h2");
          title.appendChild(btn("m-title", api.fullName(p), function () { openPerson(p.id); }));
          body.appendChild(title);
          body.appendChild(el("p", "m-tl-sub", [p.relation, lifespan(p)].filter(Boolean).join(" · ")));
          body.appendChild(el("p", null, p.story));
          row(birthYear(p), body);
        });
    } else {
      events.forEach(function (e) {
        var body = el("div", "m-tl-event");
        var verb = { birth: " was born", death: " died", marriage: e.ids.length > 1 ? " married" : " was married" }[e.type];
        var title = el("h2");
        e.ids.forEach(function (i, n) {
          if (n) title.appendChild(document.createTextNode(" and "));
          title.appendChild(btn("m-title", shortName(people[i]), function () { openPerson(i); }));
        });
        title.appendChild(document.createTextNode(verb));
        body.appendChild(title);
        var meta = el("p", "m-tl-sub", eventDate(e) + (e.place ? " · " : ""));
        if (e.place) meta.appendChild(placeLink(e.place));
        body.appendChild(meta);
        row(e.year, body);
      });
    }
    if (!list.children.length) {
      page.appendChild(el("p", "m-empty", timelineMode === "stories" ? "No stories have been written yet." : "No dated events yet."));
    }
    page.appendChild(list);
    ui.stage.appendChild(page);
  }
  function placeLink(place) {
    return btn("m-link", place, function () { openPlaceByName(place); }, "Show " + place + " on the map");
  }

  /* =================================================================
     Places
     ================================================================= */
  var map = null, geoReady = null, places = null;

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = function () { s.remove(); fail(new Error("Could not load " + src)); };
      document.head.appendChild(s);
    });
  }
  // The map data is large, so it is fetched only when Places is first opened.
  function loadGeo() {
    if (!geoReady) {
      var v = root.getAttribute("data-version");
      geoReady = Promise.all([loadScript("js/geo.js?v=" + v), loadScript("js/geo-lookup.js?v=" + v)])
        .catch(function (e) { geoReady = null; throw e; });
    }
    return geoReady;
  }

  function resolvePlaces() {
    if (places) return places;
    var byKey = {}, missing = {};
    events.forEach(function (e) {
      if (!e.place) return;
      // The dataset may pin a place exactly: places: { "Name": [lat, lon] }.
      var fixed = DATA.places && DATA.places[e.place];
      var hit = fixed ? { lat: fixed[0], lon: fixed[1], approx: false, level: "town" }
        : window.FamilyGeoLookup.lookup(window.FAMILY_GEO, e.place);
      if (!hit) { (missing[e.place] || (missing[e.place] = [])).push(e); return; }
      var key = hit.lat.toFixed(2) + "," + hit.lon.toFixed(2);
      var p = byKey[key] || (byKey[key] = { key: key, names: {}, events: [], approx: hit.approx, pt: mercator(hit.lat, hit.lon) });
      p.names[e.place] = (p.names[e.place] || 0) + 1;
      p.events.push(e);
    });
    places = {
      list: Object.keys(byKey).map(function (k) {
        var p = byKey[k];
        p.name = Object.keys(p.names).sort(function (a, b) { return p.names[b] - p.names[a]; })[0];
        return p;
      }),
      missing: missing
    };
    return places;
  }
  function mercator(lat, lon) {
    var s = Math.sin(lat * Math.PI / 180), W = window.FAMILY_GEO.world;
    return [(lon + 180) / 360 * W, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * W];
  }

  function buildPlaces() {
    var host = el("div", "m-canvas m-map");
    var note = el("p", "m-empty", "Loading the map…");
    note.setAttribute("role", "status");
    host.appendChild(note);
    ui.stage.appendChild(host);
    var wantedPlace = pendingPlace;
    pendingPlace = null;
    return loadGeo().then(function () {
      if (!DATA || view !== "places" || !host.isConnected) return;
      note.remove();
      startMap(host);
      if (wantedPlace) focusPlace(wantedPlace);
    }).catch(function (e) {
      if (host.isConnected) note.textContent = "The map could not be loaded. Check your connection and open Places again.";
      if (window.console) window.console.error(e);
    });
  }

  function startMap(host) {
    var canvas = el("canvas");
    canvas.setAttribute("aria-hidden", "true");
    var layer = el("div", "m-markers");
    host.appendChild(canvas);
    host.appendChild(layer);
    host.appendChild(el("p", "m-credit", "Natural Earth · GeoNames"));
    var m = window.FAMILY_GEO.map;
    map = { host: host, canvas: canvas, ctx: canvas.getContext("2d"), layer: layer, marks: {}, century: "", paths: {} };
    Object.keys(m).forEach(function (k) { map.paths[k] = new Path2D(m[k]); });
    resolvePlaces();

    map.pz = panZoom(host, {
      min: function () { return Math.max(host.clientWidth, 320) / 72000; },
      max: 6,
      bounds: function () { return { x0: 0, x1: 72000, y0: 8000, y1: 60000 }; },
      onChange: paintMap
    });
    fillCenturies();
    var missing = Object.keys(places.missing).length;
    ui.missing.hidden = !missing;
    ui.missing.textContent = missing + " not on map";
    map.pz.set(mapFit());
  }
  function visiblePlaces() {
    return places.list.map(function (p) {
      var ev = map.century ? p.events.filter(function (e) { return e.year != null && Math.floor(e.year / 100) === +map.century; }) : p.events;
      return { place: p, events: ev };
    }).filter(function (x) { return x.events.length; });
  }
  function mapFit(list) {
    list = list || visiblePlaces().map(function (v) { return v.place; });
    var a = freeArea(), b = [Infinity, Infinity, -Infinity, -Infinity];
    if (!list.length) list = [{ pt: mercator(41, -74) }];
    list.forEach(function (p) {
      b[0] = Math.min(b[0], p.pt[0]); b[1] = Math.min(b[1], p.pt[1]);
      b[2] = Math.max(b[2], p.pt[0]); b[3] = Math.max(b[3], p.pt[1]);
    });
    var k = Math.min((a.w - 140) / Math.max(150, b[2] - b[0]), (a.h - 100) / Math.max(150, b[3] - b[1]));
    k = Math.max(k, Math.max(ui.stage.clientWidth, 320) / 72000);
    return { k: k, x: a.x + a.w / 2 - k * (b[0] + b[2]) / 2, y: a.y + a.h / 2 - k * (b[1] + b[3]) / 2 };
  }

  function paintMap() {
    if (!map) return;
    var v = map.pz.get(), c = map.canvas, ctx = map.ctx, css = window.getComputedStyle(root);
    var dpr = Math.min(2, window.devicePixelRatio || 1), w = map.host.clientWidth, h = map.host.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    function color(n) { return css.getPropertyValue(n).trim(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color("--m-water");
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * v.x, dpr * v.y);
    ctx.lineJoin = "round";
    ctx.fillStyle = color("--m-land");
    ctx.fill(map.paths.land, "evenodd");
    ctx.strokeStyle = color("--m-water");
    ctx.lineWidth = 1.1 / v.k;
    if (v.k > 0.04) ctx.stroke(map.paths.rivers);
    ctx.fillStyle = color("--m-water");
    ctx.fill(map.paths.lakes, "evenodd");
    ctx.strokeStyle = color("--m-border");
    ctx.lineWidth = 0.8 / v.k;
    ctx.stroke(map.paths.states);
    ctx.lineWidth = 1.3 / v.k;
    ctx.stroke(map.paths.countries);
    placeMarkers(v, w, h);
    showZoom(v.k / mapFit().k);
  }

  // Merge markers that would overlap at this zoom; busiest place names the group.
  function placeMarkers(v, w, h) {
    var groups = [];
    visiblePlaces().sort(function (a, b) { return b.events.length - a.events.length; }).forEach(function (x) {
      var sx = x.place.pt[0] * v.k + v.x, sy = x.place.pt[1] * v.k + v.y;
      var near = groups.filter(function (g) { return Math.hypot(g.x - sx, g.y - sy) < 34; })[0];
      if (near) { near.items.push(x); near.count += x.events.length; }
      else groups.push({ x: sx, y: sy, items: [x], count: x.events.length });
    });
    // Markers are moved and hidden but never removed: a phone loses track of a
    // finger when the thing it touched disappears.
    Object.keys(map.marks).forEach(function (k) { map.marks[k].spare = true; });
    var labels = [];
    groups.forEach(function (g) {
      if (g.x < -40 || g.y < -40 || g.x > w + 40 || g.y > h + 40) return;
      var p = g.items[0].place, active = panel && panel.type === "place" && g.items.some(function (x) { return x.place.key === panel.id; });
      var mark = map.marks[p.key] || (map.marks[p.key] = newMark()), b = mark.el;
      mark.group = g; mark.spare = false;
      b.className = "m-marker" + (active ? " is-active" : "") + (p.approx && g.items.length === 1 ? " is-approx" : "");
      b.setAttribute("aria-label", p.name + (g.items.length > 1 ? " and " + plural(g.items.length - 1, "nearby place") : "") + ", " + plural(g.count, "event"));
      b.style.transform = "translate(" + g.x + "px," + g.y + "px)";
      var size = Math.round(Math.min(38, 17 + Math.sqrt(g.count) * 2.6));
      mark.dot.textContent = g.count > 1 ? String(g.count) : "";
      mark.dot.style.width = mark.dot.style.height = (g.count > 1 ? size : 10) + "px";
      // Skip labels that would collide with one already shown.
      var name = p.name.split(",")[0], half = name.length * 3.1 + 4, ly = g.y + size / 2 + 10;
      var clash = groups.some(function (o) { return o !== g && Math.abs(o.x - g.x) < half + 14 && Math.abs(o.y - ly) < 20; }) || labels.some(function (l) { return Math.abs(l.x - g.x) < l.half + half && Math.abs(l.y - ly) < 13; });
      if (!clash) labels.push({ x: g.x, y: ly, half: half });
      mark.label.textContent = name;
      mark.label.hidden = clash;
    });
    Object.keys(map.marks).forEach(function (k) { map.marks[k].el.hidden = map.marks[k].spare; });
  }
  function newMark() {
    var mark = { dot: el("span", "m-dot"), label: el("span", "m-marker-label") };
    mark.el = btn("m-marker", null, function () { openGroup(mark.group); });
    mark.el.appendChild(mark.dot);
    mark.el.appendChild(mark.label);
    map.layer.appendChild(mark.el);
    return mark;
  }
  function openGroup(g) {
    if (g.items.length > 1 && map.pz.get().k < 5) {
      var before = map.pz.get().k, to = mapFit(g.items.map(function (x) { return x.place; }));
      to.k = Math.min(6, to.k);
      if (to.k > before * 1.15) { closePanel(); map.pz.to(mapFit(g.items.map(function (x) { return x.place; }))); return; }
    }
    openPanel("place", g.items[0].place.key);
  }
  var pendingPlace = null;
  function openPlaceByName(name) {
    if (view === "places" && map) focusPlace(name);
    else { pendingPlace = name; setView("places"); }
  }
  function focusPlace(name) {
    var p = places.list.filter(function (x) { return x.names[name]; })[0];
    if (!p) { openPanel("missing", "missing"); return; }
    if (map.century) { map.century = ""; ui.century.value = ""; }
    openPanel("place", p.key);
    var a = freeArea(), k = Math.max(map.pz.get().k, 0.6);
    map.pz.to({ k: k, x: a.x + a.w / 2 - p.pt[0] * k, y: a.y + a.h / 2 - p.pt[1] * k });
  }
  function fillCenturies() {
    var seen = {};
    events.forEach(function (e) { if (e.year != null && e.place) seen[Math.floor(e.year / 100)] = 1; });
    ui.century.textContent = "";
    [["", "All years"]].concat(Object.keys(seen).sort().map(function (c) { return [c, c + "00s"]; })).forEach(function (o) {
      var opt = el("option", null, o[1]);
      opt.value = o[0];
      ui.century.appendChild(opt);
    });
  }

  /* =================================================================
     Summary — a readable document assembled from the recorded facts
     ================================================================= */
  function buildSummary() {
    var page = el("div", "m-page m-summary");
    var doc = el("article", "m-doc");
    var rail = el("nav", "m-rail");
    rail.setAttribute("aria-label", "Chapters");
    var title = line ? possessive(birthName(people[line])) + " Line" : DATA.root !== home ? possessive(shortName(people[DATA.root])) + " Family" : (DATA.meta && DATA.meta.title) || "The Family";
    doc.appendChild(el("h1", null, title));
    if (DATA.meta && DATA.meta.subtitle) doc.appendChild(el("p", "m-doc-sub", DATA.meta.subtitle));

    var direct = Object.keys(ancestors), years = events.map(function (e) { return e.year; }).filter(function (y) { return y != null; });
    var gens = maxGeneration(), intro = (line ? "This line holds " : "This archive holds ") + plural(Object.keys(people).length, "person", "people") + " across " +
      plural(gens + 1, "generation") + ", " + (direct.length - 1).toLocaleString() + " of them direct ancestors of " + shortName(people[DATA.root]) + ".";
    if (years.length) intro += " The earliest recorded date is " + Math.min.apply(null, years) + ".";
    doc.appendChild(el("p", "m-lede", intro));

    var used = {}, n = 0;
    function chapter(heading, ids) {
      ids = ids.filter(function (id) { return !used[id]; });
      if (!ids.length) return;
      ids.forEach(function (id) { used[id] = 1; });
      n++;
      ids.sort(function (a, b) { return (birthYear(people[a]) || 0) - (birthYear(people[b]) || 0) || (people[b].generation || 0) - (people[a].generation || 0); });
      var ys = ids.map(function (id) { return birthYear(people[id]); }).filter(Boolean);
      var sec = el("section", "m-chapter");
      sec.id = "m-chapter-" + n;
      sec.appendChild(el("p", "m-kicker", "Chapter " + n + (ys.length ? " · from " + Math.min.apply(null, ys) : "")));
      sec.appendChild(el("h2", null, heading));
      var brief = [];
      ids.forEach(function (id) {
        var p = people[id];
        if (!p.story) { brief.push(p); return; }
        var h = el("h3");
        h.appendChild(btn("m-name", api.fullName(p), function () { openPerson(id); }));
        sec.appendChild(h);
        sec.appendChild(el("p", "m-doc-meta", [p.relation, lifespan(p)].filter(Boolean).join(" · ")));
        var facts = factSentence(p);
        if (facts) sec.appendChild(el("p", null, facts));
        sec.appendChild(el("p", null, p.story));
      });
      if (brief.length) {
        if (brief.length < ids.length) sec.appendChild(el("h3", "m-also", "Also in this line"));
        var ul = el("ul", "m-brief");
        brief.forEach(function (p) {
          var li = el("li");
          li.appendChild(btn("m-name", api.fullName(p), function () { openPerson(p.id); }));
          li.appendChild(document.createTextNode(", " + [p.relation, lifespan(p)].filter(Boolean).join(", ")));
          ul.appendChild(li);
        });
        sec.appendChild(ul);
      }
      doc.appendChild(sec);
      var tick = btn("m-tick", null, function () {
        sec.scrollIntoView({ behavior: api.prefersReducedMotion() ? "auto" : "smooth", block: "start" });
      }, heading);
      tick.appendChild(el("span", null, heading));
      rail.appendChild(tick);
    }

    var rootP = people[DATA.root], parents = parentSlots(rootP).filter(Boolean), near = [DATA.root].concat(parents);
    parents.forEach(function (pid) {
      var grand = parentSlots(people[pid]).filter(Boolean);
      grand.forEach(function (gid) {
        var members = Object.keys(ancestors).filter(function (id) {
          return near.indexOf(id) === -1 && branchOf[id] === branchOf[gid];
        });
        chapter("The " + (birthSurname(people[gid]) || shortName(people[gid])) + " line", members);
      });
    });
    chapter("Closer to home", near.slice());
    chapter("Brothers, sisters and cousins", Object.keys(people).filter(function (id) { return !ancestors[id]; }));

    if (DATA.meta && DATA.meta.disclaimer) doc.appendChild(el("p", "m-doc-foot", DATA.meta.disclaimer));
    page.appendChild(doc);
    page.appendChild(rail);
    ui.stage.appendChild(page);

    function track() {
      var secs = doc.querySelectorAll(".m-chapter"), cur = 0;
      Array.prototype.forEach.call(secs, function (s, i) { if (s.getBoundingClientRect().top < 200) cur = i; });
      Array.prototype.forEach.call(rail.children, function (t, i) { t.classList.toggle("is-current", i === cur); });
    }
    page.addEventListener("scroll", track, { passive: true });
    track();
  }
  function when(evt) {
    var d = api.precisionDate(evt);
    if (!d || d === "Unknown") return "";
    if (evt.precision === "circa") return " around " + d.replace(/^c\. /, "");
    if (evt.precision === "before" || evt.precision === "after") return " " + d;
    return (/^\d{1,2} /.test(d) ? " on " : " in ") + d;
  }
  function factSentence(p) {
    var bits = [], first = (p.name && p.name.first) || "They";
    function clause(verb, e) {
      if (!e) return;
      var t = when(e), pl = !e.place ? "" : /^(at|on|in|near|off|aboard|en route|probably|possibly)\b/i.test(e.place) ? " " + e.place : " in " + e.place;
      if (t || pl) bits.push(verb + t + pl);
    }
    clause("was born", p.birth);
    (p.spouses || []).forEach(function (sp) {
      if (exists(sp.personId)) clause("married " + shortName(people[sp.personId]), sp.marriage || {});
    });
    clause("died", p.death);
    if (!bits.length) return "";
    var end = bits.pop();
    return first + " " + (bits.length ? bits.join(", ") + (bits.length > 1 ? "," : "") + " and " : "") + end + ".";
  }

  /* =================================================================
     Research — how complete the tree is, and where to look next
     ================================================================= */
  var GRADES = {
    proven: ["Documented", "A record or a published scholarly genealogy states this family link."],
    probable: ["Probable", "Compiled genealogies agree on this family link, but no record stating it has been checked."],
    lead: ["Unproven lead", "Worth checking. Not yet supported by a record."]
  };
  function gradeOf(p) {
    if (p.evidence && GRADES[p.evidence.grade]) return p.evidence.grade;
    return p.uncertain === true ? "lead" : null;
  }
  var GEN_NAMES = ["You", "Parents", "Grandparents", "Great-grandparents"];
  function genName(g) {
    if (GEN_NAMES[g]) return GEN_NAMES[g];
    return ordinal(g - 2) + " great-grandparents";
  }
  function buildResearch() {
    var page = el("div", "m-page"), doc = el("div", "m-research");
    doc.appendChild(el("h1", null, "Research"));

    // Walk every pedigree slot so shared ancestors count once per path.
    // A single line is counted from its grandparent, two generations up.
    var filled = [], ends = {}, first = line ? 2 : 0, whole = line ? "this line" : "the family";
    (function walk(id, gen, path) {
      if (path.indexOf(id) !== -1) return;
      filled[gen] = (filled[gen] || 0) + 1;
      var ps = (people[id].parents || []).filter(exists).slice(0, 2);
      if (ps.length < 2) {
        var e = ends[id] || (ends[id] = { id: id, share: 0, missing: 2 - ps.length });
        e.share += Math.pow(0.5, gen - first) * (2 - ps.length) / 2;
      }
      ps.forEach(function (p) { walk(p, gen + 1, path.concat(id)); });
    })(line || DATA.root, first, []);

    var sec = el("section");
    sec.appendChild(el("h2", null, "How complete each generation is"));
    var table = el("ul", "m-cover");
    filled.slice(first + 1).forEach(function (n, i) {
      var g = first + 1 + i, of = Math.pow(2, i + 1), li = el("li"), bar = el("span", "m-cover-bar"), fill = el("span");
      fill.style.width = Math.max(0.5, n / of * 100) + "%";
      bar.appendChild(fill);
      li.appendChild(el("span", null, genName(g)));
      li.appendChild(bar);
      li.appendChild(el("span", "m-muted", n.toLocaleString() + " of " + of.toLocaleString()));
      table.appendChild(li);
    });
    sec.appendChild(table);
    doc.appendChild(sec);

    var list = Object.keys(ends).map(function (k) { return ends[k]; })
      .sort(function (a, b) { return b.share - a.share; });
    sec = el("section");
    sec.appendChild(el("h2", null, "Where the lines stop"));
    sec.appendChild(el("p", "m-muted", "Ancestors with a parent still missing, starting with those who account for the largest share of " + whole + "."));
    var shown = 12, ol = el("ol", "m-walls");
    function render() {
      ol.textContent = "";
      list.slice(0, shown).forEach(function (e) {
        var p = people[e.id], li = el("li"), pct = e.share * 100;
        li.appendChild(personRow(e.id));
        li.appendChild(el("p", "m-wall-note", (e.missing === 2 ? "Both parents unknown" : "One parent unknown") + " · " +
          (pct >= 0.1 ? pct.toFixed(1) : "under 0.1") + "% of " + whole));
        if ((p.uncertainties || []).length) {
          var d = el("details"), s = el("summary", null, plural(p.uncertainties.length, "open question"));
          d.appendChild(s);
          var ul = el("ul", "m-notes");
          p.uncertainties.forEach(function (u) { ul.appendChild(el("li", null, u)); });
          d.appendChild(ul);
          li.appendChild(d);
        }
        ol.appendChild(li);
      });
      more.hidden = shown >= list.length;
    }
    var more = btn("m-more", "Show all " + list.length, function () { shown = list.length; render(); });
    sec.appendChild(ol);
    sec.appendChild(more);
    doc.appendChild(sec);
    render();

    var graded = { proven: [], probable: [], lead: [] };
    Object.keys(ancestors).forEach(function (id) { var g = gradeOf(people[id]); if (g) graded[g].push(id); });
    ["lead", "probable"].forEach(function (g) {
      if (!graded[g].length) return;
      var s = el("section");
      s.appendChild(el("h2", null, g === "lead" ? "Unproven leads" : "Probable, not yet proven"));
      s.appendChild(el("p", "m-muted", GRADES[g][1]));
      graded[g].forEach(function (id) { s.appendChild(personRow(id)); });
      doc.appendChild(s);
    });
    page.appendChild(doc);
    ui.stage.appendChild(page);
  }

  /* =================================================================
     Side panel
     ================================================================= */
  var panelReturn = null, personTab = "story";

  function openPerson(id) {
    if (!exists(id)) return;
    if (!panel || panel.id !== id) personTab = "story";
    openPanel("person", id);
  }
  function openPanel(type, id) {
    if (!panel) panelReturn = document.activeElement;
    panel = { type: type, id: id };
    ui.panel.textContent = "";
    ui.panel.appendChild(btnIcon("close", "Close panel", closePanel, "m-round m-panel-close"));
    var body = el("div", "m-panel-body");
    ui.panel.appendChild(body);
    if (type === "person") personPanel(body, people[id]);
    else placePanel(body, type === "place" ? places.list.filter(function (p) { return p.key === id; })[0] : null);
    ui.panel.hidden = false;
    root.classList.add("has-panel");
    ui.panel.querySelector(".m-panel-close").focus({ preventScroll: true });
    highlight();
    if (map && view === "places") paintMap();
  }
  function closePanel() {
    if (!panel) return;
    panel = null;
    ui.panel.hidden = true;
    ui.panel.textContent = "";
    root.classList.remove("has-panel");
    highlight();
    if (map && view === "places") paintMap();
    if (panelReturn && panelReturn.isConnected && panelReturn.focus) panelReturn.focus({ preventScroll: true });
    panelReturn = null;
  }
  function btnIcon(name, label, fn, cls) {
    var b = btn(cls || "m-round", null, fn, label);
    b.title = label;
    b.appendChild(icon(name));
    return b;
  }

  function personPanel(body, p) {
    var head = el("header", "m-person-head");
    head.appendChild(avatar(p, "is-large"));
    var t = el("div");
    t.appendChild(el("h2", null, api.fullName(p)));
    var n = p.name || {}, aka = [n.maidenName && "née " + n.maidenName, n.nickname && "known as “" + n.nickname + "”"].filter(Boolean).join(", ");
    if (aka) t.appendChild(el("p", "m-muted", aka));
    t.appendChild(el("p", "m-muted", [p.relation, lifespan(p)].filter(Boolean).join(" · ")));
    var grade = gradeOf(p);
    if (grade) {
      var badge = el("p", "m-grade is-" + grade, GRADES[grade][0]);
      badge.title = GRADES[grade][1];
      t.appendChild(badge);
    }
    if (api.crossedOcean(p)) t.appendChild(el("p", "m-voyage", "⚓\uFE0E Crossed the ocean"));
    head.appendChild(t);
    body.appendChild(head);

    if (ancestors[p.id]) {
      var show = btn("m-primary", null, function () {
        if (view !== "tree") setView("tree", true);
        centerOnPerson(p.id);
      });
      show.appendChild(icon("tree"));
      show.appendChild(document.createTextNode("Show in tree"));
      body.appendChild(show);
    }

    var tabs = [["story", "Story"], ["family", "Family"], ["sources", "Sources"], ["notes", "Notes"]];
    var bar = el("div", "m-seg-bar"), content = el("div", "m-tab");
    bar.setAttribute("role", "tablist");
    content.setAttribute("role", "tabpanel");
    function select(key, focus) {
      personTab = key;
      Array.prototype.forEach.call(bar.children, function (b) {
        var on = b.getAttribute("data-tab") === key;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
        if (on) content.setAttribute("aria-label", b.textContent);
      });
      content.textContent = "";
      ({ story: storyTab, family: familyTab, sources: sourcesTab, notes: notesTab })[key](content, p, select);
    }
    tabs.forEach(function (d) {
      var b = btn(null, d[1], function () { select(d[0]); });
      b.setAttribute("role", "tab");
      b.setAttribute("data-tab", d[0]);
      bar.appendChild(b);
    });
    bar.addEventListener("keydown", function (e) {
      var i = tabs.map(function (d) { return d[0]; }).indexOf(personTab), step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length][0], true); }
    });
    body.appendChild(bar);
    body.appendChild(content);
    select(personTab);
  }

  function storyTab(c, p, select) {
    var paths = ancestors[p.id] && p.id !== DATA.root ? descentPaths(p.id) : [];
    if (paths.length) {
      var b = btn("m-path-link", null, function () { select("family", true); });
      b.appendChild(icon("path"));
      var rf = (people[DATA.root].name || {}).first || "the root person";
      b.appendChild(el("span", null, plural(paths.length, "family path") + " to " + rf));
      b.appendChild(icon("right"));
      c.appendChild(b);
    }
    c.appendChild(el("p", p.story ? "m-story" : "m-muted", p.story || "No story has been written for this person yet."));
    if (p.occupation) {
      c.appendChild(el("h3", null, "Occupation"));
      c.appendChild(el("p", null, p.occupation));
    }

    var mine = events.filter(function (e) { return e.ids.indexOf(p.id) !== -1; }).map(function (e) {
      return { year: e.year, date: e.evt.date, when: eventDate(e), what: eventLabel(e, p.id), place: e.place, last: e.type === "death" };
    });
    (kids[p.id] || []).forEach(function (k) {
      var b = people[k].birth;
      if (b && yearNum(b)) mine.push({ year: yearNum(b), date: b.date, when: api.precisionDate(b), what: "Birth of " + shortName(people[k]), place: b.place });
    });
    if (!mine.length) return;
    mine.sort(function (a, b) {
      return (a.year == null) - (b.year == null) || a.year - b.year || (a.last ? 1 : 0) - (b.last ? 1 : 0) || String(a.date).localeCompare(String(b.date));
    });
    c.appendChild(el("h3", null, "Life events"));
    var ol = el("ol", "m-life");
    mine.forEach(function (e) {
      var li = el("li");
      li.appendChild(el("span", "m-muted", e.when));
      li.appendChild(el("strong", null, e.what));
      if (e.place) li.appendChild(placeLink(e.place));
      ol.appendChild(li);
    });
    c.appendChild(ol);
  }

  function personRow(id) {
    var p = people[id], b = btn("m-row", null, function () { openPerson(id); });
    b.appendChild(avatar(p));
    var t = el("span", "m-row-text");
    t.appendChild(el("strong", null, api.fullName(p)));
    t.appendChild(el("span", "m-muted", [p.relation, lifespan(p)].filter(Boolean).join(" · ")));
    b.appendChild(t);
    b.appendChild(icon("right"));
    return b;
  }
  function familyTab(c, p) {
    var sib = {};
    (p.parents || []).forEach(function (pid) { (kids[pid] || []).forEach(function (k) { if (k !== p.id) sib[k] = 1; }); });
    var spouses = (p.spouses || []).map(function (s) { return s.personId; }).filter(exists);
    var any = false;
    [["Parents", (p.parents || []).filter(exists)], [spouses.length > 1 ? "Spouses" : "Spouse", spouses],
      ["Children", kids[p.id] || []], ["Siblings", Object.keys(sib)]].forEach(function (g) {
      if (!g[1].length) return;
      any = true;
      c.appendChild(el("h3", null, g[0]));
      g[1].forEach(function (id) { c.appendChild(personRow(id)); });
    });
    var hidden = line && (p.parents || []).concat((p.spouses || []).map(function (s) { return s.personId; })).some(function (id) { return everyone[id] && !exists(id); });
    if (hidden) c.appendChild(el("p", "m-muted", "Relatives outside this line are hidden."));
    else if (!any) c.appendChild(el("p", "m-muted", "No relatives recorded."));
    var heritage = api.buildHeritageSection(p);
    if (heritage) c.appendChild(heritage);
    if (!ancestors[p.id] || p.id === DATA.root) return;
    var paths = descentPaths(p.id);
    paths.forEach(function (path, i) {
      c.appendChild(el("h3", null, paths.length > 1 ? "Line of descent " + (i + 1) : "Line of descent"));
      var ol = el("ol", "m-descent");
      path.forEach(function (id) {
        var li = el("li");
        if (id === p.id) li.appendChild(el("strong", null, shortName(people[id])));
        else li.appendChild(btn("m-link", shortName(people[id]), function () { openPerson(id); }));
        li.appendChild(el("span", "m-muted", lifespan(people[id])));
        ol.appendChild(li);
      });
      c.appendChild(ol);
    });
  }
  function sourcesTab(c, p) {
    var ids = {};
    function add(o) { ((o && o.sourceIds) || []).forEach(function (s) { ids[s] = 1; }); }
    add(p); add(p.birth); add(p.death);
    (p.spouses || []).forEach(function (s) { add(s.marriage); });
    var list = Object.keys(ids).filter(function (s) { return sources[s]; });
    if (!list.length) { c.appendChild(el("p", "m-muted", "No sources recorded for this person.")); return; }
    c.appendChild(sourceList(list));
  }
  function sourceList(list) {
    function hasScans(id) { return (sources[id].scans || []).length > 0; }
    // Records with pictures first; otherwise the original order.
    list = list.filter(hasScans).concat(list.filter(function (id) { return !hasScans(id); }));
    var ul = el("ul", "m-sources");
    list.forEach(function (id) {
      var s = sources[id], li = el("li"), web = /^https?:\/\//i.test(s.url || "");
      var a = el(web ? "a" : "strong", null, s.label || id);
      if (web) { a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      li.appendChild(a);
      if (hasScans(id)) li.appendChild(scanThumbs(s));
      if (s.detail) li.appendChild(el("p", "m-muted", s.detail));
      ul.appendChild(li);
    });
    return ul;
  }

  /* =================================================================
     Scans of the original records
     Each source may carry `scans`: small thumbnails travel with the family
     data; the pictures are separate files, encrypted with data.scanKey, and
     are fetched and decrypted only when somebody opens one.
     ================================================================= */
  var scanKey = null, scanUrls = {};
  function bytes(b64) {
    return Uint8Array.from(window.atob(b64), function (ch) { return ch.charCodeAt(0); });
  }
  // A self-contained copy of the page can supply the files itself.
  function fetchScan(id, dir) {
    if (window.FAMILY_SCAN_SOURCE) return window.FAMILY_SCAN_SOURCE(id);
    return window.fetch(dir + id + ".bin").then(function (r) {
      if (!r.ok) throw new Error("scan " + r.status);
      return r.arrayBuffer();
    }).then(function (b) { return new Uint8Array(b); });
  }
  function loadScan(id) { return loadPicture(id, "scans/", scanUrls); }
  function loadPicture(id, dir, urls) {
    if (urls[id]) return urls[id];
    var data = DATA, subtle = window.crypto.subtle;
    if (!scanKey) scanKey = subtle.importKey("raw", bytes(data.scanKey), "AES-GCM", false, ["decrypt"]);
    return (urls[id] = Promise.all([scanKey, fetchScan(id, dir)]).then(function (r) {
      return subtle.decrypt({ name: "AES-GCM", iv: r[1].subarray(0, 12), additionalData: new TextEncoder().encode(id) }, r[0], r[1].subarray(12));
    }).then(function (buf) {
      if (DATA !== data) throw new Error("locked");
      return URL.createObjectURL(new Blob([buf], { type: "image/jpeg" }));
    }).catch(function (e) { delete urls[id]; throw e; }));
  }
  function forgetScans() {
    Object.keys(scanUrls).forEach(function (id) { scanUrls[id].then(URL.revokeObjectURL, function () {}); });
    scanUrls = {}; scanKey = null;
  }
  function scanThumbs(source) {
    var row = el("div", "m-scans");
    source.scans.forEach(function (scan, i) {
      var b = btn("m-scan-thumb", null, function () { openScan(source, i); }, "View scan: " + scan.label);
      var img = el("img");
      img.src = scan.thumb; img.alt = "";
      b.appendChild(img);
      b.appendChild(el("span", null, scan.label));
      row.appendChild(b);
    });
    return row;
  }
  function openScan(source, index) {
    var scans = source.scans, d = el("dialog", "m-scan"), full = false, shown = null, pz = null, turn = 0;
    var head = el("header", "m-scan-head"), title = el("div"), name = el("h2"), note = el("p");
    name.id = "m-scan-title";
    d.setAttribute("aria-labelledby", name.id);
    title.appendChild(name); title.appendChild(note);
    head.appendChild(title);
    var close = btnIcon("close", "Close", function () { d.close(); }, "m-round");
    head.appendChild(close);
    var stage = el("div", "m-scan-stage"), img = el("img"), status = el("p", "m-scan-status");
    img.draggable = false;
    status.setAttribute("role", "status");
    stage.appendChild(img); stage.appendChild(status);
    var foot = el("footer", "m-scan-foot"), pages = el("div", "m-scan-group"), modes = el("div", "m-scan-group m-scan-modes"), zoom = el("div", "m-scan-group");
    var prev = btnIcon("right", "Previous scan", function () { step(-1); }, "m-round m-flip"), next = btnIcon("right", "Next scan", function () { step(1); }, "m-round");
    var count = el("span");
    pages.appendChild(prev); pages.appendChild(count); pages.appendChild(next);
    var closeUp = btn(null, "Close-up", function () { full = false; show(); }), whole = btn(null, "Full page", function () { full = true; show(); });
    modes.appendChild(closeUp); modes.appendChild(whole);
    zoom.appendChild(btnIcon("minus", "Zoom out", function () { if (shown) pz.by(1 / 1.6); }, "m-round"));
    zoom.appendChild(btnIcon("fit", "Fit on screen", function () { if (shown) pz.to(fit()); }, "m-round"));
    zoom.appendChild(btnIcon("plus", "Zoom in", function () { if (shown) pz.by(1.6); }, "m-round"));
    foot.appendChild(pages); foot.appendChild(modes); foot.appendChild(zoom);
    d.appendChild(head); d.appendChild(stage); d.appendChild(foot);
    root.appendChild(d);

    function centred(k) { return { k: k, x: (stage.clientWidth - shown.w * k) / 2, y: (stage.clientHeight - shown.h * k) / 2 }; }
    function fitK() { return Math.min(1.5, (stage.clientWidth - 24) / shown.w, (stage.clientHeight - 24) / shown.h); }
    function fit() { return centred(fitK()); }
    // A census strip is far wider than a phone: start at the names, readable.
    function start() {
      var k = Math.max(fitK(), Math.min(1.2, stage.clientWidth * 2.6 / shown.w, stage.clientHeight * 0.6 / shown.h)), v = centred(k);
      if (full || shown.w < shown.h * 2.2) return fit();
      if (shown.w * k > stage.clientWidth) v.x = 12;
      return v;
    }
    pz = panZoom(stage, {
      bounds: function () { return shown ? { x0: 0, y0: 0, x1: shown.w, y1: shown.h } : { x0: 0, y0: 0, x1: 1, y1: 1 }; },
      min: function () { return shown ? fitK() * 0.8 : 1; }, max: 4,
      onChange: function (v) { img.style.transform = "translate(" + v.x + "px," + v.y + "px) scale(" + v.k + ")"; }
    });
    stage.addEventListener("dblclick", function (e) {
      if (!shown) return;
      var r = stage.getBoundingClientRect(), v = pz.get(), k = v.k > fitK() * 1.8 ? 0 : Math.min(4, v.k * 2.5), x = e.clientX - r.left, y = e.clientY - r.top;
      pz.to(k ? { k: k, x: x - (x - v.x) * (k / v.k), y: y - (y - v.y) * (k / v.k) } : fit());
    });
    function step(by) { index = (index + by + scans.length) % scans.length; full = false; show(); }
    function show() {
      var scan = scans[index], file = full && scan.full ? scan.full : scan, mine = ++turn;
      name.textContent = scan.label;
      note.textContent = full ? "" : scan.note || "";
      note.hidden = !note.textContent;
      pages.hidden = scans.length < 2;
      count.textContent = (index + 1) + " of " + scans.length;
      modes.hidden = !scan.full;
      closeUp.setAttribute("aria-pressed", String(!full));
      whole.setAttribute("aria-pressed", String(full));
      pz.stop(); shown = null; img.style.visibility = "hidden";
      status.hidden = false; status.textContent = "Opening the scan…";
      (file.load ? file.load() : loadScan(file.id)).then(function (url) {
        if (mine !== turn) return null;
        img.src = url; img.alt = "Scan of " + scan.label;
        return img.decode();
      }).then(function () {
        if (mine !== turn || !d.open) return;
        shown = file; img.style.width = file.w + "px"; img.style.height = file.h + "px";
        img.style.visibility = ""; status.hidden = true;
        pz.set(start());
      }).catch(function () { if (mine === turn) status.textContent = "This scan could not be opened. Please try again."; });
    }
    var width = 0;
    function refit() {
      if (shown) pz.set(stage.clientWidth !== width ? start() : pz.get());
      width = stage.clientWidth;
    }
    d.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" && scans.length > 1) step(1);
      else if (e.key === "ArrowLeft" && scans.length > 1) step(-1);
      else if ((e.key === "+" || e.key === "=") && shown) pz.by(1.6);
      else if (e.key === "-" && shown) pz.by(1 / 1.6);
    });
    window.addEventListener("resize", refit);
    d.addEventListener("close", function () {
      turn++; pz.stop(); window.removeEventListener("resize", refit);
      d.remove(); forgetScans();
    });
    d.showModal();
    width = stage.clientWidth;
    close.focus();
    show();
  }
  function notesTab(c, p) {
    var u = p.uncertainties || [];
    if (p.evidence && p.evidence.why) {
      c.appendChild(el("h3", null, "Evidence"));
      c.appendChild(el("p", null, p.evidence.why));
    }
    if (p.uncertain === true) c.appendChild(el("p", null, "This person is a placeholder: their identity is not yet confirmed."));
    if (!u.length) {
      if (p.uncertain !== true) c.appendChild(el("p", "m-muted", "No open research questions recorded."));
      return;
    }
    c.appendChild(el("h3", null, "Open research questions"));
    var ul = el("ul", "m-notes");
    u.forEach(function (x) { ul.appendChild(el("li", null, x)); });
    c.appendChild(ul);
  }

  function placePanel(body, place) {
    var groups = place ? [{ name: place.name, events: place.events }]
      : Object.keys(places.missing).sort().map(function (k) { return { name: k, events: places.missing[k] }; });
    var head = el("header", "m-place-head");
    if (place) {
      head.appendChild(el("h2", null, place.name.split(",")[0]));
      var all = place.events, ys = all.map(function (e) { return e.year; }).filter(function (y) { return y != null; }), ids = {};
      all.forEach(function (e) { e.ids.forEach(function (i) { ids[i] = 1; }); });
      var region = place.name.split(",").slice(1).join(",").trim();
      var span = ys.length ? (ys[0] === ys[ys.length - 1] ? String(ys[0]) : ys[0] + " – " + ys[ys.length - 1]) : "";
      head.appendChild(el("p", null, [region, span].filter(Boolean).join(" · ")));
      head.appendChild(el("p", "m-muted", plural(Object.keys(ids).length, "person", "people") + " · " + plural(all.length, "event") + (place.approx ? " · Location approximate" : "")));
      var others = Object.keys(place.names).filter(function (nm) { return nm !== place.name; });
      if (others.length) head.appendChild(el("p", "m-muted", "Also recorded as " + others.join("; ")));
    } else {
      head.appendChild(el("h2", null, "Not on the map"));
      head.appendChild(el("p", "m-muted", "These places could not be matched to a location with confidence."));
    }
    body.appendChild(head);
    var filter = el("input", "m-filter");
    filter.type = "search";
    filter.placeholder = "Filter by name, year or event";
    filter.setAttribute("aria-label", filter.placeholder);
    body.appendChild(filter);
    var list = el("div");
    body.appendChild(list);
    function render() {
      var q = filter.value.trim().toLowerCase();
      list.textContent = "";
      groups.forEach(function (g) {
        var by = {}, order = [];
        g.events.forEach(function (e) {
          e.ids.forEach(function (id) {
            var hay = [api.fullName(people[id]), eventLabel(e, id), eventDate(e), g.name].join(" ").toLowerCase();
            if (q && hay.indexOf(q) === -1) return;
            if (!by[id]) { by[id] = []; order.push(id); }
            by[id].push(e);
          });
        });
        if (!order.length) return;
        if (!place) list.appendChild(el("h3", null, g.name));
        order.forEach(function (id) {
          var card = el("div", "m-place-person");
          card.appendChild(personRow(id));
          by[id].forEach(function (e) { card.appendChild(el("p", "m-place-event", eventDate(e) + " · " + eventLabel(e, id))); });
          list.appendChild(card);
        });
      });
      if (!list.children.length) list.appendChild(el("p", "m-muted", "Nothing matches."));
    }
    filter.addEventListener("input", render);
    render();
  }

  /* =================================================================
     Search palette
     ================================================================= */
  function buildSearch() {
    var d = el("dialog", "m-search");
    d.setAttribute("aria-label", "Search the family");
    var input = el("input");
    input.type = "text";
    input.placeholder = "Search people…";
    input.autocomplete = "off";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", "Search people");
    input.setAttribute("aria-controls", "m-search-list");
    input.setAttribute("aria-expanded", "true");
    var list = el("ul");
    list.id = "m-search-list";
    list.setAttribute("role", "listbox");
    d.appendChild(input);
    d.appendChild(list);
    root.appendChild(d);
    var hits = [], active = 0;

    function choose(i) {
      if (!hits[i]) return;
      var id = hits[i];
      d.close();
      openPerson(id);
      if (view === "tree" && ancestors[id]) centerOnPerson(id);
    }
    function mark() {
      Array.prototype.forEach.call(list.querySelectorAll("[role=option]"), function (li, i) {
        li.setAttribute("aria-selected", i === active ? "true" : "false");
        if (i === active) { li.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", li.id); }
      });
    }
    function run() {
      var words = fold(input.value).split(/\s+/).filter(Boolean);
      hits = Object.keys(people).filter(function (id) {
        var t = fold(api.searchTerms(people[id]) + " " + (people[id].relation || ""));
        return words.every(function (w) { return t.indexOf(w) !== -1; });
      }).sort(function (a, b) { return (people[a].generation || 0) - (people[b].generation || 0); });
      active = 0;
      list.textContent = "";
      input.removeAttribute("aria-activedescendant");
      if (!hits.length) { list.appendChild(el("li", "m-muted m-none", "No matches")); return; }
      hits.forEach(function (id, i) {
        var li = el("li"), p = people[id];
        li.id = "m-hit-" + i;
        li.setAttribute("role", "option");
        li.appendChild(avatar(p));
        var t = el("span", "m-row-text");
        t.appendChild(el("strong", null, api.fullName(p)));
        t.appendChild(el("span", "m-muted", [p.relation, lifespan(p)].filter(Boolean).join(" · ")));
        li.appendChild(t);
        li.addEventListener("click", function () { choose(i); });
        list.appendChild(li);
      });
      mark();
    }
    input.addEventListener("input", run);
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (hits.length) { active = (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark(); }
      } else if (e.key === "Enter") { e.preventDefault(); choose(active); }
    });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    ui.openSearch = function () {
      if (d.open) return;
      input.value = "";
      run();
      d.showModal();
      input.focus();
    };
  }
  function fold(s) { return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/gi, "l").toLowerCase(); }

  /* =================================================================
     Photos and clippings
     `data.photos` lists them. The pictures are separate files, encrypted
     with data.scanKey like the scans, so the passcode is all that is needed.
     ================================================================= */
  var photoUrls = {};
  // An earlier version kept a GitHub token on the device. It is no longer used.
  try { window.localStorage.removeItem("dengler-photos-token"); } catch (e) {}
  function loadPhoto(id) { return loadPicture(id, "photos/", photoUrls); }
  function forgetPhotos() {
    Object.keys(photoUrls).forEach(function (id) { photoUrls[id].then(URL.revokeObjectURL, function () {}); });
    photoUrls = {};
  }
  function buildPhotos() {
    var page = el("div", "m-page"), doc = el("div", "m-photos"), list = (DATA.photos || []).filter(function (i) { return i.people.some(exists); });
    doc.appendChild(el("h1", null, "Photos"));
    page.appendChild(doc);
    ui.stage.appendChild(page);
    function when(date) {
      return api.precisionDate({ date: date, precision: "exact" }) || date;
    }
    function card(item) {
      var c = el("article", "m-photo");
      if (item.image) {
        var open = btn("m-photo-open", null, function () {
          openScan({ scans: [{ label: item.title, note: when(item.date), w: item.image.w, h: item.image.h, load: function () { return loadPhoto(item.image.id); },
            full: item.page ? { w: item.page.w, h: item.page.h, load: function () { return loadPhoto(item.page.id); } } : null }] }, 0);
        }, "Open picture: " + item.title), img = el("img");
        img.alt = "";
        img.style.aspectRatio = item.image.w + " / " + item.image.h;
        loadPhoto(item.thumb).then(function (url) { img.src = url; }, function () { open.classList.add("is-missing"); });
        open.appendChild(img);
        c.appendChild(open);
      }
      c.appendChild(el("p", "m-muted", when(item.date)));
      c.appendChild(el("h3", null, item.title));
      if (item.confidence !== "confirmed") c.appendChild(el("p", "m-grade" + (item.confidence === "lead" ? " is-lead" : ""), item.confidence === "lead" ? "Possible match" : "Probable match"));
      c.appendChild(el("p", null, item.text));
      if (item.note) c.appendChild(el("p", "m-muted", item.note));
      var who = el("p", "m-photo-who");
      item.people.filter(exists).forEach(function (id) { who.appendChild(btn("m-link", shortName(people[id]), function () { openPerson(id); })); });
      c.appendChild(who);
      var a = el("a", "m-muted", item.source);
      if (/^https:\/\//.test(item.url)) { a.href = item.url; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      c.appendChild(a);
      return c;
    }
    [["", list.filter(function (i) { return i.image; })], ["In print", list.filter(function (i) { return !i.image; })]].forEach(function (g) {
      if (!g[1].length) return;
      if (g[0]) doc.appendChild(el("h2", null, g[0]));
      var grid = el("div", "m-photo-grid");
      g[1].forEach(function (i) { grid.appendChild(card(i)); });
      doc.appendChild(grid);
    });
    if (!list.length) doc.appendChild(el("p", "m-muted", line ? "No photos in this line yet." : "No photos yet."));
  }

  /* =================================================================
     Stories — short true tales, in the order the family data lists them
     ================================================================= */
  function buildStories() {
    var page = el("div", "m-page"), doc = el("article", "m-doc m-stories"), list = (DATA.stories || []).filter(function (s) { return s.people.some(exists); });
    doc.appendChild(el("h1", null, "Stories"));
    doc.appendChild(el("p", "m-doc-sub", list.length ? "The wildest true stories in the family, straight from the records" : "No stories yet"));
    list.forEach(function (s) {
      var sec = el("section");
      if (s.when) sec.appendChild(el("p", "m-kicker", s.when));
      sec.appendChild(el("h2", null, s.title));
      sec.appendChild(el("p", null, s.text));
      if (s.note) sec.appendChild(el("p", "m-doc-meta", s.note));
      if (s.link === "probable") sec.appendChild(el("p", "m-doc-meta", "The family link is probable, not proven."));
      var who = el("ul", "m-brief");
      s.people.filter(exists).forEach(function (id) {
        var li = el("li");
        li.appendChild(btn("m-name", api.fullName(people[id]), function () { openPerson(id); }));
        if (people[id].relation) li.appendChild(document.createTextNode(", " + people[id].relation));
        who.appendChild(li);
      });
      sec.appendChild(who);
      var from = el("details", "m-story-from");
      from.appendChild(el("summary", null, "Where this comes from"));
      from.appendChild(sourceList(s.sourceIds.filter(function (id) { return sources[id]; })));
      sec.appendChild(from);
      doc.appendChild(sec);
    });
    page.appendChild(doc);
    ui.stage.appendChild(page);
  }

  /* =================================================================
     Shell
     ================================================================= */
  var VIEWS = [["tree", "Tree"], ["timeline", "Timeline"], ["places", "Places"], ["photos", "Photos"], ["stories", "Stories"], ["summary", "Summary"], ["research", "Research"]];

  function selectPill(iconName, label, onChange) {
    var wrap = el("label", "m-pill m-select");
    wrap.appendChild(icon(iconName));
    var s = el("select");
    s.setAttribute("aria-label", label);
    s.addEventListener("change", function () { onChange(s.value); });
    wrap.appendChild(s);
    wrap.appendChild(icon("chevron"));
    return { wrap: wrap, select: s };
  }

  // An iPhone zooms the page into any menu with small type, and the chart, which
  // handles its own pinches, then has no way back out. Safari obeys this limit
  // for that zoom only, so pages can still be pinched larger to read.
  function steadyViewport() {
    var tag = document.querySelector("meta[name=viewport]");
    if (tag && navigator.maxTouchPoints > 1 && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent)) tag.content = "width=device-width, initial-scale=1, maximum-scale=1";
  }

  function buildShell() {
    steadyViewport();
    root.textContent = "";
    ui = {};
    ui.stage = el("main", "m-stage");
    root.appendChild(ui.stage);

    // Top left: name + menu
    var brand = el("div", "m-brand");
    var bb = btn("m-pill m-brand-btn", null, function () { toggleMenu(); });
    bb.appendChild(el("span", null, "Family Tree"));
    bb.appendChild(icon("chevron"));
    bb.setAttribute("aria-expanded", "false");
    bb.setAttribute("aria-controls", "m-menu");
    var menu = el("div", "m-menu");
    menu.id = "m-menu";
    menu.hidden = true;
    menu.appendChild(el("p", "m-muted", (DATA.meta && DATA.meta.title) || ""));
    (api.showClassic ? [["Classic version", api.showClassic]] : []).concat([["Origins", function () { api.openOrigins(line, line && birthName(people[line])); }], ["Light / dark", function () { api.toggleTheme(); if (map && view === "places") paintMap(); }], ["Lock archive", api.lock]])
      .forEach(function (m) { menu.appendChild(btn(null, m[0], function () { toggleMenu(false); m[1](); })); });
    brand.appendChild(bb);
    brand.appendChild(menu);

    // Next to it: whose family is shown
    var from = selectPill("person", "Start from", startFrom);
    ui.start = from.select;
    startGroups().forEach(function (g) {
      if (!g[1].length) return;
      var into = ui.start;
      if (g[0]) { into = el("optgroup"); into.label = g[0]; ui.start.appendChild(into); }
      g[1].forEach(function (id) {
        var opt = el("option", null, everyone[id].name.first || shortName(everyone[id]));
        opt.value = id;
        into.appendChild(opt);
      });
    });
    ui.start.value = DATA.root;
    listen(ui.start, "pointerdown", function () { toggleMenu(false); });
    brand.appendChild(from.wrap);

    // And which grandparent's line
    if (lines.length > 1) {
      var side = selectPill("path", "Line shown", showLine), group = el("optgroup"), all = el("option", null, "All lines");
      ui.line = side.select;
      all.value = "";
      group.label = "Grandparents’ lines";
      lines.forEach(function (id) {
        var opt = el("option", null, birthName(everyone[id]));
        opt.value = id;
        group.appendChild(opt);
      });
      ui.line.appendChild(all);
      ui.line.appendChild(group);
      ui.line.value = line || "";
      listen(ui.line, "pointerdown", function () { toggleMenu(false); });
      brand.appendChild(side.wrap);
    }
    root.appendChild(brand);
    function toggleMenu(open) {
      open = open == null ? menu.hidden : open;
      menu.hidden = !open;
      bb.setAttribute("aria-expanded", open ? "true" : "false");
    }
    ui.closeMenu = function () { if (menu.hidden) return false; toggleMenu(false); bb.focus(); return true; };
    listen(document, "pointerdown", function (e) { if (!brand.contains(e.target)) toggleMenu(false); });

    // Timeline mode, shown with the other controls for the current view
    ui.modes = el("div", "m-pill m-modes");
    ui.modes.setAttribute("data-for", "timeline");
    ui.modes.setAttribute("role", "group");
    ui.modes.setAttribute("aria-label", "Timeline contents");
    [["stories", "Stories"], ["events", "All events"]].forEach(function (d) {
      var b = btn(null, d[1], function () { timelineMode = d[0]; setView("timeline"); });
      b.setAttribute("data-mode", d[0]);
      ui.modes.appendChild(b);
    });

    // Top right: switch design + search
    var tr = el("div", "m-top-right");
    if (api.showClassic) {
      var classic = btn("m-pill", null, api.showClassic, "Switch to the classic version");
      classic.id = "m-classic";
      classic.appendChild(icon("swap"));
      classic.appendChild(el("span", null, "Classic"));
      tr.appendChild(classic);
    }
    var sb = btn("m-pill", null, function () { ui.openSearch(); }, "Search");
    sb.appendChild(icon("search"));
    sb.appendChild(el("span", null, "Search"));
    sb.appendChild(el("kbd", null, /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"));
    tr.appendChild(sb);
    root.appendChild(tr);

    // Bottom left: views
    var nav = el("nav", "m-pill m-nav");
    nav.setAttribute("aria-label", "Views");
    VIEWS.forEach(function (d) {
      var b = btn(null, d[1], function () { setView(d[0]); });
      b.setAttribute("data-view", d[0]);
      nav.appendChild(b);
    });
    ui.nav = nav;
    root.appendChild(nav);

    // Bottom right: controls for the current view
    var tools = el("div", "m-tools");
    tools.appendChild(ui.modes);
    ui.layout = el("div", "m-pill m-modes");
    ui.layout.setAttribute("data-for", "tree");
    ui.layout.setAttribute("role", "group");
    ui.layout.setAttribute("aria-label", "Tree layout");
    [["", "Compact", "Known people only"], ["1", "Blanks", "Every place the same size, with missing people left blank"]].forEach(function (d) {
      var b = btn(null, d[1], function () { showBlanks(!!d[0]); });
      b.title = d[2];
      b.setAttribute("aria-pressed", blanks === !!d[0] ? "true" : "false");
      ui.layout.appendChild(b);
    });
    tools.appendChild(ui.layout);
    var gen = selectPill("layers", "Generations shown", function (v) { setGenerations(+v); fan.pz.to(fitView()); });
    ui.gens = gen.select;
    var deepest = maxGeneration();
    [["99", plural(deepest + 1, "generation")]].concat([3, 4, 5, 6, 8, 10, 12, 15].filter(function (g) { return g < deepest + 1; })
      .map(function (g) { return [String(g - 1), g + " generations"]; })).forEach(function (o) {
      var opt = el("option", null, o[1]);
      opt.value = o[0];
      ui.gens.appendChild(opt);
    });
    gen.wrap.setAttribute("data-for", "tree");
    tools.appendChild(gen.wrap);
    ui.missing = btn("m-pill", "", function () { openPanel("missing", "missing"); });
    ui.missing.hidden = true;
    ui.missing.setAttribute("data-for", "places");
    tools.appendChild(ui.missing);
    var cen = selectPill("calendar", "Years shown", function (v) { if (map) { map.century = v; closePanel(); map.pz.to(mapFit()); } });
    ui.century = cen.select;
    cen.wrap.setAttribute("data-for", "places");
    tools.appendChild(cen.wrap);
    var zoom = el("div", "m-pill m-zoom");
    zoom.setAttribute("data-for", "tree places");
    zoom.appendChild(btn(null, "−", function () { zoomBy(1 / 1.6); }, "Zoom out"));
    ui.zoom = el("span", null, "100%");
    zoom.appendChild(ui.zoom);
    zoom.appendChild(btn(null, "+", function () { zoomBy(1.6); }, "Zoom in"));
    tools.appendChild(zoom);
    var fit = btnIcon("fit", "Fit everything on screen", function () {
      if (view === "tree") fan.pz.to(fitView());
      else if (map) map.pz.to(mapFit());
    }, "m-pill m-fit");
    fit.setAttribute("data-for", "tree places");
    tools.appendChild(fit);
    var print = btn("m-pill", null, function () { window.print(); });
    print.appendChild(icon("print"));
    print.appendChild(el("span", null, "Print or save PDF"));
    print.setAttribute("data-for", "summary");
    tools.appendChild(print);
    ui.tools = tools;
    root.appendChild(tools);

    ui.panel = el("aside", "m-panel");
    ui.panel.setAttribute("aria-label", "Details");
    ui.panel.hidden = true;
    root.appendChild(ui.panel);
    buildSearch();

    listen(document, "keydown", function (e) {
      if (!active) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ui.openSearch(); }
      else if (e.key === "Escape" && !document.querySelector("dialog[open]")) { if (!ui.closeMenu()) closePanel(); }
    });
    if (window.visualViewport) listen(window.visualViewport, "resize", function () { root.classList.toggle("is-magnified", magnified()); });
    var resizeTimer = null, width = root.clientWidth;
    listen(window, "resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        // A phone's address bar changes only the height: leave the view alone.
        var turned = root.clientWidth !== width;
        width = root.clientWidth;
        if (!active || !DATA) return;
        if (view === "tree" && fan) fan.pz.set(turned ? fitView() : fan.pz.get());
        if (view === "places" && map) paintMap();
      }, 120);
    });
  }
  function zoomBy(f) {
    if (view === "tree") fan.pz.by(f);
    else if (map) map.pz.by(f);
  }
  function showZoom(k) { if (ui.zoom) ui.zoom.textContent = Math.round(k * 100) + "%"; }

  function setView(next, keepPanel) {
    if (fan) fan.pz.stop();
    if (map) map.pz.stop();
    view = next;
    if (!keepPanel) closePanel();
    fan = null; map = null;
    ui.stage.textContent = "";
    root.setAttribute("data-view", view);
    Array.prototype.forEach.call(ui.nav.children, function (b) {
      if (b.getAttribute("data-view") === view) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    Array.prototype.forEach.call(ui.tools.children, function (t) {
      t.hidden = t === ui.missing || t.getAttribute("data-for").split(" ").indexOf(view) === -1;
    });
    Array.prototype.forEach.call(ui.modes.children, function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mode") === timelineMode ? "true" : "false");
    });
    if (view === "tree") { buildFan(); fan.pz.set(fitView()); }
    else if (view === "timeline") buildTimeline();
    else if (view === "places") buildPlaces();
    else if (view === "photos") buildPhotos();
    else if (view === "stories") buildStories();
    else if (view === "research") buildResearch();
    else buildSummary();
  }

  /* =================================================================
     Public interface (used only by js/app.js)
     ================================================================= */
  var active = false;
  function clearScreen() {
    if (fan) fan.pz.stop();
    if (map) map.pz.stop();
    cleanup.forEach(function (f) { f(); });
    cleanup = [];
    root.textContent = "";
    root.classList.remove("has-panel");
    panel = fan = map = places = panelReturn = pendingPlace = null;
  }
  window.ModernUI = {
    mount: function (data, helpers) {
      this.unmount();
      api = helpers; DATA = data;
      everyone = data.people || {}; sources = data.sources || {};
      home = data.root;
    },
    show: function () {
      active = true;
      root.hidden = false;
      if (!ui.stage) { DATA.root = savedStart(); line = recall(LINE_STORE); blanks = !!recall(BLANKS_STORE); scopePeople(); derive(); buildShell(); setView("tree"); }
      else if (view === "tree") fan.pz.set(fitView());
      else if (view === "places" && map) paintMap();
    },
    hide: function () { active = false; root.hidden = true; },
    isActive: function () { return active; },
    openPerson: openPerson,
    unmount: function () {
      clearScreen();
      forgetScans(); forgetPhotos();
      root.hidden = true;
      active = false;
      api = DATA = home = null;
      everyone = {}; people = {}; sources = {}; kids = {}; branchOf = {}; ancestors = {}; events = []; ui = {}; lines = []; line = null;
      view = "tree"; timelineMode = "stories";
    }
  };
})();
