/* Offline place lookup for the Places view.
   Turns "Reading, Berks County, Pennsylvania" into coordinates using only the
   bundled gazetteer (js/geo.js). Never makes a network request.
   Every result says whether it is the actual town or an approximation
   (county / region / country centre), and unknown places return null. */
(function () {
  "use strict";

  var STATES = {
    alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
    connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA",
    hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
    louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
    mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
    "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND",
    ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
    "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
    virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
    "massachusetts bay": "MA", "new netherland": "NY", "plymouth colony": "MA", dc: "DC"
  };
  var ABBR = {};
  Object.keys(STATES).forEach(function (k) { ABBR[STATES[k]] = 1; });

  // name -> [country code, GB nation or "", lat, lon]
  var COUNTRIES = {
    "united states": ["US", "", 39.8, -98.6], "united states of america": ["US", "", 39.8, -98.6],
    usa: ["US", "", 39.8, -98.6], us: ["US", "", 39.8, -98.6], america: ["US", "", 39.8, -98.6],
    canada: ["CA", "", 50, -90], england: ["GB", "ENG", 52.6, -1.5], scotland: ["GB", "SCT", 56.6, -4],
    wales: ["GB", "WLS", 52.3, -3.7], "northern ireland": ["GB", "NIR", 54.6, -6.7],
    "united kingdom": ["GB", "", 53.5, -2], uk: ["GB", "", 53.5, -2], "great britain": ["GB", "", 53.5, -2],
    ireland: ["IE", "", 53.3, -7.9], germany: ["DE", "", 51.1, 10.3], deutschland: ["DE", "", 51.1, 10.3],
    poland: ["PL", "", 52, 19.3], ukraine: ["UA", "", 49.3, 31], france: ["FR", "", 46.7, 2.5],
    netherlands: ["NL", "", 52.2, 5.4], holland: ["NL", "", 52.2, 5.4], belgium: ["BE", "", 50.6, 4.6],
    austria: ["AT", "", 47.6, 14.1], switzerland: ["CH", "", 46.8, 8.2], "czech republic": ["CZ", "", 49.8, 15.5],
    bohemia: ["CZ", "", 49.8, 14.5], denmark: ["DK", "", 56, 9.8], norway: ["NO", "", 61, 9],
    sweden: ["SE", "", 61, 15], italy: ["IT", "", 42.8, 12.5], "channel islands": ["GB", "", 49.21, -2.13], jersey: ["GB", "", 49.21, -2.13], guernsey: ["GB", "", 49.46, -2.58],
    luxembourg: ["LU", "", 49.8, 6.1]
  };

  // Regions and historical territories: always reported as approximate.
  var REGIONS = {
    DE: { bavaria: [48.9, 11.4], bayern: [48.9, 11.4], baden: [48.5, 8.2], "baden-wurttemberg": [48.6, 9], wurttemberg: [48.7, 9.3],
      hesse: [50.6, 9], hessen: [50.6, 9], "rhineland-palatinate": [49.9, 7.4], palatinate: [49.4, 7.9], pfalz: [49.4, 7.9],
      saxony: [51.1, 13.2], "lower saxony": [52.8, 9.1], hanover: [52.4, 9.7], westphalia: [51.8, 7.9], rhineland: [50.6, 6.9],
      thuringia: [50.9, 11], brandenburg: [52.4, 13], prussia: [52.5, 13.4], mecklenburg: [53.7, 12.5], holstein: [54.2, 9.8],
      franconia: [49.7, 10.7], swabia: [48.2, 10.4] },
    PL: { galicia: [49.9, 22], siennow: [49.96, 22.5], subcarpathia: [50, 22.2], podkarpackie: [50, 22.2], silesia: [50.6, 18.2],
      pomerania: [54.2, 17.5], posen: [52.4, 16.9], "lesser poland": [49.9, 20.3], "greater poland": [52.3, 17.2], mazovia: [52.3, 21],
      lublin: [51.2, 22.9] },
    IE: { carlow: [52.7, -6.8], cavan: [54, -7.3], clare: [52.8, -9], cork: [51.9, -8.7], donegal: [54.9, -8], dublin: [53.35, -6.3],
      galway: [53.4, -8.7], kerry: [52.1, -9.6], kildare: [53.2, -6.8], kilkenny: [52.6, -7.2], laois: [53, -7.3], leitrim: [54.1, -8],
      limerick: [52.5, -8.7], longford: [53.7, -7.7], louth: [53.9, -6.5], mayo: [53.9, -9.3], meath: [53.6, -6.7], monaghan: [54.2, -6.9],
      offaly: [53.2, -7.6], roscommon: [53.7, -8.2], sligo: [54.1, -8.6], tipperary: [52.6, -7.9], waterford: [52.2, -7.6],
      westmeath: [53.5, -7.5], wexford: [52.5, -6.6], wicklow: [53, -6.4], ulster: [54.5, -7], munster: [52.3, -8.9],
      leinster: [53, -7], connacht: [53.8, -8.9] },
    GB: { bedfordshire: [52.1, -0.5], berkshire: [51.5, -1.1], buckinghamshire: [51.8, -0.8], cambridgeshire: [52.3, 0.1],
      cheshire: [53.2, -2.6], cornwall: [50.4, -4.8], cumberland: [54.7, -3.1], derbyshire: [53.1, -1.6], devon: [50.8, -3.8],
      dorset: [50.8, -2.3], durham: [54.7, -1.7], "east sussex": [50.9, 0.3], essex: [51.8, 0.6], gloucestershire: [51.8, -2.2],
      hampshire: [51.1, -1.3], herefordshire: [52.1, -2.7], hertfordshire: [51.8, -0.2], huntingdonshire: [52.4, -0.2], kent: [51.2, 0.7],
      lancashire: [53.8, -2.6], leicestershire: [52.7, -1.1], lincolnshire: [53.1, -0.2], london: [51.51, -0.13], middlesex: [51.5, -0.4],
      norfolk: [52.7, 1], northamptonshire: [52.3, -0.9], northumberland: [55.2, -2.1], nottinghamshire: [53.1, -1], oxfordshire: [51.8, -1.3],
      rutland: [52.7, -0.6], shropshire: [52.6, -2.7], somerset: [51.1, -2.9], staffordshire: [52.8, -2], suffolk: [52.2, 1],
      surrey: [51.3, -0.4], sussex: [50.9, -0.2], warwickshire: [52.3, -1.6], westmorland: [54.4, -2.7], wiltshire: [51.3, -1.9],
      glamorgan: [51.6, -3.4], worcestershire: [52.2, -2.2], yorkshire: [53.9, -1.4], badby: [52.23, -1.18],
      antrim: [54.8, -6.2], armagh: [54.3, -6.6], down: [54.3, -5.9], fermanagh: [54.4, -7.6], londonderry: [54.9, -6.9], tyrone: [54.6, -7.3] },
    CA: { ontario: [44.5, -79.5], quebec: [46.8, -72], "nova scotia": [45, -63], "new brunswick": [46.5, -66.4], "new france": [46.8, -71.5] }
  };

  function norm(s) {
    return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/gi, "l").replace(/ß/g, "ss")
      .toLowerCase().replace(/[.?'’]/g, "").replace(/\bst\b/g, "saint").replace(/\bmt\b/g, "mount")
      .replace(/\s+/g, " ").trim();
  }
  function strip(s) {
    return s.replace(/^(near|probably|possibly|prob|perhaps|likely|of|town of|city of|village of|parish of)\s+/, "")
      .replace(/\s+(township|twp|borough|village|parish|colony|province|state|city limits)$/, "").trim();
  }
  function isCounty(s) { return /^(county|co)\s|\s(county|co|parish)$/.test(s); }
  function countyName(s) { return s.replace(/^(county|co)\s+|\s+(county|co|parish)$/g, "").trim(); }

  var cache = {}; // parsed gazetteer lists, keyed by raw string identity
  function parse(key, raw) {
    if (!cache[key]) {
      var map = Object.create(null);
      (raw || "").split(";").forEach(function (line) {
        var f = line.split("|");
        if (f.length < 3) return;
        var k = norm(f[0]);
        (map[k] || (map[k] = [])).push([f[1] / 100, f[2] / 100]);
      });
      cache[key] = map;
    }
    return cache[key];
  }
  function towns(geo, cc, admin) {
    var c = geo.places[cc] || {};
    if (c[admin] != null) return [parse(cc + admin, c[admin])];
    return Object.keys(c).map(function (a) { return parse(cc + a, c[a]); });
  }
  function find(lists, name) {
    var out = [];
    lists.forEach(function (l) { out = out.concat(l[name] || l[name + " city"] || []); });
    return out;
  }
  function dist(a, b) {
    var dx = (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180), dy = a[0] - b[0];
    return Math.sqrt(dx * dx + dy * dy);
  }
  function result(pt, level) { return { lat: pt[0], lon: pt[1], level: level, approx: level !== "town" }; }

  // A bracketed remark ("York, Maine (Massachusetts Bay)") must not override the
  // place itself, so it is only consulted when the rest cannot be located.
  function lookup(geo, place) {
    if (!place) return null;
    var bare = String(place).replace(/\([^)]*\)/g, " ").trim();
    if (bare && bare !== place) {
      var direct = locate(geo, bare);
      var full = locate(geo, place);
      if (direct && (direct.level !== "country" || !full || full.level === "country" || full.level === "state")) return direct;
      return full || direct;
    }
    return locate(geo, place);
  }

  function locate(geo, place) {
    var raw = String(place).replace(/[()]/g, ",").split(/[,;\/]/).map(function (s) { return s.trim(); }).filter(Boolean);
    var parts = raw.map(function (s) { return strip(norm(s)); });
    if (!parts.length) return null;

    // "Reading Pennsylvania" (no comma): peel a trailing state/country name.
    if (parts.length === 1 && !STATES[parts[0]] && !COUNTRIES[parts[0]]) {
      Object.keys(STATES).concat(Object.keys(COUNTRIES)).some(function (n) {
        var tail = " " + n;
        if (n.length > 3 && parts[0].slice(-tail.length) === tail) {
          raw = parts = [strip(parts[0].slice(0, -tail.length)), n];
          return true;
        }
      });
    }

    var state = null, country = null, rest = [];
    for (var i = parts.length - 1; i >= 0; i--) {
      var s = parts[i];
      var abbr = /^[A-Z]{2}$/.test(raw[i].replace(/\./g, "")) ? raw[i].replace(/\./g, "") : null;
      if (!country && !state && COUNTRIES[s]) { country = COUNTRIES[s]; continue; }
      if (!state && (!country || country[0] === "US")) {
        // The first of several parts is a town ("New York, USA" is still fine as a state).
        if (STATES[s]) { state = STATES[s]; continue; }
        if (abbr && ABBR[abbr]) { state = abbr; continue; }
      }
      rest.unshift(s);
    }

    // Austrian-ruled Galicia: records say Austria, the places are in Poland.
    if (parts.some(function (r) { return /\bgalicia\b/.test(r) || r === "siennow"; })) {
      state = null;
      country = COUNTRIES.poland;
      rest = parts.map(function (r) { return /\bgalicia\b/.test(r) ? "galicia" : r; }).filter(function (r) { return !COUNTRIES[r]; });
    }

    if (state) return lookupUS(geo, state, rest);

    // A bare region name can identify its own country ("Bavaria").
    if (!country) {
      Object.keys(REGIONS).some(function (cc) {
        if (cc === "GB" && rest.length === 1) return false;
        return rest.some(function (r) {
          if (REGIONS[cc][countyName(r)] && (rest.length > 1 || cc !== "CA")) { country = [cc, ""]; return true; }
        });
      });
    }
    if (country) {
      var region = null, regionPart = -1, cc = country[0];
      rest.forEach(function (r, i) {
        var hit = (REGIONS[cc] || {})[countyName(r)];
        if (hit && !region) { region = hit; regionPart = i; }
      });
      var lists = towns(geo, cc, country[1]);
      for (var j = 0; j < rest.length; j++) {
        if (isCounty(rest[j]) || (j === regionPart && rest.length > 1)) continue;
        var found = find(lists, rest[j]);
        if (region) found = found.filter(function (f) { return dist(f, region) < 2.5; })
          .sort(function (a, b) { return dist(a, region) - dist(b, region); });
        // Same-named towns and nothing to tell them apart: usable, but say so.
        if (found.length) return result(found[0], found.length > 1 && !region ? "ambiguous" : "town");
      }
      if (region) return result(region, "region");
      return country.length > 2 ? result([country[2], country[3]], "country") : null;
    }

    // No state or country at all: only a major city is safe to assume, and even
    // then it is flagged. Guessing among same-named small towns would mislead.
    var major = find([parse("major", geo.major)], rest[0] || "");
    return major.length ? result(major[0], "ambiguous") : null;
  }

  function lookupUS(geo, state, rest) {
    var counties = parse("county" + state, geo.counties[state]);
    var county = null, countyPart = -1;
    rest.forEach(function (r, i) {
      // "Suffolk" in "Boston, Suffolk, Massachusetts" is a county without the word.
      if (isCounty(r) || i > 0) {
        var hit = counties[countyName(r)];
        if (hit) { county = hit[0]; countyPart = i; }
      }
    });
    var list = towns(geo, "US", state);
    for (var i = 0; i < rest.length; i++) {
      if (i === countyPart || isCounty(rest[i])) continue;
      var found = find(list, rest[i]);
      if (county) found = found.filter(function (f) { return dist(f, county) < 1; })
        .sort(function (a, b) { return dist(a, county) - dist(b, county); });
      if (found.length) return result(found[0], "town");
    }
    if (county) return result(county, "county");
    var sum = [0, 0], n = 0;
    Object.keys(counties).forEach(function (k) { counties[k].forEach(function (c) { sum[0] += c[0]; sum[1] += c[1]; n++; }); });
    if (n) return result([sum[0] / n, sum[1] / n], "state");
    return null;
  }

  window.FamilyGeoLookup = { lookup: lookup };
})();
