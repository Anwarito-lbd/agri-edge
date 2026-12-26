"""The sheep recipe on the split that hides a whole farm (`split_sheep_by_place.py`).

AGRI_SHEEP_HIDDEN names the hidden place: sunny, green, barn, or `all` for none.
Use the last checkpoint, never the best: "best" is judged on training photos here.

Start from the stock COCO model (`training/checkpoint_from_onnx.py`). Every other
checkpoint in this project has already been trained on these sheep.
"""

import os

from aerial_sheep_yolox_s import Exp as SheepExp


class Exp(SheepExp):
    def __init__(self):
        super().__init__()
        hidden = os.environ["AGRI_SHEEP_HIDDEN"]
        self.exp_name = f"sheep_{hidden}"
        self.data_dir = os.path.join(os.environ["AGRI_TRAIN_DIR"], f"sheep-{hidden}")
        self.output_dir = os.environ.get("AGRI_RUNS_DIR", self.output_dir)
        # The stills are neighbouring video frames, so an epoch teaches less than its
        # size suggests, and the published recipe's 60 were three copies of each.
        self.max_epoch = 40
        self.no_aug_epochs = 8
        self.warmup_epochs = 2
        self.eval_interval = 20
        self.save_history_ckpt = False

    def get_model(self):
        import torch

        # See imageweeds_fair_whole.py: the auto-tuner makes this ten times slower.
        torch.backends.cudnn.benchmark = False
        return super().get_model()
