// Curated multi-theme Chinese word bank (8 core categories + 4 community-style mod packs, ~700+ prompts)
// plus matching, difficulty filtering and TXT/JSON pack parsing helpers. Universal ESM (Node + Browser).

export const CATEGORIES = [
  { id: 'daily', name: '日常物品', icon: '🎒', group: 'base', desc: '常见生活好物，轻松上手' },
  { id: 'animal', name: '动物自然', icon: '🦊', group: 'base', desc: '萌宠猛兽与自然奇观' },
  { id: 'food', name: '美食饮品', icon: '🍜', group: 'base', desc: '小吃甜品水果与硬菜' },
  { id: 'job', name: '人物职业', icon: '👩‍🚀', group: 'base', desc: '职业形象与经典角色' },
  { id: 'action', name: '运动动作', icon: '🏃', group: 'base', desc: '运动项目与日常神态' },
  { id: 'place', name: '地点建筑', icon: '🏯', group: 'base', desc: '世界地标与熟悉场景' },
  { id: 'fantasy', name: '科幻奇幻', icon: '🛸', group: 'base', desc: '魔法道具与星际脑洞' },
  { id: 'idiom', name: '成语日常', icon: '💡', group: 'base', desc: '高频画面感成语与俗语' },
  { id: 'meme', name: '网络热梗', icon: '🎭', group: 'mod', desc: '表情包、谐音梗与开黑黑话' },
  { id: 'acg', name: '游戏二次元', icon: '🎮', group: 'mod', desc: '经典游戏、动漫道具与名梗' },
  { id: 'movie', name: '经典影视', icon: '🎬', group: 'mod', desc: '高国民度电影、动画与名场面' },
  { id: 'scene', name: '离谱脑洞句', icon: '🤪', group: 'mod', desc: '传画接龙神器：荒诞搞笑场景短句' },
]

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))

