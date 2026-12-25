# ThermalVision · 脉冲热成像反演工作台

**从表面温度，洞察内部结构。**

*From Surface Heat to Hidden Geometry.*

**用连续的表面温差图，估计薄层隔热异常的位置和埋深。** 内置可重复的三维热传导模拟和无缺陷对照，支持导入自己的实验数据。默认中文，右上角可切换英文。全部计算在浏览器本地运行。

![工作台实测截图](docs/preview.png)

## 直接使用

[在线打开 ThermalVision 1.2](https://danmo-nmc.rth1.xyz/thermalvision.html) · [数据导入指南与离线工具包](https://danmo-nmc.rth1.xyz/thermalvision-guide.html) · [GitHub 发布页](https://github.com/danmo12-creator/ThermalVision/releases)

下载便携包后完整解压，双击 **ThermalVision.html**。如果下载的是整个代码仓库，双击根目录的 **index.html** 即可。推荐近期的 Edge 或 Chrome。无需安装 Node.js，无需服务器、账号或网络。

1. 先观察内置的三缺陷标准试样。拖动时间条，查看同一热脉冲下各个位置的温差变化。
2. 单击区域 02，让表格、温差曲线和三维标记联动。实线为拟合，虚线为外推。单击曲线跳到对应帧。
3. 点击 **对照真值**，查看定位匹配与深度偏差。再打开 **敏感性分析**，检查标定参数变化对结果的影响。
4. 在 **模拟试样** 中修改噪声、种子、埋深与直径，或使用无缺陷对照。也可从 **导入数据** 读取 CSV、TSV 或已保存的项目。
5. **导出结果** 可保存完整 ZIP，含可重算的项目、参数、表格及图像。关闭或刷新前请导出。

[中文说明](docs/使用说明.txt) · [算法、格式与验证](docs/方法说明.md) · [示例 CSV](examples/standard.csv) · [真值对照](docs/comparison.png) · [敏感性分析](docs/sensitivity.png)

## 1.2：把真实输入接进同一个工作台

打开 **科研分析**，选择频点并点击 **计算幅值 / 相位**。将鼠标移到图上或轻触屏幕，即可读取该像素的坐标、幅值和相位。更换频点后需重新计算才能导出 CSV。也可以导入独立测量的试块参考位置和深度，核对漏检、多检及已匹配缺陷的深度误差。所有原始数值留在本地。相位结果解释和参考表格式见[科研工具说明](docs/research.md)。

拿到一组温差序列，打开离线网页就能选区、查看拟合曲线、测量三维距离，并与独立试块的参考数据逐项对照。整个过程无需训练模型或编写求解脚本。实物精度仍需通过仪器校准、材料定标和标准试块盲测来验证。

| 用户手里的材料 | 能做什么 | 限制 |
|---|---|---|
| FLIR 带辐射信息的 JPEG 序列 | [本地提取原始数据](docs/flir.md)，按逐帧参考区转温差 | 仅验证部分未压缩 FFF 格式；不从普通彩色图片猜温度 |
| 已求解的 COMSOL 瞬态温度模型 | [从 MPH 指定坐标网格采样](docs/comsol.md)，导出工作台 CSV | 可选桥接依赖本机 COMSOL 许可与 Python；不是浏览器内的求解器 |
| 三维网格温度序列 | [在工作台逐层浏览 XY、XZ、YZ 三个截面](docs/field.md)，查看指定点温度 | 只读带坐标和温度单位的完整规则网格；不是从单张热图恢复内部温度 |
| 标准试块尺寸或缺陷图纸 | [参考 CSV](examples/reference.csv)，以毫米核对模型估计 | 示例是模拟真值；尚未与实体标准缺陷试块完成盲测 |

## 三维精查

点击「三维精查」查看三角网格。轴测、俯视、正视和右视均为正交投影。滚轮缩放，拖动旋转，按住右键或 Shift 拖动平移，双击复位。选择「两点测量」，点曲面捕捉像素顶点，点编号标签捕捉区域拟合中心。XZ / YZ 剖面吸附到最近一行或一列像素中心，可导出 CSV。切换 Z 轴倍率只改变显示，测量与 OBJ 均使用原始毫米坐标。仅看选区时 OBJ 只包含该区。

![两点测量](docs/measure.png)

## 实验范围

适用于前表面短脉冲加热、同侧观测的定标数值序列。请提供正确的像素间距和热扩散率。程序支持逐帧扣除健康区参考温度。彩色截图、普通视频和未经转换的相机专有文件无法直接读取。

独立的有限体积模拟器生成表面温差，反演器在不知道圆盘位置与埋深的条件下进行分区、非线性拟合和逐像素深度估计。有限直径响应参考了文献中的式 (4)。[Moskovchenko 等，Materials 2021](https://doi.org/10.3390/ma14081886)

在内置标准样品上，反演检出了三个模拟隔热圆盘。真实埋深为 1.40、2.00、1.00 mm，估计值为 1.392、1.994、0.978 mm。可在高级参数中切回固定尺度。**这些结果只描述固定模拟案例。尚未进行实物标定，不能作为实际检测精度或验收依据。**

## English

An offline, bilingual workbench for pulsed thermography. Open **index.html** from the repository or **ThermalVision.html** from the portable ZIP in a recent desktop Edge or Chrome browser. Select **EN** for English. Use the simulated disks, inspect a blank control, or import calibrated temperature matrices. Export the project before closing the tab. Validation is limited to synthetic data.

## 开发与复现

开发时可用 Node.js 24 和 npm。浏览器发布版已内嵌计算线程、图表、样式和压缩库。

~~~sh
npm ci
npm test
node tests/benchmark.mjs
npm run build
npm run smoke
npm run release
~~~

浏览器测试使用 Puppeteer Core。Windows 默认尝试本机 Edge，其他环境通过环境变量 CHROME_PATH 指向已安装的 Chromium 浏览器可执行文件。测试在浏览器离线模式下打开本地文件，检查交互、双语切换、导出与重新导入，并对七个窗口宽度做溢出检查。

发布脚本在 dist 下生成独立 HTML 和便携 ZIP。运行 node build.mjs --check 可检查本地页面是否对应当前源码。项目依赖锁定在 package-lock.json。运行时使用的 fflate 授权文本随 HTML 提供。

| 模块 | 职责 |
|---|---|
| src/phantom.mjs | 三维瞬态热传导、绝热圆盘与可复现噪声 |
| src/inverse.mjs | 噪声估计、分区、有限圆盘响应拟合、像素模板和敏感性分析 |
| src/mesh.mjs、src/scene.mjs、src/studio.mjs | 网格、深度缓冲、测距、剖面与 OBJ 导出 |
| src/verify.mjs | 按平面距离进行真值匹配 |
| src/io.mjs、src/outputs.mjs | 数据校验、项目与分析包 |
| src/worker.mjs | 独立计算线程 |
| src/app.mjs、src/plots.mjs | 交互和图表 |
| src/i18n.mjs、src/en.json | 语言切换与翻译 |
| tests | 数值回归、文件校验和离线浏览器测试 |

