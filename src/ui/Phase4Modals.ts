import '../phase4.css';
import type { PolicyCardDef } from '../data/policies';
import type { EraConfig, EraId, PlotConfig, PlotFacilityType, QuizItem } from '../types/game';
import { ICON_SETTINGS_SVG } from './GameIcons';

/** 時代転換の因果タイムライン1件分の定義 */
export interface CausalTimelineEntry {
  eraId: EraId;
  eraName: string;
  achievement: string;
  bottleneck: string;
  decision: string;
  nextEraOutcome: string;
}

/** Phase 4 UI からゲーム本体へ通知するコールバック群 */
export interface Phase4UiCallbacks {
  onOpenEncyclopediaRequest: () => void;
  onOpenQuizRequest: () => void;
  onOpenPolicyChoiceRequest: () => void;
  onOpenSettingsRequest: () => void;
  onToggleSound: () => void;
  onToggleHaptics: () => void;
  onDebugBoostCurrency: () => void;
  onDebugTriggerWall: () => void;
  onDebugSpawnVip: () => void;
  onDebugStartFever: () => void;
  onDebugTriggerRush: () => void;
  onDebugSpawnTreasure: () => void;
  onDebugSpawnRare: () => void;
  onDebugOpenPolicy: () => void;
  onDebugTriggerWeather: () => void;
  onDebugTestOffline: () => void;
  onDebugSwitchEra: (eraIndex: number) => void;
  onDebugResetSave: () => void;
  onModalClosed: () => void;
}

const FACILITY_KIND_LABELS: Record<PlotFacilityType, string> = {
  generator: '🌾 生産',
  worker_hut: '🧑‍🌾 人海戦術',
  automation_machine: '⚙️ 自動化',
  transport: '🚄 輸送',
  manager: '👑 偉人',
  landmark: '🏛️ 名所',
};

/** 経過秒数を日本語の離脱時間文字列に整形 */
function formatElapsedDuration(totalSec: number): string {
  const safeSec = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(safeSec / 3600);
  const minutes = Math.floor((safeSec % 3600) / 60);
  const seconds = safeSec % 60;

  if (hours > 0) {
    return `${hours}時間${minutes}分`;
  }
  if (minutes > 0) {
    return `${minutes}分${seconds}秒`;
  }
  return `${seconds}秒`;
}

/**
 * Phase 4 歴史学習UI・VIP2択クイズ・オフライン放置収益・設定＆デバッグメニュー管理
 */
export class Phase4UiController {
  private readonly callbacks: Phase4UiCallbacks;

  private readonly settingsBtn: HTMLButtonElement;
  private readonly statusBar: HTMLDivElement;
  private readonly feverBanner: HTMLDivElement;
  private readonly policyAlertBtn: HTMLButtonElement;
  private readonly vipAlertBtn: HTMLButtonElement;

  // 1. 歴史の"なぜ？"図鑑モーダル
  private readonly encyclopediaModal: HTMLDivElement;
  private readonly encCloseBtn: HTMLButtonElement;
  private readonly encQuestBanner: HTMLDivElement;
  private readonly encTabTimelineBtn: HTMLButtonElement;
  private readonly encTabCardsBtn: HTMLButtonElement;
  private readonly encTimelinePanel: HTMLDivElement;
  private readonly encCardsPanel: HTMLDivElement;

  // 2. VIP歴史2択クイズモーダル
  private readonly quizModal: HTMLDivElement;
  private readonly quizEraChip: HTMLDivElement;
  private readonly quizVipPortrait: HTMLImageElement;
  private readonly quizVipStage: HTMLDivElement;
  private readonly quizQuestionEl: HTMLParagraphElement;
  private readonly quizChoice0Btn: HTMLButtonElement;
  private readonly quizChoice1Btn: HTMLButtonElement;
  private readonly quizResultBox: HTMLDivElement;
  private readonly quizResultTitleEl: HTMLDivElement;
  private readonly quizResultTipEl: HTMLDivElement;
  private readonly quizResultExpEl: HTMLParagraphElement;
  private readonly quizCloseBtn: HTMLButtonElement;

  // 3. オフライン放置収益モーダル
  private readonly offlineModal: HTMLDivElement;
  private readonly offlineElapsedEl: HTMLDivElement;
  private readonly offlineRewardTextEl: HTMLDivElement;
  private readonly offlineNoteEl: HTMLParagraphElement;
  private readonly offlineClaimBtn: HTMLButtonElement;

  // 5. 歴史のひらめき（ローグライト3択カードモーダル）
  private readonly policyModal: HTMLDivElement;
  private readonly policyCloseBtn: HTMLButtonElement;
  private readonly policyCardList: HTMLDivElement;

  // 4. 設定＆デバッグメニューモーダル
  private readonly settingsModal: HTMLDivElement;
  private readonly settingsCloseBtn: HTMLButtonElement;
  private readonly toggleSeBtn: HTMLButtonElement;
  private readonly toggleHapticsBtn: HTMLButtonElement;
  private readonly debugBoostBtn: HTMLButtonElement;
  private readonly debugWallBtn: HTMLButtonElement;
  private readonly debugVipBtn: HTMLButtonElement;
  private readonly debugFeverBtn: HTMLButtonElement;
  private readonly debugRushBtn: HTMLButtonElement;
  private readonly debugTreasureBtn: HTMLButtonElement;
  private readonly debugRareBtn: HTMLButtonElement;
  private readonly debugPolicyBtn: HTMLButtonElement;
  private readonly debugWeatherBtn: HTMLButtonElement;
  private readonly debugOfflineBtn: HTMLButtonElement;
  private readonly debugEraBtns: HTMLButtonElement[] = [];
  private readonly debugResetBtn: HTMLButtonElement;

