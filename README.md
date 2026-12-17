# House World

A mobile-first globe for discovering live house radio around the world.

## Run locally

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000.

For production deployments, set:

```bash
LEGAL_CONTACT_EMAIL=afterlifegains@gmail.com
```

`LEGAL_CONTACT_EMAIL` optionally overrides the default rights contact. Use
`BLOCKED_STATION_IDS` with a comma-separated list of Radio Browser station UUIDs to
disable specific stations after a server restart.

## What is included

- Globe.gl station map with country borders, zoom-aware clustering tuned for mobile, generous click targets, and a picker for stations sharing a location, backed by a paginated allowlist of house and supported adjacent dance genres with city/country geocoding
- Searchable station directory with country browsing as an alternative to the globe
- Server-side HTTP stream proxy for HTTPS deployments
- ICY metadata refreshes about every 10 seconds while tuned, with graceful fallbacks
- Screen-reader announcements for tuning, playback, and track changes; clear retry and random-tune actions when streams fail
- Random station tuning and a removable saved-station dropdown backed by local storage
- Switchable dark/light themes, initially following the system preference, with black-and-white foundations and restrained red, blue, and green accents
- Privacy and rights pages, with a configurable rights/takedown contact and station blocklist
- Local station time from geographic coordinates
- Installable PWA shell
- Animated Vanta ambience and GSAP transitions

The server caches the station catalog for 30 minutes.
