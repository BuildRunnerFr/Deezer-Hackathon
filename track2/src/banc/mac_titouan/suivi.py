"""Durée et pic de mémoire vive d'une étape, sur Mac comme ailleurs.

`journal.Chrono` lit `peak_wset`, qui n'existe que sous Windows (sur Mac il rend la mémoire du
moment, pas le pic). Ici un fil relève la mémoire résidente (RSS) toutes les 0,1 s.

    with suivi.Etape("voisinage") as e:
        ...
    e.duree_s, e.pic_mo ; suivi.Etape.journal  # {nom: {"duree_s", "pic_rss_mo"}}
"""

import threading
import time

import psutil


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


class Etape:
    journal: dict = {}

    def __init__(self, nom: str, bavard: bool = True):
        self.nom = nom
        self.bavard = bavard

    def _surveiller(self):
        p = psutil.Process()
        while not self._fin.is_set():
            self.pic = max(self.pic, p.memory_info().rss)
            self._fin.wait(0.1)

    def __enter__(self):
        self.pic = psutil.Process().memory_info().rss
        self._fin = threading.Event()
        self._fil = threading.Thread(target=self._surveiller, daemon=True)
        self._fil.start()
        self._debut = time.perf_counter()
        if self.bavard:
            dire(f"début : {self.nom}")
        return self

    def __exit__(self, *_):
        self.duree_s = time.perf_counter() - self._debut
        self._fin.set()
        self._fil.join()
        self.pic = max(self.pic, psutil.Process().memory_info().rss)
        self.pic_mo = self.pic / 2**20
        Etape.journal[self.nom] = {
            "duree_s": round(self.duree_s, 1),
            "pic_rss_mo": round(self.pic_mo),
        }
        if self.bavard:
            dire(f"fin : {self.nom} ({self.duree_s:.1f} s, pic {self.pic_mo:.0f} Mo)")
