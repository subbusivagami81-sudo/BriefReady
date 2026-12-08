/**
 * BriefReady - Stage 2: Structured Project Data Model & Persistence
 *
 * Strictly separates automatically extracted evidence (`state.extracted`)
 * from user modifications (`state.manualEdits`).
 *
 * Guarantees:
 * - Manual edits never mutate `state.extracted`.
 * - Manual edits never trigger silent parser re-runs.
 * - Manually added or modified requirements are never marked automatically verified.
 * - Parser re-runs only when explicitly requested via `analyzeRequest`.
 * - LocalStorage errors (quota, disabled storage, corrupt JSON) are handled safely.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'briefready_project_state_v1';

  var BASELINE_CATEGORIES = [
    'Pages',
    'Features',
    'Content Owner',
    'Deadline',
    'Definition of Done'
  ];

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createEmptyExtracted() {
    return {
      sentences: [],
      requirements: [],
      vagueExpressions: [],
      missingDecisions: BASELINE_CATEGORIES.map(function (cat, idx) {
        return {
          id: 'decision-' + idx,
          category: cat,
          status: 'missing',
          evidenceText: null,
          startOffset: null,
          endOffset: null,
          detail: '[TBD] — No client request analyzed yet.'
        };
      }),
      contradictions: []
    };
  }

  function createEmptyManualEdits() {
    return {
      requirementEdits: {},
      addedRequirements: [],
      resolvedVagueTerms: {},
      resolvedDecisions: {},
      resolvedContradictions: {},
      deliverableOverrides: {},
      addedDeliverables: [],
      questionEdits: {},
      addedQuestions: []
    };
  }

  function createEmptyState() {
    return {
      version: 1,
      originalRequest: '',
      analyzedRequestSnapshot: '',
      hasAnalyzed: false,
      analysisUpdatedNotice: false,
      lastAnalyzedAt: null,
      nextManualId: 1,
      extracted: createEmptyExtracted(),
      manualEdits: createEmptyManualEdits()
    };
  }

  function nextId(state, prefix) {
    var id = state.nextManualId || 1;
    state.nextManualId = id + 1;
    return prefix + '-' + id;
  }

  /**
   * Updates the raw request draft text without running the parser.
   */
  function updateOriginalRequestDraft(state, newText) {
    state.originalRequest = typeof newText === 'string' ? newText : '';
    return state;
  }

  /**
   * Returns true if the user edited the original request after the last analysis.
   */
  function isRequestModifiedSinceAnalysis(state) {
    return Boolean(state.hasAnalyzed && state.originalRequest !== state.analyzedRequestSnapshot);
  }

  /**
   * Explicitly runs the parser on `rawText` and refreshes `state.extracted`.
   * Only clears extracted-ID-specific overrides when the underlying request text actually changed.
   */
  function analyzeRequest(state, rawText, parserApi) {
    var parser = parserApi || (root.BriefReady && root.BriefReady.Parser);
    if (!parser || typeof parser.parseRequest !== 'function') {
      throw new Error('Parser module is required to analyze a request.');
    }

    var text = typeof rawText === 'string' ? rawText : '';
    var requestChanged = state.hasAnalyzed && state.analyzedRequestSnapshot !== text;
    var parsed = parser.parseRequest(text);

    state.originalRequest = text;
    state.analyzedRequestSnapshot = text;
    state.hasAnalyzed = true;
    state.analysisUpdatedNotice = requestChanged;
    state.lastAnalyzedAt = new Date().toISOString();
    state.extracted = deepClone(parsed);

    if (requestChanged) {
      // Clear overrides tied to old extracted IDs because source sentences/offsets changed,
      // while preserving standalone manual additions.
      state.manualEdits.requirementEdits = {};
      state.manualEdits.resolvedVagueTerms = {};
      state.manualEdits.resolvedContradictions = {};
      state.manualEdits.deliverableOverrides = {};
      state.manualEdits.questionEdits = {};
    }

    return state;
  }

  function dismissAnalysisUpdatedNotice(state) {
    state.analysisUpdatedNotice = false;
    return state;
  }

  // --- Manual Editing Operations (NEVER mutate state.extracted) ---

  function editExtractedRequirement(state, reqId, editedText, editedCategory) {
    var trimmed = (editedText || '').trim();
    if (!trimmed) {
      return state;
    }
    var existing = state.manualEdits.requirementEdits[reqId] || {};
    state.manualEdits.requirementEdits[reqId] = {
      status: 'modified',
      confirmedByUser: Boolean(existing.confirmedByUser || existing.status === 'user_confirmed'),
      editedText: trimmed,
      editedCategory: editedCategory || existing.editedCategory || null,
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function confirmReviewRequirement(state, reqId, optionalText) {
    var existing = state.manualEdits.requirementEdits[reqId] || {};
    state.manualEdits.requirementEdits[reqId] = {
      status: 'user_confirmed',
      confirmedByUser: true,
      editedText: optionalText && optionalText.trim() ? optionalText.trim() : (existing.editedText || null),
      editedCategory: existing.editedCategory || null,
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function deleteExtractedRequirement(state, reqId) {
    state.manualEdits.requirementEdits[reqId] = {
      status: 'deleted',
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function restoreExtractedRequirement(state, reqId) {
    delete state.manualEdits.requirementEdits[reqId];
    return state;
  }

  function addManualRequirement(state, text, category) {
    var trimmed = (text || '').trim();
    if (!trimmed) {
      return null;
    }
    var item = {
      id: nextId(state, 'manual-req'),
      text: trimmed,
      category: category || 'Feature',
      classification: 'manual',
      editStatus: 'manually_added',
      isAutoVerified: false,
      createdAt: new Date().toISOString()
    };
    state.manualEdits.addedRequirements.push(item);
    return item;
  }

  function editManualRequirement(state, manualId, newText, newCategory) {
    var trimmed = (newText || '').trim();
    if (!trimmed) {
      return state;
    }
    for (var i = 0; i < state.manualEdits.addedRequirements.length; i++) {
      if (state.manualEdits.addedRequirements[i].id === manualId) {
        state.manualEdits.addedRequirements[i].text = trimmed;
        if (newCategory) {
          state.manualEdits.addedRequirements[i].category = newCategory;
        }
        state.manualEdits.addedRequirements[i].updatedAt = new Date().toISOString();
        break;
      }
    }
    return state;
  }

  function deleteManualRequirement(state, manualId) {
    state.manualEdits.addedRequirements = state.manualEdits.addedRequirements.filter(function (r) {
      return r.id !== manualId;
    });
    return state;
  }

  function resolveVagueTerm(state, canonicalTerm, clarificationNote) {
    state.manualEdits.resolvedVagueTerms[canonicalTerm] = {
      resolved: true,
      clarificationNote: (clarificationNote || '').trim(),
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function unresolveVagueTerm(state, canonicalTerm) {
    delete state.manualEdits.resolvedVagueTerms[canonicalTerm];
    return state;
  }

  function resolveMissingDecision(state, category, value) {
    var val = (value || '').trim();
    if (!val) {
      return state;
    }
    state.manualEdits.resolvedDecisions[category] = {
      resolved: true,
      value: val,
      editStatus: 'manual_decision',
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function unresolveMissingDecision(state, category) {
    delete state.manualEdits.resolvedDecisions[category];
    return state;
  }

  function resolveContradiction(state, contradictionId, resolutionNote) {
    state.manualEdits.resolvedContradictions[contradictionId] = {
      resolved: true,
      resolutionNote: (resolutionNote || '').trim(),
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function unresolveContradiction(state, contradictionId) {
    delete state.manualEdits.resolvedContradictions[contradictionId];
    return state;
  }

  function setDeliverableOverride(state, deliverableId, patch) {
    var current = state.manualEdits.deliverableOverrides[deliverableId] || {};
    state.manualEdits.deliverableOverrides[deliverableId] = {
      checked: typeof patch.checked === 'boolean' ? patch.checked : Boolean(current.checked),
      editedText: typeof patch.editedText === 'string' ? patch.editedText : current.editedText,
      deleted: typeof patch.deleted === 'boolean' ? patch.deleted : Boolean(current.deleted),
      editStatus: patch.editStatus || current.editStatus || 'auto_extracted'
    };
    return state;
  }

  function addManualDeliverable(state, text) {
    var trimmed = (text || '').trim();
    if (!trimmed) {
      return null;
    }
    var item = {
      id: nextId(state, 'manual-deliv'),
      text: trimmed,
      checked: false,
      status: 'manual',
      editStatus: 'manually_added',
      createdAt: new Date().toISOString()
    };
    state.manualEdits.addedDeliverables.push(item);
    return item;
  }

  function editManualDeliverable(state, manualId, newText, checked) {
    for (var i = 0; i < state.manualEdits.addedDeliverables.length; i++) {
      var item = state.manualEdits.addedDeliverables[i];
      if (item.id === manualId) {
        if (typeof newText === 'string' && newText.trim()) {
          item.text = newText.trim();
        }
        if (typeof checked === 'boolean') {
          item.checked = checked;
        }
        break;
      }
    }
    return state;
  }

  function deleteManualDeliverable(state, manualId) {
    state.manualEdits.addedDeliverables = state.manualEdits.addedDeliverables.filter(function (d) {
      return d.id !== manualId;
    });
    return state;
  }

  function setQuestionEdit(state, questionId, patch) {
    var current = state.manualEdits.questionEdits[questionId] || {};
    state.manualEdits.questionEdits[questionId] = {
      editedText: typeof patch.editedText === 'string' ? patch.editedText : current.editedText,
      answered: typeof patch.answered === 'boolean' ? patch.answered : Boolean(current.answered),
      answerText: typeof patch.answerText === 'string' ? patch.answerText : (current.answerText || ''),
      deleted: typeof patch.deleted === 'boolean' ? patch.deleted : Boolean(current.deleted),
      updatedAt: new Date().toISOString()
    };
    return state;
  }

  function addManualQuestion(state, text) {
    var trimmed = (text || '').trim();
    if (!trimmed) {
      return null;
    }
    var q = {
      id: nextId(state, 'manual-q'),
      text: trimmed,
      answered: false,
      answerText: '',
      editStatus: 'manually_added',
      createdAt: new Date().toISOString()
    };
    state.manualEdits.addedQuestions.push(q);
    return q;
  }

  function deleteManualQuestion(state, manualId) {
    state.manualEdits.addedQuestions = state.manualEdits.addedQuestions.filter(function (q) {
      return q.id !== manualId;
    });
    return state;
  }

  function editManualQuestion(state, manualId, patch) {
    for (var i = 0; i < state.manualEdits.addedQuestions.length; i++) {
      var q = state.manualEdits.addedQuestions[i];
      if (q.id === manualId) {
        if (typeof patch.text === 'string' && patch.text.trim()) {
          q.text = patch.text.trim();
        }
        if (typeof patch.answered === 'boolean') {
          q.answered = patch.answered;
        }
        if (typeof patch.answerText === 'string') {
          q.answerText = patch.answerText;
        }
        break;
      }
    }
    return state;
  }

  /**
   * Resets manual edits and analysis while optionally keeping or clearing originalRequest.
   */
  function resetAnalysisState(state, keepOriginalRequest) {
    var fresh = createEmptyState();
    if (keepOriginalRequest) {
      fresh.originalRequest = state.originalRequest;
    }
    return fresh;
  }

  // --- LocalStorage Persistence ---

  function saveToStorage(state, storageApi) {
    var store = storageApi || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    if (!store) {
      return { ok: false, error: 'LocalStorage is unavailable in this environment.' };
    }
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: 'Failed to save draft to LocalStorage: ' + (err && err.message ? err.message : String(err))
      };
    }
  }

  function isValidStateShape(parsed) {
    return Boolean(
      parsed &&
      typeof parsed === 'object' &&
      parsed.version === 1 &&
      typeof parsed.originalRequest === 'string' &&
      parsed.extracted &&
      Array.isArray(parsed.extracted.requirements) &&
      parsed.manualEdits &&
      typeof parsed.manualEdits.requirementEdits === 'object'
    );
  }

  function loadFromStorage(storageApi) {
    var store = storageApi || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    if (!store) {
      return { ok: false, restored: false, state: createEmptyState(), error: 'LocalStorage is unavailable.' };
    }
    try {
      var raw = store.getItem(STORAGE_KEY);
      if (!raw) {
        return { ok: true, restored: false, state: createEmptyState() };
      }
      var parsed = JSON.parse(raw);
      if (!isValidStateShape(parsed)) {
        return { ok: false, restored: false, state: createEmptyState(), error: 'Stored draft was corrupted and reset.' };
      }
      return { ok: true, restored: true, state: parsed };
    } catch (err) {
      return {
        ok: false,
        restored: false,
        state: createEmptyState(),
        error: 'Failed to restore draft from LocalStorage: ' + (err && err.message ? err.message : String(err))
      };
    }
  }

  function clearStorage(storageApi) {
    var store = storageApi || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    if (!store) {
      return { ok: false, error: 'LocalStorage is unavailable.' };
    }
    try {
      store.removeItem(STORAGE_KEY);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: 'Failed to clear draft from LocalStorage: ' + (err && err.message ? err.message : String(err))
      };
    }
  }

  var DataModel = {
    STORAGE_KEY: STORAGE_KEY,
    createEmptyState: createEmptyState,
    updateOriginalRequestDraft: updateOriginalRequestDraft,
    isRequestModifiedSinceAnalysis: isRequestModifiedSinceAnalysis,
    analyzeRequest: analyzeRequest,
    dismissAnalysisUpdatedNotice: dismissAnalysisUpdatedNotice,
    editExtractedRequirement: editExtractedRequirement,
    confirmReviewRequirement: confirmReviewRequirement,
    deleteExtractedRequirement: deleteExtractedRequirement,
    restoreExtractedRequirement: restoreExtractedRequirement,
    addManualRequirement: addManualRequirement,
    editManualRequirement: editManualRequirement,
    deleteManualRequirement: deleteManualRequirement,
    resolveVagueTerm: resolveVagueTerm,
    unresolveVagueTerm: unresolveVagueTerm,
    resolveMissingDecision: resolveMissingDecision,
    unresolveMissingDecision: unresolveMissingDecision,
    resolveContradiction: resolveContradiction,
    unresolveContradiction: unresolveContradiction,
    setDeliverableOverride: setDeliverableOverride,
    addManualDeliverable: addManualDeliverable,
    editManualDeliverable: editManualDeliverable,
    deleteManualDeliverable: deleteManualDeliverable,
    setQuestionEdit: setQuestionEdit,
    addManualQuestion: addManualQuestion,
    editManualQuestion: editManualQuestion,
    deleteManualQuestion: deleteManualQuestion,
    resetAnalysisState: resetAnalysisState,
    saveToStorage: saveToStorage,
    loadFromStorage: loadFromStorage,
    clearStorage: clearStorage
  };

  root.BriefReady = root.BriefReady || {};
  root.BriefReady.DataModel = DataModel;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DataModel;
  }
})(typeof window !== 'undefined' ? window : globalThis);
