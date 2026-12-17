# House World

A globe of live house music radio. Tap a point, hear what that place is playing right now. Discovery of the unknown is the product: no tracklists, no on-demand library, no recommendation algorithm.

Solo dev project. Keep everything simple, cheap, and shippable by one person.

## Core Experience

- 3D globe with plotted radio stations (lat/long), subtle country borders, and zoom-aware station clustering that keeps dense regions tidy; station markers should have forgiving click targets, and clicking a cluster should offer a picker for its stations.
- Tap or spin to a station: globe spins there, stream plays, city and local time shown.
- One big "tune" button hops to a random live station.
- Support switchable dark and light themes, initially following the system preference; use black and white as the primary colors with red, blue, and green accents sparingly.
- Now-playing track title shown when the stream sends it, plus a "Who knows this?" action.
- Save a station locally and return to it later from a saved-station dropdown; saved stations can be removed.
- Provide a searchable station directory grouped by country as an accessible alternative to globe interaction.
- Announce station, playback, and now-playing changes to assistive technology; show clear retry and random-tune actions when a stream fails.
- Use a restrictive Content Security Policy, SRI for CDN scripts, DNS/IP validation for third-party streams, and a configurable station blocklist.
- Provide privacy, terms, attribution, and rights/takedown pages with a production-required contact address.
- "Follow the ID": once a track is named, link out to Bandcamp or Discogs.

## Stack

- Frontend: web app (PWA), Globe.gl (three.js) for the globe.
- Backend: small Node server.
- Station data: radio-browser.info API (free). Only include stations whose tags match the supported dance-music genres: house and its regional, classic, soulful, garage, disco, minimal, melodic, bass, and other subgenres; Amapiano, Gqom, Kwaito, club styles, breaks, jungle, drum and bass, dubstep, bass music, trap, techno, trance, hardcore, hardstyle, downtempo, chillout, trip-hop, IDM, synthwave, phonk, hyperpop, and the other explicitly supported adjacent genres. Query every supported genre with pagination, filter results against the same normalized tag allowlist, and exclude generic dance/electronic stations without a matching genre tag. Hide broken stations, geocode named coordinate-less stations, gently spread stations sharing a location, and include the full valid catalog with regional ordering.
- Playback: HTML audio element. Proxy http streams through the server to avoid mixed-content errors on HTTPS.
- Now-playing: read ICY metadata from streams via the server and refresh about every 10 seconds while tuned. Some stations won't send it; handle gracefully.
- Local time: determine the station's IANA timezone from its coordinates and display the current time, updating while tuned.

## MVP Scope

1. Globe with stations, tap to play.
2. Random tune button.
3. Now-playing + "Who knows this?".
4. Save stations locally, select a saved station to tune, and remove saved stations.

## Later (not now)

- Automatic track recognition (ACRCloud).
- Own 24/7 stream on AzuraCast with DJs you have permission from (check licensing in your country).

## Guidelines

- Prefer the simplest thing that works. Avoid new services unless required.
- Respect licensing: embed and link, never rehost.
- Never expose API keys client-side.
- Wrap external calls (stations, metadata, embeds) with timeouts and fallbacks; streams die often.
- Mobile first: the globe and controls must work well on a phone along with desktop web.
- Keep the main experience as a single-view dashboard; radio details and saved stations sit over the globe rather than creating a long landing page.
