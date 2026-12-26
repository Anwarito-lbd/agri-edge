"""Wild weeds and potted weeds together: the Utah tiles plus the ImageWeeds tiles.

Wild weeds in the ImageWeeds photos are not marked, so those photos also teach
the network to pass over wild weeds. Measured, that cost nothing on the Utah
test: see models/weeds7_tiles_yolox_s_CARD.md.
"""

from wild_tiles import Exp as WildExp


class Exp(WildExp):
    folder = "wild-pots"
