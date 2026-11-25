# アセット一覧（Phase 5 ハイブリッド2Dスプライト仕様）

『日本史オートメーション』における 3D地形 × 2D透過PNGイラスト のハイブリッド描画用アセットカタログです。

## 導入・配置ルール

1. **配置パスと自動反映**
   - 透過PNGファイルを `public/assets/{era}/{id}.png` に配置するだけで自動的に認識されます（例: `public/assets/meiji/player.png`）。
   - Viteプラグイン（`virtual:asset-manifest`）が配置済みPNGだけをビルド時／開発サーバー起動時に自動登録します。
   - **未配置のIDは既存の3Dローポリモデルへ自動フォールバック**し、404エラーや描画停止は一切発生しません。
   - `npm run dev` 実行中に `public/assets/` へPNGを追加・削除すると自動でリロード反映されます。

2. **画風・カラー基準**
   - メイン画風リファレンス: `docs/references/03_meiji_era_main_style.jpg`
   - 明るく温かみのあるパステル＆トゥーン調、遠目でもシルエットが一目で分かるくっきりした縁取りで統一してください。
   - 色空間は **sRGB**（`THREE.SRGBColorSpace`）で書き出してください。

3. **透過PNG・接地基準・向き**
   - フォーマット: **背景完全透過PNG（PNG-32）**。`alphaTest: 0.5` でZバッファ前後関係を正しく保つため、半透明の薄いぼかし縁は避けてください。
   - **接地基準点**: `sprite.center.set(0.5, 0.0)`（**底辺中央**）。キャラの足裏・建物の基礎下端・木の幹の根元を画像下端ギリギリに揃えてください。
   - **接地影**: 足元の丸型ドロップシャドウは `AssetManager` が3D地面上に自動描画するため、**PNG画像内に地面の影は描かない**でください。
   - **デフォルトの向き**: キャラクター・ワーカー・動物・乗り物は**右向き（画面右方向へ進む向き）**を正面向きとして作成してください。左移動時に自動で水平反転します。

---

## 時代1：縄文・弥生時代（`jomon`）