  // ライブバナー更新の差分キャッシュ（60fps時の無駄なDOM再描画防止）
  private lastVipActive: boolean | null = null;
  private lastFeverDisplaySec = -1;
  private lastPendingPolicies = -1;

  // クイズ・オフライン・ひらめきモーダルの進行状態
  private activeQuiz: QuizItem | null = null;
  private activeQuizEra: EraConfig | null = null;
  private activeTipAmount = 0;
  private activeOnAnswer: ((correct: boolean) => void) | null = null;
  private quizAnswered = false;

  private activeOfflineOnClaim: (() => void) | null = null;
  private offlineClaimed = false;
  private activeOnPolicyPick: ((card: PolicyCardDef) => void) | null = null;

  constructor(callbacks: Phase4UiCallbacks) {
    this.callbacks = callbacks;

    // 1. #settings-btn を #era-card .era-header-row 内へ追加
    this.settingsBtn = document.createElement('button');
    this.settingsBtn.type = 'button';
    this.settingsBtn.id = 'settings-btn';
    this.settingsBtn.className = 'phase4-settings-btn';
    this.settingsBtn.setAttribute('aria-label', '設定・デバッグメニューを開く');
    this.settingsBtn.innerHTML = ICON_SETTINGS_SVG;
    this.settingsBtn.addEventListener('click', () => {
      this.callbacks.onOpenSettingsRequest();
    });

    const eraHeaderRow = document.querySelector('#era-card .era-header-row');
    if (eraHeaderRow) {
      eraHeaderRow.appendChild(this.settingsBtn);
    }

    // 2. #phase4-status-bar を #hud 内の #hud-subtop 直後に挿入
    this.statusBar = document.createElement('div');
    this.statusBar.id = 'phase4-status-bar';
    this.statusBar.className = 'phase4-status-bar';
    this.statusBar.hidden = true;

    this.feverBanner = document.createElement('div');
    this.feverBanner.id = 'fever-banner';
    this.feverBanner.className = 'phase4-fever-banner';
    this.feverBanner.setAttribute('role', 'status');
    this.feverBanner.textContent = '🔥 収益3倍フィーバー！残り 30秒';
    this.feverBanner.hidden = true;

    this.policyAlertBtn = document.createElement('button');
    this.policyAlertBtn.type = 'button';
    this.policyAlertBtn.id = 'policy-alert-btn';
    this.policyAlertBtn.className = 'phase4-policy-btn';
    this.policyAlertBtn.textContent = '💡 ひらめきを選ぶ！';
    this.policyAlertBtn.hidden = true;
    this.policyAlertBtn.addEventListener('click', () => {
      this.callbacks.onOpenPolicyChoiceRequest();
    });

    this.vipAlertBtn = document.createElement('button');
    this.vipAlertBtn.type = 'button';
    this.vipAlertBtn.id = 'vip-alert-btn';
    this.vipAlertBtn.className = 'phase4-vip-btn';
    this.vipAlertBtn.textContent = '👑 VIP到来！2択クイズで3倍！';
    this.vipAlertBtn.hidden = true;
    this.vipAlertBtn.addEventListener('click', () => {
      this.callbacks.onOpenQuizRequest();
    });

    this.statusBar.append(this.feverBanner, this.policyAlertBtn, this.vipAlertBtn);

    const hudSubtop = document.getElementById('hud-subtop');
    const hudEl = document.getElementById('hud');
    if (hudSubtop) {
      hudSubtop.insertAdjacentElement('afterend', this.statusBar);
    } else if (hudEl) {
      hudEl.appendChild(this.statusBar);
    }

    // 3. 右下 Quest カードのバッジ文言を図鑑兼用へ更新
    const questSideBadge = document.querySelector('.quest-card .side-badge');
    if (questSideBadge) {
      questSideBadge.textContent = '📖 図鑑・目標';
    }

    // 4. 4種類のモーダルを構築して #game-root へ追加
    const gameRoot = document.getElementById('game-root') ?? document.body;

    // --- Modal A: #encyclopedia-modal ---
    const encRefs = this.createModalShell(
      'encyclopedia-modal',
      '📖 歴史の"なぜ？"図鑑',
      'enc-close-btn'
    );
    this.encyclopediaModal = encRefs.backdrop;
    this.encCloseBtn = encRefs.closeBtn;

    const encTabs = document.createElement('div');
    encTabs.className = 'enc-tabs';
    encTabs.setAttribute('role', 'tablist');

    this.encTabTimelineBtn = document.createElement('button');
    this.encTabTimelineBtn.type = 'button';
    this.encTabTimelineBtn.id = 'enc-tab-timeline';
    this.encTabTimelineBtn.className = 'enc-tab-btn is-active';
    this.encTabTimelineBtn.setAttribute('role', 'tab');
    this.encTabTimelineBtn.setAttribute('aria-selected', 'true');
    this.encTabTimelineBtn.textContent = '📜 因果タイムライン';

    this.encTabCardsBtn = document.createElement('button');
    this.encTabCardsBtn.type = 'button';
    this.encTabCardsBtn.id = 'enc-tab-cards';
    this.encTabCardsBtn.className = 'enc-tab-btn';
    this.encTabCardsBtn.setAttribute('role', 'tab');
    this.encTabCardsBtn.setAttribute('aria-selected', 'false');
    this.encTabCardsBtn.textContent = '🏛️ 施設＆偉人カード';

    encTabs.append(this.encTabTimelineBtn, this.encTabCardsBtn);
    encRefs.card.insertBefore(encTabs, encRefs.body);

    this.encQuestBanner = document.createElement('div');
    this.encQuestBanner.className = 'enc-quest-banner';

    this.encTimelinePanel = document.createElement('div');
    this.encTimelinePanel.className = 'enc-panel';
    this.encTimelinePanel.setAttribute('role', 'tabpanel');

    this.encCardsPanel = document.createElement('div');
    this.encCardsPanel.className = 'enc-panel';
    this.encCardsPanel.setAttribute('role', 'tabpanel');
    this.encCardsPanel.hidden = true;

    encRefs.body.append(this.encQuestBanner, this.encTimelinePanel, this.encCardsPanel);

    this.encTabTimelineBtn.addEventListener('click', () => this.switchEncyclopediaTab('timeline'));
    this.encTabCardsBtn.addEventListener('click', () => this.switchEncyclopediaTab('cards'));
    this.encCloseBtn.addEventListener('click', () => this.closeByUser());
    this.encyclopediaModal.addEventListener('click', (ev) => {
      if (ev.target === this.encyclopediaModal) {
        this.closeByUser();
      }
    });

    // --- Modal B: #vip-quiz-modal ---
    const quizRefs = this.createModalShell(
      'vip-quiz-modal',
      '👑 VIP歴史2択クイズ',
      'quiz-header-close-btn',
      false
    );
    this.quizModal = quizRefs.backdrop;

    this.quizVipStage = document.createElement('div');
    this.quizVipStage.className = 'quiz-vip-stage';
    this.quizVipPortrait = document.createElement('img');
    this.quizVipPortrait.className = 'quiz-vip-portrait';
    this.quizVipPortrait.alt = 'VIPキャラクター';
    this.quizVipPortrait.addEventListener('error', () => {
      this.quizVipStage.hidden = true;
    });
    const vipSpeech = document.createElement('div');
    vipSpeech.className = 'quiz-vip-speech';
    vipSpeech.textContent = '歴史クイズに正解で30秒間 収益3倍！';
    this.quizVipStage.append(this.quizVipPortrait, vipSpeech);

    this.quizEraChip = document.createElement('div');
    this.quizEraChip.className = 'quiz-era-chip';

    this.quizQuestionEl = document.createElement('p');
    this.quizQuestionEl.className = 'quiz-question-box';

    const quizChoicesEl = document.createElement('div');
    quizChoicesEl.className = 'quiz-choices';

    this.quizChoice0Btn = document.createElement('button');
    this.quizChoice0Btn.type = 'button';
    this.quizChoice0Btn.id = 'quiz-choice-0';
    this.quizChoice0Btn.className = 'quiz-choice-btn';

    this.quizChoice1Btn = document.createElement('button');
    this.quizChoice1Btn.type = 'button';
    this.quizChoice1Btn.id = 'quiz-choice-1';
    this.quizChoice1Btn.className = 'quiz-choice-btn';

    quizChoicesEl.append(this.quizChoice0Btn, this.quizChoice1Btn);

    this.quizResultBox = document.createElement('div');
    this.quizResultBox.id = 'quiz-result-box';
    this.quizResultBox.className = 'quiz-result-box';
    this.quizResultBox.hidden = true;

    this.quizResultTitleEl = document.createElement('div');
    this.quizResultTitleEl.className = 'quiz-result-title';

    this.quizResultTipEl = document.createElement('div');
    this.quizResultTipEl.className = 'quiz-result-tip';
    this.quizResultTipEl.hidden = true;

    this.quizResultExpEl = document.createElement('p');
    this.quizResultExpEl.className = 'quiz-result-explanation';

    this.quizResultBox.append(this.quizResultTitleEl, this.quizResultTipEl, this.quizResultExpEl);

    this.quizCloseBtn = document.createElement('button');
    this.quizCloseBtn.type = 'button';
    this.quizCloseBtn.id = 'quiz-close-btn';
    this.quizCloseBtn.className = 'phase4-primary-btn';
    this.quizCloseBtn.textContent = 'フィールドへ戻る';
    this.quizCloseBtn.hidden = true;

    quizRefs.body.append(
      this.quizEraChip,
      this.quizVipStage,
      this.quizQuestionEl,
      quizChoicesEl,
      this.quizResultBox,
      this.quizCloseBtn
    );

    this.quizChoice0Btn.addEventListener('click', () => this.handleQuizChoice(0));
    this.quizChoice1Btn.addEventListener('click', () => this.handleQuizChoice(1));
    this.quizCloseBtn.addEventListener('click', () => this.closeByUser());

    // --- Modal C: #offline-modal ---
    const offlineRefs = this.createModalShell(
      'offline-modal',
      '💤 おかえりなさい！放置収益',
      'offline-header-close-btn',
      false
    );
    this.offlineModal = offlineRefs.backdrop;

    const offlineSummary = document.createElement('div');
    offlineSummary.className = 'offline-summary';

    this.offlineElapsedEl = document.createElement('div');
    this.offlineElapsedEl.className = 'offline-elapsed';

    this.offlineRewardTextEl = document.createElement('div');
    this.offlineRewardTextEl.id = 'offline-reward-text';
    this.offlineRewardTextEl.className = 'offline-reward-value';

    this.offlineNoteEl = document.createElement('p');
    this.offlineNoteEl.className = 'offline-note';
    this.offlineNoteEl.textContent = '留守の間も施設や仲間たちがコツコツ稼いでくれました！';

    offlineSummary.append(this.offlineElapsedEl, this.offlineRewardTextEl, this.offlineNoteEl);

    this.offlineClaimBtn = document.createElement('button');
    this.offlineClaimBtn.type = 'button';
    this.offlineClaimBtn.id = 'offline-claim-btn';
    this.offlineClaimBtn.className = 'phase4-primary-btn';
    this.offlineClaimBtn.textContent = '🎁 まとめて受け取る！';

    offlineRefs.body.append(offlineSummary, this.offlineClaimBtn);

    this.offlineClaimBtn.addEventListener('click', () => {
      if (this.offlineClaimed) return;
      this.offlineClaimed = true;
      const claimFn = this.activeOfflineOnClaim;
      this.closeAllModals();
      if (claimFn) {
        claimFn();
      }
      this.callbacks.onModalClosed();
    });

    // --- Modal D: #settings-modal ---
    const settingsRefs = this.createModalShell(
      'settings-modal',
      '⚙️ 設定 ＆ デバッグメニュー',
      'settings-close-btn'
    );
    this.settingsModal = settingsRefs.backdrop;
    this.settingsCloseBtn = settingsRefs.closeBtn;

    // サウンド・振動セクション
    const audioSection = document.createElement('section');
    audioSection.className = 'settings-section';
    const audioHeading = document.createElement('h3');
    audioHeading.className = 'settings-section-title';
    audioHeading.textContent = '🔊 サウンド・ハプティクス設定';

    const toggleGrid = document.createElement('div');
    toggleGrid.className = 'settings-toggle-grid';

    this.toggleSeBtn = document.createElement('button');
    this.toggleSeBtn.type = 'button';
    this.toggleSeBtn.id = 'toggle-se-btn';
    this.toggleSeBtn.className = 'settings-toggle-btn';

    this.toggleHapticsBtn = document.createElement('button');
    this.toggleHapticsBtn.type = 'button';
    this.toggleHapticsBtn.id = 'toggle-haptics-btn';
    this.toggleHapticsBtn.className = 'settings-toggle-btn';

    toggleGrid.append(this.toggleSeBtn, this.toggleHapticsBtn);
    audioSection.append(audioHeading, toggleGrid);

    // デバッグセクション
    const debugSection = document.createElement('section');
    debugSection.className = 'settings-section';
    const debugHeading = document.createElement('h3');
    debugHeading.className = 'settings-section-title';
    debugHeading.textContent = '🛠️ テスト用デバッグメニュー';

    const debugGrid = document.createElement('div');
    debugGrid.className = 'debug-btn-grid';

    this.debugBoostBtn = this.createDebugBtn('debug-boost-btn', '💰 資金ブースト');
    this.debugWallBtn = this.createDebugBtn('debug-wall-btn', '🚧 歴史の壁 即時発生');
    this.debugVipBtn = this.createDebugBtn('debug-vip-btn', '👑 VIP 即時出現');
    this.debugFeverBtn = this.createDebugBtn('debug-fever-btn', '🔥 3倍フィーバー');
    this.debugRushBtn = this.createDebugBtn('debug-rush-btn', '⚡ ラッシュ＆コンボ発動');
    this.debugTreasureBtn = this.createDebugBtn('debug-treasure-btn', '🎁 黄金のお宝出現');
    this.debugRareBtn = this.createDebugBtn('debug-rare-btn', '🐗 レア珍獣出現');
    this.debugPolicyBtn = this.createDebugBtn('debug-policy-btn', '💡 ひらめき3択');
    this.debugWeatherBtn = this.createDebugBtn('debug-weather-btn', '🌦️ 天候イベント');
    this.debugOfflineBtn = this.createDebugBtn(
      'debug-offline-btn',
      '💤 放置収益テスト（1時間）',
      'debug-btn'
    );

    debugGrid.append(
      this.debugBoostBtn,
      this.debugWallBtn,
      this.debugVipBtn,
      this.debugFeverBtn,
      this.debugRushBtn,
      this.debugTreasureBtn,
      this.debugRareBtn,
      this.debugPolicyBtn,
      this.debugWeatherBtn,
      this.debugOfflineBtn
    );

    const eraLabel = document.createElement('h3');
    eraLabel.className = 'settings-section-title';
    eraLabel.textContent = '⏳ 時代ジャンプ';

    const eraGrid = document.createElement('div');
    eraGrid.className = 'debug-era-grid';
    const baseUrl = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const eraMeta: { id: EraId; label: string }[] = [
      { id: 'jomon', label: '1. 縄文・弥生' },
      { id: 'edo', label: '2. 戦国・江戸' },
      { id: 'meiji', label: '3. 明治・大正' },
      { id: 'reiwa', label: '4. 令和・未来' },
    ];
    eraMeta.forEach((info, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `debug-era-${idx}`;
      btn.className = 'debug-era-btn';

      const avatar = document.createElement('img');
      avatar.className = 'era-jump-avatar';
      avatar.src = `${baseUrl}assets/${info.id}/player.png`;
      avatar.alt = '';
      avatar.addEventListener('error', () => {
        avatar.hidden = true;
      });

      const lbl = document.createElement('span');
      lbl.className = 'era-jump-label';
      lbl.textContent = info.label;

      btn.append(avatar, lbl);
      btn.addEventListener('click', () => {
        this.callbacks.onDebugSwitchEra(idx);
      });
      this.debugEraBtns.push(btn);
      eraGrid.appendChild(btn);
    });

    this.debugResetBtn = document.createElement('button');
    this.debugResetBtn.type = 'button';
    this.debugResetBtn.id = 'debug-reset-btn';
    this.debugResetBtn.className = 'debug-danger-btn';
    this.debugResetBtn.textContent = '🗑️ セーブデータ初期化';

    debugSection.append(debugHeading, debugGrid, eraLabel, eraGrid, this.debugResetBtn);
    settingsRefs.body.append(audioSection, debugSection);

    this.toggleSeBtn.addEventListener('click', () => this.callbacks.onToggleSound());
    this.toggleHapticsBtn.addEventListener('click', () => this.callbacks.onToggleHaptics());
    this.debugBoostBtn.addEventListener('click', () => this.callbacks.onDebugBoostCurrency());
    this.debugWallBtn.addEventListener('click', () => this.callbacks.onDebugTriggerWall());
    this.debugVipBtn.addEventListener('click', () => this.callbacks.onDebugSpawnVip());
    this.debugFeverBtn.addEventListener('click', () => this.callbacks.onDebugStartFever());
    this.debugRushBtn.addEventListener('click', () => this.callbacks.onDebugTriggerRush());
    this.debugTreasureBtn.addEventListener('click', () => this.callbacks.onDebugSpawnTreasure());
    this.debugRareBtn.addEventListener('click', () => this.callbacks.onDebugSpawnRare());
    this.debugPolicyBtn.addEventListener('click', () => this.callbacks.onDebugOpenPolicy());
    this.debugWeatherBtn.addEventListener('click', () => this.callbacks.onDebugTriggerWeather());
    this.debugOfflineBtn.addEventListener('click', () => this.callbacks.onDebugTestOffline());
    this.debugResetBtn.addEventListener('click', () => this.callbacks.onDebugResetSave());
    this.settingsCloseBtn.addEventListener('click', () => this.closeByUser());
    this.settingsModal.addEventListener('click', (ev) => {
      if (ev.target === this.settingsModal) {
        this.closeByUser();
      }
    });

    // --- Modal E: #policy-choice-modal ---
    const policyRefs = this.createModalShell(
      'policy-choice-modal',
      '💡 歴史のひらめき！',
      'policy-close-btn',
      true
    );
    this.policyModal = policyRefs.backdrop;
    this.policyCloseBtn = policyRefs.closeBtn;

    const policyIntro = document.createElement('p');
    policyIntro.className = 'policy-intro';
    policyIntro.textContent = '時代の知恵を1つ選んで永続パワーアップ！';

    this.policyCardList = document.createElement('div');
    this.policyCardList.className = 'policy-card-list';

    policyRefs.body.append(policyIntro, this.policyCardList);
    this.policyCloseBtn.addEventListener('click', () => this.closeByUser());
    this.policyModal.addEventListener('click', (ev) => {
      if (ev.target === this.policyModal) {
        this.closeByUser();
      }
    });

    this.syncSettingsToggles(true, true);

    gameRoot.append(
      this.encyclopediaModal,
      this.quizModal,
      this.offlineModal,
      this.settingsModal,
      this.policyModal
    );
  }

