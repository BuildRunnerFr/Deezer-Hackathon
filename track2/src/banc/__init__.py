"""Banc de test local pour le défi de complétion de playlist (track 2)."""

import os

# OpenBLAS ouvre un fil par cœur (20 ici) et réserve 0,5 Go dès l'import de numpy ; à 4 fils,
# 0,1 Go (mesuré le 28/11). Sans effet si numpy est importé AVANT `banc` : dans ce cas, définir
# OPENBLAS_NUM_THREADS=4 et OMP_NUM_THREADS=4 dans le terminal.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
os.environ.setdefault("OMP_NUM_THREADS", "4")
