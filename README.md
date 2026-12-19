# IoU Replay

**Why did a box with 1.000 IoU count as a false positive?** Step through COCO bounding-box matching, see which prediction got there first, and swap two scores to test the difference.

[Open the demo](https://meigyoku.github.io/iou-replay/) · [Download the offline HTML](https://github.com/meigyoku/iou-replay/releases/latest/download/iou-replay.html) · [中文说明](README.zh-CN.md)

[![Two racing cars with prediction P2 exactly over ground truth G1, next to the matching order and IoU matrix](assets/photo-finish.png)](https://meigyoku.github.io/iou-replay/)

## Try it in 30 seconds

1. Open **Photo finish** and press **Replay**. P1 scores 0.95, so it chooses first. It takes G1 with IoU 0.681.
2. P2 overlaps G1 perfectly, but G1 is taken. Its IoU with G2 is only 0.403, below the 0.50 cutoff.
3. Click **Swap P1 and P2 scores**. P2 now claims G1 first. P1 takes G2 at 0.611. Both cars count, without moving a single box.

This is a controlled experiment with synthetic boxes and scores. Swapping scores on real data may change only the winning detection, or may make the result worse.

## Inspect your own detections

Open `docs/index.html` directly, or download the single HTML file from Releases. No installation, server, account or API key. The app reads files in the browser. It does not upload your inputs or request images by filename.

Choose **Open files** and select both files. Try the included [ground truth](examples/truth.json) and [predictions](examples/predictions.json) first.

| File | Format |
| --- | --- |
| Ground truth | COCO object with `images`, `categories` and `annotations`. Images need integer IDs and positive pixel dimensions. Annotations need unique positive integer IDs. |
| Predictions | Array of objects with `image_id`, `category_id`, `bbox` and numeric `score`. Image and category IDs must exist in the ground truth. |
| Boxes | Pixel `[x, y, width, height]`, measured from the top left. No normalization or clipping. |

**Find a conflict.** The case title opens a searchable list of image–category pairs. A blocked prediction has a qualifying regular target that an earlier prediction already took, and no match of its own. Groups with blocked predictions come first, ranked by the largest difference between a blocked box's IoU and its winning rival's IoU on the same target. The list uses original scores at the selected threshold.

**Inspect the evidence.** Select a prediction row to jump to its step. Select a cell to explain that pair. Green cells indicate regular matches. Red cells show qualifying targets that were already taken. An asterisk marks a crowd region. Use **Attach image** to add a matching local PNG, JPEG or WebP for the current view. Boxes work without images.

**Share a small reproduction.** Export a case, then reopen it in **Open files**. It includes only the active group's dimensions, boxes, scores, crowd flags, cutoff and omitted count. No pixels, filenames, original IDs or category names. Geometry and scores can still be sensitive. Inspect the JSON before sharing it.

## How matching works

One image, one category, one threshold. This is the bounding-box assignment step of [COCOeval](https://github.com/cocodataset/cocoapi/blob/8c9bcc3cf640524c4c20a9c40e89cb6a2f2fa0e9/PythonAPI/pycocotools/cocoeval.py#L235-L313). It does not compute dataset AP or run non-maximum suppression.

- Predictions go in descending score order. Input order breaks score ties. P and G numbers identify boxes in the retained input order, even after a swap.
- Each prediction takes the best free regular target at or above the threshold. Later targets win equal-overlap ties. The matrix rounds for readability. Matching uses full precision.
- Crowd targets (`iscrowd: 1`) use intersection over **prediction area**. They can absorb multiple detections. Regular matches have priority, and crowd matches are excluded from the hit and error counts.
- Totals cover the full group, even while replaying. A regular match is a TP. Unmatched predictions are FP. Unclaimed regular targets are FN.
- The area range is COCO's `all`, with up to 100 detections per group. Swaps operate on this fixed pool. If scores tie at the cutoff, reselecting from the entire file could change the pool. A threshold of 1 follows COCOeval's small numerical tolerance.
- Each JSON file is limited to 100 MB. Groups may have up to 1,000 targets, with at most five million retained pairs across the input. For larger inputs, export a subset. Segmentation, keypoints, tracking and custom ignore conventions are out of scope.

## Develop

The static site is in `docs/`. Edit and reload. Run these commands from the repository root with Node.js 22 or newer. No package install is needed.

```sh
node --test tests/*.test.cjs
node scripts/pack.mjs
```

The packer creates `dist/iou-replay.html` from the same files used on GitHub Pages. See [verification notes](VERIFICATION.md) for the reference checks and their limits.

## Credit and license

[MIT](LICENSE). Built with AI coding assistance. The racing image was generated for this demo with OpenAI image generation. Its example annotations are illustrative. No dataset photos are included.
