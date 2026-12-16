# 山水棋局美术

2026-12-16 使用 OpenAI 内置图像生成工具独立生成两幅原创画面，未输入参考图。保留生成像素尺寸，通过本地 Chrome 的 WebP 编码器转码，质量参数 0.92。封面由平台按资源哈希取用，棋局背景经游戏资源清单解析。棋盘、木纹、棋子、图标和音效由本工程绘制或合成。

| 静态资源 | 尺寸 | 字节 |
| --- | --- | --- |
| [大厅封面](resources/boot/cover.webp) | 1921 × 819 | 522348 |
| [对局背景](resources/boot/mountains.webp) | 1672 × 941 | 308530 |

## 大厅实测

下图取自隔离大厅。桌面 2.06∶1 与窄屏 2.35∶1 均保留整排黑白棋子，人数角标位于左上树枝处。卡片文字由宿主渲染。

![桌面大厅](evidence/cover-desktop.png)
![手机大厅](evidence/cover-mobile.png)

## 封面生成提示词

Use case: stylized-concept. Original premium Chinese board game cover, wide 16:9 landscape, edge-to-edge artwork for a Gomoku game. A breathtaking close oblique macro view of an exquisite honey-gold kaya wood goban, with fine dark straight intersecting evenly spaced grid lines, a small cluster of smooth lenticular black obsidian and ivory shell white go stones resting precisely on the intersections, satin reflections, soft natural shadows. One diagonal line of five black stones facing an offset group of four white stones. Bold legible shapes. The stones are large in the foreground and occupy the central horizontal band. At the far edge of the board a painterly miniature world of tall layered ink-wash mountains, winding glowing mist, dark blue-green mineral jade, a luminous apricot rising sun slightly right of center surrounded by mist. A wind-swept black pine silhouette from the left edge and just a few small vermilion maple leaves caught mid-air. Fine Japanese woodblock meets Chinese landscape illustration with hand-painted detail and tactile cinematic 3D still life, elegant and dramatic, deep petrol teal shadows and warm gold rim light. Keep key stones centered within the middle 65% height, for a very wide 2.35:1 crop. No people, no lettering, no text, no signatures, no seals, no logos, no interface, no border, no chessmen, no checkered squares.

## 棋局背景生成提示词

Use case: illustration-story. Wide horizontal panoramic 16:9 wallpaper, an original exquisite traditional Chinese 青绿山水 landscape painting in the style of a deluxe cinematic board game, mineral pigment and gold dust on textured silk. Deep moody petrol teal dusk, dark malachite cliffs with finely gilded contours layered in mist, winding river, slate jade fog, tall fine ink-painting windswept pines emerging from the bottom left cliff and bottom right, a single delicate branch of red-orange maple leaves framing the upper right corner, a small muted warm golden sun behind the mist at the upper left quarter, silhouettes of three tiny distant cranes, hazy pale gold glow on the water far below. Elegant, calm, intricately detailed, poetic, atmospheric perspective, delicately painted scroll art. Designed for game background with a large square overlay covering the central half, so place all details of interest in the outer left and right quarters. Deep dark hues fade at top and bottom, soft subdued contrast. Only scenery, absolutely no text, no script, no logos, no seals, no frame, no calligraphy, no figures, no foreground board, no stones or game pieces, no UI.
