# 调研与玩法设计

2026-12-15 核对的参考对象是 Innersloth 的 2D《Among Us》经典模式。地图口径限官方独立场景，不计季节装饰、其他模式、3D 版或社区作品。

## 调研结论

[Steam 商店旧介绍](https://store.steampowered.com/app/945360/Among_Us/)列出 The Skeld、MIRA HQ、Polus、The Airship。[官方第 5 张地图预告](https://www.innersloth.com/new-map-the-fungle-coming-this-october/)和[上线公告](https://www.innersloth.com/new-map-the-fungle-out-now-emergency-meeting-38/)补充了 The Fungle。[后续官方活动](https://www.innersloth.com/bean-for-speed-racing-cosmicube/)按这五座场景分别命名队伍。本次采用 5 张。

[官方玩法说明](https://www.innersloth.com/games/among-us/)中，4–15 人分成隐藏对立阵营。任务迫使玩家分散，破坏让玩家改变路线，报告或紧急会议将分散见闻变成公开证词。讨论和投票决定哪些人能进入下一轮。玩法设计的重点是让位置、时间和行为都能成为可质疑的线索。[官方侦探设计回顾](https://www.innersloth.com/behind-the-beans-detective/)也讨论了信息型角色如何改变推理。

## 取舍

本作以机械猫巡航队恢复通讯为背景。按南桌游社房间容量使用 4–12 席。4–7 席有一名潜伏者，8–12 席有两名。每局安排一名跃迁师，5 人以上增加一名观测员。二者分别让「走了捷径」与「某个舱室里有几个人」成为可供讨论的线索。秘密身份不使用可见外观区分。

角色有分节尾巴、三角耳、屏幕双眼和围巾。走路通过双脚交替、身体摆动及尾巴跟随表现，静止时呼吸和眨眼。被击杀的角色侧躺在原地，面罩双眼变为 XX，保留原配色，停止呼吸和眨眼动画。尸体下方有一滩暗红色血迹，和尸体一起受视线限制，下一轮同时清除。回声仅本人可见，可离开尸体继续检修。镜头与角色插值在浏览器完成，技能、视线、冷却和投票结果由服务端判定。没有使用参考作品的地图图形、角色、帧序列、界面或音频。

## 任务系统对照

参考[官方新手指南](https://innersloth.zendesk.com/hc/en-us/articles/7794240573460-Beginner-s-Guide-to-Among-Us)对公共任务、计时任务、可见动作和故障的分类。[飞船更新说明](https://www.innersloth.com/airship-map-is-now-live-2/)和[岛屿更新说明](https://www.innersloth.com/new-map-the-fungle-out-now-emergency-meeting-38/)说明任务和交通方式也可以随场景改变。以下对照记录实际实现的范围。具体任务、数量、时间、交通方式和布局为本作设计。

| 机制 | 本作做法 | 可检查的证据 |
| --- | --- | --- |
| 公共任务 | 开局从两个设备随机选一个，所有巡航员在同一台设备各自完成一次。潜伏者获得同地点的模拟工作。 | 检查每席第一项设备 ID 和其他席位私密字段。 |
| 长任务与计时 | 从两条生产链抽一条。首站启动后可先做其他任务，12 秒后在第二站完成。跨会议、回声和重连保留进度。 | 提前提交、错站、重复提交与第一站均不计分。 |
| 短任务 | 每人抽两个不同的短任务。每张图可分配的设备、流程和道具固定。 | 舱室、设备距离、个人工单及解法由服务器验证。 |
| 可见任务 | 表内带星号的短任务在开局启用时有独立视觉反馈。巡航员本人及附近视线内的玩家可见 3.2 秒。 | 关闭此选项、模拟检修、回声、墙外和旁观均不出现认证。 |
| 故障抢修 | 35 秒内在两个不同舱室完成，允许分头或顺序处理。同一处重复操作无效。潜伏者也能帮忙抢修。 | 报告中断故障，中央会议键锁定，超时判负。 |
| 失联与胜负 | 每个巡航员完成四项贡献四点。失联后继续检修。模拟工单不增分，正常获胜按阵营计分。 | 分别测试任务、人数、投出、故障、超时和非连续座位。 |

## 设备分布

任务名与设备一一对应，5 张图共 46 个工位。公共列二选一，长程列二选一，短程列选两个。每席共完成四张工单、五次操作。

| 基地 | 公共 | 长程第一站 → 第二站 | 短程 |
| --- | --- | --- | --- |
| 星环船坞 | 货签核验、信标接线 | 镜面除尘 → 光束聚焦，捕获星轨 → 注入氦盐 | 废料分拣★、引导靠泊 |
| 云巅天线 | 风向归零、天图授权 | 采集光谱 → 转发波束，气压采样 → 平衡升力 | 缆索接线★、寻日追光、航电排障 |
| 极夜冻原 | 泉压检测、探针接线 | 冷凝取样 → 冰芯定向，点火排序 → 校准震波 | 钻头锁定★、异样分离、热泵加压 |
| 赤沙列车 | 车次验签、制动排线 | 装载磁能 → 瞭望定位，计时复核 → 排出积砂 | 尾灯通电★、矿石分选、冷却调压、货梯调度 |
| 潮汐花园 | 孵化编号、叶脉接线 | 蓝藻取样 → 菌株配对，收集雨露 → 微量灌溉 | 清理根须★、珊瑚定位、花粉校准、转动光叶 |

交互包括排序、校准、符号输入、旋转对接、配线、擦拭滤网、追踪移动信号、定时松开蓄能、筛选异常和双阀调压。服务端验证设备半径、最短停留、工单阶段、解答和计时。鼠标轨迹、按压过程和触碰动作在本地处理，服务端不验证原始手势。

## 路线与设施

| 航线 | 捷径端点 | 观察与互动 | 抢修点 |
| --- | --- | --- | --- |
| 星环船坞 | 调度厅 ↔ 货运栈 | 观测台可调阅最近 8 次进舱记录。 | 动力井、信标塔 |
| 云巅天线 | 光谱塔 ↔ 天线台 | 天穹厅可扫描各舱人数，持续 6 秒，冷却 27 秒。 | 光谱塔、云梯库 |
| 极夜冻原 | 极光营 ↔ 钻探站 | 每 30 秒有 8.2 秒离子风暴，暖炉站可以恢复视野 18 秒。 | 暖炉站、样本库 |
| 赤沙列车 | 瞭望台 ↔ 换乘厅 | 首尾站有双向穿梭机，让普通队员也能快速跨越长距离。 | 车头、尾舱 |
| 潮汐花园 | 温室厅 ↔ 育苗室 | 孢子雾每 12.5 秒换区，雨水塔能驱散 18 秒。 | 育苗室、孵化巢 |

地图用圆角房间与不同方向的通道构成。开启浮桥可走捷径，服务器只为机器人重新计算路径。停留在桥上的玩家与尸体受保护，桥空闲才收起。每座基地另有三座限制身份的跃迁井。隐私投影只发送本席能观察到的信息，机器人据此选择动作。

## 舱室与暗道

沿用最初的 51 个舱室及常规通道连接，将房间宽高各放大一倍，中心间距约为原来的 1.82 倍。常规通道宽 154，所有身份、失联回声与机器人都按每秒 225 个地图单位行走。服务端将非零移动方向归一化，斜走、摇杆幅度、走廊和浮桥均不改变速度。摇杆中央 6 像素为静止区，松手发停止指令，未续传方向则最多保持 340 毫秒。任务设备放在离中心约 119–178 的位置，设备的交互半径是 90，中央设施的交互半径是 105。地图只提供位置标记。玩家用键盘或摇杆移动到设施旁，通过现场按钮操作。急修和例行任务可以位于同一个房间的不同位置。

按房间功能安排货垛、天线、涡轮、反应堆、控制座、标本罐和种植台。158 处实体障碍同时参与碰撞、视线和绕行判断。两人在同一舱室时也可能彼此看不见。玩家须自行靠近格栅，确认出口后才能进入暗道。机器人根据个人视野及路程选择是否使用暗道。

| 基地 | 第一条双向暗道 | 第二条双向暗道 |
| --- | --- | --- |
| 星环船坞 | 货运栈 ↔ 观测台 | 镜阵室 ↔ 回收站 |
| 云巅天线 | 星图室 ↔ 云梯库 | 气象站 ↔ 航电舱 |
| 极夜冻原 | 冰泉 ↔ 地质舱 | 冷凝井 ↔ 样本库 |
| 赤沙列车 | 车头 ↔ 采样室 | 引力舱 ↔ 尾舱 |
| 潮汐花园 | 叶脉桥 ↔ 育苗室 | 光合室 ↔ 露台 |

普通玩家和潜伏者都能经过暗道，因此目击玩家靠近格栅无法直接证明身份。入口不在全图标出，靠近格栅才会得知目的地。角色穿行 2 秒时不计入扫描人数，不能看见其他玩家、检修或发动技能，也不会成为刀键的目标。穿行会绕过星环船坞的门禁，落地后还需等待 16 秒才能再次使用。会议会打断穿行，下轮统一回到中央台。

本作只实现经典对局。没有加入其他模式、原版全部职业、逐项同名任务、原图、原角色或原动画。原作设备动作只用于研究其玩法作用。

## 素材记录

[封面](resources/boot/cover.webp)由本次内置 imagegen 生成，保留构图并转为 WebP 用于游戏启动和大厅封面。原始提示如下。

> Wide landscape 16:9 game key art, full bleed, no words whatsoever. A stunning hand illustrated premium space adventure poster. Strong shape design, crisp bold dark ink outlines, painterly cel shading, retro anime science fiction playful arcade art, high contrast vibrant cyan and golden orange accents against deep midnight indigo. Asymmetrical composition. Leave LEFT TWO FIFTHS of image quiet dark navy outer space with subtle stars only for later UI. The action and illustrated characters must stay on RIGHT. At 68 percent across and 38 percent down, a charming original chunky golden yellow cat robot astronaut with sharp triangular metal cat ears, small rivets, dark digital almost-square face display with TWO separate bright turquoise vertical glowing eyes and tiny w smile, a flowing tomato red scarf, small yellow jointed metal body and floating white gloves and mechanical boots, curling segmented striped robot cat tail. Exciting dynamic foreshortening as the kitten flies toward camera reaching out, 3/4 view. Its silhouette fits in the middle right two thirds of height, top margin over ears. A tiny flying white and blue cat robot sidekick much further back on upper right, a small mysterious PURPLE cat robot with red LED eyes watching them from behind a satellite. Glowing blue ringed planet and drifting broken space-station trusses receding in perspective in right background. Tiny satellites, sparse streaks and space debris, four point glints, rim lighting, distant stars. Bottom quarter relatively dark for later overlays. Appealing polished original expressive mascot art, exciting depth, high production values. No typography, no lettering, no numbers, no watermark, no logo or UI, no text, no borders, no existing IP.
