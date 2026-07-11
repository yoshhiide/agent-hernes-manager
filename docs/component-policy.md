# コンポーネント規約

各配布可能コンポーネントは、そのディレクトリの manifest によって識別します。manifest は `id`、種別、SemVer、説明、由来、互換性、依存関係、必要能力、導入スコープを必須とします。

`id` はリポジトリ全体で一意な kebab-case とし、配置ディレクトリ名と一致させます。加えて種別ごとの許可プレフィックスを使用します。許可するプレフィックスは `catalog/naming.yaml` を唯一の正とし、たとえば skill は `workflow-`、`tool-`、`integration-`、subagent は `task-`、`review-`、`research-`、plugin は `bundle-`、`workflow-` のように、目的やグループが名前から分かるものを使います。

導入先のパスは相対パスだけを使い、絶対パス、親ディレクトリ参照、シークレットを含めません。外部から取り込む候補は、`install.scopes: [user, project]` を明示し、利用者スコープとプロジェクトスコープの両方で通用することを検査します。検査に blocker が残る候補は `imports/` にのみ保持し、正式ツリーへ昇格できません。

guidance は明示したリネーム対応が必須です。plugin はカタログ manifest から公式の `.codex-plugin/plugin.json` を参照します。MCP と hook は必要能力を明記し、導入前の計画で見えるようにします。

plugin、skill、subagent、MCP に利用場面と呼び出し入口を `AGENTS.md` へ案内する必要があるときは、manifest の `agentsMdRecommendations` に登録する。推奨は、使用場面、入口コンポーネント、コピー可能な Markdown を持ち、導入される依存グラフの外部を入口として参照してはならない。このメタデータは導入先の `AGENTS.md` を自動変更せず、Agent Harness Manager の表示・コピーだけに使う。Agent Harness Manager は本文を登録元コンポーネント ID の `codex-guide` コメントで囲うため、manifest の本文に同じ囲いを重複して記載しない。詳細は [AGENTS.md 利用導線](agents-md-recommendations.md) を参照する。

外部または他プロジェクトから正式ツリーへ昇格した guidance、skill、MCP、subagent は、少なくとも一つの plugin の直接依存に含める。plugin を導入単位、kit を複数 plugin を束ねる選択単位とする。個別コンポーネントの選択は高度な用途として残してよいが、通常の導入案内では plugin を起点にする。`imports/` 内のレビュー資料はこの規則の対象外であり、導入できない。
