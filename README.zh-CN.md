# IoU Replay

**预测框与标注框完全重合，为什么还会算误检？** 用这个小工具逐步回放 COCO 检测框的匹配过程，看看哪个预测先占了标注，再交换两项分数，观察判决如何改变。

[在线体验](https://meigyoku.github.io/iou-replay/) · [下载离线单文件](https://github.com/meigyoku/iou-replay/releases/latest/download/iou-replay.html) · [English](README.md)

[![赛车示例中的预测框、重叠矩阵和匹配顺序](assets/photo-finish.png)](https://meigyoku.github.io/iou-replay/)

## 先看一次抢占

1. 点击 **Replay**。P1 分数为 0.95，先选择重叠度更高的 G1，IoU 为 0.681。
2. P2 与 G1 完全重合，但 G1 已经被 P1 占用。它与 G2 的 IoU 只有 0.403，低于阈值 0.50，因此计为误检。
3. 点击 **Swap P1 and P2 scores**，让 P2 先占 G1。此时 P1 仍能用 0.611 的 IoU 匹配 G2。框的位置完全没动，正确匹配从 1 个变成 2 个。

示例图片由 OpenAI 图像生成工具生成，框和分数为演示设定。真实数据中交换分数可能只改变哪个框胜出，也可能使结果变差。

## 检查自己的数据

直接打开 `docs/index.html` 或发行版中的 HTML 即可使用，无需安装、注册、启动服务或配置 API。所有输入仅在浏览器本地处理。

点击 **Open files**，依次选择两份 JSON。可以先试用 [标注样例](examples/truth.json) 和 [预测样例](examples/predictions.json)。

- 标注使用 COCO 格式，包含 `images`、`categories`、`annotations`。图片需要宽高，图像和类别使用整数 ID，每条标注有唯一的正整数 ID。
- 预测为数组，每个元素有 `image_id`、`category_id`、`bbox` 和数值 `score`。图像和类别必须在标注文件中存在。
- 坐标为从左上角起算的像素 `[x, y, 宽, 高]`，不做归一化和裁切。
- 没有原图也可用。**Attach image** 可以临时附加尺寸相符的 PNG、JPEG 或 WebP。

点击案例标题，按文件名、图像 ID 或类别检索。优先显示有框被抢占的组，落选框相对先占框的 IoU 优势越大，组的排序越靠前。检索使用当前阈值和原始分数。点击矩阵行跳到对应步骤，点击单元格查看这对框为何匹配或落选。

**Export case** 只导出当前组的画幅、几何、分数、人群区域标记、阈值和截断数量。用 **Open files** 可重新导入。文件不含原图、路径、原始 ID 和类别名称，但坐标和分数本身也可能敏感，分享前请检查。

## 评测范围

每次只解释单张图片、单个类别、一个阈值下的 [COCO bbox 匹配](https://github.com/cocodataset/cocoapi/blob/8c9bcc3cf640524c4c20a9c40e89cb6a2f2fa0e9/PythonAPI/pycocotools/cocoeval.py#L235-L313)。不计算全数据集 AP，也不执行 NMS。

- 预测按分数降序处理，同分保持输入顺序。每次选择满足阈值且尚未被占用的最佳普通标注，重合度相同时保留输入中更靠后的标注。
- 带星号的是人群区域，以交集面积除以预测框面积。普通标注优先，人群区域可重复吸收预测，这些匹配不计为正确或错误。
- 底部是所有步骤结束后的总数。TP 指正确匹配，FP 指误检，FN 指漏检。判决使用完整精度。
- 仅使用 COCO 的 all 面积范围，每组取分数最高的 100 个预测。交换分数只在已保留的框之间进行。截断处同分时，重新从完整文件筛选可能得到不同的候选集合。
- 每份 JSON 最大 100 MB，每组最多 1,000 个标注，全部组最多 500 万对待比较的框。不支持分割、关键点、跟踪和自定义忽略规则。

## 开发与验证

用 Node.js 22 或更高版本运行以下命令，无需安装包。

```sh
node --test tests/*.test.cjs
node scripts/pack.mjs
```

离线文件生成在 `dist/iou-replay.html`。参见[验证记录与限制](VERIFICATION.md)。本项目在 AI 辅助下开发，采用 [MIT 许可证](LICENSE)。
