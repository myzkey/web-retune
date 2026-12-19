# 表示言語と翻訳

対応言語は日本語（ja）と英語（en）。初期値はenで、ChromeのUI言語にかかわらず英語を表示する。autoを明示的に選んだ場合のみ各画面のChrome UI言語を利用し、未対応言語は英語へフォールバックする。未保存・不正値・設定削除時もenへ戻り、既存のja/en/autoの明示的な選択は保持する。ユーザーがポップアップまたは管理画面で表示言語を指定できる。

## 辞書と実行時

- `public/_locales/{en,ja}/messages.json`: Chrome標準形式の唯一の翻訳ソース。拡張の説明と表示名にも同じ辞書を使用する。
- `src/i18n/index.ts`: キーの型、ロケール判定、文単位の `$1`〜`$9` 置換、静的HTMLとARIA属性の適用、言語選択の保存・通知。
- `default_locale: en` と `__MSG_extensionName__` / `__MSG_extensionDescription__` をmanifestに出力する。
- 文言はビルド時にバンドルし、実行時の翻訳取得や外部送信をしない。標準のlocaleファイルもdist/ZIPへコピーする。
- CSSプロパティ名・要素のセレクター・URLなどのデータは翻訳しない。対象Webページの本文・属性には言語変更を反映せず、編集UI自身のlangだけを変更する。

## 状態とエラー

`uiLanguage`（auto/ja/en）はchrome.storage.localの独立キーで、layoutStateのスキーマやrevisionを変えない。言語変更は開いている画面へ通知し、保存済みルール・選択要素・Undo/Redo履歴を保持する。未確定操作は取り消し、承認前の制約変更を誤って確定させない。

適用ステータスは「applied」などの安定キーで判定し、翻訳された文字列を内部ロジックに使わない。バックグラウンドからの既知のエラーはLocalizedErrorのキーと置換値を送り、RPC受信側でその画面の言語に翻訳する。Chrome自身のエラー文や権限ダイアログはChromeの管理下にある。

## 言語の追加

1. `public/_locales/en/messages.json` を新しいChrome対応localeのフォルダへコピーし、全messageを翻訳する。
2. `src/i18n/index.ts` に辞書をimportし、Locale/LanguagePreference、catalogs、resolveLocale、入力検証、言語メニューを追加する。未対応言語の既定は英語を保つ。
3. 変数の数・意味を変えず、語順を含めて文全体を翻訳する。任意HTMLは使用せず、UIへの出力はtextContent/属性で行う。
4. 辞書のキー・プレースホルダー整合性テストに新言語を加え、実画面で長いラベル、折り返し、ARIA、確認・エラーの表示を確認する。
5. 型チェックとテストを通して再ビルドする。RTL言語のUI対応は現時点では未実装で、辞書追加だけで対応済みとはしない。

## 検証

`tests/unit/i18n.test.ts` で辞書のキー・空欄・プレースホルダー、地域付き日本語、英語フォールバック、非再帰的な置換、異なる言語のエラー受信、HTMLマーカーとソース文言の抽出を確認する。

`tests/e2e/localization.spec.ts` で英語のポップアップ・編集・管理、寸法入力と保存、ARIA、エラー、画面間の言語同期、リロード後の維持、保存ルールと履歴の保持、Chrome言語の自動判定とnative localeを確認する。