  /** いずれかの Phase 4 モーダルが開いているか */
  public isAnyModalOpen(): boolean {
    return (
      !this.encyclopediaModal.hidden ||
      !this.quizModal.hidden ||
      !this.offlineModal.hidden ||
      !this.settingsModal.hidden ||
      !this.policyModal.hidden
    );
  }

  /** 📖 歴史の"なぜ？"図鑑モーダルを開く */
  public openEncyclopedia(
    eras: EraConfig[],
    timelines: CausalTimelineEntry[],
    highestEraIndex: number,
    unlockedTriviaIds: ReadonlySet<string>,
    currentQuestText: string,
    selectedPolicyCards: PolicyCardDef[] = []
  ): void {
    this.hideAllModalElements();

    this.encQuestBanner.textContent = `🎯 現在の目標：${currentQuestText}`;
    this.renderTimelineTab(timelines, highestEraIndex);
    this.renderCardsTab(eras, unlockedTriviaIds, selectedPolicyCards);
    this.switchEncyclopediaTab('timeline');

    this.encyclopediaModal.hidden = false;
  }

  /** 💡 歴史のひらめき（ローグライト3択）モーダルを開く */
  public openPolicyModal(
    cards: PolicyCardDef[],
    _era: EraConfig,
    onPick: (card: PolicyCardDef) => void
  ): void {
    this.hideAllModalElements();
    this.activeOnPolicyPick = onPick;
    this.policyCardList.replaceChildren();

    const rarityLabels: Record<PolicyCardDef['rarity'], string> = {
      rare: 'RARE',
      epic: 'EPIC',
      legendary: 'LEGEND',
    };

    cards.forEach((card, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `policy-card-${index}`;
      btn.className = `policy-card rarity-${card.rarity}`;

      const head = document.createElement('div');
      head.className = 'policy-card-head';

      const titleWrap = document.createElement('span');
      titleWrap.className = 'policy-card-title';
      titleWrap.textContent = `${card.icon} ${card.title}`;

      const rarityTag = document.createElement('span');
      rarityTag.className = `policy-rarity-tag rarity-${card.rarity}`;
      rarityTag.textContent = rarityLabels[card.rarity];

      head.append(titleWrap, rarityTag);

      const effectPill = document.createElement('div');
      effectPill.className = 'policy-effect-pill';
      effectPill.textContent = `✨ ${card.effectSummary}`;

      const note = document.createElement('p');
      note.className = 'policy-note';
      note.textContent = card.historyNote;

      btn.append(head, effectPill, note);
      btn.addEventListener('click', () => {
        const pickCb = this.activeOnPolicyPick;
        this.closeAllModals();
        if (pickCb) {
          pickCb(card);
        }
        this.callbacks.onModalClosed();
      });

      this.policyCardList.appendChild(btn);
    });

    this.policyModal.hidden = false;
  }

