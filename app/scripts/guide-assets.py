#!/usr/bin/env python3
"""The guide's pictures, from the captures of guide-shots.spec.ts, the core's and the private bricks'
(e2e/screenshots/guide/<id>-<theme>.png and .json) to what the app ships: assets/guide/<id>-<theme>.webp,
src/lib/guideShots.ts (each picture's shape and marks) and src/ui/guide/shotImages.ts (the files, by theme); a brick's, in
its own folder: guide/shots.ts and guide/images.ts. Run by `npm run guide:shots`, after the captures.

Needs Pillow. A picture is at most WIDTH pixels wide (twice the points it is shown at, at most)."""

import json
import pathlib
import sys

from PIL import Image

APP = pathlib.Path(__file__).resolve().parent.parent
SRC = APP / 'e2e' / 'screenshots' / 'guide'
OUT = APP / 'assets' / 'guide'
WIDTH = 1600
THEMES = ('dark', 'light')


def main() -> int:
    metas = {}
    for path in sorted(SRC.glob('*.json')):
        meta = json.loads(path.read_text())
        metas.setdefault(meta['id'], {})[meta['theme']] = meta
    if not metas:
        print(f'no captures in {SRC}: run the captures first', file=sys.stderr)
        return 1
    for shot, by_theme in metas.items():
        missing = [t for t in THEMES if t not in by_theme]
        if missing:
            print(f'{shot}: no {", ".join(missing)} capture', file=sys.stderr)
            return 1
        if len(by_theme['dark']['marks']) != len(by_theme['light']['marks']):
            print(f'{shot}: not the same marks in both themes', file=sys.stderr)
            return 1

    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('*.webp'):
        old.unlink()
    total = 0
    pixels = {}
    for shot in metas:
        for theme in THEMES:
            img = Image.open(SRC / f'{shot}-{theme}.png').convert('RGB')
            if img.width > WIDTH:
                img = img.resize((WIDTH, round(img.height * WIDTH / img.width)), Image.LANCZOS)
            pixels[shot] = img.width
            target = OUT / f'{shot}-{theme}.webp'
            img.save(target, 'WEBP', quality=80, method=6)
            total += target.stat().st_size

    def shapes(ids):
        lines = []
        for shot in ids:
            dark = metas[shot]['dark']
            marks = ', '.join('[' + ', '.join(f'{v:g}' for v in m) + ']' for m in dark['marks'])
            lines.append(f"  '{shot}': {{ ratio: {dark['width'] / dark['height']:.4f}, px: {pixels[shot]}, marks: [{marks}] }},\n")
        return ''.join(lines)

    def files(ids, root):
        return ''.join(
            f"  '{shot}': {{ dark: require('{root}/assets/guide/{shot}-dark.webp'), light: require('{root}/assets/guide/{shot}-light.webp') }},\n"
            for shot in ids)

    by_brick = {}
    for shot in sorted(metas):
        by_brick.setdefault(metas[shot]['dark'].get('brick'), []).append(shot)
    for brick, ids in by_brick.items():
        if brick:
            folder = APP / 'src' / 'private' / brick / 'guide'
            folder.mkdir(parents=True, exist_ok=True)
            (folder / 'shots.ts').write_text(
                '// The pictures of this brick\'s chapter of the guide, as lib/guideShots.ts has the core\'s. Made by\n'
                '// scripts/guide-assets.py from e2e/private/guide-shots.spec.ts: not edited by hand.\n\n'
                'export const SHOTS = {\n' + shapes(ids) + '} as const;\n\n'
                'export type ShotId = keyof typeof SHOTS;\n')
            (folder / 'images.ts').write_text(
                '// The pictures of this brick\'s chapter of the guide, in the dark and the light theme. Made by scripts/guide-assets.py: not\n'
                '// edited by hand.\n\n'
                "import type { ShotId } from './shots';\n\n"
                'export const IMAGES: Record<ShotId, { dark: number; light: number }> = {\n' + files(ids, '../../../..') + '};\n')
            continue
        (APP / 'src' / 'lib' / 'guideShots.ts').write_text(
            '// The guide\'s pictures: each one\'s width over its height, its width in pixels (twice the points it was taken at, at\n'
            '// most), and its numbered marks (left, top, width, height, as fractions of the picture). Made by\n'
            '// scripts/guide-assets.py from e2e/guide-shots.spec.ts: not edited by hand.\n\n'
            'export const GUIDE_SHOTS = {\n' + shapes(ids) + '} as const;\n\n'
            'export type GuideShotId = keyof typeof GUIDE_SHOTS;\n')
        (APP / 'src' / 'ui' / 'guide').mkdir(parents=True, exist_ok=True)
        (APP / 'src' / 'ui' / 'guide' / 'shotImages.ts').write_text(
            '// The guide\'s pictures, in the dark and the light theme. Made by scripts/guide-assets.py: not edited by hand.\n\n'
            "import type { GuideShotId } from '@/lib/guideShots';\n\n"
            'export const SHOT_IMAGES: Record<GuideShotId, { dark: number; light: number }> = {\n' + files(ids, '../../..') + '};\n')
    print(f'{len(metas)} pictures, {len(metas) * 2} files, {total / 1e6:.1f} MB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
