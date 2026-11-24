import type { EraId, QuizItem } from '../types/game';

/**
 * 「歴史の"なぜ？"図鑑」タブA用の因果タイムライン項目
 * [成果] -> [限界・事件] -> [決断・解決] -> [新時代] の4コマ構造
 */
export interface CausalTimelineEntry {
  eraId: EraId;
  eraName: string;
  achievement: string;
  bottleneck: string;
  decision: string;
  nextEraOutcome: string;
}

/**
 * 全4時代の因果タイムライン定義
 */
export const CAUSAL_TIMELINES: CausalTimelineEntry[] = [
  {
    eraId: 'jomon',
    eraName: '縄文・弥生時代',
    achievement: '水田稲作と高床倉庫によって食料を安定して蓄え、村人の人海戦術で豊かな集落を築いた。',
    bottleneck: 'お米が増えすぎて運ぶのに重くなり、クニごとの関所で物々交換が渋滞してしまった。',
    decision: '関所をなくす「楽市楽座」と「天下統一」を決断し、軽くて持ち運びやすい貨幣経済へ切り替えた。',
    nextEraOutcome: '人とモノが自由にめぐり、小判が飛び交う商業と城下町の「戦国・江戸時代」へ！',
  },
  {
    eraId: 'edo',
    eraName: '戦国・江戸時代',
    achievement: '飛脚リレー・水車からくり・北前船によって、人力と自然動力を活かした全国ネットワークが完成した。',
    bottleneck: '鎖国と人力・水力中心の生産のまま、圧倒的な蒸気動力を持つ西洋の黒船が来航した。',
    decision: '鎖国を終わらせて開国・文明開化・殖産興業を決断し、西洋の近代技術を一気に取り入れた。',
    nextEraOutcome: '蒸気機関とSL鉄道が大量生産と高速輸送を支える「明治・大正時代」へ！',
  },
  {
    eraId: 'meiji',
    eraName: '明治・大正時代',
    achievement: '富岡製糸場・蒸気機関車・株式会社制度によって近代工業化（産業革命）を成し遂げた。',
    bottleneck: '重工業が拡大するほど石炭の黒煙が濃くなり、手作業の検品や労働が過労で限界を迎えた。',
    decision: '高度経済成長とDX革命を決断し、電気・電子制御・ロボットによる機械化へ舵を切った。',
    nextEraOutcome: 'ベルトコンベア・新幹線・ドローン・AIが自律稼働する「昭和・令和・未来」へ！',
  },
  {
    eraId: 'reiwa',
    eraName: '昭和・令和・未来',
    achievement: 'ロボット工場・新幹線・配達ドローン・AIコアにより、完全自律オートメーションを実現した。',
    bottleneck: 'あらゆる作業が自動化された社会では、技術に頼るだけでなく人とAIの新しい役割が問われる。',
    decision: '過去の「なぜ？」から学び、知恵と創造力を合わせて人とテクノロジーが共生する未来を選ぶ。',
    nextEraOutcome: '歴史の積み重ねが力となり、より豊かで持続可能な次世代オートメーション社会へ！',
  },
];

/**
 * 暗記ではなく「原因と結果（なぜ起きたのか）」を問うVIP歴史2択クイズ（全12問：各時代3問）
 */
