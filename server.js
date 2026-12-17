import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup } from "node:dns/promises";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { find as findTimezones } from "geo-tz";
import ipaddr from "ipaddr.js";
import { hasSupportedStationGenre, stationGenreSearchTags } from "./station-genres.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const dataDir = join(root, "data");
const geocodeFile = join(dataDir, "geocodes.json");
const port = Number(process.env.PORT) || 3000;
const radioApi = "https://de1.api.radio-browser.info/json";
const geocodeApi = "https://geocoding-api.open-meteo.com/v1/search";
const stationCacheTtl = 1000 * 60 * 30;
const legalContactEmail =
  process.env.LEGAL_CONTACT_EMAIL?.trim() || "afterlifegains@gmail.com";
const blockedStationIds = new Set(
  (process.env.BLOCKED_STATION_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
);

let stationCache = { expiresAt: 0, stations: [] };
let metadataCache = new Map();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const securityHeaders = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'; upgrade-insecure-requests",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

const regionQuotas = {
  Europe: 36,
  "North America": 24,
  "South America": 14,
  Africa: 14,
  Asia: 20,
  Oceania: 12,
};

const regionCountries = {
  Europe: new Set([
    "albania",
    "belgium",
    "bulgaria",
    "estonia",
    "france",
    "germany",
    "hungary",
    "ireland",
    "italy",
    "latvia",
    "monaco",
    "poland",
    "romania",
    "slovenia",
    "switzerland",
    "the netherlands",
    "the russian federation",
    "the united kingdom of great britain and northern ireland",
    "türkiye",
    "ukraine",
  ]),
  "North America": new Set([
    "canada",
    "cuba",
    "mexico",
    "the united states of america",
    "united states",
  ]),
  "South America": new Set([
    "argentina",
    "brazil",
    "chile",
    "colombia",
    "ecuador",
    "peru",
    "uruguay",
  ]),
  Africa: new Set([
    "egypt",
    "ethiopia",
    "ghana",
    "kenya",
    "morocco",
    "nigeria",
    "south africa",
  ]),
  Asia: new Set([
    "china",
    "india",
    "indonesia",
    "japan",
    "philippines",
    "south korea",
    "thailand",
    "vietnam",
  ]),
  Oceania: new Set(["australia", "new zealand"]),
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    ...securityHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function parseUrl(request) {
  return new URL(request.url, `http://${request.headers.host || "localhost"}`);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function parseSafeUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (
      url.hostname === "localhost" ||
      url.hostname.endsWith(".localhost") ||
      url.hostname.endsWith(".local")
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function isPublicIp(address) {
  try {
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}

async function resolvePublicAddresses(url) {
  const hostname = url.hostname.startsWith("[")
    ? url.hostname.slice(1, -1)
    : url.hostname;
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicIp(address))) {
    throw new Error("Stream hostname is not publicly routable");
  }
  return addresses;
}

async function requestPinnedUrl(url, options, timeoutMs) {
  const parsedUrl = parseSafeUrl(url);
  if (!parsedUrl) throw new Error("Invalid stream URL");

  const addresses = await resolvePublicAddresses(parsedUrl);
  const address = addresses[0];
  const requestFn = parsedUrl.protocol === "https:" ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    let activeResponse = null;
    let settled = false;
    const controller = options.signal;
    const timeout = setTimeout(() => {
      const error = new Error("Stream request timed out");
      error.name = "TimeoutError";
      request.destroy(error);
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timeout);
      controller?.removeEventListener("abort", abort);
    };
    const abort = () => {
      const error = new Error("Stream request aborted");
      error.name = "AbortError";
      if (activeResponse) activeResponse.destroy(error);
      else request.destroy(error);
    };

    const request = requestFn(
      parsedUrl,
      {
        method: options.method || "GET",
        headers: options.headers,
        agent: false,
        autoSelectFamily: false,
        lookup: (_hostname, _lookupOptions, callback) =>
          callback(null, address.address, address.family),
      },
      (response) => {
        activeResponse = response;
        clearTimeout(timeout);
        response.once("end", cleanup);
        response.once("close", cleanup);
        if (!settled) {
          settled = true;
          resolve(response);
        }
      },
    );

    request.once("error", (error) => {
      cleanup();
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
    controller?.addEventListener("abort", abort, { once: true });
    if (controller?.aborted) abort();
    request.end();
  });
}

export async function fetchSafeUrl(url, options = {}, timeoutMs = 10000) {
  let currentUrl = parseSafeUrl(url);
  if (!currentUrl) throw new Error("Invalid stream URL");

  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const upstream = await requestPinnedUrl(
      currentUrl,
      {
        method: options.method || "GET",
        headers: options.headers,
        signal: options.signal,
      },
      timeoutMs,
    );
    const status = upstream.statusCode || 0;

    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = upstream.headers.location;
      upstream.destroy();
      if (!location || redirectCount === 5) {
        throw new Error("Stream redirect is unavailable");
      }
      let nextUrl;
      try {
        nextUrl = parseSafeUrl(new URL(location, currentUrl));
      } catch {
        nextUrl = null;
      }
      if (!nextUrl) throw new Error("Stream redirect is not allowed");
      currentUrl = nextUrl;
      continue;
    }

    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(upstream.headers),
      body: Readable.toWeb(upstream),
    };
  }

  throw new Error("Too many stream redirects");
}

