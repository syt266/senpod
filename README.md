# 简听大学 senpod

你的专属复习播客站——把复习装进耳机。

- 站点:GitHub Pages(本仓库根目录即站点根)
- 技术:纯静态单页应用(无框架、无构建依赖),PWA 支持离线收听
- 设计:纸质笔记本风,米白纸底 + 衬线字 + 竹青绿荧光笔

## 网页怎么打开

手机上直接访问 Pages 地址即可;建议「添加到主屏幕」,之后像 App 一样全屏打开。
第一次听过的内容会自动缓存,没网(地铁、隧道)也能继续听。

## 新增一集(维护手册)

1. `audio/` 放 MP3(命名如 `ep002-lou-gu.mp3`),`afinfo 文件.mp3` 读出实际秒数
2. `transcripts/` 放 Markdown 文稿(同名 `.md`)
3. `uv run --with markdown tools/render_transcripts.py` 渲染出 `transcripts/html/*.html`
4. `data/episodes.json` 里登记一集:`id/no/chapter/title/latin/points/duration/audio/transcript/date`
5. 需要新章:在 `courses[].chapters` 里加一条(有集后自动从"计划中"转为正章)
6. `sw.js` 顶部 `VERSION` 号 +1(让已访问设备刷新缓存)

### 同一集加第二个声音

集对象加 `voices` 数组即可,首页集卡/单集页/播放面板都会出现声音切换 chip(只有一个声音时不显示切换):

```json
"voices": [
  { "id": "main", "label": "杨田版", "audio": "audio/xxx.mp3", "duration": 563 },
  { "id": "rongzhi", "label": "荣老师版", "audio": "audio/xxx-rongzhi.mp3", "duration": 565 },
  { "id": "liudichang", "label": "刘DC版", "audio": "audio/xxx-liudichang.mp3", "duration": 550 }
]
```

- 首条 id 必须是 `main`(沿用旧进度键,老听众进度不丢);朋友版时长用 `afinfo` 实测
- 听众的声音偏好全局记忆(`senpod.voice`),某集没有该声音时自动回落默认版
- 每个声音的进度和离线缓存分开记
- 不写 `voices` 的集行为完全不变(单一 main 声音)

## 字体

Noto Serif SC Variable(fontsource 分块 woff2,OFL 许可,见 assets/fonts/LICENSE)。
浏览器按 unicode-range 只下载用到的字块。升级字体跑 `tools/sync_fonts.py`。

## 目录结构

```
index.html        SPA 壳(单页应用,切页不断播)
assets/css/       样式(纸质笔记本风)
assets/js/app.js  路由 / 播放器 / 进度记忆 / 搜索 / 离线缓存
assets/fonts/     思源宋体可变字体(fontsource 分块)
assets/icons/     PWA 图标(tools/make_icons.py 生成)
audio/            播客 MP3
transcripts/      Markdown 文稿 + 渲染出的 html/
data/             episodes.json(全站内容清单)
tools/            维护脚本
sw.js             Service Worker(VERSION +1 = 推缓存更新)
```