  /** 👑 VIP歴史2択クイズモーダルを開く */
  public openQuizModal(
    quiz: QuizItem,
    era: EraConfig,
    tipAmount: number,
    onAnswer: (correct: boolean) => void
  ): void {
    this.hideAllModalElements();

    this.activeQuiz = quiz;
    this.activeQuizEra = era;
    this.activeTipAmount = tipAmount;
    this.activeOnAnswer = onAnswer;
    this.quizAnswered = false;

    this.quizEraChip.textContent = `${era.currencyIcon} ${era.shortName}のVIPクイズ`;
    const baseUrl = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    this.quizVipPortrait.src = `${baseUrl}assets/${era.id}/vip.png`;
    this.quizVipStage.hidden = false;
    this.quizQuestionEl.textContent = quiz.question;

    this.quizChoice0Btn.disabled = false;
    this.quizChoice1Btn.disabled = false;
    this.quizChoice0Btn.className = 'quiz-choice-btn';
    this.quizChoice1Btn.className = 'quiz-choice-btn';
    this.quizChoice0Btn.textContent = `A. ${quiz.choices[0]}`;
    this.quizChoice1Btn.textContent = `B. ${quiz.choices[1]}`;

    this.quizResultBox.hidden = true;
    this.quizResultBox.className = 'quiz-result-box';
    this.quizResultTipEl.hidden = true;
    this.quizCloseBtn.hidden = true;

    this.quizModal.hidden = false;
  }