| カテゴリ | オブジェクトID | 配置パス | 推奨サイズ | 向き・描画メモ |
| --- | --- | --- | --- | --- |
| キャラクター | `player` | `public/assets/jomon/player.png` | 256×256 | 右向き・貫頭衣＋赤い鉢巻のちびキャラ（底辺接地） |
| VIPキャラ | `vip` | `public/assets/jomon/vip.png` | 256×256 | 右向き・黄金の装飾＆王冠のVIP歴史クイズキャラ |
| 来店客 | `customer_0` | `public/assets/jomon/customer_0.png` | 256×256 | 右向き・縄文村人のお客さんバリエーションA |
| 来店客 | `customer_1` | `public/assets/jomon/customer_1.png` | 256×256 | 右向き・縄文村人のお客さんバリエーションB |
| 来店客 | `customer_2` | `public/assets/jomon/customer_2.png` | 256×256 | 右向き・縄文村人のお客さんバリエーションC |
| ワーカー | `worker_villager` | `public/assets/jomon/worker_villager.png` | 256×256 | 右向き・運搬を手伝う汎用村人NPC |
| ワーカー | `worker_hunter` | `public/assets/jomon/worker_hunter.png` | 256×256 | 右向き・槍を持つ狩人バイトNPC |
| ワーカー | `worker_lumberjack` | `public/assets/jomon/worker_lumberjack.png` | 256×256 | 右向き・石斧を持つ木こりバイトNPC |
| ワーカー | `worker_vendor` | `public/assets/jomon/worker_vendor.png` | 256×256 | 右向き・交換所で販売する販売員NPC |
| 通貨 | `currency_stack` | `public/assets/jomon/currency_stack.png` | 512×512 | 正面斜め・山積みの米俵タワー（影なし） |
| 初期ハブ | `trading_post` | `public/assets/jomon/trading_post.png` | 512×512 | アイソメ斜め・屋根付きの縄文交換所カウンター |
| 初期ランドマーク | `upgrade_tent` | `public/assets/jomon/upgrade_tent.png` | 512×512 | アイソメ斜め・能力強化テント |
| 初期ランドマーク | `sakura` | `public/assets/jomon/sakura.png` | 512×512 | 正面・満開の御神木桜 |
| 加工ステーション | `station_campfire` | `public/assets/jomon/station_campfire.png` | 512×512 | アイソメ斜め・生肉を焼く焚き火調理場 |
| 加工ステーション | `station_sawmill` | `public/assets/jomon/station_sawmill.png` | 512×512 | アイソメ斜め・丸太を挽く石斧の製材台 |
| 動物 | `boar` | `public/assets/jomon/boar.png` | 256×256 | 右向き・丸みのあるデフォルメされたイノシシ |
| 木・採取ノード | `tree` | `public/assets/jomon/tree.png` | 512×512 | 正面・伐採の森の広葉樹／杉の木 |
| 木・採取ノード | `giant_tree` | `public/assets/jomon/giant_tree.png` | 512×512 | 正面・ひときわ大きい巨木杉 |
| 乗り物 | `vehicle_canoe` | `public/assets/jomon/vehicle_canoe.png` | 512×256 | 右向き・巨木をくり抜いた丸木舟 |
| 解放プロット施設 | `plot_jomon_plot_hunter_hut` | `public/assets/jomon/plot_jomon_plot_hunter_hut.png` | 512×512 | アイソメ斜め・狩人バイト小屋（竪穴式住居＋槍立て） |
| 解放プロット施設 | `plot_jomon_plot_lumberjack_hut` | `public/assets/jomon/plot_jomon_plot_lumberjack_hut.png` | 512×512 | アイソメ斜め・木こりバイト小屋（丸太積み付き） |
| 解放プロット施設 | `plot_jomon_plot_vendor_hut` | `public/assets/jomon/plot_jomon_plot_vendor_hut.png` | 512×512 | アイソメ斜め・販売員の小屋 |
| 解放プロット施設 | `plot_jomon_plot_extra_hunting` | `public/assets/jomon/plot_jomon_plot_extra_hunting.png` | 512×512 | アイソメ斜め・奥山のイノシシ猟場（柵・見張り櫓） |
| 解放プロット施設 | `plot_jomon_plot_extra_forest` | `public/assets/jomon/plot_jomon_plot_extra_forest.png` | 512×512 | アイソメ斜め・巨木杉の伐採林ランドマーク |
| 解放プロット施設 | `plot_jomon_plot_east_storehouse` | `public/assets/jomon/plot_jomon_plot_east_storehouse.png` | 512×512 | アイソメ斜め・ねずみ返し付き大型高床倉庫 |
| 解放プロット施設 | `plot_jomon_plot_se_harbor` | `public/assets/jomon/plot_jomon_plot_se_harbor.png` | 512×512 | アイソメ斜め・丸木舟の交易港（木製桟橋＆荷積み所） |
| 解放プロット施設 | `plot_jomon_plot_himiko_altar` | `public/assets/jomon/plot_jomon_plot_himiko_altar.png` | 512×512 | アイソメ斜め・卑弥呼の祈祷祭壇（勾玉＆銅鏡飾り） |

---

## 時代2：戦国・江戸時代（`edo`）

