#!/usr/bin/env python3
"""Run independently bounded NBM producers; a failed sibling cannot suppress valid output."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = {'daily': ('nbm-refresh.py', 'nbm-status.json'),
            'hourly': ('nbm-hourly-refresh.py', 'nbm-hourly-status.json')}
TIMEOUT = 630  # Per process, including final decode/write after its 600-second soft budget.
# The hourly producer's own retries are seconds apart, too short for a slow or rate-limited spell at
# NOMADS, and GitHub may not start another check for hours. So it gets one full second attempt, after
# NOAA's per-minute limit has had time to clear.
RETRIES = {'hourly': 1}
RETRY_WAIT = 75


def produce(directory, script, status_file, execute):
    path = directory/status_file
    path.unlink(missing_ok=True)  # A killed process cannot reuse a prior successful status.
    try:
        result = execute([sys.executable, str(ROOT/'tools'/script), '--output-dir', str(directory)],
                         timeout=TIMEOUT, check=False)
        report = json.loads(path.read_text())
        if result.returncode and report.get('status') != 'failed':
            raise ValueError('Producer exited without a reliable failure status')
        return report
    except Exception as error:
        return failure(directory, status_file, error)


def failure(directory, status_file, error):
    report = dict(status='failed', changed=False, checkedAt=datetime.now(timezone.utc).isoformat(),
                  error=f'{type(error).__name__}: {error}', resourceUsageIncomplete=True,
                  retainedPrevious=(directory/('nbm-range.json' if status_file == 'nbm-status.json' else 'nbm-hourly.json')).exists())
    (directory/status_file).write_text(json.dumps(report)+'\n')
    return report


def refresh(directory, execute=subprocess.run, sleep=time.sleep):
    directory.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    seeds = json.loads((directory/'nbm-seed-status.json').read_text()) if (directory/'nbm-seed-status.json').exists() else {}
    next_window = seeds.get('nextPublicationWindow')
    recover = seeds.get('recoverProduct')  # The one product still owed a publication in a used window.
    # Reuse the seed-time decision used to install/skip the decoder. A queued
    # invocation crossing the boundary must wait for a newly seeded check.
    if next_window and not recover:
        report = dict(status='deferred', nextPublicationWindow=next_window, products={},
                      requests=0, downloadBytes=0, elapsedSeconds=round(time.monotonic()-started, 3))
        (directory/'nbm-combined-status.json').write_text(json.dumps(report, indent=2)+'\n')
        return report
    outcomes, attempts = {}, []
    for name, (script, status_file) in PRODUCTS.items():
        if recover and name != recover:
            (directory/status_file).write_text('{"status":"skipped","changed":false}\n')
            continue
        if seeds.get(name, {}).get('status') == 'failed':
            report = failure(directory, status_file, ValueError('Retained pair could not be seeded: '+seeds[name]['error']))
            attempts.append(report)
        else:
            report = produce(directory, script, status_file, execute)
            attempts.append(report)
            for _ in range(RETRIES.get(name, 0)):
                if report['status'] != 'failed' or report.get('accessDenied'):
                    break
                sleep(RETRY_WAIT)
                first, report = report, produce(directory, script, status_file, execute)
                attempts.append(report)
                report = dict(report, previousAttempt=first)  # Keep the reason: the artifact is the only record.
        outcomes[name] = report
    ok = sum(p['status'] != 'failed' for p in outcomes.values())
    report = dict(status='ready' if ok == len(outcomes) else 'partial' if ok else 'failed', products=outcomes,
                  checkedAt=datetime.now(timezone.utc).isoformat(), elapsedSeconds=round(time.monotonic()-started, 3),
                  processTimeoutSeconds=TIMEOUT, resourceUsageIncomplete=any(p.get('resourceUsageIncomplete', False) for p in attempts),
                  downloadBytes=sum(p.get('downloadBytes', 0) for p in attempts),
                  requests=sum(p.get('requests', 0) for p in attempts))
    (directory/'nbm-combined-status.json').write_text(json.dumps(report, indent=2)+'\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True)
    args = parser.parse_args()
    result = refresh(args.output_dir)
    print(json.dumps(result, indent=2))
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
            output.write('publishable='+str(result['status'] in ('ready', 'partial')).lower()+'\n')
    # Partial output continues to the independent publisher; it reports degraded runs.
    raise SystemExit(result['status'] == 'failed')
