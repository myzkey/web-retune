# WebRetune

Webサイトの要素を選んで、幅・高さ・余白・表示順を調整するChrome拡張です。設定は端末の `chrome.storage.local` に保存します。

## Chromeで試す

1. `bun install --frozen-lockfile` → `bun run build` を実行（この作業環境では `dist/` をビルド済み）。
2. Chromeで `chrome://extensions` を開き、「デベロッパーモード」を有効化。
3. 「パッケージ化されていない拡張機能を読み込む」で、このプロジェクトの **`dist` フォルダ**を選択。
4. 通常のWebページを開いて、拡張アイコン →「レイアウトを編集」。
5. 対象をクリックし、枠の右・下のハンドルをドラッグするか、数値を入力して適用。

再読み込み・再訪問時も復元するサイトは、ポップアップの「再訪問時の自動適用を許可」を押してください。許可しなくても編集と保存はでき、次回は「レイアウトを編集」で保存内容を適用できます。拡張のインストールだけで全サイトへのアクセスを要求しません。

## サンプルページ

`bun run demo` で http://127.0.0.1:4173/news を開けます。左のサイドバー、中央配置の本文、親max-width、ボックスモデル、Flex並び順、DOM再生成、SPA遷移、対応外レイアウトを用意しています。サンプルページ自体は外部へ通信しません。

## 操作

- クリックで要素を選択。「親を選択」「子を選択」で階層を移動。
- **横幅・高さ**: ドラッグまたは数値入力。画面上の外寸を使い、content-boxのpadding/borderを補正。
- **幅制限**: 対象・祖先の変更候補を表示し、チェックして承認した後に実測検証。単純なmax-width解除を全要素に適用することはありません。
- **余白**: 内側・外側、上下左右のスライダーまたは数値。
- **非表示**: DOMを削除せず、専用CSSで非表示。「保存済み」から解除・復元。
- **Flex並び順**: 同じ親の単純な横Flexで、⠿ハンドルのドラッグまたは「前へ」「後ろへ」。CSS orderだけを変更するため、Tab・読み上げ順は変わりません。フォームや操作要素を含むグループは対象外。
- **保存範囲**: ページ（既定）・パス配下・サイト全体。同じoriginでも別ポートは別扱い。query/hashは区別しません。
- **Undo/Redo**: ボタンまたは `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z`。同一編集セッションで最大50操作。別タブの更新・ページ遷移・サイト停止で履歴を破棄し、古い状態による上書きを防ぎます。
- **Esc**: ドラッグ中はキャンセル、選択中は解除、未選択なら編集終了。
- **完了**: 編集UIのみを閉じ、保存した変更は継続。
- **パネル**: ⇄で左右を移動、−で折り畳み。
- **保存済み**: 個別の有効/無効、解除、対象の再選択、ページのリセット。制約変更や並び順はグループ単位で解除。
- **管理画面**: 全サイトの変更一覧、サイト停止、ルールの有効/無効・解除・範囲変更。

## 対応範囲と制限

デスクトップChrome 120以降の通常http(s)ページを対象とします。Block/inline-blockと、単純な横方向・折り返しなしFlexが初期版の範囲です。

- Grid、absolute/fixed、table、inlineテキスト単体、変形・縦書き、iframe内部、Shadow DOM内部、Canvasは汎用編集の対象外。
- Chrome内部ページ、Web Store、別拡張の画面は編集できません。
- 一意に特定できない要素は保存せず、親要素の選択を案内。保存後に対象が複数一致した場合や親の構造が変わった場合は再適用を停止。
- 元サイトのinline `!important` やCSSの強い優先順位、複雑な最小幅制約などで変更が実寸に反映されない場合は、保存せず元の状態へ戻します。全サイトでの動作は保証しません。
- レイアウト破綻の検出は寸法・横スクロール・高さ方向のはみ出し等の範囲です。全ての視覚的変化を判定するものではありません。
- 自動適用は描画後になる場合があり、点滅が発生することがあります。SPAのpushState/replaceStateは表示中に800ms間隔でURLのみ確認し、DOM全体はポーリングしません。
- Chromeのサイト権限はホスト単位で別ポートにも及びます。変更の適用範囲は拡張内でorigin（スキーム・ホスト・ポート）を照合。
- 保存形式はv1。未知のバージョンや不正データを検出した場合はデータを上書きせず停止します。
- 設定共有、Gridの列調整、異なる親への移動、クラウド同期は後続フェーズ。ストア提出・公開は未実施です。

## プライバシーと権限

実行時の外部依存・外部通信・解析・アカウントはありません。保存するのはorigin/path、必要最低限の一意セレクターと親の構造、許可されたレイアウト宣言、更新日時・リビジョン、サイトの有効状態です。本文、入力値、フォームデータ、HTML全体、Cookie、ページのlocalStorageや認証トークンを収集・保存しません。保存したパスやセレクターにも情報が含まれうるため、共有機能は初期版にありません。

- `activeTab`: 拡張アイコンを押したタブで一時的に編集。
- `scripting`: 編集スクリプトの注入と、許可済みホストでの自動適用登録。
- `storage`: ローカル保存。
- 任意のhttp(s)ホスト権限: ユーザーが自動適用を選んだホストだけ要求。取り消し時は登録スクリプトと適用を解除。

元サイトのinline styleを書き換えず、専用のconstructable stylesheetと一時マーカーだけを管理します。解除後に元サイトが持つ現在のスタイルを復元できます。

## 開発・検証

依存管理とスクリプト実行にはBunを使い、`bun.lock`でバージョンを固定します。ユニットテストは `bun test`、E2EはPlaywrightで実行します。

```sh
bun install --frozen-lockfile
bunx --bun playwright install chromium
bun run check
bun run package
```

Bun 1.4.5以降、TypeScript、esbuild、Bun標準テストランナー、Playwrightを使用。出力にReact等のUIフレームワークは含めず、Shadow DOM内の独立UIをTypeScript/DOMで実装しています。実行時依存はありません。

E2Eでは隔離した一時プロファイルで拡張を実際に読み込みます。テスト用コピーに限って `http://127.0.0.1/*` のホスト権限を付け、自動適用を検証します。配布用 `dist/manifest.json` のホスト権限は任意のままです。`HEADLESS=1 bun run test:e2e` も現行Playwright Chromiumで実行可能です。

仕様: [原仕様書](docs/layout-customizer-spec.md)、[実装計画](docs/implementation-plan.md)、[受け入れ検証](docs/acceptance.md)。

参照したChrome公式資料: [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)、[Scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting)、[Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions)。
