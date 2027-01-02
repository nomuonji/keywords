# Firestore 障害時の公開済み SEO 記録

Firestore が利用できない間は、既存の MY-46 Page に pending の
`my46-reconciliation-v1` または `my46-technical-verification-v1` を保存する。
この補助コマンドのファイルは持ち運び用の一時コピーであり、Page と Sites Operator
が正本になる。記事本文や認証情報を保存しない。技術修正は affected 全件を一組にする。

## 記録

入力は既存の Page と同じ JSON オブジェクト、またはその配列。PR の head、
merge、元 blob、公開本文 SHA、対応する採点値、デプロイ証拠を記録する。
まだ確認できない事実は推測せず、元の証拠に未確認と明記する。
保存前に URL に認証情報やクエリがないことを確認する。

    node scripts/seo-firestore-stash.mjs capture pending.json /private/seo-stash
    node scripts/seo-firestore-stash.mjs list /private/seo-stash
    node scripts/seo-firestore-stash.mjs export /private/seo-stash/<digest>.json

同じ内容は同じファイルになる。書き込みは一時ファイルの同期後に原子的に公開し、
読込時に内容の SHA-256 を確認する。出力 JSON を既存 Page に追加して読戻す。
秘密情報の検査は補助的なものなので、入力にトークンや鍵を入れない。

## 復旧後

1. Page の superseded な technical-pending は重複処理しない。同じ Task または
   PR を共有する記事は一組にまとめる。既存の拒否や checkpoint は再作成しない。
2. Sites Operator の正規 API で対象 site/repo の全 status を検索し、個別 Task を
   読戻す。可能な場合はこの読取専用コマンドを使える。サイト一覧は
   `[{"siteId":"...","repo":"owner/repo"}]` の JSON 配列。

       npx tsx scripts/seo-firestore-stash-snapshot.ts sites.json > snapshot.tmp && mv snapshot.tmp snapshot.json

   CLI は既存の siteId 等価クエリを1サイト1回だけ実行し、全7状態を同じ
   観測から取得する（従来は同じサイトの確認と状態別クエリを7回ずつ実行）。
   状態別100件未満・全体700件未満の上限、所有・拒否・履歴の情報は維持する。
   状態不明、重複、異なる所有者、上限到達、異常な応答は完全な検索と扱わない。
   429・結果不明時は再送せず、次の機会まで待つ。
3. GitHub の元 PR の merge と main、対象レコードの同版証拠、後続表示修正 PR、
   Cloudflare 本番 commit と成功状態、各 URL の canonical・indexable・全文 SHA を
   再確認する。共有 JSON はファイル全体の blob と対象レコードを区別する。
   元の採点値を異なる本文 SHA に移さない。技術修正では元 blob と表表示を全件確認する。
4. 確認結果を proofs.json にまとめ、提案を生成する。

       node scripts/seo-firestore-stash.mjs plan <stash.json> snapshot.json proofs.json

   proofs.json は配列。各要素に repository、pr、url、siteId、prMerged、
   mainContainsMerge、productionCommit、productionStatus、canonical、indexable、
   sourceMatches、sourceBlob、fullSha を入れる。記事記録には originalSourceBlob、
   scoreFullSha、valueRisk、claimRisk も必要。表示修正には renderingMerged、
   renderingPr、renderingMerge を、技術修正には technicalFilesVerified と必要に応じ
   tableVerified を付ける。実測した証拠だけを入れる。
   既存の事後検証 Task を結び付ける場合は、証拠と Task の履歴を照合したうえで
   verifiedTaskId と verifiedTaskRevision を指定する。新規提案には現行契約の
   許可を確認して contractAllowsPostPublicationVerification を true にする。
5. plan は候補の整理だけを行う。実際の作成・claim・revision 指定更新は Sites Operator
   の正規 API で行う。別担当の claim、拒否、競合、異なる対象は変更しない。
   過去の claim や Git checkpoint を復元したことにしない。新規作成は既存 Task がなく、
   現行契約が事後検証を許す場合のみ行う。更新結果が不明なら再送前に正規 API で読戻す。
6. completed / verified と対象・commit・revision を読戻してから、対応する Page
   記録に正式な revision を追記する。保留理由も Page に残す。
   スコアや記録件数だけで全サイトの品質問題が解消したとは判定しない。

plan はネットワーク検証や書き込みを実行しない。proofs の真偽は入力者が確認する。
既存 Task の確定には最新の正規 API 読戻しが必要になる。

## 現行公開本文の正式観測を優先する（旧 Task の復元とは別）

旧 Page の本文 SHA / Clef 点数をそのまま公式 digest に書き戻さない。現在の
品質判断のため、正式 grade が未確認の旧 stash URL はサイトごとに既存 Sites
Operator の `seo_editorial_recheck_hints_save` へ渡せる。
`siteId`・`repository`・`origin` は現行の active registry と一致させ、
`targets` は最大64件の `{url, expectedBodySha?}`。同じ canonical URL を
重複投入しない。旧 SHA は本文照合にのみ使い、old score を渡さない。

これは既存の daily editorial allocation の選択順だけを変える。既存の
Task/hold/refusal、正規 sitemap、current rendered text、無料 native 予算、同版 receipt
再利用、digest CAS を省略しない。正式な current body の観測と同版照合ができた
hint だけ同じ CAS で除去する。別本文・取得失敗・同版未確認は保留し、
hint のために繰り返し即時再採点しない。既存の日次 run は、既に取得した
digest・完全 sitemap から hint の pending/due 件数だけを同じ portfolio receipt に残す。
次回の日次ではその件数に基づき既存の bonus cohort を優先できるが、元の
rotation・最大2 scope/200 docs・最初の site の通常機会は維持する。件数は
前回の観測であり正式 Clef 合格数や live queue ではない。正式 Clef 不合格なら通常の改稿に進み、
正式合格なら旧 PR を作り直さない。公開済みの旧 delivery 記録の検証は上記の
reconciliation と別の完了条件である。

## テスト

    node --test scripts/seo-firestore-stash.test.mjs
