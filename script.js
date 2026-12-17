const STORAGE_KEY = "w101DamageCalculator_v2";
const WIZARD_COLORS = ["blue", "red", "green", "yellow"];
const WIZARD_SCHOOLS = ["Fire", "Ice", "Storm", "Myth", "Life", "Death", "Balance"];

let wizardNumber = 0;
let enemyNumber = 0;
let calculationHasRun = false;
let initializing = true;
let savedMatchupSelections = {};
let allWizardsMode = false;
// Individual and group selections remain separate, including manual locks.
let inactiveMatchupSelections = {};

document.addEventListener("DOMContentLoaded", initializeCalculator);

function initializeCalculator() {
  const saved = readSavedData();

  applyCalculatorData(saved);

  document.addEventListener("input", handleGlobalInput);
  document.addEventListener("change", handleGlobalChange);
  document.addEventListener("dragstart", handleDragStart);
  document.addEventListener("dragend", handleDragEnd);
  document.addEventListener("dragover", handleDragOver);
  document.addEventListener("dragleave", handleDragLeave);
  document.addEventListener("drop", handleDrop);
  document.addEventListener("pointerdown", handleMobilePointerDown);
  document.addEventListener("pointermove", handleMobilePointerMove, { passive: false });
  document.addEventListener("pointerup", handleMobilePointerUp);
  document.addEventListener("pointercancel", cancelMobilePointerDrag);

  saveCalculatorData();
}

function applyCalculatorData(saved) {
  initializing = true;
  try {
    for (const id of ["wizardList", "bladeList", "trapList", "enemyList", "results"]) {
      document.getElementById(id).replaceChildren();
    }
  if (Array.isArray(saved?.wizards)) saved.wizards.forEach(addWizard);
  else addWizard();

  (saved?.bladeTemplates || []).forEach(newBlade);
  (saved?.trapTemplates || []).forEach(newTrap);
  (saved?.enemies || []).forEach(addEnemy);

  setTemplateMinimized("bladeTemplatePanel", Boolean(saved?.bladeTemplatesCollapsed));
  setTemplateMinimized("trapTemplatePanel", Boolean(saved?.trapTemplatesCollapsed));

  allWizardsMode = Boolean(saved?.allWizards);
  document.getElementById("allWizards").checked = allWizardsMode;
  const individualSelections = saved?.matchupSelections || {};
  const teamSelections = saved?.allWizardMatchupSelections || {};
  savedMatchupSelections = allWizardsMode ? teamSelections : individualSelections;
  inactiveMatchupSelections = allWizardsMode ? individualSelections : teamSelections;
  // Migrate old team-mode ownership locks; preserve explicitly bulk-locked traps.
  if (saved?.allWizardTrapOwners !== undefined) {
    const trapIds = new Set((saved.enemies || []).flatMap(enemy => (enemy.traps || []).map(trap => trap.id)));
    for (const state of Object.values(teamSelections)) {
      for (const id of trapIds) {
        if (state[id] === "locked" && saved.allWizardTrapOwners[id] !== null) state[id] = false;
      }
    }
  }
  calculationHasRun = Boolean(saved?.calculationHasRun);

  } finally {
    initializing = false;
  }
  if (calculationHasRun) renderAllMatchups(false);
  else synchronizeAssignedCheckboxes();
  document.querySelectorAll(".newWizard").forEach(updateEffectivePierce);
}

function readSavedData() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); }
  catch (error) { console.warn("Could not read saved calculator data.", error); return null; }
}

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function numeric(value, fallback = 0) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatNumber(value) {
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : "0";
}

function formatPercent(value) {
  const n = numeric(value);
  return `${n > 0 ? "+" : ""}${n}%`;
}

function collectCalculatorData() {
  return {
    wizards: [...document.querySelectorAll(".newWizard")].map(wizard => ({
      id: wizard.dataset.id,
      name: wizard.querySelector(".wizardName").value,
      spellName: wizard.querySelector(".primarySpellName").value,
      primarySpellIncluded: wizard.querySelector(".primarySpellInclude").checked,
      collapsed: wizard.classList.contains("wizardCollapsed"),
      school: wizard.querySelector(".wizardSchool").value,
      included: wizard.querySelector(".wizardInclude").checked,
      spellDamage: wizard.querySelector(".spellDamageInput").value,
      pips: wizard.querySelector(".pipAmountInput").value,
      enchant: wizard.querySelector(".enchantInput").value,
      percentMod: wizard.querySelector(".damagePercentInput").value,
      pierce: wizard.querySelector(".pierceInput").value,
      dotEnabled: wizard.querySelector(".dotEnabled").checked,
      dotDamage: wizard.querySelector("input.dotDamageInput").value,
      pierceModifiers: serializePierce(wizard.querySelector(":scope > .wizardBody > .wizardModifierLayout .pierceDropZone")),
      blades: serializeBlades(wizard.querySelector(".wizardBladePanel .bladeDropZone")),
      extraSpells: [...wizard.querySelectorAll(".extraSpell")].map(spell => ({
        id: spell.dataset.id,
        name: spell.querySelector(".spellNameInput").value,
        included: spell.querySelector(".extraSpellInclude").checked,
        spellDamage: spell.querySelector(".spellDamageInput").value,
        pips: spell.querySelector(".pipAmountInput").value,
        enchant: spell.querySelector(".enchantInput").value,
        dotEnabled: spell.querySelector(".dotEnabled").checked,
        dotDamage: spell.querySelector("input.dotDamageInput").value,
        pierceModifiers: serializePierce(spell.querySelector(".pierceDropZone")),
        blades: serializeBlades(spell.querySelector(".bladeDropZone"))
      }))
    })),
    bladeTemplates: [...document.querySelectorAll("#bladeList .templateBlade")].map(card => ({
      id: card.dataset.id, percent: card.querySelector(".modifierPercent").value,
      name: card.querySelector(".templateModifierName").value
    })),
    trapTemplates: [...document.querySelectorAll("#trapList .templateTrap")].map(card => ({
      id: card.dataset.id, percent: card.querySelector(".modifierPercent").value,
      name: card.querySelector(".templateModifierName").value
    })),
    enemies: [...document.querySelectorAll(".enemyRow")].map(row => ({
      id: row.dataset.id,
      name: row.querySelector(".enemyNameInput").value,
      collapsed: row.classList.contains("enemyCollapsed"),
      included: row.querySelector(".enemyInclude").checked,
      health: row.querySelector(".healthInput").value,
      prioritySpellIds: [...(row.prioritySpellIds || [])],
      resistances: [...row.querySelectorAll(".resistanceEntry")].map(entry => ({
        id: entry.dataset.id,
        schools: selectedResistanceSchools(entry),
        percent: entry.querySelector(".resistInput").value
      })),
      traps: [...row.querySelectorAll(".assignedTrap")].map(card => ({
        id: card.dataset.id, sourceId: card.dataset.sourceId,
        percent: card.querySelector(".modifierPercent").value,
        name: card.querySelector(".assignedModifierName").value
      }))
    })),
    allWizards: allWizardsMode,
    matchupSelections: allWizardsMode ? inactiveMatchupSelections : savedMatchupSelections,
    allWizardMatchupSelections: allWizardsMode ? savedMatchupSelections : inactiveMatchupSelections,
    calculationHasRun,
    bladeTemplatesCollapsed: document.getElementById("bladeTemplatePanel").classList.contains("templateCollapsed"),
    trapTemplatesCollapsed: document.getElementById("trapTemplatePanel").classList.contains("templateCollapsed")
  };

}

function saveCalculatorData() {
  if (initializing) return;
  document.querySelectorAll(".newWizard").forEach(updateEffectivePierce);
  const data = collectCalculatorData();
  if (window.calculatorMultiplayer?.save(data)) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
  catch (error) { console.warn("Could not save calculator data.", error); }
}

function handleGlobalInput(event) {
  if (!event.target.matches("input")) return;
  if (event.target.matches(".spellNameInput")) {
    if (calculationHasRun) refreshMatchupOutputs();
    else updatePriorityControls(getCombatSpells());
    saveCalculatorData();
    return;
  }
  // Update the displayed figures without rebuilding inputs during typing.
  if (calculationHasRun && !event.target.matches(".assignedCheck, #allWizards, .priorityCheck, .primarySpellInclude, .extraSpellInclude, .wizardInclude, .enemyInclude")) {
    refreshMatchupOutputs();
  }
  saveCalculatorData();
}

function refreshMatchupOutputs() {
  synchronizeAssignedCheckboxes();
  document.querySelectorAll(".matchupCard[data-matchup-key]").forEach(updateMatchupCard);
  refreshTeamSummaries();
}

