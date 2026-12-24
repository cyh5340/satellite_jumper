#!/usr/bin/env python3
"""Download current orbital elements from CelesTrak and write the site's data file.

Usage:  python3 scripts/update_data.py data/objects.csv

Runs in GitHub Actions every 6 hours (see .github/workflows/deploy.yml). Standard library only.

CelesTrak asks for at most one download of each group per update cycle (about every 2 hours)
and for clients to stop at the first error, so this script requests each group once, pauses
between requests, and gives up on any HTTP error instead of retrying. The old file is kept
whenever a run fails.

To build from files on disk instead (testing), set CELESTRAK_DIR to a folder holding
<group>.json files in CelesTrak's OMM JSON format.
"""
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timezone

URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP={}&FORMAT=json'
USER_AGENT = 'satellite_jumper (https://github.com/cyh5340/satellite_jumper)'

# Everything we draw: active payloads, plus the four big debris clouds ("space junk").
ACTIVE = 'active'
JUNK = ['cosmos-1408-debris', 'fengyun-1c-debris', 'iridium-33-debris', 'cosmos-2251-debris']

# Groups used only to label what each active satellite is.
GROUP_CAT = {
    'stations': 'stations',
    'starlink': 'starlink',
    'oneweb': 'constellations', 'kuiper': 'constellations', 'qianfan': 'constellations',
    'hulianwang': 'constellations', 'iridium-NEXT': 'constellations', 'globalstar': 'constellations',
    'orbcomm': 'constellations',
    'gnss': 'navigation', 'sbas': 'navigation',
    'weather': 'earth', 'resource': 'earth', 'sarsat': 'earth', 'dmc': 'earth',
    'planet': 'earth', 'spire': 'earth', 'argos': 'earth',
    'geo': 'comms', 'intelsat': 'comms', 'ses': 'comms', 'eutelsat': 'comms', 'telesat': 'comms',
    'x-comm': 'comms', 'other-comm': 'comms',
}
BRIGHT = 'visual'  # CelesTrak's list of the brightest objects
PRIORITY = ['stations', 'starlink', 'constellations', 'navigation', 'earth', 'comms']

MAX_AGE_LEO_DAYS = 14   # low orbits drift quickly once their elements get old
MAX_AGE_HIGH_DAYS = 60
MIN_ROWS = 5000         # refuse to publish an obviously broken download

COLUMNS = ['id', 'name', 'cat', 'epoch', 'n', 'e', 'i', 'raan', 'argp', 'M', 'bstar', 'ndot', 'nddot', 'bright']


def fetch(group, required):
    """Return the group's records, [] if CelesTrak has no such group, or exit on any HTTP error."""
    local = os.environ.get('CELESTRAK_DIR')
    if local:
        path = os.path.join(local, group + '.json')
        if not os.path.exists(path):
            if required:
                sys.exit(f'missing {path}')
            print(f'  {group}: not found, skipped')
            return []
        with open(path) as fh:
            body = fh.read()
    else:
        req = urllib.request.Request(URL.format(group), headers={'User-Agent': USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                body = res.read().decode('utf-8')
        except urllib.error.HTTPError as err:
            sys.exit(f'CelesTrak refused {group}: HTTP {err.code} {err.reason}. Stopping, as its usage policy asks.')
        except urllib.error.URLError as err:
            sys.exit(f'Could not reach CelesTrak for {group}: {err.reason}')
        time.sleep(1.5)
    try:
        data = json.loads(body)
    except ValueError:
        # CelesTrak answers an unknown group with a short text message instead of JSON.
        if required:
            sys.exit(f'{group}: unexpected answer: {body[:120]!r}')
        print(f'  {group}: no data ({body[:60].strip()!r}), skipped')
        return []
    if not isinstance(data, list):
        sys.exit(f'{group}: unexpected JSON')
    print(f'  {group}: {len(data)}')
    return data


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = sys.argv[1]
    now = datetime.now(timezone.utc)

    print('Downloading from CelesTrak' if not os.environ.get('CELESTRAK_DIR') else 'Reading local files')
    records, junk_ids, groups = {}, set(), {}

    def take(rows, group):
        for r in rows:
            n, ep = r.get('NORAD_CAT_ID'), r.get('EPOCH')
            if not isinstance(n, int) or not isinstance(ep, str):
                continue
            groups.setdefault(n, set()).add(group)
            if n not in records or ep > records[n]['EPOCH']:
                records[n] = r

    take(fetch(ACTIVE, True), ACTIVE)
    for g in JUNK:
        rows = fetch(g, False)
        take(rows, g)
        junk_ids.update(r['NORAD_CAT_ID'] for r in rows if isinstance(r.get('NORAD_CAT_ID'), int))
    for g in list(GROUP_CAT) + [BRIGHT]:
        for r in fetch(g, False):
            n = r.get('NORAD_CAT_ID')
            if n in records:
                groups[n].add(g)

    rows, stale = [], 0
    for n, r in records.items():
        gs = groups[n]
        if ACTIVE not in gs and n not in junk_ids:
            continue
        try:
            mm = float(r['MEAN_MOTION'])
            epoch = datetime.fromisoformat(r['EPOCH']).replace(tzinfo=timezone.utc)
        except (KeyError, ValueError):
            continue
        age = (now - epoch).total_seconds() / 86400
        if mm <= 0 or age > (MAX_AGE_LEO_DAYS if mm > 11.25 else MAX_AGE_HIGH_DAYS):
            stale += 1
            continue
        name = ' '.join(str(r.get('OBJECT_NAME', '')).replace(',', ' ').split())
        if n in junk_ids and ACTIVE not in gs:
            cat = 'junk'
        else:
            cats = {GROUP_CAT[g] for g in gs if g in GROUP_CAT}
            if name.startswith('STARLINK'):
                cats.add('starlink')
            cat = next((c for c in PRIORITY if c in cats), 'other')
            if cat == 'other' and 0.95 < mm < 1.05:
                cat = 'comms'
        rows.append([n, name, cat, r['EPOCH'], r['MEAN_MOTION'], r['ECCENTRICITY'], r['INCLINATION'],
                     r['RA_OF_ASC_NODE'], r['ARG_OF_PERICENTER'], r['MEAN_ANOMALY'], r['BSTAR'],
                     r['MEAN_MOTION_DOT'], r['MEAN_MOTION_DDOT'], 1 if BRIGHT in gs else ''])

    if len(rows) < MIN_ROWS:
        sys.exit(f'Only {len(rows)} objects; keeping the old data file.')
    rows.sort(key=lambda x: x[0])
    tmp = out + '.tmp'
    with open(tmp, 'w', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(COLUMNS)
        w.writerows(rows)
    os.replace(tmp, out)

    epochs = sorted(r[3] for r in rows)
    print(f'Wrote {len(rows)} objects to {out} ({stale} skipped as stale).')
    print('By group:', dict(Counter(r[2] for r in rows).most_common()))
    print('Median orbit epoch:', epochs[len(epochs) // 2])


if __name__ == '__main__':
    main()
