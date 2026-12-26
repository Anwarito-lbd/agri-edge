"""Weed species at full detail: trained on 640 px tiles, as the aircraft runs it.

`TiledEngine` hands the network 640 px pieces at native resolution. The
September model was trained on whole photos shrunk to half size, so in the air
it would meet weeds twice as large as any it had learned.

Tiles show about 0.43 cm of ground per pixel: a Camera Module 3 at about 14 m.

Point AGRI_TRAIN_DIR at the folder `split_imageweeds_fair.py` wrote.
"""

import os

from imageweeds_fair_whole import quick_model
from imageweeds_yolox_s import Exp as SeptemberExp


class Exp(SeptemberExp):
    def __init__(self):
        super().__init__()
        self.exp_name = "imageweeds_fair_tiles"
        root = os.environ.get("AGRI_TRAIN_DIR", "data")
        self.data_dir = os.path.join(root, "imageweeds-fair-tiles")
        self.output_dir = os.environ.get("AGRI_RUNS_DIR", self.output_dir)
        self.save_history_ckpt = False

        # Several tiles per photo, so fewer passes for the same amount of work.
        self.max_epoch = 60
        self.no_aug_epochs = 10
        self.warmup_epochs = 3

    get_model = quick_model