| カテゴリ | オブジェクトID | 配置パス | 推奨サイズ | 向き・描画メモ |
| --- | --- | --- | --- | --- |
| キャラクター | `player` | `public/assets/edo/player.png` | 256×256 | 右向き・着物＋ちょんまげのちびキャラ |
| VIPキャラ | `vip` | `public/assets/edo/vip.png` | 256×256 | 右向き・黄金の羽織＆王冠の江戸VIPキャラ |
| 来店客 | `customer_0` | `public/assets/edo/customer_0.png` | 256×256 | 右向き・町人のお客さんバリエーションA |
| 来店客 | `customer_1` | `public/assets/edo/customer_1.png` | 256×256 | 右向き・町人のお客さんバリエーションB |
| 来店客 | `customer_2` | `public/assets/edo/customer_2.png` | 256×256 | 右向き・武士・商人のお客さんバリエーションC |
| ワーカー | `worker_edo_fisher` | `public/assets/edo/worker_edo_fisher.png` | 256×256 | 右向き・釣り竿を持つ漁師NPC |
| ワーカー | `worker_edo_mason` | `public/assets/edo/worker_edo_mason.png` | 256×256 | 右向き・石材・瓦を扱う石工・瓦職人NPC |
| ワーカー | `worker_hikyaku` | `public/assets/edo/worker_hikyaku.png` | 256×256 | 右向き・鉢巻＆文箱を担ぐ飛脚NPC |
| ワーカー | `worker_edo_miner` | `public/assets/edo/worker_edo_miner.png` | 256×256 | 右向き・つるはし／槌を持つ鍛冶・鉱山職人NPC |
| 通貨 | `currency_stack` | `public/assets/edo/currency_stack.png` | 512×512 | 正面斜め・黄金に輝く小判タワー（影なし） |
| 初期ハブ | `edo_sushi` | `public/assets/edo/edo_sushi.png` | 512×512 | アイソメ斜め・暖簾付きの江戸前寿司屋台 |
| 初期ランドマーク | `upgrade_tent` | `public/assets/edo/upgrade_tent.png` | 512×512 | アイソメ斜め・木造瓦屋根の強化道場 |
| 初期ランドマーク | `sakura` | `public/assets/edo/sakura.png` | 512×512 | 正面・立派な松＆石灯籠 |
| 加工ステーション | `station_blacksmith` | `public/assets/edo/station_blacksmith.png` | 512×512 | アイソメ斜め・炉と金床を備えた鍛冶屋（日本刀製造） |
| 加工ステーション | `station_kiln` | `public/assets/edo/station_kiln.png` | 512×512 | アイソメ斜め・煙突から煙が上がる瓦窯 |
| 採取ノード | `node_fishing_spot` | `public/assets/edo/node_fishing_spot.png` | 256×256 | 正面・魚が跳ねる釣り桟橋の漁場ポイント |
| 採取ノード | `node_iron_vein` | `public/assets/edo/node_iron_vein.png` | 256×256 | 正面・光沢のある鉄鉱石の岩塊 |
| 採取ノード | `node_charcoal_pile` | `public/assets/edo/node_charcoal_pile.png` | 256×256 | 正面・木炭が積まれた炭焼き場 |
| 採取ノード | `node_quarry_rock` | `public/assets/edo/node_quarry_rock.png` | 256×256 | 正面・採石場の切り出し原石岩 |
| 乗り物 | `vehicle_kitamaebune` | `public/assets/edo/vehicle_kitamaebune.png` | 512×512 | 右向き・大きな白い帆を張った北前船 |
| 解放プロット施設 | `plot_edo_plot_fisher_hut` | `public/assets/edo/plot_edo_plot_fisher_hut.png` | 512×512 | アイソメ斜め・漁師の番屋（網干し付き） |
| 解放プロット施設 | `plot_edo_plot_quarry_hut` | `public/assets/edo/plot_edo_plot_quarry_hut.png` | 512×512 | アイソメ斜め・石工・瓦職人の小屋 |
| 解放プロット施設 | `plot_edo_plot_hikyaku` | `public/assets/edo/plot_edo_plot_hikyaku.png` | 512×512 | アイソメ斜め・飛脚リレー詰所（看板・提灯付き） |
| 解放プロット施設 | `plot_edo_plot_smith_hut` | `public/assets/edo/plot_edo_plot_smith_hut.png` | 512×512 | アイソメ斜め・鍛冶職人の長屋 |
| 解放プロット施設 | `plot_edo_plot_waterwheel` | `public/assets/edo/plot_edo_plot_waterwheel.png` | 512×512 | アイソメ斜め・水車＆からくり工房 |
| 解放プロット施設 | `plot_edo_plot_nobunaga` | `public/assets/edo/plot_edo_plot_nobunaga.png` | 512×512 | アイソメ斜め・織田信長の本陣（陣幕・軍旗・信長像） |
| 解放プロット施設 | `plot_edo_plot_gennai` | `public/assets/edo/plot_edo_plot_gennai.png` | 512×512 | アイソメ斜め・平賀源内の発明所（エレキテル飾り） |
| 解放プロット施設 | `plot_edo_plot_port` | `public/assets/edo/plot_edo_plot_port.png` | 512×512 | アイソメ斜め・北前船の大交易港（白壁の蔵＆灯台） |
| 解放プロット施設 | `plot_edo_plot_tenshu` | `public/assets/edo/plot_edo_plot_tenshu.png` | 512×512 | アイソメ斜め・黄金鯱の天守閣（多層城郭） |

