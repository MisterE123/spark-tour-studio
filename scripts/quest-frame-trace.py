"""Collect bounded Quest frame telemetry over ADB without recording video or waking the device.

Example: python scripts/quest-frame-trace.py --seconds 45 --out test-output/quest-trace
Use --adb and --serial to select a device. Optional --trace-processor points to the
official native Perfetto trace_processor_shell executable (with the query subcommand).
An exclusive new output directory prevents overwriting earlier evidence.
"""
import argparse
import collections
import csv
import datetime
import json
import pathlib
import re
import shutil
import subprocess
import time
import uuid

FIELDS = ['FPS', 'Prd', 'Tear', 'Early', 'Stale', 'Stale2/5/10/max', 'TW', 'App', 'GPU%', 'PoseAgeP95']
TIMELINE = 'android.surfaceflinger.frametimeline'


def parse_samples(raw, start, end, before, after):
    samples = []
    for line in raw.splitlines():
        sample = re.match(r'\s*([\d.]+)\s+(\d+)\s+\d+\s+\w\s+VrApi\s*:\s*(.*)', line)
        if not sample or not start <= float(sample[1]) <= end:
            continue
        fields = dict(part.split('=', 1) for part in sample[3].split(',') if '=' in part)
        if 'FPS' not in fields:
            continue
        pid = sample[2]
        names = {snapshot[pid] for snapshot in (before, after) if pid in snapshot}
        process = names.pop() if len(names) == 1 else ('ambiguous' if names else 'unknown')
        samples.append(dict(epoch=sample[1], pid=pid, process=process,
                            **{key: fields.get(key, '') for key in FIELDS}))
    return samples


def capture(args):
    adb = [args.adb] + (['-s', args.serial] if args.serial else [])
    def run(*params, timeout=10, **options):
        return subprocess.run([*adb, *params], text=True, errors='replace', capture_output=True,
                              timeout=timeout, check=True, **options).stdout
    def ps():
        lines = run('shell', 'ps', '-A', '-o', 'PID,NAME').splitlines()[1:]
        return dict(line.strip().split(None, 1) for line in lines if len(line.split(None, 1)) == 2)
    def clock():
        host_start = time.time()
        values = run('shell', 'date +%s.%N; cat /proc/uptime; date +%s.%N').splitlines()
        return dict(deviceEpochBefore=float(values[0]), bootSeconds=float(values[1].split()[0]),
                    deviceEpochAfter=float(values[2]), hostEpochBefore=host_start, hostEpochAfter=time.time())
    timeline = TIMELINE in run('shell', 'perfetto', '--query')
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    before = ps()
    start = clock()
    rawlog = out / 'vrapi.txt'
    remote = '/data/misc/perfetto-traces/quest-' + uuid.uuid4().hex + '.pftrace'
    warnings = []
    trace = out / 'timeline.pftrace'
    with rawlog.open('w', encoding='utf8') as raw:
        log = subprocess.Popen([*adb, 'logcat', '-v', 'epoch', '-T', '1', '-s', 'VrApi'], stdout=raw)
        try:
            if timeline:
                config = ('buffers { size_kb: 8192 fill_policy: RING_BUFFER }\n'
                          f'data_sources {{ config {{ name: "{TIMELINE}" }} }}\n'
                          'data_sources { config { name: "linux.process_stats" '
                          'process_stats_config { scan_all_processes_on_start: true } } }\n'
                          f'duration_ms: {args.seconds * 1000}\n')
                run('shell', 'perfetto', '--txt', '-c', '-', '-o', remote,
                    input=config, timeout=args.seconds + 16)
                run('pull', remote, str(trace), timeout=30)
            else:
                warnings.append('FrameTimeline source unavailable on this device.')
                time.sleep(args.seconds)
        finally:
            log.terminate()
            log.wait(timeout=6)
            if timeline:
                try:
                    run('shell', 'rm', '-f', remote)
                except (OSError, subprocess.SubprocessError) as error:
                    warnings.append(str(error))
    end = clock()
    rows = parse_samples(rawlog.read_text(encoding='utf8', errors='replace'), start['deviceEpochBefore'],
                         end['deviceEpochAfter'], before, ps())
    with (out / 'vrapi.csv').open('w', newline='', encoding='utf8') as f:
        writer = csv.DictWriter(f, fieldnames=['epoch', 'pid', 'process', *FIELDS])
        writer.writeheader()
        writer.writerows(rows)
    summary = dict(startClock=start, endClock=end, secondsRequested=args.seconds, frameTimelineAdvertised=timeline,
                   vrApiSamplesByProcess=dict(collections.Counter(row['process'] for row in rows)), warnings=warnings,
                   limits='FrameTimeline describes Android surfaces. VrApi samples identify their emitting process. '
                          'Neither directly identifies the scene pose or the image displayed to each eye.')
    if trace.exists() and args.trace_processor:
        sql = """SELECT p.pid, p.name AS process, f.layer_name, f.present_type, f.jank_type, COUNT(*) AS frames
                 FROM actual_frame_timeline_slice f LEFT JOIN process p ON f.upid=p.upid
                 GROUP BY 1,2,3,4,5 ORDER BY frames DESC"""
        result = subprocess.run([args.trace_processor, 'query', '--format', 'csv', str(trace), sql],
                                capture_output=True, text=True, timeout=60)
        if result.returncode:
            warnings.append('FrameTimeline analysis failed: '+result.stderr[-500:])
        else:
            (out/'timeline-surfaces.csv').write_text(result.stdout, encoding='utf8')
            summary['actualTimelineRows'] = sum(int(row['frames']) for row in csv.DictReader(result.stdout.splitlines()))
            details_sql = """SELECT f.ts AS trace_ts_ns, f.dur AS duration_ns, p.pid, p.name AS process,
                                    f.layer_name, f.present_type, f.jank_type, f.display_frame_token, f.surface_frame_token
                             FROM actual_frame_timeline_slice f LEFT JOIN process p ON f.upid=p.upid
                             ORDER BY f.ts"""
            with (out/'timeline-events.csv').open('w', encoding='utf8') as events:
                details = subprocess.run([args.trace_processor, 'query', '--format', 'csv', str(trace), details_sql],
                                         stdout=events, stderr=subprocess.PIPE, text=True, timeout=60)
            if details.returncode:
                warnings.append('Frame event detail query failed: '+details.stderr[-500:])
    elif trace.exists():
        warnings.append('Raw timeline saved. Pass --trace-processor to summarize surfaces.')
    (out/'summary.json').write_text(json.dumps(summary, indent=2), encoding='utf8')
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--seconds', type=int, choices=range(1, 601), default=60, metavar='1..600')
    parser.add_argument('--adb', default=shutil.which('adb') or 'adb')
    parser.add_argument('--serial')
    parser.add_argument('--trace-processor')
    parser.add_argument('--out', type=pathlib.Path, default=pathlib.Path('test-output') /
                        datetime.datetime.now().strftime('quest-frames-%Y%m%d-%H%M%S'))
    capture(parser.parse_args())
