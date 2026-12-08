"""Build the static site and its catalog of published study documents."""
import json
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'dist'
STUDIES = ROOT / 'studies'


def clean(text):
    return ' '.join(text.split())


class StudyParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.metadata = {}
        self.fields = {}
        self.capture = None
        self.skip = None
        self.text = []

    def handle_starttag(self, tag, attributes):
        if self.skip:
            return
        attrs = dict(attributes)
        if tag == 'meta' and attrs.get('name'):
            self.metadata[attrs['name'].lower()] = clean(attrs.get('content') or '')
        if tag == 'script' and attrs.get('id') == 'study-questions' and attrs.get('type') == 'application/json':
            self.capture = tag
            self.fields[tag] = []
        elif tag in {'script', 'style', 'template', 'noscript'}:
            self.skip = tag
        elif tag in {'title', 'h1', 'p'}:
            self.capture = None if tag in self.fields else tag
            self.fields.setdefault(tag, [])

    def handle_endtag(self, tag):
        if self.skip == tag:
            self.skip = None
        elif not self.skip and self.capture == tag:
            self.capture = None

    def handle_data(self, data):
        if self.skip:
            return
        if self.capture:
            self.fields[self.capture].append(data)
        if self.capture != 'script':
            self.text.append(data)

    def field(self, tag):
        return clean(''.join(self.fields.get(tag, [])))

    def cards(self):
        try:
            data = json.loads(''.join(self.fields.get('script', [])))
        except ValueError:
            return []
        if not isinstance(data, list):
            return []
        cards = []
        for item in data:
            if isinstance(item, dict) and all(isinstance(item.get(key), str) and clean(item[key]) for key in ('question', 'answer')):
                cards.append({key: clean(item[key]) for key in ('question', 'answer')})
        return cards


def added_at(path):
    try:
        log = subprocess.check_output(
            ['git', 'log', '--diff-filter=A', '--format=%ct', '--', path.relative_to(ROOT).as_posix()],
            cwd=ROOT, text=True, stderr=subprocess.DEVNULL,
        ).splitlines()
        if log:
            return int(log[-1]) * 1000
    except (OSError, subprocess.CalledProcessError):
        pass
    return int(path.stat().st_mtime * 1000)


def index_study(path):
    parser = StudyParser()
    parser.feed(path.read_text(encoding='utf-8-sig', errors='replace'))
    parser.close()
    return {
        'title': parser.field('h1') or parser.field('title') or path.stem,
        'description': parser.metadata.get('description') or parser.field('p'),
        'category': parser.metadata.get('study-category') or ('LLM systems' if path == STUDIES / 'vllm-study-lab.html' else ''),
        'keywords': parser.metadata.get('keywords', ''),
        'text': clean(' '.join(parser.text)),
        'cards': parser.cards(),
        'name': path.name,
        'url': quote(path.relative_to(ROOT).as_posix()),
        'added': added_at(path),
    }


def main():
    target = OUTPUT / 'studies'
    if target.resolve() != target:
        raise RuntimeError('The dist/studies path must stay inside the project.')
    OUTPUT.mkdir(exist_ok=True)
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(STUDIES, target)
    for name in ('index.html', 'styles.css', 'theme.js', 'app.js', 'reader-outline.js'):
        shutil.copy2(ROOT / name, OUTPUT / name)
    outline = (ROOT / 'reader-outline.js').read_bytes()
    studies = []
    for path in sorted(STUDIES.rglob('*')):
        if path.is_file() and path.suffix.lower() in ('.html', '.htm'):
            studies.append(index_study(path))
            with (OUTPUT / path.relative_to(ROOT)).open('ab') as document:
                document.write(b'\n<script>\n' + outline + b'\n</script>\n')
    (OUTPUT / 'catalog.js').write_text('globalThis.studyCatalog = ' + json.dumps(studies) + ';\n', encoding='utf-8')
    print(f'Built {len(studies)} studies in {OUTPUT}')


if __name__ == '__main__':
    main()
