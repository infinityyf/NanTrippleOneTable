# 雾汀行动 · 玩法与接入调研

2026-12-15 · marsh-run · 首轮目标为桌面浏览器 1–4 人好友 PvE。

## 哪些体验值得保留

- [《逃离鸭科夫》Steam 本体 3167020](https://store.steampowered.com/app/3167020/Escape_From_Duckov/?l=schinese)由 Team Soda 开发，商店标注单人。核心是带着有限空间出发，在不确定的收益和撤离时机之间做选择。参照[制作人访谈及实机图](https://store.epicgames.com/en-US/news/escape-from-duckov-interview-jeff-chen-story-behind-success)，用角色比例、色块明度和接地阴影保证俯视下的可读性。自创青芦港和沿河据点、戴帽水鸟、敌对搜寻队和架空装备，所有模型、界面和关卡均重新创作。
- [操作讨论](https://steamcommunity.com/app/3167020/discussions/0/686365984769002161/)与[体验评测](https://steamdeckhq.com/game-reviews/steam-deck/escape-from-duckov/)表明移动方向与鼠标朝向分开、短时闪避、视线外声响很重要。设计为 WASD、鼠标跟随、短冲、切换武器，客户端立即表现移动，服务器决定碰撞和收益。
- [地图路线资料](https://www.gamersky.com/handbook/202510/2037005_3.shtml?gsAppOpenWithNewWindow=true)和[搜索与撤离拆解](https://lichunyiiris.github.io/escape-from-duckov-teardown/)体现了固定地标、随机容器内容和途中改道。当前版本为六张分开进入的地图，首图青芦港有南岸短程回收线、首领据点和远端海图库。翻找要花时间，背包有容量和负重，出局会损失携带物，安全撤离才能带出。给新手保留基础配装。
- [社区合作模组的功能记录](https://github.com/Mr-sans-and-InitLoader-s-team/Escape-From-Duckov-Coop-Mod-Preview)说明联机要处理场景交互、敌人、容器、掉线和观战。这里只参考问题清单。敌人是局内实体，队友可救援、分别撤离，战利品逐件唯一。队员私有背包不广播。关卡和经济不依赖模组或原游戏。

## 路线与经济

[经济设计和数值验收](ECONOMY.md)记录了《三角洲行动》的区域设计资料、撤离指标、好友合作的经济恢复机制、换购和跨局消耗。[地图设计](MAPS.md)列出六张地图的主题、首领、物资库和路线选择。

## 技术取舍

已核对[线上发现文档](https://table.2b81adad.nip.io/.well-known/nan-platform.json)、[接入指南](https://table.2b81adad.nip.io/integration.md)、[资源规范](https://table.2b81adad.nip.io/resources.md)和[发布格式](https://table.2b81adad.nip.io/release.schema.json)。本机检出比线上旧，工程单独固定网站公开 SDK 和校验器至 0c19ec2。实时扩展使用 50 ms 服务端步长，每条消息上限 2048 字节，个人视图由宿主推送。传统逐次 act 不能承担连续移动，固定外站入口也不能承载这套自定义规则。选择独立规则包，使用 SDK input 和 frame。参考[本地预测](https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html)和[其他实体插值](https://www.gabrielgambetta.com/entity-interpolation.html)，不以客户端坐标判定结果。

托管脚本上限 200000 字符，媒体格式没有 GLB。使用 WebGL 程序化实体网格、正交相机、动态光影和绘制图标，资源不依赖 CDN。静态地形由两端共用本工程的关卡数据，实时帧只传变化中的状态。人物和存档绑定宿主 SDK 提供的本游戏身份，游戏不读取密码、控制凭据和平台数据库。

[游戏边界](https://table.2b81adad.nip.io/boundaries.md)约定个人存档可由玩家自行改写，仅在对局进行中有控制权时可写。首版按好友 PvE 的信任模型保存个人进度。不要把这份数据用于交易、排行榜或付费权利。出发前预留随身物，结算保留写回窗口并防重复入库。断线超过窗口、维护强制中止均有资产损失风险。

正式持久经济需要平台单独评审通用功能。建议宿主以 gameId、玩家、存档版本原子预留物品并向规则注入白名单初始数据，结算以 matchId、seat 与流水号幂等提交增减项和角色经验，离线也能入库。旧 SDK 保持个人槽读写。补测双端竞争、服务中断重放、撤回预留与旧版本回退。游戏本身不修改宿主。