// Format: [word, difficulty(1=轻松, 2=适中, 3=烧脑), ...aliases]
const RAW_BANK = {
  daily: [
    ['雨伞', 1, '伞'],
    ['牙刷', 1],
    ['眼镜', 1],
    ['手表', 1],
    ['钥匙', 1],
    ['台灯', 1, '灯'],
    ['耳机', 1],
    ['背包', 1, '书包'],
    ['闹钟', 1, '钟表'],
    ['剪刀', 1],
    ['吹风机', 1, '电吹风'],
    ['吸尘器', 2],
    ['微波炉', 2],
    ['洗衣机', 1],
    ['电风扇', 1, '风扇'],
    ['充电宝', 2],
    ['键盘', 1],
    ['鼠标', 1],
    ['照相机', 1, '相机'],
    ['望远镜', 2],
    ['显微镜', 2],
    ['灭火器', 2],
    ['行李箱', 1, '拉杆箱'],
    ['扫把', 1, '扫帚'],
    ['水壶', 1, '热水壶'],
    ['保温杯', 2, '水杯'],
    ['马克杯', 2, '杯子'],
    ['筷子', 1],
    ['菜刀', 1],
    ['平底锅', 1, '煎锅'],
    ['电饭煲', 2, '电饭锅'],
    ['自行车', 1, '单车', '脚踏车'],
    ['滑板车', 2, '滑板'],
    ['婴儿车', 2],
    ['红绿灯', 1, '交通灯'],
    ['斑马线', 2],
    ['垃圾桶', 1],
    ['快递箱', 2, '纸箱'],
    ['创可贴', 2],
    ['温度计', 2, '体温计'],
    ['指南针', 2],
    ['地球仪', 2],
    ['沙漏', 2],
    ['风筝', 1],
    ['气球', 1],
    ['蜡烛', 1],
    ['火柴', 1],
    ['手电筒', 1],
    ['电池', 1],
    ['插座', 2],
    ['吉他', 1],
    ['钢琴', 1],
    ['小提琴', 2],
    ['架子鼓', 2],
    ['毛笔', 2],
    ['画板', 1],
    ['魔方', 2],
    ['折扇', 2, '扇子'],
  ],
  animal: [
    ['长颈鹿', 1],
    ['大熊猫', 1, '熊猫'],
    ['企鹅', 1],
    ['章鱼', 1, '八爪鱼'],
    ['海豚', 1],
    ['鲸鱼', 1, '大鲸鱼'],
    ['鲨鱼', 1],
    ['水母', 2],
    ['螃蟹', 1],
    ['海龟', 1, '乌龟'],
    ['蜗牛', 1],
    ['蝴蝶', 1],
    ['蜻蜓', 1],
    ['蜜蜂', 1],
    ['萤火虫', 2],
    ['瓢虫', 2],
    ['刺猬', 1],
    ['松鼠', 1],
    ['袋鼠', 1],
    ['考拉', 2, '树袋熊'],
    ['猫头鹰', 1],
    ['孔雀', 2],
    ['火烈鸟', 2],
    ['啄木鸟', 2],
    ['天鹅', 1],
    ['变色龙', 3],
    ['鳄鱼', 1],
    ['青蛙', 1],
    ['恐龙', 1, '霸王龙'],
    ['独角兽', 2],
    ['骆驼', 1],
    ['大象', 1],
    ['犀牛', 2],
    ['河马', 2],
    ['斑马', 1],
    ['狮子', 1],
    ['狐狸', 1],
    ['北极熊', 2],
    ['蝙蝠', 1],
    ['蜘蛛', 1],
    ['仙人掌', 1],
    ['向日葵', 1],
    ['蘑菇', 1],
    ['椰子树', 1],
    ['樱花', 2],
    ['竹子', 1],
    ['彩虹', 1],
    ['龙卷风', 2],
    ['火山', 1, '火山爆发'],
    ['瀑布', 2],
    ['流星', 1, '流星雨'],
    ['雪人', 1],
    ['日食', 3],
    ['极光', 3],
  ],
  food: [
    ['火锅', 1],
    ['糖葫芦', 1, '冰糖葫芦'],
    ['汉堡包', 1, '汉堡'],
    ['披萨', 1, '比萨'],
    ['薯条', 1],
    ['热狗', 1],
    ['三明治', 1],
    ['寿司', 1],
    ['拉面', 1, '面条'],
    ['饺子', 1, '水饺'],
    ['小笼包', 2, '包子'],
    ['油条', 1],
    ['粽子', 1],
    ['月饼', 1],
    ['汤圆', 2, '元宵'],
    ['烤串', 1, '羊肉串', '烧烤'],
    ['烤鸭', 2, '北京烤鸭'],
    ['荷包蛋', 1, '煎蛋'],
    ['冰淇淋', 1, '雪糕', '甜筒'],
    ['甜甜圈', 1],
    ['生日蛋糕', 1, '蛋糕'],
    ['纸杯蛋糕', 2],
    ['巧克力', 1],
    ['棒棒糖', 1],
    ['爆米花', 1],
    ['棉花糖', 2],
    ['珍珠奶茶', 1, '奶茶'],
    ['咖啡', 1, '拿铁'],
    ['可乐', 1, '汽水'],
    ['西瓜', 1],
    ['菠萝', 1, '凤梨'],
    ['草莓', 1],
    ['香蕉', 1],
    ['葡萄', 1],
    ['樱桃', 1],
    ['牛油果', 2],
    ['榴莲', 2],
    ['火龙果', 2],
    ['胡萝卜', 1],
    ['玉米', 1],
    ['茄子', 1],
    ['辣椒', 1],
    ['西兰花', 2],
    ['大蒜', 2],
    ['臭豆腐', 2],
    ['螺蛳粉', 3],
    ['蛋挞', 2],
    ['可颂', 2, '牛角包'],
    ['章鱼小丸子', 2, '章鱼烧'],
    ['烤红薯', 2, '烤地瓜'],
    ['酸奶', 2],
    ['煎饼果子', 2, '煎饼'],
  ],
  job: [
    ['宇航员', 1, '航天员', '太空人'],
    ['消防员', 1],
    ['厨师', 1],
    ['医生', 1],
    ['护士', 1],
    ['警察', 1],
    ['侦探', 2],
    ['魔术师', 2],
    ['小丑', 1],
    ['海盗', 1],
    ['忍者', 1],
    ['武士', 2],
    ['骑士', 2],
    ['国王', 1],
    ['公主', 1],
    ['巫师', 2, '魔法师'],
    ['科学家', 2],
    ['画家', 1],
    ['摄影师', 2],
    ['程序员', 2, '码农'],
    ['快递员', 2],
    ['外卖员', 2, '骑手'],
    ['飞行员', 2, '机长'],
    ['船长', 2],
    ['潜水员', 2],
    ['登山者', 2],
    ['理发师', 2],
    ['老师', 1, '教师'],
    ['法官', 2],
    ['指挥家', 3],
    ['DJ', 2, '打碟'],
    ['芭蕾舞者', 2, '舞者'],
    ['拳击手', 2],
    ['守门员', 2],
    ['钓鱼佬', 2, '渔夫'],
    ['农夫', 1, '农民'],
    ['考古学家', 3],
    ['吸血鬼', 2],
    ['木乃伊', 2],
    ['美人鱼', 1],
    ['圣诞老人', 1],
    ['财神爷', 2, '财神'],
    ['孙悟空', 1, '齐天大圣'],
    ['稻草人', 2],
    ['机器人', 1],
    ['外星人', 1],
  ],
  action: [
    ['游泳', 1],
    ['滑雪', 1],
    ['冲浪', 2],
    ['滑冰', 2],
    ['打篮球', 1, '篮球'],
    ['踢足球', 1, '足球'],
    ['打羽毛球', 1, '羽毛球'],
    ['打乒乓球', 1, '乒乓球'],
    ['射箭', 1],
    ['举重', 1],
    ['跳水', 2],
    ['拔河', 2],
    ['跳绳', 1],
    ['荡秋千', 1],
    ['滑滑梯', 1],
    ['放风筝', 1],
    ['骑马', 1],
    ['划船', 1],
    ['攀岩', 2],
    ['蹦极', 2],
    ['跳伞', 2],
    ['瑜伽', 2],
    ['打太极', 2, '太极拳'],
    ['打盹', 2, '睡觉'],
    ['熬夜', 2],
    ['刷牙', 1],
    ['洗澡', 1],
    ['自拍', 2],
    ['照镜子', 2],
    ['哭泣', 1, '大哭'],
    ['大笑', 1, '哈哈大笑'],
    ['打喷嚏', 2],
    ['打哈欠', 2],
    ['吹蜡烛', 2],
    ['拆礼物', 2],
    ['抢红包', 2],
    ['追公交', 2],
    ['遛狗', 1],
    ['铲屎', 2],
    ['做饭', 1, '炒菜'],
    ['握手', 1],
    ['拥抱', 1],
    ['跳舞', 1],
    ['唱歌', 1, 'K歌'],
    ['写作业', 2],
    ['看电影', 2],
    ['露营', 2],
  ],
  place: [
    ['长城', 1],
    ['金字塔', 1],
    ['埃菲尔铁塔', 2, '铁塔'],
    ['摩天轮', 1],
    ['过山车', 2],
    ['灯塔', 1],
    ['风车', 1],
    ['城堡', 1],
    ['树屋', 2],
    ['冰屋', 2],
    ['帐篷', 1],
    ['海岛', 1, '孤岛'],
    ['沙漠', 1],
    ['医院', 1],
    ['学校', 1],
    ['图书馆', 2],
    ['电影院', 2],
    ['游乐场', 2],
    ['动物园', 2],
    ['水族馆', 2, '海洋馆'],
    ['健身房', 2],
    ['理发店', 2],
    ['咖啡馆', 2, '咖啡店'],
    ['便利店', 2],
    ['加油站', 2],
    ['火车站', 2],
    ['飞机场', 2, '机场'],
    ['地铁站', 2],
    ['太空站', 2, '空间站'],
    ['鬼屋', 2],
    ['农场', 2],
    ['花园', 1],
    ['泳池', 1, '游泳池'],
    ['篮球场', 2],
    ['舞台', 2],
    ['大桥', 1, '跨海大桥'],
    ['隧道', 2],
    ['井口', 2, '水井'],
    ['天台', 2],
    ['澡堂', 2],
    ['茶馆', 2],
    ['菜市场', 2],
    ['博物馆', 3],
    ['天文台', 3],
  ],
  fantasy: [
    ['飞碟', 1, 'UFO'],
    ['火箭', 1],
    ['星球', 1, '土星'],
    ['黑洞', 2],
    ['时空门', 2, '传送门'],
    ['时光机', 2],
    ['光剑', 2],
    ['机甲', 2, '高达'],
    ['飞天扫帚', 2, '魔法扫帚'],
    ['魔法棒', 1, '魔杖'],
    ['水晶球', 2],
    ['魔法书', 2],
    ['药水瓶', 2, '魔药'],
    ['宝箱', 1, '藏宝图'],
    ['飞龙', 1, '喷火龙'],
    ['凤凰', 2],
    ['精灵', 2],
    ['幽灵', 1, '阿飘'],
    ['丧尸', 2, '僵尸'],
    ['哥斯拉', 2, '怪兽'],
    ['克苏鲁', 3],
    ['筋斗云', 2],
    ['紧箍咒', 2],
    ['天空之城', 2],
    ['海底城市', 3],
    ['隐身斗篷', 3],
    ['悬浮滑板', 2],
    ['激光枪', 2],
    ['无人机', 2],
    ['VR眼镜', 2],
    ['全息投影', 3],
    ['时间暂停', 3],
    ['平行宇宙', 3],
    ['能量护盾', 2],
    ['月球基地', 2],
    ['火星车', 2],
  ],
  idiom: [
    ['画蛇添足', 2],
    ['对牛弹琴', 2],
    ['守株待兔', 2],
    ['井底之蛙', 2],
    ['狐假虎威', 2],
    ['盲人摸象', 2],
    ['刻舟求剑', 2],
    ['亡羊补牢', 2],
    ['鸡飞狗跳', 2],
    ['鹤立鸡群', 2],
    ['杯弓蛇影', 3],
    ['掩耳盗铃', 2],
    ['拔苗助长', 2],
    ['愚公移山', 2],
    ['夸父追日', 2],
    ['精卫填海', 3],
    ['一箭双雕', 2],
    ['一石二鸟', 2],
    ['画饼充饥', 2],
    ['望梅止渴', 2],
    ['火上浇油', 2],
    ['雪中送炭', 2],
    ['锦上添花', 3],
    ['滴水穿石', 2],
    ['铁杵磨针', 3],
    ['胸有成竹', 2],
    ['手舞足蹈', 2],
    ['目瞪口呆', 2],
    ['七上八下', 2],
    ['五颜六色', 2],
    ['九牛一毛', 2],
    ['三心二意', 2],
    ['心花怒放', 2],
    ['头昏眼花', 2],
    ['垂头丧气', 2],
    ['打草惊蛇', 2],
    ['猫哭耗子', 2],
  ],
  meme: [
    ['摸鱼', 1, '带薪摸鱼'],
    ['吃瓜', 1, '吃瓜群众'],
    ['躺平', 1],
    ['内卷', 2],
    ['社恐', 2],
    ['社牛', 2],
    ['吃土', 1],
    ['柠檬精', 2, '酸了'],
    ['干饭人', 2],
    ['打工人', 2],
    ['单身狗', 1],
    ['放鸽子', 1, '鸽了'],
    ['背黑锅', 1, '背锅'],
    ['抱大腿', 1],
    ['脑洞大开', 2],
    ['原地起飞', 2],
    ['比心', 1],
    ['裂开', 1, '我裂开了'],
    ['破防', 2],
    ['真香', 2, '真香警告'],
    ['尊嘟假嘟', 3],
    ['遥遥领先', 2],
    ['显眼包', 2],
    ['电子宠物', 2],
    ['精神状态', 3],
    ['已读乱回', 3],
    ['画大饼', 1],
    ['甩锅', 1],
    ['舔狗', 2],
    ['锦鲤', 1, '转发锦鲤'],
    ['工具人', 2],
    ['冤种', 2, '大冤种'],
    ['小丑竟是我', 2, '小丑'],
    ['黑人问号', 2, '问号脸'],
    ['狗头保命', 2, '狗头'],
    ['熊猫头', 1],
    ['痛苦面具', 2],
    ['流汗黄豆', 2],
    ['地铁老人看手机', 2],
    ['猫猫祟祟', 2],
    ['疯狂星期四', 2, 'V我50'],
    ['电量不足', 1],
    ['信号满格', 1],
    ['防沉迷', 2],
    ['一键三连', 2],
    ['下次一定', 2],
    ['白嫖', 2],
    ['云吸猫', 2],
    ['熬夜冠军', 2],
    ['早八人', 2],
    ['赛博烧香', 2, '电子木鱼'],
    ['电子木鱼', 2, '敲木鱼'],
    ['赛博猫', 2],
    ['草履虫', 3],
    ['卡皮巴拉', 2, '水豚'],
    ['脆皮大学生', 3],
    ['班味', 3],
    ['发疯文学', 3],
    ['夺笋', 2, '多损'],
    ['纯爱战神', 3],
  ],
  acg: [
    ['皮卡丘', 1],
    ['精灵球', 1, '宝贝球'],
    ['可达鸭', 1],
    ['杰尼龟', 1],
    ['妙蛙种子', 2],
    ['卡比兽', 2],
    ['哆啦A梦', 1, '蓝胖子', '机器猫'],
    ['竹蜻蜓', 1],
    ['任意门', 1],
    ['名侦探柯南', 2, '柯南'],
    ['草帽', 1, '路飞'],
    ['恶魔果实', 2],
    ['螺旋丸', 2],
    ['写轮眼', 2],
    ['苦无', 2],
    ['龟派气功', 2],
    ['超级赛亚人', 2, '赛亚人'],
    ['龙珠', 1, '七龙珠'],
    ['奥特曼', 1, '迪迦'],
    ['怪兽', 1],
    ['进击的巨人', 2, '巨人'],
    ['死亡笔记', 2],
    ['千与千寻', 2],
    ['无脸男', 1],
    ['龙猫', 1],
    ['初音未来', 2, '初音'],
    ['高达', 2],
    ['马里奥', 1, '超级玛丽'],
    ['问号砖块', 1],
    ['蘑菇人', 1],
    ['苦力怕', 1, '爬行者'],
    ['钻石镐', 1, '我的世界'],
    ['史蒂夫', 2],
    ['红石', 2],
    ['林克', 2, '塞尔达'],
    ['大师之剑', 2],
    ['呀哈哈', 2, '克洛格'],
    ['派蒙', 2, '应急食品'],
    ['原石', 2],
    ['七天神像', 3],
    ['垃圾桶侠', 2, '星穹铁道'],
    ['大鹅', 1, '捣蛋鹅'],
    ['鹅鸭杀', 2],
    ['太空狼人杀', 2, '内鬼'],
    ['植物大战僵尸', 2],
    ['豌豆射手', 1],
    ['坚果墙', 1],
    ['向日葵花盆', 2],
    ['愤怒的小鸟', 1],
    ['吃豆人', 1],
    ['俄罗斯方块', 1],
    ['贪吃蛇', 1],
    ['扫雷', 1],
    ['魂斗罗', 2],
    ['空洞骑士', 2, '小骑士'],
    ['杀戮尖塔', 3],
    ['怪物猎人', 2, '艾露猫'],
    ['大剑', 2],
    ['泉水', 2],
    ['草丛蹲人', 2],
    ['五杀', 2, 'PentaKill'],
    ['水晶爆炸', 2, '推塔'],
    ['抽卡保底', 2, '歪了'],
    ['十连出金', 2, '欧皇'],
    ['手办', 2],
  ],
  movie: [
    ['泰坦尼克号', 1, '大船'],
    ['流浪地球', 2],
    ['疯狂动物城', 2],
    ['冰雪奇缘', 2, '艾莎'],
    ['狮子王', 1],
    ['玩具总动员', 2],
    ['功夫熊猫', 1],
    ['寻梦环游记', 2],
    ['飞屋环游记', 1],
    ['机器人总动员', 2, '瓦力'],
    ['哪吒闹海', 1, '哪吒'],
    ['大圣归来', 2],
    ['白蛇传', 2],
    ['葫芦娃', 1],
    ['黑猫警长', 1],
    ['熊出没', 1, '光头强'],
    ['喜羊羊', 1, '灰太狼'],
    ['猫和老鼠', 1],
    ['海绵宝宝', 1],
    ['派大星', 1],
    ['蟹老板', 2],
    ['蜡笔小新', 1],
    ['樱桃小丸子', 2],
    ['哈利波特', 1],
    ['分院帽', 2],
    ['金色飞贼', 2],
    ['霍格沃茨', 3],
    ['指环王', 2, '魔戒'],
    ['星球大战', 2],
    ['黑武士', 2],
    ['钢铁侠', 1],
    ['蜘蛛侠', 1],
    ['蝙蝠侠', 1],
    ['美国队长', 2],
    ['雷神之锤', 1],
    ['灭霸手套', 2, '无限手套'],
    ['侏罗纪公园', 2],
    ['黑客帝国', 2, '躲子弹'],
    ['盗梦空间', 3, '陀螺'],
    ['星际穿越', 3],
    ['楚门的世界', 3],
    ['阿甘正传', 2],
    ['功夫', 2],
    ['大话西游', 2],
    ['甄嬛传', 2],
    ['武林外传', 2, '同福客栈'],
    ['西游记', 1],
    ['三国演义', 2],
    ['草船借箭', 2],
    ['三打白骨精', 2],
    ['鱿鱼游戏', 2, '木头人'],
    ['釜山行', 2],
    ['小黄人', 1],
    ['头脑特工队', 3],
    ['阿凡达', 2],
  ],
  scene: [
    ['熊猫骑平衡车送外卖', 2],
    ['外星人排队买奶茶', 2],
    ['猫咪在键盘上写代码', 2],
    ['恐龙用筷子吃火锅', 2],
    ['企鹅在沙漠里晒太阳', 2],
    ['宇航员在月球钓鱼', 2],
    ['长颈鹿戴着围巾感冒了', 2],
    ['章鱼同时弹四把吉他', 2],
    ['圣诞老人骑共享单车', 2],
    ['青蛙撑着荷叶伞等公交', 1],
    ['幽灵在电影院吃爆米花', 2],
    ['海盗用望远镜找WIFI', 2],
    ['狗子穿着西装开会', 2],
    ['机器人给仙人掌浇咖啡', 2],
    ['蜗牛背着火箭超车', 1],
    ['北极熊在泳池泡温泉', 2],
    ['巫师用吸尘器飞上天', 2],
    ['厨师用平底锅打乒乓球', 2],
    ['狮子在理发店烫卷发', 2],
    ['孙悟空拿着手机导航', 2],
    ['美人鱼在岸上骑滑板车', 2],
    ['大象站在跷跷板一头', 1],
    ['狐狸在夜市摆摊卖糖葫芦', 2],
    ['松鼠抱着比自己大的坚果', 1],
    ['吸血鬼被大蒜追着跑', 2],
    ['木乃伊被卫生纸绊倒', 2],
    ['鲨鱼戴着游泳圈学游泳', 2],
    ['小丑在过山车上吃拉面', 2],
    ['海龟戴着墨镜开跑车', 2],
    ['刺猬在气球店小心走路', 2],
    ['猫头鹰喝完咖啡睡不着', 2],
    ['消防员给生日蛋糕灭火', 2],
    ['医生给闹钟听诊看病', 2],
    ['侦探拿放大镜找丢失的袜子', 2],
    ['雪人在火锅旁边瑟瑟发抖', 2],
    ['财神爷扫码发红包', 2],
    ['霸王龙手太短够不到门把手', 2],
    ['龙卷风卷走了一排烤串', 2],
    ['飞碟吸走了一只大橘猫', 1],
    ['袋鼠兜里装着笔记本电脑', 2],
    ['螃蟹横着过斑马线', 1],
    ['斑马在斑马线上隐身了', 2],
    ['企鹅打翻了珍珠奶茶', 1],
    ['骑士骑着扫把去打龙', 2],
    ['奶牛在太空飘着挤牛奶', 2],
    ['稻草人被乌鸦当成沙发', 2],
    ['西瓜在健身房举哑铃', 1],
    ['汉堡包追着薯条跑', 1],
    ['拉面里泡着一只水豚', 2],
    ['荷包蛋盖着培根被子睡觉', 2],
    ['月亮弯成吊床躺着一只猫', 1],
    ['太阳戴着墨镜吃冰淇淋', 1],
    ['云朵在给花朵淋浴洗澡', 1],
    ['台灯在熬夜写作业', 2],
    ['手机电量只剩百分之一', 2],
    ['快递箱长出翅膀自己飞走', 2],
    ['扫地机器人驮着橘猫巡逻', 2],
    ['冰箱半夜偷偷开派对', 2],
    ['闹钟被主人一拳打飞', 1],
    ['雨伞在大风里翻成喇叭', 1],
    ['风筝拉着人一起飞上天', 2],
    ['魔术师从帽子里掏出火锅', 2],
    ['潜水员在浴缸里探险', 2],
    ['考拉抱着红绿灯睡觉', 2],
    ['蜜蜂戴着安全帽采花蜜', 2],
    ['蝴蝶戴着VR眼镜乱飞', 2],
    ['火烈鸟单脚练太极拳', 2],
    ['河马张大嘴当停车场', 2],
    ['啄木鸟在敲电线杆', 2],
    ['流星砸中了许愿池', 2],
  ],
}

