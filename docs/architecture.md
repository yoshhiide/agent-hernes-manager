# ハーネスカタログのアーキテクチャ

## 目標

再利用可能な Codex ハーネスを一つのリポジトリで管理し、由来と依存関係を確認したうえで、選択・レビューしたセットを利用者スコープまたは導入先プロジェクトへ、変更内容を隠さずに導入します。

## コンポーネントモデル

| コンポーネント | 責務 | 配布形式 | 主な導入先 |
| --- | --- | --- | --- |
| Guidance | 持続的な振る舞い・リポジトリ指針 | 名前付き導入テンプレート | `~/.codex/AGENTS.md`、`<repo>/AGENTS.md` |
| Skill | 再利用ワークフローと補助資産 | skill フォルダ | `$HOME/.agents/skills/`、`.agents/skills/` |
| MCP | 外部ツール・サービスへの接続定義 | 単独定義または plugin の `.mcp.json` | Codex/plugin 設定 |
| Subagent | 専門ロールと委譲契約 | ロール定義と設定 | Codex subagent 設定 |
| Plugin | skill、MCP、hook、app の公式パッケージ | `.codex-plugin/plugin.json` | Codex plugin marketplace |
| Kit | 上記コンポーネントと補助ファイルの選択セット | カタログ専用 manifest | 利用者／プロジェクト導入計画 |

## リポジトリ境界

```text
imports/  ── レビュー／正規化 ──>  配布可能なコンポーネントツリー
                                             │
                                             ▼
                                      catalog/harnesses.yaml
                                             │
                                             ▼
                                  CLI とローカル管理 UI
                                             │
                          プレビュー＋明示的な判断＋lock ファイル
                                             ▼
                              利用者ディレクトリまたは導入先プロジェクト
```

`imports/` はコンポーネントの由来を証跡として保管します。配布可能なコンポーネントツリーにはレビュー済みのものだけを置きます。`catalog/` は依存関係グラフの唯一の正であり、UI とインストーラーは関係を重複定義せず、ここを読み取ります。

## 導入モデル

導入要求は kit または単独コンポーネントを、不変の導入計画に解決します。

1. 導入スコープを利用者またはプロジェクトから選択する。
2. 依存関係と互換性要件を解決する。
3. 導入先の既存ファイルと管理状態を検出する。
4. コピー、リネーム、マージ候補、競合、設定パッチ、操作なしの各予定操作を示す。
5. 選択された競合のない操作だけを適用する。
6. プロジェクトスコープでは `.agent-harness.lock.json` を、利用者スコープでは本リポジトリ外の状態ファイルを書き込む。

lock には、ソースコンポーネント ID、バージョン、内容ハッシュ、導入先パス、置換対応、利用者による変更を記録します。これは状態記録であり、新しい設定の正ではありません。

## Manifest の方針

JSON Schema で検証する YAML manifest から始めます。配布可能なすべてのコンポーネントで次の項目を共有し、種別固有の項目はそれぞれのコンポーネント schema に残します。

```yaml
id: example-harness
kind: skill
version: 1.0.0
description: 提供内容と使用タイミング。
provenance:
  sourceId: example-project
  sourceRef: abc1234
  license: MIT
compatibility:
  codex: ">=1.0.0"
  platforms: [darwin, linux]
dependencies: []
capabilities: [filesystem-read]
install:
  scopes: [project]
```

guidance テンプレートでは `install.rename` を必須とします。plugin ではカタログ manifest が公式 plugin manifest を参照し、置き換えません。
