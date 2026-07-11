# AGENTS.md 利用導線の推奨追記

plugin、skill、subagent、MCP の導入後に、どの入口をどの場面で呼び出すかを導入先の `AGENTS.md` に案内した方がよい場合がある。各コンポーネントの manifest では、任意の `agentsMdRecommendations` でその追記案を管理する。

このメタデータは **表示とコピーのための案内** である。導入計画は `AGENTS.md` へ自動追記しない。利用者は Agent Harness Manager に表示された追記案を確認し、既存の `AGENTS.md` の文脈に合わせて採用、編集、または見送る。

Agent Harness Manager は表示・コピー時に本文を次の範囲コメントで囲む。`<harness-id>` には、その推奨追記を登録したコンポーネントの stable ID を使う。複数コンポーネントで同一本文を登録して集約した場合は、先に登録された stable ID を使い、登録元一覧も併記する。manifest の `content` 自体にこの囲いを書いてはならない。

```markdown
<!-- >>> <harness-id>:codex-guide >>> -->

本文

<!-- <<< <harness-id>:codex-guide <<< -->
```

## Manifest 契約

`agentsMdRecommendations` は 0 件以上の推奨追記を持つ配列である。各推奨は、次の値を必須とする。

| 項目 | 内容 |
| --- | --- |
| `id` | コンポーネント内で一意な kebab-case の識別子。 |
| `title` | GUI に表示する短い見出し。 |
| `useWhen` | このハーネスを使う場面。 |
| `entrypoints` | 利用者が呼び出す skill、subagent、MCP、または plugin。`kind`、`id`、任意の `label` を持つ。 |
| `content` | `AGENTS.md` へコピーできる Markdown。 |

```yaml
agentsMdRecommendations:
  - id: service-intro-video
    title: サービス紹介・操作説明動画
    useWhen: サービス紹介、オンボーディング、機能デモの動画を作成または更新するとき。
    entrypoints:
      - kind: skill
        id: workflow-service-intro-video
        label: $workflow-service-intro-video
    content: |-
      ## サービス紹介・操作説明動画
      サービス紹介、操作説明、オンボーディング、機能デモ動画を作成・更新する場合は、`$workflow-service-intro-video` skill を使用する。
```

`content` は対象コンポーネントが存在しない環境を前提にしてはならず、絶対パス、利用者固有の情報、シークレットを含めない。入口はコンポーネント自身、または manifest の依存グラフに含まれるコンポーネントだけを参照できる。これにより plugin の推奨内容が、導入されない skill や subagent を案内することを防ぐ。

## GUI の扱い

Agent Harness Manager は構成詳細と導入計画・完了画面で推奨追記を表示する。plugin を選んだ場合は、その plugin と依存解決されたコンポーネントの推奨を集約し、同一の Markdown は一度だけ表示する。

各カードには使用場面、入口、コピー可能な Markdown を示す。推奨追記が登録されていない場合は、`AGENTS.md` に自動・手動で追記すべき内容がこのカタログには登録されていないことを明示する。
