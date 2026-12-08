/**
 * Stage 5 Integration Tests: All Modules + DOM UI + Real LocalStorage
 */
(function (root) {
  'use strict';

  var DataModel = root.BriefReady.DataModel;
  var Analyzer = root.BriefReady.Analyzer;
  var Demos = root.BriefReady.Demos;
  var UI = root.BriefReady.UI;
  if (!UI.getState()) {
    UI.init();
  }

  var runner = root.BriefReadyTests.createRunner('Stage 5 - Full Integration');

  function resetEnv() {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DataModel.STORAGE_KEY);
    }
    var clearDraftBtn = document.getElementById('btn-clear-draft');
    if (clearDraftBtn) clearDraftBtn.click();
  }

  runner.test('Demo selection populates input without auto-analyzing until Analyze Request is clicked', function (t) {
    resetEnv();
    var demoBtn = document.querySelector('[data-demo="vagueWebsite"]');
    demoBtn.click();

    var textarea = document.getElementById('request-input');
    t.assertEqual(textarea.value, Demos.vagueWebsite.text, 'Demo click populates textarea');
    t.assertEqual(UI.getState().hasAnalyzed, false, 'Selecting demo must NOT auto-analyze');

    document.getElementById('btn-analyze').click();
    t.assertEqual(UI.getState().hasAnalyzed, true, 'Analyze Request triggers parsing');
    t.assert(document.querySelectorAll('#unclear-list .item-card').length >= 3, 'Vague Website demo flags unclear terms');
    t.assert(document.querySelectorAll('#evidence-viewer .mark-vague').length >= 3, 'Evidence viewer highlights vague terms');
  });

  runner.test('E-commerce Request demo extracts confirmed features, flags negation, and detects missing decisions', function (t) {
    resetEnv();
    document.querySelector('[data-demo="ecommerceRequest"]').click();
    document.getElementById('btn-analyze').click();

    var confirmedCards = document.querySelectorAll('#confirmed-list .item-card');
    var reviewCards = document.querySelectorAll('#review-list .item-card');
    t.assert(confirmedCards.length >= 8, 'Should confirm e-commerce pages & features');
    t.assert(reviewCards.length >= 2, 'Negated blog and reviews should go to Requires Review');

    var missingBadge = document.getElementById('count-missing').textContent;
    t.assertEqual(missingBadge, '3 [TBD]', 'Content Owner, Deadline, Definition of Done should remain [TBD]');
  });

  runner.test('App Redesign demo detects contradictions and ambiguous integration wording', function (t) {
    resetEnv();
    document.querySelector('[data-demo="appRedesign"]').click();
    document.getElementById('btn-analyze').click();

    var conflictCards = document.querySelectorAll('#contradictions-list .item-card');
    t.assert(conflictCards.length >= 1, 'App Redesign demo should flag auth contradiction');
  });

  runner.test('Clicking evidence button highlights exact source sentence in Evidence Viewer', function (t) {
    resetEnv();
    var ta = document.getElementById('request-input');
    ta.value = 'We need a Home page and Contact page. Deadline is July 15, 2026.';
    ta.dispatchEvent(new Event('input'));
    document.getElementById('btn-analyze').click();

    var highlightBtns = document.querySelectorAll('#confirmed-list .item-actions button');
    var evidenceBtn = null;
    for (var i = 0; i < highlightBtns.length; i++) {
      if (highlightBtns[i].textContent.indexOf('Highlight Evidence') !== -1) {
        evidenceBtn = highlightBtns[i];
        break;
      }
    }
    t.assert(!!evidenceBtn, 'Confirmed item must have Highlight Evidence button');
    evidenceBtn.click();

    var marked = document.querySelector('#evidence-viewer .mark-evidence');
    t.assert(!!marked, 'Clicking evidence button must render .mark-evidence span');
    t.assertEqual(marked.textContent, 'We need a Home page and Contact page.', 'Highlighted span must match exact sentence');
  });

  runner.test('Manual requirement addition & edits update UI and persist across LocalStorage restore without altering extracted evidence', function (t) {
    resetEnv();
    var ta = document.getElementById('request-input');
    ta.value = 'We need a Contact page.';
    ta.dispatchEvent(new Event('input'));
    document.getElementById('btn-analyze').click();

    var extractedSnapshot = JSON.stringify(UI.getState().extracted);

    var addInput = document.getElementById('new-req-text');
    addInput.value = 'Custom accessibility audit';
    document.getElementById('add-requirement-form').dispatchEvent(new Event('submit', { cancelable: true }));

    t.assertEqual(UI.getState().manualEdits.addedRequirements.length, 1, 'Manual requirement added');
    t.assertEqual(JSON.stringify(UI.getState().extracted), extractedSnapshot, 'Extracted evidence remains unchanged');

    // Simulate page reload via DataModel.loadFromStorage
    var restored = DataModel.loadFromStorage();
    t.assertEqual(restored.restored, true, 'State must be saved in LocalStorage');
    t.assertEqual(restored.state.manualEdits.addedRequirements[0].text, 'Custom accessibility audit');
    t.assertEqual(restored.state.manualEdits.addedRequirements[0].isAutoVerified, false);
  });

  runner.test('Builder View / Client View toggle works and Client View never exposes internal risk scores', function (t) {
    resetEnv();
    document.querySelector('[data-demo="vagueWebsite"]').click();
    document.getElementById('btn-analyze').click();

    document.getElementById('tab-client-view').click();
    t.assertEqual(document.getElementById('builder-view').hidden, true);
    t.assertEqual(document.getElementById('client-view').hidden, false);

    var clientText = document.getElementById('client-message-preview').textContent;
    t.assert(clientText.indexOf('1.') !== -1, 'Client View must include numbered clarification questions');
    t.assert(clientText.indexOf('Risk Score') === -1 && clientText.indexOf('10V') === -1, 'Client View must hide internal risk metrics');

    document.getElementById('tab-builder-view').click();
    t.assertEqual(document.getElementById('builder-view').hidden, false);
  });

  runner.test('Empty input shows warning toast and does not run empty analysis', function (t) {
    resetEnv();
    document.getElementById('btn-analyze').click();
    t.assertEqual(UI.getState().hasAnalyzed, false, 'Empty input must not set hasAnalyzed=true');
    t.assertEqual(document.getElementById('status-toast').hidden, false, 'Warning toast should display for empty input');
  });

  runner.test('Re-analyzing after changing original request refreshes extracted evidence and sets updated notice', function (t) {
    resetEnv();
    var ta = document.getElementById('request-input');
    ta.value = 'We need a Home page.';
    ta.dispatchEvent(new Event('input'));
    document.getElementById('btn-analyze').click();

    ta.value = 'We need a Pricing page and a contact form.';
    ta.dispatchEvent(new Event('input'));
    t.assertEqual(document.getElementById('intake-notice').hidden, false, 'Dirty request edit shows notice before re-analyze');

    document.getElementById('btn-analyze').click();
    t.assertEqual(UI.getState().analysisUpdatedNotice, true, 'Re-analyzing changed request sets analysisUpdatedNotice=true');
    var effectiveLabels = Analyzer.getEffectiveRequirements(UI.getState()).map(function (r) { return r.text; });
    t.assert(effectiveLabels.indexOf('Pricing page') !== -1, 'Updated analysis includes new Pricing page');
    t.assert(effectiveLabels.indexOf('Home / Landing page') === -1, 'Old Home page is replaced when request changes');

    // Clean up storage after test run
    resetEnv();
  });

  runner.test('Complete workflow: confirm review item, clarify vague term, specify decision, resolve contradiction, manage deliverables & questions, reset', function (t) {
    resetEnv();
    document.querySelector('[data-demo="appRedesign"]').click();
    document.getElementById('btn-analyze').click();

    // 1. Confirm a Requires Review item into Scope
    var confirmBtns = Array.prototype.slice.call(document.querySelectorAll('#review-list button')).filter(function (b) {
      return b.textContent === 'Confirm into Scope';
    });
    t.assert(confirmBtns.length >= 1, 'Requires Review should have Confirm into Scope button');
    confirmBtns[0].click();

    // 2. Mark an Unclear Wording item clarified
    var clarifyBtns = Array.prototype.slice.call(document.querySelectorAll('#unclear-list button')).filter(function (b) {
      return b.textContent === 'Mark Clarified';
    });
    t.assert(clarifyBtns.length >= 1, 'Unclear Wording should have Mark Clarified button');
    clarifyBtns[0].click();
    var vagueInput = document.querySelector('#unclear-list .inline-edit-row input');
    vagueInput.value = 'Use clean whitespace and navy palette';
    document.querySelector('#unclear-list .inline-edit-row button.btn-primary').click();

    // 3. Specify a Missing Decision
    var specBtns = Array.prototype.slice.call(document.querySelectorAll('#missing-list button')).filter(function (b) {
      return b.textContent === 'Specify Decision';
    });
    t.assert(specBtns.length >= 1, 'Missing Decisions should have Specify Decision button');
    specBtns[0].click();
    var decInput = document.querySelector('#missing-list .inline-edit-row input');
    decInput.value = 'Client marketing team provides all text';
    document.querySelector('#missing-list .inline-edit-row button.btn-primary').click();

    // 4. Resolve Contradiction
    var resolveBtns = Array.prototype.slice.call(document.querySelectorAll('#contradictions-list button')).filter(function (b) {
      return b.textContent === 'Mark Resolved';
    });
    t.assert(resolveBtns.length >= 1, 'Contradictions should have Mark Resolved button');
    resolveBtns[0].click();
    var confInput = document.querySelector('#contradictions-list .inline-edit-row input');
    confInput.value = 'Require login only for account settings';
    document.querySelector('#contradictions-list .inline-edit-row button.btn-primary').click();
    t.assertEqual(document.getElementById('count-contradictions').textContent, '0', 'Contradiction resolved');

    // 5. Add deliverable and toggle checkbox
    document.getElementById('new-deliverable-text').value = 'QA Signoff Report';
    document.getElementById('add-deliverable-form').dispatchEvent(new Event('submit', { cancelable: true }));
    var delivCheckboxes = document.querySelectorAll('#deliverables-list input[type="checkbox"]');
    t.assert(delivCheckboxes.length >= 1, 'Deliverables rendered');
    delivCheckboxes[0].click();
    t.assertEqual(delivCheckboxes[0].checked, true, 'Deliverable checkbox toggled');

    // 6. Add and answer a Client Question
    document.getElementById('new-question-text').value = 'Which analytics tool do you prefer?';
    document.getElementById('add-question-form').dispatchEvent(new Event('submit', { cancelable: true }));
    var ansBtns = Array.prototype.slice.call(document.querySelectorAll('#questions-list button')).filter(function (b) {
      return b.textContent === 'Mark Answered';
    });
    t.assert(ansBtns.length >= 1);
    ansBtns[0].click();

    // 7. Reset restores clean extracted baseline without manual edits
    document.getElementById('btn-reset').click();
    t.assertEqual(UI.getState().manualEdits.addedDeliverables.length, 0, 'Reset clears manual deliverables');
    t.assertEqual(UI.getState().manualEdits.addedQuestions.length, 0, 'Reset clears manual questions');
    t.assertEqual(UI.getState().hasAnalyzed, true, 'Reset keeps analyzed baseline');

    // 8. Clear Input empties textarea
    document.getElementById('btn-clear-input').click();
    t.assertEqual(document.getElementById('request-input').value, '', 'Clear Input clears textarea');

    resetEnv();
  });

  root.Stage5Summary = runner.renderToDOM('test-output');
})(typeof window !== 'undefined' ? window : globalThis);