export const BUILTIN_WORDS = Object.entries(RAW_BANK).flatMap(([cat, items]) =>
  items.map(([w, diff, ...alias]) => ({ w, cat, diff, alias })),
)

export const CATEGORY_COUNTS = Object.fromEntries(
  Object.entries(RAW_BANK).map(([cat, items]) => [cat, items.length]),
)

export function getCategoryWords(catId) {
  const items = RAW_BANK[catId]
  if (!items) return []
  return items.map(([w, diff, ...alias]) => ({ w, diff, alias }))
}

const STRIP_RE = /[\s.,!?;:'"()（）【】《》<>[\]{}\-_~·、。！？，；：“”‘’/+*=@#$%^&|\\`]/g
const CTRL_RE = /[\p{Cc}\p{Cf}]/gu

export function cleanText(str, maxLen = 24) {
  if (typeof str !== 'string') return ''
  return str.replace(CTRL_RE, '').trim().slice(0, maxLen)
}

export function normalizeWord(str) {
  if (typeof str !== 'string') return ''
  return str.normalize('NFKC').toLowerCase().replace(STRIP_RE, '')
}

function levenshtein(a, b) {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  let curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

function isCloseTo(guessNorm, targetNorm) {
  if (!guessNorm || !targetNorm) return false
  const gChars = [...guessNorm]
  const tChars = [...targetNorm]
  if (tChars.length === 1) return false
  if (Math.abs(gChars.length - tChars.length) <= 2 && levenshtein(gChars, tChars) === 1) return true
  if (gChars.length >= 2 && (targetNorm.includes(guessNorm) || guessNorm.includes(targetNorm))) {
    if (Math.abs(gChars.length - tChars.length) <= 2) return true
  }
  if (tChars.length >= 3 && Math.abs(gChars.length - tChars.length) <= 2) {
    const tSet = new Set(tChars)
    let shared = 0
    for (const ch of new Set(gChars)) if (tSet.has(ch)) shared++
    if (shared >= Math.ceil(tChars.length * 0.6)) return true
  }
  return false
}

export function checkGuess(rawGuess, entry) {
  const g = normalizeWord(rawGuess)
  if (!g || !entry?.w) return 'miss'
  const targets = [entry.w, ...(entry.alias ?? [])].map(normalizeWord).filter(Boolean)
  for (const t of targets) if (g === t) return 'exact'
  for (const t of targets) if (isCloseTo(g, t)) return 'close'
  return 'miss'
}

export function sanitizeCustomWords(list, maxCount = 260) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const item of list) {
    if (out.length >= maxCount) break
    const w = cleanText(typeof item === 'string' ? item : item?.w ?? item?.word, 20)
    const norm = normalizeWord(w)
    if (!w || !norm || seen.has(norm)) continue
    seen.add(norm)
    const aliasRaw = Array.isArray(item?.alias) ? item.alias : Array.isArray(item?.aliases) ? item.aliases : []
    const alias = aliasRaw
      .map((a) => cleanText(a, 20))
      .filter((a) => a && normalizeWord(a) && normalizeWord(a) !== norm)
      .slice(0, 4)
    out.push({ w, cat: 'custom', diff: 2, alias })
  }
  return out
}