function normalizeStation(station) {
  return {
    id: station.stationuuid,
    name: station.name?.trim() || "Untitled station",
    city: station.state?.trim() || station.country?.trim() || "",
    country: station.country?.trim() || "",
    latitude: Number(station.geo_lat),
    longitude: Number(station.geo_long),
    timezone: station.timezone || "",
    tags: station.tags?.split(/[,\s]+/).filter(Boolean).slice(0, 6) || [],
    codec: station.codec || "",
  };
}

function hasValidCoordinates(station) {
  const latitude = Number(station.geo_lat);
  const longitude = Number(station.geo_long);
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180 &&
    (latitude !== 0 || longitude !== 0)
  );
}

async function readGeocodes() {
  try {
    return JSON.parse(await readFile(geocodeFile, "utf8"));
  } catch {
    return {};
  }
}

async function writeGeocodes(geocodes) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(geocodeFile, `${JSON.stringify(geocodes, null, 2)}\n`);
}

async function resolveCoordinates(location, geocodes, fallbackLocation) {
  for (const query of [location, fallbackLocation].filter(Boolean)) {
    const key = query.toLowerCase();
    if (geocodes[key]) return geocodes[key];

    const response = await fetchWithTimeout(
      `${geocodeApi}?name=${encodeURIComponent(query)}&count=1&language=en&format=json`,
      {},
      8000,
    );
    if (!response.ok) throw new Error(`Geocoder returned ${response.status}`);

    const payload = await response.json();
    const result = payload.results?.[0];
    if (result && Number.isFinite(result.latitude) && Number.isFinite(result.longitude)) {
      const coordinates = {
        latitude: result.latitude,
        longitude: result.longitude,
      };
      geocodes[key] = coordinates;
      return coordinates;
    }
  }

  return null;
}

function spreadStations(stations) {
  const groups = new Map();

  for (const station of stations) {
    const key = `${station.latitude.toFixed(2)},${station.longitude.toFixed(2)}`;
    const group = groups.get(key) || [];
    group.push(station);
    groups.set(key, group);
  }

  return stations.map((station) => {
    const key = `${station.latitude.toFixed(2)},${station.longitude.toFixed(2)}`;
    const group = groups.get(key);
    const index = group.indexOf(station);
    if (group.length < 2) return station;

    const angle = (index / group.length) * Math.PI * 2;
    const radius = 0.08 + index * 0.025;
    return {
      ...station,
      latitude: Math.max(-90, Math.min(90, station.latitude + Math.sin(angle) * radius)),
      longitude: Math.max(
        -180,
        Math.min(180, station.longitude + Math.cos(angle) * radius),
      ),
    };
  });
}

function stationRegion(country) {
  const normalized = String(country || "").toLowerCase();
  return (
    Object.entries(regionCountries).find(([, countries]) => countries.has(normalized))?.[0] ||
    "Other"
  );
}

function selectBalancedStations(stations, limit = stations.length) {
  const groups = new Map();
  for (const station of stations) {
    const region = stationRegion(station.country);
    const group = groups.get(region) || [];
    group.push(station);
    groups.set(region, group);
  }

  const selected = [];
  const selectedIds = new Set();
  for (const [region, quota] of Object.entries(regionQuotas)) {
    for (const station of (groups.get(region) || []).slice(0, quota)) {
      selected.push(station);
      selectedIds.add(station.id);
    }
  }

  for (const station of stations) {
    if (selected.length >= limit) break;
    if (selectedIds.has(station.id)) continue;
    selected.push(station);
    selectedIds.add(station.id);
  }

  return selected.slice(0, limit);
}