  /** 💤 オフライン放置収益ポップアップを開く */
  public openOfflineModal(
    elapsedSec: number,
    rewardAmount: number,
    era: EraConfig,
    onClaim: () => void
  ): void {
    this.hideAllModalElements();

    this.activeOfflineOnClaim = onClaim;
    this.offlineClaimed = false;

    this.offlineElapsedEl.textContent = `⏳ 離れていた時間：${formatElapsedDuration(elapsedSec)}`;
    this.offlineRewardTextEl.textContent = `${era.currencyIcon} +${rewardAmount.toLocaleString('ja-JP')} ${era.currencyUnit}`;
    this.offlineNoteEl.textContent = `不在中の自動生産で ${era.currencyName} が貯まりました！`;

    this.offlineModal.hidden = false;
  }

  /** ⚙️ 設定＆デバッグメニューモーダルを開く */
  public openSettingsModal(soundOn: boolean, hapticsOn: boolean, currentEraIndex?: number): void {
    this.hideAllModalElements();
    this.syncSettingsToggles(soundOn, hapticsOn);
    if (currentEraIndex !== undefined) {
      this.syncCurrentEra(currentEraIndex);
    }
    this.settingsModal.hidden = false;
  }

  /** 設定メニュー内の現在時代ハイライトを更新 */
  public syncCurrentEra(eraIndex: number): void {
    this.debugEraBtns.forEach((btn, idx) => {
      btn.classList.toggle('is-current', idx === eraIndex);
    });
  }

