"""Wild weeds in a real crop: trained on the Utah cornfield tiles only.

Seven classes: the five from ImageWeeds, then lambsquarters and green foxtail.
Three of the seven have no photos here. They keep their places so that this and
`wild_pots_tiles.py` can be scored by the same code.

Point AGRI_TRAIN_DIR at the folder `split_usu_corn.py` wrote.
"""

import os

from imageweeds_fair_tiles import Exp as TilesExp


class Exp(TilesExp):
    folder = "wild"

    def __init__(self):
        super().__init__()
        self.exp_name = f"{self.folder.replace('-', '_')}_tiles"
        self.data_dir = os.path.join(os.environ.get("AGRI_TRAIN_DIR", "data"), self.folder)
        self.num_classes = 7
        self.data_num_workers = 1

    def get_data_loader(self, *args, **kwargs):
        """Up to 45 weeds a tile and five tiles a picture: YOLOX would drop those past 120."""
        loader = super().get_data_loader(*args, **kwargs)
        self.dataset.preproc.max_labels = 250
        return loader
