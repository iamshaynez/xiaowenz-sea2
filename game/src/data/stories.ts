import type { GameState } from '../state/gameState';

export interface StoryChoice {
  label: string;
  reply: string;
  replySpeaker?: string;
  replyKao?: string;
  bonusGold?: number;
  bonusFame?: number;
  bonusMorale?: number;
}

export interface StoryBeat {
  bg: 'harbor' | 'tavern' | 'market' | 'shipyard' | 'guild' | 'battle' | 'duel' | 'world';
  kao: string;
  speaker: string;
  text: string;
  choices?: StoryChoice[];
}

export interface ChapterDef {
  chapterNum: number; // 1..4
  title: string;
  objectiveText: string;
  checkDone: (state: GameState) => boolean;
  rewardGold: number;
  rewardFame: number;
  cutscene: StoryBeat[];
  isEnding?: boolean;
}

export interface ProtagonistDef {
  id: string;
  name: string;
  title: string;
  nation: string;
  age: number;
  kao: string;
  startPortId: string;
  startGold: number;
  startShipClass: string;
  startShipName: string;
  startOfficerId?: string;
  stats: { nav: number; combat: number; trade: number };
  perk: string;
  summary: string;
  prologueTitle: string;
  prologue: StoryBeat[];
  chapters: ChapterDef[];
  endingSummary: string;
}

