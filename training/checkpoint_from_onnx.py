"""Turn the stock COCO YOLOX-s ONNX file back into a checkpoint to train from.

A fair sheep score needs a model that has never seen the sheep photos. Every
checkpoint in this project started from one that had. The stock model has not,
and it is on disk, but only as ONNX, where each batch-norm layer is already
folded into the convolution before it.

This puts them apart again: run some photos through, measure what comes out of
each convolution, and set each batch-norm to undo exactly that. In use the model
then answers as the ONNX file does (checked below); in training its batch-norm
layers start where they would have been.

    python training/checkpoint_from_onnx.py models/yolox_s_coco.onnx OUT.pth PHOTO_DIR
"""

import sys
from pathlib import Path

import cv2
import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import numpy_helper
from yolox.exp import get_exp


def photos(folder: Path, n: int) -> torch.Tensor:
    files = sorted(folder.glob("*.jpg"))
    batch = []
    for f in files[:: max(1, len(files) // n)][:n]:
        img = cv2.imread(str(f))                      # BGR, as YOLOX trains
        r = min(640 / img.shape[0], 640 / img.shape[1])
        img = cv2.resize(img, (int(img.shape[1] * r), int(img.shape[0] * r)))
        pad = np.full((640, 640, 3), 114, np.uint8)
        pad[: img.shape[0], : img.shape[1]] = img
        batch.append(pad.transpose(2, 0, 1).astype(np.float32))
    return torch.from_numpy(np.stack(batch))


def main(src: str, dst: str, folder: str) -> None:
    graph = onnx.load(src).graph
    named = {i.name: numpy_helper.to_array(i) for i in graph.initializer}
    folded = [n for n in graph.node if n.op_type == "Conv" and "_pred" not in n.input[1]]
    model = get_exp(None, "yolox-s").get_model().eval()

    pairs = [(m.conv, m.bn) for m in model.modules() if hasattr(m, "conv") and hasattr(m, "bn")]
    x = photos(Path(folder), 32)

    # The order the network runs its layers in is the order the file lists them in.
    ran: list = []
    hooks = [c.register_forward_hook(lambda c, i, o, b=b: ran.append((c, b))) for c, b in pairs]
    with torch.no_grad():
        model(x[:1])
    [h.remove() for h in hooks]
    assert len(ran) == len(folded) == len(pairs), (len(ran), len(folded), len(pairs))

    with torch.no_grad():
        for (conv, bn), node in zip(ran, folded):
            w, b = (torch.from_numpy(named[k].copy()) for k in node.input[1:3])
            assert w.shape == conv.weight.shape, (node.name, w.shape, conv.weight.shape)
            conv.weight.copy_(w)
            bn.weight.fill_(1)
            bn.bias.copy_(b)
            bn.running_mean.zero_()
            bn.running_var.fill_(1 - bn.eps)
        for name, p in model.named_parameters():
            if "_preds." in name:
                p.copy_(torch.from_numpy(named[name].copy()))

        stats: dict = {}

        def measure(conv, _inputs, out):
            flat = out.transpose(0, 1).flatten(1).double()
            s = stats.setdefault(conv, [0, 0.0, 0.0])
            s[0] += flat.shape[1]
            s[1] = s[1] + flat.sum(1)
            s[2] = s[2] + (flat**2).sum(1)

        hooks = [c.register_forward_hook(measure) for c, _ in pairs]
        for one in x.split(4):
            model(one)
        [h.remove() for h in hooks]
        for conv, bn in pairs:
            n, total, squares = stats[conv]
            mean = total / n
            var = (squares / n - mean**2).clamp(min=1e-4)
            bn.running_mean.copy_(mean)
            bn.running_var.copy_(var)
            bn.weight.copy_((var + bn.eps).sqrt())
            bn.bias.add_(mean.to(bn.bias))

        ours = model(x[:4]).numpy()
    run = ort.InferenceSession(src, providers=["CPUExecutionProvider"])
    theirs = np.concatenate([run.run(None, {run.get_inputs()[0].name: x[i : i + 1].numpy()})[0] for i in range(4)])
    # The file leaves box decoding to the caller; confidences need no decoding.
    gap = float(np.abs(ours[..., 4:] - theirs[..., 4:]).max())
    print(f"largest difference in any confidence: {gap:.2e}")
    assert gap < 1e-2, "the rebuilt model does not answer like the original"
    torch.save({"model": model.state_dict()}, dst)


if __name__ == "__main__":
    main(*sys.argv[1:4])