async function getStations() {
  if (stationCache.expiresAt > Date.now()) {
    return stationCache.stations;
  }

  const pageSize = 1000;
  const concurrency = 8;
  const genreResults = [];
  for (let index = 0; index < stationGenreSearchTags.length; index += concurrency) {
    const batch = stationGenreSearchTags.slice(index, index + concurrency);
    genreResults.push(
      ...(await Promise.all(
        batch.map(async (tag) => {
          const rows = [];
          for (let offset = 0; ; offset += pageSize) {
            try {
              const response = await fetchWithTimeout(
                `${radioApi}/stations/bytag/${encodeURIComponent(tag.toLowerCase())}?hidebroken=true&limit=${pageSize}&offset=${offset}&order=clickcount&reverse=true`,
              );
              if (!response.ok) {
                throw new Error(`Radio Browser returned ${response.status}`);
              }

              const page = await response.json();
              rows.push(...page);
              if (page.length < pageSize) break;
            } catch (error) {
              return {
                tag,
                rows,
                error: `offset ${offset}: ${error.message}`,
              };
            }
          }
          return { tag, rows, error: null };
        }),
      )),
    );
  }

  const failedGenres = genreResults.filter((result) => result.error);
  if (failedGenres.length) {
    console.warn(
      `Radio Browser genre lookups incomplete: ${failedGenres.map(({ tag, error }) => `${tag} (${error})`).join("; ")}`,
    );
  }

  const rows = genreResults.flatMap((result) => result.rows);
  if (!rows.length) {
    throw new Error("Radio Browser returned no stations for the supported genres");
  }
  const unique = new Map();

  for (const row of rows) {
    if (
      !row.stationuuid ||
      blockedStationIds.has(row.stationuuid) ||
      !row.url_resolved ||
      !hasSupportedStationGenre(row.tags)
    ) {
      continue;
    }

    const station = normalizeStation(row);
    if (!unique.has(station.id)) {
      unique.set(station.id, {
        ...station,
        streamUrl: row.url_resolved,
        hasCoordinates: hasValidCoordinates(row),
      });
    }
  }

  if (!unique.size) {
    throw new Error("Radio Browser returned no valid stations for the supported genres");
  }

  const candidates = [...unique.values()];
  const locations = new Map();
  for (const station of candidates) {
    if (station.hasCoordinates) continue;
    const location = [station.city, station.country].filter(Boolean).join(", ");
    if (!location) continue;
    if (!locations.has(location)) locations.set(location, []);
    locations.get(location).push(station);
  }

  const geocodes = await readGeocodes();
  const resolvedLocations = await Promise.all(
    [...locations.keys()].map(async (location) => {
      try {
        return [
          location,
          await resolveCoordinates(location, geocodes, locations.get(location)[0]?.country),
        ];
      } catch (error) {
        console.error(`Geocoding failed for ${location}:`, error.message);
        return [location, null];
      }
    }),
  );
  await writeGeocodes(geocodes);
  const coordinatesByLocation = new Map(resolvedLocations);

  const locatedStations = candidates
    .map((station) => {
      if (station.hasCoordinates) {
        const { hasCoordinates, ...located } = station;
        return located;
      }

      const location = [station.city, station.country].filter(Boolean).join(", ");
      const coordinates = coordinatesByLocation.get(location);
      if (!coordinates) return null;
      const { hasCoordinates, ...located } = station;
      return { ...located, ...coordinates };
    })
    .filter(Boolean);

  const stationsWithTimezones = locatedStations.map((station) => ({
    ...station,
    timezone:
      station.timezone ||
      findTimezones(station.latitude, station.longitude)[0] ||
      "",
  }));
  const stations = selectBalancedStations(spreadStations(stationsWithTimezones));
  if (!stations.length) {
    throw new Error("No supported stations could be placed on the globe");
  }

  stationCache = { expiresAt: Date.now() + stationCacheTtl, stations };
  return stationCache.stations;
}

function getStation(id) {
  if (blockedStationIds.has(id)) return null;
  return stationCache.stations.find((station) => station.id === id);
}