---

## 時代3：明治・大正時代（`meiji`）

| カテゴリ | オブジェクトID | 配置パス | 推奨サイズ | 向き・描画メモ |
| --- | --- | --- | --- | --- |
| キャラクター | `player` | `public/assets/meiji/player.png` | 256×256 | 右向き・洋装スーツ＋学生帽／鳥打帽のちびキャラ |
| VIPキャラ | `vip` | `public/assets/meiji/vip.png` | 256×256 | 右向き・黄金フロックコート＆王冠の明治VIPキャラ |
| 来店客 | `customer_0` | `public/assets/meiji/customer_0.png` | 256×256 | 右向き・ハイカラ洋装のお客さんバリエーションA |
| 来店客 | `customer_1` | `public/assets/meiji/customer_1.png` | 256×256 | 右向き・袴姿の女学生お客さんバリエーションB |
| 来店客 | `customer_2` | `public/assets/meiji/customer_2.png` | 256×256 | 右向き・山高帽の紳士お客さんバリエーションC |
| ワーカー | `worker_meiji_harvester` | `public/assets/meiji/worker_meiji_harvester.png` | 256×256 | 右向き・エプロン＆襷掛けの製糸工女NPC |
| ワーカー | `worker_meiji_miner` | `public/assets/meiji/worker_meiji_miner.png` | 256×256 | 右向き・作業帽の製鉄・レンガ工員NPC |
| ワーカー | `worker_engineer` | `public/assets/meiji/worker_engineer.png` | 256×256 | 右向き・制帽の技師・鉄道員NPC |
| 通貨 | `currency_stack` | `public/assets/meiji/currency_stack.png` | 512×512 | 正面斜め・帯付き緑色の札束タワー（影なし） |
| 初期ハブ | `meiji_bank` | `public/assets/meiji/meiji_bank.png` | 512×512 | アイソメ斜め・ドーム屋根＆列柱の中央取引所 |
| 初期ランドマーク | `upgrade_tent` | `public/assets/meiji/upgrade_tent.png` | 512×512 | アイソメ斜め・赤レンガ洋館風の技師アカデミー |
| 初期ランドマーク | `sakura` | `public/assets/meiji/sakura.png` | 512×512 | 正面・レトロな赤レンガ時計塔 |
| 加工ステーション | `station_silk_factory` | `public/assets/meiji/station_silk_factory.png` | 512×512 | アイソメ斜め・富岡製糸場風の赤レンガ製糸場 |
| 加工ステーション | `station_blast_furnace` | `public/assets/meiji/station_blast_furnace.png` | 512×512 | アイソメ斜め・高炉煙突付きの溶鉱炉・レンガ窯 |
| 採取ノード | `node_mulberry_bush` | `public/assets/meiji/node_mulberry_bush.png` | 256×256 | 正面・白い繭が実る桑の木 |
| 採取ノード | `node_coal_vein` | `public/assets/meiji/node_coal_vein.png` | 256×256 | 正面・黒光りする石炭鉱脈の岩塊 |
| 採取ノード | `node_iron_vein` | `public/assets/meiji/node_iron_vein.png` | 256×256 | 正面・近代鉱山の鉄鉱脈 |
| 乗り物 | `vehicle_steam_locomotive` | `public/assets/meiji/vehicle_steam_locomotive.png` | 512×384 | 右向き・白煙を上げる黒い蒸気機関車（SL） |
| 解放プロット施設 | `plot_meiji_plot_silk_workers` | `public/assets/meiji/plot_meiji_plot_silk_workers.png` | 512×512 | アイソメ斜め・製糸工女の宿舎（擬洋風木造建築） |
| 解放プロット施設 | `plot_meiji_plot_furnace_crew` | `public/assets/meiji/plot_meiji_plot_furnace_crew.png` | 512×512 | アイソメ斜め・製鉄・レンガ工員宿舎 |
| 解放プロット施設 | `plot_meiji_plot_dorm` | `public/assets/meiji/plot_meiji_plot_dorm.png` | 512×512 | アイソメ斜め・技師・鉄道員宿舎 |
| 解放プロット施設 | `plot_meiji_plot_sl` | `public/assets/meiji/plot_meiji_plot_sl.png` | 512×512 | アイソメ斜め・蒸気機関車（SL）駅舎（赤レンガ駅ホーム） |
| 解放プロット施設 | `plot_meiji_plot_spinning` | `public/assets/meiji/plot_meiji_plot_spinning.png` | 512×512 | アイソメ斜め・近代紡績レンガ工場（のこぎり屋根） |
| 解放プロット施設 | `plot_meiji_plot_shibusawa` | `public/assets/meiji/plot_meiji_plot_shibusawa.png` | 512×512 | アイソメ斜め・第一国立銀行（渋沢栄一・洋風銀行建築） |
| 解放プロット施設 | `plot_meiji_plot_toyoda` | `public/assets/meiji/plot_meiji_plot_toyoda.png` | 512×512 | アイソメ斜め・豊田佐吉の自動織機館 |
| 解放プロット施設 | `plot_meiji_plot_iron` | `public/assets/meiji/plot_meiji_plot_iron.png` | 512×512 | アイソメ斜め・官営八幡製鉄高炉（大型高炉タワー） |
| 解放プロット施設 | `plot_meiji_plot_exchange` | `public/assets/meiji/plot_meiji_plot_exchange.png` | 512×512 | アイソメ斜め・赤レンガ中央取引所（大時計＆アーチ屋根） |

