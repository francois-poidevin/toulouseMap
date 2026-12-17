# SNCF stations board + scheduled live trains

## Intent
Make the map reflect real SNCF service around Toulouse: a clickable station list with departures, and real trains moving on the track.

## Goals
- Station list: button per SNCF stop in the area; click jumps the camera there and shows next ~8 departures (time, train id, destination, delay).
- Scheduled trains drawn alongside the existing random trains, positioned from timetable + live delay, with a label above (e.g. `TER 865432`).
- Live delays refreshed every 60 s; fallback to schedule if the feed fails.

## Non-goals
Metro/tram (Tisséo), true GPS positions, runtime GTFS parsing, weekly refresh automation (maybe later).

## Constraints
No runtime deps, no bundler, relative URLs, Node >= 22. Generated data is committed in `public/data`.

## Approaches
A) Precompute at build time (chosen): `scripts/gtfs.mjs` filters SNCF GTFS to trips stopping in the extent, snaps consecutive stop pairs onto the `rail.json` graph, writes `public/data/trains.json`. Browser fetches only GTFS-RT trip updates.
B) Parse GTFS in the browser: rejected (~60 MB).

## Decisions
- Sources: SNCF GTFS (eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip), GTFS-RT https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates (CORS open).
- Station list from GTFS stops (not the OSM ones). Times Europe/Paris, service days from calendar_dates (~60 days kept).
- Label: type + number from `trip_headsign`.
- Position: time interpolation between two stops along snapped track; not drawn outside the extent.
- Known limit: timetable expires; rebuild needed.

## Revision (2026-12-17, after review)
Approach changed to **live feed only**: no `trains.json`, no GTFS build step. GTFS-RT polled every 2 min; stations and names through the SNCF open-data REST API; the board covers only what the feed announces (~next hour). Supersedes the Approaches/Decisions above where they conflict.