function parseIcyMetadata(buffer) {
  const marker = Buffer.from("StreamTitle='");
  const start = buffer.indexOf(marker);
  if (start === -1) return null;

  const titleStart = start + marker.length;
  const end = buffer.indexOf(Buffer.from("';"), titleStart);
  if (end === -1) return null;

  return buffer.toString("utf8", titleStart, end).trim() || null;
}

async function readMetadata(station) {
  const cached = metadataCache.get(station.id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.title;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetchSafeUrl(station.streamUrl, {
      headers: {
        "Icy-MetaData": "1",
        "User-Agent": "HouseWorld/0.1",
      },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) return null;

    const interval = Number(response.headers.get("icy-metaint"));
    if (!interval) return null;

    const reader = response.body.getReader();
    let bytes = 0;
    let buffer = Buffer.alloc(0);

    while (bytes < interval * 3) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      buffer = Buffer.concat([buffer, Buffer.from(value)]).subarray(-16384);
      const title = parseIcyMetadata(buffer);
      if (title) {
        metadataCache.set(station.id, { title, expiresAt: Date.now() + 5000 });
        await reader.cancel();
        return title;
      }
    }

    return null;
  } catch (error) {
    if (error.name !== "AbortError") console.error("Metadata lookup failed:", error.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function proxyStream(request, response, station) {
  const controller = new AbortController();
  request.on("close", () => controller.abort());

  try {
    const upstream = await fetchSafeUrl(
      station.streamUrl,
      {
        headers: {
          "User-Agent": "HouseWorld/0.1",
          ...(request.headers.range ? { Range: request.headers.range } : {}),
          "Icy-MetaData": "0",
        },
        signal: controller.signal,
      },
      10000,
    );

    if (!upstream.ok || !upstream.body) {
      response.writeHead(502);
      response.end("Stream unavailable");
      return;
    }

    const headers = {
      ...securityHeaders,
      "Content-Type": upstream.headers.get("content-type") || "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (upstream.headers.get("content-length")) {
      headers["Content-Length"] = upstream.headers.get("content-length");
    }

    response.writeHead(upstream.status, headers);
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!response.write(Buffer.from(value))) {
        await new Promise((resolve) => response.once("drain", resolve));
      }
    }
    response.end();
  } catch (error) {
    if (!response.headersSent) {
      response.writeHead(502);
      response.end("Stream unavailable");
    } else {
      response.end();
    }
  }
}

async function serveStatic(request, response, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = join(publicDir, safePath);

  if (!filePath.startsWith(publicDir) || !existsSync(filePath)) {
    response.writeHead(404, securityHeaders);
    response.end("Not found");
    return;
  }

  let content = await readFile(filePath);
  if (filePath === join(publicDir, "legal.html")) {
    const contact = legalContactEmail;
    content = Buffer.from(
      content
        .toString("utf8")
        .replaceAll("{{LEGAL_CONTACT_EMAIL}}", contact.replace(/[&<>"']/g, (character) => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character]))
        .replaceAll("{{LEGAL_CONTACT_EMAIL_URL}}", encodeURIComponent(contact)),
    );
  }
  response.writeHead(200, {
    ...securityHeaders,
    "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
    "Cache-Control": extname(filePath) === ".html" ? "no-cache" : "public, max-age=86400",
  });
  response.end(content);
}

async function handleRequest(request, response) {
  const url = parseUrl(request);

  try {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    if (url.pathname === "/api/stations") {
      const stations = await getStations();
      sendJson(response, 200, stations.map(({ streamUrl, ...station }) => station));
      return;
    }

    if (url.pathname.startsWith("/api/stream/")) {
      await getStations();
      const station = getStation(decodeURIComponent(url.pathname.split("/").pop()));
      if (!station) {
        sendJson(response, 404, { error: "Station not found" });
        return;
      }
      await proxyStream(request, response, station);
      return;
    }

    if (url.pathname.startsWith("/api/metadata/")) {
      await getStations();
      const station = getStation(decodeURIComponent(url.pathname.split("/").pop()));
      if (!station) {
        sendJson(response, 404, { error: "Station not found" });
        return;
      }

      sendJson(response, 200, { title: await readMetadata(station) });
      return;
    }

    if (request.method === "GET") {
      await serveStatic(request, response, url.pathname);
      return;
    }

    sendJson(response, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error(error);
    sendJson(response, 500, { error: "The service is temporarily unavailable" });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer(handleRequest).listen(port, () => {
    console.log(`House World listening on http://localhost:${port}`);
  });
}
