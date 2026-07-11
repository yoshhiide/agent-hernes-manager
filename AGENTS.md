# agent-harness-manager

- 利用者向け文書と UI は日本語で記述する。コマンドは `mise run <task>` を入口とし、JavaScript を変更した場合は `mise run check` を実行する。
- UI で左端だけのアクセントバー（`border-left`）を状態表示に使わない。

## ハーネスを追加する場合

- 初期カタログは空である。実ハーネスを追加する前に [README.md](README.md) の「ハーネスを取り込んで導入する」と `docs/import-policy.md` を確認する。
- `imports/` はレビュー原本だけを置く。絶対パス、シークレット、利用者固有設定を正式ツリーやカタログへ記録しない。取り込み元は `--repository` に可搬な URL または識別子を指定する。
- 外部由来の guidance、skill、MCP、subagent は plugin の直接依存に含める。plugin を通常の導入単位、kit を複数 plugin の選択単位とする。
- manifest には由来、互換性、必要能力、依存関係、導入スコープを登録する。外部由来は `install.scopes: [user, project]` を満たし、命名プレフィックスと可搬性検査を通過してから正式化する。
- 導入後の使い方を `AGENTS.md` に案内する必要がある場合は、manifest の `agentsMdRecommendations` を使う。導入先の `AGENTS.md` は自動変更しない。
