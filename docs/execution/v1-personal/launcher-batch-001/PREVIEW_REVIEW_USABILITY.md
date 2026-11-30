# 待接入：完整候选全屏审片（不是已实现）
真实截图 real-edit-ui-010/04-full-preview-playing.png 证明自动滚动已把真实候选移到可视区，但右侧窄栏的字幕仍很小。V1加一个调用同一figure.requestFullscreen()的“全屏审片”按钮和:fullscreen CSS；保留同一个video/clock，不复制时间轴/开第二播放器/新窗口。ESC退出，浏览器拒绝时用原预览reason明说。仅video候选开放。关闭预览移除figure由浏览器退出全屏。
必须等当前Host18/render012所有进程闭环后才改受测W。第二主题headless UI用真实CDP点击按钮（用户手势），断言document.fullscreenElement及>=700px画面、静音播放、截图、正常exitFullscreen，然后在原工作台决定。自动证据仍非人验。
