# Model card: `imageweeds_tiles_yolox_s`

Finds five weed species in drone photos, reading each photo in 640 px tiles the
way the aircraft does. Trained 2026-12-23. **Practice only:** nothing here has
been checked on a Canadian farm.

| | |
|---|---|
| Classes | `ragweed`, `waterhemp`, `horseweed`, `redrootpigweed`, `kochia` |
| Architecture | YOLOX-s (Apache-2.0, Megvii) |
| Network input | 640x640, **BGR**, raw 0-255. `OnnxEngine` takes RGB and swaps it |
| Training data | ImageWeeds, CC BY 4.0, 483 different photos |
| Split | 308 train / 85 validation / 90 test photos, no ground shared |
| Started from | `aerial_sheep_yolox_s`, epoch 25 |

## Results

Measured on the 90 test photos with `training/evaluate.py --tiled`, through the
same `OnnxEngine` and `TiledEngine` the aircraft software uses.

| Class | AP@.50 | Marked weeds | Found | Right name |
|---|---:|---:|---:|---:|
| ragweed | 0.735 | 119 | 99 | 84 |
| waterhemp | 0.428 | 83 | 61 | 44 |
| horseweed | 0.863 | 66 | 61 | 61 |
| redrootpigweed | 0.420 | 63 | 43 | 35 |
| kochia | 0.723 | 114 | 97 | 87 |
| **which weed** | **0.634** | 445 | 361 (81%) | 311 (70%) |
| **weed or not** | **0.749** | 445 | 360 (81%) | |

"Found" and "Right name" are counted at a confidence of 0.3. At that setting the
model also draws about 2.6 boxes per photo where nobody marked a weed. Some of
those are real wild weeds, and nobody has counted how many.

Which-weed AP@.50:.95 is 0.344. Weed-or-not AP@.50:.95 is 0.406.

## Tiles against whole photos

A second detector was trained the September way, on whole photos shrunk to 640 px,
with the same split. Same 90 test photos, one training run each:

| Trained on | Read as | Which weed | Weed or not | Found | Right name | Unmarked boxes per photo |
|---|---|---:|---:|---:|---:|---:|
| **tiles** | **tiles** | **0.634** | **0.749** | 81% | 70% | 2.6 |
| whole photos | whole photo | 0.564 | 0.739 | 78% | 58% | 1.3 |
| tiles | whole photo | 0.553 | not scored | 63% | 55% | 0.8 |
| whole photos | tiles | 0.438 | not scored | 71% | 55% | 4.7 |

Tiles help with the name much more than with finding the weed, and draw twice as
many unmarked boxes. A detector should be trained the way it will be used.

## Why it replaces the September scores

`imageweeds_yolox_s` was reported at 0.457 (which weed) and 0.673 (weed or not).
Two things were wrong with those numbers, pulling in opposite directions:

- **Shared ground.** 29 of the 70 test photos showed ground that was also in
  training, and 8 were exact copies. That can only flatter a score. The new split
  matches photos by the ground in them (`training/split_imageweeds_fair.py`).
- **Swapped colours.** YOLOX trains on BGR and `OnnxEngine` fed it RGB, so red
  and blue were exchanged. This model scores 0.404 that way and 0.634 fixed.

So the September and December numbers cannot be compared with each other.

## Limits

1. **Only weeds in pots are marked.** Researchers grew them in black pots and set
   them in the plots. Wild weeds in the same photos are not marked, and the model
   mostly passes over them. It may have learned the pots as well as the plants.
   These scores say little about wild weeds in a real crop.
2. **The two pigweeds are weak.** Treat `waterhemp` and `redrootpigweed` as "a
   pigweed". They are often taken for each other.
3. **Three research sites in North Dakota.** The test photos are different ground
   but the same sites, camera and season.
4. **Low flight.** Photos were taken at 3.7 m. The copies used here show 0.43 cm
   per pixel, about what a Camera Module 3 sees from 14 m.
5. **Not run on the drone's chip.** The Hailo recipe swaps the colours itself, so
   `HailoEngine` does not. Check a compiled model against these scores first.

`validated_locally` is `false`, so the software will not let it drive treatment.

## Attribution (required, CC BY 4.0)

> Rai, N., Villamil Mahecha, M., Christensen, A., Quanbeck, J., Zhang, Y.,
> Howatt, K., Ostlie, M., Sun, X. *Multi-format open-source weed image dataset
> for real-time weed identification in precision agriculture.* Data in Brief 51
> (2023), 109691.
