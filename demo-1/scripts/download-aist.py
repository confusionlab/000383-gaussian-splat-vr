"""Select the longest non-ignored ballet jazz take in the official AIST++ release.

Requires Python 3 + numpy and ffmpeg. Source downloads stay in the ignored cache.
Read https://aistdancedb.ongaaccel.jp/terms_of_use/ before using the music/video.
"""
import argparse
import hashlib
import json
import pickle
import subprocess
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/aist'
CACHE.mkdir(parents=True, exist_ok=True)
RELEASE = 'https://github.com/google/aistplusplus_dataset/releases/download/v1.0'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--id', help='Choose a specific non-ignored ballet jazz take; default is the longest.')
args = parser.parse_args()


def download(url, path):
    if not path.exists():
        print(f'Downloading {url}', flush=True)
        temporary = path.with_suffix(path.suffix + '.download')
        urllib.request.urlretrieve(url, temporary)
        temporary.replace(path)
    return path


def sha256(path):
    return hashlib.file_digest(path.open('rb'), 'sha256').hexdigest()


archive = download(f'{RELEASE}/motions.zip', CACHE / 'motions.zip')
ignore_file = download(f'{RELEASE}/ignore_list.txt', CACHE / 'ignore_list.txt')
ignored = set(ignore_file.read_text().split())
ranking = []
with zipfile.ZipFile(archive) as z:
    for member in z.namelist():
        # Skip macOS resource forks. These are trusted, official numpy pickles.
        if not member.startswith('motions/gJB_') or not member.endswith('.pkl'):
            continue
        data = pickle.loads(z.read(member))
        name = Path(member).stem
        ranking.append(dict(id=name, frames=len(data['smpl_poses']),
                            seconds=len(data['smpl_poses']) / 60,
                            ignored=name in ignored, file=member))
    ranking.sort(key=lambda row: (-row['frames'], row['id']))
    selected = next((row for row in ranking if not row['ignored'] and (not args.id or row['id'] == args.id)), None)
    if selected is None:
        raise ValueError(f'No usable ballet jazz take: {args.id}')
    raw = z.read(selected['file'])
    (CACHE / (f'{args.id}.pkl' if args.id else 'selected.pkl')).write_bytes(raw)
    data = pickle.loads(raw)

music_id = selected['id'].split('_')[4]
video_id = selected['id'].replace('cAll', 'c01')
music_url = f'https://aistdancedb.ongaaccel.jp/v1.0.0/audio/wav/{music_id}.wav'
video_url = f'https://aistdancedb.ongaaccel.jp/v1.0.0/video/10M/{video_id}.mp4'
music = download(music_url, CACHE / f'{music_id}.wav')
download(video_url, CACHE / f'{video_id}.mp4')
audio_relative = f'audio/aist-{selected["id"]}.m4a'
audio_path = ROOT / 'public' / audio_relative
audio_path.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(music),
                '-t', str(selected['seconds']), '-c:a', 'aac', '-b:a', '192k',
                '-movflags', '+faststart', str(audio_path)], check=True)

output = dict(
    selection=selected, ranking=ranking,
    poses=np.asarray(data['smpl_poses']).reshape(-1, 24, 3).tolist(),
    translations=np.asarray(data['smpl_trans']).tolist(),
    scale=float(np.asarray(data['smpl_scaling']).item()),
    provenance=dict(archiveUrl=f'{RELEASE}/motions.zip', archiveSha256=sha256(archive),
                    pickleSha256=hashlib.sha256(raw).hexdigest(),
                    ignoreListSha256=sha256(ignore_file), musicUrl=music_url,
                    musicSha256=sha256(music), videoUrl=video_url,
                    audioPath=audio_relative, audioSha256=sha256(audio_path)),
)
(CACHE / (f'{args.id}.json' if args.id else 'selected.json')).write_text(json.dumps(output) + '\n')
(CACHE / 'ballet-jazz-ranking.json').write_text(json.dumps(ranking, indent=2) + '\n')
print(f"Selected {selected['id']}: {selected['frames']} frames, {selected['seconds']:.3f}s; "
      f"{len(ranking)} ballet jazz takes scanned, "
      f"longest available: {ranking[0]['seconds']:.3f}s.")
