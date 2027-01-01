"""Writes vitals-help.html from Ronin Vitals' own help pages, so their text lives in one place.

Run after those change:  python scripts/build-vitals-help.py
Needs the Ronin_Vitals folder beside this one, and `Pillow`.
"""
import html
import re
import shutil
from pathlib import Path

from PIL import Image

SITE = Path(__file__).resolve().parent.parent
DOCS = SITE.parent / 'Ronin_Vitals' / 'RoninVitals' / 'Assets' / 'Docs'
IMAGES = SITE / 'images' / 'help-vitals'

GROUPS = [
    ('Errors and crashes', 'errors'), ('Logs', 'logs'), ('Devices and drivers', 'devices'),
    ('Drives and storage', 'drives'), ('Network and Wi-Fi', 'network'),
    ('Speed, heat and battery', 'performance'), ('Windows and updates', 'windows'),
    ('Sound, printers and sleep', 'sound'), ('Security', 'security'), ('About Ronin Vitals', 'vitals'),
]
# Built into Vitals but not released yet.
HELD_BACK = {'drives/05-analyzer-tools'}


def picture(name):
    """Copies one screenshot as WebP and returns its address and size."""
    with Image.open(DOCS / 'img' / f'{name}.png') as image:
        image.save(IMAGES / f'{name}.webp', 'WEBP', quality=82)
        return f'/images/help-vitals/{name}.webp', image.size


def image_tag(match):
    address, (width, height) = picture(match.group(1))
    return f'<img src="{address}" width="{width}" height="{height}" loading="lazy"'


def topic(path):
    slug = re.sub(r'^\d+-', '', path.stem)
    slug = f'{path.parent.name}-{slug}'
    body = path.read_text(encoding='utf-8')
    title = html.unescape(re.sub(r'<[^>]+>', '', re.search(r'<h1>(.*?)</h1>', body).group(1)))
    body = re.sub(r'<img src="img:([\w-]+)"', image_tag, body)
    body = body.replace('class="box"', 'class="admonition info"').replace('class="wrap"', 'class="table-wrap"')
    return slug, title, f'<article class="help-topic" id="{slug}">\n{body}\n</article>'


def change(page, old, new):
    if old not in page:
        raise SystemExit(f'help-template.html no longer has: {old}')
    return page.replace(old, new)


def main():
    shutil.rmtree(IMAGES, ignore_errors=True)
    IMAGES.mkdir(parents=True)
    menu, articles = [], []
    for group, folder in GROUPS:
        items = []
        for path in sorted((DOCS / folder).glob('*.html')):
            if f'{folder}/{path.stem}' in HELD_BACK:
                continue
            slug, title, article = topic(path)
            items.append(f'<li><a href="#{slug}" data-topic="{slug}">{html.escape(title)}</a></li>')
            articles.append(article)
        opened = '' if menu else ' open'
        menu.append(f'<details{opened}><summary>{group}</summary><ul>{"".join(items)}</ul></details>')

    page = (SITE / 'scripts' / 'help-template.html').read_text(encoding='utf-8')
    description = 'Guides from Ronin Vitals for finding and fixing problems on a Windows PC: crashes, drivers, drives, network, speed and security.'
    page = re.sub(r'<title>.*?</title>', '<title>Ronin Vitals help | Ronin Citadel</title>', page)
    page = re.sub(r'(<meta name="description" content=")[^"]*', rf'\g<1>{description}', page)
    page = re.sub(r'(<meta property="og:title" content=")[^"]*', r'\g<1>Ronin Vitals help | Ronin Citadel', page)
    page = change(page, 'href="https://ronincitadel.com/help">', 'href="https://ronincitadel.com/help/vitals">')
    page = change(page, 'content="https://ronincitadel.com/help">', 'content="https://ronincitadel.com/help/vitals">')
    page = change(page, "Written by scripts/build-help.py from Server Manager's guides",
                  "Written by scripts/build-vitals-help.py from Ronin Vitals' help pages")
    page = change(page, '<a class="btn btn-primary" href="/help" aria-current="page">', '<a class="btn btn-ghost" href="/help">')
    page = change(page, '<a class="btn btn-ghost" href="/help/vitals">',
                  '<a class="btn btn-primary" href="/help/vitals" aria-current="page">')
    page = change(page, 'placeholder="Search help" aria-label="Search help"',
                  'placeholder="Search Vitals help" aria-label="Search Vitals help"')
    page = page.replace('<!--MENU-->', '\n'.join(menu)).replace('<!--TOPICS-->', '\n'.join(articles))
    (SITE / 'vitals-help.html').write_text(page, encoding='utf-8', newline='\n')
    print(f'vitals-help.html: {len(articles)} topics, {len(list(IMAGES.iterdir()))} pictures')


if __name__ == '__main__':
    main()
