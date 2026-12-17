# 界面图制作记录

2026-12-16 用内置 ImageGen 生成以下两张界面插画，用于本游戏的大厅封面与桌布。以原始分辨率编码为 WebP。没有使用网页中的牌图，也没有将其他概念草图用作卡片。两种大厅裁剪见 `evidence/cover-crops.png`。项目委托方提供本游戏的卡牌 PNG、清单和开发规则，并指定将含 AI 的版本发布至南桌游社。36 张原图未经改绘，摘要见 artwork.sha256.json。未附第三方通用再分发许可，此记录不向其他项目授予复用权。

## [大厅封面](resources/boot/cover.webp)

1923 × 818，407170 字节。SHA-256 为 `038df88dc7d6626704c039b8c2cb2073eb3421d988b60f0edc9125a75c3895be`。

> Use case: illustration-story. Paint a wide cinematic landscape 2:1 full bleed board game box cover illustration, without lettering, for an original fantasy dwarven crystal mine deduction tabletop game. Across the left third, big expressive portrait of a stocky dwarf prospector with a bushy ginger beard and old hammered bronze helmet carrying a glowing headlamp, blue wool scarf, warmly lit face and curious eyes looking towards the right. On the right a wary second hooded dwarf scout in muted deep teal holding a gold lantern, crooked eyebrow. Between them a winding railway and wooden trestle bridges descending into the awesome vastness of a dark turquoise blue cavern and a split geode of glowing amber honey crystals in the middle distance. Stalactites above, tiny glittering motes, deep inky silhouette vignette edges. Mid century adventure book illustration, handcrafted gouache and beautiful bold ink details and brush textures, atmospheric depth and dramatic warm golden-orange lights against petrol blue night, appealing sophisticated modern European illustrated board game art. Keep both characters' eyes and the focal point across the horizontal centerline, safe in a 2.35:1 crop. No text at all, no graphic borders, no logos, no floating cards, no UI.

## [矿洞桌布](resources/boot/cavern.webp)

1774 × 887，181430 字节。SHA-256 为 `17e23cc6162ee3b73461caf9e90e6529d95c9797507834aba4a575f546926d7b`。

> Use case: illustration-story. Create a wide panoramic 2:1 environment art backdrop for a beautifully hand illustrated original dwarven mining board game. This is a playable board background. A vast very dark deep muted petrol blue mine cavern with subtle layers of natural smoky gradients in the center. The central 74% width and 84% height area must be mostly EMPTY low contrast dark shadowy blue teal negative space, like looking into the abyss. ALL detail, structures and lights confined to extreme margins of this panoramic image. A framing vignette. At far left: cropped timber scaffold, a rope and a warm, golden hanging oil lantern on a beam, faded blue quartz and a wooden mine cart on rails below in bottom left. At far right: jagged dark teal rocks with a cluster of bright glowing amber crystals sticking into view, mine scaffolding with tiny warm lights and chain far right behind. Tight to the lower edge: glints of a mining railway along the rocks, scattered stones, sparks of golden dust. Along top edge some silhouetted stalactites. Rich layered atmosphere. Very professional handpainted fantasy adventure book illustration, gouache brush textures, woodcut ink strokes, painterly and tactile, strong silhouettes. No characters, no people, no writing, no frame lines, no UI, no boxes or grids. Do not place any light in the middle of the image.


## 1.0.1 牌图传输

在本机 Chrome 中按编号解码上述 36 份原件，以 Canvas 2D 的 high 采样等比例缩至 224 × 348，编码为质量 0.82 的静态 WebP，随游戏提交。原件、牌号、方向、图案及使用范围不变。牌桌按可见牌请求小图，查看单牌详情时请求原图。