  /** 効果音・ハプティクスボタン表示を同期 */
  public syncSettingsToggles(soundOn: boolean, hapticsOn: boolean): void {
    this.toggleSeBtn.textContent = soundOn ? '🔊 効果音 (SE): ON' : '🔇 効果音 (SE): OFF';
    this.toggleSeBtn.classList.toggle('is-on', soundOn);
    this.toggleSeBtn.setAttribute('aria-pressed', String(soundOn));

    this.toggleHapticsBtn.textContent = hapticsOn ? '📳 振動: ON' : '📴 振動: OFF';
    this.toggleHapticsBtn.classList.toggle('is-on', hapticsOn);
    this.toggleHapticsBtn.setAttribute('aria-pressed', String(hapticsOn));
  }

  /** フィーバー残り時間・ひらめき通知・VIP到来ボタンの表示を毎フレーム安全に同期 */
  public updateLiveBanners(
    vipActive: boolean,
    feverRemainingSec: number,
    pendingPolicyPicks = 0
  ): void {
    const displaySec = feverRemainingSec > 0 ? Math.max(1, Math.ceil(feverRemainingSec)) : 0;

    if (vipActive !== this.lastVipActive) {
      this.lastVipActive = vipActive;
      this.vipAlertBtn.hidden = !vipActive;
    }

    if (pendingPolicyPicks !== this.lastPendingPolicies) {
      this.lastPendingPolicies = pendingPolicyPicks;
      if (pendingPolicyPicks > 0) {
        this.policyAlertBtn.textContent =
          pendingPolicyPicks > 1
            ? `💡 ひらめきを選ぶ！ (${pendingPolicyPicks})`
            : '💡 ひらめきを選ぶ！';
        this.policyAlertBtn.hidden = false;
      } else {
        this.policyAlertBtn.hidden = true;
      }
    }

    if (displaySec !== this.lastFeverDisplaySec) {
      this.lastFeverDisplaySec = displaySec;
      if (displaySec > 0) {
        this.feverBanner.textContent = `🔥 収益3倍フィーバー！残り ${displaySec}秒`;
        this.feverBanner.hidden = false;
      } else {
        this.feverBanner.hidden = true;
      }
    }

    const shouldShowBar = vipActive || displaySec > 0 || pendingPolicyPicks > 0;
    if (this.statusBar.hidden === shouldShowBar) {
      this.statusBar.hidden = !shouldShowBar;
    }
  }

