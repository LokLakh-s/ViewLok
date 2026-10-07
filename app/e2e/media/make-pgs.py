#!/usr/bin/env python3
# Makes subtitles.sup, the PGS track (picture subtitles, as Blu-rays have them) the player's Jellyfin mock serves
# (e2e/mocks.ts, `pictureSubtitles`): two lines drawn as pictures, white with a black outline, on a 1920x1080 plane
# (the clip is 320x180: the same shape), each with its palette and an empty set to clear it. A few KB, no film in it.
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
LINES = [(1.0, 5.0, 'Sous-titres en image'), (6.0, 10.5, 'Dessinés par l’appli')]
# Palette: 0 transparent, then grey levels from the outline (black) to the letters (white), as Y Cr Cb A (BT.709).
LEVELS = 8


def segment(seconds, kind, data):
    pts = round(seconds * 90_000)
    return b'PG' + struct.pack('>IIBH', pts, 0, kind, len(data)) + data


def rle(rows):
    out = bytearray()
    for row in rows:
        i = 0
        while i < len(row):
            c = row[i]
            n = 1
            while i + n < len(row) and row[i + n] == c and n < 16383:
                n += 1
            if c != 0 and n < 3:
                out += bytes([c]) * n
            elif n < 64:
                out += bytes([0, n]) if c == 0 else bytes([0, 0x80 | n, c])
            else:
                out += bytes([0, 0x40 | (n >> 8), n & 0xFF]) if c == 0 else bytes([0, 0xC0 | (n >> 8), n & 0xFF, c])
            i += n
        out += b'\x00\x00'
    return bytes(out)


def picture(text):
    """The line as palette indexes: 0 around it, 1..LEVELS from black outline to white letters."""
    font = ImageFont.truetype(FONT, 64)
    left, top, right, bottom = font.getbbox(text, stroke_width=5)
    w, h = right - left + 8, bottom - top + 8
    alpha = Image.new('L', (w, h), 0)
    ImageDraw.Draw(alpha).text((4 - left, 4 - top), text, font=font, fill=255, stroke_width=5, stroke_fill=255)
    white = Image.new('L', (w, h), 0)
    ImageDraw.Draw(white).text((4 - left, 4 - top), text, font=font, fill=255)
    rows = []
    for y in range(h):
        row = []
        for x in range(w):
            a = alpha.getpixel((x, y))
            if a < 24:
                row.append(0)
            else:
                row.append(1 + round(white.getpixel((x, y)) / 255 * (LEVELS - 1)))
        rows.append(row)
    return w, h, rows, alpha


def main():
    out = bytearray()
    for n, (start, end, text) in enumerate(LINES):
        w, h, rows, _ = picture(text)
        x, y = (1920 - w) // 2, 1080 - 110 - h
        pcs = struct.pack('>HHBHBBBB', 1920, 1080, 0x10, n * 2, 0x80, 0, 0, 1) + struct.pack('>HBBHH', 0, 0, 0, x, y)
        wds = struct.pack('>BBHHHH', 1, 0, x, y, w, h)
        entries = [bytes([0, 16, 128, 128, 0])]
        for level in range(1, LEVELS + 1):
            luma = 16 + round((level - 1) / (LEVELS - 1) * (235 - 16))
            entries.append(bytes([level, luma, 128, 128, 255]))
        pds = bytes([0, 0]) + b''.join(entries)
        data = rle(rows)
        ods = struct.pack('>HBB', 0, 0, 0xC0) + (len(data) + 4).to_bytes(3, 'big') + struct.pack('>HH', w, h) + data
        out += segment(start, 0x16, pcs) + segment(start, 0x17, wds) + segment(start, 0x14, pds) + segment(start, 0x15, ods) + segment(start, 0x80, b'')
        clear = struct.pack('>HHBHBBBB', 1920, 1080, 0x10, n * 2 + 1, 0x00, 0, 0, 0)
        out += segment(end, 0x16, clear) + segment(end, 0x17, wds) + segment(end, 0x80, b'')
    path = Path(__file__).with_name('subtitles.sup')
    path.write_bytes(out)
    print(path.name, len(out), 'bytes')


main()