export const PROTAGONISTS: ProtagonistDef[] = [
  {
    id: 'joao',
    name: '约翰·法雷尔',
    title: '冒险与继承者',
    nation: '葡萄牙',
    age: 18,
    kao: '00',
    startPortId: 'lisbon',
    startGold: 2200,
    startShipClass: 'caravel_r',
    startShipName: '圣玛丽亚号',
    startOfficerId: 'rocco',
    stats: { nav: 84, combat: 76, trade: 78 },
    perk: '均衡型 · 洛克开局相随',
    summary: '葡萄牙名门法雷尔家独子。奉父命出海寻找传说中的「祭司王约翰王国」，由此揭开大航海时代的壮阔序幕。',
    prologueTitle: '序章 · 里斯本的启航誓言',
    prologue: [
      {
        bg: 'guild',
        kao: '20',
        speaker: '莱昂·法雷尔公爵（父亲）',
        text: '约翰，你已经十八岁了。法雷尔家的男儿不能终老在里斯本的书斋里。这艘「圣玛丽亚号」和老洛克，从今天起都交给你。',
      },
      {
        bg: 'guild',
        kao: '00',
        speaker: '约翰·法雷尔',
        text: '父亲！我早就渴望踏上远洋了！您真的愿意让我去寻找传说中的「祭司王约翰王国」吗？',
        choices: [
          {
            label: '我会以荣耀完成使命！',
            reply: '好样的！带好这笔启航津贴（+500G），切记先去码头与酒馆做足准备。',
            replySpeaker: '莱昂·法雷尔公爵（父亲）',
            replyKao: '20',
            bonusGold: 500,
            bonusFame: 30,
          },
          {
            label: '也顺便替家族跑商赚钱！',
            reply: '哈哈，懂得经商头脑才走得更远！水手们听说你慷慨可靠，士气大振！',
            replySpeaker: '莱昂·法雷尔公爵（父亲）',
            replyKao: '20',
            bonusMorale: 8,
            bonusGold: 300,
          },
        ],
      },
      {
        bg: 'tavern',
        kao: '22',
        speaker: '洛克·阿伦克尔（首席大副）',
        text: '少爷，我是跟着公爵大人风里来雨里去三十年的老水手。先在里斯本交易所买些特产橄榄油，或者去公会接份委托，咱们再扬帆出海吧！',
      },
      {
        bg: 'harbor',
        kao: '00',
        speaker: '约翰·法雷尔',
        text: '伊比利亚的海风吹来了！第一站，先攒足航海资本与声望，踏出冒险第一步！',
      },
    ],
    chapters: [
      {
        chapterNum: 1,
        title: '第一章 · 初露锋芒的商旅',
        objectiveText: '访问第 2 座港口（或累计拥有 ≥ 3,500G）',
        checkDone: (s) => s.visitedPorts.length >= 2 || s.gold >= 3500,
        rewardGold: 1200,
        rewardFame: 100,
        cutscene: [
          { bg: 'tavern', kao: '22', speaker: '洛克·阿伦克尔', text: '少爷，您这么快就摸清了贸易的门道！刚才有水手在酒馆说，塞维利亚与休达之间那座「直布罗陀巨岩」藏着古航海图线索。' },
          { bg: 'tavern', kao: '00', speaker: '约翰·法雷尔', text: '直布罗陀巨岩？太好了！那是通往地中海的大门，我们立刻去探索它！' },
        ],
      },
      {
        chapterNum: 2,
        title: '第二章 · 海峡巨岩的秘影',
        objectiveText: '出海发现任意 1 处奇观（推荐直布罗陀巨岩）',
        checkDone: (s) => s.discoveredIds.length >= 1,
        rewardGold: 1800,
        rewardFame: 180,
        cutscene: [
          { bg: 'battle', kao: '01', speaker: '卡特琳娜·埃兰特', text: '站住！葡萄牙法雷尔家的小子！是不是你家的人袭击了西班牙舰队？拔剑受死吧！' },
          { bg: 'battle', kao: '00', speaker: '约翰·法雷尔', text: '什么？我根本听不懂你在说什么！我们法雷尔家绝不会偷袭无辜商船——这里面一定有阴谋！' },
        ],
      },
      {
        chapterNum: 3,
        title: '第三章 · 真相与海盗讨伐',
        objectiveText: '在海战或单挑中击败至少 1 支海盗舰队',
        checkDone: (s) => s.bountiesWon >= 1,
        rewardGold: 2600,
        rewardFame: 260,
        cutscene: [
          { bg: 'duel', kao: '01', speaker: '卡特琳娜·埃兰特', text: '你刚才宁可收炮也不伤商船……看来袭击哥哥的真凶另有其人！是马丁内斯侯爵！' },
          { bg: 'guild', kao: '20', speaker: '莱昂·法雷尔公爵（来信）', text: '约翰，听说你与西班牙的误会正在化解。继续扬名西地中海吧，若声望达到 700（子爵）或探索 2 处奇观，王室将为你加冕！' },
        ],
      },
      {
        chapterNum: 4,
        title: '终章 · 荣耀归航',
        objectiveText: '声望 ≥ 700，或累计发现 ≥ 2 处奇观',
        checkDone: (s) => s.fame >= 700 || s.discoveredIds.length >= 2,
        rewardGold: 5000,
        rewardFame: 500,
        isEnding: true,
        cutscene: [
          { bg: 'guild', kao: '20', speaker: '莱昂·法雷尔公爵', text: '约翰，整个伊比利亚都在传颂你的名字！你不仅揭穿了阴谋，还打通了西地中海的黄金航路。' },
          { bg: 'harbor', kao: '22', speaker: '洛克·阿伦克尔', text: '老头子我这辈子没跟错人！不过，远方还有更大的海洋等着少爷去征服呢！' },
        ],
      },
    ],
    endingSummary: '约翰·法雷尔洗清了家族误会，联合卡特琳娜揭露阴谋，并成为享誉伊比利亚的传奇航海家。他的舰队正准备驶向更广阔的世界尽头。',
  },
  {
    id: 'catalina',
    name: '卡特琳娜·埃兰特',
    title: '红发复仇女船长',
    nation: '西班牙',
    age: 18,
    kao: '01',
    startPortId: 'seville',
    startGold: 2000,
    startShipClass: 'caravel_l',
    startShipName: '复仇女神号',
    stats: { nav: 80, combat: 94, trade: 62 },
    perk: '战斗型 · 逆风三角帆快船',
    summary: '前西班牙海军女军官。兄长与未婚夫在远航中神秘遇害，她辞去军职化为女海盗，誓要查清真相并讨回公道。',
    prologueTitle: '序章 · 塞维利亚的断剑之誓',
    prologue: [
      { bg: 'tavern', kao: '01', speaker: '卡特琳娜·埃兰特', text: '哥哥的舰队不可能无缘无故葬身大海……西班牙海军却草草结案，一定是有人在掩盖真相！' },
      { bg: 'tavern', kao: '23', speaker: '马丁内斯侯爵（阴影中）', text: '卡特琳娜，乖乖当个贵族小姐不好吗？非要追查下去，小心连你也会「意外沉船」。' },
      {
        bg: 'harbor',
        kao: '01',
        speaker: '卡特琳娜·埃兰特',
        text: '我绝不屈服！从今天起我不再是温顺的军官，我要靠自己的火炮与弯刀追查到底！',
        choices: [
          { label: '立刻招募精锐水手复仇！', reply: '好气魄！水手们热血沸腾，全舰士气提升，获赠 400G 秘密资助！', bonusGold: 400, bonusMorale: 10 },
          { label: '冷静收集海盗与商路情报！', reply: '谋定而后动！你的航海声望与策略受到认可（+60 声望）。', bonusFame: 60, bonusGold: 300 },
        ],
      },
    ],
    chapters: [
      {
        chapterNum: 1,
        title: '第一章 · 追猎地中海私掠船',
        objectiveText: '在海战或单挑中击败 1 支海盗舰队',
        checkDone: (s) => s.bountiesWon >= 1,
        rewardGold: 1500,
        rewardFame: 150,
        cutscene: [
          { bg: 'duel', kao: '01', speaker: '卡特琳娜·埃兰特', text: '说！是谁雇佣你们伪装成葡萄牙船只袭击西班牙商队的？' },
          { bg: 'duel', kao: '23', speaker: '被俘船长（口供）', text: '饶命……是塞维利亚的马丁内斯侯爵！我们只是收钱办事！' },
        ],
      },
      {
        chapterNum: 2,
        title: '第二章 · 筹措讨伐军费',
        objectiveText: '累计资金 ≥ 5,000G，或访问 ≥ 3 座港口',
        checkDone: (s) => s.gold >= 5000 || s.visitedPorts.length >= 3,
        rewardGold: 2000,
        rewardFame: 200,
        cutscene: [
          { bg: 'market', kao: '01', speaker: '卡特琳娜·埃兰特', text: '军费和情报都齐备了。接下来只需在各大港口建立声望，逼迫马丁内斯现出原形！' },
        ],
      },
      {
        chapterNum: 3,
        title: '第三章 · 击溃封锁舰队',
        objectiveText: '累计击败 ≥ 2 支海盗/敌舰',
        checkDone: (s) => s.bountiesWon >= 2,
        rewardGold: 2800,
        rewardFame: 260,
        cutscene: [
          { bg: 'battle', kao: '01', speaker: '卡特琳娜·埃兰特', text: '马丁内斯的私掠主力已经被击溃，他终于再也无法逃避西班牙王室的审判了！' },
        ],
      },
      {
        chapterNum: 4,
        title: '终章 · 沉冤得雪',
        objectiveText: '声望 ≥ 650',
        checkDone: (s) => s.fame >= 650,
        rewardGold: 4800,
        rewardFame: 450,
        isEnding: true,
        cutscene: [
          { bg: 'guild', kao: '07', speaker: '航海公会会长', text: '西班牙王室已经颁布赦免令，马丁内斯侯爵被革职查办。埃兰特家，恢复荣耀了！' },
          { bg: 'harbor', kao: '01', speaker: '卡特琳娜·埃兰特', text: '哥哥，你看到了吗？现在，这片大海真正属于自由的我们！' },
        ],
      },
    ],
    endingSummary: '卡特琳娜·埃兰特凭一己之力揭发了马丁内斯侯爵的阴谋，为兄长沉冤得雪，成为西地中海最令人敬畏的传奇女提督。',
  },
  {
    id: 'otto',
    name: '奥托·斯皮诺拉',
    title: '皇家私掠骑士',
    nation: '英格兰',
    age: 26,
    kao: '02',
    startPortId: 'london',
    startGold: 2600,
    startShipClass: 'caravel_r',
    startShipName: '皇家雄狮号',
    stats: { nav: 78, combat: 92, trade: 66 },
    perk: '舰队统帅 · 初始高额军费',
    summary: '受英王密令巡弋北海与大西洋的骑士船长，肩负打破海上垄断、锻造最强私掠舰队的荣耀使命。',
    prologueTitle: '序章 · 伦敦的王室密令',
    prologue: [
      { bg: 'guild', kao: '18', speaker: '副官马修', text: '舰长！国王的密令已经拆封：我们需要从伦敦出发，锻炼出一支足以抗衡无敌舰队的精锐力量。' },
      {
        bg: 'harbor',
        kao: '02',
        speaker: '奥托·斯皮诺拉',
        text: '绝不辜负王室所托！先在伦敦整备火炮与水手，让整个大西洋见识骑士的风采！',
        choices: [
          { label: '优先强化火力与战备！', reply: '干脆利落！商会赞赏你的决心，追加 500G 军费。', bonusGold: 500 },
          { label: '兼顾跑商补给舰队！', reply: '稳健之策！士气与声望小幅提升。', bonusFame: 50, bonusMorale: 6 },
        ],
      },
    ],
    chapters: [
      { chapterNum: 1, title: '第一章 · 骑士的初战', objectiveText: '击败 1 支海盗舰队', checkDone: (s) => s.bountiesWon >= 1, rewardGold: 1600, rewardFame: 150, cutscene: [{ bg: 'battle', kao: '02', speaker: '奥托·斯皮诺拉', text: '第一场胜仗到手！舰队士气高昂，继续扩张我们的实力吧！' }] },
      { chapterNum: 2, title: '第二章 · 锻造战列舰队', objectiveText: '船队拥有 ≥ 2 艘舰船，或港口投资工业 ≥ 1 次', checkDone: (s) => s.fleet.length >= 2 || s.fame >= 400, rewardGold: 2200, rewardFame: 200, cutscene: [{ bg: 'shipyard', kao: '06', speaker: '造船厂主恩里克', text: '将军的战舰越发威武了，地中海的海盗们已经开始听到您的旗帜就绕道走了！' }] },
      { chapterNum: 3, title: '第三章 · 驰骋西地中海', objectiveText: '访问 ≥ 3 座港口', checkDone: (s) => s.visitedPorts.length >= 3, rewardGold: 2400, rewardFame: 240, cutscene: [{ bg: 'harbor', kao: '02', speaker: '奥托·斯皮诺拉', text: '沿线港口都记住了皇家雄狮的威名，最后一战指日可待！' }] },
      { chapterNum: 4, title: '终章 · 海上骑士传奇', objectiveText: '声望 ≥ 700', checkDone: (s) => s.fame >= 700, rewardGold: 5000, rewardFame: 500, isEnding: true, cutscene: [{ bg: 'guild', kao: '02', speaker: '奥托·斯皮诺拉', text: '王室密令圆满达成！从今天起，没有任何势力能阻止我们的风帆！' }] },
    ],
    endingSummary: '奥托·斯皮诺拉圆满完成了王室密令，锻造出威震地中海的皇家舰队，荣膺海上骑士勋章。',
  },
  {
    id: 'ernst',
    name: '恩斯特·洛佩斯',
    title: '制图师与学者',
    nation: '荷兰',
    age: 24,
    kao: '03',
    startPortId: 'amsterdam',
    startGold: 2300,
    startShipClass: 'caravel_l',
    startShipName: '星盘号',
    stats: { nav: 96, combat: 58, trade: 76 },
    perk: '航海天才 · 探索达人',
    summary: '在阿姆斯特丹好友墨卡托的嘱托下，年轻的地理学家扬帆出发，立志用双脚与星盘绘出最精确的世界海图。',
    prologueTitle: '序章 · 阿姆斯特丹的世界海图',
    prologue: [
      { bg: 'guild', kao: '16', speaker: '地理学家墨卡托', text: '恩斯特，我的老友！世界上还有无数奇观与未知海岸等待记录。带着你的星盘出发吧！' },
      {
        bg: 'harbor',
        kao: '03',
        speaker: '恩斯特·洛佩斯',
        text: '每一座巨岩、每一处遗迹，都将化作我海图上闪亮的坐标！',
        choices: [
          { label: '收下墨卡托的测绘经费！', reply: '愿星辰指引你前路！（+400G）', bonusGold: 400 },
          { label: '立下绘遍全球奇观之誓！', reply: '真不愧是我的挚友！（+80 声望）', bonusFame: 80 },
        ],
      },
    ],
    chapters: [
      { chapterNum: 1, title: '第一章 · 第一处坐标', objectiveText: '发现任意 1 处奇观', checkDone: (s) => s.discoveredIds.length >= 1, rewardGold: 1600, rewardFame: 180, cutscene: [{ bg: 'guild', kao: '16', speaker: '墨卡托', text: '太精妙的测绘图！继续探索吧，更多古老遗迹在等着你！' }] },
      { chapterNum: 2, title: '第二章 · 记录地中海航路', objectiveText: '访问 ≥ 3 座港口', checkDone: (s) => s.visitedPorts.length >= 3, rewardGold: 2000, rewardFame: 200, cutscene: [{ bg: 'tavern', kao: '03', speaker: '恩斯特·洛佩斯', text: '每个港口的风流与物产都被仔细写进了日志，下一个奇观就在前方！' }] },
      { chapterNum: 3, title: '第三章 · 失落的文明', objectiveText: '累计发现 ≥ 2 处奇观', checkDone: (s) => s.discoveredIds.length >= 2, rewardGold: 2800, rewardFame: 280, cutscene: [{ bg: 'guild', kao: '03', speaker: '恩斯特·洛佩斯', text: '两处伟大奇观已经入图，整座欧洲的地理学会都为之沸腾！' }] },
      { chapterNum: 4, title: '终章 · 完整海图诞生', objectiveText: '累计发现 ≥ 3 处奇观，或声望 ≥ 700', checkDone: (s) => s.discoveredIds.length >= 3 || s.fame >= 700, rewardGold: 5000, rewardFame: 500, isEnding: true, cutscene: [{ bg: 'guild', kao: '16', speaker: '墨卡托', text: '人类历史上最伟大的航海图集终于诞生了，名字叫——《洛佩斯世界全图》！' }] },
    ],
    endingSummary: '恩斯特·洛佩斯用星盘与毅力补全了西地中海最详尽的航海图集，成为名垂青史的地理大师。',
  },
  {
    id: 'pietro',
    name: '皮耶德·康迪',
    title: '冒险寻宝家',
    nation: '意大利',
    age: 32,
    kao: '04',
    startPortId: 'genoa',
    startGold: 2400,
    startShipClass: 'hansa_cog',
    startShipName: '黄金罗盘号',
    stats: { nav: 86, combat: 68, trade: 82 },
    perk: '热那亚赞助 · 寻宝巨富',
    summary: '乐观豪爽的热那亚寻宝家。在贵族夫人的资助下背负债务启航，发誓靠贸易与奇观发现赢回无尽荣耀。',
    prologueTitle: '序章 · 热那亚的豪赌',
    prologue: [
      { bg: 'guild', kao: '19', speaker: '卡洛琳娜夫人', text: '皮耶德，这艘船和资金都借给你了。去地中海找出最珍贵的奇观与财富，别让我失望！' },
      {
        bg: 'harbor',
        kao: '04',
        speaker: '皮耶德·康迪',
        text: '哈哈！放心吧夫人，我皮耶德一定会载着满船黄金和传说凯旋的！',
        choices: [
          { label: '立刻在热那亚进货天鹅绒！', reply: '聪明！热那亚的天鹅绒在伊比利亚能卖出天价！（+400G）', bonusGold: 400 },
          { label: '扬言要成为世界首富！', reply: '哈哈，我就欣赏你的狂气！（+50 声望）', bonusFame: 50, bonusMorale: 8 },
        ],
      },
    ],
    chapters: [
      { chapterNum: 1, title: '第一章 · 黄金商路起步', objectiveText: '资金累计 ≥ 4,500G', checkDone: (s) => s.gold >= 4500, rewardGold: 1200, rewardFame: 140, cutscene: [{ bg: 'market', kao: '04', speaker: '皮耶德·康迪', text: '第一桶金轻松到手！接下来该去寻找传说中的古文明奇观了！' }] },
      { chapterNum: 2, title: '第二章 · 寻宝者的直觉', objectiveText: '发现任意 1 处奇观', checkDone: (s) => s.discoveredIds.length >= 1, rewardGold: 2200, rewardFame: 220, cutscene: [{ bg: 'harbor', kao: '19', speaker: '卡洛琳娜夫人', text: '天哪，皮耶德！你真的带回了如此惊人的发现，热那亚都在为你欢呼！' }] },
      { chapterNum: 3, title: '第三章 · 巨富之路', objectiveText: '资金累计 ≥ 9,000G，或发现 ≥ 2 处奇观', checkDone: (s) => s.gold >= 9000 || s.discoveredIds.length >= 2, rewardGold: 2800, rewardFame: 260, cutscene: [{ bg: 'tavern', kao: '04', speaker: '皮耶德·康迪', text: '债务早已还清，现在的我已经是名震意大利的大冒险家了！' }] },
      { chapterNum: 4, title: '终章 · 传说归来', objectiveText: '声望 ≥ 700', checkDone: (s) => s.fame >= 700, rewardGold: 5000, rewardFame: 500, isEnding: true, cutscene: [{ bg: 'guild', kao: '04', speaker: '皮耶德·康迪', text: '满载黄金与传奇，我兑现了对热那亚的誓言！大海，下一次见！' }] },
    ],
    endingSummary: '皮耶德·康迪凭借乐观与智慧还清了所有债务，将热那亚之名与无数奇观宝藏载入了航海史册。',
  },
  {
    id: 'ali',
    name: '阿兰·维斯特',
    title: '商业大亨学徒',
    nation: '土耳其',
    age: 19,
    kao: '05',
    startPortId: 'istanbul',
    startGold: 1800,
    startShipClass: 'hansa_cog',
    startShipName: '新月商船号',
    stats: { nav: 74, combat: 54, trade: 96 },
    perk: '贸易之王 · 天生账房大师',
    summary: '伊斯坦布尔出身的年轻商人。他立誓仅凭一张算盘与敏锐的商业嗅觉，建立跨越欧亚的商业帝国。',
    prologueTitle: '序章 · 伊斯坦布尔的帝国梦',
    prologue: [
      { bg: 'market', kao: '05', speaker: '阿兰·维斯特', text: '伊斯坦布尔的波斯地毯、生丝与肉桂举世闻名，只要把它们运往欧洲各大港口，就能换回翻倍的利润！' },
      {
        bg: 'harbor',
        kao: '05',
        speaker: '阿兰·维斯特',
        text: '我的目标是成为整个地中海最伟大的商业巨擘！',
        choices: [
          { label: '先向商会借贷一笔启动资金！', reply: '精明的商业嗅觉！（+500G）', bonusGold: 500 },
          { label: '承诺回馈港口兴建繁荣！', reply: '商人们纷纷为你喝彩！（+60 声望）', bonusFame: 60 },
        ],
      },
    ],
    chapters: [
      { chapterNum: 1, title: '第一章 · 第一笔大宗贸易', objectiveText: '资金累计 ≥ 4,000G', checkDone: (s) => s.gold >= 4000, rewardGold: 1200, rewardFame: 130, cutscene: [{ bg: 'market', kao: '05', speaker: '阿兰·维斯特', text: '利润源源不断地涌进来！现在去拜访更多港口拓展商网吧！' }] },
      { chapterNum: 2, title: '第二章 · 跨海商网', objectiveText: '访问 ≥ 3 座港口', checkDone: (s) => s.visitedPorts.length >= 3, rewardGold: 2000, rewardFame: 180, cutscene: [{ bg: 'guild', kao: '05', speaker: '阿兰·维斯特', text: '欧亚与北非的行情已经尽在掌握，接下来该投资打造巨舰商队了！' }] },
      { chapterNum: 3, title: '第三章 · 黄金舰队', objectiveText: '资金累计 ≥ 10,000G，或拥有 ≥ 2 艘船', checkDone: (s) => s.gold >= 10000 || s.fleet.length >= 2, rewardGold: 3000, rewardFame: 280, cutscene: [{ bg: 'shipyard', kao: '05', speaker: '阿兰·维斯特', text: '整个西地中海的商人都在传颂新月商队的传奇！' }] },
      { chapterNum: 4, title: '终章 · 商业帝国加冕', objectiveText: '声望 ≥ 650 或 资金 ≥ 15,000G', checkDone: (s) => s.fame >= 650 || s.gold >= 15000, rewardGold: 6000, rewardFame: 500, isEnding: true, cutscene: [{ bg: 'market', kao: '05', speaker: '阿兰·维斯特', text: '从一艘小货船到地中海首富，我的名字将永远刻在每一枚金币之上！' }] },
    ],
    endingSummary: '阿兰·维斯特以过人的商业智慧打通了北非与欧洲的黄金商路，建立起令人惊叹的海上商业帝国。',
  },
];

export function getProtagonist(id: string): ProtagonistDef {
  return PROTAGONISTS.find((p) => p.id === id) || PROTAGONISTS[0];
}

export function getCurrentChapter(protagonistId: string, chapterNum: number): ChapterDef | null {
  const p = getProtagonist(protagonistId);
  return p.chapters.find((c) => c.chapterNum === chapterNum) || null;
}