// Parse user-imported TXT or JSON word packs (compatible with line-by-line, comma-separated, pipe aliases, and JSON)
export function parseImportedPack(rawText, fallbackName = '导入词包') {
  const text = String(rawText ?? '').trim()
  if (!text) return { name: fallbackName, words: [] }
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const json = JSON.parse(text)
      if (Array.isArray(json)) {
        return { name: fallbackName, words: sanitizeCustomWords(json, 200) }
      }
      if (json && typeof json === 'object') {
        const name = cleanText(json.name || json.categoryName || json.title || fallbackName, 24) || fallbackName
        const list = Array.isArray(json.words)
          ? json.words
          : Array.isArray(json.entries)
            ? json.entries
            : Array.isArray(json.items)
              ? json.items
              : []
        return { name, words: sanitizeCustomWords(list, 200) }
      }
    } catch {
      // Fall back to line-based TXT parser
    }
  }

  let detectedName = fallbackName
  const entries = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const headerMatch = /^#\s*(?:画语接龙词包|词包|name|title)\s*[:：]\s*(.+)$/i.exec(line)
    if (headerMatch) {
      const cleaned = cleanText(headerMatch[1], 24)
      if (cleaned) detectedName = cleaned
      continue
    }
    if (line.startsWith('#') || line.startsWith('//')) continue
    // If line contains '|', treat as primary|alias1|alias2
    if (line.includes('|')) {
      const parts = line
        .split('|')
        .map((p) => cleanText(p, 20))
        .filter(Boolean)
      if (parts.length) entries.push({ w: parts[0], alias: parts.slice(1, 5) })
    } else if (/[,，、;；]/.test(line)) {
      for (const piece of line.split(/[,，、;；]/)) {
        const w = cleanText(piece, 20)
        if (w) entries.push({ w, alias: [] })
      }
    } else {
      entries.push({ w: cleanText(line, 20), alias: [] })
    }
  }
  return { name: detectedName, words: sanitizeCustomWords(entries, 200) }
}

