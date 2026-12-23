"""Save Google Scholar citation data as results/gs_data.json.

The Scholar ID comes from the command line, gs_id.txt, or GOOGLE_SCHOLAR_ID.
"""
import json
import os
import sys
from datetime import datetime
from pathlib import Path

from scholarly import scholarly

id_file = Path(__file__).with_name('gs_id.txt')
if len(sys.argv) > 1:
    gs_id = sys.argv[1].strip()
elif id_file.exists():
    gs_id = id_file.read_text(encoding='utf-8').strip()
else:
    gs_id = os.environ.get('GOOGLE_SCHOLAR_ID', '')
if not gs_id:
    sys.exit('ERROR: no Google Scholar ID given')

author = scholarly.search_author_id(gs_id)
scholarly.fill(author, sections=['basics', 'indices', 'counts', 'publications'])
if not author.get('publications') or 'citedby' not in author:
    sys.exit('ERROR: Google Scholar returned incomplete data; keeping the old file')

author['updated'] = str(datetime.now())
author['publications'] = {p['author_pub_id']: p for p in author['publications']}

out = Path('results')
out.mkdir(exist_ok=True)
badge = {'schemaVersion': 1, 'label': 'citations', 'message': str(author['citedby'])}
(out / 'gs_data.json').write_text(json.dumps(author, ensure_ascii=False), encoding='utf-8')
(out / 'gs_data_shieldsio.json').write_text(json.dumps(badge), encoding='utf-8')
print(f"{author['citedby']} citations, {len(author['publications'])} publications")
