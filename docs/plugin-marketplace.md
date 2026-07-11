# Plugin とローカル marketplace

plugin は、skill、MCP、hook、connector 設定を公式の一つの配布単位にまとめる方法です。単体の guidance や kit を直接導入する場合とは異なり、Codex の plugin marketplace から導入・有効化します。

このリポジトリの marketplace は `.agents/plugins/marketplace.json` です。利用する前にリポジトリを marketplace として Codex へ追加し、デスクトップアプリを再起動して plugin を導入します。

```bash
codex plugin marketplace add /絶対パス/agent-harness-manager
```

plugin を変更した場合は、plugin のキャッシュを更新して再導入します。plugin の manifest、skill、MCP、hook を変えるときは、必ず `mise run plugin-validate` と `mise run check` を実行します。

直接 kit を導入する場合は `mise run harness -- plan ...` で対象プロジェクトに対するファイル変更計画を確認してから適用します。plugin の導入状態は Codex が管理し、kit の導入状態は対象プロジェクトの `.agent-harness.lock.json` が管理します。
