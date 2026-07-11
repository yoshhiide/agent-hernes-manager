# agent-harness-manager

Codex ハーネスの取り込み、検証、導入計画、ローカル管理 UI を提供する管理基盤です。初期状態では実際の guidance、skill、MCP、subagent、plugin、kit、AGENTS テンプレート、取り込み原本を含みません。

## ローカル管理 UI

空のカタログでは、未登録であること、次にハーネスを追加すること、導入先と変更計画を順に確認することが分かる状態で表示します。

![空のカタログを表示した Agent Harness Manager](docs/assets/empty-catalog-ui.png)

## ディレクトリ構造

```text
agent-harness-manager/
├── AGENTS.md                         # 管理基盤を運用・拡張するための最小ルール
├── catalog/                          # 横断カタログの唯一の正（初期状態は空）
│   ├── harnesses.yaml                 # 配布セット・Kit の索引
│   ├── sources.yaml                   # 取り込み元、ライセンス、信頼状態
│   ├── compatibility.yaml             # 互換性の横断定義
│   ├── naming.yaml                    # 種別ごとの命名プレフィックス
│   └── model-profiles.yaml            # subagent のモデル／Effort プロファイル
├── guidance/                          # AGENTS テンプレート（初期状態は未配置）
│   ├── user/<id>/AGENTS.user.md
│   ├── project/<id>/AGENTS.project.md
│   └── scoped/<id>/AGENTS.scoped.md
├── skills/                            # skill（初期状態は未配置）
│   ├── codex/<skill-id>/
│   ├── shared/<skill-id>/
│   └── external/<source-id>/<skill-id>/
├── mcps/<mcp-id>/                     # MCP 定義・設定例・導入手順
├── subagents/<subagent-id>/           # role.md、codex-agent.toml、manifest
├── plugins/<plugin-id>/               # 公式 plugin と harness.yaml
├── kits/<kit-id>/                     # 複数 plugin をまとめる選択単位
├── imports/<source-id>/               # 原本、棚卸し、正規化・レビュー記録
├── schemas/                           # manifest、source、lock の JSON Schema
├── templates/                         # 各種 manifest の雛形
├── tools/
│   ├── cli/                           # import、validate、harness など
│   ├── core/                          # 解決、導入計画、lock の共有ロジック
│   └── gui/                           # ローカル管理 UI
├── docs/                              # 運用、取り込み、導入の説明
├── tasks/                             # 管理基盤自身の作業記録
└── .agents/plugins/marketplace.json   # ローカル plugin marketplace（初期状態は空）
```

`guidance/` には通常の `AGENTS.md` を置かず、導入時に名前を変える `AGENTS.user.md`、`AGENTS.project.md`、`AGENTS.scoped.md` を使います。

## ハーネスを取り込んで導入する

取り込みから正式導入までは、意図的に二段階です。`import` は原本の保全と可搬性検査だけを行い、正式ツリーへの昇格や導入先への書き込みは行いません。

1. まず dry-run で棚卸しします。`--from` はローカルの調査元を指定するだけで、カタログには保存されません。`--repository` は Git URL または識別子を指定し、絶対パスは使えません。

   ```bash
   mise run import -- --source <source-id> --from <source-directory> --ref <commit-or-tag> --license <license> --repository <repository-url-or-id>
   ```

2. 内容を確認して原本をレビュー資料として保存します。

   ```bash
   mise run import -- --source <source-id> --from <source-directory> --ref <commit-or-tag> --license <license> --repository <repository-url-or-id> --apply
   mise run import-validate -- --source <source-id>
   ```

   `imports/<source-id>/review.yaml` に blocker が残る間は、正式コンポーネントへ昇格できません。絶対パス、シークレット、利用者・プロジェクト双方に通用しないスコープ、命名違反を解消します。

3. 承認後、原本を参照しながら正式ツリーへ配置します。外部由来の guidance、skill、MCP、subagent は必ず一つ以上の plugin の直接依存にし、通常の導入起点を plugin にします。複数 plugin をまとめて選ばせる場合だけ kit を作ります。使用場面を導入先の `AGENTS.md` に案内したい場合は、manifest の `agentsMdRecommendations` に登録します。

4. manifest、由来、互換性、必要能力、依存関係、`install.scopes: [user, project]`、plugin の公式 `.codex-plugin/plugin.json` を確認し、`catalog/harnesses.yaml` に配布セットを登録します。その後に検証します。

   ```bash
   mise run check
   mise run harness -- list
   ```

5. 導入先を変更する前に計画を確認してから適用します。通常は plugin を選択し、既存ファイルの競合は GUI で「保持」「置き換え」「マージ候補」を明示的に選びます。

   ```bash
   mise run harness -- plan --scope project --target <target-directory> --select <plugin-id>
   mise run harness -- apply --scope project --target <target-directory> --select <plugin-id>
   ```

詳しい規約は [取り込み規約](docs/import-policy.md)、[コンポーネント規約](docs/component-policy.md)、[導入モデル](docs/installation-model.md) を参照してください。

## 実行方法

```bash
mise trust
mise install
mise run install
mise run check
```

```bash
# ローカル管理 UI を起動し、既定ブラウザで開く
mise run gui

# ブラウザを開かずにローカル管理 UI を起動する
mise run gui-server
```