export const QUIZ_ITEMS: QuizItem[] = [
  // --- 縄文・弥生時代（3問） ---
  {
    id: 'quiz_jomon_1',
    eraId: 'jomon',
    question: 'なぜ縄文から弥生時代にかけて、集落が急に大きくなった？',
    choices: [
      '稲作と高床倉庫で食料を安定して蓄えられるようになったから',
      '全国に巨大な石の城を建てるルールができたから',
    ],
    correctIndex: 0,
    explanation: '米づくりと備蓄によって安定した食料が手に入り、多くの人が同じ場所で協力して暮らせるようになりました。',
  },
  {
    id: 'quiz_jomon_2',
    eraId: 'jomon',
    question: 'なぜ高床倉庫の柱には「ねずみ返し」や高い床が使われた？',
    choices: [
      '湿気やネズミの被害から大切なお米を守って腐らせないため',
      'ネズミを倉庫の中に集めてペットとして育てるため',
    ],
    correctIndex: 0,
    explanation: '風通しを良くしてカビを防ぎ、つば状の「ねずみ返し」でネズミが登れないようにして備蓄を守りました。',
  },
  {
    id: 'quiz_jomon_3',
    eraId: 'jomon',
    question: 'お米が増えたあと、なぜ「物々交換」から「貨幣（小判）」へ変わった？',
    choices: [
      'お米を飾るための金色の皿が全国で不足していたから',
      '重たいお米を毎回運ぶと取引が詰まり、軽いお金の方が便利だったから',
    ],
    correctIndex: 1,
    explanation: '生産量が増えるほど現物輸送は限界が来るため、軽くて価値の基準になる貨幣経済が求められました。',
  },

  // --- 戦国・江戸時代（3問） ---
  {
    id: 'quiz_edo_1',
    eraId: 'edo',
    question: 'なぜ織田信長は「楽市楽座」で関所や座（独占組合）をなくした？',
    choices: [
      '街道の景色をすっきりさせて散歩しやすくするため',
      '人や荷物の通行・商売を自由にして経済を一気に活発にするため',
    ],
    correctIndex: 1,
    explanation: '通行税や独占ルールを撤廃することで商人が集まり、都市と市場が大きく成長しました。',
  },
  {
    id: 'quiz_edo_2',
    eraId: 'edo',
    question: 'なぜ江戸時代の水車や「からくり」は、人海戦術より効率が良かった？',
    choices: [
      '川の水力や歯車の仕組みが人の代わりに休みなく動き続けるから',
      '夜間だけ水車の音が大きくなり、作業員が目を覚ませるから',
    ],
    correctIndex: 0,
    explanation: '自然の川の流れを歯車で連続作業に変えることで、人の疲れに左右されない半自動化が進みました。',
  },
  {
    id: 'quiz_edo_3',
    eraId: 'edo',
    question: '黒船来航のあと、なぜ日本は鎖国をやめて近代化（文明開化）へ向かった？',
    choices: [
      '人力や木造帆船だけでは西洋の蒸気動力に太刀打ちできないと気づいたから',
      '海外の珍しい動物を大量に輸入して動物園を作りたかったから',
    ],
    correctIndex: 0,
    explanation: '石炭と蒸気で走る黒船の圧倒的な力を目の当たりにし、日本も近代工業と動力技術を取り入れる決断をしました。',
  },

  // --- 明治・大正時代（3問） ---
  {
    id: 'quiz_meiji_1',
    eraId: 'meiji',
    question: 'なぜ明治政府は富岡製糸場のような官営工場や鉄道を急いで作った？',
    choices: [
      '蒸気機関で輸出品を大量生産・高速輸送し、国の産業力を高めるため',
      '全国の観光ガイドに載せるレンガ建築の写真を撮るため',
    ],
    correctIndex: 0,
    explanation: '生糸などの輸出で外貨を稼ぎ、鉄道で物流をつなぐことが近代国家への近道でした。',
  },
  {
    id: 'quiz_meiji_2',
    eraId: 'meiji',
    question: 'なぜ渋沢栄一は「株式会社」や銀行の仕組みを日本に広めた？',
    choices: [
      'お札の印刷デザインを毎日新しくして楽しみたかったから',
      '大勢から少しずつ資金を集め、巨大な工場や鉄道を造れるようにするため',
    ],
    correctIndex: 1,
    explanation: '一人では用意できない巨額の資金を社会全体から集めて投資することで、大産業が次々と生まれました。',
  },
  {
    id: 'quiz_meiji_3',
    eraId: 'meiji',
    question: '豊田佐吉が発明した「自動織機」は、なぜ工場の生産性を大きく伸ばした？',
    choices: [
      '糸が切れると自動で止まるため、1人で何台もの機械を見守れたから',
      '布を自動で虹色に染め上げる機能がついていたから',
    ],
    correctIndex: 0,
    explanation: '「異常が起きたら自動で止まる」仕組みにより不良品を防ぎ、少人数での大量生産を可能にしました。',
  },

  // --- 昭和・令和・未来（3問） ---
  {
    id: 'quiz_reiwa_1',
    eraId: 'reiwa',
    question: '石炭と手作業が中心だった工場は、なぜ電気制御やロボットによる自動化へ進んだ？',
    choices: [
      '注文が増え続け、手作業の検品や石炭動力では安全とスピードが限界だったから',
      '工場の中を静かにして作業員が昼寝をしやすくするため',
    ],
    correctIndex: 0,
    explanation: '公害や過労といった重工業の限界を超えるため、クリーンな電力と精密な自動制御が不可欠になりました。',
  },
  {
    id: 'quiz_reiwa_2',
    eraId: 'reiwa',
    question: 'なぜ現代の日本では自動販売機や配達ドローンなどの無人サービスが広がった？',
    choices: [
      '夜の街の明かりを消して星空を見えやすくするため',
      '人手不足を補い、24時間いつでも効率よく商品や荷物を届けられるから',
    ],
    correctIndex: 1,
    explanation: '限られた人手を本当に必要な仕事へ回すため、無人インフラや自律配送が社会を支えています。',
  },
  {
    id: 'quiz_reiwa_3',
    eraId: 'reiwa',
    question: 'なぜAIコアのような自律システムには「データ」の蓄積が欠かせない？',
    choices: [
      '過去や現在のデータから需要を予測し、最適な判断を自動で下すため',
      'コンピュータの中身を重くして風に飛ばされないようにするため',
    ],
    correctIndex: 0,
    explanation: 'データをもとに未来の売れ行きや生産量を学習・予測することで、ムダのない自律経営が実現します。',
  },
];

/**
 * 指定された時代に合うクイズを1問抽選する（直前のクイズは極力重複を避ける）
 */
export function pickQuizForEra(eraId: EraId, lastQuizId: string | null): QuizItem {
  const eraQuizzes = QUIZ_ITEMS.filter((item) => item.eraId === eraId);
  const candidates = eraQuizzes.length > 0 ? eraQuizzes : QUIZ_ITEMS;
  const filtered =
    lastQuizId !== null && candidates.length > 1
      ? candidates.filter((item) => item.id !== lastQuizId)
      : candidates;
  const pool = filtered.length > 0 ? filtered : candidates;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  if (picked) {
    return picked;
  }
  const fallback = QUIZ_ITEMS[0];
  if (!fallback) {
    throw new Error('QUIZ_ITEMS must not be empty');
  }
  return fallback;
}
