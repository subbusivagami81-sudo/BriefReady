/**
 * Stage 2 Independent Unit Tests: Data Model & LocalStorage (js/dataModel.js)
 */
(function (root) {
  'use strict';

  var DataModel = root.BriefReady.DataModel;
  var Parser = root.BriefReady.Parser;
  var runner = root.BriefReadyTests.createRunner('Stage 2 - Data Model & Persistence');

  function makeMockStorage(shouldThrow) {
    var map = {};
    return {
      getItem: function (k) {
        if (shouldThrow) throw new Error('Storage read blocked');
        return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null;
      },
      setItem: function (k, v) {
        if (shouldThrow) throw new Error('QuotaExceededError');
        map[k] = String(v);
      },
      removeItem: function (k) {
        if (shouldThrow) throw new Error('Storage remove blocked');
        delete map[k];
      }
    };
  }

  runner.test('Keeps original extracted evidence immutable when user edits or deletes requirements', function (t) {
    var state = DataModel.createEmptyState();
    var text = 'We need a Home page and a contact form. Maybe add a blog later.';
    DataModel.analyzeRequest(state, text, Parser);

    var snapshotBefore = JSON.stringify(state.extracted);
    var firstReq = state.extracted.requirements[0];
    var reviewReq = state.extracted.requirements.filter(function (r) {
      return r.classification === 'requires_review';
    })[0];

    DataModel.editExtractedRequirement(state, firstReq.id, 'Custom Marketing Landing Page', 'Page');
    DataModel.confirmReviewRequirement(state, reviewReq.id);
    DataModel.deleteExtractedRequirement(state, state.extracted.requirements[1].id);
    var added = DataModel.addManualRequirement(state, 'Custom PDF Invoice Export', 'Feature');

    t.assertEqual(JSON.stringify(state.extracted), snapshotBefore, 'state.extracted must remain 100% untouched after manual edits');
    t.assertEqual(added.isAutoVerified, false, 'Manually added requirement must NEVER be auto-verified');
    t.assertEqual(added.editStatus, 'manually_added', 'Manually added requirement must be tagged manually_added');
    t.assertEqual(state.originalRequest, text, 'Original client request must remain unchanged');
  });

  runner.test('Manual edits do NOT silently re-run extraction even if originalRequest draft changes', function (t) {
    var state = DataModel.createEmptyState();
    var text1 = 'We need a Contact page.';
    DataModel.analyzeRequest(state, text1, Parser);

    var parseCount = 0;
    var spyParser = {
      parseRequest: function (txt) {
        parseCount++;
        return Parser.parseRequest(txt);
      }
    };

    DataModel.updateOriginalRequestDraft(state, 'We need a Contact page and Pricing page.');
    t.assertEqual(DataModel.isRequestModifiedSinceAnalysis(state), true, 'Dirty flag should detect unanalyzed draft edit');
    t.assertEqual(parseCount, 0, 'Updating draft text must not silently run parser');

    DataModel.addManualRequirement(state, 'Manual FAQ item', 'Page');
    t.assertEqual(parseCount, 0, 'Manual requirement addition must not run parser');

    DataModel.analyzeRequest(state, state.originalRequest, spyParser);
    t.assertEqual(parseCount, 1, 'Parser runs only when analyzeRequest is called');
    t.assertEqual(state.analysisUpdatedNotice, true, 'analysisUpdatedNotice must be true when original request changed');
  });

  runner.test('Persists and restores full project state from LocalStorage accurately', function (t) {
    var store = makeMockStorage(false);
    var state = DataModel.createEmptyState();
    DataModel.analyzeRequest(state, 'We need a modern About page ASAP.', Parser);
    DataModel.addManualRequirement(state, 'Client-confirmed newsletter', 'Feature');
    DataModel.resolveMissingDecision(state, 'Deadline', 'August 10, 2026');

    var saveRes = DataModel.saveToStorage(state, store);
    t.assertEqual(saveRes.ok, true, 'Save should succeed');

    var loadRes = DataModel.loadFromStorage(store);
    t.assertEqual(loadRes.ok, true, 'Load should succeed');
    t.assertEqual(loadRes.restored, true, 'Should mark restored=true');
    t.assertEqual(loadRes.state.originalRequest, 'We need a modern About page ASAP.');
    t.assertEqual(loadRes.state.manualEdits.addedRequirements.length, 1);
    t.assertEqual(loadRes.state.manualEdits.resolvedDecisions.Deadline.value, 'August 10, 2026');

    var clearRes = DataModel.clearStorage(store);
    t.assertEqual(clearRes.ok, true, 'Clear should succeed');
    var afterClear = DataModel.loadFromStorage(store);
    t.assertEqual(afterClear.restored, false, 'Cleared storage should not restore old draft');
  });

  runner.test('Handles LocalStorage errors and corrupted JSON gracefully without throwing', function (t) {
    var failingStore = makeMockStorage(true);
    var state = DataModel.createEmptyState();

    var saveFail = DataModel.saveToStorage(state, failingStore);
    t.assertEqual(saveFail.ok, false, 'Should report storage error cleanly');
    t.assert(saveFail.error.indexOf('QuotaExceededError') !== -1);

    var loadFail = DataModel.loadFromStorage(failingStore);
    t.assertEqual(loadFail.ok, false);
    t.assertEqual(loadFail.restored, false);

    var corruptStore = makeMockStorage(false);
    corruptStore.setItem(DataModel.STORAGE_KEY, '{invalid json');
    var corruptLoad = DataModel.loadFromStorage(corruptStore);
    t.assertEqual(corruptLoad.ok, false, 'Corrupt JSON should fail safely and return empty state');
    t.assertEqual(corruptLoad.state.originalRequest, '');
  });

  root.Stage2Summary = runner.renderToDOM('test-output');
})(typeof window !== 'undefined' ? window : globalThis);
