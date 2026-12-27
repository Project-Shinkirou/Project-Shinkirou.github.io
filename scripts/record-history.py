"""Refresh the public provenance index from a reviewed shinki-metadata revision."""
from pathlib import Path
import json
import subprocess
import sys

repo, revision = sys.argv[1:]
def git(*args):
    return subprocess.check_output(['git','-C',repo,*args], encoding='utf-8')

revision = git('rev-parse', '--verify', revision+'^{commit}').strip()
events = {}
for line in git('log', '--no-merges','--format=@%H %cs %an','--name-only',revision,
                '--','compatibility','patches/entries','patches/catalog-v3').splitlines():
    if line.startswith('@'):
        sha, date, author = line[1:].split(' ',2)
    elif line.endswith('.json'):
        parts = line.split('/')
        if parts[0]=='compatibility' and len(parts)==6:
            key = '/'.join(parts[2:5])
        elif parts[0]=='patches':
            key = Path(line).stem
        else:
            continue
        event = [date,sha,author if author in {'2018wzh'} else '']
        if event not in events.setdefault(key,[]):
            events[key].append(event)
target=Path(__file__).resolve().parents[1]/'src/lib/record-history.json'
target.write_text(json.dumps(dict(revision=revision,events=events),sort_keys=True,indent=2)+'\n',encoding='utf-8')
print(len(events),'records')
