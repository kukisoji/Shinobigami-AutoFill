(function () {
  if (window.__SHINOBIGAMI_AUTOFILL_INJECTED) return;
  window.__SHINOBIGAMI_AUTOFILL_INJECTED = true;

  // ユーザー報告用グローバルハンドラー
  // Firefoxではキャラシサイト自身のエラーもここに届くため、
  // 拡張機能のファイル(chrome-extension://〜 や moz-extension://〜)で起きたエラーだけ警告する
  const EXTENSION_BASE_URL = chrome.runtime.getURL("");
  // (Firefoxでは拡張機能自身のエラーはこの2つに届かないので、ボタンから呼ぶ処理はdebounce側でもエラーを受け止めている)
  function reportError(message) {
    alert("【忍神AutoFill】エラーが発生しました。開発者に報告してください。\n詳細: " + message);
  }
  window.addEventListener("error", function (event) {
    if (event.filename && event.filename.startsWith(EXTENSION_BASE_URL)) {
      reportError(event.message);
    }
  });
  window.addEventListener("unhandledrejection", function (event) {
    const reason = event.reason;
    const stack = reason && typeof reason.stack === "string" ? reason.stack : "";
    if (!stack.includes(EXTENSION_BASE_URL)) return;
    reportError(reason.message || reason);
  });

  // 定数定義
  const DEBOUNCE_DELAY_MS = 300;
  const RACE_NINJA = "1";

  const RYUHA_CODE = {
    HASHA: 0,
    KURAMA: 1,
    HAGURE: 2,
    HIRASAKA: 3,
    OTOGI: 4,
    ONI: 5,
    INVALID: 9,
  };

  const CONDITION = {
    UPPER_STYLE: 0,
    LOWER_STYLE: 1, // 基本的には0かそれ以外(1以上)で判定されているため便宜上定義
    NINPO_REQUIRED: 2,
    SKILL_REQUIRED: 3,
    SKILL_DOMAIN_REQUIRED: 4,
    SPECIAL_RACE_OR_RYUHA: 5,
  };

  const SKILL_CATEGORY = {
    KIJUTSU: 0,
    TAIJUTSU: 1,
    NINJUTSU: 2,
    BOJUTSU: 3,
    SENJUTSU: 4,
    YOJUTSU: 5,
  };

  const CONST_SKILLS = {
    KIJUTSU: [
      "絡繰術", "火術", "水術", "針術", "仕込み", "衣装術",
      "縄術", "登術", "拷問術", "壊器術", "掘削術",
    ],
    TAIJUTSU: [
      "騎乗術", "砲術", "手裏剣術", "手練", "身体操術", "歩法",
      "走法", "飛術", "骨法術", "刀術", "怪力",
    ],
    NINJUTSU: [
      "生存術", "潜伏術", "遁走術", "盗聴術", "腹話術", "隠形術",
      "変装術", "香術", "分身の術", "隠蔽術", "第六感",
    ],
    BOJUTSU: [
      "医術", "毒術", "罠術", "調査術", "詐術", "対人術",
      "遊芸", "九ノ一の術", "傀儡の術", "流言の術", "経済力",
    ],
    SENJUTSU: [
      "兵糧術", "鳥獣術", "野戦術", "地の利", "意気", "用兵術",
      "記憶術", "見敵術", "暗号術", "伝達術", "人脈",
    ],
    YOJUTSU: [
      "異形化", "召喚術", "死霊術", "結界術", "封術", "言霊術",
      "幻術", "瞳術", "千里眼の術", "憑依術", "呪術",
    ],
  };

  // デバウンス関数
  function debounce(func) {
    let timeout = null;
    return function (...args) {
      if (timeout) clearTimeout(timeout);
      timeout = setTimeout(() => {
        // 同期・非同期どちらのエラーもここで受け止めて警告する
        Promise.resolve()
          .then(() => func(...args))
          .catch((error) => {
            console.error(error);
            reportError(error && error.message ? error.message : error);
          });
      }, 300);
    };
  }

  // 実行状態を管理するPromise
  if (typeof window.executionPromise === "undefined") {
    window.executionPromise = Promise.resolve();
  }

  // GabaCheckStart関数をデバウンスして実行状態を管理する
  const debouncedGabaCheckStart = debounce(GabaCheckStart);

  // searchArrayAndOutput関数をデバウンスして実行状態を管理する
  const debouncedsearchArrayAndOutput = debounce(searchArrayAndOutput);

  //メッセージキャッチャー
  chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
    if (request.action === "searchArrayAndOutput") {
      console.log("忍法名見つけたいなぁ");
      debouncedsearchArrayAndOutput();
    } else if (request.action === "GabaCheckStart") {
      console.log("ガﾞバﾞいﾞ子ﾞはﾞいﾞねﾞぇﾞかﾞぁﾞ！");
      debouncedGabaCheckStart();
    }
  });

  //忍法検索処理
  async function searchArrayAndOutput() {
    const loadFiles = async (fileNames) => {
      return Promise.all(fileNames.map(loadFile));
    };

    // リストを一括取得
    const [
      arrayData,
      Kinin_list,
      Gotochi_list,
      syageki_list,
      syudan_list,
      backgroundData,
    ] = await loadFiles([
      "array_data.json",
      "Kinin_List.json",
      "Gotochi_list.json",
      "syageki_data.json",
      "syudan_data.json",
      "background_data.json",
    ]);

    let i = 0;
    let matchedEffect = "";
    let matchedSkill = "";

    //忍法名から不必要な文言を取り除く用
    const regexToRemove =
      /L|\s|\＜|\＞|\(|\/|\)|（|）|【|】|追加忍法|かわし(?!の術)|離し|殺し|崩し|宿し|晴らし|必要生命|二度限定|使用許諾|回避反動|不安要素|必要物資|双子|外国妖怪|/g;
    //「身かわしの術」は忍法名そのものなので、「かわしの術」の「かわし」は取り除かない
    //1|2|3|4|5|6|7|8|9|①|②|③|④|⑤|⑥|⑦|⑧|⑨|
    const NinpouchangeNinpou = /機忍|魔具螺|魔血|昔日|ご当地戦法|奥津城|転校生|爪紅|開祖|真蛇|滅苦|法盤|備|怪厨子|遊意|眼力|魔装|換装|重装|忍法開発/g;

    //✕天を処理できる形に変更する用
    const batten_yurusumazi = /(☓|☒|✗|✘|×|✕|❌️|✖|❎️|X|x)天/;

    //変更フラグ。コスト間合指定特技を変更する可能性があるものをピックアップ中
    //コストアップ忍法
    const ChangeNinpo_costup = [
      "機忍", //コスト1上昇&絡繰術に特技変更
      "ご当地戦法", //コスト1上昇&特技変更(自由)
      "眼力", //黒脛巾組限定でコスト1上昇
    ];
    const ChangeNinpo_costdown = [
      "爪紅", //忍法を一つコスト1減少&特技を九ノ一の術に
      "忍法回路", //すべてのサポート忍法のコスト1減少
      "大統一忍法", //追加忍法のコスト2減少
    ];
    const ChangeNinpo_rangeup = [
      "翼煙管", //サポート忍法の間合1上昇
      "拡視器", //瞳術もしくは千里眼の術の忍法の間合を2上昇
      "鷹の目", //射撃戦忍法のみ間合1上昇
      "鈎陣", //集団戦攻撃のみ間合1上昇
      "忍法開発", //離しを付ければ間合1上昇
    ];
    const ChangeNinpo_skillChange = [
      "機忍", //コスト1上昇&絡繰術に特技変更
      "ご当地戦法", //コスト1上昇&特技変更(自由)
      "魔具螺", //特技変更
      "爪紅", //忍法を一つコスト1減少&特技を九ノ一の術に
    ];

    // 間合変化の値を定数で管理
    const RANGE_INCREMENT = {
      TSUBASAKISERU: 1,
      KAKUSHIKI: 2,
      TAKANOTSUME: 1,
      MAGGARIN: 1,
      SPECIAL_EFFECT: 2,
    };

    //コスト変化の値を定数で管理
    const COST_ADJUSTMENT = {
      KININ: 1,
      GOTOCHI: 1,
      GANRIKI: 1,
      TSUMABENI: -1,
      NINPO_KAIRO: -1,
      SPECIAL_HERASHI: -2,
      SPECIAL_KIRYOKU: 1,
      DAITOITSU: -2,
    };

    const result_col = {
      name: 0,
      type: 1,
      range: 2,
      cost: 3,
      skill: 4,
      page: 5,
      ryuha: 6,
    };

    const arrayDataMap = new Map();
    if (arrayData) arrayData.forEach(row => arrayDataMap.set(row[result_col.name], row));

    //忍法名リストの取得。「機忍があったら特定の忍法のコスト増加」等の処理を行う用。
    let NinpoElement = getElementsByPrefix("ninpou.", ".name");
    const ninpoList = Array.from(NinpoElement).map(
      (NinpoElement) => NinpoElement.value
    );

    //背景リストの取得。「外国妖怪所持による特技の不変更」等の処理を行う用。
    let backgroundElement = getElementsByPrefix("background.", ".name");
    const backgroundList = Array.from(backgroundElement).map(
      (backgroundElement) => backgroundElement.value
    );
    //奥義効果リストの取得。追加忍法による離しや減らし、指定特技の変更をチェックする用
    let specialEffectElement = getElementsByPrefix(
      "secret.specialEffect.",
      ".effect"
    );
    let specialskillElement = getElementsByPrefix(
      "secret.specialEffect.",
      ".skill"
    );
    //追加忍法のみリストにぶち込んでおく
    const specialEffectList = Array.from(specialEffectElement).reduce(
      (acc, effectElement, index) => {
        if (effectElement.value.includes("追加忍法")) {
          acc.push([effectElement.value, specialskillElement[index].value]);
        }
        return acc;
      },
      []
    );

    //チェック用配列の作成
    // コスト上昇忍法を所持しているか
    const FlagListNinpo_costup = createFlagList(ninpoList, ChangeNinpo_costup);
    const FlagListNinpo_costdown = createFlagList(
      ninpoList,
      ChangeNinpo_costdown
    );
    const FlagListNinpo_rangeup = createFlagList(ninpoList, ChangeNinpo_rangeup);
    const FlagListNinpo_skillChange = createFlagList(
      ninpoList,
      ChangeNinpo_skillChange
    );

    //間合上昇要素があるか確認
    const shouldAdjustRange =
      FlagListNinpo_rangeup.some(Boolean) ||
      (specialEffectList.length > 0 &&
        specialEffectList.some(([EffectElement]) =>
          EffectElement.includes("離し")
        ));

    //コスト変化要素があるか確認
    const hasCostAdjustment =
      FlagListNinpo_costdown.some(Boolean) ||
      FlagListNinpo_costup.some(Boolean) ||
      (specialEffectList.length > 0 &&
        specialEffectList.some(([effect]) => effect.includes("減らし") || effect.includes("気力消耗")));

    // 上位流派のマッピング
    const RYUHA_MAP = [
      "斜歯忍軍",
      "鞍馬神流",
      "ハグレモノ",
      "比良坂機関",
      "私立御斎学園",
      "隠忍の血統",
    ];

    //これで上位流派をゲット
    const ZyoiRyuha = RYUHA_MAP[zyoiRyuha_get()];

    //下位流派(機忍確認用)
    let KaiRyuha = document.getElementById("base.substyle")?.value || "";
    if (KaiRyuha === "特教委") {
      KaiRyuha = "特命臨時教職員派遣委員会";
    } else if (!KaiRyuha || KaiRyuha === "上位流派") {
      KaiRyuha = ZyoiRyuha;
    }

    //忍法の概要を持っておく用の簡易関数
    const getCachedElements = (baseId) => ({
      checkbox: document.getElementById(`${baseId}.secret`),
      name: document.getElementById(`${baseId}.name`),
      type: document.getElementById(`${baseId}.type`),
      range: document.getElementById(`${baseId}.range`),
      cost: document.getElementById(`${baseId}.cost`),
      targetSkill: document.getElementById(`${baseId}.targetSkill`),
      page: document.getElementById(`${baseId}.page`),
      effect: document.getElementById(`${baseId}.effect`),
    });

    //爪紅と魔具螺と外国妖怪が変更できる忍法は一つだけなのでこれで監視
    let tsumabeni_change = false;
    let magura_change = false;
    let gaikoku_change = false;

    //忍法の数だけぐーるぐる
    // document.querySelectorAll を使用して ninpou.XXX.name 要素をすべて取得
    const ninpouNameElements = document.querySelectorAll(
      '[id^="ninpou."][id$=".name"]'
    );

    let stopAutofill = false;
    for (const targetElement of ninpouNameElements) {
      if (stopAutofill) continue;

      const baseId = targetElement.id.replace(/\.name$/, ""); // IDから '.name' を除去してベースIDを取得。こうしないと色々とめんどくさい
      const elements = getCachedElements(baseId); // ベースIDを使って関連要素を取得

      if (targetElement) {
        // targetElement は .name 要素
        let info = targetElement.value || targetElement.textContent;
        const effectValue = elements.effect ? elements.effect.value : "";
        if (info.trim() === "以下、未使用" || effectValue.trim() === "以下、未使用") {
          stopAutofill = true;
          continue;
        }

        //忍法名から不要な文言を削除
        let InforowRem = info.replace(regexToRemove, "");
        let InfoRem = InforowRem.replace(NinpouchangeNinpou, "");

        //✕天を確実に適した形にする。許さねぇ✕天
        if (batten_yurusumazi.test(InfoRem)) {
          InfoRem = "✕天";
        }

        //忍法の検索
        let result = arrayDataMap.get(InfoRem);
        let result2 = arrayDataMap.get(InforowRem);

        //忍法が見つかったら処理開始。見つからなかったら無視します。
        if (!result && result2) {
          InfoRem = InforowRem;
          result = result2;
        } else if (!result) {
          console.warn(`忍法が見つかりませんでした: ${InfoRem}`);
          i++;
          continue; // return せずに次のループへ
        }
        elements.type.value = result ? result[result_col.type] : "";

        //忍法のタイプに合わせて処理を変更
        if (elements.type.value == "装備") {
          //装備忍法ならいろいろ「なし」にする
          elements.range.value = "なし";
          elements.cost.value = "なし";
          elements.targetSkill.value = "なし";
        } else if (
          elements.type.value == "攻撃" ||
          elements.type.value == "サポート"
        ) {
          let tsumabeni_costdown = false; //爪紅効果でコストダウンする忍法を特定するためのフラグ
          let gotochi_costup = false; //ご当地戦法でコストアップする忍法を特定するためのフラグ
          let kinin_costup = false; //機忍でコストアップする忍法を特定するためのフラグ

          //事前に入っていた特技の確認
          const before_targetskill = elements.targetSkill.value;
          //設定すべき特技の確認
          const targetSkill = result ? result[result_col.skill] : "";
          //好きな◯術用に、あらかじめ変更前特技の分野を調べておく
          const SkillField = getSkillList(before_targetskill);
          //追加忍法の対象かどうか
          const isAdditionalNinpo =
            info.includes("追加忍法") && specialEffectList.length > 0;
          //最終的に変更するかどうか
          let final_change = false;
          let final_skill = before_targetskill;
          //複数追加忍法対策(指定特技同じなのは知らん)
          if (isAdditionalNinpo) {
            // 追加忍法の中から、現在の特技（before_targetskill）と一致するものを探す
            const matchedOugi = specialEffectList.find(
              ([, skill]) => skill === before_targetskill
            );
            if (matchedOugi) {
              // 一致する追加忍法を適用
              matchedSkill = matchedOugi[1]; //追加忍法の特技部分を適応
              matchedEffect = matchedOugi[0]; // 追加忍法のキーワード部分を適用
            } else {
              // 一致しない場合は最初の追加忍法を適用
              matchedSkill = specialEffectList[0][1];
              matchedEffect = specialEffectList[0][0];
            }
          }
          if (
            FlagListNinpo_skillChange.some((flag) => flag === true) ||
            backgroundList.includes("外国妖怪") ||
            (specialEffectList.length > 0 && info.includes("追加忍法"))
          ) {
            if (isAdditionalNinpo) {
              final_change = true;
              final_skill = matchedSkill; //追加忍法の処理
            } else if (
              ninpoList.includes("爪紅") && //爪紅所持
              info.includes("爪紅") && //忍法名に爪紅と入っているか
              targetSkill != "九ノ一の術" && //元の忍法の指定特技が九ノ一の術ではないか
              tsumabeni_change == false //まだ爪紅で忍法を変更していないかどうか
            ) {
              tsumabeni_change = true;
              final_change = true;
              final_skill = "九ノ一の術";
              tsumabeni_costdown = true;
            } else if (
              ninpoList.includes("魔具螺") && //魔具螺所持
              info.includes("魔具螺") && //忍法名に魔具螺と入っているか
              magura_change == false //まだ魔具螺で忍法を変更していないかどうか
            ) {
              magura_change = true;
              final_change = true;
              //元から特技が入っているならそれに変更、入ってないもしくは特技が変わってないなら自由にしておく
              final_skill =
                before_targetskill && before_targetskill !== targetSkill
                  ? before_targetskill
                  : "自由";
            } else if (
              ninpoList.includes("ご当地戦法") && //ご当地戦法所持
              elements.type.value == "攻撃" && //攻撃忍法
              Gotochi_list.includes(result?.[result_col.ryuha]) && //該当忍法がご当地戦法で取れる範囲にあるか
              KaiRyuha != result[result_col.ryuha] &&
              ZyoiRyuha != result[result_col.ryuha] //所属流派の忍法ではないか(他流派の血対策)
            ) {
              gotochi_costup = true;
              final_change = true;
              //元から特技が入っているならそれに変更、入ってないもしくは特技が変わってないなら自由にしておく
              final_skill =
                before_targetskill && before_targetskill !== targetSkill
                  ? before_targetskill
                  : "自由";
            } else if (
              ninpoList.includes("機忍") && //機忍所持
              elements.type.value == "サポート" && //サポート忍法
              Kinin_list.includes(result[result_col.ryuha]) && //忍法の元流派が機忍で取ってこれる範囲か
              KaiRyuha != result[result_col.ryuha] &&
              ZyoiRyuha != result[result_col.ryuha] //所属流派の忍法ではない(他流派機忍対策)
            ) {
              kinin_costup = true;
              final_change = true;
              final_skill = "絡繰術";
            } else if (
              gaikoku_change == false && //まだ外国妖怪で忍法を変更していないかどうか
              backgroundList.includes("外国妖怪") && //外国妖怪を持っているか
              info.includes("外国妖怪") //忍法名に外国妖怪と入っているか
            ) {
              gaikoku_change = true;
              final_change = true;
              //元から特技が入っているならそれに変更、入ってないもしくは特技が変わってないなら自由にしておく
              final_skill =
                before_targetskill && before_targetskill !== targetSkill
                  ? before_targetskill
                  : "自由";
            }
            //特技の整形
            if (final_skill != "なし" && targetSkill == "なし") {
              final_change = true;
              final_skill = final_skill + "(なし)";
            }
          }
          if (
            SkillField != targetSkill && //事前に入ってた特技が好きな◯術に当てはまらない
            targetSkill != "自由" && //指定特技が自由ではない
            !targetSkill.includes(before_targetskill) && //事前に入ってた特技が忍法の指定特技一覧に含まれない
            !final_change //まだ特技を変更していない(特技変更忍法が適用されていない)
          ) {
            final_change = true;
            final_skill = targetSkill;
          }
          if (!final_skill || final_skill == "") {
            //空白なら突っ込んでおく
            final_change = true;
            final_skill = targetSkill;
          }

          if (final_change) {
            elements.targetSkill.value = final_skill;
          }

          //間合関連(拡視器の関係で特技決定後)
          let targetrange = result?.[result_col.range] ?? "";
          let targetrange_int = Number(targetrange);
          let modified = false;
          if (
            //間合変更忍法があるか確認
            shouldAdjustRange &&
            targetrange != "なし"
          ) {
            if (
              ninpoList.includes("翼煙管") &&
              elements.type.value === "サポート"
            ) {
              targetrange_int += RANGE_INCREMENT.TSUBASAKISERU;
              modified = true;
            }

            if (
              ninpoList.includes("拡視器") &&
              ["瞳術", "千里眼の術"].includes(elements.targetSkill.value)
            ) {
              targetrange_int += RANGE_INCREMENT.KAKUSHIKI;
              modified = true;
            }

            if (ninpoList.includes("鷹の目") && syageki_list.includes(InfoRem)) {
              targetrange_int += RANGE_INCREMENT.TAKANOTSUME;
              modified = true;
            }

            if (ninpoList.includes("鈎陣") && syudan_list.includes(InfoRem)) {
              targetrange_int += RANGE_INCREMENT.MAGGARIN;
              modified = true;
            }

            if (
              (specialEffectList.length > 0 &&
                info.includes("追加忍法") &&
                matchedEffect.includes("離し")) ||
              (info.includes("離し") && ninpoList.includes("忍法開発"))
            ) {
              targetrange_int += RANGE_INCREMENT.SPECIAL_EFFECT;
              modified = true;
            }
          }
          elements.range.value = (() => {
            if (targetrange == "なし") return "なし";
            if (shouldAdjustRange) {
              return modified
                ? `${targetrange_int}(${result[result_col.range]})`
                : targetrange;
            }
            return targetrange;
          })();

          //コスト関連
          const originalCost = result?.[result_col.cost] ?? "";
          let targetcost = parseInt(originalCost, 10) || 0;

          if (hasCostAdjustment) {
            const isSupportType = elements.type.value === "サポート";
            const isAttackType = elements.type.value === "攻撃";
            const adjustments = [
              {
                condition: kinin_costup, //事前に機忍の効果が適用されているか(特技の時点で決めてます)
                value: COST_ADJUSTMENT.KININ,
              },
              {
                condition: gotochi_costup, //事前にご当地戦法の効果が適用されているか(特技の時点で決めてます)
                value: COST_ADJUSTMENT.GOTOCHI,
              },
              {
                condition:
                  ninpoList.includes("眼力") &&
                  result?.[result_col.ryuha] === "黒脛巾組",
                value: COST_ADJUSTMENT.GANRIKI,
              },
              {
                condition: tsumabeni_costdown, //事前に爪紅の効果が適用されているか(特技の時点で決めてます)
                value: COST_ADJUSTMENT.TSUMABENI,
              },
              {
                condition: ninpoList.includes("忍法回路") && isSupportType,
                value: COST_ADJUSTMENT.NINPO_KAIRO,
              },
              {
                condition:
                  ninpoList.includes("大統一忍法") && info.includes("追加忍法"),
                value: COST_ADJUSTMENT.DAITOITSU,
              },
              {
                condition:
                  specialEffectList.length > 0 &&
                  info.includes("追加忍法") &&
                  matchedEffect.includes("減らし"),
                value: COST_ADJUSTMENT.SPECIAL_HERASHI,
              },
              {
                condition:
                  specialEffectList.length > 0 &&
                  info.includes("追加忍法") &&
                  matchedEffect.includes("気力消耗"),
                value: COST_ADJUSTMENT.SPECIAL_KIRYOKU,
              },
            ];

            adjustments.forEach(({ condition, value }) => {
              if (condition) targetcost += value;
            });

            //コスト減少の結果0を下回ったら0にする
            targetcost = Math.max(targetcost, 0);

            //コスト表示決定
            const formatCost = () => {
              if (targetcost === 0 && originalCost === "なし")
                return originalCost;

              const hasChanged =
                targetcost !== (parseInt(originalCost, 10) || 0) ||
                (targetcost === 0 && originalCost !== "なし") ||
                (targetcost !== 0 && originalCost === "なし");

              if (!hasChanged) return originalCost;

              const specialCases = ["闇斑", "車華火", "電磁剣"];
              const suffix = specialCases.includes(InfoRem) ? "～" : "";
              return `${targetcost}${suffix}(${originalCost})`;
            };

            elements.cost.value = formatCost();
          } else {
            //コスト変化の要素がないならそのまま値を入れとくね……
            elements.cost.value = originalCost;
          }
        }
        //記載ページ
        elements.page.value = result ? result[result_col.page] : "";

        //忍法効果記入ゾーン
        if (elements.effect && elements.effect.value !== "") {
          //忍法効果が既に記入されていたら、そのデータをローカルに保存
          chrome.storage.local.set(
            { [InfoRem]: elements.effect.value },
            function () {
              console.log(
                "値が保存されました：",
                InfoRem,
                ":",
                elements.effect.value
              );
            }
          );
        } else {
          //忍法効果が未記載の場合、保存データを確認して取ってくる
          chrome.storage.local.get(InfoRem, function (getNinpo) {
            const savedValue = getNinpo[InfoRem];
            if (savedValue) {
              elements.effect.value = savedValue;
              console.log(
                "保存された値を表示しました：",
                InfoRem,
                ":",
                savedValue
              );
            } else {
              console.log("保存された値がありません：", InfoRem);
            }
          });
        }
      } else {
        // このケースは querySelectorAll('[id$=".name"]') を使っているので基本的には発生しないはず
        console.error(`Target element not found for baseId: ${baseId}`);
      }

      //変更イベント着火(これを入れないと表面上変更されていないように見えちゃう)
      if (typeof updateUI === "function") {
        updateUI();
      }
    } // ループ終了

    //背景欄の自動入力
    fillBackgrounds(backgroundData);
  }

  //背景データ(background_data.json)を名前で引けるようにする
  //1つの背景は {"名称", "種別", "功績点", "参照", "取得可能流派"(省略可), "流派別功績点"(省略可)} の形
  function createBackgroundMap(backgroundData) {
    const map = new Map();
    if (!Array.isArray(backgroundData)) return map;
    for (const row of backgroundData) {
      if (!row || typeof row["名称"] !== "string") continue;
      map.set(row["名称"].replace(/\s/g, ""), row);
    }
    return map;
  }

  //名前から空白を除いて探し、見つからなければ括弧書き（「流派の血（鞍馬神流）」の鞍馬神流など）を外して探す
  function findBackground(backgroundMap, name) {
    const trimmed = name.replace(/\s/g, "");
    if (backgroundMap.has(trimmed)) return [trimmed, backgroundMap.get(trimmed)];
    const base = trimmed.replace(/[（(【].*?[）)】]/g, "");
    if (backgroundMap.has(base)) return [base, backgroundMap.get(base)];
    //「●●部」は好きな部活名を付ける背景なので、「部」で終わる名前はこれとして扱う(「色部」は上で一致する)
    //効果の保存名は部活ごとに分けるため、元の名前を返す
    if (base.endsWith("部") && backgroundMap.has("●●部")) return [base, backgroundMap.get("●●部")];
    return [trimmed, undefined];
  }

  //PCの流派を返す。names は [下位流派, 上位流派] の順(未記入のものは入れない)
  function getPcRyuha() {
    let sub = (document.getElementById("base.substyle")?.value || "").trim();
    if (sub === "特教委") sub = "特命臨時教職員派遣委員会";
    if (sub === "上位流派" || sub === "上位") sub = "";
    const upperSelect = document.getElementById("base.upperstyle");
    const upper = upperSelect?.selectedOptions?.[0]?.text?.trim() || "";
    const names = [];
    if (sub) names.push(sub);
    if (upper && !names.includes(upper)) names.push(upper);
    return { sub, upper, names };
  }

  //背景データの流派指定がPCに当てはまるか
  //「○○」はその流派と下位流派、「○○（下位流派を除く）」は上位流派そのもののPCだけ
  const EXCLUDE_SUB_SUFFIX = "（下位流派を除く）";
  function matchesRyuha(key, pc) {
    if (key.endsWith(EXCLUDE_SUB_SUFFIX)) {
      return !pc.sub && pc.upper === key.slice(0, -EXCLUDE_SUB_SUFFIX.length);
    }
    return pc.names.includes(key);
  }

  //背景欄に書かれている背景名の一覧(「以下、未使用」より前)
  function getPcBackgroundNames() {
    const names = [];
    for (const element of document.querySelectorAll('[id^="background."][id$=".name"]')) {
      const name = (element.value || "").trim();
      if (name === "以下、未使用") break;
      if (name) names.push(name);
    }
    return names;
  }

  //背景データの「特殊条件」を持っているか
  function hasSpecialCondition(row, condition) {
    return Array.isArray(row["特殊条件"]) && row["特殊条件"].includes(condition);
  }

  //流派別の功績点があればそれを、なければ通常の功績点を返す(下位流派の指定を上位流派より優先)
  //委員会の背景は、委員会の背景をN個持っていると必要功績点が N-1 点上がる
  function getBackgroundPoint(row, pc, backgroundNames) {
    let point = row["功績点"];
    const byRyuha = row["流派別功績点"];
    if (byRyuha && typeof byRyuha === "object") {
      const keys = Object.keys(byRyuha).filter((key) => matchesRyuha(key, pc));
      const subKey = keys.find((key) => key === pc.sub);
      if (subKey) point = byRyuha[subKey];
      else if (keys.length > 0) point = byRyuha[keys[0]];
    }
    if (hasSpecialCondition(row, "委員会") && /^\d+$/.test(String(point))) {
      const committeeCount = backgroundNames.filter((name) => name.includes("委員会")).length;
      point = String(Number(point) + Math.max(committeeCount - 1, 0));
    }
    return point;
  }

  //キャラシのレギュレーション欄から「現代」「退魔」「戦国」などを判定(未記入は現代編扱い)
  function getPcRegulation() {
    const text = document.getElementById("base.regulation")?.value || "";
    for (const keyword of ["退魔", "戦国", "平安"]) {
      if (text.includes(keyword)) return keyword;
    }
    return "現代";
  }

  //取得条件に合わない理由を返す(合っていれば空の配列)
  //knownSubRyuha は既存の下位流派名の一覧(独自流派の判定用)
  function getBackgroundRestrictionErrors(row, pc, regulation, backgroundNames, knownSubRyuha) {
    const errors = [];
    //惟神修得可能者：比良坂機関(下位流派含む)か、「加持祈祷」を持っていればOK
    if (
      hasSpecialCondition(row, "惟神修得可能者") &&
      pc.upper !== "比良坂機関" &&
      !backgroundNames.some((name) => name.replace(/\s/g, "") === "加持祈祷")
    ) {
      errors.push("比良坂機関の忍者か、「加持祈祷」を修得しているキャラクターしか取得できません。");
    }
    //独自流派：ハグレモノの下位流派として、既存のものではない流派名が書かれていればOK
    if (
      hasSpecialCondition(row, "独自流派") &&
      !(pc.upper === "ハグレモノ" && pc.sub && !knownSubRyuha.includes(pc.sub))
    ) {
      errors.push("独自流派(ハグレモノの下位流派)のキャラクターしか取得できません。");
    }
    const allowed = row["取得可能流派"];
    if (Array.isArray(allowed) && allowed.length > 0 && !allowed.some((key) => matchesRyuha(key, pc))) {
      errors.push(`${allowed.join("・")}の忍者しか取得できません。`);
    }
    const denied = row["取得不可流派"];
    if (Array.isArray(denied) && denied.some((key) => matchesRyuha(key, pc))) {
      errors.push(`${denied.join("・")}の忍者は取得できません。`);
    }
    const regulations = row["取得可能レギュレーション"];
    if (Array.isArray(regulations) && regulations.length > 0 && !regulations.includes(regulation)) {
      errors.push(`${regulations.map((r) => r + "編").join("・")}のキャラクターしか取得できません。`);
    }
    return errors;
  }

  //背景欄の自動入力
  //種別・功績点・参照ページはbackground_data.jsonから入れる。
  //効果は著作権に配慮して同梱せず、忍法効果と同じく「ユーザーが入力した分を保存して次回から入力」にする
  //取得できない流派でも入力はして、ガバチェックで警告する
  function fillBackgrounds(backgroundData) {
    const backgroundMap = createBackgroundMap(backgroundData);
    const pc = getPcRyuha();
    const backgroundNames = getPcBackgroundNames();

    //値を入れてchangeイベントを発火(ページ側の表示更新用)
    const setValue = (element, value) => {
      if (!element || value === undefined || value === null) return;
      element.value = String(value);
      element.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const backgroundNameElements = document.querySelectorAll(
      '[id^="background."][id$=".name"]'
    );

    for (const nameElement of backgroundNameElements) {
      const baseId = nameElement.id.replace(/\.name$/, "");
      const typeElement = document.getElementById(baseId + ".type");
      const pointElement = document.getElementById(baseId + ".point");
      const effectElement = document.getElementById(baseId + ".effect");
      const pageElement = document.getElementById(baseId + ".page");

      const name = nameElement.value || "";
      const effectValue = effectElement ? effectElement.value : "";
      //「以下、未使用」以降は処理しない(忍法欄と同じ)
      if (name.trim() === "以下、未使用" || effectValue.trim() === "以下、未使用") break;
      if (name.trim() === "") continue;

      const [lookupName, result] = findBackground(backgroundMap, name);

      //データにある背景だけ入力し、無い背景はユーザーの入力をそのまま残す
      if (result) {
        if (typeElement && [...typeElement.options].some((o) => o.value === result["種別"])) {
          setValue(typeElement, result["種別"]);
        }
        setValue(pointElement, getBackgroundPoint(result, pc, backgroundNames));
        setValue(pageElement, result["参照"]);
      } else {
        console.warn(`背景が見つかりませんでした: ${lookupName}`);
      }

      //背景効果記入ゾーン(忍法名と同じ名前の背景と混ざらないよう、保存名の頭に「背景:」を付ける)
      if (!effectElement) continue;
      const storageKey = "背景:" + lookupName;
      if (effectValue !== "") {
        chrome.storage.local.set({ [storageKey]: effectValue }, function () {
          console.log("値が保存されました：", storageKey, ":", effectValue);
        });
      } else {
        chrome.storage.local.get(storageKey, function (saved) {
          const savedValue = saved[storageKey];
          if (savedValue) {
            setValue(effectElement, savedValue);
            console.log("保存された値を表示しました：", storageKey, ":", savedValue);
          } else {
            console.log("保存された値がありません：", storageKey);
          }
        });
      }
    }
  }

  //ガバチェック用：取得条件(流派・レギュレーション)に合わない背景を探してメッセージを返す
  function checkBackgroundRestrictions(backgroundData, knownSubRyuha) {
    const backgroundMap = createBackgroundMap(backgroundData);
    const pc = getPcRyuha();
    const regulation = getPcRegulation();
    const backgroundNames = getPcBackgroundNames();
    let message = "";
    const backgroundNameElements = document.querySelectorAll(
      '[id^="background."][id$=".name"]'
    );
    for (const nameElement of backgroundNameElements) {
      const name = nameElement.value || "";
      if (name.trim() === "以下、未使用") break;
      if (name.trim() === "") continue;
      const [, result] = findBackground(backgroundMap, name);
      if (!result) continue;
      for (const error of getBackgroundRestrictionErrors(result, pc, regulation, backgroundNames, knownSubRyuha)) {
        message += `背景「${name.trim()}」は${error}\n`;
      }
    }
    return message;
  }

  //ガバチェック
  async function GabaCheckStart() {
    let Ryuha_data = null;
    Ryuha_data = await loadFile("Ryuha_data.json");

    //タイプが忍者ならチェック開始
    if (document.getElementById("base.race")?.value == RACE_NINJA) {
      let s = 0;
      let sp_name = "secret.specialEffect." + String(s);
      let GabaFlag = false;
      let ErrMsg = "以下の箇所でガバが発見されました。\n";
      let selectedCount;
      let RyuhaFlag = RYUHA_CODE.INVALID;
      let ZyoiRyuha = document.getElementById("base.upperstyle")?.value || "";
      let KaiRyuha = document.getElementById("base.substyle")?.value || "";

      //流派指定部分を埋めたりちょっと変えたり
      if (!KaiRyuha.trim()) {
        KaiRyuha = "上位流派";
      } else if (KaiRyuha === "特教委") {
        KaiRyuha = "特命臨時教職員派遣委員会";
      }

      const getCachedElements = (baseId) => ({
        targetSkill: document.getElementById(`${baseId}.targetSkill`),
      });

      //もうここで特技の一覧取っちゃうぜ
      let selectedTokugi = document.querySelectorAll(
        `.input.skillcol.selected.selected > [id^="skills.row"][id*=".name"]`
      );
      const textContents = Array.from(selectedTokugi).map(
        (selectedTokugi) => selectedTokugi.textContent.trim()
      ).filter(text => text !== "");

      //流派名で配列検索
      const result = Ryuha_data.find((row) => row[0] === KaiRyuha);

      //一覧にない下位流派(独自流派など)は、流派関連のチェックだけ省略して残りのチェックを続ける
      const isUnknownRyuha = !result;
      const unknownRyuhaNote = isUnknownRyuha
        ? `※下位流派「${KaiRyuha}」は一覧にないため、独自流派として流派関連のチェック(上位流派・得意分野・所属条件)を省略しました。\n`
        : "";

      if (result) {
        //流派に合わせて上位流派を変更
        if (result[5] && result[5] !== undefined) {
          triggerStyleChange(result[5]);
        }

        RyuhaFlag = zyoiRyuha_get();

        if (RyuhaFlag == RYUHA_CODE.INVALID) {
          console.log("予期しない値です：", ZyoiRyuha);
          GabaFlag = true;
          ErrMsg =
            ErrMsg + "上位流派が記入されていない、もしくは異常な値です。\n";
        }

        //上位流派が正しく記入されている場合のみ続行
        if (RyuhaFlag != RYUHA_CODE.INVALID) {
          selectedCount = document.querySelectorAll(
            `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name${RyuhaFlag}"]`
          ).length;

          //所属条件の判定
          if (result[1] == CONDITION.UPPER_STYLE) {
            //上位流派の場合
            if (selectedCount < 3) {
              GabaFlag = true;
              ErrMsg = ErrMsg + "得意分野の特技数が3つ以下です。\n";
            }
          } else {
            //下位流派
            if (selectedCount < 2) {
              GabaFlag = true;
              ErrMsg = ErrMsg + "得意分野の特技数が2つ以下です。\n";
            }
            switch (result[1]) {
              case CONDITION.NINPO_REQUIRED:
                //所属条件が忍法の場合
                let NinpoElement = document.querySelectorAll(
                  `[id^="ninpou."][id*=".name"]`
                );
                const ninpoList = Array.from(NinpoElement).map(
                  (NinpoElement) => NinpoElement.value
                );
                const NinpoMatch = ninpoList.some((element) =>
                  element.includes(result[2])
                );
                if (!NinpoMatch) {
                  GabaFlag = true;
                  ErrMsg =
                    ErrMsg +
                    "必要な忍法を修得していません。" +
                    result[2] +
                    "を修得してください。\n";
                }
                break;
              case CONDITION.SKILL_REQUIRED:
                //所属条件が特技の場合
                const JokenTokugi = result.slice(2, 5);
                const filteredArray = JokenTokugi.filter(Boolean);
                const hasMatch = textContents.some((element) =>
                  filteredArray.includes(element)
                );
                if (!hasMatch) {
                  GabaFlag = true;
                  ErrMsg =
                    ErrMsg +
                    "必要な特技を修得していません。下記の特技を取得してください。\n[" +
                    filteredArray +
                    "]\n";
                }
                if (KaiRyuha == "常夜") {
                  const sexValue = document.getElementById("base.sex")?.value || "";
                  if (!sexValue.includes("女")) {
                    GabaFlag = true;
                    ErrMsg = ErrMsg + "常夜は女性のみ所属できます。\n";
                  }
                }
                break;
              case CONDITION.SKILL_DOMAIN_REQUIRED:
                //所属条件が特技分野の場合
                if (
                  document.querySelectorAll(
                    `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name${result[2]}"]`
                  ).length < 1
                ) {
                  GabaFlag = true;
                  let TarinaiBunya;
                  switch (result[2]) {
                    case SKILL_CATEGORY.KIJUTSU:
                      TarinaiBunya = "器術";
                      break;
                    case SKILL_CATEGORY.TAIJUTSU:
                      TarinaiBunya = "体術";
                      break;
                    case SKILL_CATEGORY.NINJUTSU:
                      TarinaiBunya = "忍術";
                      break;
                    case SKILL_CATEGORY.BOJUTSU:
                      TarinaiBunya = "謀術";
                      break;
                    case SKILL_CATEGORY.SENJUTSU:
                      TarinaiBunya = "戦術";
                      break;
                    case SKILL_CATEGORY.YOJUTSU:
                      TarinaiBunya = "妖術";
                      break;
                  }
                  ErrMsg =
                    ErrMsg +
                    "特定の特技分野に特技がありません。" +
                    TarinaiBunya +
                    "分野から特技を修得してください。\n";
                }
                if (KaiRyuha == "外事N課") {
                  if (
                    document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name${result[3]}"]`
                    ).length < 1
                  ) {
                    GabaFlag = true;
                    ErrMsg =
                      ErrMsg +
                      "特定の特技分野に特技がありません。忍術分野から特技を修得してください。\n";
                  }
                }
                break;
              case CONDITION.SPECIAL_RACE_OR_RYUHA:
                //醜女衆および義経流
                if (KaiRyuha == "醜女衆") {
                  const sexValue = document.getElementById("base.sex")?.value || "";
                  if (!sexValue.includes("女")) {
                    GabaFlag = true;
                    ErrMsg = ErrMsg + "醜女衆は女性のみ所属できます。";
                  }
                } else if (KaiRyuha == "義経流") {
                  if (
                    document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name1"]`
                    ).length +
                    document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name4"]`
                    ).length <
                    1
                  ) {
                    GabaFlag = true;
                    ErrMsg =
                      ErrMsg +
                      "特定の特技分野に特技がありません。体術分野、もしくは戦術分野から特技を修得してください。";
                  }
                }else if(KaiRyuha == "白雲流"){
                  if (
                    (document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name1"]`
                    ).length <1)||
                    (document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name2"]`
                    ).length <
                    1)||
                    (document.querySelectorAll(
                      `.input.skillcol.selected.selected > [id^="skills.row"][id$=".name5"]`
                    ).length <
                    1)
                  ) {
                    GabaFlag = true;
                    ErrMsg =
                      ErrMsg +
                      "特定の特技分野に特技がありません。体術分野、忍術分野、妖術分野から一つずつ以上特技を修得してください。";
                  }
                }
                break;
            }
          }
        }
      } //流派関連のチェックここまで

      // 忍法の事前スキャン（「以下、未使用」による全スキップ判定）
      let stopNinpoCheckBaseId = null;
      let ninpouNameElementsForCheck = document.querySelectorAll(
        '[id^="ninpou."][id$=".name"]'
      );
      for (const targetElement of ninpouNameElementsForCheck) {
        const info = targetElement.value || targetElement.textContent;
        const baseId = targetElement.id.replace(/\.name$/, "");
        const effectElement = document.getElementById(`${baseId}.effect`);
        const effectValue = effectElement ? effectElement.value : "";
        if (info.trim() === "以下、未使用" || effectValue.trim() === "以下、未使用") {
           stopNinpoCheckBaseId = baseId;
           break;
        }
      }

      let skipRemainingOugiCheck = false;

      //奥義チェック
      while (document.getElementById(sp_name)) {
        if (skipRemainingOugiCheck) {
          s++;
          sp_name = "secret.specialEffect." + ("000" + s).slice(-3);
          continue;
        }
        // 要素の確認
        const skillElement = document.getElementById(sp_name + ".skill");
        const nameElement = document.getElementById(sp_name + ".name");
        const effectElement = document.getElementById(sp_name + ".effect");
        const explainElement = document.getElementById(sp_name + ".explain");

        if (skillElement) {
          const skillValue = skillElement.value;
          const nameValue = nameElement ? nameElement.value : "";
          const effectValue = effectElement ? effectElement.value : "";
          const explainValue = explainElement ? explainElement.value : "";

          if (nameValue.trim() === "以下、未使用" || effectValue.trim() === "以下、未使用" || explainValue.trim() === "以下、未使用") {
            skipRemainingOugiCheck = true;
            s++;
            sp_name = "secret.specialEffect." + ("000" + s).slice(-3);
            continue;
          }

          const isOnlyOneOugi = !document.getElementById("secret.specialEffect.001");
          const isAllEmpty = nameValue.trim() === "" && skillValue.trim() === "" && effectValue.trim() === "" && explainValue.trim() === "";

          const isSkipKeywords = nameValue.includes("非公開") || nameValue.includes("秘匿") || 
                                 nameValue.includes("未使用") || nameValue.includes("今回は使わない") || nameValue.includes("不使用");

          // 指定された条件でチェックをスキップ
          if ((isOnlyOneOugi && isAllEmpty) || isSkipKeywords) {
            // スキップ
          } else {
            const ogiMatch = textContents.some((element) =>
              skillValue.includes(element)
            );

            if (skillValue === "") {
              GabaFlag = true;
              ErrMsg +=
                String(s + 1) + "番目の奥義の指定特技が記入されていません。\n";
            } else if (!ogiMatch) {
              GabaFlag = true;
              ErrMsg +=
                String(s + 1) +
                "番目の奥義の指定特技として指定されている" +
                skillValue +
                "を修得していません。\n";
            }
          }
        }

        console.log("奥義チェックヨシ！：", sp_name);
        s++;
        sp_name = "secret.specialEffect." + ("000" + s).slice(-3);
      }
      console.log("奥義チェック終わり！");

      //忍法の特技チェック
      const ninpouTargetSkillElements = document.querySelectorAll(
        '[id^="ninpou."][id$=".targetSkill"]'
      );

      let skipRemainingNinpouCheck = false;
      for (const targetSkillElement of ninpouTargetSkillElements) {
        const baseId = targetSkillElement.id.replace(/\.targetSkill$/, ""); // IDから '.targetSkill' を除去
        const nameElement = document.getElementById(`${baseId}.name`); // 対応する .name 要素を取得

        if (baseId === stopNinpoCheckBaseId) {
          skipRemainingNinpouCheck = true;
        }
        if (skipRemainingNinpouCheck) continue;

        if (targetSkillElement) {
          const targetSkillValue = targetSkillElement.value;
          const nameValue = nameElement ? nameElement.value : "";
          if (
            targetSkillValue === "" ||
            targetSkillValue === "自由" ||
            targetSkillValue.includes("好きな")
          ) {
            GabaFlag = true;
            ErrMsg +=
              (nameValue || `忍法(${baseId})`) + // .name 要素があればその値、なければIDで表示
              "の指定特技がありません。\n";
          }
        }
        console.log("忍法チェックヨシ！：", baseId);
      }
      console.log("忍法チェック終わり！");

      //背景の取得条件チェック
      const backgroundData = await loadFile("background_data.json");
      const knownSubRyuha = Array.isArray(Ryuha_data) ? Ryuha_data.map((row) => row[0]) : [];
      const backgroundErrMsg = checkBackgroundRestrictions(backgroundData, knownSubRyuha);
      if (backgroundErrMsg) {
        GabaFlag = true;
        ErrMsg += backgroundErrMsg;
      }

      //結果発表～！
      if (GabaFlag) {
        alert(ErrMsg + unknownRyuhaNote);
      } else {
        alert("特に問題はないようです。\n" + unknownRyuhaNote);
      }
    }
  }

  //ファイル読み込み
  async function loadFile(fileName) {
    try {
      const response = await fetch(chrome.runtime.getURL(fileName));
      if (!response.ok) {
        throw new Error(
          `HTTP error status: ${response.status} ${response.statusText}`
        );
      }
      return await response.json();
    } catch (error) {
      console.error(`Error loading file (${fileName}):`, error);
      return null;
    }
  }

  //上位流派変更イベント発火
  function triggerStyleChange(newValue) {
    const upperstyleElement = document.getElementById("base.upperstyle");
    if (upperstyleElement) {
      // 値を設定
      upperstyleElement.value = newValue;

      // changeイベントを発火
      const event = new Event("change", {
        bubbles: true,
        cancelable: true,
      });
      upperstyleElement.dispatchEvent(event);
    }
  }

  //キャラシ変更忍法を所持しているか確認するための汎用的な関数
  function createFlagList(ninpoList, changeList) {
    return ninpoList.map((item) =>
      changeList.some((subStr) => item.includes(subStr))
    );
  }

  //特技分野リスト返却用関数
  function getSkillList(targetSkill) {
    if (CONST_SKILLS.KIJUTSU.includes(targetSkill)) {
      return "好きな器術";
    } else if (CONST_SKILLS.TAIJUTSU.includes(targetSkill)) {
      return "好きな体術";
    } else if (CONST_SKILLS.NINJUTSU.includes(targetSkill)) {
      return "好きな忍術";
    } else if (CONST_SKILLS.BOJUTSU.includes(targetSkill)) {
      return "好きな謀術";
    } else if (CONST_SKILLS.SENJUTSU.includes(targetSkill)) {
      return "好きな戦術";
    } else if (CONST_SKILLS.YOJUTSU.includes(targetSkill)) {
      return "好きな妖術";
    } else {
      return null; // 該当するリストがない場合
    }
  }

  function zyoiRyuha_get() {
    let upperStyleValue = document.getElementById("base.upperstyle")?.value || "";

    switch (upperStyleValue) {
      case "a":
      case "af":
        return RYUHA_CODE.HASHA;
      case "ab":
        return RYUHA_CODE.KURAMA;
      case "bc":
        return RYUHA_CODE.HAGURE;
      case "cd":
        return RYUHA_CODE.HIRASAKA;
      case "de":
        return RYUHA_CODE.OTOGI;
      case "e":
        return RYUHA_CODE.ONI;
      default:
        return RYUHA_CODE.INVALID;
    }
  }

  //要素取得用の汎用関数
  function getElementsByPrefix(prefix, suffix) {
    return document.querySelectorAll(`[id^="${prefix}"][id*="${suffix}"]`);
  }

  document.addEventListener("DOMContentLoaded", searchArrayAndOutput);

})();
