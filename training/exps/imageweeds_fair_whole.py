"""The September recipe, unchanged, on the split that shares no ground.

Exists only as the baseline for `imageweeds_fair_tiles.py`: the September model
itself cannot be scored on the new test photos, because it was trained on some
of them.

Point AGRI_TRAIN_DIR at the folder `split_imageweeds_fair.py` wrote.
"""

import os

from imageweeds_yolox_s import Exp as SeptemberExp


def quick_model(self):
    """Build the model with cuDNN's auto-tuner off.

    YOLOX's train.py turns `cudnn.benchmark` on, and it re-times every layer for
    each new input size. This recipe changes size every ten steps, so on the
    RTX 5060 a 0.15 s step took 2 to 3 s while the card sat idle at 180 MHz.
    That looks like a power limit and is not one.
    """
    import torch

    torch.backends.cudnn.benchmark = False
    return SeptemberExp.get_model(self)


class Exp(SeptemberExp):
    def __init__(self):
        super().__init__()
        self.exp_name = "imageweeds_fair_whole"
        root = os.environ.get("AGRI_TRAIN_DIR", "data")
        self.data_dir = os.path.join(root, "imageweeds-fair")
        self.output_dir = os.environ.get("AGRI_RUNS_DIR", self.output_dir)
        self.save_history_ckpt = False

    get_model = quick_model