  /** すべての Phase 4 モーダルを閉じる */
  public closeAllModals(): void {
    this.hideAllModalElements();
    this.activeQuiz = null;
    this.activeQuizEra = null;
    this.activeOnAnswer = null;
    this.activeOfflineOnClaim = null;
    this.activeOnPolicyPick = null;
  }

  private closeByUser(): void {
    if (!this.isAnyModalOpen()) return;
    this.closeAllModals();
    this.callbacks.onModalClosed();
  }

  private hideAllModalElements(): void {
    this.encyclopediaModal.hidden = true;
    this.quizModal.hidden = true;
    this.offlineModal.hidden = true;
    this.settingsModal.hidden = true;
    this.policyModal.hidden = true;
  }

  private switchEncyclopediaTab(tab: 'timeline' | 'cards'): void {
    const isTimeline = tab === 'timeline';
    this.encTabTimelineBtn.classList.toggle('is-active', isTimeline);
    this.encTabTimelineBtn.setAttribute('aria-selected', String(isTimeline));
    this.encTabCardsBtn.classList.toggle('is-active', !isTimeline);
    this.encTabCardsBtn.setAttribute('aria-selected', String(!isTimeline));

    this.encTimelinePanel.hidden = !isTimeline;
    this.encCardsPanel.hidden = isTimeline;
  }

  private renderTimelineTab(timelines: CausalTimelineEntry[], highestEraIndex: number): void {
    this.encTimelinePanel.replaceChildren();

    timelines.forEach((entry, idx) => {
      const unlocked = idx <= highestEraIndex;
      const card = document.createElement('article');
      card.className = unlocked ? 'timeline-era-card' : 'timeline-era-card is-locked';

      const head = document.createElement('div');
      head.className = 'timeline-era-head';

      const eraName = document.createElement('span');
      eraName.className = 'timeline-era-name';
      eraName.textContent = unlocked ? `📜 ${entry.eraName}` : `🔒 ${entry.eraName}`;

      const statusPill = document.createElement('span');
      statusPill.className = 'timeline-status-pill';
      statusPill.textContent = unlocked ? '解放済み' : '未到達';

      head.append(eraName, statusPill);
      card.appendChild(head);

      if (unlocked) {
        const steps = document.createElement('div');
        steps.className = 'timeline-steps';
        steps.append(
          this.createTimelineStep('🌱 成果', entry.achievement, 'timeline-step-box'),
          this.createArrowEl(),
          this.createTimelineStep('🛑 限界・事件', entry.bottleneck, 'timeline-step-box timeline-step-box--bottleneck'),
          this.createArrowEl(),
          this.createTimelineStep('⚡ 決断・解決', entry.decision, 'timeline-step-box timeline-step-box--decision'),
          this.createArrowEl(),
          this.createTimelineStep('🌟 新時代', entry.nextEraOutcome, 'timeline-step-box timeline-step-box--outcome')
        );
        card.appendChild(steps);
      } else {
        const lockedMsg = document.createElement('p');
        lockedMsg.className = 'timeline-locked-msg';
        lockedMsg.textContent = 'この時代へ進化すると歴史の因果タイムラインが解放されます。';
        card.appendChild(lockedMsg);
      }

      this.encTimelinePanel.appendChild(card);
    });
  }

  private createTimelineStep(label: string, body: string, className: string): HTMLDivElement {
    const box = document.createElement('div');
    box.className = className;

    const labelEl = document.createElement('span');
    labelEl.className = 'timeline-step-label';
    labelEl.textContent = label;

    const textEl = document.createTextNode(body);
    box.append(labelEl, textEl);
    return box;
  }

  private createArrowEl(): HTMLDivElement {
    const arrow = document.createElement('div');
    arrow.className = 'timeline-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '▼';
    return arrow;
  }

