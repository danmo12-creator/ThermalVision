# 从频域看温差；用参考孔检查估计

## 脉冲相位分析（PPT）
从主界面左侧点“科研分析”，选择频点编号 k，点击“计算幅值 / 相位”。分析对象是当前导入/模拟的表面**温差**时间序列，不是绝对温度或未经定标的颜色像素。点击导出 CSV 获取每个像素的频率（Hz）、幅值（K）和相位（度）。

设共有 N 帧，时间为 t₀…tₙ₋₁，Δt=(tₙ₋₁−t₀)/(N−1)。以第一帧为相位零时刻，频点 f=k/(NΔt)。按单边 DFT 的 2/N 归一化（不包含直流或奈奎斯特频点），使用负指数；纯 A·cos(2πft+φ) 在匹配频点给出幅值 A、相位 φ。非均匀采样在闭区间内做逐像素分段线性重采样；若最长间隔的一半采样率不高于所选频率，界面会发出提示。有限采集窗会引入谱泄漏，本版不加窗或外推。数值为零的幅值不定义相位，图上显示灰色，CSV 留空。较低幅值的噪声相位同样可能无意义，本工具没有替你判定信噪比。

热扩散长度 μ=√(α/(πf))，α 输入 mm²/s，μ 输出 mm。它描述理想谐波传热的尺度，不等同于缺陷深度。频点相位图不是定量热波层析重建；测深需要针对材料、脉冲、边界与试件做独立标定。现有深度估计仍来自主界面的时域模型。

## 参考物与报告
参考 CSV 格式：`x_mm,y_mm,z_mm,diameter_mm`。支持 1–32 条数值记录；平面坐标相对图像左上边缘，x 向右、y 向下，深度为正，单位均为毫米。对于已裁剪的图像，参考点须先转到同一裁剪坐标系。直径为预先测得的参考尺寸。`examples/reference.csv` 仅为内置模拟试样的三孔示例，不是实验数据。

每个参考点与每个检出区域只按平面距离候选，距离不超过 max(参考直径/2, 像素间距)；按距离从小到大一对一分配，不用预测埋深来选对。这是贪心匹配，密集、重叠目标可能产生歧义，应单独检查。MAE 为已匹配项 |估计埋深−参考埋深| 的均值，不包含漏检/多检；没有匹配时报“—”，不是零误差。导出逐项 CSV：matched / missed / extra。导入参考表只影响该对照报告，不改变拟合结果。

## 下一步怎样做真正的实物验证
先记录标准试块的材料、已知孔位/孔径/埋深及测量依据；用同一时基同侧采集短脉冲后的**配准辐射温度序列**，另选健康参考区并记录像素尺度。保留一份未供调参的测试样本，盲跑后才与参考表比较，同时给出漏检、多检、匹配项埋深误差、重复采集差异及不适用范围。单张公开 FLIR 样片只能验证读取；COMSOL 与内置模拟不能代替这项实验。本项目不使用 CNN/Transformer。

## Offline use (English)
Open **Research tools** in the sidebar to calculate a selected positive-frequency amplitude/phase map or compare independent reference locations. The CSV reports amplitude in K, phase in degrees relative to the first sample, and flags misses/extras separately. Thermal diffusion length is not an inferred flaw depth. These are numerical checks, not experimental accuracy validation. Optional converters run on the local computer; for COMSOL, its licensed installation and MPh are required.