function matchDifficulty(diff, filter) {
  if (!filter || filter === 'all') return true
  if (filter === 'easy') return diff === 1
  if (filter === 'medium') return diff <= 2
  if (filter === 'hard') return diff >= 2
  return true
}

export function buildDeck(categories, customWords = [], difficulty = 'all') {
  const cleanCustom = sanitizeCustomWords(customWords, 260)
  const validCats = Array.isArray(categories) ? categories.filter((c) => Object.hasOwn(CATEGORY_MAP, c)) : []
  const pureCustom = validCats.length === 0 && cleanCustom.length > 0

  const seen = new Set()
  const deck = []
  for (const item of cleanCustom) {
    const norm = normalizeWord(item.w)
    if (seen.has(norm)) continue
    seen.add(norm)
    deck.push(item)
  }

  if (!pureCustom) {
    const catSet = new Set(validCats.length ? validCats : CATEGORIES.filter((c) => c.group === 'base').map((c) => c.id))
    for (const item of BUILTIN_WORDS) {
      if (!catSet.has(item.cat) || !matchDifficulty(item.diff, difficulty)) continue
      const norm = normalizeWord(item.w)
      if (seen.has(norm)) continue
      seen.add(norm)
      deck.push(item)
    }
    // If difficulty filter left too few words for selected categories, relax difficulty within those categories
    if (deck.length < 12) {
      for (const item of BUILTIN_WORDS) {
        if (!catSet.has(item.cat)) continue
        const norm = normalizeWord(item.w)
        if (seen.has(norm)) continue
        seen.add(norm)
        deck.push(item)
      }
    }
  }

  // Only fall back to built-in pool if deck is completely empty
  if (deck.length === 0) {
    for (const item of BUILTIN_WORDS.slice(0, 36)) deck.push(item)
  }
  return deck
}

function secureRandInt(max) {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / max) * max
  let v = 0
  do {
    globalThis.crypto.getRandomValues(buf)
    v = buf[0]
  } while (v >= limit)
  return v % max
}

export function shuffle(list) {
  const arr = list.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = secureRandInt(i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function categoryLabel(catId, customLabel = '') {
  if (catId === 'custom') return customLabel ? '自定义·' + customLabel : '自定义词包'
  return CATEGORY_MAP[catId]?.name ?? '趣味词库'
}

export function buildHint(entry, remainRatio, revealIdx, customLabel = '') {
  const chars = [...entry.w]
  const len = chars.length
  const showCat = remainRatio <= 0.55
  const showChar = remainRatio <= 0.3 && len >= 3
  const pattern = chars.map((ch, idx) => (showChar && idx === revealIdx ? ch : '＿')).join(' ')
  return {
    len,
    cat: showCat ? categoryLabel(entry.cat, customLabel) : null,
    pattern,
  }
}