function setAllWizardsMode(enabled) {
  if (enabled === allWizardsMode) return;
  [savedMatchupSelections, inactiveMatchupSelections] =
    [inactiveMatchupSelections, savedMatchupSelections];
  allWizardsMode = enabled;
  if (calculationHasRun) renderAllMatchups(true);
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

function setModifierChecks(checks, next) {
  checks.forEach(checkbox => {
    const state = savedMatchupSelections[checkbox.dataset.matchupKey] ||= {};
    state[checkbox.dataset.modifierId] = next;
    paintAssignedCheckbox(checkbox, next);
  });
}

function finishBulkModifierChange() {
  if (calculationHasRun) refreshMatchupOutputs();
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

function lockAllAssignedModifiers(control) {
  const modifier = control.closest(".modifierCard");
  const checks = [...modifier.querySelectorAll(".assignedCheck")];
  if (!checks.length) return;
  const unlock = checks.every(check => check.classList.contains("modifierLocked"));
  setModifierChecks(checks, unlock ? false : "locked");
  finishBulkModifierChange();
}

function addBladeSectionLock(heading, zone) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = "lockAllModifiers bladeSectionLock";
  control.textContent = "−";
  control.title = "Disable all assigned blades; click again when all are locked to make them available";
  control.setAttribute("aria-label", control.title);
  control.addEventListener("click", () => {
    const checks = [...zone.querySelectorAll(".assignedBlade .assignedCheck")];
    if (!checks.length) return;
    const unlock = checks.every(check => check.classList.contains("modifierLocked"));
    setModifierChecks(checks, unlock ? false : "locked");
    finishBulkModifierChange();
  });
  heading.append(control);
}

function handleGlobalChange(event) {
  const target = event.target;
  if (target.matches("#allWizards")) {
    setAllWizardsMode(target.checked);
    return;
  }
  if (target.matches(".priorityCheck")) {
    const row = target.closest(".enemyRow");
    if (target.checked) row.prioritySpellIds.add(target.dataset.spellId);
    else row.prioritySpellIds.delete(target.dataset.spellId);
    refreshStructure(true);
    return;
  }
  if (target.matches(".primarySpellInclude")) {
    setPrimarySpellIncluded(target.closest(".newWizard"), target.checked);
    refreshStructure(true);
    return;
  }
  if (target.matches(".extraSpellInclude")) {
    setExtraSpellIncluded(target.closest(".extraSpell"), target.checked);
    refreshStructure(true);
    return;
  }
  if (target.matches(".wizardInclude, .enemyInclude")) {
    refreshStructure(allWizardsMode);
    return;
  }
  if (target.matches(".wizardSchool")) {
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
    return;
  }
  if (target.matches(".assignedCheck")) {
    const checkbox = target;
    const key = checkbox.dataset.matchupKey;
    const state = savedMatchupSelections[key] ||= {};
    const id = checkbox.dataset.modifierId;
    const previous = state[id];
    const modifier = checkbox.closest(".modifierCard");
    const next = previous === true ? "locked" : previous === "locked" ? false : true;
    state[id] = next;
    paintAssignedCheckbox(checkbox, next);
    updateLockAllControl(modifier);
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  } else if (target.matches("input")) {
    saveCalculatorData();
  }
}

function refreshStructure(optimize = false) {
  if (initializing) return;
  if (calculationHasRun) renderAllMatchups(optimize);
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

function makeNumberInput(className, value, labelText) {
  const label = document.createElement("label");
  label.className = "inputWidth";
  label.textContent = labelText;
  const input = document.createElement("input");
  input.type = "number";
  input.step = "any";
  input.className = className;
  input.value = value ?? 0;
  label.appendChild(input);
  return label;
}

function createSchoolSelect(selected = "", allowAll = false) {
  const select = document.createElement("select");
  const choices = allowAll ? ["All Schools", ...WIZARD_SCHOOLS] : WIZARD_SCHOOLS;
  for (const school of choices) {
    const option = document.createElement("option");
    option.value = school;
    option.textContent = school;
    select.appendChild(option);
  }
  select.value = choices.includes(selected) ? selected : choices[0];
  return select;
}

function selectedResistanceSchools(entry) {
  return [...entry.querySelectorAll(".resistanceSchoolCheck:checked")]
    .map(input => input.value);
}

function updateResistanceSchoolLabel(entry) {
  const schools = selectedResistanceSchools(entry);
  const label = entry.querySelector(".resistanceSchoolSummary");
  label.textContent = schools.length ? schools.join(", ") : "Choose schools";
  label.title = schools.length ? schools.join(", ") : "Choose schools";
}

function normalizeResistanceEntries(entries) {
  // Convert old single-school saved rows and merge rows with the same percentage.
  // Keep the first assignment for each school if older data had duplicates.
  const groups = [];
  const assigned = new Set();
  for (const item of entries) {
    const schools = Array.isArray(item.schools) ? item.schools : [item.school || "All Schools"];
    const unique = schools.filter(school =>
      (school === "All Schools" || WIZARD_SCHOOLS.includes(school)) && !assigned.has(school)
    );
    if (!unique.length) continue;
    unique.forEach(school => assigned.add(school));
    const percent = numeric(item.percent);
    let group = groups.find(group => numeric(group.percent) === percent);
    if (!group) {
      group = { schools: [], percent };
      groups.push(group);
    }
    group.schools.push(...unique);
  }
  return groups;
}

function addResistanceEntry(container, data = {}) {
  const entry = document.createElement("div");
  entry.className = "resistanceEntry";
  entry.dataset.id = data.id || createId("resistance");

  const selector = document.createElement("details");
  selector.className = "resistanceSchoolPicker";
  const summary = document.createElement("summary");
  summary.className = "resistanceSchoolSummary";
  selector.appendChild(summary);

  const options = document.createElement("div");
  options.className = "resistanceSchoolOptions";
  const schools = Array.isArray(data.schools) ? data.schools : [data.school || "All Schools"];
  for (const school of ["All Schools", ...WIZARD_SCHOOLS]) {
    const label = document.createElement("label");
    label.className = "resistanceSchoolOption";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "resistanceSchoolCheck";
    check.value = school;
    check.checked = schools.includes(school);
    const text = document.createElement("span");
    text.textContent = school;
    label.append(check, text);
    options.appendChild(label);
  }
  selector.appendChild(options);

  const percent = document.createElement("input");
  percent.type = "number";
  percent.step = "any";
  percent.className = "resistInput";
  percent.value = data.percent ?? 0;
  percent.setAttribute("aria-label", "Resistance percentage");

  const sign = document.createElement("span");
  sign.textContent = "%";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "removeResistanceButton";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => {
    entry.remove();
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  });

  options.addEventListener("change", event => {
    if (!event.target.matches(".resistanceSchoolCheck")) return;
    const checkbox = event.target;
    if (checkbox.checked && checkbox.value === "All Schools") {
      options.querySelectorAll(".resistanceSchoolCheck").forEach(other => {
        if (other !== checkbox) other.checked = false;
      });
    } else if (checkbox.checked) {
      const all = options.querySelector('.resistanceSchoolCheck[value="All Schools"]');
      all.checked = false;
    }
    updateResistanceSchoolLabel(entry);
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  });

  entry.append(selector, percent, sign, remove);
  container.appendChild(entry);
  updateResistanceSchoolLabel(entry);
  return entry;
}

function resistanceForSchool(enemy, school) {
  const specific = enemy.resistances.find(entry => entry.schools.includes(school));
  if (specific) return specific.percent;
  const general = enemy.resistances.find(entry => entry.schools.includes("All Schools"));
  return general ? general.percent : 0;
}

function addWizard(data = {}) {
  const wizard = document.createElement("section");
  wizard.className = "newWizard";
  wizard.dataset.id = data.id || createId("wizard");

  const top = document.createElement("div");
  top.className = "wizardTop";

  const number = document.createElement("span");
  number.className = "wizardNumber";
  const dragHandle = document.createElement("button");
  dragHandle.type = "button";
  dragHandle.className = "wizardDragHandle";
  dragHandle.draggable = true;
  dragHandle.textContent = "⠿";
  dragHandle.title = "Drag to reorder wizards; use Up or Down when focused";
  dragHandle.setAttribute("aria-label", "Reorder wizard");
  dragHandle.addEventListener("keydown", event => {
    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const siblings = [...document.querySelectorAll(".newWizard")];
    const index = siblings.indexOf(wizard);
    const other = siblings[index + (event.key === "ArrowUp" ? -1 : 1)];
    if (other) reorderWizard(wizard, other, event.key === "ArrowUp");
    dragHandle.focus();
  });
  const addSpellButton = document.createElement("button");
  addSpellButton.type = "button";
  addSpellButton.className = "addSpellButton";
  addSpellButton.textContent = "+ Add Spell";
  addSpellButton.addEventListener("click", () => {
    setWizardMinimized(wizard, false);
    addExtraSpell(wizard);
  });

  const name = document.createElement("input");
  name.type = "text";
  name.className = "wizardName";
  name.placeholder = "Wizard Name";
  name.value = data.name || "";

  const school = createSchoolSelect(data.school || "Fire");
  school.className = "wizardSchool";
  school.setAttribute("aria-label", "Wizard school");

  const minimizeButton = document.createElement("button");
  minimizeButton.type = "button";
  minimizeButton.className = "minimizeWizardButton";
  minimizeButton.setAttribute("aria-expanded", "true");
  minimizeButton.textContent = "− Minimize";

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "deleteWizardButton";
  deleteButton.textContent = "Delete Wizard";

  const includeLabel = document.createElement("label");
  includeLabel.className = "includeToggle";
  const include = document.createElement("input");
  include.type = "checkbox";
  include.className = "wizardInclude";
  include.checked = data.included !== false;
  include.title = "Include this wizard in calculations";
  includeLabel.append(include, document.createTextNode("Include"));
  top.append(dragHandle, number, name, school, addSpellButton, includeLabel, minimizeButton, deleteButton);

  const body = document.createElement("div");
  body.className = "wizardBody";
  body.id = `wizard-body-${wizard.dataset.id}`;
  minimizeButton.setAttribute("aria-controls", body.id);

  const inputs = document.createElement("div");
  inputs.className = "inputContainer";
  inputs.append(
    makeNumberInput("spellDamageInput", data.spellDamage ?? 0, "Spell Damage"),
    makeNumberInput("pipAmountInput", data.pips ?? 1, "X-Pip Amount"),
    makeNumberInput("enchantInput", data.enchant ?? 0, "Enchant"),
    makeNumberInput("damagePercentInput", data.percentMod ?? 0, "Percent Mod (%)"),
    makeNumberInput("pierceInput", data.pierce ?? 0, "Pierce (%)")
  );

  const dotControls = document.createElement("div");
  dotControls.className = "dotControls";
  const dotLabel = document.createElement("label");
  dotLabel.className = "dotToggle";
  const dotCheckbox = document.createElement("input");
  dotCheckbox.type = "checkbox";
  dotCheckbox.className = "dotEnabled";
  dotCheckbox.checked = Boolean(data.dotEnabled);
  dotLabel.append(dotCheckbox, document.createTextNode("DoT"));

  const dotInput = makeNumberInput("dotDamageInput", data.dotDamage ?? 0, "DoT Base Damage");
  dotInput.classList.remove("dotDamageInput");
  dotInput.classList.add("dotDamageField");
  dotInput.hidden = !dotCheckbox.checked;
  dotCheckbox.addEventListener("change", () => {
    dotInput.hidden = !dotCheckbox.checked;
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  });
  dotControls.append(dotLabel, dotInput);

  const heading = document.createElement("h3");
  heading.textContent = "Assigned Blades";

  const zone = document.createElement("div");
  zone.className = "bladeDropZone";
  zone.dataset.zone = "wizard-blades";
  addBladeSectionLock(heading, zone);

  const hint = document.createElement("span");
  hint.className = "dropLabel dropHint";
  hint.textContent = "Drop blade templates here";
  zone.appendChild(hint);

  const layout = document.createElement("div");
  layout.className = "wizardModifierLayout";
  const bladePanel = document.createElement("div");
  bladePanel.className = "wizardBladePanel";
  bladePanel.append(heading, zone);
  const piercePanel = createPiercePanel(data.pierceModifiers);
  layout.append(bladePanel, piercePanel);
  const extraSpells = document.createElement("div");
  extraSpells.className = "extraSpellList";
  const primaryName = makeSpellNameInput(data.spellName, 1);
  primaryName.classList.add("primarySpellName");
  const primaryTop = document.createElement("div");
  primaryTop.className = "primarySpellTop";
  const primaryInclude = document.createElement("input");
  primaryInclude.type = "checkbox";
  primaryInclude.className = "primarySpellInclude";
  primaryInclude.setAttribute("aria-label", "Include Spell 1");
  const primaryLabel = document.createElement("label");
  primaryLabel.className = "includeToggle";
  primaryLabel.append(primaryInclude, document.createTextNode("Include"));
  primaryTop.append(primaryName, primaryLabel);
  body.append(primaryTop, inputs, dotControls, layout, extraSpells);
  wizard.append(top, body);
  document.getElementById("wizardList").appendChild(wizard);

  (data.blades || []).forEach(blade => {
    zone.appendChild(createAssignedModifier("blade", blade));
  });
  updateDropHint(zone);
  setPrimarySpellIncluded(wizard, data.primarySpellIncluded !== false);
  (data.extraSpells || []).forEach(spell => addExtraSpell(wizard, spell, true));
  updateEffectivePierce(wizard);

  minimizeButton.addEventListener("click", () => {
    setWizardMinimized(wizard, !wizard.classList.contains("wizardCollapsed"));
    saveCalculatorData();
  });

  deleteButton.addEventListener("click", () => {
    confirmWizardDeletion(() => {
      forgetSpells([wizard.dataset.id, ...[...wizard.querySelectorAll(".extraSpell")].map(spell => spell.dataset.id)]);
      wizard.remove();
      renumberWizards();
      refreshStructure(allWizardsMode);
    });
  });

  setWizardMinimized(wizard, Boolean(data.collapsed));
  renumberWizards();
  refreshStructure(allWizardsMode);
}

function createPiercePanel(modifiers = []) {
  const piercePanel = document.createElement("div");
  piercePanel.className = "wizardPiercePanel";
  const pierceHeading = document.createElement("h3");
  pierceHeading.textContent = "Assigned Pierce";
  const pierceZone = document.createElement("div");
  pierceZone.className = "pierceDropZone";
  const pierceHint = document.createElement("span");
  pierceHint.className = "dropLabel dropHint";
  pierceHint.textContent = "Drop blade template";
  pierceZone.append(pierceHint);
  (modifiers || []).forEach(item => pierceZone.append(createAssignedModifier("pierce", item)));
  updateDropHint(pierceZone);
  const effective = document.createElement("span");
  effective.className = "effectivePierce";
  piercePanel.append(pierceHeading, pierceZone, effective);
  return piercePanel;
}

function serializePierce(zone) {
  return [...zone.querySelectorAll(".assignedPierce")].map(card => ({
    id: card.dataset.id, sourceId: card.dataset.sourceId,
    percent: card.querySelector(".modifierPercent").value,
    name: card.querySelector(".assignedModifierName").value
  }));
}

function serializeBlades(zone) {
  return [...zone.querySelectorAll(".assignedBlade")].map(card => ({
    id: card.dataset.id, sourceId: card.dataset.sourceId,
    percent: card.querySelector(".modifierPercent").value,
    name: card.querySelector(".assignedModifierName").value
  }));
}

function makeSpellNameInput(value, number) {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "spellNameInput";
  input.value = value ?? "";
  input.placeholder = `Spell ${number}`;
  input.setAttribute("aria-label", `Spell ${number} name`);
  return input;
}

function addExtraSpell(wizard, data = {}, restoring = false) {
  const spell = document.createElement("section");
  spell.className = "extraSpell";
  spell.dataset.id = data.id || createId("spell");
  const top = document.createElement("div");
  top.className = "extraSpellTop";
  const title = makeSpellNameInput(data.name, 2);
  title.classList.add("extraSpellTitle");
  const include = document.createElement("input");
  include.type = "checkbox";
  include.className = "extraSpellInclude";
  include.checked = data.included !== false;
  const label = document.createElement("label");
  label.className = "includeToggle";
  label.append(include, document.createTextNode("Include"));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "deleteSpellButton";
  remove.textContent = "Delete Spell";
  remove.addEventListener("click", () => {
    forgetSpells([spell.dataset.id]);
    spell.remove();
    renumberSpells(wizard);
    refreshStructure(true);
  });
  top.append(title, label, remove);

  const body = document.createElement("div");
  body.className = "extraSpellBody";
  body.id = `spell-body-${spell.dataset.id}`;
  include.setAttribute("aria-controls", body.id);
  const inputs = document.createElement("div");
  inputs.className = "inputContainer extraSpellInputs";
  inputs.append(
    makeNumberInput("spellDamageInput", data.spellDamage ?? 0, "Spell Damage"),
    makeNumberInput("pipAmountInput", data.pips ?? 1, "X-Pip Amount"),
    makeNumberInput("enchantInput", data.enchant ?? 0, "Enchant")
  );
  const dotControls = document.createElement("div");
  dotControls.className = "dotControls";
  const dotLabel = document.createElement("label");
  dotLabel.className = "dotToggle";
  const dot = document.createElement("input");
  dot.type = "checkbox";
  dot.className = "dotEnabled";
  dot.checked = Boolean(data.dotEnabled);
  dotLabel.append(dot, document.createTextNode("DoT"));
  const dotInput = makeNumberInput("dotDamageInput", data.dotDamage ?? 0, "DoT Base Damage");
  dotInput.classList.add("dotDamageField");
  dotInput.hidden = !dot.checked;
  dot.addEventListener("change", () => {
    dotInput.hidden = !dot.checked;
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  });
  dotControls.append(dotLabel, dotInput);
  const heading = document.createElement("h3");
  heading.textContent = "Assigned Blades";
  const zone = document.createElement("div");
  zone.className = "bladeDropZone extraSpellBladeZone";
  zone.dataset.zone = "wizard-blades";
  addBladeSectionLock(heading, zone);
  const hint = document.createElement("span");
  hint.className = "dropLabel dropHint";
  hint.textContent = "Drop blade templates here";
  zone.appendChild(hint);
  (data.blades || []).forEach(blade => zone.appendChild(createAssignedModifier("blade", blade)));
  updateDropHint(zone);
  const layout = document.createElement("div");
  layout.className = "wizardModifierLayout";
  const bladePanel = document.createElement("div");
  bladePanel.className = "wizardBladePanel";
  bladePanel.append(heading, zone);
  layout.append(bladePanel, createPiercePanel(data.pierceModifiers));
  body.append(inputs, dotControls, layout);
  spell.append(top, body);
  wizard.querySelector(".extraSpellList").appendChild(spell);
  setExtraSpellIncluded(spell, include.checked);
  renumberSpells(wizard);
  if (!restoring) refreshStructure(true);
  return spell;
}

function setPrimarySpellIncluded(wizard, included) {
  wizard.querySelector(".primarySpellInclude").checked = included;
  const body = wizard.querySelector(".wizardBody");
  for (const selector of [".spellDamageInput", ".pipAmountInput", ".enchantInput"]) {
    body.querySelector(selector).closest("label").hidden = !included;
  }
  body.querySelector(".dotControls").hidden = !included;
  body.querySelector(".wizardBladePanel").hidden = !included;
  wizard.classList.toggle("primarySpellCollapsed", !included);
}

function setExtraSpellIncluded(spell, included) {
  spell.querySelector(".extraSpellInclude").checked = included;
  spell.querySelector(".extraSpellBody").hidden = !included;
  spell.classList.toggle("extraSpellCollapsed", !included);
}

function renumberSpells(wizard) {
  [...wizard.querySelectorAll(".extraSpell")].forEach((spell, i) => {
    const input = spell.querySelector(".extraSpellTitle");
    input.placeholder = `Spell ${i + 2}`;
    input.setAttribute("aria-label", `Spell ${i + 2} name`);
  });
}

function forgetSpells(ids) {
  document.querySelectorAll(".enemyRow").forEach(row => ids.forEach(id => row.prioritySpellIds.delete(id)));
  for (const selections of [savedMatchupSelections, inactiveMatchupSelections]) {
    Object.keys(selections).forEach(key => {
      if (ids.includes(key.split("::")[0])) delete selections[key];
    });
  }
}

function reorderWizard(wizard, target, before) {
  const list = document.getElementById("wizardList");
  if (wizard === target || wizard.parentElement !== list || (target && target.parentElement !== list)) return;
  if (target) list.insertBefore(wizard, before ? target : target.nextSibling);
  else list.appendChild(wizard);
  renumberWizards();
  refreshStructure(allWizardsMode);
}

function setWizardMinimized(wizard, minimized) {
  wizard.classList.toggle("wizardCollapsed", minimized);

  const body = wizard.querySelector(".wizardBody");
  const button = wizard.querySelector(".minimizeWizardButton");

  body.hidden = minimized;
  button.textContent = minimized ? "+ Expand" : "− Minimize";
  button.setAttribute("aria-expanded", String(!minimized));
}

function renumberWizards() {
  [...document.querySelectorAll(".newWizard")].forEach((wizard, index) => {
    wizard.querySelector(".wizardNumber").textContent = `Wizard ${index + 1}`;
  });
}

function newBlade(data = {}) {
  document.getElementById("bladeList").appendChild(createTemplate("blade", data));
  saveCalculatorData();
}

function newTrap(data = {}) {
  document.getElementById("trapList").appendChild(createTemplate("trap", data));
  saveCalculatorData();
}

function createTemplate(type, data = {}) {
  const card = document.createElement("div");
  card.className = `modifierCard template${type === "blade" ? "Blade" : "Trap"}`;
  card.draggable = false;
  card.dataset.id = data.id || createId(type);
  card.dataset.type = type;

  const title = document.createElement("span");
  title.className = "modifierCaption templateDragHandle";
  title.draggable = true;
  title.title = "Drag to reorder templates or copy to assigned modifiers";
  title.textContent = type === "blade" ? "⠿ Blade template" : "⠿ Trap template";
  const name = document.createElement("input");
  name.type = "text";
  name.className = "assignedModifierName templateModifierName";
  name.placeholder = type === "pierce" ? "Pierce name" : type === "blade" ? "Blade name" : "Trap name";
  name.setAttribute("aria-label", name.placeholder);
  name.maxLength = 60;
  name.value = data.name ?? "";

  const percent = document.createElement("input");
  percent.type = "number";
  percent.step = "any";
  percent.className = "modifierPercent";
  percent.placeholder = "%";
  percent.value = data.percent ?? "";

  const caption = document.createElement("span");
  caption.className = "modifierCaption";
  caption.textContent = "Percent";

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "deleteButton";
  remove.textContent = "Delete";
  const percentField = document.createElement("div");
  percentField.className = "modifierPercentField";
  const sign = document.createElement("span");
  sign.textContent = "%";
  percentField.append(percent, sign);

  card.append(title, name, percentField, remove);
  return card;
}

function createAssignedModifier(type, data = {}) {
  const card = document.createElement("div");
  card.className = `modifierCard assigned${type === "pierce" ? "Pierce" : type === "blade" ? "Blade" : "Trap"}`;
  card.dataset.id = data.id || createId(`assigned-${type}`);
  card.dataset.sourceId = data.sourceId || "";
  card.dataset.type = type;

  const handle = document.createElement("span");
  handle.className = "reorderHandle";
  handle.draggable = true;
  handle.title = "Drag to reorder or move to another matching dropbox";
  handle.textContent = "⠿ Move";

  const name = document.createElement("input");
  name.type = "text";
  name.className = "assignedModifierName";
  name.placeholder = type === "pierce" ? "Pierce name" : type === "blade" ? "Blade name" : "Trap name";
  name.setAttribute("aria-label", type === "pierce" ? "Assigned pierce name" : type === "blade" ? "Assigned blade name" : "Assigned trap name");
  name.maxLength = 60;
  name.value = data.name ?? "";

  const percent = document.createElement("input");
  percent.type = "number";
  percent.step = "any";
  percent.className = "modifierPercent";
  percent.placeholder = "%";
  percent.value = data.percent ?? "";

  const percentField = document.createElement("div");
  percentField.className = "modifierPercentField";
  const sign = document.createElement("span");
  sign.textContent = "%";
  {
    const lockAll = document.createElement("button");
    lockAll.type = "button";
    lockAll.textContent = "−";
    lockAll.addEventListener("click", () => lockAllAssignedModifiers(lockAll));
    lockAll.className = "lockAllModifiers";
    lockAll.title = "Disable all matchup checkboxes; click again when all are locked to make them available";
    lockAll.setAttribute("aria-label", lockAll.title);
    percentField.appendChild(lockAll);
  }
  percentField.append(percent, sign);

  const choices = document.createElement("div");
  choices.className = "assignedSelections";

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "deleteButton";
  remove.textContent = "Remove";

  card.append(handle, name, percentField);
  card.append(choices);
  card.append(remove);
  const copy = document.createElement("span");
  copy.className = "copyModifierHandle";
  copy.draggable = true;
  copy.textContent = "⧉";
  copy.title = "Drag to copy this modifier into a matching dropbox";
  copy.setAttribute("aria-label", copy.title);
  card.append(copy);
  return card;
}

function addEnemy(data = {}) {
  const row = document.createElement("div");
  row.className = "enemyRow";
  row.dataset.id = data.id || createId("enemy");
  row.prioritySpellIds = new Set(Array.isArray(data.prioritySpellIds) ? data.prioritySpellIds : []);

  const top = document.createElement("div");
  top.className = "enemyTop";

  const name = document.createElement("input");
  name.type = "text";
  name.className = "enemyNameInput";
  name.placeholder = "Enemy Name";
  name.value = data.name || "";

  const minimizeButton = document.createElement("button");
  minimizeButton.type = "button";
  minimizeButton.className = "minimizeEnemyButton";
  minimizeButton.setAttribute("aria-expanded", "true");
  minimizeButton.textContent = "− Minimize";

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "deleteEnemyButton";
  deleteButton.textContent = "Delete Enemy";
  const includeLabel = document.createElement("label");
  includeLabel.className = "includeToggle";
  const include = document.createElement("input");
  include.type = "checkbox";
  include.className = "enemyInclude";
  include.checked = data.included !== false;
  include.title = "Include this enemy in calculations";
  includeLabel.append(include, document.createTextNode("Include"));
  top.append(name, includeLabel, minimizeButton, deleteButton);

  const body = document.createElement("div");
  body.className = "enemyBody";
  body.id = `enemy-body-${row.dataset.id}`;
  minimizeButton.setAttribute("aria-controls", body.id);

  const enemy = document.createElement("section");
  enemy.className = "newEnemy";

  const healthLabel = document.createElement("label");
  healthLabel.className = "enemyField";
  healthLabel.append("Health");
  const health = document.createElement("input");
  health.type = "number";
  health.min = "0";
  health.step = "any";
  health.className = "healthInput";
  health.value = data.health ?? 0;
  healthLabel.appendChild(health);

  const resistanceBlock = document.createElement("div");
  resistanceBlock.className = "resistanceBlock";
  const resistanceHeader = document.createElement("div");
  resistanceHeader.className = "resistanceHeader";
  const resistanceTitle = document.createElement("span");
  resistanceTitle.textContent = "School Resistances";
  const addResistanceButton = document.createElement("button");
  addResistanceButton.type = "button";
  addResistanceButton.textContent = "+ Add Resistance";
  const resistanceList = document.createElement("div");
  resistanceList.className = "resistanceList";
  addResistanceButton.addEventListener("click", () => {
    addResistanceEntry(resistanceList, { schools: ["All Schools"], percent: 0 });
    if (calculationHasRun) refreshMatchupOutputs();
    saveCalculatorData();
  });
  resistanceHeader.append(resistanceTitle, addResistanceButton);
  resistanceBlock.append(resistanceHeader, resistanceList);
  const existingResistances = Array.isArray(data.resistances)
    ? data.resistances
    : [{ school: "All Schools", percent: data.resist ?? 0 }];
  // Modern saves retain distinct rows and stable IDs for collaboration.
  const rows = existingResistances.every(item => item.id) ? existingResistances : normalizeResistanceEntries(existingResistances);
  rows.forEach(item => addResistanceEntry(resistanceList, item));
  const priority = document.createElement("div");
  priority.className = "priorityBlock";
  priority.hidden = true;
  const priorityTitle = document.createElement("strong");
  priorityTitle.textContent = "Priority";
  const priorityList = document.createElement("div");
  priorityList.className = "priorityList";
  priority.append(priorityTitle, priorityList);
  enemy.append(healthLabel, resistanceBlock, priority);

  const zone = document.createElement("div");
  zone.className = "enemyTrapDropZone trapDropZone";
  zone.dataset.zone = "enemy-traps";
  const hint = document.createElement("span");
  hint.className = "dropLabel dropHint";
  hint.textContent = "Drop trap templates here";
  zone.appendChild(hint);
  (data.traps || []).forEach(trap => zone.appendChild(createAssignedModifier("trap", trap)));
  updateDropHint(zone);

  body.append(enemy, zone);
  row.append(top, body);
  document.getElementById("enemyList").appendChild(row);

  minimizeButton.addEventListener("click", () => {
    setEnemyMinimized(row, !row.classList.contains("enemyCollapsed"));
    saveCalculatorData();
  });

  deleteButton.addEventListener("click", () => {
    row.remove();
    if (calculationHasRun) renderAllMatchups(false);
    else synchronizeAssignedCheckboxes();
    saveCalculatorData();
  });

  setEnemyMinimized(row, Boolean(data.collapsed));
  if (!initializing && allWizardsMode && calculationHasRun) renderAllMatchups(false);
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

function setEnemyMinimized(row, minimized) {
  row.classList.toggle("enemyCollapsed", minimized);
  const body = row.querySelector(".enemyBody");
  const button = row.querySelector(".minimizeEnemyButton");
  body.hidden = minimized;
  button.textContent = minimized ? "+ Expand" : "− Minimize";
  button.setAttribute("aria-expanded", String(!minimized));
}

function handleDeleteClick(event) {
  const button = event.target.closest(".deleteButton");
  if (!button) return;
  event.preventDefault();
  const card = button.closest(".modifierCard");
  if (!card) return;
  const parent = card.parentElement;
  if (calculationHasRun) savedMatchupSelections = getCurrentSelections();
  card.remove();
  updateDropHint(parent);
  if (calculationHasRun) renderAllMatchups(false);
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

document.addEventListener("click", handleDeleteClick);

function handleDragStart(event) {
  const wizard = event.target.closest(".wizardDragHandle")?.closest(".newWizard");
  if (wizard) {
    wizard.classList.add("wizardDragging");
    event.dataTransfer.setData("text/plain", wizard.dataset.id);
    event.dataTransfer.effectAllowed = "move";
    return;
  }
  const handle = event.target.closest(".reorderHandle, .copyModifierHandle");
  const assigned = handle?.closest(".assignedBlade, .assignedTrap, .assignedPierce");
  const template = event.target.closest(".templateDragHandle")?.closest(".templateBlade, .templateTrap");
  const card = assigned || template;
  if (!card) {
    event.preventDefault();
    return;
  }

  card.classList.add("dragging");
  card.classList.toggle("copyDragging", Boolean(handle?.matches(".copyModifierHandle")));
  event.dataTransfer.setData("text/plain", card.dataset.type);
  event.dataTransfer.effectAllowed = assigned ? (card.classList.contains("copyDragging") ? "copy" : "move") : "copyMove";
}

function handleDragEnd(event) {
  document.querySelectorAll(".wizardDragging").forEach(card => card.classList.remove("wizardDragging"));
  document.querySelectorAll(".modifierCard.dragging").forEach(card => card.classList.remove("dragging", "copyDragging"));
  document.querySelectorAll(".dragOver").forEach(zone => zone.classList.remove("dragOver"));
  document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(card => {
    card.classList.remove("reorderBefore", "reorderAfter");
  });
}

function getReorderTarget(event, zone) {
  const card = event.target.closest(".assignedBlade, .assignedTrap, .assignedPierce, .templateBlade, .templateTrap");
  if (!card || card.parentElement !== zone || card.classList.contains("dragging")) return null;
  const midpoint = card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2;
  return { card, before: event.clientX < midpoint };
}

function isTemplateList(zone) {
  return zone.classList.contains("templateList");
}

function canDropModifier(card, zone) {
  if (!card || !zone) return false;
  if (isTemplateList(zone)) return card.parentElement === zone;
  const assigned = card.matches(".assignedBlade, .assignedTrap, .assignedPierce");
  if (zone.classList.contains("pierceDropZone")) {
    return card.matches(".templateBlade") || card.matches(".assignedPierce");
  }
  if (card.dataset.type === "pierce") return false;
  const correctType = card.dataset.type === "blade"
    ? zone.classList.contains("bladeDropZone")
    : zone.classList.contains("enemyTrapDropZone");
  return correctType;
}

function handleDragOver(event) {
  const wizard = document.querySelector(".wizardDragging");
  if (wizard) {
    if (!event.target.closest("#wizardList")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(card => card.classList.remove("reorderBefore", "reorderAfter"));
    const target = event.target.closest(".newWizard");
    if (target && target !== wizard) {
      const rect = target.getBoundingClientRect();
      target.classList.add(event.clientY < rect.top + rect.height / 2 ? "reorderBefore" : "reorderAfter");
    }
    return;
  }
  const zone = event.target.closest(".bladeDropZone, .enemyTrapDropZone, .pierceDropZone, .templateList");
  if (!zone) return;
  const dragged = document.querySelector(".modifierCard.dragging");
  if (!dragged) return;
  if (!canDropModifier(dragged, zone)) return;
  const isAssigned = dragged.matches(".assignedBlade, .assignedTrap, .assignedPierce");
  const isMove = (isAssigned && !dragged.classList.contains("copyDragging")) || isTemplateList(zone);

  event.preventDefault();
  zone.classList.add("dragOver");
  event.dataTransfer.dropEffect = isMove ? "move" : "copy";
  document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(card =>
    card.classList.remove("reorderBefore", "reorderAfter"));
  if (isMove) {
    const target = getReorderTarget(event, zone);
    if (target) target.card.classList.add(target.before ? "reorderBefore" : "reorderAfter");
  }
}

function handleDragLeave(event) {
  const zone = event.target.closest(".bladeDropZone, .enemyTrapDropZone, .pierceDropZone, .templateList");
  if (zone && !zone.contains(event.relatedTarget)) {
    zone.classList.remove("dragOver");
    zone.querySelectorAll(".reorderBefore, .reorderAfter").forEach(card =>
      card.classList.remove("reorderBefore", "reorderAfter"));
  }
}

function handleDrop(event) {
  const wizard = document.querySelector(".wizardDragging");
  if (wizard) {
    if (!event.target.closest("#wizardList")) return;
    event.preventDefault();
    const target = event.target.closest(".newWizard");
    const rect = target?.getBoundingClientRect();
    handleDragEnd(event);
    reorderWizard(wizard, target, rect ? event.clientY < rect.top + rect.height / 2 : false);
    return;
  }
  const zone = event.target.closest(".bladeDropZone, .enemyTrapDropZone, .pierceDropZone, .templateList");
  if (!zone) return;
  const dragged = document.querySelector(".modifierCard.dragging");
  if (!dragged) return;
  if (!canDropModifier(dragged, zone)) return;
  const type = dragged.dataset.type;
  const isAssigned = dragged.matches(".assignedBlade, .assignedTrap, .assignedPierce");
  const templateMove = isTemplateList(zone);

  event.preventDefault();
  const target = getReorderTarget(event, zone);
  if (event.target.closest(".modifierCard") === dragged) { handleDragEnd(event); return; }
  const sourceZone = dragged.parentElement;
  if ((isAssigned && !dragged.classList.contains("copyDragging")) || templateMove) {
    if (target) {
      zone.insertBefore(dragged, target.before ? target.card : target.card.nextSibling);
    } else {
      zone.appendChild(dragged);
    }
  } else {
    const newCard = createAssignedModifier(zone.classList.contains("pierceDropZone") ? "pierce" : type, {
      sourceId: isAssigned ? dragged.dataset.sourceId : dragged.dataset.id,
      name: dragged.querySelector(".templateModifierName, .assignedModifierName").value,
      percent: dragged.querySelector(".modifierPercent").value
    });
    if (target) zone.insertBefore(newCard, target.before ? target.card : target.card.nextSibling);
    else zone.appendChild(newCard);
  }

  handleDragEnd(event);
  if (templateMove) { saveCalculatorData(); return; }
  updateDropHint(sourceZone);
  updateDropHint(zone);
  // The priority calculation depends on DOM order, so update it immediately.
  if (calculationHasRun) calculateDamage(true);
  else synchronizeAssignedCheckboxes();
  saveCalculatorData();
}

function updateDropHint(zone) {
  if (!zone) return;
  const selector = zone.classList.contains("pierceDropZone") ? ".assignedPierce" : zone.classList.contains("bladeDropZone") ? ".assignedBlade" : ".assignedTrap";
  const hint = zone.querySelector(".dropHint");
  if (hint) hint.style.display = zone.querySelectorAll(selector).length ? "none" : "block";
}

function effectivePierce(wizard, selectedIds) {
  return wizard.pierce + (wizard.pierceModifiers || []).filter(item => selectedIds.has(item.id)).reduce((sum, item) => sum + item.percent, 0);
}
function readPierceModifiers(zone) {
  return [...zone.querySelectorAll(".assignedPierce")].map(card => ({
    id: card.dataset.id, percent: numeric(card.querySelector(".modifierPercent").value)
  }));
}

function updateEffectivePierce(element) {
  const basePierce = numeric(element.querySelector(".pierceInput").value);
  const enemies = [...document.querySelectorAll(".enemyRow")].filter(el => el.querySelector(".enemyInclude").checked).map(getEnemyData);
  const scopes = [
    { id: element.dataset.id, panel: element.querySelector(":scope > .wizardBody > .wizardModifierLayout .wizardPiercePanel") },
    ...[...element.querySelectorAll(".extraSpell")].map(spell => ({
      id: spell.dataset.id, panel: spell.querySelector(".wizardPiercePanel")
    }))
  ];
  for (const {id, panel} of scopes) {
    const label = panel.querySelector(".effectivePierce");
    const spell = { id, pierce: basePierce, pierceModifiers: readPierceModifiers(panel.querySelector(".pierceDropZone")) };
    label.textContent = enemies.length ? enemies.map((enemy, i) => {
      const state = savedMatchupSelections[matchupKey(spell, enemy)] || {};
      const ids = new Set(Object.keys(state).filter(id => state[id] === true));
      return `E${i + 1}: ${formatNumber(effectivePierce(spell, ids))}%`;
    }).join(" · ") : `Base pierce: ${formatNumber(basePierce)}%`;
  }
}
function getWizardData(element) {
  const index = [...document.querySelectorAll(".newWizard")].indexOf(element);
  return {
    element, id: element.dataset.id, index,
    name: element.querySelector(".wizardName").value.trim() || `Wizard ${index + 1}`,
    school: element.querySelector(".wizardSchool").value,
    spellDamage: numeric(element.querySelector(".spellDamageInput").value),
    pips: numeric(element.querySelector(".pipAmountInput").value, 1),
    enchant: numeric(element.querySelector(".enchantInput").value),
    percentMod: numeric(element.querySelector(".damagePercentInput").value),
    pierce: numeric(element.querySelector(".pierceInput").value),
    pierceZone: element.querySelector(":scope > .wizardBody > .wizardModifierLayout .pierceDropZone"),
    pierceModifiers: readPierceModifiers(element.querySelector(":scope > .wizardBody > .wizardModifierLayout .pierceDropZone")),
    dotEnabled: element.querySelector(".dotEnabled").checked,
    dotDamage: numeric(element.querySelector("input.dotDamageInput").value),
    blades: [...element.querySelector(".wizardBladePanel .bladeDropZone").querySelectorAll(".assignedBlade")].map(card => ({
      id: card.dataset.id,
      percent: numeric(card.querySelector(".modifierPercent").value),
      label: card.querySelector(".assignedModifierName").value.trim() || `Blade ${formatPercent(card.querySelector(".modifierPercent").value)}`
    }))
  };
}


function getCombatSpells() {
  return [...document.querySelectorAll(".newWizard")]
    .filter(element => element.querySelector(".wizardInclude").checked)
    .flatMap(element => {
      const wizard = getWizardData(element);
      const extras = [...element.querySelectorAll(".extraSpell")];
      const primary = {
        ...wizard, wizardId: wizard.id, wizardName: wizard.name, spellIndex: 0,
        name: `${wizard.name} · ${element.querySelector(".primarySpellName").value.trim() || "Spell 1"}`,
        bladeZone: element.querySelector(".wizardBladePanel .bladeDropZone"),
        hasExtraSpells: extras.length > 0
      };
      return [...(element.querySelector(".primarySpellInclude").checked ? [primary] : []), ...extras.map((spell, i) => ({
        ...wizard, id: spell.dataset.id, wizardId: wizard.id, wizardName: wizard.name,
        spellIndex: i + 1, name: `${wizard.name} · ${spell.querySelector(".spellNameInput").value.trim() || `Spell ${i + 2}`}`,
        hasExtraSpells: true, bladeZone: spell.querySelector(".bladeDropZone"),
        pierceZone: spell.querySelector(".pierceDropZone"),
        pierceModifiers: readPierceModifiers(spell.querySelector(".pierceDropZone")),
        included: spell.querySelector(".extraSpellInclude").checked,
        spellDamage: numeric(spell.querySelector(".spellDamageInput").value),
        pips: numeric(spell.querySelector(".pipAmountInput").value, 1),
        enchant: numeric(spell.querySelector(".enchantInput").value),
        dotEnabled: spell.querySelector(".dotEnabled").checked,
        dotDamage: numeric(spell.querySelector("input.dotDamageInput").value),
        blades: [...spell.querySelectorAll(".assignedBlade")].map(card => ({
          id: card.dataset.id, percent: numeric(card.querySelector(".modifierPercent").value),
          label: card.querySelector(".assignedModifierName").value.trim() || `Blade ${formatPercent(card.querySelector(".modifierPercent").value)}`
        }))
      })).filter(spell => spell.included)];
    });
}

// The first enabled spell represents a wizard for round-robin turn order.
function wizardRepresentatives(spells) {
  const seen = new Set();
  return spells.filter(spell => {
    const id = spell.wizardId || spell.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function matchupKey(spell, enemy) {
  return `${spell.id}::${enemy.id}`;
}

function isPrioritySpell(spell, enemy) {
  return (enemy.prioritySpellIds || []).includes(spell.id);
}

// Priority assignments reserve enabled spells across all included enemies.
function eligibleSpellsForEnemy(spells, enemy, enemies) {
  const priority = spells.filter(spell => isPrioritySpell(spell, enemy));
  if (priority.length) return priority;
  return spells.filter(spell => !enemies.some(target => isPrioritySpell(spell, target)));
}

function selectedIdsForSpell(spell, enemy) {
  const state = savedMatchupSelections[matchupKey(spell, enemy)] || {};
  return new Set([
    ...spell.blades.filter(item => state[item.id] === true).map(item => item.id),
    ...enemy.traps.filter(item => state[item.id] === true).map(item => item.id),
    ...spell.pierceModifiers.filter(item => state[item.id] === true).map(item => item.id)
  ]);
}

function spellCaption(spell) {
  return `W${spell.index + 1}${spell.hasExtraSpells ? ` S${spell.spellIndex + 1}` : ""}: ${spell.wizardName}`;
}

function updatePriorityControls(spells) {
  document.querySelectorAll(".enemyRow").forEach(row => {
    const block = row.querySelector(".priorityBlock");
    block.hidden = false;
    const list = block.querySelector(".priorityList");
    list.replaceChildren();
    for (const spell of spells) {
      const label = document.createElement("label");
      label.className = "priorityOption";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "priorityCheck";
      check.dataset.spellId = spell.id;
      check.checked = row.prioritySpellIds.has(spell.id);
      const text = document.createElement("span");
      text.textContent = spell.name;
      text.title = spell.name;
      label.append(check, text);
      list.appendChild(label);
    }
  });
}

function getEnemyData(row) {
  const index = [...document.querySelectorAll(".enemyRow")].indexOf(row);
  return {
    element: row, id: row.dataset.id, prioritySpellIds: [...(row.prioritySpellIds || [])],
    name: row.querySelector(".enemyNameInput").value.trim() || `Enemy ${index + 1}`,
    health: Math.max(0, numeric(row.querySelector(".healthInput").value)),
    resistances: [...row.querySelectorAll(".resistanceEntry")].map(entry => ({
      schools: selectedResistanceSchools(entry),
      percent: numeric(entry.querySelector(".resistInput").value)
    })),
    traps: [...row.querySelectorAll(".assignedTrap")].map(card => ({
      id: card.dataset.id,
      percent: numeric(card.querySelector(".modifierPercent").value),
      label: card.querySelector(".assignedModifierName").value.trim() || `Trap ${formatPercent(card.querySelector(".modifierPercent").value)}`
    }))
  };
}

function getEnchantSplit(wizard) {
  const hasDirectDamage = wizard.spellDamage * wizard.pips > 0;
  if (!wizard.dotEnabled) {
    return { directEnchant: wizard.enchant, dotEnchant: 0 };
  }
  if (hasDirectDamage) {
    return { directEnchant: wizard.enchant / 2, dotEnchant: wizard.enchant / 2 };
  }
  return { directEnchant: 0, dotEnchant: wizard.enchant };
}

function baseDamage(wizard) {
  const { directEnchant } = getEnchantSplit(wizard);
  return ((wizard.spellDamage * wizard.pips) + directEnchant) *
    (1 + wizard.percentMod / 100);
}

function resistanceMultiplier(wizard, enemy) {
  return Math.max(0, 1 - (resistanceForSchool(enemy, wizard.school) - wizard.pierce) / 100);
}

function dotDamageForMatchup(wizard, enemy, selectedIds) {
  if (!wizard.dotEnabled) return 0;
  const { dotEnchant } = getEnchantSplit(wizard);
  const dotBase = (wizard.dotDamage + dotEnchant) * (1 + wizard.percentMod / 100);
  return applyModifiers(dotBase, wizard.blades.filter(item => selectedIds.has(item.id))) *
    resistanceMultiplier(wizard, enemy);
}

function combinedDamageForMatchup(wizard, enemy, selectedIds) {
  wizard = { ...wizard, pierce: effectivePierce(wizard, selectedIds) };
  const modifiers = [...wizard.blades, ...enemy.traps].filter(item => selectedIds.has(item.id));
  const direct = applyModifiers(baseDamage(wizard), modifiers) * resistanceMultiplier(wizard, enemy);
  return direct + dotDamageForMatchup(wizard, enemy, selectedIds);
}

function applyModifiers(base, modifiers) {
  return modifiers.reduce((damage, modifier) => damage * (1 + modifier.percent / 100), base);
}

function getCurrentSelections() {
  return savedMatchupSelections;
}

function synchronizeAssignedCheckboxes() {
  if (initializing) return;
  const spells = getCombatSpells();
  const enemies = [...document.querySelectorAll(".enemyRow")].filter(el => el.querySelector(".enemyInclude").checked).map(getEnemyData);
  updatePriorityControls(spells);
  document.querySelectorAll(".assignedSelections").forEach(area => area.replaceChildren());

  for (const spell of spells) {
    // Each enabled spell has its own blade and pierce matchup state.
    const cards = [...spell.bladeZone.querySelectorAll(".assignedBlade"), ...spell.pierceZone.querySelectorAll(".assignedPierce")];
    for (const card of cards) {
      const area = card.querySelector(".assignedSelections");
      enemies.forEach((enemy, index) => area.appendChild(makeAssignedCheckbox(
        card.dataset.id, spell, enemy, `E${index + 1}: ${enemy.name}`
      )));
    }
  }
  for (const enemy of enemies) {
    enemy.element.querySelectorAll(".assignedTrap").forEach(card => {
      const area = card.querySelector(".assignedSelections");
      spells.forEach(spell => area.appendChild(makeAssignedCheckbox(card.dataset.id, spell, enemy, spellCaption(spell))));
    });
  }
  document.querySelectorAll(".assignedBlade, .assignedTrap, .assignedPierce").forEach(updateLockAllControl);
}

function updateLockAllControl(card) {
  const control = card?.querySelector(".lockAllModifiers");
  if (!control) return;
  const checks = [...card.querySelectorAll(".assignedCheck")];
  const locked = checks.filter(check => check.classList.contains("modifierLocked")).length;
  control.disabled = checks.length === 0;
  control.setAttribute("aria-pressed", String(checks.length > 0 && locked === checks.length));
}

function makeAssignedCheckbox(modifierId, wizard, enemy, text) {
  const key = `${wizard.id}::${enemy.id}`;
  const label = document.createElement("label");
  label.className = "assignedSelection";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = `assignedCheck wizardColor-${WIZARD_COLORS[wizard.index % 4]}`;
  checkbox.dataset.matchupKey = key;
  checkbox.dataset.modifierId = modifierId;
  checkbox.dataset.caption = text;
  paintAssignedCheckbox(checkbox, savedMatchupSelections[key]?.[modifierId]);

  const caption = document.createElement("span");
  caption.textContent = text;
  label.append(checkbox, caption);
  return label;
}

function paintAssignedCheckbox(checkbox, state) {
  checkbox.checked = state === true;
  checkbox.indeterminate = state === "locked";
  checkbox.classList.toggle("modifierLocked", state === "locked");
  checkbox.title = `${checkbox.dataset.caption || ""}${state === "locked" ? " — Locked out; click to unlock" : ""}`;
}

function calculateDamage(shouldOptimize = true) {
  calculationHasRun = true;

  renderAllMatchups(shouldOptimize);
  saveCalculatorData();
}

function renderAllMatchups(shouldOptimize) {
  const results = document.getElementById("results");
  results.replaceChildren();
  const spells = getCombatSpells();
  const enemies = [...document.querySelectorAll(".enemyRow")].filter(el => el.querySelector(".enemyInclude").checked).map(getEnemyData);

  if (!spells.length || !enemies.length) {
    synchronizeAssignedCheckboxes();
    appendEmpty(results, "Include at least one spell on an included wizard and one enemy to calculate damage.");
    return;
  }
  if (shouldOptimize) {
    for (const enemy of enemies) {
      const selected = chooseOrderedModifiers(spells, enemy, enemies);
      for (const spell of spells) {
        const key = matchupKey(spell, enemy);
        const previous = savedMatchupSelections[key] || {};
        const modifiers = [...spell.pierceModifiers, ...spell.blades, ...enemy.traps];
        savedMatchupSelections[key] = Object.fromEntries(modifiers.map(item => [
          item.id, previous[item.id] === "locked" ? "locked" : selected.get(spell.id).has(item.id)
        ]));
      }
    }
  }

  const pairs = allWizardsMode
    ? enemies.flatMap(enemy => eligibleSpellsForEnemy(spells, enemy, enemies).map(spell => [spell, enemy]))
    : spells.flatMap(spell => enemies.filter(enemy => eligibleSpellsForEnemy(spells, enemy, enemies).includes(spell)).map(enemy => [spell, enemy]));
  // Keep priority results together, separated from ordinary results.
  const priorityPairs = pairs.filter(([spell, enemy]) => isPrioritySpell(spell, enemy));
  const ordinaryPairs = pairs.filter(([spell, enemy]) => !isPrioritySpell(spell, enemy));
  for (const [index, [spell, enemy]] of [...priorityPairs, ...ordinaryPairs].entries()) {
    if (priorityPairs.length && ordinaryPairs.length && index === priorityPairs.length) {
      const separator = document.createElement("hr");
      separator.className = "priorityResultsDivider";
      results.appendChild(separator);
    }
    if (spell === eligibleSpellsForEnemy(spells, enemy, enemies)[0] && (isPrioritySpell(spell, enemy) ? eligibleSpellsForEnemy(spells, enemy, enemies).length > 1 : allWizardsMode)) {
      results.appendChild(createTeamSummary(enemy));
    }
    const card = document.createElement("article");
    card.className = "matchupCard";
    card.dataset.matchupKey = matchupKey(spell, enemy);
    card.dataset.wizardId = spell.wizardId;
    card.dataset.spellId = spell.id;
    card.dataset.enemyId = enemy.id;
    card.classList.toggle("priorityResult", isPrioritySpell(spell, enemy));
    for (const className of [
      "matchupTitle", "matchupSubtitle", "damageLine noResistDamageLine",
      "damageLine bladeDamageLine", "damageLine finalDamageLine", "damageLine dotDamageLine",
      "damageLine winStatus", "damageLine modifierCount"
    ]) {
      const line = document.createElement("div");
      line.className = className;
      card.appendChild(line);
    }
    results.appendChild(card);
    updateMatchupCard(card);
  }

  synchronizeAssignedCheckboxes();
  refreshTeamSummaries();
}

function appendEmpty(parent, text) {
  const message = document.createElement("p");
  message.className = "emptyMessage";
  message.textContent = text;
  parent.appendChild(message);
}

function createSelectionCheckbox(modifier, selectedIds, wizardIndex, kind) {
  const label = document.createElement("label");
  label.className = "selectionOption";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "selectionCheckbox";
  checkbox.checked = selectedIds.has(modifier.id);
  checkbox.dataset.modifierId = modifier.id;
  checkbox.dataset.kind = kind;
  checkbox.classList.add(`wizardColor-${WIZARD_COLORS[wizardIndex] || "blue"}`);
  const text = document.createElement("span");
  text.textContent = `${modifier.label} (${kind})`;
  label.append(checkbox, text);
  return label;
}

function chooseMinimumModifiers(wizard, enemy, previous = {}) {
  const target = enemy.health;
  const selectedIds = new Set();
  let damage = combinedDamageForMatchup(wizard, enemy, selectedIds);

  if (damage >= target) return { selectedIds, damage, wins: true };

  // Strict visual order: pierce first, then traps, then blades; each left to right.
  // Never sort or skip a modifier based on its percentage.
  for (const modifier of [...(wizard.pierceModifiers || []), ...enemy.traps, ...wizard.blades]) {
    if (previous[modifier.id] === "locked") continue;
    selectedIds.add(modifier.id);
    damage = combinedDamageForMatchup(wizard, enemy, selectedIds);
    if (damage >= target) break;
  }

  return { selectedIds, damage, wins: damage >= target };
}


// Priority spells share a full-health group; unreserved spells pool only in team mode.
// Base pierce belongs to the wizard; assigned pierce belongs to each spell.
// Stop each group once it reaches the enemy's health. Team mode rotates
// through wizards, one modifier per pass, retaining each wizard's card order.
function chooseOrderedModifiers(spells, enemy, enemies = [enemy]) {
  const selected = new Map(spells.map(spell => [spell.id, new Set()]));
  const active = eligibleSpellsForEnemy(spells, enemy, enemies);
  const priority = active.filter(spell => isPrioritySpell(spell, enemy));
  const groups = priority.length ? [priority] : allWizardsMode ? [active] : active.map(spell => [spell]);
  const groupFor = new Map(groups.flatMap(group => group.map(spell => [spell.id, group])));
  const groupDamage = group => group.reduce((sum, spell) =>
    sum + combinedDamageForMatchup(spell, enemy, selected.get(spell.id)), 0);
  const needs = spell => groupFor.has(spell.id) && groupDamage(groupFor.get(spell.id)) < enemy.health;
  const available = (spell, mod) =>
    savedMatchupSelections[matchupKey(spell, enemy)]?.[mod.id] !== "locked";

  if (allWizardsMode || priority.length > 1) {
    // Each pass takes at most one available modifier per wizard, in visual order.
    const roundRobin = (queues, apply) => {
      while (queues.some(queue => queue.length)) {
        for (const queue of queues) {
          while (queue.length) {
            if (apply(queue.shift())) break;
          }
        }
      }
    };
    const primaries = wizardRepresentatives(spells);
    const siblings = primary => spells.filter(spell => spell.wizardId === primary.wizardId);
    roundRobin(primaries.map(primary => siblings(primary).flatMap(spell =>
      spell.pierceModifiers.map(mod => ({spell, mod})))), ({spell, mod}) => {
      if (!needs(spell) || !available(spell, mod)) return false;
      selected.get(spell.id).add(mod.id);
      return true;
    });
    roundRobin(primaries.map(primary => enemy.traps.flatMap(mod =>
      siblings(primary).map(spell => ({spell, mod})))), ({spell, mod}) => {
      if (!needs(spell) || !available(spell, mod)) return false;
      selected.get(spell.id).add(mod.id);
      return true;
    });
    roundRobin(primaries.map(primary => siblings(primary).flatMap(spell => spell.blades.map(mod => ({spell, mod})))), ({spell, mod}) => {
      if (!needs(spell) || !available(spell, mod)) return false;
      selected.get(spell.id).add(mod.id);
      return true;
    });
    return selected;
  }

  // Each spell's pierce: first wizard to last, each dropbox left to right.
  for (const spell of spells) {
    for (const mod of spell.pierceModifiers) {
      if (!needs(spell)) break;
      if (available(spell, mod)) selected.get(spell.id).add(mod.id);
    }
  }

  // Trap order remains left-to-right on each enemy.
  for (const trap of enemy.traps) {
    for (const spell of spells) {
      if (needs(spell) && available(spell, trap)) selected.get(spell.id).add(trap.id);
    }
  }

  // Strict top-down priority: don't jump to a later wizard for larger blades.
  for (const spell of spells) {
    for (const blade of spell.blades) {
      if (!needs(spell)) break;
      if (available(spell, blade)) selected.get(spell.id).add(blade.id);
    }
  }
  return selected;
}

function createTeamSummary(enemy) {
  const card = document.createElement("article");
  card.className = "matchupCard teamSummary";
  card.dataset.enemyId = enemy.id;
  for (const className of ["matchupTitle", "matchupSubtitle", "damageLine teamDamage", "damageLine winStatus", "damageLine modifierCount"]) {
    const line = document.createElement("div");
    line.className = className;
    card.appendChild(line);
  }
  return card;
}

function refreshTeamSummaries() {
  const spells = getCombatSpells();
  const enemies = [...document.querySelectorAll(".enemyRow")].map(getEnemyData);
  document.querySelectorAll(".teamSummary").forEach(card => {
    const enemy = enemies.find(item => item.id === card.dataset.enemyId);
    if (!enemy) return;
    const pooled = eligibleSpellsForEnemy(spells, enemy, enemies.filter(item => item.element.querySelector(".enemyInclude").checked));
    let total = 0, blades = 0, traps = 0;
    const pierce = new Set();
    for (const spell of pooled) {
      const ids = selectedIdsForSpell(spell, enemy);
      total += combinedDamageForMatchup(spell, enemy, ids);
      blades += spell.blades.filter(item => ids.has(item.id)).length;
      spell.pierceModifiers.filter(item => ids.has(item.id)).forEach(item => pierce.add(item.id));
      traps += enemy.traps.filter(item => ids.has(item.id)).length;
    }
    card.querySelector(".matchupTitle").textContent = `${pooled.some(spell => isPrioritySpell(spell, enemy)) ? "Priority Group" : "All Wizards"} vs. ${enemy.name}`;
    const priorities = spells.filter(spell => isPrioritySpell(spell, enemy)).length;
    card.querySelector(".matchupSubtitle").textContent =
      `${pooled.length} pooled spell${pooled.length === 1 ? "" : "s"} · Enemy health ${formatNumber(enemy.health)}${priorities ? ` · ${priorities} priority spell${priorities === 1 ? "" : "s"}` : ""}`;
    card.querySelector(".teamDamage").textContent = `Combined damage: ${formatNumber(total)}`;
    const status = card.querySelector(".winStatus");
    const wins = total >= enemy.health;
    status.classList.toggle("win", wins);
    status.classList.toggle("lose", !wins);
    status.textContent = wins ? "Defeats enemy" : `Remaining health: ${formatNumber(enemy.health - total)}`;
    card.querySelector(".modifierCount").textContent =
      `Selected: ${pierce.size} pierce · ${traps} traps · ${blades} blades`;
  });
}

function updateMatchupCard(card) {
  let wizard = getCombatSpells().find(item => item.id === card.dataset.spellId);
  const enemy = [...document.querySelectorAll(".enemyRow")].map(getEnemyData)
    .find(item => item.id === card.dataset.enemyId);
  if (!wizard || !enemy) return;

  const priority = isPrioritySpell(wizard, enemy);
  card.querySelector(".matchupTitle").textContent = `${wizard.name} vs. ${enemy.name}`;
  card.querySelector(".matchupSubtitle").textContent =
    `${priority ? "Priority · " : ""}Wizard ${wizard.index + 1} · ${wizard.school} · Enemy health ${formatNumber(enemy.health)} · ${formatNumber(resistanceForSchool(enemy, wizard.school))}% resist`;
  const selectedIds = selectedIdsForSpell(wizard, enemy);
  wizard = { ...wizard, pierce: effectivePierce(wizard, selectedIds) };
  const base = baseDamage(wizard);
  const resistMultiplier = resistanceMultiplier(wizard, enemy);
  const bladeOnly = applyModifiers(base, wizard.blades.filter(item => selectedIds.has(item.id))) * resistMultiplier;
  const noResistBladeDamage = applyModifiers(base, wizard.blades.filter(item => selectedIds.has(item.id))) * (1 + wizard.pierce / 100);
  const allModifiers = [
    ...wizard.blades.map(item => ({ ...item, kind: "blade" })),
    ...enemy.traps.map(item => ({ ...item, kind: "trap" }))
  ];
  const finalDamage = applyModifiers(base, allModifiers.filter(item => selectedIds.has(item.id))) * resistMultiplier;

  card.querySelector(".noResistDamageLine").textContent =
    `Blades + pierce (resist = 0): ${formatNumber(noResistBladeDamage)}`;
  card.querySelector(".bladeDamageLine").textContent =
    `Blades + pierce (resist included): ${formatNumber(bladeOnly)}`;
  card.querySelector(".finalDamageLine").textContent =
    `Blades + pierce + traps (resist included): ${formatNumber(finalDamage)}`;
  const dotDamage = dotDamageForMatchup(wizard, enemy, selectedIds);
  const dotLine = card.querySelector(".dotDamageLine");
  dotLine.hidden = !wizard.dotEnabled;
  dotLine.textContent = `DoT damage (blades + pierce + resist, no traps): ${formatNumber(dotDamage)}`;
  const totalDamage = finalDamage + dotDamage;
  const status = card.querySelector(".winStatus");
  const wins = totalDamage >= enemy.health;
  if ((allWizardsMode && !priority) || (priority && getCombatSpells().filter(spell => isPrioritySpell(spell, enemy)).length > 1)) {
    const fraction = enemy.health > 0 ? totalDamage / enemy.health * 100 : 0;
    status.textContent = `Contributes ${formatNumber(totalDamage)} damage${enemy.health > 0 ? ` (${formatNumber(fraction)}% of enemy health)` : ""}`;
    status.classList.remove("win", "lose");
  } else {
    status.textContent = priority
      ? (wins ? "Priority spell defeats enemy on its own" : `Priority spell: ${formatNumber(enemy.health - totalDamage)} health remaining`)
      : (wins ? "Defeats enemy" : "Does not defeat enemy");
    status.classList.toggle("win", wins);
    status.classList.toggle("lose", !wins);
  }
  card.querySelector(".modifierCount").textContent = wizard.dotEnabled
    ? `Combined direct + DoT damage: ${formatNumber(totalDamage)} · Selected modifiers: ${selectedIds.size}`
    : `Selected modifiers: ${selectedIds.size}`;

}

function clearSavedData() {
  if (window.calculatorMultiplayer?.inRoom()) {
    alert("Leave the shared room before clearing your solo save.");
    return;
  }
  if (!window.confirm("Clear all saved wizards, enemies, blades, traps, and selections?")) return;
  localStorage.removeItem(STORAGE_KEY);
  window.location.reload();
}

function setTemplateMinimized(panelId, minimized) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.classList.toggle("templateCollapsed", minimized);
  const body = panel.querySelector(".templatePanelBody");
  const button = panel.querySelector(".minimizeTemplateButton");
  body.hidden = minimized;
  button.textContent = minimized ? "+ Expand" : "− Minimize";
  button.setAttribute("aria-expanded", String(!minimized));
}

function toggleTemplatePanel(panelId) {
  const panel = document.getElementById(panelId);
  setTemplateMinimized(panelId, !panel.classList.contains("templateCollapsed"));
  saveCalculatorData();
}


// Touchscreen support: press and drag templates into drop zones, or use
// the Move handle to rearrange assigned modifiers. Mouse drag still works.
let mobileDrag = null;

function handleMobilePointerDown(event) {
  if (event.pointerType === "mouse" || event.button !== 0) return;
  const handle = event.target.closest(".reorderHandle, .copyModifierHandle");
  const template = event.target.closest(".templateDragHandle")?.closest(".templateBlade, .templateTrap");
  const wizard = event.target.closest(".wizardDragHandle")?.closest(".newWizard");
  const card = wizard || handle?.closest(".assignedBlade, .assignedTrap, .assignedPierce") || template;
  if (!card) return;
  mobileDrag = {
    pointerId: event.pointerId,
    card, wizard: Boolean(wizard), copy: Boolean(handle?.matches(".copyModifierHandle")),
    originX: event.clientX,
    originY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    active: false,
    zone: null,
    target: null,
    before: false
  };
}

function handleMobilePointerMove(event) {
  const drag = mobileDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;

  if (!drag.active) {
    if (Math.hypot(drag.x - drag.originX, drag.y - drag.originY) < 9) return;
    drag.active = true;
    drag.card.classList.add("touchDragging");
    document.body.classList.add("touchReordering");
  }
  if (event.cancelable) event.preventDefault();

  const under = document.elementFromPoint(event.clientX, event.clientY);
  if (drag.wizard) {
    document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(el => el.classList.remove("reorderBefore", "reorderAfter"));
    const target = under?.closest(".newWizard");
    drag.zone = under?.closest("#wizardList") || null;
    drag.target = target && target !== drag.card ? target : null;
    if (target === drag.card) drag.zone = null;
    if (drag.target) {
      const rect = drag.target.getBoundingClientRect();
      drag.before = event.clientY < rect.top + rect.height / 2;
      drag.target.classList.add(drag.before ? "reorderBefore" : "reorderAfter");
    }
    return;
  }
  const zone = under?.closest(".bladeDropZone, .enemyTrapDropZone, .pierceDropZone, .templateList");
  const valid = canDropModifier(drag.card, zone);

  document.querySelectorAll(".dragOver").forEach(el => el.classList.remove("dragOver"));
  document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(el =>
    el.classList.remove("reorderBefore", "reorderAfter"));

  drag.zone = valid ? zone : null;
  drag.target = null;
  if (!valid) return;
  zone.classList.add("dragOver");

  const other = under?.closest(".assignedBlade, .assignedTrap, .assignedPierce, .templateBlade, .templateTrap");
  if (other === drag.card) { drag.zone = null; return; }
  if (other && other.parentElement === zone && other !== drag.card) {
    const rect = other.getBoundingClientRect();
    const before = event.clientX < rect.left + rect.width / 2;
    drag.target = other;
    drag.before = before;
    other.classList.add(before ? "reorderBefore" : "reorderAfter");
  }
}

function handleMobilePointerUp(event) {
  const drag = mobileDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (drag.active && drag.zone && drag.wizard) {
    reorderWizard(drag.card, drag.target, drag.before);
    cancelMobilePointerDrag();
    return;
  }
  if (drag.active && drag.zone) {
    const zone = drag.zone;
    const card = drag.card;
    const assigned = card.classList.contains("assignedBlade") ||
      card.classList.contains("assignedTrap") || card.classList.contains("assignedPierce");
    const templateMove = isTemplateList(zone);
    const sourceZone = card.parentElement;
    const placed = ((assigned && !drag.copy) || templateMove) ? card : createAssignedModifier(zone.classList.contains("pierceDropZone") ? "pierce" : card.dataset.type, {
      sourceId: assigned ? card.dataset.sourceId : card.dataset.id,
      name: card.querySelector(".templateModifierName, .assignedModifierName").value,
      percent: card.querySelector(".modifierPercent").value
    });

    if (drag.target) {
      zone.insertBefore(placed, drag.before ? drag.target : drag.target.nextSibling);
    } else {
      zone.appendChild(placed);
    }
    if (!templateMove) {
      updateDropHint(sourceZone);
      updateDropHint(zone);
      if (calculationHasRun) calculateDamage(true);
      else synchronizeAssignedCheckboxes();
    }
    saveCalculatorData();
  }
  cancelMobilePointerDrag();
}

function cancelMobilePointerDrag() {
  if (mobileDrag) mobileDrag.card.classList.remove("touchDragging");
  mobileDrag = null;
  document.body.classList.remove("touchReordering");
  document.querySelectorAll(".dragOver").forEach(el => el.classList.remove("dragOver"));
  document.querySelectorAll(".reorderBefore, .reorderAfter").forEach(el =>
    el.classList.remove("reorderBefore", "reorderAfter"));
}

// Close resistance menus when clicking outside, including another picker.
document.addEventListener("click", event => {
  const activePicker = event.target.closest(".resistanceSchoolPicker");
  document.querySelectorAll(".resistanceSchoolPicker[open]").forEach(picker => {
    if (picker !== activePicker) picker.open = false;
  });
}, true);

// Also enforce a single open picker for keyboard or programmatic opening.
document.addEventListener("toggle", event => {
  const picker = event.target;
  if (!picker.matches(".resistanceSchoolPicker") || !picker.open) return;
  document.querySelectorAll(".resistanceSchoolPicker[open]").forEach(other => {
    if (other !== picker) other.open = false;
  });
}, true);


// Live help annotations, anchored to existing calculator controls.
(() => {
  const toggle = document.getElementById("calculatorHelpToggle");
  const overlay = document.getElementById("calculatorHelp");
  const svg = overlay.querySelector(".liveGuideLines");
  const bottom = overlay.querySelector(".liveGuideBottom");
  const main = document.querySelector("body > main");
  const background = [document.querySelector("body > header"), main];
  const visible = el => el && el.getClientRects().length && el.getBoundingClientRect().width > 0;
  const ns = "http://www.w3.org/2000/svg";
  function shape(tag, attrs) {
    const el = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k,v]) => el.setAttribute(k,v));
    svg.append(el); return el;
  }
  function draw() {
    if (overlay.hidden) return;
    const origin = overlay.getBoundingClientRect();
    bottom.style.top = `${main.getBoundingClientRect().bottom - origin.top + 32}px`;
    const height = bottom.offsetTop + bottom.offsetHeight + 24;
    overlay.style.height = `${height}px`;
    svg.setAttribute("viewBox", `0 0 ${overlay.clientWidth} ${height}`);
    svg.replaceChildren();
    const wizard = [...document.querySelectorAll(".wizardBody")].find(visible);
    const enemy = [...document.querySelectorAll(".enemyBody")].find(visible);
    const field = (root, selector) => root?.querySelector(selector)?.closest("label");
    const extra = [...(wizard?.querySelectorAll(".extraSpell") || [])].find(visible);
    const assignedExample = [...document.querySelectorAll(".assignedBlade, .assignedTrap, .assignedPierce")].find(el => visible(el) && visible(el.querySelector(".copyModifierHandle")));
    const entries = [
      [assignedExample?.querySelector(".reorderHandle"),"move-copy","Move modifier"],
      [assignedExample?.querySelector(".copyModifierHandle"),"move-copy","Copy modifier"],
      [wizard?.querySelector(".primarySpellName"),"spells","Spell 1 name"],
      [wizard?.querySelector(".primarySpellInclude"),"spells","Include Spell 1"],
      [wizard?.closest(".newWizard")?.querySelector(".wizardDragHandle"),"calculate","Wizard order"],
      [wizard?.closest(".newWizard")?.querySelector(".addSpellButton"),"spells","Add spell"],
      [extra?.querySelector(".spellNameInput"),"spells","Additional spell name"],
      [extra?.querySelector(".extraSpellInclude"),"spells","Include spell"],
      [extra?.querySelector(".extraSpellBladeZone"),"blades","Separate spell blades"],
      [extra?.querySelector(".pierceDropZone"),"resist","Separate spell pierce"],
      [enemy?.querySelector(".priorityBlock"),"priority","Spell priority"],
      [field(wizard,".spellDamageInput"),"base","Spell damage"],
      [field(wizard,".pipAmountInput"),"base","X-pips"],
      [field(wizard,".enchantInput"),"base","Enchant"],
      [field(wizard,".damagePercentInput"),"damage","Damage stat"],
      [field(wizard,".pierceInput"),"resist","Base pierce"],
      [wizard?.querySelector(".dotControls"),"dot","Damage over time"],
      [wizard?.querySelector(".bladeDropZone"),"blades","Blade multipliers"],
      [wizard?.querySelector(".bladeSectionLock"),"disable","Disable modifiers"],
      [wizard?.querySelector(".pierceDropZone"),"resist","Added pierce"],
      [document.getElementById("bladeTemplatePanel"),"templates","Blade / pierce templates"],
      [document.getElementById("trapTemplatePanel"),"templates","Trap templates"],
      [field(enemy,".healthInput"),"total","Target health"],
      [enemy?.querySelector(".resistanceBlock"),"resist","School resistance"],
      [enemy?.querySelector(".trapDropZone"),"traps","Trap multipliers"],
      [document.querySelector(".allWizardsToggle"),"calculate","Combined wizard damage"],
      [document.querySelector(".calculateButton"),"calculate","Automatic selection"]
    ].filter(([el])=>visible(el));
    const rect = el => {const r=el.getBoundingClientRect();return {x:r.left-origin.left,y:r.top-origin.top,w:r.width,h:r.height};};
    entries.forEach(([el,key,label],i)=>{
      const a=rect(el), b=rect(document.getElementById(`guide-${key}`));
      const bounds=rect(main);
      const left=a.x+a.w/2 < bounds.x+bounds.w/2;
      const edge=left ? bounds.x : bounds.x+bounds.w;
      const gutter=left ? edge : overlay.clientWidth-edge;
      const lane=Math.max(2,gutter*(0.18+0.64*(i+1)/(entries.length+1)));
      const side=left ? Math.max(2,edge-lane) : Math.min(overlay.clientWidth-2,edge+lane);
      const x=left?a.x:a.x+a.w, y=a.y+a.h/2;
      const tx=left?b.x:b.x+b.w, ty=b.y+b.h/2;
      shape("path",{d:`M ${x} ${y} H ${side} V ${ty} H ${tx}`,fill:"none",stroke:"white","stroke-width":1,"stroke-opacity":.85});
    });
    entries.forEach(([el,key,label])=>{
      const a=rect(el);
      shape("rect",{x:a.x,y:a.y,width:a.w,height:a.h,rx:4,fill:"none",stroke:"white","stroke-width":2});
      const t=shape("text",{x:a.x+4,y:a.y-5,fill:"white","font-size":12,"font-weight":700,stroke:"black","stroke-width":3,"paint-order":"stroke"});t.textContent=label;
    });
  }
  function setHelp(open) {
    overlay.hidden = !open;
    toggle.setAttribute("aria-expanded",String(open));
    toggle.setAttribute("aria-label",open?"Close calculator help":"Open calculator help");
    background.forEach(el=>{el.inert=open;});
    if(open) requestAnimationFrame(draw);
    else {overlay.style.height="";svg.replaceChildren();}
    toggle.focus({preventScroll:true});
  }
  toggle.addEventListener("click",()=>setHelp(overlay.hidden));
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!overlay.hidden)setHelp(false);});
  window.addEventListener("resize",draw);
  if(typeof ResizeObserver!=="undefined")new ResizeObserver(draw).observe(main);
})();


