# Model card: `weeds7_tiles_yolox_s`

Finds seven weed species in drone photos read in 640 px tiles. It learned from
weeds in pots and from wild weeds in one cornfield. Trained 2026-12-24.
**Practice only**, and **not the default**: `config/pi.yaml` still points at
`imageweeds_tiles_yolox_s`.

**Its score on a farm it has never seen is not known.** The Utah numbers below
come from hidden ground in a field it did train on. The only new-farm test so far
is the old detector's, and that found 4%.

| | |
|---|---|
| Classes | `ragweed`, `waterhemp`, `horseweed`, `redrootpigweed`, `kochia`, `lambsquarters`, `greenfoxtail` |
| Architecture | YOLOX-s (Apache-2.0, Megvii), 640x640, BGR, raw 0-255 |
| Training data | 465 Utah tiles (USU-Corn-WeedDB) and the ImageWeeds training tiles, both CC BY 4.0 |
| Split | `training/split_usu_corn.py`: one end of the Utah flight is hidden, and tiles showing its ground are dropped |
| Started from | `imageweeds_tiles_yolox_s`, 60 epochs, one run |

## Results

Three detectors on the same photos. No detector trained on either test set.
"Found" and "right name" are counted at a confidence of 0.3.

**207 hidden Utah tiles, 2,327 marked wild weeds in corn**

| Trained on | Which weed AP@.50 | Weed or not AP@.50 | Found | Right name | Unmarked boxes per tile |
|---|---:|---:|---:|---:|---:|
| pots only (the old one) | 0.036 | 0.156 | 4% | 0.5% | 0.2 |
| Utah only | 0.799 | 0.833 | 84% | 82% | 4.1 |
| **both (this one)** | **0.803** | **0.835** | **84%** | **82%** | 3.8 |

**90 ImageWeeds test photos, 445 marked weeds in pots**

| Trained on | Which weed AP@.50 | Weed or not AP@.50 | Found | Right name | Unmarked boxes per photo |
|---|---:|---:|---:|---:|---:|
| pots only (the old one) | 0.634 | 0.749 | 81% | 70% | 2.6 |
| Utah only | 0.011 | 0.055 | 15% | 4% | 15.0 |
| **both (this one)** | **0.631** | **0.733** | **81%** | **71%** | 2.7 |

This one, weed by weed:

| Class | Test photos | AP@.50 | Marked | Found | Right name |
|---|---|---:|---:|---:|---:|
| redrootpigweed | Utah | 0.855 | 1,269 | 1,125 | 1,098 |
| greenfoxtail | Utah | 0.843 | 359 | 311 | 311 |
| lambsquarters | Utah | 0.711 | 699 | 529 | 509 |
| horseweed | pots | 0.875 | 66 | 61 | 60 |
| kochia | pots | 0.738 | 114 | 98 | 92 |
| ragweed | pots | 0.698 | 119 | 99 | 83 |
| redrootpigweed | pots | 0.431 | 63 | 43 | 34 |
| waterhemp | pots | 0.411 | 83 | 59 | 46 |

## What this shows

- **The network can learn wild weeds in a crop.** The 4% came from the training
  photos, not from the detector or the tiling.
- **A detector knows the kind of field it was shown.** Trained on pots it fails in
  Utah; trained on Utah it fails on the pots. Adding photos of a second place cost
  almost nothing on the first.
- So photos of prairie fields, from several farms, matter more than a different
  network.

## Limits

1. **One Utah field, one day, one camera.** Kochia, ragweed, waterhemp and
   horseweed have still only been learned from pots.
2. **Extra boxes.** On Utah tiles with weeds it draws several boxes nobody marked.
   In the few photos looked at, some were real weeds without a mark and some were
   one big patch cut into pieces. Nobody has counted which. On the 32 hidden tiles
   of clean corn it drew 2 boxes.
3. **Never run on the drone's chip, and never on a Canadian field.**

`validated_locally` is `false`, so the software will not let it drive treatment.

## Attribution (required, CC BY 4.0)

> Bhandari, U., Burlakoti, S., Miller, R., Young, S., Westra, E., Etienne, A.
> *USU-Corn-WeedDB: A UAV RGB Image Dataset for Multi-Species Weed Detection in
> Forage Corn.* arXiv:2606.06709 (2026).

> Rai, N., Villamil Mahecha, M., Christensen, A., Quanbeck, J., Zhang, Y.,
> Howatt, K., Ostlie, M., Sun, X. *Multi-format open-source weed image dataset
> for real-time weed identification in precision agriculture.* Data in Brief 51
> (2023), 109691.
