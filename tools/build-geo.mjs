#!/usr/bin/env node
/*
 * build-geo.mjs — generate js/geo.js, the offline base map + gazetteer used by
 * the Places view of the modern design.
 *
 * Everything ships with the site so that no family place name is ever sent to a
 * mapping or geocoding service. Output contains only public reference data.
 *
 *   cd tools && npm install && npm run build:geo
 *
 * Sources: Natural Earth (via sane-topojson), US Census counties (via us-atlas),
 * GeoNames populated places (via all-the-cities, CC BY 4.0).
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const topojson = require("topojson-client");
const cities = require("all-the-cities");
const load = (id) => JSON.parse(readFileSync(require.resolve(id), "utf8"));

/* ---------- Base map: Mercator, integer units (world = 72000 wide) ---------- */
const WORLD = 72000;
const project = ([lon, lat]) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [
    Math.round(((lon + 180) / 360) * WORLD),
    Math.round((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD)
  ];
};
// North America through eastern Europe; nothing else is needed at this detail.
const BOX = { w: -170, e: 60, s: 5, n: 78 };
const inBox = (line) => line.some(([x, y]) => x > BOX.w && x < BOX.e && y > BOX.s && y < BOX.n);

// Rings that cross the antimeridian (Russia) would otherwise smear across the map.
function unwrap(line) {
  let shift = 0;
  const out = line.map(([x, y], i) => {
    if (i && Math.abs(x - line[i - 1][0]) > 180) shift += x < line[i - 1][0] ? 360 : -360;
    return [x + shift, y];
  });
  const mean = out.reduce((s, p) => s + p[0], 0) / out.length;
  return mean < -180 ? out.map(([x, y]) => [x + 360, y]) : out;
}

function linePath(line, close) {
  let out = "", prev = null;
  for (const c of unwrap(line)) {
    const p = project(c);
    if (!prev) out = `M${p[0]} ${p[1]}l`;
    else if (p[0] !== prev[0] || p[1] !== prev[1]) {
      const dx = p[0] - prev[0], dy = p[1] - prev[1];
      out += (out.endsWith("l") || dx < 0 ? "" : " ") + dx + (dy < 0 ? "" : " ") + dy;
    } else continue;
    prev = p;
  }
  return out.endsWith("l") ? "" : out + (close ? "z" : "");
}
const lines = (g) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []);
const rings = (g) => (g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : []);

const world = load("sane-topojson/dist/world_50m.json");
const layer = (name, pick, close) =>
  topojson.feature(world, world.objects[name]).features
    .filter((f) => f.geometry)
    .flatMap((f) => pick(f.geometry)).filter(inBox).map((l) => linePath(l, close)).join("");
const borders = (name) =>
  topojson.mesh(world, world.objects[name], (a, b) => a !== b).coordinates.filter(inBox).map((l) => linePath(l, false)).join("");

const map = {
  land: layer("land", rings, true),
  lakes: layer("lakes", rings, true),
  rivers: layer("rivers", lines, false),
  countries: borders("countries"),
  states: borders("subunits")
};

/* ---------- Gazetteer: country -> admin -> "name|lat|lon" (0.01°) ---------- */
const COUNTRIES = ["US", "CA", "GB", "IE", "DE", "PL", "UA", "FR", "NL", "BE", "AT", "CH", "CZ", "DK", "NO", "SE", "IT", "LU"];
const h = (v) => Math.round(v * 100);
const grouped = {};
for (const c of cities.slice().sort((a, b) => b.population - a.population)) {
  if (!COUNTRIES.includes(c.country)) continue;
  const [lon, lat] = c.loc.coordinates;
  const admin = c.country === "US" || c.country === "GB" ? c.adminCode : "";
  ((grouped[c.country] ||= {})[admin] ||= []).push(`${c.name}|${h(lat)}|${h(lon)}`);
}
const places = {};
for (const [cc, admins] of Object.entries(grouped)) {
  places[cc] = Object.fromEntries(Object.entries(admins).map(([a, list]) => [a, list.join(";")]));
}

// Cities large enough to recognise with no state or country ("Philadelphia").
const major = cities.filter((c) => COUNTRIES.includes(c.country) && c.population > 250000)
  .sort((a, b) => b.population - a.population)
  .map((c) => `${c.name}|${h(c.loc.coordinates[1])}|${h(c.loc.coordinates[0])}`).join(";");

/* ---------- US counties: centre of each county's bounding box ---------- */
const us = load("us-atlas/counties-10m.json");
const FIPS = "01AL02AK04AZ05AR06CA08CO09CT10DE11DC12FL13GA15HI16ID17IL18IN19IA20KS21KY22LA23ME24MD25MA26MI27MN28MS29MO30MT31NE32NV33NH34NJ35NM36NY37NC38ND39OH40OK41OR42PA44RI45SC46SD47TN48TX49UT50VT51VA53WA54WV55WI56WY";
const stateOf = Object.fromEntries(FIPS.match(/\d\d[A-Z]{2}/g).map((s) => [s.slice(0, 2), s.slice(2)]));
const counties = {};
for (const f of topojson.feature(us, us.objects.counties).features) {
  const st = stateOf[String(f.id).padStart(5, "0").slice(0, 2)];
  if (!st || !f.geometry) continue;
  let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
  for (const [x, y] of rings(f.geometry).flat()) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  (counties[st] ||= []).push(`${f.properties.name}|${h((y0 + y1) / 2)}|${h((x0 + x1) / 2)}`);
}
for (const st of Object.keys(counties)) counties[st] = counties[st].join(";");

const out = fileURLToPath(new URL("../js/geo.js", import.meta.url));
writeFileSync(out,
  "// GENERATED FILE — public map data only (no family data). Regenerate: cd tools && npm run build:geo\n" +
  "// Natural Earth (public domain) · US Census (public domain) · GeoNames (CC BY 4.0)\n" +
  "window.FAMILY_GEO = " + JSON.stringify({ world: WORLD, map, places, major, counties }) + ";\n");
console.log("wrote js/geo.js");
