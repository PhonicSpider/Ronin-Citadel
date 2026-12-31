"""Writes help.html from Server Manager's guides, so their text lives in one place.

Run after the guides change:  python scripts/build-help.py
Needs the Ronin_Server_Manager folder beside this one, and `markdown`,
`pymdown-extensions` and `Pillow`.
"""
import html
import posixpath
import re
import shutil
from pathlib import Path

import markdown
from PIL import Image

SITE = Path(__file__).resolve().parent.parent
DOCS = SITE.parent / 'Ronin_Server_Manager' / 'docs'
IMAGES = SITE / 'images' / 'help'
GITHUB_DOCS = 'https://phonicspider.github.io/Ronin-Server-Manager/'

GAMES = sorted(p.stem for p in (DOCS / 'servers').glob('*.md') if p.stem != 'index')
GROUPS = [
    ('Getting started', [('getting-started', 'getting-started.md', 'Install Server Manager')]),
    ('Citadel on the web', [('portal', 'portal.md', 'Connect and control from anywhere')]),
    ('Looking after servers', [('upkeep', 'upkeep.md', 'Backups, updates and schedules'),
                               ('history', 'history.md', 'Player and performance history'),
                               ('troubleshooting', 'troubleshooting.md', 'Troubleshooting')]),
    ('Game guides', [('games', 'servers/index.md', 'All games')]
                    + [(g, f'servers/{g}.md', None) for g in GAMES]),
]
SLUGS = {file: slug for _, topics in GROUPS for slug, file, _ in topics}


def picture(source):
    """Copies one picture (screenshots as WebP, SVG as it is) and returns its address and size."""
    path = DOCS / source
    stem = '-'.join(Path(source).with_suffix('').parts[-2:])
    if path.suffix.lower() == '.svg':
        # Pillow cannot open SVG. Its shape comes from the viewBox.
        shutil.copyfile(path, IMAGES / f'{stem}.svg')
        box = re.search(r'viewBox="([^"]+)"', path.read_text(encoding='utf-8'))
        size = tuple(round(float(n)) for n in box.group(1).replace(',', ' ').split()[2:]) if box else (96, 96)
        return f'/images/help/{stem}.svg', size
    name = stem + '.webp'
    with Image.open(path) as image:
        image.save(IMAGES / name, 'WEBP', quality=82)
        return f'/images/help/{name}', image.size


def link(target, file, slug):
    """A link inside the guides becomes an anchor on the help page."""
    if re.match(r'(https?:|mailto:)', target):
        return f'href="{target}" rel="noopener" target="_blank"'
    path, _, anchor = target.partition('#')
    other = SLUGS.get(posixpath.normpath(posixpath.join(posixpath.dirname(file), path))) if path else slug
    if not other and re.match(r'(contributing|discord-int)', posixpath.normpath(posixpath.join(posixpath.dirname(file), path))):
        # Contributor pages stay on GitHub.
        page = posixpath.normpath(posixpath.join(posixpath.dirname(file), path))[:-3]
        return f'href="{GITHUB_DOCS}{page}/" rel="noopener" target="_blank"'
    if not other:
        raise SystemExit(f'{file}: nothing on the help page matches {target}')
    return f'href="#{other}--{anchor}"' if anchor else f'href="#{other}"'


def topic(slug, file, label):
    text = (DOCS / file).read_text(encoding='utf-8')
    body = markdown.markdown(
        text,
        extensions=['admonition', 'tables', 'attr_list', 'md_in_html', 'toc',
                    'pymdownx.details', 'pymdownx.superfences', 'pymdownx.tabbed'],
        extension_configs={'pymdownx.tabbed': {'alternate_style': False}},
    )
    title = label or html.unescape(re.sub(r'<[^>]+>', '', re.search(r'<h1[^>]*>(.*?)</h1>', body).group(1)))

    def image(match):
        tag = match.group(0)
        source = re.search(r'src="([^"]+)"', tag).group(1)
        address, (width, height) = picture(posixpath.normpath(posixpath.join(posixpath.dirname(file), source)))
        shown = re.search(r'width="(\d+)"', tag)
        if shown:
            width, height = int(shown.group(1)), round(height * int(shown.group(1)) / width)
        alt = re.search(r'alt="([^"]*)"', tag).group(1)
        return f'<img src="{address}" alt="{alt}" width="{width}" height="{height}" loading="lazy">'

    body = re.sub(r'<img [^>]+>', image, body)
    body = re.sub(r'href="([^"]*)"',
                  lambda m: m.group(0) if m.group(1).startswith('#__tabbed') else link(m.group(1), file, slug), body)
    # Ids repeat between guides, so each carries its topic's name.
    body = re.sub(r'(id|for|name)="([^"]+)"', lambda m: f'{m.group(1)}="{slug}--{m.group(2)}"', body)
    body = body.replace(f'href="#__tabbed', f'href="#{slug}--__tabbed')
    body = body.replace('<table>', '<div class="table-wrap"><table>').replace('</table>', '</table></div>')
    return title, f'<article class="help-topic" id="{slug}">\n{body}\n</article>'


def main():
    shutil.rmtree(IMAGES, ignore_errors=True)
    IMAGES.mkdir(parents=True)
    menu, articles = [], []
    for group, topics in GROUPS:
        items = []
        if group == 'Getting started':
            items.append('<li><a href="/get-started">Set up Ronin Citadel</a></li>')
        for slug, file, label in topics:
            title, article = topic(slug, file, label)
            items.append(f'<li><a href="#{slug}" data-topic="{slug}">{html.escape(title)}</a></li>')
            articles.append(article)
        opened = '' if group == 'Game guides' else ' open'
        menu.append(f'<details{opened}><summary>{group}</summary><ul>{"".join(items)}</ul></details>')
    page = (SITE / 'scripts' / 'help-template.html').read_text(encoding='utf-8')
    page = page.replace('<!--MENU-->', '\n'.join(menu)).replace('<!--TOPICS-->', '\n'.join(articles))
    (SITE / 'help.html').write_text(page, encoding='utf-8', newline='\n')
    print(f'help.html: {len(articles)} topics, {len(list(IMAGES.iterdir()))} pictures')


if __name__ == '__main__':
    main()
