# Model card: `aerial_sheep_farms_yolox_s`

Marks sheep in photos taken from straight above. Trained 2026-12-24. **Practice
only:** nothing here has been checked on a Canadian farm.

| | |
|---|---|
| Class | `sheep` |
| Architecture | YOLOX-s (Apache-2.0, Megvii) |
| Network input | 640x640, **BGR**, raw 0-255. `OnnxEngine` takes RGB and swaps it |
| Training data | Aerial Sheep by Riis, Public Domain: 1,727 photos, 54,781 sheep, three places |
| Started from | Stock YOLOX-s COCO weights, which had never seen these photos |

## What to expect on a new farm

This model trained on every photo there is, so **it has no score of its own**.
Instead the same recipe was run three more times, each time hiding one place, and
each of those was tested only on the place it never saw. Measured with
`training/evaluate.py` through the `OnnxEngine` the aircraft software uses.

| Place never seen | How the sheep stand | Photos | Sheep | AP@.50 | AP@.50:.95 | Sheep given a mark | Extra marks |
|---|---|---:|---:|---:|---:|---:|---:|
| sunny | apart, 16 a photo | 107 | 1,744 | 0.968 | 0.583 | 100% | 8% |
| barn | apart, 8 a photo, some in tree shade | 177 | 1,503 | 0.448 | 0.119 | 97% | 7% |
| green | **packed flocks, 57 a photo** | 240 | 13,690 | **0.295** | 0.104 | **28%** | 1% |

"Given a mark" and "extra marks" are counted at a confidence of 0.3, as shares of
the marked sheep. A mark counts when its centre falls on a sheep that has no mark
yet, whatever the size of the box.

- **Sheep standing apart are found on farms it has never seen.** The low AP on
  `barn` is about box size: whoever labelled it drew looser boxes than the other
  places, so correct marks fail the 50% overlap rule. The counting measure was
  added after seeing that, so read both columns.
- **Packed flocks are not.** On `green` it missed most of every tight bunch. The
  sheep there also look smaller, about 22 px against 38 px in the other two places.
  Which of the two causes it was not tested.

This final model has seen the packed flocks of `green`, so it may do better on
others. Nobody knows: no unseen place is left to test it on.

## Why it replaces 0.946

`aerial_sheep_yolox_s` was reported at 0.905, then 0.946 once swapped colours were
fixed. 170 of its 174 test photos show ground it was trained on. Most are stills
from the same few videos.

Splitting by file name would have failed too. 42 stills of `sunny` are saved under
plain numbers, next to the photos of `barn`. They were found by matching every
photo against every other place (`training/split_sheep_by_place.py --check`).

## Limits

1. **Do not use it to count a flock that bunches up.**
2. **Three places, one kind of weather.** Green grass and sun. No snow, mud,
   stubble or cloud.
3. **Sheep, not cattle.** Cattle are bigger, but nobody has tried it.
4. **One training run per place,** so small differences mean nothing.
5. **A mark is not a count.** The same animal shows in several overlapping photos,
   and nothing here joins them up.

`validated_locally` is false, enforced in code.

## Make it again

```bash
python training/split_sheep_by_place.py --src data/aerial-sheep --out $AGRI_TRAIN_DIR --check
python training/split_sheep_by_place.py --src data/aerial-sheep --out $AGRI_TRAIN_DIR
python training/checkpoint_from_onnx.py models/yolox_s_coco.onnx start.pth $AGRI_TRAIN_DIR/sheep-all/train/images
AGRI_SHEEP_HIDDEN=all python vendor/YOLOX/tools/train.py -f training/exps/aerial_sheep_by_place.py -d 1 -b 8 --fp16 -c start.pth
```

Set `AGRI_SHEEP_HIDDEN` to `sunny`, `green` or `barn` for the three tests, and make
a start file from that split's own training photos each time.

## Credit

Public Domain, so nothing is owed. Aerial Sheep Dataset, by Riis, via
[Roboflow Universe](https://universe.roboflow.com/riis/aerial-sheep), 2022.
