const params = new URLSearchParams(location.search);
const state = { catalog: [], selected: new Set(), filter: params.get("kind") ?? "all", active: null, plan: null, busy: false, target: "", scope: "project", applied: false, resolutions: new Map(), copyContents: new Map(), copySequence: 0 };
const $ = (id) => document.getElementById(id);
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);
const formatCount = (value) => new Intl.NumberFormat("ja-JP").format(value);
const kindNames = { all: "すべて", guidance: "指針", skill: "Skill", mcp: "MCP", subagent: "Subagent", plugin: "Plugin", kit: "Kit" };
const statusNames = { copy: "追加", skip: "変更なし", conflict: "競合", replace: "置き換え", merge: "候補作成", keep: "保持" };
const resolutionOptions = [{ id: "keep", label: "保持する", description: "既存の内容を残す" }, { id: "replace", label: "置き換える", description: "カタログの内容を採用" }, { id: "merge", label: "マージ候補を作成", description: "元ファイルを残して比較" }];

async function request(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "処理に失敗しました。内容を確認して再実行してください。"), { data });
  return data;
}
function syncUrl() {
  const next = new URLSearchParams(); const query = $("search").value.trim();
  if (query) next.set("q", query); if (state.filter !== "all") next.set("kind", state.filter);
  history.replaceState(null, "", `${location.pathname}${next.size ? `?${next}` : ""}`);
}
function operationStats(plan = state.plan) {
  const byStatus = Object.fromEntries(["copy", "skip", "conflict", "replace", "merge", "keep"].map((status) => [status, 0]));
  for (const operation of plan?.operations ?? []) byStatus[operation.status] = (byStatus[operation.status] ?? 0) + 1;
  return { ...byStatus, actionable: byStatus.copy + byStatus.replace + byStatus.merge };
}
function catalogItem(id) { return state.catalog.find((item) => item.id === id); }
function containedHarnessIds(id) {
  const contained = new Set(); const visiting = new Set();
  function visit(current) {
    if (visiting.has(current)) return;
    visiting.add(current);
    const item = catalogItem(current);
    for (const child of [...(item?.dependencies ?? []), ...(item?.components ?? [])]) {
      if (!contained.has(child)) { contained.add(child); visit(child); }
    }
    visiting.delete(current);
  }
  visit(id);
  return contained;
}
function parentHarnesses(id) { return state.catalog.filter((item) => [...(item.dependencies ?? []), ...(item.components ?? [])].includes(id)); }
function selectedParentsFor(id) { return [...state.selected].filter((parentId) => parentId !== id && containedHarnessIds(parentId).has(id)); }
function automaticHarnessIds(selected = state.selected) {
  const related = new Set();
  for (const id of selected) for (const child of containedHarnessIds(id)) if (!selected.has(child)) related.add(child);
  return related;
}
function renderSelectionSummary() {
  $("selection").textContent = `導入候補 ${formatCount(state.selected.size)} 件`;
}
function renderSelectionTray() {
  const selected = [...state.selected].map(catalogItem).filter(Boolean); const automaticCount = automaticHarnessIds().size;
  $("selection-tray-count").textContent = `${formatCount(selected.length)} 件`; $("selection-reset").disabled = !selected.length;
  $("selection-items").innerHTML = selected.length ? selected.map((item) => `<span class="selection-chip"><code translate="no">${escape(item.id)}</code><span class="selection-chip-kind">${kindNames[item.kind] ?? escape(item.kind)}</span><button type="button" data-selection-remove="${escape(item.id)}" aria-label="${escape(item.id)} を導入候補から外す">×</button></span>`).join("") : `<p class="selection-empty">導入候補はまだありません。一覧から追加してください。</p>`;
  $("selection-related").hidden = !automaticCount; $("selection-related").textContent = automaticCount ? `関連ハーネス ${formatCount(automaticCount)} 件は変更計画へ自動追加されます。` : "";
  document.querySelectorAll("[data-selection-remove]").forEach((button) => button.onclick = () => toggleSelection(button.dataset.selectionRemove));
}
function renderSelectionState() { renderSelectionSummary(); renderSelectionTray(); }
function refreshAfterSelectionChange(message) {
  renderSelectionState(); invalidatePlan(); renderItems();
  if (state.active) renderDetail(catalogItem(state.active));
  $("global-status").textContent = message;
}
function planPayload() { return { selected: [...state.selected], target: state.target, scope: state.scope, resolutions: Object.fromEntries(state.resolutions) }; }
function renderFilters() {
  const kinds = ["all", ...new Set(state.catalog.map((item) => item.kind))];
  $("filters").innerHTML = kinds.map((kind) => `<button type="button" class="filter" data-filter="${kind}" aria-pressed="${state.filter === kind}">${kindNames[kind] ?? escape(kind)}<span>${formatCount(kind === "all" ? state.catalog.length : state.catalog.filter((item) => item.kind === kind).length)}</span></button>`).join("");
  document.querySelectorAll("[data-filter]").forEach((button) => button.onclick = () => { state.filter = button.dataset.filter; syncUrl(); renderFilters(); renderItems(); });
}
function filtered() {
  const query = $("search").value.trim().toLowerCase();
  return state.catalog.filter((item) => (state.filter === "all" || item.kind === state.filter) && [item.id, item.description, item.kind].join(" ").toLowerCase().includes(query));
}
function renderItems() {
  const items = filtered(); $("catalog-count").textContent = `${formatCount(items.length)} 件`;
  $("items").innerHTML = items.length ? items.map((item) => {
    const parents = parentHarnesses(item.id); const selected = state.selected.has(item.id); const includedBy = selectedParentsFor(item.id);
    const parentBadge = parents.length ? `<span class="badge parent-harness-badge" title="親ハーネス ${formatCount(parents.length)} 件の構成要素です。"><span aria-hidden="true">↖</span>親 <strong>${formatCount(parents.length)} 件</strong></span>` : "";
    const selectionControl = selected ? `<div class="item-selected-state"><span><span aria-hidden="true">✓</span>導入候補に追加済み</span><button type="button" class="item-remove" data-toggle="${escape(item.id)}" aria-label="${escape(item.id)} を導入候補から外す">外す</button></div>` : includedBy.length ? `<div class="item-included-state" title="選択済みの親ハーネスに含まれるため、個別には選択できません。"><span><span aria-hidden="true">↳</span>親の選択に含まれます</span><small>${formatCount(includedBy.length)} 件の親から導入</small></div>` : `<button type="button" class="item-toggle" data-toggle="${escape(item.id)}">導入候補に追加</button>`;
    return `<article class="item ${state.active === item.id ? "active" : ""} ${selected ? "chosen" : ""}"><button type="button" class="item-main" data-detail="${item.id}" aria-label="${escape(item.id)} の詳細を表示"><span class="item-title"><strong translate="no">${escape(item.id)}</strong><span class="item-meta"><span class="badge">${kindNames[item.kind] ?? escape(item.kind)}</span>${parentBadge}</span></span><span class="item-description">${escape(item.description)}</span><span class="item-version" translate="no">v${escape(item.version)}</span></button>${selectionControl}</article>`;
  }).join("") : state.catalog.length === 0 ? `<div class="empty-state compact"><span class="empty-symbol" aria-hidden="true">◇</span><h3>ハーネスはまだ登録されていません</h3><p>カタログに登録すると、ここから導入候補を選べます。</p></div>` : `<div class="empty-state compact"><span class="empty-symbol" aria-hidden="true">⌕</span><h3>該当する項目がありません</h3><p>検索語または絞り込みを変更してください。</p></div>`;
  document.querySelectorAll("[data-detail]").forEach((button) => button.onclick = () => showDetail(button.dataset.detail));
  document.querySelectorAll("[data-toggle]").forEach((button) => button.onclick = () => toggleSelection(button.dataset.toggle));
}
function showDetail(id) { state.active = id; renderItems(); renderDetail(state.catalog.find((item) => item.id === id)); }
function toggleSelection(id) {
  if (state.selected.has(id)) { state.selected.delete(id); refreshAfterSelectionChange(`${id} を導入候補から外しました。`); }
  else selectHarness(id);
}
function selectHarness(id) {
  const includedBy = selectedParentsFor(id);
  if (includedBy.length) { $("global-status").textContent = `${id} は選択済みの親ハーネスに含まれるため、個別には追加できません。`; return; }
  const contained = containedHarnessIds(id); const removed = [...state.selected].filter((candidate) => candidate !== id && contained.has(candidate));
  state.selected.add(id); for (const child of removed) state.selected.delete(child);
  refreshAfterSelectionChange(removed.length ? `${id} を導入候補に追加し、含まれる ${formatCount(removed.length)} 件の直接選択を解除しました。` : `${id} を導入候補に追加しました。`);
}
function addSelection(id) { if (!state.selected.has(id)) selectHarness(id); }
function resetSelections() { if (state.selected.size) { state.selected.clear(); refreshAfterSelectionChange("導入候補をすべて解除しました。"); } }
function list(values) { return values?.length ? values.map(escape).join("、") : "なし"; }
function collectAgentsMdRecommendations(components) {
  const unique = new Map();
  for (const component of components ?? []) for (const recommendation of component.agentsMdRecommendations ?? []) {
    const content = recommendation.content?.trim(); if (!content) continue;
    const existing = unique.get(content);
    if (existing) { if (!existing.sources.includes(component.id)) existing.sources.push(component.id); }
    else unique.set(content, { ...recommendation, content, sources: [component.id] });
  }
  return [...unique.values()];
}
function guideBoundary(recommendation) {
  const harnessId = recommendation.sources?.[0] ?? recommendation.id;
  return `<!-- >>> ${harnessId}:codex-guide >>> -->\n\n${recommendation.content.trim()}\n\n<!-- <<< ${harnessId}:codex-guide <<< -->`;
}
function rememberCopyContent(content) { const key = `agents-md-${state.copySequence++}`; state.copyContents.set(key, content); return key; }
function agentsMdRecommendationsPanel(components, context) {
  const recommendations = collectAgentsMdRecommendations(components); const headingId = `agents-md-${context}-title`;
  if (!recommendations.length) return `<p class="agents-guidance-compact"><span aria-hidden="true">—</span>AGENTS.md への推奨追記はありません。</p>`;
  const cards = recommendations.map((recommendation) => {
    const guide = guideBoundary(recommendation); const copyKey = rememberCopyContent(guide);
    const entrypoints = (recommendation.entrypoints ?? []).map((entrypoint) => `<span class="entrypoint"><span>${kindNames[entrypoint.kind] ?? escape(entrypoint.kind)}</span><code translate="no">${escape(entrypoint.label || entrypoint.id)}</code></span>`).join("");
    return `<article class="agents-guidance-card"><div class="agents-guidance-card-heading"><div><h4>${escape(recommendation.title)}</h4><p>${escape(recommendation.useWhen)}</p></div><span class="badge safe">推奨</span></div><div class="entrypoints" aria-label="利用する入口">${entrypoints}</div><div class="agents-markdown"><div><span>AGENTS.md へ追記する範囲</span><button type="button" class="copy-recommendation" data-copy-recommendation="${copyKey}">囲いを含めてコピー</button></div><pre><code>${escape(guide)}</code></pre></div>${recommendation.sources.length > 1 ? `<p class="recommendation-sources">登録元: <span translate="no">${recommendation.sources.map(escape).join("、")}</span></p>` : ""}</article>`;
  }).join("");
  return `<section class="agents-guidance" aria-labelledby="${headingId}"><div class="agents-guidance-heading"><div><p class="section-kicker">利用導線</p><h3 id="${headingId}">推奨する AGENTS.md への追記内容</h3><p>使用場面と入口を確認し、必要な追記だけを既存の AGENTS.md へ取り込んでください。</p></div></div>${cards}</section>`;
}
async function copyRecommendation(key, button) {
  const content = state.copyContents.get(key); if (!content) return;
  try {
    await navigator.clipboard.writeText(content); const label = button.textContent; button.textContent = "コピーしました"; $("global-status").textContent = "囲いを含む AGENTS.md への推奨追記をコピーしました。";
    window.setTimeout(() => { button.textContent = label; }, 1800);
  } catch { $("global-status").textContent = "追記内容をコピーできませんでした。表示された内容を選択してコピーしてください。"; }
}
function bindCopyRecommendationButtons(container) { container.querySelectorAll("[data-copy-recommendation]").forEach((button) => button.onclick = () => copyRecommendation(button.dataset.copyRecommendation, button)); }
function parentHarnessPanel(item) {
  const parents = parentHarnesses(item.id);
  if (!parents.length) return "";
  const cards = parents.map((parent) => {
    const selected = state.selected.has(parent.id); const includedBy = selectedParentsFor(parent.id);
    const label = selected ? "追加済み" : includedBy.length ? "親に含まれます" : "親を候補に追加";
    return `<article class="parent-harness-item"><button type="button" class="parent-harness-open" data-parent-detail="${escape(parent.id)}" aria-label="親ハーネス ${escape(parent.id)} の詳細を表示"><span class="parent-harness-item-icon" aria-hidden="true">↖</span><span class="parent-harness-item-main"><code translate="no">${escape(parent.id)}</code><small>${escape(parent.description)}</small></span><span class="badge">${escape(kindNames[parent.kind] ?? parent.kind)}</span></button><button type="button" class="parent-harness-add" data-parent-add="${escape(parent.id)}" ${selected || includedBy.length ? "disabled" : ""}>${label}</button></article>`;
  }).join("");
  return `<section class="parent-harness-panel" aria-labelledby="parent-harness-title"><div class="parent-harness-heading"><span class="parent-harness-symbol" aria-hidden="true">↖</span><div><p class="section-kicker">単独導入に注意</p><h3 id="parent-harness-title">親ハーネス ${formatCount(parents.length)} 件から利用されます</h3><p><code translate="no">${escape(item.id)}</code> は下記の親ハーネスの構成要素です。通常は親ハーネスを選択してください。単独で導入しても、親ハーネスの利用導線や関連構成は含まれません。</p></div><span class="badge warn">親あり</span></div><div class="parent-harness-list" aria-label="このハーネスを利用する親ハーネス">${cards}</div></section>`;
}
function bindParentHarnessButtons(container) {
  container.querySelectorAll("[data-parent-detail]").forEach((button) => button.onclick = () => showDetail(button.dataset.parentDetail));
  container.querySelectorAll("[data-parent-add]").forEach((button) => button.onclick = () => addSelection(button.dataset.parentAdd));
}
function renderDetail(item) {
  if (!item) return;
  const includedBy = selectedParentsFor(item.id);
  const optionalDetails = `${item.dependencies?.length ? `<dt>同時に導入される構成</dt><dd>${formatCount(item.dependencies.length)} 件</dd>` : ""}${item.components?.length ? `<dt>Kit 内コンポーネント</dt><dd>${list(item.components)}</dd>` : ""}${item.capabilities?.length ? `<dt>必要能力</dt><dd>${list(item.capabilities)}</dd>` : ""}<dt>導入可能なスコープ</dt><dd>${list(item.install?.scopes)}</dd>`;
  const selectionAction = state.selected.has(item.id) ? `<button id="toggle-active" type="button" aria-pressed="true">候補から外す</button>` : includedBy.length ? `<span class="detail-included-state">親の選択に含まれます</span>` : `<button id="toggle-active" type="button" aria-pressed="false">導入候補に追加</button>`;
  $("detail").innerHTML = `<div class="panel-heading"><div><p class="section-kicker">構成詳細</p><h2 translate="no">${escape(item.id)}</h2></div>${selectionAction}</div><p class="detail-description">${escape(item.description)}</p><div class="detail-grid"><dl><dt>種別</dt><dd>${kindNames[item.kind] ?? escape(item.kind)}</dd><dt>バージョン</dt><dd translate="no">${escape(item.version)}</dd><dt>由来</dt><dd translate="no">${escape(item.provenance?.sourceId || "未指定")} / ${escape(item.provenance?.sourceRef || "未指定")}</dd><dt>ライセンス</dt><dd translate="no">${escape(item.provenance?.license || "未指定")}</dd></dl><dl>${optionalDetails}</dl></div>${parentHarnessPanel(item)}${agentsMdRecommendationsPanel([item], "detail")}`;
  $("toggle-active")?.addEventListener("click", () => toggleSelection(item.id));
  bindParentHarnessButtons($("detail"));
  bindCopyRecommendationButtons($("detail"));
}
function nextAction() {
  if (!state.selected.size) return { step: 1, text: "左の一覧から導入したいハーネスを追加してください。" };
  if (!state.target) return { step: 2, text: "「フォルダを選択」から導入先を指定してください。" };
  if (!state.plan) return { step: 3, text: "「変更を確認」で、書き込むファイルと競合を確認してください。" };
  const stats = operationStats();
  if (stats.conflict) return { step: 3, text: "競合したファイルごとに、保持・置き換え・マージ候補作成を選択してください。" };
  if (!stats.actionable) return { step: 4, text: "この計画に書き込みはありません。保持する内容を確認してください。" };
  return { step: 4, text: "変更内容に問題がなければ「計画を適用」を選んでください。" };
}
function renderNextAction(message = "") { const action = nextAction(); $("plan-result").innerHTML = `${message ? `<p class="notice">${escape(message)}</p>` : ""}<div class="next-action"><span class="next-action-icon" aria-hidden="true">${action.step}</span><div><p>次にすること</p><strong id="next-action">${escape(action.text)}</strong></div></div>`; }
function updateWorkflow() {
  const stats = operationStats(); const noWriteRequired = Boolean(state.plan && !stats.actionable && !stats.conflict && !state.plan.errors?.length);
  const completed = [state.selected.size > 0, Boolean(state.target), Boolean(state.plan), state.applied || noWriteRequired];
  const active = completed.findIndex((value) => !value);
  document.querySelectorAll("[data-flow]").forEach((item, index) => { item.dataset.state = completed[index] ? "complete" : index === active ? "active" : "pending"; });
}
function invalidatePlan() {
  const hadPlan = Boolean(state.plan); state.plan = null; state.applied = false; state.resolutions.clear();
  $("plan-summary").textContent = "未作成"; $("plan-summary").className = "badge neutral"; $("apply").disabled = true; $("apply").textContent = "計画を適用"; $("plan-actions").hidden = false; $("plan-hint").textContent = "計画の作成後に適用できます。";
  updateWorkflow(); renderNextAction(hadPlan ? "入力内容が変更されました。変更計画をもう一度確認してください。" : "");
}
function statusBadge(status) {
  const tone = status === "conflict" ? "danger" : status === "replace" || status === "merge" ? "warn" : status === "copy" ? "safe" : "neutral";
  return `<span class="badge ${tone}">${statusNames[status] ?? escape(status)}</span>`;
}
function relatedHarnessesNotice(plan, completed = false) {
  const selected = new Set(plan.selected ?? []); const automatic = (plan.components ?? []).filter((item) => !selected.has(item.id));
  if (!automatic.length) return "";
  const action = completed ? "含めて導入しました" : "導入計画へ自動追加します";
  const detail = completed ? "選択したハーネスに必要な依存関係・Kit 構成も、同じ計画で導入しました。" : "選択したハーネスに必要な依存関係・Kit 構成も、同じ計画で導入します。個別に選択する必要はありません。";
  return `<section class="related-harnesses-notice" aria-label="自動追加される関連ハーネス"><span class="related-harnesses-symbol" aria-hidden="true">↳</span><div><p>導入計画の構成</p><h3>関連ハーネス ${formatCount(automatic.length)} 件を${action}</h3><span>選択 ${formatCount(selected.size)} 件に加え、${detail}</span></div></section>`;
}
function resolutionControl(item) {
  const chosen = state.resolutions.get(item.target);
  const buttons = resolutionOptions.map((option) => `<button type="button" class="resolution-option ${chosen === option.id ? "selected" : ""}" data-resolution-key="${escape(item.target)}" data-resolution="${option.id}" aria-pressed="${chosen === option.id}" ${state.busy ? "disabled" : ""}><strong>${option.label}</strong><small>${option.description}</small></button>`).join("");
  return `<div class="resolution-control"><p><strong>この既存ファイルをどう扱いますか？</strong><span>マージ候補は元のファイルを変更せず、比較用のファイルを作成します。</span></p><div class="resolution-options" role="group" aria-label="${escape(item.target)} の競合解決方針">${buttons}</div></div>`;
}
function renderPlan(plan, message = "") {
  state.plan = plan; state.applied = false; $("plan-actions").hidden = false; $("apply").textContent = "計画を適用";
  const stats = operationStats(plan); const hasErrors = Boolean(plan.errors?.length);
  $("plan-summary").textContent = stats.conflict ? `競合 ${formatCount(stats.conflict)} 件` : hasErrors ? `解決エラー ${formatCount(plan.errors.length)} 件` : stats.actionable ? `${formatCount(stats.actionable)} 件を書き込み` : stats.keep ? `${formatCount(stats.keep)} 件を保持` : "変更なし";
  $("plan-summary").className = `badge ${stats.conflict || hasErrors ? "danger" : stats.actionable ? "safe" : "neutral"}`;
  const conflictNote = stats.conflict ? `競合した ${formatCount(stats.conflict)} 件のファイルについて、扱いを選択してください。` : "";
  const notes = [...(plan.errors || []), conflictNote, message].filter(Boolean).map((note) => `<p class="notice">${escape(note)}</p>`).join("");
  const rows = (plan.operations || []).map((item) => `<tr><td>${statusBadge(item.status)}</td><td><code>${escape(item.target)}</code>${item.originalTarget ? `<small class="target-note">元の競合: <code>${escape(item.originalTarget)}</code></small>` : ""}</td><td><span translate="no">${escape(item.id)}</span><small>${escape(item.reason)}</small>${item.status === "conflict" ? resolutionControl(item) : ""}</td></tr>`).join("");
  $("plan-result").innerHTML = notes + relatedHarnessesNotice(plan) + (rows ? `<div class="table-wrap"><table class="plan-table"><thead><tr><th>操作</th><th>導入先</th><th>内容</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state compact"><h3>変更はありません</h3><p>選択した構成は導入先と一致しています。</p></div>`) + agentsMdRecommendationsPanel(plan.components, "plan");
  document.querySelectorAll("[data-resolution-key]").forEach((button) => button.onclick = () => chooseResolution(button.dataset.resolutionKey, button.dataset.resolution));
  bindCopyRecommendationButtons($("plan-result"));
  $("apply").disabled = Boolean(stats.conflict || hasErrors || !stats.actionable); $("plan-hint").textContent = stats.conflict ? "既存ファイルの扱いをすべて選択してから適用できます。" : stats.actionable ? `${formatCount(stats.actionable)} 件の書き込みを対象ディレクトリへ適用します。` : stats.keep ? `${formatCount(stats.keep)} 件の既存ファイルを保持します。書き込みはありません。` : "適用が必要な変更はありません。";
  updateWorkflow();
}
function renderSuccess(plan) {
  state.plan = plan; state.applied = true; const stats = operationStats(plan); const outcomes = [["copy", "追加"], ["replace", "置き換え"], ["merge", "マージ候補"], ["keep", "保持"], ["skip", "既存一致"]].filter(([status]) => stats[status]).map(([status, label]) => `<li><span>${label}</span><strong>${formatCount(stats[status])} 件</strong></li>`).join("");
  const candidates = plan.operations.filter((operation) => operation.status === "merge");
  const candidateInfo = candidates.length ? `<div class="success-candidates"><h3>マージ候補を確認する</h3><p>元のファイルは変更していません。候補を比較し、必要な箇所だけを手動で統合してください。</p><ul>${candidates.map((operation) => `<li><code>${escape(operation.target)}</code><small>元のファイル: <code>${escape(operation.originalTarget)}</code></small></li>`).join("")}</ul></div>` : "";
  $("plan-summary").textContent = "導入完了"; $("plan-summary").className = "badge safe";
  $("plan-result").innerHTML = `<section class="success-state" aria-labelledby="success-title"><div class="success-heading"><span class="success-symbol" aria-hidden="true">✓</span><div><p>導入完了</p><h3 id="success-title">変更計画を適用しました</h3><strong>${formatCount(stats.actionable)} 件のファイルを書き込みました。</strong></div></div><dl class="success-details"><div><dt>導入先</dt><dd><code>${escape(state.target)}</code></dd></div><div><dt>適用内容</dt><dd><ul class="success-breakdown">${outcomes}</ul></dd></div></dl>${candidateInfo}</section>${relatedHarnessesNotice(plan, true)}${agentsMdRecommendationsPanel(plan.components, "success")}`;
  bindCopyRecommendationButtons($("plan-result"));
  $("plan-actions").hidden = true; $("apply").disabled = true; $("apply").textContent = "適用済み"; $("global-status").textContent = "変更計画を適用しました。導入が完了しました。"; updateWorkflow();
}
function setBusy(busy) {
  state.busy = busy; $("create-plan").disabled = busy; $("create-plan").textContent = busy ? "確認中…" : "変更を確認"; $("plan-result").setAttribute("aria-busy", String(busy));
  document.querySelectorAll("[data-resolution-key]").forEach((button) => button.disabled = busy);
}
async function createPlan() {
  $("target-error").textContent = "";
  if (!state.selected.size) { $("global-status").textContent = "導入候補を 1 件以上追加してください。"; $("items").focus(); return; }
  if (!state.target) { $("target-error").textContent = "導入先フォルダを選択してください。"; $("select-target").focus(); return; }
  state.applied = false; setBusy(true);
  try { renderPlan(await request("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(planPayload()) })); }
  catch (error) { const fallback = error.data?.plan ?? state.plan; if (fallback) renderPlan(fallback, error.message); else renderNextAction(error.message); }
  finally { setBusy(false); }
}
async function chooseResolution(target, action) {
  if (state.busy) return;
  state.resolutions.set(target, action); await createPlan();
}
function applyDescription() {
  const stats = operationStats(); const details = [];
  if (stats.copy) details.push(`追加 ${formatCount(stats.copy)} 件`);
  if (stats.replace) details.push(`置き換え ${formatCount(stats.replace)} 件`);
  if (stats.merge) details.push(`マージ候補 ${formatCount(stats.merge)} 件`);
  return `${state.target} へ ${details.join("、")}を適用します。${stats.replace ? "置き換え対象の既存ファイルは、カタログの内容に更新されます。" : ""}${stats.merge ? "マージ候補では元のファイルを変更しません。" : ""}`;
}
async function apply() {
  if (!state.plan) return; $("confirm-apply").disabled = true; $("confirm-apply").textContent = "適用中…";
  try { const result = await request("/api/apply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(planPayload()) }); renderSuccess(result.plan); }
  catch (error) { renderPlan(error.data?.plan || state.plan, error.message); }
  finally { $("confirm-apply").disabled = false; $("confirm-apply").textContent = "適用する"; }
}
async function selectTarget() {
  const button = $("select-target"); const original = $("target-label").textContent; button.disabled = true; $("target-label").textContent = "フォルダを選択中…";
  try { const result = await request("/api/select-directory", { method: "POST" }); if (!result.cancelled && result.path) { state.target = result.path; button.classList.add("has-path"); $("target-label").textContent = result.path; $("target-error").textContent = ""; invalidatePlan(); } else $("target-label").textContent = original; }
  catch (error) { $("target-error").textContent = error.message; $("target-label").textContent = original; }
  finally { button.disabled = false; updateWorkflow(); }
}
function closeScope() { $("scope-options").hidden = true; $("scope-trigger").setAttribute("aria-expanded", "false"); }
function openScope() { $("scope-options").hidden = false; $("scope-trigger").setAttribute("aria-expanded", "true"); const selected = document.querySelector('[data-scope][aria-selected="true"]'); selected?.focus(); }
function setScope(value) { state.scope = value; $("scope-label").textContent = value === "project" ? "プロジェクト" : "利用者"; document.querySelectorAll("[data-scope]").forEach((option) => option.setAttribute("aria-selected", String(option.dataset.scope === value))); closeScope(); invalidatePlan(); $("scope-trigger").focus(); }
function moveScope(focused, direction) { const options = [...document.querySelectorAll("[data-scope]")]; const index = options.indexOf(focused); options[(index + direction + options.length) % options.length].focus(); }

$("search").value = params.get("q") ?? ""; $("search").oninput = () => { syncUrl(); renderItems(); }; $("selection-reset").onclick = resetSelections; $("create-plan").onclick = createPlan; $("select-target").onclick = selectTarget; $("apply").onclick = () => { $("dialog-description").textContent = applyDescription(); $("apply-dialog").showModal(); }; $("apply-dialog").addEventListener("close", () => { if ($("apply-dialog").returnValue === "confirm") apply(); }); $("scope-trigger").onclick = () => $("scope-options").hidden ? openScope() : closeScope(); $("scope-trigger").onkeydown = (event) => { if (["ArrowDown", "Enter", " "].includes(event.key)) { event.preventDefault(); openScope(); } if (event.key === "Escape") closeScope(); }; document.querySelectorAll("[data-scope]").forEach((option) => { option.onclick = () => setScope(option.dataset.scope); option.onkeydown = (event) => { if (event.key === "ArrowDown") { event.preventDefault(); moveScope(option, 1); } if (event.key === "ArrowUp") { event.preventDefault(); moveScope(option, -1); } if (event.key === "Escape") { closeScope(); $("scope-trigger").focus(); } if (["Enter", " "].includes(event.key)) { event.preventDefault(); setScope(option.dataset.scope); } }; }); document.addEventListener("click", (event) => { if (!event.target.closest(".custom-select")) closeScope(); });
state.catalog = await request("/api/catalog"); renderFilters(); renderSelectionState(); renderItems(); updateWorkflow();
