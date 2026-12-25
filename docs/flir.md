# FLIR 辐射热图桥接（实验功能）

ThermalVision 浏览器工作台保持离线单文件运行。本工具是可选的本地 Python 转换器，需要 Python 3.10+ 和 NumPy（`python -m pip install numpy`）。接受部分 FLIR 辐射 JPEG 中的 FFF 原始 16 位、未压缩热像数据。它不从配色、屏幕截图或普通 RGB JPEG 猜温度，不支持压缩 PNG 热数据、SEQ、普通视频或未经验证的其他相机格式。

这里计算的是**黑体等效辐射温度**（apparent K），不进行发射率、反射、透过率、空气距离等修正。它不等同于被测物体真实温度。只有在光学条件固定、高且均匀的发射率、可忽略或已独立处理的环境影响、温度范围/相机标定有效且样片已配准时，相对健康区的温差才可用于后续研究；真实实验应采用经过标定的温差矩阵，另用标准试件验证。普通 JPEG/视频请通过相机厂商软件导出真实辐射温度数据，不要用颜色代替温度。

## 读取与转换

```sh
python tools/flir_bridge.py inspect frame.jpg
python tools/flir_bridge.py sequence manifest.csv thermal.csv --roi 100 100 64 48 --reference 20 20 16 16 --pitch 0.4
```

清单格式为 `time_s,path`，时间必须是热脉冲结束之后的实测秒数、正值且严格递增。路径可相对清单所在目录；每帧单独保存。

```csv
time_s,path
0.1,frame01.jpg
0.2,frame02.jpg
0.3,frame03.jpg
```

上述仅是清单前三条示例，实际需 10–512 帧。ROI 和健康参考区为原始热像矩阵坐标，从左上角 (0,0) 起，x 向右、y 向下，格式 x y width height（像素）；两区均应位于实际样片且健康区无已知缺陷。分析 ROI 每轴 4–512 像素、总采样点不超过 400 万，`--pitch` 必须使用实测每像素毫米数，不能根据未经标定的图像大小推算。输出每行包含原始 apparent K 和同帧健康区均值 ref_K，浏览器读取时自动相减。由原始热像中的数值坐标取 ROI，而非相机可见光照片上的坐标。

工具拒绝相机 Planck 系数或矩阵尺寸改变的序列，但不能替代用户校核光学条件、相机温标、图像配准、实际时间、参考区健康状况或相机工作状态。转换后打开 ThermalVision，导入 CSV 后核对自动读入的像素间距，并设置实际材料热扩散率。

## 原理与验证范围

FFF 未压缩像素按原始数据字节序读取。使用内置的相机 Planck R1、R2、B、F、O 参数，将原始计数 r 转换为黑体等效辐射温度：

`T_app = B / ln(R1 / (R2 * (r + O)) + F)`（K）。

参考：[ExifTool FLIR Tags](https://exiftool.org/TagNames/FLIR.html)（格式字段及参数）、[Thermimage](https://github.com/gtatters/Thermimage) 的 raw2temp 实现（完整环境修正原理）。本工具独立实现有限格式读取和仅黑体等效换算，没有移植完整厂商校准处理流程。

开发机器上测试公开 [Thermimage IR_2412.jpg](https://github.com/gtatters/Thermimage/blob/master/inst/extdata/IR_2412.jpg)：提取 640×480 原始辐射矩阵，计算 apparent K 范围 295.729–307.575 K（中位数 301.657 K）。该图不随项目分发，不是有标准缺陷及时间记录的试件；不能用于验证反演精度或相机绝对测温精度。合成容器回归测试仅检查原始字节读取、公式、时序输入、ROI、拒绝不支持的文件及不覆盖现有文件。

```sh
python -m unittest discover -s tests -p test_flir_bridge.py
```