---

## 時代4：昭和・令和・未来（`reiwa`）

| カテゴリ | オブジェクトID | 配置パス | 推奨サイズ | 向き・描画メモ |
| --- | --- | --- | --- | --- |
| キャラクター | `player` | `public/assets/reiwa/player.png` | 256×256 | 右向き・白テックウェア＋光る水色バイザーのちびキャラ |
| VIPキャラ | `vip` | `public/assets/reiwa/vip.png` | 256×256 | 右向き・黄金サイバースーツ＆王冠の未来VIPキャラ |
| 来店客 | `customer_0` | `public/assets/reiwa/customer_0.png` | 256×256 | 右向き・現代カジュアル服装のお客さんバリエーションA |
| 来店客 | `customer_1` | `public/assets/reiwa/customer_1.png` | 256×256 | 右向き・スマートデバイス持ちのお客さんバリエーションB |
| 来店客 | `customer_2` | `public/assets/reiwa/customer_2.png` | 256×256 | 右向き・未来ファッションのお客さんバリエーションC |
| ワーカー・ドローン | `worker_drone` | `public/assets/reiwa/worker_drone.png` | 256×256 | 右向き・荷物を運ぶ自律配達ドローン（浮遊感あり） |
| ワーカー・ドローン | `worker_reiwa_fabricator` | `public/assets/reiwa/worker_reiwa_fabricator.png` | 256×256 | 右向き・白いボディの自律資材ロボ |
| ワーカー・ドローン | `worker_reiwa_harvester` | `public/assets/reiwa/worker_reiwa_harvester.png` | 256×256 | 右向き・クリーンルーム仕様の半導体搬送ロボ |
| 通貨 | `currency_stack` | `public/assets/reiwa/currency_stack.png` | 512×512 | 正面斜め・発光するシアン色のサイバー通貨キューブタワー（影なし） |
| 初期ハブ | `reiwa_vending` | `public/assets/reiwa/reiwa_vending.png` | 512×512 | アイソメ斜め・光り輝くスマート自動販売機ストリート |
| 初期ランドマーク | `upgrade_tent` | `public/assets/reiwa/upgrade_tent.png` | 512×512 | アイソメ斜め・ガラス張りドームのテックラボ |
| 初期ランドマーク | `sakura` | `public/assets/reiwa/sakura.png` | 512×512 | 正面・発光するホログラム桜 |
| 加工ステーション | `station_semicon_fab` | `public/assets/reiwa/station_semicon_fab.png` | 512×512 | アイソメ斜め・半導体工場クリーンルーム（AIチップ製造） |
| 加工ステーション | `station_robot_line` | `public/assets/reiwa/station_robot_line.png` | 512×512 | アイソメ斜め・ロボットアームが並ぶロボット組立ライン |
| 加工ステーション | `station_hightech_fab` | `public/assets/reiwa/station_hightech_fab.png` | 512×512 | アイソメ斜め・精密ユニットを生み出すハイテク加工機 |
| 採取ノード | `node_rare_metal` | `public/assets/reiwa/node_rare_metal.png` | 256×256 | 正面・青い結晶が輝くレアメタル鉱床 |
| 採取ノード | `node_energy_unit` | `public/assets/reiwa/node_energy_unit.png` | 256×256 | 正面・ソーラー＆バッテリー型のクリーン発電ユニット |
| 乗り物 | `vehicle_shinkansen` | `public/assets/reiwa/vehicle_shinkansen.png` | 512×256 | 右向き・流線型の白い新幹線先頭車両 |
| 解放プロット施設 | `plot_reiwa_plot_drone` | `public/assets/reiwa/plot_reiwa_plot_drone.png` | 512×512 | アイソメ斜め・自律配達ドローン基地（発着ポート付き） |
| 解放プロット施設 | `plot_reiwa_plot_tech_bots` | `public/assets/reiwa/plot_reiwa_plot_tech_bots.png` | 512×512 | アイソメ斜め・自律資材ロボ基地 |
| 解放プロット施設 | `plot_reiwa_plot_chip_bots` | `public/assets/reiwa/plot_reiwa_plot_chip_bots.png` | 512×512 | アイソメ斜め・半導体搬送ロボ基地 |
| 解放プロット施設 | `plot_reiwa_plot_vending` | `public/assets/reiwa/plot_reiwa_plot_vending.png` | 512×512 | アイソメ斜め・自動販売機ストリート拡張棟 |
| 解放プロット施設 | `plot_reiwa_plot_conveyor` | `public/assets/reiwa/plot_reiwa_plot_conveyor.png` | 512×512 | アイソメ斜め・ベルトコンベア＆ロボ工場 |
| 解放プロット施設 | `plot_reiwa_plot_shinkansen` | `public/assets/reiwa/plot_reiwa_plot_shinkansen.png` | 512×512 | アイソメ斜め・高架新幹線ターミナル駅 |
| 解放プロット施設 | `plot_reiwa_plot_matsushita` | `public/assets/reiwa/plot_reiwa_plot_matsushita.png` | 512×512 | アイソメ斜め・松下幸之助の家電館（モダン展示ドーム） |
| 解放プロット施設 | `plot_reiwa_plot_honda` | `public/assets/reiwa/plot_reiwa_plot_honda.png` | 512×512 | アイソメ斜め・本田宗一郎のモビリティ研（流線型テストラボ） |
| 解放プロット施設 | `plot_reiwa_plot_fusion` | `public/assets/reiwa/plot_reiwa_plot_fusion.png` | 512×512 | アイソメ斜め・次世代フュージョン塔（プラズマリング発光） |
| 解放プロット施設 | `plot_reiwa_plot_aicore` | `public/assets/reiwa/plot_reiwa_plot_aicore.png` | 512×512 | アイソメ斜め・AIコア超高層ビル（ランドマーク・最上階発光コア） |