// Confirm wizard deletion without modifying the calculator until Yes is chosen.
function confirmWizardDeletion(onConfirm) {
  const dialog = document.createElement("dialog");
  dialog.className = "wizardDeleteDialog";
  dialog.setAttribute("aria-labelledby", "wizardDeleteQuestion");
  const question = document.createElement("h2");
  question.id = "wizardDeleteQuestion";
  question.textContent = "Are you sure you want to delete this Wizard?";
  const actions = document.createElement("div");
  actions.className = "wizardDeleteActions";
  const yes = document.createElement("button");
  yes.type = "button";
  yes.textContent = "Yes";
  const no = document.createElement("button");
  no.type = "button";
  no.textContent = "No";
  no.autofocus = true;
  actions.append(yes, no);
  dialog.append(question, actions);
  dialog.addEventListener("close", () => {
    const confirmed = dialog.returnValue === "yes";
    dialog.remove();
    if (confirmed) onConfirm();
  }, { once: true });
  yes.addEventListener("click", () => dialog.close("yes"));
  no.addEventListener("click", () => dialog.close("no"));
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    dialog.close("no");
  });
  let backdropPressed = false;
  dialog.addEventListener("pointerdown", event => {
    backdropPressed = event.target === dialog;
  });
  dialog.addEventListener("click", event => {
    if (backdropPressed && event.target === dialog) dialog.close("no");
    backdropPressed = false;
  });
  document.body.append(dialog);
  dialog.showModal();
}
