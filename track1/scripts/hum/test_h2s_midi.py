"""Tests de h2s_midi.py, sur des MIDI fabriqués ici (aucune donnée).

Depuis la racine du dépôt : data/hum/py/bin/python -I track1/scripts/hum/test_h2s_midi.py
"""

import struct
import sys
import unittest
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import h2s_midi  # noqa: E402

h2s_midi.hum2song_path()
HAS_CLONE = (h2s_midi.H2S_DIR / "code").exists()


def varlen(n):
    out = [n & 0x7F]
    while n := n >> 7:
        out.insert(0, (n & 0x7F) | 0x80)
    return bytes(out)


def track(name, notes, channel=0):
    """notes : (hauteur, durée en ticks), jouées à la suite."""
    body = b"\x00\xff\x03" + varlen(len(name)) + name.encode()
    for pitch, ticks in notes:
        body += b"\x00" + bytes([0x90 | channel, pitch, 90]) + varlen(ticks) + bytes([0x80 | channel, pitch, 0])
    body += b"\x00\xff\x2f\x00"
    return b"MTrk" + struct.pack(">I", len(body)) + body


def midi(*tracks):
    return b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), 480) + b"".join(tracks)


TUNE = [(60 + k % 7, 480) for k in range(40)]


@unittest.skipUnless(HAS_CLONE, "clone hum2song absent (data/hum/h2s/code)")
class Midi(unittest.TestCase):
    def test_ticks_become_seconds(self):
        part = h2s_midi.read_midi(midi(track("x", TUNE)))[0]
        self.assertEqual(part["notes"][1], (0.5, 1.0, 61))  # 120 à la noire par défaut

    def test_named_track_wins_over_busier_track(self):
        parts = h2s_midi.read_midi(midi(track("Piano", TUNE * 3), track("Lead Vocal", TUNE, channel=1)))
        self.assertEqual(h2s_midi.vocal_part(parts)[1], "nom:Lead Vocal")

    def test_backing_vocals_are_not_the_melody(self):
        parts = h2s_midi.read_midi(midi(track("Backing Vocals", TUNE), track("Sax", TUNE * 2, channel=1)))
        self.assertEqual(h2s_midi.vocal_part(parts)[1], "mono")

    def test_drums_bass_range_and_chords_are_ignored(self):
        low = [(36 + k % 7, 480) for k in range(90)]
        parts = h2s_midi.read_midi(midi(track("Melody", TUNE, channel=9), track("low", low, channel=1)))
        self.assertIsNone(h2s_midi.vocal_part(parts))
        chords = [(0.0 + k, 1.0 + k, 60 + i) for k in range(20) for i in (0, 4, 7)]
        self.assertLess(h2s_midi.monophony(sorted(chords)), 0.5)

    def test_truncated_file_does_not_crash(self):
        data = midi(track("x", TUNE))
        self.assertTrue(h2s_midi.read_midi(data[:-20]))

    def test_windows_drop_repeats_and_respect_cap(self):
        h2s = h2s_midi.load_h2s()
        notes = np.array([(k * 0.5, k * 0.5 + 0.5, 60 + k % 7) for k in range(400)], dtype=np.float32)
        offsets = np.array([0, len(notes)])
        melodies = [{"a": 0, "dataset": "clean_midi"}] * 2
        every = h2s_midi.track_windows(melodies[:1], notes, offsets, h2s, 0)
        self.assertEqual(len(h2s_midi.track_windows(melodies, notes, offsets, h2s, 0)), len(every))
        self.assertLessEqual(len(h2s_midi.track_windows(melodies, notes, offsets, h2s, 5)), 5)


class Names(unittest.TestCase):
    def test_clean_name(self):
        self.assertEqual(h2s_midi.clean_name("Titre (Live) [2011] - Remastered 2011"), "Titre")
        self.assertEqual(h2s_midi.clean_name("Song feat. Someone"), "Song")

    def test_match_needs_both_names_and_duration(self):
        candidate = {"artist": "Presley, Elvis", "title": "Hound Dog", "durations": [135.0]}
        right = {"id": 1, "artist": "Elvis Presley", "title": "Hound Dog", "duration": 136, "rank": 5}
        self.assertEqual(h2s_midi.best_match(candidate, [right])[0], right)
        self.assertEqual(h2s_midi.best_match(candidate, [{**right, "duration": 200}]), (None, "durée"))
        self.assertEqual(h2s_midi.best_match(candidate, [{**right, "artist": "Tribute Band"}]), (None, "nom"))
        self.assertIsNotNone(h2s_midi.best_match({**candidate, "durations": []}, [{**right, "duration": 200}])[0])

    def test_wrong_midi_duration_keeps_only_the_annotated_melody(self):
        melodies = [{"dataset": "hooktheory", "a": 0}, {"dataset": "clean_midi", "a": 1}]
        entry = {"artist": "Queen", "title": "Innuendo", "durations": [100.0], "melodies": melodies}
        result = {"id": 1, "artist": "Queen", "title": "Innuendo", "duration": 390, "rank": 5}
        self.assertEqual(h2s_midi.match_entry(entry, [result]), (result, "", melodies[:1]))
        self.assertIsNone(h2s_midi.match_entry({**entry, "melodies": melodies[1:]}, [result])[0])

    def test_scores_by_track(self):
        vectors = np.eye(3, dtype=np.float32)
        tids, scores = h2s_midi.track_scores(vectors[1:2], np.array([7, 5, 7]), vectors)
        self.assertEqual(h2s_midi.rank_of(tids, scores, 5), 1)
        self.assertIsNone(h2s_midi.rank_of(tids, scores, 99))


if __name__ == "__main__":
    unittest.main()