  private renderCardsTab(
    eras: EraConfig[],
    unlockedTriviaIds: ReadonlySet<string>,
    selectedPolicyCards: PolicyCardDef[] = []
  ): void {
    this.encCardsPanel.replaceChildren();

    if (selectedPolicyCards.length > 0) {
      const pSec = document.createElement('section');
      pSec.className = 'enc-policy-section';

      const pHead = document.createElement('div');
      pHead.className = 'cards-era-header';
      const pTitle = document.createElement('span');
      pTitle.textContent = '💡 習得した歴史のひらめき';
      const pCount = document.createElement('span');
      pCount.className = 'cards-era-count';
      pCount.textContent = `${selectedPolicyCards.length} / 16 習得`;
      pHead.append(pTitle, pCount);
      pSec.appendChild(pHead);

      const grid = document.createElement('div');
      grid.className = 'enc-policy-grid';
      for (const card of selectedPolicyCards) {
        const chip = document.createElement('div');
        chip.className = 'enc-policy-chip';
        chip.textContent = `${card.icon} ${card.title}（${card.effectSummary}）`;
        grid.appendChild(chip);
      }
      pSec.appendChild(grid);
      this.encCardsPanel.appendChild(pSec);
    }

    for (const era of eras) {
      const group = document.createElement('section');
      group.className = 'cards-era-group';

      const unlockedInEra = era.plots.filter((plot) => unlockedTriviaIds.has(plot.id)).length;

      const header = document.createElement('div');
      header.className = 'cards-era-header';

      const title = document.createElement('span');
      title.textContent = `${era.currencyIcon} ${era.name}`;

      const count = document.createElement('span');
      count.className = 'cards-era-count';
      count.textContent = `${unlockedInEra} / ${era.plots.length} 解放`;

      header.append(title, count);
      group.appendChild(header);

      for (const plot of era.plots) {
        group.appendChild(this.createTriviaCard(plot, unlockedTriviaIds.has(plot.id)));
      }

      this.encCardsPanel.appendChild(group);
    }
  }

  private createTriviaCard(plot: PlotConfig, unlocked: boolean): HTMLDivElement {
    const isManager = plot.type === 'manager';
    const card = document.createElement('div');
    card.className = 'trivia-card';
    if (isManager) card.classList.add('is-manager');
    if (!unlocked) card.classList.add('is-locked');

    const top = document.createElement('div');
    top.className = 'trivia-card-top';

    const title = document.createElement('span');
    title.className = 'trivia-card-title';
    title.textContent = unlocked ? plot.name : `🔒 ？？？`;

    const kind = document.createElement('span');
    kind.className = 'trivia-card-kind';
    kind.textContent = FACILITY_KIND_LABELS[plot.type];

    top.append(title, kind);
    card.appendChild(top);

    if (unlocked && plot.manager) {
      const meta = document.createElement('div');
      meta.className = 'trivia-card-manager-meta';
      meta.textContent = `偉人：${plot.manager.personName}（${plot.manager.roleLabel} ×${plot.manager.multiplier}）`;
      card.appendChild(meta);
    }

    const body = document.createElement('p');
    body.className = 'trivia-card-text';
    body.textContent = unlocked
      ? plot.triviaToast
      : 'フィールド上の領地パッドを開放すると歴史カードが記録されます。';

    card.appendChild(body);
    return card;
  }

  private handleQuizChoice(choiceIndex: 0 | 1): void {
    if (this.quizAnswered || !this.activeQuiz) return;
    this.quizAnswered = true;

    const quiz = this.activeQuiz;
    const era = this.activeQuizEra;
    const isCorrect = choiceIndex === quiz.correctIndex;

    this.quizChoice0Btn.disabled = true;
    this.quizChoice1Btn.disabled = true;

    const chosenBtn = choiceIndex === 0 ? this.quizChoice0Btn : this.quizChoice1Btn;
    const correctBtn = quiz.correctIndex === 0 ? this.quizChoice0Btn : this.quizChoice1Btn;

    correctBtn.classList.add('is-correct');
    if (!isCorrect) {
      chosenBtn.classList.add('is-wrong');
    }

    if (this.activeOnAnswer) {
      this.activeOnAnswer(isCorrect);
    }

    this.quizResultBox.classList.toggle('is-win', isCorrect);
    if (isCorrect) {
      this.quizResultTitleEl.textContent = '⭕ 大正解！30秒間「収益3倍フィーバー」発動！！';
      this.quizResultTipEl.hidden = true;
    } else {
      this.quizResultTitleEl.textContent = '💡 おしい！参加チップ獲得！';
      if (era && this.activeTipAmount > 0) {
        this.quizResultTipEl.textContent = `🎁 +${era.currencyIcon} ${this.activeTipAmount.toLocaleString('ja-JP')} ${era.currencyUnit}`;
        this.quizResultTipEl.hidden = false;
      } else {
        this.quizResultTipEl.hidden = true;
      }
    }
    this.quizResultExpEl.textContent = quiz.explanation;

    this.quizResultBox.hidden = false;
    this.quizCloseBtn.hidden = false;
  }

  private createDebugBtn(id: string, label: string, className = 'debug-btn'): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = className;
    btn.textContent = label;
    return btn;
  }

  private createModalShell(
    id: string,
    titleText: string,
    closeBtnId: string,
    withHeaderClose = true
  ): {
    backdrop: HTMLDivElement;
    card: HTMLDivElement;
    body: HTMLDivElement;
    closeBtn: HTMLButtonElement;
  } {
    const backdrop = document.createElement('div');
    backdrop.id = id;
    backdrop.className = 'phase4-modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', titleText);
    backdrop.hidden = true;

    const card = document.createElement('div');
    card.className = 'phase4-modal-card';

    const header = document.createElement('div');
    header.className = 'phase4-modal-header';

    const title = document.createElement('h2');
    title.className = 'phase4-modal-title';
    title.textContent = titleText;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = closeBtnId;
    closeBtn.className = 'phase4-close-btn';
    closeBtn.setAttribute('aria-label', '閉じる');
    closeBtn.textContent = '✕';
    if (!withHeaderClose) {
      closeBtn.hidden = true;
    }

    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'phase4-modal-body';

    card.append(header, body);
    backdrop.appendChild(card);

    return { backdrop, card, body, closeBtn };
  }
}
