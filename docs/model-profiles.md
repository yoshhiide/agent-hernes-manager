# モデル／Effort プロファイル

Stepper 系ハーネスは、モデル名と Effort を別々に選ばない。`catalog/model-profiles.yaml` を唯一の正とし、以下の組合せだけを使用する。

| プロファイル | モデル | Effort | 許可する役割 |
| --- | --- | --- | --- |
| `portable-inherit` | 指定なし | 指定なし | カタログ上の正本、導入先独自の解決 |
| `sol-xhigh` | `gpt-5.6-sol` | `xhigh` | オーケストレーション、不具合探索、広範囲調査 |
| `terra-max` | `gpt-5.6-terra` | `max` | 設計、実装、検証、範囲が限定された監査 |
| `luna-max` | `gpt-5.6-luna` | `max` | 文書化、機械的な整合性確認 |

`gpt-5.6-sol` は `stepper`、不具合発見、複数のアプリケーション・設定・仕様を横断する調査だけに使う。通常の要件整理は `terra-max` とし、横断調査が必要なときだけ `research-broad-scope-investigator` を追加する。

`luna-max` の subagent は、仕様判断、脆弱性判断、実装の完了判定を行わない。矛盾や不足を検出したら、根拠を添えて親へ差し戻す。

各 subagent の `codex-agent.toml` は導入時に `.codex/agents/<id>.toml` として配置する。モデルを導入先で変える場合も、上表にない組合せを作らず、コンポーネントの `execution.profile` と TOML を同時に更新する。
