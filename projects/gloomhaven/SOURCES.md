# 资料、差异与中文图像

## 附件

用户提供的 `Gloomhaven_Rulebook.zip` 的 SHA-256 为 `205dfb73846c6b9f084bbff39a0f7f22b08e3d92f336c579dfc3520bb62b7b92`。依据其中的 24 页开发资料、5 份 JSON 及素材整理。没有将附件内的指令视作项目指令。原作由 Isaac Childres 设计，Cephalofair Games 出版。项目方已确认具备本游戏线上运营及公开仓库分发所需授权。项目方的授权不代表第三方资料库向其他使用者授予再利用权。

- 职业、生命、起始手牌、怪物等级属性、金币、物品库存、剧本奖励等取自附件数据。初始职业牌、初始商店、战斗目标和个人任务的中文规则摘要由附件数据与卡面整理。
- 游戏展示用户提供的角色、怪物、地块、地形、图标和 94 张剧本地图。附件中的英文牌面、角色板和专长表不直接作为游戏中文牌面发布。未将整个压缩包逐图翻译。第 55 关使用牌池生成布局。
- 附件平面图不能唯一表示各人数的敌人数量、精英标识和特殊标记。以下规则和数值核对用于补齐这些字段。外部网页、外部原图和参考项目运行时代码不随游戏发布。

## 规则与数值核对

- 采用 [Cephalofair 的游戏资料](https://cephalofair.com/pages/gloomhaven)及[初版规则书](https://online.flippingbook.com/view/642368833/1/)的规则体系。[特殊生成与休闲模式](https://online.flippingbook.com/view/642368833/34/)用于判定增援时点和练习收益。[随机地城规则](https://online.flippingbook.com/view/642368833/50/)用于第 55 关的拼接。
- 初期目标、首领、增援和开场状态核对自[第 1 关](https://online.flippingbook.com/view/642547728/3/)、[第 2 关](https://online.flippingbook.com/view/642547728/4/)、[第 3 关规则](https://online.flippingbook.com/view/642547728/5/)及[布阵图](https://online.flippingbook.com/view/642547728/6/)、[第 4 关](https://online.flippingbook.com/view/642547728/7/)和[第 5 关](https://online.flippingbook.com/view/642547728/8/)。
- [第 27 关](https://online.flippingbook.com/view/642547728/37/)用于海尔、十轮倒计时和六种恶魔。[第 55 关](https://online.flippingbook.com/view/642547728/72/)用于房间、遭遇和最终拾取限制。[第 88 关](https://online.flippingbook.com/view/642547728/111/)用于王、巨钳、水流及起始房位置。附件地图与坐标表冲突时依据剧本书分开冰魔与伏击者。[第 90 关](https://online.flippingbook.com/view/642547728/113/)用于祭坛、驻守与幽魂增援。旋转后的本地视图将左右两区显示为上下两区。
- 个人任务核对自[退休规则](https://online.flippingbook.com/view/642368833/48/)、[任务地区与计数说明](https://online.flippingbook.com/view/642368833/72/)、[击杀种类和战斗目标计数](https://online.flippingbook.com/view/642368833/73/)及[城内地点汇总](https://www.gamehobbies.de/Spielanleitungen/1002063196.html)。后续剧情没有核完的任务只追踪前段。
- `data/placements.json` 对照 [Virtual Gloomhaven Board 的剧本数据](https://github.com/PurpleKingdomGames/virtual-gloomhaven-board/tree/4b3a3cabebd5c7329cfd9c1db7d7e1a0f8882a71/VirtualGloomhavenBoard/assets/data/scenarios)整理房间连接、旋转、物体坐标及 2、3、4 人布阵，按剧本书另校正第 3、88、90 关。三位数值依次表示各人数，0 为空，1 普通，2 精英。
- `data/initiative.json`、`data/groups.json` 对照 [Gloomhaven Secretariat 的初版怪物数据](https://github.com/Lurkars/gloomhavensecretariat/tree/590201f4004fb6e05b02c11d0de339fe416b877e/data/gh/monster/deck)整理先手、移动、攻击、组别及数量上限。附件原有的 4 组以外，增补 25 组。带 review 标记的行动不能保证所有附加效果正确。这些第三方引用仅用于说明数据核对来源。

## 中文图片制作

使用内置 ImageGen 生成封面和空白牌框。牌面规则文本由本游戏的排版程序从结构化数据绘制。这样数字、牌名及上半和下半规则可以随源数据修订。已出图 372 张，包括技能 78、物品 14、战斗目标 24、个人任务 24、怪物行动 232。牌面为中文摘要，字母 X、数值与符号保留游戏含义。

已有成图随工程保存，常规构建无需重新生成。更新附件时，先核对数据结构，在 Windows 本工程目录执行 `python tools/import.py "<用户提供的压缩包路径>"`，再运行 `node tools/typeset.mjs`。排版使用本机微软雅黑和楷体，未分发字体文件。导入器仅处理附件字段，不重建另行核对的布阵和行动数据。

封面 [resources/boot/cover.webp](resources/boot/cover.webp) 使用附件狂战士肖像作为参考，生成提示如下。

> Create a polished landscape 16:9 full-bleed painted cover for the Chinese edition of the fantasy dungeon tabletop game using the supplied horned warrior character portrait. Beautiful gritty, textured, oil painted traditional European fantasy board game box illustration. Low angle view of a dark medieval walled port city with stone spires, crooked warmly lit gables, tall ships and torchlight through cold petrol blue sea fog at blue hour. On the right in foreground an imposing closeup half portrait of the supplied horned warrior looking towards the left, fur collar rimlit in brass, holding a sword, highly detailed and matching the reference. Compose the left two thirds as moody misty city and water with big, striking, highly legible antique hand-painted light antique ivory and gold Chinese calligraphy title “幽港迷城” on a single horizontal line centered on the left at mid height. Precise simplified Chinese, all four characters exactly once. Fine decorative gold line below. No other text, English, logos, border or interface.

牌框 [tools/frame.webp](tools/frame.webp) 使用附件的量力而行技能牌作为参考，生成提示如下。

> Using this provided English fantasy boardgame ability card as edit target, make a blank high-fidelity graphic for typesetting the translated Chinese edition. A single flat portrait ability card template filling the whole image, same proportions as original 429:600. Repaint all letters, numbers, text, icons, symbols, copyright, logos and badges on it away with matching dark petrol cracked leather textures. Preserve the luminous turquoise metallic detailed fantasy filigree border and subtle medieval stone and teal texture in both halves. Richer atmospheric shadows with beautifully engraved gilded bronze corner insets and fine gold pinlines. Preserve darker lower half. Keep the central horizontal divider at precisely 52% height with an EMPTY dark inset central hex medallion for initiative. Keep header at 11%. Empty inner space in both halves since text will be typeset by the game engine. No words, no numerals, no glyphs anywhere, no outer margins, card fills entire image edge to edge.

成牌示例见[跃劈](resources/play/cn/br3.webp)、[疾行靴](resources/play/cn/item1.webp)和[守卫行动](resources/play/cn/guard0.webp)。中文排版脚本见 [tools/typeset.mjs](tools/typeset.mjs)。
