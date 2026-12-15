# 《雾汀行动》1.0.3 交战视听设计

[进入本机试玩](http://127.0.0.1:37467/?lobby)　·　[交战预览](http://127.0.0.1:37467/gallery?fx=1)　·　[立体声试听](http://127.0.0.1:37467/gallery?fx=1&mix=1)

## 视觉参考

| 参考作品 | 重点观察 | 本次取舍 |
| --- | --- | --- |
| [《逃离鸭科夫》](https://store.steampowered.com/app/3167020/Escape_From_Duckov/?l=schinese) | 俯视小比例动物、自然地形、搜索到撤离的节奏 | 延续现有角色和地形，暖色亮点只短暂出现在开火和接触处 |
| [《小动物之星》](https://store.steampowered.com/app/843380/Super_Animal_Royale/) | 动物剪影、多人环境下的目标辨识 | 准星、弹道和受击方向各有自己的形状，按阵营分色 |
| [GUNTOUCHABLES](https://store.steampowered.com/app/2543510/GUNTOUCHABLES/) | 合作 PvE 中的敌群和队友 | 队友火力有单独颜色，伤害数字和命中准星只反馈给实际命中者 |
| [Tiny Troopers Global Ops](https://store.steampowered.com/app/1374350/Tiny_Troopers_Global_Ops/) | 斜俯视 3D 角色和动作 | 把后坐动作分给身体、翅膀和手持模型，角色比例不变 |
| [ZERO Sievert](https://store.steampowered.com/app/1782120/ZERO_Sievert/) | 俯视撤离中的视线和局内风险 | 只绘制当前视图可见的交战事件，保留掩体和视野限制 |

## 技能调研与实现

查阅公开的 [fps-shooter](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/main/skills/genres/fps-shooter/SKILL.md) 及其[游戏反馈章节](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/main/skills/genres/fps-shooter/references/shooting-and-feel.md)，把输入响应、持续触发和结果确认拆开。参考 [game-feel](https://github.com/minhhoit/gamedev-agent-skills/blob/main/skills/disciplines/game-feel/SKILL.md) 的分层反馈与缓动建议，以及 [Riot 的特效教学](https://www.riotgames.com/it/artedu/visual-effects) 对画面可读性的要求。仅参考公开设计方法，未安装外部脚本或导入第三方美术与音效。

- 旧输入在两次发送之间可能丢掉按下动作。同一个宿主帧里的松开也会覆盖按下。现用点击标记保存角度，服务端只接受一个短暂待发动作，仍检查弹量、冷却、装填、闪避和序号。移动样本继续限频。一次有效短按只扣一发。
- 独立准星画布放在提示条和战斗特效上层。中心青点和黑边白色四臂的位置始终固定，后坐扩散、装填进度、命中斜线各自在外围绘制。按 C 将尺寸放大到 134%。打开面板、失去操作权、离开游戏画面或进入观战时隐藏。
- 鼠标按下时预测第一发的动作、光和声。服务端返回本席序号后去重。持续射击由实际事件驱动。只有已确认的伤害、格挡、击倒会点亮命中准星。225 毫秒左右的连续伤害按目标合并，显示扣除防御和过量部分之后的实际值。
- 鼠标坐标反算和三维投影共用缩放及俯角。视觉位移不影响输入或碰撞。弹丸位置按当前速度补间，最多前推 48 毫秒，遇到障碍即停。离开视图时停止绘制。白芯压在带色短尾上，近距离命中补一个接触亮点。
- 开火时用至多四个局部光源照亮模型和地面，辅以短焰、烟、落壳和动作回弹。木面有飞屑，石面有碎尘，金属有亮火星。敌人受击短亮并后仰，格挡用青色脉冲，击倒用暖色碎羽。角色受到伤害时显示来向，不暂停联机世界。V 切换镜头震动，默认尊重系统减少动态效果设置。
- 再用同一组事件表现搜索、拾取、补给、治疗、闪避、救援、接通电台与撤离。敌人动作准备期间在地面显示进度和方向，便于从拥挤场面辨认威胁。

## 声音

按 [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) 和[组合声音的示例](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Advanced_techniques)实现本地合成。每件武器有独立的起音频段、低频、衰减和机械声组合，散射与重型单发增加独立声层。重放时音高和噪声取样位置小幅变化。室内使用短反射，室外延长尾声。远处事件按距离衰减并左右定位，近身受击按来向分声道。为本人反馈保留混音余量，限制同类事件的重复触发，末端统一压缩。角色脚步按移动距离触发，木桥与室内、道路、野地使用不同质感。N 切换静音。

[交战预览](http://127.0.0.1:37467/gallery?fx=1)只在本机预览宿主提供。它固定了遭遇位置，用正式规则驱动交战和投影，复用正式镜头、模型、着色器、弹丸和声音。点击启用声音，空格切换 0.3 倍慢放，右方向键轮换装备，Esc 返回试玩房间。通过 t 参数可在 0 至 5900 毫秒间定格。该场景不连接平台，也不会写入任何账号进度。

[试听页](http://127.0.0.1:37467/gallery?fx=1&mix=1)利用同一混音器和模拟事件在 OfflineAudioContext 导出 15 秒双声道 WAV。依次试听 轻型冲锋枪、猎用霰弹枪、精确步枪、宽口霰弹枪。其响度只代表此样本，并非线上最坏工况。
