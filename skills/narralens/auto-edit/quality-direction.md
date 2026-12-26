# 从一个选择开始

先写出观众必须作出的选择。画出一个让答案改变的小动作，给可验证的证据，最后再让同一物件出现。虚构处标示意，数字另取核实记录。把分母、限度和无法判断的部分留在画面里。

灯箱配方适合一组对象中有几项要复查的场景。物件按原位变成可数图标，标记项用朱红，剩余用墨绿。计数动画结束后留一个读完短句的停顿。让回形针只做一件事，比如把两个相关物件暂时夹住。若它抢走焦点，省掉角色。别把用途不同的样本比例直接排成优劣榜。

## 接入既有 OpenFilm 场景

在场景页加载本目录 contact-print.js。由场景传入 Canvas 上下文 g，保存/变换/恢复的 tr(x,y,scale,rotation,draw)，线 l(points,color,width)，点 dot(x,y,r,color)，矩形 rect(x,y,w,h,color)，多边形 poly(points,color)，缓动 E(time,start,end) 和当前配色。所有时间均取当前镜头的秒数。无额外时钟或网络。

```js
const marks = contactPrint({g,tr,l,dot,rect,poly,E,
  colors: () => ({ink,red,paper,sea})})
marks.grid(total, flagged, t, isVideo)
if (showAssistant) marks.clip(310, 325, 1.6, -0.2, t)
```

1280×720，单位图从 (75,154) 起，视频每行 15 个，照片 12 个，建议最多十行。先验整数 0 ≤ flagged ≤ total，超出范围分镜或另选尺度。计数和标注由场景自己画，切勿把整数取样误读成真实个体次序。检查最后一个图标在 (total−1)×0.019+0.42 秒后完全出现。局改后对比各镜头同秒截帧，保留无角色、原声和混音对照。旧片只按话题定位。
